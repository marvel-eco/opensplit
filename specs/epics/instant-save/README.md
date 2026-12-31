# Saving a split feels instant (SV)

**Save closes the window at once and it shrinks into its new row, which shows that it is saving and then a tick. The save finishes behind it, survives closing the app, and can never lose a split or add it twice.**

| # | Milestone | What is true when it lands | Tasks |
|---|---|---|---|
| SV1 | The server can be asked twice | sending the same split again, a day later or a month later, returns the first one; balances carry each person's net, so an app can work out the new balance itself | SV-1 |
| SV2 | The website | the window shrinks into its row, the row says Saving and then Saved, and a waiting save survives a reload | SV-2 |
| SV3 | The phone apps | the window closes in the frame Save is tapped in, lands in the right list, and the balances are already right | SV-3, SV-4 |

Read [design.md](design.md) for the behaviour, [implementation-plan.md](implementation-plan.md)
for the order, [risks-and-open-questions.md](risks-and-open-questions.md), and
[IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md) for what shipped.

## Why now
The owner asked for it on 29 Dec 2026. In both phone apps the window waits for the server, and balances follow later. The website already closes at once and shows the row, but the row doesn't survive a reload and the balances wait.

## Out of scope
Offline editing beyond the waiting saves. Open splits, which wait for the server as today because others join them.
