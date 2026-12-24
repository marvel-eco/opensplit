/**
 * lib/native.ts — the one bridge to the phone app (epic mobile-apps, design §2).
 * MB-4: haptics, installed UPI apps, the contacts picker. MB-6: share-in.
 * MB-7: the balance widget's lines and snapshot. MB-5: push in the phone app.
 * Every helper must keep today's web behaviour when the NativeDevice plugin is
 * missing, which includes app builds from before MB-4 loading the live site.
 */
import {
  canPickContact,
  hasNativePush,
  haptic,
  installedUpiApps,
  nativeGoogleCard,
  nativePushToken,
  onPushOpened,
  onSharedImage,
  openUpiChooser,
  pickContact,
  readSmsCode,
  compactAfterScroll,
  hasNativeTabBar,
  isCovered,
  onNativeTab,
  setNativeBackLayers,
  setNativeTabBar,
  showNativeTabBar,
  updateWidget,
  widgetLines,
} from "@/lib/native";
import { enablePush, forgetPushOnSignOut, pushSupport, resyncPush } from "@/lib/push";

type Calls = string[];
const g = globalThis as unknown as Record<string, unknown>;
const LINK = "upi://pay?pa=a@b&am=1.00";
const IOS_LINKS = [
  { app: "Google Pay", href: "gpay://upi/pay?x" },
  { app: "PhonePe", href: "phonepe://pay?x" },
  { app: "Paytm", href: "paytmmp://pay?x" },
];

function fakeDevice(calls: Calls, shared: Array<{ data: string | null; mimeType?: string; name?: string }> = []) {
  const listeners: Array<() => void> = [];
  return {
    listeners,
    haptic: async (o: { style: string }) => void calls.push(`haptic ${o.style}`),
    canOpen: async (o: { urls: string[] }) => ({ open: o.urls.map((u) => u !== "phonepe://") }),
    upiApps: async () => ({ apps: [{ packageName: "com.google.pay", label: "Google Pay" }, { packageName: "in.bhim", label: "BHIM" }] }),
    openUpi: async (o: { url: string; packageName?: string }) => void calls.push(`openUpi ${o.packageName ?? "chooser"}`),
    pickContact: async () => ({ name: "  Asha K ", phone: "+91 98" }),
    takeSharedImage: async () => shared.shift() ?? { data: null },
    addListener: async (_e: string, cb: () => void) => {
      listeners.push(cb);
      return { remove: async () => void listeners.splice(listeners.indexOf(cb), 1) };
    },
  };
}

/** platform null = a browser; withDevice false = an app built before MB-4. */
function setEnv(platform: "ios" | "android" | null, device: unknown, calls: Calls) {
  Object.defineProperty(g, "navigator", {
    value: { vibrate: (p: unknown) => calls.push(`vibrate ${JSON.stringify(p)}`) },
    configurable: true,
  });
  const win: Record<string, unknown> = { location: { assign: (u: string) => calls.push(`assign ${u}`) } };
  if (platform) {
    win.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => platform,
      Plugins: device ? { NativeDevice: device } : {},
    };
  }
  g.window = win;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  delete g.window;
});

describe("without the plugin (a browser, or an app from before MB-4)", () => {
  it.each([null, "android"] as const)("keeps navigator.vibrate and the old UPI sheet (%s)", async (platform) => {
    const calls: Calls = [];
    setEnv(platform, null, calls);
    haptic("success");
    expect(calls).toEqual(["vibrate [12,60,24]"]);
    expect(await installedUpiApps(LINK, IOS_LINKS)).toBeNull();
    expect(openUpiChooser(LINK)).toBe(false);
    expect(canPickContact()).toBe(false);
    expect(await pickContact()).toBeNull();
    const got: File[] = [];
    onSharedImage((f) => got.push(f))();
    expect(got).toEqual([]);
  });
});

