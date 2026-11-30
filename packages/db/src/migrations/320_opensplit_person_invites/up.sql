-- 320_opensplit_person_invites: an invite made for one person in a group (a
-- placeholder added by name). Opening it joins the group AS that person, so
-- nobody picks "that's me" from a list.
CREATE TABLE IF NOT EXISTS split_person_invites (
  code        TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  group_id    TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  used_by     TEXT,
  used_at     TEXT
);

CREATE INDEX IF NOT EXISTS idx_split_person_invites_person ON split_person_invites (org_id, group_id, user_id);
