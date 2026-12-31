/**
 * Payment requests for people without an account (epic payment-requests, PQ-1).
 *
 * You share a card and a link with someone in your splits who hasn't joined:
 * what they owe you ('ask'), or what you say you sent them ('sent'). The link
 * carries a secret code and opens a page with no sign-in. Three rules hold
 * everywhere in this file:
 *
 * - the page shows only what is between the two people: no other names, and no
 *   amount that somebody else owes;
 * - nothing clears until the person who got the money says so: you for 'ask',
 *   they for 'sent';
 * - the code reads and answers one request. It can't claim the person.
 */
import type {
  CreateSplitPaymentRequestRequest,
  PublicSplitPaymentExpense,
  PublicSplitPaymentRequest,
  SplitExpensePayer,
  SplitPairSum,
  SplitPaymentRequest,
  SplitPaymentRequestKind,
  SplitPaymentRequestState,
  SplitSettlement,
} from "@saas/contracts/splits";
import { computeNetBalancesByCurrency, pairEffect, simplifyDebts } from "@saas/contracts/splits-math";
import type { Env } from "../env.js";
import { errorResponse, methodNotAllowed, successResponse, validationError } from "../http.js";
import { orgPublicId } from "../ids.js";
import type { RealtimeEvent } from "../realtime/hub.js";
import type { ActorContext } from "../router.js";
import { configurePush, createNotifications, formatMoney } from "./notifications.js";
import { SHARED_GROUPS_SQL, ungroupedExpense, ungroupedPayment } from "./ungrouped.js";

export const REQUEST_DAYS = 60;
const DAY_MS = 86_400_000;
const NOT_YET_NOTICE_MS = 60 * 60 * 1000;
const MAX_CENTS = 1_000_000_000_00;
const MAX_EXPENSES = 300;
const OPEN_STATES = `('sent', 'opened', 'said_paid')`;

export type PersonNamesFn = (db: D1Database, ids: Iterable<string>) => Promise<Map<string, string>>;

interface RequestRow {
  id: string;
  code: string;
  org_id: string;
  created_by: string;
  person_user_id: string;
  kind: SplitPaymentRequestKind;
  currency: string;
  amount_cents: number;
  whole_cents: number;
  state: SplitPaymentRequestState;
  said_cents: number | null;
  settlement_id: string | null;
  created_at: string;
  shared_at: string;
  opened_at: string | null;
  said_at: string | null;
  not_yet_at: string | null;
  closed_at: string | null;
}

const isPlaceholder = (id: string) => id.startsWith("frn_");
const expiresAt = (r: Pick<RequestRow, "shared_at">) => new Date(Date.parse(r.shared_at) + REQUEST_DAYS * DAY_MS).toISOString();
const expired = (r: Pick<RequestRow, "shared_at">, now = Date.now()) => Date.parse(expiresAt(r)) <= now;
const isOpen = (r: Pick<RequestRow, "state">) => r.state !== "confirmed" && r.state !== "cancelled";

function toRequest(r: RequestRow): SplitPaymentRequest {
  return {
    id: r.id,
    code: r.code,
    personUserId: r.person_user_id,
    kind: r.kind,
    currency: r.currency,
    amountCents: r.amount_cents,
    state: r.state,
    saidCents: r.said_cents,
    createdAt: r.created_at,
    sharedAt: r.shared_at,
    openedAt: r.opened_at,
    saidAt: r.said_at,
    notYetAt: r.not_yet_at,
    closedAt: r.closed_at,
    expiresAt: expiresAt(r),
  };
}

