# Production grade — status

| # | Milestone | State | PR |
|---|-----------|-------|----|
| PG-1 | Double taps | in review | this PR |
| PG-2 | Notifications | planned | |
| PG-3 | Snappier | planned | |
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
