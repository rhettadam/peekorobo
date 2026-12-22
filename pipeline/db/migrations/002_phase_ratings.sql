-- ACE is auto + teleop + endgame. Raw and confidence are gone.
-- pre_match shrinks from 4 values per team (auto, teleop, endgame, confidence) to 3.

ALTER TABLE team_epas DROP COLUMN IF EXISTS raw;
ALTER TABLE team_epas DROP COLUMN IF EXISTS confidence;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'team_epas' AND column_name = 'auto_raw'
    ) THEN
        ALTER TABLE team_epas RENAME COLUMN auto_raw TO auto;
        ALTER TABLE team_epas RENAME COLUMN teleop_raw TO teleop;
        ALTER TABLE team_epas RENAME COLUMN endgame_raw TO endgame;
    END IF;
END $$;

UPDATE team_epas
SET event_perf = COALESCE((
    SELECT jsonb_agg(
        jsonb_build_object(
            'event_key', e ->> 'event_key',
            'auto', COALESCE(e -> 'auto', e -> 'auto_raw'),
            'teleop', COALESCE(e -> 'teleop', e -> 'teleop_raw'),
            'endgame', COALESCE(e -> 'endgame', e -> 'endgame_raw'),
            'ace', e -> 'ace'
        )
        ORDER BY ord
    )
    FROM jsonb_array_elements(event_perf) WITH ORDINALITY AS t(e, ord)
), '[]'::jsonb)
WHERE jsonb_typeof(event_perf) = 'array';

UPDATE event_matches
SET pre_match = (
    SELECT array_agg(pre_match[i] ORDER BY i)
    FROM generate_subscripts(pre_match, 1) AS i
    WHERE (i - 1) % 4 <> 3
)
WHERE pre_match IS NOT NULL
  AND cardinality(pre_match) > 0
  AND cardinality(pre_match) % 4 = 0;