function newId(): string {
  return `prq_${Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const CODE_RE = /^[A-Za-z0-9]{24}$/;

/** 24 letters and digits, about 142 random bits: nobody finds one by trying. */
function newCode(): string {
  let out = "";
  while (out.length < 24) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      // 248 = 4 × 62: dropping the rest keeps every character equally likely.
      if (b < 248 && out.length < 24) out += ALPHABET[b % 62];
    }
  }
  return out;
}

// ── What is between two people ──────────────────────────────────────────────

interface LedgerExpense {
  id: string;
  groupId: string | null;
  currency: string;
  description: string;
  category: string;
  amountCents: number;
  date: string;
  payers: SplitExpensePayer[];
  shares: Array<{ userId: string; owedCents: number }>;
}

interface LedgerPayment {
  groupId: string | null;
  currency: string;
  fromUserId: string;
  toUserId: string;
  amountCents: number;
}

interface Ledger {
  expenses: LedgerExpense[];
  payments: LedgerPayment[];
  groups: Map<string, { name: string; orgId: string }>;
}

/** Everything your balances are made of: the same rows as Home (`getOrgBalances` in router.ts). */
async function readLedger(db: D1Database, orgUuid: string, me: string): Promise<Ledger> {
  const inScope = `(org_id = ?1 OR group_id IN (${SHARED_GROUPS_SQL}))`;
  const live = `(${inScope} OR ${ungroupedExpense("?2")}) AND deleted_at IS NULL AND COALESCE(status, 'finalized') = 'finalized'`;
  const ids = `SELECT id FROM split_expenses WHERE ${live}`;
  const [expRes, payRes, owedRes, setRes, grpRes] = (await db.batch([
    db
      .prepare(
        `SELECT id, group_id, currency, description, category, amount_cents, expense_date FROM split_expenses WHERE ${live}
         ORDER BY expense_date DESC, created_at DESC`,
      )
      .bind(orgUuid, me),
    db.prepare(`SELECT expense_id, user_id, paid_cents FROM split_expense_payers WHERE expense_id IN (${ids})`).bind(orgUuid, me),
    db.prepare(`SELECT expense_id, user_id, owed_cents FROM split_expense_shares WHERE expense_id IN (${ids})`).bind(orgUuid, me),
    db
      .prepare(
        `SELECT group_id, currency, from_user_id, to_user_id, amount_cents FROM split_settlements
         WHERE (${inScope} OR ${ungroupedPayment("?2")}) AND deleted_at IS NULL`,
      )
      .bind(orgUuid, me),
    db.prepare(`SELECT id, name, org_id FROM split_groups WHERE org_id = ?1 OR id IN (${SHARED_GROUPS_SQL})`).bind(orgUuid, me),
  ])) as unknown as [
    { results?: Array<{ id: string; group_id: string | null; currency: string; description: string; category: string; amount_cents: number; expense_date: string }> },
    { results?: Array<{ expense_id: string; user_id: string; paid_cents: number }> },
    { results?: Array<{ expense_id: string; user_id: string; owed_cents: number }> },
    { results?: Array<{ group_id: string | null; currency: string; from_user_id: string; to_user_id: string; amount_cents: number }> },
    { results?: Array<{ id: string; name: string; org_id: string }> },
  ];
  const byId = new Map<string, LedgerExpense>();
  for (const e of expRes.results ?? []) {
    byId.set(e.id, {
      id: e.id,
      groupId: e.group_id,
      currency: e.currency,
      description: e.description,
      category: e.category,
      amountCents: e.amount_cents,
      date: e.expense_date.slice(0, 10),
      payers: [],
      shares: [],
    });
  }
  for (const p of payRes.results ?? []) byId.get(p.expense_id)?.payers.push({ userId: p.user_id, paidCents: p.paid_cents });
  for (const s of owedRes.results ?? []) byId.get(s.expense_id)?.shares.push({ userId: s.user_id, owedCents: s.owed_cents });
  return {
    expenses: [...byId.values()],
    payments: (setRes.results ?? []).map((s) => ({
      groupId: s.group_id,
      currency: s.currency,
      fromUserId: s.from_user_id,
      toUserId: s.to_user_id,
      amountCents: s.amount_cents,
    })),
    groups: new Map((grpRes.results ?? []).map((g) => [g.id, { name: g.name, orgId: g.org_id }])),
  };
}

interface PairView {
  sum: SplitPairSum;
  expenses: Array<{ expense: LedgerExpense; cents: number }>;
  /** Where a payment for this balance belongs: the group most of it comes from, as Settle up does. */
  groupId: string | null;
}

/**
 * What adds up to the balance between `me` and `other`, one entry per
 * currency. The balance is the app's own: worked out over everyone you split
 * with, in the fewest payments, so part of it may be evened out through
 * somebody else. `evenedCents` is that part, so the sum always adds up.
 */
export function pairViews(ledger: Ledger, me: string, other: string): Map<string, PairView> {
  const out = new Map<string, PairView>();
  const byGroup = new Map<string, Map<string | null, number>>();
  const view = (currency: string): PairView => {
    let v = out.get(currency);
    if (!v) {
      v = {
        sum: {
          currency,
          balanceCents: 0,
          lentCents: 0,
          borrowedCents: 0,
          settledCents: 0,
          evenedCents: 0,
          expenseCount: 0,
          expenseTotalCents: 0,
          groups: [],
          withoutGroup: false,
        },
        expenses: [],
        groupId: null,
      };
      out.set(currency, v);
      byGroup.set(currency, new Map());
    }
    return v;
  };
  const count = (currency: string, groupId: string | null, cents: number) => {
    const m = byGroup.get(currency)!;
    m.set(groupId, (m.get(groupId) ?? 0) + cents);
  };

  for (const e of ledger.expenses) {
    const cents = pairEffect(e, me, other);
    if (cents === 0) continue;
    const v = view(e.currency);
    v.expenses.push({ expense: e, cents });
    if (cents > 0) v.sum.lentCents += cents;
    else v.sum.borrowedCents -= cents;
    v.sum.expenseCount += 1;
    v.sum.expenseTotalCents += e.amountCents;
    const name = e.groupId ? ledger.groups.get(e.groupId)?.name : undefined;
    if (!name) v.sum.withoutGroup = true;
    else if (!v.sum.groups.includes(name)) v.sum.groups.push(name);
    count(e.currency, e.groupId, cents);
  }
  for (const p of ledger.payments) {
    const cents = p.fromUserId === other && p.toUserId === me ? p.amountCents : p.fromUserId === me && p.toUserId === other ? -p.amountCents : 0;
    if (cents === 0) continue;
    view(p.currency).sum.settledCents += cents;
    count(p.currency, p.groupId, -cents);
  }
  for (const t of simplifyDebts(computeNetBalancesByCurrency(ledger.expenses, ledger.payments))) {
    if (t.fromUserId === other && t.toUserId === me) view(t.currency).sum.balanceCents += t.amountCents;
    else if (t.fromUserId === me && t.toUserId === other) view(t.currency).sum.balanceCents -= t.amountCents;
  }
  for (const [currency, v] of out) {
    const s = v.sum;
    s.evenedCents = s.balanceCents - (s.lentCents - s.borrowedCents - s.settledCents);
    const sign = Math.sign(s.balanceCents);
    let most = 0;
    for (const [groupId, cents] of byGroup.get(currency)!) {
      if (cents * sign > most) {
        most = cents * sign;
        v.groupId = groupId && ledger.groups.has(groupId) ? groupId : null;
      }
    }
  }
  return out;
}

/** What is still owed in the request's own direction; 0 once it's settled or has turned around. */
const stillOwed = (r: Pick<RequestRow, "kind">, v: PairView | undefined) =>
  Math.max(0, r.kind === "ask" ? (v?.sum.balanceCents ?? 0) : -(v?.sum.balanceCents ?? 0));

// ── Yours: share, see, cancel, answer ───────────────────────────────────────

/** GET /payment-requests: the open ones you shared. */
export async function listPaymentRequests(db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const rows = await db
    .prepare(`SELECT * FROM split_payment_requests WHERE created_by = ? AND state IN ${OPEN_STATES} ORDER BY shared_at DESC LIMIT 200`)
    .bind(actor.subjectId)
    .all<RequestRow>()
    .then((r) => r.results ?? [])
    // The table arrives with migration 460; until then there are none.
    .catch(() => [] as RequestRow[]);
  // What they said they paid still needs your answer, however old the link is.
  return successResponse({ requests: rows.filter((r) => r.state === "said_paid" || !expired(r)).map(toRequest) }, requestId);
}

/** GET /payment-requests/sums?person=: what the card would say, per currency. */
export async function paymentRequestSums(url: URL, db: D1Database, orgUuid: string, actor: ActorContext, requestId: string): Promise<Response> {
  const person = url.searchParams.get("person") ?? "";
  if (!person || person === actor.subjectId) return validationError(requestId, { person: ["person is required"] });
  const views = pairViews(await readLedger(db, orgUuid, actor.subjectId), actor.subjectId, person);
  return successResponse({ sums: [...views.values()].map((v) => v.sum).filter((s) => s.balanceCents !== 0) }, requestId);
}

/**
 * POST /payment-requests: share a card. Sharing again with the same person in
 * the same currency keeps the link and changes the amount.
 */
export async function createPaymentRequest(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: CreateSplitPaymentRequestRequest;
  try {
    body = (await request.json()) as CreateSplitPaymentRequestRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const person = typeof body?.personUserId === "string" ? body.personUserId : "";
  if (!isPlaceholder(person)) {
    return validationError(requestId, { personUserId: ["Only someone who hasn't joined SplitEco needs a link. Send a reminder instead."] });
  }
  const currency = typeof body.currency === "string" && /^[A-Za-z]{3}$/.test(body.currency) ? body.currency.toUpperCase() : null;
  if (!currency) return validationError(requestId, { currency: ["currency must be a 3-letter code"] });
  if (!Number.isInteger(body.amountCents) || body.amountCents <= 0) {
    return validationError(requestId, { amountCents: ["amountCents must be a positive integer"] });
  }

  const balance = pairViews(await readLedger(db, orgUuid, actor.subjectId), actor.subjectId, person).get(currency)?.sum.balanceCents ?? 0;
  if (balance === 0) return errorResponse("conflict", "You're already settled up", 409, requestId);
  const kind: SplitPaymentRequestKind = balance > 0 ? "ask" : "sent";
  const whole = Math.abs(balance);
  if (body.amountCents > whole) {
    return validationError(requestId, { amountCents: [`Up to ${formatMoney(whole, currency)}, which is what's owed`] });
  }

  const now = new Date().toISOString();
  for (let attempt = 0; ; attempt++) {
    const existing = await db
      .prepare(`SELECT * FROM split_payment_requests WHERE created_by = ? AND person_user_id = ? AND currency = ? AND state IN ${OPEN_STATES}`)
      .bind(actor.subjectId, person, currency)
      .first<RequestRow>();
    if (existing?.state === "said_paid") {
      return errorResponse("conflict", "They've said they paid. Answer that first.", 409, requestId);
    }
    if (existing && !expired(existing)) {
      const changed = await db
        .prepare(
          `UPDATE split_payment_requests SET kind = ?, amount_cents = ?, whole_cents = ?, org_id = ?, state = 'sent', shared_at = ?,
             opened_at = NULL, not_yet_at = NULL WHERE id = ? AND state IN ('sent', 'opened') RETURNING *`,
        )
        .bind(kind, body.amountCents, whole, orgUuid, now, existing.id)
        .first<RequestRow>();
      if (changed) return successResponse({ request: toRequest(changed) }, requestId);
      if (attempt >= 2) return errorResponse("conflict", "This request has just changed. Please try again.", 409, requestId);
      continue; // answered or cancelled in between: look again
    }
    // An old link stays dead: whoever still has it doesn't get the new one.
    if (existing) {
      await db.prepare(`UPDATE split_payment_requests SET state = 'cancelled', closed_at = ? WHERE id = ?`).bind(now, existing.id).run();
    }
    try {
      const made = await db
        .prepare(
          `INSERT INTO split_payment_requests (id, code, org_id, created_by, person_user_id, kind, currency, amount_cents, whole_cents, created_at, shared_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
        )
        .bind(newId(), newCode(), orgUuid, actor.subjectId, person, kind, currency, body.amountCents, whole, now, now)
        .first<RequestRow>();
      return successResponse({ request: toRequest(made!) }, requestId, 201);
    } catch (err) {
      if (attempt >= 2) throw err;
      // Shared from two devices at once: the unique index kept one; use it.
    }
  }
}

const mine = (db: D1Database, id: string, actor: ActorContext) =>
  db.prepare(`SELECT * FROM split_payment_requests WHERE id = ? AND created_by = ?`).bind(id, actor.subjectId).first<RequestRow>();

const byId = async (db: D1Database, id: string) =>
  (await db.prepare(`SELECT * FROM split_payment_requests WHERE id = ?`).bind(id).first<RequestRow>())!;

/** DELETE /payment-requests/{id}: the link stops working. */
export async function cancelPaymentRequest(db: D1Database, id: string, actor: ActorContext, requestId: string): Promise<Response> {
  if (!(await mine(db, id, actor))) return errorResponse("not_found", "Request not found", 404, requestId);
  await db
    .prepare(`UPDATE split_payment_requests SET state = 'cancelled', closed_at = ? WHERE id = ? AND state IN ${OPEN_STATES}`)
    .bind(new Date().toISOString(), id)
    .run();
  return successResponse({ request: toRequest(await byId(db, id)) }, requestId);
}

/** POST /payment-requests/{id}/not-yet: what they say they paid hasn't come. */
export async function paymentNotArrived(db: D1Database, id: string, actor: ActorContext, requestId: string): Promise<Response> {
  if (!(await mine(db, id, actor))) return errorResponse("not_found", "Request not found", 404, requestId);
  await db
    .prepare(
      `UPDATE split_payment_requests SET state = 'opened', not_yet_at = ?, said_cents = NULL, said_at = NULL
       WHERE id = ? AND kind = 'ask' AND state = 'said_paid'`,
    )
    .bind(new Date().toISOString(), id)
    .run();
  return successResponse({ request: toRequest(await byId(db, id)) }, requestId);
}

/** POST /payment-requests/{id}/confirm: the money they said they paid has come. */
export async function confirmPaymentRequest(db: D1Database, id: string, actor: ActorContext, requestId: string): Promise<Response> {
  const row = await mine(db, id, actor);
  if (!row) return errorResponse("not_found", "Request not found", 404, requestId);
  if (row.kind !== "ask") return errorResponse("conflict", "They confirm this one, because the money went to them", 409, requestId);
  if (row.state === "cancelled") return errorResponse("conflict", "This request was cancelled", 409, requestId);
  if (row.state !== "confirmed" && row.state !== "said_paid") {
    return errorResponse("conflict", "They haven't said they paid yet. Use Settle up to record a payment.", 409, requestId);
  }
  const { request, settlement } = await settle(db, row);
  return successResponse({ request: toRequest(request), settlement }, requestId);
}

/**
 * Record the payment and close the request, once. The payment's id comes from
 * the request's, and both statements look for a request that is still open, so
 * a second tap or a second device finds nothing left to do.
 */
async function settle(db: D1Database, row: RequestRow): Promise<{ request: RequestRow; settlement: SplitSettlement | null }> {
  if (!isOpen(row)) return { request: row, settlement: null };
  const now = new Date().toISOString();
  const ledger = await readLedger(db, row.org_id, row.created_by);
  const view = pairViews(ledger, row.created_by, row.person_user_id).get(row.currency);
  if (stillOwed(row, view) === 0) {
    // Settled another way meanwhile: close it, and don't count the money twice.
    await db
      .prepare(`UPDATE split_payment_requests SET state = 'confirmed', closed_at = ? WHERE id = ? AND state IN ${OPEN_STATES}`)
      .bind(now, row.id)
      .run();
    return { request: await byId(db, row.id), settlement: null };
  }
  const groupId = view!.groupId;
  const orgUuid = groupId ? ledger.groups.get(groupId)!.orgId : row.org_id;
  const settlementId = `stl_${row.id.slice(4)}`;
  const method = row.currency === "INR" ? "upi" : "other";
  const open = row.kind === "ask" ? `('said_paid')` : `('sent', 'opened')`;
  const [inserted] = (await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO split_settlements (id, org_id, group_id, from_user_id, to_user_id, currency, amount_cents, payment_method, note, settled_at, created_by)
         SELECT ?, ?, ?, CASE kind WHEN 'ask' THEN person_user_id ELSE created_by END, CASE kind WHEN 'ask' THEN created_by ELSE person_user_id END,
                currency, CASE kind WHEN 'ask' THEN said_cents ELSE amount_cents END, ?, NULL, ?, created_by
           FROM split_payment_requests WHERE id = ? AND state IN ${open}
         RETURNING *`,
      )
      .bind(settlementId, orgUuid, groupId, method, now, row.id),
    db
      .prepare(`UPDATE split_payment_requests SET state = 'confirmed', settlement_id = ?, closed_at = ? WHERE id = ? AND state IN ${open}`)
      .bind(settlementId, now, row.id),
  ])) as unknown as [{ results?: Array<{ from_user_id: string; to_user_id: string; amount_cents: number }> }];
  const s = inserted?.results?.[0];
  const settlement: SplitSettlement | null = s
    ? {
        id: settlementId,
        orgId: orgPublicId(orgUuid),
        groupId,
        fromUserId: s.from_user_id,
        toUserId: s.to_user_id,
        currency: row.currency,
        amountCents: s.amount_cents,
        paymentMethod: method,
        note: null,
        settledAt: now,
        createdBy: row.created_by,
      }
    : null;
  return { request: await byId(db, row.id), settlement };
}

