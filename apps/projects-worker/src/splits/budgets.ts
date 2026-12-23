import {
  SPLIT_BUDGET_MAX_CENTS,
  type DeleteSplitBudgetResponse,
  type ListSplitBudgetsResponse,
  type SplitBudget,
  type SplitBudgetCategory,
  type SplitBudgetResponse,
} from "@saas/contracts/splits";
import type { ActorContext } from "../router.js";
import { errorResponse, successResponse, validationError } from "../http.js";

// Budgets (epic budgets, BG-2), table split_budgets (440_opensplit_budgets).
// A budget is one person's monthly limit on their own share, for one category
// or for everything ('all'), in one currency. It is the person's own, from any
// org (like bills and notifications): every query here is keyed on the caller.
// The server stores limits only; the app works out what was spent.

const CATEGORIES = new Set<SplitBudgetCategory>([
  "all",
  "food",
  "transport",
  "lodging",
  "utilities",
  "entertainment",
  "groceries",
  "general",
]);
const CURRENCY_RE = /^[A-Z]{3}$/;

interface BudgetRow {
  category: string;
  currency: string;
  limit_cents: number;
  updated_at: string;
}

const toBudget = (r: BudgetRow): SplitBudget => ({
  category: r.category as SplitBudgetCategory,
  currency: r.currency,
  limitCents: Number(r.limit_cents),
  updatedAt: r.updated_at,
});

const isCategory = (v: unknown): v is SplitBudgetCategory => typeof v === "string" && CATEGORIES.has(v as SplitBudgetCategory);
const asCurrency = (v: unknown): string | null => {
  const c = typeof v === "string" ? v.trim().toUpperCase() : "";
  return CURRENCY_RE.test(c) ? c : null;
};

const notReady = (requestId: string) =>
  errorResponse("unavailable", "Budgets aren't ready yet. Try again in a few minutes.", 503, requestId);

/**
 * GET /budgets: the caller's budgets, in every currency. A worker deployed
 * before migration 440 has applied answers with none and `ready: false`.
 */
export async function listBudgets(db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  try {
    const rows = await db
      .prepare(`SELECT category, currency, limit_cents, updated_at FROM split_budgets WHERE user_id = ? ORDER BY currency, category`)
      .bind(actor.subjectId)
      .all<BudgetRow>();
    return successResponse<ListSplitBudgetsResponse>({ budgets: (rows.results ?? []).map(toBudget), ready: true }, requestId);
  } catch {
    return successResponse<ListSplitBudgetsResponse>({ budgets: [], ready: false }, requestId);
  }
}

/** PUT /budgets { category, currency, limitCents }: set the caller's budget for that category and currency. */
export async function setBudget(request: Request, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  let body: Record<string, unknown> | null = null;
  try {
    const b = (await request.json()) as unknown;
    if (typeof b === "object" && b !== null && !Array.isArray(b)) body = b as Record<string, unknown>;
  } catch {
    body = null;
  }
  const errors: Record<string, string[]> = {};
  const category = body?.category;
  const currency = asCurrency(body?.currency);
  const limitCents = body?.limitCents;
  if (!isCategory(category)) errors.category = ["Must be an expense category, or all"];
  if (!currency) errors.currency = ["Must be a 3-letter currency code"];
  if (typeof limitCents !== "number" || !Number.isInteger(limitCents) || limitCents < 1 || limitCents > SPLIT_BUDGET_MAX_CENTS) {
    errors.limitCents = [`Must be a whole number from 1 to ${SPLIT_BUDGET_MAX_CENTS}`];
  }
  if (Object.keys(errors).length > 0) return validationError(requestId, errors);

  const updatedAt = new Date().toISOString();
  try {
    await db
      .prepare(
        `INSERT INTO split_budgets (user_id, category, currency, limit_cents, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id, category, currency) DO UPDATE SET limit_cents = excluded.limit_cents, updated_at = excluded.updated_at`,
      )
      .bind(actor.subjectId, category, currency, limitCents, updatedAt)
      .run();
  } catch {
    return notReady(requestId);
  }
  return successResponse<SplitBudgetResponse>(
    { budget: { category: category as SplitBudgetCategory, currency: currency!, limitCents: limitCents as number, updatedAt } },
    requestId,
  );
}

/** DELETE /budgets?category=&currency=: remove one of the caller's budgets. Removing one that isn't there is not an error. */
export async function deleteBudget(url: URL, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const category = url.searchParams.get("category");
  const currency = asCurrency(url.searchParams.get("currency"));
  const errors: Record<string, string[]> = {};
  if (!isCategory(category)) errors.category = ["Must be an expense category, or all"];
  if (!currency) errors.currency = ["Must be a 3-letter currency code"];
  if (Object.keys(errors).length > 0) return validationError(requestId, errors);
  try {
    const res = await db
      .prepare(`DELETE FROM split_budgets WHERE user_id = ? AND category = ? AND currency = ?`)
      .bind(actor.subjectId, category, currency)
      .run();
    return successResponse<DeleteSplitBudgetResponse>({ deleted: Number(res.meta?.changes ?? 0) > 0 }, requestId);
  } catch {
    return notReady(requestId);
  }
}
