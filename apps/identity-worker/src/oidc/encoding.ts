// base64url helpers and an HMAC-signed JSON envelope for the OIDC provider (HB-2).

export function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlJson(value: unknown): string {
  return b64url(new TextEncoder().encode(JSON.stringify(value)));
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let m = 0;
  for (let i = 0; i < a.length; i++) m |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return m === 0;
}

async function hmac(data: string, secret: string, purpose: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${purpose}.${data}`));
  return b64url(new Uint8Array(sig));
}

/**
 * `<payload>.<sig>`: tamper-proof, not secret. `purpose` is mixed into the MAC
 * so a value signed for one use (a consent request) never verifies as another
 * (a refresh token), even under the same secret.
 */
export async function signJson(value: unknown, secret: string, purpose: string): Promise<string> {
  const payload = b64urlJson(value);
  return `${payload}.${await hmac(payload, secret, purpose)}`;
}

export async function verifyJson(token: string, secret: string, purpose: string): Promise<Record<string, unknown> | null> {
  const dot = token.indexOf(".");
  if (dot < 1 || dot !== token.lastIndexOf(".")) return null;
  const payload = token.slice(0, dot);
  if (!timingSafeEqual(token.slice(dot + 1), await hmac(payload, secret, purpose))) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(fromB64url(payload))) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
