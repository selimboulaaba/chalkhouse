-- Which game a match is: pool_core::Rules by name. Matches from before the choice are 8-ball.
ALTER TABLE matches
    ADD COLUMN rules text NOT NULL DEFAULT 'eight_ball' CHECK (rules IN ('eight_ball', 'nine_ball', 'snooker'));
