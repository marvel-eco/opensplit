/**
 * Web Push (RFC 8030) with VAPID (RFC 8292) and aes128gcm payload encryption
 * (RFC 8291), on WebCrypto only. The VAPID key pair is one secret,
 * VAPID_PRIVATE_KEY: a P-256 JWK ({kty, crv, x, y, d}); its public half is
 * what browsers subscribe with.
 */

export interface PushSubscriptionRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
}

type Bytes = Uint8Array;
// WebCrypto typings differ between the Workers runtime and Node (tests); the calls are standard.
const subtle = crypto.subtle as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const enc = new TextEncoder();

function b64u(bytes: ArrayBuffer | Bytes): string {
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of a) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64u(s: string): Bytes {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

interface VapidJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  d: string;
}

export function parseVapidKey(secret: string | undefined): VapidJwk | null {
  if (!secret) return null;
  try {
    const k = JSON.parse(secret) as VapidJwk;
    return k.kty === "EC" && k.crv === "P-256" && k.x && k.y && k.d ? k : null;
  } catch {
    return null;
  }
}

/** The application server key browsers subscribe with: 0x04 ‖ x ‖ y, base64url. */
export function vapidPublicKey(jwk: VapidJwk): string {
  return b64u(concat(new Uint8Array([4]), unb64u(jwk.x), unb64u(jwk.y)));
}

async function vapidAuth(jwk: VapidJwk, endpoint: string, subject: string): Promise<string> {
  const key = await subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, d: jwk.d, ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const header = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(
    enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })),
  );
  const sig = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${header}.${claims}`));
  return `vapid t=${header}.${claims}.${b64u(sig)}, k=${vapidPublicKey(jwk)}`;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** RFC 8291 aes128gcm body for one subscription. */
export async function encryptPayload(p256dh: string, authSecret: string, plaintext: Bytes): Promise<Bytes> {
  const uaPublic = unb64u(p256dh);
  const auth = unb64u(authSecret);
  const local = (await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]));
  const asPublic = new Uint8Array((await subtle.exportKey("raw", local.publicKey)) as ArrayBuffer);
  const uaKey = await subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256));

  const ikm = await hkdf(auth, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);

  const aes = await subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(
    await subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(plaintext, new Uint8Array([2]))),
  );
  const rs = new Uint8Array([0, 0, 0x10, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

/**
 * Send one payload to each subscription. Returns the ids the push service
 * says are gone (404/410), for the caller to delete.
 */
export async function sendPush(
  jwk: VapidJwk,
  subject: string,
  subs: PushSubscriptionRow[],
  payload: PushPayload,
): Promise<string[]> {
  const body = enc.encode(JSON.stringify(payload));
  const gone: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        const res = await fetch(s.endpoint, {
          method: "POST",
          headers: {
            authorization: await vapidAuth(jwk, s.endpoint, subject),
            "content-encoding": "aes128gcm",
            "content-type": "application/octet-stream",
            ttl: "86400",
            urgency: "normal",
            ...(payload.tag ? { topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) } : {}),
          },
          body: (await encryptPayload(s.p256dh, s.auth, body)) as unknown as BodyInit,
        });
        if (res.status === 404 || res.status === 410) gone.push(s.id);
        else if (!res.ok) console.warn("splits: push rejected", res.status, await res.text().catch(() => ""));
      } catch (err) {
        console.warn("splits: push failed", err);
      }
    }),
  );
  return gone;
}
