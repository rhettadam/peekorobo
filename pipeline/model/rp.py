"""Bonus ranking-point probabilities (2016+), walked match by match through a season.

Each team carries, per bonus RP, a deviation from the season's base rate. An alliance's
probability of earning the RP is ``base + sum(team deviations)``, so a team's rating reads as
its share of the probability (``base / 3 + deviation``). After every played qualification match
each team on the alliance moves a fraction of the error toward the outcome; the fraction starts
large and shrinks as the team plays more matches. A team's first deviation is seeded from its
pre-match ACE relative to the field, so strong teams start ahead before their first match.
Pure functions and state only; no I/O.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

# Score-breakdown flag per bonus RP, in TBA's rp order for the season.
RP_KEYS: Dict[int, Tuple[str, ...]] = {
    2016: ("teleopDefensesBreached", "teleopTowerCaptured"),
    2017: ("rotorRankingPointAchieved", "kPaRankingPointAchieved"),
    2018: ("autoQuestRankingPoint", "faceTheBossRankingPoint"),
    2019: ("completeRocketRankingPoint", "habDockingRankingPoint"),
    2020: ("shieldEnergizedRankingPoint", "shieldOperationalRankingPoint"),
    2021: ("shieldEnergizedRankingPoint", "shieldOperationalRankingPoint"),
    2022: ("cargoBonusRankingPoint", "hangarBonusRankingPoint"),
    2023: ("sustainabilityBonusAchieved", "activationBonusAchieved"),
    2024: ("melodyBonusAchieved", "ensembleBonusAchieved"),
    2025: ("autoBonusAchieved", "coralBonusAchieved", "bargeBonusAchieved"),
    2026: ("energizedAchieved", "superchargedAchieved", "traversalAchieved"),
}


def rp_keys(year: int) -> Tuple[str, ...]:
    return RP_KEYS.get(year, ())


def win_rp(year: int) -> int:
    return 3 if year >= 2025 else 2


def rp_flags(year: int, breakdown: object, color: str) -> Optional[Tuple[bool, ...]]:
    """The alliance's earned bonus RPs from TBA's score breakdown, or None if not reported."""
    keys = rp_keys(year)
    if not keys or not isinstance(breakdown, dict):
        return None
    side = breakdown.get(color)
    if not isinstance(side, dict):
        return None
    values = [side.get(k) for k in keys]
    if any(v is None for v in values):
        return None
    return tuple(bool(v) for v in values)


@dataclass(frozen=True)
class RPParams:
    seed_scale: float = 0.75     # how far ACE (relative to the field) moves a team's starting share
    learning_scale: float = 1.0  # multiplies the per-match learning rate
    prior_mean: float = 0.3      # base rate before any match of the season is played
    prior_weight: float = 30.0   # alliances' worth of confidence in prior_mean
    p_min: float = 0.01
    p_max: float = 0.99


def _learning_rate(matches_played: int) -> float:
    """Fast for a team's first matches, settling after about a dozen."""
    return 2 / 3 * min(0.5, max(0.3, 0.5 - 0.2 / 6 * (matches_played - 6)))


