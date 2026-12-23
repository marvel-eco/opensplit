"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, RefreshCw } from "lucide-react";
import type { SplitAdminAnalytics } from "@saas/sdk";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { ROUND_BTN } from "./kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";
const RANGES = [7, 30, 90] as const;

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const ago = (iso: string | null) => {
  if (!iso) return "never";
  const h = (Date.now() - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return "just now";
  if (h < 24) return `${Math.floor(h)}h ago`;
  return `${Math.floor(h / 24)}d ago`;
};

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string | undefined }) {
  return (
    <div className="rounded-2xl bg-[var(--sw-bg-2)] px-4 py-3">
      <p className="text-[13px] text-[var(--sw-muted)]">{label}</p>
      <p className="text-[26px] font-bold leading-tight tabular-nums">{value}</p>
      {sub && <p className="text-[12px] text-[var(--sw-muted)]">{sub}</p>}
    </div>
  );
}

/** One metric per day: thin bars on a baseline, hover a day to read it. */
function DailyBars({ title, days, values }: { title: string; days: string[]; values: number[] }) {
  const [hover, setHover] = React.useState<number | null>(null);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const W = 600;
  const H = 120;
  const step = W / values.length;
  const bw = Math.max(2, step - 2);
  const shown = hover ?? values.length - 1;
  return (
    <div className={cn(CARD, "px-4 pb-3 pt-3")}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[15px] font-bold">{title}</p>
        <p className="text-[13px] tabular-nums text-[var(--sw-muted)]">
          {hover === null ? `${total} total` : `${day(days[shown]!)}: ${values[shown]}`}
        </p>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H + 18}`}
        className="mt-2 w-full"
        role="img"
        aria-label={`${title} per day, ${total} in total`}
        onMouseLeave={() => setHover(null)}
      >
        <line x1={0} x2={W} y1={H} y2={H} stroke="var(--sw-line)" strokeWidth={1} />
        {values.map((v, i) => {
          const h = v === 0 ? 0 : Math.max(3, (v / max) * (H - 6));
          return (
            <g key={days[i]} onMouseEnter={() => setHover(i)}>
              <rect x={i * step} y={0} width={step} height={H} fill="transparent" />
              {h > 0 && (
                <path
                  d={`M${i * step + 1},${H} v${-(h - 2)} q0,-2 2,-2 h${bw - 4} q2,0 2,2 v${h - 2} z`}
                  fill="var(--sw-mark)"
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
            </g>
          );
        })}
        <text x={0} y={H + 14} fontSize={11} fill="var(--sw-muted)">{day(days[0]!)}</text>
        <text x={W} y={H + 14} fontSize={11} fill="var(--sw-muted)" textAnchor="end">{day(days[days.length - 1]!)}</text>
      </svg>
    </div>
  );
}

function BarList({ rows }: { rows: Array<{ label: string; n: number }> }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  if (rows.length === 0) return <p className="px-4 py-3 text-[15px] text-[var(--sw-muted)]">Nothing yet</p>;
  return (
    <ul className="space-y-2 px-4 py-3">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[88px_1fr_44px] items-center gap-3 text-[14px]">
          <span className="truncate capitalize">{r.label}</span>
          <span className="h-2 rounded-full bg-[var(--sw-line)]">
            <span className="block h-2 rounded-full bg-[var(--sw-mark)]" style={{ width: `${(r.n / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-[var(--sw-muted)]">{r.n}</span>
        </li>
      ))}
    </ul>
  );
}