// ── Joining and leaving ─────────────────────────────────────────────────────

/** Someone joined as `placeholderId`: their requests follow them, one open one per pair and currency. */
export async function moveRequestsTo(db: D1Database, placeholderId: string, userId: string): Promise<void> {
  const now = new Date().toISOString();
  try {
    await db.batch([
      // Yours about a person who turned out to be you.
      db
        .prepare(`UPDATE split_payment_requests SET state = 'cancelled', closed_at = ? WHERE person_user_id = ? AND created_by = ? AND state IN ${OPEN_STATES}`)
        .bind(now, placeholderId, userId),
      db.prepare(`UPDATE OR IGNORE split_payment_requests SET person_user_id = ? WHERE person_user_id = ?`).bind(userId, placeholderId),
      // The account already has an open one from the same person: keep that, end this.
      db
        .prepare(`UPDATE split_payment_requests SET person_user_id = ?, state = 'cancelled', closed_at = ? WHERE person_user_id = ?`)
        .bind(userId, now, placeholderId),
    ]);
  } catch (err) {
    // Before migration 460 there is no table, and nothing to move.
    console.warn("splits: moving payment requests failed", err);
  }
}

/** Closing an account ends the links it shared and the ones about it. */
export async function forgetRequests(db: D1Database, userId: string): Promise<void> {
  await db
    .prepare(`DELETE FROM split_payment_requests WHERE created_by = ? OR person_user_id = ?`)
    .bind(userId, userId)
    .run()
    .catch(() => undefined);
}

