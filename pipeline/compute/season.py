"""Recompute one season's ratings, ranks, predictions, and ranking-point odds."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional, Set, Tuple

from pipeline.compute import load
from pipeline.compute.load import MatchIndex, team_numbers_in
from pipeline.compute.predict import FallbackRatings, MatchPrediction, predict_match, snapshot_from_rating
from pipeline.compute.ranks import RankInput, Ranks, compute_ranks
from pipeline.compute.write import SeasonWriter, TeamSeasonRow
from pipeline.config import Settings
from pipeline.db.conn import Database
from pipeline.log import get_logger
from pipeline.model.rating import (
    EventRating,
    SeasonRating,
    WalkResult,
    match_order,
    rating_z,
    season_score_stats,
    walk_season,
)
from pipeline.model.rp import SeasonRP, walk_season as walk_rp
from pipeline.tba.keys import team_number

log = get_logger(__name__)


@dataclass
class ComputeStats:
    year: int
    events_simulated: int = 0
    events_reused: int = 0
    rows_written: Dict[str, int] = field(default_factory=dict)
    seconds: float = 0.0

    def summary(self) -> str:
        writes = ", ".join(f"{k}={v}" for k, v in self.rows_written.items() if v) or "no changes"
        return (
            f"{self.year}: walked {self.events_simulated} event(s); "
            f"wrote {writes} in {self.seconds:.1f}s"
        )


class SeasonComputer:
    """Stateful per year so a long-running worker reuses loaded matches."""

    def __init__(self, db: Database, settings: Settings, year: int):
        self.db = db
        self.settings = settings
        self.year = year
        self.index: Optional[MatchIndex] = None
        self.writer = SeasonWriter(db, year)
        self._history: Optional[Dict[int, List[float]]] = None

    def invalidate_prior_season(self) -> None:
        """Last season's ratings changed; rebuild the carry history on the next recompute."""
        self._history = None

    def _refresh_matches(self, changed_events: Optional[Set[str]]) -> None:
        if self.index is None or changed_events is None:
            self.index = MatchIndex()
            for ek, matches in load.load_matches(self.db, self.year).items():
                self.index.replace(ek, matches)
            return
        reloaded = load.load_matches(self.db, self.year, changed_events)
        for ek in changed_events:
            if ek in reloaded:
                self.index.replace(ek, reloaded[ek])
            else:
                self.index.drop(ek)

    def _prior_history(self) -> Dict[int, List[float]]:
        """Up to three prior seasons of normalized ratings, newest first."""
        if self._history is not None:
            return self._history
        history: Dict[int, List[float]] = {}
        for year in range(self.year - 1, self.year - 4, -1):
            if year < 2002 or year == 2021:
                continue
            ratings = load.load_season_ratings(self.db, year)
            if not ratings:
                continue
            matches = [m for ms in load.load_matches(self.db, year).values() for m in ms]
            mean, sd = season_score_stats(matches)
            for tn, rating in ratings.items():
                history.setdefault(tn, []).append(rating_z(rating.ace, mean, sd))
        self._history = history
        return history

    def recompute(self, changed_events: Optional[Set[str]] = None) -> ComputeStats:
        """changed_events=None reloads every match of the season; otherwise only those events."""
        t0 = time.perf_counter()
        stats = ComputeStats(self.year)
        events = load.load_events(self.db, self.year)
        self._refresh_matches(changed_events)
        assert self.index is not None

        ordered = []
        for ek, matches in self.index.matches.items():
            start = events[ek].start_date if ek in events else ""
            for match in matches:
                ordered.append((match_order(match, start or ""), match))
        ordered.sort(key=lambda item: item[0])
        result = walk_season(self.year, [m for _, m in ordered], self._prior_history())
        stats.events_simulated = len(result.events)

        rosters = load.load_rosters(self.db, self.year)
        _add_unregistered_players(rosters, result)
        seasons = self._team_seasons(rosters, result)
        ranks = compute_ranks(
            [RankInput(tn, s.rating.ace, s.rating.wins + s.rating.losses + s.rating.ties) for tn, s in seasons.items()],
            load.load_team_meta(self.db, self.year, seasons.keys()),
        )
        for tn, s in seasons.items():
            s.ranks = ranks.get(tn, Ranks())

        predictions = self._predictions(events, seasons, result)
        rp = self._rp(events, predictions)
        for p in predictions:
            p.rp_pred = rp.predictions.get(p.match_key)
        for tn, s in seasons.items():
            s.rp = rp.shares.get(tn)
        stats.rows_written = self.writer.write(seasons=list(seasons.values()), predictions=predictions)
        stats.seconds = time.perf_counter() - t0
        return stats

    def _team_seasons(self, rosters: Dict[int, List[str]], result: WalkResult) -> Dict[int, TeamSeasonRow]:
        fallback_to_prior = self.year >= datetime.now(timezone.utc).year
        prior = load.load_season_ratings(self.db, self.year - 1) if fallback_to_prior else {}
        seasons: Dict[int, TeamSeasonRow] = {}
        for tn, event_keys in rosters.items():
            played: List[Tuple[str, EventRating]] = []
            for ek in event_keys:
                rating = result.events.get(ek, {}).get(tn)
                if rating is not None and rating.match_count > 0:
                    played.append((ek, rating))
            current = result.season.get(tn)
            wins, losses, ties = result.records.get(tn, (0, 0, 0))
            if current is None and fallback_to_prior and tn in prior:
                p = prior[tn]
                season = SeasonRating(p.auto, p.teleop, p.endgame, p.ace, 0, 0, 0)
            elif current is None:
                season = SeasonRating()
            else:
                season = SeasonRating(current.auto, current.teleop, current.endgame, current.ace, wins, losses, ties)
            seasons[tn] = TeamSeasonRow(team_number=tn, rating=season, events=played)
        return seasons

    def _predictions(
        self,
        events: Dict[str, object],
        seasons: Dict[int, TeamSeasonRow],
        result: WalkResult,
    ) -> List[MatchPrediction]:
        assert self.index is not None
        event_order = {ek: e.order for ek, e in events.items()}  # type: ignore[attr-defined]
        event_perf = {
            tn: {ek: snapshot_from_rating(r.auto, r.teleop, r.endgame) for ek, r in s.events}
            for tn, s in seasons.items()
            if s.events
        }
        prior_rows = load.load_season_ratings(self.db, self.year - 1)
        prior = {tn: snapshot_from_rating(p.auto, p.teleop, p.endgame) for tn, p in prior_rows.items()}
        fallback = FallbackRatings(event_order, event_perf, prior)
        out: List[MatchPrediction] = []
        for ek, matches in self.index.matches.items():
            for m in matches:
                snaps = result.snapshots.get(m["key"])
                pred = predict_match(
                    m["key"], ek,
                    team_numbers_in(m, "red"), team_numbers_in(m, "blue"),
                    snaps, fallback,
                )
                if m["key"] in result.win_prob:
                    pred.p_red = round(result.win_prob[m["key"]], 4)
                out.append(pred)
        return out

    def _rp(self, events, predictions: List[MatchPrediction]) -> SeasonRP:
        assert self.index is not None
        snaps = {p.match_key: p.teams for p in predictions}

        def team_aces(match_key: str, teams: List[int]) -> List[Optional[float]]:
            t = snaps.get(match_key, {})
            return [t[tn].get("ace") if tn in t else None for tn in teams]

        ordered = sorted(
            self.index.matches.items(),
            key=lambda kv: events[kv[0]].order if kv[0] in events else ("", kv[0]),
        )
        return walk_rp(self.year, ordered, team_numbers_in, team_aces, self.settings.rp)


def _add_unregistered_players(rosters: Dict[int, List[str]], result: WalkResult) -> None:
    for ek, ratings in result.events.items():
        for tn, rating in ratings.items():
            if rating.match_count <= 0:
                continue
            keys = rosters.setdefault(tn, [])
            if ek not in keys:
                keys.append(ek)
