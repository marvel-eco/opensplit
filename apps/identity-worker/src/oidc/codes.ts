// HB-2: single-use authorization codes for partner apps.
//
// Stored in `native_auth_codes` (migration 335, the phone app's sign-in codes)
// rather than a new table: the shape is the same — a hash of the code, the
// PKCE challenge, a payload sealed with a key derived from the code, 60 s.
// Partner rows are kept apart from the phone app's by the `oidc:` prefix on
// the stored hash, so neither exchange can ever find the other's row, and the
// sealed payload carries `k: "oidc"` besides.
//
// A code is bound to the client, the exact redirect_uri and the challenge.
// The row is deleted before any check (DELETE … RETURNING), so a code works at
// most once even when the verifier, client or redirect is wrong.

import type { SqlExecutor } from "@saas/db/d1";
import { challengeFor } from "../oauth/native.js";
import { b64url, fromB64url } from "./encoding.js";

export const OIDC_CODE_TTL_MS = 60 * 1000;
const HASH_PREFIX = "oidc:";

export interface CodeGrant {
  /** The user's internal uuid. */
  userId: string;
  clientId: string;
  redirectUri: string;
  /** Every scope granted, openid included. */
  scopes: string[];
  nonce: string | null;
  /** Epoch seconds the person approved. */
  authTime: number;
}

async function storedHash(code: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
  return HASH_PREFIX + b64url(new Uint8Array(d));
}

async function keyFromCode(code: string, usage: KeyUsage): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", fromB64url(code), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: new TextEncoder().encode("spliteco-oidc-code") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

async function seal(code: string, grant: CodeGrant): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ k: "oidc", ...grant }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFromCode(code, "encrypt"), plain));
  return `${b64url(iv)}.${b64url(ct)}`;
}

async function unseal(code: string, sealed: string): Promise<CodeGrant | null> {
  const [iv, ct] = sealed.split(".");
  if (!iv || !ct) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await keyFromCode(code, "decrypt"), fromB64url(ct));
    const g = JSON.parse(new TextDecoder().decode(plain)) as Record<string, unknown>;
    if (g.k !== "oidc" || typeof g.userId !== "string" || typeof g.clientId !== "string" || typeof g.redirectUri !== "string") return null;
    if (!Array.isArray(g.scopes) || typeof g.authTime !== "number") return null;
    return {
      userId: g.userId,
      clientId: g.clientId,
      redirectUri: g.redirectUri,
      scopes: g.scopes.filter((s): s is string => typeof s === "string"),
      nonce: typeof g.nonce === "string" ? g.nonce : null,
      authTime: g.authTime,
    };
  } catch {
    return null;
  }
}

/** Store a fresh code for an approved request; returns the code. */
export async function issueCode(db: SqlExecutor, challenge: string, grant: CodeGrant, now: Date): Promise<string> {
  const code = b64url(crypto.getRandomValues(new Uint8Array(32)));
  await db.execute(
    `INSERT INTO native_auth_codes (code_hash, challenge, sealed, expires_at, created_at) VALUES ($1, $2, $3, $4, $5)`,
    [await storedHash(code), challenge, await seal(code, grant), new Date(now.getTime() + OIDC_CODE_TTL_MS).toISOString(), now.toISOString()],
  );
  await db.execute(`DELETE FROM native_auth_codes WHERE expires_at < $1`, [now.toISOString()]);
  return code;
}

export type RedeemFailure = "invalid_code" | "expired" | "client_mismatch" | "redirect_mismatch" | "verifier_mismatch";

/** Burn the code, then check it was issued to this client, for this redirect, and that the verifier answers its challenge. */
export async function redeemCode(
  db: SqlExecutor,
  input: { code: string; clientId: string; redirectUri: string; verifier: string },
  now: Date,
): Promise<{ ok: true; grant: CodeGrant } | { ok: false; reason: RedeemFailure }> {
  if (input.code.length > 64) return { ok: false, reason: "invalid_code" };
  const found = await db.execute<{ challenge: string; sealed: string; expires_at: string }>(
    `DELETE FROM native_auth_codes WHERE code_hash = $1 RETURNING challenge, sealed, expires_at`,
    [await storedHash(input.code)],
  );
  const row = found.rows[0];
  if (!row) return { ok: false, reason: "invalid_code" };
  if (Date.parse(row.expires_at) <= now.getTime()) return { ok: false, reason: "expired" };
  const grant = await unseal(input.code, row.sealed);
  if (!grant) return { ok: false, reason: "invalid_code" };
  if (grant.clientId !== input.clientId) return { ok: false, reason: "client_mismatch" };
  if (grant.redirectUri !== input.redirectUri) return { ok: false, reason: "redirect_mismatch" };
  if ((await challengeFor(input.verifier)) !== row.challenge) return { ok: false, reason: "verifier_mismatch" };
  return { ok: true, grant };
}
