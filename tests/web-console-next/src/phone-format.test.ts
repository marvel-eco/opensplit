/** packages/contracts normalizePhone / maskPhone (epic mobile-apps, MB-11). */
import { maskPhone, normalizePhone } from "@saas/contracts/splits";

describe("normalizePhone", () => {
  it.each([
    ["98765 43210", "+919876543210"],
    ["098765-43210", "+919876543210"],
    ["+91 98765 43210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["0091 98765 43210", "+919876543210"],
    ["+44 (7700) 900.123", "+447700900123"],
    ["+1 415 555 0100", "+14155550100"],
  ])("%s → %s", (input, out) => {
    expect(normalizePhone(input)).toBe(out);
  });

  it.each(["", "12345", "+0 123 456 789", "abc", "98765 4321a", "+12"])("rejects %p", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe("maskPhone", () => {
  it("keeps the country code, the first two and the last three digits", () => {
    expect(maskPhone("+919876543210")).toBe("+91 98•••••210");
    expect(maskPhone("+447700900123")).toBe("+44 77•••••123");
  });
});
