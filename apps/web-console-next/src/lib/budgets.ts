/**
 * The sums behind the Budgets section of Insights (epic budgets, BG-2). A
 * budget is a monthly limit on your own share, for one category or for
 * everything, in one currency. The server stores the limit; everything else is
 * worked out here from the same share rows the Insights charts read, so a
 * meter can't disagree with the chart beside it. Dependency-free so it is
 * tested on its own (tests/web-console-next/src/budgets.test.ts).
 */
import { SPLIT_BUDGET_MAX_CENTS, type SplitBudget, type SplitBudgetCategory, type SplitExpenseCategory } from "@saas/contracts/splits";
import { monthPace, type ShareRow } from "./insights";

/** The order budgets are listed and offered in: everything first, then the categories as Insights orders them. */
export const BUDGET_CATEGORIES: readonly SplitBudgetCategory[] = [
  "all",
  "food",
  "groceries",
  "transport",
  "utilities",
  "entertainment",
  "lodging",
  "general",
];

export interface BudgetProgress {
  /** Your share so far this calendar month, in the budget's category. */
  spentCents: number;
  limitCents: number;
  /** How much of the bar is filled, 0 to 1. */
  fraction: number;
  /** How far past the limit you already are; 0 while within it. */
  overCents: number;
  /** Where the month ends at this rate; null in the first two days of a month, when a pace would mislead. */
  projectedCents: number | null;
  /** How far past the limit the pace lands; 0 when it stays under, or when there is no pace yet. */
  projectedOverCents: number;
}

/**
 * One budget against this calendar month. `rows` are your shares in the
 * budget's currency (any dates: only this month's, up to today, count).
 */
export function budgetProgress(
  rows: readonly ShareRow[],
  category: SplitBudgetCategory,
  limitCents: number,
  now: Date,
): BudgetProgress {
  const mine = category === "all" ? rows : rows.filter((r) => r.expense.category === (category as SplitExpenseCategory));
  const spentCents = monthPace(mine, now).soFar;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  // The same rule as the page's own pace: nothing in the first two days.
  const projectedCents = now.getDate() >= 3 ? Math.round((spentCents / now.getDate()) * daysInMonth) : null;
  return {
    spentCents,
    limitCents,
    fraction: limitCents > 0 ? Math.min(1, spentCents / limitCents) : 1,
    overCents: Math.max(0, spentCents - limitCents),
    projectedCents,
    projectedOverCents: projectedCents === null ? 0 : Math.max(0, projectedCents - limitCents),
  };
}

/** The budgets in one currency, in the order they are shown. */
export function budgetsFor(budgets: readonly SplitBudget[], currency: string): SplitBudget[] {
  return budgets
    .filter((b) => b.currency === currency && BUDGET_CATEGORIES.includes(b.category))
    .sort((a, b) => BUDGET_CATEGORIES.indexOf(a.category) - BUDGET_CATEGORIES.indexOf(b.category));
}

/**
 * What was typed as a limit ("6000", "6,000.50"), in cents; null when it is
 * not an amount a budget takes (1 to SPLIT_BUDGET_MAX_CENTS minor units).
 */
export function budgetLimitFromInput(text: string): number | null {
  const s = text.replace(/[\s,]/g, "");
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(s)) return null;
  const cents = Math.round(Number.parseFloat(s) * 100);
  return Number.isSafeInteger(cents) && cents >= 1 && cents <= SPLIT_BUDGET_MAX_CENTS ? cents : null;
}
