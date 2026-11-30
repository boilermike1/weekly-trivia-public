-- Weekly Trivia: one round per week, 10 questions plus 3 spares, and every play.

CREATE TABLE trivia_rounds (
  id            TEXT PRIMARY KEY,             -- random UUID
  week_of       TEXT NOT NULL,                -- the Monday the round goes live, YYYY-MM-DD (in TIMEZONE)
  status        TEXT NOT NULL DEFAULT 'draft',-- draft | scheduled | live | archived | rejected
  category      TEXT NOT NULL,                -- keyword | initials | before-after | pattern | wordpair | lyrics | tv-tagline | other
  theme_line    TEXT NOT NULL,                -- the instruction line printed at the top of the sheet
  example       TEXT,                         -- the "E.g." line
  check_summary TEXT,                         -- the drafting session's fact-check summary
  created_at    INTEGER NOT NULL,             -- unix ms
  approved_at   INTEGER,
  published_at  INTEGER
);
-- At most one round per week that is still in play (drafts can be replaced).
CREATE UNIQUE INDEX trivia_rounds_week_active
  ON trivia_rounds (week_of) WHERE status IN ('scheduled', 'live', 'archived');
CREATE INDEX trivia_rounds_status ON trivia_rounds (status, week_of);

CREATE TABLE trivia_questions (
  round_id    TEXT NOT NULL REFERENCES trivia_rounds(id),
  n           INTEGER NOT NULL,               -- 1-10 on the sheet, 11-13 for spares
  clue        TEXT NOT NULL,
  answer      TEXT NOT NULL,                  -- canonical answer
  accepted    TEXT NOT NULL DEFAULT '[]',     -- JSON array of other accepted forms
  spare       INTEGER NOT NULL DEFAULT 0,     -- 1 = spare, not on the sheet
  difficulty  INTEGER,                        -- 1 easy, 2 medium, 3 hard (drafter's guess)
  source_note TEXT,                           -- where the facts came from
  check_note  TEXT,                           -- fact-check result
  PRIMARY KEY (round_id, n)
);

CREATE TABLE trivia_plays (
  id                   TEXT PRIMARY KEY,      -- random UUID
  round_id             TEXT NOT NULL REFERENCES trivia_rounds(id),
  created_at           INTEGER NOT NULL,      -- unix ms
  visitor              TEXT NOT NULL,         -- salted hash of the IP, never the IP itself
  display_name         TEXT NOT NULL,         -- as shown on the standings (after screening)
  is_admin             INTEGER NOT NULL DEFAULT 0,  -- 1 = the host's blind play
  counts_for_standings INTEGER NOT NULL DEFAULT 1,  -- 0 for archive practice plays
  answers              TEXT NOT NULL,         -- JSON array of 10 typed answers
  results              TEXT,                  -- JSON array of {n, correct, note}
  score                INTEGER,
  cost_usd             REAL NOT NULL DEFAULT 0
);
CREATE INDEX trivia_plays_round ON trivia_plays (round_id, counts_for_standings, score DESC, created_at);
CREATE INDEX trivia_plays_visitor ON trivia_plays (visitor, created_at);
