/**
 * The sums behind the Insights page (epic insights, CH-2). Everything here is
 * worked out on the phone from the expenses the app already loaded, in one
 * currency at a time: nothing is converted. Dependency-free so it is tested
 * on its own (tests/web-console-next/src/insights.test.ts).
 */
import type { SplitExpense, SplitExpenseCategory, SplitInsightsBasis } from "@saas/contracts/splits";

export type InsightRange = "1M" | "3M" | "6M" | "1Y" | "All";

/** One expense that counts: how much of it does, and the day it happened. */
export interface ShareRow {
  expense: SplitExpense;
  /** Your share, or the whole bill when total spend is asked for. In cents, always above zero. */
  cents: number;
  /** The expense's own date, `YYYY-MM-DD`. */
  day: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A local date as `YYYY-MM-DD`. */
export function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** `YYYY-MM-DD` as a local date at midnight. */
export function fromYmd(day: string): Date {
  return new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
}

/** Personal: in your Personal group, or in no group with nobody else paying or sharing. */
export function isPersonalExpense(e: SplitExpense, me: string, personalGroupId: string | null): boolean {
  return (!!personalGroupId && e.groupId === personalGroupId) || (!e.groupId && e.shares.every((s) => s.userId === me) && e.payers.every((p) => p.userId === me));
}

/** What an expense counts for: your share of it, or (CH-7) the whole bill whether or not you are on it. */
function basisCents(e: SplitExpense, me: string, basis: SplitInsightsBasis): number {
  return basis === "total" ? e.amountCents : (e.shares.find((s) => s.userId === me)?.owedCents ?? 0);
}

/** Your shares (or whole bills) in one currency, leaving out deleted expenses and any `skip` rejects. */
export function shareRows(
  expenses: readonly SplitExpense[],
  me: string,
  currency: string,
  skip?: (e: SplitExpense) => boolean,
  basis: SplitInsightsBasis = "share",
): ShareRow[] {
  const rows: ShareRow[] = [];
  for (const e of expenses) {
    if (e.deletedAt || e.currency !== currency || skip?.(e)) continue;
    const cents = basisCents(e, me, basis);
    if (cents > 0) rows.push({ expense: e, cents, day: e.expenseDate.slice(0, 10) });
  }
  return rows;
}

/** The currencies you have a share in (or can see a bill in), most used first. */
export function shareCurrencies(expenses: readonly SplitExpense[], me: string, basis: SplitInsightsBasis = "share"): string[] {
  const counts = new Map<string, number>();
  for (const e of expenses) {
    if (e.deletedAt) continue;
    if (basisCents(e, me, basis) > 0) counts.set(e.currency, (counts.get(e.currency) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c);
}

/** The days a range covers, both ends included; null means no bound on that side. */
export interface DayWindow {
  start: string | null;
  end: string | null;
}

/**
 * The same windows Home's curve uses: 1M is the last 30 days, 3M/6M/1Y are
 * that many calendar months ending with this one, All has no bounds.
 */
export function rangeWindow(range: InsightRange, now: Date): DayWindow {
  if (range === "All") return { start: null, end: null };
  const end = ymd(now);
  if (range === "1M") return { start: ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)), end };
  const months = range === "3M" ? 3 : range === "6M" ? 6 : 12;
  return { start: ymd(new Date(now.getFullYear(), now.getMonth() - months + 1, 1)), end };
}

/**
 * The stretch before a range that it is compared with (CH-7). 1M looks at the
 * 30 days before it. The calendar ranges move back by their own number of
 * months and stop at the same day of the month: 1 Oct to 23 Dec is compared
 * with 1 Jul to 23 Sep, so bills paid once a month are in both equally often.
 * A month's last day matches a month's last day. All has nothing before it.
 */
export function previousWindow(range: InsightRange, now: Date): { start: string; end: string } | null {
  if (range === "All") return null;
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  if (range === "1M") return { start: ymd(new Date(y, m, d - 59)), end: ymd(new Date(y, m, d - 30)) };
  const months = range === "3M" ? 3 : range === "6M" ? 6 : 12;
  const lastDay = (month: number) => new Date(y, month + 1, 0).getDate();
  const day = d === lastDay(m) ? lastDay(m - months) : Math.min(d, lastDay(m - months));
  return { start: ymd(new Date(y, m - 2 * months + 1, 1)), end: ymd(new Date(y, m - months, day)) };
}

/** What a range is compared with, in words: "the 30 days before", or its dates. */
export function previousWords(range: InsightRange, previous: { start: string; end: string }, now: Date): string {
  if (range === "1M") return "the 30 days before";
  const [from, to] = [fromYmd(previous.start), fromYmd(previous.end)];
  const day = (d: Date, year: boolean) => d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(year ? { year: "numeric" as const } : {}) });
  return `${day(from, from.getFullYear() !== to.getFullYear())} – ${day(to, to.getFullYear() !== now.getFullYear())}`;
}

export function inWindow(day: string, w: DayWindow): boolean {
  return (w.start === null || day >= w.start) && (w.end === null || day <= w.end);
}

export interface CategoryTotal {
  category: SplitExpenseCategory;
  cents: number;
  count: number;
}