describe("Android app", () => {
  it("plays native haptics instead of vibrate", async () => {
    const calls: Calls = [];
    setEnv("android", fakeDevice(calls), calls);
    haptic("tap");
    haptic("partial");
    await tick();
    expect(calls).toEqual(["haptic tap", "haptic partial"]);
  });

  it("lists only installed UPI apps, opens one directly, keeps the system chooser", async () => {
    const calls: Calls = [];
    setEnv("android", fakeDevice(calls), calls);
    const apps = await installedUpiApps(LINK, IOS_LINKS);
    expect(apps?.map((a) => a.label)).toEqual(["Google Pay", "BHIM"]);
    apps![1]!.open();
    expect(openUpiChooser(LINK)).toBe(true);
    await tick();
    expect(calls).toEqual(["openUpi in.bhim", "openUpi chooser"]);
  });

  it("fills a trimmed name from the contacts picker", async () => {
    const calls: Calls = [];
    setEnv("android", fakeDevice(calls), calls);
    expect(canPickContact()).toBe(true);
    expect(await pickContact()).toEqual({ name: "Asha K", phone: "+91 98" });
  });

  it("hands a shared image to the page at launch and again when the plugin fires", async () => {
    const calls: Calls = [];
    const png = btoa("\x89PNG\r\n");
    const device = fakeDevice(calls, [{ data: png, mimeType: "image/png", name: "receipt.png" }]);
    setEnv("android", device, calls);
    const got: File[] = [];
    const off = onSharedImage((f) => got.push(f));
    await tick();
    await tick();
    expect(got).toHaveLength(1);
    expect(got[0]!.name).toBe("receipt.png");
    expect(got[0]!.type).toBe("image/png");
    expect(got[0]!.size).toBe(6);

    // Shared again while the page is open.
    (device as unknown as { takeSharedImage: () => Promise<unknown> }).takeSharedImage = async () => ({ data: btoa("abc"), name: "two.jpg" });
    device.listeners.forEach((cb) => cb());
    await tick();
    expect(got.map((f) => f.name)).toEqual(["receipt.png", "two.jpg"]);
    expect(got[1]!.type).toBe("image/jpeg");

    off();
    expect(device.listeners).toHaveLength(0);
  });
});

describe("iOS app", () => {
  it("offers only the UPI apps that canOpenURL finds", async () => {
    const calls: Calls = [];
    setEnv("ios", fakeDevice(calls), calls);
    const apps = await installedUpiApps(LINK, IOS_LINKS);
    expect(apps?.map((a) => a.label)).toEqual(["Google Pay", "Paytm"]);
    apps![0]!.open();
    expect(calls).toEqual(["assign gpay://upi/pay?x"]);
    expect(openUpiChooser(LINK)).toBe(false);
  });
});

describe("balance widget (MB-7)", () => {
  const fmt = (cents: number, cur: string) => `${cur} ${(cents / 100).toFixed(2)}`;

  it("words the lines like the app's Overall line", () => {
    expect(widgetLines([], fmt)).toEqual([{ text: "You are all settled up!", tone: "settled" }]);
    expect(widgetLines([{ currency: "INR", amountCents: 0 }], fmt)).toEqual([{ text: "You are all settled up!", tone: "settled" }]);
    expect(
      widgetLines(
        [
          { currency: "USD", amountCents: -1250 },
          { currency: "INR", amountCents: 5000 },
          { currency: "EUR", amountCents: 100 },
          { currency: "GBP", amountCents: 200 },
        ],
        fmt,
      ),
    ).toEqual([
      { text: "Overall, you are owed INR 50.00, EUR 1.00 and GBP 2.00", tone: "owed" },
      { text: "Overall, you owe USD 12.50", tone: "owe" },
    ]);
  });

  it("hands the widget a snapshot once per change, and signedOut on sign-out", async () => {
    const calls: Calls = [];
    const sent: unknown[] = [];
    const device = { ...fakeDevice(calls), updateWidget: async (o: unknown) => void sent.push(o) };
    setEnv("android", device, calls);
    const snap = { apiBase: "https://api.example", orgId: "org_1", lines: [{ text: "Overall, you owe ₹5.00", tone: "owe" as const }] };
    updateWidget(snap);
    updateWidget({ ...snap });
    updateWidget(null);
    await tick();
    expect(sent).toEqual([snap, { signedOut: true }]);
  });

  it("does nothing in a browser or an app without the widget", () => {
    const calls: Calls = [];
    setEnv(null, null, calls);
    expect(() => updateWidget(null)).not.toThrow();
    setEnv("ios", fakeDevice(calls), calls);
    expect(() => updateWidget(null)).not.toThrow();
    expect(calls).toEqual([]);
  });
});

describe("iOS plugin listeners (hotfix)", () => {
  it("works when addListener hands back the handle itself, as Capacitor iOS does", async () => {
    const calls: Calls = [];
    const removed: string[] = [];
    const device = {
      ...fakeDevice(calls, [{ data: null }]),
      // Capacitor iOS: a plain handle, not a Promise.
      addListener: (_e: string, _cb: () => void) => ({ remove: () => void removed.push("removed") }),
    };
    setEnv("ios", device, calls);
    let stop: () => void = () => undefined;
    expect(() => {
      stop = onSharedImage(() => undefined);
    }).not.toThrow();
    await tick();
    stop();
    await tick();
    expect(removed).toEqual(["removed"]);
  });

  it("survives an addListener that throws", async () => {
    const calls: Calls = [];
    const device = { ...fakeDevice(calls), addListener: () => { throw new Error("no listeners here"); } };
    setEnv("ios", device, calls);
    expect(() => onSharedImage(() => undefined)()).not.toThrow();
    await tick();
  });
});

