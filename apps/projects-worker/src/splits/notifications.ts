/**
 * SplitEco in-app notifications.
 *
 * A notification belongs to one recipient user (a real account id), never an
 * org: a person's groups can live in other people's orgs, so the inbox lists
 * across every org. Placeholder people (ids starting `frn_`) and the actor
 * never get one. Each recipient's preferences are respected. Rows older than
 * 90 days are pruned opportunistically on write.
 */
import type { ActorContext } from "../router.js";
import {
  SPLIT_NOTIFICATION_TYPES,
  type SendSplitReminderRequest,
  type SplitNotification,
  type SplitNotificationPreferences,
  type SplitNotificationType,
} from "@saas/contracts/splits";
import { errorResponse, successResponse, validationError } from "../http.js";
import { parseVapidKey, sendPush, vapidPublicKey, type PushSubscriptionRow } from "./web-push.js";
import { parseFcmAccount, sendFcm, type FcmAccount, type NativeTokenRow } from "./fcm.js";
import { inSplitSql } from "./ungrouped.js";

// ── Push (Web Push to every device a recipient turned notifications on in) ──
let pushKey: ReturnType<typeof parseVapidKey> = null;
let pushSubject = "mailto:support@spliteco.app";
let fcmAccount: FcmAccount | null = null;
/**
 * Called per request with the worker's env. No VAPID key means no browser
 * push; no FCM service account means no phone-app push (MB-5). Either way
 * the inbox still fills.
 */
export function configurePush(
  vapidPrivateKey: string | undefined,
  subject: string | undefined,
  fcmServiceAccount?: string | undefined,
): void {
  pushKey = parseVapidKey(vapidPrivateKey);
  if (subject) pushSubject = subject;
  fcmAccount = parseFcmAccount(fcmServiceAccount);
}

/** Where a tap on a notification opens: the group, and the expense when there is one. A monthly summary (AU-4) opens Insights. */
export function notificationUrl(n: {
  type?: string;
  groupId?: string | null;
  expenseId?: string | null;
  settlementId?: string | null;
  actorUserId?: string | null;
}): string {
  if (n.type === "monthly_summary") return "/orgs?insights=1";
  // PQ-1: someone says they've paid, and nothing is recorded yet. The answer is on their page.
  if (n.type === "payment_recorded" && !n.settlementId && !n.groupId && n.actorUserId) {
    return `/orgs?${new URLSearchParams({ friend: n.actorUserId }).toString()}`;
  }
  // UG-3: a split without a group opens by itself; one that was deleted has no page.
  if (!n.groupId) return n.expenseId && n.type !== "expense_deleted" ? `/orgs?${new URLSearchParams({ expense: n.expenseId }).toString()}` : "/orgs";
  const q = new URLSearchParams({ group: n.groupId });
  if (n.expenseId) q.set("expense", n.expenseId);
  return `/orgs?${q.toString()}`;
}

async function pushTo(db: D1Database, items: NewNotification[]): Promise<void> {
  if (items.length === 0) return;
  await Promise.all([pushToPhones(db, items), pushToBrowsers(db, items)]);
}

/** MB-5: the same notifications, through FCM, to every phone app the recipient signed in on. */
async function pushToPhones(db: D1Database, items: NewNotification[]): Promise<void> {
  if (!fcmAccount) return;
  const users = [...new Set(items.map((n) => n.recipientUserId))];
  const rows = (
    await db
      .prepare(`SELECT id, user_id, token, platform FROM split_native_push_tokens WHERE user_id IN (${users.map(() => "?").join(",")})`)
      .bind(...users)
      .all<NativeTokenRow & { user_id: string }>()
  ).results ?? [];
  if (rows.length === 0) return;
  const gone = (
    await Promise.all(
      items.map((n) =>
        sendFcm(
          fcmAccount!,
          rows.filter((r) => r.user_id === n.recipientUserId),
          { title: n.title, body: n.body, url: notificationUrl(n), tag: n.expenseId ?? n.settlementId ?? n.groupId ?? n.type },
        ),
      ),
    )
  ).flat();
  if (gone.length) {
    await db.prepare(`DELETE FROM split_native_push_tokens WHERE id IN (${gone.map(() => "?").join(",")})`).bind(...gone).run();
  }
}

