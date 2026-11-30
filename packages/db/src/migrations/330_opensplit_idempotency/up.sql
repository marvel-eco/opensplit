-- 330_opensplit_idempotency: one row per (person, Idempotency-Key) for splits
-- writes, so a double tap or a retry after a slow network replays the first
-- result instead of adding the expense twice. Kept 24 hours.
CREATE TABLE IF NOT EXISTS split_idempotency (
  user_id     TEXT NOT NULL,
  key         TEXT NOT NULL,
  method      TEXT NOT NULL,
  path        TEXT NOT NULL,
  status      INTEGER,
  body        TEXT,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_split_idempotency_created ON split_idempotency (created_at);
