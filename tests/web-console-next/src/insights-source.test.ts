import type { SplitExpense, SplitInsights, SplitInsightsQuery } from "@saas/contracts/splits";
import { shareRows } from "@web-console-next/lib/insights";
import {
  createInsightsSource,
  drillFilters,
  drillRows,
  isInsights,
  phoneFigures,
  serverFigures,
  spanDays,
  tzMinutes,
} from "@web-console-next/lib/insights-source";

const ME = "u-me";
const NOW = new Date(2026, 11, 23, 10, 0);

let n = 0;
function expense(over: Partial<SplitExpense> & { mine?: number } = {}): SplitExpense {
  const { mine = 500, ...rest } = over;
  const day = rest.expenseDate ?? "2026-12-10";
  return {
    id: `e-${++n}`,
    orgId: "o",
    groupId: "g",
    description: "Dinner",
    category: "food",
    currency: "INR",
    amountCents: mine * 2,
    expenseDate: day,
    createdAt: new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 20, 30, 0, n).toISOString(),
    deletedAt: null,
    shares: [{ userId: ME, owedCents: mine, shareInput: null }, { userId: "u-friend", owedCents: mine, shareInput: null }],
    payers: [],
    ...rest,
  } as SplitExpense;
}

const QUERY: SplitInsightsQuery = { range: "6M", currency: "INR", tz: 330, personal: true };

/** A server answer: what the route returns for a few expenses. */
function answer(over: Partial<SplitInsights> = {}): SplitInsights {
  return {
    range: "6M",
    currency: "INR",
    tz: 330,
    personal: true,
    today: "2026-12-23",
    window: { start: "2026-07-01", end: "2026-12-23" },
    currencies: ["INR", "USD"],
    hasPersonal: true,
    allCount: 900,
    totalCents: 120_000,
    count: 400,
    firstDay: "2026-07-02",
    categories: [{ category: "food", cents: 90_000, count: 300 }, { category: "transport", cents: 30_000, count: 100 }],
    days: [{ day: "2026-07-02", cents: 20_000, count: 1 }, { day: "2026-12-10", cents: 100_000, count: 399 }],
    hours: { cells: [{ weekday: 3, hour: 20, cents: 5_000, count: 12 }], used: 12 },
    titles: [{ title: "Dinner", key: "dinner", cents: 90_000, count: 300, lastDay: "2026-12-10" }],
    pace: { soFarCents: 100_000, projectedCents: 134_783, lastMonthCents: 0 },
    ...over,
  };
}

describe("createInsightsSource: the route when it answers, the phone when it does not", () => {
  it("returns the server's totals and asks once per query", async () => {
    const asked: SplitInsightsQuery[] = [];
    const source = createInsightsSource(async (q) => (asked.push(q), answer({ range: q.range })));
    expect(source.down).toBe(false);
    expect(source.peek(QUERY)).toBeNull();
    expect((await source.fetch(QUERY))?.totalCents).toBe(120_000);
    expect(source.peek(QUERY)?.totalCents).toBe(120_000);
    await source.fetch(QUERY);
    expect(asked).toHaveLength(1);
    // Asked twice before the first answer lands: still one request.
    await Promise.all([source.fetch({ ...QUERY, range: "1Y" }), source.fetch({ ...QUERY, range: "1Y" })]);
    expect(asked).toHaveLength(2);
    // Another range is another question.
    expect((await source.fetch({ ...QUERY, range: "All" }))?.range).toBe("All");
    expect(asked).toHaveLength(3);
    expect(source.down).toBe(false);
  });

  it("falls back for good when the route is missing (an older worker answers 404)", async () => {
    let calls = 0;
    const source = createInsightsSource(async () => {
      calls++;
      throw Object.assign(new Error("Not found"), { status: 404, code: "not_found" });
    });
    expect(await source.fetch(QUERY)).toBeNull();
    expect(source.down).toBe(true);
    // It does not keep knocking on every range change.
    expect(await source.fetch({ ...QUERY, range: "1Y" })).toBeNull();
    expect(calls).toBe(1);
  });

  it("falls back when the route fails, and forgets what it answered before", async () => {
    let fail = false;
    const source = createInsightsSource(async () => {
      if (fail) throw new Error("500");
      return answer();
    });
    expect(await source.fetch(QUERY)).not.toBeNull();
    fail = true;
    expect(await source.fetch({ ...QUERY, range: "1M" })).toBeNull();
    expect(source.down).toBe(true);
    // One source for the whole page: no mixing the server's 6M with the phone's 1M.
    expect(source.peek(QUERY)).toBeNull();
    expect(await source.fetch(QUERY)).toBeNull();
  });

  it("falls back on an answer that is not totals", async () => {
    for (const odd of [null, {}, { expenses: [] }, { ...answer(), days: undefined }, "ok"]) {
      const source = createInsightsSource(async () => odd);
      expect(await source.fetch(QUERY)).toBeNull();
      expect(source.down).toBe(true);
    }
    expect(isInsights(answer())).toBe(true);
  });

  it("is off from the start with no route to ask", async () => {
    const source = createInsightsSource(undefined);
    expect(source.down).toBe(true);
    expect(await source.fetch(QUERY)).toBeNull();
  });
});

