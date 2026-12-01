/// <reference types="@cloudflare/workers-types" />
// HB-2 (spliteco-hub design §1–§3): SplitEco as an OpenID Connect provider —
// authorize → consent (console) → code → token (PKCE) → userinfo, refresh.

import type { SqlExecutor } from "@saas/db/d1";
import type { Env } from "../../../apps/identity-worker/src/env";
import {
  grantableScopes,
  handleOidcAuthorize,
  handleOidcConsentDecision,
  handleOidcConsentView,
  handleOidcDiscovery,
  handleOidcJwks,
  handleOidcToken,
  handleOidcUserinfo,
  type OidcDeps,
} from "../../../apps/identity-worker/src/handlers/oidc";
import { challengeFor } from "../../../apps/identity-worker/src/oauth/native";
import { hashSha256 } from "../../../apps/identity-worker/src/crypto";
import { T0, created, signIn, world, type World } from "./helpers/delegation-world";

const ISSUER = "https://edge.spliteco.test";
const CONSOLE = "https://app.spliteco.test";
const REDIRECT = "https://cookpool.test/auth/spliteco/callback";
const SECRET = "cookpool-client-secret";
const VERIFIER = "verifier-" + "x".repeat(40);

/** native_auth_codes in memory: the three statements the code store runs. */
function fakeCodesDb(): SqlExecutor & { rows: Map<string, Record<string, string>> } {
  const rows = new Map<string, Record<string, string>>();
  return {
    rows,
    async execute(text: string, params: unknown[] = []) {
      const p = params as string[];
      if (text.startsWith("INSERT INTO native_auth_codes")) {
        rows.set(p[0]!, { challenge: p[1]!, sealed: p[2]!, expires_at: p[3]!, created_at: p[4]! });
        return { rows: [], rowCount: 1 };
      }
      if (text.includes("WHERE expires_at <")) {
        for (const [k, r] of rows) if ((r.expires_at ?? "") < p[0]!) rows.delete(k);
        return { rows: [], rowCount: 0 };
      }
      if (text.includes("WHERE code_hash = $1 RETURNING")) {
        const r = rows.get(p[0]!);
        rows.delete(p[0]!);
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 } as never;
      }
      throw new Error(`unexpected SQL: ${text}`);
    },
    async batch() {
      throw new Error("unused");
    },
    async dispose() {},
  } as unknown as SqlExecutor & { rows: Map<string, Record<string, string>> };
}

let ENV: Env;
let publicKey: CryptoKey;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  publicKey = pair.publicKey;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  ENV = {
    ENVIRONMENT: "test",
    DEBUG_DELIVERY: "true",
    OAUTH_STATE_SECRET: "state-secret-0123456789abcdef",
    OAUTH_REDIRECT_BASE_URL: ISSUER,
    OAUTH_ALLOWED_CONSOLE_ORIGINS: `${CONSOLE},https://other.spliteco.test`,
    OAUTH_ID_TOKEN_KEY: JSON.stringify(jwk),
    OAUTH_PARTNER_CLIENTS: JSON.stringify([
      {
        clientId: "cookpool",
        secretHash: await hashSha256(SECRET),
        name: "Cookpool",
        iconUrl: "https://cookpool.test/icon.png",
        redirectUris: [REDIRECT],
        allowedScopes: ["splits.read"],
      },
      { clientId: "tripeco", secretHash: await hashSha256("trip-secret"), name: "Tripeco", redirectUris: ["https://tripeco.test/cb"], allowedScopes: ["splits.read"] },
      { clientId: "broken" },
    ]),
  };
});

interface Ctx {
  w: World;
  db: ReturnType<typeof fakeCodesDb>;
  deps: OidcDeps;
  session: string;
}

async function setup(): Promise<Ctx> {
  const w = world();
  const db = fakeCodesDb();
  const { token } = await signIn(w);
  return { w, db, deps: { db, repo: w.repo, delegations: w.delegations, now: () => w.clock.now }, session: token };
}

function authorizeUrl(over: Record<string, string | null> = {}): string {
  const p: Record<string, string | null> = {
    response_type: "code",
    client_id: "cookpool",
    redirect_uri: REDIRECT,
    scope: "openid email profile splits.read splits.write",
    state: "st-123",
    nonce: "n-456",
    code_challenge: null,
    code_challenge_method: "S256",
    ...over,
  };
  const u = new URL(`${ISSUER}/oauth/authorize`);
  for (const [k, v] of Object.entries(p)) if (v !== null) u.searchParams.set(k, v);
  return u.toString();
}

