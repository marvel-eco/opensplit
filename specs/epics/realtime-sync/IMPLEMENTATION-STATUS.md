# Realtime sync — status

| # | Milestone | State | PR |
|---|-----------|-------|----|
| RT-1 | Live channel | done | #62, #63, #64 |
| RT-2 | Publish on write | in review | this PR |
| RT-3 | Live UI | in review | this PR |
| RT-4 | Catch-up | in review | this PR |
| RT-5 | Measure and harden | in review | this PR |

## RT-1 as built
- `RealtimeHub` Durable Object, one per person (`idFromName(usr_…)`), with
  the WebSocket Hibernation API and a runtime auto-response to `ping`, so
  idle channels and heartbeats don't wake it. Sends `{type:"hello",seq}` on
  connect; `publish(event)` (used from RT-2) numbers and broadcasts. At most
  10 sockets per person (oldest closes).
- **Departure from design.md:** the Hub lives in projects-worker (binding
  `REALTIME_HUB`, migration `rt1`), not a new realtime-worker — it already
  deploys to stage and prod and is the worker that publishes in RT-2.
- **Departure:** no ticket endpoint. The app sends `spliteco` and its session
  token as WebSocket subprotocols (browsers can't set an Authorization header
  on a socket); api-edge checks the origin, resolves the person, refuses
  assistant tokens and forwards the upgrade with only `spliteco`. The route is
  answered before CORS wrapping, which would drop the socket.
- App: `useRealtime` keeps one socket with backoff + jitter, reconnects on
  `online` / back-to-foreground, heartbeat every 25s. Any event refreshes the
  lists (RT-3 narrows this). Account shows "Live updates: connected".

RT-1 follow-ups: #63 closes refused sockets with 4000+status and a reason
(browsers hide a refused upgrade); #64 adds wss: to the CSP, which had been
blocking the socket in the browser. Verified on stage: open in ~0.2s,
hello, pong.

## RT-2 to RT-5 as built
- RT-2: after every successful splits write, `publishWrite` derives a thin
  event (expense.added/updated/deleted, payment.added/deleted,
  comment.added, group.changed, member.joined) and sends it to each
  affected Hub: the group's members with accounts, the people on a 1:1
  expense or payment, and the actor (other devices). Comments, deleted
  payments and events find their group in D1. Background (`waitUntil`);
  an idempotent replay is not announced again; at most 60 recipients.
- RT-3: the app invalidates only the queries an event touches; a toast shows
  each new activity notification from someone else (none for your own
  actions, none on first load). The service worker skips a push while a
  SplitEco window is visible.
- RT-4: the Hub keeps the last 200 events; the app remembers its last seq
  (sessionStorage), sends `{resume}` when `hello` shows it missed some,
  and on `reset` reloads everything.
- RT-5: one structured `realtime.publish` log line per write (type,
  recipients, failures, ms) in Workers Logs; at most 10 sockets per person;
  sockets older than 12h are closed hourly so apps re-authenticate; deleting
  an account closes the person's sockets; 4401/4403 stop the app retrying.
