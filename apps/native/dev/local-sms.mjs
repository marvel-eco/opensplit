// Stands in for Firebase's phone sign-in on this machine, so the native apps can
// be tried without sending a text. It speaks the part of the Firebase Auth
// emulator's API the SDKs use, but signs its tokens, because the identity
// Worker checks them. The key is made on each start and only the local copy of
// the Worker is told to trust it (see local-api.mjs).
import { createServer } from "node:http";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";

/** "demo-" is Firebase's own mark for a project that isn't real. */
export const PROJECT = "demo-spliteco";
/** Every number gets this code. */
export const CODE = "123456";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = randomUUID();
export const jwk = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" };

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
function idToken(phone) {
  const now = Math.floor(Date.now() / 1000);
  const uid = b64(phone);
  const body = `${b64({ alg: "RS256", kid: KID, typ: "JWT" })}.${b64({
    iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid, auth_time: now, iat: now, exp: now + 3600,
    phone_number: phone, firebase: { identities: { phone: [phone] }, sign_in_provider: "phone" },
  })}`;
  return `${body}.${createSign("RSA-SHA256").update(body).sign(privateKey, "base64url")}`;
}

const sessions = new Map();
const uidOf = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());

/** The Android SDK still uses the older names. */
const OLDER = { sendVerificationCode: "accounts:sendVerificationCode", verifyPhoneNumber: "accounts:signInWithPhoneNumber", getAccountInfo: "accounts:lookup" };

function answer(asked, body) {
  const action = OLDER[asked] ?? asked;
  if (action === "accounts:sendVerificationCode") {
    if (!/^\+[1-9]\d{7,14}$/.test(body.phoneNumber ?? "")) return "INVALID_PHONE_NUMBER";
    const sessionInfo = randomUUID();
    sessions.set(sessionInfo, body.phoneNumber);
    console.log(`[sms] ${body.phoneNumber}: ${CODE}`);
    return { sessionInfo };
  }
  if (action === "accounts:signInWithPhoneNumber") {
    const phone = sessions.get(body.sessionInfo);
    if (!phone) return "SESSION_EXPIRED";
    if (body.code !== CODE) return "INVALID_CODE";
    sessions.delete(body.sessionInfo);
    return { idToken: idToken(phone), refreshToken: randomUUID(), expiresIn: "3600", localId: b64(phone), phoneNumber: phone, isNewUser: false };
  }
  if (action === "accounts:lookup") {
    const t = uidOf(body.idToken);
    return { users: [{ localId: t.sub, phoneNumber: t.phone_number, providerUserInfo: [{ providerId: "phone", rawId: t.phone_number, phoneNumber: t.phone_number }] }] };
  }
  if (action === "recaptchaConfig") return { recaptchaEnforcementState: [] };
  console.log(`[sms] not handled: ${action}`);
  return "OPERATION_NOT_ALLOWED";
}

export function serveSms(port) {
  return createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const action = new URL(req.url, "http://localhost").pathname.split("/").pop();
      let out;
      try { out = answer(action, raw ? JSON.parse(raw) : {}); } catch { out = "INVALID_REQUEST"; }
      const failed = typeof out === "string";
      res.writeHead(failed ? 400 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify(failed ? { error: { code: 400, message: out, errors: [{ message: out, reason: "invalid", domain: "global" }] } } : out));
    });
  }).listen(port, "127.0.0.1");
}
