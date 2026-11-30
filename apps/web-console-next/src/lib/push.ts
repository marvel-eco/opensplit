/**
 * Web Push on this device: whether it can work here, and turning it on/off.
 * iPhone/iPad only allow it in the app installed to the Home Screen.
 */
import type { OpenSplit } from "@saas/sdk";

export type PushSupport = "ok" | "unsupported" | "ios-install" | "denied";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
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

/** Ask permission, subscribe this browser and register it with the API. */
export async function enablePush(client: OpenSplit, orgId: string): Promise<void> {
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
  const sub = await currentPushSubscription();
  if (!sub) return;
  await client.splits.deletePushSubscription(orgId, sub.endpoint).catch(() => undefined);
  await sub.unsubscribe();
}

/** Already on here: make sure the API has it for whoever is signed in now. */
export async function resyncPush(client: OpenSplit, orgId: string): Promise<boolean> {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return false;
  const sub = await currentPushSubscription();
  if (!sub) return false;
  await client.splits.savePushSubscription(orgId, sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } });
  return true;
}
