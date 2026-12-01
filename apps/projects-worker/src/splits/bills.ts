import {
  SPLIT_BILL_IMAGE_MAX_BYTES,
  type DeleteSplitBillResponse,
  type ListSplitBillsResponse,
  type SplitBill,
  type SplitBillImageResponse,
  type SplitBillResponse,
  type SplitExpenseReceiptResponse,
  type SplitScanResult,
} from "@saas/contracts/splits";
import type { ActorContext } from "../router.js";
import { errorResponse, successResponse, validationError } from "../http.js";
import { sanitizeScan } from "./scan.js";

// Bills (saved scans), table split_bills (290_opensplit_bills). A bill is the
// saver's: listed, read, linked and deleted by its owner only, from any org
// (like notifications). The one exception: GET /expenses/{id}/receipt shows
// the linked bill and image to anyone involved in that expense (creator,
// payer, or someone with a share). Lists never carry the image.

let seq = 0;
function newBillId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  seq = (seq + 1) % 1296;
  return `bil_${Date.now().toString(36).padStart(9, "0")}${seq.toString(36).padStart(2, "0")}${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

interface BillRow {
  id: string;
  owner_user_id: string;
  org_id: string;
  kind: SplitBill["kind"];
  scan: string;
  status: SplitBill["status"];
  expense_id: string | null;
  expense_org_id: string | null;
  created_at: string;
  used_at: string | null;
}
const COLS = "id, owner_user_id, org_id, kind, scan, status, expense_id, expense_org_id, created_at, used_at";

function toBill(r: BillRow): SplitBill {
  let scan: SplitScanResult;
  try {
    scan = JSON.parse(r.scan) as SplitScanResult;
  } catch {
    scan = { kind: "other", confidence: 0, receipt: null, odometer: null, summary: "" };
  }
  return {
    id: r.id,
    kind: r.kind,
    status: r.status,
    merchant: scan.receipt?.merchant ?? null,
    totalCents: scan.receipt?.totalCents ?? null,
    currency: scan.receipt?.currency ?? null,
    date: scan.receipt?.date ?? null,
    summary: scan.summary ?? "",
    expenseId: r.expense_id,
    createdAt: r.created_at,
    usedAt: r.used_at,
    scan,
  };
}

const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = (await request.json()) as unknown;
    return typeof b === "object" && b !== null && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function billNotFound(requestId: string): Response {
  return errorResponse("not_found", "Bill not found", 404, requestId);
}

async function ownBill(db: D1Database, actor: ActorContext, billId: string): Promise<BillRow | null> {
  return db
    .prepare(`SELECT ${COLS} FROM split_bills WHERE id = ? AND owner_user_id = ?`)
    .bind(billId, actor.subjectId)
    .first<BillRow>();
}

/** Is the user the creator, a payer or a sharer of this (live) expense? null when it doesn't exist. */
async function involvement(db: D1Database, orgUuid: string, expenseId: string, userId: string): Promise<boolean | null> {
  const exp = await db
    .prepare(`SELECT created_by, paid_by_user_id FROM split_expenses WHERE id = ? AND org_id = ? AND deleted_at IS NULL`)
    .bind(expenseId, orgUuid)
    .first<{ created_by: string; paid_by_user_id: string }>();
  if (!exp) return null;
  if (exp.created_by === userId || exp.paid_by_user_id === userId) return true;
  const hit = await db
    .prepare(
      `SELECT 1 AS x FROM split_expense_payers WHERE expense_id = ? AND org_id = ? AND user_id = ?
       UNION SELECT 1 AS x FROM split_expense_shares WHERE expense_id = ? AND org_id = ? AND user_id = ?`,
    )
    .bind(expenseId, orgUuid, userId, expenseId, orgUuid, userId)
    .first<{ x: number }>();
  return !!hit;
}

export async function saveBill(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  const body = await readJson(request);
  if (!body) return validationError(requestId, { body: ["Must be a JSON object"] });
  const checked = sanitizeScan(body.scan);
  if (!checked) return validationError(requestId, { scan: ["Must be a scan result"] });
  const image = typeof body.image === "string" ? body.image.replace(/\s+/g, "") : "";
  const m = image.match(IMAGE_RE);
  if (!m || m[2]!.length % 4 !== 0) {
    return validationError(requestId, { image: ["Must be a data:image/jpeg;base64,… URL"] });
  }
  const b64 = m[2]!;
  const bytes = (b64.length / 4) * 3 - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
  if (bytes > SPLIT_BILL_IMAGE_MAX_BYTES) {
    return errorResponse("payload_too_large", "Image must be at most 2 MB", 413, requestId, {
      fields: { image: ["Must be at most 2 MB"] },
    });
  }
  const row: BillRow = {
    id: newBillId(),
    owner_user_id: actor.subjectId,
    org_id: orgUuid,
    kind: checked.result.kind,
    scan: JSON.stringify(checked.result),
    status: "pending",
    expense_id: null,
    expense_org_id: null,
    created_at: new Date().toISOString(),
    used_at: null,
  };
  await db
    .prepare(
      `INSERT INTO split_bills (id, owner_user_id, org_id, kind, scan, image, status, expense_id, expense_org_id, created_at, used_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, NULL)`,
    )
    .bind(row.id, row.owner_user_id, row.org_id, row.kind, row.scan, image, row.created_at)
    .run();
  return successResponse<SplitBillResponse>({ bill: toBill(row) }, requestId, 201);
}

export async function listBills(url: URL, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const status = url.searchParams.get("status") ?? "all";
  if (status !== "pending" && status !== "used" && status !== "all") {
    return validationError(requestId, { status: ["Must be pending, used or all"] });
  }
  const where = status === "all" ? "" : " AND status = ?";
  const args: unknown[] = status === "all" ? [actor.subjectId] : [actor.subjectId, status];
  const rows = await db
    .prepare(`SELECT ${COLS} FROM split_bills WHERE owner_user_id = ?${where} ORDER BY created_at DESC, id DESC LIMIT 500`)
    .bind(...args)
    .all<BillRow>();
  return successResponse<ListSplitBillsResponse>({ bills: (rows.results ?? []).map(toBill) }, requestId);
}

export async function getBillImage(db: D1Database, actor: ActorContext, billId: string, requestId: string): Promise<Response> {
  const row = await db
    .prepare(`SELECT image FROM split_bills WHERE id = ? AND owner_user_id = ?`)
    .bind(billId, actor.subjectId)
    .first<{ image: string }>();
  if (!row) return billNotFound(requestId);
  return successResponse<SplitBillImageResponse>({ image: row.image }, requestId);
}

export async function linkBill(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  billId: string,
  requestId: string,
): Promise<Response> {
  const body = await readJson(request);
  if (!body || !("expenseId" in body) || (body.expenseId !== null && (typeof body.expenseId !== "string" || body.expenseId === ""))) {
    return validationError(requestId, { expenseId: ["Must be an expense id or null"] });
  }
  const row = await ownBill(db, actor, billId);
  if (!row) return billNotFound(requestId);
  const expenseId = body.expenseId as string | null;
  if (expenseId === null) {
    await db
      .prepare(`UPDATE split_bills SET status = 'pending', expense_id = NULL, expense_org_id = NULL, used_at = NULL WHERE id = ?`)
      .bind(billId)
      .run();
    return successResponse<SplitBillResponse>(
      { bill: toBill({ ...row, status: "pending", expense_id: null, expense_org_id: null, used_at: null }) },
      requestId,
    );
  }
  const inv = await involvement(db, orgUuid, expenseId, actor.subjectId);
  if (inv === null) return errorResponse("not_found", "Expense not found", 404, requestId);
  if (!inv) return errorResponse("forbidden", "You're not part of that expense", 403, requestId);
  const usedAt = new Date().toISOString();
  await db
    .prepare(`UPDATE split_bills SET status = 'used', expense_id = ?, expense_org_id = ?, used_at = ? WHERE id = ?`)
    .bind(expenseId, orgUuid, usedAt, billId)
    .run();
  return successResponse<SplitBillResponse>(
    { bill: toBill({ ...row, status: "used", expense_id: expenseId, expense_org_id: orgUuid, used_at: usedAt }) },
    requestId,
  );
}

export async function deleteBill(db: D1Database, actor: ActorContext, billId: string, requestId: string): Promise<Response> {
  const res = await db
    .prepare(`DELETE FROM split_bills WHERE id = ? AND owner_user_id = ?`)
    .bind(billId, actor.subjectId)
    .run();
  if (!res.meta?.changes) return billNotFound(requestId);
  return successResponse<DeleteSplitBillResponse>({ id: billId }, requestId);
}

export async function getExpenseReceipt(
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  expenseId: string,
  requestId: string,
): Promise<Response> {
  const inv = await involvement(db, orgUuid, expenseId, actor.subjectId);
  if (inv === null) return errorResponse("not_found", "Expense not found", 404, requestId);
  if (!inv) return errorResponse("forbidden", "You're not part of that expense", 403, requestId);
  const row = await db
    .prepare(
      `SELECT ${COLS}, image FROM split_bills WHERE expense_org_id = ? AND expense_id = ? ORDER BY used_at DESC LIMIT 1`,
    )
    .bind(orgUuid, expenseId)
    .first<BillRow & { image: string }>();
  return successResponse<SplitExpenseReceiptResponse>(
    { bill: row ? toBill(row) : null, image: row ? row.image : null },
    requestId,
  );
}

/**
 * After an expense is deleted, its receipt either goes back to the saver's
 * Bills as unsplit (the default) or is deleted with it (?receipt=delete).
 */
export async function releaseExpenseReceipt(db: D1Database, orgUuid: string, expenseId: string, remove: boolean): Promise<void> {
  if (remove) {
    await db.prepare(`DELETE FROM split_bills WHERE expense_org_id = ? AND expense_id = ?`).bind(orgUuid, expenseId).run();
    return;
  }
  await db
    .prepare(
      `UPDATE split_bills SET status = 'pending', expense_id = NULL, expense_org_id = NULL, used_at = NULL
       WHERE expense_org_id = ? AND expense_id = ?`,
    )
    .bind(orgUuid, expenseId)
    .run();
}
