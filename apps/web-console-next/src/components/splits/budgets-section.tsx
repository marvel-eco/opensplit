"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Plus } from "lucide-react";
import type { SplitBudget, SplitBudgetCategory, SplitExpense } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { BUDGET_CATEGORIES, budgetLimitFromInput, budgetProgress, budgetsFor } from "@/lib/budgets";
import { isPersonalExpense, shareCurrencies, shareRows, type ShareRow } from "@/lib/insights";
import { useBackLayers } from "@/lib/use-back-layers";
import { CATEGORY_META, CURRENCIES, formatCents } from "@/lib/splits-format";
import { useStoredFlag } from "./home-insights";

/**
 * Budgets (epic budgets, BG-2), set from Account since CH-7: a monthly limit
 * on your share, for one category or for everything, in the currency being
 * shown. Each is a meter for this calendar month, with a line saying where the
 * month's pace lands. The figures are always printed beside
 * the bar; colour only repeats what the words say.
 */

const SECTION = "px-4 pb-2 pt-7 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";
const LABEL = "pb-2 pt-4 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";

const budgetName = (c: SplitBudgetCategory) => (c === "all" ? "Everything" : (CATEGORY_META[c] ?? CATEGORY_META.general).label);

/** Account → Budgets: the budgets in one currency, over the page's own padding. */
export function BudgetsPage({
  me,
  expenses,
  budgets,
  loading,
  onRetry,
  primaryCurrency,
  personalGroupId,
  onSave,
  onRemove,
}: {
  me: string;
  /** The newest expenses across every group; null when they could not be loaded. */
  expenses: readonly SplitExpense[] | null;
  /** Your budgets, in any currency; null when they could not be loaded. */
  budgets: readonly SplitBudget[] | null;
  loading: boolean;
  onRetry: () => void;
  primaryCurrency: string;
  personalGroupId: string | null;
  onSave: (budget: { category: SplitBudgetCategory; currency: string; limitCents: number }) => Promise<void>;
  onRemove: (budget: { category: SplitBudgetCategory; currency: string }) => Promise<void>;
}) {
  const [now] = React.useState(() => new Date());
  // The same setting as Home's and Insights'.
  const [withPersonal] = useStoredFlag("opensplit.curveIncludesPersonal", true);
  const used = React.useMemo(
    () => [...new Set([...shareCurrencies(expenses ?? [], me), ...(budgets ?? []).map((b) => b.currency)])],
    [expenses, me, budgets],
  );
  const [picked, setPicked] = React.useState<string | null>(null);
  const currency = picked ?? (used.includes(primaryCurrency) ? primaryCurrency : (used[0] ?? primaryCurrency));
  const currencies = used.includes(primaryCurrency) ? used : [primaryCurrency, ...used];
  const rows = React.useMemo(
    () => shareRows(expenses ?? [], me, currency, withPersonal ? undefined : (e) => isPersonalExpense(e, me, personalGroupId)),
    [expenses, me, currency, withPersonal, personalGroupId],
  );

  if (loading) {
    return (
      <div aria-busy="true" aria-label="Loading budgets" className="animate-pulse space-y-6 motion-reduce:animate-none">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2">
            <div className="h-4 w-2/3 rounded bg-[var(--sw-bg-2)]" />
            <div className="h-1.5 rounded-full bg-[var(--sw-bg-2)]" />
          </div>
        ))}
      </div>
    );
  }
  if (!budgets || !expenses) {
    return (
      <div className="pt-8 text-center">
        <p className="text-[15px] text-[var(--sw-muted)]">Budgets can&apos;t be loaded right now.</p>
        <button type="button" onClick={onRetry} className="mt-2 px-3 py-2 text-[15px] font-bold text-[var(--sw-link)]">
          Try again
        </button>
      </div>
    );
  }
  return (
    <>
      <p className="text-[15px] text-[var(--sw-muted)]">
        A monthly limit on your share, for everything or for one category.
        {withPersonal ? "" : " Personal is left out, as you chose on Insights."}
      </p>
      {currencies.length > 1 && (
        <label className="mt-3 flex items-center gap-1.5 text-[13px] text-[var(--sw-muted)]">
          Currency
          <select
            value={currency}
            onChange={(e) => setPicked(e.target.value)}
            className="h-9 rounded-full border border-[var(--sw-line-strong)] bg-[var(--sw-bg)] px-2.5 text-[13px] font-bold text-[var(--sw-fg)]"
          >
            {currencies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="-mx-4">
        <BudgetsSection
          budgets={budgets}
          rows={rows}
          currency={currency}
          now={now}
          onSave={(category, limitCents) => onSave({ category, currency, limitCents })}
          onRemove={(category) => onRemove({ category, currency })}
        />
      </div>
    </>
  );
}

function BudgetsSection({
  budgets,
  rows,
  currency,
  now,
  onSave,
  onRemove,
}: {
  /** Your budgets, in any currency; the ones in `currency` are shown. */
  budgets: readonly SplitBudget[];
  /** Your shares in `currency`, any dates: the meters count this calendar month. */
  rows: readonly ShareRow[];
  currency: string;
  now: Date;
  /** Sets the budget for a category in `currency`. Rejects when it could not be saved. */
  onSave: (category: SplitBudgetCategory, limitCents: number) => Promise<void>;
  /** Removes the budget for a category in `currency`. Rejects when it could not be removed. */
  onRemove: (category: SplitBudgetCategory) => Promise<void>;
}) {
  const shown = React.useMemo(() => budgetsFor(budgets, currency), [budgets, currency]);
  const free = BUDGET_CATEGORIES.filter((c) => !shown.some((b) => b.category === c));
  // The sheet: closed, adding a new budget, or changing the one for a category.
  const [sheet, setSheet] = React.useState<{ editing: SplitBudgetCategory | null } | null>(null);
  // Back closes the sheet before the page under it.
  useBackLayers([[!!sheet, () => setSheet(null)]]);
  const editing = sheet?.editing ? (shown.find((b) => b.category === sheet.editing) ?? null) : null;

  return (
    <>
      {shown.length === 0 ? (
        <button
          type="button"
          onClick={() => setSheet({ editing: null })}
          className="mt-5 flex w-full items-center gap-3 border-y border-[var(--sw-line)] px-4 py-3 text-left text-[15px] text-[var(--sw-muted)] transition-colors hover:bg-[var(--sw-bg-2)]"
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">Set a monthly budget</span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
        </button>
      ) : (
        <>
          <h3 className={SECTION}>This month</h3>
          <ul className="border-t border-[var(--sw-line)]">
            {shown.map((b) => (
              <li key={b.category} className="border-b border-[var(--sw-line)]">
                <BudgetMeter budget={b} rows={rows} now={now} onOpen={() => setSheet({ editing: b.category })} />
              </li>
            ))}
          </ul>
          {free.length > 0 && (
            <button
              type="button"
              onClick={() => setSheet({ editing: null })}
              className="flex w-full items-center gap-2 px-4 py-3 text-left text-[15px] font-bold text-[var(--sw-link)]"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              Add a budget
            </button>
          )}
        </>
      )}
      <BudgetSheet
        open={!!sheet}
        editing={editing}
        free={free}
        currency={currency}
        onClose={() => setSheet(null)}
        onSave={onSave}
        onRemove={onRemove}
      />
    </>
  );
}

/** One budget: its name, "₹4,200 of ₹6,000", a thin bar, and where the pace lands. */
function BudgetMeter({ budget, rows, now, onOpen }: { budget: SplitBudget; rows: readonly ShareRow[]; now: Date; onOpen: () => void }) {
  const p = React.useMemo(() => budgetProgress(rows, budget.category, budget.limitCents, now), [rows, budget, now]);
  const money = (cents: number) => formatCents(cents, budget.currency);
  const over = p.overCents > 0;
  const name = budgetName(budget.category);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="block w-full px-4 py-3 text-left transition-colors hover:bg-[var(--sw-bg-2)]"
    >
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-[15px] font-bold">
          {name}
          <span className="sr-only"> budget, this month:</span>
        </span>
        <span className="flex items-center gap-1 text-[15px] tabular-nums">
          <span>
            <b className={over ? "text-[var(--sw-neg)]" : undefined}>{money(p.spentCents)}</b>
            <span className="text-[var(--sw-muted)]"> of {money(p.limitCents)}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--sw-muted)]" aria-hidden />
        </span>
      </span>
      <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[var(--sw-bg-3)]" aria-hidden>
        <span
          className={cn("block h-full rounded-full", over ? "bg-[var(--sw-neg)]" : "bg-[var(--sw-mark)]")}
          style={{ width: `${p.spentCents > 0 ? Math.max(2, p.fraction * 100) : 0}%` }}
        />
      </span>
      {over ? (
        <span className="mt-1.5 block text-[13px] font-bold text-[var(--sw-neg)]">
          {money(p.overCents)} over
          {p.projectedCents !== null && <span className="font-normal"> · on pace for {money(p.projectedCents)}</span>}
        </span>
      ) : p.projectedCents === null ? null : p.projectedOverCents > 0 ? (
        <span className="mt-1.5 block text-[13px] text-[var(--sw-neg)]">
          On pace for {money(p.projectedCents)}: <b>{money(p.projectedOverCents)} over</b>
        </span>
      ) : (
        <span className="mt-1.5 block text-[13px] text-[var(--sw-muted)]">On pace to stay under</span>
      )}
    </button>
  );
}

