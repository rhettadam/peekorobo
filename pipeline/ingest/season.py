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


def normalize_district_key(key: Optional[str]) -> Optional[str]:
    """2026fim -> FIM. The abbreviation is whatever TBA published for that key."""
    if not key:
        return None
    base = key[4:].upper() if len(key) > 4 and key[:4].isdigit() else key.upper()
    return base or None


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


def _team_numbers(payload: object) -> List[int]:
    return sorted(
        {int(k[3:]) for k in payload or [] if isinstance(k, str) and k.startswith("frc") and k[3:].isdigit()}
    )


def district_ids(history_chains: List[list], abbreviations: List[str]) -> dict:
    """Map each abbreviation to the newest abbreviation in its TBA history chain."""
    parent: dict = {}

    def find(item: str) -> str:
        parent.setdefault(item, item)
        while parent[item] != item:
            parent[item] = parent[parent[item]]
            item = parent[item]
        return item

    def union(left: str, right: str) -> None:
        root_l, root_r = find(left), find(right)
        if root_l != root_r:
            parent[root_r] = root_l

    newest: dict = {}
    for chain in history_chains:
        abbrs = []
        for row in chain or []:
            if not isinstance(row, dict):
                continue
            abbr = normalize_district_key(row.get("abbreviation") or row.get("key"))
            if not abbr:
                continue
            year = int(row.get("year") or 0)
            abbrs.append(abbr)
            if year >= newest.get(abbr, (0, abbr))[0]:
                newest[abbr] = (year, abbr)
        for left, right in zip(abbrs, abbrs[1:]):
            union(left, right)
        for abbr in abbrs:
            find(abbr)

    for abbr in abbreviations:
        if abbr:
            find(abbr)

    groups: dict = {}
    for abbr in list(parent):
        groups.setdefault(find(abbr), []).append(abbr)

    resolved = {}
    for members in groups.values():
        district_id = max(members, key=lambda abbr: (newest.get(abbr, (0, abbr))[0], abbr))
        for abbr in members:
            resolved[abbr] = district_id
    return resolved


