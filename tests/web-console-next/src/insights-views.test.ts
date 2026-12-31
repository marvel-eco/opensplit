/** IV-2: insights by group and by person, the largest expenses, and the pull that opens the quick look. */
import type { SplitExpense, SplitInsights, SplitInsightsQuery } from "@saas/contracts/splits";
import { createInsightsSource, drillFilters, drillRows, peopleIn, phoneFigures, queryKey, serverFigures, type FigureQuery } from "@web-console-next/lib/insights-source";
import { opensAfter, peekWidth, sideways } from "@web-console-next/components/splits/quick-look";

const NOW = new Date(2026, 11, 24, 12);
const spent = (id: string, day: string, groupId: string | null, owed: Record<string, number>, over: Partial<SplitExpense> = {}): SplitExpense =>
  ({
    id, groupId, description: id, category: "food", currency: "INR", amountCents: Object.values(owed).reduce((a, b) => a + b, 0), expenseDate: day, createdAt: `${day}T10:00:00Z`, deletedAt: null,
    payers: [{ userId: "me", paidCents: 1 }], shares: Object.entries(owed).map(([userId, owedCents]) => ({ userId, owedCents, shareInput: null })), ...over,
  }) as unknown as SplitExpense;
const expenses = [
  spent("villa", "2026-12-20", "goa", { me: 5000, asha: 5000, ben: 5000 }, { category: "lodging" }),
  spent("cab", "2026-12-21", "goa", { me: 300, asha: 300 }),
  spent("tea", "2026-12-22", null, { me: 100, ben: 100 }),
  spent("ben paid", "2026-12-23", null, { me: 900, asha: 0 }, { payers: [{ userId: "ben", paidCents: 900 }] as SplitExpense["payers"] }),
  spent("book", "2026-12-23", null, { me: 700 }),
  spent("diary", "2026-12-23", "mine", { me: 50 }),
  spent("old", "2026-10-01", "flat", { me: 9999, asha: 1 }),
];
const isPersonal = (e: SplitExpense) => e.groupId === "mine" || (!e.groupId && peopleIn(e, "me").length === 0);
const figures = (q: Partial<FigureQuery> = {}) => phoneFigures(expenses, "me", { range: "1M", currency: "INR", personal: true, ...q }, isPersonal, NOW, { personalGroupId: "mine" });

describe("insights by group and by person", () => {
  it("adds up each, biggest first, and counts an expense once for each person in it", () => {
    const f = figures();
    expect(f.groups).toEqual([{ groupId: "goa", cents: 5300, count: 2 }, { groupId: null, cents: 1000, count: 2 }, { groupId: "mine", cents: 750, count: 2 }]);
    expect(f.people).toEqual([{ userId: "ben", cents: 6000, count: 3 }, { userId: "asha", cents: 5300, count: 2 }]);
    expect(f.groups.reduce((a, g) => a + g.cents, 0)).toBe(f.total);
  });

  it("is in it when they owe a part or paid one, not when they are only listed", () => {
    expect(peopleIn(expenses[3]!, "me")).toEqual(["ben"]);
  });

  it("narrows everything to a person, but not the list of people", () => {
    const f = figures({ personId: "asha" });
    expect([f.total, f.count]).toEqual([5300, 2]);
    expect(f.people).toEqual(figures().people);
    expect(f.groups).toEqual([{ groupId: "goa", cents: 5300, count: 2 }]);
    const g = figures({ groupId: "goa", category: "food" });
    expect(g.groups.map((x) => x.cents)).toEqual([1000, 750, 300]);
    expect(g.people).toEqual([{ userId: "asha", cents: 300, count: 1 }]);
  });

  it("lists the largest from the loaded expenses, and asks the server for the same", () => {
    expect(drillRows({ kind: "largest" }, figures().rows).slice(0, 3).map((r) => r.expense.id)).toEqual(["villa", "ben paid", "book"]);
    const q: FigureQuery = { range: "1M", currency: "INR", personal: true, personId: "asha" };
    expect(drillFilters({ kind: "largest" }, figures().window, q)).toEqual({ mine: true, currency: "INR", person: "asha", from: "2026-11-25", to: "2026-12-24", sort: "share" });
    expect(drillFilters({ kind: "largest" }, { start: null, end: null }, { ...q, basis: "total" })).toEqual({ currency: "INR", person: "asha", sort: "amount" });
  });
});

describe("the server's answer", () => {
  const query: SplitInsightsQuery = { range: "1M", currency: "INR", tz: 330, personal: true, personId: "asha", totals: ["groups", "people"] };
  const answer = (over: Partial<SplitInsights>): SplitInsights => ({
    range: "1M", currency: "INR", tz: 330, personal: true, groupId: null, category: null, basis: "share", today: "2026-12-24", window: { start: null, end: null }, currencies: ["INR"], hasPersonal: false,
    allCount: 1, totalCents: 5, count: 1, firstDay: null, categories: [], days: [], titles: [], previous: null, ...over,
  });
  it("is used when it has the person and the totals asked for, and not from a server that doesn't know them", async () => {
    const full = answer({ personId: "asha", groups: [{ groupId: null, cents: 5, count: 1 }], people: [] });
    expect(await createInsightsSource(async () => full).fetch(query)).toBe(full);
    expect(serverFigures(full).groups).toHaveLength(1);
    expect(await createInsightsSource(async () => answer({})).fetch(query)).toBeNull();
    expect(await createInsightsSource(async () => answer({ personId: "asha" })).fetch(query)).toBeNull();
    expect(queryKey(query)).not.toBe(queryKey({ ...query, personId: "ben" }));
  });
});

describe("the pull that slides Home aside", () => {
  it("leaves a strip of Home in sight, and stays narrow on a computer", () => {
    expect([peekWidth(390), peekWidth(320), peekWidth(1400)]).toEqual([338, 268, 380]);
  });
  it("is a pull only when it goes sideways", () => {
    expect([sideways(5, 5), sideways(30, 5), sideways(-30, 5), sideways(20, 18), sideways(2, 40)]).toEqual([null, true, true, false, false]);
  });
  it("opens past half way, and a flick decides either way", () => {
    expect([opensAfter(100, 338, 0), opensAfter(200, 338, 0), opensAfter(60, 338, 900), opensAfter(300, 338, -900)]).toEqual([false, true, true, false]);
  });
});
