/**
 * Insights totals worked out on the server (epic insights, CH-6).
 *
 * `GET /splits/insights` adds up the caller's share over every expense they
 * can see, one currency at a time. The web app's `lib/insights.ts` is the
 * reference for what each figure means; a test feeds the same expenses to
 * both and compares (tests/projects-worker/src/splits-insights.test.ts).
 *
 * One page load is two round trips to D1: the caller's shared groups, then
 * one batch of six statements. Every statement reads `split_expenses` by
 * `idx_split_expenses_org_date` (org, expense day) for the caller's own org
 * and by `idx_split_expenses_group` (org, group, expense day) for each shared
 * group, and finds the caller's share by `idx_split_expense_shares_expense`.
 */
import type {
  SplitExpenseCategory,
  SplitInsights,
  SplitInsightsRange,
  SplitInsightsResponse,
} from "@saas/contracts/splits";
import { errorResponse, successResponse } from "../http.js";

const RANGES: readonly SplitInsightsRange[] = ["1M", "3M", "6M", "1Y", "All"];
const CATEGORIES: readonly SplitExpenseCategory[] = ["food", "transport", "lodging", "utilities", "entertainment", "groceries", "general"];
/** Clocks run from UTC-12:00 to UTC+14:00. */
const MAX_TZ_MINUTES = 14 * 60;
const TOP_TITLES = 5;
/** Ids per `IN (...)` lookup; D1 caps a query at 100 bound parameters. */
const MAX_IN_PARAMS = 90;

type Row = Record<string, unknown>;

// ── Days, in the caller's time zone ────────────────────────────────────────
// A "local" date here is a Date whose UTC fields hold the caller's wall clock.

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const localDate = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** The caller's wall clock right now, `tz` minutes ahead of UTC. */
export function localNow(tz: number, nowMs = Date.now()): Date {
  return new Date(nowMs + tz * 60_000);
}

