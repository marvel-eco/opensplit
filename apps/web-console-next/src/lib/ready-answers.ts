import type { SplitExpense, SplitExpenseCategory, SplitGroup } from "@saas/contracts/splits";

/**
 * AP-1: who an expense is with. Add expense starts in the right place, offers
 * up to four ready answers from your own past splits, and offers the groups the
 * picked people share. Nothing here picks for you. The phone apps repeat these
 * rules: apps/native/shared/ready-answers.json holds the worked examples.
 */
export type AnswerGroup = Pick<SplitGroup, "id" | "name" | "type"> & {
  archivedAt?: string | null;
  members: ReadonlyArray<{ userId: string }>;
};
export type AnswerExpense = Pick<SplitExpense, "id" | "groupId" | "description" | "category" | "createdBy" | "createdAt" | "deletedAt"> & {
  payers: ReadonlyArray<{ userId: string }>;
  shares: ReadonlyArray<{ userId: string }>;
};
export interface Named {
  userId: string;
  displayName: string;
}

/** Why something is suggested. `at` is when that split was added. */
export type Why =
  | { kind: "last"; at: string }
  | { kind: "people"; description: string; at: string }
  | { kind: "category"; category: SplitExpenseCategory }
  | { kind: "before"; at: string }
  | { kind: "personal" };
export type Answer = { groupId: string; why: Why } | { people: string[]; why: Why } | { personal: true; why: Why };

/** Groups you can split in: not Personal, not archived, and with somebody else in them. */
export function splitGroups<G extends AnswerGroup>(groups: readonly G[], me: string): G[] {
  return groups.filter((g) => g.type !== "personal" && !g.archivedAt && g.members.some((m) => m.userId !== me));
}

/** Newest first; two in the same moment keep one order. */
const newestFirst = (a: AnswerExpense, b: AnswerExpense) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);

/** Everyone else in an expense, whether they owe or paid, by id. */
export function othersIn(e: Pick<AnswerExpense, "payers" | "shares">, me: string): string[] {
  return [...new Set([...e.shares, ...e.payers].map((x) => x.userId))].filter((id) => id !== me).sort();
}

/**
 * Up to four, each a whole choice, from the expenses you added yourself: the
 * group you used last; the people you last split with outside a group; the group
 * you add this category to most, or else the one you used before the last; and
 * Personal. One with nothing behind it is left out. `known` leaves out people
 * who can't be picked any more.
 */
export function readyAnswers(
  expenses: readonly AnswerExpense[],
  groups: readonly AnswerGroup[],
  me: string,
  category: SplitExpenseCategory,
  known: (userId: string) => boolean = () => true,
): Answer[] {
  const open = new Set(splitGroups(groups, me).map((g) => g.id));
  const mine = expenses.filter((e) => e.createdBy === me && !e.deletedAt).sort(newestFirst);
  const inGroup = mine.filter((e) => e.groupId && open.has(e.groupId));
  const out: Answer[] = [];

  const last = inGroup[0];
  if (last) out.push({ groupId: last.groupId!, why: { kind: "last", at: last.createdAt } });

  const loose = mine.find((e) => {
    if (e.groupId) return false;
    const who = othersIn(e, me);
    return who.length > 0 && who.every(known);
  });
  if (loose) out.push({ people: othersIn(loose, me), why: { kind: "people", description: loose.description, at: loose.createdAt } });

  const rest = inGroup.filter((e) => e.groupId !== last!.groupId);
  // "General" is what an expense is before anything says otherwise, so it says nothing about a group.
  const counts = new Map<string, number>();
  if (category !== "general") for (const e of rest) if (e.category === category) counts.set(e.groupId!, (counts.get(e.groupId!) ?? 0) + 1);
  // Ties go to the group used more recently, which comes first in the map.
  const fits = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (fits) out.push({ groupId: fits[0], why: { kind: "category", category } });
  else if (rest[0]) out.push({ groupId: rest[0].groupId!, why: { kind: "before", at: rest[0].createdAt } });

  out.push({ personal: true, why: { kind: "personal" } });
  return out;
}

/** When each group was last used by you: later is larger. */
function lastUse(expenses: readonly AnswerExpense[], me: string): Map<string, string> {
  const at = new Map<string, string>();
  for (const e of expenses) if (e.groupId && e.createdBy === me && !e.deletedAt && e.createdAt > (at.get(e.groupId) ?? "")) at.set(e.groupId, e.createdAt);
  return at;
}

/**
 * The groups all these people are in: a group of exactly them first, then the
 * one used last, then the smallest, then by name.
 */
