"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { SplitExpenseCategory } from "@saas/contracts/splits";
import { type FeedFilter, NO_FEED_FILTER, feedFilterCount } from "@/lib/feed-filter";
import { CATEGORY_META } from "@/lib/splits-format";
import { cn } from "@/lib/cn";

const SECTION = "px-4 pb-2 pt-4 text-[13px] font-bold uppercase tracking-wide text-[var(--sw-muted)]";

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-full border px-4 py-1.5 text-[15px] font-bold",
        on ? "border-[var(--sw-accent)] bg-[var(--sw-tint)] text-[var(--sw-fg)]" : "border-[var(--sw-line-strong)]",
      )}
    >
      {children}
    </button>
  );
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, 1)).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Narrow a group or friend feed by person, category and month. Picks apply at once. */
export function FeedFilterSheet({
  open,
  onClose,
  filter,
  onChange,
  people,
  categories,
  months,
}: {
  open: boolean;
  onClose: () => void;
  filter: FeedFilter;
  onChange: (f: FeedFilter) => void;
  /** Empty hides the Person section (a friend's page is already one person). */
  people: Array<{ userId: string; name: string }>;
  categories: SplitExpenseCategory[];
  months: string[];
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const count = feedFilterCount(filter);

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
            aria-label="Filter expenses"
            className="relative flex max-h-[80dvh] w-full max-w-[520px] flex-col rounded-t-[16px] bg-[var(--sw-bg)] pb-[env(safe-area-inset-bottom)] md:rounded-[12px]"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-[var(--sw-line)] px-4 py-3">
              <h2 className="text-[20px] font-bold">Filter</h2>
              <button
                type="button"
                disabled={count === 0}
                onClick={() => onChange(NO_FEED_FILTER)}
                className="text-[15px] font-bold text-[var(--sw-fg)] disabled:text-[var(--sw-muted)] disabled:opacity-60"
              >
                Clear
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {people.length > 0 && (
                <>
                  <p className={SECTION}>Person</p>
                  <div className="flex flex-wrap gap-2 px-4">
                    <Pill on={!filter.personId} onClick={() => onChange({ ...filter, personId: null })}>
                      Everyone
                    </Pill>
                    {people.map((p) => (
                      <Pill key={p.userId} on={filter.personId === p.userId} onClick={() => onChange({ ...filter, personId: p.userId })}>
                        {p.name}
                      </Pill>
                    ))}
                  </div>
                </>
              )}
              {categories.length > 0 && (
                <>
                  <p className={SECTION}>Category</p>
                  <div className="flex flex-wrap gap-2 px-4">
                    <Pill on={!filter.category} onClick={() => onChange({ ...filter, category: null })}>
                      All
                    </Pill>
                    {categories.map((c) => (
                      <Pill key={c} on={filter.category === c} onClick={() => onChange({ ...filter, category: c })}>
                        <span aria-hidden>{CATEGORY_META[c].emoji}</span> {CATEGORY_META[c].label}
                      </Pill>
                    ))}
                  </div>
                </>
              )}
              {months.length > 0 && (
                <>
                  <p className={SECTION}>Month</p>
                  <div className="flex flex-wrap gap-2 px-4">
                    <Pill on={!filter.month} onClick={() => onChange({ ...filter, month: null })}>
                      Any time
                    </Pill>
                    {months.map((m) => (
                      <Pill key={m} on={filter.month === m} onClick={() => onChange({ ...filter, month: m })}>
                        {monthLabel(m)}
                      </Pill>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="shrink-0 border-t border-[var(--sw-line)] px-4 py-3">
              <button type="button" onClick={onClose} className="h-11 w-full rounded-full bg-[var(--sw-main)] text-[17px] font-bold text-[var(--sw-on-main)]">
                Done
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
