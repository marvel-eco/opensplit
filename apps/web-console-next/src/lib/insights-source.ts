/**
 * Where the Insights page gets its figures (epic insights, CH-6): the
 * server's totals when `GET /splits/insights` answers, the sums made on the
 * phone from the loaded expenses (lib/insights.ts) when it does not. Both
 * come out in one shape, so the page draws the same charts from either.
 * Dependency-free so it is tested on its own
 * (tests/web-console-next/src/insights-source.test.ts).
 */
import type { SplitExpense, SplitExpenseCategory, SplitExpenseFilters, SplitInsights, SplitInsightsBasis, SplitInsightsQuery } from "@saas/contracts/splits";
import {
  categoryTotals,
  dayTotals,
  inWindow,
  previousWindow,
  rangeWindow,
  shareRows,
  topTitles,
  type CategoryTotal,
  type DayTotal,
  type DayWindow,
  type InsightRange,
  type ShareRow,
} from "./insights";

/** One of the titles you spend most on. */
export interface TitleFigure {
  /** The title as you last wrote it. */
  title: string;
  /** The title with case and spacing folded: what groups it, and what the expense list filters by. */
  key: string;
  cents: number;
  count: number;
  /** The day of the newest expense with this title. */
  lastDay: string;
}

/** The days before the range, added up under the same filters. */
export interface PreviousFigure {
  start: string;
  end: string;
  total: number;
}

/** Everything the page draws, whoever added it up. */
export interface InsightFigures {
  source: "server" | "phone";
  window: DayWindow;
  /** Expenses that count in this currency, whatever the range, group and category. */
  allCount: number;
  /** The range's total and how many expenses are in it. */
  total: number;
  count: number;
  /** The earliest expense day in the range. */
  firstDay: string | null;
  /** The range by category. The category filter does not narrow this one: it is what you choose from. */
  cats: CategoryTotal[];
  byDay: Map<string, DayTotal>;
  tops: TitleFigure[];
  /** Null when there is no earlier period to compare with. */
  previous: PreviousFigure | null;
  /** IV-2: the range by group, biggest first; null is "no group". Not narrowed by the group filter. */
  groups: GroupFigure[];
  /** IV-2: the range by the other people in it, each expense once for each of them. Not narrowed by the person filter. */
  people: PersonFigure[];
}
export interface GroupFigure {
  groupId: string | null;
  cents: number;
  count: number;
}
export interface PersonFigure {
  userId: string;
  cents: number;
  count: number;
}

/** The phone's figures also keep the rows behind them, for the lists under a chart. */
export interface PhoneFigures extends InsightFigures {
  source: "phone";
  rows: ShareRow[];
}

export interface FigureQuery {
  range: InsightRange;
  currency: string;
  personal: boolean;
  groupId?: string;
  category?: SplitExpenseCategory;
  basis?: SplitInsightsBasis;
  /** Only expenses this person is in. */
  personId?: string;
}

/** The other people in an expense: they owe a part or paid one. */
export function peopleIn(e: SplitExpense, me: string): string[] {
  return [
    ...new Set([...e.shares.filter((s) => s.owedCents > 0).map((s) => s.userId), ...e.payers.filter((p) => p.paidCents > 0).map((p) => p.userId)]),
  ].filter((id) => id !== me);
}

/** Adds rows up under one or more keys each, biggest first, in the server's order. */
function addUp<K extends string | null>(rows: readonly ShareRow[], keys: (r: ShareRow) => readonly K[]): Array<{ key: K; cents: number; count: number }> {
  const sums = new Map<K, { cents: number; count: number }>();
  for (const r of rows)
    for (const k of keys(r)) {
      const t = sums.get(k) ?? { cents: 0, count: 0 };
      sums.set(k, { cents: t.cents + r.cents, count: t.count + 1 });
    }
  return [...sums].map(([key, t]) => ({ key, ...t })).sort((a, b) => b.cents - a.cents || b.count - a.count || (a.key ?? "").localeCompare(b.key ?? ""));
}

const foldTitle = (description: string) => description.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The sums made on the phone, from the expenses the app loaded. When that list
 * was cut short, `loadedFrom` is its oldest day: a period that starts before
 * it is not compared with, because part of it is missing.
 */