export function sharedGroups<G extends AnswerGroup>(people: readonly string[], groups: readonly G[], expenses: readonly AnswerExpense[], me: string): G[] {
  if (people.length === 0) return [];
  const used = lastUse(expenses, me);
  const size = (g: G) => g.members.filter((m) => m.userId !== me).length;
  return splitGroups(groups, me)
    .filter((g) => people.every((p) => g.members.some((m) => m.userId === p)))
    .sort(
      (a, b) =>
        Number(size(b) === people.length) - Number(size(a) === people.length) ||
        (used.get(b.id) ?? "").localeCompare(used.get(a.id) ?? "") ||
        size(a) - size(b) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
}

/** Whom a group adds to the people already picked. */
export function groupAdds(group: AnswerGroup, people: readonly string[], me: string): string[] {
  return group.members.map((m) => m.userId).filter((id) => id !== me && !people.includes(id));
}

/** Up to `max` others who share the most groups with the picked people. */
export function oftenWith(people: readonly string[], groups: readonly AnswerGroup[], me: string, max: number): Array<{ userId: string; groups: number }> {
  const n = new Map<string, number>();
  for (const g of splitGroups(groups, me)) {
    if (!g.members.some((m) => people.includes(m.userId))) continue;
    for (const m of g.members) if (m.userId !== me && !people.includes(m.userId)) n.set(m.userId, (n.get(m.userId) ?? 0) + 1);
  }
  return [...n]
    .map(([userId, count]) => ({ userId, groups: count }))
    .sort((a, b) => b.groups - a.groups || a.userId.localeCompare(b.userId))
    .slice(0, max);
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** 0: starts with it, 1: a word in it does, 2: it is somewhere inside, null: no. */
function rank(name: string, q: string): number | null {
  const n = plain(name);
  if (n.startsWith(q)) return 0;
  if (n.split(/[\s\-_.]+/).some((w) => w.startsWith(q))) return 1;
  return n.includes(q) ? 2 : null;
}
function best<T>(list: readonly T[], name: (t: T) => string, q: string): T[] {
  return list
    .flatMap((t) => {
      const r = rank(name(t), q);
      return r === null ? [] : [{ t, r }];
    })
    .sort((a, b) => a.r - b.r || name(a.t).localeCompare(name(b.t)))
    .map((x) => x.t);
}

export interface Found<P extends Named, G extends AnswerGroup> {
  people: P[];
  groups: G[];
  /** Whose shared groups to list under the matches: the one person found, or everyone named in "Asha and Ben". */
  of: string[];
}

/** What a typed name finds: at most five, people and groups together. "Asha and Ben" finds both people. */
export function findAnswers<P extends Named, G extends AnswerGroup>(query: string, people: readonly P[], groups: readonly G[], me: string): Found<P, G> {
  const q = plain(query);
  if (!q) return { people: [], groups: [], of: [] };
  const open = splitGroups(groups, me);

  const parts = q.split(/\s*(?:,|&|\+|\band\b)\s*/).filter(Boolean);
  if (parts.length > 1) {
    const each = parts.map((part) => best(people, (p) => p.displayName, part)[0]);
    const all = [...new Set(each)];
    if (all.length > 1 && all.every((p) => p)) return { people: all as P[], groups: best(open, (g) => g.name, q).slice(0, Math.max(0, 5 - all.length)), of: (all as P[]).map((p) => p.userId) };
  }

  const ps = best(people, (p) => p.displayName, q);
  const gs = best(open, (g) => g.name, q);
  const shown = ps.slice(0, Math.max(3, 5 - gs.length));
  return { people: shown, groups: gs.slice(0, 5 - shown.length), of: ps.length === 1 ? [ps[0]!.userId] : [] };
}

/** Where the last split went. Kept in memory only: a reload starts on Personal again. */
export interface LastSplit {
  at: number;
  groupId: string | null;
  people: string[];
}
export interface Start {
  /** A group (also Personal's own), or null. */
  groupId: string | null;
  people: string[];
  /** It is where the split before this one went. */
  same: boolean;
}
export const SAME_PLACE_MS = 10 * 60_000;

/**
 * Where Add expense starts. A group's page is that group and a person's page
 * that person. Anywhere else it is Personal, or for ten minutes after a split
 * the same place as that split.
 */
export function startPlace(page: { groupId: string | null; friendId: string | null }, last: LastSplit | null, now: number): Start {
  if (page.groupId) return { groupId: page.groupId, people: [], same: false };
  if (page.friendId) return { groupId: null, people: [page.friendId], same: false };
  const age = last ? now - last.at : Infinity;
  if (last && age >= 0 && age < SAME_PLACE_MS && (last.groupId || last.people.length > 0)) return { groupId: last.groupId, people: last.people, same: true };
  return { groupId: null, people: [], same: false };
}

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;
/** "Asha", "Asha and Ben", "Asha, Ben and Chitra". */
export function andList(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
/** "Asha", "Asha and Ben", "Asha and 2 others", by first names. */
export function shortNames(names: readonly string[]): string {
  return names.length <= 2 ? andList(names.map(first)) : `${first(names[0]!)} and ${names.length - 1} others`;
}

export interface Destination {
  box: string;
  line: string;
  /** On the Save button. */
  save: string;
}
/**
 * Where it goes, said three times: in the box, on the line under it and on Save.
 * `out` are the names left out of a group's split; `people` those picked without a group.
 */
export function destination(to: { group: { name: string; personal: boolean; size: number } | null; out?: readonly string[]; people: readonly string[]; same?: boolean }): Destination {
  const { group, people, out = [], same = false } = to;
  const say = (box: string, line: string, save: string) => ({ box, line: same ? `Same as your last split · ${line}` : line[0]!.toUpperCase() + line.slice(1), save });
  if (group?.personal || (!group && people.length === 0)) return { box: "Personal", line: "Only you see it", save: "Save to Personal" };
  if (!group) return say(`With ${shortNames(people)}`, `${people.length + 1} people, no group`, `Save with ${shortNames(people)}`);
  const n = group.size - out.length;
  return say(out.length > 0 ? `${group.name} without ${shortNames(out)}` : group.name, `${n} ${n === 1 ? "person" : "people"}`, `Save to ${group.name}`);
}
