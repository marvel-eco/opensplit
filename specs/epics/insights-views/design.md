# Design

From the build spec of the approved design page, 31 Dec 2026. "Both apps" means the native iPhone and Android apps in `apps/native`. The website gets the same design (owner, 31 Dec 2026); see the last section for what differs in a browser. Items marked (proposed) are suggestions the owner hasn't confirmed.

## Insights: a quick look, and the full view
Decided by the owner on 29 Dec 2026: Home slides aside for a quick look; the button opens the full view, with details and filters. Both apps.

### The movement
- A pull to the right on Home, anywhere but the graph, the range control and, on Android, the very edge. Home, its bar and the plus move right as one card, 1:1 with the finger, to 338 of 390 (52 stay in sight). Corners grow from 0 to 46 (iPhone) or 32 (Android), with a soft shadow on the left edge and an 8% veil.
- The quick look lies underneath, 52 narrower than the screen. It starts 46 to the left, at 93% size and 25% opacity, and arrives with the finger.
- Let go past half way, or flick: a soft spring (iPhone response 0.5, damping 0.86; Android 0.86, 240) takes over the finger's speed. Closing uses the Pages spring. It can be caught again on the way.
- Close: pull anywhere to the left, tap the strip of Home, Android's back gesture. The strip is one button, "Back to Home"; nothing else in it can be tapped.
- On the iPhone a pull from the very edge wins over the graph. Android: don't exclude system gestures.
- (proposed) iPhone: a small grip on Home's left edge.
- Reduce Motion: cross-fade. VoiceOver and TalkBack: an action on Home, "Quick look at Insights"; focus moves to its title.

### Quick look
Always the last 30 days, your share, your main currency, no filters.
- The total, one line that compares it with the 30 days before, one bar cut by category, the top three categories, "4 more categories, ₹3,658", the biggest expense, and the button "See full insights".
- (proposed) "See full insights" brings the card back as the full page: the full view fades in on the card within 200 ms while the card slides home. Tapping a category does the same and lands with that category filtered.

### Full view
Opened by Home's Insights button as an ordinary page, and from a group's Insights chip with that group filtered.
1. Range: 1M, 3M, 6M, 1Y, All. 1M is the last 30 days; the others are calendar months ending with this one.
2. A Filters button, then a chip for each filter that is set. Chips wrap, never scroll sideways; tapping one clears it. With none: "Nothing filtered".
3. The total, the comparison ("₹3,548 more than the 30 days before"), and "12 expenses · ₹334 a day". Leave the comparison out when the server gives no earlier period, and for All.
4. Over time: columns by week (Monday first) for 1M and 3M, by month otherwise. A finger slides along them; the heading shows that week or month and its amount, the others dim, and "See these 7 expenses" opens its list. Tapping it again lets go.
5. By category: the ring, the four biggest, "See all 7 categories". Tapping one filters the page. The ring keeps showing every category, with the chosen one raised.
6. By group: the three biggest with a bar each, "See all". Tapping one filters. "No group" is shown but can't be tapped. Hidden while a group is chosen, or when there is only one.
7. Who you split with: the three biggest, with how many expenses you shared, "See all". The amount is your share of those expenses. One expense counts for each person in it, and a line says so. Hidden while a person is chosen.
8. Largest expenses: five, then "See all", a list sorted by your share. A row opens the expense.

### Filters
A sheet (.sheet with a detent; ModalBottomSheet). The page behind it updates as things change.
- Group, Person and Category each open their own list inside the same sheet, with Back. Most spent first, with amounts, then A to Z. Search when there are more than eight.
- Count: My share or Whole bills. Currency, only when there is more than one; currencies are never added together. Include Personal, disabled while a group is chosen.
- The button says what it will show: "Show 12 expenses, ₹11,405". Clear filters appears once something is set.
- Filters last until the page closes. The range stays when filters are cleared.

### Where the figures come from
- GET /splits/insights gives, today: range, currency, group, category, basis (share or total), personal, tz; and back the total, count, categories (not narrowed by the category filter), days, titles, currencies, hasPersonal and the period before.
- The expense list gives the lists: from, to, category, currency, group, mine=1, personal=0, sort=share.
- Home, the quick look and the full view must show the same total for the same range. Take all three from the same answer, or check them against each other in a test with shared/money-examples.json.
- Server work, all in apps/projects-worker/src/splits/insights.ts and the contracts: a `person` filter on both routes; `groups` and `people` totals in the answer (cents and count, for the same range and filters). Extend tests/projects-worker/src/splits-insights.test.ts. The website can ignore the new fields.
- The website's "titles" (what you spend on again and again) is left out to keep the page short. (proposed)

### Haptics
| When | iPhone | Android |
|---|---|---|
| Quick look, full view | None | None |
| Slide along the columns, at each one | .selection | SegmentFrequentTick |
| Set or clear a filter, open a list in the sheet | .selection | SegmentTick |

## On the website
- On a touch screen the pull starts anywhere on Home but the very edge, which belongs to the browser's back swipe. With a mouse there is no pull: a button opens the quick look as a panel.
- Filters open as a sheet on a phone and a dialog on a wide screen.
