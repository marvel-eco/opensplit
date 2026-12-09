import { evalAmount, sanitizeAmountInput } from "@/lib/amount-expr";

describe("evalAmount", () => {
  it("reads a plain amount", () => {
    expect(evalAmount("450")).toEqual({ cents: 45000, isSum: false });
    expect(evalAmount("12.5")).toEqual({ cents: 1250, isSum: false });
    expect(evalAmount(".5")).toEqual({ cents: 50, isSum: false });
  });

  it("adds, subtracts, multiplies and divides", () => {
    expect(evalAmount("450+80")).toEqual({ cents: 53000, isSum: true });
    expect(evalAmount("1000−150")).toEqual({ cents: 85000, isSum: true });
    expect(evalAmount("3×120")).toEqual({ cents: 36000, isSum: true });
    expect(evalAmount("1200÷3")).toEqual({ cents: 40000, isSum: true });
  });

  it("takes keyboard operators too", () => {
    expect(evalAmount("1200/3").cents).toBe(40000);
    expect(evalAmount("3*120").cents).toBe(36000);
    expect(evalAmount("3x120").cents).toBe(36000);
    expect(evalAmount("1000-150").cents).toBe(85000);
  });

  it("does × and ÷ before + and −", () => {
    expect(evalAmount("100+2×50").cents).toBe(20000);
    expect(evalAmount("100−90÷3").cents).toBe(7000);
  });

  it("rounds to the cent", () => {
    expect(evalAmount("100÷3").cents).toBe(3333);
    expect(evalAmount("0.1+0.2").cents).toBe(30);
  });

  it("ignores a trailing operator while the next number is typed", () => {
    expect(evalAmount("450+")).toEqual({ cents: 45000, isSum: false });
  });

  it("gives 0 for nothing, nonsense, zero division and negative results", () => {
    expect(evalAmount("").cents).toBe(0);
    expect(evalAmount("abc").cents).toBe(0);
    expect(evalAmount("5÷0").cents).toBe(0);
    expect(evalAmount("5−9").cents).toBe(0);
    expect(evalAmount("1.2.3").cents).toBe(0);
  });
});

describe("sanitizeAmountInput", () => {
  it("keeps digits, the point and the four operators", () => {
    expect(sanitizeAmountInput("4a5 0,+8b0")).toBe("450+80");
  });

  it("shows keyboard operators as the keys on screen", () => {
    expect(sanitizeAmountInput("3*4/2-1")).toBe("3×4÷2−1");
  });

  it("drops a leading operator and lets a second operator replace the first", () => {
    expect(sanitizeAmountInput("+5")).toBe("5");
    expect(sanitizeAmountInput("5+×3")).toBe("5×3");
  });
});
