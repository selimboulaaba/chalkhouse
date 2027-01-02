-- Rooms with three tables each. A match is one rack at one table of a room.
CREATE TABLE rooms (
    id          uuid PRIMARY KEY,
    code        text NOT NULL UNIQUE,
    name        text NOT NULL,
    -- Listed for everyone. A private room opens with its code or an invite.
    is_public   boolean NOT NULL DEFAULT false,
    host        uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    seen_at     timestamptz NOT NULL DEFAULT now(),
    closed_at   timestamptz
);
CREATE INDEX rooms_open_idx ON rooms(seen_at) WHERE closed_at IS NULL;

-- Who may come in, and who may not anymore.
CREATE TABLE room_members (
    room_id     uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    banned      boolean NOT NULL DEFAULT false,
    joined_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (room_id, user_id)
);

-- Everyone who started a rack. Replaces matches.p1 and p2, which hold the first player of each side.
CREATE TABLE match_players (
    match_id    uuid NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    side        smallint NOT NULL CHECK (side IN (0, 1)),
    place       smallint NOT NULL DEFAULT 0 CHECK (place IN (0, 1)),
    PRIMARY KEY (match_id, user_id)
);
CREATE INDEX match_players_user_idx ON match_players(user_id);

ALTER TABLE matches
    ALTER COLUMN code DROP NOT NULL,
    ADD COLUMN room_id  uuid REFERENCES rooms(id) ON DELETE SET NULL,
    ADD COLUMN table_no smallint,
    ADD COLUMN doubles  boolean NOT NULL DEFAULT false,
    ADD COLUMN winner_side smallint,
    -- Which place of each side shoots when that side is at the table.
    ADD COLUMN shooters smallint[] NOT NULL DEFAULT '{0,0}';
CREATE INDEX matches_room_idx ON matches(room_id) WHERE status = 'playing';

INSERT INTO match_players (match_id, user_id, side) SELECT id, p1, 0 FROM matches;
INSERT INTO match_players (match_id, user_id, side) SELECT id, p2, 1 FROM matches WHERE p2 IS NOT NULL
    ON CONFLICT DO NOTHING;

UPDATE matches SET winner_side = CASE WHEN winner = p1 THEN 0 ELSE 1 END WHERE winner IS NOT NULL;

-- Matches still open become rooms with the same id and code, so their links keep working.
INSERT INTO rooms (id, code, name, host, created_at)
    SELECT m.id, m.code, COALESCE(u.username::text || '''s room', 'Pool room'), m.p1, m.created_at
    FROM matches m JOIN users u ON u.id = m.p1 WHERE m.status <> 'finished';
INSERT INTO room_members (room_id, user_id)
    SELECT p.match_id, p.user_id FROM match_players p JOIN rooms r ON r.id = p.match_id;
UPDATE matches SET room_id = id, table_no = CASE WHEN rules LIKE 'snooker%' THEN 0 ELSE 1 END WHERE status <> 'finished';

ALTER TABLE invites
    ALTER COLUMN match_id DROP NOT NULL,
    ADD COLUMN room_id uuid REFERENCES rooms(id) ON DELETE CASCADE;
UPDATE invites i SET room_id = i.match_id FROM rooms r WHERE r.id = i.match_id;
CREATE INDEX invites_room_idx ON invites(room_id);
