import type { SplitExpense, SplitSettlement } from "@saas/contracts/splits";
import { betweenYou, bothIn, pairLines, pairLineWhere, type PairInput } from "@/lib/person-page";

const expense = (over: Record<string, unknown> = {}): SplitExpense =>
  ({
    id: "e1",
    groupId: null,
    currency: "INR",
    deletedAt: null,
    payers: [{ userId: "me", paidCents: 900 }],
    shares: [
      { userId: "me", owedCents: 300 },
      { userId: "asha", owedCents: 300 },
      { userId: "ben", owedCents: 300 },
    ],
    ...over,
  }) as unknown as SplitExpense;
const payment = (over: Record<string, unknown> = {}): SplitSettlement =>
  ({ id: "p1", groupId: null, currency: "INR", fromUserId: "asha", toUserId: "me", amountCents: 100, ...over }) as unknown as SplitSettlement;

const input = (over: Partial<PairInput> = {}): PairInput => ({
  me: "me",
  other: "asha",
  net: [],
  groups: [],
  expenses: [],
  payments: [],
  ...over,
});

describe("what belongs on a person's page", () => {
  it("lists an expense only when both of you are on it, as payer or sharer", () => {
    expect(bothIn(expense(), "me", "asha")).toBe(true);
    expect(bothIn(expense(), "me", "chitra")).toBe(false);
    expect(bothIn(expense({ payers: [{ userId: "ben", paidCents: 900 }], shares: [{ userId: "asha", owedCents: 900 }] }), "me", "asha")).toBe(false);
    expect(bothIn(expense({ shares: [{ userId: "asha", owedCents: 900 }] }), "me", "asha")).toBe(true);
  });

  it("lists a payment only when it went from one of you to the other", () => {
    expect(betweenYou(payment(), "me", "asha")).toBe(true);
    expect(betweenYou(payment({ fromUserId: "me", toUserId: "asha" }), "me", "asha")).toBe(true);
    expect(betweenYou(payment({ toUserId: "ben" }), "me", "asha")).toBe(false);
  });
});

describe("the balance, part by part", () => {
  const goa = { name: "Goa", transfers: [{ fromUserId: "me", toUserId: "asha", currency: "INR", amountCents: 250 }, { fromUserId: "ben", toUserId: "asha", currency: "INR", amountCents: 999 }] };

  it("has a line per group and one for everything without a group, adding up to the top", () => {
    const lines = pairLines(input({ net: [{ currency: "INR", amountCents: -50 }], groups: [goa], expenses: [expense()], payments: [payment()] }));
    expect(lines).toEqual([
      { kind: "group", group: "Goa", currency: "INR", cents: -250 },
      { kind: "ungrouped", group: "", currency: "INR", cents: 200 },
    ]);
  });

  it("leaves out expenses in a group, open splits, deleted ones and other people's payments", () => {
    const lines = pairLines(
      input({
        expenses: [expense({ groupId: "g" }), expense({ status: "open" }), expense({ deletedAt: "2026-12-01" })],
        payments: [payment({ groupId: "g" }), payment({ fromUserId: "ben" })],
      }),
    );
    expect(lines).toEqual([]);
  });

  it("says when part of it is settled through someone else, per currency", () => {
    const lines = pairLines(
      input({ net: [{ currency: "INR", amountCents: 500 }, { currency: "USD", amountCents: -7 }], groups: [goa], expenses: [expense()] }),
    );
    expect(lines.slice(2)).toEqual([
      { kind: "evened", group: "", currency: "INR", cents: 450 },
      { kind: "evened", group: "", currency: "USD", cents: -7 },
    ]);
    for (const c of [["INR", 500], ["USD", -7]] as const) expect(lines.filter((l) => l.currency === c[0]).reduce((a, l) => a + l.cents, 0)).toBe(c[1]);
  });

  it("doesn't guess at a rest while a group's balances are loading", () => {
    expect(pairLines(input({ net: [{ currency: "INR", amountCents: 500 }], groups: [{ name: "Goa", transfers: null }] }))).toEqual([]);
  });

  it("names where each line comes from", () => {
    expect([goa].map((g) => pairLineWhere({ kind: "group", group: g.name }))).toEqual(["in “Goa”"]);
    expect(pairLineWhere({ kind: "ungrouped", group: "" })).toBe("without a group");
    expect(pairLineWhere({ kind: "evened", group: "" })).toBe("after evening out with others");
  });
});
