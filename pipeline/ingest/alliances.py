"""event/{key}/alliances -> events.alliances (one compact JSON array per event)."""

from __future__ import annotations

import json
from typing import Any, List, Optional

from psycopg2.extras import Json

from pipeline.ingest.common import ApplyResult, IngestContext
from pipeline.tba.client import TBAResponse

_STATUS_KEYS = ("level", "status", "record", "double_elim_round")


def compact(alliances: Any) -> Optional[List[dict]]:
    """Keep picks, declines, backup, name and the playoff outcome; drop TBA's verbose status detail."""
    if not isinstance(alliances, list) or not alliances:
        return None
    out = []
    for a in alliances:
        if not isinstance(a, dict):
            continue
        item: dict = {"picks": list(a.get("picks") or [])}
        if a.get("name"):
            item["name"] = a["name"]
        if a.get("declines"):
            item["declines"] = list(a["declines"])
        backup = a.get("backup")
        if isinstance(backup, dict) and (backup.get("in") or backup.get("out")):
            item["backup"] = {"in": backup.get("in"), "out": backup.get("out")}
        status = a.get("status")
        if isinstance(status, dict):
            kept = {k: status[k] for k in _STATUS_KEYS if status.get(k) is not None}
            if kept:
                item["status"] = kept
        out.append(item)
    return out or None


def apply(ctx: IngestContext, event_key: str, resp: TBAResponse) -> ApplyResult:
    if not resp.ok:
        return ApplyResult.skipped(resp.status)
    new = compact(resp.data)
    row = ctx.db.fetchone("SELECT alliances FROM events WHERE event_key = %s", (event_key,))
    if row is None:
        return ApplyResult.skipped("unknown_event")
    old = row[0]
    if new is None and old:
        return ApplyResult.skipped("empty_payload")
    changed = json.dumps(new, sort_keys=True) != json.dumps(old, sort_keys=True)
    with ctx.db.transaction() as cur:
        if changed:
            cur.execute("UPDATE events SET alliances = %s WHERE event_key = %s",
                        (Json(new) if new is not None else None, event_key))
        ctx.tba.save_etag(cur, resp)
    return ApplyResult(changed=changed, rows=1 if changed else 0)