/** `rangeWindow` from lib/insights.ts: 1M is the last 30 days, 3M/6M/1Y are calendar months ending with this one. */
export function rangeWindow(range: SplitInsightsRange, now: Date): { start: string | null; end: string | null } {
  if (range === "All") return { start: null, end: null };
  const end = ymd(now);
  const [y, m, d] = [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
  if (range === "1M") return { start: ymd(localDate(y, m, d - 29)), end };
  const months = range === "3M" ? 3 : range === "6M" ? 6 : 12;
  return { start: ymd(localDate(y, m - months + 1, 1)), end };
}

const nextDay = (day: string) => ymd(localDate(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + 1));

/** A title as lib/insights.ts groups it: trimmed, inner spacing collapsed; the key ignores case too. */
export function titleKey(description: string): { title: string; key: string } {
  const title = description.trim().replace(/\s+/g, " ");
  return { title, key: title.toLowerCase() };
}

// ── Which expenses ─────────────────────────────────────────────────────────

/** `:name` placeholders, turned into `?` binds in the order they appear. */
function named(db: D1Database, sql: string, params: Record<string, unknown>): D1PreparedStatement {
  const binds: unknown[] = [];
  const text = sql.replace(/:([a-z][A-Za-z]*)/g, (_m, name: string) => {
    if (!(name in params)) throw new Error(`insights: no value for :${name}`);
    binds.push(params[name]);
    return "?";
  });
  return db.prepare(text).bind(...binds);
}

/** The caller's Personal group; ids are fixed (router.ts `personalGroupId`). */
const personalGroupId = (userId: string) => `grp_personal_${userId.replace(/[^A-Za-z0-9_-]/g, "_")}`;

/** Personal: in your Personal group, or in no group with nobody else on it. Needs `:personalGroup` and `:me`. */
const IS_PERSONAL = `(COALESCE(e.group_id = :personalGroup, 0) OR (e.group_id IS NULL AND NOT EXISTS (
  SELECT 1 FROM split_expense_shares o WHERE o.expense_id = e.id AND o.user_id != :me)))`;

export interface Scope {
  /** `:org`, `:me`, `:shared` and `:personalGroup`, for every statement. */
  params: Record<string, unknown>;
  hasShared: boolean;
}

/**
 * What the expense list shows: everything in the caller's own org, plus the
 * groups they joined in other orgs (the same rule as router.ts
 * `sharedGroupIds`, with each group's org so its index can be used).
 */
export async function insightsScope(db: D1Database, homeOrg: string, me: string): Promise<Scope> {
  const res = await db
    .prepare(
      `SELECT g.id AS g, g.org_id AS o FROM split_group_members m JOIN split_groups g ON g.id = m.group_id
       WHERE m.user_id = ? AND g.org_id != ? AND g.archived_at IS NULL LIMIT 90`,
    )
    .bind(me, homeOrg)
    .all<{ g: string; o: string }>();
  const shared = res.results ?? [];
  return {
    params: { org: homeOrg, me, shared: JSON.stringify(shared), personalGroup: personalGroupId(me) },
    hasShared: shared.length > 0,
  };
}

/**
 * `SELECT cols` over the expenses in scope that are not deleted, as one arm
 * for the caller's org and one for their shared groups. `where` is repeated
 * in both, so a day range narrows each index scan. With `mine`, only
 * expenses the caller has a share above zero in (`s.owed_cents`).
 */
function expensesInScope(scope: Scope, cols: string, opts: { mine: boolean; where?: string[] }): string {
  const share = opts.mine ? ` JOIN split_expense_shares s ON s.expense_id = e.id AND s.user_id = :me AND s.owed_cents > 0` : "";
  const where = ["e.deleted_at IS NULL", ...(opts.where ?? [])].join(" AND ");
  const own = `SELECT ${cols} FROM split_expenses e${share} WHERE e.org_id = :org AND ${where}`;
  if (!scope.hasShared) return own;
  return `${own}
    UNION ALL
    SELECT ${cols} FROM json_each(:shared) j
      JOIN split_expenses e ON e.org_id = json_extract(j.value, '$.o') AND e.group_id = json_extract(j.value, '$.g')${share}
    WHERE ${where}`;
}

/** A day range on `expense_date`, which may carry a time after the day. */
function dayRange(from: string | null, to: string | null, params: Record<string, unknown>): string[] {
  const where: string[] = [];
  if (from) {
    where.push("e.expense_date >= :from");
    params.from = from;
  }
  if (to) {
    where.push("e.expense_date < :toNext");
    params.toNext = nextDay(to);
  }
  return where;
}

const num = (v: unknown) => Number(v) || 0;
const isDay = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

// ── GET /splits/insights ───────────────────────────────────────────────────

export async function getInsights(url: URL, db: D1Database, homeOrg: string, me: string, requestId: string): Promise<Response> {
  const q = url.searchParams;
  const range = q.get("range") as SplitInsightsRange | null;
  const currency = (q.get("currency") ?? "").trim().toUpperCase();
  const tz = Number(q.get("tz") ?? 0);
  const fields: Record<string, string[]> = {};
  if (!range || !RANGES.includes(range)) fields.range = ["Use 1M, 3M, 6M, 1Y or All"];
  if (!/^[A-Z]{3}$/.test(currency)) fields.currency = ["Use a three-letter currency code"];
  if (!Number.isInteger(tz) || Math.abs(tz) > MAX_TZ_MINUTES) fields.tz = ["Use whole minutes ahead of UTC, from -840 to 840"];
  if (!range || Object.keys(fields).length > 0) {
    return errorResponse("validation_failed", "Check the range, currency and time zone", 400, requestId, { fields });
  }
  const personal = q.get("personal") !== "0";

  const now = localNow(tz);
  const today = ymd(now);
  const window = rangeWindow(range, now);
  const month = today.slice(0, 7);
  const previousMonth = ymd(localDate(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).slice(0, 7);

  const scope = await insightsScope(db, homeOrg, me);
  const params: Record<string, unknown> = {
    ...scope.params,
    currency,
    today,
    month,
    previousMonth,
    // SQLite shifts a UTC timestamp to the caller's clock with this.
    shift: `${tz < 0 ? "-" : "+"}${Math.abs(tz)} minutes`,
  };
  // Every figure but the currency list is in one currency, with or without Personal.
  const base = ["e.currency = :currency", ...(personal ? [] : [`NOT ${IS_PERSONAL}`])];
  const inRange = [...base, ...dayRange(window.start, window.end, params)];
  const mine = (cols: string, where?: string[]) => expensesInScope(scope, cols, { mine: true, ...(where ? { where } : {}) });

  const results = (await db.batch([
    // 0. The currencies you have a share in.
    named(db, `SELECT currency, COUNT(*) AS n FROM (${mine("e.currency AS currency")}) GROUP BY currency`, params),
    // 1. Whether there is anything Personal, to offer the switch. Personal lives in your own org.
    named(
      db,
      `SELECT EXISTS (SELECT 1 FROM split_expenses e WHERE e.org_id = :org AND e.deleted_at IS NULL AND ${IS_PERSONAL}) AS yes`,
      params,
    ),
    // 2. This month so far and last month, whatever the range; and how many shares there are at all.
    named(
      db,
      `SELECT COUNT(*) AS n,
         SUM(CASE WHEN substr(day, 1, 7) = :month AND day <= :today THEN cents ELSE 0 END) AS so_far,
         SUM(CASE WHEN substr(day, 1, 7) = :previousMonth AND NOT (substr(day, 1, 7) = :month AND day <= :today) THEN cents ELSE 0 END) AS last_month
       FROM (${mine("substr(e.expense_date, 1, 10) AS day, s.owed_cents AS cents", base)})`,
      params,
    ),
    // 3. The range by day and category: the total, the donut and the day grid.
    named(
      db,
      `SELECT day, category, SUM(cents) AS cents, COUNT(*) AS n
       FROM (${mine("substr(e.expense_date, 1, 10) AS day, e.category AS category, s.owed_cents AS cents", inRange)})
       GROUP BY day, category`,
      params,
    ),
    // 4. Weekday by hour of when it was added, on the caller's clock, for expenses added the day they happened.
    named(
      db,
      `SELECT CAST(strftime('%w', created_at, :shift) AS INTEGER) AS dow, CAST(strftime('%H', created_at, :shift) AS INTEGER) AS hour,
         SUM(cents) AS cents, COUNT(*) AS n
       FROM (${mine("substr(e.expense_date, 1, 10) AS day, e.created_at AS created_at, s.owed_cents AS cents", inRange)})
       WHERE date(created_at, :shift) = day
       GROUP BY dow, hour`,
      params,
    ),
    // 5. The range by title as written. Case and spacing are folded below: SQLite's lower() is ASCII only.
    named(
      db,
      `SELECT description, SUM(cents) AS cents, COUNT(*) AS n, MAX(day || ' ' || created_at) AS newest
       FROM (${mine("e.description AS description, substr(e.expense_date, 1, 10) AS day, e.created_at AS created_at, s.owed_cents AS cents", inRange)})
       GROUP BY description`,
      params,
    ),
  ])) as Array<{ results?: Row[] }>;
  const rows = (i: number) => results[i]?.results ?? [];

  const currencies = rows(0)
    .map((r) => ({ currency: String(r.currency), n: num(r.n) }))
    .sort((a, b) => b.n - a.n || a.currency.localeCompare(b.currency))
    .map((r) => r.currency);

  const paceRow = rows(2)[0] ?? {};
  const soFarCents = num(paceRow.so_far);
  const daysInMonth = localDate(now.getUTCFullYear(), now.getUTCMonth() + 1, 0).getUTCDate();
  const dayOfMonth = now.getUTCDate();

  const days = new Map<string, { cents: number; count: number }>();
  const categories = new Map<SplitExpenseCategory, { cents: number; count: number }>();
  let totalCents = 0;
  let count = 0;
  for (const r of rows(3)) {
    const cents = num(r.cents);
    const n = num(r.n);
    totalCents += cents;
    count += n;
    const day = String(r.day);
    const d = days.get(day) ?? { cents: 0, count: 0 };
    d.cents += cents;
    d.count += n;
    days.set(day, d);
    const category = CATEGORIES.includes(r.category as SplitExpenseCategory) ? (r.category as SplitExpenseCategory) : "general";
    const c = categories.get(category) ?? { cents: 0, count: 0 };
    c.cents += cents;
    c.count += n;
    categories.set(category, c);
  }
  const dayList = [...days.entries()].map(([day, t]) => ({ day, ...t })).sort((a, b) => (a.day < b.day ? -1 : 1));

  // SQLite's %w counts from Sunday; the page's grid starts on Monday.
  const cells = rows(4)
    .filter((r) => r.dow !== null && r.hour !== null)
    .map((r) => ({ weekday: (num(r.dow) + 6) % 7, hour: num(r.hour), cents: num(r.cents), count: num(r.n) }));

  const titles = new Map<string, { title: string; key: string; cents: number; count: number; newest: string }>();
  for (const r of rows(5)) {
    const { title, key } = titleKey(String(r.description ?? ""));
    const newest = String(r.newest ?? "");
    const t = titles.get(key);
    if (!t) {
      titles.set(key, { title: title || "Untitled", key, cents: num(r.cents), count: num(r.n), newest });
      continue;
    }
    t.cents += num(r.cents);
    t.count += num(r.n);
    // The title as it was last written.
    if (newest > t.newest) {
      t.newest = newest;
      t.title = title || "Untitled";
    }
  }

  const insights: SplitInsights = {
    range,
    currency,
    tz,
    personal,
    today,
    window,
    currencies,
    hasPersonal: num(rows(1)[0]?.yes) > 0,
    allCount: num(paceRow.n),
    totalCents,
    count,
    firstDay: dayList[0]?.day ?? null,
    categories: [...categories.entries()]
      .map(([category, t]) => ({ category, ...t }))
      .sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category)),
    days: dayList,
    hours: { cells, used: cells.reduce((a, c) => a + c.count, 0) },
    titles: [...titles.values()]
      .sort((a, b) => b.cents - a.cents || a.title.localeCompare(b.title))
      .slice(0, TOP_TITLES)
      .map(({ newest, ...t }) => ({ ...t, lastDay: newest.slice(0, 10) })),
    pace: {
      soFarCents,
      projectedCents: dayOfMonth >= 3 && soFarCents > 0 ? Math.round((soFarCents / dayOfMonth) * daysInMonth) : null,
      lastMonthCents: num(paceRow.last_month),
    },
  };
  return successResponse<SplitInsightsResponse>({ insights }, requestId);
}

