from datetime import date, datetime, timedelta, timezone

from pipeline.scheduler.plan import (
    EventState,
    any_live,
    due_event_probes,
    event_phase,
    seconds_until_next_due,
)

TODAY = date(2027, 3, 6)
NOW = datetime(2027, 3, 6, 18, 0, tzinfo=timezone.utc)


def d(offset: int) -> str:
    return (TODAY + timedelta(days=offset)).isoformat()


def test_event_phases():
    assert event_phase(d(0), d(2), TODAY) == "live"
    assert event_phase(d(1), d(3), TODAY) == "live"  # day-before slack
    assert event_phase(d(-4), d(-1), TODAY) == "live"  # day-after slack
    assert event_phase(d(5), d(7), TODAY) == "soon"
    assert event_phase(d(30), d(32), TODAY) == "upcoming"
    assert event_phase(d(90), d(92), TODAY) == "future"
    assert event_phase(d(-12), d(-10), TODAY) == "recent"
    assert event_phase(d(-60), d(-58), TODAY) == "archived"
    assert event_phase(None, None, TODAY) == "upcoming"


def test_live_event_probes_everything_when_never_checked():
    ev = EventState("2027live", d(0), d(2), team_count=40, match_count=80)
    probes = due_event_probes([ev], {}, NOW)
    assert {p.resource for p in probes} == {"matches", "rankings", "alliances", "awards", "teams"}
    assert all(p.use_etag for p in probes)


def test_intervals_respected():
    ev = EventState("2027live", d(0), d(2), team_count=40, match_count=80)
    last = {
        "event/2027live/matches": NOW - timedelta(seconds=30),
        "event/2027live/rankings": NOW - timedelta(seconds=130),
        "event/2027live/alliances": NOW - timedelta(seconds=60),
        "event/2027live/awards": NOW - timedelta(seconds=60),
        "event/2027live/teams": NOW - timedelta(seconds=60),
    }
    assert [p.resource for p in due_event_probes([ev], last, NOW)] == ["rankings"]
    assert seconds_until_next_due([ev], last, NOW) == 0
    last["event/2027live/rankings"] = NOW - timedelta(seconds=10)
    assert due_event_probes([ev], last, NOW) == []
    assert seconds_until_next_due([ev], last, NOW) == 30


def test_archived_events_never_probed():
    ev = EventState("2026old", d(-100), d(-98), team_count=40, match_count=80)
    assert due_event_probes([ev], {}, NOW) == []
    assert seconds_until_next_due([ev], {}, NOW) is None


def test_missing_roster_or_schedule_bypasses_etag():
    ev = EventState("2027soon", d(3), d(5), team_count=0, match_count=0)
    probes = {p.resource: p for p in due_event_probes([ev], {}, NOW)}
    assert set(probes) == {"teams", "matches"}
    assert not probes["teams"].use_etag
    assert not probes["matches"].use_etag

    far = EventState("2027far", d(100), d(102), team_count=0, match_count=0)
    assert all(p.use_etag for p in due_event_probes([far], {}, NOW))


def test_any_live():
    assert any_live([EventState("a", d(0), d(1), 0, 0)], TODAY)
    assert not any_live([EventState("a", d(20), d(21), 0, 0)], TODAY)
