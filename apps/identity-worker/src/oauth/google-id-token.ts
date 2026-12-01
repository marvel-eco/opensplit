// Verify a Google ID token from Google Identity Services ("Sign in with Google"
// button / One Tap). On phones Google shows its account picker as a bottom
// sheet over our page and hands the page a signed JWT; the page POSTs it here.
//
// Checks: RS256 signature against Google's published keys, `iss`, `aud` equal
// to our client id, and `exp`. The stable subject is `sub`, the same value the
// redirect flow reads from userinfo, so both flows land on the same account.

import type { OAuthIdentity } from "./providers.js";

const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const CLOCK_SKEW_S = 60;

interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}

export type JwksFetcher = () => Promise<Jwk[]>;

let cache: { keys: Jwk[]; until: number } | null = null;

/** Google's signing keys, cached per isolate for the response's max-age. */
export const fetchGoogleJwks: JwksFetcher = async () => {
  if (cache && cache.until > Date.now()) return cache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`google jwks ${res.status}`);
  const body = (await res.json()) as { keys?: Jwk[] };
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 3600);
  cache = { keys: body.keys ?? [], until: Date.now() + Math.min(maxAge, 86400) * 1000 };
  return cache.keys;
};

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function verifyGoogleIdToken(
  credential: string,
  clientId: string,
  nowMs: number,
  getKeys: JwksFetcher = fetchGoogleJwks,
): Promise<OAuthIdentity | null> {
  const parts = credential.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  const header = decodeJson(h);
  const claims = decodeJson(p);
  if (!header || !claims || header.alg !== "RS256" || typeof header.kid !== "string") return null;

  const jwk = (await getKeys()).find((k) => k.kid === header.kid && k.kty === "RSA");
  if (!jwk) return null;
  let ok = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  } catch {
    return null;
  }
  if (!ok) return null;

  const nowS = Math.floor(nowMs / 1000);
  if (typeof claims.iss !== "string" || !ISSUERS.has(claims.iss)) return null;
  if (claims.aud !== clientId) return null;
  if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_S < nowS) return null;
  if (typeof claims.iat === "number" && claims.iat - CLOCK_SKEW_S > nowS) return null;
  if (typeof claims.sub !== "string" || !claims.sub) return null;

  const email = typeof claims.email === "string" && claims.email ? claims.email : null;
  const emailVerified = claims.email_verified === true || claims.email_verified === "true";
  const displayName = typeof claims.name === "string" && claims.name.trim() ? claims.name : null;
  const pic = claims.picture;
  const avatarUrl = typeof pic === "string" && pic.startsWith("https://") && pic.length <= 2048 ? pic : null;
  return { subject: claims.sub, email, emailVerified, displayName, avatarUrl };
}