export function phoneFigures(
  expenses: readonly SplitExpense[],
  me: string,
  query: FigureQuery,
  isPersonal: (e: SplitExpense) => boolean,
  now: Date,
  opts: { personalGroupId?: string | null; loadedFrom?: string | null } = {},
): PhoneFigures {
  const all = shareRows(expenses, me, query.currency, query.personal ? undefined : isPersonal, query.basis);
  const { groupId, category, personId } = query;
  const withPerson = (list: ShareRow[]) => (personId ? list.filter((r) => peopleIn(r.expense, me).includes(personId)) : list);
  // Choosing Personal shows what "Include Personal" switches: solo expenses in no group count too.
  const inGroup = !groupId ? all : all.filter((r) => (groupId === opts.personalGroupId ? isPersonal(r.expense) : r.expense.groupId === groupId));
  const grouped = withPerson(inGroup);
  const filtered = !category ? grouped : grouped.filter((r) => r.expense.category === category);
  const window = rangeWindow(query.range, now);
  const rows = filtered.filter((r) => inWindow(r.day, window));
  const before = previousWindow(query.range, now);
  const whole = !before || !opts.loadedFrom || opts.loadedFrom < before.start;
  const previous =
    before && whole && filtered.some((r) => r.day <= before.end)
      ? { ...before, total: filtered.reduce((a, r) => (inWindow(r.day, before) ? a + r.cents : a), 0) }
      : null;
  return {
    source: "phone",
    window,
    allCount: all.length,
    total: rows.reduce((a, r) => a + r.cents, 0),
    count: rows.length,
    firstDay: rows.length ? rows.reduce((m, r) => (r.day < m ? r.day : m), rows[0]!.day) : null,
    cats: categoryTotals(category ? grouped.filter((r) => inWindow(r.day, window)) : rows),
    byDay: dayTotals(rows),
    tops: topTitles(rows, 5).map((t) => ({
      title: t.title,
      key: foldTitle(t.rows[0]!.expense.description),
      cents: t.cents,
      count: t.rows.length,
      lastDay: t.rows[0]!.day,
    })),
    previous,
    groups: addUp(withPerson(all).filter((r) => inWindow(r.day, window) && (!category || r.expense.category === category)), (r) => [
      isPersonal(r.expense) ? (opts.personalGroupId ?? null) : r.expense.groupId,
    ]).map(({ key, ...t }) => ({ groupId: key, ...t })),
    people: addUp(inGroup.filter((r) => inWindow(r.day, window) && (!category || r.expense.category === category)), (r) => peopleIn(r.expense, me)).map(({ key, ...t }) => ({
      userId: key,
      ...t,
    })),
    rows,
  };
}

/** The server's totals, in the shape the page draws. */
export function serverFigures(i: SplitInsights): InsightFigures {
  return {
    source: "server",
    window: i.window,
    allCount: i.allCount,
    total: i.totalCents,
    count: i.count,
    firstDay: i.firstDay,
    cats: i.categories.map((c) => ({ category: c.category, cents: c.cents, count: c.count })),
    byDay: new Map(i.days.map((d) => [d.day, { cents: d.cents, count: d.count }])),
    tops: i.titles.map((t) => ({ title: t.title, key: t.key, cents: t.cents, count: t.count, lastDay: t.lastDay })),
    previous: i.previous ? { start: i.previous.start, end: i.previous.end, total: i.previous.totalCents } : null,
    groups: i.groups ?? [],
    people: i.people ?? [],
  };
}

