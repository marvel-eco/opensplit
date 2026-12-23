"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";

export interface DonutSlice {
  id: string;
  label: string;
  value: number;
  /** A CSS colour; it belongs to the slice's id, never to its rank. */
  color: string;
}

const R = 40;
const STROKE = 13;
const C = 2 * Math.PI * R;

/**
 * A ring of slices in the order given, starting at 12 o'clock, with a gap of
 * background between neighbours. Tap a slice to select it (again to clear);
 * the rest fade back. Whatever is passed as children sits in the hole. The
 * ring is decoration to a screen reader: put the same figures in a list
 * beside it.
 */
export function Donut({
  slices,
  selected,
  onSelect,
  size = 168,
  animate: animateIn = true,
  children,
}: {
  slices: DonutSlice[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  size?: number;
  animate?: boolean;
  children?: React.ReactNode;
}) {
  const reduce = useReducedMotion() || !animateIn;
  const shown = slices.filter((s) => s.value > 0);
  const total = shown.reduce((a, s) => a + s.value, 0);
  // 2px of surface between slices, in viewBox units.
  const gap = shown.length > 1 ? (2 * 100) / size : 0;
  let start = 0;
  const arcs = shown.map((s) => {
    const span = (s.value / total) * C;
    const arc = { ...s, len: Math.max(0.6, span - gap), offset: start + gap / 2 };
    start += span;
    return arc;
  });

  return (
    <motion.div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      initial={reduce ? false : { opacity: 0, scale: 0.92, rotate: -24 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      transition={{ duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        {arcs.length === 0 && <circle cx="50" cy="50" r={R} fill="none" stroke="var(--sw-bg-3)" strokeWidth={STROKE} />}
        {arcs.map((a) => {
          const on = selected === a.id;
          return (
            <circle
              key={a.id}
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke={a.color}
              strokeWidth={on ? STROKE + 3 : STROKE}
              strokeDasharray={`${a.len} ${C - a.len}`}
              strokeDashoffset={-a.offset}
              opacity={selected && !on ? 0.3 : 1}
              pointerEvents="stroke"
              onClick={() => onSelect(on ? null : a.id)}
              style={{ cursor: "pointer", transition: "opacity 160ms, stroke-width 160ms" }}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-7 text-center">{children}</div>
    </motion.div>
  );
}
