"""Runtime settings, read once from the environment (and the repo-root .env)."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import List, Optional
from urllib.parse import urlparse

from dotenv import load_dotenv

from pipeline.model.rp import RPParams

REPO_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(REPO_ROOT / ".env")


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw in (None, ""):
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _normalize_db_url(url: str) -> str:
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    return url


def is_local_db(url: str) -> bool:
    host = (urlparse(url).hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "::1")


@dataclass(frozen=True)
class Settings:
    database_url: str
    tba_keys: List[str]
    rp: RPParams = field(default_factory=RPParams)
    allow_remote_write: bool = False
    tba_workers: int = 8

    @property
    def is_local(self) -> bool:
        return is_local_db(self.database_url)


def load_settings(local: bool = False, database_url: Optional[str] = None) -> Settings:
    if database_url is None:
        if local:
            database_url = os.environ.get("LOCAL_DATABASE_URL")
            if not database_url:
                raise SystemExit("--local needs LOCAL_DATABASE_URL in the environment or .env")
        else:
            database_url = os.environ.get("DATABASE_URL") or os.environ.get("DB_URL")
            if not database_url:
                raise SystemExit("DATABASE_URL is not set")
    keys_raw = os.environ.get("TBA_API_KEYS") or os.environ.get("TBA_API_KEY") or ""
    keys = [k.strip() for k in keys_raw.split(",") if k.strip()]
    return Settings(
        database_url=_normalize_db_url(database_url),
        tba_keys=keys,
        allow_remote_write=_env_bool("ACE_ALLOW_PROD_WRITE", False),
        tba_workers=int(os.environ.get("TBA_WORKERS", "8")),
    )
