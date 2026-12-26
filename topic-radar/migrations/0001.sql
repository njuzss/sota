CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  intent TEXT NOT NULL,
  seed_url TEXT NOT NULL,
  seed_summary TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('event','research','project','other')),
  status TEXT NOT NULL CHECK (status IN ('active','paused','archived')),
  priority INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 2),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  next_check_at TEXT NOT NULL,
  last_success_at TEXT,
  last_attempt_at TEXT,
  last_outcome TEXT,
  note TEXT NOT NULL DEFAULT '',
  state_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS topics_due ON topics (status, next_check_at, priority);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  request_key TEXT NOT NULL UNIQUE,
  claimed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_topics (
  batch_id TEXT NOT NULL REFERENCES batches (id),
  topic_id TEXT NOT NULL REFERENCES topics (id),
  revision INTEGER NOT NULL,
  input_json TEXT NOT NULL,
  PRIMARY KEY (batch_id, topic_id)
);

CREATE INDEX IF NOT EXISTS batch_topics_topic ON batch_topics (topic_id, revision, batch_id);

CREATE TABLE IF NOT EXISTS findings (
  topic_id TEXT NOT NULL REFERENCES topics (id),
  fingerprint TEXT NOT NULL,
  data_json TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  batch_id TEXT NOT NULL REFERENCES batches (id),
  PRIMARY KEY (topic_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS findings_latest ON findings (topic_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS checks (
  batch_id TEXT NOT NULL REFERENCES batches (id),
  topic_id TEXT NOT NULL REFERENCES topics (id),
  outcome TEXT NOT NULL,
  note TEXT NOT NULL,
  checked_sources_json TEXT NOT NULL,
  receipt TEXT NOT NULL,
  received_at TEXT NOT NULL,
  PRIMARY KEY (batch_id, topic_id)
);
