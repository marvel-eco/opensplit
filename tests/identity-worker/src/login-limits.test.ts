/**
 * Email sign-in codes (MB-18): a wait between sends, a cap per hour, a cap on
 * wrong tries per code, expiry, and only the newest code working.
 */
import { createFakeRepository } from "./helpers/fake-repository";
import {
  createAuthService,
  LOGIN_CODE_MAX_ATTEMPTS,
  LOGIN_MAX_CODES_PER_HOUR,
  LOGIN_RESEND_AFTER_S,
  type StartLoginResult,
} from "../../../apps/identity-worker/src/services/auth";

const START = new Date("2026-01-15T10:00:00.000Z").getTime();

function setup() {
  const repo = createFakeRepository();
  // Email codes only sign in existing accounts (phone-sign-in PS-2).
  for (const [i, email] of ["ana@example.com", "ben@example.com"].entries()) {
    void repo.createUser({ id: `00000000-0000-4000-8000-00000000000${i}`, email, emailLower: email, displayName: email, createdAt: new Date(START) });
  }
  let t = START;
  const auth = createAuthService({ repo, now: () => new Date(t) });
  const advance = (seconds: number) => {
    t += seconds * 1000;
  };
  return { repo, auth, advance };
}

async function send(auth: ReturnType<typeof setup>["auth"], email = "ana@example.com"): Promise<StartLoginResult> {
  const r = await auth.startLogin(email);
  if ("error" in r) throw new Error(`expected a code, got ${r.error}`);
  return r;
}

/** A 6-digit code that is not `code`. */
const wrongCode = (code: string) => (code === "000000" ? "111111" : "000000");

describe("sending sign-in codes", () => {
  it("says when another code can be sent", async () => {
    const { auth } = setup();
    const r = await send(auth);
    expect(r.resendInSeconds).toBe(LOGIN_RESEND_AFTER_S);
  });

  it("makes you wait between codes", async () => {
    const { auth, advance } = setup();
    await send(auth);
    advance(10);

    const again = await auth.startLogin("ana@example.com");
    expect(again).toMatchObject({ error: "rate_limited", retryAfterSeconds: LOGIN_RESEND_AFTER_S - 10 });

    advance(LOGIN_RESEND_AFTER_S - 10);
    await expect(send(auth)).resolves.toBeDefined();
  });

  it("caps codes per hour, until the oldest is an hour old", async () => {
    const { auth, advance } = setup();
    for (let i = 0; i < LOGIN_MAX_CODES_PER_HOUR; i++) {
      await send(auth);
      advance(LOGIN_RESEND_AFTER_S);
    }
    const capped = await auth.startLogin("ana@example.com");
    expect(capped).toMatchObject({ error: "rate_limited" });
    const waited = LOGIN_MAX_CODES_PER_HOUR * LOGIN_RESEND_AFTER_S;
    expect((capped as { retryAfterSeconds: number }).retryAfterSeconds).toBe(3600 - waited);

    advance(3600 - waited + 1);
    await expect(send(auth)).resolves.toBeDefined();
  });

  it("limits each address on its own", async () => {
    const { auth } = setup();
    await send(auth, "ana@example.com");
    await expect(send(auth, "ben@example.com")).resolves.toBeDefined();
  });

  it("records a throttled send in the security log", async () => {
    const { auth, repo } = setup();
    await send(auth);
    await auth.startLogin("ana@example.com");
    expect(repo._securityEvents.some((e) => e.eventType === "login.challenge.throttled")).toBe(true);
  });
});

describe("typing a sign-in code", () => {
  it("signs in with the right code", async () => {
    const { auth } = setup();
    const r = await send(auth);
    const done = await auth.completeLogin(r.challengeId, r.rawCode);
    expect(done).toHaveProperty("token");
  });

  it("counts down wrong tries, then stops the code working", async () => {
    const { auth } = setup();
    const r = await send(auth);
    for (let left = LOGIN_CODE_MAX_ATTEMPTS - 1; left >= 1; left--) {
      const wrong = await auth.completeLogin(r.challengeId, wrongCode(r.rawCode));
      expect(wrong).toMatchObject({ error: "invalid_code", attemptsLeft: left });
    }
    const last = await auth.completeLogin(r.challengeId, wrongCode(r.rawCode));
    expect(last).toMatchObject({ error: "too_many_attempts" });

    // Even the right code no longer works.
    const right = await auth.completeLogin(r.challengeId, r.rawCode);
    expect(right).toMatchObject({ error: "too_many_attempts" });
  });

  it("refuses an expired code", async () => {
    const { auth, advance } = setup();
    const r = await send(auth);
    advance(10 * 60 + 1);
    const done = await auth.completeLogin(r.challengeId, r.rawCode);
    expect(done).toMatchObject({ error: "code_expired" });
  });

  it("only the newest code works", async () => {
    const { auth, advance } = setup();
    const first = await send(auth);
    advance(LOGIN_RESEND_AFTER_S);
    const second = await send(auth);

    expect(await auth.completeLogin(first.challengeId, first.rawCode)).toMatchObject({ error: "code_used" });
    expect(await auth.completeLogin(second.challengeId, second.rawCode)).toHaveProperty("token");
  });

  it("refuses a code that was already used", async () => {
    const { auth } = setup();
    const r = await send(auth);
    await auth.completeLogin(r.challengeId, r.rawCode);
    expect(await auth.completeLogin(r.challengeId, r.rawCode)).toMatchObject({ error: "code_used" });
  });
});
