from pydantic import BaseModel
from typing import Any, Optional, List, Dict

class PreMatchTeamCompact(BaseModel):
    a: float
    t: float
    e: float
    ace: float

class EventMatchesRequest(BaseModel):
    match_key : Optional[str] = None
    team_number : Optional[str] = None

class MatchResponse(BaseModel):
    match_key : str
    comp_level : str
    match_number : int
    set_number : int
    red_teams : List[int]
    blue_teams : List[int]
    red_score : int
    blue_score : int
    winning_alliance : str
    youtube_key : Optional[str] = None
    predicted_time : Optional[int] = None
    red_win_prob : Optional[float] = None
    blue_win_prob : Optional[float] = None
    red_predicted_score : Optional[float] = None
    blue_predicted_score : Optional[float] = None
    pre_match_teams : Optional[Dict[str, PreMatchTeamCompact]] = None
    # Qualification matches, 2016+: probability of each bonus RP (order of EventMatchResponse.rp_names)
    red_rp_probs : Optional[List[float]] = None
    blue_rp_probs : Optional[List[float]] = None
    # Expected ranking points: win RP x win probability + bonus RP probabilities
    red_expected_rp : Optional[float] = None
    blue_expected_rp : Optional[float] = None
    # Actual bonus RPs from the score breakdown, same order as rp_names. Null when unreported.
    red_bonus_rp : Optional[List[bool]] = None
    blue_bonus_rp : Optional[List[bool]] = None
    # Total ranking points earned in the match, including the win/tie RP.
    red_rp : Optional[int] = None
    blue_rp : Optional[int] = None
    score_breakdown : Optional[Dict[str, Any]] = None
    dq_teams : List[int] = []
    surrogate_teams : List[int] = []

class EventMatchResponse(BaseModel):
    event_key : str
    rp_names : List[str] = []
    matches : List[MatchResponse]

class TeamMatchRating(BaseModel):
    """One team's compact pre-match snapshot for a single match (no alliance JSON)."""
    match_key: str
    event_key: str
    comp_level: str
    match_number: int
    set_number: int
    played: bool
    a: Optional[float] = None
    t: Optional[float] = None
    e: Optional[float] = None
    ace: Optional[float] = None

class TeamMatchRatingsResponse(BaseModel):
    team_number: int
    year: int
    matches: List[TeamMatchRating]
