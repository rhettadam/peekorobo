"""Per-season Insights: match records, team leaders, places, and prediction splits."""

from __future__ import annotations

import time
from collections import defaultdict

from sqlalchemy import text
from sqlalchemy.orm import Session

from data.models.insights_overview import _banner_kind
from query.season_insights import (
    AllianceInsightRow,
    CountryInsightRow,
    GroupStats,
    MatchInsightRow,
    OriginRow,
    PredBucket,
    PredSummary,
    SeasonInsightsResponse,
    SeasonPredictionStats,
    SeasonTeamPoint,
    TeamMetricRow,
    UpsetInsightRow,
)

TOP_N = 100
MIN_RECORD_MATCHES = 10
MIN_PRED_MATCHES = 8
SKIP_EVENT_TYPES = {"Offseason", "Preseason"}
_CACHE_TTL_SEC = 900.0
_cache: dict[int, tuple[float, SeasonInsightsResponse]] = {}

_MATCH_SQL = """
SELECT
  m.match_key,
  m.event_key,
  COALESCE(e.name, m.event_key) AS event_name,
  COALESCE(e.event_type, '') AS event_type,
  e.week,
  COALESCE(NULLIF(e.country, ''), 'Unknown') AS country,
  COALESCE(NULLIF(e.district_abbrev, ''), NULLIF(e.district_key, '')) AS district,
  COALESCE(m.comp_level, '') AS comp_level,
  m.match_number,
  m.set_number,
  m.red_teams,
  m.blue_teams,
  m.red_score,
  m.blue_score,
  m.winning_alliance,
  m.red_win_prob,
  CASE
    WHEN jsonb_typeof(m.score_breakdown->'red') = 'object' THEN
      COALESCE(NULLIF(m.score_breakdown->'red'->>'foulPoints', '')::float, 0)
      + COALESCE(NULLIF(m.score_breakdown->'red'->>'adjustPoints', '')::float, 0)
    ELSE NULL
  END AS red_foul,
  CASE
    WHEN jsonb_typeof(m.score_breakdown->'blue') = 'object' THEN
      COALESCE(NULLIF(m.score_breakdown->'blue'->>'foulPoints', '')::float, 0)
      + COALESCE(NULLIF(m.score_breakdown->'blue'->>'adjustPoints', '')::float, 0)
    ELSE NULL
  END AS blue_foul
FROM event_matches m
JOIN events e ON e.event_key = m.event_key
WHERE m.event_key LIKE :prefix
  AND m.red_score IS NOT NULL
  AND m.blue_score IS NOT NULL
  AND (
    m.red_score > 0
    OR m.blue_score > 0
    OR m.winning_alliance IN ('red', 'blue')
  )
"""

_TEAM_SQL = """
SELECT
  e.team_number,
  e.ace,
  e.auto,
  e.teleop,
  e.endgame,
  e.wins,
  e.losses,
  e.ties,
  COALESCE(NULLIF(t.country, ''), 'Unknown') AS country,
  td.abbreviation AS district_key
FROM team_epas e
LEFT JOIN teams t ON t.team_number = e.team_number
LEFT JOIN team_districts td ON td.team_number = e.team_number AND td.year = e.year
WHERE e.year = :year
  AND e.ace IS NOT NULL
"""


def _teams(raw: str | None) -> list[int]:
    out: list[int] = []
    for token in (raw or "").split(","):
        digits = ""
        for ch in token.strip():
            if not ch.isdigit():
                break
            digits += ch
        if digits:
            out.append(int(digits))
    return out


def _label(comp_level: str, set_number: int | None, match_number: int | None) -> str:
    level = (comp_level or "qm").lower()
    num = int(match_number or 0)
    set_no = int(set_number or 0)
    if level == "qm":
        return f"QM{num}"
    if level == "f":
        return f"F{num}"
    prefix = {"ef": "EF", "qf": "QF", "sf": "SF"}.get(level, level.upper())
    return f"{prefix}{set_no}-{num}" if set_no else f"{prefix}{num}"


def _nofoul(score: int, foul: float | None) -> float | None:
    if foul is None:
        return None
    if foul < 0 or foul > score:
        return None
    return float(score) - float(foul)


def _pct(correct: int, total: int) -> float | None:
    return round(100.0 * correct / total, 2) if total else None


def _median(values: list[float]) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2


def _top(rows: list, key, n: int = TOP_N, reverse: bool = True):
    return sorted(rows, key=key, reverse=reverse)[:n]


def _bucket_add(store: dict, label: str, correct: bool, brier: float | None) -> None:
    row = store[label]
    row[0] += 1
    row[1] += 1 if correct else 0
    if brier is not None:
        row[2] += brier
        row[3] += 1


