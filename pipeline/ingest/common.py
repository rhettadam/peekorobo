from __future__ import annotations

from dataclasses import dataclass

from pipeline.db.conn import Database
from pipeline.log import get_logger
from pipeline.tba.client import TBAClient

log = get_logger(__name__)


@dataclass
class IngestContext:
    db: Database
    tba: TBAClient


@dataclass
class ApplyResult:
    changed: bool = False
    rows: int = 0
    skipped_reason: str = ""

    @staticmethod
    def skipped(reason: str) -> "ApplyResult":
        return ApplyResult(changed=False, skipped_reason=reason)


def event_year(event_key: str) -> int:
    return int(event_key[:4])
