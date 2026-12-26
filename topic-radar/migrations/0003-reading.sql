CREATE TABLE IF NOT EXISTS read_markers (
  topic_id TEXT PRIMARY KEY REFERENCES topics (id),
  read_through TEXT NOT NULL
);
