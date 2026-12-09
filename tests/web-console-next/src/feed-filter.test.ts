import type { SplitExpense, SplitSettlement } from "@saas/contracts/splits";
import {
  NO_FEED_FILTER,
  expenseMatchesFilter,
  feedFilterCount,
  feedFilterOptions,
  paymentMatchesFilter,
} from "@/lib/feed-filter";

const expense = (over: Record<string, unknown>): SplitExpense =>
  ({
    id: "e1",
    category: "food",
    expenseDate: "2026-11-14",
    payers: [{ userId: "me", paidCents: 1000 }],
    shares: [
      { userId: "me", owedCents: 500 },
      { userId: "sam", owedCents: 500 },
    ],
    ...over,
  }) as unknown as SplitExpense;

const payment = (over: Record<string, unknown>): SplitSettlement =>
  ({ id: "p1", fromUserId: "sam", toUserId: "me", settledAt: "2026-12-02T10:00:00Z", ...over }) as unknown as SplitSettlement;

describe("feed filter", () => {
  it("lets everything through when nothing is picked", () => {
    expect(feedFilterCount(NO_FEED_FILTER)).toBe(0);
    expect(expenseMatchesFilter(expense({}), NO_FEED_FILTER)).toBe(true);
    expect(paymentMatchesFilter(payment({}), NO_FEED_FILTER)).toBe(true);
  });

  it("matches a person who paid or shares", () => {
    const f = { ...NO_FEED_FILTER, personId: "sam" };
    expect(expenseMatchesFilter(expense({}), f)).toBe(true);
    expect(expenseMatchesFilter(expense({ shares: [{ userId: "me", owedCents: 1000 }] }), f)).toBe(false);
    expect(expenseMatchesFilter(expense({ payers: [{ userId: "sam", paidCents: 1000 }], shares: [{ userId: "me", owedCents: 1000 }] }), f)).toBe(true);
    expect(paymentMatchesFilter(payment({}), f)).toBe(true);
    expect(paymentMatchesFilter(payment({ fromUserId: "priya" }), f)).toBe(false);
  });

  it("matches a category, and leaves payments out", () => {
    const f = { ...NO_FEED_FILTER, category: "food" as const };
    expect(expenseMatchesFilter(expense({}), f)).toBe(true);
    expect(expenseMatchesFilter(expense({ category: "transport" }), f)).toBe(false);
    expect(paymentMatchesFilter(payment({}), f)).toBe(false);
  });

  it("matches a month", () => {
    const f = { ...NO_FEED_FILTER, month: "2026-11" };
    expect(expenseMatchesFilter(expense({}), f)).toBe(true);
    expect(expenseMatchesFilter(expense({ expenseDate: "2026-12-01" }), f)).toBe(false);
    expect(paymentMatchesFilter(payment({}), f)).toBe(false);
    expect(paymentMatchesFilter(payment({ settledAt: "2026-11-30T23:00:00Z" }), f)).toBe(true);
  });

  it("combines filters and counts them", () => {
    const f = { personId: "sam", category: "food" as const, month: "2026-11" };
    expect(feedFilterCount(f)).toBe(3);
    expect(expenseMatchesFilter(expense({}), f)).toBe(true);
    expect(expenseMatchesFilter(expense({ category: "general" }), f)).toBe(false);
  });

  it("offers only the months and categories that occur, newest month first", () => {
    const opts = feedFilterOptions(
      [expense({}), expense({ id: "e2", category: "transport", expenseDate: "2026-10-03" })],
      [payment({})],
    );
    expect(opts.months).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(opts.categories).toEqual(["food", "transport"]);
  });
});
