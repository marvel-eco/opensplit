# Insights

Charts you can ask questions of: drag, tap, filter and compare. Your spending
gets its own Insights page, opened from Home. Each group and each friend gets
real analytics. The look stays flat, in the Splitwise style: charts sit on the
page background with no cards or gradients, built from the `--sw-*` tokens.
Teal means money you get back and coral means money you owe.

| # | Milestone | What is true when it lands |
|---|-----------|----------------------------|
| CH-0 | Chart kit | Shared SVG charts (area, bars, stacked, donut, heatmap, diverging) with a drag-to-read tooltip, a draw-in animation that respects reduce-motion, and grey loading skeletons. No new chart library |
| CH-1 | Home curve | Drag across the Home curve to read any month; tap a month to filter the list under it; a 1M/3M/6M/1Y/All switch; a dashed line for the previous period; "See insights ›" link |
| CH-2 | Insights page | Opened from Home. Has a category donut (tap a slice to see its expenses), a day-by-day heatmap, a weekday × hour pattern, top expenses by title, and "On pace for ₹X this month" |
| CH-3 | Group analytics | Replaces the group Charts panel. Has paid vs share bars per member, a balance-over-time line per member, category × month stacked bars, and a settle-up flow showing who pays whom |
| CH-4 | People | Each friend's page shows what you've spent together over time, how long they usually take to settle, and a sparkline of your balance with them |
| CH-5 | Insight lines | Short plain sentences worked out on the phone (no AI), e.g. "Food is up 32% vs October", "₹4,200 unsettled for 30+ days". Shown one at a time; swipe for the next |
| CH-6 | Server totals | `GET /splits/insights?range=` returns the totals already added up, so the page stays fast with thousands of expenses. Each currency is shown on its own, never converted |

Status: see [IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md).

## Decided
- Insights is a page opened from Home, not a new tab; the tab bar stays as it is.
- No recurring-expense detection.
- Build CH-0 and CH-1 first, then show the owner the Home screen before rolling the style out further.

## Out of scope
Currency conversion, AI-written summaries, exporting charts.
