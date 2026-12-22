"""Global / country / state / district ACE ranks (competition ranking: ties share a rank)."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from pipeline.compute.load import TeamMeta
from pipeline.tba.keys import is_demo_team


@dataclass(frozen=True)
class Ranks:
    rank_global: Optional[int] = None
    rank_country: Optional[int] = None
    rank_state: Optional[int] = None
    rank_district: Optional[int] = None
    count_global: Optional[int] = None
    count_country: Optional[int] = None
    count_state: Optional[int] = None
    count_district: Optional[int] = None


@dataclass(frozen=True)
class RankInput:
    team_number: int
    ace: Optional[float]
    played: int  # wins + losses + ties


def _district_bucket(meta: Optional[TeamMeta]) -> Optional[str]:
    if meta is None:
        return None
    dk = (meta.district_key or "").strip()
    if dk:
        return dk[4:].upper() if len(dk) > 4 and dk[:4].isdigit() else dk.upper()
    dn = (meta.district_name or "").strip()
    return dn.upper() or None


def _competition_ranks(members: List[Tuple[int, float]]) -> Dict[int, int]:
    ordered = sorted(members, key=lambda x: (-x[1], x[0]))
    ranks: Dict[int, int] = {}
    i = 0
    while i < len(ordered):
        j = i + 1
        while j < len(ordered) and ordered[j][1] == ordered[i][1]:
            j += 1
        for k in range(i, j):
            ranks[ordered[k][0]] = i + 1
        i = j
    return ranks


def _eligible(t: RankInput) -> bool:
    return not is_demo_team(t.team_number) and t.ace is not None and t.ace != 0.0 and t.played > 0


def compute_ranks(teams: List[RankInput], meta: Dict[int, TeamMeta]) -> Dict[int, Ranks]:
    rankable = [t for t in teams if _eligible(t)]

    def m(tn: int) -> TeamMeta:
        return meta.get(tn) or TeamMeta("", "", None, None)

    groups: Dict[str, Dict[str, List[Tuple[int, float]]]] = {
        "country": defaultdict(list),
        "state": defaultdict(list),
        "district": defaultdict(list),
    }
    global_members = []
    for t in rankable:
        ace = float(t.ace)  # type: ignore[arg-type]
        global_members.append((t.team_number, ace))
        groups["country"][m(t.team_number).country].append((t.team_number, ace))
        groups["state"][m(t.team_number).state_prov].append((t.team_number, ace))
        bucket = _district_bucket(meta.get(t.team_number))
        if bucket:
            groups["district"][bucket].append((t.team_number, ace))

    global_ranks = _competition_ranks(global_members)
    scoped = {
        scope: {tn: r for members in g.values() for tn, r in _competition_ranks(members).items()}
        for scope, g in groups.items()
    }

    out: Dict[int, Ranks] = {}
    for t in teams:
        if not rankable or not _eligible(t):
            out[t.team_number] = Ranks()
            continue
        tm = m(t.team_number)
        rank_district = count_district = None
        if (tm.district_key or "").strip():
            peers = groups["district"].get(_district_bucket(tm) or "", [])
            if peers:
                rank_district = scoped["district"].get(t.team_number)
                count_district = len(peers)
        out[t.team_number] = Ranks(
            rank_global=global_ranks.get(t.team_number),
            rank_country=scoped["country"].get(t.team_number),
            rank_state=scoped["state"].get(t.team_number),
            rank_district=rank_district,
            count_global=len(rankable),
            count_country=len(groups["country"][tm.country]),
            count_state=len(groups["state"][tm.state_prov]),
            count_district=count_district,
        )
    return out
