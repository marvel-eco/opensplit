import type { SplitExpense, SplitSettlement } from "@saas/contracts/splits";

/**
 * "Why this amount?" — the expenses and payments behind one balance line.
 *
 * Mirrors the server's balance rules (apps/projects-worker/src/splits/math.ts):
 * open splits don't count; with Simplify debts off, each sharer owes every
 * payer of an expense their share in proportion to what that payer paid; with
 * it on, only each person's total (paid − share, after payments) matters.
 *
 * Every amount is from "your" side: positive is in your favour.
 */

export interface BreakdownRow {
  kind: "expense" | "payment" | "rest";
  id: string;
  /** YYYY-MM-DD, empty for the "rest" row. */
  date: string;
  label: string;
  cents: number;
  expense?: SplitExpense;
}

type Ledger = Pick<SplitExpense, "payers" | "shares">;

/** What `debtor` owes `creditor` from one expense, by the server's pairwise rule. */
export function owesFromExpense(exp: Ledger, debtor: string, creditor: string): number {
  if (debtor === creditor) return 0;
  const payers = exp.payers.filter((p) => p.paidCents > 0);
  const paidTotal = payers.reduce((s, p) => s + p.paidCents, 0);
  if (paidTotal <= 0) return 0;
  let owed = 0;
  for (const share of exp.shares) {
    if (share.userId !== debtor || share.owedCents <= 0) continue;
    let left = share.owedCents;
    payers.forEach((p, i) => {
      const part = i === payers.length - 1 ? left : Math.round((share.owedCents * p.paidCents) / paidTotal);
      left -= part;
      if (p.userId === creditor) owed += part;
    });
  }
  return owed;
}

/** One expense between two people: what they owe you minus what you owe them. */
export function pairEffect(exp: Ledger, me: string, other: string): number {
  return owesFromExpense(exp, other, me) - owesFromExpense(exp, me, other);
}

/** One expense against your total: what you paid minus your share. */
export function netEffect(exp: Ledger, me: string): number {
  const paid = exp.payers.reduce((s, p) => s + (p.userId === me ? p.paidCents : 0), 0);
  const owed = exp.shares.reduce((s, x) => s + (x.userId === me ? x.owedCents : 0), 0);
  return paid - owed;
}

export interface BreakdownInput {
  expenses: SplitExpense[];
  payments: SplitSettlement[];
  me: string;
  /** The other person on the line; null explains your total in the group instead. */
  other: string | null;
  currency: string;
  /** The balance being explained, from your side (negative when you owe). */
  expectedCents: number;
  /** True when the expense list may be cut short, so older ones are missing. */
  mayBeIncomplete: boolean;
  /** Names for payment rows ("You paid Sam"); without it they read "You paid" / "You received". */
  nameOf?: (userId: string) => string;
}

export interface Breakdown {
  rows: BreakdownRow[];
  totalCents: number;
}

export function balanceBreakdown(input: BreakdownInput): Breakdown {
  const { me, other, currency } = input;
  const rows: BreakdownRow[] = [];

  for (const e of input.expenses) {
    if (e.currency !== currency || e.status === "open" || e.deletedAt) continue;
    const cents = other ? pairEffect(e, me, other) : netEffect(e, me);
    if (cents === 0) continue;
    rows.push({ kind: "expense", id: e.id, date: e.expenseDate.slice(0, 10), label: e.description, cents, expense: e });
  }

  for (const p of input.payments) {
    if (p.currency !== currency) continue;
    const fromMe = p.fromUserId === me;
    const toMe = p.toUserId === me;
    if (!fromMe && !toMe) continue;
    if (other && p.fromUserId !== other && p.toUserId !== other) continue;
    // Paying someone moves your balance up; being paid moves it down.
    rows.push({
      kind: "payment",
      id: p.id,
      date: p.settledAt.slice(0, 10),
      label: input.nameOf
        ? fromMe
          ? `You paid ${input.nameOf(p.toUserId)}`
          : `${input.nameOf(p.fromUserId)} paid you`
        : fromMe
          ? "You paid"
          : "You received",
      cents: fromMe ? p.amountCents : -p.amountCents,
    });
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));

  const listed = rows.reduce((s, r) => s + r.cents, 0);
  const rest = input.expectedCents - listed;
  if (rest !== 0) {
    rows.push({
      kind: "rest",
      id: "rest",
      date: "",
      label: input.mayBeIncomplete ? "Older activity not listed here" : "Rounding",
      cents: rest,
    });
  }
  return { rows, totalCents: input.expectedCents };
}
