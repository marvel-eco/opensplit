import type { SimplifiedTransfer } from "@saas/contracts/splits";

export interface Money {
  currency: string;
  amountCents: number;
}

/** Someone who owes you in a group (PQ-6). */
export interface Ower {
  userId: string;
  name: string;
  /** What they owe you in this group: the largest first, one for each currency. */
  owes: Money[];
  /** Has an account, so a reminder reaches them in SplitEco. */
  joined: boolean;
  /**
   * What a card would ask for. A card shows everything between two people, so
   * it's null when your other groups cancel out what they owe you here.
   */
  ask: Money | null;
}

/**
 * Who a group's "Remind everyone" is for: only people who pay you in the
 * group's payments, so it always agrees with the group's Balances. `youOwe`
 * names the people you pay instead.
 */
export function owersInGroup(input: {
  transfers: readonly SimplifiedTransfer[];
  me: string;
  nameOf: (userId: string) => string;
  /** What someone owes you over all, by currency; null when it isn't known. */
  overall: (userId: string) => readonly Money[] | null;
}): { owers: Ower[]; youOwe: string[] } {
  const byPerson = new Map<string, Money[]>();
  const youOwe = new Set<string>();
  for (const t of input.transfers) {
    if (t.amountCents <= 0) continue;
    if (t.toUserId === input.me) {
      const list = byPerson.get(t.fromUserId) ?? [];
      const same = list.find((m) => m.currency === t.currency);
      if (same) same.amountCents += t.amountCents;
      else list.push({ currency: t.currency, amountCents: t.amountCents });
      byPerson.set(t.fromUserId, list);
    } else if (t.fromUserId === input.me) youOwe.add(t.toUserId);
  }
  const owers = [...byPerson].map(([userId, owes]) => {
    const all = input.overall(userId);
    owes.sort((a, b) => b.amountCents - a.amountCents);
    return {
      userId,
      name: input.nameOf(userId),
      owes,
      joined: !userId.startsWith("frn_"),
      ask: (all ? owes.find((m) => all.some((o) => o.currency === m.currency && o.amountCents > 0)) : owes[0]) ?? null,
    };
  });
  // People a tap reaches come first, then the ones you send a card to.
  owers.sort((a, b) => Number(b.joined) - Number(a.joined) || a.name.localeCompare(b.name));
  return { owers, youOwe: [...youOwe].filter((id) => !byPerson.has(id)).map(input.nameOf) };
}

/** "Asha", "Asha and Ben", "Asha, Ben and Meera", "Asha, Ben and 3 others". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length <= 3) return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;
}
