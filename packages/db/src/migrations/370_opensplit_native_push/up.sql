-- 370_opensplit_native_push: FCM registration tokens, one row per installed
-- phone app a person signed in on (epic mobile-apps, MB-5). Per user, like
-- split_push_subscriptions: a token moves to whoever signed in on that phone last.
CREATE TABLE IF NOT EXISTS split_native_push_tokens (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  token       TEXT NOT NULL,
  platform    TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_split_native_push_token ON split_native_push_tokens (token);
CREATE INDEX IF NOT EXISTS idx_split_native_push_user ON split_native_push_tokens (user_id);
