/**
 * SplitEco's sums: who owes what of an expense, and what that comes to. The
 * server and the website both run this file, so a balance the website shows
 * while a split is still saving is the one the server gives (SV-2).
 */
import type {
  SplitExpensePayer,
  SplitExpenseShare,
  SplitExpenseStatus,
  SplitMethod,
  SplitParticipantInput,
  SimplifiedTransfer,
} from "./splits.js";

export interface SplitComputationResult {
  ok: true;
  payers: SplitExpensePayer[];
  shares: SplitExpenseShare[];
  primaryPayerUserId: string;
}

export interface SplitComputationError {
  ok: false;
  field: string;
  message: string;
}

/**
 * Computes exact integer-cent payers and shares for an expense.
 * Guarantees:
 *   sum(payers.paidCents) === amountCents
 *   sum(shares.owedCents) === amountCents
 * Remainder cents from division are deterministically assigned +1 cent to the
 * first R participants sorted lexicographically by userId.
 */
export interface ComputeSplitOptions {
  /** When true (Open splits), allows empty participants and partial/unassigned totals. */
  allowPartial?: boolean;
}

export function computeExpenseSplit(
  amountCents: number,
  splitMethod: SplitMethod,
  participants: SplitParticipantInput[],
  payersInput?: SplitExpensePayer[],
  paidByUserId?: string,
  options?: ComputeSplitOptions,
): SplitComputationResult | SplitComputationError {
  const allowPartial = options?.allowPartial === true;
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    return {
      ok: false,
      field: "amountCents",
      message: "Amount must be a positive integer in minor units (cents)",
    };
  }

  if (!Array.isArray(participants) || (!allowPartial && participants.length === 0)) {
    return {
      ok: false,
      field: "participants",
      message: "At least one participant is required",
    };
  }

  // Deduplicate check
  const seenUsers = new Set<string>();
  for (const p of participants) {
    if (!p.userId || typeof p.userId !== "string") {
      return { ok: false, field: "participants", message: "Each participant must have a userId" };
    }
    if (seenUsers.has(p.userId)) {
      return {
        ok: false,
        field: "participants",
        message: `Duplicate participant userId: ${p.userId}`,
      };
    }
    seenUsers.add(p.userId);
  }

  // Normalize payers
  let payers: SplitExpensePayer[];
  if (payersInput && payersInput.length > 0) {
    for (const p of payersInput) {
      if (!p.userId || !Number.isInteger(p.paidCents) || p.paidCents < 0) {
        return {
          ok: false,
          field: "payers",
          message: "Each payer must have a userId and non-negative integer paidCents",
        };
      }
    }
    const payerSum = payersInput.reduce((acc, p) => acc + p.paidCents, 0);
    if (payerSum !== amountCents) {
      return {
        ok: false,
        field: "payers",
        message: `Payer totals (${payerSum}) must equal expense amount (${amountCents})`,
      };
    }
    payers = payersInput.filter((p) => p.paidCents > 0);
  } else if (paidByUserId) {
    payers = [{ userId: paidByUserId, paidCents: amountCents }];
  } else {
    return {
      ok: false,
      field: "paidByUserId",
      message: "Either paidByUserId or payers must be provided",
    };
  }

  const primaryPayerUserId =
    payers.slice().sort((a, b) => b.paidCents - a.paidCents)[0]!.userId;

  // Deterministic ordering for remainder cent distribution
  const sorted = [...participants].sort((a, b) => a.userId.localeCompare(b.userId));

  let shares: SplitExpenseShare[] = [];

  if (sorted.length === 0 && allowPartial) {
    return { ok: true, payers, shares, primaryPayerUserId };
  }

  if (splitMethod === "equal") {
    const n = sorted.length;
    const base = Math.floor(amountCents / n);
    const remainder = amountCents - base * n;
    shares = sorted.map((p, idx) => ({
      userId: p.userId,
      owedCents: base + (idx < remainder ? 1 : 0),
      shareInput: "1",
    }));
  } else if (splitMethod === "exact") {
    let sum = 0;
    for (const p of sorted) {
      if (!Number.isInteger(p.exactCents) || (p.exactCents ?? -1) < 0) {
        return {
          ok: false,
          field: "participants",
          message: `Exact split requires non-negative integer exactCents for ${p.userId}`,
        };
      }
      sum += p.exactCents!;
    }
    if (!allowPartial && sum !== amountCents) {
      return {
        ok: false,
        field: "participants",
        message: `Exact split totals (${sum}) must equal expense amount (${amountCents})`,
      };
    }
    shares = sorted.map((p) => ({
      userId: p.userId,
      owedCents: p.exactCents!,
      shareInput: String(p.exactCents!),
    }));
  } else if (splitMethod === "percentage") {
    // Convert percentages to integer basis points (100.00% = 10000 bps)
    const bpsList: Array<{ userId: string; bps: number; raw: number }> = [];
    let totalBps = 0;
    for (const p of sorted) {
      const pct = p.percentage;
      if (typeof pct !== "number" || !Number.isFinite(pct) || pct < 0) {
        return {
          ok: false,
          field: "participants",
          message: `Percentage split requires non-negative percentage for ${p.userId}`,
        };
      }
      const bps = Math.round(pct * 100);
      totalBps += bps;
      bpsList.push({ userId: p.userId, bps, raw: pct });
    }
    if (!allowPartial && totalBps !== 10000) {
      return {
        ok: false,
        field: "participants",
        message: `Percentages must sum to 100% (got ${(totalBps / 100).toFixed(2)}%)`,
      };
    }
    if (allowPartial && totalBps !== 10000) {
      shares = bpsList.map((b) => ({
        userId: b.userId,
        owedCents: Math.round((amountCents * b.bps) / 10000),
        shareInput: String(b.raw),
      }));
    } else {
      const allocated = allocateByWeights(
        amountCents,
        bpsList.map((b) => ({ userId: b.userId, weight: b.bps })),
      );
      shares = bpsList.map((b, idx) => ({
        userId: b.userId,
        owedCents: allocated[idx]!,
        shareInput: String(b.raw),
      }));
    }
  } else if (splitMethod === "shares") {
    const weights: Array<{ userId: string; weight: number; raw: number }> = [];
    let totalWeight = 0;
    for (const p of sorted) {
      const s = p.shares;
      if (typeof s !== "number" || !Number.isFinite(s) || s < 0) {
        return {
          ok: false,
          field: "participants",
          message: `Shares split requires non-negative shares weight for ${p.userId}`,
        };
      }
      // Scale by 1000 to support up to 3 decimal share weights cleanly in integer math
      const scaled = Math.round(s * 1000);
      totalWeight += scaled;
      weights.push({ userId: p.userId, weight: scaled, raw: s });
    }
    if (totalWeight <= 0) {
      return {
        ok: false,
        field: "participants",
        message: "Total shares must be greater than zero",
      };
    }
    const allocated = allocateByWeights(
      amountCents,
      weights.map((w) => ({ userId: w.userId, weight: w.weight })),
    );
    shares = weights.map((w, idx) => ({
      userId: w.userId,
      owedCents: allocated[idx]!,
      shareInput: String(w.raw),
    }));
  } else if (splitMethod === "itemized") {
    let sum = 0;
    const perUser: Array<{ userId: string; owedCents: number; items: Array<{ label: string; amountCents: number }> }> = [];
    for (const p of sorted) {
      const items = p.items ?? [];
      let userSum = 0;
      for (const item of items) {
        if (!Number.isInteger(item.amountCents) || item.amountCents < 0) {
          return {
            ok: false,
            field: "participants",
            message: `Itemized amounts must be non-negative integers for ${p.userId}`,
          };
        }
        userSum += item.amountCents;
      }
      sum += userSum;
      perUser.push({ userId: p.userId, owedCents: userSum, items });
    }
    if (!allowPartial && sum !== amountCents) {
      return {
        ok: false,
        field: "participants",
        message: `Itemized totals (${sum}) must equal expense amount (${amountCents})`,
      };
    }
    shares = perUser.map((u) => ({
      userId: u.userId,
      owedCents: u.owedCents,
      shareInput: JSON.stringify(u.items),
    }));
  } else {
    return {
      ok: false,
      field: "splitMethod",
      message: `Unsupported split method: ${String(splitMethod)}`,
    };
  }

  return { ok: true, payers, shares, primaryPayerUserId };
}

