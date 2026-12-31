# Implementation plan

| Milestone | Task | What lands | Where |
|---|---|---|---|
| SV1 | SV-1 | The app makes a split's id, and the server saves one split for it however often it is sent. Balances carry each person's net. | server |
| SV2 | SV-2 | On the website the Add expense window shrinks into its new row, the balances change at once, and a waiting save survives a reload. | website |
| SV3 | SV-3 | The iPhone app closes Add expense the moment Save is tapped and finishes the save from an outbox. | iPhone |
| SV3 | SV-4 | The Android app closes Add expense the moment Save is tapped and finishes the save from an outbox. | Android |

Each task is one pull request. The merge deploys stage, then prod, so the server
task goes first and every client keeps working against both the old and the new
server. Phone app tasks build on the native-app pull requests #177 to #181.

## Done when
**SV-1. A split can be sent twice and is saved once.**
- POST /splits/expenses takes an optional id; the same person sending it again gets the stored split back with 200
- an id of the wrong form is refused, and one that belongs to someone else's split says nothing about it
- GET /splits/balances and a group's balances carry each person's net per currency
- POST /splits/bills accepts an idempotency key
- an app that sends no id keeps working

**SV-2. Save shrinks into its row on the website.**
- the row shows a turning ring and Saving, then a tick and Saved, with no flicker when the save is quick
- saving opens the list the split belongs to unless the page behind already lists it
- the balances shown at once are the ones the server gives
- a save that is waiting is still there after a reload, and is sent once
- reduced motion fades instead

**SV-3. Save shrinks into its row on the iPhone.**
- the outbox holds the whole form, photo and repeat, in Application Support, and is written before the window closes
- the row shows saving, saved and not saved, with Try again, Open it and Discard
- tests cover a refusal, offline, two splits in a row, an edit, a photo, a repeat and closing the app

**SV-4. Save shrinks into its row on Android.**
- the outbox is written before the window closes and WorkManager sends what is left
- the row shows saving, saved and not saved, with Try again, Open it and Discard
- tests cover a refusal, offline, two splits in a row, an edit, a photo, a repeat and closing the app
