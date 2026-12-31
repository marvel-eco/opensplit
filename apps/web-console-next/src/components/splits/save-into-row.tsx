"use client";

import * as React from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import type { SplitExpense, SplitExpenseCategory } from "@saas/contracts/splits";
import { formatCents } from "@/lib/splits-format";
import { CategoryTile } from "./kit";

/** Saving a split (SV-2): the window shrinks into its row, and the row says how the save is going. */

export type RowSave = "saving" | "waiting" | "refused" | "saved";

/** The window's trip into the row. A save answered within it never shows a ring. */
export const FLIGHT_MS = 420;
/** Once the ring is up it stays this long, so it never just flashes. */
const RING_MIN_MS = 600;
const RING_CLOSE_MS = 320;
/** How long the tick and "Saved" stay before it is an ordinary row again. */
const TICK_MS = 1500;

type Phase = "quiet" | "ring" | "closing" | "tick" | "stopped" | "plain";

/** What the row shows for a save, with no flicker however quickly it is answered. */
export function useSavePhase(state: RowSave | undefined): Phase {
  const [phase, setPhase] = React.useState<Phase>(state === "saving" ? "quiet" : state ? "stopped" : "plain");
  const ringSince = React.useRef(0);
  React.useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (ms: number, next: Phase) => (timer = setTimeout(() => setPhase(next), Math.max(0, ms)));
    if (state === "waiting" || state === "refused") {
      if (phase !== "stopped") setPhase("stopped");
    } else if (state === "saving") {
      if (phase === "quiet") {
        timer = setTimeout(() => {
          ringSince.current = Date.now();
          setPhase("ring");
        }, FLIGHT_MS);
      } else if (phase !== "ring") {
        // Sent again after it stopped: show at once that something is happening.
        ringSince.current = Date.now();
        setPhase("ring");
      }
    } else if (state === "saved") {
      if (phase === "quiet" || phase === "stopped") setPhase("tick");
      else if (phase === "ring") later(ringSince.current + RING_MIN_MS - Date.now(), "closing");
      else if (phase === "closing") later(RING_CLOSE_MS, "tick");
      else if (phase === "tick") later(TICK_MS, "plain");
    } else if (phase !== "plain" && phase !== "tick") {
      setPhase("plain");
    } else if (phase === "tick") {
      later(TICK_MS, "plain");
    }
    return () => clearTimeout(timer);
  }, [state, phase]);
  return phase;
}

/** Gives a row its phase, so its picture and its words move together. */
export function SavingRow({ state, children }: { state: RowSave | undefined; children: (phase: Phase) => React.ReactNode }) {
  return <>{children(useSavePhase(state))}</>;
}

/** The row's picture with a ring turning round it while it saves, then a tick. */
export function SaveTile({ category, phase }: { category: SplitExpenseCategory; phase: Phase }) {
  const still = useReducedMotion();
  const ring = phase === "ring" || phase === "closing" || phase === "stopped";
  const r = 21.5;
  const around = 2 * Math.PI * r;
  return (
    <span className="relative shrink-0" data-save-phase={phase === "plain" ? undefined : phase}>
      <CategoryTile category={category} size={40} />
      {ring && (
        <motion.svg
          aria-hidden
          viewBox="0 0 46 46"
          className={`pointer-events-none absolute -inset-[3px] h-[46px] w-[46px] ${phase === "stopped" ? "text-[var(--sw-neg)]" : "text-[var(--sw-pos)]"}`}
          initial={{ opacity: 0 }}
          animate={phase === "ring" && !still ? { opacity: 1, rotate: 360 } : { opacity: 1 }}
          transition={{ opacity: { duration: 0.15 }, rotate: { duration: 1, ease: "linear", repeat: Infinity } }}
        >
          <motion.circle
            cx="23"
            cy="23"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            initial={false}
            animate={{ strokeDasharray: phase === "closing" ? `${around} 0` : `${around * (phase === "stopped" ? 0.08 : 0.28)} ${around * (phase === "stopped" ? 0.0867 : 0.72)}` }}
            transition={{ duration: still ? 0 : RING_CLOSE_MS / 1000, ease: "easeOut" }}
          />
        </motion.svg>
      )}
      {phase === "tick" && (
        <motion.span
          aria-hidden
          initial={still ? { opacity: 0 } : { scale: 0 }}
          animate={still ? { opacity: 1 } : { scale: 1 }}
          transition={still ? { duration: 0.15 } : { type: "spring", stiffness: 520, damping: 22 }}
          className="absolute inset-0 flex items-center justify-center rounded-full bg-[var(--sw-main)] text-[var(--sw-on-main)]"
        >
          <Check className="h-6 w-6" strokeWidth={3} />
        </motion.span>
      )}
    </span>
  );
}

