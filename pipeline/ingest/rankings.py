"""event/{key}/rankings -> event_rankings."""

from __future__ import annotations

from psycopg2.extras import Json

from pipeline.db.conn import execute_values
from pipeline.ingest.common import ApplyResult, IngestContext, event_year, log
from pipeline.tba.client import TBAResponse
from pipeline.tba.keys import is_surrogate_key, team_number


def _rows(event_key: str, payload: dict) -> list:
    year = event_year(event_key)
    rows = {}
    for r in (payload or {}).get("rankings") or []:
        if not isinstance(r, dict) or is_surrogate_key(r.get("team_key")):
            continue
        tn = team_number(r.get("team_key"))
        if tn is None:
            continue
        sort_orders = [float(x) if x is not None else None for x in (r.get("sort_orders") or [])]
        rp = sort_orders[0] if sort_orders else None
        if year == 2015:
            # 2015 ranked by qualification average; the site has always shown it in the wins column.
            qa = r.get("qual_average")
            rows[tn] = (event_key, tn, r.get("rank"), None if qa is None else int(round(qa)), None, None,
                        r.get("dq"), rp, sort_orders)
        else:
            record = r.get("record") if isinstance(r.get("record"), dict) else {}
            rows[tn] = (
                event_key, tn, r.get("rank"), record.get("wins"), record.get("losses"),
                record.get("ties"), r.get("dq"), rp, sort_orders,
            )
    return sorted(rows.values(), key=lambda x: x[1])


def apply(ctx: IngestContext, event_key: str, resp: TBAResponse) -> ApplyResult:
    if not resp.ok:
        return ApplyResult.skipped(resp.status)
    rows = _rows(event_key, resp.data if isinstance(resp.data, dict) else {})
    existing = ctx.db.fetchall(
        "SELECT event_key, team_number, rank, wins, losses, ties, dq, ranking_points, sort_orders"
        " FROM event_rankings WHERE event_key = %s ORDER BY team_number",
        (event_key,),
    )
    if not rows and existing:
        log.warning("%s: TBA returned no rankings but %d are stored; keeping them", event_key, len(existing))
        return ApplyResult.skipped("empty_payload")

    def fp(r):
        return (r[0], r[1], r[2], None if r[3] is None else float(r[3]), r[4], r[5], r[6],
                None if r[7] is None else round(float(r[7]), 4),
                tuple(round(float(x), 4) if x is not None else None for x in (r[8] or [])))

    changed = [fp(r) for r in rows] != [fp(r) for r in existing]
    with ctx.db.transaction() as cur:
        if changed:
            cur.execute("DELETE FROM event_rankings WHERE event_key = %s", (event_key,))
            execute_values(
                cur,
                "INSERT INTO event_rankings (event_key, team_number, rank, wins, losses, ties, dq,"
                " ranking_points, sort_orders) VALUES %s",
                [(*r[:8], Json(r[8])) for r in rows],
            )
        ctx.tba.save_etag(cur, resp)
    return ApplyResult(changed=changed, rows=len(rows) if changed else 0)
