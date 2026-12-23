import type { SplitExpense } from "@saas/contracts/splits";
import {
  MAX_COLUMNS,
  categoryTotals,
  columnUnit,
  dayTotals,
  inWindow,
  isPersonalExpense,
  monthPace,
  previousWindow,
  previousWords,
  rangeWindow,
  shareCurrencies,
  shareRows,
  spendColumns,
  topTitles,
} from "@web-console-next/lib/insights";

const ME = "u-me";

/** An expense you owe `mine` of; `at` is when it was added (local time). */
function expense(over: Partial<SplitExpense> & { mine?: number; at?: Date } = {}): SplitExpense {
  const { mine = 500, at, ...rest } = over;
  const day = rest.expenseDate ?? "2026-12-10";
  const added = at ?? new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), 20, 30);
  return {
    id: `e-${Math.random()}`,
    orgId: "o",
    groupId: "g",
    description: "Dinner",
    category: "food",
    currency: "INR",
    amountCents: 1000,
    splitMethod: "equal",
    paidByUserId: ME,
    expenseDate: day,
    notes: null,
    receiptUrl: null,
    recurringRuleId: null,
    createdBy: ME,
    deletedAt: null,
    createdAt: added.toISOString(),
    updatedAt: added.toISOString(),
    payers: [{ userId: ME, paidCents: 1000 }],
    shares: [
      { userId: ME, owedCents: mine },
      { userId: "u-other", owedCents: 1000 - mine },
    ],
    ...rest,
  } as SplitExpense;
}

// Wednesday 23 December 2026, mid-afternoon.
const NOW = new Date(2026, 11, 23, 15, 0);

describe("your shares", () => {
  it("keeps one currency, and drops deleted expenses and ones you owe nothing of", () => {
    const rows = shareRows(
      [
        expense({ mine: 400 }),
        expense({ currency: "USD" }),
        expense({ deletedAt: "2026-12-11T00:00:00Z" }),
        expense({ mine: 0 }),
        expense({ shares: [{ userId: "u-other", owedCents: 1000 }] } as Partial<SplitExpense>),
      ],
      ME,
      "INR",
    );
    expect(rows.map((r) => r.cents)).toEqual([400]);
    expect(rows[0]!.day).toBe("2026-12-10");
  });

  it("can leave some expenses out (Personal switched off)", () => {
    const rows = shareRows([expense({ groupId: "personal" }), expense({ groupId: "trip" })], ME, "INR", (e) => e.groupId === "personal");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.expense.groupId).toBe("trip");
  });

  it("lists your currencies, most used first", () => {
    const list = [expense({ currency: "USD" }), expense(), expense(), expense({ currency: "EUR", mine: 0 })];
    expect(shareCurrencies(list, ME)).toEqual(["INR", "USD"]);
  });
});

describe("ranges", () => {
  it("1M is the last 30 days, today included", () => {
    const w = rangeWindow("1M", NOW);
    expect(w).toEqual({ start: "2026-11-24", end: "2026-12-23" });
    expect(inWindow("2026-11-24", w)).toBe(true);
    expect(inWindow("2026-11-23", w)).toBe(false);
    expect(inWindow("2026-12-24", w)).toBe(false);
  });

  it("3M, 6M and 1Y are calendar months ending with this one", () => {
    expect(rangeWindow("3M", NOW).start).toBe("2026-10-01");
    expect(rangeWindow("6M", NOW).start).toBe("2026-07-01");
    expect(rangeWindow("1Y", NOW).start).toBe("2026-01-01");
  });

  it("All has no bounds", () => {
    expect(inWindow("2019-01-01", rangeWindow("All", NOW))).toBe(true);
  });
});

