"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { SplitBudget, SplitBudgetCategory, SplitExpense, SplitExpenseCategory, SplitExpenseFilters, SplitInsights, SplitInsightsQuery } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import {
  fromYmd,
  heatWeeks,
  quantileLevels,
  shareCurrencies,
  shareRows,
  weekdayIndex,
  ymd,
  type InsightRange,
  type ShareRow,
} from "@/lib/insights";
import {
  createInsightsSource,
  drillFilters,
  drillKey,
  drillRows,
  phoneFigures,
  queryKey,
  serverFigures,
  spanDays,
  tzMinutes,
  type Drill as DrillTarget,
  type TitleFigure,
} from "@/lib/insights-source";
import { CATEGORY_META, formatCents } from "@/lib/splits-format";
import { ChartSkeleton, Segmented } from "./charts/area-chart";
import { BudgetsSection } from "./budgets-section";
import { Donut } from "./charts/donut";
import { HeatGrid, HeatLegend, type HeatCell } from "./charts/heat-grid";
import { useStoredFlag } from "./home-insights";
import { CategoryTile, ROUND_BTN } from "./kit";

/**
 * Insights (epic insights, CH-2): where your share goes. A page that slides
 * in from Home, flat on the page background like the rest of SplitEco. One
 * currency at a time, never converted; every figure is your share, not the
 * bill's total.
 */

const PAGE = "fixed inset-0 z-[58] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]";
const SECTION = "px-5 pb-2 pt-7 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";

const slide = {
  initial: { x: "100%" },
  animate: { x: 0 },
  exit: { x: "100%" },
  transition: { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number] },
};

const RANGES = [["1M", "1M"], ["3M", "3M"], ["6M", "6M"], ["1Y", "1Y"], ["All", "All"]] as const;
const RANGE_WORDS: Record<InsightRange, string> = {
  "1M": "the last 30 days",
  "3M": "the last 3 months",
  "6M": "the last 6 months",
  "1Y": "the last 12 months",
  All: "all time",
};

/**
 * The donut's ring order and each category's own colour (tokens in sw-ui.tsx).
 * The order is fixed, so a category keeps its place and its neighbours stay
 * the pairs that were checked for colour-blind separation.
 */
const RING: SplitExpenseCategory[] = ["transport", "food", "groceries", "utilities", "entertainment", "lodging", "general"];
const catColor = (c: SplitExpenseCategory) => `var(--sw-cat-${RING.includes(c) ? c : "general"})`;
const catMeta = (c: SplitExpenseCategory) => CATEGORY_META[c] ?? CATEGORY_META.general;

const MAX_WEEKS = 26;
/** Up to this many weeks, the day grid is laid out as a calendar. */
const CALENDAR_WEEKS = 6;
const LIST_STEP = 6;
/** The most expenses one tap lists: the expense list's own cap. */
const DRILL_LIMIT = 250;

const dayLong = (day: string) => fromYmd(day).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const dayShort = (day: string) => fromYmd(day).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const hourWord = (h: number) => new Date(2024, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: "short" }));
const times = (n: number) => `${n} expense${n === 1 ? "" : "s"}`;
/** A share as a whole percent; a sliver reads "<1%", never "0%". */
const percent = (part: number, whole: number) => {
  const p = whole > 0 ? Math.round((part / whole) * 100) : 0;
  return part > 0 && p === 0 ? "<1%" : `${p}%`;
};