/**
 * Largest-remainder (Hamilton) integer cent allocation with lexicographic tie-breaking.
 * Guarantees sum(result) === totalCents.
 */
function allocateByWeights(
  totalCents: number,
  entries: Array<{ userId: string; weight: number }>,
): number[] {
  const totalWeight = entries.reduce((acc, e) => acc + e.weight, 0);
  if (totalWeight <= 0) return entries.map(() => 0);

  const floors = entries.map((e, index) => {
    const numerator = totalCents * e.weight;
    const floor = Math.floor(numerator / totalWeight);
    const remainder = numerator - floor * totalWeight;
    return { index, userId: e.userId, floor, remainder };
  });

  let remaining = totalCents - floors.reduce((acc, f) => acc + f.floor, 0);

  // Distribute remaining cents to largest fractional remainders first, tie-broken by userId
  const order = [...floors].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.userId.localeCompare(b.userId);
  });

  const result = floors.map((f) => f.floor);
  for (let i = 0; i < remaining; i++) {
    const target = order[i % order.length]!;
    result[target.index] = (result[target.index] ?? 0) + 1;
  }
  return result;
}

export interface LedgerEntryForBalance {
  currency: string;
  status?: SplitExpenseStatus;
  payers: SplitExpensePayer[];
  shares: Array<{ userId: string; owedCents: number }>;
}

export interface SettlementForBalance {
  currency: string;
  fromUserId: string;
  toUserId: string;
  amountCents: number;
}

/**
 * Computes per-currency net balances for every user.
 * net > 0 => user is owed money (creditor)
 * net < 0 => user owes money (debtor)
 * Invariant: for every currency, sum(net) === 0.
 */
