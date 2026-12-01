# Realtime sync — status

| # | Milestone | State | PR |
|---|-----------|-------|----|
| RT-1 | Live channel | in review | this PR |
| RT-2 | Publish on write | planned | |
| RT-3 | Live UI | planned | |
| RT-4 | Catch-up | planned | |
| RT-5 | Measure and harden | planned | |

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
