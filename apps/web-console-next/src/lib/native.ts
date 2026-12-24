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
  /** Android, from MB-26: Google's account card over the app; resolves with an ID token. */
  googleCard?(opts: { clientId: string }): Promise<{ credential: string }>;
  setToken(opts: { token: string | null }): Promise<void>;
  getToken(): Promise<{ token: string | null }>;
}

function nativeAuth(): NativeAuthPlugin | null {
  if (!isNative()) return null;
  return (capacitor()?.Plugins?.NativeAuth as NativeAuthPlugin | undefined) ?? null;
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

/**
 * Google's own account card, shown over the Android app (MB-26). "unavailable"
 * means there is no card here (a browser, iOS, an app built before MB-26); the
 * caller then uses `nativeSignIn`. "failed" means the card was asked for and
 * Google refused, often after the person picked an account (a signing key it
 * doesn't know): say so, and never open a browser on their behalf (PS-10).
 */
export async function nativeGoogleCard(clientId: string): Promise<{ credential: string } | "cancelled" | "failed" | "unavailable"> {
  const auth = nativeAuth();
  if (platform() !== "android" || !auth?.googleCard) return "unavailable";
  try {
    const { credential } = await auth.googleCard({ clientId });
    return credential ? { credential } : "failed";
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    if (code === "CANCELLED") return "cancelled";
    if (code === "UNIMPLEMENTED") return "unavailable";
    console.warn("[google] the account card failed:", code ?? "", (e as Error | null)?.message ?? "");
    return "failed";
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

// ── Device features (MB-4, design §2) ───────────────────────────────────────
//
// The installed app loads this live site, so an app built before MB-4 has no
// NativeDevice plugin. Every helper below falls back to today's web behaviour
// when the plugin is missing, not only in a browser.

/** The shell's device plugin (apps/mobile/plugins/native-device). */
interface NativeDevicePlugin {
  haptic(opts: { style: HapticStyle }): Promise<void>;
  /** iOS: which of these URLs an installed app would open. */
  canOpen(opts: { urls: string[] }): Promise<{ open: boolean[] }>;
  /** Android: the installed apps that answer upi://pay. */
  upiApps(): Promise<{ apps: Array<{ packageName: string; label: string }> }>;
  /** Android: open a upi://pay link in one app (or the system chooser with no package). */
  openUpi(opts: { url: string; packageName?: string }): Promise<void>;
  pickContact(): Promise<{ name: string; phone: string | null }>;
  /** MB-6: an image shared to the app, once; `data` is base64, null when none waits. */
  takeSharedImage(): Promise<{ data: string | null; mimeType?: string; name?: string }>;
  /** A Promise of the handle on Android, the handle itself on iOS: go through listen(). */
  addListener(event: "sharedImage" | "tabSelected", cb: (e: { id?: string }) => void): unknown;
  /** MB-7: what the home-screen widget shows, and where it refreshes from. */
  updateWidget(opts: WidgetSnapshot | { signedOut: true }): Promise<void>;
  /** MB-10 (iOS): the native tab bar. Missing in builds from before MB-10. */
  showTabBar?(opts: { tabs: NativeTab[]; selected?: string; action?: NativeTab }): Promise<{ height: number }>;
  setTabBar?(opts: { selected?: string; hidden?: boolean; compact?: boolean }): Promise<void>;
  hideTabBar?(): Promise<void>;
  /** MB-12: every contact's name and numbers, after asking for Contacts access. Missing before MB-12. */
  readContacts?(): Promise<{ permission: "granted" | "limited" | "denied"; contacts: Array<{ name: string; phones: string[] }> }>;
  /** MB-5 (Android): the path of the notification that launched the app, once. */
  takePushUrl?(): Promise<{ url: string | null }>;
  /** MB-22 (Android): how many layers the system Back should close before it leaves the app. Missing before MB-22. */
  setBackLayers?(opts: { count: number }): Promise<void>;
  /** MB-28 (Android): the six digits of a texted code, after the person allows it. Missing before MB-28. */
  readSmsCode?(): Promise<{ code: string | null }>;
  stopSmsCode?(): Promise<void>;
}

function nativeDevice(): NativeDevicePlugin | null {
  if (!isNative()) return null;
  return (capacitor()?.Plugins?.NativeDevice as NativeDevicePlugin | undefined) ?? null;
}

/** `tap`: a light tick; `success`: a payment settled in full; `partial`: part of one. */
export type HapticStyle = "tap" | "success" | "partial";

const VIBRATION: Record<HapticStyle, number | number[]> = {
  tap: 10,
  success: [12, 60, 24],
  partial: 12,
};

/** A native haptic in the app; `navigator.vibrate` anywhere else. Never throws. */
export function haptic(style: HapticStyle = "tap"): void {
  const device = nativeDevice();
  if (device) {
    void device.haptic({ style }).catch(() => undefined);
    return;
  }
  try {
    navigator.vibrate?.(VIBRATION[style]);
  } catch {
    // vibration unsupported
  }
}

/**
 * MB-28: wait for the text with a code and hand over its six digits. Android
 * asks the person first, for that one text; the app has no SMS permission.
 * Start it before the code is sent. Does nothing elsewhere (iPhones offer the
 * code above the keyboard by themselves). Returns a stop function.
 */
export function readSmsCode(onCode: (code: string) => void): () => void {
  const device = nativeDevice();
  if (!device?.readSmsCode) return () => undefined;
  let live = true;
  try {
    void device
      .readSmsCode()
      .then(({ code }) => {
        const got = live && !!code && /^\d{6}$/.test(code);
        live = false;
        if (got) onCode(code!);
      })
      .catch(() => {
        live = false;
      });
  } catch {
    live = false;
  }
  return () => {
    if (!live) return;
    live = false;
    try {
      void device.stopSmsCode?.().catch(() => undefined);
    } catch {
      /* nothing was waiting */
    }
  };
}

/** One installed UPI app the settle-up sheet can offer. */
export interface InstalledUpiApp {
  label: string;
  open: () => void;
}

/**
 * The UPI apps installed on this phone, each ready to open `link` (a
 * `upi://pay` link) or its own-scheme twin from `iosLinks`. Returns null when
 * the page cannot tell (a browser, or an app built before MB-4): the caller
 * keeps today's sheet then. An empty array means none are installed.
 */
export async function installedUpiApps(
  link: string,
  iosLinks: Array<{ app: string; href: string }>,
): Promise<InstalledUpiApp[] | null> {
  const device = nativeDevice();
  if (!device) return null;
  try {
    if (platform() === "android") {
      const { apps } = await device.upiApps();
      return apps.map((a) => ({
        label: a.label,
        open: () => void device.openUpi({ url: link, packageName: a.packageName }).catch(() => undefined),
      }));
    }
    const { open } = await device.canOpen({ urls: iosLinks.map((l) => `${new URL(l.href).protocol}//`) });
    return iosLinks
      .filter((_, i) => open[i] === true)
      .map((l) => ({ label: l.app, open: () => window.location.assign(l.href) }));
  } catch {
    return null;
  }
}

/** Android's own app chooser for a upi://pay link; false when the app cannot do it. */
export function openUpiChooser(link: string): boolean {
  const device = nativeDevice();
  if (!device || platform() !== "android") return false;
  void device.openUpi({ url: link }).catch(() => undefined);
  return true;
}

export interface PickedContact {
  name: string;
  phone: string | null;
}

interface ContactPickerApi {
  select(props: string[], opts?: { multiple?: boolean }): Promise<Array<{ name?: string[]; tel?: string[] }>>;
}

function webContacts(): ContactPickerApi | null {
  if (typeof navigator === "undefined") return null;
  return (navigator as unknown as { contacts?: ContactPickerApi }).contacts ?? null;
}

/** True when `pickContact` can open a contacts picker here. */
export function canPickContact(): boolean {
  return nativeDevice() !== null || typeof webContacts()?.select === "function";
}

/**
 * The phone's contacts picker: the app's native one, or the browser's Contact
 * Picker API where it exists (Chrome on Android). Resolves null when the
 * person closes it or nothing usable came back.
 */
export async function pickContact(): Promise<PickedContact | null> {
  const device = nativeDevice();
  try {
    if (device) {
      const c = await device.pickContact();
      const name = c.name.trim();
      return name ? { name, phone: c.phone } : null;
    }
    const web = webContacts();
    if (!web) return null;
    const [c] = await web.select(["name", "tel"], { multiple: false });
    const name = c?.name?.[0]?.trim();
    return name ? { name, phone: c?.tel?.[0] ?? null } : null;
  } catch {
    return null; // closed the picker
  }
}

// ── Share a bill in (MB-6, design §6) ───────────────────────────────────────

async function takeSharedImage(device: NativeDevicePlugin): Promise<File | null> {
  try {
    const shared = await device.takeSharedImage();
    if (!shared.data) return null;
    const bin = atob(shared.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const type = shared.mimeType || "image/jpeg";
    return new File([bytes], shared.name || "shared", { type });
  } catch {
    return null;
  }
}

type ListenerHandle = { remove: () => unknown };

/**
 * A plugin's addListener, whatever it returns. Through `window.Capacitor.Plugins`
 * Android hands back a Promise of the handle but iOS hands back the handle
 * itself, so never call `.then` on it directly. Never throws: a listener that
 * can't be added must not take the page down.
 */
function listen(add: () => unknown): Promise<ListenerHandle | null> {
  try {
    return Promise.resolve(add() as ListenerHandle | Promise<ListenerHandle>).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

function removeListener(h: ListenerHandle): void {
  try {
    void Promise.resolve(h.remove()).catch(() => undefined);
  } catch {
    /* already gone */
  }
}

/**
 * Calls `onFile` with each image shared to SplitEco from another app: one
 * waiting at launch, and any shared while the app is open. The browser's share
 * target goes through sw.js instead, so this does nothing outside the app.
 * Returns the unsubscribe.
 */
export function onSharedImage(onFile: (file: File) => void): () => void {
  const device = nativeDevice();
  if (!device || typeof device.takeSharedImage !== "function") return () => undefined;
  let live = true;
  const take = () => {
    void takeSharedImage(device).then((file) => {
      if (live && file) onFile(file);
    });
  };
  take();
  let handle: ListenerHandle | null = null;
  void listen(() => device.addListener("sharedImage", take)).then((h) => {
    if (!h) return;
    if (live) handle = h;
    else removeListener(h);
  });
  return () => {
    live = false;
    if (handle) removeListener(handle);
  };
}

// ── Balance widget (MB-7, design §7) ────────────────────────────────────────

/** One line of the widget: "Overall, you are owed ₹50.00", in teal (owed) or coral (owe). */
export interface WidgetLine {
  text: string;
  tone: "owed" | "owe" | "settled";
}

/** What the page hands the widget: the lines to show now, and where the widget refetches them. */
export interface WidgetSnapshot {
  apiBase: string;
  orgId: string;
  lines: WidgetLine[];
}

/**
 * The widget's lines, worded like the app's "Overall" line: one sentence per
 * direction, owed first, currencies joined with "and". `format` is
 * splits-format's formatCents (passed in to keep this module dependency-free).
 */
export function widgetLines(
  overall: Array<{ currency: string; amountCents: number }>,
  format: (amountCents: number, currency: string) => string,
): WidgetLine[] {
  const nonzero = overall.filter((b) => b.amountCents !== 0);
  if (nonzero.length === 0) return [{ text: "You are all settled up!", tone: "settled" }];
  return (["owed", "owe"] as const)
    .map((dir) => ({ dir, list: nonzero.filter((b) => (dir === "owed" ? b.amountCents > 0 : b.amountCents < 0)) }))
    .filter((g) => g.list.length > 0)
    .map(({ dir, list }) => {
      const amounts = list.map((b) => format(Math.abs(b.amountCents), b.currency));
      const joined = amounts.length === 1 ? amounts[0]! : `${amounts.slice(0, -1).join(", ")} and ${amounts[amounts.length - 1]}`;
      return { text: `Overall, ${dir === "owed" ? "you are owed" : "you owe"} ${joined}`, tone: dir };
    });
}

let lastWidget = "";

/** Refresh the home-screen widget with the page's balances; no-op outside an app that has it. */
export function updateWidget(snapshot: WidgetSnapshot | null): void {
  const device = nativeDevice();
  if (!device || typeof device.updateWidget !== "function") return;
  const payload = snapshot ?? { signedOut: true as const };
  const key = JSON.stringify(payload);
  if (key === lastWidget) return; // the balances query refetches often; the widget only needs changes
  lastWidget = key;
  void device.updateWidget(payload).catch(() => {
    lastWidget = "";
  });
}

// ── Push in the phone app (MB-5, design §5) ─────────────────────────────────
// The FirebaseMessaging plugin hands out an FCM token on both phones; the
// server sends to it through FCM. Builds from before MB-5 have no plugin and
// keep today's behaviour (no push in the app, the inbox still fills).

interface FirebaseMessagingPlugin {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  getToken(): Promise<{ token: string }>;
  /** A Promise of the handle on Android, the handle itself on iOS: go through listen(). */
  addListener(
    event: "tokenReceived" | "notificationActionPerformed",
    cb: (e: { token?: string; notification?: { data?: Record<string, unknown> } }) => void,
  ): unknown;
}

function firebaseMessaging(): FirebaseMessagingPlugin | null {
  if (!isNative()) return null;
  const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, unknown> } }).Capacitor;
  return (cap?.Plugins?.FirebaseMessaging as FirebaseMessagingPlugin | undefined) ?? null;
}

/** Whether this is a phone app that can take push (an MB-5 build). */
export function hasNativePush(): boolean {
  return firebaseMessaging() !== null;
}

export type NativePushPermission = "granted" | "denied" | "prompt";

export async function nativePushPermission(ask: boolean): Promise<NativePushPermission> {
  const fm = firebaseMessaging();
  if (!fm) return "denied";
  const r = ask ? await fm.requestPermissions() : await fm.checkPermissions();
  return r.receive === "granted" ? "granted" : r.receive === "denied" ? "denied" : "prompt";
}

/** This phone's FCM token; null when Firebase isn't set up in this build. */
export async function nativePushToken(): Promise<string | null> {
  const fm = firebaseMessaging();
  if (!fm) return null;
  try {
    const { token } = await fm.getToken();
    return token || null;
  } catch {
    return null;
  }
}

/** Calls back with a new token when FCM rotates it. */
export function onNativePushToken(cb: (token: string) => void): () => void {
  const fm = firebaseMessaging();
  if (!fm) return () => {};
  let live = true;
  let handle: ListenerHandle | null = null;
  void listen(() =>
    fm.addListener("tokenReceived", (e) => {
      if (e.token) cb(e.token);
    }),
  ).then((h) => {
    if (h && live) handle = h;
    else if (h) removeListener(h);
  });
  return () => {
    live = false;
    if (handle) removeListener(handle);
  };
}

/** In-app path from a tapped notification (the server's `url` data field). */
function pushPath(raw: unknown): string | null {
  return typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : null;
}

/**
 * Calls back with the in-app path of a tapped notification: the one that
 * launched the app (Android hands that to NativeDevice) and every later tap.
 */
export function onPushOpened(cb: (path: string) => void): () => void {
  const fm = firebaseMessaging();
  if (!fm) return () => {};
  const device = nativeDevice();
  if (device && typeof device.takePushUrl === "function") {
    void device.takePushUrl().then((r) => {
      const path = pushPath(r?.url);
      if (path) cb(path);
    }).catch(() => undefined);
  }
  let live = true;
  let handle: ListenerHandle | null = null;
  void listen(() =>
    fm.addListener("notificationActionPerformed", (e) => {
      const path = pushPath(e.notification?.data?.url);
      if (path) cb(path);
    }),
  ).then((h) => {
    if (h && live) handle = h;
    else if (h) removeListener(h);
  });
  return () => {
    live = false;
    if (handle) removeListener(handle);
  };
}

// ── Native tab bar (MB-10 iOS, MB-21 Android) ───────────────────────────────
// The phone apps draw the main navigation natively: a system UITabBar on iPhone
// (Liquid Glass, following iOS's own settings), a Material bottom navigation bar
// with a floating Add button on Android. The page tells it the tabs and the selected
// one, hides it while a sheet covers the bottom edge, and hears each tap.

export interface NativeTab {
  id: string;
  title: string;
  /** SF Symbol name, e.g. "house". */
  icon: string;
  selectedIcon?: string;
  label?: string;
}

/**
 * Whether this is a phone app that draws the bar itself: the iPhone app, with
 * the system tab bar (MB-10). The Android app shows the page's own docked bar
 * (OL-5), the one the owner chose, so its Material bar (MB-21) stays unused.
 */
export function hasNativeTabBar(): boolean {
  return platform() === "ios" && typeof nativeDevice()?.showTabBar === "function";
}

/**
 * Show the bar: `tabs` are places and hold the selection; `action` (Add) is a
 * separate round glass button beside them that never does. Resolves the bar's
 * height in points, or null when there is none.
 */
export async function showNativeTabBar(tabs: NativeTab[], selected?: string, action?: NativeTab): Promise<number | null> {
  const device = nativeDevice();
  if (!device?.showTabBar || !hasNativeTabBar()) return null;
  try {
    const r = await device.showTabBar({ tabs, ...(selected ? { selected } : {}), ...(action ? { action } : {}) });
    return typeof r?.height === "number" ? r.height : 0;
  } catch {
    return null;
  }
}

/**
 * Whether the Add button beside the native bar should shrink to its icon after
 * the page scrolled from `from` to `to` (px): true going down, false going up
 * or back at the top, null for a movement too small to mean either.
 */
export function compactAfterScroll(from: number, to: number): boolean | null {
  if (to <= 24) return false;
  const moved = to - from;
  if (Math.abs(moved) < 8) return null;
  return moved > 0;
}

/** `compact` shrinks the Add button to its icon (Android; the iPhone bar ignores it). */
export function setNativeTabBar(opts: { selected?: string; hidden?: boolean; compact?: boolean }): void {
  const device = nativeDevice();
  if (!device?.setTabBar) return;
  void Promise.resolve(device.setTabBar(opts)).catch(() => undefined);
}

export function hideNativeTabBar(): void {
  const device = nativeDevice();
  if (!device?.hideTabBar) return;
  void Promise.resolve(device.hideTabBar()).catch(() => undefined);
}

/** Calls back with the id of each tapped tab. */
export function onNativeTab(cb: (id: string) => void): () => void {
  const device = nativeDevice();
  if (!device?.showTabBar) return () => {};
  let live = true;
  let handle: ListenerHandle | null = null;
  void listen(() =>
    device.addListener("tabSelected", (e) => {
      if (typeof e?.id === "string") cb(e.id);
    }),
  ).then((h) => {
    if (h && live) handle = h;
    else if (h) removeListener(h);
  });
  return () => {
    live = false;
    if (handle) removeListener(handle);
  };
}

/**
 * Whether something the page drew (a sheet, a dialog) covers `el`, which is
 * still laid out but invisible: the native bar steps aside for it. Exported
 * for tests.
 */
export function isCovered(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return true;
  const points: Array<[number, number]> = [
    [r.left + r.width * 0.12, r.top + r.height / 2],
    [r.left + r.width / 2, r.top + r.height / 2],
    [r.left + r.width * 0.88, r.top + r.height / 2],
  ];
  // Covered when most of the bar is under something else (a toast over one spot isn't a sheet).
  const hidden = points.filter(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    return !hit || !el.contains(hit);
  }).length;
  return hidden >= 2;
}

// ── Contacts (MB-12) ────────────────────────────────────────────────────────

export interface PhoneContact {
  name: string;
  phones: string[];
}

/** Whether this app build can read the phone's contacts (an MB-12 build). */
export function canReadContacts(): boolean {
  return typeof nativeDevice()?.readContacts === "function";
}

/**
 * The phone's contacts, asking for access the first time. null when this
 * isn't an app build that can, or when the person says no.
 */
export async function readPhoneContacts(): Promise<{ contacts: PhoneContact[]; limited: boolean } | null> {
  const device = nativeDevice();
  if (!device?.readContacts) return null;
  try {
    const r = await device.readContacts();
    if (r.permission === "denied") return null;
    const contacts = (r.contacts ?? []).filter((c) => Array.isArray(c.phones) && c.phones.length > 0);
    return { contacts, limited: r.permission === "limited" };
  } catch {
    return null;
  }
}

// ── System Back (MB-22) ─────────────────────────────────────────────────────
// Android's web view does not act on the system Back by itself. The page tells
// the shell how many layers (sheets, pages) are open; while that is above zero
// the shell turns Back into `history.back()`, and lib/back-stack.ts closes the
// top one. At zero Back does what the system does: it leaves the app. iOS has
// no system Back, and builds from before MB-22 have no such method.

let lastBackLayers = -1;

/** Tell the Android app how many layers Back should close. No-op anywhere else. */
export function setNativeBackLayers(count: number): void {
  const device = nativeDevice();
  if (!device || typeof device.setBackLayers !== "function") return;
  if (count === lastBackLayers) return;
  lastBackLayers = count;
  void Promise.resolve(device.setBackLayers({ count })).catch(() => {
    lastBackLayers = -1;
  });
}
