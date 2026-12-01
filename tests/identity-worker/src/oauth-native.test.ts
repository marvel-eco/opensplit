import { createFakeRepository } from "./helpers/fake-repository";

// Node ≥ 19 has WebCrypto on globalThis; no polyfill needed.

import type { SqlExecutor } from "@saas/db/d1";
import type { Env } from "../../../apps/identity-worker/src/env";
import { handleOAuthStart } from "../../../apps/identity-worker/src/handlers/oauth-start";
import { handleOAuthCallback } from "../../../apps/identity-worker/src/handlers/oauth-callback";
import { handleNativeExchange } from "../../../apps/identity-worker/src/handlers/native-exchange";
import { challengeFor, NATIVE_CODE_TTL_MS } from "../../../apps/identity-worker/src/oauth/native";
import type { OAuthProvider } from "../../../apps/identity-worker/src/oauth/providers";

// MB-3: native (phone app) sign-in — start → callback → single-use code → exchange.

const ENV: Env = {
  ENVIRONMENT: "local",
  DEBUG_DELIVERY: "true",
  GITHUB_OAUTH_CLIENT_ID: "client-abc",
  GITHUB_OAUTH_CLIENT_SECRET: "secret-xyz",
  OAUTH_STATE_SECRET: "state-secret-0123456789abcdef",
  OAUTH_REDIRECT_BASE_URL: "http://localhost:8787",
  OAUTH_ALLOWED_CONSOLE_ORIGINS: "http://localhost:3000",
};
const RETURN_TO = "http://localhost:3000/auth/callback";
const VERIFIER = "v".repeat(20) + "-verifier-0123456789abcdefghij"; // 50 chars

/** native_auth_codes in memory: just the three statements native.ts runs. */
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

const provider: OAuthProvider = {
  id: "github",
  displayName: "GitHub",
  buildAuthorizeUrl: () => "https://github.example/authorize",
  exchangeCode: async () => "access-token",
  fetchIdentity: async () => ({ subject: "777", email: "n@example.com", emailVerified: true, displayName: "N" }),
};

function startRequest(params: Record<string, string>): Request {
  const url = new URL("http://localhost:8787/v1/auth/oauth/github/start");
  url.searchParams.set("return_to", RETURN_TO);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return new Request(url.toString());
}

async function nativeSignIn(db: SqlExecutor): Promise<{ location: string; code: string | null }> {
  const start = await handleOAuthStart(
    startRequest({ native: "1", challenge: await challengeFor(VERIFIER) }),
    ENV,
    "req_s",
  );
  const nonce = /sp_oauth_state_[0-9a-f]+=([0-9a-f]+)/.exec(start.headers.get("set-cookie")!)![1]!;
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const cb = new URL("http://localhost:8787/v1/auth/oauth/github/callback");
  cb.searchParams.set("code", "abc");
  cb.searchParams.set("state", state);
  const res = await handleOAuthCallback(
    new Request(cb.toString(), { headers: { cookie: `sp_oauth_state=${nonce}` } }),
    ENV,
    "req_cb",
    { repo: createFakeRepository(), provider, nativeDb: db },
  );
  expect(res.status).toBe(302);
  const location = res.headers.get("location")!;
  return { location, code: new URL(location).searchParams.get("code") };
}

function exchange(db: SqlExecutor, body: unknown, now?: Date): Promise<Response> {
  return handleNativeExchange(
    new Request("http://localhost:8787/v1/auth/native/exchange", { method: "POST", body: JSON.stringify(body) }),
    ENV,
    "req_x",
    { db, ...(now ? { now: () => now } : {}) },
  );
}

describe("native sign-in (MB-3)", () => {
  it("refuses a native start without a valid S256 challenge (422)", async () => {
    const res = await handleOAuthStart(startRequest({ native: "1", challenge: "short" }), ENV, "req");
    expect(res.status).toBe(422);
  });

  it("returns to spliteco://auth with a code and never a token", async () => {
    const db = fakeCodesDb();
    const { location, code } = await nativeSignIn(db);
    expect(location.startsWith("spliteco://auth?code=")).toBe(true);
    expect(location).not.toContain("token");
    expect(code).toBeTruthy();
    // The stored row holds no readable token either.
    const [row] = [...db.rows.values()];
    expect(JSON.stringify(row)).not.toContain("token");
  });

  it("trades the code and verifier for a session exactly once", async () => {
    const db = fakeCodesDb();
    const { code } = await nativeSignIn(db);
    const first = await exchange(db, { code, verifier: VERIFIER });
    expect(first.status).toBe(200);
    const body = (await first.json()) as { data: { token: string; token_type: string } };
    expect(body.data.token.length).toBeGreaterThan(10);
    expect(body.data.token_type).toBe("bearer");

    const second = await exchange(db, { code, verifier: VERIFIER });
    expect(second.status).toBe(400);
  });

  it("refuses a wrong verifier and burns the code", async () => {
    const db = fakeCodesDb();
    const { code } = await nativeSignIn(db);
    const wrong = await exchange(db, { code, verifier: "w".repeat(50) });
    expect(wrong.status).toBe(400);
    const retry = await exchange(db, { code, verifier: VERIFIER });
    expect(retry.status).toBe(400);
  });

  it("refuses a code after 60 seconds", async () => {
    const db = fakeCodesDb();
    const { code } = await nativeSignIn(db);
    const later = new Date(Date.now() + NATIVE_CODE_TTL_MS + 1000);
    const res = await exchange(db, { code, verifier: VERIFIER }, later);
    expect(res.status).toBe(400);
  });

  it("sends provider errors back to the app, not the console", async () => {
    const db = fakeCodesDb();
    const start = await handleOAuthStart(
      startRequest({ native: "1", challenge: await challengeFor(VERIFIER) }),
      ENV,
      "req_s",
    );
    const nonce = /sp_oauth_state_[0-9a-f]+=([0-9a-f]+)/.exec(start.headers.get("set-cookie")!)![1]!;
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const cb = new URL("http://localhost:8787/v1/auth/oauth/github/callback");
    cb.searchParams.set("error", "access_denied");
    cb.searchParams.set("state", state);
    const res = await handleOAuthCallback(
      new Request(cb.toString(), { headers: { cookie: `sp_oauth_state=${nonce}` } }),
      ENV,
      "req_cb",
      { repo: createFakeRepository(), provider, nativeDb: db },
    );
    expect(res.headers.get("location")).toBe("spliteco://auth?error=access_denied");
  });
});
