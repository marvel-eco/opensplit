import {
  bindPersonPhone,
  joinWaitingPeople,
  linkPersonToFriend,
  listUnjoinedPeople,
  unbindPersonPhone,
  type ImportedPeopleDeps,
} from "./imported-people.js";
import { filteredExpenseRows, getInsights, hasExpenseFilters } from "./insights.js";
import type { Env } from "../env.js";
import type { ActorContext } from "../router.js";
import type {
  AddGroupMemberRequest,
  CreateRecurringRuleRequest,
  CreateSplitCommentRequest,
  CreateSplitExpenseRequest,
  CreateSplitGroupRequest,
  CreateSplitSettlementRequest,
  CurrencyAmount,
  FriendSummary,
  GroupBalancesResponse,
  MemberBalance,
  OrgBalancesResponse,
  RecurringCadence,
  SettlementPaymentMethod,
  SplitActivityItem,
  SplitComment,
  SplitDraftState,
  SplitExpense,
  SplitExpenseCategory,
  SplitExpensePayer,
  SplitExpenseShare,
  SplitExpenseStatus,
  SplitGroup,
  SplitGroupMember,
  SplitGroupType,
  SplitMethod,
  SplitRecurringRule,
  SplitSettlement,
  UpdateSplitExpenseRequest,
  UpdateSplitGroupRequest,
  CreateSplitFriendRequest,
  SplitFriend,
  SplitSettlementComment,
  SplitExpenseChange,
  SplitExpenseHistoryEntry,
  SplitwiseImportPreview,
  SplitwiseImportRequest,
  SplitInvitePreview,
  SplitPersonInvite,
  JoinSplitInviteRequest,
  SplitPaymentHandle,
  SetSplitPaymentHandleRequest,
  SplitEvent,
  CreateSplitEventRequest,
  UpdateSplitEventRequest,
} from "@saas/contracts/splits";
import {
  SplitwiseCsvError,
  mapCategory,
  parseSplitwiseCsv,
  rebuildRow,
  toSplitwiseCsv,
  type ExportLine,
  type ParsedSplitwiseCsv,
} from "./splitwise-csv.js";
import { errorResponse, methodNotAllowed, successResponse, validationError } from "../http.js";
import { ACTOR_DELEGATION_ID_HEADER, ACTOR_PARTNER_CLIENT_HEADER } from "@saas/contracts/delegations";
import { adminAnalytics, isAdmin } from "./admin-analytics.js";
import { withIdempotency } from "./idempotency.js";
import { publishWrite } from "../realtime/publish.js";
import { SHARED_GROUPS_SQL, inSplitSql, ungroupedExpense, ungroupedOrg, ungroupedPayment } from "./ungrouped.js";
import {
  cancelPaymentRequest,
  confirmPaymentRequest,
  createPaymentRequest,
  forgetRequests,
  handlePayLink,
  listPaymentRequests,
  moveRequestsTo,
  paymentNotArrived,
  paymentRequestSums,
} from "./payment-requests.js";
import { fetchAuthorizationContext } from "../membership-client.js";
import { orgPublicId, parseOrgPublicId } from "../ids.js";
import {
  computeExpenseSplit,
  computeNetBalancesByCurrency,
  simplifyDebts,
  pairwiseDebts,
} from "./math.js";
import { handleScan } from "./scan.js";
import { deleteBudget, listBudgets, setBudget } from "./budgets.js";
import { deletePhone, getPhone, matchContacts, startPhoneVerification, updatePhone, verifyPhone, verifyPhoneSms } from "./phone.js";
import {
  deleteAllBillImages,
  deleteBill,
  getBillImage,
  getBillUsage,
  getExpenseReceipt,
  linkBill,
  listBills,
  moveBillImagesToR2,
  releaseExpenseReceipt,
  saveBill,
  setBillSettings,
} from "./bills.js";
import {
  getNotificationPreferences,
  listNotifications,
  markNotificationsRead,
  clearNotifications,
  configurePush,
  deleteNativePushToken,
  saveNativePushToken,
  deletePushSubscription,
  getPushKey,
  savePushSubscription,
  sendTestPush,
  notifyExpense,
  notifyExpenseComment,
  notifyMemberAdded,
  notifyOpenSplitNudge,
  notifyPayment,
  notifySettlementComment,
  sendReminder,
  setNotificationPreferences,
} from "./notifications.js";

/**
 * Run a notification side effect after a successful write, reading the
 * handler's own response. Notifications never fail (or change) the write.
 */
// Set per request: notifications (and their pushes) run after the response
// is sent when the runtime gives us waitUntil; inline otherwise (tests).
type Background = ((work: Promise<unknown>) => void) | null;

async function afterOkWith(
  background: Background,
  res: Response,
  fn: (data: Record<string, any>) => Promise<void>, // eslint-disable-line @typescript-eslint/no-explicit-any
): Promise<Response> {
  if (res.status >= 300) return res;
  try {
    const json = (await res.clone().json()) as { data?: Record<string, unknown> };
    if (!json.data) return res;
    const work = fn(json.data).catch((err: unknown) => console.warn("splits: notification failed", err));
    if (background) background(work);
    else await work;
  } catch (err) {
    console.warn("splits: notification failed", err);
  }
  return res;
}

async function memberIds(db: D1Database, orgUuid: string, groupId: string): Promise<Set<string>> {
  const res = await db
    .prepare(`SELECT user_id FROM split_group_members WHERE org_id = ? AND group_id = ?`)
    .bind(orgUuid, groupId)
    .all<{ user_id: string }>();
  return new Set((res.results ?? []).map((r) => r.user_id));
}

const AVATAR_PALETTE = [
  "#2F7D4F",
  "#C0506E",
  "#5C6BC0",
  "#26A69A",
  "#AB47BC",
  "#EC407A",
  "#FFA726",
  "#29B6F6",
];

function prefixedId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return `${prefix}_${hex}`;
}

function inviteToken(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length]!;
}

function normalizeCurrency(input: unknown, fallback = "USD"): string {
  if (typeof input !== "string") return fallback;
  const trimmed = input.trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(trimmed)) return trimmed;
  return fallback;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

const VALID_GROUP_TYPES = new Set<SplitGroupType>(["home", "trip", "couple", "other"]);

/** Each person's Personal space has a fixed id, so get-or-create can't make two. */
export function personalGroupId(userId: string): string {
  return `grp_personal_${userId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}
const isPersonalGroup = (groupId: string) => groupId.startsWith("grp_personal_");
const VALID_CATEGORIES = new Set<SplitExpenseCategory>([
  "food",
  "transport",
  "lodging",
  "utilities",
  "entertainment",
  "groceries",
  "general",
]);
const VALID_METHODS = new Set<SplitMethod>([
  "equal",
  "exact",
  "percentage",
  "shares",
  "itemized",
]);
const VALID_PAYMENT_METHODS = new Set<SettlementPaymentMethod>([
  "cash",
  "upi",
  "venmo",
  "bank",
  "other",
]);
const VALID_CADENCES = new Set<RecurringCadence>([
  "weekly",
  "biweekly",
  "monthly",
  "yearly",
]);

interface GroupRow {
  id: string;
  org_id: string;
  name: string;
  type: SplitGroupType;
  icon: string;
  default_currency: string;
  simplify_debts: number;
  invite_code: string;
  created_by: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface MemberRow {
  id: string;
  org_id: string;
  group_id: string;
  user_id: string;
  display_name: string;
  email: string | null;
  avatar_color: string;
  role: "admin" | "member";
  joined_at: string;
}

interface ExpenseRow {
  id: string;
  org_id: string;
  group_id: string | null;
  description: string;
  category: SplitExpenseCategory;
  currency: string;
  amount_cents: number;
  split_method: SplitMethod;
  paid_by_user_id: string;
  expense_date: string;
  notes: string | null;
  receipt_url: string | null;
  recurring_rule_id: string | null;
  event_id?: string | null;
  status?: SplitExpenseStatus;
  draft_state_json?: string | null;
  finalized_at?: string | null;
  finalized_by?: string | null;
  source?: string | null;
  source_ref?: string | null;
  updated_by?: string | null;
  created_by: string;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

interface PayerRow {
  expense_id: string;
  user_id: string;
  paid_cents: number;
}

interface ShareRow {
  expense_id: string;
  user_id: string;
  owed_cents: number;
  share_input: string | null;
}

interface SettlementRow {
  id: string;
  org_id: string;
  group_id: string | null;
  from_user_id: string;
  to_user_id: string;
  currency: string;
  amount_cents: number;
  payment_method: SettlementPaymentMethod;
  note: string | null;
  settled_at: string;
  created_by: string;
}

interface CommentRow {
  id: string;
  expense_id: string;
  author_user_id: string;
  author_name: string;
  body: string;
  created_at: string;
}

interface RecurringRow {
  id: string;
  org_id: string;
  group_id: string | null;
  description: string;
  currency: string;
  amount_cents: number;
  template_json: string;
  cadence: RecurringCadence;
  next_run_date: string;
  active: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

function mapMember(row: MemberRow): SplitGroupMember {
  return {
    id: row.id,
    groupId: row.group_id,
    userId: row.user_id,
    displayName: row.display_name,
    email: row.email,
    avatarColor: row.avatar_color,
    role: row.role,
    joinedAt: row.joined_at,
  };
}

/** `usr_<32 hex>` (the public id) → the UUID identity_users stores. */
function accountUuid(userId: string): string | null {
  const m = /^usr_([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i.exec(userId);
  return m ? `${m[1]}-${m[2]}-${m[3]}-${m[4]}-${m[5]}`.toLowerCase() : null;
}

/** Photos small enough to ride along in list responses (https, or a resized upload). */
const MAX_LISTED_AVATAR_CHARS = 64_000;
export function listedAvatarUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("https://")) return url.length <= 2048 ? url : null;
  if (url.startsWith("data:image/")) return url.length <= MAX_LISTED_AVATAR_CHARS ? url : null;
  return null;
}

/** Profile names and photos (identity_users) for real accounts, by public id. */
async function accountProfiles(
  db: D1Database,
  ids: Iterable<string>,
): Promise<Map<string, { name: string | null; avatarUrl: string | null }>> {
  const byUuid = new Map<string, string>();
  for (const id of new Set(ids)) {
    const u = accountUuid(id);
    if (u) byUuid.set(u, id);
  }
  const uuids = [...byUuid.keys()].slice(0, 90);
  const out = new Map<string, { name: string | null; avatarUrl: string | null }>();
  if (uuids.length === 0) return out;
  try {
    const res = await db
      .prepare(`SELECT id, display_name, avatar_url FROM identity_users WHERE id IN (${uuids.map(() => "?").join(",")})`)
      .bind(...uuids)
      .all<{ id: string; display_name: string | null; avatar_url?: string | null }>();
    for (const r of res.results ?? []) {
      const pub = byUuid.get(r.id.toLowerCase());
      if (pub) out.set(pub, { name: r.display_name?.trim() || null, avatarUrl: listedAvatarUrl(r.avatar_url) });
    }
  } catch (err) {
    console.warn("splits: profile names unavailable", err);
  }
  return out;
}

/** Profile names (identity_users.display_name) for real accounts, by public id. */
async function accountNames(db: D1Database, ids: Iterable<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const [id, p] of await accountProfiles(db, ids)) if (p.name) out.set(id, p.name);
  return out;
}

/** Members with each real account's current profile name and photo. */
async function withAccountNames<T extends { userId: string; displayName: string; avatarUrl?: string | null }>(
  db: D1Database,
  list: T[],
): Promise<T[]> {
  const profiles = await accountProfiles(db, list.map((m) => m.userId));
  if (!profiles.size) return list;
  return list.map((m) => {
    const p = profiles.get(m.userId);
    if (!p) return m;
    return { ...m, displayName: p.name ?? m.displayName, avatarUrl: p.avatarUrl };
  });
}

function mapGroup(row: GroupRow, members: SplitGroupMember[]): SplitGroup {
  return {
    id: row.id,
    orgId: orgPublicId(row.org_id),
    name: row.name,
    type: isPersonalGroup(row.id) ? "personal" : row.type,
    icon: row.icon,
    defaultCurrency: row.default_currency,
    simplifyDebts: row.simplify_debts === 1,
    inviteCode: row.invite_code,
    createdBy: row.created_by,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    members,
  };
}

const MAX_DRAFT_STATE_BYTES = 65_536;

function parseDraftStateJson(raw: string | null | undefined): SplitDraftState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as SplitDraftState) : null;
  } catch {
    return null;
  }
}

const SOURCE_REF_MAX = 200;
const SOURCE_RE = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * HB-5: the partner app's client id when the caller is a partner app's
 * delegated token (api-edge forwards x-actor-partner-client only for one, and
 * only beside a delegation id); null for a session or an assistant.
 */
function partnerSource(request: Request): string | null {
  if (!request.headers.has(ACTOR_DELEGATION_ID_HEADER)) return null;
  const raw = request.headers.get(ACTOR_PARTNER_CLIENT_HEADER);
  if (!raw) return null;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return SOURCE_RE.test(id) ? id : null;
}

/** HB-5 (design §6): a partner app cannot create or reopen an Open split — 400, not the usual 422. */
function partnerOpenRefused(requestId: string): Response {
  return errorResponse("validation_failed", "A partner app can only post finalized expenses", 400, requestId, {
    fields: { status: ["A partner app can only post finalized expenses"] },
  });
}

/** A partner's sourceRef: undefined when absent, null to clear, or an error. */
function readSourceRef(value: unknown): { ok: true; value: string | null | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null) return { ok: true, value: null };
  if (typeof value !== "string" || value.length > SOURCE_REF_MAX) return { ok: false };
  const trimmed = value.trim();
  return { ok: true, value: trimmed ? trimmed : null };
}

function serializeDraftState(
  draft: SplitDraftState | null | undefined,
): { ok: true; json: string | null } | { ok: false; message: string } {
  if (draft === undefined || draft === null) return { ok: true, json: null };
  if (typeof draft !== "object" || Array.isArray(draft)) {
    return { ok: false, message: "draftState must be an object" };
  }
  const json = JSON.stringify(draft);
  if (json.length > MAX_DRAFT_STATE_BYTES) {
    return { ok: false, message: `draftState exceeds ${MAX_DRAFT_STATE_BYTES} bytes` };
  }
  return { ok: true, json };
}

function mapExpense(
  row: ExpenseRow,
  payers: SplitExpensePayer[],
  shares: SplitExpenseShare[],
  commentCount?: number,
): SplitExpense {
  const status: SplitExpenseStatus = row.status === "open" ? "open" : "finalized";
  return {
    id: row.id,
    orgId: orgPublicId(row.org_id),
    groupId: row.group_id,
    description: row.description,
    category: row.category,
    currency: row.currency,
    amountCents: row.amount_cents,
    splitMethod: row.split_method,
    paidByUserId: row.paid_by_user_id,
    expenseDate: row.expense_date,
    notes: row.notes,
    receiptUrl: row.receipt_url,
    recurringRuleId: row.recurring_rule_id,
    eventId: row.event_id ?? null,
    status,
    draftState: status === "open" ? parseDraftStateJson(row.draft_state_json) : null,
    finalizedAt: row.finalized_at ?? null,
    finalizedBy: row.finalized_by ?? null,
    source: row.source ?? null,
    sourceRef: row.source_ref ?? null,
    createdBy: row.created_by,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by ?? null,
    payers,
    shares,
    ...(commentCount !== undefined ? { commentCount } : {}),
  };
}

function mapSettlement(row: SettlementRow): SplitSettlement {
  return {
    id: row.id,
    orgId: orgPublicId(row.org_id),
    groupId: row.group_id,
    fromUserId: row.from_user_id,
    toUserId: row.to_user_id,
    currency: row.currency,
    amountCents: row.amount_cents,
    paymentMethod: row.payment_method,
    note: row.note,
    settledAt: row.settled_at,
    createdBy: row.created_by,
  };
}

function mapComment(row: CommentRow): SplitComment {
  return {
    id: row.id,
    expenseId: row.expense_id,
    authorUserId: row.author_user_id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
  };
}

function mapRecurring(row: RecurringRow): SplitRecurringRule {
  return {
    id: row.id,
    orgId: orgPublicId(row.org_id),
    groupId: row.group_id,
    description: row.description,
    currency: row.currency,
    amountCents: row.amount_cents,
    cadence: row.cadence,
    nextRunDate: row.next_run_date,
    active: row.active === 1,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Expenses with their payers and shares, from rows already loaded. */
function assembleExpenses(
  rows: ExpenseRow[],
  payers: PayerRow[],
  shares: ShareRow[],
  commentCounts: Array<{ expense_id: string; cnt: number }> = [],
): SplitExpense[] {
  const payersByExp = new Map<string, SplitExpensePayer[]>();
  for (const p of payers) {
    const list = payersByExp.get(p.expense_id) ?? [];
    list.push({ userId: p.user_id, paidCents: p.paid_cents });
    payersByExp.set(p.expense_id, list);
  }
  const sharesByExp = new Map<string, SplitExpenseShare[]>();
  for (const sh of shares) {
    const list = sharesByExp.get(sh.expense_id) ?? [];
    list.push({ userId: sh.user_id, owedCents: sh.owed_cents, shareInput: sh.share_input });
    sharesByExp.set(sh.expense_id, list);
  }
  const comments = new Map(commentCounts.map((c) => [c.expense_id, Number(c.cnt) || 0]));
  return rows.map((row) => mapExpense(row, payersByExp.get(row.id) ?? [], sharesByExp.get(row.id) ?? [], comments.get(row.id) ?? 0));
}

/** Ids per `IN (...)` lookup; D1 caps a query at 100 bound parameters. */
const MAX_IN_PARAMS = 90;

async function hydrateExpenses(
  db: D1Database,
  rows: ExpenseRow[],
): Promise<SplitExpense[]> {
  if (rows.length === 0) return [];
  // D1 allows at most 100 bound parameters per query, so look ids up in chunks.
  const payers: PayerRow[] = [];
  const shares: ShareRow[] = [];
  const comments: Array<{ expense_id: string; cnt: number }> = [];
  for (let i = 0; i < rows.length; i += MAX_IN_PARAMS) {
    const ids = rows.slice(i, i + MAX_IN_PARAMS).map((r) => r.id);
    const placeholders = ids.map(() => "?").join(", ");
    const [payersRes, sharesRes, commentsRes] = await Promise.all([
      db
        .prepare(`SELECT expense_id, user_id, paid_cents FROM split_expense_payers WHERE expense_id IN (${placeholders})`)
        .bind(...ids)
        .all<PayerRow>(),
      db
        .prepare(`SELECT expense_id, user_id, owed_cents, share_input FROM split_expense_shares WHERE expense_id IN (${placeholders})`)
        .bind(...ids)
        .all<ShareRow>(),
      db
        .prepare(`SELECT expense_id, COUNT(*) as cnt FROM split_comments WHERE expense_id IN (${placeholders}) GROUP BY expense_id`)
        .bind(...ids)
        .all<{ expense_id: string; cnt: number }>(),
    ]);
    payers.push(...(payersRes.results ?? []));
    shares.push(...(sharesRes.results ?? []));
    comments.push(...(commentsRes.results ?? []));
  }

  return assembleExpenses(rows, payers, shares, comments);
}

// A member of an org stays one for the next minute: skip the membership call.
const accessCache = new Map<string, number>();
const ACCESS_TTL_MS = 60_000;

async function verifyOrgAccess(
  env: Env,
  actor: ActorContext,
  orgUuid: string,
  requestId: string,
): Promise<Response | null> {
  const cacheKey = `${actor.subjectType}:${actor.subjectId}:${orgUuid}`;
  const until = accessCache.get(cacheKey);
  if (until && until > Date.now() && env.PLATFORM_DB) return null;
  if (!env.PLATFORM_DB) {
    return errorResponse("internal_error", "Database unavailable", 503, requestId);
  }
  if (!env.MEMBERSHIP_WORKER) {
    return errorResponse("internal_error", "Membership service unavailable", 503, requestId);
  }
  const authz = await fetchAuthorizationContext(
    env.MEMBERSHIP_WORKER,
    actor.subjectId,
    actor.subjectType,
    orgUuid,
    requestId,
  );
  if (!authz.ok || authz.memberships.length === 0) {
    accessCache.delete(cacheKey);
    return errorResponse("forbidden", "Organization access denied", 403, requestId);
  }
  if (accessCache.size > 5000) accessCache.clear();
  accessCache.set(cacheKey, Date.now() + ACCESS_TTL_MS);
  return null;
}

/** Groups in other orgs that `userId` belongs to (joined through an invite). */
async function sharedGroupIds(db: D1Database, homeOrg: string, userId: string): Promise<string[]> {
  const res = await db
    .prepare(
      `SELECT g.id FROM split_group_members m JOIN split_groups g ON g.id = m.group_id
       WHERE m.user_id = ? AND g.org_id != ? AND g.archived_at IS NULL LIMIT 90`,
    )
    .bind(userId, homeOrg)
    .all<{ id: string }>();
  return (res.results ?? []).map((r) => r.id);
}

/** `(org_id = ? OR <col> IN (…))` and its binds: your org plus the shared groups. */
function scoped(orgUuid: string, shared: string[], col = "group_id", orgCol = "org_id"): { sql: string; binds: string[] } {
  if (shared.length === 0) return { sql: `${orgCol} = ?`, binds: [orgUuid] };
  return { sql: `(${orgCol} = ? OR ${col} IN (${shared.map(() => "?").join(", ")}))`, binds: [orgUuid, ...shared] };
}

/**
 * What you see in the expense list: `scoped`, plus the splits without a group
 * you are in, whoever added them (UG-2).
 */
function scopedExpenses(orgUuid: string, shared: string[], me: string, t = ""): { sql: string; binds: string[] } {
  const m = scoped(orgUuid, shared, `${t}group_id`, `${t}org_id`);
  return { sql: `(${m.sql} OR ${ungroupedExpense("?", t)})`, binds: [...m.binds, me, me] };
}

/** The same for payments. */
function scopedSettlements(orgUuid: string, shared: string[], me: string): { sql: string; binds: string[] } {
  const m = scoped(orgUuid, shared);
  return { sql: `(${m.sql} OR ${ungroupedPayment("?")})`, binds: [...m.binds, me, me] };
}

const ENTITY_TABLE: Array<[RegExp, string]> = [
  [/^\/expenses\/([^/]+)/, "split_expenses"],
  [/^\/settlements\/([^/]+)/, "split_settlements"],
  [/^\/events\/([^/]+)/, "split_events"],
  [/^\/recurring\/([^/]+)/, "split_recurring_rules"],
];

/**
 * The org a request should run in when it is about a group in someone else's
 * org that the caller is a member of (or an invite code for one). Null means
 * the caller's own org.
 */
async function resolveSharedOrg(
  request: Request,
  url: URL,
  subPath: string,
  db: D1Database,
  homeOrg: string,
  userId: string,
): Promise<string | null> {
  const invite = subPath.match(/^\/invites\/([^/]+)(?:\/join)?$/);
  if (invite) {
    const code = normalizeInviteCode(decodeURIComponent(invite[1]!));
    const row =
      (await db
        .prepare(`SELECT org_id FROM split_groups WHERE invite_code = ? AND archived_at IS NULL AND substr(id, 1, 13) <> 'grp_personal_'`)
        .bind(code)
        .first<{ org_id: string }>()) ??
      (await db.prepare(`SELECT org_id FROM split_person_invites WHERE code = ?`).bind(code).first<{ org_id: string }>());
    return row && row.org_id !== homeOrg ? row.org_id : null;
  }

  let groupId: string | null = subPath.match(/^\/groups\/([^/]+)/)?.[1] ?? null;
  if (!groupId) {
    for (const [re, table] of ENTITY_TABLE) {
      const id = subPath.match(re)?.[1];
      if (!id) continue;
      const row = await db
        .prepare(`SELECT org_id, group_id FROM ${table} WHERE id = ?`)
        .bind(decodeURIComponent(id))
        .first<{ org_id: string; group_id: string | null }>();
      if (!row || row.org_id === homeOrg) return null;
      // UG-2: no group, so it is yours only if you are in it.
      if (!row.group_id && (table === "split_expenses" || table === "split_settlements")) {
        return ungroupedOrg(db, table, decodeURIComponent(id), userId);
      }
      groupId = row.group_id;
      break;
    }
  }
  if (!groupId) groupId = url.searchParams.get("groupId");
  if (!groupId && request.method === "POST" && ["/expenses", "/settlements", "/recurring", "/reminders"].includes(subPath)) {
    try {
      const body = (await request.clone().json()) as { groupId?: unknown };
      if (typeof body?.groupId === "string") groupId = body.groupId;
    } catch {
      /* the handler reports bad JSON */
    }
  }
  if (!groupId) return null;
  const row = await db
    .prepare(
      `SELECT g.org_id FROM split_groups g JOIN split_group_members m ON m.group_id = g.id
       WHERE g.id = ? AND m.user_id = ?`,
    )
    .bind(groupId, userId)
    .first<{ org_id: string }>();
  return row && row.org_id !== homeOrg ? row.org_id : null;
}

interface PersonInviteRow {
  code: string;
  org_id: string;
  group_id: string;
  user_id: string;
  created_by: string;
  used_by: string | null;
}

/** A group code, or a personal code (which also names the person it is for). */
async function findInvite(
  db: D1Database,
  orgUuid: string,
  inviteCode: string,
): Promise<{ group: GroupRow; person: PersonInviteRow | null } | null> {
  const code = normalizeInviteCode(decodeURIComponent(inviteCode));
  const group = await db
    .prepare(`SELECT * FROM split_groups WHERE invite_code = ? AND org_id = ? AND archived_at IS NULL AND substr(id, 1, 13) <> 'grp_personal_'`)
    .bind(code, orgUuid)
    .first<GroupRow>();
  if (group) return { group, person: null };
  const person = await db
    .prepare(`SELECT * FROM split_person_invites WHERE code = ? AND org_id = ?`)
    .bind(code, orgUuid)
    .first<PersonInviteRow>();
  if (!person) return null;
  const g = await db
    .prepare(`SELECT * FROM split_groups WHERE id = ? AND org_id = ? AND archived_at IS NULL`)
    .bind(person.group_id, orgUuid)
    .first<GroupRow>();
  return g ? { group: g, person } : null;
}

/**
 * The personal invite for someone in a group who hasn't joined (a placeholder):
 * the same unused code each time, so a link already sent keeps working.
 * Any member of the group may make one.
 */
async function createPersonInvite(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  userId: string,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  const [me, person] = await Promise.all([
    db
      .prepare(`SELECT id FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id = ?`)
      .bind(orgUuid, groupId, actor.subjectId)
      .first<{ id: string }>(),
    db
      .prepare(`SELECT display_name FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id = ?`)
      .bind(orgUuid, groupId, userId)
      .first<{ display_name: string }>(),
  ]);
  if (!me || !person) return errorResponse("not_found", "That person isn't in this group", 404, requestId);
  if (!isPlaceholderId(userId)) return errorResponse("conflict", "They've already joined", 409, requestId);
  const existing = await db
    .prepare(`SELECT code FROM split_person_invites WHERE org_id = ? AND group_id = ? AND user_id = ? AND used_by IS NULL LIMIT 1`)
    .bind(orgUuid, groupId, userId)
    .first<{ code: string }>();
  const code = existing?.code ?? inviteToken();
  if (!existing) {
    await db
      .prepare(`INSERT INTO split_person_invites (code, org_id, group_id, user_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(code, orgUuid, groupId, userId, actor.subjectId, new Date().toISOString())
      .run();
  }
  const invite: SplitPersonInvite = { code, userId, displayName: person.display_name };
  return successResponse({ invite }, requestId);
}

