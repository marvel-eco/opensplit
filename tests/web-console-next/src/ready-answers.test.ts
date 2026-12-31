/**
 * AP-1: who an expense is with. The rules the iPhone and Android apps repeat
 * are also kept as worked examples in apps/native/shared/ready-answers.json.
 * After changing a rule on purpose:
 *   UPDATE_EXAMPLES=1 pnpm --filter @saas/web-console-next-tests test ready-answers
 */
import {
  andList,
  destination,
  findAnswers,
  groupAdds,
  oftenWith,
  othersIn,
  readyAnswers,
  SAME_PLACE_MS,
  sharedGroups,
  startPlace,
  type AnswerExpense,
  type AnswerGroup,
} from "@web-console-next/lib/ready-answers";

// This package has no Node types, so the few Node calls used here are typed by hand.
const fs = (await import("node:fs" as string)) as { readFileSync(p: string, e: "utf8"): string; writeFileSync(p: string, s: string): void };
const node = (globalThis as unknown as { process: { cwd(): string; env: Record<string, string | undefined> } }).process;
const FILE = `${node.cwd()}/../../apps/native/shared/ready-answers.json`;

const group = (id: string, name: string, members: string[], over: Partial<AnswerGroup> = {}): AnswerGroup => ({ id, name, type: "trip", archivedAt: null, members: ["me", ...members].map((userId) => ({ userId })), ...over });
const groups: AnswerGroup[] = [
  group("goa", "Goa trip", ["asha", "ben", "chitra"]),
  group("flat", "Flat 4B", ["asha", "dev"], { type: "home" }),
  group("lunch", "Office lunch", ["asha", "ben", "chitra", "dev", "esha"], { type: "other" }),
  group("pair", "Asha and me", ["asha"], { type: "couple" }),
  group("old", "Old trip", ["asha", "ben"], { archivedAt: "2026-01-01T00:00:00.000Z" }),
  group("alone", "New group", []),
  group("personal", "Personal", [], { type: "personal" }),
];
const people = [
  ["asha", "Asha Rao"],
  ["ben", "Ben Shaw"],
  ["chitra", "Chitra Nair"],
  ["dev", "Dev Das"],
  ["esha", "Esha Bose"],
].map(([userId, displayName]) => ({ userId: userId!, displayName: displayName! }));

const spent = (id: string, day: number, groupId: string | null, category: AnswerExpense["category"], who: string[], over: Partial<AnswerExpense> = {}): AnswerExpense => ({
  id, groupId, description: id, category, createdBy: "me", createdAt: `2026-12-${String(day).padStart(2, "0")}T10:00:00.000Z`, deletedAt: null,
  payers: [{ userId: "me" }], shares: ["me", ...who].map((userId) => ({ userId })), ...over,
});
const expenses = [
  spent("hotel", 24, "goa", "lodging", ["asha", "ben", "chitra"]),
  spent("cab", 23, null, "transport", ["asha", "ben"]),
  spent("milk", 20, "flat", "groceries", ["asha", "dev"]),
  spent("rice", 18, "flat", "groceries", ["asha", "dev"]),
  spent("thali", 21, "lunch", "food", ["asha", "ben"]),
  spent("theirs", 26, "lunch", "food", ["asha"], { createdBy: "asha" }),
  spent("deleted", 27, "flat", "food", ["asha"], { deletedAt: "2026-12-27T11:00:00.000Z" }),
  spent("archived", 25, "old", "food", ["asha"]),
  spent("book", 28, null, "general", []),
];

const answers = (category: AnswerExpense["category"]) => readyAnswers(expenses, groups, "me", category);
const ids = (l: AnswerGroup[]) => l.map((g) => g.id);

