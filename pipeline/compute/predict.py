"""Match predictions and the compact pre-match array stored in event_matches.pre_match.

pre_match holds 3 values per team slot (red_teams then blue_teams order): auto, teleop, endgame.
ACE is their sum. Predicted alliance scores are the sums of those ACE values.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Tuple

from pipeline.model.rating import Rating

Snapshot = Dict[str, float]
Slot = Tuple[float, float, float]

FIELDS_PER_TEAM = 3
EMPTY_SNAPSHOT: Snapshot = {"a": 0.0, "t": 0.0, "e": 0.0, "ace": 0.0}


@dataclass
class MatchPrediction:
    match_key: str
    p_red: float
    pre_match: List[float]
    teams: Dict[int, Snapshot]
    rp_pred: Optional[List[float]] = None


def snapshot_from_rating(auto: float, teleop: float, endgame: float) -> Snapshot:
    auto, teleop, endgame = float(auto or 0.0), float(teleop or 0.0), float(endgame or 0.0)
    return {"a": auto, "t": teleop, "e": endgame, "ace": auto + teleop + endgame}


def snapshot_from_walk(rating: Rating) -> Snapshot:
    return snapshot_from_rating(rating.auto, rating.teleop, rating.endgame)


def compact_slot(snap: Snapshot) -> Slot:
    return (
        round(float(snap.get("a") or 0.0), 2),
        round(float(snap.get("t") or 0.0), 2),
        round(float(snap.get("e") or 0.0), 2),
    )


def slot_ace(slot: Sequence[float]) -> float:
    return float(slot[0]) + float(slot[1]) + float(slot[2])


class FallbackRatings:
    """Rating for a team with no walk snapshot: its latest earlier event, else last season."""

    def __init__(
        self,
        event_order: Dict[str, Tuple[str, str]],
        event_perf: Dict[int, Dict[str, Snapshot]],
        prior_season: Dict[int, Snapshot],
    ):
        self.event_order = event_order
        self.event_perf = event_perf
        self.prior_season = prior_season

    def get(self, team_number: int, event_key: str) -> Snapshot:
        perfs = self.event_perf.get(team_number)
        if perfs:
            current = self.event_order.get(event_key, ("", event_key))
            earlier = [
                (self.event_order.get(ek, ("", ek)), ek)
                for ek in perfs
                if ek != event_key and self.event_order.get(ek, ("", ek)) < current
            ]
            if earlier:
                return perfs[max(earlier)[1]]
        return self.prior_season.get(team_number, EMPTY_SNAPSHOT)


def predict_match(
    match_key: str,
    event_key: str,
    red: List[int],
    blue: List[int],
    snapshots: Optional[Dict[int, Rating]],
    fallback: FallbackRatings,
) -> MatchPrediction:
    snapshots = snapshots or {}
    teams: Dict[int, Snapshot] = {}
    for tn in red + blue:
        if tn in teams:
            continue
        if tn in snapshots:
            teams[tn] = snapshot_from_walk(snapshots[tn])
        else:
            teams[tn] = fallback.get(tn, event_key)
    red_slots = [compact_slot(teams[tn]) for tn in red]
    blue_slots = [compact_slot(teams[tn]) for tn in blue]
    red_ace = sum(map(slot_ace, red_slots))
    blue_ace = sum(map(slot_ace, blue_slots))
    # The season walk overwrites this with the model's win probability. This fallback is only
    # for a match the walk did not see.
    total = red_ace + blue_ace
    p_red = 0.5 if total == 0 else red_ace / total
    pre_match = [v for slot in red_slots + blue_slots for v in slot]
    return MatchPrediction(match_key, round(p_red, 4), pre_match, teams)
