# Implementation plan

Order: HB1 → HB2 → HB3 → HB4 → HB5. Each rung needs the app token from HB1;
HB4's subscriptions are written by the HB2/HB3 calls; HB5 exercises all of it.
The Cookpool epic starts once HB3 is on stage (it can build against HB4 later).

## HB0 — Spec (HB-1)
**Done when**
- specs/epics/spliteco-hub and tasks/HB-1..HB-7 are on main.

## HB1 — Sign in with SplitEco (HB-2 provider, HB-3 screens)
HB-2: migration 360 `identity_oauth_clients`; discovery, authorize, token,
userinfo and JWKS routes in identity-worker; api-edge routes `/oauth/*`;
`scripts/oauth-client.ts` registers a client.
HB-3: the consent screen and Settings → Connected apps in web-console-next.

**Done when**
- a test client finishes code + PKCE on stage and gets an id token and an access token;
- a wrong redirect URI, a reused code or a bad verifier is refused;
- Deny on the consent screen returns `access_denied`; Disconnect revokes the tokens.

## HB2 — Groups API for apps (HB-4)
Add `splits.groups` to the delegation scopes and the allowlist; check the
client's allowed scopes at token time.

**Done when**
- an app token creates and renames a group and adds and removes a member;
- a `splits.write`-only token gets 403 `scope` on the same calls; settlements stay refused.

## HB3 — Tagged expenses (HB-5)
Migration 370: `source`, `source_ref` on `split_expenses` with an index on
`(group_id, source)`. The server sets `source` from the token; `?source=` filter
on list endpoints; `source`/`sourceRef` in the contract types.

**Done when**
- an app-posted expense comes back with `source: "cookpool"` and its `sourceRef`;
- `?source=cookpool` returns only those; the web app shows and edits them unchanged.

## HB4 — Change events (HB-6)
`identity_oauth_client_groups` subscriptions; emit the six events from
projects-worker; deliver through webhooks-worker to the client's URL.

**Done when**
- a rename, a member removal and an edit in SplitEco reach the test endpoint, signed, within a minute;
- a client gets no events for groups it never touched.

## HB5 — Partner guide and Cookpool stage client (HB-7)
**Done when**
- docs/partner-apps.md covers registration, sign-in, scopes, tagged expenses and webhook verification;
- Cookpool's stage client is registered and `scripts/partner-smoke.ts` passes against stage.
