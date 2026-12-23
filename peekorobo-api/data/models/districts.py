from typing import List, Optional

from sqlalchemy import INT, Text, func, or_, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from data.db import Base


class SeasonDistrict(Base):
    __tablename__ = "season_districts"

    district_key: Mapped[str] = mapped_column(Text, primary_key=True)
    year: Mapped[int] = mapped_column(INT)
    abbreviation: Mapped[str] = mapped_column(Text)
    display_name: Mapped[Optional[str]] = mapped_column(Text)
    district_id: Mapped[str] = mapped_column(Text)


class TeamDistrict(Base):
    __tablename__ = "team_districts"

    team_number: Mapped[int] = mapped_column(INT, primary_key=True)
    year: Mapped[int] = mapped_column(INT, primary_key=True)
    district_key: Mapped[str] = mapped_column(Text)
    abbreviation: Mapped[str] = mapped_column(Text)
    district_id: Mapped[str] = mapped_column(Text)


class DistrictAlias(Base):
    __tablename__ = "district_aliases"

    abbreviation: Mapped[str] = mapped_column(Text, primary_key=True)
    district_id: Mapped[str] = mapped_column(Text)


def normalize_district(value: Optional[str]) -> Optional[str]:
    raw = (value or "").strip()
    if not raw:
        return None
    if len(raw) > 4 and raw[:4].isdigit():
        raw = raw[4:]
    return raw.upper() or None


def district_id_for(db: Session, value: Optional[str]) -> Optional[str]:
    abbr = normalize_district(value)
    if not abbr:
        return None
    row = db.scalars(select(DistrictAlias).where(func.upper(DistrictAlias.abbreviation) == abbr)).first()
    return (row.district_id if row is not None else abbr).upper()


def district_abbreviations(db: Session, value: Optional[str]) -> List[str]:
    district_id = district_id_for(db, value)
    if not district_id:
        return []
    rows = db.scalars(select(DistrictAlias.abbreviation).where(func.upper(DistrictAlias.district_id) == district_id)).all()
    found = sorted({normalize_district(abbr) for abbr in rows if normalize_district(abbr)})
    return found or [district_id]


def event_district_match(column, abbreviations: List[str]):
    clauses = []
    for abbr in abbreviations:
        clauses.append(column.ilike(abbr))
        clauses.append((func.length(column) > 4) & (func.substring(column, 5).ilike(abbr)))
    if not clauses:
        return None
    return or_(*clauses)


def list_season_districts(db: Session, year: int) -> dict:
    rows = db.scalars(
        select(SeasonDistrict).where(SeasonDistrict.year == year).order_by(SeasonDistrict.display_name, SeasonDistrict.abbreviation)
    ).all()
    districts = []
    for row in rows:
        aliases = district_abbreviations(db, row.abbreviation)
        districts.append({
            "key": row.district_key,
            "abbreviation": row.abbreviation,
            "display_name": row.display_name or row.abbreviation,
            "district_id": row.district_id,
            "aliases": aliases,
        })
    return {"year": year, "districts": districts}


def team_district_map(db: Session, team_number: int, years: List[int]) -> dict:
    if not years:
        return {}
    rows = db.scalars(
        select(TeamDistrict).where(TeamDistrict.team_number == team_number, TeamDistrict.year.in_(years))
    ).all()
    return {int(row.year): row.abbreviation for row in rows}
