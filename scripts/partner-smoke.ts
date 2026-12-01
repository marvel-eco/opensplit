// HB-6: a partner app's whole path through SplitEco, end to end, as a smoke
// test (docs/partner-apps.md is the guide this exercises).
//
//   pnpm tsx scripts/partner-smoke.ts
//
// Configured by env vars:
//   SPLITECO_BASE   SplitEco's api-edge origin, the OIDC issuer
//                   (stage: https://opensplit-api-edge-stage.cookpool.workers.dev)
//   CLIENT_ID       the partner client id in OAUTH_PARTNER_CLIENTS (e.g. cookpool)
//   CLIENT_SECRET   its secret (the config holds only the SHA-256)
//   REDIRECT_URI    one of the client's registered redirect URIs, exactly
//   SESSION_TOKEN   a test user's SplitEco session bearer (sps_ses_…): it
//                   approves consent in place of the browser, and archives the
//                   test group at the end (a partner token cannot)
//   SCAN_IMAGE      optional: a small .jpg/.png/.webp to scan with SplitEco's AI
//   KEEP_CONNECTION optional: "1" leaves the app connected (skips Disconnect)
//
// Each step prints PASS or FAIL (or SKIP); the exit code is the number of
// failures, capped at 1. Tokens, codes and secrets are never printed. The run
// leaves an archived group named "partner-smoke …" in the test user's
// SplitEco and, unless KEEP_CONNECTION=1, disconnects the app again.

import { readFile } from "node:fs/promises";

// ── config ───────────────────────────────────────────────────────────────────

function need(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) {
    console.error(`Missing ${name}. Needs SPLITECO_BASE, CLIENT_ID, CLIENT_SECRET, REDIRECT_URI and SESSION_TOKEN.`);
    process.exit(2);
  }
  return v;
}

const BASE = need("SPLITECO_BASE").replace(/\/+$/, "");
const CLIENT_ID = need("CLIENT_ID");
const CLIENT_SECRET = need("CLIENT_SECRET");
const REDIRECT_URI = need("REDIRECT_URI");
const SESSION_TOKEN = need("SESSION_TOKEN");
const SCAN_IMAGE = process.env.SCAN_IMAGE?.trim() || null;
const KEEP_CONNECTION = process.env.KEEP_CONNECTION === "1";
const SCOPE = "openid email profile splits.read splits.write splits.apps";

// ── reporting ────────────────────────────────────────────────────────────────

let failures = 0;

class StepFailed extends Error {}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new StepFailed(message);
}

/** Run one step; a failure is reported and the step's value is null. */
async function step<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    const value = await fn();
    console.log(`PASS  ${name}`);
    return value;
  } catch (err) {
    failures += 1;
    const why = err instanceof Error ? err.message : String(err);
    console.log(`FAIL  ${name}: ${why}`);
    return null;
  }
}

function skip(name: string, why: string): void {
  console.log(`SKIP  ${name}: ${why}`);
}

// ── encoding and crypto ─────────────────────────────────────────────────────

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function random(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

async function s256(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

// ── http ─────────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;

interface Answer {
  status: number;
  headers: Headers;
  body: Json;
}

async function call(
  method: string,
  url: string,
  opts: { bearer?: string; json?: unknown; form?: Record<string, string>; basic?: boolean; idempotencyKey?: string } = {},
): Promise<Answer> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  if (opts.basic) headers.authorization = `Basic ${btoa(`${encodeURIComponent(CLIENT_ID)}:${encodeURIComponent(CLIENT_SECRET)}`)}`;
  if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
  let body: string | undefined;
  if (opts.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(opts.form).toString();
  }
  const res = await fetch(url.startsWith("http") ? url : `${BASE}${url}`, {
    method,
    headers,
    redirect: "manual",
    ...(body !== undefined ? { body } : {}),
  });
  let parsed: Json = {};
  try {
    const raw = (await res.json()) as unknown;
    if (raw && typeof raw === "object") parsed = raw as Json;
  } catch {
    parsed = {};
  }
  return { status: res.status, headers: res.headers, body: parsed };
}

/** The `data` of a SplitEco envelope. */
function data(a: Answer): Json {
  const d = a.body.data;
  return d && typeof d === "object" ? (d as Json) : {};
}

/** A short reason from either error shape (OAuth's or SplitEco's envelope), never a token. */
function reason(a: Answer): string {
  const e = a.body.error;
  if (typeof e === "string") return `${a.status} ${e}`;
  if (e && typeof e === "object") {
    const o = e as { code?: unknown; message?: unknown };
    return `${a.status} ${String(o.code ?? "")} ${String(o.message ?? "")}`.trim();
  }
  return `${a.status}`;
}

// ── the run ──────────────────────────────────────────────────────────────────

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  jwks_uri: string;
}