class RPModel:
    def __init__(self, year: int, params: RPParams = RPParams()):
        self.year = year
        self.params = params
        self.n = len(rp_keys(year))
        self._dev: Dict[int, List[float]] = {}
        self._played: Dict[int, int] = defaultdict(int)
        self._outcomes = [params.prior_mean * params.prior_weight] * self.n
        self._alliances = params.prior_weight
        self._ace_sum = 0.0
        self._ace_n = 0

    @property
    def enabled(self) -> bool:
        return self.n > 0

    def base(self) -> List[float]:
        return [s / self._alliances for s in self._outcomes]

    def _deviation(self, team: int, ace: Optional[float]) -> List[float]:
        dev = self._dev.get(team)
        if dev is None:
            ratio = 1.0
            if ace is not None and self._ace_n and self._ace_sum > 0:
                ratio = min(3.0, max(0.0, ace / (self._ace_sum / self._ace_n)))
            share = self.params.seed_scale * (ratio - 1.0)
            dev = [share * b / 3 for b in self.base()]
            self._dev[team] = dev
        return dev

    def _raw(self, teams: Sequence[int], aces: Sequence[Optional[float]]) -> List[float]:
        devs = [self._deviation(t, a) for t, a in zip(teams, aces)]
        return [b + sum(d[k] for d in devs) for k, b in enumerate(self.base())]

    def predict(self, teams: Sequence[int], aces: Sequence[Optional[float]]) -> List[float]:
        lo, hi = self.params.p_min, self.params.p_max
        return [min(hi, max(lo, p)) for p in self._raw(teams, aces)]

    def observe_aces(self, aces: Sequence[Optional[float]]) -> None:
        for a in aces:
            if a is not None and a > 0:
                self._ace_sum += a
                self._ace_n += 1

    def update(self, teams: Sequence[int], aces: Sequence[Optional[float]], flags: Sequence[bool]) -> None:
        raw = self._raw(teams, aces)
        size = max(1, len(teams))
        for t in dict.fromkeys(teams):
            rate = self.params.learning_scale * _learning_rate(self._played[t])
            dev = self._dev[t]
            for k in range(self.n):
                dev[k] += rate * (float(flags[k]) - raw[k]) / size
            self._played[t] += 1
        for k in range(self.n):
            self._outcomes[k] += float(flags[k])
        self._alliances += 1

    def team_shares(self) -> Dict[int, Tuple[float, ...]]:
        """Each team's current share of every bonus RP's probability (base / 3 + deviation)."""
        base = self.base()
        return {
            t: tuple(base[k] / 3 + dev[k] for k in range(self.n))
            for t, dev in self._dev.items()
            if self._played[t] > 0
        }


_LEVEL_ORDER = {"qm": 0, "ef": 1, "qf": 2, "sf": 3, "f": 4}


def match_sort_key(m: dict) -> Tuple[int, int, int]:
    return (_LEVEL_ORDER.get(m.get("comp_level") or "qm", 9), m.get("set_number") or 0, m.get("match_number") or 0)


def is_played(m: dict) -> bool:
    red, blue = m["alliances"]["red"]["score"], m["alliances"]["blue"]["score"]
    return red is not None and blue is not None and red >= 0 and blue >= 0


@dataclass
class SeasonRP:
    predictions: Dict[str, List[float]]          # qual match key -> red probs then blue probs
    shares: Dict[int, Tuple[float, ...]]          # team -> share of each bonus RP


def walk_season(
    year: int,
    events_in_order: Sequence[Tuple[str, Sequence[dict]]],
    alliance_teams,
    team_aces,
    params: RPParams = RPParams(),
) -> SeasonRP:
    """events_in_order: (event_key, matches) chronologically.
    alliance_teams(match, color) -> team numbers; team_aces(match_key, teams) -> pre-match ACE per team."""
    model = RPModel(year, params)
    out: Dict[str, List[float]] = {}
    if not model.enabled:
        return SeasonRP(out, {})
    for _, matches in events_in_order:
        quals = sorted((m for m in matches if (m.get("comp_level") or "qm") == "qm"), key=match_sort_key)
        for m in quals:
            red, blue = alliance_teams(m, "red"), alliance_teams(m, "blue")
            if not red or not blue:
                continue
            red_aces, blue_aces = team_aces(m["key"], red), team_aces(m["key"], blue)
            out[m["key"]] = model.predict(red, red_aces) + model.predict(blue, blue_aces)
            model.observe_aces(list(red_aces) + list(blue_aces))
            if not is_played(m):
                continue
            red_flags = rp_flags(year, m.get("score_breakdown"), "red")
            blue_flags = rp_flags(year, m.get("score_breakdown"), "blue")
            if red_flags is not None:
                model.update(red, red_aces, red_flags)
            if blue_flags is not None:
                model.update(blue, blue_aces, blue_flags)
    return SeasonRP(out, model.team_shares())
