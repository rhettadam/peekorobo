from typing import Any, Optional, List, Dict, Sequence, Tuple
from sqlalchemy import Text, INT, REAL, select, or_, case
from sqlalchemy.dialects.postgresql import ARRAY, DOUBLE_PRECISION, JSONB
from sqlalchemy.orm import Mapped, mapped_column, Session
from data.db import Base
from data.models.events import Events
from data.models.event_teams import EventTeams
from query.event_matches import (
    EventMatchesRequest,
    EventMatchResponse,
    MatchResponse,
    TeamMatchRating,
    TeamMatchRatingsResponse,
)


FIELDS_PER_TEAM = 3  # pre_match slots: (auto, teleop, endgame) per team, red then blue


def _team_in_list(team: int) -> List:
    """Team number (or its B robot, e.g. 498B) in either comma-separated alliance list."""
    pattern = rf"(^|,){int(team)}B?(,|$)"
    return [EventMatch.red_teams.op("~")(pattern), EventMatch.blue_teams.op("~")(pattern)]


def _team_tokens(s: Optional[str]) -> List[str]:
    return [t.strip() for t in (s or "").split(",") if t.strip()]


def _team_num(token: str) -> Optional[int]:
    """'498B' -> 498."""
    digits = ""
    for ch in token:
        if not ch.isdigit():
            break
        digits += ch
    return int(digits) if digits else None


def _parse_team_list(s: Optional[str]) -> List[int]:
    return [n for n in (_team_num(t) for t in _team_tokens(s)) if n is not None]


def _expand_slot(slot: Sequence[Optional[float]]) -> Optional[Dict[str, float]]:
    a, t, e = (float(v) if v is not None else None for v in slot)
    if a is None or t is None or e is None:
        return None
    return {"a": round(a, 2), "t": round(t, 2), "e": round(e, 2), "ace": round(a + t + e, 2)}


def expand_pre_match(
    red_teams: Optional[str], blue_teams: Optional[str], pre_match: Optional[Sequence[Optional[float]]]
) -> Tuple[Optional[Dict[str, Dict[str, float]]], Optional[float], Optional[float]]:
    """Compact pre_match array -> ({team: {a,t,e,ace}}, red predicted score, blue predicted score)."""
    if not pre_match:
        return None, None, None
    red, blue = _team_tokens(red_teams), _team_tokens(blue_teams)
    teams: Dict[str, Dict[str, float]] = {}
    totals = [0.0, 0.0]
    for i, token in enumerate(red + blue):
        slot = pre_match[i * FIELDS_PER_TEAM:(i + 1) * FIELDS_PER_TEAM]
        if len(slot) < FIELDS_PER_TEAM:
            break
        rating = _expand_slot(slot)
        if rating is None:
            continue
        totals[0 if i < len(red) else 1] += rating["ace"]
        num = _team_num(token)
        if num is not None and (token.isdigit() or str(num) not in teams):
            teams[str(num)] = rating
    if not teams:
        return None, None, None
    return teams, round(totals[0], 2), round(totals[1], 2)


def team_rating(
    red_teams: Optional[str], blue_teams: Optional[str], pre_match: Optional[Sequence[Optional[float]]], team: int
) -> Optional[Dict[str, float]]:
    """One team's pre-match rating (its first slot) without expanding the other five robots."""
    if not pre_match:
        return None
    tokens = _team_tokens(red_teams) + _team_tokens(blue_teams)
    slots = [i for i, token in enumerate(tokens) if token == str(team)]
    slots = slots or [i for i, token in enumerate(tokens) if _team_num(token) == team]
    if not slots:
        return None
    slot = pre_match[slots[0] * FIELDS_PER_TEAM:(slots[0] + 1) * FIELDS_PER_TEAM]
    return _expand_slot(slot) if len(slot) == FIELDS_PER_TEAM else None


def blue_prob(red_win_prob: Optional[float]) -> Optional[float]:
    return None if red_win_prob is None else 1.0 - red_win_prob


RP_NAMES: Dict[int, List[str]] = {
    2016: ["Breach", "Capture"],
    2017: ["Rotor", "kPa"],
    2018: ["Auto Quest", "Face the Boss"],
    2019: ["Complete Rocket", "HAB Docking"],
    2020: ["Shield Energized", "Shield Operational"],
    2021: ["Shield Energized", "Shield Operational"],
    2022: ["Cargo Bonus", "Hangar Bonus"],
    2023: ["Sustainability", "Activation"],
    2024: ["Melody", "Ensemble"],
    2025: ["Auto", "Coral", "Barge"],
    2026: ["Energized", "Supercharged", "Traversal"],
}

