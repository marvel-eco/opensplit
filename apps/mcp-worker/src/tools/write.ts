// splits.write: adding and changing expenses, never a payment.
//
//   - draft_expense and edit_expense DRAFT: they work out the split exactly as
//     projects-worker will store it (split-math.ts, itemized.ts), keep it in
//     MCP_OAUTH_KV under a `drf_` token for EXPENSE_DRAFT_TTL_SECONDS, and save
//     nothing;
//   - save_expense takes only a draft token, so nothing saves that the person
//     was not shown first;
//   - delete_expense (restorable) and restore_expense;
//   - add_comment.
//
// No tool here calls a settlement route, and api-edge refuses a delegated
// token every one of them anyway (apps/api-edge/src/delegation-scopes.ts).

import { consoleOrigin } from "../env.js";
import { z } from "zod";
import { EXPENSE_DRAFT_TTL_SECONDS } from "@saas/contracts/mcp-connect";
import type {
  CreateSplitExpenseRequest,
  SplitCommentResponse,
  SplitExpense,
  SplitExpenseCategory,
  SplitExpensePayer,
  SplitExpenseResponse,
  SplitGroup,
  SplitGroupResponse,
  SplitMethod,
  SplitParticipantInput,
  UpdateSplitExpenseRequest,
} from "@saas/contracts/splits";
import type { EdgeError } from "../edge.js";
import { DRAFT_RE, getDraft, newDraftToken, putDraft, type SavedExpense, type StoredDraft } from "../drafts.js";
import { listNames, money } from "../format.js";
import { computeItemized, type ItemizedLine } from "../itemized.js";
import { computeExpenseSplit } from "../split-math.js";
import {
  cents,
  directory,
  expenseId,
  friendIds,
  groupId,
  isoDate,
  nameOf,
  orgId,
  read,
  splitsPath,
  userId,
  type Directory,
} from "./common.js";
import { defineTool, edge, isEdgeError, refusal, type ToolContext } from "./types.js";

const CATEGORIES = ["food", "transport", "lodging", "utilities", "entertainment", "groceries", "general"] as const satisfies readonly SplitExpenseCategory[];
const MAX_PEOPLE = 50;
const DRAFT_MINUTES = Math.round(EXPENSE_DRAFT_TTL_SECONDS / 60);

// ── The split, as the assistant gives it ──────────────────

const splitSchema = z
  .discriminatedUnion("method", [
    z.object({
      method: z.literal("equal"),
      people: z.array(userId()).min(1).max(MAX_PEOPLE).optional().describe("Who shares it equally; the whole group (or just the person, with no group) when left out"),
    }),
    z.object({
      method: z.literal("exact"),
      people: z.array(z.object({ userId: userId(), amountCents: cents("Their share") })).min(1).max(MAX_PEOPLE),
    }),
    z.object({
      method: z.literal("percentage"),
      people: z
        .array(z.object({ userId: userId(), percent: z.number().min(0).max(100).describe("Their percent, up to 2 decimals: 33.33") }))
        .min(1)
        .max(MAX_PEOPLE),
    }),
    z.object({
      method: z.literal("shares"),
      people: z.array(z.object({ userId: userId(), shares: z.number().min(0).max(1000).describe("Their weight: 2 pays twice what 1 does") })).min(1).max(MAX_PEOPLE),
    }),
    z.object({
      method: z.literal("itemized"),
      items: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(80),
            totalCents: cents("The line's total").optional(),
            unitCents: cents("The price of one").optional(),
            qty: z.number().positive().max(10000).optional().describe("How many, with unitCents (default 1)"),
            shares: z
              .array(
                z.object({
                  userId: userId(),
                  mode: z.enum(["portion", "pct", "exact"]).describe("portion (value ×1000: 1 portion is 1000, half is 500), pct (basis points: 25% is 2500) or exact (cents)"),
                  value: z.number().int().min(0),
                }),
              )
              .max(MAX_PEOPLE)
              .describe("Who had it, and how much of it. Exact and pct come off the top; portions share the rest"),
          }),
        )
        .min(1)
        .max(100),
      adjustments: z
        .array(
          z.object({
            kind: z.enum(["tax", "service", "discount"]),
            label: z.string().trim().max(80).optional(),
            percent: z.number().min(0).max(100).optional().describe("A percent of the items subtotal: 18"),
            amountCents: cents("An amount instead of a percent; always positive, a discount is taken off").optional(),
          }),
        )
        .max(10)
        .optional()
        .describe("Tax, service and discount lines, spread by what each person had"),
    }),
  ])
  .describe("How it is split: equal, exact, percentage, shares, or itemized (items with who had them, plus tax/service/discount)");