/** Add a budget (category or Everything, amount, Save), or change one (amount, Save, Remove). */
function BudgetSheet({
  open,
  editing,
  free,
  currency,
  onClose,
  onSave,
  onRemove,
}: {
  open: boolean;
  /** The budget being changed; null when adding one. */
  editing: SplitBudget | null;
  /** The categories with no budget yet, offered when adding. */
  free: readonly SplitBudgetCategory[];
  currency: string;
  onClose: () => void;
  onSave: (category: SplitBudgetCategory, limitCents: number) => Promise<void>;
  onRemove: (category: SplitBudgetCategory) => Promise<void>;
}) {
  const [category, setCategory] = React.useState<SplitBudgetCategory>("all");
  const [amount, setAmount] = React.useState("");
  const [busy, setBusy] = React.useState<"save" | "remove" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const formId = React.useId();

  // Each opening starts fresh: the budget's own figures, or the first free category.
  React.useEffect(() => {
    if (!open) return;
    setCategory(editing?.category ?? free[0] ?? "all");
    setAmount(editing ? String(editing.limitCents / 100) : "");
    setBusy(null);
    setError(null);
    if (editing) input.current?.focus();
    // Only when it opens: a refetch behind an open sheet must not wipe what was typed.
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const limitCents = budgetLimitFromInput(amount);
  const symbol = CURRENCIES.find((c) => c.code === currency)?.symbol ?? currency;

  const run = async (what: "save" | "remove") => {
    if (busy || (what === "save" && limitCents === null)) return;
    setBusy(what);
    setError(null);
    try {
      if (what === "save") await onSave(category, limitCents!);
      else await onRemove(category);
      onClose();
    } catch {
      setError(what === "save" ? "Could not save that. Try again." : "Could not remove that. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center text-[var(--sw-fg)] md:items-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="absolute inset-0 bg-black"
          />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ duration: 0.26, ease: [0.2, 0.8, 0.2, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label={editing ? `${budgetName(editing.category)} budget` : "Add a budget"}
            className="relative flex max-h-[88dvh] w-full max-w-[520px] flex-col rounded-t-[16px] bg-[var(--sw-bg)] pb-[env(safe-area-inset-bottom)] md:rounded-[12px]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--sw-line)] px-4 py-3">
              <h2 className="min-w-0 truncate text-[20px] font-bold">{editing ? `${budgetName(editing.category)} budget` : "Add a budget"}</h2>
              <button type="button" onClick={onClose} className="shrink-0 py-1 text-[15px] font-bold text-[var(--sw-link)]">
                Cancel
              </button>
            </div>
            <form
              id={formId}
              className="min-h-0 flex-1 overflow-y-auto px-4 pb-3"
              onSubmit={(e) => {
                e.preventDefault();
                void run("save");
              }}
            >
              {!editing && (
                <>
                  <p className={LABEL} id={`${formId}-for`}>
                    Budget for
                  </p>
                  <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${formId}-for`}>
                    {free.map((c) => {
                      const on = category === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setCategory(c)}
                          className={cn(
                            "shrink-0 rounded-full border px-4 py-1.5 text-[15px] font-bold",
                            on ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-fg)]" : "border-[var(--sw-line-strong)]",
                          )}
                        >
                          {c !== "all" && <span aria-hidden>{CATEGORY_META[c].emoji} </span>}
                          {budgetName(c)}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              <label className={cn(LABEL, "block")} htmlFor={`${formId}-amount`}>
                Monthly limit
              </label>
              <div className="flex items-baseline gap-2 border-b border-[var(--sw-line-strong)] pb-1 focus-within:border-[var(--sw-accent)]">
                <span className="shrink-0 text-[20px] text-[var(--sw-muted)]" aria-hidden>
                  {symbol}
                </span>
                <input
                  ref={input}
                  id={`${formId}-amount`}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, ""))}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  aria-describedby={`${formId}-hint`}
                  className="min-w-0 flex-1 border-0 bg-transparent text-[28px] font-bold tabular-nums text-[var(--sw-fg)] outline-none placeholder:text-[var(--sw-muted)]"
                />
              </div>
              <p id={`${formId}-hint`} className="pt-2 text-[13px] text-[var(--sw-muted)]">
                Counts your share of {category === "all" ? "every" : budgetName(category)} expense{category === "all" ? "" : "s"} in {currency}, each
                calendar month.
              </p>
              {error && (
                <p role="alert" className="pt-2 text-[15px] text-[var(--sw-err-fg)]">
                  {error}
                </p>
              )}
            </form>
            <div className="shrink-0 border-t border-[var(--sw-line)] px-4 py-3">
              <button
                type="submit"
                form={formId}
                disabled={limitCents === null || !!busy}
                className="h-11 w-full rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)] disabled:opacity-50"
              >
                {busy === "save" ? "Saving…" : "Save"}
              </button>
              {editing && (
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void run("remove")}
                  className="mt-1 h-11 w-full rounded-full text-[17px] font-bold text-[var(--sw-err-fg)] disabled:opacity-50"
                >
                  {busy === "remove" ? "Removing…" : "Remove"}
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
