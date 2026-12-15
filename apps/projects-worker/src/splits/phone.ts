/**
 * Your phone number on SplitEco (epic mobile-apps, MB-11): added and verified
 * by a Firebase SMS (MB-14) or, when that's off, a code sent over WhatsApp, so friends can find you from their phone's
 * contacts. Per person, not per org. The number is only ever shown to you;
 * contact matching (MB-12) compares SHA-256 hashes of E.164 numbers, and only
 * finds people whose `findable` switch is on.
 */
import type { ActorContext } from "../router.js";
import {
  maskPhone,
  normalizePhone,
  type GetSplitPhoneResponse,
  type SplitContactMatch,
  type SplitPhoneMethod,
  type SplitPhoneNumber,
  type StartSplitPhoneVerificationResponse,
} from "@saas/contracts/splits";
import { errorResponse, successResponse, validationError } from "../http.js";
import { whatsappGateway, type WhatsAppEnv } from "./whatsapp.js";
import { firebaseSmsConfig, verifiedPhoneFromIdToken, type FirebasePhoneEnv, type KeyFetcher } from "./firebase-phone.js";

export type PhoneEnv = WhatsAppEnv & FirebasePhoneEnv;

const CODE_TTL_S = 10 * 60;
const RESEND_AFTER_S = 30;
const MAX_SENDS_PER_HOUR = 5;
/** Codes sent to one number per hour, across accounts (so nobody can flood a stranger). */
const MAX_PER_NUMBER_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

const enc = new TextEncoder();

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The hash contact matching compares: SHA-256 of the E.164 number. */
export function phoneHash(e164: string): Promise<string> {
  return sha256Hex(e164);
}

function codeHash(userId: string, e164: string, code: string): Promise<string> {
  return sha256Hex(`splitphone:${userId}:${e164}:${code}`);
}

function sixDigits(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000;
  return n.toString().padStart(6, "0");
}

function isPerson(actor: ActorContext): boolean {
  return actor.subjectId.startsWith("usr_");
}

async function body<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

interface PhoneRow {
  e164: string;
  findable: number;
  verified_at: string;
}

function mapPhone(r: PhoneRow): SplitPhoneNumber {
  return { e164: r.e164, findable: r.findable === 1, verifiedAt: r.verified_at };
}

export async function getPhone(db: D1Database, env: PhoneEnv, actor: ActorContext, requestId: string): Promise<Response> {
  const row = await db
    .prepare(`SELECT e164, findable, verified_at FROM split_phone_numbers WHERE user_id = ?`)
    .bind(actor.subjectId)
    .first<PhoneRow>();
  const firebase = firebaseSmsConfig(env);
  const methods: SplitPhoneMethod[] = [];
  if (firebase) methods.push("sms");
  if (whatsappGateway(env)) methods.push("whatsapp");
  const out: GetSplitPhoneResponse = { phone: row ? mapPhone(row) : null, available: methods.length > 0, methods, firebase };
  return successResponse(out, requestId);
}

/** Make a proved number yours (moved from any other account) and return it. */
async function claimNumber(db: D1Database, userId: string, e164: string): Promise<SplitPhoneNumber | null> {
  const now = new Date().toISOString();
  const hash = await phoneHash(e164);
  await db.batch([
    // Whoever proves the number now owns it.
    db.prepare(`DELETE FROM split_phone_numbers WHERE e164 = ? AND user_id != ?`).bind(e164, userId),
    db
      .prepare(
        `INSERT INTO split_phone_numbers (user_id, e164, phone_hash, findable, verified_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET e164 = excluded.e164, phone_hash = excluded.phone_hash,
           verified_at = excluded.verified_at, updated_at = excluded.updated_at`,
      )
      .bind(userId, e164, hash, now, now),
    db.prepare(`DELETE FROM split_phone_codes WHERE user_id = ?`).bind(userId),
  ]);
  const row = await db
    .prepare(`SELECT e164, findable, verified_at FROM split_phone_numbers WHERE user_id = ?`)
    .bind(userId)
    .first<PhoneRow>();
  return row ? mapPhone(row) : null;
}

