# Automations (AU)

**SplitEco does the routine things by itself. Repeating expenses are added on
their day, people who have owed for a while get one gentle nudge a week, and
everyone gets a short summary of last month on the 1st. All three run from the
projects worker's daily job, which RS-5 added.**

| # | Milestone | What is true when it lands | Task |
|---|---|---|---|
| AU0 | Spec | This doc set and the AU task contracts are on main | AU-1 |
| AU1 | Repeating expenses repeat | An expense set to repeat is added on its next date, to the same people, without anyone opening the app | AU-2 |
| AU2 | Settle-up nudges | Someone who has owed for two weeks gets one reminder a week until they pay or turn reminders off | AU-3 |
| AU3 | Monthly summary | On the 1st, each person who spent last month gets "Your November: ₹12,400 across 34 expenses" and a tap opens Insights | AU-4 |

Read [design.md](design.md) for the decisions, [implementation-plan.md](implementation-plan.md)
for done-when, [risks-and-open-questions.md](risks-and-open-questions.md), and
[IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md) for what shipped.

## Why now
Repeating rules can be created, edited and paused today, but nothing ever
creates an expense from one: no code reads `next_run_date`. Until RS-5 the
worker had no scheduled handler to do it from.

## Out of scope
Custom schedules beyond the four cadences, email, nudging the people who are
owed, and anything that moves money.
