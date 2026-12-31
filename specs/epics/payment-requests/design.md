# Design

From the build spec of the approved design page, 31 Dec 2026. "Both apps" means the native iPhone and Android apps in `apps/native`. The website gets the same design (owner, 31 Dec 2026); see the last section for what differs in a browser. Items marked (proposed) are suggestions the owner hasn't confirmed.

## The share card, for friends who aren't on SplitEco
Settled by the owner on calls on 28 Dec 2026, and asked for on this page on 29 Dec. Both apps, and a link page on the website. The WhatsApp bot and ads are parked by the owner: build neither. The first drawing, with the bot, is the separate page "SplitEco payment requests".

### Share
- On the page of anyone in a split with you who has no account (id not starting usr_), beside Settle up, whenever the two of you aren't even. People with an account keep Remind.
- They owe you: "Ask Dev to pay". You owe them: "Tell Dev you've paid". The sheet shows the card exactly as it will go out, an amount that starts at the whole sum and can be lowered, then Send on WhatsApp, Other apps, Copy link, and See what Dev gets.
- No UPI ID saved: ask for it here first, or let them share without one.
- iPhone: render the card with ImageRenderer and share picture, text and link through the system share sheet. Send on WhatsApp opens WhatsApp when it is installed; otherwise show Other apps only. Android: ACTION_SEND with a FileProvider picture and the text. Check on real phones that WhatsApp keeps the text beside the picture; if it doesn't, send the link as the text and leave the rest to the card.
- After sending, a panel on their page: "Request for ₹933 sent", then "Dev has opened it". Share becomes Share again, and sharing again reuses the same link with the new amount.

### The card
A picture, always light, 1080 px wide. Only this, by the owner's word:
- "Dev owes Nila" or "Nila sent Dev", and the amount.
- How many expenses, what they come to, and the groups.
- The sum: "Nila paid for Dev ₹2,013", "Dev paid for Nila − ₹1,080", "Already settled" when there is some, then "Dev pays Nila ₹933". For part of the amount, "Dev owes in all" comes before the last line.
- When they owe you: a QR code with the amount, and the UPI ID. The date and time.
- The sum must add up to the amount. A group that simplifies debts moves amounts between people, so the app's balance for a person can differ from what the two of you paid for each other. Then add one line for the difference: "Evened out with the group". (proposed)

### The link page
spliteco.app/pay/<code>, a web page, no account and nothing to install.
- The amount, the sum, the QR code and the UPI ID with Copy, every expense between the two of you with its split, then "Yes, I've paid" or "I paid a different amount". For money you sent: "Did it arrive?", Not yet or Yes, it came.
- Never what others in the group owe, and no names of others.
- Above ₹2,000 the UPI ID comes first: Google Pay takes saved QR pictures only up to that. "Your app should show the name Nila Menon. If it doesn't, stop and ask Nila."
- No upi:// or app links to a person: UPI's rules of September 2026 tell payment apps to refuse them. SplitEco's own Pay with UPI button makes that kind of link, so test it with a small payment before relying on it.
- Opening the link changes nothing except "opened", and a chat app's preview must not count as opening.

### Closing it
- "Yes, I've paid" only tells you, by notification and on their page: "Dev says they've paid ₹933. Check your bank or UPI app first. Did it arrive?", Not yet or Yes, it came.
- The balance clears once the person who got the money confirms. For money you sent, that is the friend on the link page. It is then recorded as a payment, as Settle up does. Part payments leave the rest owed.
- Settle up itself still records at once, as today.

### Remind everyone
- A chip on a group's page when somebody owes you there. Only people who owe you, each with their own amount.
- With an account: a notification, with today's limit of one an hour for each person. Without: a Share button on their row, because there is no bot.

### Server (apps/projects-worker/src/splits)
- A table of requests: who asked, for whom, kind, amount, currency, state (sent, opened, said paid, confirmed, cancelled), times. A long random code, never an id. (proposed) It stops working after 60 days, or when cancelled.
- Public read by code, public "I've paid" or "it came" by code, both rate limited and kept out of search engines. Signed-in create, cancel, confirm.
- The code must not let anyone claim the person's account, because links get forwarded. Joining uses today's personal invite; claimPlaceholder has to move requests too.
- Confirming twice records one payment. If the balance changed since the card was sent, the page shows today's amount and says so.

## On the website
- The link page is only on the website. Sharing uses the browser's share sheet with the picture where it can share files; elsewhere Copy link, Save picture and a WhatsApp link that carries the text, because a browser can't attach a picture to WhatsApp.