const payersSchema = z
  .array(z.object({ userId: userId(), amountCents: cents("What they paid") }))
  .min(1)
  .max(MAX_PEOPLE)
  .describe("Several payers, adding up to the total. Leave out for one payer (paidBy)");

const expenseFields = {
  description: z.string().trim().min(1).max(200).describe('What it was: "Dinner at Toit"'),
  amountCents: cents("The total").optional().describe("The total in cents (1250 is 12.50). Needed except for itemized, where it is worked out (and must match when given)"),
  currency: z.string().regex(/^[A-Z]{3}$/).optional().describe("ISO code; the group's currency when left out"),
  category: z.enum(CATEGORIES).optional(),
  date: isoDate().optional().describe("When it happened (YYYY-MM-DD); today when left out"),
  notes: z.string().trim().max(1000).optional(),
  paidBy: userId().optional().describe("Who paid it all; the person themself when left out"),
  payers: payersSchema.optional(),
  split: splitSchema.optional().describe("How it is split; equally among the whole group (or the person alone, with no group) when left out"),
};

type SplitInput = z.infer<typeof splitSchema>;

interface Resolved {
  amountCents: number;
  splitMethod: SplitMethod;
  participants: SplitParticipantInput[];
  /** The itemized lines per person, for the preview. */
  lines: Map<string, ItemizedLine[]> | null;
}

/** Itemized lines as the API takes them: non-negative, summing to the person's share. */
function apiLines(lines: ItemizedLine[], owed: number): Array<{ label: string; amountCents: number }> {
  const sum = lines.reduce((n, l) => n + l.amountCents, 0);
  if (sum === owed && lines.every((l) => l.amountCents >= 0)) return lines.map((l) => ({ label: l.label.slice(0, 80), amountCents: l.amountCents }));
  // A discount makes a line negative, which the API refuses: one line for the lot.
  return [{ label: listNames(lines.filter((l) => l.amountCents > 0).map((l) => l.label), 3).slice(0, 80) || "Items", amountCents: owed }];
}

/** The people and method the API takes, from the assistant's split. */
function resolveSplit(split: SplitInput, amountCents: number | undefined, everyone: string[]): Resolved | EdgeError {
  if (split.method === "itemized") {
    const r = computeItemized(split.items, split.adjustments ?? []);
    if (r.problems.length > 0) {
      return refusal(422, `The bill doesn't add up yet: ${r.problems.join("; ")}. Fix it and draft again.`, "itemized_incomplete", { problems: r.problems });
    }
    if (r.total <= 0) return refusal(422, "The bill comes to nothing. Give the items' prices.", "itemized_incomplete");
    if (amountCents !== undefined && amountCents !== r.total) {
      return refusal(422, `The items, tax, service and discount come to ${(r.total / 100).toFixed(2)}, not ${(amountCents / 100).toFixed(2)}. Fix one and draft again.`, "does_not_add_up");
    }
    const participants = [...r.owed.entries()]
      .filter(([, owed]) => owed > 0)
      .map(([who, owed]) => ({ userId: who, items: apiLines(r.lines.get(who) ?? [], owed) }));
    return { amountCents: r.total, splitMethod: "itemized", participants, lines: r.lines };
  }
  if (amountCents === undefined) return refusal(422, "Give the total (amountCents).", "amount_required");
  switch (split.method) {
    case "equal":
      return { amountCents, splitMethod: "equal", participants: (split.people ?? everyone).map((u) => ({ userId: u })), lines: null };
    case "exact":
      return { amountCents, splitMethod: "exact", participants: split.people.map((p) => ({ userId: p.userId, exactCents: p.amountCents })), lines: null };
    case "percentage":
      return { amountCents, splitMethod: "percentage", participants: split.people.map((p) => ({ userId: p.userId, percentage: p.percent })), lines: null };
    case "shares":
      return { amountCents, splitMethod: "shares", participants: split.people.map((p) => ({ userId: p.userId, shares: p.shares })), lines: null };
  }
}

