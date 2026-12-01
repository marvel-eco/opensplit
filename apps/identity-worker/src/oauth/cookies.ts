// Short-lived state cookie for the OAuth double-submit CSRF defense.
//
// The cookie holds the same `nonce` that is embedded in the signed `state`
// token. On callback we require the cookie nonce to equal the state nonce,
// which binds the OAuth completion to the browser that initiated it.
//
// Path is scoped to `/v1/auth/oauth` so the cookie is only sent on OAuth
// routes (never on ordinary API calls). `SameSite=Lax` still allows the cookie
// on the top-level GET navigation back from the provider.

// Each flow gets its OWN cookie, named after its nonce. A single shared cookie
// meant a second start (a double tap, a second tab, the page reopened from a
// WhatsApp link) overwrote the first flow's nonce, so whichever Google tab came
// back first failed with "OAuth state verification failed". Stale per-flow
// cookies expire on their own after the state TTL.

/** Legacy single-cookie name; still accepted so flows begun before deploy finish. */
export const STATE_COOKIE_NAME = "sp_oauth_state";

const NONCE_RE = /^[0-9a-f]{32}$/;

export function stateCookieName(nonce: string): string {
  return `${STATE_COOKIE_NAME}_${nonce}`;
}

export interface CookieOptions {
  secure: boolean;
  maxAgeSeconds: number;
}

function cookie(name: string, value: string, maxAge: number, secure: boolean): string {
  const parts = [`${name}=${value}`, "HttpOnly", "SameSite=Lax", "Path=/v1/auth/oauth", `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function buildStateCookie(nonce: string, opts: CookieOptions): string {
  return cookie(stateCookieName(nonce), nonce, opts.maxAgeSeconds, opts.secure);
}

/** Clears this flow's cookie (or the legacy one when no nonce is known). */
export function clearStateCookie(secure: boolean, nonce?: string): string {
  const name = nonce && NONCE_RE.test(nonce) ? stateCookieName(nonce) : STATE_COOKIE_NAME;
  return cookie(name, "", 0, secure);
}

function parseCookies(request: Request): Map<string, string> {
  const out = new Map<string, string>();
  const header = request.headers.get("cookie");
  if (!header) return out;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    out.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  return out;
}

/** The legacy single cookie's nonce, if present. */
export function readStateCookie(request: Request): string | null {
  return parseCookies(request).get(STATE_COOKIE_NAME) || null;
}

/**
 * Does this browser hold the cookie for the flow whose signed state carries
 * `nonce`? Accepts the per-flow cookie, or the legacy shared one.
 */
export function hasStateCookie(request: Request, nonce: string): boolean {
  const jar = parseCookies(request);
  if (NONCE_RE.test(nonce) && jar.get(stateCookieName(nonce)) === nonce) return true;
  return jar.get(STATE_COOKIE_NAME) === nonce;
}
