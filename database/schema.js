// CYBER HACKER - PostgreSQL schema (Supabase in production, embedded PGlite locally).
// Timestamps are milliseconds stored as DOUBLE PRECISION so both drivers return plain JS numbers.
// Row Level Security is enabled with no policies: Supabase's public REST API (anon key) cannot read or
// write these tables. Only the game server, which connects with the database password, can.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS players (
  id          TEXT PRIMARY KEY,
  token_hash  TEXT NOT NULL,
  nickname    TEXT NOT NULL,
  avatar      TEXT NOT NULL DEFAULT 'ghost',
  xp          INTEGER NOT NULL DEFAULT 0,
  coins       INTEGER NOT NULL DEFAULT 100,
  rating      INTEGER NOT NULL DEFAULT 1000,
  wins        INTEGER NOT NULL DEFAULT 0,
  losses      INTEGER NOT NULL DEFAULT 0,
  draws       INTEGER NOT NULL DEFAULT 0,
  created_at  DOUBLE PRECISION NOT NULL,
  last_seen   DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS mission_progress (
  player_id     TEXT NOT NULL,
  mission_id    TEXT NOT NULL,
  best_stars    INTEGER NOT NULL DEFAULT 0,
  best_score    INTEGER NOT NULL DEFAULT 0,
  completions   INTEGER NOT NULL DEFAULT 0,
  no_hint       INTEGER NOT NULL DEFAULT 0,
  first_at      DOUBLE PRECISION,
  PRIMARY KEY (player_id, mission_id)
);

CREATE TABLE IF NOT EXISTS mission_sessions (
  id          TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL,
  mission_id  TEXT NOT NULL,
  started_at  DOUBLE PRECISION NOT NULL,
  hints_used  INTEGER NOT NULL DEFAULT 0,
  attempts    INTEGER NOT NULL DEFAULT 0,
  seed        INTEGER NOT NULL,
  done        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sessions_player ON mission_sessions(player_id);

CREATE TABLE IF NOT EXISTS inventory (
  player_id  TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  qty        INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (player_id, item_id)
);

CREATE TABLE IF NOT EXISTS achievements (
  player_id       TEXT NOT NULL,
  achievement_id  TEXT NOT NULL,
  unlocked_at     DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (player_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  player_id   TEXT NOT NULL,
  type        TEXT NOT NULL,
  ref         TEXT,
  xp          INTEGER NOT NULL DEFAULT 0,
  coins       INTEGER NOT NULL DEFAULT 0,
  created_at  DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_player ON events(player_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_time ON events(created_at);

CREATE TABLE IF NOT EXISTS claims (
  player_id   TEXT NOT NULL,
  claim_key   TEXT NOT NULL,
  created_at  DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (player_id, claim_key)
);

CREATE TABLE IF NOT EXISTS matches (
  id          TEXT PRIMARY KEY,
  mode        TEXT NOT NULL,
  rated       INTEGER NOT NULL,
  started_at  DOUBLE PRECISION NOT NULL,
  ended_at    DOUBLE PRECISION NOT NULL,
  result      TEXT NOT NULL
);

-- ---------- multiplayer (stateless servers: all state lives here) ----------
CREATE TABLE IF NOT EXISTS mp_presence (
  player_id   TEXT PRIMARY KEY,
  last_seen   DOUBLE PRECISION NOT NULL,
  room_code   TEXT
);
CREATE INDEX IF NOT EXISTS idx_presence_seen ON mp_presence(last_seen);

CREATE TABLE IF NOT EXISTS mp_rooms (
  code        TEXT PRIMARY KEY,
  state       JSONB NOT NULL,
  is_open     INTEGER NOT NULL DEFAULT 1,
  updated_at  DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS mp_queue (
  player_id   TEXT PRIMARY KEY,
  mode        TEXT NOT NULL,
  joined_at   DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS mp_invites (
  from_id     TEXT NOT NULL,
  to_id       TEXT NOT NULL,
  mode        TEXT NOT NULL,
  expires_at  DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (from_id, to_id)
);

CREATE TABLE IF NOT EXISTS mp_events (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  channel     TEXT NOT NULL,
  ev          TEXT NOT NULL,
  data        JSONB NOT NULL,
  created_at  DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mp_events_channel ON mp_events(channel, created_at);
`;

export const TABLES = ['players', 'mission_progress', 'mission_sessions', 'inventory', 'achievements', 'events', 'claims',
  'matches', 'mp_presence', 'mp_rooms', 'mp_queue', 'mp_invites', 'mp_events'];

// Lock the tables away from Supabase's auto-generated REST API (roles anon/authenticated).
export const LOCKDOWN = TABLES.map((t) => `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`).join('\n') + `
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ${TABLES.join(', ')} FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ${TABLES.join(', ')} FROM authenticated';
  END IF;
END $$;
`;
