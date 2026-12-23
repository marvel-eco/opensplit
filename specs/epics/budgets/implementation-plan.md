# Implementation plan

| Milestone | Task | What lands |
|---|---|---|
| BG0 | BG-1 | This doc set, the epic and the task contracts |
| BG1 | BG-2 | Migration 440, the three routes, contracts and SDK, the Budgets section and sheet on Insights, tests |

One pull request per task, merged when green; the merge deploys stage, then
prod.

## Done when (BG1)
- Setting a ₹6,000 Dining budget shows a meter with this month's Dining share
  against it; changing and removing it work; another person never sees it.
- With ₹4,200 spent by the 18th of a 30-day month the meter says it is on pace
  for ₹7,000 and ₹1,000 over; with ₹1,000 spent it says on pace to stay under.
- A budget in INR ignores USD expenses.
- The worker deployed before migration 440 lists no budgets instead of failing,
  and the page shows no Budgets section.
