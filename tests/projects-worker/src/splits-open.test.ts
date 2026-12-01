import {
  computeExpenseSplit,
  computeNetBalancesByCurrency,
  pairwiseDebts,
  simplifyDebts,
} from "../../../apps/projects-worker/src/splits/math.js";

describe("Open splits — partial allocation & balance exclusion", () => {
  it("allows partial/unassigned shares when allowPartial is true, and rejects when false", () => {
    const partialExact = computeExpenseSplit(
      81000,
      "exact",
      [
        { userId: "usr_noah", exactCents: 24000 },
        { userId: "usr_gijo", exactCents: 16000 },
      ],
      undefined,
      "usr_noah",
      { allowPartial: true },
    );
    expect(partialExact.ok).toBe(true);
    if (partialExact.ok) {
      expect(partialExact.shares).toEqual([
        { userId: "usr_gijo", owedCents: 16000, shareInput: "16000" },
        { userId: "usr_noah", owedCents: 24000, shareInput: "24000" },
      ]);
    }

    const strictExact = computeExpenseSplit(
      81000,
      "exact",
      [
        { userId: "usr_noah", exactCents: 24000 },
        { userId: "usr_gijo", exactCents: 16000 },
      ],
      undefined,
      "usr_noah",
      { allowPartial: false },
    );
    expect(strictExact.ok).toBe(false);

    const emptyOpen = computeExpenseSplit(50000, "equal", [], undefined, "usr_noah", { allowPartial: true });
    expect(emptyOpen.ok).toBe(true);
    if (emptyOpen.ok) {
      expect(emptyOpen.shares).toEqual([]);
    }
  });

  it("excludes status='open' expenses from net, simplified, and pairwise balances until finalized", () => {
    const finalizedExpense = {
      currency: "INR",
      status: "finalized" as const,
      payers: [{ userId: "usr_gijo", paidCents: 21200 }],
      shares: [
        { userId: "usr_me", owedCents: 5300 },
        { userId: "usr_gijo", owedCents: 15900 },
      ],
    };
    const openExpense = {
      currency: "INR",
      status: "open" as const,
      payers: [{ userId: "usr_noah", paidCents: 81000 }],
      shares: [
        { userId: "usr_me", owedCents: 40500 },
        { userId: "usr_noah", owedCents: 40500 },
      ],
    };

    const netWhileOpen = computeNetBalancesByCurrency([finalizedExpense, openExpense], []);
    expect(netWhileOpen.get("INR")?.get("usr_me")).toBe(-5300);
    expect(netWhileOpen.get("INR")?.get("usr_noah")).toBeUndefined();

    const simplifiedWhileOpen = simplifyDebts(netWhileOpen);
    expect(simplifiedWhileOpen).toEqual([
      { fromUserId: "usr_me", toUserId: "usr_gijo", currency: "INR", amountCents: 5300 },
    ]);

    const pairwiseWhileOpen = pairwiseDebts([finalizedExpense, openExpense], []);
    expect(pairwiseWhileOpen).toEqual([
      { fromUserId: "usr_me", toUserId: "usr_gijo", currency: "INR", amountCents: 5300 },
    ]);

    // Once finalized, it immediately affects balances
    const netAfterFinalize = computeNetBalancesByCurrency(
      [finalizedExpense, { ...openExpense, status: "finalized" }],
      [],
    );
    expect(netAfterFinalize.get("INR")?.get("usr_me")).toBe(-45800);
    expect(netAfterFinalize.get("INR")?.get("usr_noah")).toBe(40500);
  });
});
