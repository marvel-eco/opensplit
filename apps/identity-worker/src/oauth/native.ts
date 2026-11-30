/**
 * Handing an OAuth sign-in back to the SplitEco phone app (epic mobile-apps,
 * MB-3, design §3).
 *
 * Google refuses sign-in inside an app's web view, so the app runs the normal
 * OAuth start/callback in the system browser sheet. A browser callback can put
 * the session token in its HTTPS return URL's fragment; an app callback cannot,
 * because it arrives on `spliteco://`, which any app on the phone may claim.
 * So the callback hands back a single-use CODE, and the app trades it for the
 * session with a PKCE verifier only it holds:
 *
 *   app   — verifier (random), challenge = base64url(sha256(verifier))
 *   start — `?native=1&challenge=…` rides in the signed state
 *   callback — signs in as usual, then stores {hash(code), challenge,
 *              token sealed with a key derived from code}, 60 s, and
 *              redirects to `spliteco://auth?code=…`
 *   exchange — POST {code, verifier}: the row is deleted first (single use),
 *              then the verifier is checked and the token unsealed
 *
 * The table never holds a readable token, and a stolen code is useless
 * without the verifier.
 */

import type { SqlExecutor } from "@saas/db/d1";

export const NATIVE_CODE_TTL_MS = 60 * 1000;
export const DEFAULT_NATIVE_REDIRECT = "spliteco://auth";

/** base64url of a SHA-256 digest: 43 characters, no padding. */
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
/** RFC 7636: 43–128 unreserved characters. */
const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;

export function isValidChallenge(c: string | null): c is string {
  return typeof c === "string" && CHALLENGE_RE.test(c);
}

export function isValidVerifier(v: unknown): v is string {
  return typeof v === "string" && VERIFIER_RE.test(v);
}

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** The PKCE S256 challenge for a verifier. */
export async function challengeFor(verifier: string): Promise<string> {
  return b64url(await sha256(verifier));
}

async function keyFromCode(code: string, usage: KeyUsage): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", fromB64url(code), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode("spliteco-native-auth") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

export interface NativeSession {
  token: string;
  expiresAt: string;
}

async function seal(code: string, session: NativeSession): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFromCode(code, "encrypt");
  const plain = new TextEncoder().encode(JSON.stringify(session));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  return `${b64url(iv)}.${b64url(ct)}`;
}

async function unseal(code: string, sealed: string): Promise<NativeSession | null> {
  const [ivPart, ctPart] = sealed.split(".");
  if (!ivPart || !ctPart) return null;
  try {
    const key = await keyFromCode(code, "decrypt");
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(ivPart) }, key, fromB64url(ctPart));
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as Partial<NativeSession>;
    return typeof parsed.token === "string" && typeof parsed.expiresAt === "string"
      ? { token: parsed.token, expiresAt: parsed.expiresAt }
      : null;
  } catch {
    return null;
  }
}

/** Store a fresh single-use code for a finished sign-in; returns the code. */
export async function issueNativeCode(
  db: SqlExecutor,
  challenge: string,
  session: NativeSession,
  now: Date,
): Promise<string> {
  const code = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const codeHash = b64url(await sha256(code));
  await db.execute(
    `INSERT INTO native_auth_codes (code_hash, challenge, sealed, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)`,
    [codeHash, challenge, await seal(code, session), new Date(now.getTime() + NATIVE_CODE_TTL_MS).toISOString(), now.toISOString()],
  );
  // Opportunistic sweep: codes are rare, so this stays cheap.
  await db.execute(`DELETE FROM native_auth_codes WHERE expires_at < $1`, [now.toISOString()]);
  return code;
}

export type ExchangeResult =
  | { ok: true; session: NativeSession }
  | { ok: false; reason: "invalid_code" | "expired" | "verifier_mismatch" };

/**
 * Trade a code and its verifier for the session. The row is deleted before any
 * check, so a code works at most once even when the verifier is wrong: a
 * guessed verifier burns the code rather than leaving it to be tried again.
 */
export async function exchangeNativeCode(
  db: SqlExecutor,
  code: string,
  verifier: string,
  now: Date,
): Promise<ExchangeResult> {
  const codeHash = b64url(await sha256(code));
  const found = await db.execute<{ challenge: string; sealed: string; expires_at: string }>(
    `DELETE FROM native_auth_codes WHERE code_hash = $1 RETURNING challenge, sealed, expires_at`,
    [codeHash],
  );
  const row = found.rows[0];
  if (!row) return { ok: false, reason: "invalid_code" };
  if (Date.parse(row.expires_at) <= now.getTime()) return { ok: false, reason: "expired" };
  if ((await challengeFor(verifier)) !== row.challenge) return { ok: false, reason: "verifier_mismatch" };
  const session = await unseal(code, row.sealed);
  return session ? { ok: true, session } : { ok: false, reason: "invalid_code" };
}

/** Where a native sign-in returns: `spliteco://auth?code=…` or `?error=…`. */
export function nativeRedirect(base: string | undefined, params: Record<string, string>): string {
  const url = new URL(base?.trim() || DEFAULT_NATIVE_REDIRECT);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}
