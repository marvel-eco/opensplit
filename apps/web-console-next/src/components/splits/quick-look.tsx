"use client";

import * as React from "react";
import { animate, useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowUp, Equal } from "lucide-react";
import type { SplitExpense, SplitExpenseCategory } from "@saas/contracts/splits";
import { cn } from "@/lib/cn";
import { isPersonalExpense, previousWords } from "@/lib/insights";
import { drillRows, phoneFigures } from "@/lib/insights-source";
import { CATEGORY_META, formatCents } from "@/lib/splits-format";
import { CategoryTile } from "./kit";

/** How much of Home stays in sight, and how wide the panel gets on a computer. */
const STRIP = 52;
const WIDEST = 380;
export const peekWidth = (screen: number) => Math.min(screen - STRIP, WIDEST);

/** After the finger lets go: a flick decides, otherwise whether it is past half way. Speed in px a second, right is positive. */
export function opensAfter(at: number, width: number, speed: number): boolean {
  if (Math.abs(speed) > 350) return speed > 0;
  return at > width / 2;
}

/** Whether a move is a pull to the side: null while it is too short to tell. */
export function sideways(dx: number, dy: number): boolean | null {
  if (Math.hypot(dx, dy) < 10) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.4;
}

/**
 * IV-2: a pull to the right slides Home aside like a card, with the quick look
 * underneath. The page's parts carry `sw-home-card` and move by `--peek`
 * together; moving them one by one keeps the bar and the button where they are.
 */
export function useSlideAside(root: React.RefObject<HTMLElement | null>, enabled: boolean) {
  const reduce = useReducedMotion();
  const [open, setOpen] = React.useState(false);
  /** Anything of the panel in sight. */
  const [showing, setShowing] = React.useState(false);
  const at = React.useRef(0);
  const run = React.useRef<{ stop: () => void } | null>(null);

  const put = React.useCallback(
    (x: number) => {
      const el = root.current;
      if (!el) return;
      const w = peekWidth(window.innerWidth);
      at.current = Math.max(0, Math.min(w, x));
      el.style.setProperty("--peek", `${at.current}px`);
      el.style.setProperty("--peek-part", String(at.current / w));
      if (at.current > 0) el.dataset.peek = "1";
      else delete el.dataset.peek;
      setShowing(at.current > 0);
    },
    [root],
  );
  const settle = React.useCallback(
    (to: boolean, speed = 0) => {
      run.current?.stop();
      setOpen(to);
      const end = to ? peekWidth(window.innerWidth) : 0;
      if (reduce) return put(end);
      run.current = animate(at.current, end, { type: "spring", stiffness: 210, damping: to ? 25 : 29, velocity: speed, restDelta: 0.5, onUpdate: put, onComplete: () => put(end) });
    },
    [put, reduce],
  );

  React.useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (!enabled) {
      // Another page took over: Home goes back to its place behind it.
      if (at.current > 0) settle(false);
      return;
    }
    let from: { x: number; y: number; at: number } | null = null;
    let side: boolean | null = null;
    let last = { x: 0, t: 0, v: 0 };
    const start = (e: TouchEvent) => {
      from = null;
      const t = e.touches[0]!;
      const target = e.target as Element;
      // The graph and the range control have their own sideways moves, and the very edge is the browser's.
      if (e.touches.length > 1 || (at.current === 0 && (t.clientX < 24 || target.closest("[data-no-peek], [role=dialog], input, select, .sw-nav-web")))) return;
      from = { x: t.clientX, y: t.clientY, at: at.current };
      side = null;
      last = { x: t.clientX, t: e.timeStamp, v: 0 };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const t = e.touches[0]!;
      const dx = t.clientX - from.x;
      if (side === null) {
        side = sideways(dx, t.clientY - from.y);
        // A pull to the left with Home in place is nothing of ours.
        if (side && from.at === 0 && dx < 0) side = false;
        if (side) run.current?.stop();
      }
      if (side === false) {
        from = null;
        return;
      }
      if (!side) return;
      e.preventDefault();
      e.stopPropagation();
      const dt = e.timeStamp - last.t;
      if (dt > 0) last = { x: t.clientX, t: e.timeStamp, v: ((t.clientX - last.x) / dt) * 1000 };
      put(from.at + dx);
    };
    const finish = (e: TouchEvent) => {
      if (from && side) {
        e.stopPropagation();
        // A finger that rested before letting go isn't a flick.
        const speed = e.timeStamp - last.t > 80 ? 0 : last.v;
        settle(opensAfter(at.current, peekWidth(window.innerWidth), speed), speed);
      }
      from = null;
      side = null;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && at.current > 0) settle(false);
    };
    const resize = () => at.current > 0 && settle(true);
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", finish);
    el.addEventListener("touchcancel", finish);
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", finish);
      el.removeEventListener("touchcancel", finish);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", key);
    };
  }, [root, enabled, put, settle]);

  return { open, showing, show: () => settle(true), close: () => settle(false) };
}

