import type { SplitBudget, SplitExpense } from "@saas/contracts/splits";
import { BUDGET_CATEGORIES, budgetLimitFromInput, budgetProgress, budgetsFor } from "@web-console-next/lib/budgets";
import { shareRows } from "@web-console-next/lib/insights";

const ME = "u-me";

/** An expense you owe `mine` of (in minor units). */
function expense(over: Partial<SplitExpense> & { mine?: number } = {}): SplitExpense {
  const { mine = 500, ...rest } = over;
  const day = rest.expenseDate ?? "2026-11-10";
  return {
    id: `e-${Math.random()}`,
    orgId: "o",
    groupId: "g",
    description: "Dinner",
    category: "food",
    currency: "INR",
    amountCents: mine * 2,
    splitMethod: "equal",
    paidByUserId: ME,
    expenseDate: day,
    notes: null,
    receiptUrl: null,
    recurringRuleId: null,
    createdBy: ME,
    deletedAt: null,
    createdAt: `${day}T12:00:00.000Z`,
    updatedAt: `${day}T12:00:00.000Z`,
    payers: [{ userId: ME, paidCents: mine * 2 }],
    shares: [
      { userId: ME, owedCents: mine },
      { userId: "u-other", owedCents: mine },
    ],
    ...rest,
  } as SplitExpense;
}

/** ₹ to minor units. */
const rs = (n: number) => n * 100;
// The 18th of November 2026, a 30-day month.
const THE_18TH = new Date(2026, 10, 18, 15, 0);
const LIMIT = rs(6000);

describe("a budget's progress", () => {
  it("₹4,200 spent by the 18th of a 30-day month is on pace for ₹7,000, ₹1,000 over", () => {
    const rows = shareRows(
      [expense({ expenseDate: "2026-11-02", mine: rs(1200) }), expense({ expenseDate: "2026-11-18", mine: rs(3000) })],
      ME,
      "INR",
    );
    expect(budgetProgress(rows, "food", LIMIT, THE_18TH)).toEqual({
      spentCents: rs(4200),
      limitCents: LIMIT,
      fraction: 0.7,
      overCents: 0,
      projectedCents: rs(7000),
      projectedOverCents: rs(1000),
    });
  });

  it("₹1,000 spent by the 18th is on pace to stay under", () => {
    const rows = shareRows([expense({ expenseDate: "2026-11-05", mine: rs(1000) })], ME, "INR");
    const p = budgetProgress(rows, "food", LIMIT, THE_18TH);
    expect(p.spentCents).toBe(rs(1000));
    expect(p.projectedCents).toBe(Math.round((rs(1000) / 18) * 30));
    expect(p.projectedCents).toBeLessThan(LIMIT);
    expect(p.projectedOverCents).toBe(0);
    expect(p.overCents).toBe(0);
  });

  it("with nothing spent, the pace is zero and stays under", () => {
    expect(budgetProgress([], "food", LIMIT, THE_18TH)).toMatchObject({ spentCents: 0, fraction: 0, projectedCents: 0, projectedOverCents: 0 });
  });

  it("gives no pace in the first two days of a month, and one from the third", () => {
    const rows = shareRows([expense({ expenseDate: "2026-11-01", mine: rs(3000) })], ME, "INR");
    for (const day of [1, 2]) {
      const p = budgetProgress(rows, "food", LIMIT, new Date(2026, 10, day, 9, 0));
      expect(p.spentCents).toBe(rs(3000));
      expect(p.projectedCents).toBeNull();
      expect(p.projectedOverCents).toBe(0);
    }
    const third = budgetProgress(rows, "food", LIMIT, new Date(2026, 10, 3, 9, 0));
    expect(third.projectedCents).toBe(rs(30000));
    expect(third.projectedOverCents).toBe(rs(24000));
  });

  it("past the limit: the bar is full and says by how much, even before there is a pace", () => {
    const rows = shareRows([expense({ expenseDate: "2026-11-01", mine: rs(7500) })], ME, "INR");
    expect(budgetProgress(rows, "food", LIMIT, new Date(2026, 10, 2, 9, 0))).toMatchObject({
      spentCents: rs(7500),
      fraction: 1,
      overCents: rs(1500),
      projectedCents: null,
    });
    // Exactly on the limit is not over it.
    const exact = shareRows([expense({ expenseDate: "2026-11-01", mine: LIMIT })], ME, "INR");
    expect(budgetProgress(exact, "food", LIMIT, new Date(2026, 10, 30, 9, 0))).toMatchObject({ fraction: 1, overCents: 0, projectedOverCents: 0 });
  });

  it("counts only this calendar month, up to today", () => {
    const rows = shareRows(
      [
        expense({ expenseDate: "2026-10-31", mine: rs(900) }),
        expense({ expenseDate: "2026-11-01", mine: rs(100) }),
        expense({ expenseDate: "2026-11-18", mine: rs(200) }),
        expense({ expenseDate: "2026-11-19", mine: rs(5000) }),
        expense({ expenseDate: "2025-11-10", mine: rs(5000) }),
      ],
      ME,
      "INR",
    );
    expect(budgetProgress(rows, "food", LIMIT, THE_18TH).spentCents).toBe(rs(300));
  });

  it("a category budget counts its category; an Everything budget counts them all", () => {
    const rows = shareRows(
      [
        expense({ expenseDate: "2026-11-03", mine: rs(400), category: "food" }),
        expense({ expenseDate: "2026-11-04", mine: rs(250), category: "transport" }),
        expense({ expenseDate: "2026-11-05", mine: rs(50), category: "general" }),
      ],
      ME,
      "INR",
    );
    expect(budgetProgress(rows, "food", LIMIT, THE_18TH).spentCents).toBe(rs(400));
    expect(budgetProgress(rows, "transport", LIMIT, THE_18TH).spentCents).toBe(rs(250));
    expect(budgetProgress(rows, "lodging", LIMIT, THE_18TH).spentCents).toBe(0);
    expect(budgetProgress(rows, "all", LIMIT, THE_18TH).spentCents).toBe(rs(700));
  });

  it("a budget in INR ignores USD expenses, and counts your share, not the bill", () => {
    const expenses = [
      expense({ expenseDate: "2026-11-03", mine: rs(400) }),
      expense({ expenseDate: "2026-11-04", mine: rs(9000), currency: "USD" }),
    ];
    expect(budgetProgress(shareRows(expenses, ME, "INR"), "all", LIMIT, THE_18TH).spentCents).toBe(rs(400));
    expect(budgetProgress(shareRows(expenses, ME, "USD"), "all", LIMIT, THE_18TH).spentCents).toBe(rs(9000));
  });
});

