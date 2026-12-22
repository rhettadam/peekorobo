"""Season rating walk: each team is auto + teleop + endgame, updated after every played match.

The public rating, ACE, is that sum. There is no confidence multiplier.

Each phase has a shared rating, learned from the alliance's phase score. Auto and endgame also
have a robot rating, learned from the points that robot earned on its own. A team's auto is
shared auto plus robot auto; endgame is the same; teleop is entirely shared.

Parameters are the values chosen on the 2023-2025 seasons. 2026 was held out of that choice.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

from pipeline.model.phases import foul_points, phase_scores, robot_phase_points
from pipeline.tba.keys import team_number

# Tuned on 2023-2025. See research/cache/recommended.json.
LR_HI, LR_LO, LR_N0, LR_N1 = 0.42253237309692987, 0.060869565217391265, 0.0, 60.0
ELIM_W = 0.7562809447976131
REV, Z_TARGET, Z_NEW = 0.36445058845190925, -0.6416625775689055, -0.47231627464087894
W1, W2, W3 = 0.7, 0.28635758368674974, 0.14548549404193717
K = 2.373765910333257
MARGIN = 0.2
ROB_HI, ROB_LO, ROB_N1 = 0.5984347826086956, 0.12065217391304345, 3.0
SD_POW = 0.375
UNC, UNC_N = 0.3717391304347823, 1.028035429665981
WIN_LR, WIN_CARRY = 0.005869565217391289, 1.0
CLIP_NEG, CLIP_POS = 0.31, 2.4217391304347826
WARM = 100

LEVEL = {"qm": 0, "ef": 1, "qf": 2, "sf": 3, "f": 4}


@dataclass
class Rating:
    auto: float = 0.0
    teleop: float = 0.0
    endgame: float = 0.0

    @property
    def ace(self) -> float:
        return self.auto + self.teleop + self.endgame

    def rounded(self) -> "Rating":
        return Rating(round(self.auto, 2), round(self.teleop, 2), round(self.endgame, 2))


@dataclass
class EventRating:
    auto: float
    teleop: float
    endgame: float
    ace: float
    match_count: int
    wins: int = 0
    losses: int = 0
    ties: int = 0


@dataclass
class SeasonRating:
    auto: float = 0.0
    teleop: float = 0.0
    endgame: float = 0.0
    ace: float = 0.0
    wins: int = 0
    losses: int = 0
    ties: int = 0


@dataclass
class _Team:
    ash: float = 0.0
    tel: float = 0.0
    esh: float = 0.0
    arob: float = 0.0
    erob: float = 0.0
    wsk: float = 0.0
    count: int = 0

    def rating(self) -> Rating:
        return Rating(self.ash + self.arob, self.tel, self.esh + self.erob)


@dataclass
class WalkResult:
    snapshots: Dict[str, Dict[int, Rating]] = field(default_factory=dict)  # match -> team -> pre-match
    win_prob: Dict[str, float] = field(default_factory=dict)  # match -> red win probability
    events: Dict[str, Dict[int, EventRating]] = field(default_factory=dict)
    season: Dict[int, Rating] = field(default_factory=dict)
    records: Dict[int, Tuple[int, int, int]] = field(default_factory=dict)  # wins, losses, ties
    end_mean: float = 0.0
    end_sd: float = 1.0


def match_order(match: dict, start_date: str) -> Tuple:
    return (
        start_date or "",
        match.get("event_key") or "",
        LEVEL.get(match.get("comp_level") or "qm", 9),
        match.get("set_number") or 0,
        match.get("match_number") or 0,
        match.get("key") or "",
    )


def _played(match: dict) -> bool:
    red = match["alliances"]["red"]["score"]
    blue = match["alliances"]["blue"]["score"]
    return red is not None and blue is not None and red >= 0 and blue >= 0


def _teams(match: dict, color: str) -> List[int]:
    out = []
    for key in match["alliances"][color].get("team_keys") or []:
        tn = team_number(key)
        if tn:
            out.append(tn)
    return out


def _lr(n: int) -> float:
    if n <= LR_N0:
        return LR_HI
    if n >= LR_N1:
        return LR_LO
    return LR_HI + (LR_LO - LR_HI) * (n - LR_N0) / (LR_N1 - LR_N0)


def _robot_lr(n: int) -> float:
    if n >= ROB_N1:
        return ROB_LO
    return ROB_HI + (ROB_LO - ROB_HI) * n / ROB_N1


class _Running:
    """Causal mean and sd of alliance no-foul scores, matching the research walk."""

    def __init__(self) -> None:
        self.n = 0
        self.total = 0.0
        self.sq = 0.0
        self.warm: List[float] = []

    def observe(self, red: float, blue: float) -> None:
        for v in (red, blue):
            self.n += 1
            self.total += v
            self.sq += v * v
            if len(self.warm) < WARM * 2:
                self.warm.append(v)

    def stats(self) -> Tuple[float, float]:
        if self.n < WARM * 2 and self.warm:
            vals = self.warm
            mean = sum(vals) / len(vals)
            var = sum(v * v for v in vals) / len(vals) - mean * mean
            return mean, math.sqrt(max(var, 1.0))
        if self.n == 0:
            return 1.0, 1.0
        mean = self.total / self.n
        var = self.sq / self.n - mean * mean
        return mean, math.sqrt(max(var, 1.0))


def season_score_stats(matches: Iterable[dict]) -> Tuple[float, float]:
    """End-of-season mean and sd of alliance no-foul scores."""
    run = _Running()
    # Force the final stats, not the warmup window.
    n = total = sq = 0.0
    for m in matches:
        if not _played(m):
            continue
        for color in ("red", "blue"):
            score = float(m["alliances"][color]["score"])
            side = (m.get("score_breakdown") or {}).get(color) if isinstance(m.get("score_breakdown"), dict) else None
            foul = foul_points(side) if side else 0.0
            v = max(score - foul, 0.0)
            n += 1
            total += v
            sq += v * v
    if n == 0:
        return 1.0, 1.0
    mean = total / n
    var = sq / n - mean * mean
    return mean, math.sqrt(max(var, 1.0))


def rating_z(ace: float, mean: float, sd: float) -> float:
    return (ace - mean / 3.0) / sd


def walk_season(
    year: int,
    matches: Sequence[dict],
    history: Dict[int, Sequence[float]],
) -> WalkResult:
    """Walk one season. history[team] is up to three prior-season z scores, newest first."""
    teams: Dict[int, _Team] = {}
    seen: Dict[int, bool] = {}
    result = WalkResult()
    running = _Running()
    warm_vals: List[float] = []
    for match in matches:
        if not _played(match) or len(warm_vals) >= WARM * 2:
            continue
        breakdown = match.get("score_breakdown")
        for color in ("red", "blue"):
            score = float(match["alliances"][color]["score"])
            side = breakdown.get(color) if isinstance(breakdown, dict) else None
            warm_vals.append(max(score - foul_points(side), 0.0))
    if warm_vals:
        warm_mean = sum(warm_vals) / len(warm_vals)
        warm_sd = math.sqrt(max(sum(v * v for v in warm_vals) / len(warm_vals) - warm_mean * warm_mean, 1.0))
    else:
        warm_mean, warm_sd = 1.0, 1.0
    phase_sum = [0.0, 0.0, 0.0]
    phase_n = 0
    robot_sum = [0.0, 0.0]
    robot_n = 0
    foul_sum = 0.0
    foul_n = 0
    event_played: Dict[str, Dict[int, int]] = {}
    event_record: Dict[Tuple[str, int], List[int]] = {}
    season_record: Dict[int, List[int]] = {}

    def seed(tn: int, mean: float, sd: float, fa: float, ft: float, fe: float, ramean: float, remean: float) -> _Team:
        prior = list(history.get(tn) or [])
        nh = min(3, len(prior))
        if nh == 0:
            z = Z_NEW
        else:
            w2 = W2 if nh >= 2 else 0.0
            w3 = W3 if nh >= 3 else 0.0
            hist = (W1 * prior[0] + w2 * (prior[1] if nh >= 2 else 0.0) + w3 * (prior[2] if nh >= 3 else 0.0)
                    + (W2 - w2 + W3 - w3) * Z_TARGET) / (W1 + W2 + W3)
            z = (1 - REV) * hist + REV * Z_TARGET
        total = mean / 3.0 + sd * z
        team = _Team()
        team.arob = ramean if ramean > 0 else 0.0
        team.erob = remean if remean > 0 else 0.0
        team.ash = total * fa - team.arob
        team.tel = total * ft
        team.esh = total * fe - team.erob
        team.wsk = 0.0
        teams[tn] = team
        seen[tn] = True
        return team

    for match in matches:
        red = _teams(match, "red")
        blue = _teams(match, "blue")
        if running.n < WARM * 2:
            mean, sd = warm_mean, warm_sd
        else:
            mean, sd = running.stats()
        if phase_n:
            amean = phase_sum[0] / phase_n
            tmean = phase_sum[1] / phase_n
            emean = phase_sum[2] / phase_n
        else:
            amean, tmean, emean = mean / 3.0, mean / 3.0, mean / 3.0
        fa = amean / mean if mean > 1 else 1.0 / 3.0
        fe = emean / mean if mean > 1 else 1.0 / 3.0
        ft = max(0.0, 1.0 - fa - fe)
        ramean = robot_sum[0] / robot_n if robot_n else 0.0
        remean = robot_sum[1] / robot_n if robot_n else 0.0
        fmean = foul_sum / foul_n if foul_n else 0.0

        for tn in red + blue:
            if tn not in seen:
                seed(tn, mean, sd, fa, ft, fe, ramean, remean)

        def alliance(nums: List[int]) -> Tuple[float, float, float, float]:
            auto = tele = end = 0.0
            for tn in nums:
                r = teams[tn].rating()
                auto += r.auto
                tele += r.teleop
                end += r.endgame
            return auto, tele, end, auto + tele + end

        ra, rt, re, pr = alliance(red)
        ba, bt, be, pb = alliance(blue)
        unc = 0.0
        wl = 0.0
        for tn in red:
            unc += 1.0 / (1.0 + teams[tn].count / UNC_N)
            wl += teams[tn].wsk
        for tn in blue:
            unc += 1.0 / (1.0 + teams[tn].count / UNC_N)
            wl -= teams[tn].wsk
        kk = K / (1.0 + UNC * unc / 6.0)
        if mean > 0:
            ratio = (pr + pb) / (2.0 * mean)
            if ratio < 0.2:
                ratio = 0.2
            kk /= ratio ** SD_POW
        prob = 1.0 / (1.0 + math.exp(-kk * (pr - pb) / sd - wl))
        key = match["key"]
        result.snapshots[key] = {tn: teams[tn].rating() for tn in dict.fromkeys(red + blue)}
        result.win_prob[key] = prob

        if not _played(match):
            continue

        year_b = match.get("score_breakdown")
        red_score = float(match["alliances"]["red"]["score"])
        blue_score = float(match["alliances"]["blue"]["score"])
        red_side = year_b.get("red") if isinstance(year_b, dict) else None
        blue_side = year_b.get("blue") if isinstance(year_b, dict) else None
        red_foul = foul_points(red_side)
        blue_foul = foul_points(blue_side)
        red_nf = max(red_score - red_foul, 0.0)
        blue_nf = max(blue_score - blue_foul, 0.0)
        running.observe(red_nf, blue_nf)
        foul_sum += red_foul + blue_foul
        foul_n += 2

        red_ph = phase_scores(year, year_b, "red", red_score)
        blue_ph = phase_scores(year, year_b, "blue", blue_score)
        phases_ok = red_ph is not None and blue_ph is not None
        if phases_ok:
            phase_sum[0] += red_ph[0] + blue_ph[0]
            phase_sum[1] += red_ph[1] + blue_ph[1]
            phase_sum[2] += red_ph[2] + blue_ph[2]
            phase_n += 2

        def robot_obs(color: str, nums: List[int]) -> Optional[List[Tuple[float, float]]]:
            out = []
            for slot, _tn in enumerate(nums, start=1):
                pts = robot_phase_points(year, year_b, color, slot)
                if pts is None:
                    return None
                out.append(pts)
            return out if out else None

        red_rob = robot_obs("red", red) if phases_ok else None
        blue_rob = robot_obs("blue", blue) if phases_ok else None
        if red_rob:
            for auto, end in red_rob:
                robot_sum[0] += auto
                robot_sum[1] += end
                robot_n += 1
        if blue_rob:
            for auto, end in blue_rob:
                robot_sum[0] += auto
                robot_sum[1] += end
                robot_n += 1

        elim = (match.get("comp_level") or "qm") != "qm"
        weight = ELIM_W if elim else 1.0
        winner = match.get("winning_alliance") or ""
        if WIN_LR > 0:
            outcome = 1.0 if winner == "red" else 0.0 if winner == "blue" else 0.5
            g = weight * WIN_LR * (outcome - prob)
            for tn in red:
                teams[tn].wsk += g
            for tn in blue:
                teams[tn].wsk -= g

        lo_c, hi_c = -CLIP_NEG * sd, CLIP_POS * sd

        def clip(err: float) -> float:
            return min(max(err, lo_c), hi_c)

        if phases_ok:
            def shared_pred(nums: List[int], robots: Optional[List[Tuple[float, float]]]) -> Tuple[float, float, float, float, float]:
                ash = tel = esh = arob = erob = 0.0
                for i, tn in enumerate(nums):
                    t = teams[tn]
                    ash += t.ash
                    tel += t.tel
                    esh += t.esh
                    arob += t.arob
                    erob += t.erob
                return ash, tel, esh, arob, erob

            r_ash, r_tel, r_esh, r_ar, r_er = shared_pred(red, red_rob)
            b_ash, b_tel, b_esh, b_ar, b_er = shared_pred(blue, blue_rob)
            obs_ra = sum(p[0] for p in red_rob) if red_rob else 0.0
            obs_re = sum(p[1] for p in red_rob) if red_rob else 0.0
            obs_ba = sum(p[0] for p in blue_rob) if blue_rob else 0.0
            obs_be = sum(p[1] for p in blue_rob) if blue_rob else 0.0
            err = {
                "red": [
                    clip((red_ph[0] - obs_ra) - (r_ash + (0.0 if red_rob else r_ar))),
                    clip(red_ph[1] - r_tel),
                    clip((red_ph[2] - obs_re) - (r_esh + (0.0 if red_rob else r_er))),
                ],
                "blue": [
                    clip((blue_ph[0] - obs_ba) - (b_ash + (0.0 if blue_rob else b_ar))),
                    clip(blue_ph[1] - b_tel),
                    clip((blue_ph[2] - obs_be) - (b_esh + (0.0 if blue_rob else b_er))),
                ],
            }
            for color, nums, robots in (("red", red, red_rob), ("blue", blue, blue_rob)):
                other = "blue" if color == "red" else "red"
                if not nums:
                    continue
                for ph in range(3):
                    e = (err[color][ph] - MARGIN * err[other][ph]) / (1.0 + MARGIN)
                    for tn in nums:
                        step = weight * _lr(teams[tn].count) * e / len(nums)
                        if ph == 0:
                            teams[tn].ash += step
                        elif ph == 1:
                            teams[tn].tel += step
                        else:
                            teams[tn].esh += step
                if robots:
                    for tn, (auto, end) in zip(nums, robots):
                        lr = _robot_lr(teams[tn].count)
                        teams[tn].arob = max(0.0, teams[tn].arob + weight * lr * (auto - teams[tn].arob))
                        teams[tn].erob = max(0.0, teams[tn].erob + weight * lr * (end - teams[tn].erob))
        else:
            err_r = clip(red_nf - pr)
            err_b = clip(blue_nf - pb)
            for color, nums in (("red", red), ("blue", blue)):
                own = err_r if color == "red" else err_b
                opp = err_b if color == "red" else err_r
                e = (own - MARGIN * opp) / (1.0 + MARGIN)
                if not nums:
                    continue
                for tn in nums:
                    step = weight * _lr(teams[tn].count) * e / len(nums) / 3.0
                    teams[tn].ash += step
                    teams[tn].tel += step
                    teams[tn].esh += step

        ek = match.get("event_key") or ""
        for color, nums, opp_score, own_score in (
            ("red", red, blue_score, red_score),
            ("blue", blue, red_score, blue_score),
        ):
            for tn in nums:
                if not elim:
                    teams[tn].count += 1
                rec = season_record.setdefault(tn, [0, 0, 0])
                erec = event_record.setdefault((ek, tn), [0, 0, 0])
                if winner == color:
                    rec[0] += 1
                    erec[0] += 1
                elif winner in ("red", "blue"):
                    rec[1] += 1
                    erec[1] += 1
                else:
                    rec[2] += 1
                    erec[2] += 1
                played = event_played.setdefault(ek, {})
                played[tn] = played.get(tn, 0) + 1
                r = teams[tn].rating()
                result.events.setdefault(ek, {})[tn] = EventRating(
                    r.auto, r.teleop, r.endgame, r.ace, played[tn], erec[0], erec[1], erec[2]
                )
                result.season[tn] = r
                result.records[tn] = (rec[0], rec[1], rec[2])

    # Final causal stats are close to the season totals; z for next year uses the full-season stats.
    result.end_mean, result.end_sd = season_score_stats(matches)
    return result
