import { detectInAppBrowser } from "@web-console-next/lib/in-app-browser";

const SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

describe("detectInAppBrowser", () => {
  it("spots WhatsApp's in-app browser on iOS", () => {
    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/24.20.79",
      ),
    ).toBe("WhatsApp");
  });
  it("spots Instagram and Facebook", () => {
    expect(detectInAppBrowser(`${SAFARI} Instagram 350.0.0.0`)).toBe("Instagram");
    expect(detectInAppBrowser(`${SAFARI} [FBAN/FBIOS;FBAV/480.0]`)).toBe("Facebook");
  });
  it("leaves Safari and Chrome alone", () => {
    expect(detectInAppBrowser(SAFARI)).toBeNull();
    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      ),
    ).toBeNull();
  });
});
