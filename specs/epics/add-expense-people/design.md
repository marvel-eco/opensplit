# Design

From the build spec of the approved design page, 31 Dec 2026. "Both apps" means the native iPhone and Android apps in `apps/native`. The website gets the same design (owner, 31 Dec 2026); see the last section for what differs in a browser. Items marked (proposed) are suggestions the owner hasn't confirmed.

## Add expense: where it starts
Decided by the owner on 29 Dec 2026. Both apps.
- From Home, Groups' list and Activity: Personal.
- For 10 minutes after an expense is saved: the same group, or the same people without a group. The line under the box says "Same as your last split".
- After 10 minutes, or once the app was closed: Personal again. Keep it in memory only, with the time of the last save.
- Inside a group: that group. On a friend's page: that friend. On Personal: Personal.
- Always show where it goes: the box, one line under it ("Only you see it", "4 people", "3 people, no group") and the Save button ("Save to Goa trip", "Save with Asha and Ben", "Save to Personal").

## Add expense: who is in it
Chosen by the owner on 29 Dec 2026: Ready answers, with the changes asked for on 28 and 29 Dec. Both apps.
- The box at the top of Add expense is a plain button, not a menu, and always shows the current choice: the group's tile and name, "Goa trip without Ben", or up to three faces with "With Asha", "With Asha and Ben", "With Asha and 2 others".
- People picked without a group: groupId null, everyone in participants. A group is used as soon as it is tapped. Closing any other way changes nothing. Reopening shows who is picked.
- Typing that finds one person also lists "Groups with Asha" under them, three at most, and one tap uses the group. If several people match, each shows "In 7 groups" instead, and the groups come once one is ticked. "Asha and Ben" lists the groups with both.
- When everyone picked is in the same group, that group is offered, two at most. Order: a group of exactly these people, then the last used, then the smallest. The line under the name says who it adds ("Adds Meera · 4 people") or "Exactly these people".
- More than that sits behind "See all 7", a list in the same sheet with Back. The offer never picks itself: Done keeps the split without a group.
- With the keyboard up the sheet takes the full height, so a person and three groups still fit.
- Contacts and a new name can be found by typing. Before contacts are allowed, typing also offers today's explanation and its Continue button.
- Paid by, all six ways to split and scanned items use the same people. A payer who is taken out goes back to you.
- From a friend's page that friend is picked; from a group, the group. Editing or repeating an expense without a group opens with its people.
- Haptic for each pick: .selection, SegmentTick. iPhone: .sheet. Android: ModalBottomSheet.
- Check with 3 groups and with 30, and with 4 friends and 40.

The sheet
- A half-height sheet headed "Suggested from your past splits", with up to four whole choices. They are suggestions: nobody is picked until one is tapped, which picks it and closes. The choice in use now is marked "Now".
- The four, each with its reason under it: the group used last ("last used today"); the people last split with outside a group (that expense's name and date); the group with the most expenses of this category ("you add bills here"), or else the group used before the last; Personal.
- Worked out on the phone from the person's own expenses. Leave out any that has nothing behind it; with no history only Personal and the line to type in show.
- One line at the bottom, above the keyboard: "Someone else? Type a name or group". Up to five matches, people and groups together. Picked people sit in that line; a round tick appears once there is one.
- Once someone is picked: "Add someone else?" with up to four people who share the most groups with them, the number of shared groups under each name, none ticked, and Start over, which clears the picks and brings the suggestions back.
- The shared groups stand above "Add someone else?", which then lists three people instead of four. While browsing, the offer is one line above the names picked: "Use Goa trip, all 4", with See all.
- Top right: browse everyone. The sheet grows and shows People or Groups, A to Z, one list at a time; the same line narrows it.

### The fault to fix first
Picking someone shows the person picked before. Suspected, not proven: the SwiftUI Menu label in AddExpense.swift keeps an old drawing. Reproduce it in the simulator before changing it; a plain button that opens the sheet should remove it. Also check that an expense without a group can be edited and repeated: both apps look blocked by "Pick a group first".

## On the website
- The same picker as a sheet on a phone and a dialog on a wide screen. Contacts show only where the browser or the installed app offers them, as today.
- Closing the app is a reload or a closed tab: the last split is kept in memory only.
