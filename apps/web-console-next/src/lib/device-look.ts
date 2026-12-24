import { platform } from "./native";

/** Whose controls a pop-up should look like (own-look, OL-21). */
export type DeviceLook = "ios" | "android" | "desktop";

export function lookOf(native: "ios" | "android" | null, userAgent: string, touchPoints: number): DeviceLook {
  if (native) return native;
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  // iPadOS says it is a Mac; a Mac has no touch screen.
  if (/macintosh/i.test(userAgent) && touchPoints > 1) return "ios";
  return "desktop";
}

export function deviceLook(): DeviceLook {
  if (typeof navigator === "undefined") return "desktop";
  const p = platform();
  return lookOf(p === "ios" || p === "android" ? p : null, navigator.userAgent, navigator.maxTouchPoints ?? 0);
}
