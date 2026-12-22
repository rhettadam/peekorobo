"""event/{key}/matches -> event_matches (scores, teams, DQ / surrogate flags, raw score breakdown).

Prediction columns (red_win_prob, pre_match, rp_pred) are owned by compute and never touched here,
so a score refresh cannot wipe them.
"""

from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Tuple

from psycopg2.extras import Json

from pipeline.db.upsert import upsert
from pipeline.ingest.common import ApplyResult, IngestContext, log
from pipeline.tba.client import TBAResponse

COLUMNS = [
    "match_key", "event_key", "comp_level", "match_number", "set_number",
    "red_teams", "blue_teams", "red_score", "blue_score", "winning_alliance",
    "youtube_key", "predicted_time", "dq_teams", "surrogate_teams", "score_breakdown",
]
_BREAKDOWN_IDX = COLUMNS.index("score_breakdown")


def team_csv(keys: List[str]) -> str:
    """['frc254', 'frc498B'] -> '254,498B' (B-teams keep their suffix so they stay distinct)."""
    return ",".join(k[3:] for k in keys if isinstance(k, str) and k.startswith("frc") and len(k) > 3)


def _flagged(red: dict, blue: dict, field: str) -> Optional[str]:
    """Teams from either alliance listed under ``field`` (dq_team_keys / surrogate_team_keys), or None."""
    return team_csv(list(red.get(field) or []) + list(blue.get(field) or [])) or None


def match_row(m: dict) -> Tuple[Any, ...]:
    red = (m.get("alliances") or {}).get("red") or {}
    blue = (m.get("alliances") or {}).get("blue") or {}
    bd = m.get("score_breakdown") if isinstance(m.get("score_breakdown"), dict) else None
    youtube = next((v.get("key") for v in m.get("videos") or [] if v.get("type") == "youtube"), None)
    return (
        m["key"], m["event_key"], m.get("comp_level"), m.get("match_number"), m.get("set_number"),
        team_csv(red.get("team_keys") or []), team_csv(blue.get("team_keys") or []),
        red.get("score"), blue.get("score"), m.get("winning_alliance") or "",
        youtube, m.get("predicted_time"),
        _flagged(red, blue, "dq_team_keys"), _flagged(red, blue, "surrogate_team_keys"), bd,
    )


def _fingerprint(row: Tuple[Any, ...]) -> Tuple[Any, ...]:
    return tuple(json.dumps(v, sort_keys=True) if isinstance(v, dict) else v for v in row)


def apply(ctx: IngestContext, event_key: str, resp: TBAResponse) -> ApplyResult:
    if not resp.ok:
        return ApplyResult.skipped(resp.status)
    data = resp.data if isinstance(resp.data, list) else []
    rows = [match_row(m) for m in data if m.get("key") and m.get("event_key") == event_key]

    existing: Dict[str, Tuple[Any, ...]] = {
        r[0]: _fingerprint(r)
        for r in ctx.db.fetchall(f"SELECT {', '.join(COLUMNS)} FROM event_matches WHERE event_key = %s", (event_key,))
    }
    if not rows and existing:
        log.warning("%s: TBA returned no matches but %d are stored; keeping them", event_key, len(existing))
        return ApplyResult.skipped("empty_payload")

    changed = [r for r in rows if existing.get(r[0]) != _fingerprint(r)]
    new_keys = {r[0] for r in rows}
    removed = [k for k in existing if k not in new_keys]

    with ctx.db.transaction() as cur:
        if changed:
            payload = [
                tuple(Json(v) if i == _BREAKDOWN_IDX and v is not None else v for i, v in enumerate(r))
                for r in changed
            ]
            upsert(cur, "event_matches", COLUMNS, payload, conflict=["match_key"])
        if removed:
            cur.execute("DELETE FROM event_matches WHERE match_key = ANY(%s)", (removed,))
        ctx.tba.save_etag(cur, resp)
    if changed or removed:
        log.info("%s: %d match(es) changed, %d removed", event_key, len(changed), len(removed))
    return ApplyResult(changed=bool(changed or removed), rows=len(changed) + len(removed))
