/**
 * Insights totals worked out on the server (epic insights, CH-6).
 *
 * `GET /splits/insights` adds up the caller's share (or, CH-7, the whole
 * bills) over every expense they can see, one currency at a time, for one
 * group, category or person (IV-1) when asked. The web app's `lib/insights.ts` is the
 * reference for what each figure means; a test feeds the same expenses to
 * both and compares (tests/projects-worker/src/splits-insights.test.ts).
 *
 * One page load is two round trips to D1: the caller's shared groups, then
 * one batch of at most eight statements. Every statement reads `split_expenses` by
 * `idx_split_expenses_org_date` (org, expense day) for the caller's own org
 * and by `idx_split_expenses_group` (org, group, expense day) for each shared
 * group, and finds the caller's share by `idx_split_expense_shares_expense`.
 */
import type {
  SplitExpenseCategory,
  SplitInsights,
  SplitInsightsBasis,
  SplitInsightsRange,
  SplitInsightsResponse,
} from "@saas/contracts/splits";
import { errorResponse, successResponse } from "../http.js";
import { inSplitSql } from "./ungrouped.js";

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

/** `previousWindow` from lib/insights.ts: the stretch before a range that it is compared with. */
export function previousWindow(range: SplitInsightsRange, now: Date): { start: string; end: string } | null {
  if (range === "All") return null;
  const [y, m, d] = [now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()];
  if (range === "1M") return { start: ymd(localDate(y, m, d - 59)), end: ymd(localDate(y, m, d - 30)) };
  const months = range === "3M" ? 3 : range === "6M" ? 6 : 12;
  const lastDay = (month: number) => localDate(y, month + 1, 0).getUTCDate();
  const day = d === lastDay(m) ? lastDay(m - months) : Math.min(d, lastDay(m - months));
  return { start: ymd(localDate(y, m - 2 * months + 1, 1)), end: ymd(localDate(y, m - months, day)) };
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

/** Personal: in your Personal group, or in no group with nobody else paying or sharing. Needs `:personalGroup` and `:me`. */
const IS_PERSONAL = `(COALESCE(e.group_id = :personalGroup, 0) OR (e.group_id IS NULL AND NOT EXISTS (
  SELECT 1 FROM split_expense_shares o WHERE o.expense_id = e.id AND o.user_id != :me) AND NOT EXISTS (
  SELECT 1 FROM split_expense_payers o WHERE o.expense_id = e.id AND o.user_id != :me)))`;

/** One group. Personal is the same set "Include Personal" switches, so solo expenses in no group count too. */
function groupFilter(group: string, me: string, params: Record<string, unknown>): string {
  if (group === personalGroupId(me)) return IS_PERSONAL;
  params.group = group;
  return "e.group_id = :group";
}

/** IV-1: `:person` owes a part of the expense or paid one. */
const PERSON_IS_IN = `(EXISTS (SELECT 1 FROM split_expense_shares o WHERE o.expense_id = e.id AND o.user_id = :person AND o.owed_cents > 0)
  OR EXISTS (SELECT 1 FROM split_expense_payers o WHERE o.expense_id = e.id AND o.user_id = :person AND o.paid_cents > 0))`;

export interface Scope {
  /** `:org`, `:me`, `:shared` and `:personalGroup`, for every statement. */
  params: Record<string, unknown>;
  hasShared: boolean;
  /** Whether someone else added a split without a group that the caller is in (UG-2). */
  hasUngrouped: boolean;
}

/**
 * What the expense list shows: everything in the caller's own org, plus the
 * groups they joined in other orgs (the same rule as router.ts
 * `sharedGroupIds`, with each group's org so its index can be used), plus the
 * splits without a group they are in (ungrouped.ts).
 */
export async function insightsScope(db: D1Database, homeOrg: string, me: string): Promise<Scope> {
  const [groups, ungrouped] = (await db.batch([
    db
      .prepare(
        `SELECT g.id AS g, g.org_id AS o FROM split_group_members m JOIN split_groups g ON g.id = m.group_id
         WHERE m.user_id = ? AND g.org_id != ? AND g.archived_at IS NULL LIMIT 90`,
      )
      .bind(me, homeOrg),
    db
      .prepare(
        `SELECT EXISTS (SELECT 1 FROM (${inSplitSql("?")}) i JOIN split_expenses e ON e.id = i.expense_id
         WHERE e.group_id IS NULL AND e.org_id != ? AND e.deleted_at IS NULL) AS yes`,
      )
      .bind(me, me, homeOrg),
  ])) as unknown as [{ results?: Array<{ g: string; o: string }> }, { results?: Array<{ yes: number }> }];
  const shared = groups.results ?? [];
  return {
    params: { org: homeOrg, me, shared: JSON.stringify(shared), personalGroup: personalGroupId(me) },
    hasShared: shared.length > 0,
    hasUngrouped: Number(ungrouped.results?.[0]?.yes ?? 0) > 0,
  };
}

/**
 * `SELECT cols` over the expenses in scope that are not deleted, as one arm
 * for the caller's org, one for their shared groups and one for the splits
 * without a group others added. `where` is repeated in each, so a day range
 * narrows each index scan. With `mine`, only expenses the caller has a share
 * above zero in (`s.owed_cents`); the `+` keeps SQLite from starting at every
 * share they ever had instead of at the days asked for.
 */
function expensesInScope(scope: Scope, cols: string, opts: { mine: boolean; where?: string[] }): string {
  const share = opts.mine ? ` JOIN split_expense_shares s ON s.expense_id = e.id AND +s.user_id = :me AND s.owed_cents > 0` : "";
  const where = ["e.deleted_at IS NULL", ...(opts.where ?? [])].join(" AND ");
  const own = `SELECT ${cols} FROM split_expenses e${share} WHERE e.org_id = :org AND ${where}`;
  const arms = [own];
  if (scope.hasShared) {
    arms.push(`SELECT ${cols} FROM json_each(:shared) j
      JOIN split_expenses e ON e.org_id = json_extract(j.value, '$.o') AND e.group_id = json_extract(j.value, '$.g')${share}
    WHERE ${where}`);
  }
  if (scope.hasUngrouped) {
    arms.push(`SELECT ${cols} FROM (${inSplitSql(":me")}) i
      CROSS JOIN split_expenses e ON e.id = i.expense_id${share}
    WHERE e.group_id IS NULL AND e.org_id != :org AND ${where}`);
  }
  return arms.join("\n    UNION ALL\n    ");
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
  const group = q.get("group");
  const category = q.get("category") as SplitExpenseCategory | null;
  const basis = (q.get("basis") ?? "share") as SplitInsightsBasis;
  const person = q.get("person");
  const totals = (q.get("totals") ?? "").split(",").filter(Boolean);
  const fields: Record<string, string[]> = {};
  if (!range || !RANGES.includes(range)) fields.range = ["Use 1M, 3M, 6M, 1Y or All"];
  if (!/^[A-Z]{3}$/.test(currency)) fields.currency = ["Use a three-letter currency code"];
  if (!Number.isInteger(tz) || Math.abs(tz) > MAX_TZ_MINUTES) fields.tz = ["Use whole minutes ahead of UTC, from -840 to 840"];
  if (group === "") fields.group = ["Use a group's id"];
  if (category !== null && !CATEGORIES.includes(category)) fields.category = ["Unknown category"];
  if (basis !== "share" && basis !== "total") fields.basis = ["Use share or total"];
  if (person === "") fields.person = ["Use a person's id"];
  if (totals.some((t) => t !== "groups" && t !== "people")) fields.totals = ["Use groups, people or both"];
  if (!range || Object.keys(fields).length > 0) {
    return errorResponse("validation_failed", "Check the range, currency, time zone and filters", 400, requestId, { fields });
  }
  const personal = q.get("personal") !== "0";

  const now = localNow(tz);
  const today = ymd(now);
  const window = rangeWindow(range, now);
  const before = previousWindow(range, now);

  const scope = await insightsScope(db, homeOrg, me);
  const params: Record<string, unknown> = { ...scope.params, currency };
  // Your share of each expense, or the whole bill whoever it is split between.
  const mine = basis === "share";
  const cents = mine ? "s.owed_cents AS cents" : "e.amount_cents AS cents";
  const counts = mine ? [] : ["e.amount_cents > 0"];
  const select = (cols: string, where: string[] = []) => expensesInScope(scope, cols, { mine, where: [...counts, ...where] });

  // Every figure but the currency list is in one currency, with or without Personal.
  const base = ["e.currency = :currency", ...(personal ? [] : [`NOT ${IS_PERSONAL}`])];
  const byGroup = group ? [groupFilter(group, me, params)] : [];
  const byPerson: string[] = [];
  if (person) {
    byPerson.push(PERSON_IS_IN);
    params.person = person;
  }
  const inGroup = [...base, ...byGroup, ...byPerson];
  const rangeDays = dayRange(window.start, window.end, params);
  const inRange = [...inGroup, ...rangeDays];
  const inCategory: string[] = [];
  if (category) {
    inCategory.push("e.category = :category");
    params.category = category;
  }
  const statements = [
    // 0. The currencies there is something to add up in.
    named(db, `SELECT currency, COUNT(*) AS n FROM (${select("e.currency AS currency")}) GROUP BY currency`, params),
    // 1. Whether there is anything Personal, to offer the switch. Personal lives in your own org.
    named(
      db,
      `SELECT EXISTS (SELECT 1 FROM split_expenses e WHERE e.org_id = :org AND e.deleted_at IS NULL AND ${IS_PERSONAL}) AS yes`,
      params,
    ),
    // 2. How many expenses count at all, whatever the range, group and category.
    named(db, `SELECT COUNT(*) AS n FROM (${select("e.id AS id", base)})`, params),
    // 3. The range by day and category: the total, the ring and the columns.
    named(
      db,
      `SELECT day, category, SUM(cents) AS cents, COUNT(*) AS n
       FROM (${select(`substr(e.expense_date, 1, 10) AS day, e.category AS category, ${cents}`, inRange)})
       GROUP BY day, category`,
      params,
    ),
    // 4. The range by title as written. Case and spacing are folded below: SQLite's lower() is ASCII only.
    named(
      db,
      `SELECT description, SUM(cents) AS cents, COUNT(*) AS n, MAX(day || ' ' || created_at) AS newest
       FROM (${select(`e.description AS description, substr(e.expense_date, 1, 10) AS day, e.created_at AS created_at, ${cents}`, [...inRange, ...inCategory])})
       GROUP BY description`,
      params,
    ),
  ];
  if (before) {
    // 5. The days before the range, and whether there is anything that old.
    params.beforeStart = before.start;
    params.beforeNext = nextDay(before.end);
    statements.push(
      named(
        db,
        `SELECT COUNT(*) AS n, SUM(CASE WHEN day >= :beforeStart THEN cents ELSE 0 END) AS cents
         FROM (${select(`substr(e.expense_date, 1, 10) AS day, ${cents}`, [...inGroup, ...inCategory, "e.expense_date < :beforeNext"])})`,
        params,
      ),
    );
  }
  // 6 and 7. By group and by person, when asked for. Neither is narrowed by its own filter: it is what you choose from.
  const groupsAt = totals.includes("groups")
    ? statements.push(
        named(
          db,
          `SELECT grp, SUM(cents) AS cents, COUNT(*) AS n
           FROM (${select(`CASE WHEN ${IS_PERSONAL} THEN :personalGroup ELSE e.group_id END AS grp, ${cents}`, [...base, ...byPerson, ...rangeDays, ...inCategory])})
           GROUP BY grp`,
          params,
        ),
      ) - 1
    : -1;
  const peopleAt = totals.includes("people")
    ? statements.push(
        named(
          db,
          // UNION drops the second row of somebody who both owes and paid, so an expense counts once for each person.
          `WITH x AS MATERIALIZED (${select(`e.id AS id, ${cents}`, [...base, ...byGroup, ...rangeDays, ...inCategory])})
           SELECT person, SUM(cents) AS cents, COUNT(*) AS n FROM (
             SELECT x.id, x.cents, o.user_id AS person FROM x CROSS JOIN split_expense_shares o ON o.expense_id = x.id WHERE o.user_id != :me AND o.owed_cents > 0
             UNION
             SELECT x.id, x.cents, o.user_id AS person FROM x CROSS JOIN split_expense_payers o ON o.expense_id = x.id WHERE o.user_id != :me AND o.paid_cents > 0
           ) GROUP BY person`,
          params,
        ),
      ) - 1
    : -1;
  const results = (await db.batch(statements)) as Array<{ results?: Row[] }>;
  const rows = (i: number) => results[i]?.results ?? [];

  const currencies = rows(0)
    .map((r) => ({ currency: String(r.currency), n: num(r.n) }))
    .sort((a, b) => b.n - a.n || a.currency.localeCompare(b.currency))
    .map((r) => r.currency);

  const days = new Map<string, { cents: number; count: number }>();
  const categories = new Map<SplitExpenseCategory, { cents: number; count: number }>();
  let totalCents = 0;
  let count = 0;
  for (const r of rows(3)) {
    const sum = num(r.cents);
    const n = num(r.n);
    const cat = CATEGORIES.includes(r.category as SplitExpenseCategory) ? (r.category as SplitExpenseCategory) : "general";
    const c = categories.get(cat) ?? { cents: 0, count: 0 };
    c.cents += sum;
    c.count += n;
    categories.set(cat, c);
    // The ring shows every category; everything else follows the category filter.
    if (category && r.category !== category) continue;
    totalCents += sum;
    count += n;
    const day = String(r.day);
    const d = days.get(day) ?? { cents: 0, count: 0 };
    d.cents += sum;
    d.count += n;
    days.set(day, d);
  }
  const dayList = [...days.entries()].map(([day, t]) => ({ day, ...t })).sort((a, b) => (a.day < b.day ? -1 : 1));

  const titles = new Map<string, { title: string; key: string; cents: number; count: number; newest: string }>();
  for (const r of rows(4)) {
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

  const earlier = (before ? rows(5)[0] : null) ?? {};
  const biggest = <T extends { cents: number; count: number }>(list: T[], id: (t: T) => string) =>
    list.sort((a, b) => b.cents - a.cents || b.count - a.count || id(a).localeCompare(id(b)));
  const insights: SplitInsights = {
    range,
    currency,
    tz,
    personal,
    groupId: group,
    category,
    basis,
    today,
    window,
    currencies,
    hasPersonal: num(rows(1)[0]?.yes) > 0,
    allCount: num(rows(2)[0]?.n),
    totalCents,
    count,
    firstDay: dayList[0]?.day ?? null,
    categories: [...categories.entries()]
      .map(([cat, t]) => ({ category: cat, ...t }))
      .sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category)),
    days: dayList,
    titles: [...titles.values()]
      .sort((a, b) => b.cents - a.cents || a.title.localeCompare(b.title))
      .slice(0, TOP_TITLES)
      .map(({ newest, ...t }) => ({ ...t, lastDay: newest.slice(0, 10) })),
    previous: before && num(earlier.n) > 0 ? { ...before, totalCents: num(earlier.cents) } : null,
    ...(person ? { personId: person } : {}),
    ...(groupsAt >= 0
      ? {
          groups: biggest(
            rows(groupsAt).map((r) => ({ groupId: r.grp === null ? null : String(r.grp), cents: num(r.cents), count: num(r.n) })),
            (g) => g.groupId ?? "",
          ),
        }
      : {}),
    ...(peopleAt >= 0
      ? { people: biggest(rows(peopleAt).map((r) => ({ userId: String(r.person), cents: num(r.cents), count: num(r.n) })), (p) => p.userId) }
      : {}),
  };
  return successResponse<SplitInsightsResponse>({ insights }, requestId);
}

