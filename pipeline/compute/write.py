"""Diff-based writes for computed season outputs (team_epas + event_matches predictions and RP odds).

The first write for a year loads what is currently stored; after that the writer
diffs against what it last wrote, so a live worker never re-reads its own output.
"""

from __future__ import annotations

import json
import struct
from dataclasses import dataclass, field
from typing import Any, Dict, Hashable, List, Optional, Sequence, Tuple

from psycopg2.extras import Json

from pipeline.compute.load import year_range
from pipeline.compute.predict import MatchPrediction
from pipeline.compute.ranks import Ranks
from pipeline.db.conn import Database
from pipeline.db.upsert import update_from_values, upsert
from pipeline.log import get_logger
from pipeline.model.rating import EventRating, SeasonRating

log = get_logger(__name__)


@dataclass
class TeamSeasonRow:
    team_number: int
    rating: SeasonRating
    events: List[Tuple[str, EventRating]]
    ranks: Ranks = field(default_factory=Ranks)
    rp: Optional[Tuple[float, ...]] = None  # share of each bonus RP's probability (2016+)


def _r(x: Any, nd: int = 2) -> Optional[float]:
    return None if x is None else round(float(x), nd)


def _i(x: Any) -> Optional[int]:
    return None if x is None else int(x)


def _phases(auto: float, teleop: float, endgame: float) -> Tuple[float, float, float, float]:
    a, t, e = _r(auto) or 0.0, _r(teleop) or 0.0, _r(endgame) or 0.0
    return a, t, e, round(a + t + e, 2)


def _event_perf_entries(events: List[Tuple[str, EventRating]]) -> List[dict]:
    out = []
    for ek, r in events:
        auto, teleop, endgame, ace = _phases(r.auto, r.teleop, r.endgame)
        out.append({"event_key": ek, "auto": auto, "teleop": teleop, "endgame": endgame, "ace": ace})
    return out


def _event_perf_fingerprint(entries: Any) -> Tuple:
    if isinstance(entries, str):
        try:
            entries = json.loads(entries)
        except ValueError:
            entries = []
    if not isinstance(entries, list):
        return ()
    return tuple(
        sorted(
            (
                str(e.get("event_key")),
                _r(e.get("auto")), _r(e.get("teleop")), _r(e.get("endgame")), _r(e.get("ace")),
            )
            for e in entries
            if isinstance(e, dict)
        )
    )


def _as_real(v: float) -> float:
    return struct.unpack("f", struct.pack("f", v))[0]


def _pre_match_fingerprint(values: Optional[Sequence[Optional[float]]]) -> Tuple:
    """Compare at REAL (float4) precision, which is what the column keeps."""
    return tuple(None if v is None else _as_real(float(v)) for v in (values or ()))


class SeasonWriter:
    def __init__(self, db: Database, year: int):
        self.db = db
        self.year = year
        self._loaded = False
        self.team_epas: Dict[Hashable, Tuple] = {}
        self.predictions: Dict[Hashable, Tuple] = {}

    @staticmethod
    def _season_fp(ace, auto, tele, end, w, l, t, perf, rp_1, rp_2, rp_3, *ranks) -> Tuple:
        return (
            _r(ace), _r(auto), _r(tele), _r(end),
            _i(w), _i(l), _i(t), _event_perf_fingerprint(perf),
            _r(rp_1, 4), _r(rp_2, 4), _r(rp_3, 4), *(_i(x) for x in ranks),
        )

    @staticmethod
    def _prediction_fp(p_red, pre_match, rp_pred) -> Tuple:
        return (_r(p_red, 4), _pre_match_fingerprint(pre_match), _pre_match_fingerprint(rp_pred))

    def _load(self) -> None:
        for row in self.db.fetchall(
            """SELECT team_number, ace, auto, teleop, endgame,
                      wins, losses, ties, event_perf, rp_1, rp_2, rp_3, rank_global, rank_country,
                      rank_state, rank_district, count_global, count_country, count_state, count_district
               FROM team_epas WHERE year = %s""",
            (self.year,),
        ):
            self.team_epas[row[0]] = self._season_fp(*row[1:])
        for match_key, p_red, pre, rp_pred in self.db.fetchall(
            "SELECT match_key, red_win_prob, pre_match, rp_pred FROM event_matches"
            " WHERE event_key >= %s AND event_key < %s",
            year_range(self.year),
        ):
            self.predictions[match_key] = self._prediction_fp(p_red, pre, rp_pred)
        self._loaded = True

    def write(self, seasons: List[TeamSeasonRow], predictions: List[MatchPrediction]) -> Dict[str, int]:
        if not self._loaded:
            self._load()
        y = self.year

        season_rows, season_fps = [], {}
        for s in seasons:
            r, k = s.rating, s.ranks
            perf = _event_perf_entries(s.events)
            rp = [_r(v, 4) for v in (s.rp or ())] + [None] * (3 - len(s.rp or ()))
            auto, teleop, endgame, ace = _phases(r.auto, r.teleop, r.endgame)
            values = (ace, auto, teleop, endgame,
                      r.wins, r.losses, r.ties, perf, *rp,
                      k.rank_global, k.rank_country, k.rank_state, k.rank_district,
                      k.count_global, k.count_country, k.count_state, k.count_district)
            fp = self._season_fp(*values)
            if self.team_epas.get(s.team_number) != fp:
                season_rows.append((s.team_number, y, *values[:7], Json(perf), *values[8:]))
                season_fps[s.team_number] = fp
        # Teams no longer registered anywhere this season. Skipped when nothing loaded, so a bad read can't wipe a year.
        season_keys = {s.team_number for s in seasons}
        season_stale = [tn for tn in self.team_epas if tn not in season_keys] if season_keys else []

        pred_rows, pred_fps = [], {}
        for p in predictions:
            fp = self._prediction_fp(p.p_red, p.pre_match, p.rp_pred)
            if self.predictions.get(p.match_key) != fp:
                pred_rows.append((p.match_key, p.p_red, p.pre_match or None, p.rp_pred or None))
                pred_fps[p.match_key] = fp

        with self.db.transaction() as cur:
            upsert(
                cur, "team_epas",
                ["team_number", "year", "ace", "auto", "teleop", "endgame",
                 "wins", "losses", "ties", "event_perf", "rp_1", "rp_2", "rp_3",
                 "rank_global", "rank_country", "rank_state", "rank_district", "count_global",
                 "count_country", "count_state", "count_district"],
                season_rows, conflict=["team_number", "year"],
            )
            if season_stale:
                cur.execute("DELETE FROM team_epas WHERE year = %s AND team_number = ANY(%s)", (y, season_stale))
            update_from_values(
                cur, "event_matches", ["match_key"], ["red_win_prob", "pre_match", "rp_pred"], pred_rows,
                casts={"red_win_prob": "float8", "pre_match": "real[]", "rp_pred": "real[]"},
            )

        self.team_epas.update(season_fps)
        for tn in season_stale:
            self.team_epas.pop(tn, None)
        self.predictions.update(pred_fps)
        return {"team_epas": len(season_rows) + len(season_stale), "predictions": len(pred_rows)}
