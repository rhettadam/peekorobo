from typing import Optional
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy import Text, INT, Float, cast, DateTime, select, func, or_
from sqlalchemy.orm import Mapped, mapped_column, Session
from data.db import Base
from query.events import EventQuery, EventResponse, LocationInfo, EventMetaInfo, EventData

def _district_match(column, district_key: str):
    """Match district_key (handles 2024fim or FIM format)."""
    dk = (district_key or "").strip()
    if not dk:
        return None
    if len(dk) > 4 and dk[:4].isdigit():
        return column.ilike(dk)
    return or_(
        column.ilike(dk),
        (func.length(column) > 4) & (func.substring(column, 5).ilike(dk)),
    )


def _start_date_as_datetime():
    """Cast for DBs where `events.start_date` is stored as text (EXTRACT needs a temporal type)."""
    return cast(Events.start_date, DateTime())


class Events(Base):
    __tablename__="events"

    event_key : Mapped[str] = mapped_column(Text, primary_key=True)
    name : Mapped[str] = mapped_column(Text)
    start_date: Mapped[TIMESTAMP] = mapped_column(TIMESTAMP)
    end_date: Mapped[TIMESTAMP] = mapped_column(TIMESTAMP)
    event_type: Mapped[str] = mapped_column(Text)
    city: Mapped[str] = mapped_column(Text)
    state_prov: Mapped[str] = mapped_column(Text)
    country: Mapped[str] = mapped_column(Text)
    website: Mapped[str] = mapped_column(Text)
    webcast_type: Mapped[str] = mapped_column(Text)
    webcast_channel: Mapped[str] = mapped_column(Text)
    district_key: Mapped[str] = mapped_column(Text)
    district_abbrev : Mapped[str] = mapped_column(Text)
    district_name : Mapped[str] = mapped_column(Text)
    week : Mapped[Optional[int]] = mapped_column(INT)
    lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    lng: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    postal_code: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

def _opt_str(s: str | None) -> str | None:
    t = (s or "").strip()
    return t or None


def build_events_response(event: Events) -> EventData:
    meta_data = EventMetaInfo(
        name=str(event.name),
        start_date=event.start_date,
        end_date=event.end_date,
        event_type=str(event.event_type),
    )
    location_info = LocationInfo(
        city=str(event.city),
        state_prov=str(event.state_prov),
        country=str(event.country),
    )
    ws = (event.website or "").strip()
    wt = (event.webcast_type or "").strip()
    wch = (event.webcast_channel or "").strip()
    return EventData(
        event_key=str(event.event_key),
        event_data=meta_data,
        location_info=location_info,
        website=ws or None,
        webcast_type=wt or None,
        webcast_channel=wch or None,
        week=event.week,
        district_key=_opt_str(event.district_key),
        district_name=_opt_str(event.district_name),
    )

def get_events(db: Session, event_year : int, event_query : EventQuery) -> EventResponse:
    where_clause = []
    if event_query.city is not None:
        where_clause.append(func.lower(Events.city) == func.lower(event_query.city))
    if event_query.state_prov is not None:
        where_clause.append(func.lower(Events.state_prov) == func.lower(event_query.state_prov))
    if event_query.country is not None:
        where_clause.append(func.lower(Events.country) == func.lower(event_query.country))
    if event_query.district_key:
        from data.models.districts import district_abbreviations, event_district_match
        cond = event_district_match(Events.district_key, district_abbreviations(db, event_query.district_key))
        if cond is not None:
            where_clause.append(cond)
    where_clause.append(func.extract("year", _start_date_as_datetime()) == event_year)

    stmt = select(Events).where(*where_clause).order_by(_start_date_as_datetime())
    if event_query.limit is not None:
        stmt = stmt.limit(event_query.limit)

    result = db.scalars(stmt)
    event_list = list(map(build_events_response, result.all()))

    return EventResponse(
        events=event_list,
        next=None
    )

def get_event_keys(db: Session, year: int, event_query: EventQuery):
    """Return event keys for a given year, sorted by start_date. Uses same filters as get_events."""
    where_clause = [func.extract("year", _start_date_as_datetime()) == year]
    if event_query.city is not None:
        where_clause.append(func.lower(Events.city) == func.lower(event_query.city))
    if event_query.state_prov is not None:
        where_clause.append(func.lower(Events.state_prov) == func.lower(event_query.state_prov))
    if event_query.country is not None:
        where_clause.append(func.lower(Events.country) == func.lower(event_query.country))
    if event_query.district_key:
        from data.models.districts import district_abbreviations, event_district_match
        cond = event_district_match(Events.district_key, district_abbreviations(db, event_query.district_key))
        if cond is not None:
            where_clause.append(cond)
    stmt = (
        select(Events.event_key)
        .where(*where_clause)
        .order_by(_start_date_as_datetime())
    )
    if event_query.limit is not None:
        stmt = stmt.limit(event_query.limit)
    return list(db.scalars(stmt).all())
