// TypeScript types mirroring the Pydantic response schemas in peekorobo-api/query/*.py.
// Keep these in sync with the backend.

// ---- Teams (query/teams.py) ----
export interface TeamData {
  team_number: number;
  nickname: string;
  city: string;
  state_prov: string;
  country: string;
  website: string | null;
  district_key?: string | null;
  team_colors?: Record<string, unknown> | null;
}

export interface TeamResponse {
  team_info: TeamData[];
  next: number | null;
}

// ---- Team performance / EPA (query/team_epas.py) ----
export interface EventPerfEntry {
  // The pipeline stores per-event perf objects as free-form JSON.
  event_key?: string;
  ace?: number | null;
  auto?: number | null;
  teleop?: number | null;
  endgame?: number | null;
  [key: string]: unknown;
}

export interface TeamPerfInfo {
  year: number;
  ace: number | null;
  auto: number | null;
  teleop: number | null;
  endgame: number | null;
  wins: number | null;
  losses: number | null;
  ties: number | null;
  event_perf?: EventPerfEntry[] | null;
  rank_global?: number | null;
  rank_country?: number | null;
  rank_state?: number | null;
  rank_district?: number | null;
  count_global?: number | null;
  count_country?: number | null;
  count_state?: number | null;
  count_district?: number | null;
  district_key?: string | null;
}

export interface SeasonDistrict {
  key: string;
  abbreviation: string;
  display_name: string;
  district_id: string;
  aliases: string[];
}

export interface SeasonDistrictsResponse {
  year: number;
  districts: SeasonDistrict[];
}

export interface TeamPerfResponse {
  team_number: number;
  team_perfs: TeamPerfInfo[];
}

export interface TeamPerfListResponse {
  team_perfs: TeamPerfResponse[];
  next: number | null;
}

// ---- Events (query/events.py) ----
export interface EventMetaInfo {
  name: string;
  start_date: string; // ISO datetime
  end_date: string;
  event_type: string;
}

export interface LocationInfo {
  city: string;
  state_prov: string;
  country: string;
}

export interface EventData {
  event_key: string;
  event_data: EventMetaInfo;
  location_info: LocationInfo;
  website: string | null;
  webcast_type: string | null;
  webcast_channel: string | null;
  week?: number | null;
  district_key?: string | null;
  district_name?: string | null;
}

export interface EventResponse {
  events: EventData[];
  next: string | null;
}

export interface EventKeysResponse {
  year: number;
  keys: string[];
}

// ---- Event data (event_teams / matches / rankings / awards / perfs) ----
export interface EventTeamEntry {
  team_number: number;
  nickname: string;
  city: string;
  state_prov: string;
  country: string;
}

export interface EventTeamsResponse {
  event_key: string;
  teams: EventTeamEntry[];
}

export interface MatchResponse {
  match_key: string;
  comp_level: string;
  match_number: number;
  set_number: number;
  red_teams: number[];
  blue_teams: number[];
  red_score: number;
  blue_score: number;
  winning_alliance: string;
  youtube_key?: string | null;
  predicted_time?: number | null;
  red_win_prob?: number | null;
  blue_win_prob?: number | null;
  red_predicted_score?: number | null;
  blue_predicted_score?: number | null;
  /** Compact pre-match team payloads: a=auto, t=teleop, e=endgame, ace=sum */
  pre_match_teams?: Record<string, PreMatchTeamCompact> | null;
  red_rp_probs?: number[] | null;
  blue_rp_probs?: number[] | null;
  red_expected_rp?: number | null;
  blue_expected_rp?: number | null;
  red_bonus_rp?: boolean[] | null;
  blue_bonus_rp?: boolean[] | null;
  red_rp?: number | null;
  blue_rp?: number | null;
  score_breakdown?: Record<string, unknown> | null;
  dq_teams?: number[];
  surrogate_teams?: number[];
}

export interface PreMatchTeamCompact {
  a: number;
  t: number;
  e: number;
  ace: number;
}

export interface EventMatchResponse {
  event_key: string;
  rp_names?: string[];
  matches: MatchResponse[];
}

export interface TeamRankingInfo {
  team_number: number;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  dq: number;
}

export interface EventRankingsResponse {
  event_key: string;
  event_rankings: TeamRankingInfo[];
}

export interface AwardData {
  team_number: number;
  award_name: string;
}

