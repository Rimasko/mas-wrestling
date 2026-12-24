CREATE TABLE IF NOT EXISTS users (
  id         TEXT PRIMARY KEY,
  nickname   TEXT NOT NULL,
  consent_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS identities (
  provider TEXT NOT NULL CHECK (provider IN ('google','yandex','telegram','dev')),
  subject  TEXT NOT NULL,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject)
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tournaments (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  division    TEXT NOT NULL,
  size        INTEGER NOT NULL,
  level       TEXT NOT NULL,
  fighter     TEXT NOT NULL,
  champion    INTEGER NOT NULL,
  replay_used INTEGER NOT NULL,
  score       INTEGER NOT NULL,
  finished_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tournaments_score ON tournaments (division, score DESC);
CREATE INDEX IF NOT EXISTS tournaments_winners ON tournaments (division, champion, finished_at DESC);
CREATE INDEX IF NOT EXISTS tournaments_user ON tournaments (user_id);

CREATE TABLE IF NOT EXISTS matches (
  id            TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  stage         INTEGER NOT NULL,
  opponent      TEXT NOT NULL,
  won           INTEGER NOT NULL,
  wins          INTEGER NOT NULL,
  losses        INTEGER NOT NULL,
  score         INTEGER NOT NULL,
  bouts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS matches_tournament ON matches (tournament_id);

CREATE TABLE IF NOT EXISTS progress (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  unlocked   TEXT NOT NULL,
  current    TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS counters (
  cohort TEXT NOT NULL,  -- дата первого визита, ГГГГ-ММ-ДД
  tag    TEXT NOT NULL,  -- метка ссылки или пусто
  event  TEXT NOT NULL,
  n      INTEGER NOT NULL,
  PRIMARY KEY (cohort, tag, event)
);
