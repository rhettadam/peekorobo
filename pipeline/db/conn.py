"""Thin psycopg2 wrapper: one connection per process, explicit transactions, advisory lock."""

from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Iterable, Iterator, List, Optional, Sequence
from urllib.parse import urlparse

import psycopg2
import psycopg2.extras

from pipeline.config import Settings
from pipeline.log import get_logger

log = get_logger(__name__)

PIPELINE_LOCK_ID = 893741_2027


class Database:
    def __init__(self, settings: Settings):
        self.settings = settings
        self._conn: Optional[psycopg2.extensions.connection] = None
        self._in_tx = False

    @property
    def conn(self) -> psycopg2.extensions.connection:
        if self._conn is None or self._conn.closed:
            url = self.settings.database_url
            kwargs: dict = {"connect_timeout": 30, "application_name": "peekorobo-pipeline"}
            if not self.settings.is_local and "sslmode=" not in url:
                kwargs["sslmode"] = "require"
            self._conn = psycopg2.connect(url, **kwargs)
            self._conn.autocommit = False
            log.debug("connected to %s", urlparse(url).hostname)
        return self._conn

    def close(self) -> None:
        if self._conn is not None and not self._conn.closed:
            self._conn.close()
        self._conn = None

    def assert_writable(self) -> None:
        if not self.settings.is_local and not self.settings.allow_remote_write:
            host = urlparse(self.settings.database_url).hostname
            raise SystemExit(
                f"Refusing to write to remote database {host}. "
                "Use --local for development, or set ACE_ALLOW_PROD_WRITE=1 for production runs."
            )

    @contextmanager
    def transaction(self) -> Iterator[psycopg2.extensions.cursor]:
        if self._in_tx:
            raise RuntimeError("nested Database.transaction()")
        self.assert_writable()
        cur = self.conn.cursor()
        self._in_tx = True
        try:
            yield cur
            self.conn.commit()
        except BaseException:
            self.conn.rollback()
            raise
        finally:
            self._in_tx = False
            cur.close()

    def fetchall(self, sql: str, args: Optional[Sequence[Any]] = None) -> List[tuple]:
        with self.conn.cursor() as cur:
            cur.execute(sql, args)
            rows = cur.fetchall()
        if not self._in_tx:
            # End the implicit read transaction so the session is not left idle-in-transaction.
            self.conn.rollback()
        return rows

    def fetchone(self, sql: str, args: Optional[Sequence[Any]] = None) -> Optional[tuple]:
        rows = self.fetchall(sql, args)
        return rows[0] if rows else None

    def execute_autocommit(self, sql: str) -> None:
        """Statements that cannot run inside a transaction block (VACUUM)."""
        self.assert_writable()
        conn = self.conn
        conn.rollback()
        conn.autocommit = True
        try:
            with conn.cursor() as cur:
                cur.execute(sql)
        finally:
            conn.autocommit = False

    def try_lock(self) -> bool:
        """Session-level advisory lock so two pipeline processes never write concurrently."""
        with self.conn.cursor() as cur:
            cur.execute("SELECT pg_try_advisory_lock(%s)", (PIPELINE_LOCK_ID,))
            ok = bool(cur.fetchone()[0])
        self.conn.commit()
        return ok

    def unlock(self) -> None:
        if self._conn is None or self._conn.closed:
            return
        with self.conn.cursor() as cur:
            cur.execute("SELECT pg_advisory_unlock(%s)", (PIPELINE_LOCK_ID,))
        self.conn.commit()


def execute_values(
    cur: psycopg2.extensions.cursor,
    sql: str,
    rows: Iterable[Sequence[Any]],
    template: Optional[str] = None,
    page_size: int = 1000,
    fetch: bool = False,
) -> Optional[List[tuple]]:
    return psycopg2.extras.execute_values(cur, sql, list(rows), template=template, page_size=page_size, fetch=fetch)