// ── The link: no account, the code is the key ───────────────────────────────

const PAY_PATH_RE = /^\/v1\/pay\/([^/]+)(?:\/(opened|paid|received|not-received))?$/;

export const isPayPath = (pathname: string): boolean => PAY_PATH_RE.test(pathname);

/**
 * GET  /v1/pay/{code}              what the page shows. Changes nothing, so a
 *                                  chat app's preview can't count as opening.
 * POST /v1/pay/{code}/opened       the page is on somebody's screen
 * POST /v1/pay/{code}/paid         "Yes, I've paid" {amountCents?}
 * POST /v1/pay/{code}/received     "Yes, it came" (money you sent them)
 * POST /v1/pay/{code}/not-received "Not yet"
 */
export async function handlePayLink(request: Request, env: Env, requestId: string, names: PersonNamesFn, ctx?: ExecutionContext): Promise<Response> {
  const res = await payLink(request, env, requestId, names, ctx);
  res.headers.set("cache-control", "no-store");
  res.headers.set("x-robots-tag", "noindex, nofollow");
  return res;
}

async function payLink(request: Request, env: Env, requestId: string, names: PersonNamesFn, ctx?: ExecutionContext): Promise<Response> {
  const m = new URL(request.url).pathname.match(PAY_PATH_RE);
  if (!m) return errorResponse("not_found", "Not found", 404, requestId);
  if (request.method !== (m[2] ? "POST" : "GET")) return methodNotAllowed(requestId);
  const db = env.PLATFORM_DB;
  if (!db) return errorResponse("internal_error", "Database unavailable", 503, requestId);

  const row = CODE_RE.test(m[1]!)
    ? await db.prepare(`SELECT * FROM split_payment_requests WHERE code = ?`).bind(m[1]!).first<RequestRow>()
    : null;
  if (!row) return errorResponse("not_found", "This link doesn't work", 404, requestId);
  if (row.state === "cancelled" || (row.state !== "said_paid" && expired(row))) {
    return errorResponse("gone", "This link has stopped working. Ask for a new one.", 410, requestId);
  }

  configurePush(env.VAPID_PRIVATE_KEY, env.PUSH_SUBJECT, env.FCM_SERVICE_ACCOUNT);
  const later = async (work: Promise<unknown>) => {
    const safe = work.catch((err: unknown) => console.warn("splits: telling the person who asked failed", err));
    if (ctx) ctx.waitUntil(safe);
    else await safe;
  };
  const tell = (event: Omit<RealtimeEvent, "by">, title?: string, body?: string, extra: { settlement?: SplitSettlement; cents?: number } = {}) =>
    later(
      (async () => {
        const person = (await names(db, [row.person_user_id])).get(row.person_user_id) ?? "Your friend";
        if (title) {
          await createNotifications(db, row.org_id, [
            {
              recipientUserId: row.created_by,
              type: "payment_recorded",
              title: title.replace("{name}", person),
              body: body ?? "",
              groupId: extra.settlement?.groupId ?? null,
              settlementId: extra.settlement?.id ?? null,
              actorUserId: row.person_user_id,
              actorName: person,
              amountCents: extra.cents ?? null,
              currency: row.currency,
            },
          ]);
        }
        const hub = env.REALTIME_HUB;
        if (hub) await hub.get(hub.idFromName(row.created_by)).publish({ ...event, by: row.person_user_id });
      })(),
    );
  const now = new Date().toISOString();
  const answer = async (r: RequestRow) => successResponse(await publicView(db, r, names), requestId);

  switch (m[2]) {
    case undefined:
      return answer(row);

    case "opened": {
      const res = await db
        .prepare(`UPDATE split_payment_requests SET state = 'opened', opened_at = ? WHERE id = ? AND state = 'sent'`)
        .bind(now, row.id)
        .run();
      if (res.meta?.changes) await tell({ type: "request.changed", id: row.id });
      return successResponse({ opened: true }, requestId);
    }

    case "paid": {
      if (row.kind !== "ask") return errorResponse("conflict", "There's nothing to pay here", 409, requestId);
      if (row.state === "confirmed" || row.state === "said_paid") return answer(row);
      const body = (await request.json().catch(() => null)) as { amountCents?: unknown } | null;
      const owed = await dueNow(db, row);
      const cents = body?.amountCents ?? owed;
      if (!Number.isInteger(cents) || (cents as number) > MAX_CENTS || (cents as number) < 0) {
        return validationError(requestId, { amountCents: ["Enter the amount you paid"] });
      }
      if (cents === 0) return errorResponse("conflict", "You're already settled up", 409, requestId);
      const res = await db
        .prepare(
          `UPDATE split_payment_requests SET state = 'said_paid', said_cents = ?, said_at = ?, opened_at = COALESCE(opened_at, ?), not_yet_at = NULL
           WHERE id = ? AND state IN ('sent', 'opened')`,
        )
        .bind(cents, now, now, row.id)
        .run();
      if (res.meta?.changes) {
        await tell(
          { type: "request.changed", id: row.id },
          `{name} says they've paid ${formatMoney(cents as number, row.currency)}`,
          "Check your bank or UPI app, then confirm it",
          { cents: cents as number },
        );
      }
      return answer(await byId(db, row.id));
    }

    case "received": {
      if (row.kind !== "sent") return errorResponse("conflict", "The person who asked confirms this one", 409, requestId);
      const { request: closed, settlement } = await settle(db, row);
      if (settlement) {
        await tell(
          { type: "payment.added", groupId: settlement.groupId, id: settlement.id },
          `{name} got your ${formatMoney(settlement.amountCents, row.currency)}`,
          "Payment recorded",
          { settlement, cents: settlement.amountCents },
        );
      }
      return answer(closed);
    }

    case "not-received": {
      if (row.kind !== "sent") return errorResponse("conflict", "The person who asked confirms this one", 409, requestId);
      const res = await db
        .prepare(
          `UPDATE split_payment_requests SET state = 'opened', opened_at = COALESCE(opened_at, ?1), not_yet_at = ?1
           WHERE id = ?2 AND state IN ('sent', 'opened') AND (not_yet_at IS NULL OR not_yet_at < ?3)`,
        )
        .bind(now, row.id, new Date(Date.now() - NOT_YET_NOTICE_MS).toISOString())
        .run();
      if (res.meta?.changes) {
        await tell(
          { type: "request.changed", id: row.id },
          `{name} says ${formatMoney(row.amount_cents, row.currency)} hasn't arrived yet`,
          "Check the payment in your bank or UPI app",
          { cents: row.amount_cents },
        );
      }
      return answer(await byId(db, row.id));
    }

    default:
      return errorResponse("not_found", "Not found", 404, requestId);
  }
}

