# Insights — status

| # | Milestone | State | PR |
|---|-----------|-------|----|
| CH-0 | Chart kit | Partly built: area chart, range switch and skeleton (with CH-1); donut and heat grid (with CH-2). Bars, stacked bars and the diverging chart come with CH-3 | |
| CH-1 | Home curve | Built before this file was started | |
| CH-2 | Insights page | Done | #127 |
| CH-3 | Group analytics | Not started | |
| CH-4 | People | Not started | |
| CH-5 | Insight lines | Not started | |
| CH-6 | Server totals | Done | this PR |

## CH-1 as built
- Home's curve is your share over 1M, 3M, 6M, 1Y or All. Drag across it to
  read a point; a dashed line shows the period before.
- Departure: tapping a month changes the three figures under the curve
  (expenses, average share, top spend). It does not filter a list.

## CH-2 as built
- Home has an **Insights** row above Personal, shown once you have an
  expense. Departure: the README called it a "See insights ›" link beside the
  curve; a row fits a narrow phone and matches the Personal row.
- The page (`insights-page.tsx`) slides in like an event page. One switch
  (1M to All) drives every chart. With expenses in more than one currency a
  picker chooses which one to show; nothing is converted. "Include Personal"
  is the same setting as Home's.
- **Where it goes:** a donut with a list under it (name, count, amount,
  share). Tapping a slice or a row shows that category's expenses, biggest
  first; tapping one opens it.
- **Day by day:** a heatmap, one square a day. Up to six weeks it is laid out
  as a calendar; longer ranges show weeks as columns, the last 26 at most.
  Drag to read a day, tap to list its expenses. The three biggest days are
  also buttons, so a keyboard can reach them.
- **When you spend:** weekday by hour. An expense has a date but no time, so
  the hour is when it was added, and only expenses added on the day they
  happened are counted. The page says how many that is.
- **Top expenses:** the five titles you spend most on, ignoring case and
  spacing. A title used more than once opens its list.
- **Pace:** this month so far, stretched over the whole month. No forecast in
  the first two days of a month. A bill paid once a month on the 1st makes it
  read high early in the month.
- All the sums are in `lib/insights.ts` and are tested
  (`tests/web-console-next/src/insights.test.ts`).

## Departures from the README
- **250 expenses at most.** The page worked from one request for your newest
  250 expenses, the most the API returns. CH-6 removed the limit; this is now
  only what the page falls back to when the server's totals are not there,
  and only then does it say how far the figures go.
- **Shading is by rank, not by amount.** Squares are sorted into four shades
  by quartile, so one large day (rent) does not leave every other day pale.
- **Colours.** Each category has its own colour and a fixed place in the
  ring, so it never changes with the range. Neighbouring colours were checked
  for colour-blind separation on both backgrounds; General is grey. The
  tokens are `--sw-cat-*` and `--sw-heat-*` in `sw-ui.tsx`.

## CH-6 as built
- **The route.** `GET /splits/insights?range=&currency=&tz=&personal=`
  (`apps/projects-worker/src/splits/insights.ts`) returns your share over
  every expense you can see, in one currency: the range's total and count, by
  category, by day, by weekday and hour, the five top titles, this month's
  pace, the currencies you have a share in, and whether you have anything in
  Personal. `tz` is minutes ahead of UTC (India 330, New York in winter -300);
  today, the range and the month are worked out on that clock.
- **Same numbers.** `lib/insights.ts` is still the reference.
  `tests/projects-worker/src/splits-insights.test.ts` puts 900 expenses
  through both and compares every figure, for each range, currency and
  Personal setting, on five dates in five time zones.
- **What SQL adds up and what the worker does.** Totals, days, categories,
  the hour grid and the pace are SQL sums. Titles are summed in SQL as written
  and folded by case and spacing in the worker, because SQLite only lowercases
  ASCII.
- **Cost.** No migration. One page load is two round trips: your shared
  groups, then one batch of six statements. Expenses are read by
  `idx_split_expenses_org_date` (your org) and `idx_split_expenses_group`
  (each group you joined elsewhere), narrowed to the range's days; your share
  is found by `idx_split_expense_shares_expense`. A test reads the query plans
  and fails on a full scan.
- **Drill-down.** `GET /splits/expenses` takes `from`, `to`, `category`,
  `currency`, `title` (case and spacing ignored), `mine=1` (only expenses you
  have a share in), `personal=0` and `sort=share`, across your org and shared
  groups. The page fetches on tap, up to 250 expenses per list.
- **The page.** It asks the route for each range, currency and Personal
  setting, and shows the sums from the loaded expenses until the answer
  arrives. If the route is missing, fails, or answers with something else,
  the page stays on its own sums until it is reopened, and shows the "Counts
  your newest 250 expenses" note as before. So the web app and the worker can
  deploy in either order. The logic is in `lib/insights-source.ts`, tested in
  `tests/web-console-next/src/insights-source.test.ts`.

## CH-6: departures and things to know
- **The 250-expense list still loads** when the page opens. It is the
  fallback, it fills the page before the server answers, and the Budgets
  section (BG-2) reads this month's rows from it. It could shrink to the
  current month once nothing else needs it.
- **Daylight saving.** `tz` is one offset, the phone's at the time of asking.
  Where clocks change, an expense added in the other half of the year lands
  one hour off in the weekday by hour grid, and one added within an hour of
  midnight may be counted or not differently from the phone. Days, totals,
  categories and pace are not affected. Fixing it means sending a zone name
  and shifting in the worker rather than in SQL.
- **Personal** on the server is your own Personal group (its id is fixed per
  person) or an expense in no group with nobody else on it: the page's rule.
- **Open (unfinished) expenses count**, as they do on the phone:
  `lib/insights.ts` leaves out only deleted ones.
- **An untitled expense** has the empty title key, so it no longer shares a
  row's key with an expense actually called "Untitled".
- **A list older than 250.** A category with more than 250 expenses in the
  range lists its 250 biggest; a title its 250 newest. The totals above the
  list still count them all.
- **More than 90 shared groups.** Like the expense list, the route looks at
  no more than 90 groups you joined in other people's orgs.
- **Partner apps** cannot call the route: the edge's scope list
  (`apps/api-edge/src/delegation-scopes.ts`) does not name it, and that file
  is outside this task.