export function InsightsPage({
  me,
  expenses,
  loading,
  limit,
  primaryCurrency,
  personalGroupId,
  groupNames,
  loadInsights,
  loadExpenses,
  onBack,
  onExpense,
  budgets = null,
  onSaveBudget,
  onRemoveBudget,
}: {
  me: string;
  /**
   * The newest expenses across every group, at most `limit` of them. The
   * page adds these up itself only when the server's totals are not there.
   */
  expenses: SplitExpense[];
  loading: boolean;
  limit: number;
  /** CH-6: the totals added up on the server. Left out, or failing, the page works from `expenses`. */
  loadInsights?: (query: SplitInsightsQuery) => Promise<SplitInsights>;
  /** CH-6: the expenses behind a slice, a day or a title, however old. */
  loadExpenses?: (filters: SplitExpenseFilters & { limit?: number }) => Promise<SplitExpense[]>;
  primaryCurrency: string;
  personalGroupId: string | null;
  groupNames: ReadonlyMap<string, string>;
  onBack: () => void;
  onExpense: (e: SplitExpense) => void;
  /** BG-2: your monthly budgets, in any currency; null while they can't be loaded, which hides the section. */
  budgets?: readonly SplitBudget[] | null;
  onSaveBudget?: (budget: { category: SplitBudgetCategory; currency: string; limitCents: number }) => Promise<void>;
  onRemoveBudget?: (budget: { category: SplitBudgetCategory; currency: string }) => Promise<void>;
}) {
  const [now] = React.useState(() => new Date());
  const [range, setRange] = React.useState<InsightRange>("6M");
  const [withPersonal, setWithPersonal] = useStoredFlag("opensplit.curveIncludesPersonal", true);

  // CH-6: the server's totals. One failure and the page stays on its own sums until it is reopened.
  const [source] = React.useState(() => createInsightsSource(loadInsights));
  const [answer, setAnswer] = React.useState<{ key: string; data: SplitInsights } | null>(null);
  const [serverDown, setServerDown] = React.useState(() => source.down);

  const loadedCurrencies = React.useMemo(() => shareCurrencies(expenses, me), [expenses, me]);
  const currencies = !serverDown && answer ? answer.data.currencies : loadedCurrencies;
  const [pickedCurrency, setPickedCurrency] = React.useState<string | null>(null);
  const currency =
    pickedCurrency && currencies.includes(pickedCurrency)
      ? pickedCurrency
      : currencies.includes(primaryCurrency) || currencies.length === 0
        ? primaryCurrency
        : currencies[0]!;

  const isPersonal = React.useCallback(
    (e: SplitExpense) => (!!personalGroupId && e.groupId === personalGroupId) || (!e.groupId && e.shares.every((s) => s.userId === me)),
    [personalGroupId, me],
  );
  const loadedPersonal = React.useMemo(() => expenses.some((e) => !e.deletedAt && isPersonal(e)), [expenses, isPersonal]);
  const hasPersonal = loadedPersonal || (!serverDown && !!answer?.data.hasPersonal);

  const query = React.useMemo<SplitInsightsQuery>(
    () => ({ range, currency, tz: tzMinutes(now), personal: withPersonal }),
    [range, currency, now, withPersonal],
  );
  const key = queryKey(query);
  React.useEffect(() => {
    if (serverDown) return;
    let live = true;
    void source.fetch(query).then((data) => {
      if (!live) return;
      if (data) setAnswer({ key: queryKey(query), data });
      else setServerDown(true);
    });
    return () => {
      live = false;
    };
  }, [source, query, serverDown]);
  const server = !serverDown && answer?.key === key ? answer.data : null;
  /** Asked, not answered yet: the phone's sums stand in if the expenses are loaded. */
  const pending = !serverDown && !server;

  // The same figures from the loaded expenses: shown while the server is asked, and when it cannot answer.
  const phone = React.useMemo(() => phoneFigures(expenses, me, query, isPersonal, now), [expenses, me, query, isPersonal, now]);
  const fig = React.useMemo(() => (server ? serverFigures(server) : phone), [server, phone]);
  const window_ = fig.window;
  const total = fig.total;
  const days = spanDays(window_, fig.firstDay, now);
  const pace = fig.pace;
  // BG-2: budgets are worked out on the phone, from the loaded expenses, whichever figures the charts use.
  const budgetRows = React.useMemo(
    () => shareRows(expenses, me, currency, withPersonal ? undefined : isPersonal),
    [expenses, me, currency, withPersonal, isPersonal],
  );

  // What is selected, one thing at a time per chart; a new range or currency clears it.
  const [category, setCategory] = React.useState<SplitExpenseCategory | null>(null);
  const [day, setDay] = React.useState<string | null>(null);
  const [title, setTitle] = React.useState<string | null>(null);
  React.useEffect(() => {
    setCategory(null);
    setDay(null);
    setTitle(null);
  }, [range, currency, withPersonal]);

  // ── Categories ────────────────────────────────────────────────────────────
  const cats = fig.cats;
  const slices = RING.map((c) => ({ id: c, label: catMeta(c).label, value: cats.find((t) => t.category === c)?.cents ?? 0, color: catColor(c) }));
  const pickedCat = category ? (cats.find((t) => t.category === category) ?? null) : null;

  // ── Day by day ────────────────────────────────────────────────────────────
  const byDay = fig.byDay;
  const today = ymd(now);
  const firstDay = window_.start ?? (fig.firstDay !== null && fig.firstDay < today ? fig.firstDay : today);
  const weeksWanted = Math.ceil((weekdayIndex(fromYmd(firstDay)) + Math.round((fromYmd(today).getTime() - fromYmd(firstDay).getTime()) / 86_400_000) + 1) / 7);
  const weeks = Math.min(MAX_WEEKS, Math.max(5, weeksWanted));
  const grid = React.useMemo(() => {
    const cols = heatWeeks(now, weeks).map((col) => col.map((d) => (d && d >= firstDay ? d : null)));
    const shownDays = cols.flat().filter((d): d is string => !!d);
    const level = quantileLevels(shownDays.map((d) => byDay.get(d)?.cents ?? 0));
    const columns: Array<Array<HeatCell | null>> = cols.map((col) =>
      col.map((d) => {
        if (!d) return null;
        const t = byDay.get(d);
        return { id: d, level: level(t?.cents ?? 0), tip: t ? `${dayLong(d)} · ${formatCents(t.cents, currency)} · ${times(t.count)}` : `${dayLong(d)} · nothing spent` };
      }),
    );
    // A month's name over the first week that starts in it.
    const starts: Array<{ at: number; text: string }> = [];
    cols.forEach((col, i) => {
      const first = col.find((d): d is string => !!d);
      if (!first) return;
      const prev = i > 0 ? cols[i - 1]!.find((d): d is string => !!d) : undefined;
      if (!prev || prev.slice(0, 7) !== first.slice(0, 7)) starts.push({ at: i, text: fromYmd(first).toLocaleDateString(undefined, { month: "short" }) });
    });
    const monthLabels = starts
      .map((s, i) => ({ ...s, span: (starts[i + 1]?.at ?? cols.length) - s.at }))
      .filter((s) => s.span >= 3);
    // A few weeks read better as a calendar: a row per week, a column per weekday.
    const calendar = weeks <= CALENDAR_WEEKS;
    const layout = calendar
      ? {
          columns: Array.from({ length: 7 }, (_, d) => columns.map((week) => week[d] ?? null)),
          colLabels: WEEKDAYS.map((text, at) => ({ at, span: 1, text })),
          rowLabels: cols.map((col) => dayShort(col.find((d): d is string => !!d) ?? today)),
        }
      : { columns, colLabels: monthLabels, rowLabels: [WEEKDAYS[0]!, null, WEEKDAYS[2]!, null, WEEKDAYS[4]!, null, null] };
    const spent = shownDays.filter((d) => byDay.has(d));
    const busiest = spent.reduce<string | null>((m, d) => (!m || byDay.get(d)!.cents > byDay.get(m)!.cents ? d : m), null);
    const biggest = [...spent].sort((a, b) => byDay.get(b)!.cents - byDay.get(a)!.cents).slice(0, 3);
    return { ...layout, calendar, shown: shownDays.length, spent: spent.length, busiest, biggest };
  }, [now, weeks, firstDay, byDay, currency, today]);
  const clipped = weeksWanted > MAX_WEEKS;

  // ── Weekday × hour ────────────────────────────────────────────────────────
  const pattern = fig.pattern;
  const hourGrid = React.useMemo(() => {
    const level = quantileLevels(pattern.cells.flat().map((c) => c.cents));
    const columns: Array<Array<HeatCell | null>> = Array.from({ length: 24 }, (_, h) =>
      pattern.cells.map((week, d) => {
        const c = week[h]!;
        const when = `${WEEKDAYS[d]} ${hourWord(h)}`;
        return { id: `${d}-${h}`, level: level(c.cents), tip: c.count ? `${when} · ${formatCents(c.cents, currency)} · ${times(c.count)}` : `${when} · nothing` };
      }),
    );
    let peak: { d: number; h: number; cents: number } | null = null;
    pattern.cells.forEach((week, d) => week.forEach((c, h) => { if (c.cents > (peak?.cents ?? 0)) peak = { d, h, cents: c.cents }; }));
    return { columns, peak: peak as { d: number; h: number; cents: number } | null };
  }, [pattern, currency]);

  // ── Top expenses ──────────────────────────────────────────────────────────
  const tops = fig.tops;
  const topMax = tops[0]?.cents ?? 1;

  // The app loads only the newest `limit` expenses; when the page is adding those up
  // itself, say so if the range reaches past them. The server's totals have no such limit.
  const oldestLoaded = expenses.length >= limit ? expenses.reduce((m, e) => (e.expenseDate.slice(0, 10) < m ? e.expenseDate.slice(0, 10) : m), today) : null;
  const cutShort = serverDown && oldestLoaded !== null && (window_.start === null || window_.start < oldestLoaded);

  // ── The expenses behind what was tapped ───────────────────────────────────
  // With the server's totals they are fetched on tap (they may be older than
  // anything loaded); otherwise they are the phone's own rows.
  const fetchDrill = React.useCallback(
    async (d: DrillTarget): Promise<ShareRow[]> => {
      if (!server || !loadExpenses) return drillRows(d, phone.rows);
      try {
        return shareRows(await loadExpenses({ ...drillFilters(d, server.window, query), limit: DRILL_LIMIT }), me, query.currency);
      } catch {
        return drillRows(d, phone.rows);
      }
    },
    [server, loadExpenses, phone, query, me],
  );
  // Lists are re-read when the range changes, and when the figures change hands.
  const drillScope = `${key}|${server ? "server" : `phone:${expenses.length}`}`;
  const categoryRows = useDrillRows(category ? { kind: "category", category } : null, drillScope, fetchDrill);
  const dayRows = useDrillRows(day ? { kind: "day", day } : null, drillScope, fetchDrill);
  const titleRows = useDrillRows(title !== null ? { kind: "title", key: title } : null, drillScope, fetchDrill);
  /** A title used once opens its expense; one used more opens its list. */
  const openTitle = (t: TitleFigure) => {
    if (t.count > 1) return setTitle(title === t.key ? null : t.key);
    void fetchDrill({ kind: "title", key: t.key }).then((found) => found[0] && onExpense(found[0].expense));
  };

  const expenseRow = (r: ShareRow) => (
    <li key={r.expense.id}>
      <button
        type="button"
        onClick={() => onExpense(r.expense)}
        className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-5 py-2.5 text-left transition-colors hover:bg-[var(--sw-bg-2)]"
      >
        <CategoryTile category={r.expense.category} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold">{r.expense.description || "Untitled"}</span>
          <span className="block truncate text-[13px] text-[var(--sw-muted)]">
            {dayShort(r.day)}
            {r.expense.groupId && groupNames.get(r.expense.groupId) ? ` · ${groupNames.get(r.expense.groupId)}` : ""}
          </span>
        </span>
        <span className="shrink-0 text-[15px] tabular-nums">{formatCents(r.cents, currency)}</span>
        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--sw-muted)]" />
      </button>
    </li>
  );

  return (
    <motion.div {...slide} className={PAGE} role="dialog" aria-label="Insights">
      <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
        <button type="button" aria-label="Back" onClick={onBack} className={ROUND_BTN}>
          <ChevronLeft className="h-6 w-6" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[20px] font-bold">Insights</h2>
          <p className="truncate text-[15px] text-[var(--sw-muted)]">Your share of every expense</p>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+40px)]">
        <div className="mx-auto w-full max-w-[560px]">
          {/* Filters: one row, above everything they change. */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-4">
            <Segmented id="insights" options={RANGES} value={range} onChange={setRange} />
            {currencies.length > 1 && (
              <label className="flex items-center gap-1.5 text-[13px] text-[var(--sw-muted)]">
                Currency
                <select
                  value={currency}
                  onChange={(e) => setPickedCurrency(e.target.value)}
                  className="rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2.5 py-1 text-[13px] font-bold text-[var(--sw-fg)]"
                >
                  {currencies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {hasPersonal && (
            <button
              type="button"
              role="switch"
              aria-checked={withPersonal}
              onClick={() => setWithPersonal(!withPersonal)}
              className="mx-5 mt-2 flex items-center gap-1.5 py-1 text-[13px] text-[var(--sw-muted)]"
            >
              <span className={cn("h-3.5 w-3.5 rounded-[3px] border", withPersonal ? "border-[var(--sw-teal)] bg-[var(--sw-teal)]" : "border-[var(--sw-line-strong)]")} />
              Include Personal
            </button>
          )}

          {!server && ((loading && expenses.length === 0) || (pending && fig.allCount === 0)) ? (
            <div className="px-5 pt-6">
              <ChartSkeleton height={168} />
              <ChartSkeleton height={110} />
            </div>
          ) : fig.allCount === 0 ? (
            <div className="px-8 pt-16 text-center">
              <p className="text-[40px]" aria-hidden>📊</p>
              <p className="mt-2 text-[17px] font-bold">Nothing to chart yet</p>
              <p className="mt-1 text-[15px] text-[var(--sw-muted)]">Add an expense and this page shows where your share goes.</p>
            </div>
          ) : (
            <>
              {/* Headline: the range's total, then this month's pace. */}
              <div className="px-5 pt-6">
                <p className="text-[13px] text-[var(--sw-muted)]">Your share, {RANGE_WORDS[range]}</p>
                <p className="mt-1 text-[34px] font-bold leading-none tracking-[-0.02em] tabular-nums">{formatCents(total, currency)}</p>
                <p className="mt-1.5 text-[13px] text-[var(--sw-muted)]">
                  {fig.count === 0 ? "No expenses in this range" : `${times(fig.count)} · ${formatCents(Math.round(total / days), currency)} a day`}
                </p>
              </div>
              {(pace.soFar > 0 || pace.lastMonth > 0) && (
                <div className="mx-5 mt-5 rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3">
                  <p className="text-[15px]">
                    {pace.projected !== null ? (
                      <>
                        On pace for <b className="tabular-nums">{formatCents(pace.projected, currency)}</b> this month
                      </>
                    ) : (
                      <>
                        <b className="tabular-nums">{formatCents(pace.soFar, currency)}</b> so far this month
                      </>
                    )}
                  </p>
                  <p className="mt-0.5 text-[13px] text-[var(--sw-muted)]">
                    {pace.projected !== null && `${formatCents(pace.soFar, currency)} so far · `}
                    {pace.lastMonth > 0 ? `${formatCents(pace.lastMonth, currency)} last month` : "nothing last month"}
                  </p>
                </div>
              )}
              {cutShort && oldestLoaded && (
                <p className="px-5 pt-3 text-[13px] text-[var(--sw-muted)]">
                  Counts your newest {limit} expenses, back to {dayShort(oldestLoaded)}. Older ones aren&apos;t in these figures yet.
                </p>
              )}
              {/* Budgets: this calendar month, whatever the range above says. */}
              {budgets && onSaveBudget && onRemoveBudget && !(loading && expenses.length === 0) && (
                <BudgetsSection
                  budgets={budgets}
                  rows={budgetRows}
                  currency={currency}
                  now={now}
                  onSave={(category, limitCents) => onSaveBudget({ category, currency, limitCents })}
                  onRemove={(category) => onRemoveBudget({ category, currency })}
                />
              )}

              {fig.count === 0 ? (
                <p className="px-5 pt-10 text-center text-[15px] text-[var(--sw-muted)]">Pick a longer range to see more.</p>
              ) : (
                <>
                  {/* Where it goes */}
                  <h3 className={SECTION}>Where it goes</h3>
                  <div className="flex justify-center px-5 pt-1">
                    <Donut slices={slices} selected={category} onSelect={(id) => setCategory(id as SplitExpenseCategory | null)}>
                      <p className="max-w-full truncate text-[13px] text-[var(--sw-muted)]">{pickedCat ? catMeta(pickedCat.category).label : "Total"}</p>
                      <p className="max-w-full truncate text-[17px] font-bold tabular-nums">{formatCents(pickedCat ? pickedCat.cents : total, currency)}</p>
                      {pickedCat && <p className="text-[13px] text-[var(--sw-muted)]">{percent(pickedCat.cents, total)}</p>}
                    </Donut>
                  </div>
                  <ul className="mt-4 border-t border-[var(--sw-line)]">
                    {cats.map((t) => {
                      const on = category === t.category;
                      return (
                        <li key={t.category}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => setCategory(on ? null : t.category)}
                            className={cn(
                              "flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-5 py-3 text-left transition-colors hover:bg-[var(--sw-bg-2)]",
                              on && "bg-[var(--sw-bg-2)]",
                              category && !on && "opacity-60",
                            )}
                          >
                            <span className="h-3 w-3 shrink-0 rounded-[3px]" style={{ background: catColor(t.category) }} aria-hidden />
                            <span className="min-w-0 flex-1 truncate text-[15px]">
                              <span className={on ? "font-bold" : ""}>{catMeta(t.category).label}</span>
                              <span className="text-[var(--sw-muted)]"> · {times(t.count)}</span>
                            </span>
                            <span className="shrink-0 text-[15px] font-bold tabular-nums">{formatCents(t.cents, currency)}</span>
                            <span className="w-10 shrink-0 text-right text-[13px] tabular-nums text-[var(--sw-muted)]">{percent(t.cents, total)}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {pickedCat && (
                    <Drill
                      heading={`${catMeta(pickedCat.category).label} · ${times(pickedCat.count)}`}
                      rows={categoryRows}
                      onClear={() => setCategory(null)}
                      row={expenseRow}
                    />
                  )}

                  {/* Day by day */}
                  <h3 className={SECTION}>Day by day{clipped ? ` · last ${MAX_WEEKS} weeks` : ""}</h3>
                  <div className="px-5 pt-1">
                    <HeatGrid
                      columns={grid.columns}
                      rowLabels={grid.rowLabels}
                      colLabels={grid.colLabels}
                      selected={day}
                      onSelect={(id) => setDay(id === day ? null : id)}
                      maxCell={grid.calendar ? 40 : 22}
                      label={`Your share day by day: you spent on ${grid.spent} of ${grid.shown} days${grid.busiest ? `, most on ${dayLong(grid.busiest)}` : ""}.`}
                    />
                    <div className="mt-2 flex items-start justify-between gap-3">
                      <p className="text-[13px] text-[var(--sw-muted)]">
                        Spent on {grid.spent} of {grid.shown} days
                      </p>
                      <HeatLegend />
                    </div>
                  </div>
                  {grid.biggest.length > 0 && (
                    <div className="flex flex-wrap gap-2 px-5 pt-3">
                      {grid.biggest.map((d) => (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={day === d}
                          onClick={() => setDay(day === d ? null : d)}
                          className={cn(
                            "rounded-full border px-3 py-1.5 text-[13px] tabular-nums",
                            day === d ? "border-[var(--sw-teal)] bg-[var(--sw-tint)] font-bold" : "border-[var(--sw-line-strong)]",
                          )}
                        >
                          {dayShort(d)} · {formatCents(byDay.get(d)!.cents, currency)}
                        </button>
                      ))}
                    </div>
                  )}
                  {day && (
                    <Drill
                      heading={`${dayLong(day)} · ${byDay.get(day) ? formatCents(byDay.get(day)!.cents, currency) : "nothing spent"}`}
                      rows={dayRows}
                      onClear={() => setDay(null)}
                      row={expenseRow}
                    />
                  )}

                  {/* When you spend */}
                  <h3 className={SECTION}>When you spend</h3>
                  <div className="px-5 pt-1">
                    {pattern.used === 0 ? (
                      <p className="text-[15px] text-[var(--sw-muted)]">
                        Add expenses on the day they happen and this shows which days and hours you spend most.
                      </p>
                    ) : (
                      <>
                        <HeatGrid
                          columns={hourGrid.columns}
                          rowLabels={[WEEKDAYS[0]!, null, WEEKDAYS[2]!, null, WEEKDAYS[4]!, null, WEEKDAYS[6]!]}
                          colLabels={[0, 6, 12, 18].map((h) => ({ at: h, span: 6, text: hourWord(h) }))}
                          maxCell={18}
                          label={
                            hourGrid.peak
                              ? `Your share by weekday and hour: most around ${WEEKDAYS[hourGrid.peak.d]} ${hourWord(hourGrid.peak.h)}.`
                              : "Your share by weekday and hour."
                          }
                        />
                        <div className="mt-2 flex items-start justify-between gap-3">
                          <p className="text-[13px] text-[var(--sw-muted)]">
                            {hourGrid.peak ? `Most around ${WEEKDAYS[hourGrid.peak.d]} ${hourWord(hourGrid.peak.h)}` : ""}
                          </p>
                          <HeatLegend />
                        </div>
                        <p className="mt-1 text-[13px] text-[var(--sw-muted)]">
                          From {pattern.used} of {times(pattern.total)}: the ones added on the day they happened.
                        </p>
                      </>
                    )}
                  </div>

                  {/* Top expenses */}
                  <h3 className={SECTION}>Top expenses</h3>
                  <ul className="border-t border-[var(--sw-line)]">
                    {tops.map((t) => {
                      const open = title === t.key;
                      return (
                        <li key={t.key} className="border-b border-[var(--sw-line)]">
                          <button
                            type="button"
                            aria-expanded={t.count > 1 ? open : undefined}
                            onClick={() => openTitle(t)}
                            className="block w-full px-5 py-3 text-left transition-colors hover:bg-[var(--sw-bg-2)]"
                          >
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0 truncate text-[15px] font-bold">{t.title}</span>
                              <span className="shrink-0 text-[15px] font-bold tabular-nums">{formatCents(t.cents, currency)}</span>
                            </span>
                            <span className="mt-1.5 flex items-center gap-3">
                              <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--sw-bg-3)]">
                                <span className="block h-full rounded-full bg-[var(--sw-teal)]" style={{ width: `${Math.max(2, (t.cents / topMax) * 100)}%` }} />
                              </span>
                              <span className="w-16 shrink-0 text-right text-[13px] text-[var(--sw-muted)]">{t.count === 1 ? dayShort(t.lastDay) : `${t.count} times`}</span>
                            </span>
                          </button>
                          {open &&
                            (titleRows ? (
                              <ul className="border-t border-[var(--sw-line)] bg-[var(--sw-bg-2)]">{titleRows.map(expenseRow)}</ul>
                            ) : (
                              <p className="border-t border-[var(--sw-line)] bg-[var(--sw-bg-2)] px-5 py-3 text-[15px] text-[var(--sw-muted)]">Loading…</p>
                            ))}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
}

/**
 * The rows behind what was tapped: null while they load. `scope` is the
 * range, currency and Personal setting they belong to.
 */
function useDrillRows(target: DrillTarget | null, scope: string, fetch: (d: DrillTarget) => Promise<ShareRow[]>): ShareRow[] | null {
  const id = target ? `${scope}|${drillKey(target)}` : null;
  const [got, setGot] = React.useState<{ id: string; rows: ShareRow[] } | null>(null);
  const latest = React.useRef({ target, fetch });
  latest.current = { target, fetch };
  React.useEffect(() => {
    const { target: t, fetch: f } = latest.current;
    if (!id || !t) return;
    let live = true;
    void f(t).then((rows) => {
      if (live) setGot({ id, rows });
    });
    return () => {
      live = false;
    };
  }, [id]);
  return id && got?.id === id ? got.rows : null;
}

/** The expenses behind whatever was tapped in a chart, a few at a time. */
function Drill({
  heading,
  rows,
  onClear,
  row,
}: {
  heading: string;
  /** Null while they load. */
  rows: ShareRow[] | null;
  onClear: () => void;
  row: (r: ShareRow) => React.ReactNode;
}) {
  const [shown, setShown] = React.useState(LIST_STEP);
  React.useEffect(() => setShown(LIST_STEP), [heading]);
  const sorted = [...(rows ?? [])].sort((a, b) => b.cents - a.cents);
  return (
    <div className="mt-3 border-t border-[var(--sw-line)] bg-[var(--sw-bg-2)]">
      <div className="flex items-center justify-between gap-3 py-1 pl-5 pr-3">
        <p className="min-w-0 truncate text-[13px] font-bold">{heading}</p>
        <button type="button" aria-label="Clear" onClick={onClear} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--sw-muted)]">
          <X className="h-4 w-4" />
        </button>
      </div>
      {sorted.length === 0 ? (
        <p className="px-5 pb-3 text-[15px] text-[var(--sw-muted)]">{rows ? "No expenses." : "Loading…"}</p>
      ) : (
        <ul className="border-t border-[var(--sw-line)]">{sorted.slice(0, shown).map(row)}</ul>
      )}
      {sorted.length > shown && (
        <button type="button" onClick={() => setShown(shown + LIST_STEP * 3)} className="block w-full px-5 py-3 text-left text-[15px] font-bold text-[var(--sw-link)]">
          Show {Math.min(LIST_STEP * 3, sorted.length - shown)} more
        </button>
      )}
    </div>
  );
}
