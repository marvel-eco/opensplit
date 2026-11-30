# Production grade — status

| # | Milestone | State | PR |
|---|-----------|-------|----|
| PG-1 | Double taps | done | #36 |
| PG-2 | Notifications | done | #37 |
| PG-3 | Snappier | in review | #38 |
| PG-4 | Group creation | planned | |
| PG-5 | Launch and install | planned | |
| PG-6 | Production pass | planned | |

## PG-1 as built
- Server: `Idempotency-Key` on any splits write runs once per person and key
  (`split_idempotency`, 24h). A repeat replays the first response; a repeat
  that arrives while the first is running waits for it (up to 8s). 5xx
  results are not kept, so a retry runs for real.
- App: `once(scope, payload, fn)` wraps each write flow (add or edit an
  expense, create a group, record a payment, comments, reminders, join). The
  same action while it runs, or just after it succeeded, gets the first
  result; a retry after a failure reuses the key.

## PG-2 as built
- `POST /notifications/clear` with `ids` (a swipe), `read: true` (everything
  you've read) or `all: true`; only your own rows.
- Inbox: swipe a row sideways past ~96px (or flick) to clear it; the header
  shows "Mark all read" while anything is unread, then "Clear all". Reads and
  clears update the list on screen first, then sync.

## PG-3 as built
- Measured on stage before: ~3s for groups, balances and expenses; ~0.6s for
  routes with almost no queries. Each D1 query was a far round trip, run in
  sequence. Smart Placement on projects, identity and membership workers.
- Notifications and Web Push run after the response (`ctx.waitUntil`).
- Console: a created group or expense shows from the save response; deletes
  leave the list immediately; the other lists refresh in the background.
