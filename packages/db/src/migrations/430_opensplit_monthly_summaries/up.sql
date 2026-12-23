-- 430_opensplit_monthly_summaries: one summary of last month per person (AU-4).
--
-- Context: projects
-- Epic: automations (AU3)
--
-- split_monthly_summaries: who has been sent the summary of which month
-- (month is YYYY-MM, UTC). One row per person per month, so the daily job
-- sends each summary once, however often it runs, and a run missed on the
-- 1st is caught up on a later day. A person is a user across every org_id
-- and project_id they have expenses in, so the row carries neither.
--
-- idx_split_expenses_date: the job reads one month of expenses across every
-- org, and the indexes so far all start with org_id.

CREATE TABLE IF NOT EXISTS split_monthly_summaries (
  user_id TEXT NOT NULL,
  month   TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (user_id, month)
);

CREATE INDEX IF NOT EXISTS idx_split_expenses_date
  ON split_expenses (expense_date);