// ── The expense list's filters ─────────────────────────────────────────────

const FILTER_PARAMS = ["from", "to", "category", "currency", "title", "mine", "personal", "sort"] as const;

/** Whether an expense list request asks for any of the CH-6 filters. */
export function hasExpenseFilters(url: URL): boolean {
  return FILTER_PARAMS.some((p) => url.searchParams.has(p));
}

/**
 * The expense rows behind a slice, a day or a title: the list across the
 * caller's org and shared groups, narrowed by `from`, `to`, `category`,
 * `currency`, `title`, `mine=1` and `personal=0`. Newest first, or the
 * caller's biggest share first with `mine=1&sort=share`.
 */
export async function filteredExpenseRows<T>(
  url: URL,
  db: D1Database,
  homeOrg: string,
  me: string,
  limit: number,
  requestId: string,
): Promise<{ rows: T[] } | { error: Response }> {
  const q = url.searchParams;
  const from = q.get("from");
  const to = q.get("to");
  const category = q.get("category");
  const currency = q.get("currency")?.trim().toUpperCase() ?? null;
  const fields: Record<string, string[]> = {};
  if (from !== null && !isDay(from)) fields.from = ["Use a day as YYYY-MM-DD"];
  if (to !== null && !isDay(to)) fields.to = ["Use a day as YYYY-MM-DD"];
  if (category !== null && !CATEGORIES.includes(category as SplitExpenseCategory)) fields.category = ["Unknown category"];
  if (currency !== null && !/^[A-Z]{3}$/.test(currency)) fields.currency = ["Use a three-letter currency code"];
  if (Object.keys(fields).length > 0) {
    return { error: errorResponse("validation_failed", "Check the filters", 400, requestId, { fields }) };
  }
  const mine = q.get("mine") === "1";
  const byShare = mine && q.get("sort") === "share";
  const source = q.get("source");

  const scope = await insightsScope(db, homeOrg, me);
  const params: Record<string, unknown> = { ...scope.params, limit };
  const where = dayRange(from, to, params);
  if (category) {
    where.push("e.category = :category");
    params.category = category;
  }
  if (currency) {
    where.push("e.currency = :currency");
    params.currency = currency;
  }
  if (source) {
    where.push("e.source = :source");
    params.source = source;
  }
  if (q.get("personal") === "0") where.push(`NOT ${IS_PERSONAL}`);
  // By day, then by when it was added: `expense_date` may carry a time after the day.
  const order = `ORDER BY ${byShare ? "my_cents DESC, " : ""}substr(expense_date, 1, 10) DESC, created_at DESC`;
  const select = (cols: string) => expensesInScope(scope, `${cols}${mine ? ", s.owed_cents AS my_cents" : ""}`, { mine, where });

  if (!q.has("title")) {
    const res = await named(db, `SELECT * FROM (${select("e.*")}) ${order} LIMIT :limit`, params).all<T>();
    return { rows: res.results ?? [] };
  }

  // A title matches ignoring case and spacing, which SQL cannot do for every
  // script: read the candidates' titles, match here, then load the rows.
  const wanted = titleKey(q.get("title") ?? "").key;
  const candidates = await named(
    db,
    `SELECT id, description FROM (${select("e.id AS id, e.description AS description, e.expense_date AS expense_date, e.created_at AS created_at")}) ${order}`,
    params,
  ).all<{ id: string; description: string }>();
  const ids = (candidates.results ?? []).filter((r) => titleKey(String(r.description ?? "")).key === wanted).slice(0, limit).map((r) => r.id);
  if (ids.length === 0) return { rows: [] };
  const chunks: D1PreparedStatement[] = [];
  for (let i = 0; i < ids.length; i += MAX_IN_PARAMS) {
    const chunk = ids.slice(i, i + MAX_IN_PARAMS);
    chunks.push(db.prepare(`SELECT * FROM split_expenses WHERE id IN (${chunk.map(() => "?").join(", ")})`).bind(...chunk));
  }
  const loaded = (await db.batch(chunks)) as Array<{ results?: Array<T & { id: string }> }>;
  const byId = new Map(loaded.flatMap((r) => r.results ?? []).map((r) => [r.id, r] as const));
  return { rows: ids.map((id) => byId.get(id)).filter((r): r is T & { id: string } => !!r) };
}
