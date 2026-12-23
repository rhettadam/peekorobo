"""Tick / loop / backfill orchestration."""

from __future__ import annotations

import time
from collections import defaultdict
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Callable, Dict, Iterable, List, Optional, Set

from pipeline.compute.load import year_range
from pipeline.compute.season import ComputeStats, SeasonComputer
from pipeline.config import Settings
from pipeline.db.conn import Database, execute_values
from pipeline.ingest import alliances, awards, matches, rankings, season, teams
from pipeline.ingest.common import ApplyResult, IngestContext
from pipeline.log import get_logger
from pipeline.scheduler.plan import (
    EVENT_RESOURCES,
    SEASON_INTERVALS,
    SEASON_INTERVALS_QUIET,
    DueProbe,
    EventState,
    any_live,
    due_event_probes,
    event_path,
    event_phase,
    seconds_until_next_due,
)
from pipeline.tba.client import TBAClient, TBAResponse

log = get_logger(__name__)

APPLY: Dict[str, Callable[[IngestContext, str, TBAResponse], ApplyResult]] = {
    "teams": teams.apply,
    "matches": matches.apply,
    "rankings": rankings.apply,
    "alliances": alliances.apply,
    "awards": awards.apply,
}


@dataclass
class TickResult:
    probes: int = 0
    changed: int = 0
    live: bool = False
    next_due: Optional[float] = None
    computed: List[ComputeStats] = field(default_factory=list)


@dataclass
class _Changes:
    match_events: Dict[int, Set[str]] = field(default_factory=lambda: defaultdict(set))
    roster_years: Set[int] = field(default_factory=set)
    resources: int = 0

    def years(self) -> Set[int]:
        return set(self.match_events) | self.roster_years


