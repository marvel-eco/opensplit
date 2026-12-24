/**
 * Add your email, once, proved by a code (epic phone-sign-in, PS-6).
 */
import { createFakeRepository } from "./helpers/fake-repository";
import type { User } from "@saas/db/identity";
import type { Env } from "../../../apps/identity-worker/src/env";
import {
  createEmailVerification,
  EMAIL_CODE_MAX_ATTEMPTS,
  EMAIL_MAX_CODES_PER_HOUR,
  EMAIL_RESEND_AFTER_S,
  type EmailStartResult,
} from "../../../apps/identity-worker/src/services/email-verify";
import { handleEmailComplete, handleEmailStart } from "../../../apps/identity-worker/src/handlers/email";
import { createAuthService, PHONE_EMAIL_DOMAIN } from "../../../apps/identity-worker/src/services/auth";

const SECRET = "test-secret-for-email-tickets";
const START = new Date("2026-01-15T10:00:00.000Z").getTime();
const ID = "11111111-1111-4111-8111-111111111111";
const PLACEHOLDER = `usr_1@${PHONE_EMAIL_DOMAIN}`;

async function setup() {
  const repo = createFakeRepository();
  let t = START;
  const now = () => new Date(t);
  const created = await repo.createUser({ id: ID, email: PLACEHOLDER, emailLower: PLACEHOLDER, displayName: "Asha", createdAt: now() });
  if (!created.ok) throw new Error("seed");
  await repo.createUser({
    id: "22222222-2222-4222-8222-222222222222",
    email: "taken@example.com",
    emailLower: "taken@example.com",
    displayName: "Ben",
    createdAt: now(),
  });
  const ev = createEmailVerification({ repo, now, secret: SECRET });
  const me = async (): Promise<User> => {
    const u = await repo.getUserById(ID);
    if (!u.ok) throw new Error("me");
    return u.value;
  };
  return { repo, ev, me, advance: (s: number) => (t += s * 1000), now };
}

const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

async function started(ev: Awaited<ReturnType<typeof setup>>["ev"], user: User, email = "asha@example.com"): Promise<EmailStartResult> {
  const r = await ev.start(user, email);
  if ("error" in r) throw new Error(r.error);
  return r;
}

describe("adding an email", () => {
  it("sets the email once the code is right", async () => {
    const { ev, me } = await setup();
    const r = await started(ev, await me());
    const done = await ev.complete(await me(), r.ticket, r.rawCode);
    expect(done).toMatchObject({ user: { email: "asha@example.com", emailLower: "asha@example.com" } });
  });

  it("refuses an email another account has", async () => {
    const { ev, me } = await setup();
    expect(await ev.start(await me(), "Taken@Example.com")).toMatchObject({ error: "email_taken" });
  });

  it("refuses a bad or placeholder address", async () => {
    const { ev, me } = await setup();
    expect(await ev.start(await me(), "nope")).toMatchObject({ error: "invalid_email" });
    expect(await ev.start(await me(), `x@${PHONE_EMAIL_DOMAIN}`)).toMatchObject({ error: "invalid_email" });
  });

  it("makes you wait between codes and caps them per hour", async () => {
    const { ev, me, advance } = await setup();
    await started(ev, await me());
    expect(await ev.start(await me(), "asha@example.com")).toMatchObject({ error: "rate_limited" });
    for (let i = 1; i < EMAIL_MAX_CODES_PER_HOUR; i++) {
      advance(EMAIL_RESEND_AFTER_S);
      await started(ev, await me());
    }
    advance(EMAIL_RESEND_AFTER_S);
    expect(await ev.start(await me(), "asha@example.com")).toMatchObject({ error: "rate_limited", retryAfterSeconds: 3600 });
  });

  it("counts down wrong codes, then stops the code working", async () => {
    const { ev, me } = await setup();
    const r = await started(ev, await me());
    for (let left = EMAIL_CODE_MAX_ATTEMPTS - 1; left >= 1; left--) {
      expect(await ev.complete(await me(), r.ticket, wrong(r.rawCode))).toMatchObject({ error: "invalid_code", attemptsLeft: left });
    }
    expect(await ev.complete(await me(), r.ticket, wrong(r.rawCode))).toMatchObject({ error: "too_many_attempts" });
    expect(await ev.complete(await me(), r.ticket, r.rawCode)).toMatchObject({ error: "too_many_attempts" });
  });

  it("refuses an expired code, a used one, and someone else's ticket", async () => {
    const { ev, me, advance, repo } = await setup();
    const r = await started(ev, await me());
    expect(await ev.complete(await me(), r.ticket, r.rawCode)).toHaveProperty("user");
    expect(await ev.complete(await me(), r.ticket, r.rawCode)).toMatchObject({ error: "code_used" });

    const other = await repo.getUserByEmail("taken@example.com");
    if (!other.ok) throw new Error("other");
    advance(EMAIL_RESEND_AFTER_S);
    expect(await ev.complete(other.value, r.ticket, r.rawCode)).toMatchObject({ error: "invalid_ticket" });
    advance(10 * 60 + 1);
    expect(await ev.complete(await me(), r.ticket, r.rawCode)).toMatchObject({ error: "code_expired" });
  });

  it("gives an account one email: no second one, not even with a code asked for earlier", async () => {
    const { ev, me, advance } = await setup();
    const first = await started(ev, await me());
    advance(EMAIL_RESEND_AFTER_S);
    const second = await started(ev, await me(), "new@example.com");
    expect(await ev.complete(await me(), first.ticket, first.rawCode)).toHaveProperty("user");

    expect(await ev.complete(await me(), second.ticket, second.rawCode)).toMatchObject({ error: "email_linked" });
    advance(EMAIL_RESEND_AFTER_S);
    expect(await ev.start(await me(), "new@example.com")).toMatchObject({ error: "email_linked" });
    expect(await ev.start(await me(), "asha@example.com")).toMatchObject({ error: "unchanged" });
    expect((await me()).email).toBe("asha@example.com");
  });

  it("refuses a ticket that was tampered with", async () => {
    const { ev, me } = await setup();
    const r = await started(ev, await me());
    const [body, sig] = r.ticket.split(".");
    const forged = `${body!.slice(0, -2)}AA.${sig}`;
    expect(await ev.complete(await me(), forged, r.rawCode)).toMatchObject({ error: "invalid_ticket" });
  });
});

