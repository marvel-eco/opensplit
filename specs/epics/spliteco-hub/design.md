# Design: SplitEco as the hub

## The model

```
 Cookpool (partner app)                        SplitEco
 ─────────────────────                         ────────
 "Continue with SplitEco" ──/oauth/authorize───▶ identity-worker: session, consent
                          ◀──code───────────────
 server ──/oauth/token (PKCE + client secret)──▶ id token + app token (sps_dlg_…)
 kitchen → splitEcoGroupId                       groups, members (source of truth)
 bill photo ──POST /splits/scan────────────────▶ SplitEco's AI → items
 who used what (Cookpool only, while in progress)
 cook / grocery done ──finalized itemized {source}─▶ split_expenses (finalized); SplitEco notifies
```

## Decisions

**§1 SplitEco is an OpenID Connect provider (authorization code + PKCE).**
identity-worker gains `/.well-known/openid-configuration`, `/oauth/authorize`,
`/oauth/token`, `/oauth/userinfo` and `/oauth/jwks`. Authorize reuses the
existing SplitEco session (Google, GitHub, Apple). The id token's `sub` is the
SplitEco user id; claims are `email`, `email_verified`, `name`, `picture`.
*Why:* a standard flow any partner can use with a stock library, and it works
in the system browser sheet the mobile app already uses (MB-3).

**§2 The app's access token is a delegation token.** `/oauth/token` mints a
`sps_dlg_` delegation (the assistant machinery ported from Cookpool MC-2) with
the partner's `clientId`. Refresh rotates through the existing delegation
refresh, so revoke, expiry and api-edge's allowlist apply unchanged.
*Why:* one token type and one enforcement point (`delegation-scopes.ts`).

**§3 Clients live in config, not a table.** The partner list (client id,
secret hash, name, icon, exact redirect URIs, allowed scopes) is one JSON
secret, `OAUTH_PARTNER_CLIENTS`, on identity-worker. Only sister apps we run
are clients; adding one is a config change.
*Why:* no registration UI or table for a handful of first-party apps.

**§4 One partner scope, `splits.apps`.** On top of `splits.read` and
`splits.write`, it allows `POST /groups`, `PATCH /groups/{id}`,
`POST /groups/{id}/members`, `DELETE /groups/{id}/members/{m}`, `POST /scan`
and the bill-image upload. Only clients allowed it in config can request it.
Settling up, payment handles and group delete stay session-only. Assistants
keep `splits.write` as it is today.
*Why:* Cookpool must manage groups and people and scan bills; an AI assistant
should not manage people.

**§5 Cookpool uses SplitEco's AI.** Bill and receipt scanning goes through
`POST /splits/scan` with the app token, metered and limited against the
person like any scan in the app. Cookpool holds no `ANTHROPIC_API_KEY`.
*Why:* one AI bill, one set of limits, one prompt to improve.

**§6 Partners post only finalized itemized expenses.** While a cook or grocery
run is in progress, Cookpool tracks who used what on its own side. When it is
done, Cookpool posts one `split_method: "itemized"` expense, finalized, with
its items. App tokens cannot create open splits (400). Later fixes in Cookpool
update that expense; it stays freely editable in SplitEco. Expenses gain
`source` (set by the server from the token's client, never from the body) and
`source_ref` (the partner's id); `?source=cookpool` filters on them. SplitEco's
UI is unchanged.
*Why (owner, 2026-12-02):* SplitEco only ever sees real, settled costs; no
half-finished drafts in people's groups, and partners don't depend on
SplitEco's draft-state format.

**§7 Notifications are SplitEco's alone.** Expense, nudge and settle-up
notifications (push, web push, email) already go to the split's
participants (LS3.1). A partner sends none and receives no webhooks; it reads
fresh state through the API whenever it shows a screen.
*Why:* one place that notifies people, and nothing to sync.

**§8 No migration work beyond the schema itself.** Nobody uses SplitEco yet.
The only schema change, `source`/`source_ref` on `split_expenses`, is one
numbered file (D1 only changes through `infra/db-migrate`), with no backfill
or compatibility code; stage and prod data may be wiped.

**§9 Revoking is the user's.** Settings → Connected apps lists each app with
its scopes and a Disconnect button. Leaving a group in SplitEco removes access
to it at once, because every call is checked against membership.

## Alternatives rejected

- **Cookpool as the identity provider.** The first plan; the owner made
  SplitEco the main app, so the hub holds the accounts.
- **Mirror groups into Cookpool with two-way sync, or webhooks.** Two copies
  drift; reading through the API needs no sync, and notifications already
  come from SplitEco.
- **Mark groups and lock expenses as Cookpool's.** Owner rejected: SplitEco
  stays standalone and partner splits are freely editable.
- **Cookpool keeps its own AI key.** Two bills, two sets of limits; the owner
  wants Cookpool on SplitEco's AI.
- **Partner costs as open splits in SplitEco, updated as people use things.**
  Tried first; the owner chose finalized-only so groups never show drafts.
- **A client registry table with an admin UI.** Overkill for first-party apps;
  config is enough until there are outside partners.
