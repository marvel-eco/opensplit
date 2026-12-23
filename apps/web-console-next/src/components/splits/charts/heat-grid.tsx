"use client";

import * as React from "react";

export interface HeatCell {
  id: string;
  /** 0 (nothing) … 4 (most). */
  level: number;
  /** The tooltip, e.g. "Sat 14 Dec · ₹2,300.00 · 3 expenses". */
  tip: string;
}

const LEVEL = ["var(--sw-bg-3)", "var(--sw-heat-1)", "var(--sw-heat-2)", "var(--sw-heat-3)", "var(--sw-heat-4)"];

export function heatColor(level: number): string {
  return LEVEL[Math.min(LEVEL.length - 1, Math.max(0, Math.round(level)))]!;
}

/**
 * A grid of shaded squares, one hue: the more there is, the deeper the shade.
 * `columns[c][r]` is a cell, or null for a gap (a day that hasn't come yet).
 * Drag or hover across it to read a square; with `onSelect`, a tap picks one.
 * `label` says in words what the grid shows, for a screen reader.
 */
export function HeatGrid({
  columns,
  rowLabels,
  colLabels,
  selected = null,
  onSelect,
  maxCell = 22,
  label,
}: {
  columns: Array<Array<HeatCell | null>>;
  /** One per row; null leaves that row unlabelled. */
  rowLabels: Array<string | null>;
  /** Labels above the columns: `at` is the column, `span` how many columns it may use. */
  colLabels: Array<{ at: number; span: number; text: string }>;
  selected?: string | null;
  onSelect?: (id: string) => void;
  maxCell?: number;
  label: string;
}) {
  const wrap = React.useRef<HTMLDivElement>(null);
  const [tip, setTip] = React.useState<{ id: string; text: string; x: number; y: number; w: number } | null>(null);

  const read = (clientX: number, clientY: number) => {
    const box = wrap.current;
    if (!box) return;
    const hit = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest?.("[data-heat]") as HTMLElement | null;
    if (!hit || !box.contains(hit)) return setTip(null);
    const b = box.getBoundingClientRect();
    const c = hit.getBoundingClientRect();
    setTip({ id: hit.dataset.heat!, text: hit.dataset.tip ?? "", x: c.left + c.width / 2 - b.left, y: c.top - b.top, w: b.width });
  };

  return (
    <div
      ref={wrap}
      role="img"
      aria-label={label}
      className="relative touch-pan-y select-none"
      onPointerDown={(e) => read(e.clientX, e.clientY)}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse" || e.buttons > 0) read(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (tip && onSelect) onSelect(tip.id);
        if (e.pointerType !== "mouse") setTip(null);
      }}
      onPointerCancel={() => setTip(null)}
      onPointerLeave={() => setTip(null)}
    >
      <div
        className="grid gap-[2px]"
        style={{ gridTemplateColumns: `max-content repeat(${columns.length}, minmax(0, ${maxCell}px))` }}
        aria-hidden
      >
        {colLabels.map((l) => (
          <span
            key={`c${l.at}`}
            className="min-w-0 overflow-visible whitespace-nowrap pb-0.5 text-[13px] leading-none text-[var(--sw-muted)]"
            style={{ gridRow: 1, gridColumn: `${l.at + 2} / span ${Math.max(1, l.span)}` }}
          >
            {l.text}
          </span>
        ))}
        {rowLabels.map((text, r) =>
          text ? (
            <span
              key={`r${r}`}
              className="flex h-0 items-center self-center pr-1.5 text-[13px] leading-none text-[var(--sw-muted)]"
              style={{ gridRow: r + 2, gridColumn: 1 }}
            >
              {text}
            </span>
          ) : null,
        )}
        {columns.map((col, c) =>
          col.map((cell, r) =>
            cell ? (
              <span
                key={cell.id}
                data-heat={cell.id}
                data-tip={cell.tip}
                className="rounded-[3px]"
                style={{
                  gridRow: r + 2,
                  gridColumn: c + 2,
                  aspectRatio: "1",
                  background: heatColor(cell.level),
                  ...(selected === cell.id || tip?.id === cell.id
                    ? { outline: "2px solid var(--sw-fg)", outlineOffset: 1 }
                    : {}),
                }}
              />
            ) : null,
          ),
        )}
      </div>
      {tip && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[var(--sw-fg)] px-2 py-1 text-[13px] tabular-nums text-[var(--sw-bg)]"
          style={{ left: Math.min(Math.max(tip.x, 96), Math.max(96, tip.w - 96)), top: tip.y - 34 }}
        >
          {tip.text}
        </div>
      )}
    </div>
  );
}

/** The scale under a heat grid: lighter is less, deeper is more. */
export function HeatLegend() {
  return (
    <div className="flex items-center justify-end gap-1 text-[13px] text-[var(--sw-muted)]" aria-hidden>
      <span className="pr-1">Less</span>
      {LEVEL.map((c) => (
        <span key={c} className="h-3 w-3 rounded-[3px]" style={{ background: c }} />
      ))}
      <span className="pl-1">More</span>
    </div>
  );
}