/**
 * Before an account is deleted: remove what is only yours (devices,
 * notifications, preferences, UPI ID, saved bills, idempotency records) and
 * take your name and email off groups and friend lists. Expenses and payments
 * stay, so the people you split with still see balances that add up — under
 * "Deleted user".
 */
async function forgetAccount(db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const me = actor.subjectId;
  if (!me.startsWith("usr_")) return errorResponse("forbidden", "Only a person can do this", 403, requestId);
  await db.batch([
    db.prepare(`UPDATE split_group_members SET display_name = 'Deleted user', email = NULL WHERE user_id = ?`).bind(me),
    db.prepare(`UPDATE split_friends SET display_name = 'Deleted user', email = NULL WHERE user_id = ?`).bind(me),
    db.prepare(`DELETE FROM split_push_subscriptions WHERE user_id = ?`).bind(me),
    db.prepare(`DELETE FROM split_notifications WHERE recipient_user_id = ?`).bind(me),
    db.prepare(`DELETE FROM split_notification_preferences WHERE user_id = ?`).bind(me),
    db.prepare(`DELETE FROM split_payment_handles WHERE user_id = ?`).bind(me),
    db.prepare(`DELETE FROM split_bills WHERE owner_user_id = ?`).bind(me),
    db.prepare(`DELETE FROM split_idempotency WHERE user_id = ?`).bind(me),
  ]);
  // AU-2: nothing may go on adding expenses in a deleted person's name.
  await db.prepare(`DELETE FROM split_recurring_rules WHERE created_by = ?`).bind(me).run().catch(() => undefined);
  // MB-5's table, outside the batch: a worker that deploys before migration 370
  // has applied must still forget the rest.
  await db.prepare(`DELETE FROM split_native_push_tokens WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  await db.prepare(`DELETE FROM split_phone_numbers WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  await db.prepare(`DELETE FROM split_phone_codes WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  // RS-5 (migration 400), outside the batch for the same reason.
  await db.prepare(`DELETE FROM split_scan_counts WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  await db.prepare(`DELETE FROM split_bill_settings WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  // AU-3 (migration 420), outside the batch for the same reason.
  await db.prepare(`DELETE FROM split_nudges WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  // AU-4 (migration 430).
  await db.prepare(`DELETE FROM split_monthly_summaries WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  // BG-2 (migration 440), outside the batch for the same reason.
  await db.prepare(`DELETE FROM split_budgets WHERE user_id = ?`).bind(me).run().catch(() => undefined);
  // PQ-1 (migration 460).
  await forgetRequests(db, me);
  return successResponse({ forgotten: true }, requestId);
}

/** Codes are typed by people: ignore case, spaces and dashes. */
function normalizeInviteCode(code: string): string {
  return code.trim().toLowerCase().replace(/[\s-]+/g, "");
}

/** PQ-1: `/v1/pay/{code}`, the link page's own routes. No session: the code is the key. */
export function handlePayRoute(request: Request, env: Env, requestId: string, ctx?: ExecutionContext): Promise<Response> {
  return handlePayLink(request, env, requestId, namesAnywhere, ctx);
}

const SPLITS_PREFIX_RE = /^\/v1\/organizations\/([^/]+)\/splits(\/.*)?$/;

export function isSplitsPath(pathname: string): boolean {
  return SPLITS_PREFIX_RE.test(pathname);
}

export async function handleSplitsRoute(
  request: Request,
  env: Env,
  requestId: string,
  actor: ActorContext,
  ctx?: ExecutionContext,
): Promise<Response> {
  const background: Background = ctx ? (work) => ctx.waitUntil(work) : null;
  // Writes with an Idempotency-Key run once per person and key.
  if (env.PLATFORM_DB && request.headers.has("idempotency-key") && SPLITS_PREFIX_RE.test(new URL(request.url).pathname)) {
    const timing: SplitsTiming = { queries: 0, ms: 0, authMs: 0 };
    const started = Date.now();
    const res = await withIdempotency(request, env.PLATFORM_DB, actor.subjectId, () =>
      routeSplits(request, env, requestId, actor, background, timing),
    );
    // A replayed response was already published the first time.
    if (res.headers.get("idempotent-replayed") !== "true") await announce(env, request, res, actor, background);
    return withSplitsTiming(res, started, timing);
  }
  const started = Date.now();
  const timing: SplitsTiming = { queries: 0, ms: 0, authMs: 0 };
  const res = await routeSplits(request, env, requestId, actor, background, timing);
  await announce(env, request, res, actor, background);
  return withSplitsTiming(res, started, timing);
}

// ── Server-Timing: where a splits request spends its time ─────────────────
// Per request: auth (membership check), D1 query count and time. Requests in
// one isolate can interleave, so the numbers live on the request's db wrapper.
interface SplitsTiming {
  queries: number;
  ms: number;
  authMs: number;
  session?: { bookmark: () => string | null };
}

const BOOKMARK_HEADER = "x-d1-bookmark";
const BOOKMARK_RE = /^[A-Za-z0-9_.:-]{1,200}$/;

function openSession(db: D1Database, request: Request): { db: D1Database; bookmark: () => string | null } {
  if (typeof (db as { withSession?: unknown }).withSession !== "function") return { db, bookmark: () => null };
  const sent = request.headers.get(BOOKMARK_HEADER);
  const constraint =
    sent && BOOKMARK_RE.test(sent) ? sent : request.method === "GET" ? "first-unconstrained" : "first-primary";
  const session = db.withSession(constraint);
  return { db: session as unknown as D1Database, bookmark: () => session.getBookmark() };
}

function timedDb(db: D1Database, t: SplitsTiming): D1Database {
  const timeIt = async <T,>(fn: () => Promise<T>): Promise<T> => {
    const s = Date.now();
    try {
      return await fn();
    } finally {
      t.queries += 1;
      t.ms += Date.now() - s;
    }
  };
  const wrapStmt = (stmt: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(stmt, {
      get(target, prop, recv) {
        if (prop === "bind") return (...args: unknown[]) => wrapStmt(target.bind(...args));
        if (prop === "all" || prop === "first" || prop === "run" || prop === "raw") {
          return (...args: unknown[]) => timeIt(() => (target[prop] as (...a: unknown[]) => Promise<unknown>)(...args));
        }
        return Reflect.get(target, prop, recv);
      },
    });
  const wrapped = new Proxy(db, {
    get(target, prop, recv) {
      if (prop === "prepare") return (sql: string) => wrapStmt(target.prepare(sql));
      if (prop === "batch") return (list: D1PreparedStatement[]) => timeIt(() => target.batch(list));
      return Reflect.get(target, prop, recv);
    },
  });
  return wrapped;
}

function withSplitsTiming(res: Response, started: number, t: SplitsTiming): Response {
  const bookmark = t.session?.bookmark() ?? null;
  if (bookmark) {
    try {
      res.headers.set(BOOKMARK_HEADER, bookmark);
    } catch {
      res = new Response(res.body, res);
      res.headers.set(BOOKMARK_HEADER, bookmark);
    }
  }
  const header = `splits_auth;dur=${t.authMs}, splits_db;dur=${t.ms};desc="${t.queries} queries", splits_total;dur=${Date.now() - started}`;
  try {
    res.headers.append("Server-Timing", header);
    return res;
  } catch {
    const out = new Response(res.body, res);
    out.headers.append("Server-Timing", header);
    return out;
  }
}

/** Realtime (RT-2): tell everyone a write touched, after the response. */
async function announce(env: Env, request: Request, res: Response, actor: ActorContext, background: Background): Promise<void> {
  if (request.method === "GET" || res.status >= 300 || !env.PLATFORM_DB || !env.REALTIME_HUB) return;
  const subPath = new URL(request.url).pathname.match(SPLITS_PREFIX_RE)?.[2] ?? "";
  const work = publishWrite(env, env.PLATFORM_DB, request.method, subPath, res, actor.subjectId).catch((err: unknown) =>
    console.warn("splits: realtime publish failed", err),
  );
  if (background) background(work);
  else await work;
}

async function routeSplits(
  request: Request,
  env: Env,
  requestId: string,
  actor: ActorContext,
  background: Background,
  timing: SplitsTiming,
): Promise<Response> {
  const afterOk = (res: Response, fn: (data: Record<string, any>) => Promise<void>) => afterOkWith(background, res, fn); // eslint-disable-line @typescript-eslint/no-explicit-any
  const url = new URL(request.url);
  const match = url.pathname.match(SPLITS_PREFIX_RE);
  if (!match) {
    return errorResponse("not_found", "Not found", 404, requestId);
  }

  const orgPublic = match[1]!;
  const subPath = match[2] ?? "";
  const homeOrg = parseOrgPublicId(orgPublic);
  if (!homeOrg) {
    return errorResponse("not_found", "Organization not found", 404, requestId);
  }

  const t0 = Date.now();
  const denied = await verifyOrgAccess(env, actor, homeOrg, requestId);
  timing.authMs = Date.now() - t0;
  if (denied) return denied;

  // D1 read replication: reads may come from a nearby replica, but never
  // older than the caller's last bookmark (so you always see your own writes);
  // writes start at the primary. The response carries the new bookmark.
  const session = openSession(env.PLATFORM_DB!, request);
  timing.session = session;
  const db = timedDb(session.db, timing);
  configurePush(env.VAPID_PRIVATE_KEY, env.PUSH_SUBJECT, env.FCM_SERVICE_ACCOUNT);
  // A group someone else made lives in their org. Joining it makes you a
  // member there; requests about that group run in the group's org.
  const orgUuid = (await resolveSharedOrg(request, url, subPath, db, homeOrg, actor.subjectId)) ?? homeOrg;
  const shared = (): Promise<string[]> => sharedGroupIds(db, homeOrg, actor.subjectId);
  const actorEmail = request.headers.get("x-actor-email") ?? null;
  // Only writes record who did them; reads skip the profile lookup.
  const fallbackName = actorEmail ? actorEmail.split("@")[0]! : "You";
  const actorDisplayName =
    request.method === "GET" ? fallbackName : ((await accountNames(db, [actor.subjectId])).get(actor.subjectId) ?? fallbackName);

  // ── Account: forget you before your account closes ──────────────────────
  if (subPath === "/account/forget") {
    if (request.method !== "POST") return methodNotAllowed(requestId);
    await deleteAllBillImages(db, env.RECEIPTS, actor.subjectId);
    const forgotten = await forgetAccount(db, actor, requestId);
    // Close the person's live sockets too.
    if (env.REALTIME_HUB && forgotten.status < 300) {
      const work = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName(actor.subjectId)).closeAll("Account deleted").catch(() => undefined);
      if (background) background(work);
    }
    return forgotten;
  }

  // ── Admin (product analytics; ADMIN_EMAILS only, a 404 for anyone else) ──
  if (subPath === "/admin/me" || subPath === "/admin/analytics") {
    if (!isAdmin(env, actorEmail, request.headers.has("x-actor-delegation-id"))) {
      return errorResponse("not_found", "Not found", 404, requestId);
    }
    if (request.method !== "GET") return methodNotAllowed(requestId);
    if (subPath === "/admin/me") return successResponse({ admin: true }, requestId);
    return adminAnalytics(db, url, requestId);
  }
  // RS: copy receipt photos still held in D1 to R2, a batch per call.
  if (subPath === "/admin/bills/move-to-r2") {
    if (!isAdmin(env, actorEmail, request.headers.has("x-actor-delegation-id"))) {
      return errorResponse("not_found", "Not found", 404, requestId);
    }
    if (request.method !== "POST") return methodNotAllowed(requestId);
    return moveBillImagesToR2(url, db, env.RECEIPTS, requestId);
  }

  // ── Notifications (the caller's inbox, across every org) ───────────────
  if (subPath === "/notifications") {
    if (request.method === "GET") return listNotifications(url, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/notifications/clear") {
    if (request.method === "POST") return clearNotifications(request, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/notifications/read") {
    if (request.method === "POST") return markNotificationsRead(request, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/push/key") {
    if (request.method === "GET") return getPushKey(requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/push/subscriptions") {
    if (request.method === "POST") return savePushSubscription(request, db, actor, requestId);
    if (request.method === "DELETE") return deletePushSubscription(request, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  // MB-11: your phone number, verified over WhatsApp.
  if (subPath === "/phone") {
    if (request.method === "GET") {
      // PS-9: people waiting for this number become you (covers a phone sign-up too).
      await joinWaitingPeople(db, actor.subjectId, importedPeopleDeps);
      return getPhone(db, env, actor, requestId);
    }
    if (request.method === "PATCH") return updatePhone(request, db, actor, requestId);
    if (request.method === "DELETE") return deletePhone(db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/phone/start") {
    if (request.method === "POST") return startPhoneVerification(request, db, env, actor, requestId);
    return methodNotAllowed(requestId);
  }
  // MB-12: which of your phone's contacts are on SplitEco (hashed numbers only).
  if (subPath === "/contacts/match") {
    if (request.method === "POST") return matchContacts(request, db, actor, requestId, (ids) => accountProfiles(db, ids), pickColor);
    return methodNotAllowed(requestId);
  }
  // MB-14: a Firebase SMS sign-in proves the number.
  if (subPath === "/phone/verify-sms") {
    if (request.method === "POST") {
      const res = await verifyPhoneSms(request, db, env, actor, requestId);
      if (res.ok) await joinWaitingPeople(db, actor.subjectId, importedPeopleDeps);
      return res;
    }
    return methodNotAllowed(requestId);
  }
  if (subPath === "/phone/verify") {
    if (request.method === "POST") {
      const res = await verifyPhone(request, db, actor, requestId);
      if (res.ok) await joinWaitingPeople(db, actor.subjectId, importedPeopleDeps);
      return res;
    }
    return methodNotAllowed(requestId);
  }
  if (subPath === "/push/native") {
    if (request.method === "POST") return saveNativePushToken(request, db, actor, requestId);
    if (request.method === "DELETE") return deleteNativePushToken(request, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/push/test") {
    if (request.method === "POST") return sendTestPush(db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/notification-preferences") {
    if (request.method === "GET") return getNotificationPreferences(db, actor, requestId);
    if (request.method === "PUT") return setNotificationPreferences(request, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/reminders") {
    if (request.method === "POST") return sendReminder(request, db, orgUuid, actor, actorDisplayName, requestId);
    return methodNotAllowed(requestId);
  }

  // ── Payment requests (PQ-1): a card for someone who hasn't joined ─────────
  if (subPath === "/payment-requests") {
    if (request.method === "GET") return listPaymentRequests(db, actor, requestId);
    if (request.method === "POST") return createPaymentRequest(request, db, homeOrg, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/payment-requests/sums") {
    if (request.method === "GET") return paymentRequestSums(url, db, homeOrg, actor, requestId);
    return methodNotAllowed(requestId);
  }
  const paymentRequestMatch = subPath.match(/^\/payment-requests\/(prq_[0-9a-f]+)(?:\/(confirm|not-yet))?$/);
  if (paymentRequestMatch) {
    const [, id, step] = paymentRequestMatch as unknown as [string, string, string | undefined];
    if (request.method !== (step ? "POST" : "DELETE")) return methodNotAllowed(requestId);
    if (!step) return cancelPaymentRequest(db, id, actor, requestId);
    if (step === "not-yet") return paymentNotArrived(db, id, actor, requestId);
    return afterOk(await confirmPaymentRequest(db, id, actor, requestId), async (d) => {
      if (d.settlement) await notifyPayment(db, parseOrgPublicId(d.settlement.orgId) ?? homeOrg, d.settlement, actor, actorDisplayName);
    });
  }

  // ── Scan and bills (saved scans; the caller's own, across orgs) ─────────
  if (subPath === "/scan") {
    if (request.method === "POST") return handleScan(request, env, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/bills") {
    if (request.method === "GET") return listBills(url, db, actor, requestId);
    if (request.method === "POST") return saveBill(request, db, env.RECEIPTS, orgUuid, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/bills/usage") {
    if (request.method === "GET") return getBillUsage(db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  if (subPath === "/bills/settings") {
    if (request.method === "PUT") return setBillSettings(request, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  // ── Budgets (BG-2; the caller's own, across orgs) ────────────────────────
  if (subPath === "/budgets") {
    if (request.method === "GET") return listBudgets(db, actor, requestId);
    if (request.method === "PUT") return setBudget(request, db, actor, requestId);
    if (request.method === "DELETE") return deleteBudget(url, db, actor, requestId);
    return methodNotAllowed(requestId);
  }
  const billImageMatch = subPath.match(/^\/bills\/([^/]+)\/image$/);
  if (billImageMatch) {
    if (request.method === "GET") return getBillImage(request, db, env.RECEIPTS, actor, decodeURIComponent(billImageMatch[1]!), requestId);
    return methodNotAllowed(requestId);
  }
  const billIdMatch = subPath.match(/^\/bills\/([^/]+)$/);
  if (billIdMatch) {
    const billId = decodeURIComponent(billIdMatch[1]!);
    if (request.method === "PATCH") return linkBill(request, db, orgUuid, actor, billId, requestId);
    if (request.method === "DELETE") return deleteBill(db, env.RECEIPTS, actor, billId, requestId);
    return methodNotAllowed(requestId);
  }
  const expenseReceiptMatch = subPath.match(/^\/expenses\/([^/]+)\/receipt$/);
  if (expenseReceiptMatch) {
    if (request.method === "GET") {
      return getExpenseReceipt(db, env.RECEIPTS, orgUuid, actor, decodeURIComponent(expenseReceiptMatch[1]!), requestId);
    }
    return methodNotAllowed(requestId);
  }

  // ── Groups ─────────────────────────────────────────────────────────────
  if (subPath === "/personal") {
    if (request.method !== "POST") return methodNotAllowed(requestId);
    const id = personalGroupId(actor.subjectId);
    const found = await db.prepare(`SELECT id FROM split_groups WHERE id = ? AND org_id = ?`).bind(id, orgUuid).first();
    if (found) return getGroup(db, orgUuid, id, requestId);
    return createGroup(
      new Request("https://internal/personal", { method: "POST", body: JSON.stringify({ name: "Personal", simplifyDebts: false }) }),
      db, orgUuid, actor, actorDisplayName, actorEmail, requestId, id,
    );
  }

  if (subPath === "/groups") {
    if (request.method === "GET") {
      return listGroups(db, orgUuid, actor.subjectId, requestId);
    }
    if (request.method === "POST") {
      return afterOk(
        await createGroup(request, db, orgUuid, actor, actorDisplayName, actorEmail, requestId),
        (d) =>
          notifyMemberAdded(
            db,
            orgUuid,
            d.group.id,
            (d.group.members as SplitGroupMember[]).map((m) => m.userId),
            actor,
            actorDisplayName,
          ),
      );
    }
    return methodNotAllowed(requestId);
  }

  const personInviteMatch = subPath.match(/^\/groups\/([^/]+)\/members\/([^/]+)\/invite$/);
  if (personInviteMatch) {
    if (request.method === "POST") {
      return createPersonInvite(db, orgUuid, personInviteMatch[1]!, decodeURIComponent(personInviteMatch[2]!), actor, requestId);
    }
    return methodNotAllowed(requestId);
  }

  const groupMemberIdMatch = subPath.match(/^\/groups\/([^/]+)\/members\/([^/]+)$/);
  if (groupMemberIdMatch) {
    if (request.method === "DELETE") {
      return removeGroupMember(
        db,
        orgUuid,
        groupMemberIdMatch[1]!,
        decodeURIComponent(groupMemberIdMatch[2]!),
        requestId,
      );
    }
    return methodNotAllowed(requestId);
  }

  // ── Friends (standalone, no shared group) ──────────────────────────────
  if (subPath === "/friends") {
    if (request.method === "GET") return listFriends(db, orgUuid, requestId);
    if (request.method === "POST") return createFriend(request, db, orgUuid, requestId);
    return methodNotAllowed(requestId);
  }
  const friendIdMatch = subPath.match(/^\/friends\/([^/]+)$/);
  if (friendIdMatch) {
    if (request.method === "DELETE") {
      return removeFriend(db, orgUuid, actor.subjectId, decodeURIComponent(friendIdMatch[1]!), requestId);
    }
    return methodNotAllowed(requestId);
  }

  const groupMembersMatch = subPath.match(/^\/groups\/([^/]+)\/members$/);
  if (groupMembersMatch) {
    if (request.method === "POST") {
      if (isPersonalGroup(groupMembersMatch[1]!)) return personalOnly(requestId);
      const groupId = groupMembersMatch[1]!;
      const before = await memberIds(db, orgUuid, groupId);
      return afterOk(await addGroupMember(request, db, orgUuid, groupId, requestId), (d) =>
        notifyMemberAdded(
          db,
          orgUuid,
          groupId,
          (d.group.members as SplitGroupMember[]).map((m) => m.userId).filter((u) => !before.has(u)),
          actor,
          actorDisplayName,
        ),
      );
    }
    return methodNotAllowed(requestId);
  }

  const groupEventsMatch = subPath.match(/^\/groups\/([^/]+)\/events$/);
  if (groupEventsMatch) {
    if (request.method === "GET") return listEvents(db, orgUuid, groupEventsMatch[1]!, requestId);
    if (request.method === "POST") return createEvent(request, db, orgUuid, groupEventsMatch[1]!, actor, requestId);
    return methodNotAllowed(requestId);
  }

  const eventIdMatch = subPath.match(/^\/events\/([^/]+)$/);
  if (eventIdMatch) {
    if (request.method === "PATCH") return updateEvent(request, db, orgUuid, eventIdMatch[1]!, requestId);
    if (request.method === "DELETE") return deleteEvent(db, orgUuid, eventIdMatch[1]!, requestId);
    return methodNotAllowed(requestId);
  }

  const inviteCodeMatch = subPath.match(/^\/groups\/([^/]+)\/invite-code$/);
  if (inviteCodeMatch) {
    if (isPersonalGroup(inviteCodeMatch[1]!)) return personalOnly(requestId);
    if (request.method === "POST") {
      // A new code turns the old link off.
      const res = await db
        .prepare(`UPDATE split_groups SET invite_code = ?, updated_at = ? WHERE id = ? AND org_id = ? AND archived_at IS NULL`)
        .bind(inviteToken(), new Date().toISOString(), inviteCodeMatch[1]!, orgUuid)
        .run();
      if (!res.meta.changes) return errorResponse("not_found", "Group not found", 404, requestId);
      return getGroup(db, orgUuid, inviteCodeMatch[1]!, requestId);
    }
    return methodNotAllowed(requestId);
  }

  const groupBalancesMatch = subPath.match(/^\/groups\/([^/]+)\/balances$/);
  if (groupBalancesMatch) {
    if (request.method === "GET") {
      return getGroupBalances(db, orgUuid, groupBalancesMatch[1]!, requestId);
    }
    return methodNotAllowed(requestId);
  }

  const groupIdMatch = subPath.match(/^\/groups\/([^/]+)$/);
  if (groupIdMatch) {
    const groupId = groupIdMatch[1]!;
    if (request.method === "GET") {
      return getGroup(db, orgUuid, groupId, requestId);
    }
    if (request.method === "PATCH") {
      return updateGroup(request, db, orgUuid, groupId, requestId);
    }
    if (request.method === "DELETE") {
      return archiveGroup(db, orgUuid, groupId, requestId);
    }
    return methodNotAllowed(requestId);
  }

  // ── Invites ────────────────────────────────────────────────────────────
  const invitePreviewMatch = subPath.match(/^\/invites\/([^/]+)$/);
  if (invitePreviewMatch) {
    if (request.method === "GET") return previewInvite(db, orgUuid, invitePreviewMatch[1]!, actor, actorEmail, requestId);
    return methodNotAllowed(requestId);
  }

  // PS-9: people with no account yet — link a friend, or bind a number they'll join with.
  const peopleMatch = subPath.match(/^\/groups\/([^/]+)\/people$/);
  if (peopleMatch) {
    if (request.method === "GET") return listUnjoinedPeople(db, orgUuid, decodeURIComponent(peopleMatch[1]!), actor, requestId);
    return methodNotAllowed(requestId);
  }
  const personMatch = subPath.match(/^\/groups\/([^/]+)\/people\/([^/]+)\/(friend|phone)$/);
  if (personMatch) {
    const [, gid, pid, what] = personMatch.map((x) => decodeURIComponent(x)) as [string, string, string, string];
    if (what === "friend" && request.method === "POST") {
      return linkPersonToFriend(request, db, orgUuid, gid, pid, actor, importedPeopleDeps, requestId);
    }
    if (what === "phone" && request.method === "PUT") {
      return bindPersonPhone(request, db, orgUuid, gid, pid, actor, importedPeopleDeps, requestId);
    }
    if (what === "phone" && request.method === "DELETE") return unbindPersonPhone(db, orgUuid, gid, pid, actor, requestId);
    return methodNotAllowed(requestId);
  }

  const groupClaimMatch = subPath.match(/^\/groups\/([^/]+)\/claim$/);
  if (groupClaimMatch) {
    if (request.method === "POST") {
      let body: JoinSplitInviteRequest = {};
      try {
        body = (await request.json()) as JoinSplitInviteRequest;
      } catch {
        return validationError(requestId, { body: ["Invalid JSON"] });
      }
      if (typeof body?.claimUserId !== "string") {
        return validationError(requestId, { claimUserId: ["Say which person you are"] });
      }
      const member = await db
        .prepare(`SELECT id FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id = ?`)
        .bind(orgUuid, groupClaimMatch[1]!, actor.subjectId)
        .first<{ id: string }>();
      if (!member) return errorResponse("forbidden", "Join the group before claiming someone in it", 403, requestId);
      // Only a person added with your own email: everyone else joins through their personal invite.
      const target = await db
        .prepare(`SELECT email FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id = ?`)
        .bind(orgUuid, groupClaimMatch[1]!, body.claimUserId)
        .first<{ email: string | null }>();
      const mine = actorEmail?.trim().toLowerCase();
      if (target && (!mine || target.email?.trim().toLowerCase() !== mine)) {
        return errorResponse("forbidden", "Ask a group member for this person's invite link", 403, requestId);
      }
      const claimed = await claimPlaceholder(db, orgUuid, groupClaimMatch[1]!, body.claimUserId, actor, actorDisplayName, actorEmail);
      if (claimed) return errorResponse(claimed.code, claimed.message, claimed.status, requestId);
      return getGroup(db, orgUuid, groupClaimMatch[1]!, requestId);
    }
    return methodNotAllowed(requestId);
  }

  const inviteJoinMatch = subPath.match(/^\/invites\/([^/]+)\/join$/);
  if (inviteJoinMatch) {
    if (request.method === "POST") {
      return joinByInvite(request, db, orgUuid, inviteJoinMatch[1]!, actor, actorDisplayName, actorEmail, requestId);
    }
    return methodNotAllowed(requestId);
  }

  // ── Insights (CH-6): your share added up over everything you can see ───
  if (subPath === "/insights") {
    if (request.method === "GET") return getInsights(url, db, homeOrg, actor.subjectId, requestId);
    return methodNotAllowed(requestId);
  }

  // ── Expenses ───────────────────────────────────────────────────────────
  if (subPath === "/expenses") {
    if (request.method === "GET") {
      // CH-6: the filters behind an Insights drill-down, across your org and shared groups.
      const p = url.searchParams;
      if (hasExpenseFilters(url) && !p.get("groupId") && !p.get("friendId") && !p.get("eventId")) {
        const limit = Math.min(Math.max(Number(p.get("limit") ?? 100) || 100, 1), 250);
        const found = await filteredExpenseRows<ExpenseRow>(url, db, homeOrg, actor.subjectId, limit, requestId);
        if ("error" in found) return found.error;
        return successResponse({ expenses: await hydrateExpenses(db, found.rows) }, requestId);
      }
      return listExpenses(url, db, orgUuid, await shared(), actor.subjectId, requestId);
    }
    if (request.method === "POST") {
      const res = await createExpense(request, db, orgUuid, actor, requestId);
      // SV-1: 200 is a split that was saved before, so everyone has been told.
      if (res.status === 200) return res;
      return afterOk(res, (d) => notifyExpense(db, orgUuid, "expense_added", d.expense, actor, actorDisplayName));
    }
    return methodNotAllowed(requestId);
  }

  const expenseCommentsMatch = subPath.match(/^\/expenses\/([^/]+)\/comments$/);
  if (expenseCommentsMatch) {
    const expenseId = expenseCommentsMatch[1]!;
    if (request.method === "GET") {
      return listComments(db, orgUuid, expenseId, requestId);
    }
    if (request.method === "POST") {
      return afterOk(await createComment(request, db, orgUuid, expenseId, actor, actorDisplayName, requestId), (d) =>
        notifyExpenseComment(db, orgUuid, expenseId, d.comment.body, actor, d.comment.authorName),
      );
    }
    return methodNotAllowed(requestId);
  }

  const expenseHistoryMatch = subPath.match(/^\/expenses\/([^/]+)\/history$/);
  if (expenseHistoryMatch) {
    if (request.method === "GET") return listExpenseHistory(db, orgUuid, expenseHistoryMatch[1]!, requestId);
    return methodNotAllowed(requestId);
  }

  const expenseNudgeMatch = subPath.match(/^\/expenses\/([^/]+)\/nudge$/);
  if (expenseNudgeMatch) {
    if (request.method !== "POST") return methodNotAllowed(requestId);
    const expenseId = expenseNudgeMatch[1]!;
    const row = await db
      .prepare(`SELECT * FROM split_expenses WHERE id = ? AND org_id = ? AND deleted_at IS NULL`)
      .bind(expenseId, orgUuid)
      .first<ExpenseRow>();
    if (!row) return errorResponse("not_found", "Expense not found", 404, requestId);
    if (row.status !== "open") {
      return validationError(requestId, { status: ["Only unfinished Open splits can be nudged"] });
    }
    const [hydrated] = await hydrateExpenses(db, [row]);
    const nudged = await notifyOpenSplitNudge(db, orgUuid, hydrated!, actor, actorDisplayName);
    return successResponse({ nudged }, requestId);
  }

  const expenseIdMatch = subPath.match(/^\/expenses\/([^/]+)$/);
  if (expenseIdMatch) {
    const expenseId = expenseIdMatch[1]!;
    if (request.method === "GET") {
      return getExpense(db, orgUuid, expenseId, requestId);
    }
    if (request.method === "PATCH") {
      return afterOk(await updateExpense(request, db, orgUuid, expenseId, actor, actorDisplayName, requestId), (d) =>
        notifyExpense(db, orgUuid, "expense_updated", d.expense, actor, actorDisplayName),
      );
    }
    if (request.method === "DELETE") {
      const restore = url.searchParams.get("restore") === "1";
      const res = await deleteOrRestoreExpense(db, orgUuid, expenseId, restore, requestId);
      if (restore) return res;
      if (res.ok) await releaseExpenseReceipt(db, env.RECEIPTS, orgUuid, expenseId, url.searchParams.get("receipt") === "delete");
      return afterOk(res, (d) => notifyExpense(db, orgUuid, "expense_deleted", d.expense, actor, actorDisplayName));
    }
    return methodNotAllowed(requestId);
  }

  // ── Balances & Settlements ─────────────────────────────────────────────
  if (subPath === "/balances") {
    if (request.method === "GET") {
      return getOrgBalances(db, orgUuid, actor.subjectId, requestId);
    }
    return methodNotAllowed(requestId);
  }

  if (subPath === "/settlements") {
    if (request.method === "GET") {
      return listSettlements(url, db, orgUuid, await shared(), actor.subjectId, requestId);
    }
    if (request.method === "POST") {
      return afterOk(await createSettlement(request, db, orgUuid, actor, requestId), (d) =>
        notifyPayment(db, orgUuid, d.settlement, actor, actorDisplayName),
      );
    }
    return methodNotAllowed(requestId);
  }

  const settlementCommentsMatch = subPath.match(/^\/settlements\/([^/]+)\/comments$/);
  if (settlementCommentsMatch) {
    if (request.method === "GET") {
      return listSettlementComments(db, orgUuid, settlementCommentsMatch[1]!, requestId);
    }
    if (request.method === "POST") {
      return afterOk(
        await createSettlementComment(request, db, orgUuid, settlementCommentsMatch[1]!, actor, actorDisplayName, requestId),
        (d) => notifySettlementComment(db, orgUuid, settlementCommentsMatch[1]!, d.comment.body, actor, d.comment.authorName),
      );
    }
    return methodNotAllowed(requestId);
  }

  const settlementIdMatch = subPath.match(/^\/settlements\/([^/]+)$/);
  if (settlementIdMatch) {
    if (request.method === "DELETE") {
      const restore = url.searchParams.get("restore") === "1";
      return deleteSettlement(db, orgUuid, settlementIdMatch[1]!, requestId, restore);
    }
    return methodNotAllowed(requestId);
  }

  // ── Activity ───────────────────────────────────────────────────────────
  if (subPath === "/activity") {
    if (request.method === "GET") {
      return listActivity(db, orgUuid, await shared(), actor.subjectId, requestId);
    }
    return methodNotAllowed(requestId);
  }

  // ── Recurring ──────────────────────────────────────────────────────────
  if (subPath === "/recurring") {
    if (request.method === "GET") {
      return listRecurring(db, orgUuid, requestId);
    }
    if (request.method === "POST") {
      return createRecurring(request, db, orgUuid, actor, requestId);
    }
    return methodNotAllowed(requestId);
  }

  const recurringIdMatch = subPath.match(/^\/recurring\/([^/]+)$/);
  if (recurringIdMatch) {
    if (request.method === "PATCH") {
      return updateRecurring(request, db, orgUuid, recurringIdMatch[1]!, requestId);
    }
    if (request.method === "DELETE") {
      return deleteRecurring(db, orgUuid, recurringIdMatch[1]!, requestId);
    }
    return methodNotAllowed(requestId);
  }

  // ── Export ─────────────────────────────────────────────────────────────
  // ── Payment handles (UPI IDs) ──────────────────────────────────────────
  if (subPath === "/payment-handles") {
    if (request.method === "GET") return listPaymentHandles(db, orgUuid, await shared(), actor.subjectId, requestId);
    return methodNotAllowed(requestId);
  }
  const handleMatch = subPath.match(/^\/payment-handles\/([^/]+)$/);
  if (handleMatch) {
    if (request.method === "PUT") {
      return setPaymentHandle(request, db, orgUuid, decodeURIComponent(handleMatch[1]!), actor, requestId);
    }
    return methodNotAllowed(requestId);
  }

  if (subPath === "/import/splitwise") {
    if (request.method === "POST") {
      return importSplitwise(request, db, orgUuid, actor, actorDisplayName, actorEmail, requestId);
    }
    return methodNotAllowed(requestId);
  }

  if (subPath === "/export") {
    if (request.method === "GET") {
      return exportLedger(url, db, orgUuid, actor.subjectId, requestId);
    }
    return methodNotAllowed(requestId);
  }

  return errorResponse("not_found", "Not found", 404, requestId);
}

// ── Group Handlers ──────────────────────────────────────────────────────────

/** `usr_<hex>` as identity_users' dashed UUID, in SQL. */
const ACCOUNT_UUID_SQL = (col: string) =>
  `lower(substr(${col},5,8)||'-'||substr(${col},13,4)||'-'||substr(${col},17,4)||'-'||substr(${col},21,4)||'-'||substr(${col},25,12))`;

/** The groups you can see: your org's plus those you joined elsewhere — one round trip. */
async function listGroups(db: D1Database, orgUuid: string, actorUserId: string, requestId: string): Promise<Response> {
  const visible = `(org_id = ?1 OR id IN (SELECT m.group_id FROM split_group_members m JOIN split_groups sg ON sg.id = m.group_id
      WHERE m.user_id = ?2 AND sg.org_id != ?1 AND sg.archived_at IS NULL))`;
  const groupsSql = `SELECT * FROM split_groups WHERE ${visible} AND archived_at IS NULL ORDER BY created_at DESC`;
  const membersSql = `SELECT mm.* FROM split_group_members mm WHERE mm.group_id IN (SELECT id FROM split_groups WHERE ${visible}) ORDER BY mm.joined_at ASC`;
  let groupRows: GroupRow[];
  let memberRows: Array<MemberRow & { account_name?: string | null; account_avatar?: string | null }>;
  try {
    const [gr, mr] = await db.batch([
      db.prepare(groupsSql).bind(orgUuid, actorUserId),
      db
        .prepare(
          `SELECT mm.*, u.display_name AS account_name, u.avatar_url AS account_avatar FROM (${membersSql}) mm
           LEFT JOIN identity_users u ON mm.user_id LIKE 'usr\\_%' ESCAPE '\\' AND u.id = ${ACCOUNT_UUID_SQL("mm.user_id")}`,
        )
        .bind(orgUuid, actorUserId),
    ]);
    groupRows = (gr?.results ?? []) as GroupRow[];
    memberRows = (mr?.results ?? []) as typeof memberRows;
  } catch {
    // No identity table here (isolated DBs in tests): names from the rows.
    const [gr, mr] = await db.batch([db.prepare(groupsSql).bind(orgUuid, actorUserId), db.prepare(membersSql).bind(orgUuid, actorUserId)]);
    groupRows = (gr?.results ?? []) as GroupRow[];
    memberRows = (mr?.results ?? []) as typeof memberRows;
  }

  const membersByGroup = new Map<string, SplitGroupMember[]>();
  for (const m of memberRows) {
    const list = membersByGroup.get(m.group_id) ?? [];
    const member: SplitGroupMember = { ...mapMember(m), avatarUrl: listedAvatarUrl(m.account_avatar) };
    list.push(m.account_name?.trim() ? { ...member, displayName: m.account_name.trim() } : member);
    membersByGroup.set(m.group_id, list);
  }
  const groups = groupRows.map((g) => mapGroup(g, membersByGroup.get(g.id) ?? []));
  return successResponse({ groups }, requestId);
}

async function getGroup(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  requestId: string,
): Promise<Response> {
  const groupRow = await db
    .prepare(`SELECT * FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(groupId, orgUuid)
    .first<GroupRow>();
  if (!groupRow) {
    return errorResponse("not_found", "Group not found", 404, requestId);
  }
  const membersRes = await db
    .prepare(`SELECT * FROM split_group_members WHERE group_id = ? ORDER BY joined_at ASC`)
    .bind(groupId)
    .all<MemberRow>();
  const members = await withAccountNames(db, (membersRes.results ?? []).map(mapMember));
  return successResponse({ group: mapGroup(groupRow, members) }, requestId);
}

async function createGroup(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  actorDisplayName: string,
  actorEmail: string | null,
  requestId: string,
  presetGroupId?: string,
): Promise<Response> {
  let body: CreateSplitGroupRequest;
  try {
    body = (await request.json()) as CreateSplitGroupRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  if (!body || typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > 100) {
    return validationError(requestId, { name: ["Group name must be 1 to 100 characters"] });
  }

  // Personal is stored as "other" (the column is CHECKed); its fixed id marks it.
  const type: SplitGroupType = presetGroupId && isPersonalGroup(presetGroupId)
    ? "other"
    : body.type && VALID_GROUP_TYPES.has(body.type) ? body.type : "other";
  const icon = typeof body.icon === "string" && body.icon.trim() ? body.icon.trim().slice(0, 32) : type;
  const defaultCurrency = normalizeCurrency(body.defaultCurrency, "USD");
  const simplifyDebts = body.simplifyDebts === false ? 0 : 1;

  const groupId = presetGroupId ?? prefixedId("grp");
  const inviteCode = inviteToken();
  const now = new Date().toISOString();
  const creatorId = actor.subjectId;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO split_groups (id, org_id, name, type, icon, default_currency, simplify_debts, invite_code, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        groupId,
        orgUuid,
        body.name.trim(),
        type,
        icon,
        defaultCurrency,
        simplifyDebts,
        inviteCode,
        creatorId,
        now,
        now,
      ),
  ];

  // Always add creator as admin member
  const membersOut: SplitGroupMember[] = [];
  const addedUserIds = new Set<string>();

  const creatorMemberId = prefixedId("gmb");
  const creatorColor = pickColor(actor.subjectId);
  addedUserIds.add(actor.subjectId);
  statements.push(
    db
      .prepare(
        `INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name, email, avatar_color, role, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'admin', ?)`,
      )
      .bind(
        creatorMemberId,
        orgUuid,
        groupId,
        actor.subjectId,
        actorDisplayName,
        actorEmail,
        creatorColor,
        now,
      ),
  );
  membersOut.push({
    id: creatorMemberId,
    groupId,
    userId: actor.subjectId,
    displayName: actorDisplayName,
    email: actorEmail,
    avatarColor: creatorColor,
    role: "admin",
    joinedAt: now,
  });

  for (const m of body.members ?? []) {
    if (!m || typeof m.displayName !== "string" || !m.displayName.trim()) continue;
    const memberUserId = m.userId?.trim() || prefixedId("frn");
    if (addedUserIds.has(memberUserId)) continue;
    addedUserIds.add(memberUserId);

    const memberId = prefixedId("gmb");
    const color = m.avatarColor?.trim() || pickColor(memberUserId);
    const email = m.email?.trim() || null;

    statements.push(
      db
        .prepare(
          `INSERT INTO split_group_members (id, org_id, group_id, user_id, display_name, email, avatar_color, role, joined_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'member', ?)`,
        )
        .bind(memberId, orgUuid, groupId, memberUserId, m.displayName.trim(), email, color, now),
    );
    membersOut.push({
      id: memberId,
      groupId,
      userId: memberUserId,
      displayName: m.displayName.trim(),
      email,
      avatarColor: color,
      role: "member",
      joinedAt: now,
    });
  }

  await db.batch(statements);

  const group: SplitGroup = {
    id: groupId,
    orgId: orgPublicId(orgUuid),
    name: body.name.trim(),
    type: isPersonalGroup(groupId) ? "personal" : type,
    icon,
    defaultCurrency,
    simplifyDebts: simplifyDebts === 1,
    inviteCode,
    createdBy: creatorId,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    members: membersOut,
  };

  return successResponse({ group }, requestId, 201);
}

async function updateGroup(
  request: Request,
  db: D1Database,
  orgUuid: string,
  groupId: string,
  requestId: string,
): Promise<Response> {
  const existing = await db
    .prepare(`SELECT * FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(groupId, orgUuid)
    .first<GroupRow>();
  if (!existing) {
    return errorResponse("not_found", "Group not found", 404, requestId);
  }

  let body: UpdateSplitGroupRequest;
  try {
    body = (await request.json()) as UpdateSplitGroupRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  const name =
    typeof body.name === "string" && body.name.trim().length > 0
      ? body.name.trim().slice(0, 100)
      : existing.name;
  const type =
    body.type && VALID_GROUP_TYPES.has(body.type) ? body.type : existing.type;
  const icon =
    typeof body.icon === "string" && body.icon.trim()
      ? body.icon.trim().slice(0, 32)
      : existing.icon;
  const defaultCurrency = normalizeCurrency(body.defaultCurrency, existing.default_currency);
  const simplifyDebts =
    typeof body.simplifyDebts === "boolean"
      ? body.simplifyDebts
        ? 1
        : 0
      : existing.simplify_debts;
  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE split_groups SET name = ?, type = ?, icon = ?, default_currency = ?, simplify_debts = ?, updated_at = ? WHERE id = ? AND org_id = ?`,
    )
    .bind(name, type, icon, defaultCurrency, simplifyDebts, now, groupId, orgUuid)
    .run();

  return getGroup(db, orgUuid, groupId, requestId);
}

async function archiveGroup(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  requestId: string,
): Promise<Response> {
  const now = new Date().toISOString();
  const res = await db
    .prepare(`UPDATE split_groups SET archived_at = ?, updated_at = ? WHERE id = ? AND org_id = ?`)
    .bind(now, now, groupId, orgUuid)
    .run();
  if ((res.meta?.changes ?? 0) === 0) {
    return errorResponse("not_found", "Group not found", 404, requestId);
  }
  return getGroup(db, orgUuid, groupId, requestId);
}

async function addGroupMember(
  request: Request,
  db: D1Database,
  orgUuid: string,
  groupId: string,
  requestId: string,
): Promise<Response> {
  const group = await db
    .prepare(`SELECT id FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(groupId, orgUuid)
    .first<{ id: string }>();
  if (!group) {
    return errorResponse("not_found", "Group not found", 404, requestId);
  }

  let body: AddGroupMemberRequest;
  try {
    body = (await request.json()) as AddGroupMemberRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  if (!body || typeof body.displayName !== "string" || !body.displayName.trim()) {
    return validationError(requestId, { displayName: ["Display name is required"] });
  }

  const memberId = prefixedId("gmb");
  const userId = body.userId?.trim() || prefixedId("frn");
  const color = body.avatarColor?.trim() || pickColor(userId);
  const role = body.role === "admin" ? "admin" : "member";
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT OR IGNORE INTO split_group_members (id, org_id, group_id, user_id, display_name, email, avatar_color, role, joined_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(memberId, orgUuid, groupId, userId, body.displayName.trim(), body.email?.trim() || null, color, role, now)
    .run();

  return getGroup(db, orgUuid, groupId, requestId);
}

async function joinByInvite(
  request: Request,
  db: D1Database,
  orgUuid: string,
  inviteCode: string,
  actor: ActorContext,
  actorDisplayName: string,
  actorEmail: string | null,
  requestId: string,
): Promise<Response> {
  const found = await findInvite(db, orgUuid, inviteCode);
  if (!found) {
    return errorResponse("not_found", "Invite link not found or expired", 404, requestId);
  }
  const { group, person } = found;

  // A personal invite: you join as the person it was made for.
  if (person) {
    if (person.used_by && person.used_by !== actor.subjectId) {
      return errorResponse("gone", "Someone already used this invite. Ask for a new one.", 410, requestId);
    }
    if (isPlaceholderId(person.user_id)) {
      const failed = await claimPlaceholder(db, orgUuid, group.id, person.user_id, actor, actorDisplayName, actorEmail, true);
      if (failed) return errorResponse(failed.code, failed.message, failed.status, requestId);
    }
    await db
      .prepare(`UPDATE split_person_invites SET used_by = ?, used_at = ? WHERE code = ?`)
      .bind(actor.subjectId, new Date().toISOString(), person.code)
      .run();
    return getGroup(db, orgUuid, group.id, requestId);
  }

  let body: JoinSplitInviteRequest = {};
  try {
    const text = await request.text();
    body = text ? (JSON.parse(text) as JoinSplitInviteRequest) : {};
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  // Nobody picks who they are: only a placeholder carrying your own email
  // becomes you. Everyone else is claimed through their personal invite.
  void body;
  let claimId: string | null = null;
  if (actorEmail) {
    const match = (await claimablePeople(db, orgUuid, group.id, actorEmail)).find((p) => p.emailMatches);
    if (match) claimId = match.userId;
  }
  if (claimId) {
    const failed = await claimPlaceholder(db, orgUuid, group.id, claimId, actor, actorDisplayName, actorEmail);
    if (failed) return errorResponse(failed.code, failed.message, failed.status, requestId);
    return getGroup(db, orgUuid, group.id, requestId);
  }

  const memberId = prefixedId("gmb");
  const color = pickColor(actor.subjectId);
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT OR IGNORE INTO split_group_members (id, org_id, group_id, user_id, display_name, email, avatar_color, role, joined_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'member', ?)`,
    )
    .bind(memberId, orgUuid, group.id, actor.subjectId, actorDisplayName, actorEmail, color, now)
    .run();

  return getGroup(db, orgUuid, group.id, requestId);
}

// ── Expense Handlers ────────────────────────────────────────────────────────

async function listExpenses(
  url: URL,
  db: D1Database,
  orgUuid: string,
  shared: string[],
  me: string,
  requestId: string,
): Promise<Response> {
  const groupId = url.searchParams.get("groupId");
  const friendId = url.searchParams.get("friendId");
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 100) || 100, 1), 250);

  const eventId = url.searchParams.get("eventId");
  // HB-5: ?source=<client id> keeps only that partner app's expenses.
  const source = url.searchParams.get("source");
  const bySource = source ? ` AND source = ?` : "";
  const sourceBind = source ? [source] : [];
  let rows: ExpenseRow[];
  if (eventId) {
    const res = await db
      .prepare(
        `SELECT * FROM split_expenses WHERE org_id = ? AND event_id = ? AND deleted_at IS NULL${bySource} ORDER BY expense_date DESC, created_at DESC LIMIT ?`,
      )
      .bind(orgUuid, eventId, ...sourceBind, limit)
      .all<ExpenseRow>();
    rows = res.results ?? [];
  } else if (groupId) {
    const res = await db
      .prepare(
        `SELECT * FROM split_expenses WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL${bySource} ORDER BY expense_date DESC, created_at DESC LIMIT ?`,
      )
      .bind(orgUuid, groupId, ...sourceBind, limit)
      .all<ExpenseRow>();
    rows = res.results ?? [];
  } else if (friendId) {
    const m = scopedExpenses(orgUuid, shared, me, "e.");
    const res = await db
      .prepare(
        // UG-2: what the two of you share: you see it, and you are both in it.
        `SELECT e.* FROM split_expenses e
         WHERE ${m.sql} AND e.id IN (${inSplitSql("?")}) AND e.id IN (${inSplitSql("?")})
           AND e.deleted_at IS NULL${source ? " AND e.source = ?" : ""}
         ORDER BY e.expense_date DESC, e.created_at DESC LIMIT ?`,
      )
      .bind(...m.binds, me, me, friendId, friendId, ...sourceBind, limit)
      .all<ExpenseRow>();
    rows = res.results ?? [];
  } else {
    const m = scopedExpenses(orgUuid, shared, me);
    const res = await db
      .prepare(
        `SELECT * FROM split_expenses WHERE ${m.sql} AND deleted_at IS NULL${bySource} ORDER BY expense_date DESC, created_at DESC LIMIT ?`,
      )
      .bind(...m.binds, ...sourceBind, limit)
      .all<ExpenseRow>();
    rows = res.results ?? [];
  }

  const expenses = await hydrateExpenses(db, rows);
  return successResponse({ expenses }, requestId);
}

async function getExpense(
  db: D1Database,
  orgUuid: string,
  expenseId: string,
  requestId: string,
): Promise<Response> {
  const row = await db
    .prepare(`SELECT * FROM split_expenses WHERE id = ? AND org_id = ?`)
    .bind(expenseId, orgUuid)
    .first<ExpenseRow>();
  if (!row) {
    return errorResponse("not_found", "Expense not found", 404, requestId);
  }
  const [expense] = await hydrateExpenses(db, [row]);
  return successResponse({ expense }, requestId);
}

/** SV-1: an expense's id as an app makes it: the form of `prefixedId`, or longer. */
const CLIENT_EXPENSE_ID_RE = /^exp_[0-9a-f]{20,32}$/;

/**
 * SV-1: the answer for an id that is already taken: the stored split if this
 * person added it (200, as it is now), otherwise only that the id can't be
 * used. Null when the id is free.
 */
async function savedBefore(db: D1Database, id: string, creatorId: string, requestId: string): Promise<Response | null> {
  const row = await db.prepare(`SELECT * FROM split_expenses WHERE id = ?`).bind(id).first<ExpenseRow>();
  if (!row) return null;
  if (row.created_by !== creatorId) return errorResponse("conflict", "Use another id for this expense", 409, requestId);
  const [expense] = await hydrateExpenses(db, [row]);
  return successResponse({ expense }, requestId, 200);
}

async function createExpense(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  requestId: string,
  /** AU-2: set only by the daily job, for an expense a repeating rule adds. */
  recurringRuleId: string | null = null,
): Promise<Response> {
  let body: CreateSplitExpenseRequest;
  try {
    body = (await request.json()) as CreateSplitExpenseRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  if (!body || typeof body.description !== "string" || !body.description.trim()) {
    return validationError(requestId, { description: ["Description is required"] });
  }

  const clientId = body.id ?? null;
  if (clientId !== null) {
    if (typeof clientId !== "string" || !CLIENT_EXPENSE_ID_RE.test(clientId)) {
      return validationError(requestId, { id: ["Use exp_ and 20 to 32 lowercase hex digits"] });
    }
    const before = await savedBefore(db, clientId, actor.subjectId, requestId);
    if (before) return before;
  }

  const splitMethod: SplitMethod = VALID_METHODS.has(body.splitMethod)
    ? body.splitMethod
    : "equal";
  const status: SplitExpenseStatus = body.status === "open" ? "open" : "finalized";
  // HB-5: a partner app posts only finalized expenses, tagged with its client id.
  const source = partnerSource(request);
  if (source && status === "open") return partnerOpenRefused(requestId);
  let sourceRef: string | null = null;
  if (source) {
    const ref = readSourceRef(body.sourceRef);
    if (!ref.ok) return validationError(requestId, { sourceRef: [`Must be a string of at most ${SOURCE_REF_MAX} characters`] });
    sourceRef = ref.value ?? null;
  }
  const draftCheck = status === "open" ? serializeDraftState(body.draftState) : { ok: true as const, json: null };
  if (!draftCheck.ok) {
    return validationError(requestId, { draftState: [draftCheck.message] });
  }

  const split = computeExpenseSplit(
    body.amountCents,
    splitMethod,
    body.participants,
    body.payers,
    body.paidByUserId ?? actor.subjectId,
    { allowPartial: status === "open" },
  );
  if (!split.ok) {
    return validationError(requestId, { [split.field]: [split.message] });
  }

  const category: SplitExpenseCategory =
    body.category && VALID_CATEGORIES.has(body.category) ? body.category : "general";
  const currency = normalizeCurrency(body.currency, "USD");
  const expenseDate =
    typeof body.expenseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.expenseDate)
      ? body.expenseDate
      : todayIsoDate();

  const eventCheck = await resolveEventId(db, orgUuid, body.groupId ?? null, body.eventId);
  if (!eventCheck.ok) return validationError(requestId, { eventId: [eventCheck.message] });
  const eventId = eventCheck.eventId ?? null;

  const expenseId = clientId ?? prefixedId("exp");
  const now = new Date().toISOString();
  const creatorId = actor.subjectId;
  const finalizedAt = status === "finalized" ? now : null;
  const finalizedBy = status === "finalized" ? creatorId : null;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO split_expenses (
           id, org_id, group_id, description, category, currency, amount_cents,
           split_method, paid_by_user_id, expense_date, notes, receipt_url,
           created_by, created_at, updated_at, event_id,
           status, draft_state_json, finalized_at, finalized_by, source, source_ref, recurring_rule_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        expenseId,
        orgUuid,
        body.groupId ?? null,
        body.description.trim().slice(0, 200),
        category,
        currency,
        body.amountCents,
        splitMethod,
        split.primaryPayerUserId,
        expenseDate,
        body.notes ?? null,
        body.receiptUrl ?? null,
        creatorId,
        now,
        now,
        eventId,
        status,
        draftCheck.json,
        finalizedAt,
        finalizedBy,
        source,
        sourceRef,
        recurringRuleId,
      ),
  ];

  for (const p of split.payers) {
    statements.push(
      db
        .prepare(
          `INSERT INTO split_expense_payers (id, org_id, expense_id, user_id, paid_cents)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(prefixedId("epr"), orgUuid, expenseId, p.userId, p.paidCents),
    );
  }

  for (const s of split.shares) {
    statements.push(
      db
        .prepare(
          `INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents, share_input)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(prefixedId("esh"), orgUuid, expenseId, s.userId, s.owedCents, s.shareInput),
    );
  }

  try {
    await db.batch(statements);
  } catch (err) {
    // The same split sent twice at once: the other one got there first.
    const before = clientId ? await savedBefore(db, clientId, creatorId, requestId) : null;
    if (before) return before;
    throw err;
  }

  const expense: SplitExpense = {
    id: expenseId,
    orgId: orgPublicId(orgUuid),
    groupId: body.groupId ?? null,
    description: body.description.trim().slice(0, 200),
    category,
    currency,
    amountCents: body.amountCents,
    splitMethod,
    paidByUserId: split.primaryPayerUserId,
    expenseDate,
    notes: body.notes ?? null,
    receiptUrl: body.receiptUrl ?? null,
    recurringRuleId,
    eventId,
    status,
    draftState: status === "open" ? (body.draftState ?? null) : null,
    finalizedAt,
    finalizedBy,
    source,
    sourceRef,
    createdBy: creatorId,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    updatedBy: null,
    payers: split.payers,
    shares: split.shares,
    commentCount: 0,
  };

  return successResponse({ expense }, requestId, 201);
}

