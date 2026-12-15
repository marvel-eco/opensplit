/**
 * Phone verification by Firebase SMS (epic mobile-apps, MB-14). The page asks
 * Firebase Authentication to text a code and confirms it; Firebase then hands
 * the page an ID token whose `phone_number` claim it has proved. The server
 * checks that token against Google's public keys (no service account) and
 * takes the number from it. WhatsApp (MB-11) is the fallback when Firebase
 * isn't configured, or when the SMS fails on the page.
 */
import type { SplitFirebaseWebConfig } from "@saas/contracts/splits";

export interface FirebasePhoneEnv {
  /** The Firebase project. Falls back to `project_id` in FCM_SERVICE_ACCOUNT. */
  FIREBASE_PROJECT_ID?: string;
  /** The project's Web API key and web app id (both public, they ship to the page). */
  FIREBASE_WEB_API_KEY?: string;
  FIREBASE_WEB_APP_ID?: string;
  /** "off" (or "false", "0") turns SMS off even when the keys are set. */
  FIREBASE_SMS?: string;
  FCM_SERVICE_ACCOUNT?: string;
}

function projectId(env: FirebasePhoneEnv): string | null {
  const direct = env.FIREBASE_PROJECT_ID?.trim();
  if (direct) return direct;
  if (!env.FCM_SERVICE_ACCOUNT) return null;
  try {
    const id = (JSON.parse(env.FCM_SERVICE_ACCOUNT) as { project_id?: unknown }).project_id;
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

/** The page's Firebase config, or null when SMS verification is off or unconfigured. */
export function firebaseSmsConfig(env: FirebasePhoneEnv): SplitFirebaseWebConfig | null {
  if (/^(off|false|0|no)$/i.test(env.FIREBASE_SMS?.trim() ?? "")) return null;
  const id = projectId(env);
  const apiKey = env.FIREBASE_WEB_API_KEY?.trim();
  if (!id || !apiKey) return null;
  const appId = env.FIREBASE_WEB_APP_ID?.trim();
  return { projectId: id, apiKey, authDomain: `${id}.firebaseapp.com`, ...(appId ? { appId } : {}) };
}

// ── ID token check ─────────────────────────────────────────────────────────

const KEYS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
/** A token proves a sign-in this recent, so an old token can't be replayed. */
const MAX_AUTH_AGE_S = 15 * 60;
const SKEW_S = 60;

interface Jwk extends JsonWebKey {
  kid?: string;
}

export type KeyFetcher = () => Promise<{ keys: Jwk[]; maxAgeS: number }>;

const fetchGoogleKeys: KeyFetcher = async () => {
  const res = await fetch(KEYS_URL);
  if (!res.ok) throw new Error(`firebase keys: HTTP ${res.status}`);
  const age = /max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "");
  return { keys: ((await res.json()) as { keys: Jwk[] }).keys, maxAgeS: age ? Number(age[1]) : 3600 };
};

let cache: { keys: Jwk[]; until: number; at: number } | null = null;
/** An unknown key id refetches (Google rotates keys), but at most this often. */
const REFETCH_AFTER_MS = 60_000;

async function keyFor(kid: string, fetchKeys: KeyFetcher, now: number): Promise<Jwk | null> {
  const unknown = cache && !cache.keys.some((k) => k.kid === kid) && now - cache.at > REFETCH_AFTER_MS;
  if (!cache || cache.until < now || unknown) {
    const { keys, maxAgeS } = await fetchKeys();
    cache = { keys, until: now + maxAgeS * 1000, at: now };
  }
  return cache.keys.find((k) => k.kid === kid) ?? null;
}

/** Test hook: forget the cached keys. */
export function resetFirebaseKeyCache(): void {
  cache = null;
}

function b64urlBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson<T>(s: string): T | null {
  try {
    return JSON.parse(new TextDecoder().decode(b64urlBytes(s))) as T;
  } catch {
    return null;
  }
}

/**
 * The phone number a Firebase ID token proves, or null when the token isn't
 * a valid, recent phone sign-in for this project. Never throws for a bad
 * token; throws only when Google's keys can't be fetched.
 */
export async function verifiedPhoneFromIdToken(
  token: string,
  project: string,
  opts: { fetchKeys?: KeyFetcher | undefined; now?: number } = {},
): Promise<string | null> {
  const now = opts.now ?? Date.now();
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  const header = b64urlJson<{ alg?: string; kid?: string }>(h);
  const claims = b64urlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    phone_number?: string;
    firebase?: { sign_in_provider?: string };
  }>(p);
  if (!header || !claims || header.alg !== "RS256" || !header.kid) return null;

  const t = Math.floor(now / 1000);
  if (claims.aud !== project || claims.iss !== `https://securetoken.google.com/${project}`) return null;
  if (!claims.sub || typeof claims.exp !== "number" || claims.exp < t - SKEW_S) return null;
  if (typeof claims.iat !== "number" || claims.iat > t + SKEW_S) return null;
  if (typeof claims.auth_time !== "number" || claims.auth_time > t + SKEW_S || t - claims.auth_time > MAX_AUTH_AGE_S) return null;
  if (claims.firebase?.sign_in_provider !== "phone" || typeof claims.phone_number !== "string") return null;

  const jwk = await keyFor(header.kid, opts.fetchKeys ?? fetchGoogleKeys, now);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true } as JsonWebKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`));
  return ok ? claims.phone_number : null;
}
