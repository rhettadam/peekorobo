from typing import List, Optional
from pydantic import BaseModel


class SeasonTeamPoint(BaseModel):
    team_number: int
    ace: Optional[float] = None
    auto: Optional[float] = None
    teleop: Optional[float] = None
    endgame: Optional[float] = None
    wins: int = 0
    losses: int = 0
    ties: int = 0
    matches: int = 0
    win_rate: Optional[float] = None
    predicted_win_rate: Optional[float] = None
    country: Optional[str] = None
    district: bool = False


class MatchInsightRow(BaseModel):
    match_key: str
    event_key: str
    event_name: str
    label: str
    red_teams: List[int]
    blue_teams: List[int]
    red_score: int
    blue_score: int
    combined: int
    margin: int
    red_nofoul: Optional[float] = None
    blue_nofoul: Optional[float] = None
    combined_nofoul: Optional[float] = None
    winning_alliance: Optional[str] = None
    red_win_prob: Optional[float] = None


class AllianceInsightRow(BaseModel):
    match_key: str
    event_key: str
    event_name: str
    label: str
    alliance: str
    teams: List[int]
    score: int
    nofoul: Optional[float] = None
    opponent_score: int
    won: bool


class UpsetInsightRow(BaseModel):
    match_key: str
    event_key: str
    event_name: str
    label: str
    favorite: str
    favorite_prob: float
    winner: str
    red_teams: List[int]
    blue_teams: List[int]
    red_score: int
    blue_score: int


class TeamMetricRow(BaseModel):
    team_number: int
    value: float
    detail: Optional[str] = None


class CountryInsightRow(BaseModel):
    country: str
    teams: int
    mean_ace: float
    top_ace: float
    best_team: int


class OriginRow(BaseModel):
    country: str
    count: int


class GroupStats(BaseModel):
    teams: int
    mean_ace: Optional[float] = None
    median_ace: Optional[float] = None
    mean_win_rate: Optional[float] = None


class PredBucket(BaseModel):
    label: str
    correct: int
    total: int
    pct: Optional[float] = None
    brier: Optional[float] = None


class PredSummary(BaseModel):
    correct: int
    total: int
    pct: Optional[float] = None
    brier: Optional[float] = None
    upset_pct: Optional[float] = None


class SeasonPredictionStats(BaseModel):
    summary: PredSummary
    by_week: List[PredBucket]
    by_country: List[PredBucket]
    by_district: List[PredBucket]
    by_event_type: List[PredBucket]
    by_comp_level: List[PredBucket]


class SeasonInsightsResponse(BaseModel):
    year: int
    official_matches: int
    foul_data: bool
    teams: List[SeasonTeamPoint]
    combined_scores: List[MatchInsightRow]
    combined_scores_nofoul: List[MatchInsightRow]
    alliance_scores: List[AllianceInsightRow]
    alliance_scores_nofoul: List[AllianceInsightRow]
    losing_scores: List[AllianceInsightRow]
    blowouts: List[MatchInsightRow]
    upsets: List[UpsetInsightRow]
    auto: List[TeamMetricRow]
    teleop: List[TeamMetricRow]
    endgame: List[TeamMetricRow]
    ace: List[TeamMetricRow]
    most_wins: List[TeamMetricRow]
    best_win_rate: List[TeamMetricRow]
    most_losses: List[TeamMetricRow]
    above_prediction: List[TeamMetricRow]
    below_prediction: List[TeamMetricRow]
    banners: List[TeamMetricRow]
    countries: List[CountryInsightRow]
    best_team_origins: List[OriginRow]
    district: GroupStats
    regional: GroupStats
    predictions: SeasonPredictionStats


class DistrictRegionalYear(BaseModel):
    year: int
    district_ace: Optional[float] = None
    regional_ace: Optional[float] = None
    district_teams: int = 0
    regional_teams: int = 0
