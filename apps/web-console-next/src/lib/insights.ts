/**
 * The sums behind the Insights page (epic insights, CH-2). Everything here is
 * worked out on the phone from the expenses the app already loaded, in one
 * currency at a time: nothing is converted. Dependency-free so it is tested
 * on its own (tests/web-console-next/src/insights.test.ts).
 */
import type { SplitExpense, SplitExpenseCategory } from "@saas/contracts/splits";

export type InsightRange = "1M" | "3M" | "6M" | "1Y" | "All";

/** One expense you have a share in: the share, and the day it happened. */
export interface ShareRow {
  expense: SplitExpense;
  /** Your share, in cents. Always above zero. */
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

/** Your shares in one currency, leaving out deleted expenses and any `skip` rejects. */
export function shareRows(
  expenses: readonly SplitExpense[],
  me: string,
  currency: string,
  skip?: (e: SplitExpense) => boolean,
): ShareRow[] {
  const rows: ShareRow[] = [];
  for (const e of expenses) {
    if (e.deletedAt || e.currency !== currency || skip?.(e)) continue;
    const cents = e.shares.find((s) => s.userId === me)?.owedCents ?? 0;
    if (cents > 0) rows.push({ expense: e, cents, day: e.expenseDate.slice(0, 10) });
  }
  return rows;
}

/** The currencies you have a share in, most used first. */
export function shareCurrencies(expenses: readonly SplitExpense[], me: string): string[] {
  const counts = new Map<string, number>();
  for (const e of expenses) {
    if (e.deletedAt) continue;
    if ((e.shares.find((s) => s.userId === me)?.owedCents ?? 0) > 0) counts.set(e.currency, (counts.get(e.currency) ?? 0) + 1);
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

export function inWindow(day: string, w: DayWindow): boolean {
  return (w.start === null || day >= w.start) && (w.end === null || day <= w.end);
}

/** How many days a window spans, given the rows in it (All runs from the first row to today). */
export function windowDays(w: DayWindow, rows: readonly ShareRow[], now: Date): number {
  const end = w.end ?? ymd(now);
  const start = w.start ?? rows.reduce((m, r) => (r.day < m ? r.day : m), end);
  return Math.max(1, Math.round((fromYmd(end).getTime() - fromYmd(start).getTime()) / 86_400_000) + 1);
}

export interface CategoryTotal {
  category: SplitExpenseCategory;
  cents: number;
  count: number;
}

/** Your share by category, biggest first. */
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

/** Your share per day. */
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

/**
 * The last `weeks` weeks ending with the one `end` is in, as columns of seven
 * days, Monday first. Days after `end` are null.
 */
export function heatWeeks(end: Date, weeks: number): Array<Array<string | null>> {
  const last = ymd(end);
  const monday = new Date(end.getFullYear(), end.getMonth(), end.getDate() - weekdayIndex(end) - (weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = ymd(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + w * 7 + d));
      return day > last ? null : day;
    }),
  );
}

/**
 * Sorts amounts into `steps` shades by where they fall among the others
 * (quartiles for four steps), so one big day doesn't wash the rest out. Zero
 * is always 0; anything above zero is 1…steps.
 */
export function quantileLevels(values: readonly number[], steps = 4): (v: number) => number {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return () => 0;
  // Every day the same amount: one clear middle shade.
  if (sorted[0] === sorted[sorted.length - 1]) return (v) => (v > 0 ? Math.min(steps, 3) : 0);
  const cuts = Array.from({ length: steps - 1 }, (_, k) => sorted[Math.ceil(((k + 1) / steps) * sorted.length) - 1]!);
  return (v) => (v <= 0 ? 0 : 1 + cuts.filter((c) => c < v).length);
}

export interface HourPattern {
  /** `cells[weekday][hour]`, Monday first. */
  cells: DayTotal[][];
  /** Expenses counted: the ones added the day they happened. */
  used: number;
  /** Expenses looked at. */
  total: number;
}

/**
 * When you spend: weekday by hour. An expense only has a date, so the hour is
 * when it was added, and only expenses added on the day they happened count.
 * One typed in later, or imported, would only say when you did your bookkeeping.
 */
export function weekdayHour(rows: readonly ShareRow[]): HourPattern {
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ cents: 0, count: 0 })));
  let used = 0;
  for (const r of rows) {
    const added = new Date(r.expense.createdAt);
    if (Number.isNaN(added.getTime()) || ymd(added) !== r.day) continue;
    const cell = cells[weekdayIndex(added)]![added.getHours()]!;
    cell.cents += r.cents;
    cell.count += 1;
    used += 1;
  }
  return { cells, used, total: rows.length };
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
