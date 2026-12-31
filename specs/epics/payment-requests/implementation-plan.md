# Implementation plan

| Milestone | Task | What lands | Where |
|---|---|---|---|
| PQ1 | PQ-1 | The server keeps payment requests and lets the friend read and answer one by its link code. | server |
| PQ1 | PQ-2 | A page on the website that needs no account shows the request and takes the answer. | website |
| PQ2 | PQ-3 | The website makes the card, shares it, and asks whether the money came. | website |
| PQ2 | PQ-4 | The iPhone app makes the card, shares it, and asks whether the money came. | iPhone |
| PQ2 | PQ-5 | The Android app makes the card, shares it, and asks whether the money came. | Android |
| PQ3 | PQ-6 | A group's page reminds everyone who owes you there, each with their own amount. | server, website, iPhone, Android |

Each task is one pull request. The merge deploys stage, then prod, so the server
task goes first and every client keeps working against both the old and the new
server. Phone app tasks build on the native-app pull requests #177 to #181.

## Done when
**PQ-1. Payment requests on the server.**
- create, read, cancel and confirm for the person who asked; read, paid and received by code for the friend
- the code is long and random, stops working when cancelled or after 60 days, is rate limited, and can't claim an account
- the friend sees only what is between the two: no other names or amounts
- confirming twice, or from two devices, records one payment
- joining moves a person's requests with the rest

**PQ-2. The link page.**
- the amount, the sum, the QR code, the UPI ID with Copy and every expense between the two
- above ₹2,000 the UPI ID comes first; there is no link that opens a payment app
- opening the page, or a chat app's preview of it, changes nothing
- search engines are told not to list it

**PQ-3. Share and confirm on the website.**
- the card shows the total, the expenses, the calculation, the QR code and the UPI ID, and nothing else
- a browser that can share files shares the picture; others get Copy link, Save picture and WhatsApp
- the friend's page shows sent, opened and says they've paid, with Not yet and Yes, it came

**PQ-4. Share and confirm on the iPhone.**
- the system share sheet carries the picture, the text and the link
- the calculation passes the shared examples

**PQ-5. Share and confirm on Android.**
- the share sheet carries the picture, the text and the link
- the calculation passes the shared examples

**PQ-6. Remind everyone in a group.**
- only people who owe you are listed
- people with an account get today's reminder, at most one an hour each; the others get a Share button on their row
