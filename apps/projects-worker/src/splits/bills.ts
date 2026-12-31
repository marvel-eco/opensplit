import {
  SPLIT_BILL_EXPIRY_DAYS,
  SPLIT_BILL_EXPIRY_WARNING_DAYS,
  SPLIT_BILL_IMAGE_MAX_BYTES,
  SPLIT_BILL_STORAGE_LIMIT_BYTES,
  SPLIT_SCAN_DAILY_LIMIT,
  type DeleteSplitBillResponse,
  type ListSplitBillsResponse,
  type SplitBill,
  type SplitBillImageResponse,
  type SplitBillResponse,
  type SplitBillSettingsResponse,
  type SplitBillUsageResponse,
  type SplitExpenseReceiptResponse,
  type SplitScanResult,
} from "@saas/contracts/splits";
import type { ActorContext } from "../router.js";
import { errorResponse, successResponse, validationError } from "../http.js";
import { sanitizeScan, scansToday } from "./scan.js";
import { ungroupedOrg } from "./ungrouped.js";

// Bills (saved scans), table split_bills (290_opensplit_bills). A bill is the
// saver's: listed, read, linked and deleted by its owner only, from any org
// (like notifications). The one exception: GET /expenses/{id}/receipt shows
// the linked bill and image to anyone involved in that expense (creator,
// payer, or someone with a share). Lists never carry the image.
//
// Photos (RS epic): stored in the RECEIPTS R2 bucket under
// bills/{owner}/{billId}; D1 keeps image_key and image_bytes. A row with no
// image_key still holds its photo as a data URL in image (saved before R2, or
// with no bucket bound, as in local runs) until moveBillImagesToR2 copies it.
// Each person may keep SPLIT_BILL_STORAGE_LIMIT_BYTES of photos.
//
// Expiry (RS-5): an unsplit bill is deleted SPLIT_BILL_EXPIRY_DAYS after it
// last became unsplit, by the daily job in bill-sweep.ts, unless its owner
// turned that off (split_bill_settings). The columns and tables come with
// migration 400; the worker can deploy before it has run, so everything that
// touches them here falls back to "expiry on, nothing recorded".

type Bucket = R2Bucket | undefined;

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function imageKey(ownerUserId: string, billId: string): string {
  return `bills/${ownerUserId}/${billId}`;
}

/** The photo as a data URL, from R2 when it lives there; null when it's gone. */
async function readImage(bucket: Bucket, row: { image: string; image_key: string | null }): Promise<string | null> {
  if (!row.image_key) return row.image || null;
  if (!bucket) return null;
  const obj = await bucket.get(row.image_key);
  if (!obj) return null;
  const type = obj.httpMetadata?.contentType ?? "image/jpeg";
  return `data:${type};base64,${encodeBase64(new Uint8Array(await obj.arrayBuffer()))}`;
}

async function deleteImages(bucket: Bucket, keys: Array<string | null>): Promise<void> {
  const list = keys.filter((k): k is string => !!k);
  if (!bucket || list.length === 0) return;
  for (let i = 0; i < list.length; i += 1000) await bucket.delete(list.slice(i, i + 1000));
}

