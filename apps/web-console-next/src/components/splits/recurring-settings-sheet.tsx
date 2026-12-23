"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, Repeat, Trash2 } from "lucide-react";
import type { RecurringCadence, SplitRecurringRule } from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { ROUND_BTN, SwitchKnob } from "./kit";

const EASE = [0.2, 0.8, 0.2, 1] as const;
const LABEL = "px-1 pb-2 pt-6 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const CARD = "overflow-hidden rounded-2xl bg-[var(--sw-bg-2)]";
const CADENCES: Array<{ id: RecurringCadence; label: string }> = [
  { id: "weekly", label: "Weekly" },
  { id: "biweekly", label: "Every 2 weeks" },
  { id: "monthly", label: "Monthly" },
  { id: "yearly", label: "Yearly" },
];

export interface RecurringChange {
  active?: boolean;
  nextRunDate?: string;
  cadence?: RecurringCadence;
}

/** One recurring expense as a full page: how often, from when, pause, delete. */
export function RecurringSettingsSheet({
  rule,
  onClose,
  onSave,
  onDelete,
}: {
  rule: SplitRecurringRule | null;
  onClose: () => void;
  onSave: (ruleId: string, change: RecurringChange) => Promise<void>;
  onDelete: (ruleId: string) => Promise<void>;
}) {
  const [cadence, setCadence] = React.useState<RecurringCadence>("monthly");
  const [date, setDate] = React.useState("");
  const [active, setActive] = React.useState(true);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!rule) return;
    setCadence(rule.cadence);
    setDate(rule.nextRunDate);
    setActive(rule.active);
    setConfirmDelete(false);
    setError(null);
  }, [rule]);

  const dirty = !!rule && (cadence !== rule.cadence || date !== rule.nextRunDate || active !== rule.active);
  const today = new Date().toISOString().slice(0, 10);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    rule &&
    run(() =>
      onSave(rule.id, {
        ...(cadence !== rule.cadence ? { cadence } : {}),
        ...(date !== rule.nextRunDate ? { nextRunDate: date } : {}),
        ...(active !== rule.active ? { active } : {}),
      }),
    );

  const nice = (d: string) =>
    d ? new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";

  return (
    <AnimatePresence>
      {rule && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: EASE }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Recurring expense"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <h2 className="flex-1 text-[20px] font-bold">Recurring expense</h2>
          </header>

          <div className="mx-auto w-full max-w-[560px] min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-6">
            <div className="flex flex-col items-center text-center">
              <span
                className={cn(
                  "flex h-20 w-20 items-center justify-center rounded-[24px]",
                  active ? "bg-[var(--sw-accent-fill)] text-[var(--sw-on-accent-fill)]" : "bg-[var(--sw-bg-3)] text-[var(--sw-muted)]",
                )}
              >
                <Repeat className="h-9 w-9" />
              </span>
              <h3 className="mt-4 text-[28px] font-bold leading-tight">{rule.description}</h3>
              <p className="text-[20px] font-bold tabular-nums">{formatCents(rule.amountCents, rule.currency)}</p>
              <p className="mt-1 text-[13px] text-[var(--sw-muted)]">
                {active ? `Next added on ${nice(date)}` : "Paused: nothing will be added"}
              </p>
            </div>

            <p className={LABEL}>Repeats</p>
            <div className="grid grid-cols-2 gap-2">
              {CADENCES.map((c) => {
                const on = c.id === cadence;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCadence(c.id)}
                    aria-pressed={on}
                    className={cn(
                      "rounded-2xl border py-3 text-[15px]",
                      on ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] font-bold text-[var(--sw-pos)]" : "border-transparent bg-[var(--sw-bg-2)]",
                    )}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            <p className={LABEL}>Schedule</p>
            <div className={CARD}>
              <label className="relative flex items-center gap-3 border-b border-[var(--sw-line)] px-4 py-3">
                <span className="flex-1">
                  <span className="block text-[17px]">Starts / next on</span>
                  <span className="block text-[13px] text-[var(--sw-muted)]">Repeats {cadence === "biweekly" ? "every 2 weeks" : cadence} from this date</span>
                </span>
                <input
                  type="date"
                  value={date}
                  min={today}
                  onChange={(e) => e.target.value && setDate(e.target.value)}
                  aria-label="Start date"
                  className="bg-transparent text-right text-[15px] text-[var(--sw-pos)] outline-none"
                />
              </label>
              <button
                type="button"
                role="switch"
                aria-checked={active}
                onClick={() => setActive((v) => !v)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left"
              >
                <span className="flex-1">
                  <span className="block text-[17px]">Active</span>
                  <span className="block text-[13px] text-[var(--sw-muted)]">Turn off to pause without deleting</span>
                </span>
                <SwitchKnob on={active} />
              </button>
            </div>

            <p className={LABEL}>Danger zone</p>
            <div className={CARD}>
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-[17px] text-[var(--sw-neg)]"
                >
                  <Trash2 className="h-5 w-5" /> Delete recurring expense
                </button>
              ) : (
                <div className="px-4 py-3">
                  <p className="text-[15px]">Stop adding this for good? Expenses it already added stay.</p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="h-11 flex-1 rounded-full bg-[var(--sw-bg)] text-[15px] font-bold"
                    >
                      Keep
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => onDelete(rule.id))}
                      className="h-11 flex-1 rounded-full bg-[var(--sw-neg)] text-[15px] font-bold text-[var(--sw-bg)] disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
            {error && <p className="px-1 pt-4 text-[15px] text-[var(--sw-err-fg)]">{error}</p>}
          </div>

          <footer className="shrink-0 border-t border-[var(--sw-line)] px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
            <button
              type="button"
              disabled={!dirty || busy}
              onClick={() => void save()}
              className="mx-auto flex h-12 w-full max-w-[560px] items-center justify-center rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-40"
            >
              {busy ? "Saving…" : "Save changes"}
            </button>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
