import type { SplitExpense, SplitExpenseCategory, SplitSettlement } from "@saas/contracts/splits";

/** What a group or friend feed is narrowed to. Null means "everything". */
export interface FeedFilter {
  personId: string | null;
  category: SplitExpenseCategory | null;
  /** YYYY-MM */
  month: string | null;
}

export const NO_FEED_FILTER: FeedFilter = { personId: null, category: null, month: null };

export function feedFilterCount(f: FeedFilter): number {
  return (f.personId ? 1 : 0) + (f.category ? 1 : 0) + (f.month ? 1 : 0);
}

export function expenseMatchesFilter(e: SplitExpense, f: FeedFilter): boolean {
  if (f.month && e.expenseDate.slice(0, 7) !== f.month) return false;
  if (f.category && e.category !== f.category) return false;
  if (f.personId && !e.payers.some((p) => p.userId === f.personId) && !e.shares.some((s) => s.userId === f.personId)) {
    return false;
  }
  return true;
}

/** Payments have no category, so a category filter leaves them out. */
export function paymentMatchesFilter(p: SplitSettlement, f: FeedFilter): boolean {
  if (f.category) return false;
  if (f.month && p.settledAt.slice(0, 7) !== f.month) return false;
  if (f.personId && p.fromUserId !== f.personId && p.toUserId !== f.personId) return false;
  return true;
}

/** The months (newest first) and categories that actually occur, so the sheet offers no dead ends. */
export function feedFilterOptions(
  expenses: SplitExpense[],
  payments: SplitSettlement[],
): { months: string[]; categories: SplitExpenseCategory[] } {
  const months = new Set<string>();
  const categories = new Set<SplitExpenseCategory>();
  for (const e of expenses) {
    months.add(e.expenseDate.slice(0, 7));
    categories.add(e.category);
  }
  for (const p of payments) months.add(p.settledAt.slice(0, 7));
  return { months: [...months].sort((a, b) => b.localeCompare(a)), categories: [...categories].sort() };
}
