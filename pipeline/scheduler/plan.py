"""Which TBA resources are due, based on each event's phase relative to today.

Intervals are in seconds. A live event's matches are probed every minute (most probes
are 304s); events that finished long ago are never probed by the scheduler (use
``backfill`` for history).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Dict, Iterable, List, Optional

MIN = 60
HOUR = 3600

EVENT_INTERVALS: Dict[str, Dict[str, int]] = {
    "live": {"matches": 1 * MIN, "rankings": 2 * MIN, "alliances": 5 * MIN, "awards": 10 * MIN, "teams": 30 * MIN},
    "soon": {"teams": 3 * HOUR, "matches": 3 * HOUR},
    "upcoming": {"teams": 12 * HOUR},
    "future": {"teams": 24 * HOUR},
    "recent": {"matches": 6 * HOUR, "rankings": 12 * HOUR, "alliances": 12 * HOUR, "awards": 3 * HOUR, "teams": 24 * HOUR},
    "archived": {},
}

SEASON_INTERVALS = {"events": 3 * HOUR, "districts": 24 * HOUR}
SEASON_INTERVALS_QUIET = {"events": 12 * HOUR, "districts": 24 * HOUR}

EVENT_RESOURCES = ("teams", "matches", "rankings", "alliances", "awards")


def _as_date(value: object) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def event_phase(start: object, end: object, today: date) -> str:
    s, e = _as_date(start), _as_date(end)
    if s is None or e is None:
        return "upcoming"
    # One day of slack covers time zones and late-night finals.
    if s - timedelta(days=1) <= today <= e + timedelta(days=1):
        return "live"
    if today < s:
        days = (s - today).days
        if days <= 7:
            return "soon"
        return "upcoming" if days <= 45 else "future"
    return "recent" if (today - e).days <= 14 else "archived"


@dataclass(frozen=True)
class EventState:
    key: str
    start_date: Optional[str]
    end_date: Optional[str]
    team_count: int
    match_count: int


@dataclass(frozen=True)
class DueProbe:
    path: str
    event_key: Optional[str]
    resource: str
    use_etag: bool


def event_path(event_key: str, resource: str) -> str:
    return f"event/{event_key}/{resource}"


def due_event_probes(
    events: Iterable[EventState],
    last_checked: Dict[str, datetime],
    now: datetime,
) -> List[DueProbe]:
    today = now.date()
    probes: List[DueProbe] = []
    for ev in events:
        phase = event_phase(ev.start_date, ev.end_date, today)
        for resource, interval in EVENT_INTERVALS[phase].items():
            path = event_path(ev.key, resource)
            checked = last_checked.get(path)
            if checked is not None and (now - checked).total_seconds() < interval:
                continue
            # TBA does not always change the ETag when a roster or schedule first appears,
            # so ignore it while that data is still missing for an imminent event.
            use_etag = True
            if phase in ("live", "soon"):
                if resource == "teams" and ev.team_count == 0:
                    use_etag = False
                if resource == "matches" and ev.match_count == 0:
                    use_etag = False
            probes.append(DueProbe(path, ev.key, resource, use_etag))
    return probes


def any_live(events: Iterable[EventState], today: date) -> bool:
    return any(event_phase(e.start_date, e.end_date, today) == "live" for e in events)


def seconds_until_next_due(
    events: Iterable[EventState],
    last_checked: Dict[str, datetime],
    now: datetime,
) -> Optional[float]:
    today = now.date()
    soonest: Optional[float] = None
    for ev in events:
        for resource, interval in EVENT_INTERVALS[event_phase(ev.start_date, ev.end_date, today)].items():
            checked = last_checked.get(event_path(ev.key, resource))
            wait = 0.0 if checked is None else interval - (now - checked).total_seconds()
            soonest = wait if soonest is None else min(soonest, wait)
    return None if soonest is None else max(0.0, soonest)
