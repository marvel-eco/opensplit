# Insights — status

| # | Milestone | State | PR |
|---|-----------|-------|----|
| CH-0 | Chart kit | Partly built: area chart, range switch and skeleton (with CH-1); donut and heat grid (with CH-2). Bars, stacked bars and the diverging chart come with CH-3 | |
| CH-1 | Home curve | Built before this file was started | |
| CH-2 | Insights page | Done | #127 |
| CH-3 | Group analytics | Not started | |
| CH-4 | People | Not started | |
| CH-5 | Insight lines | Not started | |
| CH-6 | Server totals | Next: contract in `tasks/CH-6.TaskContract.yaml` | |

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
- **250 expenses at most.** The page works from one request for your newest
  250 expenses, the most the API returns. When the range reaches further
  back, the page says how far the figures go. CH-6 (server totals) removes
  the limit.
- **Shading is by rank, not by amount.** Squares are sorted into four shades
  by quartile, so one large day (rent) does not leave every other day pale.
- **Colours.** Each category has its own colour and a fixed place in the
  ring, so it never changes with the range. Neighbouring colours were checked
  for colour-blind separation on both backgrounds; General is grey. The
  tokens are `--sw-cat-*` and `--sw-heat-*` in `sw-ui.tsx`.

## CH-6, as planned
One route, `GET /splits/insights`, returns the sums the page now makes on the
phone, over every expense the person can see. Three things to hold to:
- **Same numbers.** `lib/insights.ts` stays the reference; a test feeds the
  same expenses to both and compares.
- **Time zones.** Days come from `expense_date` and need no zone. The weekday
  by hour grid uses when an expense was added, so the page sends its zone
  (`tz`, minutes from UTC) and the server shifts by it.
- **Drill-down.** Tapping a slice, a day or a title needs the expenses behind
  it, which may be older than the newest 250; the expense list gains the
  filters that needs.