describe("figures: one shape from either source", () => {
  const isPersonal = (e: SplitExpense) => e.groupId === "personal";

  it("draws the server's totals as they are", () => {
    const fig = serverFigures(answer());
    expect(fig).toMatchObject({ source: "server", total: 120_000, count: 400, allCount: 900, firstDay: "2026-07-02" });
    expect(fig.window).toEqual({ start: "2026-07-01", end: "2026-12-23" });
    expect(fig.cats).toEqual([{ category: "food", cents: 90_000, count: 300 }, { category: "transport", cents: 30_000, count: 100 }]);
    expect(fig.byDay.get("2026-12-10")).toEqual({ cents: 100_000, count: 399 });
    expect(fig.byDay.size).toBe(2);
    // The hour grid is filled out to seven days of 24 hours.
    expect(fig.pattern.cells).toHaveLength(7);
    expect(fig.pattern.cells.every((d) => d.length === 24)).toBe(true);
    expect(fig.pattern.cells[3]![20]).toEqual({ cents: 5_000, count: 12 });
    expect(fig.pattern.cells.flat().reduce((a, c) => a + c.count, 0)).toBe(12);
    expect(fig.pattern).toMatchObject({ used: 12, total: 400 });
    expect(fig.tops).toEqual([{ title: "Dinner", key: "dinner", cents: 90_000, count: 300, lastDay: "2026-12-10" }]);
    expect(fig.pace).toEqual({ soFar: 100_000, projected: 134_783, lastMonth: 0 });
  });

  it("ignores an hour cell outside the grid", () => {
    const fig = serverFigures(answer({ hours: { cells: [{ weekday: 9, hour: 30, cents: 1, count: 1 }], used: 0 } }));
    expect(fig.pattern.cells.flat().every((c) => c.count === 0)).toBe(true);
  });

  it("makes the same shape on the phone from loaded expenses", () => {
    const expenses = [
      expense({ mine: 300 }),
      expense({ description: " dinner", mine: 200, expenseDate: "2026-12-12" }),
      expense({ description: "Cab", category: "transport", mine: 150, expenseDate: "2026-11-03" }),
      expense({ description: "Solo", groupId: "personal", mine: 1_000 }),
      expense({ description: "Old", mine: 900, expenseDate: "2025-01-05" }),
      expense({ currency: "USD", mine: 50 }),
      expense({ deletedAt: "2026-12-11T00:00:00.000Z" }),
    ];
    const fig = phoneFigures(expenses, ME, { range: "6M", currency: "INR", personal: false }, isPersonal, NOW);
    expect(fig).toMatchObject({ source: "phone", total: 650, count: 3, allCount: 4, firstDay: "2026-11-03" });
    expect(fig.window).toEqual({ start: "2026-07-01", end: "2026-12-23" });
    expect(fig.cats).toEqual([{ category: "food", cents: 500, count: 2 }, { category: "transport", cents: 150, count: 1 }]);
    expect(fig.tops).toEqual([
      { title: "dinner", key: "dinner", cents: 500, count: 2, lastDay: "2026-12-12" },
      { title: "Cab", key: "cab", cents: 150, count: 1, lastDay: "2026-11-03" },
    ]);
    expect(fig.pace.soFar).toBe(500);
    expect(fig.rows).toHaveLength(3);
    // With Personal: the solo expense comes in.
    expect(phoneFigures(expenses, ME, { range: "6M", currency: "INR", personal: true }, isPersonal, NOW).total).toBe(1_650);
  });

  it("gives an untitled expense an empty key, apart from one called Untitled", () => {
    const fig = phoneFigures(
      [expense({ description: "  ", mine: 900 }), expense({ description: "untitled", mine: 100 })],
      ME,
      { range: "All", currency: "INR", personal: true },
      () => false,
      NOW,
    );
    expect(fig.tops.map((t) => [t.title, t.key])).toEqual([["Untitled", ""], ["untitled", "untitled"]]);
  });

  it("counts a range's days from its start, or from the first expense for All", () => {
    expect(spanDays({ start: "2026-12-01", end: "2026-12-23" }, "2026-12-10", NOW)).toBe(23);
    expect(spanDays({ start: null, end: null }, "2026-12-14", NOW)).toBe(10);
    expect(spanDays({ start: null, end: null }, null, NOW)).toBe(1);
    // An expense dated ahead of today does not stretch the range backwards.
    expect(spanDays({ start: null, end: null }, "2027-01-05", NOW)).toBe(1);
  });

  it("sends the phone's clock as minutes ahead of UTC", () => {
    expect(tzMinutes({ getTimezoneOffset: () => -330 } as Date)).toBe(330);
    expect(tzMinutes({ getTimezoneOffset: () => 300 } as Date)).toBe(-300);
    expect(Object.is(tzMinutes({ getTimezoneOffset: () => 0 } as Date), 0)).toBe(true);
  });
});

