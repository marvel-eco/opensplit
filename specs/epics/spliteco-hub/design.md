# Design: SplitEco as the hub

## The model

```
 Cookpool (partner app)                       SplitEco
 ─────────────────────                        ────────
 "Continue with SplitEco" ──/oauth/authorize──▶ identity-worker: session, consent
                          ◀──code──────────────
 server ──/oauth/token (PKCE + client secret)─▶ id token + app token (sps_dlg_…)
 kitchen → splitEcoGroupId                      split_groups / members (source of truth)
 cook costed ──POST /splits/expenses {source}─▶ split_expenses (source, source_ref)
 webhook endpoint ◀──signed events─────────────  webhooks-worker delivery
```

## Decisions

**§1 SplitEco is an OpenID Connect provider (authorization code + PKCE).**
identity-worker gains `/.well-known/openid-configuration`, `/oauth/authorize`,
`/oauth/token`, `/oauth/userinfo` and `/oauth/jwks`. The authorize step reuses
the existing SplitEco session (Google, GitHub, Apple), so a partner never sees
a password. The id token's `sub` is the SplitEco user id; claims are `email`,
`email_verified`, `name` and `picture`.
*Why:* a standard flow every partner can use with an off-the-shelf library,
and it works in the system browser sheet the mobile app already uses (MB-3).

**§2 The app's access token is a delegation token.** `/oauth/token` mints a
`sps_dlg_` delegation (the assistant machinery ported from Cookpool MC-2) whose
`clientId` is the partner's. Refresh tokens rotate through the existing
`/v1/internal/delegations/refresh` path, so revocation, expiry and api-edge's
scope allowlist all apply unchanged.
*Why:* one token type and one enforcement point (`delegation-scopes.ts`)
instead of a second, parallel auth system.

**§3 A client registry, not self-registration.** A new table
`identity_oauth_clients` (migration 360) holds client id, hashed secret, name,
icon URL, exact redirect URIs, allowed scopes, webhook URL and a signing
secret. Clients are added by an admin script; there is no public
registration.
*Why:* only sister apps we run need this; open registration is attack surface
with no user.

**§4 A new scope, `splits.groups`, for partner apps only.** `splits.write`
(assistants) keeps its current limits: no group create/edit and no membership
changes. `splits.groups` adds `POST /groups`, `PATCH /groups/{id}`,
`POST /groups/{id}/members` and `DELETE /groups/{id}/members/{m}`, and only
clients whose registry row allows it may request it. Settling up stays
session-only, as it is for assistants.
*Why:* Cookpool must create and import groups and manage people; an AI
assistant should not.

**§5 Expenses get `source` and `source_ref`, nothing else.** Migration 370
adds two nullable columns. `source` is set by the server from the token's
client, never from the body; `source_ref` is the partner's own id (a Cookpool
cook id). `GET /expenses?source=cookpool` filters on it. The SplitEco UI is
unchanged: these expenses are shown, edited and deleted like any other (owner
decision). `source_ref` plus the existing idempotency keys make retries safe.
*Why:* the partner needs to find its own rows; SplitEco must not care.

**§6 Change events go only to clients that touched a group.** When an app
token creates, imports (reads) or posts into a group, a hidden row in
`identity_oauth_client_groups` subscribes that client to the group. Events
`group.updated`, `group.archived`, `member.added`, `member.removed`,
`expense.updated` and `expense.deleted` (the last two only for that client's
`source`) go through webhooks-worker's existing delivery, retries and signing.
The row is never shown in SplitEco.
*Why:* the partner stays fresh without polling, and SplitEco still shows no
app marker (owner decision).

**§7 Revoking is the user's.** Settings → Connected apps lists each client
with its scopes and a Disconnect button that revokes its delegations. Leaving a
group in SplitEco removes access to it at once, because every call is checked
against membership.

## Alternatives rejected

- **Cookpool as the identity provider, SplitEco as the client.** This was the
  first plan; the owner made SplitEco the main app, so the hub must hold the
  accounts.
- **Mirror groups into Cookpool's database with two-way sync.** Two sources of
  truth drift, and it needs conflict rules. Reading through the API with
  webhooks for freshness keeps a single source.
- **Mark groups and lock expenses as Cookpool's.** The owner rejected it:
  SplitEco stays standalone, and partner expenses are freely editable.
- **Reuse plain API keys for partners.** They are per-organization and
  long-lived with no consent step; a person-scoped, revocable token is the
  right shape.
