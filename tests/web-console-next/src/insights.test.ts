import type { SplitExpense } from "@saas/contracts/splits";
import {
  categoryTotals,
  dayTotals,
  heatWeeks,
  inWindow,
  monthPace,
  quantileLevels,
  rangeWindow,
  shareCurrencies,
  shareRows,
  topTitles,
  weekdayHour,
  windowDays,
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
    expect(windowDays(w, [], NOW)).toBe(30);
  });

  it("3M, 6M and 1Y are calendar months ending with this one", () => {
    expect(rangeWindow("3M", NOW).start).toBe("2026-10-01");
    expect(rangeWindow("6M", NOW).start).toBe("2026-07-01");
    expect(rangeWindow("1Y", NOW).start).toBe("2026-01-01");
  });

  it("All has no bounds and runs from the first expense to today", () => {
    const w = rangeWindow("All", NOW);
    expect(inWindow("2019-01-01", w)).toBe(true);
    const rows = shareRows([expense({ expenseDate: "2026-12-14" })], ME, "INR");
    expect(windowDays(w, rows, NOW)).toBe(10);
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

describe("the day grid", () => {
  it("lays out whole weeks from Monday, with nothing after today", () => {
    const weeks = heatWeeks(NOW, 2);
    expect(weeks).toHaveLength(2);
    expect(weeks[0]).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(weeks[1]).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", null, null, null, null]);
  });

  it("shades by where an amount falls among the others, so one big day doesn't flatten the rest", () => {
    const level = quantileLevels([100, 200, 300, 400, 1_000_000, 0, 0]);
    expect(level(0)).toBe(0);
    expect(level(100)).toBe(1);
    expect(level(1_000_000)).toBe(4);
    expect(level(300)).toBeGreaterThan(level(100));
    expect(level(300)).toBeLessThan(level(1_000_000));
  });

  it("gives equal days one middle shade, and nothing when nothing was spent", () => {
    const same = quantileLevels([500, 500, 0]);
    expect(same(500)).toBe(3);
    expect(same(0)).toBe(0);
    expect(quantileLevels([0, 0])(0)).toBe(0);
  });
});

describe("weekday by hour", () => {
  it("counts only expenses added on the day they happened", () => {
    const rows = shareRows(
      [
        // Saturday 12 Dec, added that evening.
        expense({ expenseDate: "2026-12-12", mine: 700, at: new Date(2026, 11, 12, 21, 5) }),
        // Happened on the 12th, typed in three days later: says nothing about when you spend.
        expense({ expenseDate: "2026-12-12", mine: 100, at: new Date(2026, 11, 15, 9, 0) }),
      ],
      ME,
      "INR",
    );
    const p = weekdayHour(rows);
    expect(p.used).toBe(1);
    expect(p.total).toBe(2);
    expect(p.cells[5]![21]).toEqual({ cents: 700, count: 1 }); // Saturday is row 5, Monday first
    expect(p.cells.flat().reduce((n, c) => n + c.count, 0)).toBe(1);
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
