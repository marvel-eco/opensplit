"use client";

import * as React from "react";
import { motion } from "framer-motion";
import type { SplitExpense } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { CATEGORY_META, formatCents } from "@/lib/splits-format";

type Money = { currency: string; amountCents: number };
export interface InsightFriend {
  userId: string;
  displayName: string;
  avatarColor: string;
  netBalances: Money[];
}

const EASE = [0.2, 0.8, 0.2, 1] as const;
const PALETTE = ["#1cc29f", "#ff7a45", "#6366f1", "#f59e0b", "#ec4899", "#0ea5e9", "#94a3b8"];

/** Counts up from 0 to `value` on mount / change. */
function useCountUp(value: number, ms = 900) {
  const [v, setV] = React.useState(0);
  React.useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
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
}: {
  primaryCurrency?: string;
  me: string;
  balances: Money[];
  expenses: SplitExpense[];
  friends: InsightFriend[];
  onFriend: (userId: string) => void;
  onExpense: (e: SplitExpense) => void;
}) {
  const live = expenses.filter((e) => !e.deletedAt);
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

  // Six months of your share.
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => new Date(now.getFullYear(), now.getMonth() - 5 + i, 1));
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const perMonth = new Map(months.map((d) => [key(d), 0]));
  const cats = new Map<string, number>();
  const thisKey = key(now);
  for (const e of mine) {
    if (e.currency !== currency) continue;
    const k = e.expenseDate.slice(0, 7);
    if (perMonth.has(k)) perMonth.set(k, perMonth.get(k)! + shareOf(e));
    if (k === thisKey) cats.set(e.category, (cats.get(e.category) ?? 0) + shareOf(e));
  }
  const monthVals = months.map((d) => perMonth.get(key(d))!);
  const maxMonth = Math.max(1, ...monthVals);
  const thisMonth = monthVals[5]!;
  const lastMonth = monthVals[4]!;
  const delta = lastMonth > 0 ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null;
  const catRows = [...cats.entries()].sort((a, b) => b[1] - a[1]);
  const catTotal = catRows.reduce((a, [, v]) => a + v, 0);
  void onExpense;
  const recent = [...live].sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt)).slice(0, 4);

  const net = useCountUp(owedTotal - oweTotal);
  const monthCount = useCountUp(thisMonth);
  const monthName = now.toLocaleDateString(undefined, { month: "long" });
  const lastMonthName = months[4]!.toLocaleDateString(undefined, { month: "long" });
  const monthExpenses = mine.filter((e) => e.currency === currency && e.expenseDate.slice(0, 7) === thisKey).length;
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
        initial={{ opacity: 0 }}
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
      {mine.length > 0 && (
        <div className="px-5 pt-6">
          <div className="flex items-baseline justify-between">
            <p className="text-[13px] text-[var(--sw-muted)]">Your share in {monthName}</p>
            {delta !== null && delta !== 0 && (
              <p className={cn("text-[13px]", delta > 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
                {delta > 0 ? "↑" : "↓"} {Math.abs(delta)}% vs {lastMonthName}
              </p>
            )}
          </div>
          <p className="mt-0.5 text-[22px] font-bold tabular-nums">
            {formatCents(monthCount, currency)}
          </p>
          <Curve values={monthVals} labels={months.map((d) => d.toLocaleDateString(undefined, { month: "short" }))} />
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

/** A smooth area curve over six months; draws itself in. */
function Curve({ values, labels }: { values: number[]; labels: string[] }) {
  const W = 320;
  const H = 90;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - 6 - (v / max) * (H - 14)] as const);
  let d = `M ${pts[0]![0]} ${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const cx = (x0 + x1) / 2;
    d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
  }
  return (
    <div className="relative mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[90px] w-full overflow-visible" preserveAspectRatio="none" aria-hidden>
        <defs>
          <linearGradient id="hi-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--sw-teal)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--sw-teal)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <motion.path
          d={`${d} L ${W} ${H} L 0 ${H} Z`}
          fill="url(#hi-fill)"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.6 }}
        />
        <motion.path
          d={d}
          fill="none"
          stroke="var(--sw-teal)"
          strokeWidth="2.25"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.1, ease: EASE }}
        />
      </svg>
      <motion.span
        aria-hidden
        className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--sw-bg)] bg-[var(--sw-teal)]"
        style={{ left: "100%", top: `${(pts[pts.length - 1]![1] / H) * 90}px` }}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ delay: 1.1, type: "spring", stiffness: 420, damping: 18 }}
      />
      <div className="mt-1 flex justify-between text-[13px] text-[var(--sw-muted)]">
        {labels.map((l, i) => (
          <span key={l + i} className={i === labels.length - 1 ? "font-bold text-[var(--sw-fg)]" : ""}>
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

