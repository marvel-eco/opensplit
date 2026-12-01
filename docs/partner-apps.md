# Partner apps: building a sister app on SplitEco

SplitEco is the hub for its sister apps (epic `specs/epics/spliteco-hub`). A
partner app signs people in with SplitEco, manages their real groups through
a scoped API, scans bills with SplitEco's AI, and posts its costs as
finalized itemized expenses. SplitEco sends every money notification. The
partner keeps no copy of groups or money.

Cookpool is the worked example throughout. Its code lives in
`marvelvarghese/cookpool`:
- `apps/identity-worker/src/spliteco/oidc.ts` and `tokens.ts` (SX-3, sign-in and tokens);
- `apps/kitchen-worker/src/spliteco-client.ts` and `kitchen-groups.ts` (SX-4, groups);
- `apps/kitchen-worker/src/runs.ts` (SX-6, expenses).

`scripts/partner-smoke.ts` runs every step below against a live SplitEco
(see [Smoke test](#smoke-test)).

Origins used below:

| | stage | prod |
|---|---|---|
| SplitEco api-edge (`{base}`, the OIDC issuer) | `https://opensplit-api-edge-stage.cookpool.workers.dev` | `https://opensplit-api-edge-prod.cookpool.workers.dev` |
| Consent page (the console) | `https://stage.spliteco.app/oauth/consent` | `https://spliteco.app/oauth/consent` |

The issuer is identity-worker's `OAUTH_ISSUER`, or `OAUTH_REDIRECT_BASE_URL`
when that is unset. The consent page is `OAUTH_CONSENT_URL`, or the first
`OAUTH_ALLOWED_CONSOLE_ORIGINS` origin followed by `/oauth/consent`.

---

## 1. Register the app (config, not a table)

Partners are entries in one JSON secret on identity-worker,
`OAUTH_PARTNER_CLIENTS` (`apps/identity-worker/src/oidc/clients.ts`). It is
stored at `secret://ws_CHJ34A13/opensplit/{env}/OAUTH_PARTNER_CLIENTS`
(`component.yaml`). There is no registration UI, so adding an app is a
config change and a redeploy of identity-worker.

```json
[
  {
    "clientId": "cookpool",
    "secretHash": "<hex sha-256 of the client secret>",
    "name": "Cookpool",
    "iconUrl": "https://<cookpool origin>/icon-192.png",
    "redirectUris": ["https://cookpool-api-edge-stage.cookpool.workers.dev/v1/auth/oauth/spliteco/callback"],
    "allowedScopes": ["splits.read", "splits.write", "splits.apps"]
  }
]
```

| field | rule |
|---|---|
| `clientId` | `[A-Za-z0-9._-]{1,128}`, unique. It is also the `source` stamped on the app's expenses. |
| `secretHash` | lowercase hex SHA-256 of the client secret (64 chars). Leave it out (or set it to `null`) for a public PKCE-only client, which must then send no secret. |
| `name` | shown on the consent screen and in Connected apps; trimmed and capped at 80 chars. |
| `iconUrl` | optional; only `https://` is kept. |
| `redirectUris` | at least one. Matched **exactly**: no prefix, wildcard or trailing-slash leniency. |
| `allowedScopes` | the delegation scopes this app may be granted (see §4). `openid`, `profile` and `email` are always allowed. |

An entry that does not parse is dropped silently and the rest keep working,
so one typo never signs every partner out. Check a new entry by loading the
consent page for it, or by running the smoke script.

**Making a secret and its hash.** Give the plain secret to the partner (for
Cookpool it is `SPLITECO_CLIENT_SECRET` on its identity-worker) and put only
the hash in the config:

```sh
SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
printf %s "$SECRET" | shasum -a 256 | cut -d' ' -f1     # → secretHash
```

Use `printf %s`, not `echo`: a trailing newline changes the hash.

**The id token signing key** is `OAUTH_ID_TOKEN_KEY`: one private JWK, set
once per environment and shared by every partner. An EC P-256 key signs
ES256 (preferred) and an RSA key signs RS256. The `kid` is the JWK's own
`kid`, or else its RFC 7638 thumbprint. To generate one:

```sh
node -e "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(k=>crypto.subtle.exportKey('jwk',k.privateKey)).then(j=>console.log(JSON.stringify(j)))"
```

To rotate it, set a new key. `/oauth/jwks` publishes only the current public
key, so id tokens already issued stop verifying. That is harmless, because a
partner checks an id token once, at sign-in.

`OAUTH_STATE_SECRET` (already set for Google/GitHub sign-in) signs the
consent request and the refresh tokens. Rotating it invalidates every
partner refresh token.

**Redirect URI.** Register the URL the partner's server handles the callback
on. For Cookpool this is
`{Cookpool OAUTH_REDIRECT_BASE_URL}/v1/auth/oauth/spliteco/callback`
(Cookpool's `apps/identity-worker/wrangler.template.jsonc`):
- stage: `https://cookpool-api-edge-stage.cookpool.workers.dev/v1/auth/oauth/spliteco/callback`
- prod: `https://cookpool-api-edge-prod.cookpool.workers.dev/v1/auth/oauth/spliteco/callback`

---

## 2. Sign in: authorization code + PKCE

Everything is standard OIDC, so a stock library works. Only
`response_type=code` with PKCE `S256` is accepted.

### Discovery

```http
GET {base}/.well-known/openid-configuration
```

The response includes `issuer`, `authorization_endpoint`, `token_endpoint`,
`userinfo_endpoint`, `jwks_uri`, `code_challenge_methods_supported: ["S256"]`,
`grant_types_supported: ["authorization_code","refresh_token"]`,
`token_endpoint_auth_methods_supported: ["client_secret_basic","client_secret_post","none"]`
and `scopes_supported`. Check that `issuer` equals the base you configured,
as Cookpool's `discover()` does. Cache the response for minutes, not forever.

### Authorize

Send the browser to:

```http
GET {base}/oauth/authorize
  ?response_type=code
  &client_id=cookpool
  &redirect_uri=https%3A%2F%2Fcookpool-api-edge-stage.cookpool.workers.dev%2Fv1%2Fauth%2Foauth%2Fspliteco%2Fcallback
  &scope=openid%20email%20profile%20splits.read%20splits.write%20splits.apps
  &state=<random, ≤1024 chars>
  &nonce=<random, ≤256 chars>
  &code_challenge=<base64url(SHA-256(verifier))>
  &code_challenge_method=S256
```

The verifier is 43–128 chars from the RFC 7636 alphabet. Cookpool uses
32 random bytes, base64url-encoded (`randomToken()`/`pkceChallenge()`).

- An unknown `client_id` or an unregistered `redirect_uri` answers **400**
  itself and never redirects.
- Any other problem redirects to `redirect_uri` with `error` and `state`.
  Errors: `unsupported_response_type`, `invalid_request` (no PKCE, or
  `state`/`nonce` too long), `invalid_scope` (no `openid`, or no delegation
  scope left after intersecting with `allowedScopes`) and `server_error`.
- Otherwise the response is a **302** to `{console}/oauth/consent?request=<opaque>`.
  The opaque request is signed and lasts 10 minutes. The person signs in to
  SplitEco if needed (Google, GitHub or Apple), sees the app's name, icon and
  scopes, and taps Allow or Deny.

Scopes granted are the identity scopes asked for, plus the delegation scopes
asked for ∩ `allowedScopes`. A scope the client is not allowed is dropped
silently, not refused, so read `scope` on the token response.

What the console does (scriptable with a session bearer, as the smoke script
does):

```http
GET  {base}/v1/auth/oauth/consent?request=<opaque>        Authorization: Bearer sps_ses_…
→ { data: { client: {id, name, iconUrl}, scopes: [...], redirectOrigin } }

POST {base}/v1/auth/oauth/consent                          Authorization: Bearer sps_ses_…
     { "request": "<opaque>", "decision": "approve" }       (or "deny")
→ { data: { redirectTo: "<redirect_uri>?code=…&state=…" } }
```

Deny sends back `?error=access_denied&state=…`. Contract:
`packages/contracts/src/oidc.ts`.

### Callback → token

Check `state` first. Then, from your **server**:

```http
POST {base}/oauth/token
Authorization: Basic base64(urlencode(client_id) ":" urlencode(client_secret))
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=…&redirect_uri=<the same exact URI>&code_verifier=…
```

The secret can go in the body as `client_id` + `client_secret` instead. A
public client sends `client_id` only. Cookpool uses Basic (`basicAuth()`).

```json
{
  "access_token": "sps_dlg_<id>.<secret>",
  "token_type": "Bearer",
  "expires_in": 7776000,
  "refresh_token": "<signed opaque>",
  "scope": "openid email profile splits.read splits.write splits.apps",
  "id_token": "<JWS>"
}
```

- A code lasts **60 seconds** and works **once**. It is deleted before any
  check, so a wrong verifier still burns it. It is bound to the client, the
  exact `redirect_uri` and the challenge. A failure is
  `400 {"error":"invalid_grant"}`.
- Bad client authentication is `401 invalid_client`.
- Responses carry `cache-control: no-store` and are never idempotency-cached.
- Every sign-in mints a new delegation and revokes the person's earlier live
  delegations for the same app, so there is one live connection per person
  per app (one row in Connected apps). The previous access and refresh tokens
  stop working: keep the newest tokens and drop the old ones.

Keep the tokens server-side and encrypted. Cookpool stores them sealed in its
SplitEco links table (`storeSplitecoTokens`) and never hands them to the
browser.

### Verifying the id token

The id token is a compact JWS. Its header is
`{ "alg": "ES256" | "RS256", "typ": "JWT", "kid": "…" }`. Its claims are
`iss`, `aud` (= `client_id`), `iat`, `exp` (iat + 1 h), `auth_time`, `nonce`
(when sent), `sub`, `email`, `email_verified` (always `true`), `name` and
`picture` (https only, when set).

Check it the way Cookpool's `verifyIdToken()` does:
1. `alg` is ES256 or RS256.
2. Pick the key from `GET {jwks_uri}` by `kid`. If no key matches, refetch the
   JWKS once.
3. Verify the signature with WebCrypto: ECDSA P-256/SHA-256 or
   RSASSA-PKCS1-v1_5/SHA-256.
4. `iss` equals the issuer and `aud` equals your client id.
5. `exp` has not passed (Cookpool allows 60 s skew) and `nonce` equals the one
   you sent.

`sub` is the SplitEco user id (`usr_…`). It is the same id SplitEco's API
uses for that person in `members[].userId`, `payers[].userId` and
`updatedBy`, so key people on it. Cookpool maps `sub` ↔ its own `usr_…`
through its links table.

### Userinfo

```http
GET {base}/oauth/userinfo         Authorization: Bearer sps_dlg_…
→ { sub, email, email_verified, name, picture? }
```

Only a partner app's token reads userinfo. An assistant's token gets
`401 invalid_token`. Cookpool uses it as a fallback when the id token lacks
an email (`fetchUserinfo()`).

---

## 3. Token lifetime and refresh

**Departure from design, known and accepted:** the design called for a 1-hour
access token. As built, the access token **is** the delegation (`sps_dlg_…`),
and a delegation lives **90 days** (`DELEGATION_TTL_DAYS`). `expires_in` is
the delegation's remaining life, about 7,776,000 s. There is no separate
short-lived token.

**Refresh** rotates both tokens:

```http
POST {base}/oauth/token
Authorization: Basic …
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token&refresh_token=…
```

The answer has the same shape as above, minus `id_token`. The new tokens
restart the 90 days, and the **old access token and the old refresh token
stop working at once**. A refresh token is bound to the secret it was issued
with, so only the latest pair works. Save both atomically. Cookpool's
`links.rotate()` compares and swaps on the old sealed access token, so two
refreshes racing cannot leave it holding a dead pair.

`invalid_grant` on refresh, or a 401 from the API, means the grant is gone:
the person pressed Disconnect, it expired, or someone else refreshed first.
Forget the tokens and send the person through sign-in again. Cookpool also
ends that person's Cookpool sessions (`disconnectSpliteco()`).

Cookpool refreshes 5 minutes before `expires_in` runs out
(`REFRESH_LEEWAY_MS`). It falls back to 3600 s if `expires_in` is missing.

---

## 4. Scopes, and exactly what each allows

A partner token is held to an allowlist at api-edge
(`apps/api-edge/src/delegation-scopes.ts`). Every method + whole path
(anchored) not listed is **403 `forbidden`, `details.reason: "scope"`**,
refused before reaching any worker. Paths are under
`/v1/organizations/{org}/splits` unless shown otherwise.

| scope | method | path |
|---|---|---|
| `splits.read` | GET | `/v1/organizations` |
| | GET | `/groups`, `/groups/{id}`, `/groups/{id}/balances` |
| | GET | `/friends`, `/balances`, `/activity`, `/recurring`, `/payment-handles` |
| | GET | `/expenses`, `/expenses/{id}`, `/expenses/{id}/comments`, `/expenses/{id}/history` |
| | GET | `/settlements`, `/settlements/{id}/comments` |
| `splits.write` | POST | `/expenses` |
| | PATCH, DELETE | `/expenses/{id}` (DELETE `?restore=1` restores) |
| | POST | `/expenses/{id}/comments`, `/settlements/{id}/comments` |
| `splits.apps` | POST | `/groups` (create) |
| | PATCH | `/groups/{id}` (name, type, icon, currency, simplify-debts; cannot archive) |
| | POST | `/groups/{id}/members` (add) |
| | DELETE | `/groups/{id}/members/{userId}` (remove; 409 `precondition_failed` while they hold a balance) |
| | POST | `/scan` |
| | POST | `/bills` (save a scanned bill with its photo) |

Never allowed to any delegated token:
- `/v1/auth/…`, so a partner cannot list or revoke delegations;
- settlements (record, delete or restore a payment) and payment-handle writes;
- **group delete/archive** (`DELETE /groups/{id}`);
- friend changes, invites and invite codes, recurring writes, import/export;
- the inbox (notifications, preferences, reminders);
- everything outside splits (organizations, members, billing, config and so on).

Settling up and archiving stay with the person in SplitEco.

`splits.apps` is **partner-only**. Only a client with it in `allowedScopes`
can be granted it, and the assistant (MCP) flow refuses it. Holding it is
also what marks a token as a partner's for expense tagging (§6).

**Which organization.** Every splits path names an org the person belongs
to. SplitEco resolves a group that lives in someone else's org from there.
Cookpool calls `GET /v1/organizations` once per person per request and uses
the first `organizations[].id` for everything (`home()` in
`spliteco-client.ts`).

Responses are SplitEco's envelope: `{ "data": {…}, "meta": { "requestId" } }`
on success and `{ "error": { "code", "message", "details" } }` on failure.

**Leaving a group** in SplitEco cuts the partner off from it at once, because
every call is checked against the person's membership.

### Groups (Cookpool SX-4)

A Cookpool kitchen *is* a SplitEco group. Cookpool keeps only a
`kitchen_spliteco_groups` link and reads members and roles live (admin →
kitchen admin, member → builder). It has no copy of people.

```http
POST {base}/v1/organizations/{org}/splits/groups
Authorization: Bearer sps_dlg_…
{ "name": "Flat 4B kitchen", "type": "home", "defaultCurrency": "INR" }
→ 201 { data: { group: { id, orgId, name, members: [{ userId, displayName, role: "admin", … }], … } } }

POST …/groups/{groupId}/members
{ "displayName": "Asha" }                        ← a placeholder (userId "frn_…")
{ "userId": "usr_…", "displayName": "Asha" }     ← a SplitEco account (its sub)
→ 200 { data: { group } }
```

The creator becomes the group's admin. Placeholders (`frn_…`) have no
account. Cookpool leaves them out of a kitchen's roster because they cannot
act in Cookpool.

---

## 5. Scanning with SplitEco's AI

A partner holds no AI key. It sends the photo to SplitEco:

```http
POST {base}/v1/organizations/{org}/splits/scan
Authorization: Bearer sps_dlg_…
{ "image": "<base64, no data: prefix>", "mediaType": "image/jpeg", "hint": "receipt" }
→ 200 { data: { scan: { kind: "receipt"|"odometer"|"other", confidence, summary,
                        receipt: { merchant, date, currency, items: [{ name, quantity, unitCents, totalCents }],
                                   subtotalCents, taxCents, serviceCents, discountCents, tipCents, totalCents, category },
                        odometer } } }
```

- Media types: `image/jpeg`, `image/png` and `image/webp`. Images are at most
  5 MB decoded, with up to 200 items.
- A scan writes nothing. It is metered and limited against **the person**
  (30 per rolling hour, the same as in the SplitEco app).
- To keep the photo with the bill, call `POST …/bills` with
  `{ scan, image: "data:image/jpeg;base64,…" }` (≤ 1.5 MB). This counts
  against the person's 250 MB receipt storage.

---

## 6. Posting expenses (Cookpool SX-6)

### Only finalized, itemized expenses

While a cook or a grocery run is in progress, Cookpool tracks who used what
**on its own side**. Once the run closes, it posts **one finalized
`itemized` expense** to the kitchen's group, as the person who started the
run:

```http
POST {base}/v1/organizations/{org}/splits/expenses
Authorization: Bearer sps_dlg_…
Idempotency-Key: run_8f2c…:v1
{
  "groupId": "grp_…",
  "description": "Dinner: paneer butter masala",
  "category": "food",
  "currency": "INR",
  "amountCents": 30000,
  "splitMethod": "itemized",
  "payers": [{ "userId": "usr_cook", "paidCents": 30000 }],
  "participants": [
    { "userId": "usr_cook",  "items": [{ "label": "Paneer", "amountCents": 12000 }] },
    { "userId": "usr_asha",  "items": [{ "label": "Paneer", "amountCents": 12000 }, { "label": "Naan", "amountCents": 6000 }] }
  ],
  "expenseDate": "2026-12-02",
  "notes": null,
  "status": "finalized",
  "sourceRef": "run_8f2c…"
}
→ 201 { data: { expense: { id, status: "finalized", source: "cookpool", sourceRef: "run_8f2c…",
                           updatedAt, updatedBy: null, payers, shares, … } } }
```

- The participants' items must add up to `amountCents` exactly, or the
  response is a validation error. Cookpool spreads each person's share over
  the lines by largest remainder so the totals always match.
- `source` is **set by the server** from the token's partner client and is
  never read from the body. A `source` in the body is ignored. It survives
  every later edit, including edits people make in SplitEco.
- `sourceRef` is your own id, up to 200 chars. It is kept only from a
  partner token.

**Why open splits are refused.** A partner token sending
`"status": "open"`, on POST or on a PATCH that reopens, gets **400
`validation_failed`** with `fields.status`. The usual open-split error is a
422; this one is a deliberate 400. People's groups only ever show real,
settled costs, never half-finished drafts. Partners also don't depend on
SplitEco's draft-state format. In-progress tracking belongs in the partner
app. (Owner, 2026-12-02; design §6.)

### Idempotency keys

Any splits write with `Idempotency-Key` runs once per **(person, key)** for
24 hours. A retry gets the first response back, with
`idempotent-replayed: true`. Reusing a key for another method or path is 422.
Keys are `[A-Za-z0-9_.:-]{8,128}`. Cookpool's keys are:
- `{run}:v1` for the post;
- `{run}:v{version}` for each edit;
- `{run}:delete` for the delete.

### Finding your own expenses: `?source=`

```http
GET …/expenses?groupId={groupId}&source=cookpool&limit=200
→ { data: { expenses: [ … only source = "cookpool" … ] } }
```

`?source=` also works with `eventId`, `friendId`, or neither. Before
posting, Cookpool lists its own expenses in the group and adopts one that
already carries the run's `sourceRef`. That one came from an earlier attempt
whose answer was lost, so the run is never posted twice.

### Editing and deleting

```http
PATCH …/expenses/{id}      Idempotency-Key: {run}:v{version}
{ "description", "category", "currency", "amountCents", "splitMethod", "payers", "participants",
  "expenseDate", "notes", "sourceRef" }
DELETE …/expenses/{id}     Idempotency-Key: {run}:delete
```

A partner may change its own `sourceRef` on PATCH. From anyone else it is
ignored. A deleted expense still reads on `GET …/expenses/{id}`, with
`deletedAt` set.

### Detecting edits made in SplitEco

Partner expenses stay **freely editable in SplitEco**, and SplitEco shows
nothing app-specific. Each expense carries `updatedAt` and `updatedBy`, the
user id of the last editor, which is null until its first edit (migration
360). Every write, including a partner's, moves both. Cookpool:
1. stores `updatedAt` and `updatedBy` from the answer to each of its own writes;
2. before any later write, GETs the expense;
3. if `deletedAt` is set, or `updatedAt`/`updatedBy` differ from what it
   stored, treats the expense as **changed in SplitEco**. It marks the run
   "Changed in SplitEco" and never writes to that expense again.

A partner's own edit sets `updatedBy` to the person the token acts for, so
compare against the stored pair. Do not test whether the editor is "the
partner".

---

## 7. Notifications are SplitEco's alone

Creating, editing and deleting an expense trigger SplitEco's usual
notifications to its participants: push, web push and email
(`expense_added`, `expense_updated`, `expense_deleted`), as do nudges and
settle-ups. A partner sends **no** money notifications and receives **no**
webhooks. It reads fresh state through the API whenever it shows a screen.
Cookpool's own notifications are about cooking only (for example
`about_to_finalize`).

---

## 8. Connected apps and Disconnect

SplitEco → Settings → **Connected apps** lists each partner delegation (one
per app) with the app's name, icon and scopes, and a **Disconnect**
button. Under the hood:
- `GET /v1/auth/delegations` returns the delegations, each with
  `kind: "partner"` when its `clientId` is in `OAUTH_PARTNER_CLIENTS`;
- Disconnect calls `DELETE /v1/auth/delegations/{dlg_…}`.

Both routes need a session; a delegated token gets 403
`session_required`. After a revoke, the access token answers 401 and the
refresh token answers `invalid_grant`. Handle that as in §3.

---

## 9. Checklist for a new app

1. Pick a `clientId`. It will appear as `source` on every expense.
2. Make the secret and the hash (§1), and add the entry to
   `OAUTH_PARTNER_CLIENTS` for each environment, with exact redirect URIs and
   `allowedScopes`.
3. Redeploy identity-worker. `OAUTH_ID_TOKEN_KEY` must already be set.
4. In the app's server, implement the following:
   - discovery;
   - authorize with PKCE, `state` and `nonce`;
   - the token exchange;
   - id token verification;
   - encrypted token storage with refresh rotation.
5. Use the first organization from `GET /v1/organizations` as the base for
   splits calls.
6. Post only finalized itemized expenses, with a `sourceRef` and an
   Idempotency-Key. Find your own with `?source=`, and stop writing to an
   expense once its `updatedAt`/`updatedBy` are no longer yours.
7. Run the smoke script against stage.

---

## Smoke test

`scripts/partner-smoke.ts` walks the whole path and prints PASS, FAIL or SKIP
per step. It never prints a token.

```sh
SPLITECO_BASE=https://opensplit-api-edge-stage.cookpool.workers.dev \
CLIENT_ID=cookpool CLIENT_SECRET=… \
REDIRECT_URI=https://cookpool-api-edge-stage.cookpool.workers.dev/v1/auth/oauth/spliteco/callback \
SESSION_TOKEN=sps_ses_… \
SCAN_IMAGE=./receipt.jpg \
pnpm tsx scripts/partner-smoke.ts
```

`SESSION_TOKEN` is a test user's SplitEco session. It approves consent in
place of the browser and archives the test group at the end. `SCAN_IMAGE` is
optional. `KEEP_CONNECTION=1` skips the final Disconnect.

The steps:
1. discovery;
2. authorize, approve consent and exchange the token (the code is refused on
   reuse);
3. verify the id token against the JWKS, then call userinfo;
4. find the home org, create a group and add a placeholder;
5. scan the image;
6. post a finalized itemized expense, and check that a retry is replayed;
7. list with `?source=`, then post an open split and check it is refused with
   400;
8. PATCH the expense (checking `updatedBy`), then DELETE it (checking
   `deletedAt`);
9. archive the group: the app token is refused with 403, then the session
   archives it;
10. refresh, checking that the old pair is dead;
11. Disconnect, checking that the access and refresh tokens are dead.

Typecheck it with `pnpm typecheck:scripts`.
