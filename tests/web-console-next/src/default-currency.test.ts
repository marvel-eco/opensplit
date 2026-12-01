import { APP_DEFAULT_CURRENCY, resolveDefaultCurrency } from "@web-console-next/lib/splits-format";

describe("resolveDefaultCurrency: new groups use the app default", () => {
  it("falls back to INR, not USD, when nothing is saved", () => {
    expect(APP_DEFAULT_CURRENCY).toBe("INR");
    expect(resolveDefaultCurrency(null)).toBe("INR");
    expect(resolveDefaultCurrency(undefined)).toBe("INR");
    expect(resolveDefaultCurrency("")).toBe("INR");
  });

  it("uses the currency saved in Account", () => {
    expect(resolveDefaultCurrency("USD")).toBe("USD");
    expect(resolveDefaultCurrency("eur")).toBe("EUR");
  });

  it("ignores a saved value the app doesn't support", () => {
    expect(resolveDefaultCurrency("XYZ")).toBe("INR");
  });
});