async function authorize(c: Ctx, over: Record<string, string | null> = {}): Promise<Response> {
  const challenge = await challengeFor(VERIFIER);
  return handleOidcAuthorize(new Request(authorizeUrl({ code_challenge: challenge, ...over })), ENV, c.w.clock.now);
}

async function consentRequest(c: Ctx): Promise<string> {
  const res = await authorize(c);
  expect(res.status).toBe(302);
  const loc = new URL(res.headers.get("location")!);
  expect(loc.origin + loc.pathname).toBe(`${CONSOLE}/oauth/consent`);
  return loc.searchParams.get("request")!;
}

async function decide(c: Ctx, request: string, decision: string, session: string | null = c.session): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (session) headers.authorization = `Bearer ${session}`;
  return handleOidcConsentDecision(
    new Request("http://identity/v1/auth/oauth/consent", { method: "POST", headers, body: JSON.stringify({ request, decision }) }),
    ENV,
    "req_t",
    c.deps,
  );
}

async function approvedCode(c: Ctx): Promise<string> {
  const res = await decide(c, await consentRequest(c), "approve");
  expect(res.status).toBe(200);
  const to = new URL(((await res.json()) as { data: { redirectTo: string } }).data.redirectTo);
  expect(to.origin + to.pathname).toBe(REDIRECT);
  expect(to.searchParams.get("state")).toBe("st-123");
  return to.searchParams.get("code")!;
}

function token(c: Ctx, form: Record<string, string>, auth: string | null = `Basic ${btoa(`cookpool:${SECRET}`)}`): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (auth) headers.authorization = auth;
  return handleOidcToken(
    new Request(`${ISSUER}/oauth/token`, { method: "POST", headers, body: new URLSearchParams(form).toString() }),
    ENV,
    "req_t",
    c.deps,
  );
}

const redeem = (c: Ctx, code: string, over: Record<string, string> = {}, auth?: string | null) =>
  token(c, { grant_type: "authorization_code", code, redirect_uri: REDIRECT, code_verifier: VERIFIER, ...over }, auth);

function decodeJwt(jwt: string): { header: Record<string, unknown>; claims: Record<string, unknown> } {
  const [h, p] = jwt.split(".");
  const dec = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Record<string, unknown>;
  return { header: dec(h!), claims: dec(p!) };
}

describe("discovery and JWKS", () => {
  it("publishes the endpoints, S256 only and the signing algorithm", async () => {
    const doc = (await (await handleOidcDiscovery(ENV)).json()) as Record<string, unknown>;
    expect(doc).toMatchObject({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      userinfo_endpoint: `${ISSUER}/oauth/userinfo`,
      jwks_uri: `${ISSUER}/oauth/jwks`,
      code_challenge_methods_supported: ["S256"],
      id_token_signing_alg_values_supported: ["ES256"],
    });
  });

  it("publishes only the public half of the key", async () => {
    const { keys } = (await (await handleOidcJwks(ENV)).json()) as { keys: Record<string, string>[] };
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({ kty: "EC", crv: "P-256", alg: "ES256", use: "sig" });
    expect(keys[0]!.d).toBeUndefined();
  });
});

describe("authorize", () => {
  it("refuses an unregistered redirect URI without redirecting to it", async () => {
    const c = await setup();
    for (const redirect_uri of ["https://evil.test/cb", `${REDIRECT}/`, `${REDIRECT}?x=1`]) {
      const res = await authorize(c, { redirect_uri });
      expect(res.status).toBe(400);
      expect(res.headers.get("location")).toBeNull();
      expect(((await res.json()) as { error: string }).error).toBe("invalid_request");
    }
  });

  it("refuses an unknown client without redirecting", async () => {
    const c = await setup();
    const res = await authorize(c, { client_id: "nobody" });
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
  });

  it.each([
    [{ code_challenge_method: "plain" }, "invalid_request"],
    [{ code_challenge: "short" }, "invalid_request"],
    [{ response_type: "token" }, "unsupported_response_type"],
    [{ scope: "email splits.read" }, "invalid_scope"],
    [{ scope: "openid splits.write" }, "invalid_scope"],
  ])("sends %j back to the client as %s", async (over, error) => {
    const c = await setup();
    const res = await authorize(c, over);
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(REDIRECT);
    expect(loc.searchParams.get("error")).toBe(error);
    expect(loc.searchParams.get("state")).toBe("st-123");
  });
});

