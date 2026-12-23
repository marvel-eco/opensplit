# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| AU0 | Spec | AU-1 | In review | this PR |
| AU1 | Repeating expenses repeat | AU-2 | In review | AU-2 pull request |
| AU2 | Settle-up nudges | AU-3 | Not started | |
| AU3 | Monthly summary | AU-4 | Not started | |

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

## Known limits (AU1)
- A person added by name who later joins with their own account gets a new id
  in the group. A rule whose template still names the old id is paused with
  "Someone it is split with is no longer in the group"; its creator has to add
  the expense again with repeat on.
- The job's "today" is the UTC date at 21:17 UTC, so east of UTC a repeat can
  arrive on the local morning after its date. The expense is still dated the
  rule's date.
