-- Lean schema for the ETag-driven pipeline: removes duplicated, derivable or never-filled data.
--
-- event_matches and event_teams are rebuilt (copy, drop, rename) rather than altered, so the
-- space of dropped columns is returned immediately instead of after a VACUUM FULL.

-- ---------------------------------------------------------------------------------------------
-- event_matches
--   dropped: red/blue auto/teleop/endgame/fouls and rp_1..3 (all inside score_breakdown),
--            rp_*_prob (never filled), blue_win_prob (= 1 - red_win_prob),
--            red/blue_predicted_score (sum of the alliance's pre-match ACE),
--            pre_match_teams JSON (replaced by pre_match below).
--   pre_match: REAL[] with 4 values per team slot, in red_teams then blue_teams order:
--            auto, teleop, endgame, confidence.  raw = auto + teleop + endgame, ace = raw * confidence
--            (confidence is stored as ace / raw so both reproduce exactly).
--   red_teams / blue_teams stay comma-separated (smallest form); B robots keep their
--            suffix (e.g. "498B") so they are not merged with the main team.
--   dq_teams / surrogate_teams: comma-separated teams (either alliance) that were disqualified or
--            played as surrogates; NULL when none, which is almost every match.
--   rp_pred: qualification matches from 2016 on, the probability of each bonus ranking point,
--            red's then blue's (2 or 3 per alliance depending on the season).
-- ---------------------------------------------------------------------------------------------
CREATE TABLE event_matches_new (
    match_key        TEXT PRIMARY KEY,
    event_key        TEXT NOT NULL,
    red_win_prob     DOUBLE PRECISION,
    comp_level       TEXT,
    set_number       INT,
    match_number     INT,
    red_score        INT,
    blue_score       INT,
    predicted_time   INT,
    winning_alliance TEXT,
    red_teams        TEXT,
    blue_teams       TEXT,
    youtube_key      TEXT,
    dq_teams         TEXT,
    surrogate_teams  TEXT,
    pre_match        REAL[],
    rp_pred          REAL[],
    score_breakdown  JSONB
);

INSERT INTO event_matches_new (
    match_key, event_key, red_win_prob, comp_level, set_number, match_number, red_score, blue_score,
    predicted_time, winning_alliance, red_teams, blue_teams, youtube_key, pre_match, score_breakdown
)
SELECT
    m.match_key, m.event_key, m.red_win_prob, m.comp_level, m.set_number, m.match_number, m.red_score,
    m.blue_score, m.predicted_time, m.winning_alliance, m.red_teams, m.blue_teams, m.youtube_key,
    (
        SELECT CASE WHEN count(v.val) = 0 THEN NULL ELSE array_agg(v.val ORDER BY t.ord, v.k) END
        FROM unnest(string_to_array(concat_ws(',', NULLIF(m.red_teams, ''), NULLIF(m.blue_teams, '')), ','))
             WITH ORDINALITY AS t(tn, ord)
        CROSS JOIN LATERAL (SELECT m.pre_match_teams -> t.tn AS j) p
        CROSS JOIN LATERAL (VALUES
            (1, round((p.j ->> 'a')::numeric, 2)::real),
            -- Ratings without a phase split (pre-2014 seeds) carry raw only; it goes to teleop, the remainder phase.
            (2, CASE WHEN (p.j ->> 'r')::numeric
                          - (round((p.j ->> 'a')::numeric, 2) + round((p.j ->> 't')::numeric, 2) + round((p.j ->> 'e')::numeric, 2)) > 0.02
                     THEN round((p.j ->> 'r')::numeric - round((p.j ->> 'a')::numeric, 2) - round((p.j ->> 'e')::numeric, 2), 2)
                     ELSE round((p.j ->> 't')::numeric, 2) END::real),
            (3, round((p.j ->> 'e')::numeric, 2)::real),
            (4, CASE WHEN (p.j ->> 'r')::numeric > 0
                     THEN ((p.j ->> 'ace')::numeric / (p.j ->> 'r')::numeric)::real
                     ELSE (p.j ->> 'c')::real END)
        ) AS v(k, val)
    ),
    m.score_breakdown
FROM event_matches m
WHERE m.event_key IS NOT NULL;

DROP TABLE event_matches;
ALTER TABLE event_matches_new RENAME TO event_matches;
ALTER INDEX event_matches_new_pkey RENAME TO event_matches_pkey;
CREATE INDEX idx_event_matches_event ON event_matches (event_key);

-- ---------------------------------------------------------------------------------------------
-- event_teams: the roster only. Names and locations live in teams (TBA's event/teams endpoint
-- returns each team's current profile anyway, so the copies were identical).
-- The team_number index serves "events for a team" and "a team's matches in a season"
-- (join to event_matches by event_key), so event_matches needs no index on its team columns.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE event_teams_new (
    event_key   TEXT NOT NULL,
    team_number INT  NOT NULL,
    PRIMARY KEY (event_key, team_number)
);
INSERT INTO event_teams_new (event_key, team_number)
SELECT DISTINCT event_key, team_number FROM event_teams WHERE event_key IS NOT NULL AND team_number IS NOT NULL;
DROP TABLE event_teams;
ALTER TABLE event_teams_new RENAME TO event_teams;
ALTER INDEX event_teams_new_pkey RENAME TO event_teams_pkey;
CREATE INDEX idx_event_teams_team ON event_teams (team_number);

-- ---------------------------------------------------------------------------------------------
-- Indexes that only repeat the leading column of their table's primary key.
-- ---------------------------------------------------------------------------------------------
DROP INDEX IF EXISTS idx_event_rankings_event;
DROP INDEX IF EXISTS idx_event_awards_event;
DROP INDEX IF EXISTS idx_team_epas_team;

-- ---------------------------------------------------------------------------------------------
-- tba_etags doubles as the scheduler's memory: one row per TBA path, with when it was last
-- probed (checked_at) and when its content last changed (fetched_at). Paths that returned no
-- ETag (404s) are kept with etag NULL so they are not re-probed every tick.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE tba_etags ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
ALTER TABLE tba_etags ALTER COLUMN etag DROP NOT NULL;
ALTER TABLE tba_etags ALTER COLUMN fetched_at DROP NOT NULL;

-- Playoff alliances (picks, declines, backup, playoff status), one small JSON array per event.
ALTER TABLE events ADD COLUMN IF NOT EXISTS alliances JSONB;

-- Empty, unused tables (children first: availability -> team_member -> event).
DROP TABLE IF EXISTS availability;
DROP TABLE IF EXISTS team_member;
DROP TABLE IF EXISTS event;
