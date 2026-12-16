-- 390_opensplit_placeholder_phones: a phone number for a person who has no
-- account yet (imported from Splitwise, or added by name), so they join as
-- themselves when someone verifies that number (epic phone-sign-in, PS-9).
--
-- Org-scoped like split_group_members (no project_id: SplitEco data lives at
-- the org). One number per placeholder; a number may wait for several
-- placeholders across groups and orgs. The row goes once it is claimed.
CREATE TABLE IF NOT EXISTS split_placeholder_phones (
  org_id          TEXT NOT NULL,
  group_id        TEXT NOT NULL,
  placeholder_id  TEXT NOT NULL,
  e164            TEXT NOT NULL,
  created_by      TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  PRIMARY KEY (org_id, placeholder_id)
);

CREATE INDEX IF NOT EXISTS idx_split_placeholder_phones_e164 ON split_placeholder_phones (e164);