describe("splits.apps (HB-4)", () => {
  const base = { secretHash: null, name: "X", iconUrl: null, redirectUris: ["https://x.test/cb"] };
  it("is granted only to a partner client whose config allows it", () => {
    const allowed = { ...base, clientId: "cookpool", allowedScopes: ["splits.read", "splits.write", "splits.apps"] };
    const notAllowed = { ...base, clientId: "tripeco", allowedScopes: ["splits.read", "splits.write"] };
    expect(grantableScopes("openid splits.read splits.apps", allowed)).toEqual(["openid", "splits.read", "splits.apps"]);
    expect(grantableScopes("openid splits.read splits.apps", notAllowed)).toEqual(["openid", "splits.read"]);
  });
});

describe("consent", () => {
  it("shows the client and the granted scopes (asked ∩ allowed)", async () => {
    const c = await setup();
    const request = await consentRequest(c);
    const res = await handleOidcConsentView(
      new Request(`http://identity/v1/auth/oauth/consent?request=${encodeURIComponent(request)}`, { headers: { authorization: `Bearer ${c.session}` } }),
      ENV,
      "req_t",
      c.deps,
    );
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: unknown }).data).toEqual({
      client: { id: "cookpool", name: "Cookpool", iconUrl: "https://cookpool.test/icon.png" },
      scopes: ["openid", "profile", "email", "splits.read"],
      redirectOrigin: "https://cookpool.test",
    });
  });

  it("needs a signed-in session", async () => {
    const c = await setup();
    expect((await decide(c, await consentRequest(c), "approve", null)).status).toBe(401);
    expect(c.db.rows.size).toBe(0);
  });

  it("refuses a tampered or expired request", async () => {
    const c = await setup();
    const request = await consentRequest(c);
    expect((await decide(c, request.slice(0, -2) + "xx", "approve")).status).toBe(422);
    c.w.clock.now = new Date(T0.getTime() + 11 * 60 * 1000);
    expect((await decide(c, request, "approve")).status).toBe(422);
  });

  it("deny sends access_denied back with the state", async () => {
    const c = await setup();
    const res = await decide(c, await consentRequest(c), "deny");
    const to = new URL(((await res.json()) as { data: { redirectTo: string } }).data.redirectTo);
    expect(to.searchParams.get("error")).toBe("access_denied");
    expect(to.searchParams.get("state")).toBe("st-123");
    expect(to.searchParams.get("code")).toBeNull();
  });
});

