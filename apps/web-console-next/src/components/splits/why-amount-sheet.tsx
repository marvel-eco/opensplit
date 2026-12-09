"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft } from "lucide-react";
import type { BreakdownRow } from "@/lib/balance-breakdown";
import { formatCents, formatShortDate } from "@/lib/splits-format";
import { cn } from "@/lib/cn";
import { CategoryTile, ROUND_BTN } from "./kit";

export interface WhyAmount {
  /** The line being explained, e.g. "You owe Sam ₹450.00". */
  title: string;
  groupName: string;
  /** One or two plain sentences above the list. */
  intro: string;
  rows: BreakdownRow[];
  totalLabel: string;
  totalCents: number;
  currency: string;
}

const signed = (cents: number, currency: string) => `${cents < 0 ? "−" : "+"}${formatCents(Math.abs(cents), currency)}`;

/** "Why this amount?" as a page: every expense and payment behind one balance line, adding up to it. */
export function WhyAmountSheet({
  why,
  onClose,
  onOpenExpense,
  onOpenPayment,
}: {
  why: WhyAmount | null;
  onClose: () => void;
  onOpenExpense: (id: string) => void;
  onOpenPayment: (id: string) => void;
}) {
  React.useEffect(() => {
    if (!why) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [why, onClose]);

  return (
    <AnimatePresence>
      {why && (
        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          className="fixed inset-0 z-[60] flex flex-col bg-[var(--sw-bg)] text-[var(--sw-fg)]"
          role="dialog"
          aria-label="Why this amount?"
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[var(--sw-line)] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
            <button type="button" aria-label="Back" onClick={onClose} className={ROUND_BTN}>
              <ChevronLeft className="h-6 w-6" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-[20px] font-bold">Why this amount?</h2>
              <p className="truncate text-[15px] text-[var(--sw-muted)]">{why.groupName}</p>
            </div>
          </header>
          <div className="mx-auto min-h-0 w-full max-w-[560px] flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+24px)]">
            <div className="border-b border-[var(--sw-line)] px-4 py-4">
              <p className="text-[17px] font-bold">{why.title}</p>
              <p className="mt-1 text-[15px] text-[var(--sw-muted)]">{why.intro}</p>
            </div>
            {why.rows.length === 0 ? (
              <p className="px-4 py-6 text-[15px] text-[var(--sw-muted)]">Nothing to list yet.</p>
            ) : (
              <ul>
                {why.rows.map((r) => {
                  const date = r.date ? formatShortDate(r.date) : null;
                  const body = (
                    <>
                      <div className="w-9 shrink-0 text-center leading-tight text-[var(--sw-muted)]">
                        {date && (
                          <>
                            <div className="text-[13px] capitalize">{date.month.toLowerCase()}</div>
                            <div className="text-[17px]">{date.day}</div>
                          </>
                        )}
                      </div>
                      {r.kind === "expense" && r.expense ? (
                        <CategoryTile category={r.expense.category} size={40} />
                      ) : (
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] bg-[var(--sw-tint)] text-[20px]" aria-hidden>
                          {r.kind === "payment" ? "💵" : "…"}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[17px]">{r.label}</p>
                        {r.kind === "expense" && r.expense && (
                          <p className="truncate text-[15px] text-[var(--sw-muted)]">
                            {formatCents(r.expense.amountCents, r.expense.currency)} in total
                          </p>
                        )}
                      </div>
                      <p className={cn("shrink-0 text-[17px] font-bold tabular-nums", r.cents < 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
                        {signed(r.cents, why.currency)}
                      </p>
                    </>
                  );
                  return (
                    <li key={`${r.kind}-${r.id}`}>
                      {r.kind === "rest" ? (
                        <div className="flex items-center gap-3 px-4 py-3">{body}</div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => (r.kind === "expense" ? onOpenExpense(r.id) : onOpenPayment(r.id))}
                          className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-[var(--sw-bg-2)] md:hover:bg-[var(--sw-bg-2)]"
                        >
                          {body}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex items-center justify-between gap-3 border-t border-[var(--sw-line-strong)] px-4 py-4 text-[17px] font-bold">
              <span>{why.totalLabel}</span>
              <span className={cn("tabular-nums", why.totalCents < 0 ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]")}>
                {formatCents(Math.abs(why.totalCents), why.currency)}
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
