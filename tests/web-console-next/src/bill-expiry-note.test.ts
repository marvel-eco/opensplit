import { expiryNote } from "@web-console-next/components/splits/bills";

describe("an unsplit bill says when it expires, in its last week only", () => {
  const NOW = new Date("2026-12-23T10:00:00.000Z");
  const inDays = (d: number) => new Date(NOW.getTime() + d * 24 * 60 * 60 * 1000).toISOString();

  it("says nothing with no date, or more than a week away", () => {
    expect(expiryNote(null, NOW)).toBeNull();
    expect(expiryNote(undefined, NOW)).toBeNull();
    expect(expiryNote(inDays(30), NOW)).toBeNull();
    expect(expiryNote("not a date", NOW)).toBeNull();
  });

  it("counts the days down", () => {
    expect(expiryNote(inDays(7), NOW)).toBe("expires in 7 days");
    expect(expiryNote(inDays(2.5), NOW)).toBe("expires in 2 days");
    expect(expiryNote(inDays(1), NOW)).toBe("expires tomorrow");
    expect(expiryNote(inDays(0.2), NOW)).toBe("expires today");
    expect(expiryNote(inDays(-1), NOW)).toBe("expires today");
  });
});