describe("ready answers", () => {
  it("offers the last group, the last people, the group for this category, and Personal", () => {
    expect(answers("groceries")).toEqual([
      { groupId: "goa", why: { kind: "last", at: "2026-12-24T10:00:00.000Z" } },
      { people: ["asha", "ben"], why: { kind: "people", description: "cab", at: "2026-12-23T10:00:00.000Z" } },
      { groupId: "flat", why: { kind: "category", category: "groceries" } },
      { personal: true, why: { kind: "personal" } },
    ]);
  });

  it("without a group for the category, offers the one used before the last", () => {
    for (const c of ["general", "utilities", "lodging"] as const) expect(answers(c)[2]).toEqual({ groupId: "lunch", why: { kind: "before", at: "2026-12-21T10:00:00.000Z" } });
  });

  it("leaves out what has nothing behind it", () => {
    expect(readyAnswers([], groups, "me", "food")).toEqual([{ personal: true, why: { kind: "personal" } }]);
    expect(readyAnswers(expenses, groups, "me", "food", (id) => id !== "ben").some((a) => "people" in a)).toBe(false);
  });

  it("counts a person who only paid", () => {
    expect(othersIn({ payers: [{ userId: "dev" }], shares: [{ userId: "me" }, { userId: "asha" }] }, "me")).toEqual(["asha", "dev"]);
  });
});

describe("the groups that picked people share", () => {
  it("puts exactly these people first, then the last used, then the smallest", () => {
    expect(ids(sharedGroups(["asha"], groups, expenses, "me"))).toEqual(["pair", "goa", "lunch", "flat"]);
    expect(ids(sharedGroups(["asha"], groups, [], "me"))).toEqual(["pair", "flat", "goa", "lunch"]);
    expect(ids(sharedGroups(["asha", "ben"], groups, expenses, "me"))).toEqual(["goa", "lunch"]);
  });

  it("never offers an archived group, Personal or one with only you, and nothing for nobody", () => {
    expect(sharedGroups([], groups, expenses, "me")).toEqual([]);
    expect(sharedGroups(["asha", "stranger"], groups, expenses, "me")).toEqual([]);
  });

  it("says who a group adds, and who is often with them", () => {
    expect(groupAdds(groups[0]!, ["asha"], "me")).toEqual(["ben", "chitra"]);
    expect(oftenWith(["asha"], groups, "me", 3)).toEqual([{ userId: "ben", groups: 2 }, { userId: "chitra", groups: 2 }, { userId: "dev", groups: 2 }]);
  });
});

describe("typing", () => {
  const find = (q: string) => {
    const f = findAnswers(q, people, groups, "me");
    return { people: f.people.map((p) => p.userId), groups: ids(f.groups), of: f.of };
  };
  it("finds people and groups together, and one person's groups", () => {
    expect(find("ben")).toEqual({ people: ["ben"], groups: [], of: ["ben"] });
    expect(find("asha")).toEqual({ people: ["asha"], groups: ["pair"], of: ["asha"] });
    expect(find("GOA")).toEqual({ people: [], groups: ["goa"], of: [] });
    expect(find("  ")).toEqual({ people: [], groups: [], of: [] });
    expect(find("old").groups).toEqual([]);
  });
  it("reads several names as several people", () => {
    expect(find("asha and ben")).toMatchObject({ people: ["asha", "ben"], of: ["asha", "ben"] });
    expect(find("Asha, dev & esha").of).toEqual(["asha", "dev", "esha"]);
    expect(find("asha and zoe").of).toEqual([]);
  });
  it("shows at most five, and doesn't mind accents", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ userId: `p${i}`, displayName: `Sam ${i}` }));
    const lots = Array.from({ length: 30 }, (_, i) => group(`g${i}`, `Sam's trip ${i}`, ["p1"]));
    const f = findAnswers("sam", many, lots, "me");
    expect([f.people.length, f.groups.length, f.of.length]).toEqual([3, 2, 0]);
    expect(findAnswers("jose", [{ userId: "j", displayName: "José Díaz" }], [], "me").people).toHaveLength(1);
  });
});