/** Who may be on it: the group's members, or (no group) the person and their friends. */
async function allowedPeople(ctx: ToolContext, org: string, dir: Directory, group: SplitGroup | null): Promise<Set<string> | EdgeError> {
  if (group) return new Set(group.members.map((m) => m.userId));
  return friendIds(ctx, org, dir);
}

async function loadGroup(ctx: ToolContext, org: string, id: string | null | undefined): Promise<SplitGroup | null | EdgeError> {
  if (!id) return null;
  const res = await read<SplitGroupResponse>(ctx, splitsPath(org, `/groups/${encodeURIComponent(id)}`));
  return res.ok ? res.data.group : res;
}

interface Worked {
  amountCents: number;
  splitMethod: SplitMethod;
  participants: SplitParticipantInput[];
  payers: SplitExpensePayer[];
  paidByUserId: string;
  shares: Array<{ userId: string; owedCents: number }>;
  lines: Map<string, ItemizedLine[]> | null;
}

/** Checks the people and works out the cents exactly as projects-worker will. */
function work(resolved: Resolved, payers: SplitExpensePayer[], allowed: Set<string>, dir: Directory, inGroup: boolean): Worked | EdgeError {
  const strangers = [...new Set([...resolved.participants.map((p) => p.userId), ...payers.map((p) => p.userId)])].filter((u) => !allowed.has(u));
  if (strangers.length > 0) {
    return refusal(
      422,
      inGroup
        ? `Not in that group: ${strangers.join(", ")}. Use get_group to see who is.`
        : `Not among the person's friends: ${strangers.join(", ")}. Use list_friends to see who is, or put it in a group.`,
      "not_in_group",
    );
  }
  const split = computeExpenseSplit(resolved.amountCents, resolved.splitMethod, resolved.participants, payers, payers[0]?.userId ?? dir.me);
  if (!split.ok) return refusal(422, `${split.message}. Fix it and draft again.`, "does_not_add_up", { field: split.field });
  return {
    amountCents: resolved.amountCents,
    splitMethod: resolved.splitMethod,
    participants: resolved.participants,
    payers: split.payers,
    paidByUserId: split.primaryPayerUserId,
    shares: split.shares,
    lines: resolved.lines,
  };
}

function preview(
  token: string,
  action: "add" | "edit",
  expiresAt: string,
  head: { description: string; currency: string; category: string; date: string; groupName: string | null; notes: string | null },
  w: Worked,
  dir: Directory,
  before?: SplitExpense,
) {
  const cur = head.currency;
  const where = head.groupName ?? (w.shares.length === 1 && w.shares[0]!.userId === dir.me ? "personal (only you)" : "no group");
  const shares = w.shares.map((s) => ({
    name: nameOf(dir, s.userId),
    id: s.userId,
    share: money(s.owedCents, cur),
    ...(w.lines?.get(s.userId) ? { lines: w.lines.get(s.userId)!.map((l) => `${l.label} ${money(l.amountCents, cur)}`) } : {}),
  }));
  const paid = w.payers.map((p) => `${nameOf(dir, p.userId)} ${money(p.paidCents, cur)}`);
  const summary =
    `DRAFT — nothing is saved yet. ${action === "add" ? "Add" : "Change"} "${head.description}" (${where}): ${money(w.amountCents, cur)} on ${head.date}, ` +
    `paid by ${listNames(paid)}, split ${w.splitMethod}: ${listNames(shares.map((s) => `${s.name} ${s.share}`), 8)}. ` +
    `Show this to the person; call save_expense with the token only after they say yes (it lapses in ${DRAFT_MINUTES} minutes).`;
  return {
    summary,
    data: {
      draft: true,
      token,
      action,
      expiresAt,
      where,
      description: head.description,
      total: money(w.amountCents, cur),
      currency: cur,
      category: head.category,
      date: head.date,
      ...(head.notes ? { notes: head.notes } : {}),
      method: w.splitMethod,
      paidBy: paid,
      shares,
      addsUpTo: money(w.shares.reduce((n, s) => n + s.owedCents, 0), cur),
      ...(before
        ? {
            before: {
              description: before.description,
              total: money(before.amountCents, before.currency),
              date: before.expenseDate,
              method: before.splitMethod,
              shares: before.shares.map((s) => ({ name: nameOf(dir, s.userId), share: money(s.owedCents, before.currency) })),
            },
          }
        : {}),
    },
  };
}