interface Tokens {
  access: string;
  refresh: string;
  idToken: string | null;
  scope: string;
  expiresIn: number;
}

function readTokens(a: Answer): Tokens {
  check(a.status === 200, `token endpoint answered ${reason(a)}`);
  const b = a.body;
  check(typeof b.access_token === "string" && b.access_token.startsWith("sps_dlg_"), "no sps_dlg_ access_token");
  check(typeof b.refresh_token === "string" && b.refresh_token.length > 0, "no refresh_token");
  check(b.token_type === "Bearer", "token_type is not Bearer");
  return {
    access: b.access_token,
    refresh: b.refresh_token,
    idToken: typeof b.id_token === "string" ? b.id_token : null,
    scope: typeof b.scope === "string" ? b.scope : "",
    expiresIn: typeof b.expires_in === "number" ? b.expires_in : 0,
  };
}

async function verifyIdToken(idToken: string, d: Discovery, nonce: string): Promise<Json> {
  const parts = idToken.split(".");
  check(parts.length === 3, "id token is not a compact JWS");
  const header = JSON.parse(new TextDecoder().decode(fromB64url(parts[0]!))) as { alg?: string; kid?: string };
  const claims = JSON.parse(new TextDecoder().decode(fromB64url(parts[1]!))) as Json;
  check(header.alg === "ES256" || header.alg === "RS256", `unexpected alg ${String(header.alg)}`);

  const jwks = await call("GET", d.jwks_uri);
  check(jwks.status === 200, `jwks answered ${reason(jwks)}`);
  const keys = Array.isArray(jwks.body.keys) ? (jwks.body.keys as Array<JsonWebKey & { kid?: string }>) : [];
  const jwk = keys.find((k) => k.kid === header.kid) ?? keys[0];
  check(jwk, "no key in the JWKS");

  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const sig = fromB64url(parts[2]!);
  let valid: boolean;
  if (header.alg === "ES256") {
    const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: jwk.x!, y: jwk.y! }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, signed);
  } else {
    const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n!, e: jwk.e! }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    valid = await crypto.subtle.verify({ name: "RSASSA-PKCS1-v1_5" }, key, sig, signed);
  }
  check(valid, "signature does not verify against the JWKS");
  check(claims.iss === d.issuer, "iss is not the issuer");
  check(claims.aud === CLIENT_ID, "aud is not the client id");
  check(claims.nonce === nonce, "nonce does not match");
  const now = Math.floor(Date.now() / 1000);
  check(typeof claims.exp === "number" && claims.exp > now, "id token is expired");
  check(typeof claims.sub === "string" && claims.sub.length > 0, "no sub");
  return claims;
}