describe("the budgets shown", () => {
  const budget = (category: SplitBudget["category"], currency = "INR"): SplitBudget => ({ category, currency, limitCents: 100, updatedAt: "" });

  it("are the shown currency's, Everything first, then in a fixed order", () => {
    const all = [budget("general"), budget("food", "USD"), budget("transport"), budget("all"), budget("food")];
    expect(budgetsFor(all, "INR").map((b) => b.category)).toEqual(["all", "food", "transport", "general"]);
    expect(budgetsFor(all, "USD").map((b) => b.category)).toEqual(["food"]);
    expect(budgetsFor(all, "EUR")).toEqual([]);
  });

  it("offers everything and every category once", () => {
    expect(new Set(BUDGET_CATEGORIES).size).toBe(8);
    expect(BUDGET_CATEGORIES[0]).toBe("all");
  });
});

describe("a typed limit", () => {
  it("reads plain amounts, with or without separators and paise", () => {
    expect(budgetLimitFromInput("6000")).toBe(600000);
    expect(budgetLimitFromInput(" 6,000 ")).toBe(600000);
    expect(budgetLimitFromInput("1,50,000.50")).toBe(15000050);
    expect(budgetLimitFromInput("0.01")).toBe(1);
    expect(budgetLimitFromInput(".5")).toBe(50);
    expect(budgetLimitFromInput("12.")).toBe(1200);
    expect(budgetLimitFromInput("19.99")).toBe(1999);
    expect(budgetLimitFromInput("1000000000")).toBe(100_000_000_000);
  });

  it("refuses nothing, zero, too much and anything that isn't an amount", () => {
    for (const bad of ["", " ", "0", "0.00", "-5", "abc", "1.234", "1e5", "5+5", ".", "1000000000.01", "99999999999"]) {
      expect(budgetLimitFromInput(bad)).toBeNull();
    }
  });
});