/** What to pay today: the whole balance as it is now, or the part that was asked for, if that much is still owed. */
function due(row: RequestRow, owed: number): number {
  if (row.kind === "sent") return row.amount_cents;
  return row.amount_cents === row.whole_cents ? owed : Math.min(row.amount_cents, owed);
}

async function dueNow(db: D1Database, row: RequestRow): Promise<number> {
  const view = pairViews(await readLedger(db, row.org_id, row.created_by), row.created_by, row.person_user_id).get(row.currency);
  return due(row, stillOwed(row, view));
}

async function publicView(db: D1Database, row: RequestRow, names: PersonNamesFn): Promise<PublicSplitPaymentRequest> {
  const open = isOpen(row);
  const [who, ledger, handle] = await Promise.all([
    names(db, [row.created_by, row.person_user_id]),
    // Once it's closed the page only says so: later expenses aren't part of it.
    open ? readLedger(db, row.org_id, row.created_by) : null,
    open && row.kind === "ask"
      ? db
          .prepare(`SELECT upi_id FROM split_payment_handles WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1`)
          .bind(row.created_by)
          .first<{ upi_id: string }>()
      : null,
  ]);
  const view = ledger ? pairViews(ledger, row.created_by, row.person_user_id).get(row.currency) : undefined;
  const amount = !open || row.state === "said_paid" ? (row.said_cents ?? row.amount_cents) : due(row, stillOwed(row, view));
  const expenses: PublicSplitPaymentExpense[] = (view?.expenses ?? []).slice(0, MAX_EXPENSES).map(({ expense: e, cents }) => ({
    description: e.description,
    category: e.category,
    date: e.date,
    groupName: (e.groupId && ledger!.groups.get(e.groupId)?.name) || null,
    billCents: e.amountCents,
    splitBetween: e.shares.filter((s) => s.owedCents > 0).length,
    cents,
  }));
  return {
    kind: row.kind,
    state: row.state as Exclude<SplitPaymentRequestState, "cancelled">,
    fromName: who.get(row.created_by) ?? "Your friend",
    toName: who.get(row.person_user_id) ?? "you",
    currency: row.currency,
    amountCents: amount,
    askedCents: row.amount_cents,
    changed: row.kind === "ask" && (row.state === "sent" || row.state === "opened") && amount !== row.amount_cents,
    sum: view?.sum ?? null,
    expenses,
    upiId: row.currency === "INR" ? (handle?.upi_id ?? null) : null,
    sharedAt: row.shared_at,
    notYet: row.not_yet_at !== null,
  };
}
