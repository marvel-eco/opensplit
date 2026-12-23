# Implementation plan

| Milestone | Task | What lands |
|---|---|---|
| AU0 | AU-1 | This doc set, the epic and the task contracts |
| AU1 | AU-2 | `splits/recurring-run.ts`, migration 410, the step in `runDaily`, tests |
| AU2 | AU-3 | `splits/nudges.ts`, migration 420, the step in `runDaily`, tests |
| AU3 | AU-4 | `splits/monthly-summary.ts`, migration 430, the `monthly_summary` type in contracts and the app, the tap that opens Insights, tests |

Each task is one pull request, merged when green; the merge deploys stage,
then prod. AU-2, AU-3 and AU-4 are independent and built in parallel. They
all add a line to `runDaily`, a migration to the manifest and rows to
`forgetAccount`, so the second and third to merge will need `main` merged in.

## Done when
**AU1.** A weekly rule due today creates one expense with the template's
split, and its next date is 7 days on. Running the job again the same day
adds nothing. The expense that started a rule is not duplicated. A rule three
months overdue creates one expense, not three. A rule whose group is archived
is paused and its creator told.

**AU2.** A person who owes and last paid 15 days ago gets one notice; the next
day, none; 7 days later, one more. Someone who paid 3 days ago, owes nothing,
or turned Reminders off gets none.

**AU3.** On the 1st, a person with expenses last month gets one summary with
their share and top category; a second run sends nothing; a person with no
expenses gets nothing. Tapping it opens Insights.
