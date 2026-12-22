"""event/{key}/awards -> event_awards."""

from __future__ import annotations

from pipeline.db.conn import execute_values
from pipeline.ingest.common import ApplyResult, IngestContext, log
from pipeline.tba.client import TBAResponse
from pipeline.tba.keys import is_surrogate_key, team_number


def apply(ctx: IngestContext, event_key: str, resp: TBAResponse) -> ApplyResult:
    if not resp.ok:
        return ApplyResult.skipped(resp.status)
    rows = set()
    for award in resp.data or []:
        name = (award or {}).get("name")
        if not name:
            continue
        for recipient in award.get("recipient_list") or []:
            key = (recipient or {}).get("team_key")
            tn = team_number(key)
            if tn is not None and not is_surrogate_key(key):
                rows.add((event_key, tn, name))
    rows_sorted = sorted(rows)
    existing = sorted(
        tuple(r)
        for r in ctx.db.fetchall(
            "SELECT event_key, team_number, award_name FROM event_awards WHERE event_key = %s", (event_key,)
        )
    )
    if not rows_sorted and existing:
        log.warning("%s: TBA returned no awards but %d are stored; keeping them", event_key, len(existing))
        return ApplyResult.skipped("empty_payload")

    changed = rows_sorted != existing
    with ctx.db.transaction() as cur:
        if changed:
            cur.execute("DELETE FROM event_awards WHERE event_key = %s", (event_key,))
            execute_values(cur, "INSERT INTO event_awards (event_key, team_number, award_name) VALUES %s", rows_sorted)
        ctx.tba.save_etag(cur, resp)
    return ApplyResult(changed=changed, rows=len(rows_sorted) if changed else 0)
