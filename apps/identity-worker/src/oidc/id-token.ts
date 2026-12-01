// HB-2 (design §1): the id token, signed with a private JWK held in the
// OAUTH_ID_TOKEN_KEY secret and published (public half only) at /oauth/jwks.
//
// The secret is one private JWK as JSON: an EC P-256 key signs ES256, an RSA
// key signs RS256. `kid` is the JWK's own `kid`, else its RFC 7638 thumbprint.
// Generate one with, e.g.:
//   node -e "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign']).then(k=>crypto.subtle.exportKey('jwk',k.privateKey)).then(j=>console.log(JSON.stringify(j)))"

import { b64url, b64urlJson } from "./encoding.js";

export type IdTokenAlg = "ES256" | "RS256";

export interface SigningKey {
  alg: IdTokenAlg;
  kid: string;
  privateKey: CryptoKey;
  /** The public JWK as published at /oauth/jwks. */
  publicJwk: Record<string, string>;
}

async function thumbprint(members: Record<string, string>): Promise<string> {
  // RFC 7638: the required members, lexicographic order, no whitespace.
  const ordered = Object.keys(members)
    .sort()
    .reduce<Record<string, string>>((o, k) => ((o[k] = members[k]!), o), {});
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(ordered)));
  return b64url(new Uint8Array(digest));
}

/** The signing key from the secret; null when it is unset or not a usable private JWK. */
export async function loadSigningKey(secret: string | undefined): Promise<SigningKey | null> {
  if (!secret) return null;
  let jwk: JsonWebKey & { kid?: string };
  try {
    jwk = JSON.parse(secret) as JsonWebKey & { kid?: string };
  } catch {
    return null;
  }
  if (!jwk || typeof jwk !== "object" || typeof jwk.d !== "string") return null;
  try {
    if (jwk.kty === "EC" && jwk.crv === "P-256" && jwk.x && jwk.y) {
      const privateKey = await crypto.subtle.importKey(
        "jwk",
        { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d },
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["sign"],
      );
      const members = { crv: "P-256", kty: "EC", x: jwk.x, y: jwk.y };
      const kid = jwk.kid ?? (await thumbprint(members));
      return { alg: "ES256", kid, privateKey, publicJwk: { ...members, kid, alg: "ES256", use: "sig" } };
    }
    if (jwk.kty === "RSA" && jwk.n && jwk.e) {
      const { n, e } = jwk;
      const rsa: JsonWebKey = { kty: "RSA", n, e, d: jwk.d };
      for (const k of ["p", "q", "dp", "dq", "qi"] as const) if (typeof jwk[k] === "string") rsa[k] = jwk[k];
      const privateKey = await crypto.subtle.importKey(
        "jwk",
        rsa,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const members = { e, kty: "RSA", n };
      const kid = jwk.kid ?? (await thumbprint(members));
      return { alg: "RS256", kid, privateKey, publicJwk: { ...members, kid, alg: "RS256", use: "sig" } };
    }
  } catch {
    return null;
  }
  return null;
}

/** A compact JWS over `claims`. */
export async function signJwt(key: SigningKey, claims: Record<string, unknown>): Promise<string> {
  const input = `${b64urlJson({ alg: key.alg, typ: "JWT", kid: key.kid })}.${b64urlJson(claims)}`;
  const algorithm = key.alg === "ES256" ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" };
  const sig = await crypto.subtle.sign(algorithm, key.privateKey, new TextEncoder().encode(input));
  return `${input}.${b64url(new Uint8Array(sig))}`;
}
