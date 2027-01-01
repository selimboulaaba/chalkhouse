-- Snooker with 10 or 6 reds.
ALTER TABLE matches
    DROP CONSTRAINT matches_rules_check,
    ADD CONSTRAINT matches_rules_check
        CHECK (rules IN ('eight_ball', 'nine_ball', 'snooker', 'snooker_ten', 'snooker_six'));
