# Implementation status

| # | Milestone | Task(s) | State | PR |
|---|---|---|---|---|
| HB0 | Spec | HB-1 | Merged | #84 |
| HB1 | Sign in with SplitEco | HB-2 provider, HB-3 consent + Connected apps | Merged | #85, #87 |
| HB2 | Groups and AI for apps | HB-4 `splits.apps` | Merged | #86 |
| HB3 | Finalized splits from apps | HB-5 source/sourceRef, migration 360 | Merged | #88 |
| HB4 | Partner guide and stage client | HB-6 | In review; stage run pending | this PR (HB-6) |

## As built

- **HB-2 (#85).** identity-worker serves the following, and api-edge forwards
  them unchanged (`oidc-facade.ts`):
  - discovery, `/oauth/authorize`, `/oauth/token`, `/oauth/userinfo` and
    `/oauth/jwks`;
  - the consent handoff `GET`/`POST /v1/auth/oauth/consent`.

  Partner clients come from the `OAUTH_PARTNER_CLIENTS` secret. Id tokens are
  signed with `OAUTH_ID_TOKEN_KEY` (ES256 or RS256). Codes are single-use,
  last 60 s and live in `native_auth_codes` under an `oidc:` prefix. The
  refresh token is a signed {delegation, client, hash of the current secret}.
- **HB-3 (#87).** The console has the `/oauth/consent` page. Settings has
  Connected apps, where Disconnect revokes the delegation.
- **HB-4 (#86).** `splits.apps` is partner-only, and the assistant flow
  refuses it. It allows the following and nothing more:
  - group create and edit;
  - member add and remove;
  - `POST /scan` and `POST /bills`.

  Group archive, settlements and payment handles stay session-only.
- **HB-5 (#88).** Migration 360 adds `source`, `source_ref` and `updated_by`
  on `split_expenses`. `source` is stamped from the token, and `?source=`
  filters the expense lists. A partner token's open split gets a 400.
- **HB-6 (this PR).** It adds:
  - `docs/partner-apps.md`, the guide, with Cookpool as the worked example;
  - `scripts/partner-smoke.ts`, the end-to-end smoke script (`pnpm tsx`,
    typechecked by `pnpm typecheck:scripts`);
  - `tsx` as a root dev dependency.

## Departures from design.md

- **90-day access tokens, not 1 h.** The access token is the delegation
  itself (`sps_dlg_…`). It lives `DELEGATION_TTL_DAYS` (90), and each refresh
  rotates both tokens and restarts the 90 days. `expires_in` reports the
  remaining life. Design §2 assumed a short-lived token over the delegation.
  One token type was kept instead.
- **Tests live outside the contracts.** The HB task contracts name only
  source paths. Tests went to the repo's `tests/<worker>/` packages (for
  example `tests/identity-worker/src/oidc.test.ts` and
  `tests/projects-worker/src/splits-source.test.ts`), as everywhere else in
  the repo.
- **`kind` and `iconUrl` on delegations.** `Delegation` gained `kind`
  (`"partner" | "assistant"`, set when `clientId` is in
  `OAUTH_PARTNER_CLIENTS`) and the partner's `iconUrl`, so Connected apps can
  tell apps from assistants. The design had no field for this.
- **A partner is marked by holding `splits.apps`.** A resolved delegation
  carries `partnerClientId` (and api-edge forwards `x-actor-partner-client`)
  only when it was granted a partner-only scope. That is what stamps
  `source`. A partner client granted only `splits.read`/`splits.write` posts
  untagged expenses and may create open splits.
- **`updated_by` added in migration 360.** Design §8 named only
  `source`/`source_ref`. `updated_by` was added beside them so a partner can
  detect edits made in SplitEco (`updatedAt` + `updatedBy`). It is null until
  an expense's first edit after the migration.
- **400 for a partner's open split.** Refusing `status: "open"` from a
  partner token (create or reopen) is a 400 `validation_failed` with
  `fields.status`, not the 422 the splits API uses for other validation.

## Not yet verified

- **No real stage run yet.** HB-6's second done-when ("Cookpool's stage
  client is configured and `scripts/partner-smoke.ts` passes against stage")
  is open:
  - `OAUTH_PARTNER_CLIENTS` and `OAUTH_ID_TOKEN_KEY` are not seeded for stage,
    so the Cookpool stage client does not exist yet;
  - Cookpool's stage `SPLITECO_CLIENT_ID`/`SPLITECO_CLIENT_SECRET` must be set
    to match the entry.

  The script typechecks. It has not run against any live SplitEco.
- **The projects-worker stage deploy is blocked.** It needs the R2 bucket
  `opensplit-receipts-stage`, which does not exist, and the deploy has failed
  since RS-3. Until it is created, stage projects-worker predates HB-4/HB-5.
  Scan for partners, `source`/`sourceRef`, `?source=` and the open-split 400
  are therefore not live on stage, whatever identity-worker and api-edge
  serve.
- To close HB4:
  1. create the bucket and redeploy projects-worker;
  2. seed `OAUTH_ID_TOKEN_KEY` and an `OAUTH_PARTNER_CLIENTS` entry for
     `cookpool` with the stage redirect URI;
  3. set Cookpool's stage secrets;
  4. run the smoke script with a test user's session (see the guide's Smoke
     test section).