describe("categories and days", () => {
  const rows = shareRows(
    [
      expense({ category: "food", mine: 300, expenseDate: "2026-12-01" }),
      expense({ category: "food", mine: 200, expenseDate: "2026-12-01" }),
      expense({ category: "transport", mine: 900, expenseDate: "2026-12-02" }),
    ],
    ME,
    "INR",
  );

  it("adds up each category, biggest first", () => {
    expect(categoryTotals(rows)).toEqual([
      { category: "transport", cents: 900, count: 1 },
      { category: "food", cents: 500, count: 2 },
    ]);
  });

  it("adds up each day", () => {
    const days = dayTotals(rows);
    expect(days.get("2026-12-01")).toEqual({ cents: 500, count: 2 });
    expect(days.get("2026-12-02")).toEqual({ cents: 900, count: 1 });
    expect(days.has("2026-12-03")).toBe(false);
  });
});

describe("total spend", () => {
  it("counts whole bills, including ones you owe nothing of", () => {
    const list = [expense({ mine: 400 }), expense({ mine: 0 }), expense({ mine: 0, currency: "USD" }), expense({ deletedAt: "2026-12-11T00:00:00Z" })];
    expect(shareRows(list, ME, "INR", undefined, "total").map((r) => r.cents)).toEqual([1000, 1000]);
    expect(shareRows(list, ME, "INR").map((r) => r.cents)).toEqual([400]);
    expect(shareCurrencies(list, ME, "total")).toEqual(["INR", "USD"]);
    expect(shareCurrencies(list, ME)).toEqual(["INR"]);
  });

  it("knows Personal: your Personal group, or no group and nobody else", () => {
    const solo = { shares: [{ userId: ME, owedCents: 5 }] } as Partial<SplitExpense>;
    expect(isPersonalExpense(expense({ groupId: "p" }), ME, "p")).toBe(true);
    expect(isPersonalExpense(expense({ groupId: null, ...solo }), ME, null)).toBe(true);
    expect(isPersonalExpense(expense({ groupId: null }), ME, "p")).toBe(false);
    expect(isPersonalExpense(expense({ groupId: "g", ...solo }), ME, "p")).toBe(false);
  });
});

describe("the period before", () => {
  it("is the 30 days before for 1M, and nothing for All", () => {
    expect(previousWindow("1M", NOW)).toEqual({ start: "2026-10-25", end: "2026-11-23" });
    expect(previousWindow("All", NOW)).toBeNull();
  });

  it("moves calendar ranges back by their own months, to the same day", () => {
    expect(previousWindow("3M", NOW)).toEqual({ start: "2026-07-01", end: "2026-09-23" });
    expect(previousWindow("6M", NOW)).toEqual({ start: "2026-01-01", end: "2026-06-23" });
    expect(previousWindow("1Y", NOW)).toEqual({ start: "2025-01-01", end: "2025-12-23" });
  });

  it("matches a month's last day with a month's last day", () => {
    expect(previousWindow("3M", new Date(2026, 11, 31))).toEqual({ start: "2026-07-01", end: "2026-09-30" });
    expect(previousWindow("3M", new Date(2027, 1, 28))).toEqual({ start: "2026-09-01", end: "2026-11-30" });
    expect(previousWindow("3M", new Date(2027, 4, 30))).toEqual({ start: "2026-12-01", end: "2027-02-28" });
  });

  it("is named by its dates, with a year when it isn't this one", () => {
    const words = (range: "1M" | "3M" | "1Y") => previousWords(range, previousWindow(range, NOW)!, NOW);
    expect(words("1M")).toBe("the 30 days before");
    expect(words("3M")).not.toMatch(/2026/);
    expect(words("1Y")).toMatch(/2025$/);
  });
});

