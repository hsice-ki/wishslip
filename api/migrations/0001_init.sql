CREATE TABLE lists (
  id TEXT PRIMARY KEY,
  owner_key_hash TEXT NOT NULL,
  -- NULL for a main list the daily job created; the next POST of a main list adopts it.
  edit_token_hash TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('main', 'occasion')),
  title TEXT NOT NULL,
  owner_name TEXT,
  occasion TEXT,
  theme TEXT NOT NULL,
  event_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_active_at TEXT NOT NULL
);

CREATE UNIQUE INDEX lists_one_main_per_owner ON lists (owner_key_hash) WHERE kind = 'main';
CREATE INDEX lists_event_date ON lists (event_date);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL REFERENCES lists (id) ON DELETE CASCADE,
  url TEXT,
  title TEXT NOT NULL,
  image_url TEXT,
  site_name TEXT,
  site_icon TEXT,
  price TEXT,
  note TEXT,
  starred INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL,
  claim_token_hash TEXT,
  claim_name TEXT
);

CREATE INDEX items_list ON items (list_id);

CREATE TABLE unfurl_cache (
  url TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);

CREATE TABLE rate_limits (
  key TEXT NOT NULL,
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
);
