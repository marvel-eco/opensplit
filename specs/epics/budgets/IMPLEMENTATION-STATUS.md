# Implementation status

| # | Milestone | Task | State | PR |
|---|---|---|---|---|
| BG0 | Spec | BG-1 | Done | #129 |
| BG1 | Budgets on Insights | BG-2 | In review | #132 |
| BG1 | Budgets move to Account | CH-7 | In review | #142 |
| BG2 | Budget alerts | | Not planned yet | |

## BG1 as built
- **Storage.** Migration `440_opensplit_budgets` adds `split_budgets` exactly
  as design.md section 2 has it.
- **Routes** (`apps/projects-worker/src/splits/budgets.ts`), every query keyed
  on the caller: `GET /budgets`, `PUT /budgets { category, currency,
  limitCents }`, `DELETE /budgets?category=&currency=`. The category is a
  `SplitExpenseCategory` or `all`; the currency is three letters (stored upper
  case); the limit is a whole number from 1 to 100,000,000,000. Anything else
  is a 422 naming the fields. Removing a budget that isn't there answers
  `{ deleted: false }`, not an error.
- **Before the migration.** `GET /budgets` answers `{ budgets: [], ready:
  false }`; `PUT` and `DELETE` answer 503 "Budgets aren't ready yet".
  `forgetAccount` deletes the person's budgets outside its batch.
- **Sums** (`apps/web-console-next/src/lib/budgets.ts`): `budgetProgress`
  gives spent, how full the bar is, how far over, the month's pace and how far
  over that lands. It reads the same share rows as the Insights charts and
  reuses `monthPace` for "this month so far".
- **Page** (`components/splits/budgets-section.tsx`, fed by props from
  `insights-page.tsx`): the section sits under the pace line and the "counts
  your newest 250" note. A meter is the name, "₹4,200.00 of ₹6,000.00", a thin
  bar and one line under it. The sheet adds a budget (Everything or a category
  that has none yet, then the amount) or changes one (amount, Save, Remove).
- **Tests.** Routes: `tests/projects-worker/src/splits-budgets.test.ts`.
  Migration: `tests/db/src/splits-budgets-migration.test.ts`. Sums:
  `tests/web-console-next/src/budgets.test.ts`.

## Departures from design.md
- **`ready` on the list.** design.md has `GET /budgets` list budgets and
  nothing else. The response also carries `ready: boolean`, false while the
  table is missing. Without it the app can't tell "no budgets" from "can't
  store budgets yet", and implementation-plan.md wants no Budgets section in
  the second case. The page hides the section when `ready` is false or the
  request fails (an app deployed ahead of the worker).
- **Already over the limit.** design.md words two pace lines. A third case
  needed words: once spent has passed the limit the line reads "₹2,600.00
  over · on pace for ₹10,243.48" in coral (the pace part is left off in the
  first two days). The spent figure turns coral too, so the state is in the
  words and figures, never the bar's colour alone.
- **Nothing spent, from day 3:** the line reads "On pace to stay under". The
  page's own pace line shows no forecast from nothing; a budget has a limit to
  compare with, so it can.

## Decisions the spec left open
- **Include Personal.** The meters count the same shares the page is showing,
  so switching "Include Personal" off takes personal spending out of the
  budgets too. This keeps a meter equal to the chart beside it, which is
  design.md's stated reason for doing the sums on the phone.
- **No expenses at all in a currency:** the page shows "Nothing to chart yet"
  and no Budgets section, so a budget can't be set before the first expense.
- **Amounts** always print with two decimals, as everywhere on Insights
  ("₹4,200.00"), where design.md's examples write "₹4,200".
- **A failed save or remove** says so inside the sheet and leaves it open.
- **Budgets are loaded** only while Insights is open, like its expenses.

## After CH-6
CH-6 moved the page's totals to the server (`GET /insights`), falling back to
the loaded expenses. Budgets did not move: the server's totals have no
month-to-date figure per category, so the meters are still worked out on the
phone from the loaded expenses (the newest 250), as design.md says. Two
consequences:
- In a month with more than 250 expenses the headline pace (server) is right
  and a budget meter (phone) undercounts. BG2 needs the server to know what
  was spent; that is the point to move the meters too.
- The section waits for the expense list, so it can appear a moment after the
  server's headline figures.

## Not done
- Alerts (BG2).
- The 250-expense cap still applies until CH-6: a month with more than 250
  expenses undercounts a budget (risks-and-open-questions.md).

## CH-7: budgets move to Account
The owner sees budgets as a setting, so they are set from **Account → Budgets**
and Insights no longer shows them. This replaces design.md section 3, "On the
Insights page". The meters, the sheet, the routes and the sums are unchanged.

- **Currency.** The page has no charts to follow, so it opens in your default
  currency and offers a picker when you have shares or budgets in another.
- **Include Personal** still applies, from the setting on Home and Insights.
  When it is off the page says Personal is left out.
- **Before the first expense** a budget can now be set.
- **Not ready or failed.** The page says budgets can't be loaded and offers to
  try again, where Insights hid the section.
- **Back** closes the add or change sheet first, then the page.
- Budgets and the newest 250 expenses load only while the page is open. The
  250-expense limit under "After CH-6" still applies.
