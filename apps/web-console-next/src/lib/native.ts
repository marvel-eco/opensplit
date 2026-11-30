/**
 * The one place the web app asks "am I inside the SplitEco phone app?"
 * (epic mobile-apps, design §2).
 *
 * The iOS and Android apps are a Capacitor shell that loads this same site.
 * Inside the shell, Capacitor injects `window.Capacitor` into the page; in a
 * browser it is absent. So this module adds no dependency and does nothing in
 * a browser: every native feature the later milestones add (haptics, contacts,
 * push, share-in) goes through here and falls back to today's web behaviour.
 */

export type NativePlatform = "ios" | "android" | "web";

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  /** The shell injects one proxy per native plugin here (remote-URL mode has
   *  no `registerPlugin`; that lives in @capacitor/core's JS, which this site
   *  does not bundle). */
  Plugins?: Record<string, unknown>;
}

function capacitor(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor ?? null;
}

/** True only inside the iOS or Android app. */
export function isNative(): boolean {
  return capacitor()?.isNativePlatform?.() === true;
}

/** Which shell the page is running in; `"web"` in any browser. */
export function platform(): NativePlatform {
  if (!isNative()) return "web";
  const p = capacitor()?.getPlatform?.();
  return p === "ios" || p === "android" ? p : "web";
}

// ── Sign-in and the session mirror (MB-3, design §3) ────────────────────────

/** The shell's own plugin (apps/mobile: NativeAuthPlugin on iOS and Android). */
interface NativeAuthPlugin {
  /** Open `url` in the system sign-in sheet; resolves with the spliteco:// URL it returns to. */
  signIn(opts: { url: string }): Promise<{ url: string }>;
  setToken(opts: { token: string | null }): Promise<void>;
  getToken(): Promise<{ token: string | null }>;
}

let plugin: NativeAuthPlugin | null = null;
function nativeAuth(): NativeAuthPlugin | null {
  if (!isNative()) return null;
  plugin ??= (capacitor()?.Plugins?.NativeAuth as NativeAuthPlugin | undefined) ?? null;
  return plugin;
}

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export type NativeSignInResult = { token: string } | { error: string };

/**
 * Run an OAuth sign-in from the app: the system sheet (Google refuses web
 * views), a PKCE verifier that never leaves the phone, and a single-use code
 * traded at `POST /v1/auth/native/exchange`. `startUrl` is the ordinary start
 * URL the browser flow would navigate to.
 */
export async function nativeSignIn(startUrl: string): Promise<NativeSignInResult> {
  const auth = nativeAuth();
  if (!auth) return { error: "oauth_failed" };

  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const start = new URL(startUrl);
  start.searchParams.set("native", "1");
  start.searchParams.set("challenge", challenge);

  let returned: URL;
  try {
    returned = new URL((await auth.signIn({ url: start.toString() })).url);
  } catch {
    return { error: "access_denied" }; // the sheet was closed
  }
  const err = returned.searchParams.get("error");
  const code = returned.searchParams.get("code");
  if (err || !code) return { error: err ?? "oauth_failed" };

  try {
    const res = await fetch(new URL("/v1/auth/native/exchange", start.origin), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, verifier }),
    });
    if (!res.ok) return { error: "exchange_failed" };
    const body = (await res.json()) as { data?: { token?: string } };
    return body.data?.token ? { token: body.data.token } : { error: "exchange_failed" };
  } catch {
    return { error: "exchange_failed" };
  }
}

/** Mirror the session into the Keychain / encrypted storage; no-op in a browser. */
export function mirrorToken(token: string | null): void {
  void nativeAuth()?.setToken({ token }).catch(() => undefined);
}

/** The mirrored session, for a web view whose storage was cleared. */
export async function restoreToken(): Promise<string | null> {
  try {
    return (await nativeAuth()?.getToken())?.token ?? null;
  } catch {
    return null;
  }
}
