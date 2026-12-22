"""Bulk upsert / delete helpers built on execute_values."""

from __future__ import annotations

from typing import Any, Iterable, List, Optional, Sequence

import psycopg2.extensions
from psycopg2.extras import Json

from pipeline.db.conn import execute_values


def upsert(
    cur: psycopg2.extensions.cursor,
    table: str,
    columns: Sequence[str],
    rows: Iterable[Sequence[Any]],
    conflict: Sequence[str],
    update: Optional[Sequence[str]] = None,
) -> int:
    """INSERT ... ON CONFLICT DO UPDATE for ``update`` columns (default: every non-key column)."""
    rows = list(rows)
    if not rows:
        return 0
    if update is None:
        update = [c for c in columns if c not in conflict]
    cols = ", ".join(columns)
    conflict_sql = ", ".join(conflict)
    if update:
        set_sql = ", ".join(f"{c} = EXCLUDED.{c}" for c in update)
        action = f"DO UPDATE SET {set_sql}"
    else:
        action = "DO NOTHING"
    execute_values(
        cur,
        f"INSERT INTO {table} ({cols}) VALUES %s ON CONFLICT ({conflict_sql}) {action}",
        rows,
    )
    return len(rows)


def update_from_values(
    cur: psycopg2.extensions.cursor,
    table: str,
    key_columns: Sequence[str],
    set_columns: Sequence[str],
    rows: Iterable[Sequence[Any]],
    casts: Optional[dict] = None,
) -> int:
    """UPDATE table SET ... FROM (VALUES ...) joined on key_columns. Rows are key cols then set cols."""
    rows = list(rows)
    if not rows:
        return 0
    casts = casts or {}
    all_cols = list(key_columns) + list(set_columns)
    set_sql = ", ".join(
        f"{c} = v.{c}::{casts[c]}" if c in casts else f"{c} = v.{c}" for c in set_columns
    )
    where_sql = " AND ".join(
        f"t.{c} = v.{c}::{casts[c]}" if c in casts else f"t.{c} = v.{c}" for c in key_columns
    )
    execute_values(
        cur,
        f"UPDATE {table} AS t SET {set_sql} FROM (VALUES %s) AS v({', '.join(all_cols)}) WHERE {where_sql}",
        rows,
    )
    return len(rows)


def json_or_none(value: Any) -> Optional[Json]:
    return Json(value) if value is not None else None


def chunks(items: List[Any], size: int) -> Iterable[List[Any]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]