/** The words that go with the ring and the tick; null when it is an ordinary row. */
export const phaseWords = (phase: Phase): string | null => (phase === "ring" || phase === "closing" ? "Saving…" : phase === "tick" ? "Saved" : null);

export interface Flight {
  expense: SplitExpense;
  /** Where the window was when Save was tapped. */
  from: { left: number; top: number; width: number; height: number };
}

const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-expense-row="${CSS.escape(id)}"]`);

/** Whether a split's row can be seen now. */
export function rowOnScreen(id: string): boolean {
  const box = rowOf(id)?.getBoundingClientRect();
  return !!box && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
}

/** The Add expense window, shrinking into the split's row on the page behind it. */
export function SaveFlight({ flight, onLanded }: { flight: Flight; onLanded: () => void }) {
  const { expense, from } = flight;
  const still = useReducedMotion();
  const left = useMotionValue(from.left);
  const top = useMotionValue(from.top);
  const width = useMotionValue(from.width);
  const height = useMotionValue(from.height);
  const radius = useMotionValue(14);
  const opacity = useMotionValue(1);
  const landed = React.useRef(onLanded);
  landed.current = onLanded;

  React.useLayoutEffect(() => {
    let frame = 0;
    let tries = 0;
    let done = false;
    const runs: Array<{ stop: () => void }> = [];
    const finish = () => {
      if (done) return;
      done = true;
      landed.current();
    };
    const leave = () => {
      runs.push(animate(opacity, 0, { duration: 0.16, onComplete: finish }));
    };
    const go = () => {
      const row = rowOf(expense.id);
      // The page behind may still be opening. Without a row (a filter hides it), the window just fades.
      if (!row) {
        if (++tries > 20) return leave();
        frame = requestAnimationFrame(go);
        return;
      }
      let box = row.getBoundingClientRect();
      if (box.top < 80 || box.bottom > window.innerHeight - 90) {
        row.scrollIntoView({ block: "center" });
        box = row.getBoundingClientRect();
      }
      if (still) return leave();
      const move = { duration: FLIGHT_MS / 1000, ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number] };
      runs.push(animate(left, box.left, move), animate(top, box.top, move), animate(width, box.width, move), animate(height, box.height, move), animate(radius, 0, move));
      runs.push(animate(opacity, 0, { duration: 0.12, delay: move.duration - 0.06, onComplete: finish }));
    };
    frame = requestAnimationFrame(go);
    const limit = setTimeout(finish, 1500);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(limit);
      for (const r of runs) r.stop();
    };
    // One trip per flight.
  }, []);

  return (
    <motion.div
      aria-hidden
      style={{ left, top, width, height, borderRadius: radius, opacity }}
      className="pointer-events-none fixed z-[75] overflow-hidden bg-[var(--sw-bg)] text-[var(--sw-fg)] shadow-[0_10px_40px_rgba(0,0,0,0.25)]"
    >
      {/* Laid out like the row, so the picture and the title glide to their places in it. */}
      <div className="flex w-full items-center gap-3 px-4 py-3">
        <div className="w-9 shrink-0" />
        <CategoryTile category={expense.category} size={40} />
        <p className="min-w-0 flex-1 truncate text-[17px] md:font-bold">{expense.description}</p>
        <p className="shrink-0 text-[17px] font-bold">{formatCents(expense.amountCents, expense.currency)}</p>
      </div>
    </motion.div>
  );
}
