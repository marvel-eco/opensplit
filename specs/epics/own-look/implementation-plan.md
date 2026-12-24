# Implementation plan

One task, one pull request. None needs a migration.

| Task | What | Needs first |
|---|---|---|
| OL-1 | Notes only on Add expense; a Material add button on Android | nothing |
| OL-2 | The split-coin icon everywhere an icon or mark appears | owner's OK on the demo |
| OL-3 | The black and amber palette; hard-coded colours become tokens | owner's OK on the demo |
| OL-4 | Add expense: amount first, two full-width rows | OL-3 |
| OL-5 | Group page and groups list: date headings, round icons, wording | OL-3 |
| OL-6 | Import and export wording, activity amounts, site description, cover art | nothing |
| OL-7 | Wide screens: header, buttons, pop-ups | OL-3 |
| OL-8 | The specs describe SplitEco in its own terms | nothing |
| OL-10 | The amount keypad steps aside while the description is typed | OL-4 |
| OL-11 | One splash when the installed app opens | nothing |
| OL-12 | Activity: compact rows and a loading state | nothing |
| OL-13 | An email or Google account is linked once | nothing |
| OL-14 | Personal in the bar, Add above it | OL-5 |
| OL-15 | Add people covers all of Add expense on an iPhone | OL-4 |
| OL-16 | People without a photo are their initials on a soft tint | OL-5 |
| OL-17 | The iPhone launch images are served without a redirect | OL-11 |
| OL-18 | Activity like the group page, with the right people on payments and comments | OL-12, OL-16 |
| OL-19 | Gray a step darker, and Black as a choice | OL-9, OL-11 |
| OL-20 | Main buttons black on light, white on dark | OL-19 |

## Checking each one
- Typecheck, lint and the console's tests.
- Screens are rendered at 390 px and 320 px, light and dark, before and after.
- OL-2 and OL-3 are checked for contrast with numbers, not by eye.
- Android changes are built with Gradle; the phone itself is tested by the
  owner from the CI build.