describe("drill-down: the expenses behind a slice, a day or a title", () => {
  const window = { start: "2026-07-01", end: "2026-12-23" };
  const query = { range: "6M" as const, currency: "INR", personal: false };

  it("asks the expense list for what was tapped, inside the range", () => {
    expect(drillFilters({ kind: "category", category: "food" }, window, query)).toEqual({
      mine: true, currency: "INR", personal: false, from: "2026-07-01", to: "2026-12-23", category: "food", sort: "share",
    });
    expect(drillFilters({ kind: "day", day: "2026-08-09" }, window, query)).toEqual({
      mine: true, currency: "INR", personal: false, from: "2026-08-09", to: "2026-08-09", sort: "share",
    });
    expect(drillFilters({ kind: "title", key: "café noir" }, window, query)).toEqual({
      mine: true, currency: "INR", personal: false, from: "2026-07-01", to: "2026-12-23", title: "café noir",
    });
    // All time, Personal included: no bounds and no Personal filter.
    expect(drillFilters({ kind: "title", key: "" }, { start: null, end: null }, { ...query, personal: true })).toEqual({
      mine: true, currency: "INR", title: "",
    });
  });

  it("finds the same rows on the phone", () => {
    const rows = shareRows(
      [
        expense({ description: "Dinner", expenseDate: "2026-12-01" }),
        expense({ description: "DINNER ", expenseDate: "2026-12-09" }),
        expense({ description: "Cab", category: "transport", expenseDate: "2026-12-09" }),
      ],
      ME,
      "INR",
    );
    expect(drillRows({ kind: "category", category: "food" }, rows)).toHaveLength(2);
    expect(drillRows({ kind: "day", day: "2026-12-09" }, rows).map((r) => r.expense.description)).toEqual(["DINNER ", "Cab"]);
    // A title's list is newest first.
    expect(drillRows({ kind: "title", key: "dinner" }, rows).map((r) => r.day)).toEqual(["2026-12-09", "2026-12-01"]);
  });
});
