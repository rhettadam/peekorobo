-- District membership is a season fact, taken from TBA district rosters.
-- Abbreviations can change between seasons; district_id follows TBA history
-- so renamed codes still refer to the same district.

CREATE TABLE IF NOT EXISTS season_districts (
    year          INT  NOT NULL,
    district_key  TEXT NOT NULL,
    abbreviation  TEXT NOT NULL,
    display_name  TEXT,
    district_id   TEXT NOT NULL,
    PRIMARY KEY (district_key)
);

CREATE INDEX IF NOT EXISTS idx_season_districts_year ON season_districts (year);

CREATE TABLE IF NOT EXISTS team_districts (
    team_number   INT  NOT NULL,
    year          INT  NOT NULL,
    district_key  TEXT NOT NULL,
    abbreviation  TEXT NOT NULL,
    district_id   TEXT NOT NULL,
    PRIMARY KEY (team_number, year)
);

CREATE INDEX IF NOT EXISTS idx_team_districts_year_id ON team_districts (year, district_id);

CREATE TABLE IF NOT EXISTS district_aliases (
    abbreviation  TEXT PRIMARY KEY,
    district_id   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_district_aliases_id ON district_aliases (district_id);
