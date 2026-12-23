# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| AU0 | Spec | AU-1 | In review | this PR |
| AU1 | Repeating expenses repeat | AU-2 | In review | #131 |
| AU2 | Settle-up nudges | AU-3 | In review | #133 |
| AU3 | Monthly summary | AU-4 | In review | #130 |

## AU1 as built
- `apps/projects-worker/src/splits/recurring-run.ts` exports
  `runRecurring(db, now, env?)`. `runDaily` calls it in its own try/catch and
  logs one line: `{"job":"recurring.run","due":…,"created":…,"skipped":…,"paused":…,"failed":…,"ms":…}`.
  `skipped` is a rule that already had its expense for the date and only moved
  on; `failed` is a rule that threw, which stays due for the next day.
- The expense is saved by `saveRecurringExpense` in `router.ts`, which calls
  the same `createExpense` a person's save does (now taking the rule's id),
  then `notifyExpense` (`expense_added`, from the rule's creator) and the live
  event. Up to 500 rules a run, oldest due date first.
- Migration `410_opensplit_recurring_runs`: the unique index on
  `split_expenses (recurring_rule_id, expense_date)` where the rule id is not
  null, and `split_recurring_rules.anchor_day`.
- Order of writes: the expense, then the rule's date. A crash between them
  leaves a due rule whose expense exists; the next run only moves the date.
- A rule is paused when its group is gone or archived, when its creator, payer
  or anyone it is split with is not a member of the group, or when its
  template can't be read or the save path refuses it. The creator gets one
  `reminder` from SplitEco: "“Rent” has stopped repeating", with the reason.
  A rule with no group (between friends) has no membership to check.
- Deleting an account deletes the rules that person made.
- Tests: `tests/projects-worker/src/splits-recurring-run.test.ts`.

### The first expense was not linked to its rule
The app saves the expense, then the rule with `nextRunDate` equal to that
expense's date, and until now nothing tied the two together: `createExpense`
never set `recurring_rule_id`, so the unique index alone could not see the
first expense. Two things handle it:
1. `POST /recurring` takes an optional `firstExpenseId`, which the app now
   sends. The server links that expense to the rule if it is the caller's own
   and not already linked.
2. For rules made before this (or by an app that has not updated), the job
   looks, only while a rule has no linked expense at all, for an unlinked
   expense by the same person in the same group on the due date that either
   has the rule's description, amount and currency or was saved in the 15
   minutes before the rule. It links it and moves the date on.

## AU2 as built
`splits/nudges.ts` exports `sendNudges(db, now)`; `runDaily` calls it in its
own try/catch and logs `job: "nudges.run"` with `checked`, `nudged` and `more`
(true when the run was full and people wait for the next day).

A person gets one `reminder` notice from `spliteco` / "SplitEco" when they owe
100 minor units or more in at least one currency, already owed that much 14
days ago, have recorded no payment in those 14 days, were not nudged in the
last 7 days, and have Reminders on. The title is "You owe 3 people ₹2,450" (or
"You owe Asha ₹500" when there is one person, and "₹2,450, 30 CHF and $12.50"
for several currencies); the body is "Settle up when you can."

**Balances are Home's.** The step loads the same rows the balances endpoint
loads (the person's org, plus groups they joined elsewhere that are not
archived; finalized expenses only) and passes them to the same two functions
in `math.ts`, `computeNetBalancesByCurrency` and `simplifyDebts`. A test
compares the result with `GET /balances` for three people across three orgs,
including an archived group, an open split and an expense outside any group.

**What one run costs.** At most 500 people, 25 at a time:
- 1 query picks the people. It reads every payer, share and payment row once,
  to find who is negative in some group or org; that is a superset of who owes
  overall, so nobody is missed. It also drops people nudged this week, already
  looked at today, paid in the last 14 days, or with Reminders off.
- Per 25 people: 1 batch reads their balances (two statements) and 1 write
  marks them. Only when someone in the 25 is due: 1 lookup of names (2 when a
  person owed has an account), then `createNotifications`: 1 read of the
  Reminders switches, 1 batch of inserts, and 2 device lookups when push is
  configured.
- So a full run of 500 is at most 1 + 20 × 8 = 161 round trips to D1, plus one
  push request per device of each person nudged. The test measures 102 with
  push not configured. D1 counts a batch as one query against its per-run limit.
- The balance batch returns the whole ledger of each person's org, as a Home
  load does. One very large org in a chunk makes that batch large.

The people looked at longest ago go first, so with more than 500 candidates
everyone still gets a turn. With more than 3,500 the weekly rhythm slips to
however many days a full round takes.

Migration 420 creates `split_nudges` and three indexes. `forgetAccount`
deletes the person's row, outside its atomic batch.

## AU3 as built (AU-4)
- `apps/projects-worker/src/splits/monthly-summary.ts` exports
  `sendMonthlySummaries(db, now)`; `runDaily` calls it in its own try/catch
  and logs `job: "summary.run"` with `month`, `sent`, `skipped` (people who
  turned the type off) and `more` (people left for the next run).
- A run on the 1st to the 7th (UTC) sends the summary of the calendar month
  before, so a missed 1st is caught up on any of the next six days. From the
  8th the step does nothing for that month and marks nobody (its log line
  says `open: false`), so a first deploy late in a month sends nothing until
  the 1st of the next. Migration 430 adds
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
- **AU1: migration 410 also adds `split_recurring_rules.anchor_day`.** The
  design asks a monthly rule for the 31st to return to the 31st after a
  shorter month, and `next_run_date` alone forgets the 31st once it has been
  the 28th. NULL means "the day of `next_run_date`", true of every rule that
  has never run; the job writes it on the first run, and editing a rule's
  next date clears it.
- **AU1: `runRecurring` takes a third, optional argument, the worker's `env`.**
  The live event needs the realtime binding. Tests still choose the day with
  `(db, now)`.
- **AU1: a deleted expense still counts as the rule's expense for its date.**
  The unique index covers deleted rows, so a repeat someone deleted is not
  added back by a later run.
- **AU1: an expense a rule added can't be moved onto a date the rule already
  has an expense on.** The edit is refused with a validation error rather than
  failing on the index.
- **AU1: the repeat is always saved finalized**, without the template's draft
  state, and a tag for an event that has since been deleted is dropped rather
  than pausing the rule.
- **AU1: no new table, so `forgetAccount` has no new rows to remove.** It
  deletes the person's rules instead.

**AU2 (AU-3).**
1. **The debt must be 14 days old.** design.md asks only for no payment in 14
   days, which would nudge someone the evening an expense is added. The README
   says "has owed for two weeks", so the person must also have owed 100 minor
   units or more on the expenses and payments that existed 14 days ago (by
   `created_at` and `settled_at`). A payment still restarts the 14 days.
2. **`split_nudges` has a third column, `last_checked_at`,** and
   `last_nudged_at` may be NULL. Without it, people who are looked at but not
   nudged would be picked first every day and could crowd out the rest.
3. **Migration 420 also adds three indexes:** `split_group_members (user_id,
   group_id)`, `split_settlements (group_id)` and `split_settlements
   (from_user_id, settled_at)`. Without them each person looked at scanned all
   payments and all memberships.
4. **Which org is a person's Home.** The job has no request to tell it. It
   takes the person's earliest active row in `membership_organization_members`,
   else the org of their Personal space; a person with neither is skipped. The
   projects worker reads that membership table directly here, as it already
   reads `identity_users`. A person in several orgs is judged on the first.
5. **7 days is counted in UTC dates,** because the cron does not fire at the
   same second every day; an exact 7 × 24 hours would slip to 8 days.
6. **`NewNotification` gained an optional `orgUuid`,** so one
   `createNotifications` call can write to people in different orgs. Without
   it, 500 people in 500 orgs would be 500 calls.
7. **Amounts are written "₹2,450", not "₹2450.00"** as other notices write
   them: whole amounts lose ".00" and gain thousands separators.
8. **The scope SQL is written twice,** once in `getOrgBalances` and once in
   `nudges.ts` (two indexed halves instead of an OR). The test above fails if
   they drift.
9. **A tap.** The notice has no group, so a push opens `/orgs`, which is Home.
   In the in-app inbox a tap closes the inbox and stays on the current tab;
   making it switch to Home is a change in the web console, outside AU-3.

## Known limits (AU1)
- A person added by name who later joins with their own account gets a new id
  in the group. A rule whose template still names the old id is paused with
  "Someone it is split with is no longer in the group"; its creator has to add
  the expense again with repeat on.
- The job's "today" is the UTC date at 21:17 UTC, so east of UTC a repeat can
  arrive on the local morning after its date. The expense is still dated the
  rule's date.
- **AU3: the sentence is split over title and body** ("Your November" /
  "₹12,400 across 34 expenses. Most on Dining."), as the inbox and a push
  both show a title line above the body.
- **AU3: a person who turned the type off is still marked for the month**, so
  they are not worked out again every day. Turning it back on in the first
  week does not send that month's summary late.
- **AU3: catch-up stops after the 7th.** The design says a missed 1st is
  caught up "on the 2nd"; the step allows the 1st to the 7th, then skips the
  month.
- **AU3: migration 430 also adds an index** on `split_expenses (expense_date)`.
- **AU3, not handled:** a deleted account keeps its shares under its old id,
  so it is still summarized each month into an inbox nobody reads, as it
  already is for `expense_added`. Its `split_monthly_summaries` rows come back
  with it. Needs a way to tell a deleted account from a live one.

## Not checked (AU2)
The step has not run against D1 or in production: query plans were read from
SQLite, and timings on real data are unknown. Watch the first `nudges.run`
lines.
