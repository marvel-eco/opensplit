/**
 * Add your email, proved by a code (epic phone-sign-in, PS-6). Once an account
 * has an email, that is its email: neither step takes another (OL-13).
 *
 * No table: the server hands back a signed ticket (HMAC with OAUTH_STATE_SECRET)
 * holding who asked, the address, a hash of the code and its expiry. Limits
 * come from the security log, as for sign-in codes (MB-18): one code every
 * 30 s and 5 an hour per account, 5 wrong tries per code, 10 minutes, and a
 * ticket works once.
 */
import type { IdentityRepository, User } from "@saas/db/identity";
import { hashSha256 } from "../crypto.js";
import { generateChallengeId, generateCode, generateSecurityEventId } from "../ids.js";
import { isPlaceholderEmail } from "./auth.js";

export const EMAIL_RESEND_AFTER_S = 30;
export const EMAIL_MAX_CODES_PER_HOUR = 5;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
const TTL_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SENT = "email.verify.sent";
const FAILED = "email.verify.failed";
const DONE = "email.verify.completed";

interface Ticket {
  /** Internal user id. */
  u: string;
  e: string;
  /** SHA-256 of the code. */
  h: string;
  x: number;
  /** Id, for the security log. */
  i: string;
}

const b64u = (bytes: Uint8Array) => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64u = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

async function hmac(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`email-verify.${data}`))));
}

async function sign(t: Ticket, secret: string): Promise<string> {
  const body = b64u(new TextEncoder().encode(JSON.stringify(t)));
  return `${body}.${await hmac(body, secret)}`;
}

async function open(ticket: string, secret: string): Promise<Ticket | null> {
  const [body, sig] = ticket.split(".");
  if (!body || !sig) return null;
  const expected = await hmac(body, secret);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) return null;
  try {
    const t = JSON.parse(fromB64u(body)) as Partial<Ticket>;
    if (typeof t.u !== "string" || typeof t.e !== "string" || typeof t.h !== "string" || typeof t.x !== "number" || typeof t.i !== "string") return null;
    return t as Ticket;
  } catch {
    return null;
  }
}

const LINKED = { error: "email_linked" as const, message: "Your account already has an email. It can't be replaced with another." };
const hasEmail = (user: User) => !isPlaceholderEmail(user.email);

export type EmailStartError =
  | { error: "invalid_email" | "email_taken" | "email_linked" | "unchanged" | "internal_error"; message: string }
  | { error: "rate_limited"; message: string; retryAfterSeconds: number };

export interface EmailStartResult {
  ticket: string;
  rawCode: string;
  expiresAt: Date;
  resendInSeconds: number;
}

export type EmailCompleteError = {
  error: "invalid_ticket" | "code_expired" | "code_used" | "too_many_attempts" | "invalid_code" | "email_taken" | "email_linked" | "internal_error";
  message: string;
  attemptsLeft?: number;
};

export function createEmailVerification(deps: { repo: IdentityRepository; now: () => Date; secret: string }) {
  const { repo, now, secret } = deps;
  const event = (eventType: string, outcome: string, userId: string, challengeId: string, metadata: Record<string, unknown> = {}) =>
    repo.recordSecurityEvent({
      id: generateSecurityEventId(),
      eventType,
      outcome,
      userId,
      challengeId,
      occurredAt: now(),
      metadata: { method: "email_code", ...metadata },
    });

  return {
    async start(user: User, emailInput: string): Promise<EmailStartResult | EmailStartError> {
      const email = emailInput.trim();
      if (!EMAIL_RE.test(email) || email.length > 254 || isPlaceholderEmail(email)) {
        return { error: "invalid_email", message: "Enter a valid email address." };
      }
      const lower = email.toLowerCase();
      if (lower === user.emailLower) return { error: "unchanged", message: "That's already your email." };
      if (hasEmail(user)) return LINKED;
      const other = await repo.getUserByEmail(lower);
      if (other.ok && other.value.id !== user.id) {
        return { error: "email_taken", message: "Another SplitEco account already uses this email." };
      }

      const t = now();
      const lastWindow = await repo.countSecurityEvents({ eventType: SENT, userId: user.id, since: new Date(t.getTime() - EMAIL_RESEND_AFTER_S * 1000 + 1) });
      if (lastWindow.ok && lastWindow.value > 0) {
        return { error: "rate_limited", message: "A code was just sent. Please wait before asking for another.", retryAfterSeconds: EMAIL_RESEND_AFTER_S };
      }
      const hour = await repo.countSecurityEvents({ eventType: SENT, userId: user.id, since: new Date(t.getTime() - HOUR_MS + 1) });
      if (hour.ok && hour.value >= EMAIL_MAX_CODES_PER_HOUR) {
        return { error: "rate_limited", message: "Too many codes for now. Please try again later.", retryAfterSeconds: 3600 };
      }

      const code = generateCode();
      const ticket: Ticket = { u: user.id, e: email, h: await hashSha256(code), x: t.getTime() + TTL_MS, i: generateChallengeId() };
      const sent = await event(SENT, "success", user.id, ticket.i);
      if (!sent.ok) return { error: "internal_error", message: "Couldn't send the code. Please try again." };
      return { ticket: await sign(ticket, secret), rawCode: code, expiresAt: new Date(ticket.x), resendInSeconds: EMAIL_RESEND_AFTER_S };
    },

    async complete(user: User, ticketInput: string, code: string): Promise<{ user: User } | EmailCompleteError> {
      const t = await open(ticketInput, secret);
      if (!t || t.u !== user.id) return { error: "invalid_ticket", message: "This code isn't for your account. Please send a new one." };
      const since = new Date(t.x - TTL_MS);
      if (t.x <= now().getTime()) return { error: "code_expired", message: "This code has expired. Please send a new code." };
      const used = await repo.countSecurityEvents({ eventType: DONE, challengeId: t.i, since });
      if (used.ok && used.value > 0) return { error: "code_used", message: "This code was already used." };
      // A code asked for before the account got its email, by another code or from Google.
      if (hasEmail(user)) return LINKED;
      const failed = await repo.countSecurityEvents({ eventType: FAILED, challengeId: t.i, outcome: "wrong_code", since });
      if (!failed.ok) return { error: "internal_error", message: "Couldn't check the code. Please try again." };
      if (failed.value >= EMAIL_CODE_MAX_ATTEMPTS) {
        return { error: "too_many_attempts", message: "Too many wrong codes. Please send a new code." };
      }
      if ((await hashSha256(code.trim())) !== t.h) {
        await event(FAILED, "wrong_code", user.id, t.i);
        const left = EMAIL_CODE_MAX_ATTEMPTS - failed.value - 1;
        if (left <= 0) return { error: "too_many_attempts", message: "Too many wrong codes. Please send a new code." };
        return { error: "invalid_code", message: `That code isn't right. ${left} ${left === 1 ? "try" : "tries"} left.`, attemptsLeft: left };
      }
      const set = await repo.setUserEmail(user.id, t.e, now());
      if (!set.ok) {
        if (set.error.kind === "conflict") return { error: "email_taken", message: "Another SplitEco account already uses this email." };
        return { error: "internal_error", message: "Couldn't save your email. Please try again." };
      }
      await event(DONE, "success", user.id, t.i);
      return { user: set.value };
    },
  };
}
