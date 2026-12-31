import type { SplitExpense, SplitSettlement } from "@saas/contracts/splits";
import { pairEffect } from "@/lib/balance-breakdown";

/** A person's page (UG-3): what the two of you share, and what each part adds to the balance between you. */

/** Both of you paid for it or have a share in it. */
export function bothIn(e: Pick<SplitExpense, "payers" | "shares">, me: string, other: string): boolean {
  const on = (id: string) => e.payers.some((p) => p.userId === id) || e.shares.some((s) => s.userId === id);
  return on(me) && on(other);
}

/** A payment from one of you to the other. */
export function betweenYou(p: Pick<SplitSettlement, "fromUserId" | "toUserId">, me: string, other: string): boolean {
  return (p.fromUserId === me && p.toUserId === other) || (p.fromUserId === other && p.toUserId === me);
}

interface Transfer {
  fromUserId: string;
  toUserId: string;
  currency: string;
  amountCents: number;
}

export interface PairLine {
  kind: "group" | "ungrouped" | "evened";
  /** The group's name; empty for the other two. */
  group: string;
  currency: string;
  /** From your side: positive when they owe you. */
  cents: number;
}

export interface PairInput {
  me: string;
  other: string;
  /** The balance shown on top, from your side. */
  net: ReadonlyArray<{ currency: string; amountCents: number }>;
  /** Each group you share; `transfers` is null until its balances have loaded. */
  groups: ReadonlyArray<{ name: string; transfers: readonly Transfer[] | null }>;
  expenses: readonly SplitExpense[];
  payments: readonly SplitSettlement[];
}

/**
 * The balance between you, part by part: one line per shared group, one for
 * everything without a group, and, when those don't add up to the balance, one
 * for the rest. There is a rest because the balance on top is worked out over
 * everyone you split with, in the fewest payments, so part of what is between
 * you two may be settled through somebody else.
 */
export function pairLines({ me, other, net, groups, expenses, payments }: PairInput): PairLine[] {
  const lines: PairLine[] = [];
  for (const g of groups) {
    for (const t of g.transfers ?? []) {
      if (!betweenYou(t, me, other)) continue;
      lines.push({ kind: "group", group: g.name, currency: t.currency, cents: t.toUserId === me ? t.amountCents : -t.amountCents });
    }
  }

  const loose = new Map<string, number>();
  const add = (currency: string, cents: number) => loose.set(currency, (loose.get(currency) ?? 0) + cents);
  for (const e of expenses) {
    if (!e.groupId && !e.deletedAt && e.status !== "open") add(e.currency, pairEffect(e, me, other));
  }
  for (const p of payments) {
    if (!p.groupId && betweenYou(p, me, other)) add(p.currency, p.fromUserId === me ? p.amountCents : -p.amountCents);
  }
  for (const [currency, cents] of loose) if (cents !== 0) lines.push({ kind: "ungrouped", group: "", currency, cents });

  if (groups.every((g) => g.transfers)) {
    const top = new Map(net.map((b) => [b.currency, b.amountCents] as const));
    for (const currency of new Set([...top.keys(), ...lines.map((l) => l.currency)])) {
      const listed = lines.reduce((a, l) => (l.currency === currency ? a + l.cents : a), 0);
      const rest = (top.get(currency) ?? 0) - listed;
      if (rest !== 0) lines.push({ kind: "evened", group: "", currency, cents: rest });
    }
  }
  return lines;
}

/** Where a line's amount comes from, after "Asha owes you ₹450 ". */
export function pairLineWhere(l: Pick<PairLine, "kind" | "group">): string {
  return l.kind === "group" ? `in “${l.group}”` : l.kind === "ungrouped" ? "without a group" : "after evening out with others";
}
