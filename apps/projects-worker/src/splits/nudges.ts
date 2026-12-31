import { computeNetBalancesByCurrency, simplifyDebts, type LedgerEntryForBalance, type SettlementForBalance } from "./math.js";
import { createNotifications, formatMoney, type NewNotification } from "./notifications.js";

// The weekly settle-up nudge (AU-3), run by the cron in scheduled.ts.
//
// A person gets one `reminder` notification when all of these are true:
//   - they owe overall today: a net debt of 100 minor units or more in at least
//     one currency, counted the way Home counts it (their own org plus the
//     groups they joined elsewhere; finalized expenses only, so no open splits);
//   - they already owed that much 14 days ago, on the expenses and payments
//     that existed then;
//   - they have recorded no payment in the last 14 days;
//   - they were not nudged in the last 7 days, and Reminders is on.
//
// One notice per person however many people they owe. Nothing here moves money.
//
// Cost. One query picks the people to look at: everyone with a negative net in
// some group or org (a cheap superset of the people who owe overall), minus
// those nudged this week, checked today, paid recently or with Reminders off.
// The people checked longest ago come first, BATCH a run. Their balances are
// then worked out CHUNK people at a time by math.ts, the same functions Home
// uses, from one round trip per chunk.

const DAY_MS = 24 * 60 * 60 * 1000;
/** People looked at per run: the next day's run takes the rest. */
const BATCH = 500;
/** People per round trip. Two bound values each, and D1 allows 100 in a statement. */
const CHUNK = 25;
/** Days without a payment, and how long the debt must have stood. */
export const NUDGE_QUIET_DAYS = 14;
/** Days between two nudges to one person. */
export const NUDGE_EVERY_DAYS = 7;
/** A net debt smaller than this (₹1, $1) is not worth a notice. */
export const NUDGE_MIN_CENTS = 100;

export interface NudgeResult {
  /** People whose balance was worked out this run. */
  checked: number;
  /** Notices written. */
  nudged: number;
  /** True when the run was full: more people wait for the next day. */
  more: boolean;
}

/** A person and the org their Home shows. */
export interface NudgePerson {
  userId: string;
  orgUuid: string;
}