def _buckets(store: dict, min_total: int = 1, limit: int | None = None) -> list[PredBucket]:
    rows: list[PredBucket] = []
    for label, (total, correct, brier_sum, brier_n) in store.items():
        if total < min_total:
            continue
        rows.append(
            PredBucket(
                label=label,
                correct=correct,
                total=total,
                pct=_pct(correct, total),
                brier=round(brier_sum / brier_n, 4) if brier_n else None,
            )
        )
    rows.sort(key=lambda row: (-row.total, row.label))
    if limit is not None:
        rows = rows[:limit]
    return rows


def get_season_insights(db: Session, year: int) -> SeasonInsightsResponse:
    now = time.monotonic()
    cached = _cache.get(year)
    if cached and now - cached[0] < _CACHE_TTL_SEC:
        return cached[1]
    payload = _compute(db, year)
    _cache[year] = (now, payload)
    return payload


def _compute(db: Session, year: int) -> SeasonInsightsResponse:
    match_rows = db.execute(text(_MATCH_SQL), {"prefix": f"{year}%"}).all()
    team_rows = db.execute(text(_TEAM_SQL), {"year": year}).all()
    award_rows = db.execute(
        text(
            """
            SELECT a.team_number, a.award_name
            FROM event_awards a
            JOIN events e ON e.event_key = a.event_key
            WHERE a.event_key LIKE :prefix
              AND a.team_number IS NOT NULL
              AND COALESCE(e.event_type, '') NOT IN ('Offseason', 'Preseason')
            """
        ),
        {"prefix": f"{year}%"},
    ).all()

    combined: list[MatchInsightRow] = []
    alliances: list[AllianceInsightRow] = []
    upsets: list[UpsetInsightRow] = []
    foul_data = False

    pred_total = 0
    pred_correct = 0
    pred_brier = 0.0
    pred_upsets = 0
    by_week: dict[str, list] = defaultdict(lambda: [0, 0, 0.0, 0])
    by_country: dict[str, list] = defaultdict(lambda: [0, 0, 0.0, 0])
    by_district: dict[str, list] = defaultdict(lambda: [0, 0, 0.0, 0])
    by_event_type: dict[str, list] = defaultdict(lambda: [0, 0, 0.0, 0])
    by_comp: dict[str, list] = defaultdict(lambda: [0, 0, 0.0, 0])

    team_pred: dict[int, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0])

    official = 0
    for row in match_rows:
        if (row.event_type or "") in SKIP_EVENT_TYPES:
            continue
        red_score = int(row.red_score)
        blue_score = int(row.blue_score)
        red_teams = _teams(row.red_teams)
        blue_teams = _teams(row.blue_teams)
        red_nofoul = _nofoul(red_score, row.red_foul)
        blue_nofoul = _nofoul(blue_score, row.blue_foul)
        if red_nofoul is not None or blue_nofoul is not None:
            foul_data = True
        combined_nofoul = (
            red_nofoul + blue_nofoul if red_nofoul is not None and blue_nofoul is not None else None
        )
        winner = row.winning_alliance if row.winning_alliance in ("red", "blue") else None
        if winner is None and red_score != blue_score:
            winner = "red" if red_score > blue_score else "blue"
        label = _label(row.comp_level, row.set_number, row.match_number)
        match = MatchInsightRow(
            match_key=row.match_key,
            event_key=row.event_key,
            event_name=row.event_name,
            label=label,
            red_teams=red_teams,
            blue_teams=blue_teams,
            red_score=red_score,
            blue_score=blue_score,
            combined=red_score + blue_score,
            margin=abs(red_score - blue_score),
            red_nofoul=red_nofoul,
            blue_nofoul=blue_nofoul,
            combined_nofoul=combined_nofoul,
            winning_alliance=winner,
            red_win_prob=float(row.red_win_prob) if row.red_win_prob is not None else None,
        )
        combined.append(match)
        official += 1

        for color, teams, score, nofoul, opp, won in (
            ("red", red_teams, red_score, red_nofoul, blue_score, winner == "red"),
            ("blue", blue_teams, blue_score, blue_nofoul, red_score, winner == "blue"),
        ):
            alliances.append(
                AllianceInsightRow(
                    match_key=row.match_key,
                    event_key=row.event_key,
                    event_name=row.event_name,
                    label=label,
                    alliance=color,
                    teams=teams,
                    score=score,
                    nofoul=nofoul,
                    opponent_score=opp,
                    won=won,
                )
            )

        prob = match.red_win_prob
        if prob is not None and winner in ("red", "blue"):
            outcome = 1.0 if winner == "red" else 0.0
            favorite = "red" if prob > 0.5 else "blue" if prob < 0.5 else None
            correct = favorite == winner if favorite else False
            brier = (prob - outcome) ** 2
            pred_total += 1
            pred_correct += 1 if correct else 0
            pred_brier += brier
            if favorite and favorite != winner:
                pred_upsets += 1
                upsets.append(
                    UpsetInsightRow(
                        match_key=row.match_key,
                        event_key=row.event_key,
                        event_name=row.event_name,
                        label=label,
                        favorite=favorite,
                        favorite_prob=prob if favorite == "red" else 1.0 - prob,
                        winner=winner,
                        red_teams=red_teams,
                        blue_teams=blue_teams,
                        red_score=red_score,
                        blue_score=blue_score,
                    )
                )

            week_label = "Unscheduled" if row.week is None else f"Week {int(row.week) + 1}"
            _bucket_add(by_week, week_label, correct, brier)
            _bucket_add(by_country, str(row.country or "Unknown"), correct, brier)
            if row.district:
                district = str(row.district)
                if len(district) > 4 and district[:4].isdigit():
                    district = district[4:].upper()
                else:
                    district = district.upper()
                _bucket_add(by_district, district, correct, brier)
            _bucket_add(by_event_type, str(row.event_type or "Unknown"), correct, brier)
            comp = (row.comp_level or "").lower()
            comp_label = {
                "qm": "Quals",
                "ef": "Eighths",
                "qf": "Quarters",
                "sf": "Semis",
                "f": "Finals",
            }.get(comp, "Other")
            _bucket_add(by_comp, comp_label, correct, brier)

            for team in red_teams:
                if 9970 <= team <= 9999:
                    continue
                team_pred[team][0] += 1
                team_pred[team][1] += 1.0 if winner == "red" else 0.0
                team_pred[team][2] += prob
            for team in blue_teams:
                if 9970 <= team <= 9999:
                    continue
                team_pred[team][0] += 1
                team_pred[team][1] += 1.0 if winner == "blue" else 0.0
                team_pred[team][2] += 1.0 - prob

    teams: list[SeasonTeamPoint] = []
    for row in team_rows:
        team = int(row.team_number)
        if 9970 <= team <= 9999:
            continue
        wins = int(row.wins or 0)
        losses = int(row.losses or 0)
        ties = int(row.ties or 0)
        matches = wins + losses + ties
        pred = team_pred.get(team)
        teams.append(
            SeasonTeamPoint(
                team_number=team,
                ace=float(row.ace) if row.ace is not None else None,
                auto=float(row.auto) if row.auto is not None else None,
                teleop=float(row.teleop) if row.teleop is not None else None,
                endgame=float(row.endgame) if row.endgame is not None else None,
                wins=wins,
                losses=losses,
                ties=ties,
                matches=matches,
                win_rate=round(100.0 * (wins + 0.5 * ties) / matches, 2) if matches else None,
                predicted_win_rate=(
                    round(100.0 * pred[2] / pred[0], 2) if pred and pred[0] else None
                ),
                country=row.country,
                district=bool(row.district_key),
            )
        )

    def metric(attr: str) -> list[TeamMetricRow]:
        rows = [
            TeamMetricRow(team_number=t.team_number, value=round(float(getattr(t, attr)), 2))
            for t in teams
            if getattr(t, attr) is not None
        ]
        return _top(rows, key=lambda r: (r.value, -r.team_number))

    record_rows = [t for t in teams if t.matches >= MIN_RECORD_MATCHES]
    most_wins = _top(
        [TeamMetricRow(team_number=t.team_number, value=t.wins, detail=f"{t.wins}-{t.losses}-{t.ties}") for t in record_rows],
        key=lambda r: (r.value, -r.team_number),
    )
    most_losses = _top(
        [TeamMetricRow(team_number=t.team_number, value=t.losses, detail=f"{t.wins}-{t.losses}-{t.ties}") for t in record_rows],
        key=lambda r: (r.value, -r.team_number),
    )
    best_win_rate = _top(
        [
            TeamMetricRow(
                team_number=t.team_number,
                value=t.win_rate or 0,
                detail=f"{t.wins}-{t.losses}-{t.ties}",
            )
            for t in record_rows
            if t.win_rate is not None
        ],
        key=lambda r: (r.value, -r.team_number),
    )

    residuals: list[TeamMetricRow] = []
    for team, (n, wins, pred_sum) in team_pred.items():
        if n < MIN_PRED_MATCHES:
            continue
        actual = 100.0 * wins / n
        predicted = 100.0 * pred_sum / n
        residuals.append(
            TeamMetricRow(
                team_number=team,
                value=round(actual - predicted, 2),
                detail=f"{actual:.1f}% actual, {predicted:.1f}% predicted",
            )
        )

    banners: dict[int, int] = defaultdict(int)
    for team_number, award_name in award_rows:
        if _banner_kind(award_name or ""):
            banners[int(team_number)] += 1

    by_country_teams: dict[str, list[SeasonTeamPoint]] = defaultdict(list)
    for team in teams:
        by_country_teams[team.country or "Unknown"].append(team)
    countries: list[CountryInsightRow] = []
    for country, members in by_country_teams.items():
        if len(members) < 5:
            continue
        ranked = sorted(members, key=lambda t: t.ace or 0, reverse=True)
        top = ranked[:10]
        countries.append(
            CountryInsightRow(
                country=country,
                teams=len(members),
                mean_ace=round(sum(t.ace or 0 for t in top) / len(top), 2),
                top_ace=round(ranked[0].ace or 0, 2),
                best_team=ranked[0].team_number,
            )
        )
    countries.sort(key=lambda row: (-row.mean_ace, row.country))

    best = sorted(teams, key=lambda t: t.ace or 0, reverse=True)[:50]
    origins: dict[str, int] = defaultdict(int)
    for team in best:
        origins[team.country or "Unknown"] += 1

    def group(members: list[SeasonTeamPoint]) -> GroupStats:
        aces = [t.ace for t in members if t.ace is not None]
        rates = [t.win_rate for t in members if t.win_rate is not None]
        return GroupStats(
            teams=len(members),
            mean_ace=round(sum(aces) / len(aces), 2) if aces else None,
            median_ace=round(_median(aces), 2) if aces else None,
            mean_win_rate=round(sum(rates) / len(rates), 2) if rates else None,
        )

    nofoul_matches = [m for m in combined if m.combined_nofoul is not None]
    nofoul_alliances = [a for a in alliances if a.nofoul is not None]
    losing = [a for a in alliances if not a.won and a.score > 0]

    week_order = {f"Week {i}": i for i in range(1, 20)}
    week_buckets = _buckets(by_week)
    week_buckets.sort(key=lambda row: week_order.get(row.label, 99))

    return SeasonInsightsResponse(
        year=year,
        official_matches=official,
        foul_data=foul_data,
        teams=teams,
        combined_scores=_top(combined, key=lambda m: (m.combined, m.margin)),
        combined_scores_nofoul=_top(nofoul_matches, key=lambda m: (m.combined_nofoul or 0, m.margin)),
        alliance_scores=_top(alliances, key=lambda a: (a.score, a.opponent_score)),
        alliance_scores_nofoul=_top(nofoul_alliances, key=lambda a: (a.nofoul or 0, a.score)),
        losing_scores=_top(losing, key=lambda a: (a.score, -a.opponent_score)),
        blowouts=_top([m for m in combined if m.margin > 0], key=lambda m: (m.margin, m.combined)),
        upsets=_top(upsets, key=lambda u: (u.favorite_prob, u.red_score + u.blue_score)),
        auto=metric("auto"),
        teleop=metric("teleop"),
        endgame=metric("endgame"),
        ace=metric("ace"),
        most_wins=most_wins,
        best_win_rate=best_win_rate,
        most_losses=most_losses,
        above_prediction=_top(residuals, key=lambda r: (r.value, -r.team_number)),
        below_prediction=_top(residuals, key=lambda r: (r.value, -r.team_number), reverse=False),
        banners=_top(
            [TeamMetricRow(team_number=t, value=c) for t, c in banners.items()],
            key=lambda r: (r.value, -r.team_number),
        ),
        countries=countries[:TOP_N],
        best_team_origins=[
            OriginRow(country=country, count=count)
            for country, count in sorted(origins.items(), key=lambda kv: (-kv[1], kv[0]))
        ],
        district=group([t for t in teams if t.district]),
        regional=group([t for t in teams if not t.district]),
        predictions=SeasonPredictionStats(
            summary=PredSummary(
                correct=pred_correct,
                total=pred_total,
                pct=_pct(pred_correct, pred_total),
                brier=round(pred_brier / pred_total, 4) if pred_total else None,
                upset_pct=_pct(pred_upsets, pred_total),
            ),
            by_week=week_buckets,
            by_country=_buckets(by_country, min_total=20, limit=16),
            by_district=_buckets(by_district, min_total=10),
            by_event_type=_buckets(by_event_type),
            by_comp_level=_buckets(by_comp),
        ),
    )
