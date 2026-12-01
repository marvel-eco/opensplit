// splits.read: what the person can look at. None of these changes anything,
// and settle_up_link makes no call at all: it only answers a link into the app.

import { consoleOrigin } from "../env.js";
import { z } from "zod";
import type { ListOrganizationsResponse } from "@saas/contracts/membership";
import type {
  GroupBalancesResponse,
  ListSplitActivityResponse,
  ListSplitCommentsResponse,
  ListSplitExpensesResponse,
  ListSplitGroupsResponse,
  SplitExpense,
  SplitExpenseResponse,
  SplitGroupResponse,
} from "@saas/contracts/splits";
import { listNames, money, monthOf, plural, previousMonth } from "../format.js";
import {
  balanceWords,
  directory,
  expenseId,
  expenseRow,
  groupId,
  isoDate,
  nameOf,
  orgId,
  read,
  splitsPath,
  userId,
} from "./common.js";
import { defineTool, isEdgeError, type ToolContext } from "./types.js";

export const listOrganizations = defineTool({
  name: "list_organizations",
  scope: "splits.read",
  title: "List workspaces",
  description:
    "The person's OpenSplit workspaces (organizations) with ids. Every other tool needs an orgId: call this first. The personal workspace is usually the one.",
  readOnly: true,
  inputSchema: {},
  async run(_args, ctx) {
    const res = await read<ListOrganizationsResponse>(ctx, "/v1/organizations");
    if (!res.ok) return res;
    const organizations = res.data.organizations.map((o) => ({ id: o.id, name: o.name, slug: o.slug }));
    return {
      summary: organizations.length === 0 ? "No workspaces yet." : `${plural(organizations.length, "workspace")}: ${listNames(organizations.map((o) => o.name), 8)}.`,
      data: { organizations },
    };
  },
});

export const listGroups = defineTool({
  name: "list_groups",
  scope: "splits.read",
  title: "List groups",
  description: "The person's groups in a workspace (trips, homes, couples) with ids, currency, members and their balance in each.",
  readOnly: true,
  inputSchema: { orgId: orgId() },
  async run(args, ctx) {
    const res = await read<ListSplitGroupsResponse>(ctx, splitsPath(args.orgId, "/groups"));
    if (!res.ok) return res;
    const dir = await directory(ctx, args.orgId, res.data.groups);
    if (isEdgeError(dir)) return dir;
    const mine = new Map(dir.balances.groups.map((g) => [g.groupId, g.actorBalances]));
    const groups = res.data.groups
      .filter((g) => g.archivedAt === null)
      .map((g) => ({
        id: g.id,
        name: g.name,
        type: g.type,
        currency: g.defaultCurrency,
        members: g.members.map((m) => ({ id: m.userId, name: nameOf(dir, m.userId) })),
        yourBalance: balanceWords(mine.get(g.id) ?? []).join("; ") || "settled",
      }));
    return {
      summary: groups.length === 0 ? "No groups yet." : `${plural(groups.length, "group")}: ${listNames(groups.map((g) => g.name), 8)}.`,
      data: { groups },
    };
  },
});

export const getGroup = defineTool({
  name: "get_group",
  scope: "splits.read",
  title: "Group details",
  description: "One group: its members (with ids for drafting), each member's balance, the payments that would settle it, and the total spent.",
  readOnly: true,
  inputSchema: { orgId: orgId(), groupId: groupId() },
  async run(args, ctx) {
    const g = await read<SplitGroupResponse>(ctx, splitsPath(args.orgId, `/groups/${encodeURIComponent(args.groupId)}`));
    if (!g.ok) return g;
    const b = await read<GroupBalancesResponse>(ctx, splitsPath(args.orgId, `/groups/${encodeURIComponent(args.groupId)}/balances`));
    if (!b.ok) return b;
    const dir = await directory(ctx, args.orgId, [g.data.group]);
    if (isEdgeError(dir)) return dir;
    const group = g.data.group;
    const members = group.members.map((m) => ({
      id: m.userId,
      name: nameOf(dir, m.userId),
      role: m.role,
      balance:
        (b.data.members.find((x) => x.userId === m.userId)?.balances ?? [])
          .filter((x) => x.amountCents !== 0)
          .map((x) => (x.amountCents > 0 ? `gets back ${money(x.amountCents, x.currency)}` : `owes ${money(-x.amountCents, x.currency)}`))
          .join("; ") || "settled",
    }));
    const settle = b.data.transfers.map((t) => ({ from: nameOf(dir, t.fromUserId), to: nameOf(dir, t.toUserId), amount: money(t.amountCents, t.currency) }));
    const mine = members.find((m) => m.id === dir.me)?.balance ?? "not a member";
    return {
      summary: `${group.name}: ${plural(members.length, "member")}; you: ${mine}; ${plural(settle.length, "payment")} would settle it.`,
      data: {
        id: group.id,
        name: group.name,
        type: group.type,
        currency: group.defaultCurrency,
        members,
        settleUp: settle,
        totalSpent: b.data.totalSpent.map((t) => money(t.amountCents, t.currency)),
      },
    };
  },
});

