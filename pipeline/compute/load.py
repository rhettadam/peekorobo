"""Season inputs for the ACE walk, read from Postgres (no TBA calls)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Tuple

from pipeline.db.conn import Database
from pipeline.tba.keys import team_number


def year_range(year: int) -> Tuple[str, str]:
    """Bounds for `key >= lo AND key < hi`: every event/match key starts with its year."""
    return str(year), str(year + 1)


@dataclass(frozen=True)
class EventMeta:
    key: str
    start_date: Optional[str]
    end_date: Optional[str]
    week: Optional[int]

    @property
    def order(self) -> Tuple[str, str]:
        return (self.start_date or "", self.key)


@dataclass
class PriorSeasonTeam:
    auto: float
    teleop: float
    endgame: float
    ace: float


@dataclass
class TeamMeta:
    country: str
    state_prov: str
    district_key: Optional[str]
    district_name: Optional[str]


def load_events(db: Database, year: int) -> Dict[str, EventMeta]:
    rows = db.fetchall(
        "SELECT event_key, start_date, end_date, week FROM events WHERE event_key >= %s AND event_key < %s",
        year_range(year),
    )
    return {
        k: EventMeta(k, str(sd) if sd else None, str(ed) if ed else None, w)
        for k, sd, ed, w in rows
    }


def csv_team_keys(csv: Optional[str]) -> List[str]:
    """'254,1678,498B' -> ['frc254', 'frc1678', 'frc498B']."""
    if not csv:
        return []
    return [f"frc{t.strip()}" for t in csv.split(",") if t.strip()]


_MATCH_SQL = """
    SELECT match_key, event_key, comp_level, set_number, match_number,
           red_teams, blue_teams, red_score, blue_score, winning_alliance, score_breakdown
    FROM event_matches
"""


def _match_dict(row: tuple) -> dict:
    (key, event_key, comp, set_no, match_no, red_csv, blue_csv,
     red_score, blue_score, winner, breakdown) = row
    if isinstance(breakdown, str):
        try:
            breakdown = json.loads(breakdown)
        except ValueError:
            breakdown = None
    return {
        "key": key,
        "event_key": event_key,
        "comp_level": comp or "qm",
        "set_number": set_no or 0,
        "match_number": match_no or 0,
        "winning_alliance": winner or "",
        "alliances": {
            "red": {"team_keys": csv_team_keys(red_csv), "score": -1 if red_score is None else red_score},
            "blue": {"team_keys": csv_team_keys(blue_csv), "score": -1 if blue_score is None else blue_score},
        },
        "score_breakdown": breakdown,
    }


def load_matches(db: Database, year: int, event_keys: Optional[Iterable[str]] = None) -> Dict[str, List[dict]]:
    if event_keys is None:
        rows = db.fetchall(_MATCH_SQL + " WHERE event_key >= %s AND event_key < %s", year_range(year))
    else:
        keys = list(event_keys)
        if not keys:
            return {}
        rows = db.fetchall(_MATCH_SQL + " WHERE event_key = ANY(%s)", (keys,))
    out: Dict[str, List[dict]] = {}
    for row in rows:
        m = _match_dict(row)
        out.setdefault(m["event_key"], []).append(m)
    return out


def load_rosters(db: Database, year: int) -> Dict[int, List[str]]:
    """team_number -> event keys the team is registered for this season."""
    out: Dict[int, List[str]] = {}
    for tn, ek in db.fetchall(
        "SELECT team_number, event_key FROM event_teams WHERE event_key >= %s AND event_key < %s",
        year_range(year),
    ):
        out.setdefault(int(tn), []).append(ek)
    return out


def load_season_ratings(db: Database, year: int) -> Dict[int, PriorSeasonTeam]:
    rows = db.fetchall(
        "SELECT team_number, auto, teleop, endgame, ace"
        " FROM team_epas WHERE year = %s",
        (year,),
    )
    return {
        int(tn): PriorSeasonTeam(*(float(v or 0.0) for v in vals))
        for tn, *vals in rows
    }


def carry_priors(season: Dict[int, PriorSeasonTeam]) -> Dict[str, Tuple[float, ...]]:
    """Last season's phase ratings, keyed by TBA team key."""
    out: Dict[str, Tuple[float, ...]] = {}
    for tn, t in season.items():
        if t.auto == 0.0 and t.teleop == 0.0 and t.endgame == 0.0:
            continue
        out[f"frc{tn}"] = (t.auto, t.teleop, t.endgame)
    return out


def load_experience(db: Database, year: int) -> Dict[int, int]:
    """Seasons of experience including this one (earlier team_epas seasons + 1)."""
    rows = db.fetchall(
        "SELECT team_number, COUNT(DISTINCT year) FROM team_epas WHERE year < %s GROUP BY team_number",
        (year,),
    )
    return {int(tn): int(n) + 1 for tn, n in rows}


def load_team_meta(db: Database, team_numbers: Iterable[int]) -> Dict[int, TeamMeta]:
    rows = db.fetchall(
        """
        SELECT t.team_number, t.country, t.state_prov, t.district_key,
               COALESCE(d.display_name, d.name)
        FROM teams t
        LEFT JOIN districts d ON (
            CASE WHEN t.district_key ~ '^[0-9]{4}[a-zA-Z]+$'
                 THEN UPPER(SUBSTRING(t.district_key FROM 5))
                 ELSE UPPER(TRIM(t.district_key))
            END
        ) = d.district_key
        WHERE t.team_number = ANY(%s)
        """,
        (list(team_numbers),),
    )
    return {
        int(tn): TeamMeta((c or "").lower(), (s or "").lower(), dk, dn)
        for tn, c, s, dk, dn in rows
    }


@dataclass
class MatchIndex:
    """Per-event match lists with a version that bumps whenever an event is reloaded."""

    matches: Dict[str, List[dict]] = field(default_factory=dict)
    versions: Dict[str, int] = field(default_factory=dict)

    def replace(self, event_key: str, matches: List[dict]) -> None:
        self.matches[event_key] = matches
        self.versions[event_key] = self.versions.get(event_key, 0) + 1

    def drop(self, event_key: str) -> None:
        self.matches.pop(event_key, None)
        self.versions.pop(event_key, None)


def team_numbers_in(match: dict, color: str) -> List[int]:
    """Team numbers in alliance order (one per slot; a B-team maps to its main number)."""
    out = []
    for key in match["alliances"][color]["team_keys"]:
        tn = team_number(key)
        if tn:
            out.append(tn)
    return out
