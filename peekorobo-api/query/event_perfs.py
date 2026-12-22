from typing import List, Optional
from pydantic import BaseModel


class EventPerfInfo(BaseModel):
    team_number: int
    event_key: str
    ace: Optional[float] = None
    auto: Optional[float] = None
    teleop: Optional[float] = None
    endgame: Optional[float] = None


class EventPerfsResponse(BaseModel):
    event_key: str
    perfs: List[EventPerfInfo]
