# Implementation plan

Order: HB1 → HB2 → HB3 → HB4. Every rung needs the app token from HB1; HB4
exercises all of it. The Cookpool epic can start once HB3 is on stage.

## HB0 — Spec (HB-1)
**Done when**
- specs/epics/spliteco-hub and tasks/HB-1..HB-6 are on main.

## HB1 — Sign in with SplitEco (HB-2 provider, HB-3 screens)
HB-2: discovery, authorize, token, userinfo and JWKS in identity-worker;
`OAUTH_PARTNER_CLIENTS` config; api-edge routes `/oauth/*`.
HB-3: the consent screen and Settings → Connected apps in web-console-next.

**Done when**
- a test client finishes code + PKCE on stage and gets an id token and an access token;
- a wrong redirect URI, a reused code or a bad verifier is refused;
- Deny returns `access_denied`; Disconnect revokes the tokens.

## HB2 — Groups and AI for apps (HB-4)
Add `splits.apps` to the delegation scopes and the allowlist; honour the
client's allowed scopes at token time.

**Done when**
- an app token creates and renames a group, adds and removes a member, and scans a bill;
- a `splits.write`-only token gets 403 `scope` on group and member changes; settlements stay refused.

## HB3 — Finalized splits from apps (HB-5)
Migration 360: `source`, `source_ref` on `split_expenses`, index on
`(group_id, source)`. The server sets `source` from the token; `?source=` on
the list endpoints; `source`/`sourceRef` in the contract types; an app token
posting `status: "open"` is refused.

**Done when**
- an app-posted itemized expense is finalized and returns `source: "cookpool"` and its `sourceRef`;
- an app token posting an open split gets 400; `?source=cookpool` returns only its rows;
- the web app shows and edits it unchanged, it counts in balances, and the usual notifications go out.

## HB4 — Partner guide and Cookpool stage client (HB-6)
**Done when**
- docs/partner-apps.md covers config, sign-in, scopes, scanning and tagged expenses;
- Cookpool's stage client is configured and `scripts/partner-smoke.ts` passes against stage.
