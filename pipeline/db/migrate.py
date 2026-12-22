"""Apply pipeline/db/migrations/*.sql in order, tracking them in schema_migrations."""

from __future__ import annotations

from pathlib import Path
from typing import List

from pipeline.db.conn import Database
from pipeline.log import get_logger

log = get_logger(__name__)

MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def pending_migrations(db: Database) -> List[Path]:
    with db.transaction() as cur:
        cur.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            " name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())"
        )
        cur.execute("SELECT name FROM schema_migrations")
        applied = {r[0] for r in cur.fetchall()}
    return [p for p in sorted(MIGRATIONS_DIR.glob("*.sql")) if p.name not in applied]


def migrate(db: Database) -> int:
    db.assert_writable()
    todo = pending_migrations(db)
    for path in todo:
        log.info("applying migration %s", path.name)
        with db.transaction() as cur:
            cur.execute(path.read_text(encoding="utf-8"))
            cur.execute("INSERT INTO schema_migrations (name) VALUES (%s)", (path.name,))
    if not todo:
        log.info("schema is up to date")
    return len(todo)
