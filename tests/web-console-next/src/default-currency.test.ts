import { APP_DEFAULT_CURRENCY, currencyForCountry, guessLocalCurrency, resolveDefaultCurrency } from "@web-console-next/lib/splits-format";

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

describe("guessLocalCurrency: first-use default from where you are", () => {
  it("maps countries to the currencies the app supports", () => {
    expect(currencyForCountry("IN")).toBe("INR");
    expect(currencyForCountry("us")).toBe("USD");
    expect(currencyForCountry("GB")).toBe("GBP");
    expect(currencyForCountry("FR")).toBe("EUR");
    expect(currencyForCountry("AE")).toBe("AED");
    expect(currencyForCountry("JP")).toBeNull();
  });

  it("uses the time zone first, then the language region", () => {
    expect(guessLocalCurrency("Asia/Kolkata", ["en-US"])).toBe("INR");
    expect(guessLocalCurrency("Asia/Dubai", [])).toBe("AED");
    expect(guessLocalCurrency("Europe/Berlin", [])).toBe("EUR");
    expect(guessLocalCurrency("America/New_York", [])).toBe("USD");
    expect(guessLocalCurrency("Asia/Tokyo", ["en-GB"])).toBe("GBP");
    expect(guessLocalCurrency("", ["de-DE"])).toBe("EUR");
    expect(guessLocalCurrency("Asia/Tokyo", ["ja"])).toBeNull();
  });
});
