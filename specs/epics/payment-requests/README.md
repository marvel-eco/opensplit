# Payment requests for friends who aren't on SplitEco (PQ)

**Share a card and a link with someone who has no account: what they owe, how it adds up, a UPI QR code and UPI ID. They open a page without signing in and say they've paid, and the balance clears when the person who got the money confirms. Remind everyone reminds only the people who owe you.**

| # | Milestone | What is true when it lands | Tasks |
|---|---|---|---|
| PQ1 | Requests and the link page | a person with no account opens the link, sees only what is between the two, and says they've paid; the balance clears once the person who got the money confirms, and confirming twice records one payment | PQ-1, PQ-2 |
| PQ2 | Sharing | Share is on the page of anyone without an account, on the website and both apps, and sends the card with the link | PQ-3, PQ-4, PQ-5 |
| PQ3 | Remind everyone | only people who owe you in the group are listed, each with their own amount | PQ-6 |

Read [design.md](design.md) for the behaviour, [implementation-plan.md](implementation-plan.md)
for the order, [risks-and-open-questions.md](risks-and-open-questions.md), and
[IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md) for what shipped.

## Why now
Someone added by name can't be reminded today, except with a plain text. The owner settled the card, the link page and confirming on 28 Dec 2026, and Remind everyone with them.

## Out of scope
The WhatsApp bot and ads, which the owner has parked. Taking the payment itself: money moves in the person's own payment app.
