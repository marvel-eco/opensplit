/**
 * lib/firebase-sms.ts (epic mobile-apps, MB-14): which Firebase failures are
 * the service's fault (so the page falls back to WhatsApp) and which are the
 * person's to fix (a wrong number or code, where WhatsApp wouldn't help).
 */
import { smsError } from "@/lib/firebase-sms";

describe("firebase-sms: error mapping", () => {
  it("treats a bad number or code as the person's to fix", () => {
    for (const code of ["auth/invalid-phone-number", "auth/missing-phone-number", "auth/invalid-verification-code", "auth/code-expired"]) {
      expect(smsError({ code }).serviceFault).toBe(false);
    }
    expect(smsError({ code: "auth/invalid-verification-code" }).message).toMatch(/code isn't right/);
  });

  it("treats quota, throttling, network and setup failures as the service's, so WhatsApp is tried", () => {
    for (const code of [
      "auth/quota-exceeded",
      "auth/too-many-requests",
      "auth/network-request-failed",
      "auth/unauthorized-domain",
      "auth/operation-not-allowed",
      "auth/captcha-check-failed",
    ]) {
      expect(smsError({ code }).serviceFault).toBe(true);
    }
    expect(smsError(new Error("boom")).serviceFault).toBe(true);
    expect(smsError(null).serviceFault).toBe(true);
  });
});
