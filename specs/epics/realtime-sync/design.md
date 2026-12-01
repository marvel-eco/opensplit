# Realtime sync — design

## Shape

```
 app (browser/PWA/TWA)                api-edge                projects-worker              Hub DO (one per person)
 ───────────────────────              ────────                ───────────────              ───────────────────────
 GET /v1/realtime (WebSocket) ──────▶ auth (token) ─────────────────────────────────────▶ acceptWebSocket (hibernating)
                                                                                           keeps: seq, ring of last 200 events
 POST /splits/expenses ─────────────▶ ─────────────────────▶ write D1, respond
                                                             waitUntil: publish(event) ──▶ for each affected member's Hub:
                                                                                            seq++, store, send to sockets
 ◀── {"seq":42,"type":"expense.added","groupId":"grp_…","id":"exp_…","by":"usr_…"} ───────
 react-query: invalidate group lists + balances; toast unless by === me
```

## Pieces
- **Hub Durable Object** (new class, in its own `realtime-worker`, bound by
  api-edge and projects-worker). Keyed by `usr_…`. WebSocket Hibernation API
  (`ctx.acceptWebSocket`, `webSocketMessage`, `webSocketClose`) so idle
  connections cost nothing. Holds a monotonically increasing `seq` and a ring
  buffer of the last ~200 events in its own storage.
- **Connect**: `GET /v1/realtime` upgraded at api-edge. The browser can't set
  an Authorization header on a WebSocket, so the app first gets a short-lived
  (60s) single-use ticket with its normal token (`POST /v1/realtime/ticket`),
  then connects with `?ticket=…`. api-edge resolves it to the user and
  forwards the upgrade to that user's Hub.
- **Publish**: in projects-worker, next to `createNotifications` — the same
  "who is affected" logic (payers, sharers, group members, commenters).
  Runs in `waitUntil`, after the response, like notifications today. The
  actor's own Hub gets the event too (other tabs and devices), marked `by`.
- **Event**: `{ seq, type, groupId, id, by, at }` where `type` is one of
  `expense.added|updated|deleted`, `payment.added|deleted`,
  `comment.added`, `group.changed`, `member.joined`, `notification.new`.
  No amounts or names: the client re-reads through the API, so permissions
  and balance maths stay server-side.
- **Client**: one `RealtimeProvider` holding the socket with exponential
  backoff + jitter, reconnect on `online`/`visibilitychange`, heartbeat
  ping every 25s. On an event: invalidate `splitExpenses(org, groupId)`,
  `splitGroupBalances`, `splitBalances`, `splitActivity`,
  `splitNotifications` as the type needs; toast when `by !== me`. Remembers
  the last `seq`; on reconnect sends `{"resume": lastSeq}` and the Hub
  replays missed events, or answers `{"reset": true}` if they fell out of the
  ring, and the client refetches everything.
- **Push dedupe**: the service worker skips showing a push for an event an
  open, visible tab already showed (it asks clients first).

## Costs and limits
- Durable Objects with hibernation bill for active time and messages, not
  idle sockets. A write to a 6-person group is 6 small DO calls.
- Cap sockets per Hub (e.g. 10 devices), events per second per actor, and
  close sockets whose ticket user is deleted or signed out.

## Rejected
- **Per-group DOs**: a client in 15 groups would hold 15 sockets or need a
  router; membership changes need re-subscribing.
- **Hosted pub/sub (Pusher/Ably)**: second vendor, per-connection pricing,
  auth mirroring. Kept as a fallback behind the same event shape.
- **Sync engine rewrite**: solves concurrent editing we don't have.
- **Faster polling**: battery and request cost grow with users; still laggy.

## Milestone tasks
- RT-1: realtime-worker with Hub DO, ticket endpoint, api-edge upgrade route,
  client provider with reconnect; a "Live" dot in dev builds.
- RT-2: publish from every splits write (expenses, payments, comments,
  group edits, joins, notifications); tests that the right Hubs get events.
- RT-3: client handling per type, toasts, ignore own echoes; manual test on
  two phones.
- RT-4: seq + ring buffer + resume/reset; test with the app backgrounded.
- RT-5: Server-Timing/logs for publish latency, connection metrics in admin
  analytics, limits, ticket expiry, load test with ~1k sockets.