/** MB-14: take the number a Firebase phone sign-in proved. */
export async function verifyPhoneSms(
  request: Request,
  db: D1Database,
  env: PhoneEnv,
  actor: ActorContext,
  requestId: string,
  fetchKeys?: KeyFetcher,
): Promise<Response> {
  if (!isPerson(actor)) return errorResponse("forbidden", "Only a person can do this", 403, requestId);
  const firebase = firebaseSmsConfig(env);
  if (!firebase) return errorResponse("sms_unavailable", "SMS verification isn't switched on for this server", 503, requestId);
  const input = await body<{ idToken?: unknown }>(request);
  const token = typeof input?.idToken === "string" ? input.idToken.trim() : "";
  if (!token || token.length > 4096) return validationError(requestId, { idToken: ["Send the Firebase ID token"] });
  let proved: string | null;
  try {
    proved = await verifiedPhoneFromIdToken(token, firebase.projectId, { fetchKeys });
  } catch (err) {
    console.warn("splits: firebase keys unavailable", err);
    return errorResponse("sms_unavailable", "Couldn't check the SMS sign-in right now. Try again.", 503, requestId);
  }
  const e164 = proved ? normalizePhone(proved) : null;
  if (!e164) return errorResponse("sms_token_invalid", "That SMS sign-in couldn't be checked. Ask for a new code.", 401, requestId);
  return successResponse({ phone: await claimNumber(db, actor.subjectId, e164) }, requestId);
}

/** Send a 6-digit code over WhatsApp to the number being added. */
export async function startPhoneVerification(
  request: Request,
  db: D1Database,
  env: WhatsAppEnv,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  if (!isPerson(actor)) return errorResponse("forbidden", "Only a person can do this", 403, requestId);
  const gateway = whatsappGateway(env);
  if (!gateway) return errorResponse("whatsapp_unavailable", "Phone numbers can't be verified on this server yet", 503, requestId);
  const input = await body<{ phone?: unknown }>(request);
  const e164 = typeof input?.phone === "string" ? normalizePhone(input.phone) : null;
  if (!e164) return validationError(requestId, { phone: ["Enter a mobile number, like 98765 43210 or +44 7700 900123"] });

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const hourAgo = new Date(now - 3600_000).toISOString();
  const pending = await db
    .prepare(`SELECT sent_count, window_start, last_sent_at FROM split_phone_codes WHERE user_id = ?`)
    .bind(actor.subjectId)
    .first<{ sent_count: number; window_start: string; last_sent_at: string }>();
  if (pending) {
    const wait = RESEND_AFTER_S - Math.floor((now - Date.parse(pending.last_sent_at)) / 1000);
    if (wait > 0) {
      return errorResponse("rate_limited", `Wait ${wait}s before asking for another code`, 429, requestId, { retryAfterSeconds: wait });
    }
    if (pending.window_start > hourAgo && pending.sent_count >= MAX_SENDS_PER_HOUR) {
      return errorResponse("rate_limited", "Too many codes in the last hour. Try again later.", 429, requestId);
    }
  }
  const toNumber = await db
    .prepare(`SELECT COUNT(*) AS n FROM split_phone_codes WHERE e164 = ? AND user_id != ? AND last_sent_at > ?`)
    .bind(e164, actor.subjectId, hourAgo)
    .first<{ n: number }>();
  if ((toNumber?.n ?? 0) >= MAX_PER_NUMBER_PER_HOUR) {
    return errorResponse("rate_limited", "Too many codes sent to this number. Try again later.", 429, requestId);
  }

  const code = sixDigits();
  try {
    await gateway.sendText(e164, `Your SplitEco code is ${code}. It expires in 10 minutes. Don't share it with anyone.`);
  } catch (err) {
    console.warn("splits: whatsapp send failed", err);
    return errorResponse("whatsapp_send_failed", "Couldn't send a WhatsApp message to that number. Check it has WhatsApp and try again.", 502, requestId);
  }
  const fresh = !pending || pending.window_start <= hourAgo;
  await db
    .prepare(
      `INSERT INTO split_phone_codes (user_id, e164, code_hash, attempts, sent_count, window_start, last_sent_at, expires_at)
       VALUES (?, ?, ?, 0, 1, ?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET e164 = excluded.e164, code_hash = excluded.code_hash, attempts = 0,
         sent_count = ${fresh ? "1" : "split_phone_codes.sent_count + 1"},
         window_start = ${fresh ? "excluded.window_start" : "split_phone_codes.window_start"},
         last_sent_at = excluded.last_sent_at, expires_at = excluded.expires_at`,
    )
    .bind(actor.subjectId, e164, await codeHash(actor.subjectId, e164, code), nowIso, nowIso, new Date(now + CODE_TTL_S * 1000).toISOString())
    .run();
  const out: StartSplitPhoneVerificationResponse = { sentTo: maskPhone(e164), expiresInSeconds: CODE_TTL_S, resendInSeconds: RESEND_AFTER_S };
  return successResponse(out, requestId, 201);
}

