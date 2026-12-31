"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, ChevronRight, Equal, SlidersHorizontal, X } from "lucide-react";
import type { SplitExpense, SplitExpenseCategory, SplitExpenseFilters, SplitInsights, SplitInsightsQuery } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import {
  MAX_COLUMNS,
  columnUnit,
  fromYmd,
  isPersonalExpense,
  previousWords,
  shareCurrencies,
  shareRows,
  spendColumns,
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
  tzMinutes,
  type Drill as DrillTarget,
} from "@/lib/insights-source";
import { CATEGORY_META, formatCents, formatShort } from "@/lib/splits-format";
import { ChartSkeleton, Segmented } from "./charts/area-chart";
import { Columns } from "./charts/columns";
import { Donut } from "./charts/donut";
import { useStoredFlag } from "./home-insights";
import { InsightsFilterSheet, NO_FILTERS, type FilterOption, type InsightsFilters } from "./insights-filters";
import { CategoryTile, BackIcon, PatternAvatar, ROUND_BTN } from "./kit";

/**
 * Insights (epic insights, CH-2 and CH-7): where the money goes. A page that
 * slides in from Home, flat on the page background like the rest of SplitEco.
 * The filters sit in one sheet (IV-2), with a chip for each that is set, and
 * every figure follows them. One currency at a time, never converted; figures
 * are your share unless "Whole bills" is chosen.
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

const LIST_STEP = 6;
/** Rows of a section before "See all". */
const FIRST_CATEGORIES = 4;
const FIRST_ROWS = 3;
const FIRST_LARGEST = 5;
/** The most expenses one tap lists: the expense list's own cap. */
const DRILL_LIMIT = 250;

const dayShort = (day: string) => fromYmd(day).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const monthShort = (day: string) => fromYmd(day).toLocaleDateString(undefined, { month: "short" });
const monthLong = (day: string) => fromYmd(day).toLocaleDateString(undefined, { month: "long", year: "numeric" });
const times = (n: number) => `${n} expense${n === 1 ? "" : "s"}`;
/** A share as a whole percent; a sliver reads "<1%", never "0%". */
const percent = (part: number, whole: number) => {
  const p = whole > 0 ? Math.round((part / whole) * 100) : 0;
  return part > 0 && p === 0 ? "<1%" : `${p}%`;
};
/** On a grey panel the muted grey falls under 4.5:1, so the darker one stands in. */
const ON_GREY = "bg-[var(--sw-bg-2)] [--sw-muted:var(--sw-fg-2)]";