/** Five seconds of figures: the last 30 days, your share, your main currency. */
export function QuickLook({
  open,
  me,
  expenses,
  currency,
  personal,
  personalGroupId,
  loadedFrom,
  onFull,
  onExpense,
  onClose,
}: {
  open: boolean;
  me: string;
  /** The same list Home adds up, so both say the same. */
  expenses: SplitExpense[];
  currency: string;
  /** Home's "Include Personal". */
  personal: boolean;
  personalGroupId: string | null;
  /** The oldest day in `expenses` when that list was cut short. */
  loadedFrom: string | null;
  onFull: (category?: SplitExpenseCategory) => void;
  onExpense: (e: SplitExpense) => void;
  onClose: () => void;
}) {
  const title = React.useRef<HTMLHeadingElement | null>(null);
  React.useEffect(() => {
    if (open) title.current?.focus({ preventScroll: true });
  }, [open]);
  const now = new Date();
  const fig = phoneFigures(
    expenses,
    me,
    { range: "1M", currency, personal },
    (e) => isPersonalExpense(e, me, personalGroupId),
    now,
    { personalGroupId, loadedFrom },
  );
  const top = fig.cats.slice(0, 3);
  const rest = fig.cats.slice(3);
  const biggest = drillRows({ kind: "largest" }, fig.rows)[0];
  const diff = fig.previous ? fig.total - fig.previous.total : 0;
  const Icon = diff > 0 ? ArrowUp : diff < 0 ? ArrowDown : Equal;

  return (
    <>
      <section
        aria-label="Quick look at Insights"
        inert={!open}
        className="sw-peek absolute inset-y-0 left-0 z-0 flex flex-col overflow-y-auto bg-[var(--sw-bg-2)] px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-[max(20px,calc(env(safe-area-inset-top)_+_12px))] [--sw-muted:var(--sw-fg-2)]"
        style={{ width: `min(calc(100vw - ${STRIP}px), ${WIDEST}px)` }}
      >
        <h2 ref={title} tabIndex={-1} className="text-[20px] font-bold outline-none">
          The last 30 days
        </h2>
        <p className="mt-6 text-[13px] text-[var(--sw-muted)]">Your share{personal ? "" : ", without Personal"}</p>
        <p className="mt-1 text-[40px] font-bold leading-none tracking-[-0.02em]">{formatCents(fig.total, currency)}</p>
        {fig.previous && (
          <p className="mt-2 flex items-start gap-1 text-[15px] leading-5">
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {diff === 0 ? `The same as ${previousWords("1M", fig.previous, now)}` : `${formatCents(Math.abs(diff), currency)} ${diff > 0 ? "more" : "less"} than ${previousWords("1M", fig.previous, now)}`}
          </p>
        )}
        {fig.count === 0 ? (
          <p className="mt-8 text-[15px] text-[var(--sw-muted)]">Nothing spent in the last 30 days.</p>
        ) : (
          <>
            <div className="mt-6 flex h-3 gap-[2px] overflow-hidden rounded-full" aria-hidden>
              {fig.cats.map((c) => (
                <span key={c.category} className="min-w-[3px]" style={{ flexGrow: c.cents, background: `var(--sw-cat-${c.category})` }} />
              ))}
            </div>
            <ul className="-mx-2 mt-3">
              {top.map((c) => (
                <li key={c.category}>
                  <button type="button" onClick={() => onFull(c.category)} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 text-left text-[15px]">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: `var(--sw-cat-${c.category})` }} aria-hidden />
                    <span className="flex-1">{(CATEGORY_META[c.category] ?? CATEGORY_META.general).label}</span>
                    <span className="font-bold tabular-nums">{formatCents(c.cents, currency)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {rest.length > 0 && (
              <p className="text-[13px] text-[var(--sw-muted)]">
                {rest.length} more {rest.length === 1 ? "category" : "categories"}, {formatCents(rest.reduce((a, c) => a + c.cents, 0), currency)}
              </p>
            )}
            {biggest && (
              <>
                <h3 className="mt-7 text-[13px] text-[var(--sw-muted)]">Biggest expense</h3>
                <button type="button" onClick={() => onExpense(biggest.expense)} className="-mx-2 mt-1 flex min-h-14 items-center gap-3 rounded-xl px-2 text-left">
                  <CategoryTile category={biggest.expense.category} size={36} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{biggest.expense.description || "Untitled"}</span>
                  <span className="shrink-0 text-[15px] tabular-nums">{formatCents(biggest.cents, currency)}</span>
                </button>
              </>
            )}
          </>
        )}
        <div className="flex-1" />
        <button type="button" onClick={() => onFull()} className="mt-6 h-12 w-full shrink-0 rounded-full bg-[var(--sw-main)] text-[15px] font-bold text-[var(--sw-on-main)]">
          See full insights
        </button>
      </section>
      {/* What is left of Home is one button; nothing else in it can be tapped. */}
      <button
        type="button"
        aria-label="Back to Home"
        onClick={onClose}
        tabIndex={open ? 0 : -1}
        className={cn("sw-peek-strip absolute inset-y-0 right-0 z-[55] bg-black", !open && "pointer-events-none")}
      />
    </>
  );
}

/** The parts of Home move together; the panel arrives from a little further back. */
export const QUICK_LOOK_CSS = `
.sw-root[data-peek] > .sw-home-card { translate: var(--peek) 0; }
.sw-root[data-peek] > header.sw-home-card, .sw-root[data-peek] > .sw-home-foot { box-shadow: -10px 0 30px rgba(0,0,0,calc(0.14 * var(--peek-part))); }
.sw-root[data-peek] > header.sw-home-card { border-top-left-radius: calc(36px * var(--peek-part)); }
.sw-root[data-peek] > .sw-home-foot { background: var(--sw-bg); border-bottom-left-radius: calc(36px * var(--peek-part)); }
.sw-peek { visibility: hidden; }
.sw-root[data-peek] > .sw-peek { visibility: visible; opacity: calc(0.25 + 0.75 * var(--peek-part)); transform: translateX(calc(-46px * (1 - var(--peek-part)))) scale(calc(0.93 + 0.07 * var(--peek-part))); }
.sw-peek-strip { visibility: hidden; }
.sw-root[data-peek] > .sw-peek-strip { visibility: visible; left: var(--peek); opacity: calc(0.08 * var(--peek-part)); }
@media (prefers-reduced-motion: reduce) { .sw-root[data-peek] > .sw-peek { transform: none; animation: sw-peek-in 0.2s ease-out; } @keyframes sw-peek-in { from { opacity: 0; } } }
`;
