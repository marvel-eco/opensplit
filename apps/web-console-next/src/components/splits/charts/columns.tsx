"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/cn";

export interface ColumnDatum {
  id: string;
  /** Under the axis, e.g. "24 Nov". */
  label: string;
  /** In the tooltip, e.g. "24 – 30 Nov". */
  title: string;
  value: number;
}

/** Room above the plot for the tallest column's label. */
const TOP = 24;
/** At most this many labels under the axis. */
const MAX_LABELS = 4;

/**
 * Columns over time (CH-7): one hue, square on the baseline, with a dashed
 * line at the average. Only the tallest column prints its value; each one
 * reads out in a tooltip on hover, focus or tap. The whole slot is the
 * target, not just the column. Arrow keys move between columns.
 */
export function Columns({
  data,
  average,
  selected,
  onSelect,
  format,
  formatShort,
  label,
  height = 132,
}: {
  data: readonly ColumnDatum[];
  average: number;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Exact, for the tooltip. */
  format: (v: number) => string;
  /** Brief, for the labels printed on the chart. */
  formatShort: (v: number) => string;
  /** Names the chart to a screen reader. */
  label: string;
  height?: number;
}) {
  const reduce = useReducedMotion();
  const [over, setOver] = React.useState<string | null>(null);
  const buttons = React.useRef<Array<HTMLButtonElement | null>>([]);
  const n = data.length;
  const max = Math.max(1, ...data.map((d) => d.value));
  const tallest = data.findIndex((d) => d.value === max);
  const chosen = data.findIndex((d) => d.id === selected);
  const active = over !== null ? data.findIndex((d) => d.id === over) : chosen;
  const tabStop = chosen >= 0 ? chosen : n - 1;
  const centre = (i: number) => ((i + 0.5) / n) * 100;
  const avgBottom = (average / max) * height;
  const k = Math.min(n, MAX_LABELS);
  const labelled = k <= 1 ? [0] : Array.from({ length: k }, (_, j) => Math.round((j * (n - 1)) / (k - 1)));

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const to = e.key === "ArrowLeft" ? i - 1 : e.key === "ArrowRight" ? i + 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (to === null) return;
    e.preventDefault();
    buttons.current[Math.max(0, Math.min(n - 1, to))]?.focus();
  };

  return (
    <div className="grid select-none grid-cols-[minmax(0,1fr)_auto] gap-x-2">
      <div className="relative" style={{ height: height + TOP }}>
        <div role="group" aria-label={label} className="absolute inset-0 flex" onPointerLeave={() => setOver(null)}>
          {data.map((d, i) => (
            <button
              key={d.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              tabIndex={i === tabStop ? 0 : -1}
              aria-pressed={d.id === selected}
              aria-label={`${d.title}: ${format(d.value)}`}
              onClick={() => onSelect(d.id === selected ? null : d.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOver(d.id)}
              onBlur={() => setOver(null)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setOver(d.id)}
              className="flex h-full min-w-0 flex-1 items-end justify-center px-px"
            >
              {d.value > 0 && (
                <motion.span
                  key={`${d.id}:${d.value}:${max}`}
                  aria-hidden
                  initial={reduce ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
                  className={cn("block w-full max-w-6 origin-bottom rounded-t-[4px] bg-[var(--sw-mark)]", active >= 0 && active !== i && "opacity-50")}
                  style={{ height: Math.max(2, (d.value / max) * height) }}
                />
              )}
            </button>
          ))}
        </div>
        <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-[var(--sw-line-strong)]" />
        {average > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-[var(--sw-fg-2)]"
            style={{ bottom: avgBottom }}
          />
        )}
        {tallest >= 0 && data[tallest]!.value > 0 && active < 0 && <Floating at={centre(tallest)} bottom={height + 3}>{formatShort(max)}</Floating>}
        {active >= 0 && (
          <Floating at={centre(active)} bottom={height + 3} tip>
            <b>{format(data[active]!.value)}</b> · {data[active]!.title}
          </Floating>
        )}
      </div>
      {/* The average's name and number, level with its line. */}
      <div className="relative text-[13px] leading-[16px] text-[var(--sw-muted)]" style={{ height: height + TOP }}>
        <span className="invisible block whitespace-nowrap" aria-hidden>
          {formatShort(average)}
        </span>
        {average > 0 && (
          <span className="absolute left-0 whitespace-nowrap" style={{ bottom: Math.max(0, avgBottom - 16) }}>
            <span className="block">Average</span>
            <span className="block tabular-nums">{formatShort(average)}</span>
          </span>
        )}
        <span className="invisible block" aria-hidden>
          Average
        </span>
      </div>
      <div className="relative mt-1 h-[18px] text-[13px] text-[var(--sw-muted)]" aria-hidden>
        {labelled.map((i) => (
          <Floating key={data[i]!.id} at={centre(i)} bottom={0} muted>
            {data[i]!.label}
          </Floating>
        ))}
      </div>
    </div>
  );
}

/** Text centred on a point of the plot, moved in just enough to stay inside it. */
function Floating({ at, bottom, tip = false, muted = false, children }: { at: number; bottom: number; tip?: boolean; muted?: boolean; children: React.ReactNode }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const [shift, setShift] = React.useState(0);
  React.useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.offsetParent as HTMLElement | null;
    if (!el || !box) return;
    const place = () => {
      const centre = (at / 100) * box.clientWidth;
      const left = Math.max(0, Math.min(box.clientWidth - el.offsetWidth, centre - el.offsetWidth / 2));
      setShift(left);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box);
    watch.observe(el);
    return () => watch.disconnect();
  }, [at]);
  return (
    <span
      ref={ref}
      className={cn(
        "pointer-events-none absolute left-0 z-10 whitespace-nowrap text-[13px] tabular-nums",
        tip ? "rounded-lg bg-[var(--sw-fg)] px-2 py-0.5 text-[var(--sw-bg)]" : muted ? "text-[var(--sw-muted)]" : "font-bold text-[var(--sw-fg)]",
      )}
      style={{ bottom, transform: `translateX(${shift}px)` }}
    >
      {children}
    </span>
  );
}
