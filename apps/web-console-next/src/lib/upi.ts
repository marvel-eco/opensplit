/**
 * UPI deep links (NPCI "upi://pay" intent).
 *
 * Android hands `upi://pay?...` to any installed UPI app (GPay, PhonePe, Paytm,
 * BHIM…) through the system chooser. iOS doesn't route `upi://` reliably, so we
 * offer each app's own scheme there. On desktop the same link is shown as a QR
 * code to scan with a phone. None of these report back whether the payment
 * went through — the user confirms it after.
 */

export interface UpiPayment {
  /** Payee UPI ID (VPA), e.g. rahul@okhdfcbank. */
  upiId: string;
  /** Payee name shown in the UPI app. */
  name: string;
  amountCents: number;
  /** Short note shown in the UPI app (kept under 50 chars). */
  note?: string;
}

/** Same rule the server applies. */
export const UPI_ID_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

function params(p: UpiPayment): string {
  const q = new URLSearchParams({
    pa: p.upiId,
    pn: p.name.slice(0, 40),
    am: (p.amountCents / 100).toFixed(2),
    cu: "INR",
    tn: (p.note ?? "OpenSplit settle up").slice(0, 50),
  });
  // UPI apps expect %20 rather than + for spaces, and some reject an encoded "@" in pa.
  return q.toString().replace(/\+/g, "%20").replace(/%40/g, "@");
}

/** The standard intent link — Android chooser, and the QR payload. */
export function upiLink(p: UpiPayment): string {
  return `upi://pay?${params(p)}`;
}

/** Per-app links for iOS, where upi:// isn't routed to a chooser. */
export function upiAppLinks(p: UpiPayment): Array<{ app: string; href: string }> {
  const q = params(p);
  return [
    { app: "Google Pay", href: `gpay://upi/pay?${q}` },
    { app: "PhonePe", href: `phonepe://pay?${q}` },
    { app: "Paytm", href: `paytmmp://pay?${q}` },
  ];
}

export type DeviceKind = "android" | "ios" | "desktop";

export function deviceKind(): DeviceKind {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  return "desktop";
}
