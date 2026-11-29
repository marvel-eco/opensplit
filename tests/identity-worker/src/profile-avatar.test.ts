/// <reference types="@cloudflare/workers-types" />
import { createFakeRepository } from "./helpers/fake-repository";
import crypto from "node:crypto";
import type { Env } from "../../../apps/identity-worker/src/env";
import type { ProfileResponse } from "@saas/contracts/auth";

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: crypto.webcrypto });
}
if (typeof globalThis.crypto.randomUUID !== "function") {
  (globalThis.crypto as unknown as { randomUUID: () => string }).randomUUID = () => crypto.randomUUID();
}

import { handleProfile } from "../../../apps/identity-worker/src/handlers/profile";
import { createAuthService } from "../../../apps/identity-worker/src/services/auth";

// Profile pictures (migration 270): GET returns avatarUrl, PATCH sets or
// clears it with validation, and OAuth sign-in seeds the provider picture
// only when the person has none.

interface JsonResp {
  data: { user: ProfileResponse["user"] };
  error: { code: string; details: { fields: Record<string, string[]> } };
}

const env = { PLATFORM_DB: {} as D1Database, ENVIRONMENT: "test" } as Env;
const PIC = "https://lh3.googleusercontent.com/a/pic";
const PNG = "data:image/png;base64,iVBORw0KGgo=";

async function signIn(repo: ReturnType<typeof createFakeRepository>, email = "anu@example.com") {
  const auth = createAuthService({ repo, now: () => new Date(Date.now() - 60_000) });
  const start = await auth.startLogin(email);
  if ("error" in start) throw new Error("startLogin failed");
  const done = await auth.completeLogin(start.challengeId, start.rawCode);
  if ("error" in done) throw new Error("completeLogin failed");
  return done.token;
}

function req(token: string, method: "GET" | "PATCH", body?: unknown) {
  return new Request("https://identity.internal/v1/auth/profile", {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function patch(repo: ReturnType<typeof createFakeRepository>, token: string, avatarUrl: unknown) {
  const res = await handleProfile(req(token, "PATCH", { avatarUrl }), env, "req_av", { repo });
  return { status: res.status, json: (await res.json()) as JsonResp };
}

describe("profile avatarUrl", () => {
  it("GET returns avatarUrl: null for a new person", async () => {
    const repo = createFakeRepository();
    const token = await signIn(repo);
    const res = await handleProfile(req(token, "GET"), env, "req_g", { repo });
    expect(res.status).toBe(200);
    expect(((await res.json()) as JsonResp).data.user.avatarUrl).toBeNull();
  });

  it("PATCH sets an https URL, then GET reads it back, then null removes it", async () => {
    const repo = createFakeRepository();
    const token = await signIn(repo);
    const set = await patch(repo, token, PIC);
    expect(set.status).toBe(200);
    expect(set.json.data.user.avatarUrl).toBe(PIC);

    const got = await handleProfile(req(token, "GET"), env, "req_g2", { repo });
    expect(((await got.json()) as JsonResp).data.user.avatarUrl).toBe(PIC);

    const cleared = await patch(repo, token, null);
    expect(cleared.status).toBe(200);
    expect(cleared.json.data.user.avatarUrl).toBeNull();
  });

  it.each(["jpeg", "png", "webp"])("accepts a small image/%s data URL", async (kind) => {
    const repo = createFakeRepository();
    const token = await signIn(repo);
    const url = `data:image/${kind};base64,AAAA`;
    const r = await patch(repo, token, url);
    expect(r.status).toBe(200);
    expect(r.json.data.user.avatarUrl).toBe(url);
  });

  it.each([
    ["http URL", "http://example.com/a.png"],
    ["https URL over 2048 chars", `https://example.com/${"a".repeat(2048)}`],
    ["gif data URL", "data:image/gif;base64,R0lGOD=="],
    ["svg data URL", "data:image/svg+xml;base64,PHN2Zz4="],
    ["non-base64 data URL", "data:image/png,rawbytes"],
    ["data URL over 300 KB", `data:image/png;base64,${"A".repeat(300 * 1024)}`],
    ["javascript URL", "javascript:alert(1)"],
    ["empty string", ""],
    ["number", 42],
  ])("rejects a %s with 422 validation_failed", async (_label, value) => {
    const repo = createFakeRepository();
    const token = await signIn(repo);
    const r = await patch(repo, token, value);
    expect(r.status).toBe(422);
    expect(r.json.error.code).toBe("validation_failed");
    expect(r.json.error.details.fields.avatarUrl?.[0]).toEqual(expect.any(String));
  });

  it("leaves avatarUrl alone when a PATCH only changes displayName", async () => {
    const repo = createFakeRepository();
    const token = await signIn(repo);
    await patch(repo, token, PNG);
    const res = await handleProfile(req(token, "PATCH", { displayName: "Anu" }), env, "req_d", { repo });
    expect(((await res.json()) as JsonResp).data.user.avatarUrl).toBe(PNG);
  });
});

describe("OAuth sign-in picture", () => {
  const google = (avatarUrl: string | null) => ({
    provider: "google",
    subject: "sub-1",
    email: "anu@example.com",
    emailVerified: true,
    displayName: "Anu",
    avatarUrl,
  });

  it("saves the Google picture for a new person", async () => {
    const repo = createFakeRepository();
    const auth = createAuthService({ repo, now: () => new Date() });
    const r = await auth.loginWithOAuth(google(PIC));
    expect("error" in r).toBe(false);
    expect([...repo._users.values()][0]!.avatarUrl).toBe(PIC);
  });

  it("saves the Google picture for an existing person who has none", async () => {
    const repo = createFakeRepository();
    await signIn(repo);
    const auth = createAuthService({ repo, now: () => new Date() });
    await auth.loginWithOAuth(google(PIC));
    expect([...repo._users.values()][0]!.avatarUrl).toBe(PIC);
  });

  it("never overwrites a picture the person already has", async () => {
    const repo = createFakeRepository();
    const token = await signIn(repo);
    await patch(repo, token, PNG);
    const auth = createAuthService({ repo, now: () => new Date() });
    await auth.loginWithOAuth(google(PIC));
    // and a returning sign-in with a new Google picture doesn't either
    await auth.loginWithOAuth(google("https://lh3.googleusercontent.com/a/new"));
    expect([...repo._users.values()][0]!.avatarUrl).toBe(PNG);
  });

  it("keeps no picture when the provider sends none", async () => {
    const repo = createFakeRepository();
    const auth = createAuthService({ repo, now: () => new Date() });
    await auth.loginWithOAuth(google(null));
    expect([...repo._users.values()][0]!.avatarUrl).toBeNull();
  });
});
