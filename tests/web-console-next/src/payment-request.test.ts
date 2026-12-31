/** PQ-2: the words and sums on a payment request's link page, which the card (PQ-3) repeats. */
import type { SplitPairSum } from "@saas/contracts/splits";
import { expensesLine, parseAmount, sumLines, type SumInput } from "@web-console-next/lib/payment-request";

const pair = (over: Partial<SplitPairSum>): SplitPairSum => {
  const s = {
    currency: "INR",
    lentCents: 0,
    borrowedCents: 0,
    settledCents: 0,
    evenedCents: 0,
    expenseCount: 1,
    expenseTotalCents: 0,
    groups: [],
    withoutGroup: false,
    ...over,
  };
  return { ...s, balanceCents: s.lentCents - s.borrowedCents - s.settledCents + s.evenedCents };
};
const lines = (over: Partial<SumInput> & { sum: SplitPairSum }) =>
  sumLines({ kind: "ask", amountCents: Math.abs(over.sum.balanceCents), from: "Nila Menon", to: "Dev", ...over }).map((l) => `${l.label} ${l.value.replace(/\u00a0/g, " ")}`);

/** Reads a printed sum back: every line but the last, added up. */
const addsUp = (list: string[]) =>
  list.slice(0, -1).reduce((a, l) => a + (l.includes("− ") ? -1 : 1) * Number(l.replace(/.*₹/, "").replace(/,/g, "")), 0);

describe("how it adds up", () => {
  it("speaks about both people on the card, and to the friend on the link page", () => {
    const sum = pair({ lentCents: 201_300, borrowedCents: 108_000 });
    expect(lines({ sum })).toEqual(["Nila paid for Dev ₹2,013.00", "Dev paid for Nila − ₹1,080.00", "Dev pays Nila ₹933.00"]);
    expect(lines({ sum, toYou: true })).toEqual(["Nila paid for you ₹2,013.00", "You paid for Nila − ₹1,080.00", "You pay Nila ₹933.00"]);
  });

  it("turns round for money you sent", () => {
    const sum = pair({ lentCents: 20_000, borrowedCents: 70_000, settledCents: -10_000 });
    const l = lines({ sum, kind: "sent", toYou: true });
    expect(l).toEqual(["You paid for Nila ₹700.00", "Nila paid for you − ₹200.00", "Already settled − ₹100.00", "Nila sent you ₹400.00"]);
    expect(addsUp(l)).toBe(400);
  });

  it("has a line for what was evened out, and one for the whole when it asks for part", () => {
    const sum = pair({ lentCents: 50_000, settledCents: 5_000, evenedCents: -20_000 });
    const whole = lines({ sum });
    expect(whole).toEqual(["Nila paid for Dev ₹500.00", "Already settled − ₹50.00", "Evened out with the group − ₹200.00", "Dev pays Nila ₹250.00"]);
    expect(addsUp(whole)).toBe(250);
    expect(lines({ sum, amountCents: 10_000 }).slice(-2)).toEqual(["Dev owes in all ₹250.00", "Dev pays Nila ₹100.00"]);
    expect(lines({ sum, amountCents: 10_000, toYou: true }).slice(-2)).toEqual(["You owe in all ₹250.00", "You pay Nila ₹100.00"]);
  });

  it("says who paid when an earlier payment adds to what is owed", () => {
    expect(lines({ sum: pair({ lentCents: 10_000, settledCents: -5_000 }), toYou: true })).toEqual([
      "Nila paid for you ₹100.00",
      "Nila already paid you + ₹50.00",
      "You pay Nila ₹150.00",
    ]);
    expect(lines({ sum: pair({ borrowedCents: 10_000, settledCents: 5_000 }), kind: "sent", toYou: true })[1]).toBe("You already paid Nila + ₹50.00");
  });
});

it("counts the expenses", () => {
  expect(expensesLine({ expenseCount: 1, expenseTotalCents: 12_000, currency: "INR" })).toBe("1 expense, ₹120.00 in all");
  expect(expensesLine({ expenseCount: 7, expenseTotalCents: 12_000, currency: "INR" })).toMatch(/^7 expenses/);
});

it("reads an amount as people type it", () => {
  expect(["450", "1,200.50", " ₹ 90 ", "0.5"].map(parseAmount)).toEqual([45_000, 120_050, 9_000, 50]);
  expect(["", "0", "abc", "-5", "1.234", "1e9"].map(parseAmount)).toEqual([null, null, null, null, null, null]);
});
