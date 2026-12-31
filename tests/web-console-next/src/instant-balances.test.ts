import type { GroupBalancesResponse, OrgBalancesResponse, SplitExpense } from "@saas/contracts/splits";
import { computeNetBalancesByCurrency, pairwiseDebts, simplifyDebts } from "@saas/contracts/splits-math";
import { addToBalances, addToGroupBalances } from "@/lib/instant-balances";

/** The balances at once must be the ones the server gives a moment later, so the reference here is the server's own sums. */
const PEOPLE = ["me", "asha", "ben", "chitra", "dev"];
const rnd = (() => {
  let a = 7;
  return () => {
    a = (a * 48271) % 2147483647;
    return a / 2147483647;
  };
})();
const pick = <T,>(l: readonly T[]) => l[Math.floor(rnd() * l.length)]!;

function expense(i: number): SplitExpense {
  const on = PEOPLE.filter(() => rnd() < 0.6);
  const who = on.length ? on : ["me"];
  const owed = who.map(() => 1 + Math.floor(rnd() * 5000));
  const amountCents = owed.reduce((a, c) => a + c, 0);
  const first = 1 + Math.floor(rnd() * (amountCents - 1 || 1));
  const [p1, p2] = [pick(PEOPLE), pick(PEOPLE)];
  const payers = p1 === p2 || first >= amountCents ? [{ userId: p1, paidCents: amountCents }] : [{ userId: p1, paidCents: first }, { userId: p2, paidCents: amountCents - first }];
  return {
    id: `e${i}`, groupId: pick([null, "g1", "g2"]), currency: pick(["INR", "INR", "USD"]), amountCents, payers,
    shares: who.map((userId, k) => ({ userId, owedCents: owed[k]!, shareInput: null })), status: "finalized", deletedAt: null,
  } as unknown as SplitExpense;
}
const payment = () => ({ currency: "INR", fromUserId: "me", toUserId: pick(["asha", "ben"]), amountCents: 1 + Math.floor(rnd() * 900), groupId: "g1" });

const sorted = <T,>(l: T[]) => [...l].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

/** As GET /splits/balances works it out. */
function org(expenses: SplitExpense[], paid: ReturnType<typeof payment>[]): OrgBalancesResponse {
  const nets = computeNetBalancesByCurrency(expenses, paid);
  const between = new Map<string, Array<{ currency: string; amountCents: number }>>();
  for (const t of simplifyDebts(nets)) {
    if (t.toUserId === "me") between.set(t.fromUserId, [...(between.get(t.fromUserId) ?? []), { currency: t.currency, amountCents: t.amountCents }]);
    if (t.fromUserId === "me") between.set(t.toUserId, [...(between.get(t.toUserId) ?? []), { currency: t.currency, amountCents: -t.amountCents }]);
  }
  const mine = (list: SplitExpense[], pays: typeof paid) =>
    [...computeNetBalancesByCurrency(list, pays)].flatMap(([currency, m]) => (m.get("me") ? [{ currency, amountCents: m.get("me")! }] : []));
  const totals = (sign: 1 | -1) => {
    const t = new Map<string, number>();
    for (const l of between.values()) for (const b of l) if (b.amountCents * sign > 0) t.set(b.currency, (t.get(b.currency) ?? 0) + b.amountCents * sign);
    return [...t].map(([currency, amountCents]) => ({ currency, amountCents }));
  };
  return {
    actorUserId: "me",
    nets: [...nets].flatMap(([currency, m]) => [...m].filter(([, c]) => c !== 0).map(([userId, amountCents]) => ({ userId, currency, amountCents }))),
    overallBalances: mine(expenses, paid),
    youOwe: totals(-1),
    youAreOwed: totals(1),
    friends: PEOPLE.slice(1).map((userId) => ({ userId, netBalances: between.get(userId) ?? [] })),
    groups: ["g1", "g2"].map((groupId) => {
      const here = expenses.filter((e) => e.groupId === groupId);
      const spent = new Map<string, number>();
      for (const e of here) spent.set(e.currency, (spent.get(e.currency) ?? 0) + e.amountCents);
      return { groupId, actorBalances: mine(here, paid.filter((p) => p.groupId === groupId)), totalSpent: [...spent].map(([currency, amountCents]) => ({ currency, amountCents })) };
    }),
  } as unknown as OrgBalancesResponse;
}
const tidy = (b: OrgBalancesResponse) => ({
  ...b,
  nets: sorted(b.nets ?? []),
  overallBalances: sorted(b.overallBalances),
  youOwe: sorted(b.youOwe),
  youAreOwed: sorted(b.youAreOwed),
  friends: b.friends.map((f) => ({ ...f, netBalances: sorted(f.netBalances) })),
  groups: b.groups.map((g) => ({ ...g, actorBalances: sorted(g.actorBalances), totalSpent: sorted(g.totalSpent) })),
});

