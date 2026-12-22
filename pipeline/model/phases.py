"""Alliance phase scores and the points one robot earned on its own.

Auto, teleop, and endgame are read from TBA's score breakdown. Teleop is the no-foul score
minus auto and endgame, so the three phases add back to the alliance score without fouls.
Robot points are only the actions the breakdown credits to a single robot: auto leave or
mobility, and the endgame climb or park. Everything else stays in the shared phase score.
"""

from __future__ import annotations

from typing import Optional, Tuple

ENDGAME_KEYS = {
    2017: ("teleopTakeoffPoints",),
    2018: ("endgamePoints",),
    2019: ("habClimbPoints",),
    2020: ("endgamePoints",),
    2022: ("endgamePoints",),
    2023: ("endGameChargeStationPoints", "endGameParkPoints"),
    2024: ("endGameTotalStagePoints",),
    2025: ("endGameBargePoints",),
    2026: ("endGameTowerPoints",),
}
_LEVEL_2026 = {"Level1": 10.0, "Level2": 20.0, "Level3": 30.0}


def _num(side: dict, *keys: str) -> Optional[float]:
    for key in keys:
        if key in side and side[key] is not None:
            try:
                return float(side[key])
            except (TypeError, ValueError):
                return None
    return None


def foul_points(side: object) -> float:
    if not isinstance(side, dict):
        return 0.0
    foul = _num(side, "foulPoints", "foul_points") or 0.0
    adjust = _num(side, "adjustPoints", "adjust_points") or 0.0
    return foul + adjust


def phase_scores(year: int, breakdown: object, color: str, score: float) -> Optional[Tuple[float, float, float]]:
    """(auto, teleop, endgame) without fouls, or None when the breakdown cannot support the split."""
    if not isinstance(breakdown, dict):
        return None
    side = breakdown.get(color)
    if not isinstance(side, dict):
        return None
    auto = _num(side, "autoPoints", "totalAutoPoints", "auto_points")
    if auto is None:
        return None
    end_keys = ENDGAME_KEYS.get(year, ())
    if end_keys:
        parts = [_num(side, key) for key in end_keys]
        if any(v is None for v in parts):
            return None
        endgame = sum(parts)  # type: ignore[arg-type]
    else:
        endgame = 0.0
    foul = foul_points(side)
    nofoul = max(float(score) - foul, 0.0)
    teleop = nofoul - auto - endgame
    if teleop < -1.0:
        return None
    return auto, max(teleop, 0.0), endgame


def robot_phase_points(year: int, breakdown: object, color: str, slot: int) -> Optional[Tuple[float, float]]:
    """(auto, endgame) points for robot slot 1..3, or None when the breakdown has no robot fields."""
    if not isinstance(breakdown, dict):
        return None
    side = breakdown.get(color)
    if not isinstance(side, dict):
        return None
    g = lambda key: side.get(f"{key}{slot}")  # noqa: E731
    if year in (2016, 2017):
        raw = side.get(f"robot{slot}Auto")
        if raw is None:
            return None
        try:
            return float(raw), 0.0
        except (TypeError, ValueError):
            return None
    if year == 2018:
        if g("autoRobot") is None and g("endgameRobot") is None:
            return None
        auto = 5.0 if g("autoRobot") == "AutoRun" else 0.0
        end = {"Climbing": 30.0, "Levitate": 30.0, "Parking": 5.0}.get(g("endgameRobot"), 0.0)
        return auto, end
    if year == 2019:
        if g("habLineRobot") is None and g("endgameRobot") is None:
            return None
        line = 0.0
        if g("habLineRobot") == "CrossedHabLineInSandstorm":
            line = 6.0 if g("preMatchLevelRobot") == "HabLevel2" else 3.0
        end = {"HabLevel1": 3.0, "HabLevel2": 6.0, "HabLevel3": 12.0}.get(g("endgameRobot"), 0.0)
        return line, end
    if year == 2020:
        if g("initLineRobot") is None and g("endgameRobot") is None:
            return None
        auto = 5.0 if g("initLineRobot") == "Exited" else 0.0
        end = {"Hang": 25.0, "Park": 5.0}.get(g("endgameRobot"), 0.0)
        return auto, end
    if year == 2022:
        if g("taxiRobot") is None and g("endgameRobot") is None:
            return None
        auto = 2.0 if g("taxiRobot") == "Yes" else 0.0
        end = {"Low": 4.0, "Mid": 6.0, "High": 10.0, "Traversal": 15.0}.get(g("endgameRobot"), 0.0)
        return auto, end
    if year == 2023:
        if g("mobilityRobot") is None and g("endGameChargeStationRobot") is None:
            return None
        auto = 3.0 if g("mobilityRobot") == "Yes" else 0.0
        eg = g("endGameChargeStationRobot")
        if eg == "Docked":
            end = 10.0 if side.get("endGameBridgeState") == "Level" else 6.0
        elif eg in ("Park", "Parked"):
            end = 2.0
        else:
            end = 0.0
        return auto, end
    if year == 2024:
        if g("autoLineRobot") is None and g("endGameRobot") is None:
            return None
        auto = 2.0 if g("autoLineRobot") == "Yes" else 0.0
        eg = g("endGameRobot")
        end = 1.0 if eg == "Parked" else 3.0 if eg in ("StageLeft", "StageRight", "CenterStage") else 0.0
        return auto, end
    if year == 2025:
        if g("autoLineRobot") is None and g("endGameRobot") is None:
            return None
        auto = 3.0 if g("autoLineRobot") == "Yes" else 0.0
        end = {"DeepCage": 12.0, "ShallowCage": 6.0, "Parked": 2.0}.get(g("endGameRobot"), 0.0)
        return auto, end
    if year == 2026:
        if g("autoTowerRobot") is None and g("endGameTowerRobot") is None:
            return None
        auto = 15.0 if g("autoTowerRobot") not in (None, "None") else 0.0
        end = _LEVEL_2026.get(g("endGameTowerRobot"), 0.0)
        return auto, end
    return None
