# Implementation plan

| Milestone | Task | What lands | Where |
|---|---|---|---|
| IV1 | IV-1 | The insights route takes a person filter and returns totals by group and by person. | server |
| IV2 | IV-2 | The website's Insights has the design's sections and filters, and Home has a quick look. | website |
| IV3 | IV-3 | The iPhone app has both Insights levels and the movement between them. | iPhone |
| IV3 | IV-4 | The Android app has both Insights levels and the movement between them. | Android |

Each task is one pull request. The merge deploys stage, then prod, so the server
task goes first and every client keeps working against both the old and the new
server. Phone app tasks build on the native-app pull requests #177 to #181.

## Done when
**IV-1. Insights by person and by group.**
- person narrows insights and the expense list to expenses that person is in
- groups and people come back with cents and count for the same range and filters, most first
- one expense counts once for each person in it, and the contract says so
- the existing answer is unchanged for callers that don't ask

**IV-2. The full view and the quick look on the website.**
- group, person and category open lists with amounts, and the chips above show what is set
- who you split with and largest expenses are there with See all
- on a touch screen a pull on Home slides it aside; with a mouse a button opens the same panel
- Home, the quick look and the full view show the same total

**IV-3. The quick look and the full view on the iPhone.**
- Home follows the finger, can be caught on the way, and closes by a pull or a tap
- every section and filter of the full view
- reduce motion, VoiceOver and the largest text size are handled

**IV-4. The quick look and the full view on Android.**
- Home follows the finger and the back gesture closes it
- every section and filter of the full view
- reduced motion, TalkBack and the largest text size are handled
