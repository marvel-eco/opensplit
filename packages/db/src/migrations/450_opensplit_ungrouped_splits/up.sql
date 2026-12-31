-- 450_opensplit_ungrouped_splits: find a person's splits without a group (UG-2).
--
-- Context: projects
-- Epic: ungrouped-splits (UG1)
--
-- A split without a group is stored in the org of the person who added it,
-- and each person in it reads it from there. Those reads start from the
-- person, and the indexes so far start from the expense or the org.
-- They cross orgs on purpose, so these lead with the person, not with org_id
-- and project_id; the queries that use them check who is in the split.
-- idx_split_settlements_from (420) already covers the payer of a payment.

CREATE INDEX IF NOT EXISTS idx_split_expense_shares_user
  ON split_expense_shares (user_id, expense_id);

CREATE INDEX IF NOT EXISTS idx_split_expense_payers_user
  ON split_expense_payers (user_id, expense_id);

CREATE INDEX IF NOT EXISTS idx_split_settlements_to
  ON split_settlements (to_user_id, settled_at);
