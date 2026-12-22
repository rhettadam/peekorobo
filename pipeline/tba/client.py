"""The Blue Alliance API v3 client with persistent ETags.

A 304 costs TBA almost nothing and means "unchanged since you last stored it", so every
probe sends the stored ETag. ETags are only persisted (``save_etag``) after the caller
has written the payload, in the same transaction; a failed write therefore leaves the
old ETag in place and the next probe refetches.
"""

from __future__ import annotations

import itertools
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Dict, Optional

import psycopg2.extensions
import requests

from pipeline.db.conn import Database
from pipeline.log import get_logger

log = get_logger(__name__)

BASE_URL = "https://www.thebluealliance.com/api/v3"
USER_AGENT = "peekorobo-pipeline/2.0 (+https://www.peekorobo.com)"
MAX_ATTEMPTS = 4


@dataclass
class TBAResponse:
    path: str
    status: str  # "ok" | "not_modified" | "missing" | "error"
    data: Any = None
    etag: Optional[str] = None
    http_status: Optional[int] = None

    @property
    def ok(self) -> bool:
        return self.status == "ok"

    @property
    def not_modified(self) -> bool:
        return self.status == "not_modified"

    @property
    def failed(self) -> bool:
        return self.status == "error"


@dataclass
class TBAStats:
    requests: int = 0
    not_modified: int = 0
    errors: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def record(self, status: str) -> None:
        with self.lock:
            self.requests += 1
            if status == "not_modified":
                self.not_modified += 1
            elif status == "error":
                self.errors += 1

    def snapshot(self) -> tuple[int, int, int]:
        with self.lock:
            return self.requests, self.not_modified, self.errors


class TBAClient:
    def __init__(self, db: Database, keys: list[str]):
        if not keys:
            raise SystemExit("No TBA API key configured (TBA_API_KEYS or TBA_API_KEY)")
        self.db = db
        self._keys = itertools.cycle(keys)
        self._key_lock = threading.Lock()
        self._local = threading.local()
        self._etag_lock = threading.Lock()
        # Loaded up front: get() runs on worker threads, which must not touch the shared connection.
        self._etags: Dict[str, str] = {
            p: e for p, e in db.fetchall("SELECT path, etag FROM tba_etags WHERE etag IS NOT NULL")
        }
        self.stats = TBAStats()

    def _session(self) -> requests.Session:
        s = getattr(self._local, "session", None)
        if s is None:
            s = requests.Session()
            s.headers.update({"User-Agent": USER_AGENT, "Accept": "application/json"})
            self._local.session = s
        return s

    def _next_key(self) -> str:
        with self._key_lock:
            return next(self._keys)

    def stored_etag(self, path: str) -> Optional[str]:
        with self._etag_lock:
            return self._etags.get(path)

    def save_etag(self, cur: psycopg2.extensions.cursor, response: TBAResponse) -> None:
        if not response.ok or not response.etag:
            return
        cur.execute(
            """
            INSERT INTO tba_etags (path, etag, fetched_at) VALUES (%s, %s, now())
            ON CONFLICT (path) DO UPDATE SET etag = EXCLUDED.etag, fetched_at = EXCLUDED.fetched_at
            """,
            (response.path, response.etag),
        )
        with self._etag_lock:
            self._etags[response.path] = response.etag

    def get(self, path: str, use_etag: bool = True) -> TBAResponse:
        etag = self.stored_etag(path) if use_etag else None
        url = f"{BASE_URL}/{path.lstrip('/')}"
        last_error = ""
        for attempt in range(1, MAX_ATTEMPTS + 1):
            headers = {"X-TBA-Auth-Key": self._next_key()}
            if etag:
                headers["If-None-Match"] = etag
            try:
                r = self._session().get(url, headers=headers, timeout=30)
            except requests.RequestException as e:
                last_error = str(e)
                time.sleep(min(8.0, 0.5 * 2**attempt))
                continue

            if r.status_code == 304:
                resp = TBAResponse(path, "not_modified", etag=etag, http_status=304)
            elif r.status_code == 200:
                try:
                    data = r.json()
                except ValueError:
                    last_error = "invalid JSON"
                    time.sleep(min(8.0, 0.5 * 2**attempt))
                    continue
                resp = TBAResponse(path, "ok", data=data, etag=r.headers.get("ETag"), http_status=200)
            elif r.status_code == 404:
                resp = TBAResponse(path, "missing", http_status=404)
            elif r.status_code == 429 or r.status_code >= 500:
                last_error = f"HTTP {r.status_code}"
                retry_after = r.headers.get("Retry-After")
                delay = float(retry_after) if retry_after and retry_after.isdigit() else 0.5 * 2**attempt
                time.sleep(min(30.0, delay))
                continue
            else:
                resp = TBAResponse(path, "error", http_status=r.status_code)
                log.warning("TBA %s -> HTTP %s", path, r.status_code)
            self.stats.record(resp.status)
            return resp

        log.warning("TBA %s failed after %d attempts: %s", path, MAX_ATTEMPTS, last_error)
        resp = TBAResponse(path, "error")
        self.stats.record(resp.status)
        return resp

    def status(self) -> Optional[dict]:
        resp = self.get("status", use_etag=False)
        return resp.data if resp.ok else None