describe("push in the phone app (MB-5)", () => {
  function fakeFirebase(opts: { token?: string | null; permission?: string } = {}) {
    const listeners: Record<string, Array<(e: unknown) => void>> = {};
    let permission = opts.permission ?? "granted";
    return {
      listeners,
      checkPermissions: async () => ({ receive: permission }),
      requestPermissions: async () => ({ receive: (permission = "granted") }),
      getToken: async () => {
        if (opts.token === null) throw new Error("Default FirebaseApp is not initialized");
        return { token: opts.token ?? "fcm-token-1" };
      },
      // Like Capacitor iOS: the handle itself, not a Promise.
      addListener: (e: string, cb: (e: unknown) => void) => {
        (listeners[e] ??= []).push(cb);
        return { remove: () => void (listeners[e] = listeners[e]!.filter((x) => x !== cb)) };
      },
    };
  }
  function withPush(platform: "ios" | "android", fm: unknown, device: Record<string, unknown> = {}) {
    const calls: Calls = [];
    setEnv(platform, { ...fakeDevice(calls), ...device }, calls);
    const plugins = (g.window as { Capacitor: { Plugins: Record<string, unknown> } }).Capacitor.Plugins;
    plugins.FirebaseMessaging = fm;
    const store = new Map<string, string>();
    (g.window as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    return store;
  }
  function fakeClient(push = true) {
    const calls: string[] = [];
    return {
      calls,
      client: {
        splits: {
          saveNativePushToken: async (_o: string, b: { token: string; platform: string }) => {
            calls.push(`save ${b.platform} ${b.token}`);
            return { registered: true, push };
          },
          deleteNativePushToken: async (_o: string, t: string) => {
            calls.push(`delete ${t}`);
            return { registered: false };
          },
        },
      } as never,
    };
  }

  it("is absent in a browser and in builds from before MB-5", async () => {
    setEnv(null, null, []);
    expect(hasNativePush()).toBe(false);
    setEnv("android", fakeDevice([]), []);
    expect(hasNativePush()).toBe(false);
    expect(await nativePushToken()).toBeNull();
  });

  it("registers the token on sign-in, asks for permission once, and removes it on sign-out", async () => {
    const store = withPush("ios", fakeFirebase({ permission: "prompt" }));
    expect(pushSupport()).toBe("ok");
    const { client, calls } = fakeClient();
    expect(await resyncPush(client, "org_1")).toBe(true);
    expect(calls).toEqual(["save ios fcm-token-1"]);
    expect(store.get("spliteco.nativePushAsked")).toBe("1");
    await forgetPushOnSignOut(client, "org_1");
    expect(calls).toEqual(["save ios fcm-token-1", "delete fcm-token-1"]);
    expect(store.has("spliteco.nativePushToken")).toBe(false);
  });

  it("does not ask again after a no, and says so when the server or the build has no FCM", async () => {
    withPush("android", fakeFirebase({ permission: "denied" }));
    const { client, calls } = fakeClient();
    expect(await resyncPush(client, "org_1")).toBe(false);
    expect(calls).toEqual([]);

    withPush("android", fakeFirebase());
    await expect(enablePush(fakeClient(false).client, "org_1")).rejects.toThrow("switched on for this server");
    withPush("android", fakeFirebase({ token: null }));
    await expect(enablePush(fakeClient().client, "org_1")).rejects.toThrow("switched on for this app");
  });

  it("opens the path of the notification that launched the app and of later taps, and nothing off-site", async () => {
    const fm = fakeFirebase();
    withPush("android", fm, { takePushUrl: async () => ({ url: "/orgs?group=g1&expense=e1" }) });
    const opened: string[] = [];
    const stop = onPushOpened((p) => opened.push(p));
    await tick();
    fm.listeners.notificationActionPerformed![0]!({ notification: { data: { url: "/orgs?group=g2" } } });
    fm.listeners.notificationActionPerformed![0]!({ notification: { data: { url: "//evil.example/x" } } });
    fm.listeners.notificationActionPerformed![0]!({ notification: { data: { url: "https://evil.example" } } });
    expect(opened).toEqual(["/orgs?group=g1&expense=e1", "/orgs?group=g2"]);
    expect(() => stop()).not.toThrow();
    expect(fm.listeners.notificationActionPerformed).toEqual([]);
  });
});

describe("native tab bar (MB-10, iOS)", () => {
  function withBar(platform: "ios" | "android", extra: Record<string, unknown> = {}) {
    const calls: Calls = [];
    const listeners: Array<(e: { id?: string }) => void> = [];
    const device = {
      ...fakeDevice(calls),
      showTabBar: async (o: { tabs: unknown[]; selected?: string; action?: { id: string } }) => {
        calls.push(`show ${o.tabs.length} ${o.selected} ${o.action?.id}`);
        return { height: 83 };
      },
      setTabBar: async (o: { selected?: string; hidden?: boolean }) => void calls.push(`set ${JSON.stringify(o)}`),
      // Capacitor iOS: the handle itself, not a Promise.
      addListener: (_e: string, cb: (e: { id?: string }) => void) => {
        listeners.push(cb);
        return { remove: () => void listeners.splice(listeners.indexOf(cb), 1) };
      },
      ...extra,
    };
    setEnv(platform, device, calls);
    return { calls, listeners };
  }

  it("is only there in an iPhone app build that has it (MB-10); the Android app shows the page's own bar (OL-5)", () => {
    setEnv(null, fakeDevice([]), []);
    expect(hasNativeTabBar()).toBe(false);
    setEnv("ios", fakeDevice([]), []);
    expect(hasNativeTabBar()).toBe(false);
    setEnv("android", fakeDevice([]), []);
    expect(hasNativeTabBar()).toBe(false);
    withBar("ios");
    expect(hasNativeTabBar()).toBe(true);
    // The Android app could draw one (MB-21), but the page's docked bar is the one the owner chose.
    withBar("android");
    expect(hasNativeTabBar()).toBe(false);
  });

  it("shows the tabs, follows the page, and hears taps", async () => {
    const { calls, listeners } = withBar("ios");
    const tabs = [{ id: "friends", title: "Home", icon: "house" }, { id: "groups", title: "Groups", icon: "person.2" }];
    expect(await showNativeTabBar(tabs, "friends", { id: "add", title: "Add", icon: "plus" })).toBe(83);
    setNativeTabBar({ selected: "groups" });
    setNativeTabBar({ hidden: true });
    const taps: string[] = [];
    const stop = onNativeTab((id) => taps.push(id));
    await tick();
    listeners[0]!({ id: "add" });
    listeners[0]!({});
    stop();
    expect(listeners).toHaveLength(0);
    await tick();
    expect(taps).toEqual(["add"]);
    expect(calls).toEqual(["show 2 friends add", 'set {"selected":"groups"}', 'set {"hidden":true}']);
  });

  it("reports null when the bar can't be shown", async () => {
    withBar("ios", { showTabBar: async () => { throw new Error("No view"); } });
    expect(await showNativeTabBar([{ id: "friends", title: "Home", icon: "house" }])).toBeNull();
    // The Android app never asks for one (OL-5), even in a build that could draw it.
    withBar("android");
    expect(await showNativeTabBar([{ id: "friends", title: "Home", icon: "house" }])).toBeNull();
  });

  it("calls the page's bar covered when a sheet is drawn over most of it", () => {
    const nav = { getBoundingClientRect: () => ({ left: 0, top: 800, width: 400, height: 60 }), contains: (n: unknown) => n === nav || n === navChild };
    const navChild = {};
    const sheet = {};
    const toast = {};
    let at: (x: number) => unknown = () => navChild;
    g.document = { elementFromPoint: (x: number) => at(x) };
    expect(isCovered(nav as unknown as Element)).toBe(false);
    at = () => sheet;
    expect(isCovered(nav as unknown as Element)).toBe(true);
    at = (x) => (x > 150 && x < 250 ? toast : navChild); // a toast over the middle only
    expect(isCovered(nav as unknown as Element)).toBe(false);
    const gone = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }), contains: () => false };
    expect(isCovered(gone as unknown as Element)).toBe(true);
    delete g.document;
  });

  it("shrinks the Add button going down the page and opens it again going up", () => {
    expect(compactAfterScroll(0, 10)).toBe(false); // still at the top
    expect(compactAfterScroll(40, 44)).toBeNull(); // too small to mean anything
    expect(compactAfterScroll(40, 120)).toBe(true);
    expect(compactAfterScroll(300, 240)).toBe(false);
    expect(compactAfterScroll(60, 20)).toBe(false);
  });

  it("passes the Add button's shape on to the bar", async () => {
    const { calls } = withBar("android");
    setNativeTabBar({ compact: true });
    await Promise.resolve();
    expect(calls).toContain('set {"compact":true}');
  });
});

