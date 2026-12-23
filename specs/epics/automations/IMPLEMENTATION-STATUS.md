# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| AU0 | Spec | AU-1 | In review | this PR |
| AU1 | Repeating expenses repeat | AU-2 | Not started | |
| AU2 | Settle-up nudges | AU-3 | In review | PRNUM |
| AU3 | Monthly summary | AU-4 | Not started | |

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

## Departures from design.md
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

## Not checked
The step has not run against D1 or in production: query plans were read from
SQLite, and timings on real data are unknown. Watch the first `nudges.run`
lines.