/** What one person owes overall, as Home shows it. */
export interface OverallDebt {
  /** Net debts of NUDGE_MIN_CENTS or more, one per currency, as positive amounts. */
  owes: Array<{ currency: string; amountCents: number }>;
  /** The people those debts are paid to once debts are simplified. */
  toUserIds: string[];
  /** Whether they also owed that much in some currency at `since`. */
  owedSince: boolean;
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

const LIVE = `e.deleted_at IS NULL AND COALESCE(e.status, 'finalized') = 'finalized'`;

/**
 * The org whose Home a person sees: their membership, else the org their
 * Personal space lives in. `d.user_id` is the person.
 */
const PERSONAL_ORG = `(SELECT g.org_id FROM split_groups g WHERE g.id = 'grp_personal_' || d.user_id)`;
const HOME_ORG = (withMembership: boolean) =>
  withMembership
    ? `COALESCE((SELECT m.org_id FROM membership_organization_members m
         WHERE m.subject_id = d.user_id AND m.status = 'active' ORDER BY m.created_at, m.org_id LIMIT 1), ${PERSONAL_ORG})`
    : PERSONAL_ORG;

/**
 * Who to look at. `slices` nets each person per org, group and currency: a
 * person who owes overall is negative in at least one, so nobody who should be
 * nudged is left out. It decides nothing else; the amounts come from math.ts.
 */
const CANDIDATES = (withMembership: boolean) => `
  WITH slices AS (
    SELECT p.user_id AS user_id, e.org_id AS org_id, e.group_id AS group_id, e.currency AS currency, p.paid_cents AS cents
      FROM split_expense_payers p JOIN split_expenses e ON e.id = p.expense_id WHERE ${LIVE}
    UNION ALL
    SELECT s.user_id, e.org_id, e.group_id, e.currency, -s.owed_cents
      FROM split_expense_shares s JOIN split_expenses e ON e.id = s.expense_id WHERE ${LIVE}
    UNION ALL
    SELECT from_user_id, org_id, group_id, currency, amount_cents FROM split_settlements WHERE deleted_at IS NULL
    UNION ALL
    SELECT to_user_id, org_id, group_id, currency, -amount_cents FROM split_settlements WHERE deleted_at IS NULL
  ),
  debtors AS (
    SELECT DISTINCT user_id FROM (SELECT user_id FROM slices GROUP BY user_id, org_id, group_id, currency HAVING SUM(cents) < 0)
  )
  SELECT user_id, org_id FROM (
    SELECT d.user_id AS user_id, ${HOME_ORG(withMembership)} AS org_id, n.last_checked_at AS checked
    FROM debtors d
    LEFT JOIN split_nudges n ON n.user_id = d.user_id
    LEFT JOIN split_notification_preferences pr ON pr.user_id = d.user_id
    WHERE substr(d.user_id, 1, 4) <> 'frn_'
      AND (n.last_nudged_at IS NULL OR substr(n.last_nudged_at, 1, 10) <= ?1)
      AND (n.last_checked_at IS NULL OR n.last_checked_at < ?2)
      AND COALESCE(pr.disabled_types, '') NOT LIKE '%"reminder"%'
      AND NOT EXISTS (
        SELECT 1 FROM split_settlements st
        WHERE st.from_user_id = d.user_id AND st.deleted_at IS NULL AND st.settled_at > ?3
      )
  )
  WHERE org_id IS NOT NULL
  ORDER BY COALESCE(checked, ''), user_id
  LIMIT ?4`;

/**
 * What Home counts for each person in `c`: everything in their org, plus the
 * groups they joined elsewhere that are not archived (see getOrgBalances). Two
 * indexed halves instead of Home's OR, which no index on settlements serves.
 */
const SHARED = `shared AS (
    SELECT c.user_id AS user_id, sg.id AS group_id
      FROM c JOIN split_group_members sm ON sm.user_id = c.user_id JOIN split_groups sg ON sg.id = sm.group_id
     WHERE sg.org_id != c.org_id AND sg.archived_at IS NULL)`;

/** UG-2: the splits without a group each person in `c` is in that someone else added. */
const UNGROUPED = `ungrouped AS (
    SELECT c.user_id AS user_id, c.org_id AS org_id, s.expense_id AS expense_id FROM c JOIN split_expense_shares s ON s.user_id = c.user_id
    UNION
    SELECT c.user_id, c.org_id, p.expense_id FROM c JOIN split_expense_payers p ON p.user_id = c.user_id)`;

/** The same for payments, by the rule in ungrouped.ts. */
const OTHERS_PAYMENT = `st.group_id IS NULL AND st.org_id != c.org_id AND st.deleted_at IS NULL AND st.created_by IN (st.from_user_id, st.to_user_id)`;

interface LedgerRow {
  for_user: string;
  expense_id: string;
  currency: string;
  created_at: string;
  kind: "paid" | "owed";
  user_id: string;
  cents: number;
}

interface SettlementRow {
  for_user: string;
  currency: string;
  from_user_id: string;
  to_user_id: string;
  amount_cents: number;
  settled_at: string;
}

function owedBy(userId: string, expenses: LedgerEntryForBalance[], settlements: SettlementForBalance[]) {
  const net = computeNetBalancesByCurrency(expenses, settlements);
  const owes: Array<{ currency: string; amountCents: number }> = [];
  for (const [currency, users] of net) {
    const mine = users.get(userId) ?? 0;
    if (mine <= -NUDGE_MIN_CENTS) owes.push({ currency, amountCents: -mine });
  }
  owes.sort((a, b) => b.amountCents - a.amountCents || a.currency.localeCompare(b.currency));
  return { net, owes };
}

/**
 * Each person's overall debt, from one round trip for all of them (at most
 * CHUNK people). The sums are math.ts's: the same net balances and simplified
 * transfers the balances endpoint returns for Home.
 */
export async function overallDebts(db: D1Database, people: NudgePerson[], since: Date): Promise<Map<string, OverallDebt>> {
  const out = new Map<string, OverallDebt>();
  if (people.length === 0) return out;
  const cte = `WITH c(user_id, org_id) AS (VALUES ${people.map(() => "(?, ?)").join(", ")}), ${SHARED}, ${UNGROUPED}`;
  const binds = people.flatMap((p) => [p.userId, p.orgUuid]);
  const [ledgerRes, settlementRes] = (await db.batch([
    db
      .prepare(
        `${cte},
         mine AS (
           SELECT c.user_id AS for_user, e.id AS id, e.currency AS currency, e.created_at AS created_at
             FROM c JOIN split_expenses e ON e.org_id = c.org_id WHERE ${LIVE}
           UNION ALL
           SELECT sh.user_id, e.id, e.currency, e.created_at
             FROM shared sh JOIN split_expenses e ON e.group_id = sh.group_id WHERE ${LIVE}
           UNION ALL
           SELECT u.user_id, e.id, e.currency, e.created_at
             FROM ungrouped u JOIN split_expenses e ON e.id = u.expense_id
            WHERE e.group_id IS NULL AND e.org_id != u.org_id AND ${LIVE}
         )
         SELECT m.for_user AS for_user, m.id AS expense_id, m.currency AS currency, m.created_at AS created_at,
                'paid' AS kind, p.user_id AS user_id, p.paid_cents AS cents
           FROM mine m JOIN split_expense_payers p ON p.expense_id = m.id
         UNION ALL
         SELECT m.for_user, m.id, m.currency, m.created_at, 'owed', s.user_id, s.owed_cents
           FROM mine m JOIN split_expense_shares s ON s.expense_id = m.id`,
      )
      .bind(...binds),
    db
      .prepare(
        `${cte}
         SELECT c.user_id AS for_user, st.currency AS currency, st.from_user_id AS from_user_id, st.to_user_id AS to_user_id,
                st.amount_cents AS amount_cents, st.settled_at AS settled_at
           FROM c JOIN split_settlements st ON st.org_id = c.org_id WHERE st.deleted_at IS NULL
         UNION ALL
         SELECT sh.user_id, st.currency, st.from_user_id, st.to_user_id, st.amount_cents, st.settled_at
           FROM shared sh JOIN split_settlements st ON st.group_id = sh.group_id WHERE st.deleted_at IS NULL
         UNION ALL
         SELECT c.user_id, st.currency, st.from_user_id, st.to_user_id, st.amount_cents, st.settled_at
           FROM c JOIN split_settlements st ON st.from_user_id = c.user_id WHERE ${OTHERS_PAYMENT}
         UNION ALL
         SELECT c.user_id, st.currency, st.from_user_id, st.to_user_id, st.amount_cents, st.settled_at
           FROM c JOIN split_settlements st ON st.to_user_id = c.user_id WHERE ${OTHERS_PAYMENT}`,
      )
      .bind(...binds),
  ])) as unknown as [{ results?: LedgerRow[] }, { results?: SettlementRow[] }];

  type Entry = LedgerEntryForBalance & { createdAt: string };
  const expensesOf = new Map<string, Map<string, Entry>>();
  for (const r of ledgerRes.results ?? []) {
    let mine = expensesOf.get(r.for_user);
    if (!mine) expensesOf.set(r.for_user, (mine = new Map()));
    let e = mine.get(r.expense_id);
    if (!e) mine.set(r.expense_id, (e = { currency: r.currency, createdAt: r.created_at, payers: [], shares: [] }));
    if (r.kind === "paid") e.payers.push({ userId: r.user_id, paidCents: r.cents });
    else e.shares.push({ userId: r.user_id, owedCents: r.cents });
  }
  type Paid = SettlementForBalance & { settledAt: string };
  const settlementsOf = new Map<string, Paid[]>();
  for (const r of settlementRes.results ?? []) {
    const list = settlementsOf.get(r.for_user) ?? [];
    list.push({ currency: r.currency, fromUserId: r.from_user_id, toUserId: r.to_user_id, amountCents: r.amount_cents, settledAt: r.settled_at });
    settlementsOf.set(r.for_user, list);
  }

  const cutoff = since.toISOString();
  for (const { userId } of people) {
    const expenses = [...(expensesOf.get(userId)?.values() ?? [])];
    const settlements = settlementsOf.get(userId) ?? [];
    const now = owedBy(userId, expenses, settlements);
    const owing = new Set(now.owes.map((o) => o.currency));
    const toUserIds = [
      ...new Set(
        simplifyDebts(now.net)
          .filter((t) => t.fromUserId === userId && owing.has(t.currency))
          .map((t) => t.toUserId),
      ),
    ];
    const then =
      now.owes.length === 0
        ? null
        : owedBy(
            userId,
            expenses.filter((e) => e.createdAt <= cutoff),
            settlements.filter((s) => s.settledAt <= cutoff),
          );
    out.set(userId, { owes: now.owes, toUserIds, owedSince: !!then && then.owes.length > 0 });
  }
  return out;
}

/** "₹2,450", "$12.50", "80 CHF": formatMoney without ".00", with thousands separators. */
function amountWord(cents: number, currency: string): string {
  return formatMoney(cents, currency)
    .replace(/\.00(?= |$)/, "")
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function allOf(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

const NOBODY = "Deleted user";

/** `usr_<32 hex>` as the UUID identity_users stores. */
function accountUuid(userId: string): string | null {
  const m = /^usr_([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})$/i.exec(userId);
  return m ? `${m[1]}-${m[2]}-${m[3]}-${m[4]}-${m[5]}`.toLowerCase() : null;
}

/** Names for the people owed: the account's own name, else the name they have in a group or friend list. */
async function namesOf(db: D1Database, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(userIds)].slice(0, 45);
  if (ids.length === 0) return out;
  const listed = await db
    .prepare(
      `SELECT user_id, display_name FROM split_group_members WHERE user_id IN (${marks(ids.length)})
       UNION ALL SELECT user_id, display_name FROM split_friends WHERE user_id IN (${marks(ids.length)})`,
    )
    .bind(...ids, ...ids)
    .all<{ user_id: string; display_name: string }>();
  for (const r of listed.results ?? []) {
    const name = r.display_name?.trim();
    if (name && name !== NOBODY && !out.has(r.user_id)) out.set(r.user_id, name);
  }
  const byUuid = new Map<string, string>();
  for (const id of ids) {
    const uuid = accountUuid(id);
    if (uuid) byUuid.set(uuid, id);
  }
  if (byUuid.size > 0) {
    try {
      const accounts = await db
        .prepare(`SELECT id, display_name FROM identity_users WHERE id IN (${marks(byUuid.size)})`)
        .bind(...byUuid.keys())
        .all<{ id: string; display_name: string | null }>();
      for (const r of accounts.results ?? []) {
        const id = byUuid.get(r.id.toLowerCase());
        const name = r.display_name?.trim();
        if (id && name) out.set(id, name);
      }
    } catch {
      // No identity table here (tests): the names from groups and friend lists stand.
    }
  }
  return out;
}

function notice(person: NudgePerson, debt: OverallDebt, names: Map<string, string>): NewNotification {
  const money = allOf(debt.owes.map((o) => amountWord(o.amountCents, o.currency)));
  const only = debt.toUserIds.length === 1 ? names.get(debt.toUserIds[0]!) : undefined;
  const count = debt.toUserIds.length;
  const whom = only ?? (count === 1 ? "1 person" : `${count} people`);
  const one = debt.owes.length === 1 ? debt.owes[0]! : null;
  return {
    recipientUserId: person.userId,
    orgUuid: person.orgUuid,
    type: "reminder",
    title: `You owe ${whom} ${money}`,
    body: "Settle up when you can.",
    actorUserId: "spliteco",
    actorName: "SplitEco",
    amountCents: one?.amountCents ?? null,
    currency: one?.currency ?? null,
  };
}

async function candidates(db: D1Database, now: Date): Promise<NudgePerson[]> {
  const binds = [
    new Date(now.getTime() - NUDGE_EVERY_DAYS * DAY_MS).toISOString().slice(0, 10),
    `${now.toISOString().slice(0, 10)}T00:00:00.000Z`,
    new Date(now.getTime() - NUDGE_QUIET_DAYS * DAY_MS).toISOString(),
    BATCH,
  ];
  type Found = { user_id: string; org_id: string };
  let rows: { results?: Found[] };
  try {
    rows = await db.prepare(CANDIDATES(true)).bind(...binds).all<Found>();
  } catch (err) {
    // No membership table in this database (tests): Home is where the Personal
    // space is. A missing split_nudges fails again here, and the step is logged as failed.
    if (!/membership_organization_members/.test(err instanceof Error ? err.message : String(err))) throw err;
    rows = await db.prepare(CANDIDATES(false)).bind(...binds).all<Found>();
  }
  return (rows.results ?? []).map((r) => ({ userId: r.user_id, orgUuid: r.org_id }));
}

export async function sendNudges(db: D1Database, now: Date): Promise<NudgeResult> {
  const people = await candidates(db, now);
  const since = new Date(now.getTime() - NUDGE_QUIET_DAYS * DAY_MS);
  const at = now.toISOString();
  let nudged = 0;
  for (const part of chunks(people, CHUNK)) {
    const debts = await overallDebts(db, part, since);
    const due = part.filter((p) => {
      const d = debts.get(p.userId);
      return !!d && d.owes.length > 0 && d.owedSince;
    });
    const dueIds = new Set(due.map((p) => p.userId));

    // Mark before telling: if the notice then fails, the person waits a week.
    // The other order could nudge them again every day.
    await db
      .prepare(
        `INSERT INTO split_nudges (user_id, last_nudged_at, last_checked_at) VALUES ${part.map(() => "(?, ?, ?)").join(", ")}
         ON CONFLICT(user_id) DO UPDATE SET
           last_checked_at = excluded.last_checked_at,
           last_nudged_at = COALESCE(excluded.last_nudged_at, split_nudges.last_nudged_at)`,
      )
      .bind(...part.flatMap((p) => [p.userId, dueIds.has(p.userId) ? at : null, at]))
      .run();
    if (due.length === 0) continue;

    try {
      const alone = due.flatMap((p) => {
        const to = debts.get(p.userId)!.toUserIds;
        return to.length === 1 ? to : [];
      });
      const names = await namesOf(db, alone);
      nudged += await createNotifications(
        db,
        due[0]!.orgUuid,
        due.map((p) => notice(p, debts.get(p.userId)!, names)),
      );
    } catch (err) {
      console.warn("nudges.run: notify failed", err);
    }
  }
  return { checked: people.length, nudged, more: people.length === BATCH };
}
