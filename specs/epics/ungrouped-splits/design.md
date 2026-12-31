# Design

From the build spec of the approved design page, 31 Dec 2026. "Both apps" means the native iPhone and Android apps in `apps/native`. The website gets the same design (owner, 31 Dec 2026); see the last section for what differs in a browser. Items marked (proposed) are suggestions the owner hasn't confirmed.

## Splits without a group show for everyone in them
Decided by the owner on 31 Dec 2026. The people in the split each see it in their own SplitEco. Nobody else does, not even other friends of theirs.
- Today: the server accepts groupId null with several people, but shows the expense only to the account that added it. A friend's list, balances and Activity miss it, so the two phones disagree.
- "In the split" means who paid, who has a share, and who added it. People without an account see nothing, and get the split when they join and take over their placeholder.
- They see it in the expense list, All expenses, Search, balances, Insights, Activity, notifications and its own page, with who added it. On a friend's page it is in the list and in the "Without a group" line. Its notification opens the split; today one without a group opens Notifications.
- Personal stays private: an expense with only yourself in it is never shown to anyone.
- Payments between two people without a group follow the same rule: only those two see them.
- Server, apps/projects-worker/src/splits: every route that reads by home org plus sharedGroupIds also needs the expenses with group_id null where the person paid or has a share. That covers the list, one expense, balances, people, activity, insights, search, export, receipts, comments and live updates. The expense stays in the org of the person who added it.
- Changing or deleting: (proposed) the same as in a group.
- Splits added before the change show too, by the owner's word on 31 Dec, so old balances agree.
- Taken out of the split by an edit: it disappears from that person's app.
- No name shows as a raw account id.
- Tests: Nila, Asha and Ben in a split, Chitra a friend of all three. Asha and Ben see it, both balances match Nila's, and Chitra gets nothing from any route, including by asking for the expense's id.

## A person's page lists every split you share
A fault the owner found on 29 Dec 2026: a split with one person and no group isn't on that person's page. iPhone: PersonPage (Screens/Groups.swift) lists only shared groups, and says "Nothing here yet" when there are none. Android already lists them.
- Both: "Shared groups" with one more line, "Without a group", then "Splits with Asha": every expense you are both in, and payments between you, newest first, with what is waiting in the outbox on top.
- Each row: "You paid ₹4,280 · Goa trip", and on the right what it means between the two of you ("Asha owes ₹1,070", "you owe ₹3,600", or "nothing between you" when someone else paid).
- The balance on top already counts these splits on both phones. But the check behind "Overall evens out debts across all your groups" adds up groups only, so with a split outside a group it shows when it shouldn't. Add those splits and payments to the sum, on both apps.
- Android lists expenses the other person is in even when you aren't. Show only those you are both in.
- The phones hold the newest 100 expenses, so older ones are missing. Load the rest for the page: GET /splits/expenses?friendId=. That route reads only your own space today; it must include groups others made.
- An expense that couldn't be sent shows only in All expenses on the iPhone when it has no group. The list above fixes that.
- Elsewhere: All expenses, Search, Activity and Home's figures already include splits without a group. Personal shows only your own, by design.
- Tests: one person and no group; two people and no group; a group and no group together; a person with no shared group.

## On the website
- The same rows, lines and words. The website's lists already come from the server, so UG-2 brings the splits in; UG-3 is the person's page, names and notifications.
