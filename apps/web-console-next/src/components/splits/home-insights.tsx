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
}: {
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
  const currency =
    [...balances].sort((a, b) => Math.abs(b.amountCents) - Math.abs(a.amountCents))[0]?.currency ??
    mine[0]?.currency ??
    "INR";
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
  const serif = { fontFamily: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif' };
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
  const maxPerson = Math.max(1, ...people.map((p) => Math.abs(p.amt)));

  return (
    <div className="pb-4">
      {/* Hero: one number, one line, one curve */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, ease: EASE }}
        className="px-5 pt-6"
      >
        <p className="text-[14px] text-[var(--sw-muted)]">
          {settled ? "Balance" : net >= 0 ? "You're owed" : "You owe"}
        </p>
        <p
          style={serif}
          className={cn(
            "mt-1 text-[44px] leading-none tracking-tight tabular-nums",
            settled ? "" : net >= 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]",
          )}
        >
          {settled ? "All square" : formatCents(Math.abs(net), currency)}
        </p>
        <p className="mt-2 text-[14px] text-[var(--sw-muted)]">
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
        <div className="px-5 pt-7">
          <div className="flex items-baseline justify-between">
            <p className="text-[14px] text-[var(--sw-muted)]">Your share in {monthName}</p>
            {delta !== null && delta !== 0 && (
              <p className={cn("text-[12px]", delta > 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
                {delta > 0 ? "↑" : "↓"} {Math.abs(delta)}% from last month
              </p>
            )}
          </div>
          <p style={serif} className="mt-1 text-[28px] leading-none tabular-nums">
            {formatCents(monthCount, currency)}
          </p>
          <Curve values={monthVals} labels={months.map((d) => d.toLocaleDateString(undefined, { month: "short" }))} />
        </div>
      )}

      {/* Categories: one quiet stacked bar */}
      {catRows.length > 0 && (
        <div className="px-5 pt-7">
          <p className="text-[14px] text-[var(--sw-muted)]">Where it went</p>
          <div className="mt-3 flex h-2.5 gap-[2px] overflow-hidden rounded-full">
            {catRows.map(([cat, v], i) => (
              <motion.div
                key={cat}
                className="h-full first:rounded-l-full last:rounded-r-full"
                style={{ background: PALETTE[i % PALETTE.length] }}
                initial={{ flexGrow: 0 }}
                animate={{ flexGrow: v }}
                transition={{ duration: 0.9, delay: 0.3 + i * 0.08, ease: EASE }}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
            {catRows.slice(0, 5).map(([cat, v], i) => {
              const meta = CATEGORY_META[cat as keyof typeof CATEGORY_META] ?? CATEGORY_META.general;
              return (
                <span key={cat} className="flex items-center gap-1.5 text-[13px]">
                  <span className="h-2 w-2 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                  {meta.label}
                  <span className="text-[var(--sw-muted)]">{Math.round((v / catTotal) * 100)}%</span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* People: balance bars, no chrome */}
      {people.length > 0 && (
        <div className="px-5 pt-7">
          <p className="text-[14px] text-[var(--sw-muted)]">Balances</p>
          <ul className="mt-2">
            {people
              .sort((a, b) => b.amt - a.amt)
              .slice(0, 5)
              .map(({ f, amt }, i) => (
                <li key={f.userId}>
                  <button type="button" onClick={() => onFriend(f.userId)} className="flex w-full items-center gap-3 py-2 text-left">
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white"
                      style={{ background: f.avatarColor }}
                    >
                      {f.displayName.trim().charAt(0).toUpperCase()}
                    </span>
                    <span className="w-[84px] shrink-0 truncate text-[14px]">{f.displayName}</span>
                    <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--sw-bg-3)]">
                      <motion.span
                        className={cn("absolute inset-y-0 left-0 rounded-full", amt > 0 ? "bg-[var(--sw-pos)]" : "bg-[var(--sw-neg)]")}
                        initial={{ width: 0 }}
                        animate={{ width: `${(Math.abs(amt) / maxPerson) * 100}%` }}
                        transition={{ duration: 0.8, delay: 0.4 + i * 0.06, ease: EASE }}
                      />
                    </span>
                    <span className={cn("w-[84px] shrink-0 text-right text-[14px] tabular-nums", amt > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                      {formatCents(Math.abs(amt), currency)}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}
      <div className="mx-5 mt-6 border-t border-[var(--sw-line)]" />
    </div>
  );
}

/** A smooth area curve over six months; draws itself in. */
function Curve({ values, labels }: { values: number[]; labels: string[] }) {
  const W = 320;
  const H = 72;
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
    <div className="mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[72px] w-full overflow-visible" preserveAspectRatio="none" aria-hidden>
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
      <div className="mt-1 flex justify-between text-[11px] text-[var(--sw-muted)]">
        {labels.map((l, i) => (
          <span key={l + i} className={i === labels.length - 1 ? "font-bold text-[var(--sw-fg)]" : ""}>
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

