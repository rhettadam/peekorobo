"""TBA team-key helpers (frc254, frc254B surrogates, demo teams)."""

from __future__ import annotations

from typing import Optional

DEMO_TEAM_RANGE = range(9970, 10000)


def team_number(team_key: object) -> Optional[int]:
    """frc254 / frc254B / 254 -> 254. None when there are no leading digits."""
    if team_key is None:
        return None
    tok = str(team_key).strip()
    if tok.lower().startswith("frc"):
        tok = tok[3:]
    i = 0
    while i < len(tok) and tok[i].isdigit():
        i += 1
    return int(tok[:i]) if i else None


def is_surrogate_key(team_key: object) -> bool:
    """True for keys with a letter suffix, i.e. a team's B/C robot (frc254B)."""
    if team_key is None:
        return False
    tok = str(team_key).strip()
    if tok.lower().startswith("frc"):
        tok = tok[3:]
    i = 0
    while i < len(tok) and tok[i].isdigit():
        i += 1
    return 0 < i < len(tok)


def is_demo_team(number: Optional[int]) -> bool:
    return number is not None and number in DEMO_TEAM_RANGE