async function usedBytes(db: D1Database, userId: string): Promise<{ bytes: number; count: number }> {
  const r = await db
    .prepare(`SELECT COALESCE(SUM(image_bytes), 0) AS bytes, COUNT(*) AS count FROM split_bills WHERE owner_user_id = ? AND image_bytes > 0`)
    .bind(userId)
    .first<{ bytes: number; count: number }>();
  return { bytes: Number(r?.bytes ?? 0), count: Number(r?.count ?? 0) };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whether the person's unsplit bills expire: on unless they turned it off. */
async function expiryOn(db: D1Database, userId: string): Promise<boolean> {
  try {
    const row = await db
      .prepare(`SELECT expire_pending FROM split_bill_settings WHERE user_id = ?`)
      .bind(userId)
      .first<{ expire_pending: number }>();
    return row ? Number(row.expire_pending) !== 0 : true;
  } catch {
    return true;
  }
}

/**
 * When an unsplit bill goes: SPLIT_BILL_EXPIRY_DAYS after it became unsplit,
 * and never sooner than SPLIT_BILL_EXPIRY_WARNING_DAYS after its owner was
 * warned (or, with no warning sent yet, after now).
 */
export function billExpiresAt(since: string, warnedAt: string | null, now: Date): string {
  const byAge = new Date(since).getTime() + SPLIT_BILL_EXPIRY_DAYS * DAY_MS;
  const byWarning = (warnedAt ? new Date(warnedAt).getTime() : now.getTime()) + SPLIT_BILL_EXPIRY_WARNING_DAYS * DAY_MS;
  return new Date(Math.max(byAge, byWarning)).toISOString();
}

/** A bill became unsplit again: its 90 days start over. Best effort (migration 400). */
async function restartExpiry(db: D1Database, where: string, binds: unknown[]): Promise<void> {
  await db
    .prepare(`UPDATE split_bills SET pending_since = ?, expiry_warned_at = NULL WHERE ${where}`)
    .bind(new Date().toISOString(), ...binds)
    .run()
    .catch(() => undefined);
}

function mb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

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
  bucket: Bucket,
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
    return errorResponse("payload_too_large", "Photo too large. It must be at most 1.5 MB.", 413, requestId, {
      fields: { image: ["Must be at most 1.5 MB"] },
    });
  }
  const used = await usedBytes(db, actor.subjectId);
  if (used.bytes + bytes > SPLIT_BILL_STORAGE_LIMIT_BYTES) {
    return errorResponse(
      "quota_exceeded",
      `Your receipt storage is full (${mb(used.bytes)} of ${mb(SPLIT_BILL_STORAGE_LIMIT_BYTES)}). Delete old bills in Account → Bills to make room.`,
      413,
      requestId,
      { usedBytes: used.bytes, limitBytes: SPLIT_BILL_STORAGE_LIMIT_BYTES },
    );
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
  // R2 first, then the row: a failed insert leaves an orphan object, never a row without its photo.
  let key: string | null = null;
  if (bucket) {
    key = imageKey(row.owner_user_id, row.id);
    await bucket.put(key, decodeBase64(b64), { httpMetadata: { contentType: `image/${m[1]}` } });
  }
  try {
    await db
      .prepare(
        `INSERT INTO split_bills (id, owner_user_id, org_id, kind, scan, image, image_key, image_bytes, status, expense_id, expense_org_id, created_at, used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, NULL)`,
      )
      .bind(row.id, row.owner_user_id, row.org_id, row.kind, row.scan, key ? "" : image, key, bytes, row.created_at)
      .run();
  } catch (err) {
    await deleteImages(bucket, [key]).catch(() => undefined);
    throw err;
  }
  return successResponse<SplitBillResponse>({ bill: toBill(row) }, requestId, 201);
}

export async function listBills(url: URL, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const status = url.searchParams.get("status") ?? "all";
  if (status !== "pending" && status !== "used" && status !== "all") {
    return validationError(requestId, { status: ["Must be pending, used or all"] });
  }
  const where = status === "all" ? "" : " AND status = ?";
  const args: unknown[] = status === "all" ? [actor.subjectId] : [actor.subjectId, status];
  type Listed = BillRow & { pending_since?: string | null; expiry_warned_at?: string | null };
  const select = (cols: string) =>
    db
      .prepare(`SELECT ${cols} FROM split_bills WHERE owner_user_id = ?${where} ORDER BY created_at DESC, id DESC LIMIT 500`)
      .bind(...args)
      .all<Listed>();
  let rows: { results?: Listed[] };
  let dated = true;
  try {
    rows = await select(`${COLS}, pending_since, expiry_warned_at`);
  } catch {
    // Before migration 400: no expiry columns, so no expiry dates either.
    dated = false;
    rows = await select(COLS);
  }
  const expires = dated && (await expiryOn(db, actor.subjectId));
  const now = new Date();
  const bills = (rows.results ?? []).map((r) => ({
    ...toBill(r),
    expiresAt: expires && r.status === "pending" ? billExpiresAt(r.pending_since ?? r.created_at, r.expiry_warned_at ?? null, now) : null,
  }));
  return successResponse<ListSplitBillsResponse>({ bills }, requestId);
}