export type RecurringSave =
  | { ok: true; expense: SplitExpense }
  /** `duplicate`: the rule already has an expense on that date. */
  | { ok: false; duplicate: boolean; reason: string };

/**
 * AU-2: add the expense a repeating rule is due, for the daily job
 * (recurring-run.ts). It goes through createExpense and the same follow-ups a
 * person's own save gets (the expense_added notices, the live event), as the
 * rule's creator. The unique index of migration 410 refuses a second expense
 * for one rule and date; that comes back as `duplicate`.
 */
export async function saveRecurringExpense(
  db: D1Database,
  orgUuid: string,
  rule: { id: string; createdBy: string },
  template: CreateSplitExpenseRequest,
  expenseDate: string,
  env?: Env,
): Promise<RecurringSave> {
  const actor: ActorContext = { subjectId: rule.createdBy, subjectType: "user" };
  const body: CreateSplitExpenseRequest = { ...template, expenseDate, status: "finalized" };
  delete body.draftState;
  delete body.sourceRef;
  delete body.id; // SV-1: the first expense's own id; each repeat is a new one
  // A tag for an event that has since been deleted must not stop the repeat.
  if (body.eventId && !(await resolveEventId(db, orgUuid, body.groupId ?? null, body.eventId)).ok) delete body.eventId;
  const request = new Request("https://recurring.internal/expenses", { method: "POST", body: JSON.stringify(body) });
  let res: Response;
  try {
    res = await createExpense(request, db, orgUuid, actor, `recurring_${rule.id}`, rule.id);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed/i.test(reason)) return { ok: false, duplicate: true, reason };
    throw err;
  }
  const json = (await res.clone().json()) as { data?: { expense?: SplitExpense }; error?: { message?: string } };
  if (res.status >= 300 || !json.data?.expense) {
    return { ok: false, duplicate: false, reason: json.error?.message ?? `status ${res.status}` };
  }
  const expense = json.data.expense;
  const name = (await accountNames(db, [rule.createdBy])).get(rule.createdBy) ?? "Someone";
  await notifyExpense(db, orgUuid, "expense_added", expense, actor, name).catch((err: unknown) =>
    console.warn("recurring.run: notification failed", err),
  );
  if (env) {
    await publishWrite(env, db, "POST", "/expenses", res, rule.createdBy).catch((err: unknown) =>
      console.warn("recurring.run: realtime publish failed", err),
    );
  }
  return { ok: true, expense };
}

