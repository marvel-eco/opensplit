-- 360_opensplit_expense_source: which partner app posted an expense.
--
-- Context: projects
-- Epic: spliteco-hub (HB-5)
--
-- source is the partner app's client id (e.g. 'cookpool'), set by the server
-- from the delegated token's partner client, never from the request body; NULL
-- for anything made in SplitEco itself. source_ref is the partner's own id for
-- the expense. updated_by is who last changed the row, so a partner can see
-- someone else edited it. No backfill: existing rows stay NULL.

ALTER TABLE split_expenses ADD COLUMN source TEXT;
ALTER TABLE split_expenses ADD COLUMN source_ref TEXT;
ALTER TABLE split_expenses ADD COLUMN updated_by TEXT;

CREATE INDEX IF NOT EXISTS idx_split_expenses_group_source
  ON split_expenses (group_id, source);
