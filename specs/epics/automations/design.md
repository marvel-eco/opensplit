# Design

## 1. One daily job, several steps
`apps/projects-worker/src/splits/scheduled.ts` runs once a day (21:17 UTC on
stage and prod). Each automation is its own file exporting one function
`(db, now) => Promise<Result>`, called from `runDaily` inside its own
try/catch, and logged as one structured line (`job: "recurring.run"`, …). One
step failing never stops the next. Every step takes `now` as an argument so
tests choose the day.

Each step is **idempotent for a day**: running the job twice on one date does
the work once. Each step works in **bounded batches** (500 rows a run) and
leaves the rest for the next day.

The worker can deploy before a migration has run. A step whose table is
missing logs a failure and is tried again the next day; no request path may
depend on these tables.

**Rejected:** Cloudflare Queues or a Durable Object alarm per rule. A daily
sweep is enough for date-granular work and adds no new infrastructure.

## 2. Repeating expenses (AU1)
- A rule is due when it is active and `next_run_date <= today` (UTC).
- The job creates the expense from `template_json` with `expense_date =
  next_run_date` and `recurring_rule_id` set, through the same code path a
  person's own save uses, so shares, balances, notifications (`expense_added`)
  and live events behave exactly as for a typed expense. The rule's creator is
  the expense's `created_by`.
- Then `next_run_date` moves on by the cadence (weekly, biweekly, monthly,
  yearly). Monthly and yearly keep the day of month, clamped to the month's
  last day (the 31st becomes the 30th or 28th, and returns to the 31st).
- **Once per date.** Migration 410 adds a unique index on
  `(recurring_rule_id, expense_date)` where the rule id is not null. A second
  attempt for the same date is skipped, and the date still advances.
- **The expense that started the rule is its first run.** The app creates the
  rule with `nextRunDate` equal to that expense's date. If an expense for the
  rule already exists on a due date, the job only advances the date.
- **No backfill storm.** A rule overdue by more than one period creates one
  expense, dated its most recent due date, and jumps to the next future date.
- **A rule that can't run is paused**, not retried forever: its group is
  archived or gone, or someone in its template is no longer a member. The
  creator gets a `reminder` notification saying which rule was paused and why.

## 3. Settle-up nudges (AU2)
- Once a week at most, a person gets one notification when they owe overall
  (net, in any one currency) and have recorded no payment in the last 14 days.
- One notice whatever the number of people: "You owe 3 people ₹2,450. Settle
  up when you can." It names the person when there is only one.
- It uses the existing `reminder` type, so turning Reminders off in Account →
  Notifications turns these off too. No new setting.
- Migration 420 adds `split_nudges (user_id PRIMARY KEY, last_nudged_at)`.
- A net debt under 100 minor units (₹1, $1) is ignored: nobody needs a
  reminder about ₹0.50.
- Open splits don't count (they are not in balances until finalized).
- A tap opens Home.

**Rejected:** nudging per debt. Five debts would be five notifications.

## 4. Monthly summary (AU3)
- On the first run of a month, each person with a share in the month before
  gets one notification of a new type `monthly_summary`: "Your November:
  ₹12,400 across 34 expenses. Most on Dining."
- Sums are the person's share, as on the Insights page, in their most-used
  currency that month. Other currencies are counted in words ("and 2 expenses
  in USD"), never converted.
- A tap opens the Insights page.
- Migration 430 adds `split_monthly_summaries (user_id, month, sent_at)` with
  primary key `(user_id, month)`, which makes the step safe to run again and
  lets a missed 1st be caught up on the 2nd.
- The type appears in Account → Notifications and can be turned off.

## 5. What every step shares
- Notifications from the system use actor `spliteco` / "SplitEco", as RS-5's
  bill notices do.
- Account deletion (`forgetAccount`) removes the person's rows from each new
  table, outside its atomic batch, like the tables before them.
- Tests run against in-memory SQLite with the real migrations, as
  `tests/projects-worker/src/splits-scan-bills.test.ts` does.
