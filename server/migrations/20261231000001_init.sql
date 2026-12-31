-- Chalkhouse initial schema (PLAN.md section 6).
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE users (
    id          uuid PRIMARY KEY,
    email       citext NOT NULL UNIQUE,
    -- NULL until the player picks one on first login. citext makes the
    -- uniqueness check case-insensitive.
    username    citext UNIQUE,
    avatar      jsonb NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- One live code per email. A new request replaces the old row.
CREATE TABLE login_codes (
    email       citext PRIMARY KEY,
    code_hash   bytea NOT NULL,
    expires_at  timestamptz NOT NULL,
    attempts    integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    token_hash  bytea PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  timestamptz NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_expires_idx ON sessions(expires_at);

CREATE TABLE friendships (
    id          uuid PRIMARY KEY,
    requester   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status      text NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (requester <> addressee)
);
-- At most one row per unordered pair.
CREATE UNIQUE INDEX friendships_pair_idx
    ON friendships (LEAST(requester, addressee), GREATEST(requester, addressee));
CREATE INDEX friendships_addressee_idx ON friendships(addressee);

CREATE TABLE matches (
    id          uuid PRIMARY KEY,
    code        text NOT NULL UNIQUE,
    status      text NOT NULL CHECK (status IN ('waiting', 'playing', 'finished')),
    p1          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p2          uuid REFERENCES users(id) ON DELETE SET NULL,
    winner      uuid REFERENCES users(id) ON DELETE SET NULL,
    -- Last authoritative pool_core::Game, so a room survives a server restart.
    state       jsonb,
    created_at  timestamptz NOT NULL DEFAULT now(),
    ended_at    timestamptz
);
CREATE INDEX matches_p1_idx ON matches(p1);
CREATE INDEX matches_p2_idx ON matches(p2);

CREATE TABLE invites (
    id          uuid PRIMARY KEY,
    from_user   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_user     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    match_id    uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    status      text NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invites_to_idx ON invites(to_user, status);
