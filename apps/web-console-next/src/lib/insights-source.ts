/**
 * Where the Insights page gets its figures (epic insights, CH-6): the
 * server's totals when `GET /splits/insights` answers, the sums made on the
 * phone from the loaded expenses (lib/insights.ts) when it does not. Both
 * come out in one shape, so the page draws the same charts from either.
 * Dependency-free so it is tested on its own
 * (tests/web-console-next/src/insights-source.test.ts).
 */
import type { SplitExpense, SplitExpenseCategory, SplitExpenseFilters, SplitInsights, SplitInsightsQuery } from "@saas/contracts/splits";
import {
  categoryTotals,
  dayTotals,
  fromYmd,
  inWindow,
  monthPace,
  rangeWindow,
  shareRows,
  topTitles,
  weekdayHour,
  ymd,
  type CategoryTotal,
  type DayTotal,
  type DayWindow,
  type HourPattern,
  type InsightRange,
  type MonthPace,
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

/** Everything the page draws, whoever added it up. */
export interface InsightFigures {
  source: "server" | "phone";
  window: DayWindow;
  /** Your shares in this currency, whatever the range. */
  allCount: number;
  /** The range's total and how many expenses are in it. */
  total: number;
  count: number;
  /** The earliest expense day in the range. */
  firstDay: string | null;
  cats: CategoryTotal[];
  byDay: Map<string, DayTotal>;
  pattern: HourPattern;
  tops: TitleFigure[];
  pace: MonthPace;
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
}

const foldTitle = (description: string) => description.trim().replace(/\s+/g, " ").toLowerCase();

/** The sums made on the phone, from the expenses the app loaded. */
export function phoneFigures(
  expenses: readonly SplitExpense[],
  me: string,
  query: FigureQuery,
  isPersonal: (e: SplitExpense) => boolean,
  now: Date,
): PhoneFigures {
  const all = shareRows(expenses, me, query.currency, query.personal ? undefined : isPersonal);
  const window = rangeWindow(query.range, now);
  const rows = all.filter((r) => inWindow(r.day, window));
  return {
    source: "phone",
    window,
    allCount: all.length,
    total: rows.reduce((a, r) => a + r.cents, 0),
    count: rows.length,
    firstDay: rows.length ? rows.reduce((m, r) => (r.day < m ? r.day : m), rows[0]!.day) : null,
    cats: categoryTotals(rows),
    byDay: dayTotals(rows),
    pattern: weekdayHour(rows),
    tops: topTitles(rows, 5).map((t) => ({
      title: t.title,
      key: foldTitle(t.rows[0]!.expense.description),
      cents: t.cents,
      count: t.rows.length,
      lastDay: t.rows[0]!.day,
    })),
    pace: monthPace(all, now),
    rows,
  };
}

/** The server's totals, in the shape the page draws. */
export function serverFigures(i: SplitInsights): InsightFigures {
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ cents: 0, count: 0 })));
  for (const c of i.hours.cells) {
    const cell = cells[c.weekday]?.[c.hour];
    if (cell) {
      cell.cents += c.cents;
      cell.count += c.count;
    }
  }
  return {
    source: "server",
    window: i.window,
    allCount: i.allCount,
    total: i.totalCents,
    count: i.count,
    firstDay: i.firstDay,
    cats: i.categories.map((c) => ({ category: c.category, cents: c.cents, count: c.count })),
    byDay: new Map(i.days.map((d) => [d.day, { cents: d.cents, count: d.count }])),
    pattern: { cells, used: i.hours.used, total: i.count },
    tops: i.titles.map((t) => ({ title: t.title, key: t.key, cents: t.cents, count: t.count, lastDay: t.lastDay })),
    pace: { soFar: i.pace.soFarCents, projected: i.pace.projectedCents, lastMonth: i.pace.lastMonthCents },
  };
}

/** How many days a range spans: from its start (or its first expense, for All) to its end (or today). */
export function spanDays(window: DayWindow, firstDay: string | null, now: Date): number {
  const end = window.end ?? ymd(now);
  const first = firstDay !== null && firstDay < end ? firstDay : end;
  const start = window.start ?? first;
  return Math.max(1, Math.round((fromYmd(end).getTime() - fromYmd(start).getTime()) / 86_400_000) + 1);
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
    isObject(v.pace) &&
    isObject(v.hours) &&
    Array.isArray(v.hours.cells) &&
    typeof v.totalCents === "number" &&
    typeof v.count === "number" &&
    typeof v.allCount === "number"
  );
}

export const queryKey = (q: SplitInsightsQuery) => `${q.range}|${q.currency}|${q.tz}|${q.personal ? 1 : 0}`;

export interface InsightsSource {
  /** True once the route failed or was never there: the page stays on the phone's sums. */
  readonly down: boolean;
  /** An answer already fetched for this query. */
  peek(q: SplitInsightsQuery): SplitInsights | null;
  /** The server's totals, or null when the page should fall back. Never rejects. */
  fetch(q: SplitInsightsQuery): Promise<SplitInsights | null>;
}

/**
 * Asks the route once per range, currency and Personal setting. A missing
 * route (an older worker), an error or an answer that is not totals turns it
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
            if (!isInsights(answer)) throw new Error("not insights");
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
export type Drill = { kind: "category"; category: SplitExpenseCategory } | { kind: "day"; day: string } | { kind: "title"; key: string };

export const drillKey = (d: Drill) => (d.kind === "category" ? `c:${d.category}` : d.kind === "day" ? `d:${d.day}` : `t:${d.key}`);

/** The expense list filters for what was tapped, inside the range the figures cover. */
export function drillFilters(d: Drill, window: DayWindow, query: FigureQuery): SplitExpenseFilters {
  const base: SplitExpenseFilters = {
    mine: true,
    currency: query.currency,
    ...(query.personal ? {} : { personal: false }),
    ...(window.start ? { from: window.start } : {}),
    ...(window.end ? { to: window.end } : {}),
  };
  if (d.kind === "category") return { ...base, category: d.category, sort: "share" };
  if (d.kind === "day") return { ...base, from: d.day, to: d.day, sort: "share" };
  return { ...base, title: d.key };
}

/** The same list from the rows the phone has, for when it is the source. */
export function drillRows(d: Drill, rows: readonly ShareRow[]): ShareRow[] {
  if (d.kind === "category") return rows.filter((r) => r.expense.category === d.category);
  if (d.kind === "day") return rows.filter((r) => r.day === d.day);
  return rows
    .filter((r) => foldTitle(r.expense.description) === d.key)
    .sort((a, b) => b.day.localeCompare(a.day) || b.expense.createdAt.localeCompare(a.expense.createdAt));
}