/** As GET /splits/groups/:id/balances works it out. */
function group(expenses: SplitExpense[], paid: ReturnType<typeof payment>[], simplify: boolean): GroupBalancesResponse {
  const nets = computeNetBalancesByCurrency(expenses, paid);
  const spent = new Map<string, number>();
  for (const e of expenses) spent.set(e.currency, (spent.get(e.currency) ?? 0) + e.amountCents);
  return {
    groupId: "g1",
    simplifyDebts: simplify,
    members: PEOPLE.map((userId) => ({ userId, balances: [...nets].flatMap(([currency, m]) => (m.get(userId) ? [{ currency, amountCents: m.get(userId)! }] : [])) })),
    transfers: simplify ? simplifyDebts(nets) : pairwiseDebts(expenses, paid),
    totalSpent: [...spent].map(([currency, amountCents]) => ({ currency, amountCents })),
  } as unknown as GroupBalancesResponse;
}

const ROUNDS = Array.from({ length: 60 }, (_, i) => i);

describe("Home's balances with a split that is still saving", () => {
  it("are the ones the server gives once it has it", () => {
    for (const r of ROUNDS) {
      const before = Array.from({ length: Math.floor(rnd() * 8) }, (_, i) => expense(i));
      const paid = Array.from({ length: Math.floor(rnd() * 3) }, payment);
      const saving = Array.from({ length: 1 + (r % 3) }, (_, i) => expense(100 + i));
      expect(tidy(addToBalances(org(before, paid), saving))).toEqual(tidy(org([...before, ...saving], paid)));
    }
  });

  it("leaves a person's amount alone when the server didn't send the nets", () => {
    const { nets: _nets, ...base } = org([expense(1), expense(2)], []);
    void _nets;
    const add = { ...expense(3), currency: "EUR", amountCents: 900, payers: [{ userId: "me", paidCents: 900 }], shares: [{ userId: "asha", owedCents: 900, shareInput: null }] };
    const next = addToBalances(base as OrgBalancesResponse, [add]);
    expect(next.friends).toBe(base.friends);
    expect(next.overallBalances).toEqual([...base.overallBalances, { currency: "EUR", amountCents: 900 }]);
  });

  it("is the same object when nothing is saving", () => {
    const base = org([expense(1)], []);
    expect(addToBalances(base, [])).toBe(base);
  });
});

describe("a group's balances with a split that is still saving", () => {
  it.each([true, false])("are the ones the server gives, simplify debts %p", (simplify) => {
    for (const r of ROUNDS) {
      const inGroup = (i: number) => ({ ...expense(i), groupId: "g1" });
      const before = Array.from({ length: Math.floor(rnd() * 8) }, (_, i) => inGroup(i));
      const paid = Array.from({ length: Math.floor(rnd() * 3) }, payment);
      const saving = Array.from({ length: 1 + (r % 3) }, (_, i) => inGroup(100 + i));
      const got = addToGroupBalances(group(before, paid, simplify), [...saving, { ...expense(999), groupId: "g2" }]);
      const want = group([...before, ...saving], paid, simplify);
      const flat = (g: GroupBalancesResponse) => ({ ...g, transfers: sorted(g.transfers), totalSpent: sorted(g.totalSpent), members: g.members.map((m) => ({ ...m, balances: sorted(m.balances) })) });
      expect(flat(got)).toEqual(flat(want));
    }
  });
});
