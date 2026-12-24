import { PERSON_TINTS, personInitials, personTint, personTintTokens } from "@web-console-next/lib/person-avatar";

describe("personInitials", () => {
  it.each([
    ["Asha Rao", "AR"],
    ["asha rao", "AR"],
    ["  Asha   Rao  ", "AR"],
    ["Asha K. Rao", "AR"],
    ["Ben S.", "BS"],
    ["Asha", "A"],
    ["Asha Rao (You)", "AR"],
    ["Élodie Özil", "ÉÖ"],
    ["Иван Петров", "ИП"],
    ["'Asha' \"Rao\"", "AR"],
  ])("%j gives %j", (name, want) => expect(personInitials(name)).toBe(want));

  it("gives one letter when there is room for one", () => {
    expect(personInitials("Asha Rao", 1)).toBe("A");
  });

  it("gives one whole character in scripts without capitals", () => {
    expect(personInitials("प्रिया शर्मा")).toBe("प्रि");
    expect(personInitials("山田 太郎")).toBe("山");
    expect(personInitials("محمد علي")).toBe("م");
  });

  it("skips emoji beside a name, and shows one that is the whole name", () => {
    expect(personInitials("🎉 Asha Rao 🎉")).toBe("AR");
    expect(personInitials("👩‍👧")).toBe("👩‍👧");
  });

  it("gives nothing for a name with no letters", () => {
    for (const name of ["", "   ", "+91 90000 00000", "...", "(You)"]) expect(personInitials(name)).toBe("");
  });
});

describe("personTint", () => {
  const ids = Array.from({ length: 600 }, (_, i) => `usr_${(i * 7919).toString(16).padStart(20, "0")}`);

  it("is the same for the same id, and always one that exists", () => {
    for (const id of ids) {
      expect(personTint(id)).toBe(personTint(id));
      expect(PERSON_TINTS.light[personTint(id)]).toBeDefined();
    }
  });

  it("spreads people over every tint", () => {
    const n = PERSON_TINTS.light.length;
    const counts = Array.from({ length: n }, (_, t) => ids.filter((id) => personTint(id) === t).length);
    for (const c of counts) expect(c).toBeGreaterThan(ids.length / n / 2);
  });
});

describe("the tints", () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };

  it.each(["light", "dark"] as const)("keep letters at 4.5:1 or better in %s", (theme) => {
    for (const t of PERSON_TINTS[theme]) expect(contrast(t.bg, t.fg)).toBeGreaterThanOrEqual(4.5);
  });

  it("have the same number in both themes, each written as tokens", () => {
    expect(PERSON_TINTS.dark).toHaveLength(PERSON_TINTS.light.length);
    PERSON_TINTS.dark.forEach((t, i) => {
      expect(personTintTokens("dark")).toContain(`--sw-person-${i}: ${t.bg};`);
      expect(personTintTokens("dark")).toContain(`--sw-person-${i}-fg: ${t.fg};`);
    });
  });
});
