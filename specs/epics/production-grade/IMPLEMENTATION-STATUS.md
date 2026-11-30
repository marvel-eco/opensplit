# Production grade — status

| # | Milestone | State | PR |
|---|-----------|-------|----|
| PG-1 | Double taps | done | #36 |
| PG-2 | Notifications | done | #37 |
| PG-3 | Snappier | done | #38, #40, #41, #43 |
| PG-4 | Group creation | done | #44 |
| PG-5 | Launch and install | done | #45 |
| PG-6 | Production pass | in review | this PR |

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

PG-3 follow-ups (#40, #41, #43): Server-Timing showed ~0.3-1.6s per D1 round
trip from the worker's region (cf-placement: local, Smart Placement did not
move it). The group list and balances now load in one D1 batch each; the
membership check is cached 60s per isolate. Groups ~2.9s -> ~0.3-1.7s,
balances ~3.5-5.4s -> ~1.4s. Remaining: D1 read replication (an account
setting, awaiting the owner).

PG-3 instant save: tapping Save on a new expense closes the sheet at once and
puts the row at the top marked "Saving…" (shares worked out on the phone);
the server's row replaces it. Linking a receipt and setting up repeating run
after the save, side by side. If the save fails the row stays, marked
"Not saved" with the reason, Retry and Discard. `once()` still keys the
write (a retry reuses the key, so it can't save twice), and
the same entry tapped twice adds one row. Edits still wait for the server.

## PG-4 as built
- New group: an "Add friends" list (search past six) to tick people you
  already split with; "Someone new" rows stay for names and emails.
- After creating, everyone added by name gets a Share invite button with
  their personal link (PR #35's person invites); Done closes.

## PG-5 as built
- The old org page on launch was /onboarding: after sign-in without a
  remembered org it rendered the old workspace screen while redirecting, then
  the splits page showed a teal header skeleton before the splash. `/`,
  `/orgs`, the app layout, `/join`, `/onboarding` (while loading, redirecting
  or making the personal workspace) and the splits page now all render one
  LaunchScreen that matches the splash.
- Install: the service worker only registered on `load`, so arriving by
  in-app navigation (after sign-in) left no worker and Chrome never offered
  one-tap install. It registers immediately when the page already loaded.
- Not done: a store/APK install (TWA) — needs the owner's call on Play Store
  vs direct APK and a signing key.

## PG-6 as built (production pass)
Audit found no security headers, no Workers logs, no legal pages and no way
to delete an account. This PR adds:
- Security headers on every page (HSTS, nosniff, Referrer-Policy,
  X-Frame-Options and CSP frame-ancestors/base-uri/object-src,
  Permissions-Policy) and on every API response (nosniff, HSTS,
  no-referrer, no-store unless set).
- Workers Logs (`observability`) on all 13 workers and the console.
- /privacy and /terms, linked from sign-in and Account → About. Plain-language
  drafts: the owner should have them reviewed.
- Account deletion: Account → Delete account (confirm, then type DELETE).
  Splits forgets you first (POST /splits/account/forget: devices,
  notifications, preferences, UPI ID, bills, idempotency rows removed; name
  and email become "Deleted user" in groups and friend lists, expenses stay
  so others' balances add up), then identity anonymises the profile, revokes
  sessions and assistant connections, and removes sign-in links
  (DELETE /v1/auth/profile with { confirm: "DELETE" }).
- An offline banner.
Already in place: input length limits, pagination caps, rate limiting at the
edge, error boundaries, CSV export, idempotent writes (PG-1).
Open: a full CSP; D1 read replication (owner's call); store install (TWA).