async function main(): Promise<void> {
  console.log(`SplitEco partner smoke — ${BASE}, client ${CLIENT_ID}`);
  const started = new Date();

  // 1. Discovery
  const discovery = await step("discovery", async () => {
    const a = await call("GET", "/.well-known/openid-configuration");
    check(a.status === 200, `answered ${reason(a)}`);
    const d = a.body as unknown as Discovery;
    check(d.issuer === BASE, `issuer is ${String(d.issuer)}, expected ${BASE}`);
    check((a.body.code_challenge_methods_supported as string[] | undefined)?.includes("S256"), "S256 not supported");
    for (const s of ["splits.read", "splits.write", "splits.apps"]) {
      check((a.body.scopes_supported as string[] | undefined)?.includes(s), `${s} not in scopes_supported`);
    }
    return d;
  });
  if (!discovery) return;

  // 2. Authorize → the consent page's opaque request
  const verifier = random();
  const state = random();
  const nonce = random();
  const consentRequest = await step("authorize (302 to consent)", async () => {
    const url = new URL(discovery.authorization_endpoint);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", CLIENT_ID);
    url.searchParams.set("redirect_uri", REDIRECT_URI);
    url.searchParams.set("scope", SCOPE);
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", await s256(verifier));
    url.searchParams.set("code_challenge_method", "S256");
    const a = await call("GET", url.toString());
    check(a.status === 302, `answered ${reason(a)} (an unknown client or redirect_uri is a 400 here)`);
    const location = new URL(a.headers.get("location") ?? "");
    check(!location.searchParams.has("error"), `redirected with error=${location.searchParams.get("error") ?? ""}`);
    const request = location.searchParams.get("request");
    check(request, "no ?request= on the consent redirect");
    return request;
  });
  if (!consentRequest) return;

  // 3. Consent, as the console would: view, then approve
  const code = await step("consent view and approve", async () => {
    const view = await call("GET", `/v1/auth/oauth/consent?request=${encodeURIComponent(consentRequest)}`, { bearer: SESSION_TOKEN });
    check(view.status === 200, `view answered ${reason(view)}`);
    const v = data(view) as { client?: { id?: string }; scopes?: string[] };
    check(v.client?.id === CLIENT_ID, "the consent view names another client");
    check(v.scopes?.includes("splits.apps"), "splits.apps was not granted (is it in the client's allowedScopes?)");
    const decided = await call("POST", "/v1/auth/oauth/consent", { bearer: SESSION_TOKEN, json: { request: consentRequest, decision: "approve" } });
    check(decided.status === 200, `approve answered ${reason(decided)}`);
    const back = new URL(String(data(decided).redirectTo ?? ""));
    check(`${back.origin}${back.pathname}` === REDIRECT_URI.split("?")[0], "redirectTo is not the redirect_uri");
    check(back.searchParams.get("state") === state, "state did not round-trip");
    const c = back.searchParams.get("code");
    check(c, "no code on redirectTo");
    return c;
  });
  if (!code) return;

  // 4. Token
  const tokens = await step("token (authorization_code + PKCE)", async () => {
    const t = readTokens(
      await call("POST", discovery.token_endpoint, {
        basic: true,
        form: { grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI, code_verifier: verifier },
      }),
    );
    check(t.idToken, "no id_token");
    check(t.scope.split(" ").includes("splits.apps"), `scope is "${t.scope}"`);
    // A code works once.
    const again = await call("POST", discovery.token_endpoint, {
      basic: true,
      form: { grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI, code_verifier: verifier },
    });
    check(again.status === 400 && again.body.error === "invalid_grant", `a reused code answered ${reason(again)}`);
    console.log(`      expires_in ${t.expiresIn}s (~${Math.round(t.expiresIn / 86400)} days), scope "${t.scope}"`);
    return t;
  });
  if (!tokens) return;

  // 5. Id token against the JWKS
  const claims = await step("id token verifies against JWKS", () => verifyIdToken(tokens.idToken!, discovery, nonce));
  const sub = typeof claims?.sub === "string" ? claims.sub : null;

  // 6. Userinfo
  await step("userinfo", async () => {
    const a = await call("GET", discovery.userinfo_endpoint, { bearer: tokens.access });
    check(a.status === 200, `answered ${reason(a)}`);
    check(!sub || a.body.sub === sub, "userinfo sub is not the id token's");
    check(typeof a.body.email === "string", "no email");
  });

  let access = tokens.access;

  // 7. The person's home organization (every splits call goes through one they are in)
  const org = await step("home organization", async () => {
    const a = await call("GET", "/v1/organizations", { bearer: access });
    check(a.status === 200, `answered ${reason(a)}`);
    const orgs = data(a).organizations;
    const first = Array.isArray(orgs) ? (orgs[0] as { id?: unknown } | undefined) : undefined;
    check(typeof first?.id === "string", "no organization");
    return first.id as string;
  });
  if (!org) return;
  const splits = `/v1/organizations/${encodeURIComponent(org)}/splits`;

  // 8. Create a group
  const group = await step("create group", async () => {
    const a = await call("POST", `${splits}/groups`, {
      bearer: access,
      json: { name: `partner-smoke ${started.toISOString().slice(0, 16)}`, type: "other", defaultCurrency: "INR" },
    });
    check(a.status === 201 || a.status === 200, `answered ${reason(a)}`);
    const g = data(a).group as { id?: string; createdBy?: string; members?: Array<{ userId: string; role: string }> } | undefined;
    check(typeof g?.id === "string", "no group id");
    const me = g.members?.find((m) => m.role === "admin")?.userId ?? g.createdBy;
    check(typeof me === "string", "the creator is not a member");
    return { id: g.id, me };
  });
  if (!group) return;

  // 9. Add a placeholder member
  const placeholder = await step("add placeholder member", async () => {
    const a = await call("POST", `${splits}/groups/${encodeURIComponent(group.id)}/members`, {
      bearer: access,
      json: { displayName: "Smoke Placeholder" },
    });
    check(a.status === 200 || a.status === 201, `answered ${reason(a)}`);
    const members = (data(a).group as { members?: Array<{ userId: string; displayName: string }> } | undefined)?.members ?? [];
    const p = members.find((m) => m.displayName === "Smoke Placeholder");
    check(p, "the placeholder is not in the group");
    return p.userId;
  });

  // 10. Scan (optional)
  if (SCAN_IMAGE) {
    await step("scan bill with SplitEco's AI", async () => {
      const ext = SCAN_IMAGE.toLowerCase().split(".").pop();
      const mediaType = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
      const image = base64(await readFile(SCAN_IMAGE));
      const a = await call("POST", `${splits}/scan`, { bearer: access, json: { image, mediaType, hint: "receipt" } });
      check(a.status === 200, `answered ${reason(a)}`);
      const scan = data(a).scan as { kind?: string; receipt?: { items?: unknown[] } | null } | undefined;
      check(scan?.kind, "no scan result");
      console.log(`      kind ${scan.kind}, ${scan.receipt?.items?.length ?? 0} items`);
    });
  } else {
    skip("scan bill with SplitEco's AI", "SCAN_IMAGE not set");
  }

  // 11. Post a finalized itemized expense, tagged with a sourceRef
  const sourceRef = `smoke-${started.getTime()}`;
  const other = placeholder ?? group.me;
  const expenseBody = {
    groupId: group.id,
    description: "Partner smoke dinner",
    category: "food",
    currency: "INR",
    amountCents: 30000,
    splitMethod: "itemized",
    payers: [{ userId: group.me, paidCents: 30000 }],
    participants:
      other === group.me
        ? [{ userId: group.me, items: [{ label: "Dal", amountCents: 30000 }] }]
        : [
            { userId: group.me, items: [{ label: "Dal", amountCents: 12000 }] },
            { userId: other, items: [{ label: "Paneer", amountCents: 18000 }] },
          ],
    expenseDate: started.toISOString().slice(0, 10),
    notes: "Posted by scripts/partner-smoke.ts",
    status: "finalized",
    sourceRef,
    source: "not-the-client", // ignored: the server sets source from the token
  };
  const expense = await step("post finalized itemized expense (sourceRef, Idempotency-Key)", async () => {
    const key = `${sourceRef}:v1`;
    const a = await call("POST", `${splits}/expenses`, { bearer: access, json: expenseBody, idempotencyKey: key });
    check(a.status === 201 || a.status === 200, `answered ${reason(a)}`);
    const e = data(a).expense as { id?: string; status?: string; source?: string; sourceRef?: string; updatedAt?: string } | undefined;
    check(typeof e?.id === "string", "no expense id");
    check(e.status === "finalized", `status is ${String(e.status)}`);
    check(e.source === CLIENT_ID, `source is ${String(e.source)}, expected ${CLIENT_ID}`);
    check(e.sourceRef === sourceRef, "sourceRef did not round-trip");
    const replay = await call("POST", `${splits}/expenses`, { bearer: access, json: expenseBody, idempotencyKey: key });
    check(replay.headers.get("idempotent-replayed") === "true", "a retry with the same key was not replayed");
    check((data(replay).expense as { id?: string } | undefined)?.id === e.id, "a retry made a second expense");
    return { id: e.id, updatedAt: e.updatedAt ?? "" };
  });

  // 12. List with ?source=
  if (expense) {
    await step("list ?source= returns only this app's expenses", async () => {
      const a = await call("GET", `${splits}/expenses?groupId=${encodeURIComponent(group.id)}&source=${encodeURIComponent(CLIENT_ID)}&limit=200`, {
        bearer: access,
      });
      check(a.status === 200, `answered ${reason(a)}`);
      const list = (data(a).expenses as Array<{ id: string; source?: string | null; sourceRef?: string | null }> | undefined) ?? [];
      check(list.some((e) => e.id === expense.id && e.sourceRef === sourceRef), "the posted expense is not listed");
      check(list.every((e) => e.source === CLIENT_ID), "the list holds another source's expense");
    });
  }

  // 13. An open split is refused
  await step("open split is refused (400)", async () => {
    const a = await call("POST", `${splits}/expenses`, {
      bearer: access,
      json: { ...expenseBody, status: "open", sourceRef: `${sourceRef}-open` },
    });
    check(a.status === 400, `answered ${reason(a)}`);
  });

  // 14. PATCH, then read back updatedAt / updatedBy (how a partner tells its own write from a person's)
  if (expense) {
    await step("PATCH expense", async () => {
      const a = await call("PATCH", `${splits}/expenses/${encodeURIComponent(expense.id)}`, {
        bearer: access,
        json: { description: "Partner smoke dinner (fixed)", sourceRef },
        idempotencyKey: `${sourceRef}:v2`,
      });
      check(a.status === 200, `answered ${reason(a)}`);
      const e = data(a).expense as { description?: string; source?: string; updatedBy?: string | null; updatedAt?: string } | undefined;
      check(e?.description === "Partner smoke dinner (fixed)", "the edit did not stick");
      check(e.source === CLIENT_ID, "source changed on edit");
      check(e.updatedBy === group.me, "updatedBy is not the token's person");
      const got = await call("GET", `${splits}/expenses/${encodeURIComponent(expense.id)}`, { bearer: access });
      check(got.status === 200, `GET answered ${reason(got)}`);
      const g = data(got).expense as { updatedAt?: string; updatedBy?: string | null } | undefined;
      check(g?.updatedAt === e.updatedAt && g?.updatedBy === e.updatedBy, "GET does not show the PATCH's updatedAt/updatedBy");
    });

    // 15. DELETE
    await step("DELETE expense", async () => {
      const a = await call("DELETE", `${splits}/expenses/${encodeURIComponent(expense.id)}`, {
        bearer: access,
        idempotencyKey: `${sourceRef}:delete`,
      });
      check(a.status === 200, `answered ${reason(a)}`);
      const got = await call("GET", `${splits}/expenses/${encodeURIComponent(expense.id)}`, { bearer: access });
      check(typeof (data(got).expense as { deletedAt?: unknown } | undefined)?.deletedAt === "string", "a deleted expense does not read with deletedAt");
    });
  }

  // 16. Group delete is session-only: the app token is refused, the person archives it
  await step("archive test group (app token refused, session archives)", async () => {
    const path = `${splits}/groups/${encodeURIComponent(group.id)}`;
    const refused = await call("DELETE", path, { bearer: access });
    check(refused.status === 403, `the app token's DELETE answered ${reason(refused)}`);
    const a = await call("DELETE", path, { bearer: SESSION_TOKEN });
    check(a.status === 200, `the session's DELETE answered ${reason(a)}`);
  });

  // 17. Refresh rotates both tokens
  const rotated = await step("refresh rotates access and refresh tokens", async () => {
    const t = readTokens(await call("POST", discovery.token_endpoint, { basic: true, form: { grant_type: "refresh_token", refresh_token: tokens.refresh } }));
    check(t.access !== tokens.access, "the access token did not change");
    const oldAccess = await call("GET", discovery.userinfo_endpoint, { bearer: tokens.access });
    check(oldAccess.status === 401, `the old access token answered ${oldAccess.status}`);
    const newAccess = await call("GET", discovery.userinfo_endpoint, { bearer: t.access });
    check(newAccess.status === 200, `the new access token answered ${reason(newAccess)}`);
    const oldRefresh = await call("POST", discovery.token_endpoint, { basic: true, form: { grant_type: "refresh_token", refresh_token: tokens.refresh } });
    check(oldRefresh.status === 400 && oldRefresh.body.error === "invalid_grant", `the old refresh token answered ${reason(oldRefresh)}`);
    return t;
  });
  if (rotated) access = rotated.access;

  // 18. Disconnect (Settings → Connected apps), then the grant is gone
  if (KEEP_CONNECTION) {
    skip("disconnect", "KEEP_CONNECTION=1");
  } else {
    await step("disconnect ends the grant", async () => {
      const list = await call("GET", "/v1/auth/delegations", { bearer: SESSION_TOKEN });
      check(list.status === 200, `listing answered ${reason(list)}`);
      const mine = ((data(list).delegations as Array<{ id: string; clientId: string; kind?: string; createdAt: string }> | undefined) ?? [])
        .filter((d) => d.clientId === CLIENT_ID && Date.parse(d.createdAt) >= started.getTime() - 60_000)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      check(mine, "this run's connection is not in Connected apps");
      check(mine.kind === "partner", `kind is ${String(mine.kind)}`);
      const gone = await call("DELETE", `/v1/auth/delegations/${encodeURIComponent(mine.id)}`, { bearer: SESSION_TOKEN });
      check(gone.status === 200, `revoke answered ${reason(gone)}`);
      const after = await call("GET", discovery.userinfo_endpoint, { bearer: access });
      check(after.status === 401, `the access token still answers ${after.status}`);
      if (rotated) {
        const r = await call("POST", discovery.token_endpoint, { basic: true, form: { grant_type: "refresh_token", refresh_token: rotated.refresh } });
        check(r.status === 400 && r.body.error === "invalid_grant", `refresh after revoke answered ${reason(r)}`);
      }
    });
  }
}

main()
  .catch((err: unknown) => {
    failures += 1;
    console.log(`FAIL  run: ${err instanceof Error ? err.message : String(err)}`);
  })
  .finally(() => {
    console.log(failures === 0 ? "\nAll steps passed." : `\n${failures} step(s) failed.`);
    process.exitCode = failures === 0 ? 0 : 1;
  });
