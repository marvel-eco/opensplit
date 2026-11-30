-- 310_opensplit_push: Web Push subscriptions, one row per browser/device a
-- person turned notifications on in. Per user (not org), like the inbox.
CREATE TABLE IF NOT EXISTS split_push_subscriptions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  endpoint    TEXT NOT NULL,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  user_agent  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_split_push_endpoint ON split_push_subscriptions (endpoint);
CREATE INDEX IF NOT EXISTS idx_split_push_user ON split_push_subscriptions (user_id);
