/**
 * The picture of a person without a photo (OL-16): their initials on a soft
 * tint. The tint comes from their id alone, so it is the same on every screen.
 */

export interface Tint {
  bg: string;
  fg: string;
}

/** Same hues in both themes, in the same order. Letters are at least 6:1 on their tint. */
export const PERSON_TINTS: Record<"light" | "dark", readonly Tint[]> = {
  light: [
    { bg: "#dcebe6", fg: "#2c5a4e" },
    { bg: "#f3e3da", fg: "#7a4526" },
    { bg: "#e7e2f3", fg: "#514180" },
    { bg: "#dde8f1", fg: "#2d5273" },
    { bg: "#ebebd6", fg: "#55561f" },
    { bg: "#f3e0e5", fg: "#7d3349" },
  ],
  dark: [
    { bg: "#2f4540", fg: "#a9d3c6" },
    { bg: "#4a3a33", fg: "#e6bfa9" },
    { bg: "#3f3a50", fg: "#c9bfe6" },
    { bg: "#33424f", fg: "#aecbe3" },
    { bg: "#454631", fg: "#d3d3a4" },
    { bg: "#4b373e", fg: "#e5b8c4" },
  ],
};

/** The tints as `--sw-person-N` tokens, for the app's root (sw-ui.tsx). */
export function personTintTokens(theme: "light" | "dark"): string {
  return PERSON_TINTS[theme].map((t, i) => `--sw-person-${i}: ${t.bg}; --sw-person-${i}-fg: ${t.fg};`).join("\n  ");
}

/** Which tint a person has: always the same one for the same id. */
export function personTint(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  return (h >>> 0) % PERSON_TINTS.light.length;
}

/** What a reader sees as single characters: "é", "प्रि" and "👩‍👧" are one each. */
function characters(s: string): string[] {
  return typeof Intl !== "undefined" && "Segmenter" in Intl
    ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment)
    : Array.from(s);
}

const isCased = (c: string) => c.toUpperCase() !== c.toLowerCase();

/**
 * "Asha Rao" → "AR", "Asha" → "A", "asha k. rao" → "AR". The first and the last
 * word count. Scripts without capitals give one character, as two of theirs
 * join up or don't fit. An emoji counts only when there is nothing else, and a
 * name with nothing to show (a phone number, blanks) gives "".
 */
export function personInitials(name: string, max: 1 | 2 = 2): string {
  const text = name.replace(/\([^)]*\)/g, " ").trim();
  if (!/\p{L}/u.test(text)) return characters(text).find((c) => /\p{Extended_Pictographic}/u.test(c)) ?? "";
  const firsts = text
    .split(/\s+/)
    .map((word) => characters(word).find((c) => /[\p{L}\p{N}]/u.test(c)))
    .filter((c): c is string => !!c);
  const first = firsts[0] ?? "";
  const last = firsts.length > 1 ? firsts[firsts.length - 1]! : "";
  const two = max === 2 && isCased(first) && isCased(last);
  return (two ? first + last : first).toUpperCase();
}