export const listFriends = defineTool({
  name: "list_friends",
  scope: "splits.read",
  title: "List friends",
  description: "Everyone the person splits with in a workspace (friends and group-mates), with ids for drafting and what each owes or is owed.",
  readOnly: true,
  inputSchema: { orgId: orgId(), query: z.string().trim().max(80).optional().describe("Name contains this") },
  async run(args, ctx) {
    const dir = await directory(ctx, args.orgId);
    if (isEdgeError(dir)) return dir;
    const q = (args.query ?? "").toLowerCase();
    const friends = dir.balances.friends
      .filter((f) => f.userId !== dir.me && (!q || f.displayName.toLowerCase().includes(q)))
      .map((f) => ({
        id: f.userId,
        name: f.displayName,
        balance:
          f.netBalances
            .filter((n) => n.amountCents !== 0)
            .map((n) => (n.amountCents > 0 ? `owes you ${money(n.amountCents, n.currency)}` : `you owe ${money(-n.amountCents, n.currency)}`))
            .join("; ") || "settled",
        sharedGroups: f.sharedGroupIds,
      }));
    return {
      summary: friends.length === 0 ? "Nobody matches." : `${plural(friends.length, "person", "people")}: ${listNames(friends.map((f) => f.name), 8)}.`,
      data: { you: { id: dir.me }, friends },
    };
  },
});

export const getBalances = defineTool({
  name: "get_balances",
  scope: "splits.read",
  title: "Balances",
  description: "Who owes whom: the person's totals across the workspace with each friend and group, or (groupId) one group's balances and settle-up plan. Read only.",
  readOnly: true,
  inputSchema: { orgId: orgId(), groupId: groupId().optional() },
  async run(args, ctx) {
    if (args.groupId) return getGroup.run({ orgId: args.orgId, groupId: args.groupId }, ctx);
    const dir = await directory(ctx, args.orgId);
    if (isEdgeError(dir)) return dir;
    const d = dir.balances;
    const owed = d.youAreOwed.filter((x) => x.amountCents > 0).map((x) => money(x.amountCents, x.currency));
    const owe = d.youOwe.filter((x) => x.amountCents > 0).map((x) => money(Math.abs(x.amountCents), x.currency));
    const summary =
      owed.length === 0 && owe.length === 0
        ? "All settled up."
        : [owed.length > 0 ? `You're owed ${owed.join(" + ")}` : "", owe.length > 0 ? `you owe ${owe.join(" + ")}` : ""]
            .filter(Boolean)
            .join(" and ")
            .replace(/^you/, "You") + ".";
    return {
      summary,
      data: {
        overall: d.overallBalances.map((x) => money(x.amountCents, x.currency)),
        youAreOwed: owed,
        youOwe: owe,
        friends: d.friends
          .filter((f) => f.netBalances.some((n) => n.amountCents !== 0))
          .map((f) => ({
            id: f.userId,
            name: f.displayName,
            balance: f.netBalances
              .filter((n) => n.amountCents !== 0)
              .map((n) => (n.amountCents > 0 ? `owes you ${money(n.amountCents, n.currency)}` : `you owe ${money(-n.amountCents, n.currency)}`))
              .join("; "),
          })),
        groups: d.groups.map((g) => ({ id: g.groupId, name: g.name, you: balanceWords(g.actorBalances).join("; ") || "settled" })),
      },
    };
  },
});

/** Up to 250 current expenses, newest first (the API's most). */
async function loadExpenses(ctx: ToolContext, org: string, query: { groupId?: string | undefined; friendId?: string | undefined }) {
  return read<ListSplitExpensesResponse>(ctx, splitsPath(org, "/expenses"), { groupId: query.groupId, friendId: query.friendId, limit: 250 });
}

