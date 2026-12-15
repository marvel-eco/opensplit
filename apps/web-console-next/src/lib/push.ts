/**
 * Push on this device: whether it can work here, and turning it on/off.
 * In a browser that is Web Push (iPhone/iPad only allow it in the app
 * installed to the Home Screen). In the SplitEco phone app (MB-5) it is FCM,
 * through lib/native.ts; the same switch and calls cover both.
 */
import type { OpenSplit } from "@saas/sdk";
import { hasNativePush, nativePushPermission, nativePushToken, platform } from "./native";

const NATIVE_TOKEN_KEY = "spliteco.nativePushToken";
const NATIVE_ASKED_KEY = "spliteco.nativePushAsked";

function stored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string | null): void {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** Register this phone app's token for whoever is signed in; false when the server has no FCM yet. */
async function registerNative(client: OpenSplit, orgId: string): Promise<boolean> {
  const token = await nativePushToken();
  if (!token) throw new Error("Phone notifications aren't switched on for this app yet");
  const previous = stored(NATIVE_TOKEN_KEY);
  if (previous && previous !== token) await client.splits.deleteNativePushToken(orgId, previous).catch(() => undefined);
  const r = await client.splits.saveNativePushToken(orgId, { token, platform: platform() === "ios" ? "ios" : "android" });
  store(NATIVE_TOKEN_KEY, token);
  return r.push;
}

export type PushSupport = "ok" | "unsupported" | "ios-install" | "denied";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (hasNativePush()) return "ok";
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return ios && !standalone ? "ios-install" : "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  return "ok";
}

function keyBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const t = b64u.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "=".repeat((4 - (t.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ok") return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Whether push is on here: a browser subscription, or a registered phone-app token. */
export async function pushIsOn(): Promise<boolean> {
  if (hasNativePush()) return !!stored(NATIVE_TOKEN_KEY) && (await nativePushPermission(false)) === "granted";
  const sub = await currentPushSubscription();
  return !!sub && Notification.permission === "granted";
}

/** Ask permission, subscribe this browser and register it with the API. */
export async function enablePush(client: OpenSplit, orgId: string): Promise<void> {
  if (hasNativePush()) {
    if ((await nativePushPermission(true)) !== "granted") {
      throw new Error("Notifications are blocked. Allow them for SplitEco in your phone's settings.");
    }
    if (!(await registerNative(client, orgId))) throw new Error("Phone notifications aren't switched on for this server yet");
    return;
  }
  const { publicKey } = await client.splits.getPushKey(orgId);
  if (!publicKey) throw new Error("Phone notifications aren't switched on for this server yet");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked. Allow them for SplitEco in your browser or phone settings.");
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (sub && publicKey) {
    // A subscription made with another key (a rotated one) won't deliver: replace it.
    const k = sub.options.applicationServerKey;
    const same = k && btoa(String.fromCharCode(...new Uint8Array(k))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey;
    if (!same) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await client.splits.savePushSubscription(orgId, sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } });
}

export async function disablePush(client: OpenSplit, orgId: string): Promise<void> {
  if (hasNativePush()) {
    await forgetPushOnSignOut(client, orgId);
    return;
  }
  const sub = await currentPushSubscription();
  if (!sub) return;
  await client.splits.deletePushSubscription(orgId, sub.endpoint).catch(() => undefined);
  await sub.unsubscribe();
}

/** Sign-out (or switching off) in the phone app: stop pushing this phone to that account. */
export async function forgetPushOnSignOut(client: OpenSplit, orgId: string): Promise<void> {
  const token = hasNativePush() ? stored(NATIVE_TOKEN_KEY) : null;
  if (!token) return;
  store(NATIVE_TOKEN_KEY, null);
  await client.splits.deleteNativePushToken(orgId, token).catch(() => undefined);
}

/**
 * Already on here: make sure the API has it for whoever is signed in now. In
 * the phone app this is the sign-in registration (MB-5): it asks for
 * permission once, then registers the token whenever permission is on.
 */
export async function resyncPush(client: OpenSplit, orgId: string): Promise<boolean> {
  if (hasNativePush()) {
    let permission = await nativePushPermission(false);
    if (permission === "prompt" && !stored(NATIVE_ASKED_KEY)) {
      store(NATIVE_ASKED_KEY, "1");
      permission = await nativePushPermission(true);
    }
    if (permission !== "granted") return false;
    await registerNative(client, orgId);
    return true;
  }
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return false;
  const sub = await currentPushSubscription();
  if (!sub) return false;
  await client.splits.savePushSubscription(orgId, sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } });
  return true;
}