describe("system Back (MB-22, Android)", () => {
  it("tells the app how many layers Back should close, once per change", () => {
    const calls: Calls = [];
    setEnv("android", { ...fakeDevice(calls), setBackLayers: async (o: { count: number }) => void calls.push(`back ${o.count}`) }, calls);
    setNativeBackLayers(0);
    setNativeBackLayers(2);
    setNativeBackLayers(2);
    setNativeBackLayers(1);
    expect(calls.filter((c) => c.startsWith("back"))).toEqual(["back 0", "back 2", "back 1"]);
  });

  it("does nothing in a browser, on iOS, or in an app built before MB-22", () => {
    const calls: Calls = [];
    setEnv("android", fakeDevice(calls), calls); // no setBackLayers in this build
    expect(() => setNativeBackLayers(3)).not.toThrow();
    setEnv(null, null, calls); // a browser
    expect(() => setNativeBackLayers(3)).not.toThrow();
    expect(calls.filter((c) => c.startsWith("back"))).toEqual([]);
  });
});

describe("Google's account card (MB-26)", () => {
  const withAuth = async (platform: "ios" | "android" | null, auth: unknown) => {
    setEnv(platform, null, []);
    const cap = (g.window as { Capacitor?: { Plugins: Record<string, unknown> } }).Capacitor;
    if (cap && auth) cap.Plugins.NativeAuth = auth;
    return nativeGoogleCard("web-client");
  };
  const rejects = (code?: string) => ({
    googleCard: async () => {
      throw Object.assign(new Error("x"), code ? { code } : {});
    },
  });

  it("returns the ID token, asked for with the web client id", async () => {
    const asked: unknown[] = [];
    const googleCard = async (o: unknown) => (asked.push(o), { credential: "id.token.sig" });
    expect(await withAuth("android", { googleCard })).toEqual({ credential: "id.token.sig" });
    expect(asked).toEqual([{ clientId: "web-client" }]);
  });

  it("tells closing the card, Google refusing, and a build without it apart", async () => {
    expect(await withAuth("android", rejects("CANCELLED"))).toBe("cancelled");
    const warn = console.warn;
    console.warn = () => undefined;
    expect(await withAuth("android", rejects("UNAVAILABLE"))).toBe("failed");
    expect(await withAuth("android", rejects())).toBe("failed");
    console.warn = warn;
    expect(await withAuth("android", rejects("UNIMPLEMENTED"))).toBe("unavailable");
  });

  it("is unavailable in a browser, on iOS and in an app built before it", async () => {
    expect(await withAuth(null, null)).toBe("unavailable");
    expect(await withAuth("ios", rejects("CANCELLED"))).toBe("unavailable");
    expect(await withAuth("android", { signIn: async () => ({ url: "" }) })).toBe("unavailable");
  });
});