export interface EventAwardsResponse {
  event_key: string;
  teams_and_awards: AwardData[];
}

export interface EventPerfInfo {
  team_number: number;
  event_key: string;
  ace: number | null;
  auto: number | null;
  teleop: number | null;
  endgame: number | null;
}

export interface EventPerfsResponse {
  event_key: string;
  perfs: EventPerfInfo[];
}

// ---- Team awards / events (query/team_awards.py, query/team_events.py) ----
export interface TeamAwardData {
  event_key: string;
  award_name: string;
  /** Display name from events table when available. */
  event_name?: string | null;
}

export interface TeamAwardsResponse {
  team_number: number;
  awards: TeamAwardData[];
}

export interface EventInsightRow {
  event_key: string;
  team_count: number;
  max_ace: number;
  top8_ace: number;
  top24_ace: number;
  mean_ace: number;
  median_ace: number;
  iqr_ace: number;
  std_ace: number;
  /** "event" = per-event ACE; "season" = season totals fallback */
  source?: "event" | "season";
}

export interface EventInsightsResponse {
  year: number;
  events: EventInsightRow[];
}

// ---- Insights overview (career / all-time) ----
export interface InsightsYearPoint {
  year: number;
  team_count: number;
  event_count: number;
  match_count: number;
}

export interface InsightsAccuracyPoint {
  year: number;
  correct: number;
  total: number;
  pct: number | null;
  brier?: number | null;
}

export interface InsightsPredBucket {
  label: string;
  correct: number;
  total: number;
  pct: number | null;
  brier?: number | null;
}

export interface InsightsPredSummary {
  correct: number;
  total: number;
  pct: number | null;
  brier: number | null;
  favorite_win_pct: number | null;
  upset_pct: number | null;
}

export interface InsightsPredictionStats {
  summary: InsightsPredSummary;
  by_year: InsightsAccuracyPoint[];
  by_confidence: InsightsPredBucket[];
  by_comp_level: InsightsPredBucket[];
  by_event_type: InsightsPredBucket[];
}

export interface InsightsLeaderRow {
  team_number: number;
  count: number;
  detail?: string | null;
}

export interface InsightsTeamupRow {
  team_a: number;
  team_b: number;
  count: number;
}

export interface InsightsDistrictRegionalYear {
  year: number;
  district_ace: number | null;
  regional_ace: number | null;
  district_teams: number;
  regional_teams: number;
}

export interface InsightsOverviewResponse {
  years: InsightsYearPoint[];
  prediction_accuracy: InsightsAccuracyPoint[];
  predictions: InsightsPredictionStats;
  blue_banners: InsightsLeaderRow[];
  championship_wins: InsightsLeaderRow[];
  impact_chairmans: InsightsLeaderRow[];
  regional_dcmp_impact: InsightsLeaderRow[];
  regional_wins: InsightsLeaderRow[];
  district_wins: InsightsLeaderRow[];
  division_wins: InsightsLeaderRow[];
  woodie_flowers: InsightsLeaderRow[];
  einstein_appearances: InsightsLeaderRow[];
  einstein_streaks: InsightsLeaderRow[];
  event_teamups: InsightsTeamupRow[];
  einstein_teamups: InsightsTeamupRow[];
  district_regional?: InsightsDistrictRegionalYear[];
  totals: {
    seasons: number;
    events: number;
    matches: number;
    blue_banners: number;
    predicted_matches: number;
    teams_latest: number;
  };
}

export interface SeasonTeamPoint {
  team_number: number;
  ace: number | null;
  auto: number | null;
  teleop: number | null;
  endgame: number | null;
  wins: number;
  losses: number;
  ties: number;
  matches: number;
  win_rate: number | null;
  predicted_win_rate: number | null;
  country: string | null;
  district: boolean;
}

export interface MatchInsightRow {
  match_key: string;
  event_key: string;
  event_name: string;
  label: string;
  red_teams: number[];
  blue_teams: number[];
  red_score: number;
  blue_score: number;
  combined: number;
  margin: number;
  red_nofoul: number | null;
  blue_nofoul: number | null;
  combined_nofoul: number | null;
  winning_alliance: string | null;
  red_win_prob: number | null;
}

export interface AllianceInsightRow {
  match_key: string;
  event_key: string;
  event_name: string;
  label: string;
  alliance: string;
  teams: number[];
  score: number;
  nofoul: number | null;
  opponent_score: number;
  won: boolean;
}