// ── The expense list's filters ─────────────────────────────────────────────

const FILTER_PARAMS = ["from", "to", "category", "currency", "title", "mine", "personal", "group", "person", "sort"] as const;

/** Whether an expense list request asks for any of the CH-6 filters. */
export function hasExpenseFilters(url: URL): boolean {
  return FILTER_PARAMS.some((p) => url.searchParams.has(p));
}

/**
 * The expense rows behind a slice, a day or a title: the list across the
 * caller's org and shared groups, narrowed by `from`, `to`, `category`,
 * `currency`, `title`, `group`, `person`, `mine=1` and `personal=0`. Newest first, or
 * the caller's biggest share first with `mine=1&sort=share`, or the biggest
 * bill first with `sort=amount`.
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
  const group = q.get("group");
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
  if (group) where.push(groupFilter(group, me, params));
  const person = q.get("person");
  if (person) {
    where.push(PERSON_IS_IN);
    params.person = person;
  }
  // By day, then by when it was added: `expense_date` may carry a time after the day.
  const biggest = mine && q.get("sort") === "share" ? "my_cents DESC, " : q.get("sort") === "amount" ? "amount_cents DESC, " : "";
  const order = `ORDER BY ${biggest}substr(expense_date, 1, 10) DESC, created_at DESC`;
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
    `SELECT id, description FROM (${select("e.id AS id, e.description AS description, e.expense_date AS expense_date, e.created_at AS created_at, e.amount_cents AS amount_cents")}) ${order}`,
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
