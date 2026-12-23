-- 410_opensplit_recurring_runs: repeating expenses are added on their day (AU-2).
--
-- Context: projects
-- Epic: automations
--
-- One expense per rule per date: the daily job (splits/recurring-run.ts) can
-- run twice, or crash between saving an expense and moving its rule on,
-- without adding the same expense again. Deleted expenses count too, so a
-- repeat someone deleted is not added back.
--
-- split_recurring_rules.anchor_day: the day of the month a monthly or yearly
-- rule aims for (1-31), so a rule for the 31st that lands on the 30th or 28th
-- returns to the 31st. NULL means "the day of next_run_date", which is true
-- of every rule that has never run; the job fills it in on the first run.

CREATE UNIQUE INDEX IF NOT EXISTS idx_split_expenses_recurring_run
  ON split_expenses (recurring_rule_id, expense_date)
  WHERE recurring_rule_id IS NOT NULL;

ALTER TABLE split_recurring_rules ADD COLUMN anchor_day INTEGER;
