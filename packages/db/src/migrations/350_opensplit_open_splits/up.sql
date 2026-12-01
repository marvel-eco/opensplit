-- 350_opensplit_open_splits: Open splits (status + preserved draft split-options state).
--
-- Context: projects
-- Epic: live-split (LS1)
--
-- Any expense in split_expenses can be saved with status = 'open' (unfinished,
-- editable collaboratively across all split modes, excluded from overall/group/
-- friend/simplified balances until finalized). draft_state_json stores the full
-- SplitDraftState (including itemized cards even when another mode is selected)
-- until the split is finalized, at which point draft_state_json is cleared and
-- finalized_at / finalized_by are stamped.

ALTER TABLE split_expenses
  ADD COLUMN status TEXT NOT NULL DEFAULT 'finalized'
  CHECK (status IN ('open', 'finalized'));

ALTER TABLE split_expenses ADD COLUMN draft_state_json TEXT;
ALTER TABLE split_expenses ADD COLUMN finalized_at TEXT;
ALTER TABLE split_expenses ADD COLUMN finalized_by TEXT;

CREATE INDEX IF NOT EXISTS idx_split_expenses_group_status
  ON split_expenses (org_id, group_id, status, expense_date DESC);
