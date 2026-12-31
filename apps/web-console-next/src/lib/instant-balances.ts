import type { CurrencyAmount, GroupBalancesResponse, OrgBalancesResponse, SplitExpense } from "@saas/contracts/splits";
import { pairwiseDebts, simplifyDebts } from "@saas/contracts/splits-math";

/**
 * The balances with splits that are still saving added in (SV-2). Every sum is
 * the server's own (splits-math), so what shows at once is what the server
 * says a moment later. Where the server's answer lacks what a sum needs, that
 * figure is left as it was rather than guessed.
 */

const plus = (list: readonly CurrencyAmount[], currency: string, cents: number, keepZero = false): CurrencyAmount[] => {
  const at = list.findIndex((b) => b.currency === currency);
  const out = at < 0 ? [...list, { currency, amountCents: cents }] : list.map((b, i) => (i === at ? { ...b, amountCents: b.amountCents + cents } : b));
  return keepZero ? out : out.filter((b) => b.amountCents !== 0);
};

/** What each person on it paid less their share. */
function netsOf(e: Pick<SplitExpense, "payers" | "shares">): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of e.payers) out.set(p.userId, (out.get(p.userId) ?? 0) + p.paidCents);
  for (const s of e.shares) out.set(s.userId, (out.get(s.userId) ?? 0) - s.owedCents);
  return out;
}

export function addToBalances(base: OrgBalancesResponse, waiting: readonly SplitExpense[]): OrgBalancesResponse {
  if (waiting.length === 0) return base;
  const me = base.actorUserId;
  let overallBalances = base.overallBalances;
  let groups = base.groups;
  for (const e of waiting) {
    const mine = netsOf(e).get(me) ?? 0;
    overallBalances = plus(overallBalances, e.currency, mine);
    groups = groups.map((g) =>
      g.groupId === e.groupId
        ? { ...g, actorBalances: plus(g.actorBalances, e.currency, mine), totalSpent: plus(g.totalSpent, e.currency, e.amountCents, true) }
        : g,
    );
  }
  if (!base.nets) return { ...base, overallBalances, groups };

  const nets = new Map<string, Map<string, number>>();
  const add = (currency: string, userId: string, cents: number) => {
    const m = nets.get(currency) ?? nets.set(currency, new Map()).get(currency)!;
    m.set(userId, (m.get(userId) ?? 0) + cents);
  };
  for (const n of base.nets) add(n.currency, n.userId, n.amountCents);
  for (const e of waiting) for (const [userId, cents] of netsOf(e)) add(e.currency, userId, cents);

  const between = new Map<string, CurrencyAmount[]>();
  let youOwe: CurrencyAmount[] = [];
  let youAreOwed: CurrencyAmount[] = [];
  for (const t of simplifyDebts(nets)) {
    if (t.fromUserId !== me && t.toUserId !== me) continue;
    const owed = t.toUserId === me;
    const other = owed ? t.fromUserId : t.toUserId;
    between.set(other, plus(between.get(other) ?? [], t.currency, owed ? t.amountCents : -t.amountCents));
    if (owed) youAreOwed = plus(youAreOwed, t.currency, t.amountCents);
    else youOwe = plus(youOwe, t.currency, t.amountCents);
  }
  return {
    ...base,
    nets: [...nets].flatMap(([currency, m]) => [...m].filter(([, c]) => c !== 0).map(([userId, amountCents]) => ({ userId, currency, amountCents }))),
    overallBalances,
    youOwe,
    youAreOwed,
    groups,
    friends: base.friends.map((f) => ({ ...f, netBalances: between.get(f.userId) ?? [] })),
  };
}

export function addToGroupBalances(base: GroupBalancesResponse, waiting: readonly SplitExpense[]): GroupBalancesResponse {
  const here = waiting.filter((e) => e.groupId === base.groupId);
  if (here.length === 0) return base;
  let members = base.members;
  let totalSpent = base.totalSpent;
  for (const e of here) {
    const nets = netsOf(e);
    members = members.map((m) => (nets.get(m.userId) ? { ...m, balances: plus(m.balances, e.currency, nets.get(m.userId)!) } : m));
    totalSpent = plus(totalSpent, e.currency, e.amountCents, true);
  }
  let transfers;
  if (base.simplifyDebts) {
    const nets = new Map<string, Map<string, number>>();
    for (const m of members) {
      for (const b of m.balances) (nets.get(b.currency) ?? nets.set(b.currency, new Map()).get(b.currency)!).set(m.userId, b.amountCents);
    }
    transfers = simplifyDebts(nets);
  } else {
    // Each pair's debt so far, as if it were one expense, plus the new ones.
    transfers = pairwiseDebts(
      [
        ...base.transfers.map((t) => ({
          currency: t.currency,
          payers: [{ userId: t.toUserId, paidCents: t.amountCents }],
          shares: [{ userId: t.fromUserId, owedCents: t.amountCents, shareInput: null }],
        })),
        ...here,
      ],
      [],
    );
  }
  return { ...base, members, totalSpent, transfers };
}
