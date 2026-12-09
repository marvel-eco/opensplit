import type { SplitExpense, SplitSettlement } from "@saas/contracts/splits";
import { balanceBreakdown, netEffect, owesFromExpense, pairEffect } from "@/lib/balance-breakdown";

const expense = (over: Record<string, unknown>): SplitExpense =>
  ({
    id: "e1",
    description: "Dinner",
    currency: "INR",
    expenseDate: "2026-11-14",
    deletedAt: null,
    payers: [{ userId: "me", paidCents: 3000 }],
    shares: [
      { userId: "me", owedCents: 1000 },
      { userId: "sam", owedCents: 1000 },
      { userId: "priya", owedCents: 1000 },
    ],
    ...over,
  }) as unknown as SplitExpense;

const payment = (over: Record<string, unknown>): SplitSettlement =>
  ({ id: "p1", currency: "INR", fromUserId: "sam", toUserId: "me", amountCents: 400, settledAt: "2026-12-02T10:00:00Z", ...over }) as unknown as SplitSettlement;

describe("one expense", () => {
  it("a sharer owes the single payer their share", () => {
    expect(owesFromExpense(expense({}), "sam", "me")).toBe(1000);
    expect(owesFromExpense(expense({}), "me", "sam")).toBe(0);
    expect(pairEffect(expense({}), "me", "sam")).toBe(1000);
    expect(pairEffect(expense({}), "sam", "me")).toBe(-1000);
  });

  it("splits a share across several payers in proportion, the last taking the remainder", () => {
    const e = expense({
      payers: [
        { userId: "me", paidCents: 1000 },
        { userId: "sam", paidCents: 2000 },
      ],
    });
    // Priya's 1000: round(1000 × 1000/3000) = 333 to me, the remaining 667 to Sam.
    expect(owesFromExpense(e, "priya", "me")).toBe(333);
    expect(owesFromExpense(e, "priya", "sam")).toBe(667);
    // Between me and Sam: Sam owes me 333 of his share, I owe Sam 667 of mine.
    expect(pairEffect(e, "me", "sam")).toBe(333 - 667);
  });

  it("nets what you paid against your share", () => {
    expect(netEffect(expense({}), "me")).toBe(2000);
    expect(netEffect(expense({}), "sam")).toBe(-1000);
  });
});

describe("balanceBreakdown", () => {
  it("lists what is between two people and adds up to the balance", () => {
    const b = balanceBreakdown({
      expenses: [expense({}), expense({ id: "e2", description: "Cab", expenseDate: "2026-11-20", payers: [{ userId: "sam", paidCents: 600 }], shares: [{ userId: "me", owedCents: 300 }, { userId: "sam", owedCents: 300 }] })],
      payments: [payment({})],
      me: "me",
      other: "sam",
      currency: "INR",
      expectedCents: 1000 - 300 - 400,
      mayBeIncomplete: false,
    });
    expect(b.rows.map((r) => [r.kind, r.label, r.cents])).toEqual([
      ["payment", "You received", -400],
      ["expense", "Cab", -300],
      ["expense", "Dinner", 1000],
    ]);
    expect(b.totalCents).toBe(300);
  });

  it("explains your total in the group when debts are simplified", () => {
    const b = balanceBreakdown({
      expenses: [expense({})],
      payments: [payment({}), payment({ id: "p2", fromUserId: "sam", toUserId: "priya" })],
      me: "me",
      other: null,
      currency: "INR",
      expectedCents: 2000 - 400,
      mayBeIncomplete: false,
    });
    expect(b.rows.map((r) => [r.kind, r.cents])).toEqual([
      ["payment", -400],
      ["expense", 2000],
    ]);
  });

  it("names the other person on payment rows when it can", () => {
    const b = balanceBreakdown({
      expenses: [],
      payments: [payment({}), payment({ id: "p2", fromUserId: "me", toUserId: "sam", settledAt: "2026-12-03T10:00:00Z" })],
      me: "me",
      other: "sam",
      currency: "INR",
      expectedCents: 0,
      mayBeIncomplete: false,
      nameOf: (id) => id.toUpperCase(),
    });
    expect(b.rows.map((r) => r.label)).toEqual(["You paid SAM", "SAM paid you"]);
  });

  it("leaves out open splits, other currencies and expenses that don't touch the pair", () => {
    const b = balanceBreakdown({
      expenses: [
        expense({ status: "open" }),
        expense({ id: "e2", currency: "USD" }),
        expense({ id: "e3", payers: [{ userId: "priya", paidCents: 500 }], shares: [{ userId: "priya", owedCents: 500 }] }),
      ],
      payments: [payment({ currency: "USD" })],
      me: "me",
      other: "sam",
      currency: "INR",
      expectedCents: 0,
      mayBeIncomplete: false,
    });
    expect(b.rows).toEqual([]);
  });

  it("adds one closing row when the list doesn't reach the balance", () => {
    const capped = balanceBreakdown({ expenses: [expense({})], payments: [], me: "me", other: "sam", currency: "INR", expectedCents: 1500, mayBeIncomplete: true });
    expect(capped.rows.at(-1)).toMatchObject({ kind: "rest", label: "Older activity not listed here", cents: 500 });
    const rounding = balanceBreakdown({ expenses: [expense({})], payments: [], me: "me", other: "sam", currency: "INR", expectedCents: 1001, mayBeIncomplete: false });
    expect(rounding.rows.at(-1)).toMatchObject({ kind: "rest", label: "Rounding", cents: 1 });
  });
});