# Score-breakdown flags, same order as RP_NAMES.
RP_KEYS: Dict[int, tuple] = {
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


def _year(event_key: str) -> int:
    return int(event_key[:4]) if event_key[:4].isdigit() else 0


def split_rp(rp_pred: Optional[Sequence[Optional[float]]]) -> Tuple[Optional[List[float]], Optional[List[float]]]:
    """rp_pred array (red's probabilities then blue's) -> (red, blue)."""
    if not rp_pred or len(rp_pred) % 2 or any(v is None for v in rp_pred):
        return None, None
    half = len(rp_pred) // 2
    return [round(float(v), 4) for v in rp_pred[:half]], [round(float(v), 4) for v in rp_pred[half:]]


def expected_rp(year: int, win_prob: Optional[float], rp_probs: Optional[List[float]]) -> Optional[float]:
    if win_prob is None or rp_probs is None:
        return None
    return round((3 if year >= 2025 else 2) * win_prob + sum(rp_probs), 3)


def actual_bonus_rp(year: int, breakdown: object, color: str) -> Optional[List[bool]]:
    keys = RP_KEYS.get(year, ())
    if not keys or not isinstance(breakdown, dict):
        return None
    side = breakdown.get(color)
    if not isinstance(side, dict):
        return None
    values = [side.get(k) for k in keys]
    if any(v is None for v in values):
        return None
    return [bool(v) for v in values]


def actual_rp_total(breakdown: object, color: str) -> Optional[int]:
    if not isinstance(breakdown, dict):
        return None
    side = breakdown.get(color)
    if not isinstance(side, dict) or side.get("rp") is None:
        return None
    try:
        return int(side["rp"])
    except (TypeError, ValueError):
        return None


class EventMatch(Base):
    __tablename__ = "event_matches"

    match_key: Mapped[str] = mapped_column(Text, primary_key=True)
    event_key: Mapped[Optional[str]] = mapped_column(Text)
    comp_level: Mapped[Optional[str]] = mapped_column(Text)
    match_number: Mapped[Optional[int]] = mapped_column(INT)
    set_number: Mapped[Optional[int]] = mapped_column(INT)
    red_teams: Mapped[Optional[str]] = mapped_column(Text)
    blue_teams: Mapped[Optional[str]] = mapped_column(Text)
    red_score: Mapped[Optional[int]] = mapped_column(INT)
    blue_score: Mapped[Optional[int]] = mapped_column(INT)
    winning_alliance: Mapped[Optional[str]] = mapped_column(Text)
    youtube_key: Mapped[Optional[str]] = mapped_column(Text)
    predicted_time: Mapped[Optional[int]] = mapped_column(INT)
    red_win_prob: Mapped[Optional[float]] = mapped_column(DOUBLE_PRECISION)
    dq_teams: Mapped[Optional[str]] = mapped_column(Text)
    surrogate_teams: Mapped[Optional[str]] = mapped_column(Text)
    pre_match: Mapped[Optional[List[float]]] = mapped_column(ARRAY(REAL))
    rp_pred: Mapped[Optional[List[float]]] = mapped_column(ARRAY(REAL))
    score_breakdown: Mapped[Optional[Any]] = mapped_column(JSONB)


def get_event_matches(db: Session, event_key: str, query: EventMatchesRequest) -> EventMatchResponse:
    stmt = select(EventMatch).where(EventMatch.event_key == event_key)
    if query.team_number is not None:
        try:
            team_num = int(query.team_number)
            stmt = stmt.where(or_(*_team_in_list(team_num)))
        except (ValueError, TypeError):
            pass
    if query.match_key is not None:
        stmt = stmt.where(EventMatch.match_key == query.match_key)
    stmt = stmt.order_by(EventMatch.comp_level, EventMatch.set_number, EventMatch.match_number)
    result = db.scalars(stmt)
    rows = result.all()
    year = _year(event_key)
    matches = []
    for r in rows:
        pre_match_teams, red_pred, blue_pred = expand_pre_match(r.red_teams, r.blue_teams, r.pre_match)
        red_rp, blue_rp = split_rp(r.rp_pred)
        blue_win = blue_prob(r.red_win_prob)
        breakdown = r.score_breakdown if isinstance(r.score_breakdown, dict) else None
        matches.append(
            MatchResponse(
                match_key=r.match_key or "",
                comp_level=r.comp_level or "",
                match_number=r.match_number or 0,
                set_number=r.set_number or 0,
                red_teams=_parse_team_list(r.red_teams),
                blue_teams=_parse_team_list(r.blue_teams),
                red_score=r.red_score or 0,
                blue_score=r.blue_score or 0,
                winning_alliance=r.winning_alliance or "",
                youtube_key=r.youtube_key,
                predicted_time=r.predicted_time,
                red_win_prob=r.red_win_prob,
                blue_win_prob=blue_win,
                red_predicted_score=red_pred,
                blue_predicted_score=blue_pred,
                pre_match_teams=pre_match_teams,
                red_rp_probs=red_rp,
                blue_rp_probs=blue_rp,
                red_expected_rp=expected_rp(year, r.red_win_prob, red_rp),
                blue_expected_rp=expected_rp(year, blue_win, blue_rp),
                red_bonus_rp=actual_bonus_rp(year, breakdown, "red"),
                blue_bonus_rp=actual_bonus_rp(year, breakdown, "blue"),
                red_rp=actual_rp_total(breakdown, "red"),
                blue_rp=actual_rp_total(breakdown, "blue"),
                score_breakdown=breakdown,
                dq_teams=_parse_team_list(r.dq_teams),
                surrogate_teams=_parse_team_list(r.surrogate_teams),
            )
        )
    return EventMatchResponse(event_key=event_key, rp_names=RP_NAMES.get(year, []), matches=matches)


def get_team_match_ratings(db: Session, team_number: int, year: int) -> TeamMatchRatingsResponse:
    """Walk-forward ACE components for one team in one season.

    Narrows to the team's events through event_teams (indexed on team_number) before
    touching event_matches, then reads the team's slot from each match's pre_match array.
    """
    team_number = int(team_number)
    team_events = select(EventTeams.event_key).where(
        EventTeams.team_number == team_number,
        EventTeams.event_key >= str(year),
        EventTeams.event_key < str(year + 1),
    )
    level_ord = case(
        (EventMatch.comp_level == "qm", 0),
        (EventMatch.comp_level == "ef", 1),
        (EventMatch.comp_level == "qf", 2),
        (EventMatch.comp_level == "sf", 3),
        (EventMatch.comp_level == "f", 4),
        else_=9,
    )
    stmt = (
        select(
            EventMatch.match_key,
            EventMatch.event_key,
            EventMatch.comp_level,
            EventMatch.match_number,
            EventMatch.set_number,
            EventMatch.red_score,
            EventMatch.blue_score,
            EventMatch.winning_alliance,
            EventMatch.red_teams,
            EventMatch.blue_teams,
            EventMatch.pre_match,
        )
        .select_from(EventMatch)
        .outerjoin(Events, Events.event_key == EventMatch.event_key)
        .where(
            EventMatch.event_key.in_(team_events),
            or_(*_team_in_list(team_number)),
            EventMatch.pre_match.is_not(None),
        )
        .order_by(
            Events.start_date.nulls_last(),
            EventMatch.event_key,
            level_ord,
            EventMatch.set_number,
            EventMatch.match_number,
        )
    )
    matches: List[TeamMatchRating] = []
    for row in db.execute(stmt).all():
        compact = team_rating(row.red_teams, row.blue_teams, row.pre_match, team_number)
        if not compact:
            continue
        played = (
            (row.red_score or 0) > 0
            or (row.blue_score or 0) > 0
            or (row.winning_alliance or "") in ("red", "blue")
        )
        matches.append(
            TeamMatchRating(
                match_key=row.match_key or "",
                event_key=row.event_key or "",
                comp_level=row.comp_level or "",
                match_number=row.match_number or 0,
                set_number=row.set_number or 0,
                played=played,
                a=compact.get("a"),
                t=compact.get("t"),
                e=compact.get("e"),
                ace=compact.get("ace"),
            )
        )
    return TeamMatchRatingsResponse(team_number=team_number, year=year, matches=matches)