/** Check the typed code; on success the number is yours (moved from any other account). */
export async function verifyPhone(request: Request, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  if (!isPerson(actor)) return errorResponse("forbidden", "Only a person can do this", 403, requestId);
  const input = await body<{ code?: unknown }>(request);
  const code = typeof input?.code === "string" ? input.code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) return validationError(requestId, { code: ["Enter the 6-digit code"] });
  const pending = await db
    .prepare(`SELECT e164, code_hash, attempts, expires_at FROM split_phone_codes WHERE user_id = ?`)
    .bind(actor.subjectId)
    .first<{ e164: string; code_hash: string; attempts: number; expires_at: string }>();
  if (!pending || Date.parse(pending.expires_at) < Date.now()) {
    return errorResponse("code_expired", "That code has expired. Ask for a new one.", 410, requestId);
  }
  if (pending.attempts >= MAX_ATTEMPTS) {
    await db.prepare(`DELETE FROM split_phone_codes WHERE user_id = ?`).bind(actor.subjectId).run();
    return errorResponse("code_expired", "Too many wrong codes. Ask for a new one.", 410, requestId);
  }
  if ((await codeHash(actor.subjectId, pending.e164, code)) !== pending.code_hash) {
    await db.prepare(`UPDATE split_phone_codes SET attempts = attempts + 1 WHERE user_id = ?`).bind(actor.subjectId).run();
    return errorResponse("code_mismatch", "That code isn't right. Check the WhatsApp message and try again.", 422, requestId);
  }
  return successResponse({ phone: await claimNumber(db, actor.subjectId, pending.e164) }, requestId);
}

export async function updatePhone(request: Request, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const input = await body<{ findable?: unknown }>(request);
  if (typeof input?.findable !== "boolean") return validationError(requestId, { findable: ["findable must be true or false"] });
  const res = await db
    .prepare(`UPDATE split_phone_numbers SET findable = ?, updated_at = ? WHERE user_id = ?`)
    .bind(input.findable ? 1 : 0, new Date().toISOString(), actor.subjectId)
    .run();
  if (!res.meta?.changes) return errorResponse("not_found", "Add a phone number first", 404, requestId);
  const row = await db
    .prepare(`SELECT e164, findable, verified_at FROM split_phone_numbers WHERE user_id = ?`)
    .bind(actor.subjectId)
    .first<PhoneRow>();
  return successResponse({ phone: row ? mapPhone(row) : null }, requestId);
}

export async function deletePhone(db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  await db.batch([
    db.prepare(`DELETE FROM split_phone_numbers WHERE user_id = ?`).bind(actor.subjectId),
    db.prepare(`DELETE FROM split_phone_codes WHERE user_id = ?`).bind(actor.subjectId),
  ]);
  return successResponse({ phone: null }, requestId);
}

// ── Contact matching (MB-12) ───────────────────────────────────────────────

const MAX_HASHES = 3000;
const CHUNK = 90; // D1 allows 100 bound parameters a statement

export type ProfileLookup = (ids: Iterable<string>) => Promise<Map<string, { name: string | null; avatarUrl: string | null }>>;

/**
 * Which of your phone's contacts are on SplitEco. The app sends SHA-256
 * hashes of the contacts' E.164 numbers, never the numbers; the answer names
 * only people who verified that number and left "Let friends find me" on,
 * never you, and never their number.
 */
export async function matchContacts(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
  profiles: ProfileLookup,
  colorFor: (seed: string) => string,
): Promise<Response> {
  if (!isPerson(actor)) return errorResponse("forbidden", "Only a person can do this", 403, requestId);
  const input = await body<{ hashes?: unknown }>(request);
  const raw = Array.isArray(input?.hashes) ? input.hashes : null;
  if (!raw || raw.length > MAX_HASHES) {
    return validationError(requestId, { hashes: [`Send up to ${MAX_HASHES} contact hashes`] });
  }
  const hashes = [...new Set(raw.filter((h): h is string => typeof h === "string" && /^[0-9a-f]{64}$/.test(h)))];
  const rows: Array<{ user_id: string; phone_hash: string }> = [];
  for (let i = 0; i < hashes.length; i += CHUNK) {
    const part = hashes.slice(i, i + CHUNK);
    const res = await db
      .prepare(
        `SELECT user_id, phone_hash FROM split_phone_numbers
         WHERE findable = 1 AND user_id != ? AND phone_hash IN (${part.map(() => "?").join(",")})`,
      )
      .bind(actor.subjectId, ...part)
      .all<{ user_id: string; phone_hash: string }>();
    rows.push(...(res.results ?? []));
  }
  const named = new Map<string, { name: string | null; avatarUrl: string | null }>();
  for (let i = 0; i < rows.length; i += CHUNK) {
    for (const [id, p] of await profiles(rows.slice(i, i + CHUNK).map((r) => r.user_id))) named.set(id, p);
  }
  const matches: SplitContactMatch[] = rows.map((r) => {
    const p = named.get(r.user_id);
    return {
      hash: r.phone_hash,
      userId: r.user_id,
      displayName: p?.name ?? null,
      avatarUrl: p?.avatarUrl ?? null,
      avatarColor: colorFor(r.user_id),
    };
  });
  return successResponse({ matches }, requestId);
}
