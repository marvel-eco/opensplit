/**
 * Link Google to your account (epic phone-sign-in, PS-7).
 */
import { createFakeRepository } from "./helpers/fake-repository";
import type { Env } from "../../../apps/identity-worker/src/env";
import { createAuthService } from "../../../apps/identity-worker/src/services/auth";
import {
  handleGoogleLink,
  handleGoogleUnlink,
  handleLinkedIdentities,
} from "../../../apps/identity-worker/src/handlers/google-link";

const CLIENT = "google-client-1.apps.googleusercontent.com";
const ENV = {
  ENVIRONMENT: "local",
  DEBUG_DELIVERY: "true",
  GOOGLE_OAUTH_CLIENT_ID: CLIENT,
  GOOGLE_OAUTH_CLIENT_SECRET: "secret",
} as Env;

let keys: CryptoKeyPair;
const b64u = (bytes: Uint8Array) => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
};
const text = (s: string) => new TextEncoder().encode(s);

async function googleToken(claims: Record<string, unknown> = {}) {
  const t = Math.floor(Date.now() / 1000);
  const header = b64u(text(JSON.stringify({ alg: "RS256", kid: "g1", typ: "JWT" })));
  const payload = b64u(
    text(
      JSON.stringify({
        iss: "https://accounts.google.com",
        aud: CLIENT,
        sub: "google-sub-1",
        iat: t - 5,
        exp: t + 3600,
        email: "asha@gmail.com",
        email_verified: true,
        name: "Asha G",
        ...claims,
      }),
    ),
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, text(`${header}.${payload}`));
  return `${header}.${payload}.${b64u(new Uint8Array(sig))}`;
}

beforeAll(async () => {
  keys = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
});

const getKeys = async () => [{ ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "g1" }] as never;

const req = (method: string, token: string | null, body?: unknown) =>
  new Request("https://identity.internal/v1/auth/oauth/google/link", {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

/** A phone account (no email), signed in. */
async function phoneAccount(repo = createFakeRepository(), e164 = "+919876543210") {
  const auth = createAuthService({ repo, now: () => new Date() });
  const r = await auth.signInWithPhone({ e164, name: "Asha", method: "sms" }, { ownerOf: async () => null, claim: async () => undefined });
  if (!("token" in r)) throw new Error("sign-in");
  return { repo, auth, token: r.token, userId: r.user.id };
}

describe("linking Google", () => {
  it("links Google, and a phone account takes Google's verified email", async () => {
    const { repo, token } = await phoneAccount();
    const res = await handleGoogleLink(req("POST", token, { credential: await googleToken() }), ENV, "r", { repo, getKeys });
    const body = (await res.json()) as { data: { providers: string[]; emailAdded: boolean; user: { email: string | null; hasEmail: boolean } } };
    expect(res.status).toBe(200);
    expect(body.data.providers).toEqual(["google"]);
    expect(body.data).toMatchObject({ emailAdded: true, user: { email: "asha@gmail.com", hasEmail: true } });
  });

  it("then Continue with Google signs in to that same account", async () => {
    const { repo, auth, token, userId } = await phoneAccount();
    await handleGoogleLink(req("POST", token, { credential: await googleToken() }), ENV, "r", { repo, getKeys });
    const again = await auth.loginWithOAuth({ provider: "google", subject: "google-sub-1", email: "asha@gmail.com", emailVerified: true, displayName: "Asha G" });
    expect(again).toMatchObject({ user: { id: userId } });
  });

  it("doesn't take an email another account has", async () => {
    const repo = createFakeRepository();
    await repo.createUser({ id: "33333333-3333-4333-8333-333333333333", email: "asha@gmail.com", emailLower: "asha@gmail.com", displayName: "Other", createdAt: new Date() });
    const { token } = await phoneAccount(repo);
    const res = await handleGoogleLink(req("POST", token, { credential: await googleToken() }), ENV, "r", { repo, getKeys });
    const body = (await res.json()) as { data: { emailAdded: boolean; user: { hasEmail: boolean } } };
    expect(body.data).toMatchObject({ emailAdded: false, user: { hasEmail: false } });
  });

  it("refuses a Google account that already signs in to someone else", async () => {
    const repo = createFakeRepository();
    const first = await phoneAccount(repo, "+919800000001");
    await handleGoogleLink(req("POST", first.token, { credential: await googleToken() }), ENV, "r", { repo, getKeys });
    const second = await phoneAccount(repo, "+919800000002");
    const res = await handleGoogleLink(req("POST", second.token, { credential: await googleToken() }), ENV, "r", { repo, getKeys });
    expect(res.status).toBe(409);
  });

  it("links one Google account: the same one again is fine, another is refused", async () => {
    const { repo, token } = await phoneAccount();
    const link = async (claims = {}) => handleGoogleLink(req("POST", token, { credential: await googleToken(claims) }), ENV, "r", { repo, getKeys });
    expect((await link()).status).toBe(200);
    expect((await link()).status).toBe(200);
    const other = await link({ sub: "google-sub-2", email: "asha.work@gmail.com" });
    expect(other.status).toBe(409);
    expect(await other.json()).toMatchObject({ error: { code: "google_linked" } });
    expect([...repo._authIdentities.values()].map((i) => i.subject)).toEqual(["google-sub-1"]);
  });

  it("refuses a token for another app, and needs a signed-in account", async () => {
    const { repo, token } = await phoneAccount();
    const wrongAud = await handleGoogleLink(req("POST", token, { credential: await googleToken({ aud: "someone-else" }) }), ENV, "r", { repo, getKeys });
    expect(wrongAud.status).toBe(401);
    const anon = await handleGoogleLink(req("POST", null, { credential: await googleToken() }), ENV, "r", { repo, getKeys });
    expect(anon.status).toBe(401);
  });

  it("lists and unlinks", async () => {
    const { repo, token } = await phoneAccount();
    await handleGoogleLink(req("POST", token, { credential: await googleToken() }), ENV, "r", { repo, getKeys });
    const list = (await (await handleLinkedIdentities(req("GET", token), ENV, "r", { repo })).json()) as { data: { providers: string[] } };
    expect(list.data.providers).toEqual(["google"]);
    const after = (await (await handleGoogleUnlink(req("DELETE", token), ENV, "r", { repo })).json()) as { data: { providers: string[] } };
    expect(after.data.providers).toEqual([]);
  });
});