describe("token: authorization_code", () => {
  it("trades code + verifier for a signed id token and a sps_dlg_ access token", async () => {
    const c = await setup();
    const res = await redeem(c, await approvedCode(c));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as Record<string, string | number>;
    expect(body.token_type).toBe("Bearer");
    expect(body.access_token).toMatch(/^sps_dlg_[0-9a-f]{32}\.[0-9a-f]{64}$/);
    expect(body.scope).toBe("splits.read");
    expect(body.expires_in).toBe(90 * 24 * 60 * 60);
    expect(typeof body.refresh_token).toBe("string");

    const [d] = [...c.w.delegations._rows.values()];
    expect(d).toMatchObject({ clientId: "cookpool", clientName: "Cookpool", scopes: ["splits.read"] });

    const idToken = body.id_token as string;
    const { header, claims } = decodeJwt(idToken);
    expect(header).toMatchObject({ alg: "ES256", typ: "JWT" });
    const user = [...(c.w.repo as unknown as { _users: Map<string, { id: string; email: string }> })._users.values()][0];
    expect(claims).toMatchObject({
      iss: ISSUER,
      aud: "cookpool",
      nonce: "n-456",
      email: "anu@opensplit.test",
      email_verified: true,
      sub: expect.stringMatching(/^usr_[0-9a-f]{32}$/),
    });
    if (user) expect(claims.sub).toBe(`usr_${user.id.replace(/-/g, "")}`);
    expect(claims.exp).toBe((claims.iat as number) + 3600);
    const [h, p, s] = idToken.split(".");
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      Buffer.from(s!, "base64url"),
      new TextEncoder().encode(`${h}.${p}`),
    );
    expect(ok).toBe(true);
  });

  it("refuses a reused code", async () => {
    const c = await setup();
    const code = await approvedCode(c);
    expect((await redeem(c, code)).status).toBe(200);
    const again = await redeem(c, code);
    expect(again.status).toBe(400);
    expect(((await again.json()) as { error: string }).error).toBe("invalid_grant");
    expect(c.w.delegations._rows.size).toBe(1);
  });

  it("refuses a bad verifier, and the code is burnt", async () => {
    const c = await setup();
    const code = await approvedCode(c);
    const bad = await redeem(c, code, { code_verifier: "wrong-" + "y".repeat(40) });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe("invalid_grant");
    expect((await redeem(c, code)).status).toBe(400);
    expect(c.w.delegations._rows.size).toBe(0);
  });

  it("refuses a wrong redirect URI", async () => {
    const c = await setup();
    const res = await redeem(c, await approvedCode(c), { redirect_uri: "https://cookpool.test/other" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_grant");
    expect(c.w.delegations._rows.size).toBe(0);
  });

  it("refuses a code after 60 seconds", async () => {
    const c = await setup();
    const code = await approvedCode(c);
    c.w.clock.now = new Date(T0.getTime() + 61 * 1000);
    expect((await redeem(c, code)).status).toBe(400);
  });

  it("refuses a code issued to another client", async () => {
    const c = await setup();
    const code = await approvedCode(c);
    const res = await redeem(c, code, { redirect_uri: "https://tripeco.test/cb" }, `Basic ${btoa("tripeco:trip-secret")}`);
    expect(res.status).toBe(400);
  });

  it("refuses a wrong client secret before touching the code", async () => {
    const c = await setup();
    const code = await approvedCode(c);
    const res = await redeem(c, code, {}, `Basic ${btoa("cookpool:nope")}`);
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_client");
    // client_secret_post works too, and the code was not burnt.
    expect((await redeem(c, code, { client_id: "cookpool", client_secret: SECRET }, null)).status).toBe(200);
  });
});

describe("token: refresh_token, and userinfo", () => {
  async function tokens(c: Ctx): Promise<{ access_token: string; refresh_token: string }> {
    return (await (await redeem(c, await approvedCode(c))).json()) as { access_token: string; refresh_token: string };
  }
  const userinfo = (c: Ctx, bearer: string) =>
    handleOidcUserinfo(new Request(`${ISSUER}/oauth/userinfo`, { headers: { authorization: `Bearer ${bearer}` } }), ENV, c.deps);

  it("rotates through the delegation refresh: the old access and refresh tokens die", async () => {
    const c = await setup();
    const first = await tokens(c);
    const res = await token(c, { grant_type: "refresh_token", refresh_token: first.refresh_token });
    expect(res.status).toBe(200);
    const next = (await res.json()) as { access_token: string; refresh_token: string };
    expect(next.access_token).not.toBe(first.access_token);
    expect((await userinfo(c, next.access_token)).status).toBe(200);
    expect((await userinfo(c, first.access_token)).status).toBe(401);
    expect((await token(c, { grant_type: "refresh_token", refresh_token: first.refresh_token })).status).toBe(400);
  });

  it("stops refreshing once the delegation is revoked", async () => {
    const c = await setup();
    const t = await tokens(c);
    const [d] = [...c.w.delegations._rows.values()];
    await c.w.delegations.revoke(d!.id, d!.userId, c.w.clock.now);
    expect((await token(c, { grant_type: "refresh_token", refresh_token: t.refresh_token })).status).toBe(400);
    expect((await userinfo(c, t.access_token)).status).toBe(401);
  });

  it("a refresh token only works for the client it was issued to", async () => {
    const c = await setup();
    const t = await tokens(c);
    const res = await token(c, { grant_type: "refresh_token", refresh_token: t.refresh_token }, `Basic ${btoa("tripeco:trip-secret")}`);
    expect(res.status).toBe(400);
  });

  it("a second sign-in replaces the first connection; assistant delegations survive", async () => {
    const c = await setup();
    const assistant = await created(c.w, c.session);
    const first = await tokens(c);
    const second = await tokens(c);
    expect((await userinfo(c, first.access_token)).status).toBe(401);
    expect((await token(c, { grant_type: "refresh_token", refresh_token: first.refresh_token })).status).toBe(400);
    expect((await userinfo(c, second.access_token)).status).toBe(200);
    const userId = [...c.w.delegations._rows.values()][0]!.userId;
    const live = await c.w.delegations.listLiveForUser(userId, c.w.clock.now, 50);
    if (!live.ok) throw new Error("list failed");
    expect(live.value.filter((d) => d.clientId === "cookpool")).toHaveLength(1);
    expect(live.value.filter((d) => d.clientId === "cli_abc123")).toHaveLength(1);
  });

  it("userinfo answers the claims for a partner token, not an assistant's", async () => {
    const c = await setup();
    const t = await tokens(c);
    const res = await userinfo(c, t.access_token);
    expect(await res.json()).toMatchObject({ email: "anu@opensplit.test", email_verified: true, sub: expect.stringMatching(/^usr_/) });
    const assistant = await created(c.w, c.session);
    expect((await userinfo(c, assistant.token)).status).toBe(401);
  });
});
