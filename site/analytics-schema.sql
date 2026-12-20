-- Analytics storage for the Loom website (Cloudflare D1).
-- Apply with:
--   npx wrangler d1 execute loom-analytics --remote --file=./site/analytics-schema.sql
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  kind TEXT NOT NULL CHECK (kind IN ('view', 'click')),
  path TEXT NOT NULL,
  target TEXT,
  referrer TEXT,
  country TEXT,
  session TEXT
);

CREATE INDEX IF NOT EXISTS events_ts ON events (ts);
CREATE INDEX IF NOT EXISTS events_kind_ts ON events (kind, ts);
