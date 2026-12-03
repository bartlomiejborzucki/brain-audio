CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  disabled      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE groups (
  id       INTEGER PRIMARY KEY,
  name     TEXT    NOT NULL,
  icon     TEXT,
  gradient TEXT,
  bg_image TEXT,
  sort     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE lists (
  id          INTEGER PRIMARY KEY,
  group_id    INTEGER NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  name        TEXT    NOT NULL,
  description TEXT,
  icon        TEXT,
  gradient    TEXT,
  bg_image    TEXT,
  sort        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX lists_group ON lists (group_id, sort);

CREATE TABLE list_dirs (
  list_id  INTEGER NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  rel_path TEXT    NOT NULL,
  PRIMARY KEY (list_id, rel_path)
) WITHOUT ROWID;

CREATE TABLE tracks (
  id            INTEGER PRIMARY KEY,
  rel_path      TEXT    NOT NULL UNIQUE,
  dir           TEXT    NOT NULL,
  filename      TEXT    NOT NULL,
  size          INTEGER NOT NULL,
  mtime         INTEGER NOT NULL,
  title         TEXT,
  artist        TEXT,
  album         TEXT,
  album_artist  TEXT,
  genre         TEXT,
  year          INTEGER,
  track_no      INTEGER,
  disc_no       INTEGER,
  duration      REAL,
  codec         TEXT,
  container     TEXT,
  sample_rate   INTEGER,
  bit_depth     INTEGER,
  bitrate       INTEGER,
  channels      INTEGER,
  lossless      INTEGER,
  has_cover     INTEGER,
  meta_error    TEXT,
  added_at      INTEGER NOT NULL,
  scanned_at    INTEGER NOT NULL,
  missing_since INTEGER
);
CREATE INDEX tracks_dir ON tracks (dir);
CREATE INDEX tracks_added ON tracks (added_at DESC);

-- Search index, rowid = tracks.id. Maintained by the application.
CREATE VIRTUAL TABLE tracks_fts USING fts5 (
  title, artist, album, genre, path, tags,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE ratings (
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  track_id   INTEGER NOT NULL REFERENCES tracks (id) ON DELETE CASCADE,
  stars      INTEGER CHECK (stars BETWEEN 1 AND 5),
  favorite   INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, track_id)
) WITHOUT ROWID;
CREATE INDEX ratings_fav ON ratings (user_id, favorite);

CREATE TABLE tags (
  id    INTEGER PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE COLLATE NOCASE,
  color TEXT
);

CREATE TABLE track_tags (
  track_id INTEGER NOT NULL REFERENCES tracks (id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  added_by INTEGER REFERENCES users (id) ON DELETE SET NULL,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (track_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX track_tags_tag ON track_tags (tag_id);

CREATE TABLE plays (
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  track_id   INTEGER NOT NULL REFERENCES tracks (id) ON DELETE CASCADE,
  list_id    INTEGER REFERENCES lists (id) ON DELETE SET NULL,
  played_at  INTEGER NOT NULL,
  seconds    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX plays_user_time ON plays (user_id, played_at DESC);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT
) WITHOUT ROWID;