export function InsightsPage({
  me,
  expenses,
  loading,
  limit,
  primaryCurrency,
  personalGroupId,
  groupNames,
  personNames,
  start,
  loadInsights,
  loadExpenses,
  onBack,
  onExpense,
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
  personNames: ReadonlyMap<string, string>;
  /** Where it opens: from the quick look on the last 30 days, from a group on that group. */
  start?: { range?: InsightRange; groupId?: string; category?: SplitExpenseCategory } | null;
  onBack: () => void;
  onExpense: (e: SplitExpense) => void;
}) {
  const [now] = React.useState(() => new Date());
  const [range, setRange] = React.useState<InsightRange>(start?.range ?? "6M");
  const [withPersonal, setWithPersonal] = useStoredFlag("opensplit.curveIncludesPersonal", true);

  // CH-6: the server's totals. One failure and the page stays on its own sums until it is reopened.
  const [source] = React.useState(() => createInsightsSource(loadInsights));
  const [answer, setAnswer] = React.useState<{ key: string; data: SplitInsights } | null>(null);
  const [serverDown, setServerDown] = React.useState(() => source.down);

  // The filters. Choosing Personal as the group overrides "Include Personal".
  const [filters, setFilters] = React.useState<InsightsFilters>({ ...NO_FILTERS, groupId: start?.groupId ?? null, category: start?.category ?? null });
  const { groupId, personId, category, basis } = filters;
  const narrow = (f: Partial<InsightsFilters>) => setFilters((was) => ({ ...was, ...f }));
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  const loadedCurrencies = React.useMemo(() => shareCurrencies(expenses, me, basis), [expenses, me, basis]);
  const currencies = !serverDown && answer ? answer.data.currencies : loadedCurrencies;
  const [pickedCurrency, setPickedCurrency] = React.useState<string | null>(null);
  const currency =
    pickedCurrency && currencies.includes(pickedCurrency)
      ? pickedCurrency
      : currencies.includes(primaryCurrency) || currencies.length === 0
        ? primaryCurrency
        : currencies[0]!;

  const isPersonal = React.useCallback((e: SplitExpense) => isPersonalExpense(e, me, personalGroupId), [personalGroupId, me]);
  const loadedPersonal = React.useMemo(() => expenses.some((e) => !e.deletedAt && isPersonal(e)), [expenses, isPersonal]);
  const hasPersonal = loadedPersonal || (!serverDown && !!answer?.data.hasPersonal);

  const query = React.useMemo<SplitInsightsQuery>(
    () => ({
      range,
      currency,
      tz: tzMinutes(now),
      personal: !!groupId || withPersonal,
      basis,
      ...(groupId ? { groupId } : {}),
      ...(category ? { category } : {}),
      ...(personId ? { personId } : {}),
      totals: ["groups", "people"],
    }),
    [range, currency, now, withPersonal, basis, groupId, category, personId],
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
  // The app loads only the newest `limit` of them.
  const loadedFrom = React.useMemo(
    () => (expenses.length >= limit ? expenses.reduce((m, e) => (e.expenseDate.slice(0, 10) < m ? e.expenseDate.slice(0, 10) : m), ymd(now)) : null),
    [expenses, limit, now],
  );
  const phone = React.useMemo(
    () => phoneFigures(expenses, me, query, isPersonal, now, { personalGroupId, loadedFrom }),
    [expenses, me, query, isPersonal, now, personalGroupId, loadedFrom],
  );
  const fig = React.useMemo(() => (server ? serverFigures(server) : phone), [server, phone]);
  const { total, cats, previous } = fig;
  // Whether the loaded list misses part of the range: the server's totals have no such limit.
  const partial = loadedFrom !== null && (fig.window.start === null || fig.window.start < loadedFrom);
  const cutShort = serverDown && partial;

  // What is open under a chart; new filters close it.
  const [span, setSpan] = React.useState<string | null>(null);
  const [all, setAll] = React.useState<{ cats?: boolean; groups?: boolean; people?: boolean }>({});
  const [largestShown, setLargestShown] = React.useState(FIRST_LARGEST);
  React.useEffect(() => {
    setSpan(null);
    setAll({});
    setLargestShown(FIRST_LARGEST);
  }, [key]);

  // ── Categories ────────────────────────────────────────────────────────────
  const slices = RING.map((c) => ({ id: c, label: catMeta(c).label, value: cats.find((t) => t.category === c)?.cents ?? 0, color: catColor(c) }));
  const inRing = formatShort(total, currency, 12);
  const catsTotal = cats.reduce((a, t) => a + t.cents, 0);
  const pickCategory = (c: string | null) => narrow({ category: c as SplitExpenseCategory | null });

  // ── Over time ─────────────────────────────────────────────────────────────
  const unit = columnUnit(range);
  const over = React.useMemo(() => spendColumns(fig.byDay, unit, fig.window, now), [fig, unit, now]);
  const columns = over.columns.map((c) => ({
    id: c.from,
    label: unit === "week" ? dayShort(c.from) : monthShort(c.from),
    title: unit === "month" ? monthLong(c.from) : c.from === c.to ? dayShort(c.from) : `${dayShort(c.from)} – ${dayShort(c.to)}`,
    value: c.cents,
  }));
  const openSpan = over.columns.find((c) => c.from === span) ?? null;

  // ── In words ──────────────────────────────────────────────────────────────
  const personName = (id: string) => personNames.get(id) ?? "Someone";
  // Personal has a fixed id on the server, also before the space itself exists.
  const isPersonalId = (id: string) => id === personalGroupId || id.startsWith("grp_personal_");
  const nameOfGroup = (id: string) => groupNames.get(id) ?? (isPersonalId(id) ? "Personal" : null);
  const groupName = groupId ? (nameOfGroup(groupId) ?? "this group") : null;
  const scope = `${category ? ` on ${catMeta(category).label}` : ""}${groupName ? ` in ${groupName}` : ""}${personId ? ` with ${personName(personId)}` : ""}`;
  const chips: Array<{ id: string; label: string; clear: () => void }> = [
    ...(groupName ? [{ id: "group", label: groupName, clear: () => narrow({ groupId: null }) }] : []),
    ...(personId ? [{ id: "person", label: personName(personId), clear: () => narrow({ personId: null }) }] : []),
    ...(category ? [{ id: "category", label: catMeta(category).label, clear: () => narrow({ category: null }) }] : []),
    ...(basis === "total" ? [{ id: "basis", label: "Whole bills", clear: () => narrow({ basis: "share" }) }] : []),
    ...(hasPersonal && !withPersonal && !groupId ? [{ id: "personal", label: "Without Personal", clear: () => setWithPersonal(true) }] : []),
  ];
  const filtered = !!groupId || !!personId || !!category || basis !== "share";
  const clearFilters = () => setFilters(NO_FILTERS);
  const spentOn = (list: ReadonlyArray<{ id: string | null; cents: number }>, id: string) => list.find((x) => x.id === id)?.cents ?? 0;
  const groupSums = fig.groups.map((g) => ({ ...g, id: g.groupId }));
  const peopleSums = fig.people.map((p) => ({ ...p, id: p.userId }));
  const groupOptions: FilterOption[] = [...groupNames].map(([id, name]) => ({ id, name, cents: spentOn(groupSums, id) }));
  const peopleOptions: FilterOption[] = [...personNames]
    .filter(([id]) => id !== me)
    .map(([id, name]) => ({ id, name, cents: spentOn(peopleSums, id) }));
  // How many days the total is spread over: a range that hasn't ended counts to today, All from the first expense.
  const firstDay = fig.window.start ?? fig.firstDay;
  const spread = firstDay ? Math.max(1, Math.round((fromYmd(fig.window.end ?? ymd(now)).getTime() - fromYmd(firstDay).getTime()) / 86_400_000) + 1) : 1;

  // ── The expenses behind what was tapped ───────────────────────────────────
  // With the server's totals they are fetched on tap (they may be older than
  // anything loaded); otherwise they are the phone's own rows.
  const fetchDrill = React.useCallback(
    async (d: DrillTarget): Promise<ShareRow[]> => {
      if (!server || !loadExpenses) return drillRows(d, phone.rows);
      try {
        return shareRows(await loadExpenses({ ...drillFilters(d, server.window, query), limit: DRILL_LIMIT }), me, query.currency, undefined, query.basis);
      } catch {
        return drillRows(d, phone.rows);
      }
    },
    [server, loadExpenses, phone, query, me],
  );
  // Lists are re-read when the filters change, and when the figures change hands.
  const drillScope = `${key}|${server ? "server" : `phone:${expenses.length}`}`;
  const spanRows = useDrillRows(openSpan ? { kind: "span", from: openSpan.from, to: openSpan.to } : null, drillScope, fetchDrill);
  const largest = useDrillRows({ kind: "largest" }, drillScope, fetchDrill);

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

  const ring = (
    <>
              {/* Where it goes: the ring, and the same figures as a list. Every category stays, so another can be tapped. */}
              {cats.length > 0 && (
                <>
                <h3 className={SECTION}>By category</h3>
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-4 px-5 pt-1">
                  <Donut slices={slices} selected={category} onSelect={pickCategory} size={148}>
                    <p className="max-w-full truncate text-[13px] text-[var(--sw-muted)]">{category ? catMeta(category).label : "Total"}</p>
                    <p className={cn("whitespace-nowrap font-bold", inRing.length > 9 ? "text-[13px]" : "text-[15px]")}>{inRing}</p>
                  </Donut>
                  <ul aria-label="By category" className="min-w-fit flex-1">
                    {(all.cats ? cats : firstWith(cats, FIRST_CATEGORIES, (t) => t.category === category)).map((t) => {
                      const on = category === t.category;
                      return (
                        <li key={t.category}>
                          <button
                            type="button"
                            aria-pressed={on}
                            aria-label={`${catMeta(t.category).label}: ${formatCents(t.cents, currency)}, ${percent(t.cents, catsTotal)}`}
                            onClick={() => pickCategory(on ? null : t.category)}
                            className={cn("flex min-h-8 w-full items-center gap-2 rounded-lg px-1.5 text-left text-[13px] transition-colors", on && ON_GREY)}
                          >
                            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: catColor(t.category) }} aria-hidden />
                            <span className={cn("flex-1 whitespace-nowrap", on && "font-bold")}>{catMeta(t.category).label}</span>
                            <span className="whitespace-nowrap text-right font-bold">{formatShort(t.cents, currency)}</span>
                            <span className="w-8 shrink-0 text-right text-[var(--sw-muted)]">{percent(t.cents, catsTotal)}</span>
                          </button>
                        </li>
                      );
                    })}
                    {!all.cats && cats.length > FIRST_CATEGORIES && (
                      <li>
                        <SeeAll n={cats.length} what="categories" onClick={() => setAll((a) => ({ ...a, cats: true }))} small />
                      </li>
                    )}
                  </ul>
                </div>
                </>
              )}
    </>
  );

  return (
    <motion.div {...slide} className={PAGE} role="dialog" aria-label="Insights">
      <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,calc(env(safe-area-inset-top)_+_4px))]">
        <button type="button" aria-label="Back" onClick={onBack} className={ROUND_BTN}>
          <BackIcon />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[20px] font-bold">Insights</h2>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+40px)]">
        <div className="mx-auto w-full max-w-[560px]">
          <div className="px-5 pt-4">
            <Segmented id="insights" options={RANGES} value={range} onChange={setRange} />
          </div>
          {/* What it is narrowed to, above everything that follows it. Chips wrap; tapping one clears it. */}
          <div className="flex flex-wrap items-center gap-2 px-5 pt-3">
            <button
              type="button"
              onClick={() => setFiltersOpen(true)}
              aria-haspopup="dialog"
              className="flex h-11 items-center gap-2 rounded-full border border-[var(--sw-line-strong)] px-4 text-[15px] font-bold"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden /> Filters
            </button>
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={c.clear}
                aria-label={`Clear ${c.label}`}
                className="flex h-11 max-w-full items-center gap-1.5 rounded-full bg-[var(--sw-tint)] pl-4 pr-3 text-[15px] font-bold"
              >
                <span className="truncate">{c.label}</span>
                <X className="h-4 w-4 shrink-0 opacity-70" aria-hidden />
              </button>
            ))}
            {chips.length === 0 && <span className="text-[13px] text-[var(--sw-muted)]">Nothing filtered</span>}
          </div>

          {!server && ((loading && expenses.length === 0) || (pending && fig.allCount === 0)) ? (
            <div className="px-5 pt-6">
              <ChartSkeleton height={168} />
              <ChartSkeleton height={132} />
            </div>
          ) : fig.allCount === 0 ? (
            <div className="px-8 pt-16 text-center">
              <p className="text-[40px]" aria-hidden>📊</p>
              <p className="mt-2 text-[17px] font-bold">Nothing to chart yet</p>
              <p className="mt-1 text-[15px] text-[var(--sw-muted)]">Add an expense and this page shows where your money goes.</p>
            </div>
          ) : (
            // While the server is asked, sums from a list that doesn't reach back far enough are only a placeholder.
            <div aria-busy={pending} className={cn("transition-opacity motion-reduce:transition-none", pending && partial && "opacity-50")}>
              <div className="px-5 pt-6">
                <p className="text-[13px] text-[var(--sw-muted)]">
                  {basis === "total" ? "Whole bills" : "Your share"}
                  {scope}, {RANGE_WORDS[range]}
                </p>
                <p className="mt-1 text-[34px] font-bold leading-none tracking-[-0.02em]">{formatCents(total, currency)}</p>
                {previous && <Comparison total={total} previous={previous.total} words={previousWords(range, previous, now)} currency={currency} />}
                {fig.count > 0 && (
                  <p className="mt-1.5 text-[13px] text-[var(--sw-muted)]">
                    {times(fig.count)} · {formatShort(Math.round(total / spread), currency)} a day
                  </p>
                )}
              </div>
              {cutShort && loadedFrom && (
                <p className="px-5 pt-3 text-[13px] text-[var(--sw-muted)]">
                  Counts your newest {limit} expenses, back to {dayShort(loadedFrom)}. Older ones aren&apos;t in these figures yet.
                </p>
              )}

              {fig.count === 0 ? (
                <>
                <div className="px-5 pt-10 text-center">
                  <p className="text-[15px] text-[var(--sw-muted)]">
                    No {currency} expenses{filtered ? " match these filters" : ""}
                    {range === "All" ? "." : ` in ${RANGE_WORDS[range]}. Try a longer range.`}
                  </p>
                  {filtered && (
                    <button type="button" onClick={clearFilters} className="mt-2 px-3 py-2 text-[15px] font-bold text-[var(--sw-link)]">
                      Clear filters
                    </button>
                  )}
                </div>
                {ring}
                </>
              ) : (
                <>
                  <h3 className={SECTION}>
                    {unit === "week" ? "By week" : "By month"}
                    {over.clipped ? ` · last ${MAX_COLUMNS / 12} years` : ""}
                  </h3>
                  <div className="px-5">
                    <Columns
                      data={columns}
                      average={over.average}
                      selected={span}
                      onSelect={setSpan}
                      format={(v) => formatCents(v, currency)}
                      formatShort={(v) => formatShort(v, currency)}
                      label={`${basis === "total" ? "Whole bills" : "Your share"} by ${unit}, ${formatCents(over.average, currency)} on average`}
                    />
                  </div>
                  {openSpan && (
                    <Drill
                      heading={`${columns.find((c) => c.id === span)!.title} · ${times(openSpan.count)}`}
                      rows={spanRows}
                      onClear={() => setSpan(null)}
                      row={expenseRow}
                    />
                  )}

                  {ring}

                  {!groupId && fig.groups.length > 1 && (
                    <>
                      <h3 className={SECTION}>By group</h3>
                      <ul>
                        {(all.groups ? fig.groups : fig.groups.slice(0, FIRST_ROWS)).map((g) => (
                          <BarRow
                            key={g.groupId ?? "none"}
                            name={g.groupId === null ? "No group" : (nameOfGroup(g.groupId) ?? "A group you left")}
                            detail={times(g.count)}
                            amount={formatCents(g.cents, currency)}
                            part={g.cents / fig.groups[0]!.cents}
                            {...(g.groupId !== null && nameOfGroup(g.groupId) ? { onClick: () => narrow({ groupId: g.groupId }) } : {})}
                          />
                        ))}
                      </ul>
                      {!all.groups && fig.groups.length > FIRST_ROWS && <SeeAll n={fig.groups.length} what="groups" onClick={() => setAll((a) => ({ ...a, groups: true }))} />}
                    </>
                  )}

                  {!personId && fig.people.length > 0 && (
                    <>
                      <h3 className={SECTION}>Who you split with</h3>
                      <ul>
                        {(all.people ? fig.people : fig.people.slice(0, FIRST_ROWS)).map((p) => (
                          <BarRow
                            key={p.userId}
                            icon={<PatternAvatar seed={p.userId} name={personName(p.userId)} size={36} />}
                            name={personName(p.userId)}
                            detail={`${times(p.count)} together`}
                            amount={formatCents(p.cents, currency)}
                            part={p.cents / fig.people[0]!.cents}
                            onClick={() => narrow({ personId: p.userId })}
                          />
                        ))}
                      </ul>
                      {!all.people && fig.people.length > FIRST_ROWS && <SeeAll n={fig.people.length} what="people" onClick={() => setAll((a) => ({ ...a, people: true }))} />}
                      <p className="px-5 pt-1 text-[13px] text-[var(--sw-muted)]">
                        {basis === "total" ? "The whole bills" : "Your share"} of the expenses you were in together. One expense counts for each person in it.
                      </p>
                    </>
                  )}

                  <h3 className={SECTION}>Largest expenses</h3>
                  {largest ? (
                    <ul className="border-t border-[var(--sw-line)]">{largest.slice(0, largestShown).map(expenseRow)}</ul>
                  ) : (
                    <p className="px-5 text-[15px] text-[var(--sw-muted)]">Loading…</p>
                  )}
                  {largest && largest.length > largestShown && (
                    <SeeAll
                      n={largestShown === FIRST_LARGEST ? fig.count : Math.min(LIST_STEP * 5, largest.length - largestShown)}
                      what={largestShown === FIRST_LARGEST ? "expenses" : "more"}
                      onClick={() => setLargestShown((n) => n + LIST_STEP * 5)}
                    />
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <InsightsFilterSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        filters={filters}
        onChange={setFilters}
        groups={groupOptions}
        people={peopleOptions}
        categories={RING.map((c) => ({ id: c, name: catMeta(c).label, cents: cats.find((t) => t.category === c)?.cents ?? 0 }))}
        currencies={currencies}
        currency={currency}
        onCurrency={setPickedCurrency}
        personal={hasPersonal ? { on: withPersonal, set: setWithPersonal } : null}
        shows={pending && partial ? null : { count: fig.count, cents: total }}
      />
    </motion.div>
  );
}

/** The first few, always with the chosen one among them. */
function firstWith<T>(list: readonly T[], n: number, chosen: (t: T) => boolean): T[] {
  const head = list.slice(0, n);
  const it = list.slice(n).find(chosen);
  return it ? [...head.slice(0, n - 1), it] : head;
}

function SeeAll({ n, what, onClick, small = false }: { n: number; what: string; onClick: () => void; small?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex min-h-11 items-center font-bold underline", small ? "px-1.5 text-[13px]" : "px-5 text-[15px]")}>
      {what === "more" ? `See ${n} more` : `See all ${n} ${what}`}
    </button>
  );
}

/** A name, what was spent and a bar against the biggest. Without `onClick` it only says so. */
function BarRow({ icon, name, detail, amount, part, onClick }: { icon?: React.ReactNode; name: string; detail: string; amount: string; part: number; onClick?: () => void }) {
  const inner = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-[15px] font-bold">{name}</span>
          <span className="shrink-0 text-[15px] tabular-nums">{amount}</span>
        </span>
        <span className="mt-1.5 flex items-center gap-3">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--sw-bg-3)]" aria-hidden>
            <span className="block h-full rounded-full bg-[var(--sw-mark)]" style={{ width: `${Math.max(2, part * 100)}%` }} />
          </span>
          <span className="shrink-0 text-right text-[13px] text-[var(--sw-muted)]">{detail}</span>
        </span>
      </span>
    </>
  );
  const box = "flex min-h-[56px] w-full items-center gap-3 px-5 py-2 text-left";
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className={cn(box, "transition-colors hover:bg-[var(--sw-bg-2)]")}>
          {inner}
        </button>
      ) : (
        <div className={box}>{inner}</div>
      )}
    </li>
  );
}

/** "↓ ₹2,100.00 less than the 30 days before". The words and the arrow carry the direction. */
function Comparison({ total, previous, words, currency }: { total: number; previous: number; words: string; currency: string }) {
  const diff = total - previous;
  const Icon = diff > 0 ? ArrowUp : diff < 0 ? ArrowDown : Equal;
  return (
    <p className="mt-2 flex items-start gap-1 text-[15px] leading-5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{diff === 0 ? `The same as ${words}` : `${formatCents(Math.abs(diff), currency)} ${diff > 0 ? "more" : "less"} than ${words}`}</span>
    </p>
  );
}

/**
 * The rows behind what was tapped: null while they load. `scope` is the
 * range, currency and filters they belong to.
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
    <div className={cn("mt-3 border-t border-[var(--sw-line)]", ON_GREY)}>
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
