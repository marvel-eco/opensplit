/**
 * Firebase Cloud Messaging (HTTP v1) for the SplitEco phone apps (epic
 * mobile-apps, MB-5, design §5), on WebCrypto only.
 *
 * One secret, FCM_SERVICE_ACCOUNT: the Firebase project's service-account JSON
 * ({ project_id, client_email, private_key }). Unset or unreadable → no phone
 * push; browsers still get Web Push and everyone keeps the inbox.
 */

export interface FcmAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string; // PKCS#8 PEM
}

export interface NativeTokenRow {
  id: string;
  token: string;
  platform: string;
}

export interface FcmPayload {
  title: string;
  body: string;
  /** Where a tap goes inside the app, e.g. /orgs?group=…&expense=… */
  url: string;
  tag?: string;
}

// WebCrypto typings differ between the Workers runtime and Node (tests); the calls are standard.
const subtle = crypto.subtle as any; // eslint-disable-line @typescript-eslint/no-explicit-any
const enc = new TextEncoder();

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

export function parseFcmAccount(secret: string | undefined): FcmAccount | null {
  if (!secret) return null;
  try {
    const j = JSON.parse(secret) as { project_id?: unknown; client_email?: unknown; private_key?: unknown };
    if (typeof j.project_id !== "string" || typeof j.client_email !== "string" || typeof j.private_key !== "string") return null;
    if (!j.private_key.includes("PRIVATE KEY")) return null;
    return { projectId: j.project_id, clientEmail: j.client_email, privateKey: j.private_key };
  } catch {
    return null;
  }
}

function b64u(bytes: ArrayBuffer | Uint8Array): string {
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of a) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemBytes(pem: string): Uint8Array {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\\n/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cached: { email: string; token: string; expiresAt: number } | null = null;

/** Forget the cached OAuth token (tests). */
export function resetFcmToken(): void {
  cached = null;
}

/** An OAuth access token for FCM, from a JWT the service account signs; cached until a minute before it expires. */
async function accessToken(account: FcmAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.email === account.clientEmail && cached.expiresAt - 60 > now) return cached.token;
  const header = b64u(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = b64u(
    enc.encode(JSON.stringify({ iss: account.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 })),
  );
  const key = await subtle.importKey(
    "pkcs8",
    pemBytes(account.privateKey),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${header}.${claims}`));
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${header}.${claims}.${b64u(sig)}`,
  });
  if (!res.ok) throw new Error(`fcm: token exchange failed (${res.status})`);
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new Error("fcm: token exchange returned no access_token");
  cached = { email: account.clientEmail, token: j.access_token, expiresAt: now + (j.expires_in ?? 3600) };
  return j.access_token;
}

/** Whether FCM's answer means the token will never work again (app removed, token rotated). */
async function isGone(res: Response): Promise<boolean> {
  if (res.status === 404) return true;
  if (res.status !== 400) return false;
  try {
    const j = (await res.json()) as { error?: { status?: string; details?: Array<{ errorCode?: string }> } };
    const codes = (j.error?.details ?? []).map((d) => d.errorCode);
    // INVALID_ARGUMENT on a token we stored means the token itself is malformed.
    return codes.includes("UNREGISTERED") || codes.includes("INVALID_ARGUMENT") || j.error?.status === "NOT_FOUND";
  } catch {
    return false;
  }
}

/**
 * Send one notification to each token. Returns the ids of tokens FCM reports
 * as unregistered, for the caller to delete. Other failures are logged and
 * skipped: a push never fails the write that caused it.
 */
export async function sendFcm(account: FcmAccount, tokens: NativeTokenRow[], payload: FcmPayload): Promise<string[]> {
  if (tokens.length === 0) return [];
  const bearer = await accessToken(account);
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}/messages:send`;
  const gone: string[] = [];
  await Promise.all(
    tokens.map(async (t) => {
      const message = {
        token: t.token,
        notification: { title: payload.title, body: payload.body },
        // Data values must be strings; the app reads url to open the right screen.
        data: { url: payload.url, ...(payload.tag ? { tag: payload.tag } : {}) },
        android: { priority: "HIGH", notification: { ...(payload.tag ? { tag: payload.tag } : {}), color: "#1F8A6D" } },
        apns: { payload: { aps: { sound: "default", ...(payload.tag ? { "thread-id": payload.tag } : {}) } } },
      };
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
          body: JSON.stringify({ message }),
        });
        if (res.ok) return;
        if (await isGone(res)) gone.push(t.id);
        else console.warn(`splits: fcm send failed (${res.status})`);
      } catch (err) {
        console.warn("splits: fcm send failed", err);
      }
    }),
  );
  return gone;
}
