/**
 * Sign in or sign up with a phone number (epic phone-sign-in, PS-2), and email
 * codes that only sign in existing accounts.
 */
import { createFakeRepository } from "./helpers/fake-repository";
import type { Env } from "../../../apps/identity-worker/src/env";
import {
  createAuthService,
  isPlaceholderEmail,
  publicUser,
  PHONE_EMAIL_DOMAIN,
} from "../../../apps/identity-worker/src/services/auth";
import { memoryPhoneOwners } from "../../../apps/identity-worker/src/phone/numbers";
import { handlePhoneMethods, handlePhoneSms } from "../../../apps/identity-worker/src/handlers/phone";
import { resetFirebaseKeyCache } from "../../../apps/identity-worker/src/phone/firebase";
import { userPublicId } from "../../../apps/identity-worker/src/ids";

const NOW = new Date("2026-01-15T10:00:00.000Z");
const NUMBER = "+919876543210";

function service() {
  const repo = createFakeRepository();
  const auth = createAuthService({ repo, now: () => NOW, allowEmailSignup: false });
  return { repo, auth };
}

describe("signInWithPhone", () => {
  it("asks for a name when the number has no account", async () => {
    const { auth, repo } = service();
    const phones = memoryPhoneOwners();
    const r = await auth.signInWithPhone({ e164: NUMBER, method: "sms" }, phones);
    expect(r).toEqual({ status: "needs_name" });
    expect(repo._users.size).toBe(0);
    expect(phones.byNumber.size).toBe(0);
  });

  it("creates an account with no email, claims the number, and signs in", async () => {
    const { auth, repo } = service();
    const phones = memoryPhoneOwners();
    const r = await auth.signInWithPhone({ e164: NUMBER, name: "  Asha  ", method: "sms" }, phones);
    if (!("status" in r) || r.status !== "created") throw new Error(`expected created, got ${JSON.stringify(r)}`);

    expect(r.token).toBeTruthy();
    expect(r.user.displayName).toBe("Asha");
    expect(r.user.email).toBe(`${r.user.id}@${PHONE_EMAIL_DOMAIN}`);
    expect(phones.byNumber.get(NUMBER)).toBe(r.user.id);
    expect(repo._users.size).toBe(1);
  });

  it("signs in the account that owns the number", async () => {
    const { auth, repo } = service();
    const created = await repo.createUser({
      id: "11111111-1111-4111-8111-111111111111",
      email: "asha@example.com",
      emailLower: "asha@example.com",
      displayName: "Asha",
      createdAt: NOW,
    });
    if (!created.ok) throw new Error("seed");
    const owner = userPublicId(created.value.id);
    const phones = memoryPhoneOwners({ [NUMBER]: owner });

    const r = await auth.signInWithPhone({ e164: NUMBER, name: "Ignored", method: "whatsapp" }, phones);
    expect(r).toMatchObject({ status: "signed_in", user: { id: owner, displayName: "Asha" } });
    expect(repo._users.size).toBe(1);
  });

  it("won't sign in to an account that is gone", async () => {
    const { auth } = service();
    const phones = memoryPhoneOwners({ [NUMBER]: userPublicId("22222222-2222-4222-8222-222222222222") });
    const r = await auth.signInWithPhone({ e164: NUMBER, method: "sms" }, phones);
    expect(r).toMatchObject({ error: "account_unavailable" });
  });
});

describe("email codes sign in existing accounts only (EMAIL_SIGNUP=off)", () => {
  it("still create an account while email sign-up is on, until PS-4", async () => {
    const repo = createFakeRepository();
    const auth = createAuthService({ repo, now: () => NOW });
    expect(await auth.startLogin("new@example.com")).toHaveProperty("challengeId");
    expect(repo._users.size).toBe(1);
  });

  it("answers no_account for an email nobody uses, and creates nothing", async () => {
    const { auth, repo } = service();
    const r = await auth.startLogin("new@example.com");
    expect(r).toMatchObject({ error: "no_account" });
    expect(repo._users.size).toBe(0);
  });

  it("never sends a code to a placeholder email", async () => {
    const { auth, repo } = service();
    const email = `usr_abc@${PHONE_EMAIL_DOMAIN}`;
    await repo.createUser({ id: "33333333-3333-4333-8333-333333333333", email, emailLower: email, displayName: "P", createdAt: NOW });
    expect(await auth.startLogin(email)).toMatchObject({ error: "no_account" });
  });

  it("still sends a code to an existing account", async () => {
    const { auth, repo } = service();
    await repo.createUser({
      id: "44444444-4444-4444-8444-444444444444",
      email: "ben@example.com",
      emailLower: "ben@example.com",
      displayName: "Ben",
      createdAt: NOW,
    });
    expect(await auth.startLogin("Ben@Example.com")).toHaveProperty("challengeId");
  });
});