class Pipeline:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.db = Database(settings)
        self.tba = TBAClient(self.db, settings.tba_keys)
        self.ctx = IngestContext(self.db, self.tba)
        self.computers: Dict[int, SeasonComputer] = {}
        self._current_season: Optional[int] = None
        self._season_checked_at = 0.0

    def close(self) -> None:
        self.db.close()

    # ---- helpers ---------------------------------------------------------

    def current_season(self) -> int:
        if self._current_season is None or time.time() - self._season_checked_at > 3600:
            status = self.tba.status()
            if status and status.get("current_season"):
                self._current_season = int(status["current_season"])
                if status.get("is_datafeed_down"):
                    log.warning("TBA reports its FIRST datafeed is down")
            elif self._current_season is None:
                self._current_season = datetime.now(timezone.utc).year
            self._season_checked_at = time.time()
        return self._current_season

    def computer(self, year: int) -> SeasonComputer:
        if year not in self.computers:
            self.computers[year] = SeasonComputer(self.db, self.settings, year)
        return self.computers[year]

    def _last_checked(self) -> Dict[str, datetime]:
        return {p: t for p, t in self.db.fetchall("SELECT path, checked_at FROM tba_etags WHERE checked_at IS NOT NULL")}

    def _event_states(self, years: Iterable[int]) -> List[EventState]:
        out: List[EventState] = []
        for y in sorted(set(years)):
            rows = self.db.fetchall(
                """
                SELECT e.event_key, e.start_date, e.end_date,
                       (SELECT COUNT(*) FROM event_teams t WHERE t.event_key = e.event_key),
                       (SELECT COUNT(*) FROM event_matches m WHERE m.event_key = e.event_key)
                FROM events e WHERE e.event_key >= %s AND e.event_key < %s
                """,
                year_range(y),
            )
            out += [EventState(k, sd, ed, int(tc), int(mc)) for k, sd, ed, tc, mc in rows]
        return out

    def _record(self, results: List[tuple]) -> None:
        """results: (path, status, changed). Failed probes are not marked checked, so they retry next tick."""
        paths = sorted({path for path, status, _ in results if status in ("ok", "not_modified", "missing")})
        if not paths:
            return
        with self.db.transaction() as cur:
            execute_values(
                cur,
                """
                INSERT INTO tba_etags (path, etag, fetched_at, checked_at) VALUES %s
                ON CONFLICT (path) DO UPDATE SET checked_at = EXCLUDED.checked_at
                """,
                [(p,) for p in paths],
                template="(%s, NULL, NULL, now())",
            )

    def _fetch_apply(self, probes: List[DueProbe], changes: _Changes) -> List[tuple]:
        """Fetch with a bounded in-flight window (payloads can be large) and apply on this thread."""
        recorded: List[tuple] = []
        window = max(1, self.settings.tba_workers * 2)
        with ThreadPoolExecutor(max_workers=self.settings.tba_workers) as pool:
            pending: List[tuple[DueProbe, Future]] = []
            queue = list(probes)
            while queue or pending:
                while queue and len(pending) < window:
                    p = queue.pop(0)
                    pending.append((p, pool.submit(self.tba.get, p.path, p.use_etag)))
                probe, fut = pending.pop(0)
                resp = fut.result()
                result = ApplyResult.skipped(resp.status)
                if resp.ok and probe.event_key:
                    try:
                        result = APPLY[probe.resource](self.ctx, probe.event_key, resp)
                    except Exception:
                        log.exception("applying %s failed", probe.path)
                        recorded.append((probe.path, "error", False))
                        continue
                if result.changed and probe.event_key:
                    changes.resources += 1
                    year = int(probe.event_key[:4])
                    if probe.resource == "matches":
                        changes.match_events[year].add(probe.event_key)
                    elif probe.resource == "teams":
                        changes.roster_years.add(year)
                recorded.append((probe.path, resp.status, result.changed))
        return recorded

    def _sync_season(self, year: int, last: Dict[str, datetime], force: bool, busy: bool,
                     with_districts: bool, use_etag: bool = True) -> List[tuple]:
        intervals = SEASON_INTERVALS if busy else SEASON_INTERVALS_QUIET
        now = datetime.now(timezone.utc)
        recorded = []

        def due(path: str, kind: str) -> bool:
            checked = last.get(path)
            return force or checked is None or (now - checked).total_seconds() >= intervals[kind]

        path = f"events/{year}"
        if due(path, "events"):
            resp = self.tba.get(path, use_etag=use_etag)
            result = season.apply_events(self.ctx, year, resp)
            recorded.append((path, resp.status, result.changed))

        path = f"districts/{year}"
        if with_districts and due(path, "districts"):
            resp = self.tba.get(path, use_etag=False)
            team_resps = {}
            history_chains = []
            seen_abbr = set()
            for district in (resp.data or []) if resp.ok else []:
                if not isinstance(district, dict) or not district.get("key"):
                    continue
                dk = district["key"]
                dpath = f"district/{dk}/teams/keys"
                dresp = self.tba.get(dpath, use_etag=False)
                team_resps[dk] = dresp
                recorded.append((dpath, dresp.status, False))
                abbr = (district.get("abbreviation") or "").strip().lower()
                if abbr and abbr not in seen_abbr:
                    seen_abbr.add(abbr)
                    hist = self.tba.get(f"district/{abbr}/history", use_etag=False)
                    if hist.ok and isinstance(hist.data, list):
                        history_chains.append(hist.data)
            fetched = [team_resps.get(dk) for dk in season.district_keys(resp)]
            replace = bool(fetched) and all(item is not None and item.ok and item.data for item in fetched)
            dres = season.apply_season_districts(self.ctx, year, resp, team_resps, history_chains, replace)
            self._district_years.add(year if dres.changed else None)
            self._district_years.discard(None)
            recorded.append((path, resp.status, dres.changed))
        return recorded

    def _recompute(self, changes: _Changes, full: bool = False, cascade_until: Optional[int] = None) -> List[ComputeStats]:
        """Recompute changed seasons; a season whose final ratings moved re-seeds the next one."""
        if cascade_until is None:
            cascade_until = self.current_season()
        todo = set(changes.years())
        out = []
        while todo:
            year = min(todo)
            todo.discard(year)
            changed = None if full and year in changes.years() else changes.match_events.get(year, set())
            stats = self.computer(year).recompute(changed)
            log.info("compute %s", stats.summary())
            out.append(stats)
            if stats.rows_written.get("team_epas") and year + 1 <= cascade_until:
                self.computer(year + 1).invalidate_prior_season()
                todo.add(year + 1)
        return out

    def _tba_delta(self, baseline: tuple) -> tuple:
        return tuple(a - b for a, b in zip(self.tba.stats.snapshot(), baseline))

    # ---- entry points ----------------------------------------------------

    def tick(self) -> TickResult:
        started = datetime.now(timezone.utc)
        baseline = self.tba.stats.snapshot()
        current = self.current_season()
        years = [current - 1, current]
        changes = _Changes()
        self._district_years = set()
        result = TickResult()

        last = self._last_checked()
        states = self._event_states(years)
        today = started.date()
        recorded: List[tuple] = []
        for y in years:
            busy = any(
                event_phase(e.start_date, e.end_date, today) in ("live", "soon")
                for e in states if e.key.startswith(str(y))
            )
            recorded += self._sync_season(y, last, force=False, busy=busy, with_districts=True)
        if any(changed for _, _, changed in recorded):
            states = self._event_states(years)

        probes = due_event_probes(states, last, started)
        recorded += self._fetch_apply(probes, changes)
        self._record(recorded)
        result.probes = len(recorded)
        result.changed = changes.resources

        changes.roster_years.update(self._district_years)
        result.computed = self._recompute(changes)
        requests, not_modified, errors = self._tba_delta(baseline)

        now = datetime.now(timezone.utc)
        last = self._last_checked()
        result.live = any_live(states, now.date())
        result.next_due = seconds_until_next_due(states, last, now)
        log.info(
            "tick: %d probe(s), %d changed, live=%s, TBA %d req / %d not-modified / %d errors",
            result.probes, result.changed, result.live, requests, not_modified, errors,
        )
        return result

    def run(self, max_seconds: float, min_sleep: float = 20.0, max_sleep: float = 60.0) -> None:
        """Tick repeatedly while any event is live, then exit (cron starts the next run)."""
        deadline = time.monotonic() + max_seconds
        while True:
            result = self.tick()
            if not result.live:
                log.info("no live events; exiting loop")
                return
            sleep_for = min(max_sleep, max(min_sleep, result.next_due or max_sleep))
            if time.monotonic() + sleep_for >= deadline:
                log.info("loop time budget reached; exiting")
                return
            time.sleep(sleep_for)

    def backfill(self, years: Iterable[int], resources: Iterable[str], use_etag: bool, compute: bool) -> None:
        # districts is a season resource. A districts-only backfill skips event probes.
        resources = [r for r in resources if r in EVENT_RESOURCES]
        current = self.current_season()
        baseline = self.tba.stats.snapshot()
        changes = _Changes()
        self._district_years = set()
        for year in years:
            recorded = self._sync_season(year, {}, force=True, busy=False,
                                         with_districts=True, use_etag=use_etag)
            keys = [k for (k,) in self.db.fetchall(
                "SELECT event_key FROM events WHERE event_key >= %s AND event_key < %s ORDER BY event_key",
                year_range(year),
            )]
            probes = [DueProbe(event_path(k, r), k, r, use_etag) for k in keys for r in resources]
            log.info("backfill %d: %d event(s) x %d resource(s)", year, len(keys), len(resources))
            before = changes.resources
            recorded += self._fetch_apply(probes, changes)
            self._record(recorded)
            log.info("backfill %d ingested: %d resource(s) changed", year, changes.resources - before)
        changes.roster_years.update(self._district_years)
        if compute:
            changes.roster_years.update(years)
            self._recompute(changes, full=True)
        elif changes.roster_years:
            self._recompute(changes, full=True)
        requests, not_modified, _ = self._tba_delta(baseline)
        log.info("backfill done: %d resource(s) changed (%d requests, %d not modified)",
                 changes.resources, requests, not_modified)

    def recompute(self, years: Iterable[int], cascade: bool = True) -> None:
        """Full rebuild of the given seasons, then any later seasons whose seeds changed (if cascade)."""
        changes = _Changes()
        changes.roster_years.update(years)
        until = self.current_season() if cascade else max(changes.roster_years)
        self._recompute(changes, full=True, cascade_until=until)
