# Design

From the build spec of the approved design page, 31 Dec 2026. "Both apps" means the native iPhone and Android apps in `apps/native`. The website gets the same design (owner, 31 Dec 2026); see the last section for what differs in a browser. Items marked (proposed) are suggestions the owner hasn't confirmed.

## Add expense: saving feels instant
Asked for by the owner on 29 Dec 2026: Save lands in the list it belongs to, and the row shows that it is saving. Both apps.

### What happens today (read in the code at 43c347c)
- iPhone, AddExpense.save(): the sheet stays on "Saving…" until POST /splits/expenses answers, then 60 ms, then it folds. Balances follow 400 ms later, after store.refresh() has read eight lists and one per shared group. Android, AddExpense.kt: the same wait, 48 ms and 400 ms.
- Navigator.show and Nav.saved know a group, an event and Personal. Without a group they return early, so the window folds back into the plus.

### The movement
1. Tap Save. The phone checks the amount, the people and the shares itself; only those can stop the window, with today's shake.
2. In the same frame: write the split to the outbox (below), put its row in the list, change the balances, open the page it belongs to behind the window, and close the window into the row with the existing zoom (iPhone) or container transform (Android). Title and category picture glide to their places in the row.
3. The row: a ring, 2.5 thick, turns once a second round the category picture, and the line under the title says "Saving…". When the answer comes the ring closes into a full circle in 0.32 s, a tick springs in over the picture and the line says "Saved". After 1.5 s it is an ordinary row again.
4. No flicker: the ring appears only if the answer isn't there when the window lands. Quicker than that, only the tick shows. Once the ring is up it stays at least 0.6 s.
5. Change the row in place. The answer must not reload the list, move the scroll or animate other rows.
- Not saved: the ring stops, the line says why in red ("Not saved yet · no internet"), and Try again, Open it and Discard slide out under the row.
- If its page isn't on screen when it ends, a short message says so instead: "Dinner saved", or "Dinner isn't saved yet" with See it.
- Reduce Motion: the window fades, the ring is still, and the words and tick carry it. VoiceOver and TalkBack: announce "Saving", then "Saved" or the reason, politely.

### Where it lands
- If the page you came from lists the split, stay there: its group, its event, All expenses, or a page of someone in it.
- Otherwise: a group's page; Personal; for one other person and no group, that person's page; (proposed) for several people and no group, All expenses.
- Back from there goes to Groups for a group, and to Home for a person or All expenses.

### Never lost, never twice
- One outbox replaces `unsent`. An item holds the whole form: the body, key, receipt photo or bill, repeat, whether it is new or a change, and its state (saving, waiting for internet, refused). Today `unsent` drops the photo and the repeat, and it sits in last.json in the caches folder, which the system may empty. Move it to Application Support (iPhone) and filesDir (Android), in its own file, written before the window closes.
- Send in order, one at a time per split. A second split straight after the first has its own row and doesn't wait for the first to be answered.
- The phone makes the expense's id and sends it with the split. The server stores that id, and a repeat from the same person with the same id gets the stored expense back. Needs a server change in createExpense: accept `id`, check its form, refuse one that belongs to someone else. Why: today's key is kept for 24 hours only, so trying again a day later could add a split that had in fact arrived. The id also stops a second row when the live channel brings the split before the answer does.
- Until that is live: keep the same key, hold refreshes while a save is on its way, and after 20 hours look for the split in the list before sending it again.
- refresh() replaces the lists. Keep outbox rows apart and lay them over what the server sent; take one away when its id is in the server's list.
- No internet, a timeout or a 5xx: it waits, and goes by itself when the connection is back, with longer and longer gaps. Try again sends it now.
- Refused (4xx): never resend it unchanged. Show the server's reason, take it out of the balances, and let Open it bring back the full form. Saving again uses a new key.
- 401: keep it, and send it after signing in again to the same account. Signing out with items waiting asks first.
- Change a split: the row shows the new values at once. If its first save is still going, the change waits for it. Refused: the old values return, with the reason.
- Delete while saving: the row goes at once; delete on the server once the save has been answered.
- Receipt photo: the split saves first, then the photo, then the link. If only the photo fails the split stays saved and the row says "Photo not saved", Try again. Give POST /splits/bills its own fixed key; it has none today.
- Repeat: set up after the split is saved, as today, with its fixed key, and kept in the outbox until it is.
- Closing the app: iPhone asks for background time (beginBackgroundTask); whatever is left goes when the app next opens. Android: WorkManager, unique per split, with a network constraint.
- Open splits (still being divided) wait for the server as today, because others join them.
- Others are told, and the widget changes, only once the server has the split.

### The balance shown at once
- Your total and the group's total: add what you paid, less your share, in that currency. That is the server's own sum, so it is exact.
- The amount between you and one person can't be worked out like that: the server evens out debts over everyone (simplifyDebts), and the phone holds only the newest 100 expenses. Server change: send each person's net per currency with /splits/balances, and with a group's balances when it simplifies (`members` already has them). The phone adds the split to those and runs the same simplifyDebts or pairwise sum. Test both against the server's with shared/money-examples.json.
- Without that field, leave a person's amount as it is and let it roll when the server answers. Never show a guess.
- Split the cents exactly as the server's computeExpenseSplit does, including who gets the odd one.

### The server's own time
Not timed: it needs a signed-in call. The answer already carries a Server-Timing header, so read that on a real phone first. Before answering, a save waits for, one after another: the rate limit, the saved-answer lookup, the session, claiming the key in D1, whether the group is someone else's, your name, the insert, storing the answer in D1, and storing it again in KV and the edge cache.
- Cut without risk: look the name up after answering, since only the notification uses it. Look up the group and check access side by side.
- Look at: whether splits need the second copy of the answer at the edge, or could store it after answering.
- This makes the tick come sooner. The window no longer waits for any of it.

### Haptics
| When | iPhone | Android |
|---|---|---|
| The window lands in its row | .impact(flexibility: .soft) | ContextClick |
| Saved, when the row is on screen | .success | Confirm |
| Not saved | .warning | Reject |

## On the website
- Closing at once and Retry exist (PG-3). New here: the window shrinks into its row, the ring and the tick, the balances at once, the right page behind it, and a waiting save that survives a reload.
- No haptics beyond the existing tap on phones that vibrate. The outbox lives in the browser's own storage, for the signed-in account only, without the receipt photo (the bill is already saved on the server). A closed tab sends nothing: what is left goes when SplitEco is next opened.
