-- Friend visits: D1 tables. docs/visits/design.md, "The server".
CREATE TABLE IF NOT EXISTS dhabas (
  code        TEXT PRIMARY KEY,      -- random, made on the phone
  secret_hash TEXT NOT NULL,         -- SHA-256 of the phone's secret
  summary     TEXT NOT NULL,         -- JSON, numbers and built-in ids only
  total       INTEGER NOT NULL DEFAULT 0,  -- visits counted
  taps        INTEGER NOT NULL DEFAULT 0,  -- helping taps made in those visits
  seen_day    INTEGER NOT NULL       -- days since 1970, last time the owner's game called
);

CREATE TABLE IF NOT EXISTS visits (
  code    TEXT NOT NULL,
  visitor TEXT NOT NULL,             -- random, made on the visitor's phone
  day     INTEGER NOT NULL,
  PRIMARY KEY (code, visitor, day)
);
CREATE INDEX IF NOT EXISTS visits_day ON visits (day);
