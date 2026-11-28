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

function Section({ title, children, delay = 0 }: { title: string; children: React.ReactNode; delay?: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: EASE }}
      className="px-4 pt-6"
    >
      <p className="pb-2 text-[12px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">{title}</p>
      {children}
    </motion.section>
  );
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
  const recent = [...live].sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt)).slice(0, 4);

  const net = useCountUp(owedTotal - oweTotal);
  const monthCount = useCountUp(thisMonth);

  return (
    <div className="pb-2">
      {/* Balance */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE }}
        className="px-4 pt-4"
      >
        <p className="text-[12px] font-bold uppercase tracking-wide text-[var(--sw-muted)]">
          {net > 0 ? "You are owed" : net < 0 ? "You owe" : "Balance"}
        </p>
        <p
          className={cn(
            "text-[36px] font-bold leading-tight tabular-nums",
            net > 0 ? "text-[var(--sw-pos)]" : net < 0 ? "text-[var(--sw-neg)]" : "",
          )}
        >
          {gross === 0 && others.length === 0 ? "All settled ✓" : formatCents(Math.abs(net), currency)}
        </p>
        {others.length > 0 && (
          <p className="text-[14px] text-[var(--sw-muted)]">
            +{" "}
            {others.map((b, i) => (
              <span key={b.currency} className={b.amountCents > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]"}>
                {i > 0 && ", "}
                {formatCents(Math.abs(b.amountCents), b.currency)}
              </span>
            ))}
          </p>
        )}
        {gross > 0 && (
          <>
            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-[var(--sw-bg-3)]">
              <motion.div
                className="h-full bg-[var(--sw-pos)]"
                initial={{ width: 0 }}
                animate={{ width: `${(owedTotal / gross) * 100}%` }}
                transition={{ duration: 0.9, ease: EASE }}
              />
              <motion.div
                className="h-full bg-[var(--sw-neg)]"
                initial={{ width: 0 }}
                animate={{ width: `${(oweTotal / gross) * 100}%` }}
                transition={{ duration: 0.9, delay: 0.15, ease: EASE }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[12px]">
              <span className="text-[var(--sw-pos)]">↓ {formatCents(owedTotal, currency)}</span>
              <span className="text-[var(--sw-neg)]">↑ {formatCents(oweTotal, currency)}</span>
            </div>
          </>
        )}
      </motion.div>

      {/* Spending trend */}
      {mine.length > 0 && (
        <Section title="Your spending" delay={0.08}>
          <div className="flex items-baseline gap-2">
            <span className="text-[20px] font-bold tabular-nums">{formatCents(monthCount, currency)}</span>
            <span className="text-[14px] text-[var(--sw-muted)]">this month</span>
            {delta !== null && delta !== 0 && (
              <span className={cn("text-[12px] font-bold", delta > 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
                {delta > 0 ? "▲" : "▼"} {Math.abs(delta)}%
              </span>
            )}
          </div>
          <div className="mt-3 flex h-[96px] items-end gap-2">
            {months.map((d, i) => {
              const v = monthVals[i]!;
              const last = i === 5;
              return (
                <div key={key(d)} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={formatCents(v, currency)}>
                  <motion.div
                    className={cn("w-full rounded-t-[6px]", last ? "bg-[var(--sw-teal)]" : "bg-[var(--sw-bg-3)]")}
                    initial={{ height: 0 }}
                    animate={{ height: `${Math.max(3, (v / maxMonth) * 76)}px` }}
                    transition={{ duration: 0.7, delay: 0.15 + i * 0.06, ease: EASE }}
                  />
                  <span className={cn("text-[11px]", last ? "font-bold" : "text-[var(--sw-muted)]")}>
                    {d.toLocaleDateString(undefined, { month: "short" })}
                  </span>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {/* Categories this month */}
      {catRows.length > 0 && (
        <Section title="Where it went" delay={0.16}>
          <div className="flex items-center gap-4">
            <Donut parts={catRows.map(([, v]) => v)} />
            <ul className="min-w-0 flex-1 space-y-1.5">
              {catRows.slice(0, 4).map(([cat, v], i) => {
                const meta = CATEGORY_META[cat as keyof typeof CATEGORY_META] ?? CATEGORY_META.general;
                return (
                  <li key={cat} className="flex items-center gap-2 text-[14px]">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                    <span className="min-w-0 flex-1 truncate">
                      {meta.emoji} {meta.label}
                    </span>
                    <span className="text-[var(--sw-muted)]">{Math.round((v / catTotal) * 100)}%</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </Section>
      )}

      {/* People */}
      {people.length > 0 && (
        <Section title="Who's who" delay={0.24}>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
            {people
              .sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt))
              .map(({ f, amt }, i) => (
                <motion.button
                  key={f.userId}
                  type="button"
                  onClick={() => onFriend(f.userId)}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.3, delay: 0.3 + i * 0.05 }}
                  className="flex w-[76px] shrink-0 flex-col items-center gap-1 text-center"
                >
                  <span
                    className={cn(
                      "flex h-14 w-14 items-center justify-center rounded-full text-[20px] font-bold text-white ring-2 ring-offset-2 ring-offset-[var(--sw-bg)]",
                      amt > 0 ? "ring-[var(--sw-pos)]" : "ring-[var(--sw-neg)]",
                    )}
                    style={{ background: f.avatarColor }}
                  >
                    {f.displayName.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="w-full truncate text-[12px]">{f.displayName}</span>
                  <span className={cn("text-[12px] font-bold", amt > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                    {formatCents(Math.abs(amt), currency)}
                  </span>
                </motion.button>
              ))}
          </div>
        </Section>
      )}

      {/* Recent */}
      {recent.length > 0 && (
        <Section title="Recent" delay={0.32}>
          <ul className="overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]">
            {recent.map((e) => {
              const meta = CATEGORY_META[e.category] ?? CATEGORY_META.general;
              const s = shareOf(e);
              const paid = e.payers.find((p) => p.userId === me)?.paidCents ?? (e.paidByUserId === me ? e.amountCents : 0);
              const net = paid - s;
              return (
                <li key={e.id} className="border-b border-[var(--sw-line)] last:border-0">
                  <button type="button" onClick={() => onExpense(e)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
                    <span className="text-[20px]">{meta.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold">{e.description}</span>
                      <span className="text-[12px] text-[var(--sw-muted)]">{formatCents(e.amountCents, e.currency)}</span>
                    </span>
                    {net !== 0 && (
                      <span className={cn("text-[14px] font-bold", net > 0 ? "text-[var(--sw-pos)]" : "text-[var(--sw-neg)]")}>
                        {net > 0 ? "+" : "−"}
                        {formatCents(Math.abs(net), e.currency)}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>
      )}
    </div>
  );
}

function Donut({ parts }: { parts: number[] }) {
  const total = parts.reduce((a, b) => a + b, 0) || 1;
  const r = 30;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg width="84" height="84" viewBox="0 0 84 84" className="shrink-0 -rotate-90" aria-hidden>
      <circle cx="42" cy="42" r={r} fill="none" stroke="var(--sw-bg-3)" strokeWidth="12" />
      {parts.map((v, i) => {
        const len = (v / total) * c;
        const off = acc;
        acc += len;
        return (
          <motion.circle
            key={i}
            cx="42"
            cy="42"
            r={r}
            fill="none"
            stroke={PALETTE[i % PALETTE.length]}
            strokeWidth="12"
            strokeDashoffset={-off}
            initial={{ strokeDasharray: `0 ${c}` }}
            animate={{ strokeDasharray: `${len} ${c - len}` }}
            transition={{ duration: 0.8, delay: 0.2 + i * 0.1, ease: EASE }}
          />
        );
      })}
    </svg>
  );
}
