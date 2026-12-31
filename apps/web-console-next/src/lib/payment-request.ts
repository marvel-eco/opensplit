import type { SplitPairSum, SplitPaymentRequestKind } from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";

/** The words and sums of a payment request (PQ-2, PQ-3): the link page and the card say the same. */

/** Google Pay takes a QR code from a saved picture only up to this much, so above it the UPI ID comes first. */
export const QR_FIRST_UP_TO_CENTS = 2_000_00;

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name;

export interface SumLine {
  label: string;
  /** Ready to show, with "− " in front of what comes off. */
  value: string;
  /** The last line: what this request is for. */
  total?: boolean;
}

export interface SumInput {
  kind: SplitPaymentRequestKind;
  /** What the request is for; may be part of the balance. */
  amountCents: number;
  sum: SplitPairSum;
  /** Who shared it, and who it is for. */
  from: string;
  to: string;
  /** Speak to the person it is for ("You paid for Nila"), as the link page does. */
  toYou?: boolean;
}

/**
 * How the amount adds up, line by line. Read top to bottom it always comes to
 * the balance: what was evened out through other people in a group has a line
 * of its own, and so does the balance when the request is for part of it.
 */
export function sumLines({ kind, amountCents, sum, from, to, toYou = false }: SumInput): SumLine[] {
  const a = firstName(from);
  const b = toYou ? "you" : firstName(to);
  const B = toYou ? "You" : b;
  const s = toYou ? "" : "s";
  // Everything from the side of whoever is owed: the sharer for "ask", the friend for "sent".
  const dir = kind === "ask" ? 1 : -1;
  const lines: SumLine[] = [];
  const add = (label: string, cents: number) => {
    if (cents === 0) return;
    const minus = cents < 0;
    // The first line stands on its own; what follows is added or taken off.
    lines.push({ label, value: `${minus ? "− " : lines.length ? "+ " : ""}${formatCents(Math.abs(cents), sum.currency)}` });
  };
  const forFriend = () => add(`${a} paid for ${b}`, dir * sum.lentCents);
  const forSharer = () => add(`${B} paid for ${a}`, -dir * sum.borrowedCents);
  if (kind === "ask") {
    forFriend();
    forSharer();
  } else {
    forSharer();
    forFriend();
  }
  // Paid by whoever owes now: it comes off. Paid the other way: it adds to what is owed.
  const paid = -dir * sum.settledCents;
  add(paid < 0 ? "Already settled" : kind === "ask" ? `${a} already paid ${b}` : `${B} already paid ${a}`, paid);
  add("Evened out with the group", dir * sum.evenedCents);

  const balance = dir * sum.balanceCents;
  if (balance > 0 && balance !== amountCents) {
    lines.push({ label: kind === "ask" ? `${B} owe${s} in all` : `${a} owes ${b} in all`, value: formatCents(balance, sum.currency) });
  }
  lines.push({
    label: kind === "ask" ? `${B} pay${s} ${a}` : `${a} sent ${b}`,
    value: formatCents(amountCents, sum.currency),
    total: true,
  });
  return lines;
}

/** "7 expenses, ₹11,430.00 in all" */
export function expensesLine(sum: Pick<SplitPairSum, "expenseCount" | "expenseTotalCents" | "currency">): string {
  const n = sum.expenseCount;
  return `${n} expense${n === 1 ? "" : "s"}, ${formatCents(sum.expenseTotalCents, sum.currency)} in all`;
}

/** Cents from what somebody typed ("1,200.50"), or null when it isn't an amount. */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[,\s₹]/g, "");
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents > 0 ? cents : null;
}
