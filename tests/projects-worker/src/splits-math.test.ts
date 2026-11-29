import {
  computeExpenseSplit,
  computeNetBalancesByCurrency,
  simplifyDebts,
  pairwiseDebts,
} from "../../../apps/projects-worker/src/splits/math.js";

describe("OpenSplit integer-cent split engine", () => {
  it("conserves exact cents for equal 3-way split of $10.00 (1000 cents)", () => {
    const result = computeExpenseSplit(
      1000,
      "equal",
      [{ userId: "usr_c" }, { userId: "usr_a" }, { userId: "usr_b" }],
      undefined,
      "usr_a",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const totalOwed = result.shares.reduce((sum, s) => sum + s.owedCents, 0);
    expect(totalOwed).toBe(1000);
    // Deterministic lexicographic remainder allocation: usr_a gets 334, usr_b and usr_c get 333
    expect(result.shares).toEqual([
      { userId: "usr_a", owedCents: 334, shareInput: "1" },
      { userId: "usr_b", owedCents: 333, shareInput: "1" },
      { userId: "usr_c", owedCents: 333, shareInput: "1" },
    ]);
  });

  it("handles exact splits and rejects mismatched sums", () => {
    const ok = computeExpenseSplit(
      2500,
      "exact",
      [
        { userId: "usr_a", exactCents: 1500 },
        { userId: "usr_b", exactCents: 1000 },
      ],
      undefined,
      "usr_a",
    );
    expect(ok.ok).toBe(true);

    const bad = computeExpenseSplit(
      2500,
      "exact",
      [
        { userId: "usr_a", exactCents: 1500 },
        { userId: "usr_b", exactCents: 999 },
      ],
      undefined,
      "usr_a",
    );
    expect(bad.ok).toBe(false);
  });

  it("handles percentage splits with largest-remainder cent conservation", () => {
    const res = computeExpenseSplit(
      1000,
      "percentage",
      [
        { userId: "usr_a", percentage: 33.33 },
        { userId: "usr_b", percentage: 33.33 },
        { userId: "usr_c", percentage: 33.34 },
      ],
      undefined,
      "usr_b",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.shares.reduce((a, b) => a + b.owedCents, 0)).toBe(1000);
    expect(res.shares.find((s) => s.userId === "usr_c")?.owedCents).toBe(334);
  });

  it("handles weighted shares splits", () => {
    const res = computeExpenseSplit(
      1000,
      "shares",
      [
        { userId: "usr_a", shares: 2 },
        { userId: "usr_b", shares: 1 },
      ],
      undefined,
      "usr_a",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.shares).toEqual([
      { userId: "usr_a", owedCents: 667, shareInput: "2" },
      { userId: "usr_b", owedCents: 333, shareInput: "1" },
    ]);
  });

  it("handles itemized splits and multi-payer totals", () => {
    const res = computeExpenseSplit(
      4200,
      "itemized",
      [
        {
          userId: "usr_a",
          items: [
            { label: "Pasta", amountCents: 1800 },
            { label: "Drink", amountCents: 400 },
          ],
        },
        {
          userId: "usr_b",
          items: [{ label: "Pizza", amountCents: 2000 }],
        },
      ],
      [
        { userId: "usr_a", paidCents: 3000 },
        { userId: "usr_b", paidCents: 1200 },
      ],
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.primaryPayerUserId).toBe("usr_a");
    expect(res.shares.reduce((a, b) => a + b.owedCents, 0)).toBe(4200);
  });
});

describe("OpenSplit greedy min-cash-flow debt simplifier", () => {
  it("reduces a 3-person chain A->B->C to a single transfer", () => {
    // A pays 3000 split equally with B (B owes A 1500)
    // B pays 3000 split equally with C (C owes B 1500)
    // Net: A = +1500, B = 0, C = -1500 => single transfer C -> A for 1500
    const net = computeNetBalancesByCurrency(
      [
        {
          currency: "USD",
          payers: [{ userId: "A", paidCents: 3000 }],
          shares: [
            { userId: "A", owedCents: 1500 },
            { userId: "B", owedCents: 1500 },
          ],
        },
        {
          currency: "USD",
          payers: [{ userId: "B", paidCents: 3000 }],
          shares: [
            { userId: "B", owedCents: 1500 },
            { userId: "C", owedCents: 1500 },
          ],
        },
      ],
      [],
    );
    const transfers = simplifyDebts(net);
    expect(transfers).toEqual([
      { fromUserId: "C", toUserId: "A", currency: "USD", amountCents: 1500 },
    ]);
  });

  it("zeroes balances after a settlement and isolates currencies", () => {
    const net = computeNetBalancesByCurrency(
      [
        {
          currency: "INR",
          payers: [{ userId: "A", paidCents: 20000 }],
          shares: [
            { userId: "A", owedCents: 10000 },
            { userId: "B", owedCents: 10000 },
          ],
        },
        {
          currency: "USD",
          payers: [{ userId: "B", paidCents: 5000 }],
          shares: [
            { userId: "A", owedCents: 2500 },
            { userId: "B", owedCents: 2500 },
          ],
        },
      ],
      [
        {
          currency: "INR",
          fromUserId: "B",
          toUserId: "A",
          amountCents: 10000,
        },
      ],
    );
    const transfers = simplifyDebts(net);
    expect(transfers).toEqual([
      { fromUserId: "A", toUserId: "B", currency: "USD", amountCents: 2500 },
    ]);
  });
});

describe("pairwiseDebts (simplify off)", () => {
  // A paid 30 split A/B/C; B paid 30 split A/B/C. Simplified: C owes A 10 and
  // B 10 only. Pairwise: C owes A 10, C owes B 10, A and B cancel out.
  const exp = (payer: string) => ({
    currency: "INR",
    payers: [{ userId: payer, paidCents: 3000 }],
    shares: ["a", "b", "c"].map((u) => ({ userId: u, owedCents: 1000 })),
  });

  it("keeps each pair's own debt and nets a pair to one line", () => {
    const t = pairwiseDebts([exp("a"), exp("b")] as never, []);
    expect(t).toEqual([
      { fromUserId: "c", toUserId: "a", currency: "INR", amountCents: 1000 },
      { fromUserId: "c", toUserId: "b", currency: "INR", amountCents: 1000 },
    ]);
  });

  it("does not reroute debts the way simplification does", () => {
    // A paid 20 for B; B paid 20 for C. Simplified: C owes A 20. Pairwise: B owes A, C owes B.
    const e1 = { currency: "INR", payers: [{ userId: "a", paidCents: 2000 }], shares: [{ userId: "b", owedCents: 2000 }] };
    const e2 = { currency: "INR", payers: [{ userId: "b", paidCents: 2000 }], shares: [{ userId: "c", owedCents: 2000 }] };
    expect(pairwiseDebts([e1, e2] as never, [])).toEqual([
      { fromUserId: "b", toUserId: "a", currency: "INR", amountCents: 2000 },
      { fromUserId: "c", toUserId: "b", currency: "INR", amountCents: 2000 },
    ]);
    const net = computeNetBalancesByCurrency([e1, e2] as never, []);
    expect(simplifyDebts(net)).toEqual([{ fromUserId: "c", toUserId: "a", currency: "INR", amountCents: 2000 }]);
  });

  it("pays a pair down with a settlement", () => {
    const e1 = { currency: "INR", payers: [{ userId: "a", paidCents: 2000 }], shares: [{ userId: "b", owedCents: 2000 }] };
    const st = { currency: "INR", fromUserId: "b", toUserId: "a", amountCents: 500 };
    expect(pairwiseDebts([e1] as never, [st] as never)).toEqual([
      { fromUserId: "b", toUserId: "a", currency: "INR", amountCents: 1500 },
    ]);
  });
});