describe("columns over time", () => {
  const days = (list: Record<string, number>) => new Map(Object.entries(list).map(([d, cents]) => [d, { cents, count: 1 }]));

  it("goes by week up to three months, then by month", () => {
    expect((["1M", "3M", "6M", "1Y", "All"] as const).map(columnUnit)).toEqual(["week", "week", "month", "month", "month"]);
  });

  it("makes weeks from Monday, cut to the range, with empty ones kept", () => {
    const r = spendColumns(days({ "2026-11-24": 100, "2026-11-29": 50, "2026-11-30": 200, "2026-12-23": 250 }), "week", rangeWindow("1M", NOW), NOW);
    expect(r.columns).toEqual([
      { from: "2026-11-24", to: "2026-11-29", cents: 150, count: 2 },
      { from: "2026-11-30", to: "2026-12-06", cents: 200, count: 1 },
      { from: "2026-12-07", to: "2026-12-13", cents: 0, count: 0 },
      { from: "2026-12-14", to: "2026-12-20", cents: 0, count: 0 },
      { from: "2026-12-21", to: "2026-12-23", cents: 250, count: 1 },
    ]);
    expect(r).toMatchObject({ average: 120, clipped: false });
  });

  it("makes calendar months, from the first expense for All", () => {
    const six = spendColumns(days({ "2026-07-01": 600 }), "month", rangeWindow("6M", NOW), NOW);
    expect(six.columns.map((c) => c.from)).toEqual(["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]);
    expect(six.average).toBe(100);
    const all = spendColumns(days({ "2026-10-20": 300, "2026-12-01": 300 }), "month", rangeWindow("All", NOW), NOW);
    expect(all.columns.map((c) => [c.from, c.to, c.cents])).toEqual([
      ["2026-10-20", "2026-10-31", 300],
      ["2026-11-01", "2026-11-30", 0],
      ["2026-12-01", "2026-12-23", 300],
    ]);
  });

  it("keeps an upcoming expense in All, and a mistyped year out of the way", () => {
    const window = rangeWindow("All", NOW);
    expect(spendColumns(days({ "2026-12-01": 1, "2027-01-15": 2 }), "month", window, NOW).columns.map((c) => c.cents)).toEqual([1, 2]);
    const old = spendColumns(days({ "0202-12-01": 9, "2026-12-01": 1, "2206-01-01": 7 }), "month", window, NOW);
    expect(old.columns).toHaveLength(MAX_COLUMNS);
    expect(old.clipped).toBe(true);
    expect(old.columns[MAX_COLUMNS - 1]).toMatchObject({ from: "2026-12-01", cents: 1 });
  });

  it("has no columns with nothing spent", () => {
    expect(spendColumns(new Map(), "month", rangeWindow("6M", NOW), NOW)).toEqual({ columns: [], average: 0, clipped: false });
  });
});

describe("top expenses", () => {
  it("groups by title, ignoring case and spacing, biggest first", () => {
    const rows = shareRows(
      [
        expense({ description: "Uber", mine: 200, expenseDate: "2026-12-01" }),
        expense({ description: "  uber ", mine: 300, expenseDate: "2026-12-05" }),
        expense({ description: "Rent", mine: 900 }),
        expense({ description: "Chai", mine: 50 }),
      ],
      ME,
      "INR",
    );
    const top = topTitles(rows, 2);
    expect(top.map((t) => [t.title, t.cents, t.rows.length])).toEqual([
      ["Rent", 900, 1],
      ["uber", 500, 2], // the title as last written
    ]);
  });
});

describe("this month's pace", () => {
  it("stretches the month so far over the whole month", () => {
    const rows = shareRows(
      [
        expense({ expenseDate: "2026-12-02", mine: 2300 }),
        expense({ expenseDate: "2026-11-15", mine: 4000 }),
        expense({ expenseDate: "2026-10-15", mine: 9999 }),
      ],
      ME,
      "INR",
    );
    // 2,300 in 23 days of a 31-day month.
    expect(monthPace(rows, NOW)).toEqual({ soFar: 2300, projected: 3100, lastMonth: 4000 });
  });

  it("makes no forecast from the first two days, or from nothing", () => {
    const early = new Date(2026, 11, 2, 9, 0);
    const rows = shareRows([expense({ expenseDate: "2026-12-01", mine: 800 })], ME, "INR");
    expect(monthPace(rows, early).projected).toBeNull();
    expect(monthPace(rows, early).soFar).toBe(800);
    expect(monthPace([], NOW)).toEqual({ soFar: 0, projected: null, lastMonth: 0 });
  });

  it("leaves out expenses dated after today", () => {
    const rows = shareRows([expense({ expenseDate: "2026-12-30", mine: 5000 })], ME, "INR");
    expect(monthPace(rows, NOW).soFar).toBe(0);
  });
});
