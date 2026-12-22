"""Season-level resources: events/{year} and districts/{year} (+ district team membership)."""

from __future__ import annotations

from typing import List, Optional

from pipeline.db.conn import execute_values
from pipeline.ingest.common import ApplyResult, IngestContext, log
from pipeline.tba.client import TBAResponse

EVENT_COLUMNS = [
    "event_key", "name", "start_date", "end_date", "event_type",
    "district_key", "district_abbrev", "district_name", "city", "state_prov", "country",
    "website", "webcast_type", "webcast_channel", "week", "lat", "lng", "postal_code",
]
# Geocoded coordinates / postal codes are only filled in, never cleared by a TBA payload without them.
_FILL_ONLY = ("lat", "lng", "postal_code")
_REPLACED = [c for c in EVENT_COLUMNS if c != "event_key" and c not in _FILL_ONLY]

_EVENTS_UPSERT = f"""
    INSERT INTO events ({", ".join(EVENT_COLUMNS)}) VALUES %s
    ON CONFLICT (event_key) DO UPDATE SET
        {", ".join(f"{c} = EXCLUDED.{c}" for c in _REPLACED)},
        lat = COALESCE(EXCLUDED.lat, events.lat),
        lng = COALESCE(EXCLUDED.lng, events.lng),
        postal_code = COALESCE(NULLIF(EXCLUDED.postal_code, ''), events.postal_code)
    WHERE ({", ".join(f"events.{c}" for c in _REPLACED)})
          IS DISTINCT FROM ({", ".join(f"EXCLUDED.{c}" for c in _REPLACED)})
       OR (EXCLUDED.lat IS NOT NULL AND events.lat IS DISTINCT FROM EXCLUDED.lat)
       OR (EXCLUDED.lng IS NOT NULL AND events.lng IS DISTINCT FROM EXCLUDED.lng)
       OR (NULLIF(EXCLUDED.postal_code, '') IS NOT NULL AND events.postal_code IS DISTINCT FROM EXCLUDED.postal_code)
"""


# TBA renamed FIRST in Texas from fit to tx in 2026; the site keys districts by their long-standing code.
DISTRICT_ALIASES = {"TX": "FIT"}


def normalize_district_key(key: Optional[str]) -> Optional[str]:
    """2026fim -> FIM."""
    if not key:
        return None
    base = key[4:].upper() if len(key) > 4 and key[:4].isdigit() else key.upper()
    return DISTRICT_ALIASES.get(base, base)


def _week(raw: object) -> Optional[int]:
    try:
        w = int(raw)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return w if w >= 0 else None


def event_row(e: dict) -> tuple:
    district = e.get("district") if isinstance(e.get("district"), dict) else {}
    webcast = (e.get("webcasts") or [{}])[0] or {}
    return (
        e["key"], e.get("name"), e.get("start_date"), e.get("end_date"), e.get("event_type_string"),
        district.get("key"), district.get("abbreviation"), district.get("display_name"),
        e.get("city"), e.get("state_prov"), e.get("country"),
        e.get("website"), webcast.get("type"), webcast.get("channel"), _week(e.get("week")),
        e.get("lat"), e.get("lng"), e.get("postal_code"),
    )


def apply_events(ctx: IngestContext, year: int, resp: TBAResponse) -> ApplyResult:
    if not resp.ok:
        return ApplyResult.skipped(resp.status)
    events = [e for e in resp.data or [] if isinstance(e, dict) and e.get("key")]
    if not events:
        return ApplyResult.skipped("empty_payload")
    rows = [event_row(e) for e in events]
    districts = {}
    for e in events:
        d = e.get("district") if isinstance(e.get("district"), dict) else None
        if d and d.get("key"):
            districts[normalize_district_key(d["key"])] = (d.get("display_name"), (d.get("abbreviation") or "").upper())

    with ctx.db.transaction() as cur:
        changed = len(execute_values(cur, _EVENTS_UPSERT + " RETURNING event_key", rows, fetch=True) or [])
        if districts:
            execute_values(
                cur,
                """
                INSERT INTO districts (district_key, name, abbreviation, display_name, state_names, state_abbrevs)
                VALUES %s
                ON CONFLICT (district_key) DO UPDATE SET
                    display_name = COALESCE(districts.display_name, EXCLUDED.display_name)
                WHERE districts.display_name IS NULL
                """,
                [(k, n or k, None, n, "[]", "[]") for k, (n, _a) in districts.items()],
                template="(%s, %s, %s, %s, %s::jsonb, %s::jsonb)",
            )
        ctx.tba.save_etag(cur, resp)
    if changed:
        log.info("events/%d: %d of %d event(s) new or changed", year, changed, len(rows))
    return ApplyResult(changed=bool(changed), rows=changed)


def district_keys(resp: TBAResponse) -> List[str]:
    return [d["key"] for d in (resp.data or []) if isinstance(d, dict) and d.get("key")] if resp.ok else []


def apply_district_teams(ctx: IngestContext, district_key: str, resp: TBAResponse) -> ApplyResult:
    """Point listed teams at this district.

    Never clears a team's district: a new season's lists fill in over months of registration,
    so absence from one is not evidence the team left.
    """
    if not resp.ok:
        return ApplyResult.skipped(resp.status)
    team_numbers = sorted(
        {int(k[3:]) for k in resp.data or [] if isinstance(k, str) and k.startswith("frc") and k[3:].isdigit()}
    )
    if not team_numbers:
        return ApplyResult.skipped("empty_payload")
    abbrev = normalize_district_key(district_key)
    with ctx.db.transaction() as cur:
        cur.execute(
            "UPDATE teams SET district_key = %s WHERE team_number = ANY(%s) AND district_key IS DISTINCT FROM %s",
            (abbrev, team_numbers, abbrev),
        )
        moved_in = cur.rowcount
        ctx.tba.save_etag(cur, resp)
    if moved_in:
        log.info("%s: %d team(s) assigned", abbrev, moved_in)
    return ApplyResult(changed=bool(moved_in), rows=moved_in)
