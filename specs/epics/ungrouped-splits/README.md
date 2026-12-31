# Splits without a group show for everyone in them (UG)

**A split added without a group shows in SplitEco for each person in it, and for nobody else. Balances agree on every phone, a person's page lists every split you share, and splits added before the change show too.**

| # | Milestone | What is true when it lands | Tasks |
|---|---|---|---|
| UG0 | The spec | the doc sets and task contracts of the five December 2026 epics are on main | UG-1 |
| UG1 | The server shows them to the people in them | three people in a split without a group each get it from every route, their balances match, and a fourth person who is a friend of all three gets nothing, including by the expense's id; splits added before the change show too | UG-2 |
| UG2 | The website | a friend's page lists every split the two of you share, with a line for those without a group; a notification about such a split opens it | UG-3 |
| UG3 | The phone apps | both apps' page for a person lists every split you share, and the amounts add up to the balance on top | UG-4, UG-5 |

Read [design.md](design.md) for the behaviour, [implementation-plan.md](implementation-plan.md)
for the order, [risks-and-open-questions.md](risks-and-open-questions.md), and
[IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md) for what shipped.

## Why now
The server accepts a split with several people and no group, but shows it only to the account that added it. A friend's list, balances and Activity miss it, so two phones disagree about who owes what. On the iPhone, a person's page doesn't list such a split even for the one who added it. The owner found that on 29 Dec 2026, and decided on 31 Dec who sees them.

## Out of scope
Groups, open splits and Personal, which stays private. Inviting people who have no account is in payment-requests.
