# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| AU0 | Spec | AU-1 | In review | this PR |
| AU1 | Repeating expenses repeat | AU-2 | Not started | |
| AU2 | Settle-up nudges | AU-3 | Not started | |
| AU3 | Monthly summary | AU-4 | In review | the AU-4 pull request |

## AU3 as built (AU-4)
- `apps/projects-worker/src/splits/monthly-summary.ts` exports
  `sendMonthlySummaries(db, now)`; `runDaily` calls it in its own try/catch
  and logs `job: "summary.run"` with `month`, `sent`, `skipped` (people who
  turned the type off) and `more` (people left for the next run).
- Every run looks at the calendar month before `now` (UTC), so a missed 1st
  is caught up on any later day of the month. Migration 430 adds
  `split_monthly_summaries` and an index on `split_expenses (expense_date)`,
  because the step reads one month across every org.
- A person is claimed in `split_monthly_summaries` before they are written
  to, 30 people a statement and 500 a run. If the notification can't be
  written the claim is taken back, so the next run tries again.
- The share is counted as Insights counts it: expenses that aren't deleted,
  where the person's share is above zero, by the expense's date, personal
  expenses and open splits included. A person's month is added up across
  every org they have expenses in; the notification row is stored under the
  org most of those expenses were in.
- The notification's title is "Your November" and its body "₹12,400 across 34
  expenses. Most on Dining." Amounts are grouped (rupees the Indian way) and
  drop ".00". With one category the body ends "All on Dining." Other
  currencies read ", and 2 expenses in USD and 1 in EUR"; after three it says
  "and 2 more currencies". A tie between currencies goes to the code that
  sorts first, as on Insights.
- In the app a tap opens Insights. A tapped push opens `/orgs?insights=1`,
  which the app reads once and opens Insights from.
- `forgetAccount` deletes the person's `split_monthly_summaries` rows.

## Departures from design.md
- **AU3: the sentence is split over title and body** ("Your November" /
  "₹12,400 across 34 expenses. Most on Dining."), as the inbox and a push
  both show a title line above the body.
- **AU3: a person who turned the type off is still marked for the month**, so
  they are not worked out again every day. Turning it back on mid-month does
  not send that month's summary late.
- **AU3: migration 430 also adds an index** on `split_expenses (expense_date)`.
- **AU3, not handled:** a deleted account keeps its shares under its old id,
  so it is still summarized each month into an inbox nobody reads, as it
  already is for `expense_added`. Its `split_monthly_summaries` rows come back
  with it. Needs a way to tell a deleted account from a live one.

