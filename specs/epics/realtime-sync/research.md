# Research: how apps keep every screen live

## What the job needs
- Few, small events (an expense, a payment, a comment) to a handful of people
  per group. Not a shared document being typed into.
- Server-authoritative data: balances are computed on the server; a client
  never needs to merge edits.
- Must work on phones that sleep, switch networks and get killed, and next to
  the Web Push we already send to closed apps.
- Runs on Cloudflare Workers + D1 today.

## The options

| Approach | Used by | Latency | Fit here |
|---|---|---|---|
| Polling (every N s) + refetch on focus | Splitwise-style apps, what we do now (60s) | seconds to a minute | Cheap, but slow and wasteful |
| Server-Sent Events | GitHub, ChatGPT streaming | < 1s | One-way only; a long request per tab; awkward through some proxies on mobile. Fine but no better than WebSockets here |
| **WebSockets to a stateful edge object (Durable Objects)** | Cloudflare's own realtime products, PartyKit (now part of Cloudflare), Liveblocks-style backends | < 1s | **Native to our stack**: DOs already run here (rate limiter); WebSocket Hibernation means idle sockets cost nothing |
| Hosted pub/sub (Pusher, Ably, Supabase Realtime, Firebase) | Many SaaS apps | < 1s | Works, but a second vendor, per-connection pricing, and another place user data flows; their auth must mirror ours |
| Sync engines (Linear's, Replicache/Zero, ElectricSQL, Convex) | Linear, Figma-like collaborative apps | instant, offline-first | Built for many concurrent edits and local-first data. Heavy rewrite of our data layer for a problem we don't have |
| Web Push only | — | seconds, background | Already shipped; for closed apps. Can't refresh an open screen reliably and is rate-limited by browsers |

## What "market standard" looks like for this shape of app
Chat, ride, delivery and team tools converge on the same split:

1. **A persistent WebSocket per signed-in client**, to a per-user channel.
2. **Thin events** ("expense e_123 in group g_9 changed, version 42"), not
   full objects. The client re-reads through the normal API, so permissions
   and calculations stay in one place.
3. **A sequence id per channel** so a reconnecting client asks "anything
   after 41?" and catches up; if too far behind, it reloads.
4. **Push notifications for background/closed apps**, deduplicated against
   the live channel.
5. **Optimistic UI for your own actions**, ignoring the echo of your own
   event.

## Recommendation
Durable Objects with the WebSocket Hibernation API, one object per person
("Hub"), thin versioned events, react-query invalidation on the client, and
the existing Web Push for closed apps. It is the native, cheapest and most
standard path on Cloudflare; it needs no new vendor and no data-layer
rewrite, and a hosted service can still replace the Hub later behind the same
event shape.

Per-person rather than per-group objects: the app opens **one** socket
whatever groups you're in; auth is simply "this socket is this user"; group
membership changes need no re-subscription. Fan-out on write is one call per
member, which for groups of 2–20 is trivial.
