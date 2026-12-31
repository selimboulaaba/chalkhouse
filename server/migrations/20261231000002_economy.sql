-- Chips, XP, sabotage inventory and cosmetics (PLAN.md section 9).

-- 200 is the catalog's starting_chips and only matters for users who already exist:
-- sign-up inserts the current catalog value.
ALTER TABLE users
    ADD COLUMN chips   integer NOT NULL DEFAULT 200 CHECK (chips >= 0),
    ADD COLUMN xp      integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
    ADD COLUMN loadout text[]  NOT NULL DEFAULT '{}';

CREATE TABLE inventory (
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item        text NOT NULL,
    qty         integer NOT NULL CHECK (qty >= 0),
    PRIMARY KEY (user_id, item)
);

-- "hat:tophat", "cue:gold", "cloth:green". Free cosmetics are never stored.
CREATE TABLE owned_cosmetics (
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cosmetic    text NOT NULL,
    acquired_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, cosmetic)
);

CREATE TABLE reward_ledger (
    id          uuid PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- NULL for solo racks.
    match_id    uuid REFERENCES matches(id) ON DELETE CASCADE,
    chips       integer NOT NULL CHECK (chips >= 0),
    level_chips integer NOT NULL CHECK (level_chips >= 0),
    xp          integer NOT NULL CHECK (xp >= 0),
    created_at  timestamptz NOT NULL DEFAULT now(),
    -- One payout per player and match. NULLs are distinct, so solo racks don't collide.
    UNIQUE (user_id, match_id)
);
CREATE INDEX reward_ledger_solo_idx ON reward_ledger(user_id, created_at) WHERE match_id IS NULL;

ALTER TABLE matches ADD COLUMN sabotage boolean NOT NULL DEFAULT true;