describe("reading a texted code (MB-28)", () => {
  const phone = (answer: Promise<{ code: string | null }>, calls: Calls) => ({
    readSmsCode: () => answer,
    stopSmsCode: async () => void calls.push("stop"),
  });

  it("hands over the code the phone read", async () => {
    const calls: Calls = [];
    setEnv("android", phone(Promise.resolve({ code: "123456" }), calls), calls);
    const got: string[] = [];
    readSmsCode((c) => got.push(c));
    await tick();
    expect(got).toEqual(["123456"]);
  });

  it("stays quiet when the person says no, the phone can't, or the answer isn't a code", async () => {
    const got: string[] = [];
    for (const answer of [
      () => Promise.resolve({ code: null }),
      () => Promise.resolve({ code: "12 34" }),
      () => Promise.reject(new Error("no")),
    ]) {
      setEnv("android", phone(answer(), []), []);
      readSmsCode((c) => got.push(c));
      await tick();
    }
    expect(got).toEqual([]);
  });

  it("ignores a code that comes after it was stopped, and tells the phone", async () => {
    const calls: Calls = [];
    let give: (v: { code: string }) => void = () => undefined;
    setEnv("android", phone(new Promise((r) => (give = r)), calls), calls);
    const got: string[] = [];
    readSmsCode((c) => got.push(c))();
    give({ code: "123456" });
    await tick();
    expect(got).toEqual([]);
    expect(calls).toEqual(["stop"]);
  });

  it("does nothing in a browser or an older app", () => {
    for (const [platform, device] of [[null, null], ["android", fakeDevice([])]] as const) {
      setEnv(platform, device, []);
      expect(() => readSmsCode(() => undefined)()).not.toThrow();
    }
  });
});
