/** Country codes and typed numbers for the sign-in number field (phone-sign-in, PS-10). */
import { flagOf, PHONE_COUNTRIES, prettyPhone, splitInternational, toE164 } from "../../../apps/web-console-next/src/lib/phone-countries";

describe("toE164", () => {
  it.each([
    ["IN", "98765 43210", "+919876543210"],
    ["IN", "098765-43210", "+919876543210"],
    ["IN", "919876543210", "+919876543210"],
    ["AE", "050 123 4567", "+971501234567"],
    ["SG", "9123 4567", "+6591234567"],
    ["GB", "07700 900123", "+447700900123"],
    ["US", "(415) 555-0100", "+14155550100"],
    ["IN", "+44 7700 900123", "+447700900123"],
    ["IN", "0044 7700 900123", "+447700900123"],
  ])("%s %s → %s", (iso, typed, e164) => expect(toE164(iso, typed)).toBe(e164));

  it.each([["IN", "98765"], ["IN", "98765432101"], ["IN", ""], ["IN", "abc"], ["SG", "123"], ["IN", "+91"]])(
    "%s %j isn't a number yet",
    (iso, typed) => expect(toE164(iso, typed)).toBeNull(),
  );
});

describe("splitInternational", () => {
  it("moves a pasted or autofilled code into the country", () => {
    expect(splitInternational("+91 98765 43210", "GB")).toEqual({ iso: "IN", national: "9876543210" });
    expect(splitInternational("+971501234567", "IN")).toEqual({ iso: "AE", national: "501234567" });
  });
  it("keeps the chosen country when two share a code", () => {
    expect(splitInternational("+14155550100", "US")).toEqual({ iso: "US", national: "4155550100" });
  });
  it("leaves plain and half-typed numbers, and unlisted countries, alone", () => {
    expect(splitInternational("98765 43210", "IN")).toBeNull();
    expect(splitInternational("+91", "IN")).toBeNull();
    expect(splitInternational("+35799123456", "IN")).toBeNull();
  });
});

it("shows numbers and flags", () => {
  expect(prettyPhone("+919876543210")).toBe("+91 98765 43210");
  expect(prettyPhone("+971501234567")).toBe("+971 501234567");
  expect(flagOf("IN")).toBe("🇮🇳");
  expect(new Set(PHONE_COUNTRIES.map((c) => c.iso)).size).toBe(PHONE_COUNTRIES.length);
});