async function pushToBrowsers(db: D1Database, items: NewNotification[]): Promise<void> {
  if (!pushKey) return;
  const users = [...new Set(items.map((n) => n.recipientUserId))];
  const res = await db
    .prepare(
      `SELECT id, user_id, endpoint, p256dh, auth FROM split_push_subscriptions WHERE user_id IN (${users.map(() => "?").join(",")})`,
    )
    .bind(...users)
    .all<PushSubscriptionRow & { user_id: string }>();
  const subs = res.results ?? [];
  if (subs.length === 0) return;
  const gone = (
    await Promise.all(
      items.map((n) =>
        sendPush(
          pushKey!,
          pushSubject,
          subs.filter((s) => s.user_id === n.recipientUserId),
          {
            title: n.title,
            body: n.body,
            url: notificationUrl(n),
            tag: n.expenseId ?? n.settlementId ?? n.groupId ?? n.type,
          },
        ),
      ),
    )
  ).flat();
  if (gone.length) {
    await db.prepare(`DELETE FROM split_push_subscriptions WHERE id IN (${gone.map(() => "?").join(",")})`).bind(...gone).run();
  }
}

const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const REMINDER_WINDOW_MS = 60 * 60 * 1000;
const MAX_LIMIT = 100;

let seq = 0;
/** Time-ordered ids, so `id DESC` breaks ties between rows made in the same millisecond. */
function newId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  seq = (seq + 1) % 1296;
  return `ntf_${Date.now().toString(36).padStart(9, "0")}${seq.toString(36).padStart(2, "0")}${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function isRealUserId(userId: string | null | undefined): userId is string {
  return typeof userId === "string" && userId.length > 0 && !userId.startsWith("frn_");
}

export const CURRENCY_SYMBOLS: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥", AUD: "A$", CAD: "C$", SGD: "S$" };

export function formatMoney(cents: number, currency: string): string {
  const sym = CURRENCY_SYMBOLS[currency.toUpperCase()];
  const abs = (Math.abs(cents) / 100).toFixed(2);
  return sym ? `${sym}${abs}` : `${abs} ${currency.toUpperCase()}`;
}

function q(text: string): string {
  return `“${text}”`;
}

// ── Storage ────────────────────────────────────────────────────────────────

interface NotificationRow {
  id: string;
  type: SplitNotificationType;
  title: string;
  body: string;
  group_id: string | null;
  group_name: string | null;
  expense_id: string | null;
  settlement_id: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  amount_cents: number | null;
  currency: string | null;
  created_at: string;
  read_at: string | null;
}

function mapRow(r: NotificationRow): SplitNotification {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    groupId: r.group_id,
    groupName: r.group_name,
    expenseId: r.expense_id,
    settlementId: r.settlement_id,
    actorUserId: r.actor_user_id,
    actorName: r.actor_name,
    amountCents: r.amount_cents,
    currency: r.currency,
    createdAt: r.created_at,
    readAt: r.read_at,
  };
}

export interface NewNotification {
  recipientUserId: string;
  type: SplitNotificationType;
  title: string;
  body: string;
  groupId?: string | null;
  groupName?: string | null;
  expenseId?: string | null;
  settlementId?: string | null;
  actorUserId: string;
  actorName: string;
  amountCents?: number | null;
  currency?: string | null;
  /** The org this notice is stored under, when one call writes to people in several (the daily job). */
  orgUuid?: string;
}

function defaults(): SplitNotificationPreferences {
  const p = {} as SplitNotificationPreferences;
  for (const t of SPLIT_NOTIFICATION_TYPES) p[t] = true;
  return p;
}

async function loadDisabled(db: D1Database, userIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  if (userIds.length === 0) return out;
  const res = await db
    .prepare(
      `SELECT user_id, disabled_types FROM split_notification_preferences WHERE user_id IN (${userIds.map(() => "?").join(",")})`,
    )
    .bind(...userIds)
    .all<{ user_id: string; disabled_types: string }>();
  for (const r of res.results ?? []) {
    try {
      const list = JSON.parse(r.disabled_types) as unknown;
      out.set(r.user_id, new Set(Array.isArray(list) ? list.filter((x) => typeof x === "string") : []));
    } catch {
      out.set(r.user_id, new Set());
    }
  }
  return out;
}

export async function preferencesFor(db: D1Database, userId: string): Promise<SplitNotificationPreferences> {
  const disabled = (await loadDisabled(db, [userId])).get(userId) ?? new Set();
  const p = defaults();
  for (const t of SPLIT_NOTIFICATION_TYPES) p[t] = !disabled.has(t);
  return p;
}

/**
 * Store notifications: drops the actor, placeholders, duplicates and anyone
 * who turned the type off. Returns how many were written.
 */
export async function createNotifications(db: D1Database, orgUuid: string, items: NewNotification[]): Promise<number> {
  const seen = new Set<string>();
  const candidates = items.filter((n) => {
    if (!isRealUserId(n.recipientUserId) || n.recipientUserId === n.actorUserId) return false;
    const key = `${n.recipientUserId}|${n.type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (candidates.length === 0) return 0;
  const disabled = await loadDisabled(db, [...new Set(candidates.map((n) => n.recipientUserId))]);
  const keep = candidates.filter((n) => !disabled.get(n.recipientUserId)?.has(n.type));
  if (keep.length === 0) return 0;

  const now = new Date();
  const createdAt = now.toISOString();
  const statements = keep.map((n) =>
    db
      .prepare(
        `INSERT INTO split_notifications (id, recipient_user_id, org_id, type, title, body, group_id, group_name,
           expense_id, settlement_id, actor_user_id, actor_name, amount_cents, currency, created_at, read_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .bind(
        newId(),
        n.recipientUserId,
        n.orgUuid ?? orgUuid,
        n.type,
        n.title.slice(0, 200),
        n.body.slice(0, 400),
        n.groupId ?? null,
        n.groupName ?? null,
        n.expenseId ?? null,
        n.settlementId ?? null,
        n.actorUserId,
        n.actorName,
        n.amountCents ?? null,
        n.currency ?? null,
        createdAt,
      ),
  );
  statements.push(
    db
      .prepare(`DELETE FROM split_notifications WHERE created_at < ?`)
      .bind(new Date(now.getTime() - RETENTION_MS).toISOString()),
  );
  await db.batch(statements);
  try {
    await pushTo(db, keep);
  } catch (err) {
    console.warn("splits: push step failed", err);
  }
  return keep.length;
}

// ── Context helpers (names) ─────────────────────────────────────────────────

export async function groupName(db: D1Database, orgUuid: string, groupId: string | null): Promise<string | null> {
  if (!groupId) return null;
  const row = await db
    .prepare(`SELECT name FROM split_groups WHERE id = ? AND org_id = ?`)
    .bind(groupId, orgUuid)
    .first<{ name: string }>();
  return row?.name ?? null;
}

/** The name the actor goes by in this org's groups, else the fallback. */
export async function actorName(
  db: D1Database,
  orgUuid: string,
  actorUserId: string,
  groupId: string | null,
  fallback: string,
): Promise<string> {
  const row = await db
    .prepare(
      `SELECT display_name FROM split_group_members WHERE org_id = ? AND user_id = ?
       ORDER BY CASE WHEN group_id = ? THEN 0 ELSE 1 END, joined_at DESC LIMIT 1`,
    )
    .bind(orgUuid, actorUserId, groupId ?? "")
    .first<{ display_name: string }>();
  return row?.display_name || fallback;
}

// ── Emitters ────────────────────────────────────────────────────────────────

interface ExpenseLike {
  id: string;
  groupId: string | null;
  description: string;
  currency: string;
  amountCents: number;
  status?: "open" | "finalized";
  payers: Array<{ userId: string; paidCents: number }>;
  shares: Array<{ userId: string; owedCents: number }>;
}

function involved(e: ExpenseLike): string[] {
  return [...new Set([...e.payers.map((p) => p.userId), ...e.shares.map((s) => s.userId)])];
}

/** "You owe ₹250.00" / "You get back ₹250.00" / "Not involved" for one person. */
function positionLine(e: ExpenseLike, userId: string): string {
  const paid = e.payers.filter((p) => p.userId === userId).reduce((a, p) => a + p.paidCents, 0);
  const owed = e.shares.filter((s) => s.userId === userId).reduce((a, s) => a + s.owedCents, 0);
  const net = paid - owed;
  if (net < 0) return `You owe ${formatMoney(-net, e.currency)}`;
  if (net > 0) return `You get back ${formatMoney(net, e.currency)}`;
  return `${formatMoney(e.amountCents, e.currency)} total`;
}

function withGroup(line: string, group: string | null): string {
  return group ? `${line} · ${group}` : line;
}

export async function notifyExpense(
  db: D1Database,
  orgUuid: string,
  kind: "expense_added" | "expense_updated" | "expense_deleted",
  expense: ExpenseLike,
  actor: ActorContext,
  fallbackName: string,
): Promise<void> {
  const [gName, aName] = await Promise.all([
    groupName(db, orgUuid, expense.groupId),
    actorName(db, orgUuid, actor.subjectId, expense.groupId, fallbackName),
  ]);
  const isOpen = expense.status === "open";
  let recipients = involved(expense);
  // Only fall back to all group members when no participants were selected on the Open split yet.
  if (isOpen && kind === "expense_added" && expense.groupId && expense.shares.length === 0) {
    const members = await db
      .prepare(`SELECT user_id FROM split_group_members WHERE group_id = ?`)
      .bind(expense.groupId)
      .all<{ user_id: string }>();
    recipients = [...new Set([...recipients, ...(members.results ?? []).map((m) => m.user_id)])];
  }
  const verb = kind === "expense_added" ? "added" : kind === "expense_updated" ? "updated" : "deleted";
  await createNotifications(
    db,
    orgUuid,
    recipients.map((userId) => ({
      recipientUserId: userId,
      type: kind,
      title:
        isOpen && kind === "expense_added"
          ? `${aName} started an Open split ${q(expense.description)}`
          : `${aName} ${verb} ${q(expense.description)}`,
      body: withGroup(
        kind === "expense_deleted"
          ? `${formatMoney(expense.amountCents, expense.currency)} total`
          : isOpen
            ? kind === "expense_added"
              ? `Tap to claim your share · ${formatMoney(expense.amountCents, expense.currency)}`
              : `Open split updated · ${formatMoney(expense.amountCents, expense.currency)}`
            : positionLine(expense, userId),
        gName,
      ),
      groupId: expense.groupId,
      groupName: gName,
      expenseId: expense.id,
      actorUserId: actor.subjectId,
      actorName: aName,
      amountCents: expense.amountCents,
      currency: expense.currency,
    })),
  );
}

/** Nudge unclaimed group members on an unfinished Open split. Returns how many notifications were sent. */
export async function notifyOpenSplitNudge(
  db: D1Database,
  orgUuid: string,
  expense: ExpenseLike,
  actor: ActorContext,
  fallbackName: string,
): Promise<number> {
  if (!expense.groupId) return 0;
  const [gName, aName, membersRes] = await Promise.all([
    groupName(db, orgUuid, expense.groupId),
    actorName(db, orgUuid, actor.subjectId, expense.groupId, fallbackName),
    db
      .prepare(`SELECT user_id FROM split_group_members WHERE group_id = ?`)
      .bind(expense.groupId)
      .all<{ user_id: string }>(),
  ]);
  const claimed = new Set(expense.shares.filter((s) => s.owedCents > 0).map((s) => s.userId));
  // Scope nudges to selected participants on the split; fall back to all group members only if no shares exist yet.
  const selectedIds = expense.shares.map((s) => s.userId);
  const pool =
    selectedIds.length > 0
      ? [...new Set(selectedIds)]
      : (membersRes.results ?? []).map((m) => m.user_id);
  const unclaimed = pool.filter((uid) => !claimed.has(uid) && uid !== actor.subjectId);
  const targets = unclaimed.length > 0 ? unclaimed : pool.filter((uid) => uid !== actor.subjectId);
  return createNotifications(
    db,
    orgUuid,
    targets.map((userId) => ({
      recipientUserId: userId,
      type: "expense_updated",
      title: `${aName} nudged you on ${q(expense.description)}`,
      body: withGroup(
        `Open split · tap to claim your share (${formatMoney(expense.amountCents, expense.currency)})`,
        gName,
      ),
      groupId: expense.groupId,
      groupName: gName,
      expenseId: expense.id,
      actorUserId: actor.subjectId,
      actorName: aName,
      amountCents: expense.amountCents,
      currency: expense.currency,
    })),
  );
}

export async function notifyExpenseComment(
  db: D1Database,
  orgUuid: string,
  expenseId: string,
  commentBody: string,
  actor: ActorContext,
  authorName: string,
): Promise<void> {
  const exp = await db
    .prepare(`SELECT id, group_id, description, currency, amount_cents, created_by FROM split_expenses WHERE id = ? AND org_id = ?`)
    .bind(expenseId, orgUuid)
    .first<{ id: string; group_id: string | null; description: string; currency: string; amount_cents: number; created_by: string }>();
  if (!exp) return;
  const people = await db
    .prepare(
      `SELECT user_id FROM split_expense_payers WHERE expense_id = ? AND org_id = ?
       UNION SELECT user_id FROM split_expense_shares WHERE expense_id = ? AND org_id = ?
       UNION SELECT author_user_id AS user_id FROM split_comments WHERE expense_id = ? AND org_id = ?`,
    )
    .bind(expenseId, orgUuid, expenseId, orgUuid, expenseId, orgUuid)
    .all<{ user_id: string }>();
  const recipients = new Set([exp.created_by, ...(people.results ?? []).map((r) => r.user_id)]);
  const gName = await groupName(db, orgUuid, exp.group_id);
  authorName = await actorName(db, orgUuid, actor.subjectId, exp.group_id, authorName);
  await createNotifications(
    db,
    orgUuid,
    [...recipients].map((userId) => ({
      recipientUserId: userId,
      type: "comment_added" as const,
      title: `${authorName} commented on ${q(exp.description)}`,
      body: withGroup(commentBody.slice(0, 140), gName),
      groupId: exp.group_id,
      groupName: gName,
      expenseId: exp.id,
      actorUserId: actor.subjectId,
      actorName: authorName,
      amountCents: exp.amount_cents,
      currency: exp.currency,
    })),
  );
}

interface SettlementLike {
  id: string;
  groupId: string | null;
  fromUserId: string;
  toUserId: string;
  currency: string;
  amountCents: number;
}

export async function notifyPayment(
  db: D1Database,
  orgUuid: string,
  s: SettlementLike,
  actor: ActorContext,
  fallbackName: string,
): Promise<void> {
  const [gName, aName] = await Promise.all([
    groupName(db, orgUuid, s.groupId),
    actorName(db, orgUuid, actor.subjectId, s.groupId, fallbackName),
  ]);
  const money = formatMoney(s.amountCents, s.currency);
  const items: NewNotification[] = [s.fromUserId, s.toUserId].map((userId) => {
    let title: string;
    if (userId === s.toUserId) {
      title = s.fromUserId === actor.subjectId ? `${aName} paid you ${money}` : `${aName} recorded a ${money} payment to you`;
    } else {
      title = s.toUserId === actor.subjectId ? `${aName} recorded your ${money} payment` : `${aName} recorded a ${money} payment from you`;
    }
    return {
      recipientUserId: userId,
      type: "payment_recorded",
      title,
      body: withGroup("Payment recorded", gName),
      groupId: s.groupId,
      groupName: gName,
      settlementId: s.id,
      actorUserId: actor.subjectId,
      actorName: aName,
      amountCents: s.amountCents,
      currency: s.currency,
    };
  });
  await createNotifications(db, orgUuid, items);
}

export async function notifySettlementComment(
  db: D1Database,
  orgUuid: string,
  settlementId: string,
  commentBody: string,
  actor: ActorContext,
  authorName: string,
): Promise<void> {
  const s = await db
    .prepare(
      `SELECT id, group_id, from_user_id, to_user_id, currency, amount_cents, created_by FROM split_settlements WHERE id = ? AND org_id = ?`,
    )
    .bind(settlementId, orgUuid)
    .first<{ id: string; group_id: string | null; from_user_id: string; to_user_id: string; currency: string; amount_cents: number; created_by: string }>();
  if (!s) return;
  const authors = await db
    .prepare(`SELECT DISTINCT author_user_id FROM split_settlement_comments WHERE settlement_id = ? AND org_id = ?`)
    .bind(settlementId, orgUuid)
    .all<{ author_user_id: string }>();
  const recipients = new Set([s.from_user_id, s.to_user_id, s.created_by, ...(authors.results ?? []).map((r) => r.author_user_id)]);
  const gName = await groupName(db, orgUuid, s.group_id);
  authorName = await actorName(db, orgUuid, actor.subjectId, s.group_id, authorName);
  const money = formatMoney(s.amount_cents, s.currency);
  await createNotifications(
    db,
    orgUuid,
    [...recipients].map((userId) => ({
      recipientUserId: userId,
      type: "comment_added" as const,
      title: `${authorName} commented on a ${money} payment`,
      body: withGroup(commentBody.slice(0, 140), gName),
      groupId: s.group_id,
      groupName: gName,
      settlementId: s.id,
      actorUserId: actor.subjectId,
      actorName: authorName,
      amountCents: s.amount_cents,
      currency: s.currency,
    })),
  );
}

export async function notifyMemberAdded(
  db: D1Database,
  orgUuid: string,
  groupId: string,
  addedUserIds: string[],
  actor: ActorContext,
  fallbackName: string,
): Promise<void> {
  const real = addedUserIds.filter((u) => isRealUserId(u) && u !== actor.subjectId);
  if (real.length === 0) return;
  const [gName, aName] = await Promise.all([
    groupName(db, orgUuid, groupId),
    actorName(db, orgUuid, actor.subjectId, groupId, fallbackName),
  ]);
  await createNotifications(
    db,
    orgUuid,
    real.map((userId) => ({
      recipientUserId: userId,
      type: "member_added" as const,
      title: `${aName} added you to ${q(gName ?? "a group")}`,
      body: "You can now add and split expenses here",
      groupId,
      groupName: gName,
      actorUserId: actor.subjectId,
      actorName: aName,
    })),
  );
}

// ── Routes ──────────────────────────────────────────────────────────────────

function encodeCursor(createdAt: string, id: string): string {
  return btoa(`${createdAt}|${id}`).replace(/=+$/, "");
}

function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const raw = atob(cursor);
    const i = raw.indexOf("|");
    if (i <= 0) return null;
    return { createdAt: raw.slice(0, i), id: raw.slice(i + 1) };
  } catch {
    return null;
  }
}

async function unreadCount(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM split_notifications WHERE recipient_user_id = ? AND read_at IS NULL AND created_at >= ?`)
    .bind(userId, new Date(Date.now() - RETENTION_MS).toISOString())
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export async function listNotifications(url: URL, db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  const rawLimit = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(rawLimit) ? Math.min(MAX_LIMIT, Math.max(1, Math.floor(rawLimit))) : 50;
  const cursorParam = url.searchParams.get("cursor");
  const cursor = cursorParam ? decodeCursor(cursorParam) : null;
  if (cursorParam && !cursor) return validationError(requestId, { cursor: ["Invalid cursor"] });

  const since = new Date(Date.now() - RETENTION_MS).toISOString();
  const res = cursor
    ? await db
        .prepare(
          `SELECT * FROM split_notifications WHERE recipient_user_id = ? AND created_at >= ?
             AND (created_at < ? OR (created_at = ? AND id < ?))
           ORDER BY created_at DESC, id DESC LIMIT ?`,
        )
        .bind(actor.subjectId, since, cursor.createdAt, cursor.createdAt, cursor.id, limit + 1)
        .all<NotificationRow>()
    : await db
        .prepare(
          `SELECT * FROM split_notifications WHERE recipient_user_id = ? AND created_at >= ?
           ORDER BY created_at DESC, id DESC LIMIT ?`,
        )
        .bind(actor.subjectId, since, limit + 1)
        .all<NotificationRow>();
  const rows = res.results ?? [];
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor = rows.length > limit && last ? encodeCursor(last.created_at, last.id) : null;
  return successResponse(
    { notifications: page.map(mapRow), unreadCount: await unreadCount(db, actor.subjectId), nextCursor },
    requestId,
  );
}

export async function markNotificationsRead(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: { ids?: unknown; all?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const now = new Date().toISOString();
  if (body?.all === true) {
    await db
      .prepare(`UPDATE split_notifications SET read_at = ? WHERE recipient_user_id = ? AND read_at IS NULL`)
      .bind(now, actor.subjectId)
      .run();
  } else if (Array.isArray(body?.ids)) {
    const ids = body.ids.filter((x): x is string => typeof x === "string").slice(0, 500);
    if (ids.length > 0) {
      await db
        .prepare(
          `UPDATE split_notifications SET read_at = ? WHERE recipient_user_id = ? AND read_at IS NULL
             AND id IN (${ids.map(() => "?").join(",")})`,
        )
        .bind(now, actor.subjectId, ...ids)
        .run();
    }
  } else {
    return validationError(requestId, { ids: ["Pass ids or all: true"] });
  }
  return successResponse({ unreadCount: await unreadCount(db, actor.subjectId) }, requestId);
}

/**
 * Clear notifications from your inbox: some by id (a swipe), every one you've
 * already read, or all of them. Only ever your own.
 */
export async function clearNotifications(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: { ids?: unknown; read?: unknown; all?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  if (body?.all === true) {
    await db.prepare(`DELETE FROM split_notifications WHERE recipient_user_id = ?`).bind(actor.subjectId).run();
  } else if (body?.read === true) {
    await db
      .prepare(`DELETE FROM split_notifications WHERE recipient_user_id = ? AND read_at IS NOT NULL`)
      .bind(actor.subjectId)
      .run();
  } else if (Array.isArray(body?.ids)) {
    const ids = body.ids.filter((x): x is string => typeof x === "string").slice(0, 500);
    if (ids.length > 0) {
      await db
        .prepare(`DELETE FROM split_notifications WHERE recipient_user_id = ? AND id IN (${ids.map(() => "?").join(",")})`)
        .bind(actor.subjectId, ...ids)
        .run();
    }
  } else {
    return validationError(requestId, { ids: ["Pass ids, read: true or all: true"] });
  }
  return successResponse({ unreadCount: await unreadCount(db, actor.subjectId) }, requestId);
}

export async function getNotificationPreferences(db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  return successResponse({ preferences: await preferencesFor(db, actor.subjectId) }, requestId);
}

export async function setNotificationPreferences(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: { preferences?: Record<string, unknown> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const patch = body?.preferences;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return validationError(requestId, { preferences: ["preferences must be an object"] });
  }
  const valid = new Set<string>(SPLIT_NOTIFICATION_TYPES);
  for (const [k, v] of Object.entries(patch)) {
    if (!valid.has(k)) return validationError(requestId, { preferences: [`Unknown notification type: ${k}`] });
    if (typeof v !== "boolean") return validationError(requestId, { preferences: [`${k} must be true or false`] });
  }
  const current = await preferencesFor(db, actor.subjectId);
  const next = { ...current, ...(patch as Partial<SplitNotificationPreferences>) };
  const disabled = SPLIT_NOTIFICATION_TYPES.filter((t) => !next[t]);
  await db
    .prepare(
      `INSERT INTO split_notification_preferences (user_id, disabled_types, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET disabled_types = excluded.disabled_types, updated_at = excluded.updated_at`,
    )
    .bind(actor.subjectId, JSON.stringify(disabled), new Date().toISOString())
    .run();
  return successResponse({ preferences: next }, requestId);
}

/** Do the caller and this person share any group (in any org), or are they friends in this org? */
async function sharesWith(db: D1Database, orgUuid: string, me: string, other: string): Promise<boolean> {
  const group = await db
    .prepare(
      `SELECT 1 AS ok FROM split_group_members a JOIN split_group_members b ON a.group_id = b.group_id
       WHERE a.user_id = ? AND b.user_id = ? LIMIT 1`,
    )
    .bind(me, other)
    .first<{ ok: number }>();
  if (group) return true;
  const friend = await db
    .prepare(`SELECT 1 AS ok FROM split_friends WHERE org_id = ? AND user_id = ? LIMIT 1`)
    .bind(orgUuid, other)
    .first<{ ok: number }>();
  if (friend) return true;
  // UG-2: or you are both in a split without a group.
  const split = await db
    .prepare(
      `SELECT 1 AS ok FROM split_expenses e
       WHERE e.group_id IS NULL AND e.deleted_at IS NULL AND e.id IN (${inSplitSql("?")}) AND e.id IN (${inSplitSql("?")}) LIMIT 1`,
    )
    .bind(me, me, other, other)
    .first<{ ok: number }>();
  return !!split;
}

export async function sendReminder(
  request: Request,
  db: D1Database,
  orgUuid: string,
  actor: ActorContext,
  fallbackName: string,
  requestId: string,
): Promise<Response> {
  let body: SendSplitReminderRequest;
  try {
    body = (await request.json()) as SendSplitReminderRequest;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const toUserId = typeof body?.toUserId === "string" ? body.toUserId.trim() : "";
  if (!toUserId) return validationError(requestId, { toUserId: ["toUserId is required"] });
  if (toUserId === actor.subjectId) return validationError(requestId, { toUserId: ["You can't remind yourself"] });
  if (!Number.isInteger(body.amountCents) || body.amountCents <= 0) {
    return validationError(requestId, { amountCents: ["amountCents must be a positive integer"] });
  }
  const currency = typeof body.currency === "string" && /^[A-Za-z]{3}$/.test(body.currency.trim()) ? body.currency.trim().toUpperCase() : null;
  if (!currency) return validationError(requestId, { currency: ["currency must be a 3-letter code"] });
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 280) : "";
  const groupId = typeof body.groupId === "string" && body.groupId ? body.groupId : null;

  if (!isRealUserId(toUserId)) return successResponse({ sent: false, reason: "placeholder" }, requestId);
  if (!(await sharesWith(db, orgUuid, actor.subjectId, toUserId))) {
    return errorResponse("forbidden", "You don't share a group or friendship with this person", 403, requestId);
  }
  const prefs = await preferencesFor(db, toUserId);
  if (!prefs.reminder) return successResponse({ sent: false, reason: "disabled" }, requestId);

  const recent = await db
    .prepare(
      `SELECT 1 AS ok FROM split_notifications WHERE type = 'reminder' AND recipient_user_id = ? AND actor_user_id = ? AND created_at >= ? LIMIT 1`,
    )
    .bind(toUserId, actor.subjectId, new Date(Date.now() - REMINDER_WINDOW_MS).toISOString())
    .first<{ ok: number }>();
  if (recent) {
    return errorResponse("rate_limited", "You already sent this person a reminder in the last hour", 429, requestId);
  }

  const [gName, aName] = await Promise.all([
    groupName(db, orgUuid, groupId),
    actorName(db, orgUuid, actor.subjectId, groupId, fallbackName),
  ]);
  const money = formatMoney(body.amountCents, currency);
  await createNotifications(db, orgUuid, [
    {
      recipientUserId: toUserId,
      type: "reminder",
      title: `${aName} reminded you to pay ${money}`,
      body: withGroup(note || "Settle up when you can", gName),
      groupId: gName ? groupId : null,
      groupName: gName,
      actorUserId: actor.subjectId,
      actorName: aName,
      amountCents: body.amountCents,
      currency,
    },
  ]);
  return successResponse({ sent: true }, requestId);
}

// ── Push subscriptions (the caller's own devices) ──────────────────────────

/** The VAPID public key browsers subscribe with; null when push isn't set up. */
export function getPushKey(requestId: string): Response {
  return successResponse({ publicKey: pushKey ? vapidPublicKey(pushKey) : null }, requestId);
}

function newSubId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `psh_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function savePushSubscription(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let body: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  const p256dh = typeof body?.keys?.p256dh === "string" ? body.keys.p256dh : "";
  const auth = typeof body?.keys?.auth === "string" ? body.keys.auth : "";
  if (!/^https:\/\/[^\s]{8,}$/.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) {
    return validationError(requestId, { endpoint: ["A browser push subscription is required"] });
  }
  // An endpoint is one browser: it moves to whoever signed in there last.
  await db
    .prepare(
      `INSERT INTO split_push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
         user_agent = excluded.user_agent`,
    )
    .bind(newSubId(), actor.subjectId, endpoint, p256dh, auth, (request.headers.get("user-agent") ?? "").slice(0, 200), new Date().toISOString())
    .run();
  return successResponse({ subscribed: true }, requestId, 201);
}

export async function deletePushSubscription(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let endpoint = "";
  try {
    endpoint = String(((await request.json()) as { endpoint?: unknown }).endpoint ?? "");
  } catch {
    /* no body: nothing to remove */
  }
  if (endpoint) {
    await db.prepare(`DELETE FROM split_push_subscriptions WHERE endpoint = ? AND user_id = ?`).bind(endpoint, actor.subjectId).run();
  }
  return successResponse({ subscribed: false }, requestId);
}

// ── Phone-app push tokens (MB-5) ───────────────────────────────────────────

function newTokenId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `npt_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Register this phone app's FCM token for the caller; a token moves to whoever signed in there last. */
export async function saveNativePushToken(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  if (!isRealUserId(actor.subjectId) || !actor.subjectId.startsWith("usr_")) {
    return errorResponse("forbidden", "Only a person can do this", 403, requestId);
  }
  let body: { token?: unknown; platform?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return validationError(requestId, { body: ["Invalid JSON"] });
  }
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  const platform = body?.platform === "ios" || body?.platform === "android" ? body.platform : "";
  if (!/^[\w:.\-]{20,4096}$/.test(token)) return validationError(requestId, { token: ["An FCM registration token is required"] });
  if (!platform) return validationError(requestId, { platform: ["platform must be ios or android"] });
  await db
    .prepare(
      `INSERT INTO split_native_push_tokens (id, user_id, token, platform, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform`,
    )
    .bind(newTokenId(), actor.subjectId, token, platform, new Date().toISOString())
    .run();
  return successResponse({ registered: true, push: fcmAccount !== null }, requestId, 201);
}

/** Remove this phone app's token (sign-out). Only the caller's own token goes. */
export async function deleteNativePushToken(
  request: Request,
  db: D1Database,
  actor: ActorContext,
  requestId: string,
): Promise<Response> {
  let token = "";
  try {
    token = String(((await request.json()) as { token?: unknown }).token ?? "");
  } catch {
    /* no body: nothing to remove */
  }
  if (token) {
    await db.prepare(`DELETE FROM split_native_push_tokens WHERE token = ? AND user_id = ?`).bind(token, actor.subjectId).run();
  }
  return successResponse({ registered: false }, requestId);
}

/** Send yourself a test notification on every device you turned push on in. */
export async function sendTestPush(db: D1Database, actor: ActorContext, requestId: string): Promise<Response> {
  if (!pushKey) return errorResponse("push_unavailable", "Push notifications aren't set up on this server yet", 503, requestId);
  const subs = (
    await db
      .prepare(`SELECT id, endpoint, p256dh, auth FROM split_push_subscriptions WHERE user_id = ?`)
      .bind(actor.subjectId)
      .all<PushSubscriptionRow>()
  ).results ?? [];
  if (subs.length === 0) return errorResponse("not_found", "Turn on notifications on this device first", 404, requestId);
  const gone = await sendPush(pushKey, pushSubject, subs, {
    title: "SplitEco notifications are on",
    body: "You'll hear here when someone adds an expense or pays you.",
    url: "/orgs",
    tag: "test",
  });
  if (gone.length) {
    await db.prepare(`DELETE FROM split_push_subscriptions WHERE id IN (${gone.map(() => "?").join(",")})`).bind(...gone).run();
  }
  return successResponse({ sent: subs.length - gone.length }, requestId);
}