export async function getBillUsage(db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const [used, scans, expirePending] = await Promise.all([
    usedBytes(db, actor.subjectId),
    scansToday(db, actor.subjectId, new Date()),
    expiryOn(db, actor.subjectId),
  ]);
  return successResponse<SplitBillUsageResponse>(
    {
      usedBytes: used.bytes,
      limitBytes: SPLIT_BILL_STORAGE_LIMIT_BYTES,
      count: used.count,
      scansToday: scans,
      scanDailyLimit: SPLIT_SCAN_DAILY_LIMIT,
      expirePending,
      expiryDays: SPLIT_BILL_EXPIRY_DAYS,
    },
    requestId,
  );
}

/**
 * PUT /bills/settings { expirePending }: turn the expiry of your unsplit bills
 * on or off. Either way, earlier warnings are forgotten, so switching it back
 * on gives every bill a fresh warning and the days that follow it.
 */
export async function setBillSettings(request: Request, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const body = await readJson(request);
  if (!body || typeof body.expirePending !== "boolean") {
    return validationError(requestId, { expirePending: ["Must be true or false"] });
  }
  try {
    await db
      .prepare(
        `INSERT INTO split_bill_settings (user_id, expire_pending, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET expire_pending = excluded.expire_pending, updated_at = excluded.updated_at`,
      )
      .bind(actor.subjectId, body.expirePending ? 1 : 0, new Date().toISOString())
      .run();
  } catch {
    return errorResponse("unavailable", "Bill settings aren't ready yet. Try again in a few minutes.", 503, requestId);
  }
  await db
    .prepare(`UPDATE split_bills SET expiry_warned_at = NULL WHERE owner_user_id = ? AND status = 'pending' AND expiry_warned_at IS NOT NULL`)
    .bind(actor.subjectId)
    .run()
    .catch(() => undefined);
  return successResponse<SplitBillSettingsResponse>({ expirePending: body.expirePending }, requestId);
}

/**
 * A bill's photo never changes, so the response is cached privately for a
 * year (ETag = bill id + where it's stored, so the move to R2 revalidates).
 */
export async function getBillImage(
  request: Request,
  db: D1Database,
  bucket: Bucket,
  actor: ActorContext,
  billId: string,
  requestId: string,
): Promise<Response> {
  const row = await db
    .prepare(`SELECT image, image_key FROM split_bills WHERE id = ? AND owner_user_id = ?`)
    .bind(billId, actor.subjectId)
    .first<{ image: string; image_key: string | null }>();
  if (!row) return billNotFound(requestId);
  const etag = `"${billId}${row.image_key ? "-r2" : ""}"`;
  const cache = { "cache-control": "private, max-age=31536000, immutable", etag };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: cache });
  const image = await readImage(bucket, row);
  if (image === null) return errorResponse("not_found", "Photo not found", 404, requestId);
  const res = successResponse<SplitBillImageResponse>({ image }, requestId);
  for (const [k, v] of Object.entries(cache)) res.headers.set(k, v);
  return res;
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
    if (row.status !== "pending") await restartExpiry(db, `id = ?`, [billId]);
    return successResponse<SplitBillResponse>(
      { bill: toBill({ ...row, status: "pending", expense_id: null, expense_org_id: null, used_at: null }) },
      requestId,
    );
  }
  // UG-2: the expense may be a split without a group that someone else added.
  const expenseOrg = (await ungroupedOrg(db, "split_expenses", expenseId, actor.subjectId)) ?? orgUuid;
  const inv = await involvement(db, expenseOrg, expenseId, actor.subjectId);
  if (inv === null) return errorResponse("not_found", "Expense not found", 404, requestId);
  if (!inv) return errorResponse("forbidden", "You're not part of that expense", 403, requestId);
  const usedAt = new Date().toISOString();
  await db
    .prepare(`UPDATE split_bills SET status = 'used', expense_id = ?, expense_org_id = ?, used_at = ? WHERE id = ?`)
    .bind(expenseId, expenseOrg, usedAt, billId)
    .run();
  return successResponse<SplitBillResponse>(
    { bill: toBill({ ...row, status: "used", expense_id: expenseId, expense_org_id: expenseOrg, used_at: usedAt }) },
    requestId,
  );
}

export async function deleteBill(db: D1Database, bucket: Bucket, actor: ActorContext, billId: string, requestId: string): Promise<Response> {
  const row = await db
    .prepare(`SELECT image_key FROM split_bills WHERE id = ? AND owner_user_id = ?`)
    .bind(billId, actor.subjectId)
    .first<{ image_key: string | null }>();
  if (!row) return billNotFound(requestId);
  await db.prepare(`DELETE FROM split_bills WHERE id = ? AND owner_user_id = ?`).bind(billId, actor.subjectId).run();
  await deleteImages(bucket, [row.image_key]);
  return successResponse<DeleteSplitBillResponse>({ id: billId }, requestId);
}