/** Product usage across every account, for admins. */
export function AdminAnalyticsSheet({
  open,
  onClose,
  load,
}: {
  open: boolean;
  onClose: () => void;
  load: (days: number) => Promise<SplitAdminAnalytics>;
}) {
  const [days, setDays] = React.useState<number>(30);
  const [data, setData] = React.useState<SplitAdminAnalytics | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const refresh = React.useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await load(days));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load analytics");
    } finally {
      setBusy(false);
    }
  }, [days, load]);

  React.useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const t = data?.totals;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Product analytics"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Product analytics</h2>
            <button type="button" aria-label="Refresh" onClick={() => void refresh()} className={ROUND_BTN}>
              <RefreshCw className={cn("h-5 w-5", busy && "animate-spin")} />
            </button>
          </header>

          <div className="mx-auto w-full max-w-[760px] min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-4">
            <div className="flex gap-2">
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={days === r}
                  onClick={() => setDays(r)}
                  className={cn(
                    "h-9 rounded-full px-4 text-[14px] font-bold",
                    days === r ? "bg-[var(--sw-main)] text-[var(--sw-on-main)]" : "bg-[var(--sw-bg-2)]",
                  )}
                >
                  {r} days
                </button>
              ))}
            </div>
            {error && <p className="pt-4 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
            {!data && !error && <p className="pt-6 text-[15px] text-[var(--sw-muted)]">Loading…</p>}

            {data && t && (
              <>
                <p className={LABEL}>People</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Users" value={t.users} sub={`+${t.newUsers} in ${data.days}d`} />
                  <Stat label="Active today" value={t.dau} />
                  <Stat label="Active 7 days" value={t.wau} />
                  <Stat label="Active 30 days" value={t.mau} sub={t.users ? `${Math.round((t.mau / t.users) * 100)}% of users` : undefined} />
                </div>

                <p className={LABEL}>Usage</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Groups" value={t.groups} sub={`${t.sharedGroups} with 2+ accounts`} />
                  <Stat label="Expenses" value={t.expenses} sub={`+${t.newExpenses} in ${data.days}d`} />
                  <Stat label="Payments" value={t.settlements} />
                  <Stat label="Receipts saved" value={t.scans} />
                </div>
                {data.volume.length > 0 && (
                  <p className="px-1 pt-3 text-[13px] text-[var(--sw-muted)]">
                    Split in {data.days} days: {data.volume.map((v) => formatCents(v.cents, v.currency)).join(" · ")}
                  </p>
                )}

                <p className={LABEL}>Per day</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <DailyBars title="Sign-ups" days={data.daily.days} values={data.daily.signups} />
                  <DailyBars title="People adding expenses" days={data.daily.days} values={data.daily.activeUsers} />
                  <DailyBars title="Expenses added" days={data.daily.days} values={data.daily.expenses} />
                  <DailyBars title="Payments recorded" days={data.daily.days} values={data.daily.settlements} />
                  <DailyBars title="Receipts saved" days={data.daily.days} values={data.daily.scans} />
                </div>

                <div className="grid gap-x-2 sm:grid-cols-3">
                  <div>
                    <p className={LABEL}>Categories</p>
                    <div className={CARD}><BarList rows={data.breakdowns.categories} /></div>
                  </div>
                  <div>
                    <p className={LABEL}>Currencies</p>
                    <div className={CARD}><BarList rows={data.breakdowns.currencies} /></div>
                  </div>
                  <div>
                    <p className={LABEL}>Group size</p>
                    <div className={CARD}><BarList rows={data.breakdowns.groupSizes.map((g) => ({ ...g, label: `${g.label} people` }))} /></div>
                  </div>
                </div>

                <div className="grid gap-x-2 sm:grid-cols-2">
                  <div>
                    <p className={LABEL}>Newest sign-ups</p>
                    <ul className={CARD}>
                      {data.recentSignups.map((u) => (
                        <li key={u.email} className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 last:border-b-0">
                          <span className="min-w-0 flex-1 truncate text-[15px]">{u.email}</span>
                          <span className="shrink-0 text-right text-[12px] text-[var(--sw-muted)]">
                            joined {day(u.createdAt.slice(0, 10))}
                            <br />
                            seen {ago(u.lastSeenAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className={LABEL}>Most expenses ({data.days}d)</p>
                    <ul className={CARD}>
                      {data.topUsers.length === 0 && <li className="px-4 py-3 text-[15px] text-[var(--sw-muted)]">Nothing yet</li>}
                      {data.topUsers.map((u) => (
                        <li key={u.email} className="flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-2.5 last:border-b-0">
                          <span className="min-w-0 flex-1 truncate text-[15px]">{u.email}</span>
                          <span className="tabular-nums text-[15px] font-bold">{u.expenses}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <p className="px-1 pt-4 text-[12px] text-[var(--sw-muted)]">
                  Updated {new Date(data.generatedAt).toLocaleString()}. Active means signed in during that time.
                </p>
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
