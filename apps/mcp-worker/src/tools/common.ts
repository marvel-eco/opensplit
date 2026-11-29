// What the splits tools share: ids, the API's paths, and who is who.

import { z } from "zod";
import type { OrgBalancesResponse, SplitExpense, SplitGroup, ListSplitFriendsResponse } from "@saas/contracts/splits";
import type { EdgeError } from "../edge.js";
import { money } from "../format.js";
import { edge, type ToolContext } from "./types.js";

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export const orgId = () =>
  z.string().regex(ID_RE).describe("The workspace (organization) id from list_organizations; the personal workspace is usually the one");
export const groupId = () => z.string().regex(ID_RE).describe("A group's id from list_groups");
export const expenseId = () => z.string().regex(ID_RE).describe("An expense's id from search_expenses or get_activity");
export const userId = () => z.string().regex(ID_RE).describe("A person's id (usr_…) from get_group or list_friends");
export const isoDate = () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");
export const cents = (what: string) =>
  z.number().int().min(0).max(1_000_000_000).describe(`${what}, in cents (minor units: $12.50 is 1250, ₹3,200 is 320000)`);

/** /v1/organizations/{orgId}/splits */
export function splitsPath(org: string, rest = ""): string {
  return `/v1/organizations/${encodeURIComponent(org)}/splits${rest}`;
}

export function read<T>(ctx: ToolContext, path: string, query?: Record<string, string | number | undefined>) {
  return edge<T>(ctx, { method: "GET", path, ...(query ? { query } : {}) });
}

/** Who is who in a workspace: the person themself ("You"), their friends, and the members of the groups loaded. */
export interface Directory {
  me: string;
  names: Map<string, string>;
  balances: OrgBalancesResponse;
}

export async function directory(ctx: ToolContext, org: string, groups: SplitGroup[] = []): Promise<Directory | EdgeError> {
  const res = await read<OrgBalancesResponse>(ctx, splitsPath(org, "/balances"));
  if (!res.ok) return res;
  const names = new Map<string, string>();
  for (const g of groups) for (const m of g.members) names.set(m.userId, m.displayName);
  for (const f of res.data.friends) names.set(f.userId, f.displayName);
  names.set(res.data.actorUserId, "You");
  return { me: res.data.actorUserId, names, balances: res.data };
}

/** The people the person may put on an expense with no group: themself and their friends. */
export async function friendIds(ctx: ToolContext, org: string, dir: Directory): Promise<Set<string> | EdgeError> {
  const ids = new Set<string>([dir.me, ...dir.balances.friends.map((f) => f.userId)]);
  const res = await read<ListSplitFriendsResponse>(ctx, splitsPath(org, "/friends"));
  if (!res.ok) return res;
  for (const f of res.data.friends) {
    ids.add(f.userId);
    if (!dir.names.has(f.userId)) dir.names.set(f.userId, f.displayName);
  }
  return ids;
}

export function nameOf(dir: Pick<Directory, "names">, id: string): string {
  return dir.names.get(id) ?? "Someone";
}

/** One expense, compactly, as the person sees it. */
export function expenseRow(e: SplitExpense, dir: Directory) {
  const mine = e.shares.find((s) => s.userId === dir.me)?.owedCents ?? 0;
  const paid = e.payers.find((p) => p.userId === dir.me)?.paidCents ?? 0;
  const net = paid - mine;
  return {
    id: e.id,
    groupId: e.groupId,
    description: e.description,
    category: e.category,
    total: money(e.amountCents, e.currency),
    date: e.expenseDate,
    method: e.splitMethod,
    paidBy: e.payers.map((p) => `${nameOf(dir, p.userId)} ${money(p.paidCents, e.currency)}`),
    yourShare: money(mine, e.currency),
    you: net === 0 ? (mine === 0 && paid === 0 ? "not involved" : "even") : net > 0 ? `lent ${money(net, e.currency)}` : `borrowed ${money(-net, e.currency)}`,
    ...(e.notes ? { notes: e.notes } : {}),
    ...(e.commentCount ? { comments: e.commentCount } : {}),
  };
}

/** Balances per currency in words, from the person's side: positive is owed to them. */
export function balanceWords(list: Array<{ currency: string; amountCents: number }>, who = "you"): string[] {
  return list
    .filter((b) => b.amountCents !== 0)
    .map((b) => (b.amountCents > 0 ? `${who} get back ${money(b.amountCents, b.currency)}` : `${who} owe ${money(-b.amountCents, b.currency)}`));
}
