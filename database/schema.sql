-- CYBER HACKER - SQLite schema (portable to PostgreSQL with minor type changes)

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
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mission_progress (
  player_id     TEXT NOT NULL,
  mission_id    TEXT NOT NULL,
  best_stars    INTEGER NOT NULL DEFAULT 0,
  best_score    INTEGER NOT NULL DEFAULT 0,
  completions   INTEGER NOT NULL DEFAULT 0,
  no_hint       INTEGER NOT NULL DEFAULT 0,
  first_at      INTEGER,
  PRIMARY KEY (player_id, mission_id)
);

CREATE TABLE IF NOT EXISTS mission_sessions (
  id          TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL,
  mission_id  TEXT NOT NULL,
  started_at  INTEGER NOT NULL,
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
  unlocked_at     INTEGER NOT NULL,
  PRIMARY KEY (player_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id   TEXT NOT NULL,
  type        TEXT NOT NULL,
  ref         TEXT,
  xp          INTEGER NOT NULL DEFAULT 0,
  coins       INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_player ON events(player_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_time ON events(created_at);

CREATE TABLE IF NOT EXISTS claims (
  player_id   TEXT NOT NULL,
  claim_key   TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (player_id, claim_key)
);

CREATE TABLE IF NOT EXISTS matches (
  id          TEXT PRIMARY KEY,
  mode        TEXT NOT NULL,
  rated       INTEGER NOT NULL,
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER NOT NULL,
  result      TEXT NOT NULL
);