describe("where it starts", () => {
  const home = { groupId: null, friendId: null };
  const last = { at: 1_000_000, groupId: "goa", people: [] };
  it("is Personal, or the last split's place for ten minutes", () => {
    expect(startPlace(home, null, 5)).toEqual({ groupId: null, people: [], same: false });
    expect(startPlace(home, last, last.at + SAME_PLACE_MS - 1)).toEqual({ groupId: "goa", people: [], same: true });
    expect(startPlace(home, last, last.at + SAME_PLACE_MS)).toEqual({ groupId: null, people: [], same: false });
    expect(startPlace(home, { at: 0, groupId: null, people: ["asha", "ben"] }, 60_000)).toEqual({ groupId: null, people: ["asha", "ben"], same: true });
  });
  it("is the page's own group or person, whatever came before", () => {
    expect(startPlace({ groupId: "flat", friendId: null }, last, last.at)).toEqual({ groupId: "flat", people: [], same: false });
    expect(startPlace({ groupId: null, friendId: "dev" }, last, last.at)).toEqual({ groupId: null, people: ["dev"], same: false });
  });
});

const goa = { name: "Goa trip", personal: false, size: 4 };
const places = [
  { group: null, people: [] },
  { group: { name: "Personal", personal: true, size: 1 }, people: [], same: true },
  { group: goa, people: [] },
  { group: goa, people: [], same: true },
  { group: goa, out: ["Ben Shaw"], people: [] },
  { group: goa, out: ["Ben Shaw", "Chitra Nair", "Asha Rao"], people: [] },
  { group: null, people: ["Asha Rao"] },
  { group: null, people: ["Asha Rao", "Ben Shaw"], same: true },
  { group: null, people: ["Asha Rao", "Ben Shaw", "Dev Das"] },
];

describe("where it goes", () => {
  it("is said in the box, on the line and on Save", () => {
    expect(places.map((p) => Object.values(destination(p)))).toEqual([
      ["Personal", "Only you see it", "Save to Personal"],
      ["Personal", "Only you see it", "Save to Personal"],
      ["Goa trip", "4 people", "Save to Goa trip"],
      ["Goa trip", "Same as your last split · 4 people", "Save to Goa trip"],
      ["Goa trip without Ben", "3 people", "Save to Goa trip"],
      ["Goa trip without Ben and 2 others", "1 person", "Save to Goa trip"],
      ["With Asha", "2 people, no group", "Save with Asha"],
      ["With Asha and Ben", "Same as your last split · 3 people, no group", "Save with Asha and Ben"],
      ["With Asha and 2 others", "4 people, no group", "Save with Asha and 2 others"],
    ]);
    expect(andList(["Asha", "Ben", "Dev"])).toBe("Asha, Ben and Dev");
  });
});

const examples = JSON.parse(JSON.stringify({
  note: "Made by tests/web-console-next/src/ready-answers.test.ts. For the website, iPhone and Android tests. Don't edit by hand.",
  me: "me",
  groups,
  people,
  expenses,
  answers: (["groceries", "food", "general"] as const).map((category) => ({ category, answers: answers(category) })),
  shared: [["asha"], ["asha", "ben"], ["dev", "asha"], ["esha"]].map((who) => ({ people: who, groups: ids(sharedGroups(who, groups, expenses, "me")), oftenWith: oftenWith(who, groups, "me", 4) })),
  found: ["ben", "asha", "goa", "asha and ben", "s", "zoe"].map((text) => {
    const f = findAnswers(text, people, groups, "me");
    return { text, people: f.people.map((p) => p.userId), groups: ids(f.groups), of: f.of };
  }),
  samePlaceMs: SAME_PLACE_MS,
  places: places.map((p) => ({ ...p, says: destination(p) })),
}));

it("matches the examples the phone apps are held to", () => {
  if (node.env.UPDATE_EXAMPLES) fs.writeFileSync(FILE, `${JSON.stringify(examples, null, 1)}\n`);
  expect(examples).toEqual(JSON.parse(fs.readFileSync(FILE, "utf8")));
});
