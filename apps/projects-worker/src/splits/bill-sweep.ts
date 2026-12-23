import { SPLIT_BILL_EXPIRY_DAYS, SPLIT_BILL_EXPIRY_WARNING_DAYS, type SplitScanResult } from "@saas/contracts/splits";
import { createNotifications, type NewNotification } from "./notifications.js";

// The daily bills job (RS-5), run by the cron in scheduled.ts.
//
// 1. Expire: an unsplit bill is deleted once it has been unsplit for
//    SPLIT_BILL_EXPIRY_DAYS and its owner was warned at least
//    SPLIT_BILL_EXPIRY_WARNING_DAYS ago. Never without that warning, so a bill
//    that is already old when this first runs still gets its full notice.
// 2. Warn: tell the owner, once, when a bill comes within the warning window.
// 3. Sweep: delete photos in the bucket that no bill row points at. saveBill
//    writes the photo before the row, so a failed insert can leave one.
//
// A person who turned expiry off in Account → Bills is skipped by 1 and 2.
// Bills linked to an expense are never touched.

const DAY_MS = 24 * 60 * 60 * 1000;
/** Bills handled per run, per step: the next day's run takes the rest. */
const BATCH = 500;
/** D1 allows 100 bound values in a statement. */
const IN_CHUNK = 90;
/** R2 list pages (1000 objects each) read per run. */
const MAX_LIST_PAGES = 20;
/** A photo younger than this may belong to a save that is still writing its row. */
const ORPHAN_MIN_AGE_MS = DAY_MS;