export interface UpsetInsightRow {
  match_key: string;
  event_key: string;
  event_name: string;
  label: string;
  favorite: string;
  favorite_prob: number;
  winner: string;
  red_teams: number[];
  blue_teams: number[];
  red_score: number;
  blue_score: number;
}

export interface TeamMetricRow {
  team_number: number;
  value: number;
  detail?: string | null;
}

export interface CountryInsightRow {
  country: string;
  teams: number;
  mean_ace: number;
  top_ace: number;
  best_team: number;
}

export interface SeasonInsightsResponse {
  year: number;
  official_matches: number;
  foul_data: boolean;
  teams: SeasonTeamPoint[];
  combined_scores: MatchInsightRow[];
  combined_scores_nofoul: MatchInsightRow[];
  alliance_scores: AllianceInsightRow[];
  alliance_scores_nofoul: AllianceInsightRow[];
  losing_scores: AllianceInsightRow[];
  blowouts: MatchInsightRow[];
  upsets: UpsetInsightRow[];
  auto: TeamMetricRow[];
  teleop: TeamMetricRow[];
  endgame: TeamMetricRow[];
  ace: TeamMetricRow[];
  most_wins: TeamMetricRow[];
  best_win_rate: TeamMetricRow[];
  most_losses: TeamMetricRow[];
  above_prediction: TeamMetricRow[];
  below_prediction: TeamMetricRow[];
  banners: TeamMetricRow[];
  countries: CountryInsightRow[];
  best_team_origins: { country: string; count: number }[];
  district: { teams: number; mean_ace: number | null; median_ace: number | null; mean_win_rate: number | null };
  regional: { teams: number; mean_ace: number | null; median_ace: number | null; mean_win_rate: number | null };
  predictions: {
    summary: {
      correct: number;
      total: number;
      pct: number | null;
      brier: number | null;
      upset_pct: number | null;
    };
    by_week: InsightsPredBucket[];
    by_country: InsightsPredBucket[];
    by_district: InsightsPredBucket[];
    by_event_type: InsightsPredBucket[];
    by_comp_level: InsightsPredBucket[];
  };
}

export interface TeamEventsResponse {
  team_number: number;
  events: string[];
}

export interface TeamMatchRating {
  match_key: string;
  event_key: string;
  comp_level: string;
  match_number: number;
  set_number: number;
  played: boolean;
  a?: number | null;
  t?: number | null;
  e?: number | null;
  ace?: number | null;
}

export interface TeamMatchRatingsResponse {
  team_number: number;
  year: number;
  matches: TeamMatchRating[];
}

// ---- Map (query/map.py) ----
export interface MapTeam {
  team_number: number;
  nickname: string | null;
  city: string | null;
  state_prov: string | null;
  country: string | null;
  district_key?: string | null;
  postal_code?: string | null;
  lat: number;
  lng: number;
}

export interface MapTeamsResponse {
  year: number;
  count: number;
  teams: MapTeam[];
}

export interface MapEvent {
  event_key: string;
  name: string | null;
  city: string | null;
  state_prov: string | null;
  country: string | null;
  district_key?: string | null;
  lat: number;
  lng: number;
  event_type: string | null;
  week: number | null;
  start_date: string | null;
  end_date: string | null;
}

export interface MapEventsResponse {
  year: number;
  count: number;
  events: MapEvent[];
}

// ---- Season game info (query/frc_games.py) ----
export interface FrcGameInfo {
  year: number;
  name: string | null;
  video: string | null;
  logo: string | null;
  manual: string | null;
  summary: string | null;
}

export interface FrcGamesResponse {
  games: FrcGameInfo[];
}

