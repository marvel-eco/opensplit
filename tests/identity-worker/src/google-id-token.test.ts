import crypto from "node:crypto";
import { createFakeRepository } from "./helpers/fake-repository";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: crypto.webcrypto });
}
if (typeof globalThis.crypto.randomUUID !== "function") {
  (globalThis.crypto as unknown as { randomUUID: () => string }).randomUUID = () => crypto.randomUUID();
}

import type { Env } from "../../../apps/identity-worker/src/env";
import { verifyGoogleIdToken } from "../../../apps/identity-worker/src/oauth/google-id-token";
import { handleGoogleIdToken } from "../../../apps/identity-worker/src/handlers/google-id-token";
import { listEnabledProviderInfos } from "../../../apps/identity-worker/src/oauth/providers";

const CLIENT_ID = "google-client.apps.googleusercontent.com";
const ENV: Env = {
  ENVIRONMENT: "local",
  GOOGLE_OAUTH_CLIENT_ID: CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET: "g-secret",
  OAUTH_STATE_SECRET: "state-secret-0123456789abcdef",
  OAUTH_REDIRECT_BASE_URL: "http://localhost:8787",
  OAUTH_ALLOWED_CONSOLE_ORIGINS: "http://localhost:3000",
};

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as { n: string; e: string };
const KEYS = async () => [{ kid: "k1", kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256" }];
const NOW = 1_800_000_000_000;

function b64url(x: Buffer | string): string {
  return Buffer.from(x).toString("base64url");
}
function sign(claims: Record<string, unknown>, opts: { kid?: string; key?: crypto.KeyObject } = {}): string {
  const h = b64url(JSON.stringify({ alg: "RS256", kid: opts.kid ?? "k1", typ: "JWT" }));
  const p = b64url(JSON.stringify(claims));
  const s = crypto.sign("RSA-SHA256", Buffer.from(`${h}.${p}`), opts.key ?? privateKey);
  return `${h}.${p}.${b64url(s)}`;
}
const GOOD = {
  iss: "https://accounts.google.com",
  aud: CLIENT_ID,
  sub: "1122",
  email: "a@example.com",
  email_verified: true,
  name: "Asha",
  iat: NOW / 1000 - 10,
  exp: NOW / 1000 + 3600,
};

describe("verifyGoogleIdToken", () => {
  it("accepts a genuine token and reads the identity", async () => {
    const id = await verifyGoogleIdToken(sign(GOOD), CLIENT_ID, NOW, KEYS);
    expect(id).toEqual({ subject: "1122", email: "a@example.com", emailVerified: true, displayName: "Asha", avatarUrl: null });
  });
  it("refuses another app's token (aud)", async () => {
    expect(await verifyGoogleIdToken(sign({ ...GOOD, aud: "other" }), CLIENT_ID, NOW, KEYS)).toBeNull();
  });
  it("refuses a wrong issuer, an expired token and an unknown key", async () => {
    expect(await verifyGoogleIdToken(sign({ ...GOOD, iss: "evil.example" }), CLIENT_ID, NOW, KEYS)).toBeNull();
    expect(await verifyGoogleIdToken(sign({ ...GOOD, exp: NOW / 1000 - 120 }), CLIENT_ID, NOW, KEYS)).toBeNull();
    expect(await verifyGoogleIdToken(sign(GOOD, { kid: "nope" }), CLIENT_ID, NOW, KEYS)).toBeNull();
  });
  it("refuses a token signed by someone else's key", async () => {
    const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    expect(await verifyGoogleIdToken(sign(GOOD, { key: other }), CLIENT_ID, NOW, KEYS)).toBeNull();
  });
  it("refuses a tampered payload", async () => {
    const [h, , s] = sign(GOOD).split(".");
    const forged = `${h}.${b64url(JSON.stringify({ ...GOOD, sub: "victim" }))}.${s}`;
    expect(await verifyGoogleIdToken(forged, CLIENT_ID, NOW, KEYS)).toBeNull();
  });
});

describe("POST /v1/auth/oauth/google/id-token", () => {
  const post = (body: unknown) =>
    new Request("http://localhost:8787/v1/auth/oauth/google/id-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const deps = (repo = createFakeRepository()) => ({ repo, getKeys: KEYS, now: () => new Date(NOW) });

  it("signs the person in and returns a session", async () => {
    const d = deps();
    const res = await handleGoogleIdToken(post({ credential: sign(GOOD) }), ENV, "req_1", d);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { token: string; token_type: string } };
    expect(body.data.token).toBeTruthy();
    expect(body.data.token_type).toBe("bearer");
    expect(d.repo._users.size).toBe(1);
  });
  it("401s a token that doesn't verify, without creating anyone", async () => {
    const d = deps();
    const res = await handleGoogleIdToken(post({ credential: sign({ ...GOOD, aud: "x" }) }), ENV, "req_1", d);
    expect(res.status).toBe(401);
    expect(d.repo._users.size).toBe(0);
  });
  it("refuses an unverified Google email", async () => {
    const res = await handleGoogleIdToken(post({ credential: sign({ ...GOOD, email_verified: false }) }), ENV, "req_1", deps());
    expect(res.status).toBe(400);
  });
  it("422s without a credential", async () => {
    expect((await handleGoogleIdToken(post({}), ENV, "req_1", deps())).status).toBe(422);
  });
  it("the providers list hands the console Google's public client id", () => {
    expect(listEnabledProviderInfos(ENV)).toContainEqual({ id: "google", displayName: "Google", clientId: CLIENT_ID });
  });
});
