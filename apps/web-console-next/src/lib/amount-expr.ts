/**
 * Sums in the amount field: "450+80", "1200÷3", "3×120−50".
 *
 * The field keeps what was typed; `evalAmount` gives the money it stands for.
 * Multiplication and division bind tighter than plus and minus; there are no
 * brackets. A trailing operator ("450+") is ignored, so the amount stays live
 * while the next number is being typed.
 */

const PRETTY: Record<string, string> = { "*": "×", x: "×", X: "×", "/": "÷", "-": "−" };
const ASCII: Record<string, string> = { "×": "*", x: "*", X: "*", "÷": "/", "−": "-" };

/** What the amount field may hold: digits, a decimal point and + − × ÷. */
export function sanitizeAmountInput(raw: string): string {
  let out = "";
  for (const ch of raw) {
    const c = PRETTY[ch] ?? ch;
    if (/[0-9.]/.test(c)) out += c;
    else if ("+−×÷".includes(c)) {
      // No leading operator, and a second operator replaces the first.
      if (out === "") continue;
      out = "+−×÷".includes(out.at(-1)!) ? out.slice(0, -1) + c : out + c;
    }
  }
  return out;
}

export interface AmountValue {
  /** The amount in cents; 0 when the text is not a positive amount. */
  cents: number;
  /** True when the text is a sum, not a plain number. */
  isSum: boolean;
}

export function evalAmount(input: string): AmountValue {
  let s = "";
  for (const ch of input.replace(/\s+/g, "")) s += ASCII[ch] ?? ch;
  s = s.replace(/[+\-*/]+$/, "");
  if (s === "") return { cents: 0, isSum: false };

  const tokens = s.match(/\d+\.?\d*|\.\d+|[+\-*/]/g);
  if (!tokens || tokens.join("") !== s) return { cents: 0, isSum: false };
  const isSum = tokens.length > 1;
  // Numbers and operators must alternate, starting and ending on a number.
  if (tokens.length % 2 === 0) return { cents: 0, isSum };

  const nums: number[] = [];
  const ops: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (i % 2 === 0) {
      const n = Number.parseFloat(t);
      if (!Number.isFinite(n)) return { cents: 0, isSum };
      nums.push(n);
    } else {
      if (!"+-*/".includes(t)) return { cents: 0, isSum };
      ops.push(t);
    }
  }

  // × and ÷ first, then + and −, left to right.
  const terms: number[] = [nums[0]!];
  const signs: number[] = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!;
    const n = nums[i + 1]!;
    if (op === "*") terms[terms.length - 1]! *= n;
    else if (op === "/") {
      if (n === 0) return { cents: 0, isSum };
      terms[terms.length - 1]! /= n;
    } else {
      signs.push(op === "+" ? 1 : -1);
      terms.push(n);
    }
  }
  let total = terms[0]!;
  for (let i = 1; i < terms.length; i++) total += signs[i - 1]! * terms[i]!;

  const cents = Math.round(total * 100);
  return { cents: Number.isFinite(cents) && cents > 0 ? cents : 0, isSum };
}
