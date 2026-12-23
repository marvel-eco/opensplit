-- 440_opensplit_budgets: monthly budgets (BG-2).
--
-- Context: projects
-- Epic: budgets
--
-- split_budgets: one person's monthly limit on their own share, for one
-- category or for everything ('all'), in one currency. Yours alone, like
-- bills: not tied to an org or a group. The server stores limits only; what
-- was spent is worked out by the app from the expenses Insights shows.

CREATE TABLE IF NOT EXISTS split_budgets (
  user_id     TEXT NOT NULL,
  category    TEXT NOT NULL,   -- a SplitExpenseCategory, or 'all'
  currency    TEXT NOT NULL,
  limit_cents INTEGER NOT NULL,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (user_id, category, currency)
);