/** The rows by category, biggest first. */
export function categoryTotals(rows: readonly ShareRow[]): CategoryTotal[] {
  const m = new Map<SplitExpenseCategory, CategoryTotal>();
  for (const r of rows) {
    const t = m.get(r.expense.category) ?? { category: r.expense.category, cents: 0, count: 0 };
    t.cents += r.cents;
    t.count += 1;
    m.set(r.expense.category, t);
  }
  return [...m.values()].sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category));
}

export interface DayTotal {
  cents: number;
  count: number;
}

/** The rows per day. */
export function dayTotals(rows: readonly ShareRow[]): Map<string, DayTotal> {
  const m = new Map<string, DayTotal>();
  for (const r of rows) {
    const t = m.get(r.day) ?? { cents: 0, count: 0 };
    t.cents += r.cents;
    t.count += 1;
    m.set(r.day, t);
  }
  return m;
}

/** Monday = 0 … Sunday = 6. */
export function weekdayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

// ── Columns over time (CH-7) ───────────────────────────────────────────────

export type ColumnUnit = "week" | "month";

/** Short ranges read by week, longer ones by month. */
export const columnUnit = (range: InsightRange): ColumnUnit => (range === "1M" || range === "3M" ? "week" : "month");

/** The most columns drawn: five years of months. */
export const MAX_COLUMNS = 60;

/** A week (Monday first) or calendar month, cut to the days the range covers. */
export interface SpendColumn extends DayTotal {
  from: string;
  to: string;
}

export interface SpendColumns {
  columns: SpendColumn[];
  /** The columns' total divided by how many there are, empty ones included. */
  average: number;
  /** Whether older columns were left out to keep to MAX_COLUMNS. */
  clipped: boolean;
}

/**
 * Day totals gathered into weeks or months, oldest first, with nothing
 * skipped in between. All runs from its first expense. A range ends today;
 * All also takes in expenses dated up to a year ahead.
 */
export function spendColumns(byDay: ReadonlyMap<string, DayTotal>, unit: ColumnUnit, window: DayWindow, now: Date): SpendColumns {
  const days = [...byDay.keys()].sort();
  const today = ymd(now);
  const start = window.start ?? days[0];
  if (days.length === 0 || start === undefined) return { columns: [], average: 0, clipped: false };
  const yearAhead = ymd(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()));
  const newest = days.filter((d) => d <= yearAhead).pop() ?? today;
  const end = window.end ?? (newest > today ? newest : today);

  const columns: SpendColumn[] = [];
  // Walk back from the end, so a stray expense from decades ago costs nothing.
  let to = end;
  while (to >= start && columns.length < MAX_COLUMNS) {
    const d = fromYmd(to);
    const first = unit === "week" ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - weekdayIndex(d)) : new Date(d.getFullYear(), d.getMonth(), 1);
    const from = ymd(first);
    columns.push({ from: from < start ? start : from, to, cents: 0, count: 0 });
    to = ymd(new Date(first.getFullYear(), first.getMonth(), first.getDate() - 1));
  }
  columns.reverse();
  let at = 0;
  let sum = 0;
  for (const day of days) {
    while (at < columns.length && columns[at]!.to < day) at++;
    const column = columns[at];
    if (!column || day < column.from) continue;
    const t = byDay.get(day)!;
    column.cents += t.cents;
    column.count += t.count;
    sum += t.cents;
  }
  return { columns, average: columns.length ? Math.round(sum / columns.length) : 0, clipped: columns.length > 0 && to >= start };
}

export interface TitleTotal {
  /** The title as you last wrote it. */
  title: string;
  cents: number;
  rows: ShareRow[];
}

/** What you spend on most, grouping expenses that share a title (case and spacing ignored). */
export function topTitles(rows: readonly ShareRow[], limit = 5): TitleTotal[] {
  const m = new Map<string, TitleTotal>();
  const newest = [...rows].sort((a, b) => b.day.localeCompare(a.day) || b.expense.createdAt.localeCompare(a.expense.createdAt));
  for (const r of newest) {
    const title = r.expense.description.trim().replace(/\s+/g, " ");
    const key = title.toLowerCase();
    const t = m.get(key) ?? { title: title || "Untitled", cents: 0, rows: [] };
    t.cents += r.cents;
    t.rows.push(r);
    m.set(key, t);
  }
  return [...m.values()].sort((a, b) => b.cents - a.cents || a.title.localeCompare(b.title)).slice(0, limit);
}

export interface MonthPace {
  /** Your share so far this calendar month. */
  soFar: number;
  /** Where the month ends at this rate; null in the first two days, or with nothing spent. */
  projected: number | null;
  /** Your share in the whole of last month. */
  lastMonth: number;
}

/** "On pace for ₹X this month": this month so far, stretched over the whole month. */
export function monthPace(rows: readonly ShareRow[], now: Date): MonthPace {
  const today = ymd(now);
  const month = today.slice(0, 7);
  const previous = ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
  let soFar = 0;
  let lastMonth = 0;
  for (const r of rows) {
    if (r.day.startsWith(month) && r.day <= today) soFar += r.cents;
    else if (r.day.startsWith(previous)) lastMonth += r.cents;
  }
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const projected = now.getDate() >= 3 && soFar > 0 ? Math.round((soFar / now.getDate()) * daysInMonth) : null;
  return { soFar, projected, lastMonth };
}