/** Every photo a person stored, for account deletion. */
export async function deleteAllBillImages(db: D1Database, bucket: Bucket, userId: string): Promise<void> {
  if (!bucket) return;
  const rows = await db
    .prepare(`SELECT image_key FROM split_bills WHERE owner_user_id = ? AND image_key IS NOT NULL`)
    .bind(userId)
    .all<{ image_key: string }>();
  await deleteImages(bucket, (rows.results ?? []).map((r) => r.image_key));
}

/**
 * Admin, run by the owner after deploy: copy up to `limit` (≤ 50) photos
 * still held in D1 to R2, then empty their image column. Idempotent; call
 * again until `remaining` is 0.
 */
export async function moveBillImagesToR2(url: URL, db: D1Database, bucket: Bucket, requestId: string): Promise<Response> {
  if (!bucket) return errorResponse("unavailable", "No receipts bucket bound", 503, requestId);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") ?? 20) || 20));
  const rows = await db
    .prepare(`SELECT id, owner_user_id, image FROM split_bills WHERE image_key IS NULL AND image <> '' LIMIT ?`)
    .bind(limit)
    .all<{ id: string; owner_user_id: string; image: string }>();
  let moved = 0;
  let skipped = 0;
  for (const r of rows.results ?? []) {
    const m = r.image.replace(/\s+/g, "").match(IMAGE_RE);
    if (!m) {
      skipped++;
      continue;
    }
    const data = decodeBase64(m[2]!);
    const key = imageKey(r.owner_user_id, r.id);
    await bucket.put(key, data, { httpMetadata: { contentType: `image/${m[1]}` } });
    await db
      .prepare(`UPDATE split_bills SET image_key = ?, image_bytes = ?, image = '' WHERE id = ? AND image_key IS NULL`)
      .bind(key, data.length, r.id)
      .run();
    moved++;
  }
  const left = await db
    .prepare(`SELECT COUNT(*) AS n FROM split_bills WHERE image_key IS NULL AND image <> ''`)
    .first<{ n: number }>();
  return successResponse({ moved, skipped, remaining: Number(left?.n ?? 0) }, requestId);
}

export async function getExpenseReceipt(
  db: D1Database,
  bucket: Bucket,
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
      `SELECT ${COLS}, image, image_key FROM split_bills WHERE expense_org_id = ? AND expense_id = ? ORDER BY used_at DESC LIMIT 1`,
    )
    .bind(orgUuid, expenseId)
    .first<BillRow & { image: string; image_key: string | null }>();
  return successResponse<SplitExpenseReceiptResponse>(
    { bill: row ? toBill(row) : null, image: row ? await readImage(bucket, row) : null },
    requestId,
  );
}

/**
 * After an expense is deleted, its receipt either goes back to the saver's
 * Bills as unsplit (the default) or is deleted with it (?receipt=delete).
 */
export async function releaseExpenseReceipt(
  db: D1Database,
  bucket: Bucket,
  orgUuid: string,
  expenseId: string,
  remove: boolean,
): Promise<void> {
  if (remove) {
    const keys = await db
      .prepare(`SELECT image_key FROM split_bills WHERE expense_org_id = ? AND expense_id = ?`)
      .bind(orgUuid, expenseId)
      .all<{ image_key: string | null }>();
    await db.prepare(`DELETE FROM split_bills WHERE expense_org_id = ? AND expense_id = ?`).bind(orgUuid, expenseId).run();
    await deleteImages(bucket, (keys.results ?? []).map((r) => r.image_key));
    return;
  }
  // Back to unsplit: the 90 days start from now, not from when it was scanned.
  await restartExpiry(db, `expense_org_id = ? AND expense_id = ?`, [orgUuid, expenseId]);
  await db
    .prepare(
      `UPDATE split_bills SET status = 'pending', expense_id = NULL, expense_org_id = NULL, used_at = NULL
       WHERE expense_org_id = ? AND expense_id = ?`,
    )
    .bind(orgUuid, expenseId)
    .run();
}
