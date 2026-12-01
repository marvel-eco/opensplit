# Realtime sync

When anyone in a group adds, edits or deletes an expense, records a payment
or comments, every other member's open SplitEco updates within a second —
the list, the balances and a small "Marcel added Dinner" toast — without a
refresh. Closed apps keep getting the phone notification they get today.

| # | Milestone | What is true when it lands |
|---|-----------|----------------------------|
| RT-1 | Live channel | Each signed-in app holds one WebSocket to a per-person Durable Object; it reconnects by itself and survives sleep and network changes |
| RT-2 | Publish on write | Every splits write sends a small event to each affected person's channel after the response (`waitUntil`) |
| RT-3 | Live UI | Events refresh exactly the affected lists and balances, show a toast, and never duplicate your own action |
| RT-4 | Catch-up | After a gap (offline, background, deploy) the app catches up from its last event id instead of reloading everything |
| RT-5 | Measure and harden | Delivery time, connection counts and failures are visible; limits, auth expiry and abuse are handled |

Design: [design.md](design.md). Research behind it: [research.md](research.md).