def apply_season_districts(
    ctx: IngestContext,
    year: int,
    districts_resp: TBAResponse,
    team_resps: dict,
    history_chains: List[list],
    replace: bool,
) -> ApplyResult:
    """Store this season's TBA districts and team membership.

    Completed seasons replace the stored roster. The current season only adds or
    moves teams, because district lists fill in over registration and a short list
    is not evidence that a team left.
    """
    if not districts_resp.ok:
        return ApplyResult.skipped(districts_resp.status)
    districts = [d for d in (districts_resp.data or []) if isinstance(d, dict) and d.get("key")]
    if not districts:
        return ApplyResult.skipped("empty_payload")

    abbreviations = []
    season_rows = []
    for district in districts:
        key = str(district["key"])
        abbr = normalize_district_key(district.get("abbreviation") or key)
        if not abbr:
            continue
        abbreviations.append(abbr)
        season_rows.append((key, abbr, district.get("display_name") or abbr))

    ids = district_ids(history_chains, abbreviations)
    changed = False
    written = 0
    successful_keys = []

    with ctx.db.transaction() as cur:
        for abbr, district_id in ids.items():
            cur.execute(
                """
                INSERT INTO district_aliases (abbreviation, district_id) VALUES (%s, %s)
                ON CONFLICT (abbreviation) DO UPDATE SET district_id = EXCLUDED.district_id
                WHERE district_aliases.district_id IS DISTINCT FROM EXCLUDED.district_id
                """,
                (abbr, district_id),
            )
            changed = changed or cur.rowcount > 0

        for key, abbr, display_name in season_rows:
            district_id = ids.get(abbr, abbr)
            cur.execute(
                """
                INSERT INTO season_districts (year, district_key, abbreviation, display_name, district_id)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (district_key) DO UPDATE SET
                    year = EXCLUDED.year,
                    abbreviation = EXCLUDED.abbreviation,
                    display_name = EXCLUDED.display_name,
                    district_id = EXCLUDED.district_id
                WHERE (season_districts.year, season_districts.abbreviation, season_districts.display_name, season_districts.district_id)
                      IS DISTINCT FROM (EXCLUDED.year, EXCLUDED.abbreviation, EXCLUDED.display_name, EXCLUDED.district_id)
                """,
                (year, key, abbr, display_name, district_id),
            )
            changed = changed or cur.rowcount > 0

            resp = team_resps.get(key)
            if resp is None or not resp.ok:
                continue
            teams = _team_numbers(resp.data)
            if not teams:
                continue
            successful_keys.append(key)
            cur.execute(
                """
                SELECT team_number FROM team_districts
                WHERE year = %s AND district_key = %s
                """,
                (year, key),
            )
            before = {int(tn) for (tn,) in cur.fetchall()}
            incoming = set(teams)
            if replace:
                gone = sorted(before - incoming)
                if gone:
                    cur.execute(
                        "DELETE FROM team_districts WHERE year = %s AND district_key = %s AND team_number = ANY(%s)",
                        (year, key, gone),
                    )
                    changed = True
            added = sorted(incoming - before)
            if added:
                execute_values(
                    cur,
                    """
                    INSERT INTO team_districts (team_number, year, district_key, abbreviation, district_id)
                    VALUES %s
                    ON CONFLICT (team_number, year) DO UPDATE SET
                        district_key = EXCLUDED.district_key,
                        abbreviation = EXCLUDED.abbreviation,
                        district_id = EXCLUDED.district_id
                    """,
                    [(tn, year, key, abbr, district_id) for tn in added],
                )
                changed = True
                written += len(added)
            moved = sorted(incoming & before)
            if moved:
                cur.execute(
                    """
                    UPDATE team_districts
                    SET abbreviation = %s, district_id = %s
                    WHERE year = %s AND district_key = %s AND team_number = ANY(%s)
                      AND (abbreviation IS DISTINCT FROM %s OR district_id IS DISTINCT FROM %s)
                    """,
                    (abbr, district_id, year, key, moved, abbr, district_id),
                )
                changed = changed or cur.rowcount > 0
            ctx.tba.save_etag(cur, resp)

        if replace and successful_keys and len(successful_keys) == len(season_rows):
            cur.execute(
                """
                DELETE FROM team_districts
                WHERE year = %s AND NOT (district_key = ANY(%s))
                """,
                (year, successful_keys),
            )
            changed = changed or cur.rowcount > 0
            cur.execute(
                "DELETE FROM season_districts WHERE year = %s AND NOT (district_key = ANY(%s))",
                (year, [key for key, _, _ in season_rows]),
            )
            changed = changed or cur.rowcount > 0

        cur.execute("SELECT MAX(year) FROM season_districts")
        latest = cur.fetchone()[0]
        if latest is not None:
            cur.execute(
                """
                UPDATE teams t SET district_key = td.abbreviation
                FROM team_districts td
                WHERE td.year = %s AND td.team_number = t.team_number
                  AND t.district_key IS DISTINCT FROM td.abbreviation
                """,
                (latest,),
            )
            changed = changed or cur.rowcount > 0
            if replace or latest != year:
                cur.execute(
                    """
                    UPDATE teams t SET district_key = NULL
                    WHERE t.district_key IS NOT NULL
                      AND NOT EXISTS (
                        SELECT 1 FROM team_districts td
                        WHERE td.team_number = t.team_number AND td.year = %s
                      )
                    """,
                    (latest,),
                )
                changed = changed or cur.rowcount > 0
            elif year == latest:
                # Current-season lists can still be filling in. Clear a latest-year
                # district only when this season's stored roster no longer includes the team
                # and every district roster for the season was fetched.
                if successful_keys and len(successful_keys) == len(season_rows):
                    cur.execute(
                        """
                        UPDATE teams t SET district_key = NULL
                        WHERE t.district_key IS NOT NULL
                          AND NOT EXISTS (
                            SELECT 1 FROM team_districts td
                            WHERE td.team_number = t.team_number AND td.year = %s
                          )
                        """,
                        (year,),
                    )
                    changed = changed or cur.rowcount > 0

        ctx.tba.save_etag(cur, districts_resp)

    if written:
        log.info("districts/%d: %d team membership(s) stored", year, written)
    return ApplyResult(changed=changed, rows=written)