/** The phone's clock, in minutes ahead of UTC, as the route wants it. */
export function tzMinutes(now: Date): number {
  return 0 - now.getTimezoneOffset();
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Whether an answer has everything `serverFigures` reads. */
export function isInsights(v: unknown): v is SplitInsights {
  if (!isObject(v)) return false;
  const lists = [v.currencies, v.categories, v.days, v.titles].every(Array.isArray);
  return (
    lists &&
    isObject(v.window) &&
    (v.previous === null || isObject(v.previous)) &&
    typeof v.totalCents === "number" &&
    typeof v.count === "number" &&
    typeof v.allCount === "number"
  );
}

/** Whether an answer was made with the filters asked for: an older worker leaves out the ones it doesn't know. */
const madeWith = (i: SplitInsights, q: SplitInsightsQuery) =>
  i.groupId === (q.groupId ?? null) && i.category === (q.category ?? null) && i.basis === (q.basis ?? "share") &&
  (i.personId ?? null) === (q.personId ?? null) && (q.totals ?? []).every((t) => Array.isArray(i[t]));

export const queryKey = (q: SplitInsightsQuery) =>
  [q.range, q.currency, q.tz, q.personal ? 1 : 0, q.basis ?? "share", q.category ?? "", q.groupId ?? "", q.personId ?? "", (q.totals ?? []).join()].join("|");

export interface InsightsSource {
  /** True once the route failed or was never there: the page stays on the phone's sums. */
  readonly down: boolean;
  /** An answer already fetched for this query. */
  peek(q: SplitInsightsQuery): SplitInsights | null;
  /** The server's totals, or null when the page should fall back. Never rejects. */
  fetch(q: SplitInsightsQuery): Promise<SplitInsights | null>;
}

/**
 * Asks the route once per range, currency and set of filters. A missing or
 * older route, an error or an answer that is not these totals turns it
 * off until the page is opened again, so the page settles on one source
 * rather than flipping between two.
 */
export function createInsightsSource(load?: (q: SplitInsightsQuery) => Promise<unknown>): InsightsSource {
  const answers = new Map<string, SplitInsights>();
  const asking = new Map<string, Promise<SplitInsights | null>>();
  let down = !load;
  return {
    get down() {
      return down;
    },
    peek: (q) => (down ? null : (answers.get(queryKey(q)) ?? null)),
    async fetch(q) {
      if (down || !load) return null;
      const key = queryKey(q);
      const had = answers.get(key);
      if (had) return had;
      // One request per question, however many times it is asked while that is on its way.
      let ask = asking.get(key);
      if (!ask) {
        ask = (async () => {
          try {
            const answer = await load(q);
            if (!isInsights(answer) || !madeWith(answer, q)) throw new Error("not insights");
            answers.set(key, answer);
            return down ? null : answer;
          } catch {
            down = true;
            return null;
          } finally {
            asking.delete(key);
          }
        })();
        asking.set(key, ask);
      }
      return ask;
    },
  };
}

/** What was tapped in a chart. */
export type Drill = { kind: "span"; from: string; to: string } | { kind: "title"; key: string } | { kind: "largest" };

export const drillKey = (d: Drill) => (d.kind === "span" ? `s:${d.from}:${d.to}` : d.kind === "title" ? `t:${d.key}` : "l");

/** The expense list filters for what was tapped, inside the range and filters the figures cover. */
export function drillFilters(d: Drill, window: DayWindow, query: FigureQuery): SplitExpenseFilters {
  const base: SplitExpenseFilters = {
    ...(query.basis === "total" ? {} : { mine: true }),
    currency: query.currency,
    ...(query.personal ? {} : { personal: false }),
    ...(query.groupId ? { group: query.groupId } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.personId ? { person: query.personId } : {}),
    ...(window.start ? { from: window.start } : {}),
    ...(window.end ? { to: window.end } : {}),
  };
  const biggest = { sort: query.basis === "total" ? "amount" : "share" } as const;
  if (d.kind === "span") return { ...base, from: d.from, to: d.to, ...biggest };
  if (d.kind === "largest") return { ...base, ...biggest };
  return { ...base, title: d.key };
}

/** The same list from the rows the phone has, for when it is the source. */
export function drillRows(d: Drill, rows: readonly ShareRow[]): ShareRow[] {
  if (d.kind === "span") return rows.filter((r) => r.day >= d.from && r.day <= d.to);
  if (d.kind === "largest") return [...rows].sort((a, b) => b.cents - a.cents || b.day.localeCompare(a.day) || b.expense.createdAt.localeCompare(a.expense.createdAt));
  return rows
    .filter((r) => foldTitle(r.expense.description) === d.key)
    .sort((a, b) => b.day.localeCompare(a.day) || b.expense.createdAt.localeCompare(a.expense.createdAt));
}
