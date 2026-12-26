ALTER TABLE topics ADD COLUMN mode TEXT NOT NULL DEFAULT 'track'
  CHECK (mode IN ('favorite', 'research', 'track'));

CREATE TABLE radar_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  acknowledged_at TEXT
);

CREATE TABLE mcp_subscriptions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  previous_secret TEXT,
  rotated_at TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE mcp_deliveries (
  event_id TEXT NOT NULL REFERENCES radar_events (id),
  subscription_id TEXT NOT NULL REFERENCES mcp_subscriptions (id) ON DELETE CASCADE,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at TEXT NOT NULL,
  leased_until TEXT NOT NULL DEFAULT '',
  outcome TEXT,
  PRIMARY KEY (event_id, subscription_id)
);

CREATE INDEX mcp_deliveries_due ON mcp_deliveries (outcome, next_at, leased_until);
