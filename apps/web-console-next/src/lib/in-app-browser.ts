// In-app browsers (WhatsApp, Instagram, Facebook, …) keep their own cookie jar.
// Google sign-in started there can finish in Safari or Chrome, which never saw
// the sign-in cookie, so it fails. Spot them and ask the person to open the
// page in their real browser instead.

const IN_APP_RE = /\b(WhatsApp|Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|LinkedInApp|Snapchat|Twitter|musical_ly|TikTok|BytedanceWebview|MicroMessenger|GSA\/)/i;

/** Returns the in-app browser's display name, or null for a normal browser. */
export function detectInAppBrowser(userAgent: string): string | null {
  const m = IN_APP_RE.exec(userAgent);
  if (!m) return null;
  const hit = m[1]!.toLowerCase();
  if (hit.startsWith("whatsapp")) return "WhatsApp";
  if (hit.startsWith("instagram")) return "Instagram";
  if (hit.startsWith("fb")) return "Facebook";
  if (hit.startsWith("line")) return "LINE";
  if (hit.startsWith("linkedin")) return "LinkedIn";
  if (hit.startsWith("snapchat")) return "Snapchat";
  if (hit.startsWith("twitter")) return "X";
  if (hit === "micromessenger") return "WeChat";
  if (hit.startsWith("gsa")) return "the Google app";
  return "this app";
}
