// Expense drafts: what draft_expense and edit_expense worked out, kept in
// MCP_OAUTH_KV for EXPENSE_DRAFT_TTL_SECONDS under an unguessable `drf_`
// token, for the connection that made it only. save_expense takes nothing
// but the token, so nothing saves that the person was not shown first. Once
// saved, the token answers the saved expense again (saving twice saves once).

import { EXPENSE_DRAFT_TTL_SECONDS } from "@saas/contracts/mcp-connect";
import type { CreateSplitExpenseRequest, SplitExpense, UpdateSplitExpenseRequest } from "@saas/contracts/splits";
import type { Env } from "./env.js";

/** What a saved draft answers again. */
export type SavedExpense = Pick<SplitExpense, "id" | "groupId" | "description" | "amountCents" | "currency" | "expenseDate">;

const DRAFT_PREFIX = "opensplit:draft:";
export const DRAFT_RE = /^drf_[0-9a-f]{32}$/;

export type StoredDraft =
  | { action: "add"; orgId: string; delegationId: string; body: CreateSplitExpenseRequest; preview: unknown; saved?: SavedExpense }
  | {
      action: "edit";
      orgId: string;
      delegationId: string;
      expenseId: string;
      /** The expense's updatedAt when drafted: a change since makes the draft stale. */
      baseUpdatedAt: string;
      body: UpdateSplitExpenseRequest;
      preview: unknown;
      saved?: SavedExpense;
    };

export function newDraftToken(): string {
  const buf = new Uint8Array(16);
  crypto.getRandomValues(buf);
  return `drf_${[...buf].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function putDraft(env: Env, token: string, draft: StoredDraft, ttlSeconds = EXPENSE_DRAFT_TTL_SECONDS): Promise<void> {
  await env.MCP_OAUTH_KV.put(DRAFT_PREFIX + token, JSON.stringify(draft), { expirationTtl: ttlSeconds });
}

/** The draft, when it is live and this connection's; null otherwise. */
export async function getDraft(env: Env, token: string, delegationId: string): Promise<StoredDraft | null> {
  if (!DRAFT_RE.test(token)) return null;
  const draft = await env.MCP_OAUTH_KV.get<StoredDraft>(DRAFT_PREFIX + token, { type: "json" });
  if (!draft || draft.delegationId !== delegationId) return null;
  return draft;
}