export const searchExpenses = defineTool({
  name: "search_expenses",
  scope: "splits.read",
  title: "Search expenses",
  description:
    "Finds current expenses, newest first: in one group or with one friend, by words in the description or notes, and in a date range. Gives the ids to look at, edit, delete or comment on.",
  readOnly: true,
  inputSchema: {
    orgId: orgId(),
    groupId: groupId().optional(),
    friendId: userId().optional().describe("Only expenses shared with this person"),
    text: z.string().trim().max(100).optional().describe('Words in the description or notes: "cab"'),
    from: isoDate().optional().describe("On or after this date (YYYY-MM-DD)"),
    to: isoDate().optional().describe("On or before this date (YYYY-MM-DD)"),
    limit: z.number().int().min(1).max(100).optional().describe("At most this many (default 20)"),
  },
  async run(args, ctx) {
    const res = await loadExpenses(ctx, args.orgId, { groupId: args.groupId, friendId: args.friendId });
    if (!res.ok) return res;
    const dir = await directory(ctx, args.orgId);
    if (isEdgeError(dir)) return dir;
    const words = (args.text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const matches = res.data.expenses.filter((e) => {
      if (args.from && e.expenseDate < args.from) return false;
      if (args.to && e.expenseDate > args.to) return false;
      const hay = `${e.description} ${e.notes ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    const limit = args.limit ?? 20;
    const expenses = matches.slice(0, limit).map((e) => expenseRow(e, dir));
    const more = matches.length > limit;
    return {
      summary:
        expenses.length === 0
          ? "No expenses match."
          : `${plural(expenses.length, "expense")}${more ? " (more not shown)" : ""}: ${listNames(expenses.map((e) => `${e.description} ${e.total}`))}.`,
      data: { expenses, more },
    };
  },
});

export const getExpense = defineTool({
  name: "get_expense",
  scope: "splits.read",
  title: "Expense details",
  description: "One expense in full: who paid, everyone's share, the split method, notes and its comments.",
  readOnly: true,
  inputSchema: { orgId: orgId(), expenseId: expenseId() },
  async run(args, ctx) {
    const path = splitsPath(args.orgId, `/expenses/${encodeURIComponent(args.expenseId)}`);
    const res = await read<SplitExpenseResponse>(ctx, path);
    if (!res.ok) return res;
    const comments = await read<ListSplitCommentsResponse>(ctx, `${path}/comments`);
    if (!comments.ok) return comments;
    const dir = await directory(ctx, args.orgId);
    if (isEdgeError(dir)) return dir;
    const e = res.data.expense;
    return {
      summary: `"${e.description}" on ${e.expenseDate}: ${money(e.amountCents, e.currency)}, split ${e.splitMethod}; ${plural(comments.data.comments.length, "comment")}.`,
      data: {
        ...expenseRow(e, dir),
        shares: e.shares.map((s) => ({ id: s.userId, name: nameOf(dir, s.userId), share: money(s.owedCents, e.currency) })),
        comments: comments.data.comments.map((c) => ({ id: c.id, by: c.authorName, at: c.createdAt, body: c.body })),
      },
    };
  },
});

export const getActivity = defineTool({
  name: "get_activity",
  scope: "splits.read",
  title: "Recent activity",
  description: "What happened lately in the workspace (expenses added, payments recorded, comments), newest first, with who did it.",
  readOnly: true,
  inputSchema: { orgId: orgId(), limit: z.number().int().min(1).max(50).optional().describe("At most this many (default 20)") },
  async run(args, ctx) {
    const res = await read<ListSplitActivityResponse>(ctx, splitsPath(args.orgId, "/activity"));
    if (!res.ok) return res;
    const items = res.data.items.slice(0, args.limit ?? 20).map((i) => ({
      kind: i.kind,
      at: i.createdAt,
      by: i.actorName,
      title: i.title,
      detail: i.subtitle,
      ...(i.groupName ? { group: i.groupName } : {}),
      ...(i.amountCents !== null && i.currency ? { amount: money(i.amountCents, i.currency) } : {}),
      ...(i.expenseId ? { expenseId: i.expenseId } : {}),
    }));
    return { summary: items.length === 0 ? "Nothing has happened yet." : `${plural(items.length, "thing")}, newest first.`, data: { items } };
  },
});

/** The person's share of each expense in a month, by currency. */
export function insightsOf(expenses: SplitExpense[], me: string, month: string, currency?: string) {
  const counts = new Map<string, number>();
  for (const e of expenses) counts.set(e.currency, (counts.get(e.currency) ?? 0) + 1);
  const cur = currency ?? [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "USD";
  const last = previousMonth(month);
  let thisMonth = 0;
  let lastMonth = 0;
  let count = 0;
  const byCategory = new Map<string, number>();
  for (const e of expenses) {
    if (e.currency !== cur) continue;
    const share = e.shares.find((s) => s.userId === me)?.owedCents ?? 0;
    if (share === 0) continue;
    const m = e.expenseDate.slice(0, 7);
    if (m === month) {
      thisMonth += share;
      count += 1;
      byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + share);
    } else if (m === last) lastMonth += share;
  }
  const top = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  return { currency: cur, month, lastMonthLabel: last, thisMonth, lastMonth, count, top };
}

export const getInsights = defineTool({
  name: "get_insights",
  scope: "splits.read",
  title: "Spending insights",
  description:
    "The person's own share of spending this month against last month, and their top categories, worked out from their expenses (in one group, or the whole workspace).",
  readOnly: true,
  inputSchema: {
    orgId: orgId(),
    groupId: groupId().optional(),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().describe("YYYY-MM; this month when left out"),
    currency: z.string().regex(/^[A-Z]{3}$/).optional().describe("The currency to count; the one used most when left out"),
  },
  async run(args, ctx) {
    const res = await loadExpenses(ctx, args.orgId, { groupId: args.groupId });
    if (!res.ok) return res;
    const dir = await directory(ctx, args.orgId);
    if (isEdgeError(dir)) return dir;
    const i = insightsOf(res.data.expenses, dir.me, args.month ?? monthOf(ctx.now), args.currency);
    const change = i.thisMonth - i.lastMonth;
    const data = {
      month: i.month,
      currency: i.currency,
      yourShare: money(i.thisMonth, i.currency),
      lastMonth: money(i.lastMonth, i.currency),
      change: `${change >= 0 ? "+" : "−"}${money(Math.abs(change), i.currency)}`,
      expenses: i.count,
      topCategories: i.top.slice(0, 5).map(([category, c]) => ({ category, amount: money(c, i.currency) })),
      basedOn: "the latest 250 expenses",
    };
    return {
      summary: `${i.month}: your share ${data.yourShare} over ${plural(i.count, "expense")} (${i.lastMonthLabel}: ${data.lastMonth})${data.topCategories[0] ? `; most on ${data.topCategories[0].category}` : ""}.`,
      data,
    };
  },
});

export const settleUpLink = defineTool({
  name: "settle_up_link",
  scope: "splits.read",
  title: "Settle up (opens the app)",
  description:
    "Gives a link that opens OpenSplit where the person settles up. Assistants can't record payments: the person pays and records it in the app. Records nothing.",
  readOnly: true,
  inputSchema: { orgId: orgId(), groupId: groupId().optional(), friendId: userId().optional().describe("Who they want to settle with") },
  async run(args, ctx) {
    // Never a settlement route: at most the workspace list, for its slug in the link.
    const orgs = await read<ListOrganizationsResponse>(ctx, "/v1/organizations");
    if (!orgs.ok) return orgs;
    const org = orgs.data.organizations.find((o) => o.id === args.orgId);
    const origin = consoleOrigin(ctx.env);
    const url = new URL(`${origin}/orgs/${encodeURIComponent(org?.slug ?? args.orgId)}/splits`);
    if (args.groupId) url.searchParams.set("group", args.groupId);
    if (args.friendId) url.searchParams.set("friend", args.friendId);
    url.searchParams.set("settle", "1");
    return {
      summary: `Settling up happens in the OpenSplit app, so nothing gets marked paid by mistake: I can't record payments. This opens it: ${url.toString()}`,
      data: { url: url.toString(), recordsPayment: false },
    };
  },
});

export const READ_TOOLS = [
  listOrganizations,
  listGroups,
  getGroup,
  listFriends,
  getBalances,
  searchExpenses,
  getExpense,
  getActivity,
  getInsights,
  settleUpLink,
];