describe("placeholder emails stay hidden", () => {
  it("reads as no email", () => {
    const email = `usr_abc@${PHONE_EMAIL_DOMAIN}`;
    expect(isPlaceholderEmail(email)).toBe(true);
    expect(isPlaceholderEmail("a@example.com")).toBe(false);
    expect(publicUser({ id: "usr_abc", email })).toEqual({ id: "usr_abc", email: null, hasEmail: false });
    expect(publicUser({ id: "usr_b", email: "b@example.com" })).toEqual({ id: "usr_b", email: "b@example.com", hasEmail: true });
  });
});

describe("phone handlers", () => {
  const PROJECT = "spliteco-test";
  const FB = { FIREBASE_PROJECT_ID: PROJECT, FIREBASE_WEB_API_KEY: "AIza-test", FIREBASE_WEB_APP_ID: "1:2:web:3" };
  const env = (extra: Partial<Env> = {}) => ({ ENVIRONMENT: "test", DEBUG_DELIVERY: "true", ...extra }) as Env;
  let keys: CryptoKeyPair;

  const b64u = (bytes: Uint8Array) => {
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  };
  const text = (s: string) => new TextEncoder().encode(s);

  async function idToken(claims: Record<string, unknown> = {}) {
    const t = Math.floor(Date.now() / 1000);
    const header = b64u(text(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })));
    const payload = b64u(
      text(
        JSON.stringify({
          iss: `https://securetoken.google.com/${PROJECT}`,
          aud: PROJECT,
          sub: "fb-user-1",
          iat: t - 5,
          exp: t + 3600,
          auth_time: t - 5,
          phone_number: NUMBER,
          firebase: { sign_in_provider: "phone" },
          ...claims,
        }),
      ),
    );
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, text(`${header}.${payload}`));
    return `${header}.${payload}.${b64u(new Uint8Array(sig))}`;
  }

  const post = (body: unknown) =>
    new Request("https://identity.internal/v1/auth/phone/sms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    keys = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
  });
  beforeEach(() => resetFirebaseKeyCache());

  const deps = (phones = memoryPhoneOwners()) => {
    const repo = createFakeRepository();
    return {
      repo,
      phones,
      fetchKeys: async () => ({ keys: [{ ...(await crypto.subtle.exportKey("jwk", keys.publicKey)), kid: "k1" }], maxAgeS: 3600 }),
    };
  };

  it("lists SMS only when Firebase is configured", async () => {
    const on = (await handlePhoneMethods(env(FB), "r").json()) as { data: { sms: { projectId: string } | null } };
    expect(on.data.sms?.projectId).toBe(PROJECT);
    const off = (await handlePhoneMethods(env(), "r").json()) as { data: { sms: unknown } };
    expect(off.data.sms).toBeNull();
  });

  it("asks for a name, then signs up with the same token", async () => {
    const d = deps();
    const token = await idToken();
    const first = (await (await handlePhoneSms(post({ idToken: token }), env(FB), "r1", d)).json()) as { data: { status: string } };
    expect(first.data.status).toBe("needs_name");

    const second = await handlePhoneSms(post({ idToken: token, name: "Asha" }), env(FB), "r2", d);
    const body = (await second.json()) as { data: { status: string; token: string; user: { id: string } } };
    expect(body.data.status).toBe("created");
    expect(body.data.token).toBeTruthy();
    expect(d.phones.byNumber.get(NUMBER)).toBe(body.data.user.id);
  });

  it("refuses a token that isn't a Firebase phone sign-in", async () => {
    const d = deps();
    const res = await handlePhoneSms(post({ idToken: await idToken({ aud: "someone-else" }) }), env(FB), "r", d);
    expect(res.status).toBe(401);
  });

  it("is off without Firebase", async () => {
    const res = await handlePhoneSms(post({ idToken: "x".repeat(40) }), env(), "r", deps());
    expect(res.status).toBe(400);
  });
});