// ---- Accounts / auth (query/auth.py) ----
export interface AuthUser {
  id: number;
  username: string;
  email: string | null;
  role: string | null;
  team: string | null;
  bio: string | null;
  avatar_key: string | null;
  color: string | null;
  followers_count: number;
  following_count: number;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface PublicProfileResponse {
  user: AuthUser;
  favorite_teams: string[];
  favorite_events: string[];
  is_following: boolean;
  is_self: boolean;
}

export interface FollowStatusResponse {
  username: string;
  is_following: boolean;
  followers_count: number;
  following_count: number;
}

export interface UserSummary {
  id: number;
  username: string;
  avatar_key: string | null;
  team?: string | null;
  role?: string | null;
}

export interface UserListResponse {
  users: UserSummary[];
}

export interface ApiKeyResponse {
  api_key: string | null;
}

export interface RegisterPayload {
  username: string;
  password: string;
  email?: string | null;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface UpdateProfilePayload {
  username?: string;
  email?: string | null;
  password?: string;
  role?: string;
  team?: string;
  bio?: string;
  avatar_key?: string;
  color?: string;
}

// ---- Favorites (query/favorites.py) ----
export type FavoriteItemType = "team" | "event";

export interface FavoritesResponse {
  teams: string[];
  events: string[];
}

export interface FavoriteStatusResponse {
  item_type: FavoriteItemType;
  item_key: string;
  favorited: boolean;
  count: number;
}

export interface FavoriterUser {
  id: number;
  username: string;
  avatar_key?: string | null;
}

export interface FavoriteItemDetailResponse {
  item_type: FavoriteItemType;
  item_key: string;
  count: number;
  users: FavoriterUser[];
}

export interface FavoriteCountsResponse {
  item_type: FavoriteItemType;
  counts: Record<string, number>;
}

// ---- Search index (/search/index) ----
export interface SearchTeamEntry {
  nickname: string;
  last_year: number | null;
}

export type TeamSearchIndex = Record<string, SearchTeamEntry>;
export type EventSearchIndex = Record<string, string>;

export interface SearchIndexResponse {
  teams: TeamSearchIndex;
  events: EventSearchIndex;
}

// ---- Team notables (query/notables.py): Hall of Fame + World Champions ----
export interface TeamNotable {
  category: string;
  label: string;
  years: number[];
  /** Impact/Hall of Fame reveal video (Hall of Fame only). */
  video: string | null;
}

export interface TeamNotablesResponse {
  team_number: number;
  notables: TeamNotable[];
}

// ---- Games (/games/h2h, /games/predictor) ----
export interface H2HTeamInfo {
  team_number: number;
  nickname: string;
  city?: string;
  state_prov?: string;
  country?: string;
  district_key?: string | null;
  team_colors?: Record<string, unknown> | null;
  ace?: number | null;
  wins?: number | null;
  losses?: number | null;
  ties?: number | null;
  rank_global?: number | null;
}

export interface H2HMatch {
  match_key: string;
  event_key: string;
  event_name?: string | null;
  year: number;
  week?: number | null;
  comp_level: string;
  match_number: number;
  set_number: number;
  red_teams: number[];
  blue_teams: number[];
  red_score: number;
  blue_score: number;
  winning_alliance: string;
  relation: "together" | "against" | string;
  a_alliance: "red" | "blue" | string;
  b_alliance: "red" | "blue" | string;
  youtube_key?: string | null;
  red_win_prob?: number | null;
  blue_win_prob?: number | null;
}

export interface H2HTogetherStats {
  matches: number;
  wins: number;
  losses: number;
  ties: number;
  win_pct?: number | null;
  avg_score?: number | null;
  avg_opp_score?: number | null;
  avg_margin?: number | null;
}

export interface H2HAgainstStats {
  matches: number;
  a_wins: number;
  b_wins: number;
  ties: number;
  a_win_pct?: number | null;
  avg_a_score?: number | null;
  avg_b_score?: number | null;
  avg_margin?: number | null;
}

export interface H2HYearSlice {
  year: number;
  together: number;
  against: number;
  together_wins: number;
  a_wins: number;
  b_wins: number;
}

export interface H2HResponse {
  team_a: H2HTeamInfo;
  team_b: H2HTeamInfo;
  year?: number | null;
  events_shared: number;
  together: H2HTogetherStats;
  against: H2HAgainstStats;
  by_year: H2HYearSlice[];
  matches: H2HMatch[];
}

export interface PredictorMatch {
  match_key: string;
  event_key: string;
  event_name: string;
  year: number;
  week?: number | null;
  event_type?: string | null;
  comp_level: string;
  match_number: number;
  set_number: number;
  red_teams: number[];
  blue_teams: number[];
  red_score: number;
  blue_score: number;
  winning_alliance: string;
  red_win_prob?: number | null;
  blue_win_prob?: number | null;
  red_predicted_score?: number | null;
  blue_predicted_score?: number | null;
}

export interface PredictorMatchesResponse {
  year: number;
  event_key?: string | null;
  event_name?: string | null;
  nicknames: Record<string, string>;
  matches: PredictorMatch[];
}
