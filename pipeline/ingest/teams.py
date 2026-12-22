"""event/{key}/teams -> event_teams roster + teams profile (names and locations live only in teams)."""

from __future__ import annotations

from pipeline.db.conn import execute_values
from pipeline.ingest.common import ApplyResult, IngestContext, log
from pipeline.tba.client import TBAResponse


def apply(ctx: IngestContext, event_key: str, resp: TBAResponse) -> ApplyResult:
    if not resp.ok:
        return ApplyResult.skipped(resp.status)
    profiles = {
        int(t["team_number"]): t
        for t in (resp.data or [])
        if isinstance(t, dict) and t.get("team_number") is not None
    }
    roster = sorted(profiles)
    existing = sorted(
        int(tn) for (tn,) in ctx.db.fetchall("SELECT team_number FROM event_teams WHERE event_key = %s", (event_key,))
    )
    if not roster and existing:
        log.warning("%s: TBA returned an empty roster but %d teams are stored; keeping them", event_key, len(existing))
        return ApplyResult.skipped("empty_payload")

    changed = roster != existing
    with ctx.db.transaction() as cur:
        if changed:
            cur.execute("DELETE FROM event_teams WHERE event_key = %s", (event_key,))
            execute_values(cur, "INSERT INTO event_teams (event_key, team_number) VALUES %s",
                           [(event_key, tn) for tn in roster])
        if profiles:
            execute_values(
                cur,
                """
                INSERT INTO teams (team_number, nickname, city, state_prov, country, website, postal_code)
                VALUES %s
                ON CONFLICT (team_number) DO UPDATE SET
                    nickname = EXCLUDED.nickname,
                    city = EXCLUDED.city,
                    state_prov = EXCLUDED.state_prov,
                    country = EXCLUDED.country,
                    website = COALESCE(NULLIF(EXCLUDED.website, ''), teams.website),
                    postal_code = COALESCE(NULLIF(EXCLUDED.postal_code, ''), teams.postal_code)
                WHERE (teams.nickname, teams.city, teams.state_prov, teams.country)
                      IS DISTINCT FROM (EXCLUDED.nickname, EXCLUDED.city, EXCLUDED.state_prov, EXCLUDED.country)
                   OR (NULLIF(EXCLUDED.website, '') IS NOT NULL AND teams.website IS DISTINCT FROM EXCLUDED.website)
                   OR (NULLIF(EXCLUDED.postal_code, '') IS NOT NULL AND teams.postal_code IS DISTINCT FROM EXCLUDED.postal_code)
                """,
                [
                    (tn, t.get("nickname"), t.get("city"), t.get("state_prov"), t.get("country"),
                     t.get("website"), t.get("postal_code"))
                    for tn, t in profiles.items()
                ],
            )
        ctx.tba.save_etag(cur, resp)
    if changed:
        log.info("%s: roster now %d team(s) (was %d)", event_key, len(roster), len(existing))
    return ApplyResult(changed=changed, rows=len(roster) if changed else 0)