export function computeNetBalancesByCurrency(
  expenses: LedgerEntryForBalance[],
  settlements: SettlementForBalance[],
): Map<string, Map<string, number>> {
  const byCurrency = new Map<string, Map<string, number>>();

  const addDelta = (currency: string, userId: string, delta: number) => {
    let users = byCurrency.get(currency);
    if (!users) {
      users = new Map<string, number>();
      byCurrency.set(currency, users);
    }
    users.set(userId, (users.get(userId) ?? 0) + delta);
  };

  for (const exp of expenses) {
    if (exp.status === "open") continue;
    for (const p of exp.payers) {
      addDelta(exp.currency, p.userId, p.paidCents);
    }
    for (const s of exp.shares) {
      addDelta(exp.currency, s.userId, -s.owedCents);
    }
  }

  for (const st of settlements) {
    // fromUserId paid toUserId, so fromUserId's net balance increases and toUserId's decreases
    addDelta(st.currency, st.fromUserId, st.amountCents);
    addDelta(st.currency, st.toUserId, -st.amountCents);
  }

  return byCurrency;
}

/**
 * Greedy min-cash-flow debt simplification per currency.
 * Reduces up to N(N-1)/2 bilateral debts to at most N-1 transfers while
 * preserving every participant's exact net balance.
 */
export function simplifyDebts(
  netBalancesByCurrency: Map<string, Map<string, number>>,
): SimplifiedTransfer[] {
  const transfers: SimplifiedTransfer[] = [];

  const currencies = [...netBalancesByCurrency.keys()].sort();
  for (const currency of currencies) {
    const userMap = netBalancesByCurrency.get(currency)!;
    const creditors: Array<{ userId: string; amount: number }> = [];
    const debtors: Array<{ userId: string; amount: number }> = [];

    for (const [userId, net] of userMap.entries()) {
      if (net > 0) creditors.push({ userId, amount: net });
      else if (net < 0) debtors.push({ userId, amount: -net });
    }

    // Sort descending by amount, tie-broken deterministically by userId
    const sortDesc = (a: { userId: string; amount: number }, b: { userId: string; amount: number }) =>
      b.amount !== a.amount ? b.amount - a.amount : a.userId.localeCompare(b.userId);

    while (creditors.length > 0 && debtors.length > 0) {
      creditors.sort(sortDesc);
      debtors.sort(sortDesc);

      const creditor = creditors[0]!;
      const debtor = debtors[0]!;
      const transferAmount = Math.min(creditor.amount, debtor.amount);

      if (transferAmount > 0) {
        transfers.push({
          fromUserId: debtor.userId,
          toUserId: creditor.userId,
          currency,
          amountCents: transferAmount,
        });
      }

      creditor.amount -= transferAmount;
      debtor.amount -= transferAmount;

      if (creditor.amount === 0) creditors.shift();
      if (debtor.amount === 0) debtors.shift();
    }
  }

  return transfers;
}

/**
 * Who owes whom without simplification: every sharer owes each payer of an
 * expense their share (split across payers in proportion to what each paid),
 * settlements pay a pair down, and each pair nets to one transfer per currency.
 * Used when a group turns "Simplify debts" off.
 */
export function pairwiseDebts(
  expenses: LedgerEntryForBalance[],
  settlements: SettlementForBalance[],
): SimplifiedTransfer[] {
  // owed.get(currency).get("debtor\u0000creditor") = cents
  const owed = new Map<string, Map<string, number>>();
  const add = (currency: string, from: string, to: string, cents: number) => {
    if (from === to || cents === 0) return;
    let m = owed.get(currency);
    if (!m) owed.set(currency, (m = new Map()));
    const k = `${from}\u0000${to}`;
    m.set(k, (m.get(k) ?? 0) + cents);
  };

  for (const exp of expenses) {
    if (exp.status === "open") continue;
    const payers = exp.payers.filter((p) => p.paidCents > 0);
    const paidTotal = payers.reduce((s, p) => s + p.paidCents, 0);
    if (paidTotal <= 0) continue;
    for (const s of exp.shares) {
      if (s.owedCents <= 0) continue;
      let left = s.owedCents;
      payers.forEach((p, i) => {
        const part = i === payers.length - 1 ? left : Math.round((s.owedCents * p.paidCents) / paidTotal);
        left -= part;
        add(exp.currency, s.userId, p.userId, part);
      });
    }
  }
  for (const st of settlements) add(st.currency, st.toUserId, st.fromUserId, st.amountCents);

  const transfers: SimplifiedTransfer[] = [];
  for (const currency of [...owed.keys()].sort()) {
    const m = owed.get(currency)!;
    const seen = new Set<string>();
    for (const k of [...m.keys()].sort()) {
      const [a, b] = k.split("\u0000") as [string, string];
      const pair = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      const net = (m.get(`${a}\u0000${b}`) ?? 0) - (m.get(`${b}\u0000${a}`) ?? 0);
      if (net > 0) transfers.push({ fromUserId: a, toUserId: b, currency, amountCents: net });
      else if (net < 0) transfers.push({ fromUserId: b, toUserId: a, currency, amountCents: -net });
    }
  }
  return transfers;
}

type Ledger = Pick<LedgerEntryForBalance, "payers" | "shares">;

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