function today(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

// ── draft_expense ──────────────────────────────────────────

export const draftExpense = defineTool({
  name: "draft_expense",
  scope: "splits.write",
  title: "Draft an expense",
  description:
    "Works out a new expense's split (equal, exact, percentage, shares, or an itemized bill with tax/service/discount; one or several payers) and answers a draft with everyone's exact share. " +
    "Saves nothing. Show the draft to the person and call save_expense only after they confirm. " +
    "With no groupId and nobody named, it is a personal expense: only the person, paid by them.",
  readOnly: true,
  inputSchema: { orgId: orgId(), groupId: groupId().optional().describe("The group it belongs to; leave out for a personal or friends-only expense"), ...expenseFields },
  async run(args, ctx) {
    const group = await loadGroup(ctx, args.orgId, args.groupId);
    if (isEdgeError(group)) return group;
    const dir = await directory(ctx, args.orgId, group ? [group] : []);
    if (isEdgeError(dir)) return dir;
    const allowed = await allowedPeople(ctx, args.orgId, dir, group);
    if (isEdgeError(allowed)) return allowed;
    const everyone = group ? group.members.map((m) => m.userId) : [dir.me];
    const resolved = resolveSplit(args.split ?? { method: "equal" }, args.amountCents, everyone);
    if (isEdgeError(resolved)) return resolved;
    const payers = args.payers?.map((p) => ({ userId: p.userId, paidCents: p.amountCents })) ?? [{ userId: args.paidBy ?? dir.me, paidCents: resolved.amountCents }];
    const w = work(resolved, payers, allowed, dir, group !== null);
    if (isEdgeError(w)) return w;

    const currency = args.currency ?? group?.defaultCurrency ?? dir.balances.groups[0]?.defaultCurrency ?? "USD";
    const category = args.category ?? "general";
    const date = args.date ?? today(ctx.now);
    const body: CreateSplitExpenseRequest = {
      groupId: group?.id ?? null,
      description: args.description,
      category,
      currency,
      amountCents: w.amountCents,
      splitMethod: w.splitMethod,
      paidByUserId: w.paidByUserId,
      payers: w.payers,
      participants: w.participants,
      expenseDate: date,
      notes: args.notes ?? null,
    };
    const token = newDraftToken();
    const expiresAt = new Date(ctx.now + EXPENSE_DRAFT_TTL_SECONDS * 1000).toISOString();
    const answer = preview(token, "add", expiresAt, { description: args.description, currency, category, date, groupName: group?.name ?? null, notes: args.notes ?? null }, w, dir);
    await putDraft(ctx.env, token, { action: "add", orgId: args.orgId, delegationId: ctx.delegationId, body, preview: answer.data });
    return answer;
  },
});

// ── edit_expense ───────────────────────────────────────────

export const editExpense = defineTool({
  name: "edit_expense",
  scope: "splits.write",
  title: "Draft a change to an expense",
  description:
    "Drafts a change to an existing expense: give only what changes (a new split, total, payers, description, date, notes, category). Answers before and after. " +
    "Saves nothing. Show the draft to the person and call save_expense only after they confirm.",
  readOnly: true,
  inputSchema: {
    orgId: orgId(),
    expenseId: expenseId(),
    ...expenseFields,
    description: expenseFields.description.optional(),
  },
  async run(args, ctx) {
    const path = splitsPath(args.orgId, `/expenses/${encodeURIComponent(args.expenseId)}`);
    const cur = await read<SplitExpenseResponse>(ctx, path);
    if (!cur.ok) return cur;
    const e = cur.data.expense;
    const group = await loadGroup(ctx, args.orgId, e.groupId);
    if (isEdgeError(group)) return group;
    const dir = await directory(ctx, args.orgId, group ? [group] : []);
    if (isEdgeError(dir)) return dir;
    const allowed = await allowedPeople(ctx, args.orgId, dir, group);
    if (isEdgeError(allowed)) return allowed;
    // Whoever is on it already may stay on it.
    for (const s of e.shares) allowed.add(s.userId);
    for (const p of e.payers) allowed.add(p.userId);

    const amount = args.amountCents ?? (args.split?.method === "itemized" ? undefined : e.amountCents);
    let resolved: Resolved | EdgeError;
    if (args.split) {
      resolved = resolveSplit(args.split, amount, e.shares.map((s) => s.userId));
    } else if (e.splitMethod === "equal") {
      resolved = { amountCents: amount!, splitMethod: "equal", participants: e.shares.map((s) => ({ userId: s.userId })), lines: null };
    } else if (amount !== e.amountCents) {
      resolved = refusal(422, `This expense is split ${e.splitMethod}; a new total needs the new split too (give split).`, "split_required");
    } else {
      // Same people, same shares: kept as the exact amounts they are now.
      resolved = { amountCents: amount, splitMethod: e.splitMethod === "itemized" ? "itemized" : "exact", participants: e.shares.map((s) => (e.splitMethod === "itemized" ? { userId: s.userId, items: itemsOf(s.shareInput, s.owedCents) } : { userId: s.userId, exactCents: s.owedCents })), lines: null };
    }
    if (isEdgeError(resolved)) return resolved;

    let payers: SplitExpensePayer[];
    if (args.payers) payers = args.payers.map((p) => ({ userId: p.userId, paidCents: p.amountCents }));
    else if (args.paidBy) payers = [{ userId: args.paidBy, paidCents: resolved.amountCents }];
    else if (e.payers.length <= 1) payers = [{ userId: e.payers[0]?.userId ?? e.paidByUserId, paidCents: resolved.amountCents }];
    else if (resolved.amountCents === e.amountCents) payers = e.payers;
    else return refusal(422, "Several people paid this one; with a new total, give the payers again (payers).", "payers_required");

    const w = work(resolved, payers, allowed, dir, group !== null);
    if (isEdgeError(w)) return w;
    const currency = args.currency ?? e.currency;
    const category = args.category ?? e.category;
    const date = args.date ?? e.expenseDate;
    const description = args.description ?? e.description;
    const notes = args.notes ?? e.notes;
    const body: UpdateSplitExpenseRequest = {
      description,
      category,
      currency,
      amountCents: w.amountCents,
      splitMethod: w.splitMethod,
      paidByUserId: w.paidByUserId,
      payers: w.payers,
      participants: w.participants,
      expenseDate: date,
      notes,
    };
    const token = newDraftToken();
    const expiresAt = new Date(ctx.now + EXPENSE_DRAFT_TTL_SECONDS * 1000).toISOString();
    const answer = preview(token, "edit", expiresAt, { description, currency, category, date, groupName: group?.name ?? null, notes }, w, dir, e);
    await putDraft(ctx.env, token, {
      action: "edit",
      orgId: args.orgId,
      delegationId: ctx.delegationId,
      expenseId: e.id,
      baseUpdatedAt: e.updatedAt,
      body,
      preview: answer.data,
    });
    return answer;
  },
});

/** An itemized share's lines as stored (shareInput is their JSON), or one line for the lot. */
function itemsOf(shareInput: string | null, owed: number): Array<{ label: string; amountCents: number }> {
  try {
    const list = JSON.parse(shareInput ?? "") as unknown;
    if (Array.isArray(list)) {
      const items = list.filter(
        (i): i is { label: string; amountCents: number } =>
          typeof i === "object" && i !== null && typeof (i as { label?: unknown }).label === "string" && Number.isInteger((i as { amountCents?: unknown }).amountCents),
      );
      if (items.reduce((n, i) => n + i.amountCents, 0) === owed) return items;
    }
  } catch {
    // fall through
  }
  return [{ label: "Items", amountCents: owed }];
}

// ── save_expense ───────────────────────────────────────────

function savedAnswer(ctx: ToolContext, draft: StoredDraft, e: SavedExpense, again: boolean) {
  const origin = consoleOrigin(ctx.env);
  return {
    summary: `${again ? "Already saved" : "Saved"}: "${e.description}", ${money(e.amountCents, e.currency)} on ${e.expenseDate}.`,
    data: {
      saved: true,
      action: draft.action,
      id: e.id,
      orgId: draft.orgId,
      groupId: e.groupId,
      description: e.description,
      total: money(e.amountCents, e.currency),
      open: `${origin}/orgs`,
    },
  };
}

export const saveExpense = defineTool({
  name: "save_expense",
  scope: "splits.write",
  title: "Save a draft",
  description:
    "Saves a draft from draft_expense or edit_expense exactly as it was shown, by its token. Call it only after the person has seen that draft and said yes. Saving the same token twice saves once.",
  readOnly: false,
  inputSchema: { token: z.string().regex(DRAFT_RE).describe("The draft's token (drf_…)") },
  async run(args, ctx) {
    const draft = await getDraft(ctx.env, args.token, ctx.delegationId);
    if (!draft) {
      return refusal(404, `That draft lapsed (drafts last ${DRAFT_MINUTES} minutes) or isn't from this connection. Draft it again and show it before saving.`, "draft_expired");
    }
    if (draft.saved) return savedAnswer(ctx, draft, draft.saved, true);
    let res;
    if (draft.action === "add") {
      res = await edge<SplitExpenseResponse>(ctx, { method: "POST", path: splitsPath(draft.orgId, "/expenses"), body: draft.body });
    } else {
      const path = splitsPath(draft.orgId, `/expenses/${encodeURIComponent(draft.expenseId)}`);
      const now = await read<SplitExpenseResponse>(ctx, path);
      if (!now.ok) return now;
      if (now.data.expense.updatedAt !== draft.baseUpdatedAt) {
        return refusal(409, "This expense was changed since the draft. Look it up again and draft from that.", "not_current");
      }
      res = await edge<SplitExpenseResponse>(ctx, { method: "PATCH", path, body: draft.body });
    }
    if (!res.ok) return res;
    // Kept a little longer, so a second save answers this one instead of saving again.
    const x = res.data.expense;
    const saved: SavedExpense = { id: x.id, groupId: x.groupId, description: x.description, amountCents: x.amountCents, currency: x.currency, expenseDate: x.expenseDate };
    await putDraft(ctx.env, args.token, { ...draft, saved }, EXPENSE_DRAFT_TTL_SECONDS);
    return savedAnswer(ctx, draft, saved, false);
  },
});

// ── delete, restore, comment ───────────────────────────────

export const deleteExpense = defineTool({
  name: "delete_expense",
  scope: "splits.write",
  title: "Delete an expense",
  description:
    "Deletes an expense the person asked to delete (confirm which one with them first). It can be brought back with restore_expense or in the app.",
  readOnly: false,
  destructive: true,
  inputSchema: { orgId: orgId(), expenseId: expenseId() },
  async run(args, ctx) {
    const path = splitsPath(args.orgId, `/expenses/${encodeURIComponent(args.expenseId)}`);
    const before = await read<SplitExpenseResponse>(ctx, path);
    if (!before.ok) return before;
    const res = await edge<unknown>(ctx, { method: "DELETE", path });
    // projects-worker answers the deleted expense by reading it back, which a
    // deleted one no longer is: 404 after a found expense means it was deleted.
    if (!res.ok && res.status !== 404) return res;
    const e = before.data.expense;
    return {
      summary: `Deleted "${e.description}" (${money(e.amountCents, e.currency)}). It can be restored with restore_expense.`,
      data: { deleted: true, id: e.id, description: e.description },
    };
  },
});

export const restoreExpense = defineTool({
  name: "restore_expense",
  scope: "splits.write",
  title: "Restore a deleted expense",
  description: "Brings back an expense that was deleted, exactly as it was.",
  readOnly: false,
  inputSchema: { orgId: orgId(), expenseId: expenseId() },
  async run(args, ctx) {
    const res = await edge<SplitExpenseResponse>(ctx, {
      method: "DELETE",
      path: splitsPath(args.orgId, `/expenses/${encodeURIComponent(args.expenseId)}`),
      query: { restore: 1 },
    });
    if (!res.ok) return res;
    const e = res.data.expense;
    return { summary: `Restored "${e.description}" (${money(e.amountCents, e.currency)}).`, data: { restored: true, id: e.id, description: e.description } };
  },
});

export const addComment = defineTool({
  name: "add_comment",
  scope: "splits.write",
  title: "Comment on an expense",
  description: "Adds a comment to an expense, as the person, for everyone on it to see. Use the person's own words.",
  readOnly: false,
  inputSchema: { orgId: orgId(), expenseId: expenseId(), body: z.string().trim().min(1).max(1000) },
  async run(args, ctx) {
    const res = await edge<SplitCommentResponse>(ctx, {
      method: "POST",
      path: splitsPath(args.orgId, `/expenses/${encodeURIComponent(args.expenseId)}/comments`),
      body: { body: args.body },
    });
    if (!res.ok) return res;
    return { summary: "Comment added.", data: { id: res.data.comment.id, expenseId: args.expenseId } };
  },
});

export const WRITE_TOOLS = [draftExpense, saveExpense, editExpense, deleteExpense, restoreExpense, addComment];
