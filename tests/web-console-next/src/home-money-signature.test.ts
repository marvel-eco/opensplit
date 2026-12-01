import { moneyChanged, moneySignature } from "@web-console-next/components/splits/home-insights";

describe("Home only replays its chart when the money changed", () => {
  const balances = [
    { currency: "INR", amountCents: 12000 },
    { currency: "USD", amountCents: -500 },
  ];

  it("treats the same money as unchanged, whatever the order", () => {
    const a = moneySignature(balances, "INR", [0, 100, 250]);
    const b = moneySignature([...balances].reverse(), "INR", [0, 100, 250]);
    expect(moneyChanged(a, b)).toBe(false);
  });

  it("ignores zero balances", () => {
    const a = moneySignature(balances, "INR", [1]);
    const b = moneySignature([...balances, { currency: "EUR", amountCents: 0 }], "INR", [1]);
    expect(moneyChanged(a, b)).toBe(false);
  });

  it("animates the first visit, a balance change and a new expense", () => {
    const a = moneySignature(balances, "INR", [0, 100, 250]);
    expect(moneyChanged(null, a)).toBe(true);
    expect(moneyChanged(a, moneySignature([{ currency: "INR", amountCents: 9000 }, balances[1]!], "INR", [0, 100, 250]))).toBe(true);
    expect(moneyChanged(a, moneySignature(balances, "INR", [0, 100, 400]))).toBe(true);
    expect(moneyChanged(a, moneySignature(balances, "USD", [0, 100, 250]))).toBe(true);
  });
});