async function updateExpense(
  request: Request,
  db: D1Database,
  orgUuid: string,
  expenseId: string,
  actor: ActorContext,
  actorDisplayName: string,
  requestId: string,
): Promise<Response> {
  const existing = await db
    .prepare(`SELECT * FROM split_expenses WHERE id = ? AND org_id = ? AND deleted_at IS NULL`)
    .bind(expenseId, orgUuid)
    .first<ExpenseRow>();
  if (!existing) {
    return errorResponse("not_found", "Expense not found", 404, requestId);
  }

  let body: UpdateSplitExpenseRequest;
  try {
    body = (await request.json()) as UpdateSplitExpenseRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  const description =
    typeof body.description === "string" && body.description.trim()
      ? body.description.trim().slice(0, 200)
      : existing.description;
  const category =
    body.category && VALID_CATEGORIES.has(body.category) ? body.category : existing.category;
  const currency = normalizeCurrency(body.currency, existing.currency);
  const amountCents = body.amountCents ?? existing.amount_cents;
  const splitMethod =
    body.splitMethod && VALID_METHODS.has(body.splitMethod)
      ? body.splitMethod
      : existing.split_method;
  const expenseDate =
    typeof body.expenseDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.expenseDate)
      ? body.expenseDate
      : existing.expense_date;
  // AU-2: a repeating rule has one expense a date (migration 410's unique index).
  if (existing.recurring_rule_id && expenseDate !== existing.expense_date) {
    const taken = await db
      .prepare(`SELECT 1 AS ok FROM split_expenses WHERE recurring_rule_id = ? AND expense_date = ? AND id <> ? LIMIT 1`)
      .bind(existing.recurring_rule_id, expenseDate, expenseId)
      .first<{ ok: number }>();
    if (taken) return validationError(requestId, { expenseDate: ["This repeating expense already has an entry on that date"] });
  }
  const notes = body.notes !== undefined ? body.notes : existing.notes;
  const receiptUrl = body.receiptUrl !== undefined ? body.receiptUrl : existing.receipt_url;
  let eventId = existing.event_id ?? null;
  let groupId = existing.group_id;
  if (typeof body.groupId === "string" && body.groupId !== existing.group_id) {
    const target = await memberIds(db, orgUuid, body.groupId);
    if (!target.has(actor.subjectId)) return errorResponse("not_found", "Group not found", 404, requestId);
    const [cur] = await hydrateExpenses(db, [existing]);
    const people = [
      ...(body.participants ?? cur!.shares).map((p) => p.userId),
      ...(body.payers ?? cur!.payers).map((p) => p.userId),
      body.paidByUserId ?? existing.paid_by_user_id,
    ];
    if (people.some((u) => !target.has(u))) {
      return validationError(requestId, { groupId: ["Everyone on the expense must be in that group"] });
    }
    groupId = body.groupId;
    eventId = null;
  } else if (body.eventId !== undefined) {
    const eventCheck = await resolveEventId(db, orgUuid, existing.group_id, body.eventId);
    if (!eventCheck.ok) return validationError(requestId, { eventId: [eventCheck.message] });
    eventId = eventCheck.eventId ?? null;
  }
  const now = new Date().toISOString();
  const prevStatus: SplitExpenseStatus = existing.status === "open" ? "open" : "finalized";
  const nextStatus: SplitExpenseStatus =
    body.status === "open" || body.status === "finalized" ? body.status : prevStatus;
  // HB-5: source never changes on edit; a partner may not reopen an expense,
  // and only a partner may change its sourceRef.
  const partner = partnerSource(request);
  if (partner && body.status === "open") return partnerOpenRefused(requestId);
  let sourceRef = existing.source_ref ?? null;
  if (partner) {
    const ref = readSourceRef(body.sourceRef);
    if (!ref.ok) return validationError(requestId, { sourceRef: [`Must be a string of at most ${SOURCE_REF_MAX} characters`] });
    if (ref.value !== undefined) sourceRef = ref.value;
  }

  let nextDraftStateJson: string | null = null;
  if (nextStatus === "open") {
    if (body.draftState !== undefined) {
      const draftCheck = serializeDraftState(body.draftState);
      if (!draftCheck.ok) return validationError(requestId, { draftState: [draftCheck.message] });
      nextDraftStateJson = draftCheck.json;
    } else {
      nextDraftStateJson = existing.draft_state_json ?? null;
    }
  }
  const finalizedAt =
    nextStatus === "finalized"
      ? prevStatus === "open"
        ? now
        : (existing.finalized_at ?? now)
      : null;
  const finalizedBy =
    nextStatus === "finalized"
      ? prevStatus === "open"
        ? actor.subjectId
        : (existing.finalized_by ?? actor.subjectId)
      : null;

  const statements: D1PreparedStatement[] = [];
  let primaryPayerUserId = existing.paid_by_user_id;

  const finalizingFromOpen = prevStatus === "open" && nextStatus === "finalized";
  if (body.participants || body.amountCents !== undefined || body.payers || body.paidByUserId || finalizingFromOpen) {
    const [existingHydrated] = await hydrateExpenses(db, [existing]);
    // Without new participants, keep the same people. An equal split is
    // re-divided over the (possibly new) amount; other methods keep their
    // exact shares, so an amount-only change to them is rejected as invalid.
    const participants =
      body.participants ??
      (splitMethod === "equal"
        ? existingHydrated!.shares.map((s) => ({ userId: s.userId }))
        : existingHydrated!.shares.map((s) => ({
            userId: s.userId,
            exactCents: s.owedCents,
          })));
    const split = computeExpenseSplit(
      amountCents,
      splitMethod,
      participants,
      // A single payer covers the whole (possibly new) amount; several payers
      // keep their amounts and must be resent when the total changes.
      body.payers ??
        (body.paidByUserId || existingHydrated!.payers.length <= 1 ? undefined : existingHydrated!.payers),
      body.paidByUserId ?? existing.paid_by_user_id,
      { allowPartial: nextStatus === "open" },
    );
    if (!split.ok) {
      return validationError(requestId, { [split.field]: [split.message] });
    }
    primaryPayerUserId = split.primaryPayerUserId;

    statements.push(
      db.prepare(`DELETE FROM split_expense_payers WHERE expense_id = ?`).bind(expenseId),
      db.prepare(`DELETE FROM split_expense_shares WHERE expense_id = ?`).bind(expenseId),
    );
    for (const p of split.payers) {
      statements.push(
        db
          .prepare(
            `INSERT INTO split_expense_payers (id, org_id, expense_id, user_id, paid_cents) VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(prefixedId("epr"), orgUuid, expenseId, p.userId, p.paidCents),
      );
    }
    for (const s of split.shares) {
      statements.push(
        db
          .prepare(
            `INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents, share_input) VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind(prefixedId("esh"), orgUuid, expenseId, s.userId, s.owedCents, s.shareInput),
      );
    }
  }

  statements.unshift(
    db
      .prepare(
        `UPDATE split_expenses
         SET description = ?, category = ?, currency = ?, amount_cents = ?, split_method = ?,
             paid_by_user_id = ?, expense_date = ?, notes = ?, receipt_url = ?, event_id = ?, group_id = ?,
             status = ?, draft_state_json = ?, finalized_at = ?, finalized_by = ?, updated_at = ?,
             source_ref = ?, updated_by = ?
         WHERE id = ? AND org_id = ?`,
      )
      .bind(
        description,
        category,
        currency,
        amountCents,
        splitMethod,
        primaryPayerUserId,
        expenseDate,
        notes,
        receiptUrl,
        eventId,
        groupId,
        nextStatus,
        nextDraftStateJson,
        finalizedAt,
        finalizedBy,
        now,
        sourceRef,
        actor.subjectId,
        expenseId,
        orgUuid,
      ),
  );

  const [before] = await hydrateExpenses(db, [existing]);
  await db.batch(statements);

  // Edit history: diff the stored expense before and after this PATCH.
  const afterRow = await db
    .prepare(`SELECT * FROM split_expenses WHERE id = ? AND org_id = ?`)
    .bind(expenseId, orgUuid)
    .first<ExpenseRow>();
  if (afterRow && before) {
    const [after] = await hydrateExpenses(db, [afterRow]);
    const changes = diffExpense(before, after!);
    if (changes.length > 0) {
      await db
        .prepare(
          `INSERT INTO split_expense_history (id, org_id, expense_id, actor_user_id, actor_name, changes_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(prefixedId("ehs"), orgUuid, expenseId, actor.subjectId, actorDisplayName, JSON.stringify(changes), now)
        .run();
    }
  }
  return getExpense(db, orgUuid, expenseId, requestId);
}

function personalOnly(requestId: string): Response {
  return errorResponse("personal_group", "Personal is just for you; it can't have other members", 409, requestId);
}

/** Field-level differences between two versions of an expense. */
export function diffExpense(a: SplitExpense, b: SplitExpense): SplitExpenseChange[] {
  const out: SplitExpenseChange[] = [];
  const add = (field: SplitExpenseChange["field"], from: string | number | null, to: string | number | null) => {
    if (from !== to) out.push({ field, from, to });
  };
  add("description", a.description, b.description);
  add("amount", a.amountCents, b.amountCents);
  add("currency", a.currency, b.currency);
  add("category", a.category, b.category);
  add("date", a.expenseDate, b.expenseDate);
  add("notes", a.notes ?? null, b.notes ?? null);
  add("receipt", a.receiptUrl ?? null, b.receiptUrl ?? null);
  add("payer", a.paidByUserId, b.paidByUserId);
  add("status", a.status ?? "finalized", b.status ?? "finalized");
  const splitKey = (e: SplitExpense) =>
    JSON.stringify([
      [...e.payers].sort((x, y) => x.userId.localeCompare(y.userId)).map((p) => [p.userId, p.paidCents]),
      [...e.shares].sort((x, y) => x.userId.localeCompare(y.userId)).map((sh) => [sh.userId, sh.owedCents]),
    ]);
  if (splitKey(a) !== splitKey(b) && a.amountCents === b.amountCents && a.paidByUserId === b.paidByUserId) {
    add("split", a.splitMethod, b.splitMethod === a.splitMethod ? `${b.splitMethod} (amounts changed)` : b.splitMethod);
  }
  return out;
}

async function listExpenseHistory(
  db: D1Database,
  orgUuid: string,
  expenseId: string,
  requestId: string,
): Promise<Response> {
  const res = await db
    .prepare(
      `SELECT * FROM split_expense_history WHERE org_id = ? AND expense_id = ? ORDER BY created_at DESC`,
    )
    .bind(orgUuid, expenseId)
    .all<{
      id: string;
      expense_id: string;
      actor_user_id: string;
      actor_name: string;
      changes_json: string;
      created_at: string;
    }>();
  const history: SplitExpenseHistoryEntry[] = (res.results ?? []).map((r) => {
    let changes: SplitExpenseChange[] = [];
    try {
      changes = JSON.parse(r.changes_json) as SplitExpenseChange[];
    } catch {
      changes = [];
    }
    return {
      id: r.id,
      expenseId: r.expense_id,
      actorUserId: r.actor_user_id,
      actorName: r.actor_name,
      changes,
      createdAt: r.created_at,
    };
  });
  return successResponse({ history }, requestId);
}

async function deleteOrRestoreExpense(
  db: D1Database,
  orgUuid: string,
  expenseId: string,
  restore: boolean,
  requestId: string,
): Promise<Response> {
  // Read the row before the write and answer from it: re-reading after a
  // delete answered 404 (the deleted row reads as gone), so a successful
  // delete looked like a failure to callers.
  const row = await db
    .prepare(`SELECT * FROM split_expenses WHERE id = ? AND org_id = ?`)
    .bind(expenseId, orgUuid)
    .first<ExpenseRow>();
  if (!row) {
    return errorResponse("not_found", "Expense not found", 404, requestId);
  }
  const now = new Date().toISOString();
  const deletedAt = restore ? null : now;
  const res = await db
    .prepare(
      `UPDATE split_expenses SET deleted_at = ?, updated_at = ? WHERE id = ? AND org_id = ?`,
    )
    .bind(deletedAt, now, expenseId, orgUuid)
    .run();
  if ((res.meta?.changes ?? 0) === 0) {
    return errorResponse("not_found", "Expense not found", 404, requestId);
  }
  const [expense] = await hydrateExpenses(db, [{ ...row, deleted_at: deletedAt, updated_at: now }]);
  return successResponse({ expense }, requestId);
}

// ── Comments ────────────────────────────────────────────────────────────────

async function listComments(
  db: D1Database,
  orgUuid: string,
  expenseId: string,
  requestId: string,
): Promise<Response> {
  const res = await db
    .prepare(
      `SELECT id, expense_id, author_user_id, author_name, body, created_at
       FROM split_comments WHERE org_id = ? AND expense_id = ? ORDER BY created_at ASC`,
    )
    .bind(orgUuid, expenseId)
    .all<CommentRow>();
  return successResponse({ comments: (res.results ?? []).map(mapComment) }, requestId);
}

async function createComment(
  request: Request,
  db: D1Database,
  orgUuid: string,
  expenseId: string,
  actor: ActorContext,
  actorDisplayName: string,
  requestId: string,
): Promise<Response> {
  const exp = await db
    .prepare(`SELECT id FROM split_expenses WHERE id = ? AND org_id = ?`)
    .bind(expenseId, orgUuid)
    .first<{ id: string }>();
  if (!exp) {
    return errorResponse("not_found", "Expense not found", 404, requestId);
  }

  let body: CreateSplitCommentRequest;
  try {
    body = (await request.json()) as CreateSplitCommentRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  if (!body || typeof body.body !== "string" || !body.body.trim() || body.body.length > 1000) {
    return validationError(requestId, { body: ["Comment body must be 1 to 1000 characters"] });
  }

  const commentId = prefixedId("cmt");
  const now = new Date().toISOString();
  const authorName = body.authorName?.trim() || actorDisplayName;

  await db
    .prepare(
      `INSERT INTO split_comments (id, org_id, expense_id, author_user_id, author_name, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(commentId, orgUuid, expenseId, actor.subjectId, authorName, body.body.trim(), now)
    .run();

  const comment: SplitComment = {
    id: commentId,
    expenseId,
    authorUserId: actor.subjectId,
    authorName,
    body: body.body.trim(),
    createdAt: now,
  };
  return successResponse({ comment }, requestId, 201);
}

// ── Balances & Settlements ──────────────────────────────────────────────────

async function getGroupBalances(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  requestId: string,
): Promise<Response> {
  const group = await db
    .prepare(`SELECT * FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(groupId, orgUuid)
    .first<GroupRow>();
  if (!group) {
    return errorResponse("not_found", "Group not found", 404, requestId);
  }

  const [membersRes, expensesRes, settlementsRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM split_group_members WHERE group_id = ? ORDER BY joined_at ASC`)
      .bind(groupId)
      .all<MemberRow>(),
    db
      .prepare(
        `SELECT * FROM split_expenses WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL AND COALESCE(status, 'finalized') = 'finalized'`,
      )
      .bind(orgUuid, groupId)
      .all<ExpenseRow>(),
    db
      .prepare(
        `SELECT * FROM split_settlements WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL`,
      )
      .bind(orgUuid, groupId)
      .all<SettlementRow>(),
  ]);

  const expenses = await hydrateExpenses(db, expensesRes.results ?? []);
  const settlements = (settlementsRes.results ?? []).map(mapSettlement);

  const netByCurrency = computeNetBalancesByCurrency(expenses, settlements);
  // Off: who owes whom as the expenses say, pair by pair. On: fewest transfers.
  const transfers = group.simplify_debts === 1 ? simplifyDebts(netByCurrency) : pairwiseDebts(expenses, settlements);

  const totalSpentMap = new Map<string, number>();
  for (const e of expenses) {
    totalSpentMap.set(e.currency, (totalSpentMap.get(e.currency) ?? 0) + e.amountCents);
  }

  const memberMeta = new Map<string, { displayName: string; avatarColor: string }>();
  for (const m of membersRes.results ?? []) {
    memberMeta.set(m.user_id, { displayName: m.display_name, avatarColor: m.avatar_color });
  }
  for (const userMap of netByCurrency.values()) {
    for (const userId of userMap.keys()) {
      if (!memberMeta.has(userId)) {
        memberMeta.set(userId, { displayName: userId, avatarColor: pickColor(userId) });
      }
    }
  }

  const photos = await accountProfiles(db, memberMeta.keys());
  const members: MemberBalance[] = [...memberMeta.entries()].map(([userId, meta]) => {
    const balances: CurrencyAmount[] = [];
    for (const [currency, userMap] of netByCurrency.entries()) {
      const amountCents = userMap.get(userId) ?? 0;
      if (amountCents !== 0) {
        balances.push({ currency, amountCents });
      }
    }
    return {
      userId,
      displayName: meta.displayName,
      avatarColor: meta.avatarColor,
      avatarUrl: photos.get(userId)?.avatarUrl ?? null,
      balances,
    };
  });

  const payload: GroupBalancesResponse = {
    groupId,
    simplifyDebts: group.simplify_debts === 1,
    members,
    transfers,
    totalSpent: [...totalSpentMap.entries()].map(([currency, amountCents]) => ({
      currency,
      amountCents,
    })),
  };

  return successResponse(payload, requestId);
}

async function getOrgBalances(
  db: D1Database,
  orgUuid: string,
  actorUserId: string,
  requestId: string,
): Promise<Response> {
  // Everything in one D1 round trip: your org, groups you joined elsewhere,
  // and splits without a group that you are in (UG-2).
  const inScope = `(org_id = ?1 OR group_id IN (${SHARED_GROUPS_SQL}))`;
  const expenseScope = `(${inScope} OR ${ungroupedExpense("?2")})`;
  const expenseIds = `SELECT id FROM split_expenses WHERE ${expenseScope} AND deleted_at IS NULL AND COALESCE(status, 'finalized') = 'finalized'`;
  const membersSql = `SELECT * FROM split_group_members WHERE ${inScope}`;
  const stmts = (withNames: boolean) => [
    db
      .prepare(`SELECT * FROM split_groups WHERE (org_id = ?1 OR id IN (${SHARED_GROUPS_SQL})) AND archived_at IS NULL ORDER BY created_at DESC`)
      .bind(orgUuid, actorUserId),
    db
      .prepare(
        withNames
          ? `SELECT mm.*, u.display_name AS account_name, u.avatar_url AS account_avatar FROM (${membersSql}) mm
             LEFT JOIN identity_users u ON mm.user_id LIKE 'usr\\_%' ESCAPE '\\' AND u.id = ${ACCOUNT_UUID_SQL("mm.user_id")}`
          : membersSql,
      )
      .bind(orgUuid, actorUserId),
    db.prepare(`SELECT * FROM split_expenses WHERE ${expenseScope} AND deleted_at IS NULL AND COALESCE(status, 'finalized') = 'finalized'`).bind(orgUuid, actorUserId),
    db.prepare(`SELECT * FROM split_settlements WHERE (${inScope} OR ${ungroupedPayment("?2")}) AND deleted_at IS NULL`).bind(orgUuid, actorUserId),
    db
      .prepare(`SELECT expense_id, user_id, paid_cents FROM split_expense_payers WHERE expense_id IN (${expenseIds})`)
      .bind(orgUuid, actorUserId),
    db
      .prepare(`SELECT expense_id, user_id, owed_cents, share_input FROM split_expense_shares WHERE expense_id IN (${expenseIds})`)
      .bind(orgUuid, actorUserId),
    db.prepare(`SELECT * FROM split_friends WHERE org_id = ?1`).bind(orgUuid),
  ];
  let results: Array<{ results?: unknown[] }>;
  try {
    results = (await db.batch(stmts(true))) as Array<{ results?: unknown[] }>;
  } catch {
    results = (await db.batch(stmts(false))) as Array<{ results?: unknown[] }>; // no identity table (tests)
  }
  const rowsOf = <T,>(i: number) => (results[i]?.results ?? []) as T[];
  const groupsRes = { results: rowsOf<GroupRow>(0) };
  const membersRes = { results: rowsOf<MemberRow & { account_name?: string | null }>(1) };
  const expenses = assembleExpenses(rowsOf<ExpenseRow>(2), rowsOf<PayerRow>(4), rowsOf<ShareRow>(5));
  const settlements = rowsOf<SettlementRow>(3).map(mapSettlement);
  const accountName = new Map<string, string>();
  for (const m of membersRes.results) if (m.account_name?.trim()) accountName.set(m.user_id, m.account_name.trim());

  const memberInfo = new Map<
    string,
    { displayName: string; email: string | null; avatarColor: string; sharedGroupIds: Set<string> }
  >();
  const memberCountByGroup = new Map<string, number>();

  for (const m of membersRes.results ?? []) {
    memberCountByGroup.set(m.group_id, (memberCountByGroup.get(m.group_id) ?? 0) + 1);
    const existing = memberInfo.get(m.user_id);
    if (existing) {
      existing.sharedGroupIds.add(m.group_id);
    } else {
      memberInfo.set(m.user_id, {
        displayName: m.display_name,
        email: m.email,
        avatarColor: m.avatar_color,
        sharedGroupIds: new Set([m.group_id]),
      });
    }
  }

  // Standalone friends (no shared group) still belong in the friends list.
  for (const f of rowsOf<FriendRow>(6)) {
    if (!memberInfo.has(f.user_id)) {
      memberInfo.set(f.user_id, {
        displayName: f.display_name,
        email: f.email,
        avatarColor: f.avatar_color,
        sharedGroupIds: new Set(),
      });
    }
  }

  // Group-level summaries
  const groupSummaries = (groupsRes.results ?? []).map((g) => {
    const gExps = expenses.filter((e) => e.groupId === g.id);
    const gStls = settlements.filter((s) => s.groupId === g.id);
    const gNet = computeNetBalancesByCurrency(gExps, gStls);
    const actorBalances: CurrencyAmount[] = [];
    for (const [currency, uMap] of gNet.entries()) {
      const val = uMap.get(actorUserId) ?? 0;
      if (val !== 0) actorBalances.push({ currency, amountCents: val });
    }
    const spentMap = new Map<string, number>();
    for (const e of gExps) {
      spentMap.set(e.currency, (spentMap.get(e.currency) ?? 0) + e.amountCents);
    }
    return {
      groupId: g.id,
      name: g.name,
      type: isPersonalGroup(g.id) ? "personal" : g.type,
      icon: g.icon,
      defaultCurrency: g.default_currency,
      memberCount: memberCountByGroup.get(g.id) ?? 0,
      actorBalances,
      totalSpent: [...spentMap.entries()].map(([currency, amountCents]) => ({
        currency,
        amountCents,
      })),
    };
  });

  // Overall org-wide simplified transfers to derive friend balances
  const allNet = computeNetBalancesByCurrency(expenses, settlements);
  const allTransfers = simplifyDebts(allNet);

  const overallBalances: CurrencyAmount[] = [];
  const youOwe: CurrencyAmount[] = [];
  const youAreOwed: CurrencyAmount[] = [];

  for (const [currency, uMap] of allNet.entries()) {
    const actorNet = uMap.get(actorUserId) ?? 0;
    if (actorNet !== 0) {
      overallBalances.push({ currency, amountCents: actorNet });
    }
  }

  const friendBalances = new Map<string, Map<string, number>>();
  const addFriendBalance = (friendId: string, currency: string, delta: number) => {
    if (friendId === actorUserId) return;
    let map = friendBalances.get(friendId);
    if (!map) {
      map = new Map<string, number>();
      friendBalances.set(friendId, map);
    }
    map.set(currency, (map.get(currency) ?? 0) + delta);
  };

  for (const t of allTransfers) {
    if (t.toUserId === actorUserId) {
      addFriendBalance(t.fromUserId, t.currency, t.amountCents);
    } else if (t.fromUserId === actorUserId) {
      addFriendBalance(t.toUserId, t.currency, -t.amountCents);
    }
  }

  // Ensure every known group member appears in friends list
  const friends: FriendSummary[] = [];
  const friendIds = new Set<string>([...memberInfo.keys(), ...friendBalances.keys()]);
  // UG-2: and everyone in a split without a group that someone else added, even
  // when you are even with them, so their names are known.
  const added = new Set(rowsOf<ExpenseRow>(2).filter((e) => !e.group_id && e.org_id !== orgUuid).map((e) => e.id));
  for (const e of expenses) {
    if (added.has(e.id)) for (const p of [...e.payers, ...e.shares]) friendIds.add(p.userId);
  }
  friendIds.delete(actorUserId);

  // Someone in a balance but not in a group or friend row here (a person
  // from another account's group, or a removed member): find their name.
  const unknown = [...friendIds].filter((id) => !memberInfo.has(id)).slice(0, 90);
  if (unknown.length) {
    const ph = unknown.map(() => "?").join(",");
    const found = await db
      .prepare(
        `SELECT user_id, display_name, email, avatar_color FROM split_group_members WHERE user_id IN (${ph})
         UNION ALL SELECT user_id, display_name, email, avatar_color FROM split_friends WHERE user_id IN (${ph})`,
      )
      .bind(...unknown, ...unknown)
      .all<{ user_id: string; display_name: string; email: string | null; avatar_color: string }>();
    for (const r of found.results ?? []) {
      if (!memberInfo.has(r.user_id)) {
        // Only the name: the address is someone else's note of it.
        memberInfo.set(r.user_id, { displayName: r.display_name, email: null, avatarColor: r.avatar_color, sharedGroupIds: new Set() });
      }
    }
  }
  const realNames = new Map(accountName);
  const friendProfiles = await accountProfiles(
    db,
    [...friendIds].filter((id) => id.startsWith("usr_")),
  );
  for (const [id, p] of friendProfiles) if (p.name && !realNames.has(id)) realNames.set(id, p.name);
  for (const [id, name] of realNames) {
    const info = memberInfo.get(id);
    if (info) info.displayName = name;
  }

  // "Shared" means a live group you are both in — not one you left, or one that was deleted.
  const liveGroupIds = new Set((groupsRes.results ?? []).map((g) => g.id));
  const actorGroupIds = new Set(
    (membersRes.results ?? []).filter((m) => m.user_id === actorUserId && liveGroupIds.has(m.group_id)).map((m) => m.group_id),
  );

  const owedTotals = new Map<string, number>();
  const oweTotals = new Map<string, number>();

  for (const friendId of friendIds) {
    const info = memberInfo.get(friendId);
    const balMap = friendBalances.get(friendId) ?? new Map<string, number>();
    const netBalances: CurrencyAmount[] = [];
    for (const [currency, amountCents] of balMap.entries()) {
      if (amountCents !== 0) {
        netBalances.push({ currency, amountCents });
        if (amountCents > 0) {
          owedTotals.set(currency, (owedTotals.get(currency) ?? 0) + amountCents);
        } else {
          oweTotals.set(currency, (oweTotals.get(currency) ?? 0) + -amountCents);
        }
      }
    }
    friends.push({
      userId: friendId,
      displayName: info?.displayName ?? realNames.get(friendId) ?? "Someone",
      email: info?.email ?? null,
      avatarColor: info?.avatarColor ?? pickColor(friendId),
      avatarUrl: friendProfiles.get(friendId)?.avatarUrl ?? null,
      netBalances,
      sharedGroupIds: info ? [...info.sharedGroupIds].filter((g) => actorGroupIds.has(g)) : [],
    });
  }

  for (const [currency, amountCents] of owedTotals.entries()) {
    youAreOwed.push({ currency, amountCents });
  }
  for (const [currency, amountCents] of oweTotals.entries()) {
    youOwe.push({ currency, amountCents });
  }

  // SV-1: what `friends` was worked out from, so an app can add a split it is
  // still saving and get the same answer as the server will.
  const nets: NonNullable<OrgBalancesResponse["nets"]> = [];
  for (const [currency, uMap] of allNet.entries()) {
    for (const [userId, amountCents] of uMap.entries()) if (amountCents !== 0) nets.push({ userId, currency, amountCents });
  }

  const payload: OrgBalancesResponse = {
    actorUserId,
    nets,
    overallBalances,
    youOwe,
    youAreOwed,
    friends,
    groups: groupSummaries,
  };

  return successResponse(payload, requestId);
}

async function listSettlements(
  url: URL,
  db: D1Database,
  orgUuid: string,
  shared: string[],
  me: string,
  requestId: string,
): Promise<Response> {
  const groupId = url.searchParams.get("groupId");
  const m = scopedSettlements(orgUuid, shared, me);
  const res = groupId
    ? await db
        .prepare(
          `SELECT * FROM split_settlements WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL ORDER BY settled_at DESC`,
        )
        .bind(orgUuid, groupId)
        .all<SettlementRow>()
    : await db
        .prepare(
          `SELECT * FROM split_settlements WHERE ${m.sql} AND deleted_at IS NULL ORDER BY settled_at DESC LIMIT 100`,
        )
        .bind(...m.binds)
        .all<SettlementRow>();

  return successResponse({ settlements: (res.results ?? []).map(mapSettlement) }, requestId);
}

async function createSettlement(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: CreateSplitSettlementRequest;
  try {
    body = (await request.json()) as CreateSplitSettlementRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  if (
    !body ||
    typeof body.fromUserId !== "string" ||
    !body.fromUserId.trim() ||
    typeof body.toUserId !== "string" ||
    !body.toUserId.trim() ||
    body.fromUserId === body.toUserId
  ) {
    return validationError(requestId, {
      fromUserId: ["fromUserId and toUserId must be distinct non-empty user IDs"],
    });
  }

  // A partner app (delegated token) may record only a payment the person is
  // part of: they paid it or they received it. api-edge already limits which
  // delegations reach this route (splits.apps).
  if (
    request.headers.has(ACTOR_DELEGATION_ID_HEADER) &&
    body.fromUserId !== actor.subjectId &&
    body.toUserId !== actor.subjectId
  ) {
    return errorResponse("forbidden", "A partner app can only record a payment you are part of", 403, requestId);
  }

  if (!Number.isInteger(body.amountCents) || body.amountCents <= 0) {
    return validationError(requestId, {
      amountCents: ["amountCents must be a positive integer"],
    });
  }

  const currency = normalizeCurrency(body.currency, "USD");
  const paymentMethod: SettlementPaymentMethod =
    body.paymentMethod && VALID_PAYMENT_METHODS.has(body.paymentMethod)
      ? body.paymentMethod
      : "cash";
  const settledAt = body.settledAt ?? new Date().toISOString();
  const id = prefixedId("stl");
  const creatorId = actor.subjectId;

  await db
    .prepare(
      `INSERT INTO split_settlements (id, org_id, group_id, from_user_id, to_user_id, currency, amount_cents, payment_method, note, settled_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      orgUuid,
      body.groupId ?? null,
      body.fromUserId.trim(),
      body.toUserId.trim(),
      currency,
      body.amountCents,
      paymentMethod,
      body.note ?? null,
      settledAt,
      creatorId,
    )
    .run();

  const settlement: SplitSettlement = {
    id,
    orgId: orgPublicId(orgUuid),
    groupId: body.groupId ?? null,
    fromUserId: body.fromUserId.trim(),
    toUserId: body.toUserId.trim(),
    currency,
    amountCents: body.amountCents,
    paymentMethod,
    note: body.note ?? null,
    settledAt,
    createdBy: creatorId,
  };
  return successResponse({ settlement }, requestId, 201);
}

async function deleteSettlement(
  db: D1Database,
  orgUuid: string,
  settlementId: string,
  requestId: string,
  restore = false,
): Promise<Response> {
  const now = new Date().toISOString();
  const res = await db
    .prepare(`UPDATE split_settlements SET deleted_at = ? WHERE id = ? AND org_id = ?`)
    .bind(restore ? null : now, settlementId, orgUuid)
    .run();
  if ((res.meta?.changes ?? 0) === 0) {
    return errorResponse("not_found", "Settlement not found", 404, requestId);
  }
  return successResponse({ deleted: !restore, restored: restore, id: settlementId }, requestId);
}

// ── Activity ────────────────────────────────────────────────────────────────

/** Names of people you share a split with but have in no group or friend list: their account's, else as someone wrote it. */
async function namesAnywhere(db: D1Database, ids: Iterable<string>): Promise<Map<string, string>> {
  const list = [...new Set(ids)].slice(0, 45);
  const out = new Map<string, string>();
  if (list.length === 0) return out;
  const marks = list.map(() => "?").join(",");
  const found = await db
    .prepare(
      `SELECT user_id, display_name FROM split_group_members WHERE user_id IN (${marks})
       UNION ALL SELECT user_id, display_name FROM split_friends WHERE user_id IN (${marks})`,
    )
    .bind(...list, ...list)
    .all<{ user_id: string; display_name: string }>();
  for (const r of found.results ?? []) if (!out.has(r.user_id)) out.set(r.user_id, r.display_name);
  for (const [id, name] of await accountNames(db, list)) out.set(id, name);
  return out;
}

async function listActivity(
  db: D1Database,
  orgUuid: string,
  shared: string[],
  me: string,
  requestId: string,
): Promise<Response> {
  const g = scoped(orgUuid, shared, "id");
  const m = scoped(orgUuid, shared);
  const c = scopedExpenses(orgUuid, shared, me, "e.");
  const x = scopedExpenses(orgUuid, shared, me);
  const p = scopedSettlements(orgUuid, shared, me);
  const [groupsRes, membersRes, expensesRes, settlementsRes, commentsRes, friendsRes] = await Promise.all([
    db.prepare(`SELECT id, name FROM split_groups WHERE ${g.sql}`).bind(...g.binds).all<{ id: string; name: string }>(),
    db.prepare(`SELECT user_id, display_name FROM split_group_members WHERE ${m.sql}`).bind(...m.binds).all<{ user_id: string; display_name: string }>(),
    db
      .prepare(
        `SELECT * FROM split_expenses WHERE ${x.sql} AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 50`,
      )
      .bind(...x.binds)
      .all<ExpenseRow>(),
    db
      .prepare(
        `SELECT * FROM split_settlements WHERE ${p.sql} AND deleted_at IS NULL ORDER BY settled_at DESC LIMIT 50`,
      )
      .bind(...p.binds)
      .all<SettlementRow>(),
    db
      .prepare(
        // OL-18: also in groups that live in someone else's org, as for expenses
        // and payments, and only in groups you are in now.
        `SELECT c.*, e.description AS expense_title, e.category, e.group_id
         FROM split_comments c JOIN split_expenses e ON e.id = c.expense_id
         WHERE ${c.sql} AND e.deleted_at IS NULL
           AND (e.group_id IS NULL OR EXISTS (SELECT 1 FROM split_group_members gm WHERE gm.group_id = e.group_id AND gm.user_id = ?))
         ORDER BY c.created_at DESC LIMIT 50`,
      )
      .bind(...c.binds, me)
      .all<CommentRow & { expense_title: string; category: SplitExpenseCategory; group_id: string | null }>(),
    db.prepare(`SELECT user_id, display_name FROM split_friends WHERE org_id = ?`).bind(orgUuid).all<{ user_id: string; display_name: string }>(),
  ]);

  const groupNames = new Map<string, string>();
  for (const g of groupsRes.results ?? []) groupNames.set(g.id, g.name);

  const userNames = new Map<string, string>();
  for (const f of friendsRes.results ?? []) userNames.set(f.user_id, f.display_name);
  for (const m of membersRes.results ?? []) userNames.set(m.user_id, m.display_name);
  // UG-2: people in a split without a group may be in no group or friend list of yours.
  const strangers = new Set(
    [
      ...(expensesRes.results ?? []).map((e) => e.created_by),
      ...(settlementsRes.results ?? []).flatMap((s) => [s.from_user_id, s.to_user_id]),
    ].filter((id) => !userNames.has(id)),
  );
  if (strangers.size > 0) for (const [id, name] of await namesAnywhere(db, strangers)) userNames.set(id, name);

  // What you paid less your share, for each expense listed.
  const myNet = new Map<string, number>();
  const ids = (expensesRes.results ?? []).map((e) => e.id);
  if (ids.length > 0) {
    const marks = ids.map(() => "?").join(", ");
    const [paid, owed] = await Promise.all([
      db.prepare(`SELECT expense_id, paid_cents AS cents FROM split_expense_payers WHERE user_id = ? AND expense_id IN (${marks})`).bind(me, ...ids).all<{ expense_id: string; cents: number }>(),
      db.prepare(`SELECT expense_id, owed_cents AS cents FROM split_expense_shares WHERE user_id = ? AND expense_id IN (${marks})`).bind(me, ...ids).all<{ expense_id: string; cents: number }>(),
    ]);
    for (const p of paid.results ?? []) myNet.set(p.expense_id, (myNet.get(p.expense_id) ?? 0) + p.cents);
    for (const o of owed.results ?? []) myNet.set(o.expense_id, (myNet.get(o.expense_id) ?? 0) - o.cents);
  }

  const items: SplitActivityItem[] = [];

  for (const e of expensesRes.results ?? []) {
    const actorName = userNames.get(e.created_by) ?? "Someone";
    const gName = e.group_id ? groupNames.get(e.group_id) ?? null : null;
    items.push({
      id: `act_${e.id}`,
      kind: "expense",
      groupId: e.group_id,
      groupName: gName,
      expenseId: e.id,
      title: `${actorName} added "${e.description}"`,
      subtitle: gName ? `in ${gName}` : "1:1 expense",
      currency: e.currency,
      amountCents: e.amount_cents,
      actorUserId: e.created_by,
      actorName,
      createdAt: e.created_at,
      expenseTitle: e.description,
      category: e.category,
      myNetCents: e.status === "open" ? 0 : (myNet.get(e.id) ?? 0),
    });
  }

  for (const s of settlementsRes.results ?? []) {
    const fromName = userNames.get(s.from_user_id) ?? "Someone";
    const toName = userNames.get(s.to_user_id) ?? "Someone";
    const gName = s.group_id ? groupNames.get(s.group_id) ?? null : null;
    items.push({
      id: `act_${s.id}`,
      kind: "settlement",
      groupId: s.group_id,
      groupName: gName,
      expenseId: null,
      title: `${fromName} paid ${toName}`,
      subtitle: gName ? `Settled in ${gName} via ${s.payment_method}` : `Settled via ${s.payment_method}`,
      currency: s.currency,
      amountCents: s.amount_cents,
      // The payer: the title names them. Whoever recorded it is not the one who paid.
      actorUserId: s.from_user_id,
      actorName: fromName,
      createdAt: s.settled_at,
      fromUserId: s.from_user_id,
      fromName,
      toUserId: s.to_user_id,
      toName,
    });
  }

  for (const c of commentsRes.results ?? []) {
    items.push({
      id: `act_${c.id}`,
      kind: "comment",
      groupId: c.group_id,
      groupName: c.group_id ? groupNames.get(c.group_id) ?? null : null,
      expenseId: c.expense_id,
      title: `${c.author_name} commented`,
      subtitle: c.body,
      currency: null,
      amountCents: null,
      actorUserId: c.author_user_id,
      actorName: c.author_name,
      createdAt: c.created_at,
      expenseTitle: c.expense_title,
      category: c.category,
    });
  }

  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return successResponse({ items: items.slice(0, 80) }, requestId);
}

// ── Recurring ───────────────────────────────────────────────────────────────

async function listRecurring(
  db: D1Database,
  orgUuid: string,
  requestId: string,
): Promise<Response> {
  const res = await db
    .prepare(`SELECT * FROM split_recurring_rules WHERE org_id = ? ORDER BY created_at DESC`)
    .bind(orgUuid)
    .all<RecurringRow>();
  return successResponse({ rules: (res.results ?? []).map(mapRecurring) }, requestId);
}

async function createRecurring(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: CreateRecurringRuleRequest;
  try {
    body = (await request.json()) as CreateRecurringRuleRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }

  if (!body || !body.description?.trim() || !VALID_CADENCES.has(body.cadence)) {
    return validationError(requestId, {
      cadence: ["Valid description and cadence (weekly|biweekly|monthly|yearly) are required"],
    });
  }

  const tpl = body.expenseTemplate;
  if (!tpl || !Number.isInteger(tpl.amountCents) || tpl.amountCents <= 0) {
    return validationError(requestId, { expenseTemplate: ["Valid expenseTemplate with positive amountCents is required"] });
  }

  const id = prefixedId("rec");
  const now = new Date().toISOString();
  const currency = normalizeCurrency(tpl.currency, "USD");
  const nextRunDate = /^\d{4}-\d{2}-\d{2}$/.test(body.nextRunDate)
    ? body.nextRunDate
    : todayIsoDate();
  const creatorId = actor.subjectId;

  await db
    .prepare(
      `INSERT INTO split_recurring_rules (id, org_id, group_id, description, currency, amount_cents, template_json, cadence, next_run_date, active, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    )
    .bind(
      id,
      orgUuid,
      body.groupId ?? tpl.groupId ?? null,
      body.description.trim().slice(0, 200),
      currency,
      tpl.amountCents,
      JSON.stringify(tpl),
      body.cadence,
      nextRunDate,
      creatorId,
      now,
      now,
    )
    .run();

  // AU-2: the expense that started the rule is its first run, so the daily job
  // does not add it again. Only the creator's own, unlinked expense is taken.
  if (typeof body.firstExpenseId === "string" && body.firstExpenseId) {
    await db
      .prepare(
        `UPDATE split_expenses SET recurring_rule_id = ?
         WHERE id = ? AND org_id = ? AND created_by = ? AND recurring_rule_id IS NULL`,
      )
      .bind(id, body.firstExpenseId, orgUuid, creatorId)
      .run()
      .catch((err: unknown) => console.warn("splits: could not link a repeating rule's first expense", err));
  }

  const rule: SplitRecurringRule = {
    id,
    orgId: orgPublicId(orgUuid),
    groupId: body.groupId ?? tpl.groupId ?? null,
    description: body.description.trim().slice(0, 200),
    currency,
    amountCents: tpl.amountCents,
    cadence: body.cadence,
    nextRunDate,
    active: true,
    createdBy: creatorId,
    createdAt: now,
    updatedAt: now,
  };
  return successResponse({ rule }, requestId, 201);
}

async function updateRecurring(
  request: Request,
  db: D1Database,
  orgUuid: string,
  ruleId: string,
  requestId: string,
): Promise<Response> {
  const existing = await db
    .prepare(`SELECT * FROM split_recurring_rules WHERE id = ? AND org_id = ?`)
    .bind(ruleId, orgUuid)
    .first<RecurringRow>();
  if (!existing) {
    return errorResponse("not_found", "Recurring rule not found", 404, requestId);
  }
  let body: { active?: boolean; nextRunDate?: string; cadence?: string };
  try {
    body = (await request.json()) as { active?: boolean; nextRunDate?: string; cadence?: string };
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const active = typeof body.active === "boolean" ? (body.active ? 1 : 0) : existing.active;
  const nextRunDate =
    typeof body.nextRunDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.nextRunDate)
      ? body.nextRunDate
      : existing.next_run_date;
  if (body.cadence !== undefined && !RECURRING_CADENCES.includes(body.cadence as never)) {
    return validationError(requestId, { cadence: [`Must be one of ${RECURRING_CADENCES.join(", ")}`] });
  }
  const cadence = body.cadence ?? existing.cadence;
  const now = new Date().toISOString();

  await db
    .prepare(
      `UPDATE split_recurring_rules SET active = ?, next_run_date = ?, cadence = ?, updated_at = ? WHERE id = ? AND org_id = ?`,
    )
    .bind(active, nextRunDate, cadence, now, ruleId, orgUuid)
    .run();
  // AU-2: a date someone chose is the day the rule aims for from now on. Apart,
  // and allowed to fail: the column arrives with migration 410.
  if (nextRunDate !== existing.next_run_date) {
    await db.prepare(`UPDATE split_recurring_rules SET anchor_day = NULL WHERE id = ?`).bind(ruleId).run().catch(() => undefined);
  }

  const updated = await db
    .prepare(`SELECT * FROM split_recurring_rules WHERE id = ? AND org_id = ?`)
    .bind(ruleId, orgUuid)
    .first<RecurringRow>();
  return successResponse({ rule: mapRecurring(updated!) }, requestId);
}

const RECURRING_CADENCES = ["weekly", "biweekly", "monthly", "yearly"] as const;

/** Stop a recurring expense for good. Expenses it already added stay. */
async function deleteRecurring(db: D1Database, orgUuid: string, ruleId: string, requestId: string): Promise<Response> {
  const res = await db.prepare(`DELETE FROM split_recurring_rules WHERE id = ? AND org_id = ?`).bind(ruleId, orgUuid).run();
  if (!res.meta?.changes) return errorResponse("not_found", "Recurring rule not found", 404, requestId);
  return successResponse({ deleted: true }, requestId);
}

// ── Export ──────────────────────────────────────────────────────────────────

async function exportLedger(
  url: URL,
  db: D1Database,
  orgUuid: string,
  me: string,
  requestId: string,
): Promise<Response> {
  const rawFormat = url.searchParams.get("format");
  const format = rawFormat === "csv" ? "csv" : "json";
  const groupId = url.searchParams.get("groupId");
  if (rawFormat === "splitwise") {
    if (!groupId) {
      return validationError(requestId, { groupId: ["Splitwise-format export is per group; pass groupId"] });
    }
    return exportSplitwise(db, orgUuid, groupId, requestId);
  }
  const ownExpenses = scopedExpenses(orgUuid, [], me);
  const ownPayments = scopedSettlements(orgUuid, [], me);

  const expRes = groupId
    ? await db
        .prepare(
          `SELECT * FROM split_expenses WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL ORDER BY expense_date DESC`,
        )
        .bind(orgUuid, groupId)
        .all<ExpenseRow>()
    : await db
        .prepare(
          `SELECT * FROM split_expenses WHERE ${ownExpenses.sql} AND deleted_at IS NULL ORDER BY expense_date DESC`,
        )
        .bind(...ownExpenses.binds)
        .all<ExpenseRow>();

  const stlRes = groupId
    ? await db
        .prepare(
          `SELECT * FROM split_settlements WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL ORDER BY settled_at DESC`,
        )
        .bind(orgUuid, groupId)
        .all<SettlementRow>()
    : await db
        .prepare(
          `SELECT * FROM split_settlements WHERE ${ownPayments.sql} AND deleted_at IS NULL ORDER BY settled_at DESC`,
        )
        .bind(...ownPayments.binds)
        .all<SettlementRow>();

  const expenses = await hydrateExpenses(db, expRes.results ?? []);
  const settlements = (stlRes.results ?? []).map(mapSettlement);

  if (format === "csv") {
    const lines = [
      "Date,Type,Description,Category,Currency,Amount,PaidBy,SplitMethod",
      ...expenses.map((e) =>
        [
          e.expenseDate,
          "expense",
          `"${e.description.replace(/"/g, '""')}"`,
          e.category,
          e.currency,
          (e.amountCents / 100).toFixed(2),
          e.paidByUserId,
          e.splitMethod,
        ].join(","),
      ),
      ...settlements.map((s) =>
        [
          s.settledAt.slice(0, 10),
          "settlement",
          `"${s.fromUserId} paid ${s.toUserId}"`,
          s.paymentMethod,
          s.currency,
          (s.amountCents / 100).toFixed(2),
          s.fromUserId,
          "settlement",
        ].join(","),
      ),
    ];
    return new Response(lines.join("\n"), {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="opensplit-ledger.csv"`,
        "x-request-id": requestId,
      },
    });
  }

  return successResponse({ exportedAt: new Date().toISOString(), expenses, settlements }, requestId);
}

// ── Group membership removal & standalone friends ─────────────────────────

interface FriendRow {
  id: string;
  org_id: string;
  user_id: string;
  display_name: string;
  email: string | null;
  avatar_color: string;
  created_at: string;
}

function mapFriend(row: FriendRow): SplitFriend {
  return {
    id: row.id,
    orgId: orgPublicId(row.org_id),
    userId: row.user_id,
    displayName: row.display_name,
    email: row.email,
    avatarColor: row.avatar_color,
    createdAt: row.created_at,
  };
}

/** Net balance of one user across the given expenses/settlements, by currency (non-zero only). */
function nonZeroBalances(
  expenses: SplitExpense[],
  settlements: SplitSettlement[],
  userId: string,
): CurrencyAmount[] {
  const out: CurrencyAmount[] = [];
  for (const [currency, uMap] of computeNetBalancesByCurrency(expenses, settlements).entries()) {
    const v = uMap.get(userId) ?? 0;
    if (v !== 0) out.push({ currency, amountCents: v });
  }
  return out;
}

/**
 * Remove a member from a group (or leave it, when the member is the caller).
 * Like Splitwise, refused while that person still owes or is owed money in the group.
 */
async function removeGroupMember(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  userId: string,
  requestId: string,
): Promise<Response> {
  const member = await db
    .prepare(`SELECT id FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id = ?`)
    .bind(orgUuid, groupId, userId)
    .first<{ id: string }>();
  if (!member) {
    return errorResponse("not_found", "Member not found in this group", 404, requestId);
  }

  const [expensesRes, settlementsRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM split_expenses WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL`)
      .bind(orgUuid, groupId)
      .all<ExpenseRow>(),
    db
      .prepare(`SELECT * FROM split_settlements WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL`)
      .bind(orgUuid, groupId)
      .all<SettlementRow>(),
  ]);
  const expenses = await hydrateExpenses(db, expensesRes.results ?? []);
  const settlements = (settlementsRes.results ?? []).map(mapSettlement);
  const open = nonZeroBalances(expenses, settlements, userId);
  if (open.length > 0) {
    return errorResponse(
      "precondition_failed",
      "This person still has a balance in the group. Settle up before removing them.",
      409,
      requestId,
      { balances: open },
    );
  }

  await db
    .prepare(`DELETE FROM split_group_members WHERE id = ? AND org_id = ?`)
    .bind(member.id, orgUuid)
    .run();
  return getGroup(db, orgUuid, groupId, requestId);
}

async function listFriends(db: D1Database, orgUuid: string, requestId: string): Promise<Response> {
  const res = await db
    .prepare(`SELECT * FROM split_friends WHERE org_id = ? ORDER BY display_name ASC`)
    .bind(orgUuid)
    .all<FriendRow>();
  return successResponse({ friends: (res.results ?? []).map(mapFriend) }, requestId);
}

async function createFriend(
  request: Request,
  db: D1Database,
  orgUuid: string,
  requestId: string,
): Promise<Response> {
  let body: CreateSplitFriendRequest;
  try {
    body = (await request.json()) as CreateSplitFriendRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const displayName = typeof body?.displayName === "string" ? body.displayName.trim() : "";
  if (!displayName) {
    return validationError(requestId, { displayName: ["Name is required"] });
  }
  if (displayName.length > 80) {
    return validationError(requestId, { displayName: ["Name must be 80 characters or fewer"] });
  }
  const email = typeof body.email === "string" && body.email.trim() ? body.email.trim().toLowerCase() : null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return validationError(requestId, { email: ["Enter a valid email address"] });
  }

  // The same email is the same friend: reuse an existing person (group member or friend).
  if (email) {
    const existing = await db
      .prepare(`SELECT * FROM split_friends WHERE org_id = ? AND email = ?`)
      .bind(orgUuid, email)
      .first<FriendRow>();
    if (existing) return successResponse({ friend: mapFriend(existing) }, requestId);
  }
  const knownMember = email
    ? await db
        .prepare(`SELECT user_id FROM split_group_members WHERE org_id = ? AND lower(email) = ? LIMIT 1`)
        .bind(orgUuid, email)
        .first<{ user_id: string }>()
    : null;

  const userId = knownMember?.user_id ?? prefixedId("frn");
  const row: FriendRow = {
    id: prefixedId("fnd"),
    org_id: orgUuid,
    user_id: userId,
    display_name: displayName,
    email,
    avatar_color: pickColor(userId),
    created_at: new Date().toISOString(),
  };
  await db
    .prepare(
      `INSERT OR IGNORE INTO split_friends (id, org_id, user_id, display_name, email, avatar_color, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(row.id, row.org_id, row.user_id, row.display_name, row.email, row.avatar_color, row.created_at)
    .run();
  const saved = await db
    .prepare(`SELECT * FROM split_friends WHERE org_id = ? AND user_id = ?`)
    .bind(orgUuid, userId)
    .first<FriendRow>();
  return successResponse({ friend: mapFriend(saved ?? row) }, requestId, 201);
}

/**
 * Remove someone from your friends list, as Splitwise does: only once you share
 * no groups and are settled up. Past expenses stay; only the friend row goes.
 */
async function removeFriend(
  db: D1Database,
  orgUuid: string,
  actorUserId: string,
  userId: string,
  requestId: string,
): Promise<Response> {
  const shared = await db
    .prepare(
      `SELECT COUNT(DISTINCT sg.id) AS n FROM split_groups sg
         JOIN split_group_members me ON me.group_id = sg.id AND me.user_id = ?2
         JOIN split_group_members them ON them.group_id = sg.id AND them.user_id = ?3
       WHERE sg.archived_at IS NULL AND (sg.org_id = ?1 OR sg.id IN (${SHARED_GROUPS_SQL}))`,
    )
    .bind(orgUuid, actorUserId, userId)
    .first<{ n: number }>();
  const sharedGroups = Number(shared?.n ?? 0);
  if (sharedGroups > 0) {
    return errorResponse(
      "precondition_failed",
      `You share ${sharedGroups} group${sharedGroups === 1 ? "" : "s"} with this friend. Remove them from those groups first.`,
      409,
      requestId,
      { reason: "shared_groups", sharedGroups },
    );
  }
  const friend = await db
    .prepare(`SELECT id FROM split_friends WHERE org_id = ? AND user_id = ?`)
    .bind(orgUuid, userId)
    .first<{ id: string }>();
  if (!friend) {
    return errorResponse("not_found", "Friend not found", 404, requestId);
  }
  const mine = scopedExpenses(orgUuid, [], actorUserId);
  const paid = scopedSettlements(orgUuid, [], actorUserId);
  const [expensesRes, settlementsRes] = await Promise.all([
    db
      .prepare(`SELECT * FROM split_expenses WHERE ${mine.sql} AND deleted_at IS NULL`)
      .bind(...mine.binds)
      .all<ExpenseRow>(),
    db
      .prepare(`SELECT * FROM split_settlements WHERE ${paid.sql} AND deleted_at IS NULL`)
      .bind(...paid.binds)
      .all<SettlementRow>(),
  ]);
  const expenses = await hydrateExpenses(db, expensesRes.results ?? []);
  const settlements = (settlementsRes.results ?? []).map(mapSettlement);
  const open = nonZeroBalances(expenses, settlements, userId);
  if (open.length > 0) {
    return errorResponse(
      "precondition_failed",
      "You still have a balance with this friend. Settle up before removing them.",
      409,
      requestId,
      { reason: "balance", balances: open },
    );
  }
  await db.prepare(`DELETE FROM split_friends WHERE id = ? AND org_id = ?`).bind(friend.id, orgUuid).run();
  return successResponse({ deleted: true, userId }, requestId);
}

// ── Payment (settlement) comments ───────────────────────────────────────────

interface SettlementCommentRow {
  id: string;
  settlement_id: string;
  author_user_id: string;
  author_name: string;
  body: string;
  created_at: string;
}

function mapSettlementComment(row: SettlementCommentRow): SplitSettlementComment {
  return {
    id: row.id,
    settlementId: row.settlement_id,
    authorUserId: row.author_user_id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
  };
}

async function listSettlementComments(
  db: D1Database,
  orgUuid: string,
  settlementId: string,
  requestId: string,
): Promise<Response> {
  const res = await db
    .prepare(
      `SELECT id, settlement_id, author_user_id, author_name, body, created_at
       FROM split_settlement_comments WHERE org_id = ? AND settlement_id = ? ORDER BY created_at ASC`,
    )
    .bind(orgUuid, settlementId)
    .all<SettlementCommentRow>();
  return successResponse({ comments: (res.results ?? []).map(mapSettlementComment) }, requestId);
}

async function createSettlementComment(
  request: Request,
  db: D1Database,
  orgUuid: string,
  settlementId: string,
  actor: ActorContext,
  actorDisplayName: string,
  requestId: string,
): Promise<Response> {
  const stl = await db
    .prepare(`SELECT id FROM split_settlements WHERE id = ? AND org_id = ? AND deleted_at IS NULL`)
    .bind(settlementId, orgUuid)
    .first<{ id: string }>();
  if (!stl) {
    return errorResponse("not_found", "Payment not found", 404, requestId);
  }

  let body: CreateSplitCommentRequest;
  try {
    body = (await request.json()) as CreateSplitCommentRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  if (!body || typeof body.body !== "string" || !body.body.trim() || body.body.length > 1000) {
    return validationError(requestId, { body: ["Comment body must be 1 to 1000 characters"] });
  }

  const row: SettlementCommentRow = {
    id: prefixedId("scm"),
    settlement_id: settlementId,
    author_user_id: actor.subjectId,
    author_name: body.authorName?.trim() || actorDisplayName,
    body: body.body.trim(),
    created_at: new Date().toISOString(),
  };
  await db
    .prepare(
      `INSERT INTO split_settlement_comments (id, org_id, settlement_id, author_user_id, author_name, body, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(row.id, orgUuid, row.settlement_id, row.author_user_id, row.author_name, row.body, row.created_at)
    .run();
  return successResponse({ comment: mapSettlementComment(row) }, requestId, 201);
}

// ── Splitwise CSV import / export ───────────────────────────────────────────

/** Cap rows per import so one request stays well inside Worker/D1 limits. */
const MAX_IMPORT_ROWS = 5000;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

function previewOf(parsed: ParsedSplitwiseCsv): SplitwiseImportPreview {
  const balances: Record<string, Record<string, number>> = {};
  for (const m of parsed.members) balances[m] = {};
  for (const r of parsed.rows) {
    for (const [m, v] of Object.entries(r.nets)) {
      balances[m]![r.currency] = (balances[m]![r.currency] ?? 0) + v;
    }
  }
  const currencies = [...new Set(parsed.rows.map((r) => r.currency))];
  let totalsMatch: boolean | null = null;
  if (Object.keys(parsed.totals).length > 0) {
    totalsMatch = Object.entries(parsed.totals).every(([cur, t]) =>
      parsed.members.every((m) => Math.abs((balances[m]![cur] ?? 0) - (t[m] ?? 0)) <= parsed.rows.length),
    );
  }
  const dates = parsed.rows.map((r) => r.date).sort();
  return {
    members: parsed.members,
    expenseCount: parsed.rows.filter((r) => !r.isPayment).length,
    paymentCount: parsed.rows.filter((r) => r.isPayment).length,
    currencies,
    firstDate: dates[0] ?? null,
    lastDate: dates.at(-1) ?? null,
    balances,
    totalsMatch,
    warnings: parsed.warnings,
  };
}

async function importSplitwise(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  actorDisplayName: string,
  actorEmail: string | null,
  requestId: string,
): Promise<Response> {
  let body: SplitwiseImportRequest;
  try {
    body = (await request.json()) as SplitwiseImportRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  if (!body || typeof body.csv !== "string" || !body.csv.trim()) {
    return validationError(requestId, { csv: ["Attach the CSV file exported from Splitwise"] });
  }
  if (body.csv.length > MAX_IMPORT_BYTES) {
    return validationError(requestId, { csv: ["The file is larger than 5 MB"] });
  }

  let parsed: ParsedSplitwiseCsv;
  try {
    parsed = parseSplitwiseCsv(body.csv);
  } catch (err) {
    if (err instanceof SplitwiseCsvError) return validationError(requestId, { csv: [err.message] });
    throw err;
  }
  if (parsed.rows.length > MAX_IMPORT_ROWS) {
    return validationError(requestId, { csv: [`The file has ${parsed.rows.length} rows; the limit is ${MAX_IMPORT_ROWS}`] });
  }
  const preview = previewOf(parsed);
  if (body.dryRun) return successResponse({ preview }, requestId);

  // ── Mapping: every column needs a person; at most one is "me". ──
  const mapping = body.mapping ?? {};
  const missing = parsed.members.filter((m) => !mapping[m]);
  if (missing.length) {
    return validationError(requestId, { mapping: [`Choose who these people are: ${missing.join(", ")}`] });
  }
  const meCols = parsed.members.filter((m) => mapping[m]!.kind === "me");
  if (meCols.length > 1) return validationError(requestId, { mapping: ["Only one person can be you"] });

  const idByName = new Map<string, string>();
  const newMembers: Array<{ userId: string; displayName: string; email?: string }> = [];
  for (const name of parsed.members) {
    const m = mapping[name]!;
    if (m.kind === "me") idByName.set(name, actor.subjectId);
    else if (m.kind === "user") {
      if (typeof m.userId !== "string" || !m.userId.trim()) {
        return validationError(requestId, { mapping: [`Pick an existing person for ${name}`] });
      }
      idByName.set(name, m.userId.trim());
    } else {
      const userId = prefixedId("frn");
      idByName.set(name, userId);
      const email = typeof m.email === "string" && m.email.trim() ? m.email.trim().toLowerCase() : undefined;
      newMembers.push({ userId, displayName: name.slice(0, 80), ...(email ? { email } : {}) });
    }
  }
  if (new Set(idByName.values()).size !== idByName.size) {
    return validationError(requestId, { mapping: ["Two people in the file are mapped to the same person"] });
  }
  const existingIds = parsed.members.filter((n) => mapping[n]!.kind === "user").map((n) => idByName.get(n)!);
  if (existingIds.length) {
    const known = new Set<string>();
    const [members, friends] = await Promise.all([
      db.prepare(`SELECT user_id FROM split_group_members WHERE org_id = ?`).bind(orgUuid).all<{ user_id: string }>(),
      db.prepare(`SELECT user_id FROM split_friends WHERE org_id = ?`).bind(orgUuid).all<{ user_id: string }>(),
    ]);
    for (const r of [...(members.results ?? []), ...(friends.results ?? [])]) known.add(r.user_id);
    const unknown = existingIds.filter((id) => !known.has(id));
    if (unknown.length) return validationError(requestId, { mapping: ["One of the chosen people no longer exists"] });
  }
  const idOf = (name: string) => idByName.get(name)!;

  // ── Validate every row before writing anything. ──
  const groupId = prefixedId("grp");
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  let expensesImported = 0;
  let paymentsImported = 0;
  for (const row of parsed.rows) {
    const rebuilt = rebuildRow(row, idOf);
    const currency = normalizeCurrency(row.currency, "USD");
    if (rebuilt.kind === "payments") {
      for (const p of rebuilt.payments) {
        statements.push(
          db
            .prepare(
              `INSERT INTO split_settlements (id, org_id, group_id, from_user_id, to_user_id, currency, amount_cents, payment_method, note, settled_at, created_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'other', ?, ?, ?)`,
            )
            .bind(prefixedId("stl"), orgUuid, groupId, p.fromUserId, p.toUserId, currency, p.amountCents, "Imported from CSV", `${row.date}T12:00:00.000Z`, actor.subjectId),
        );
        paymentsImported++;
      }
      continue;
    }
    const split = computeExpenseSplit(rebuilt.amountCents, "exact", rebuilt.participants, rebuilt.payers);
    if (!split.ok) {
      return validationError(requestId, { csv: [`Line ${row.line} ("${row.description}") could not be imported: ${split.message}`] });
    }
    const expenseId = prefixedId("exp");
    statements.push(
      db
        .prepare(
          `INSERT INTO split_expenses (
             id, org_id, group_id, description, category, currency, amount_cents,
             split_method, paid_by_user_id, expense_date, notes, receipt_url,
             created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'exact', ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .bind(expenseId, orgUuid, groupId, row.description.slice(0, 200), mapCategory(row.category), currency, rebuilt.amountCents, split.primaryPayerUserId, row.date, row.costCents !== rebuilt.amountCents ? `Imported from CSV (cost ${(row.costCents / 100).toFixed(2)})` : null, actor.subjectId, now, now),
    );
    for (const p of split.payers) {
      statements.push(
        db
          .prepare(`INSERT INTO split_expense_payers (id, org_id, expense_id, user_id, paid_cents) VALUES (?, ?, ?, ?, ?)`)
          .bind(prefixedId("epr"), orgUuid, expenseId, p.userId, p.paidCents),
      );
    }
    for (const sh of split.shares) {
      statements.push(
        db
          .prepare(`INSERT INTO split_expense_shares (id, org_id, expense_id, user_id, owed_cents, share_input) VALUES (?, ?, ?, ?, ?, ?)`)
          .bind(prefixedId("esh"), orgUuid, expenseId, sh.userId, sh.owedCents, sh.shareInput),
      );
    }
    expensesImported++;
  }

  // ── Group + members, then rows; delete the group if anything after fails. ──
  const mainCurrency = preview.currencies[0] ?? "USD";
  const groupRes = await createGroup(
    new Request("https://internal/import", {
      method: "POST",
      body: JSON.stringify({
        name: (body.groupName?.trim() || "Imported group").slice(0, 100),
        type: body.groupType ?? "other",
        defaultCurrency: mainCurrency,
        simplifyDebts: true,
        members: [
          ...parsed.members
            .filter((n) => mapping[n]!.kind === "user")
            .map((n) => ({ userId: idOf(n), displayName: n })),
          ...newMembers,
        ],
      }),
    }),
    db,
    orgUuid,
    actor,
    actorDisplayName,
    actorEmail,
    requestId,
    groupId,
  );
  if (groupRes.status >= 300) return groupRes;

  // ── Check: imported balances equal the file's. ──
  const importedBalancesMatch = async (): Promise<boolean> => {
    const [expRes, stlRes] = await Promise.all([
      db.prepare(`SELECT * FROM split_expenses WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL`).bind(orgUuid, groupId).all<ExpenseRow>(),
      db.prepare(`SELECT * FROM split_settlements WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL`).bind(orgUuid, groupId).all<SettlementRow>(),
    ]);
    const net = computeNetBalancesByCurrency(
      await hydrateExpenses(db, expRes.results ?? []),
      (stlRes.results ?? []).map(mapSettlement),
    );
    return parsed.members.every((name) =>
      preview.currencies.every(
        (cur) => (net.get(cur)?.get(idOf(name)) ?? 0) === (preview.balances[name]![cur] ?? 0),
      ),
    );
  };

  // Rows in batches, then the balance check. If anything fails, delete the
  // whole group so a retry (same Idempotency-Key or not) starts clean and
  // never leaves a half-imported or duplicate group behind.
  let balancesMatch: boolean;
  try {
    for (let i = 0; i < statements.length; i += 200) {
      await db.batch(statements.slice(i, i + 200));
    }
    balancesMatch = await importedBalancesMatch();
  } catch (err) {
    await db.batch([
      db.prepare(`DELETE FROM split_expense_payers WHERE expense_id IN (SELECT id FROM split_expenses WHERE group_id = ?)`).bind(groupId),
      db.prepare(`DELETE FROM split_expense_shares WHERE expense_id IN (SELECT id FROM split_expenses WHERE group_id = ?)`).bind(groupId),
      db.prepare(`DELETE FROM split_expenses WHERE group_id = ? AND org_id = ?`).bind(groupId, orgUuid),
      db.prepare(`DELETE FROM split_settlements WHERE group_id = ? AND org_id = ?`).bind(groupId, orgUuid),
      db.prepare(`DELETE FROM split_group_members WHERE group_id = ? AND org_id = ?`).bind(groupId, orgUuid),
      db.prepare(`DELETE FROM split_groups WHERE id = ? AND org_id = ?`).bind(groupId, orgUuid),
    ]);
    throw err;
  }

  const groupJson = (await groupRes.json()) as { data: { group: unknown } };
  return successResponse(
    { group: groupJson.data.group, expensesImported, paymentsImported, balancesMatch, warnings: parsed.warnings },
    requestId,
    201,
  );
}

async function exportSplitwise(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  requestId: string,
): Promise<Response> {
  const group = await db
    .prepare(`SELECT * FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(groupId, orgUuid)
    .first<GroupRow>();
  if (!group) return errorResponse("not_found", "Group not found", 404, requestId);

  const [membersRes, expRes, stlRes] = await Promise.all([
    db.prepare(`SELECT * FROM split_group_members WHERE group_id = ? ORDER BY joined_at ASC`).bind(groupId).all<MemberRow>(),
    db.prepare(`SELECT * FROM split_expenses WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL`).bind(orgUuid, groupId).all<ExpenseRow>(),
    db.prepare(`SELECT * FROM split_settlements WHERE org_id = ? AND group_id = ? AND deleted_at IS NULL`).bind(orgUuid, groupId).all<SettlementRow>(),
  ]);
  const expenses = await hydrateExpenses(db, expRes.results ?? []);
  const settlements = (stlRes.results ?? []).map(mapSettlement);

  // Columns: current members, plus anyone who appears in the ledger but has left.
  const names = new Map<string, string>();
  for (const m of membersRes.results ?? []) names.set(m.user_id, m.display_name);
  const seen = (uid: string) => {
    if (!names.has(uid)) names.set(uid, uid);
  };
  const lines: ExportLine[] = [];
  for (const e of expenses) {
    const nets: Record<string, number> = {};
    for (const p of e.payers) nets[p.userId] = (nets[p.userId] ?? 0) + p.paidCents;
    for (const sh of e.shares) nets[sh.userId] = (nets[sh.userId] ?? 0) - sh.owedCents;
    Object.keys(nets).forEach(seen);
    lines.push({ date: e.expenseDate, description: e.description, category: e.category, amountCents: e.amountCents, currency: e.currency, nets });
  }
  for (const st of settlements) {
    seen(st.fromUserId);
    seen(st.toUserId);
    lines.push({
      date: st.settledAt.slice(0, 10),
      description: `${names.get(st.fromUserId)} paid ${names.get(st.toUserId)}`,
      category: "payment",
      amountCents: st.amountCents,
      currency: st.currency,
      nets: { [st.fromUserId]: st.amountCents, [st.toUserId]: -st.amountCents },
    });
  }
  // Disambiguate duplicate display names so the file re-imports cleanly.
  const used = new Map<string, number>();
  const members = [...names.entries()].map(([userId, name]) => {
    const n = (used.get(name) ?? 0) + 1;
    used.set(name, n);
    return { userId, name: n === 1 ? name : `${name} (${n})` };
  });

  const safeName = group.name.replace(/[^\w.-]+/g, "_").slice(0, 60) || "group";
  return new Response(toSplitwiseCsv(members, lines), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${safeName}_export.csv"`,
      "x-request-id": requestId,
    },
  });
}

// ── Claiming a placeholder person ───────────────────────────────────────────

/** PS-9: imported people take the existing claim and name lookup. */
const importedPeopleDeps: ImportedPeopleDeps = {
  claim: (db, orgUuid, groupId, placeholderId, actor, name, email, viaInvite) =>
    claimPlaceholder(db, orgUuid, groupId, placeholderId, actor, name, email, viaInvite),
  names: (db, ids) => accountNames(db, ids),
};

/** Placeholders are people with no account: ids minted for names, imports and friends. */
function isPlaceholderId(userId: string): boolean {
  return userId.startsWith("frn_");
}

async function claimablePeople(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  actorEmail: string | null,
): Promise<Array<{ userId: string; displayName: string; emailMatches: boolean }>> {
  const res = await db
    .prepare(`SELECT user_id, display_name, email FROM split_group_members WHERE org_id = ? AND group_id = ? ORDER BY joined_at ASC`)
    .bind(orgUuid, groupId)
    .all<{ user_id: string; display_name: string; email: string | null }>();
  const mine = actorEmail?.trim().toLowerCase() ?? null;
  return (res.results ?? [])
    .filter((m) => isPlaceholderId(m.user_id))
    .filter((m) => !m.email || (!!mine && m.email.trim().toLowerCase() === mine))
    .map((m) => ({
      userId: m.user_id,
      displayName: m.display_name,
      emailMatches: !!mine && !!m.email && m.email.trim().toLowerCase() === mine,
    }));
}

async function previewInvite(
  db: D1Database,
  orgUuid: string,
  inviteCode: string,
  actor: ActorContext,
  actorEmail: string | null,
  requestId: string,
): Promise<Response> {
  const found = await findInvite(db, orgUuid, inviteCode);
  if (!found) return errorResponse("not_found", "Invite link not found or expired", 404, requestId);
  const { group, person } = found;
  const [count, me, claimable] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM split_group_members WHERE group_id = ?`).bind(group.id).first<{ n: number }>(),
    db
      .prepare(`SELECT id FROM split_group_members WHERE group_id = ? AND user_id = ?`)
      .bind(group.id, actor.subjectId)
      .first<{ id: string }>(),
    claimablePeople(db, orgUuid, group.id, actorEmail),
  ]);
  let personOut: SplitInvitePreview["person"] = null;
  if (person) {
    const [who, by] = await Promise.all([
      db
        .prepare(`SELECT display_name FROM split_group_members WHERE group_id = ? AND user_id = ?`)
        .bind(group.id, person.used_by ?? person.user_id)
        .first<{ display_name: string }>(),
      db
        .prepare(`SELECT display_name FROM split_group_members WHERE group_id = ? AND user_id = ?`)
        .bind(group.id, person.created_by)
        .first<{ display_name: string }>(),
    ]);
    const names = await accountNames(db, [person.created_by]);
    personOut = {
      userId: person.user_id,
      displayName: who?.display_name ?? "someone",
      invitedBy: names.get(person.created_by) ?? by?.display_name ?? null,
    };
  }
  const payload: SplitInvitePreview = {
    group: { id: group.id, name: group.name, type: group.type, memberCount: Number(count?.n ?? 0) },
    alreadyMember: !!me && !(person && !person.used_by && isPlaceholderId(person.user_id)),
    claimable: person ? [] : claimable.filter((c) => c.emailMatches),
    person: personOut,
    used: !!person?.used_by && person.used_by !== actor.subjectId,
  };
  return successResponse(payload, requestId);
}

/**
 * Make `actor` take over placeholder `placeholderId` everywhere in the org:
 * group memberships, expenses (payers, shares, payer of record), payments and
 * the friends list. Returns an error descriptor, or null on success.
 */
async function claimPlaceholder(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  placeholderId: string,
  actor: ActorContext,
  actorDisplayName: string,
  actorEmail: string | null,
  viaPersonalInvite = false,
): Promise<{ code: string; message: string; status: number } | null> {
  if (placeholderId === actor.subjectId) return null;
  if (!isPlaceholderId(placeholderId)) {
    return { code: "forbidden", message: "Only people without an account can be claimed", status: 403 };
  }
  const inGroup = await db
    .prepare(`SELECT id, email FROM split_group_members WHERE org_id = ? AND group_id = ? AND user_id = ?`)
    .bind(orgUuid, groupId, placeholderId)
    .first<{ id: string; email: string | null }>();
  if (!inGroup) return { code: "not_found", message: "That person isn't in this group", status: 404 };
  // Someone added with an email belongs to that email's account: only it can claim them.
  const placeholderEmail = inGroup.email?.trim().toLowerCase() || null;
  if (!viaPersonalInvite && placeholderEmail && placeholderEmail !== (actorEmail?.trim().toLowerCase() ?? null)) {
    return { code: "forbidden", message: "This person has an email, so only their own account can claim them", status: 403 };
  }

  // Refuse if you and the placeholder are both on one expense: merging would double-count.
  const overlap = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM (
         SELECT expense_id FROM split_expense_shares WHERE org_id = ? AND user_id = ?
         INTERSECT
         SELECT expense_id FROM split_expense_shares WHERE org_id = ? AND user_id = ?
       ) UNION ALL SELECT COUNT(*) FROM (
         SELECT expense_id FROM split_expense_payers WHERE org_id = ? AND user_id = ?
         INTERSECT
         SELECT expense_id FROM split_expense_payers WHERE org_id = ? AND user_id = ?
       )`,
    )
    .bind(orgUuid, placeholderId, orgUuid, actor.subjectId, orgUuid, placeholderId, orgUuid, actor.subjectId)
    .all<{ n: number }>();
  const both = (overlap.results ?? []).reduce((a, r) => a + Number(r.n ?? 0), 0);
  if (both > 0) {
    return {
      code: "precondition_failed",
      message: `You and this person are both on ${both} expense${both === 1 ? "" : "s"}, so they can't be merged automatically.`,
      status: 409,
    };
  }

  // Memberships: where you're already a member, drop the placeholder's row; elsewhere, it becomes yours.
  const mine = await db
    .prepare(`SELECT group_id FROM split_group_members WHERE org_id = ? AND user_id = ?`)
    .bind(orgUuid, actor.subjectId)
    .all<{ group_id: string }>();
  const myGroups = new Set((mine.results ?? []).map((r) => r.group_id));
  const theirs = await db
    .prepare(`SELECT id, group_id FROM split_group_members WHERE org_id = ? AND user_id = ?`)
    .bind(orgUuid, placeholderId)
    .all<{ id: string; group_id: string }>();

  const statements: D1PreparedStatement[] = [];
  for (const m of theirs.results ?? []) {
    statements.push(
      myGroups.has(m.group_id)
        ? db.prepare(`DELETE FROM split_group_members WHERE id = ?`).bind(m.id)
        : db
            .prepare(`UPDATE split_group_members SET user_id = ?, display_name = ?, email = ? WHERE id = ?`)
            .bind(actor.subjectId, actorDisplayName, actorEmail, m.id),
    );
  }
  statements.push(
    db.prepare(`UPDATE split_expense_payers SET user_id = ? WHERE org_id = ? AND user_id = ?`).bind(actor.subjectId, orgUuid, placeholderId),
    db.prepare(`UPDATE split_expense_shares SET user_id = ? WHERE org_id = ? AND user_id = ?`).bind(actor.subjectId, orgUuid, placeholderId),
    db.prepare(`UPDATE split_expenses SET paid_by_user_id = ? WHERE org_id = ? AND paid_by_user_id = ?`).bind(actor.subjectId, orgUuid, placeholderId),
    db.prepare(`UPDATE split_settlements SET from_user_id = ? WHERE org_id = ? AND from_user_id = ?`).bind(actor.subjectId, orgUuid, placeholderId),
    db.prepare(`UPDATE split_settlements SET to_user_id = ? WHERE org_id = ? AND to_user_id = ?`).bind(actor.subjectId, orgUuid, placeholderId),
    db.prepare(`DELETE FROM split_friends WHERE org_id = ? AND user_id = ?`).bind(orgUuid, placeholderId),
    // Keep the placeholder's UPI ID only if the claimer hasn't set their own.
    db
      .prepare(`UPDATE OR IGNORE split_payment_handles SET user_id = ? WHERE org_id = ? AND user_id = ?`)
      .bind(actor.subjectId, orgUuid, placeholderId),
    db.prepare(`DELETE FROM split_payment_handles WHERE org_id = ? AND user_id = ?`).bind(orgUuid, placeholderId),
  );
  await db.batch(statements);
  await moveRequestsTo(db, placeholderId, actor.subjectId);
  return null;
}

// ── Payment handles (UPI IDs) ───────────────────────────────────────────────

/** Whoever paid for a live split without a group that you are in. Mentions you twice. */
const SPLIT_PARTNERS_SQL = `SELECT pp.user_id FROM split_expense_payers pp JOIN split_expenses pe ON pe.id = pp.expense_id
  WHERE pe.deleted_at IS NULL AND ${ungroupedExpense("?", "pe.")}`;

/** UPI virtual payment address: handle@psp, e.g. rahul.v@okhdfcbank. */
const UPI_ID_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

async function listPaymentHandles(db: D1Database, orgUuid: string, shared: string[], me: string, requestId: string): Promise<Response> {
  // Your org's handles, plus any handle (from any org) of someone you share a
  // group or a split without a group with: a person sets their own UPI ID in
  // their own account.
  const m = scoped(orgUuid, shared);
  const res = await db
    .prepare(
      `SELECT user_id, upi_id, updated_at FROM split_payment_handles
       WHERE org_id = ? OR user_id IN (SELECT user_id FROM split_group_members WHERE ${m.sql})
          OR user_id IN (${SPLIT_PARTNERS_SQL})
       ORDER BY updated_at DESC`,
    )
    .bind(orgUuid, ...m.binds, me, me)
    .all<{ user_id: string; upi_id: string; updated_at: string }>();
  const latest = new Map<string, SplitPaymentHandle>();
  for (const r of res.results ?? []) {
    if (!latest.has(r.user_id)) latest.set(r.user_id, { userId: r.user_id, upiId: r.upi_id, updatedAt: r.updated_at });
  }
  return successResponse({ handles: [...latest.values()] }, requestId);
}

/**
 * Set or clear a person's UPI ID. You can set your own, or one for a person
 * without an account (a friend or placeholder) — never another real user's.
 */
async function setPaymentHandle(
  request: Request,
  db: D1Database,
  orgUuid: string,
  userId: string,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  if (userId !== actor.subjectId && !isPlaceholderId(userId)) {
    return errorResponse("forbidden", "You can only set your own UPI ID, or one for a friend without an account", 403, requestId);
  }
  let body: SetSplitPaymentHandleRequest;
  try {
    body = (await request.json()) as SetSplitPaymentHandleRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  // Your own UPI ID is one per person: setting or clearing it replaces it in every org.
  const own = userId === actor.subjectId;
  if (body?.upiId === null) {
    await (own
      ? db.prepare(`DELETE FROM split_payment_handles WHERE user_id = ?`).bind(userId)
      : db.prepare(`DELETE FROM split_payment_handles WHERE org_id = ? AND user_id = ?`).bind(orgUuid, userId)
    ).run();
    return successResponse({ handle: null }, requestId);
  }
  const upiId = typeof body?.upiId === "string" ? body.upiId.trim() : "";
  if (!UPI_ID_RE.test(upiId)) {
    return validationError(requestId, { upiId: ["Enter a UPI ID like name@bank (for example rahul@okhdfcbank)"] });
  }
  const now = new Date().toISOString();
  if (own) await db.prepare(`DELETE FROM split_payment_handles WHERE user_id = ? AND org_id != ?`).bind(userId, orgUuid).run();
  await db
    .prepare(
      `INSERT INTO split_payment_handles (org_id, user_id, upi_id, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (org_id, user_id) DO UPDATE SET upi_id = excluded.upi_id, updated_at = excluded.updated_at`,
    )
    .bind(orgUuid, userId, upiId, now)
    .run();
  const handle: SplitPaymentHandle = { userId, upiId, updatedAt: now };
  return successResponse({ handle }, requestId);
}

// ── Events ───────────────────────────────────────────────────────────────
// An event tags a group's expenses so they can be tracked together. It holds
// no money of its own: balances and settle-up stay group-wide.

interface EventRow {
  id: string;
  org_id: string;
  group_id: string;
  name: string;
  emoji: string;
  start_date: string;
  end_date: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  expense_count?: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function mapEvent(row: EventRow): SplitEvent {
  return {
    id: row.id,
    groupId: row.group_id,
    name: row.name,
    emoji: row.emoji,
    startDate: row.start_date,
    endDate: row.end_date,
    notes: row.notes,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expenseCount: row.expense_count ?? 0,
  };
}

const EVENT_SELECT = `SELECT ev.*, (
    SELECT COUNT(*) FROM split_expenses e
    WHERE e.org_id = ev.org_id AND e.event_id = ev.id AND e.deleted_at IS NULL
  ) AS expense_count
  FROM split_events ev`;

/** Checks an expense's event: it must exist in the expense's own group. */
export async function resolveEventId(
  db: D1Database,
  orgUuid: string,
  groupId: string | null,
  eventId: string | null | undefined,
): Promise<{ ok: true; eventId: string | null | undefined } | { ok: false; message: string }> {
  if (eventId === undefined || eventId === null || eventId === "") return { ok: true, eventId: eventId === undefined ? undefined : null };
  if (typeof eventId !== "string") return { ok: false, message: "eventId must be a string" };
  if (!groupId) return { ok: false, message: "Only group expenses can be added to an event" };
  const row = await db
    .prepare(`SELECT group_id FROM split_events WHERE id = ? AND org_id = ?`)
    .bind(eventId, orgUuid)
    .first<{ group_id: string }>();
  if (!row) return { ok: false, message: "Event not found" };
  if (row.group_id !== groupId) return { ok: false, message: "Event belongs to a different group" };
  return { ok: true, eventId };
}

function readEventFields(
  body: UpdateSplitEventRequest,
  partial: boolean,
): { ok: true; fields: Partial<Record<"name" | "emoji" | "start_date" | "end_date" | "notes", string | null>> } | { ok: false; field: string; message: string } {
  const fields: Partial<Record<"name" | "emoji" | "start_date" | "end_date" | "notes", string | null>> = {};
  if (body.name !== undefined || !partial) {
    if (typeof body.name !== "string" || !body.name.trim()) return { ok: false, field: "name", message: "Name is required" };
    fields.name = body.name.trim().slice(0, 80);
  }
  if (body.emoji !== undefined) {
    if (typeof body.emoji !== "string" || !body.emoji.trim()) return { ok: false, field: "emoji", message: "Emoji must be text" };
    fields.emoji = body.emoji.trim().slice(0, 16);
  }
  if (body.startDate !== undefined) {
    if (typeof body.startDate !== "string" || !ISO_DATE_RE.test(body.startDate)) return { ok: false, field: "startDate", message: "Use YYYY-MM-DD" };
    fields.start_date = body.startDate;
  }
  if (body.endDate !== undefined) {
    if (body.endDate !== null && (typeof body.endDate !== "string" || !ISO_DATE_RE.test(body.endDate))) return { ok: false, field: "endDate", message: "Use YYYY-MM-DD" };
    fields.end_date = body.endDate;
  }
  if (body.notes !== undefined) {
    fields.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 500) : null;
  }
  return { ok: true, fields };
}

async function listEvents(db: D1Database, orgUuid: string, groupId: string, requestId: string): Promise<Response> {
  const res = await db
    .prepare(`${EVENT_SELECT} WHERE ev.org_id = ? AND ev.group_id = ? ORDER BY ev.start_date DESC, ev.created_at DESC`)
    .bind(orgUuid, groupId)
    .all<EventRow>();
  return successResponse({ events: (res.results ?? []).map(mapEvent) }, requestId);
}

async function createEvent(
  request: Request,
  db: D1Database,
  orgUuid: string,
  groupId: string,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: CreateSplitEventRequest;
  try {
    body = (await request.json()) as CreateSplitEventRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const group = await db
    .prepare(`SELECT id FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(groupId, orgUuid)
    .first<{ id: string }>();
  if (!group) return errorResponse("not_found", "Group not found", 404, requestId);
  const read = readEventFields(body ?? ({} as CreateSplitEventRequest), false);
  if (!read.ok) return validationError(requestId, { [read.field]: [read.message] });
  const f = read.fields;
  const startDate = (f.start_date as string | undefined) ?? todayIsoDate();
  const endDate = f.end_date ?? null;
  if (endDate && endDate < startDate) return validationError(requestId, { endDate: ["End date is before the start date"] });
  const id = prefixedId("evt");
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO split_events (id, org_id, group_id, name, emoji, start_date, end_date, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, orgUuid, groupId, f.name!, f.emoji ?? "🎉", startDate, endDate, f.notes ?? null, actor.subjectId, now, now)
    .run();
  const row = await db.prepare(`${EVENT_SELECT} WHERE ev.id = ? AND ev.org_id = ?`).bind(id, orgUuid).first<EventRow>();
  return successResponse({ event: mapEvent(row!) }, requestId, 201);
}

async function updateEvent(
  request: Request,
  db: D1Database,
  orgUuid: string,
  eventId: string,
  requestId: string,
): Promise<Response> {
  const existing = await db
    .prepare(`SELECT * FROM split_events WHERE id = ? AND org_id = ?`)
    .bind(eventId, orgUuid)
    .first<EventRow>();
  if (!existing) return errorResponse("not_found", "Event not found", 404, requestId);
  let body: UpdateSplitEventRequest;
  try {
    body = (await request.json()) as UpdateSplitEventRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const read = readEventFields(body ?? {}, true);
  if (!read.ok) return validationError(requestId, { [read.field]: [read.message] });
  const next = {
    name: (read.fields.name as string | undefined) ?? existing.name,
    emoji: (read.fields.emoji as string | undefined) ?? existing.emoji,
    start_date: (read.fields.start_date as string | undefined) ?? existing.start_date,
    end_date: read.fields.end_date !== undefined ? read.fields.end_date : existing.end_date,
    notes: read.fields.notes !== undefined ? read.fields.notes : existing.notes,
  };
  if (next.end_date && next.end_date < next.start_date) {
    return validationError(requestId, { endDate: ["End date is before the start date"] });
  }
  await db
    .prepare(
      `UPDATE split_events SET name = ?, emoji = ?, start_date = ?, end_date = ?, notes = ?, updated_at = ?
       WHERE id = ? AND org_id = ?`,
    )
    .bind(next.name, next.emoji, next.start_date, next.end_date, next.notes, new Date().toISOString(), eventId, orgUuid)
    .run();
  const row = await db.prepare(`${EVENT_SELECT} WHERE ev.id = ? AND ev.org_id = ?`).bind(eventId, orgUuid).first<EventRow>();
  return successResponse({ event: mapEvent(row!) }, requestId);
}

async function deleteEvent(db: D1Database, orgUuid: string, eventId: string, requestId: string): Promise<Response> {
  const existing = await db
    .prepare(`SELECT id FROM split_events WHERE id = ? AND org_id = ?`)
    .bind(eventId, orgUuid)
    .first<{ id: string }>();
  if (!existing) return errorResponse("not_found", "Event not found", 404, requestId);
  await db.batch([
    db.prepare(`UPDATE split_expenses SET event_id = NULL WHERE org_id = ? AND event_id = ?`).bind(orgUuid, eventId),
    db.prepare(`DELETE FROM split_events WHERE id = ? AND org_id = ?`).bind(eventId, orgUuid),
  ]);
  return successResponse({ deleted: true }, requestId);
}
