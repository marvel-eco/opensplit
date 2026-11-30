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