describe("email handlers", () => {
  const env = (extra: Partial<Env> = {}) =>
    ({ ENVIRONMENT: "test", DEBUG_DELIVERY: "true", OAUTH_STATE_SECRET: SECRET, ...extra }) as Env;
  const post = (path: string, token: string | null, body: unknown) =>
    new Request(`https://identity.internal${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });

  async function signedIn() {
    const repo = createFakeRepository();
    const auth = createAuthService({ repo, now: () => new Date() });
    const phones = { ownerOf: async () => null, claim: async () => undefined };
    const r = await auth.signInWithPhone({ e164: "+919876543210", name: "Asha", method: "sms" }, phones);
    if (!("token" in r)) throw new Error("sign-in");
    return { repo, token: r.token };
  }

  it("needs a signed-in account", async () => {
    const res = await handleEmailStart(post("/v1/auth/email/start", null, { email: "a@example.com" }), env(), "r", {
      repo: createFakeRepository(),
    });
    expect(res.status).toBe(401);
  });

  it("adds an email end to end, and the profile then has one", async () => {
    const { repo, token } = await signedIn();
    const start = await handleEmailStart(post("/v1/auth/email/start", token, { email: "asha@example.com" }), env(), "r1", { repo });
    const s = (await start.json()) as { data: { ticket: string; delivery: { code: string; emailHint: string } } };
    expect(s.data.delivery.emailHint).toBe("a***@example.com");

    const done = await handleEmailComplete(
      post("/v1/auth/email/complete", token, { ticket: s.data.ticket, code: s.data.delivery.code }),
      env(),
      "r2",
      { repo },
    );
    const d = (await done.json()) as { data: { user: { email: string | null; hasEmail: boolean } } };
    expect(d.data.user).toMatchObject({ email: "asha@example.com", hasEmail: true });

    const again = await handleEmailStart(post("/v1/auth/email/start", token, { email: "new@example.com" }), env(), "r3", { repo });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "email_linked" } });
  });

  it("emails the code (and doesn't return it) outside debug delivery", async () => {
    const { repo, token } = await signedIn();
    const sent: Array<{ templateKey: string; address: string }> = [];
    const res = await handleEmailStart(post("/v1/auth/email/start", token, { email: "Asha@Example.com" }), env({ DEBUG_DELIVERY: "false" }), "r", {
      repo,
      enqueueNotification: (async (_env: unknown, _ctx: unknown, req: { templateKey: string; recipient: { address: string } }) => {
        sent.push({ templateKey: req.templateKey, address: req.recipient.address });
        return { ok: true as const, notificationId: "n1" };
      }) as never,
    });
    const body = (await res.json()) as { data: { delivery: { code?: string; mode: string } } };
    expect(body.data.delivery).toEqual({ mode: "email", emailHint: "A***@Example.com" });
    expect(sent).toEqual([{ templateKey: "auth.verify_email", address: "asha@example.com" }]);
  });
});