export interface BillSweepResult {
  expired: number;
  warned: number;
  /** Photos looked at in the bucket, and those deleted for having no bill. */
  listed: number;
  orphans: number;
  /** True when the bucket held more than one run reads; the rest wait for a later change. */
  truncated: boolean;
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/** The day a bill goes, e.g. "30 Dec", in UTC. */
function dayWord(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function merchantOf(scan: string): string | null {
  try {
    return (JSON.parse(scan) as SplitScanResult).receipt?.merchant ?? null;
  } catch {
    return null;
  }
}

const EXPIRING = `b.status = 'pending' AND COALESCE(s.expire_pending, 1) = 1`;
const FROM = `FROM split_bills b LEFT JOIN split_bill_settings s ON s.user_id = b.owner_user_id`;

async function expire(db: D1Database, bucket: R2Bucket | undefined, now: Date): Promise<number> {
  const rows = await db
    .prepare(
      `SELECT b.id, b.image_key ${FROM}
       WHERE ${EXPIRING} AND COALESCE(b.pending_since, b.created_at) <= ?
         AND b.expiry_warned_at IS NOT NULL AND b.expiry_warned_at <= ?
       LIMIT ?`,
    )
    .bind(
      new Date(now.getTime() - SPLIT_BILL_EXPIRY_DAYS * DAY_MS).toISOString(),
      new Date(now.getTime() - SPLIT_BILL_EXPIRY_WARNING_DAYS * DAY_MS).toISOString(),
      BATCH,
    )
    .all<{ id: string; image_key: string | null }>();
  const list = rows.results ?? [];
  let expired = 0;
  for (const part of chunks(list, IN_CHUNK)) {
    // Still unsplit: someone may have split it since the select.
    const gone = await db
      .prepare(`DELETE FROM split_bills WHERE status = 'pending' AND id IN (${marks(part.length)}) RETURNING id, image_key`)
      .bind(...part.map((r) => r.id))
      .all<{ id: string; image_key: string | null }>();
    const deleted = gone.results ?? [];
    expired += deleted.length;
    const keys = deleted.map((r) => r.image_key).filter((k): k is string => !!k);
    if (bucket && keys.length > 0) await bucket.delete(keys);
  }
  return expired;
}

async function warn(db: D1Database, now: Date): Promise<number> {
  const rows = await db
    .prepare(
      `SELECT b.id, b.owner_user_id, b.org_id, b.scan, COALESCE(b.pending_since, b.created_at) AS since ${FROM}
       WHERE ${EXPIRING} AND b.expiry_warned_at IS NULL AND COALESCE(b.pending_since, b.created_at) <= ?
       ORDER BY since LIMIT ?`,
    )
    .bind(new Date(now.getTime() - (SPLIT_BILL_EXPIRY_DAYS - SPLIT_BILL_EXPIRY_WARNING_DAYS) * DAY_MS).toISOString(), BATCH)
    .all<{ id: string; owner_user_id: string; org_id: string; scan: string; since: string }>();
  const list = rows.results ?? [];
  if (list.length === 0) return 0;

  // One notice per person, however many bills: the soonest date, and the name when there is just one.
  const byOwner = new Map<string, typeof list>();
  for (const r of list) byOwner.set(r.owner_user_id, [...(byOwner.get(r.owner_user_id) ?? []), r]);
  const floor = now.getTime() + SPLIT_BILL_EXPIRY_WARNING_DAYS * DAY_MS;
  const byOrg = new Map<string, NewNotification[]>();
  for (const [owner, bills] of byOwner) {
    const first = bills[0]!;
    const goes = new Date(Math.max(floor, new Date(first.since).getTime() + SPLIT_BILL_EXPIRY_DAYS * DAY_MS));
    const merchant = bills.length === 1 ? merchantOf(first.scan) : null;
    const body =
      bills.length === 1
        ? `Your unsplit bill${merchant ? ` from ${merchant}` : ""} will be deleted on ${dayWord(goes)}. Split it, or turn this off in Account → Bills.`
        : `${bills.length} unsplit bills will be deleted from ${dayWord(goes)}. Split them, or turn this off in Account → Bills.`;
    byOrg.set(first.org_id, [
      ...(byOrg.get(first.org_id) ?? []),
      {
        recipientUserId: owner,
        type: "bill_expiring",
        title: bills.length === 1 ? "An unsplit bill expires soon" : "Unsplit bills expire soon",
        body,
        actorUserId: "spliteco",
        actorName: "SplitEco",
      },
    ]);
  }
  for (const [orgUuid, items] of byOrg) {
    // The inbox is a courtesy: a failed notice must not stop the bills being marked,
    // or the same people would be written to every day.
    await createNotifications(db, orgUuid, items).catch((err) => console.warn("bills.sweep: notify failed", err));
  }
  const at = now.toISOString();
  for (const part of chunks(list, IN_CHUNK)) {
    await db
      .prepare(`UPDATE split_bills SET expiry_warned_at = ? WHERE expiry_warned_at IS NULL AND id IN (${marks(part.length)})`)
      .bind(at, ...part.map((r) => r.id))
      .run();
  }
  return list.length;
}

async function sweepOrphans(db: D1Database, bucket: R2Bucket, now: Date): Promise<Pick<BillSweepResult, "listed" | "orphans" | "truncated">> {
  let listed = 0;
  let orphans = 0;
  let cursor: string | undefined;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const res = await bucket.list({ prefix: "bills/", limit: 1000, ...(cursor ? { cursor } : {}) });
    listed += res.objects.length;
    const old = res.objects.filter((o) => now.getTime() - o.uploaded.getTime() >= ORPHAN_MIN_AGE_MS).map((o) => o.key);
    const kept = new Set<string>();
    for (const part of chunks(old, IN_CHUNK)) {
      const rows = await db
        .prepare(`SELECT image_key FROM split_bills WHERE image_key IN (${marks(part.length)})`)
        .bind(...part)
        .all<{ image_key: string }>();
      for (const r of rows.results ?? []) kept.add(r.image_key);
    }
    const lost = old.filter((k) => !kept.has(k));
    if (lost.length > 0) await bucket.delete(lost);
    orphans += lost.length;
    if (!res.truncated) return { listed, orphans, truncated: false };
    cursor = res.cursor;
  }
  return { listed, orphans, truncated: true };
}

export async function sweepBills(db: D1Database, bucket: R2Bucket | undefined, now: Date): Promise<BillSweepResult> {
  const expired = await expire(db, bucket, now);
  const warned = await warn(db, now);
  const swept = bucket ? await sweepOrphans(db, bucket, now) : { listed: 0, orphans: 0, truncated: false };
  return { expired, warned, ...swept };
}
