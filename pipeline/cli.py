"""python -m pipeline [--local] [-v] <command> ...

Commands:
  migrate                       apply pending schema migrations
  tick                          one scheduler pass: probe what is due, ingest, recompute what changed
  run [--max-minutes N]         tick repeatedly while any event is live (used by the cron workflow)
  backfill YEARS [--resources teams,matches,...,districts] [--no-etag] [--no-compute]
  recompute YEARS [--no-cascade] rebuild ACE / ranks / predictions from stored data (later seasons re-seeded)
  status                        database size, recent TBA checks/changes, live events
  compact [TABLES...]           VACUUM FULL to return dead space to the disk quota
  season                        print TBA's current season
"""

from __future__ import annotations

import argparse
import sys
from datetime import datetime, timezone
from typing import List

from pipeline.config import load_settings
from pipeline.log import get_logger, setup_logging
from pipeline.scheduler.plan import EVENT_RESOURCES

BACKFILL_RESOURCES = EVENT_RESOURCES + ("districts",)

log = get_logger("pipeline")


def parse_years(spec: str) -> List[int]:
    """'2026', '2024-2026', '2019,2022-2023'."""
    years: List[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = (int(x) for x in part.split("-", 1))
            years.extend(range(min(a, b), max(a, b) + 1))
        else:
            years.append(int(part))
    return sorted(set(years))


def _build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="python -m pipeline", description="Peekorobo data pipeline")
    p.add_argument("--local", action="store_true", help="use LOCAL_DATABASE_URL instead of DATABASE_URL")
    p.add_argument("-v", "--verbose", action="store_true")
    sub = p.add_subparsers(dest="command", required=True)

    sub.add_parser("migrate")
    sub.add_parser("tick")
    run = sub.add_parser("run")
    run.add_argument("--max-minutes", type=float, default=330.0)

    bf = sub.add_parser("backfill")
    bf.add_argument("years", type=parse_years)
    bf.add_argument("--resources", default=",".join(EVENT_RESOURCES),
                    help=f"comma-separated subset of {','.join(BACKFILL_RESOURCES)} (default: event resources)")
    bf.add_argument("--no-etag", action="store_true", help="refetch even if TBA says unchanged")
    bf.add_argument("--no-compute", action="store_true")

    rc = sub.add_parser("recompute")
    rc.add_argument("years", type=parse_years)
    rc.add_argument("--no-cascade", action="store_true",
                    help="do not re-seed later seasons when these seasons' final ratings change")

    sub.add_parser("status")
    cp = sub.add_parser("compact", help="VACUUM FULL tables to return dead space (default: all tables)")
    cp.add_argument("tables", nargs="*")
    sub.add_parser("season", help="print TBA's current season (for scripts)")
    return p


def _season(settings) -> None:
    import requests

    from pipeline.tba.client import BASE_URL

    year = datetime.now(timezone.utc).year
    if settings.tba_keys:
        try:
            r = requests.get(f"{BASE_URL}/status", headers={"X-TBA-Auth-Key": settings.tba_keys[0]}, timeout=20)
            if r.ok:
                year = int(r.json().get("current_season") or year)
        except (requests.RequestException, ValueError):
            pass
    print(year)


def _status(settings) -> None:
    from pipeline.db.conn import Database

    db = Database(settings)
    try:
        (size,) = db.fetchone("SELECT pg_size_pretty(pg_database_size(current_database()))")
        print(f"Database size: {size}")
        checked = db.fetchone("SELECT max(checked_at), count(*) FILTER (WHERE checked_at > now() - interval '1 hour') FROM tba_etags")
        if checked and checked[0]:
            print(f"Last TBA check: {checked[0]:%Y-%m-%d %H:%M:%S %Z} ({checked[1]} path(s) checked in the last hour)")
        changed = db.fetchall(
            "SELECT path, fetched_at FROM tba_etags WHERE fetched_at IS NOT NULL ORDER BY fetched_at DESC LIMIT 10"
        )
        if changed:
            print("Most recent changes:")
            for path, at in changed:
                print(f"  {at:%Y-%m-%d %H:%M:%S} {path}")
        today = datetime.now(timezone.utc).date().isoformat()
        live = db.fetchall(
            "SELECT event_key, name FROM events WHERE start_date::date - 1 <= %s::date"
            " AND end_date::date + 1 >= %s::date ORDER BY event_key",
            (today, today),
        )
        print(f"Live events: {len(live)}")
        for key, name in live:
            print(f"  {key} {name}")
    finally:
        db.close()


def _compact(settings, tables: List[str]) -> None:
    """VACUUM FULL one table at a time: each rewrite briefly needs free space equal to that table's live size."""
    from pipeline.db.conn import Database

    db = Database(settings)
    try:
        sizes = dict(db.fetchall(
            "SELECT c.relname, pg_total_relation_size(c.oid) FROM pg_class c"
            " JOIN pg_namespace n ON n.oid = c.relnamespace"
            " WHERE n.nspname = 'public' AND c.relkind = 'r'"
        ))
        unknown = set(tables) - set(sizes)
        if unknown:
            raise SystemExit(f"unknown table(s): {', '.join(sorted(unknown))}")
        (before,) = db.fetchone("SELECT pg_database_size(current_database())")
        for name in sorted(tables or sizes, key=lambda t: sizes[t]):
            db.execute_autocommit(f'VACUUM (FULL, ANALYZE) "{name}"')
            (after,) = db.fetchone("SELECT pg_total_relation_size(%s::regclass)", (f'"{name}"',))
            log.info("%s: %.1f MB -> %.1f MB", name, sizes[name] / 2**20, after / 2**20)
        (after,) = db.fetchone("SELECT pg_database_size(current_database())")
        log.info("database: %.1f MB -> %.1f MB", before / 2**20, after / 2**20)
    finally:
        db.close()


def main(argv: List[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    setup_logging(args.verbose)
    settings = load_settings(local=args.local)

    if args.command == "status":
        _status(settings)
        return 0
    if args.command == "season":
        _season(settings)
        return 0

    from pipeline.db.conn import Database
    from pipeline.db.migrate import migrate, pending_migrations

    if args.command == "migrate":
        db = Database(settings)
        try:
            migrate(db)
        finally:
            db.close()
        return 0
    if args.command == "compact":
        _compact(settings, args.tables)
        return 0

    from pipeline.scheduler.runner import Pipeline

    pipeline = Pipeline(settings)
    pipeline.db.assert_writable()
    if pending_migrations(pipeline.db):
        log.error("schema migrations are pending; run `python -m pipeline migrate` first")
        return 2
    if not pipeline.db.try_lock():
        log.info("another pipeline process holds the lock; exiting")
        return 0
    try:
        if args.command == "tick":
            pipeline.tick()
        elif args.command == "run":
            pipeline.run(max_seconds=args.max_minutes * 60)
        elif args.command == "backfill":
            resources = [r.strip() for r in args.resources.split(",") if r.strip()]
            unknown = set(resources) - set(BACKFILL_RESOURCES)
            if unknown:
                log.error("unknown resource(s): %s", ", ".join(sorted(unknown)))
                return 2
            pipeline.backfill(args.years, resources, use_etag=not args.no_etag, compute=not args.no_compute)
        elif args.command == "recompute":
            pipeline.recompute(args.years, cascade=not args.no_cascade)
    finally:
        pipeline.db.unlock()
        pipeline.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
