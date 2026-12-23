"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { ChartPie, ChevronRight, User } from "lucide-react";
import type { SplitExpense, SplitGroup } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { CATEGORY_META, formatCents } from "@/lib/splits-format";
import { AreaChart, Segmented, type AreaPoint } from "./charts/area-chart";

type Money = { currency: string; amountCents: number };
export interface InsightFriend {
  userId: string;
  displayName: string;
  avatarColor: string;
  netBalances: Money[];
}

const EASE = [0.2, 0.8, 0.2, 1] as const;
const PALETTE = ["#2f7d4f", "#ff7a45", "#6366f1", "#f59e0b", "#ec4899", "#0ea5e9", "#94a3b8"];

/**
 * Counts up to `value`: from the last shown value when it changes, and not at
 * all when `still` (Home came back with the same money as before).
 */
function useCountUp(value: number, still = false, ms = 900) {
  const [v, setV] = React.useState(still ? value : 0);
  const shown = React.useRef(v);
  shown.current = v;
  React.useEffect(() => {
    const from = shown.current;
    if (from === value) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(Math.round(from + (value - from) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}

/** What Home last showed, so coming back to it doesn't replay the intro. */
let lastShownMoney: string | null = null;

/** A key for the money Home shows: balances plus the chart's values. */
export function moneySignature(balances: Money[], currency: string, points: number[]): string {
  const b = [...balances]
    .filter((x) => x.amountCents !== 0)
    .sort((a, c) => a.currency.localeCompare(c.currency))
    .map((x) => `${x.currency}:${x.amountCents}`)
    .join(",");
  return `${currency}|${b}|${points.join(",")}`;
}

/** Whether Home should animate: only when the money differs from last time. */
export function moneyChanged(previous: string | null, next: string): boolean {
  return previous !== next;
}

/** The home dashboard above the friends list: balance, trend, categories, people, recent. */
export function HomeInsights({
  me,
  balances,
  expenses,
  friends,
  onFriend,
  onExpense,
  primaryCurrency = "INR",
  personalGroupId = null,
}: {
  primaryCurrency?: string;
  /** Your Personal space; its spending can be left out of the curve. */
  personalGroupId?: string | null;
  me: string;
  balances: Money[];
  expenses: SplitExpense[];
  friends: InsightFriend[];
  onFriend: (userId: string) => void;
  onExpense: (e: SplitExpense) => void;
}) {
  const [withPersonal, setWithPersonal] = useStoredFlag("opensplit.curveIncludesPersonal", true);
  const isPersonal = (e: SplitExpense) =>
    (!!personalGroupId && e.groupId === personalGroupId) || (!e.groupId && e.shares.every((x) => x.userId === me));
  const hasPersonal = expenses.some((e) => !e.deletedAt && isPersonal(e));
  const live = expenses.filter((e) => !e.deletedAt && (withPersonal || !isPersonal(e)));
  const mine = live.filter((e) => e.shares.some((x) => x.userId === me && x.owedCents > 0));
  const shareOf = (e: SplitExpense) => e.shares.find((x) => x.userId === me)?.owedCents ?? 0;

  // Main currency: biggest absolute balance, else most-used in expenses.
  // The headline currency is the one chosen in Account → Default currency (INR
  // until changed); balances in other currencies show on the line under it.
  const currency = primaryCurrency;
  const owedTotal = balances.filter((b) => b.currency === currency && b.amountCents > 0).reduce((a, b) => a + b.amountCents, 0);
  const oweTotal = -balances.filter((b) => b.currency === currency && b.amountCents < 0).reduce((a, b) => a + b.amountCents, 0);
  const others = balances.filter((b) => b.currency !== currency && b.amountCents !== 0);

  // People: who owes / is owed, in the main currency.
  const people = friends
    .map((f) => ({ f, amt: f.netBalances.find((b) => b.currency === currency)?.amountCents ?? 0 }))
    .filter((p) => p.amt !== 0);
  const gross = owedTotal + oweTotal;

  // Your share over the chosen range, bucketed by day (1M) or month.
  const [range, setRange] = React.useState<Range>("6M");
  const [picked, setPicked] = React.useState<number | null>(null);
  React.useEffect(() => setPicked(null), [range]);
  const now = new Date();
  const series = buildSeries(range, now, mine.filter((e) => e.currency === currency).map((e) => ({ date: e.expenseDate, cents: shareOf(e), category: e.category })));
  const sel = picked ?? series.points.length - 1;
  const selBucket = series.buckets[sel];
  const thisMonth = series.points[sel]?.value ?? 0;
  const lastMonth =
    series.unit === "day"
      ? (series.compare[sel] ?? 0)
      : sel > 0
        ? series.points[sel - 1]!.value
        : (series.compare[series.compare.length - 1] ?? 0);
  const delta = lastMonth > 0 ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null;
  const cats = new Map<string, number>();
  let monthExpenses = 0;
  for (const e of mine) {
    if (e.currency !== currency || !selBucket || !selBucket.has(e.expenseDate)) continue;
    cats.set(e.category, (cats.get(e.category) ?? 0) + shareOf(e));
    monthExpenses++;
  }
  const catRows = [...cats.entries()].sort((a, b) => b[1] - a[1]);
  const catTotal = catRows.reduce((a, [, v]) => a + v, 0);
  void onExpense;
  const recent = [...live].sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt)).slice(0, 4);

  const signature = moneySignature(balances, currency, series.points.map((p) => p.value));
  // Decided once per visit: same money as last time → no intro animation.
  const [mount] = React.useState(() => ({ signature, same: !moneyChanged(lastShownMoney, signature) }));
  const still = mount.same && signature === mount.signature;
  React.useEffect(() => {
    lastShownMoney = signature;
  }, [signature]);
  const net = useCountUp(owedTotal - oweTotal, still);
  const monthCount = useCountUp(thisMonth, still);
  const monthName = series.points[sel]?.title ?? "";
  const lastMonthName = series.unit === "day" ? "the 30 days before" : sel > 0 ? series.points[sel - 1]!.title : "last period";
  const avg = monthExpenses > 0 ? Math.round(thisMonth / monthExpenses) : 0;
  const topMeta = catRows[0] ? (CATEGORY_META[catRows[0][0] as keyof typeof CATEGORY_META] ?? CATEGORY_META.general) : null;
  const settled = gross === 0 && others.length === 0;
  const owedPeople = people.filter((p) => p.amt > 0).length;
  const owePeople = people.filter((p) => p.amt < 0).length;
  const sentence = settled
    ? "You're settled up with everyone."
    : [
        owedPeople > 0 && `${owedPeople} ${owedPeople === 1 ? "person owes" : "people owe"} you`,
        owePeople > 0 && `you owe ${owePeople} ${owePeople === 1 ? "person" : "people"}`,
      ]
        .filter(Boolean)
        .join(" · ") || "Across your groups";

  return (
    <div className="pb-4">
      {/* Hero: one number, one line, one curve */}
      <motion.div
        initial={still ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="px-5 pt-5"
      >
        <p className="text-[13px] text-[var(--sw-muted)]">
          {settled ? "Balance" : net >= 0 ? "You're owed" : "You owe"}
        </p>
        <p
          className={cn(
            "mt-1 text-[34px] font-bold leading-none tracking-[-0.02em] tabular-nums",
            settled ? "" : net >= 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]",
          )}
        >
          {settled ? "All square" : formatCents(Math.abs(net), currency)}
        </p>
        <p className="mt-1.5 text-[13px] text-[var(--sw-muted)]">
          {sentence}
          {others.length > 0 && (
            <>
              {" · "}
              {others.map((b, i) => (
                <span key={b.currency} className={b.amountCents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}>
                  {i > 0 && ", "}
                  {b.amountCents > 0 ? "+" : "−"}
                  {formatCents(Math.abs(b.amountCents), b.currency)}
                </span>
              ))}
            </>
          )}
        </p>
      </motion.div>

      {/* Spending curve */}
      {(mine.length > 0 || hasPersonal) && (
        <div className="px-5 pt-6">
          <div className="flex items-baseline justify-between">
            <p className="text-[13px] text-[var(--sw-muted)]">{series.unit === "day" ? (picked === null ? "Your share, last 30 days" : `Your share, ${series.points[0]?.title} – ${monthName}`) : `Your share in ${monthName}`}</p>
            {delta !== null && delta !== 0 && (
              <p className={cn("text-[13px]", delta > 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
                {delta > 0 ? "↑" : "↓"} {Math.abs(delta)}% vs {lastMonthName}
              </p>
            )}
          </div>
          <p className="mt-0.5 text-[22px] font-bold tabular-nums">
            {formatCents(monthCount, currency)}
          </p>
          <AreaChart
            points={series.points}
            compare={series.compare}
            selected={sel}
            onSelect={(i) => setPicked(i === series.points.length - 1 ? null : i)}
            format={(v) => formatCents(v, currency)}
            animate={!still}
          />
          <div className="mt-3">
            <Segmented options={RANGES} value={range} onChange={setRange} />
          </div>
          <div className="mt-2 flex items-center justify-between">
            {hasPersonal ? (
              <button
                type="button"
                role="switch"
                aria-checked={withPersonal}
                onClick={() => setWithPersonal(!withPersonal)}
                className="flex items-center gap-1.5 text-[13px] text-[var(--sw-muted)]"
              >
                <span className={cn("h-3.5 w-3.5 rounded-[3px] border", withPersonal ? "border-[var(--sw-mark)] bg-[var(--sw-mark)]" : "border-[var(--sw-line-strong)]")} />
                Include Personal
              </button>
            ) : <span />}
            {series.compare.length > 0 && <span className="flex items-center gap-1.5 text-[13px] text-[var(--sw-muted)]">
              <svg width="16" height="2" aria-hidden><line x1="0" x2="16" y1="1" y2="1" stroke="currentColor" strokeDasharray="3 3" /></svg>
              previous
            </span>}
          </div>
        </div>
      )}

      {/* This month, at a glance */}
      {mine.length > 0 && (
        <div className="mx-5 mt-5 grid grid-cols-3 divide-x divide-[var(--sw-line)] rounded-2xl bg-[var(--sw-bg-2)] py-3 text-center">
          <div>
            <p className="text-[17px] font-bold tabular-nums">{monthExpenses}</p>
            <p className="text-[13px] text-[var(--sw-muted)]">expenses</p>
          </div>
          <div>
            <p className="text-[17px] font-bold tabular-nums">{formatCents(avg, currency)}</p>
            <p className="text-[13px] text-[var(--sw-muted)]">avg share</p>
          </div>
          <div>
            <p className="truncate px-1 text-[17px] font-bold">{topMeta ? topMeta.label : "—"}</p>
            <p className="truncate px-1 text-[13px] text-[var(--sw-muted)]">top spend</p>
          </div>
        </div>
      )}

    </div>
  );
}

type Range = "1M" | "3M" | "6M" | "1Y" | "All";
const RANGES = [["1M", "1M"], ["3M", "3M"], ["6M", "6M"], ["1Y", "1Y"], ["All", "All"]] as const;

interface Bucket { has: (isoDate: string) => boolean }
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ym = (d: Date) => ymd(d).slice(0, 7);

/**
 * Buckets your share for a range: 30 days for 1M, otherwise months. `compare`
 * is the same-length window right before it (the dashed "previous" line).
 */
export function buildSeries(
  range: Range,
  now: Date,
  rows: { date: string; cents: number }[],
): { unit: "day" | "month"; points: AreaPoint[]; compare: number[]; buckets: Bucket[] } {
  if (range === "1M") {
    const days = Array.from({ length: 60 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - 59 + i));
    const sums = new Map(days.map((d) => [ymd(d), 0]));
    for (const r of rows) { const k = r.date.slice(0, 10); if (sums.has(k)) sums.set(k, sums.get(k)! + r.cents); }
    const daily = days.map((d) => sums.get(ymd(d))!);
    // Running totals: the last 30 days, and the 30 days before for the dashed line.
    const run = (xs: number[]) => xs.reduce<number[]>((acc, v) => (acc.push((acc.at(-1) ?? 0) + v), acc), []);
    const curVals = run(daily.slice(30));
    const cur = days.slice(30);
    const startKey = ymd(cur[0]!);
    return {
      unit: "day",
      points: cur.map((d, i) => ({
        label: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
        title: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
        value: curVals[i]!,
      })),
      compare: run(daily.slice(0, 30)),
      buckets: cur.map((d) => { const k = ymd(d); return { has: (iso) => iso.slice(0, 10) >= startKey && iso.slice(0, 10) <= k }; }),
    };
  }
  let n = range === "3M" ? 3 : range === "6M" ? 6 : 12;
  if (range === "All") {
    const first = rows.reduce((m, r) => (r.date < m ? r.date : m), ymd(now));
    const f = new Date(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1, 1);
    n = Math.max(2, (now.getFullYear() - f.getFullYear()) * 12 + now.getMonth() - f.getMonth() + 1);
  }
  const total = range === "All" ? n : n * 2;
  const months = Array.from({ length: total }, (_, i) => new Date(now.getFullYear(), now.getMonth() - total + 1 + i, 1));
  const sums = new Map(months.map((d) => [ym(d), 0]));
  for (const r of rows) { const k = r.date.slice(0, 7); if (sums.has(k)) sums.set(k, sums.get(k)! + r.cents); }
  const vals = months.map((d) => sums.get(ym(d))!);
  const cur = months.slice(total - n);
  const spansYears = cur[0]!.getFullYear() !== cur[cur.length - 1]!.getFullYear();
  return {
    unit: "month",
    points: cur.map((d, i) => ({
      label: d.toLocaleDateString(undefined, spansYears && n > 6 ? { month: "short", year: "2-digit" } : { month: "short" }),
      title: d.toLocaleDateString(undefined, { month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" }),
      value: vals[total - n + i]!,
    })),
    compare: range === "All" ? [] : vals.slice(0, n),
    buckets: cur.map((d) => { const k = ym(d); return { has: (iso) => iso.slice(0, 7) === k }; }),
  };
}

/** A per-device on/off preference; storage may be blocked, so it falls back to the default. */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (v: boolean) => void] {
  const [v, setV] = React.useState(fallback);
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) setV(raw === "1");
    } catch {
      // storage blocked
    }
  }, [key]);
  const set = (next: boolean) => {
    setV(next);
    try {
      window.localStorage.setItem(key, next ? "1" : "0");
    } catch {
      // storage blocked
    }
  };
  return [v, set];
}

/** Home's flat entry to the Insights page (CH-2). */
export function InsightsRow({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 border-b border-t border-[var(--sw-line)] px-4 py-3 text-left"
    >
      <ChartPie className="h-5 w-5 text-[var(--sw-muted)]" />
      <span className="flex-1 text-[15px] font-bold">Insights</span>
      <span className="text-[15px] text-[var(--sw-muted)]">See where it goes</span>
      <ChevronRight className="h-4 w-4 text-[var(--sw-muted)]" />
    </button>
  );
}

/** Home's flat entry to Personal: what you spent alone this month. */
export function PersonalRow({
  group,
  me,
  currency,
  expenses,
  onOpen,
}: {
  group: SplitGroup | null;
  me: string;
  currency: string;
  expenses: SplitExpense[];
  onOpen: () => void;
}) {
  const month = new Date().toISOString().slice(0, 7);
  const cents = group
    ? expenses
        .filter((e) => e.groupId === group.id && e.currency === currency && e.expenseDate.startsWith(month))
        .reduce((n, e) => n + (e.shares.find((x) => x.userId === me)?.owedCents ?? 0), 0)
    : 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3 text-left"
    >
      <User className="h-5 w-5 text-[var(--sw-muted)]" />
      <span className="flex-1 text-[15px] font-bold">Personal</span>
      <span className="text-[15px] text-[var(--sw-muted)]">
        {group ? `${formatCents(cents, currency)} this month` : "Track spending that's just yours"}
      </span>
      <ChevronRight className="h-4 w-4 text-[var(--sw-muted)]" />
    </button>
  );
}
