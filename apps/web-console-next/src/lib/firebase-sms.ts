/**
 * Phone verification by Firebase SMS (epic mobile-apps, MB-14). Firebase
 * Authentication texts the code and checks it; we only keep the ID token it
 * hands back, give it to the server once (which reads the proved number from
 * it), and sign out. Nothing is persisted: the Firebase session lives in
 * memory for the length of one verification. The SDK is loaded only when a
 * code is actually sent, so pages that never verify a number don't pay for it.
 */
import type { SplitFirebaseWebConfig } from "@saas/contracts/splits";

type FirebaseAuth = import("firebase/auth").Auth;
type Confirmation = import("firebase/auth").ConfirmationResult;
type Verifier = import("firebase/auth").RecaptchaVerifier;

/** An SMS failure, with whether WhatsApp is worth trying instead. */
export class SmsError extends Error {
  constructor(
    message: string,
    /** True when the fault is Firebase's or the network's, not the number or the code. */
    readonly serviceFault: boolean,
    readonly code?: string,
  ) {
    super(message);
  }
}

const APP_NAME = "spliteco-phone";
let authFor: { key: string; auth: FirebaseAuth } | null = null;

async function auth(config: SplitFirebaseWebConfig): Promise<FirebaseAuth> {
  const key = `${config.projectId}:${config.apiKey}`;
  if (authFor?.key === key) return authFor.auth;
  const [{ initializeApp, getApps, deleteApp }, { initializeAuth, inMemoryPersistence }] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
  ]);
  const old = getApps().find((a) => a.name === APP_NAME);
  if (old) await deleteApp(old);
  const app = initializeApp(
    { apiKey: config.apiKey, authDomain: config.authDomain, projectId: config.projectId, ...(config.appId ? { appId: config.appId } : {}) },
    APP_NAME,
  );
  const a = initializeAuth(app, { persistence: inMemoryPersistence });
  a.useDeviceLanguage();
  authFor = { key, auth: a };
  return a;
}

/** Firebase's error codes, in words; `serviceFault` says WhatsApp may still work. */
export function smsError(err: unknown): SmsError {
  const code = (err as { code?: unknown } | null)?.code;
  // The reason is otherwise invisible: keep it in the console for whoever debugs.
  console.warn("[sms] Firebase refused:", typeof code === "string" ? code : "", err);
  switch (code) {
    case "auth/invalid-phone-number":
    case "auth/missing-phone-number":
      return new SmsError("That number can't get an SMS. Check it and try again.", false, code);
    case "auth/invalid-verification-code":
    case "auth/missing-verification-code":
      return new SmsError("That code isn't right. Check the SMS and try again.", false, code);
    case "auth/code-expired":
      return new SmsError("That code has expired. Ask for a new one.", false, code);
    case "auth/too-many-requests":
      return new SmsError("Too many codes for now. Try again later.", true, code);
    case "auth/quota-exceeded":
      return new SmsError("SMS codes are used up for today.", true, code);
    case "auth/network-request-failed":
      return new SmsError("Couldn't reach the SMS service. Check your connection.", true, code);
    default:
      // Unauthorized domain, SMS region not allowed, captcha failure, phone sign-in off…
      return new SmsError(
        typeof code === "string" ? `Couldn't send an SMS right now (${code.replace(/^auth\//, "")}).` : "Couldn't send an SMS right now.",
        true,
        typeof code === "string" ? code : undefined,
      );
  }
}

/** A code on its way: confirm it to get the ID token, or cancel. */
export interface SmsCode {
  /** The code typed back → the Firebase ID token proving the number. */
  confirm(code: string): Promise<string>;
  cancel(): void;
}

/**
 * Text a code to `e164`. Firebase needs an (invisible) reCAPTCHA to send;
 * it gets its own hidden element, removed again when we're done.
 */
export async function sendSmsCode(config: SplitFirebaseWebConfig, e164: string): Promise<SmsCode> {
  let a: FirebaseAuth;
  let mod: typeof import("firebase/auth");
  try {
    [a, mod] = await Promise.all([auth(config), import("firebase/auth")]);
  } catch (err) {
    throw smsError(err);
  }
  const holder = document.createElement("div");
  holder.style.display = "none";
  document.body.appendChild(holder);
  let verifier: Verifier | null = null;
  const cleanup = () => {
    try {
      verifier?.clear();
    } catch {
      /* already gone */
    }
    holder.remove();
  };
  let confirmation: Confirmation;
  try {
    verifier = new mod.RecaptchaVerifier(a, holder, { size: "invisible" });
    confirmation = await mod.signInWithPhoneNumber(a, e164, verifier);
  } catch (err) {
    cleanup();
    throw smsError(err);
  }
  return {
    async confirm(code: string) {
      try {
        const cred = await confirmation.confirm(code);
        const token = await cred.user.getIdToken();
        cleanup();
        void mod.signOut(a).catch(() => undefined);
        return token;
      } catch (err) {
        throw smsError(err);
      }
    },
    cancel() {
      cleanup();
      void mod.signOut(a).catch(() => undefined);
    },
  };
}
