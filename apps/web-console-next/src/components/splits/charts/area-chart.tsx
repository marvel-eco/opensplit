"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** Smooth path through points (monotone-ish cubic, midpoint control points). */
export function smoothPath(pts: ReadonlyArray<readonly [number, number]>): string {
  if (pts.length === 0) return "";
  let d = `M ${pts[0]![0]} ${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const cx = (x0 + x1) / 2;
    d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
  }
  return d;
}

/**
 * Drag (or hover) across a chart to read a point. Returns the hovered index
 * while the pointer is down/over, plus handlers for the chart's hit area.
 */
export function useScrub(count: number) {
  const [index, setIndex] = React.useState<number | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  const pick = (clientX: number) => {
    const el = ref.current;
    if (!el || count < 1) return;
    const r = el.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    setIndex(count === 1 ? 0 : Math.round(p * (count - 1)));
  };
  return {
    index,
    ref,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        pick(e.clientX);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (e.pointerType === "mouse" || e.buttons > 0) pick(e.clientX);
      },
      onPointerUp: () => setIndex(null),
      onPointerCancel: () => setIndex(null),
      onPointerLeave: (e: React.PointerEvent) => {
        if (e.pointerType === "mouse") setIndex(null);
      },
    },
  };
}

export interface AreaPoint {
  label: string;
  /** Long label for the tooltip, e.g. "November 2026". */
  title: string;
  value: number;
}

/**
 * Area chart with a drag-to-read tooltip, an optional dashed "previous period"
 * line behind it, and tap-to-select. Flat: no card, sits on the page.
 */
export function AreaChart({
  points,
  compare,
  selected,
  onSelect,
  format,
  height = 110,
  color = "var(--sw-teal)",
  showLabels = true,
  animate: animateIn = true,
}: {
  /** false: draw at once (same data as last time it was shown). */
  animate?: boolean;
  points: AreaPoint[];
  compare?: number[];
  selected?: number | null;
  onSelect?: (i: number) => void;
  format: (v: number) => string;
  height?: number;
  color?: string;
  showLabels?: boolean;
}) {
  const reduce = useReducedMotion() || !animateIn;
  const id = React.useId().replace(/:/g, "");
  const W = 320;
  const H = height;
  const n = points.length;
  const max = Math.max(1, ...points.map((p) => p.value), ...(compare ?? []));
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v: number) => H - 6 - (v / max) * (H - 18);
  const pts = points.map((p, i) => [x(i), y(p.value)] as const);
  const line = smoothPath(pts);
  const cmp = compare && compare.length === n ? smoothPath(compare.map((v, i) => [x(i), y(v)] as const)) : null;
  const scrub = useScrub(n);
  const active = scrub.index ?? selected ?? null;
  const dataKey = points.map((p) => p.value).join(",");

  // At most 6 evenly spaced axis labels so 30 days or a year stays readable.
  const k = Math.min(n, 6);
  const shown = new Set(k <= 1 ? [0] : Array.from({ length: k }, (_, j) => Math.round((j * (n - 1)) / (k - 1))));

  return (
    <div className="relative mt-3 select-none">
      <div
        ref={scrub.ref}
        className="relative touch-pan-y"
        style={{ height: H }}
        {...scrub.handlers}
        onPointerUp={() => {
          if (scrub.index !== null && onSelect) onSelect(scrub.index);
          scrub.handlers.onPointerUp();
        }}
        role="img"
        aria-label={points.map((p) => `${p.title}: ${format(p.value)}`).join(", ")}
      >
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full overflow-visible" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={`fill-${id}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.2" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          {cmp && (
            <path
              d={cmp}
              fill="none"
              stroke="var(--sw-muted)"
              strokeOpacity="0.55"
              strokeWidth="1.5"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
          <motion.path
            key={`a-${dataKey}`}
            d={`${line} L ${x(n - 1)} ${H} L ${x(0)} ${H} Z`}
            fill={`url(#fill-${id})`}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.3 }}
          />
          <motion.path
            key={`l-${dataKey}`}
            d={line}
            fill="none"
            stroke={color}
            strokeWidth="2.25"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.9, ease: EASE }}
          />
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={0}
              y2={H}
              stroke="var(--sw-line)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {active !== null && pts[active] && (
          <>
            <span
              aria-hidden
              className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--sw-bg)]"
              style={{ left: `${(pts[active][0] / W) * 100}%`, top: (pts[active][1] / H) * H, background: color }}
            />
            {scrub.index !== null && (
              <div
                className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[var(--sw-fg)] px-2 py-1 text-[13px] tabular-nums text-[var(--sw-bg)]"
                style={{ left: `${Math.min(85, Math.max(15, (pts[active][0] / W) * 100))}%` }}
              >
                {points[active]!.title} · <b>{format(points[active]!.value)}</b>
                {compare?.[active] !== undefined && (
                  <span className="opacity-70"> · was {format(compare[active]!)}</span>
                )}
              </div>
            )}
          </>
        )}
      </div>
      {showLabels && (
        <div className="relative mt-1 h-[18px] text-[13px] text-[var(--sw-muted)]">
          {points.map((p, i) =>
            shown.has(i) ? (
              <button
                key={i}
                type="button"
                onClick={() => onSelect?.(i)}
                className={
                  "absolute -translate-x-1/2 whitespace-nowrap " +
                  (i === 0 ? "translate-x-0 " : i === n - 1 ? "-translate-x-full " : "") +
                  (i === active ? "font-bold text-[var(--sw-fg)]" : "")
                }
                style={{ left: `${(x(i) / W) * 100}%` }}
              >
                {p.label}
              </button>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

/** Segmented switch (1M · 3M · 6M …), flat and compact. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  id = "default",
}: {
  options: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (v: T) => void;
  /** Two switches on screen at once need different ids, or the pill slides between them. */
  id?: string;
}) {
  return (
    <div role="tablist" className="inline-flex rounded-full bg-[var(--sw-bg-2)] p-0.5 text-[13px]">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={v === value}
          onClick={() => onChange(v)}
          className={
            "relative rounded-full px-3 py-1 font-bold transition-colors " +
            (v === value ? "text-[var(--sw-fg)]" : "text-[var(--sw-muted)]")
          }
        >
          {v === value && (
            <motion.span
              layoutId={`seg-pill-${id}`}
              className="absolute inset-0 rounded-full bg-[var(--sw-bg)] shadow-sm"
              transition={{ type: "spring", stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative">{label}</span>
        </button>
      ))}
    </div>
  );
}

/** Grey placeholder in the chart's shape while data loads. */
export function ChartSkeleton({ height = 110 }: { height?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading chart" className="mt-3 animate-pulse motion-reduce:animate-none">
      <div className="rounded-xl bg-[var(--sw-bg-2)]" style={{ height }} />
      <div className="mt-2 flex justify-between">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-3 w-7 rounded bg-[var(--sw-bg-2)]" />
        ))}
      </div>
    </div>
  );
}
