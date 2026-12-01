"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, X } from "lucide-react";

const MIN = 1;
const MAX = 5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Full-screen receipt photo. The app turns off browser pinch-zoom (#67), so
 * the viewer zooms itself: pinch, double-tap, wheel or +/−; drag pans when
 * zoomed. Swipe down (at 1×), ✕ or Escape closes.
 */
export function ReceiptViewer({ src, onClose, onReplace, alt = "Receipt" }: { src: string; onClose: () => void; onReplace?: (() => void) | undefined; alt?: string }) {
  const [scale, setScale] = React.useState(1);
  const [pan, setPan] = React.useState({ x: 0, y: 0 });
  const [dragY, setDragY] = React.useState(0);
  const pointers = React.useRef(new Map<number, { x: number; y: number }>());
  const pinchStart = React.useRef<{ dist: number; scale: number } | null>(null);
  const last = React.useRef<{ x: number; y: number } | null>(null);
  const lastTap = React.useRef(0);
  const swipe = React.useRef<{ y: number } | null>(null);
  const dragRef = React.useRef(0);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const zoomTo = (s: number) => {
    const next = clamp(s, MIN, MAX);
    setScale(next);
    if (next === 1) setPan({ x: 0, y: 0 });
  };

  const dist = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      pinchStart.current = { dist: dist(), scale };
      swipe.current = null;
    } else {
      last.current = { x: e.clientX, y: e.clientY };
      swipe.current = scale === 1 ? { y: e.clientY } : null;
      const now = Date.now();
      if (now - lastTap.current < 300) {
        zoomTo(scale > 1 ? 1 : 2.5);
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinchStart.current) {
      const d = dist();
      if (pinchStart.current.dist > 0) zoomTo(pinchStart.current.scale * (d / pinchStart.current.dist));
      return;
    }
    if (swipe.current) {
      dragRef.current = Math.max(0, e.clientY - swipe.current.y);
      setDragY(dragRef.current);
      return;
    }
    if (scale > 1 && last.current) {
      const dx = e.clientX - last.current.x;
      const dy = e.clientY - last.current.y;
      last.current = { x: e.clientX, y: e.clientY };
      setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchStart.current = null;
    if (swipe.current) {
      if (dragRef.current > 120) onClose();
      dragRef.current = 0;
      setDragY(0);
      swipe.current = null;
    }
    last.current = null;
  };

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-[100] flex select-none items-center justify-center bg-black"
      style={{ touchAction: "none", backgroundColor: `rgba(0,0,0,${1 - Math.min(dragY / 400, 0.6)})` }}
      onWheel={(e) => zoomTo(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15))}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="max-h-full max-w-full object-contain"
        style={{
          transform: `translate(${pan.x}px, ${pan.y + dragY}px) scale(${scale})`,
          transition: pointers.current.size ? "none" : "transform 150ms ease-out",
        }}
      />
      <div className="absolute right-3 top-[max(12px,env(safe-area-inset-top))] z-10 flex gap-2" onPointerDown={(e) => e.stopPropagation()}>
        {onReplace && (
          <button type="button" onClick={onReplace} className="flex h-10 items-center rounded-full bg-black/60 px-4 text-[15px] font-bold text-white ring-1 ring-white/30">
            Retake
          </button>
        )}
        <button type="button" aria-label="Zoom out" onClick={() => zoomTo(scale / 1.5)} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/30">
          <Minus className="h-5 w-5" />
        </button>
        <button type="button" aria-label="Zoom in" onClick={() => zoomTo(scale * 1.5)} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/30">
          <Plus className="h-5 w-5" />
        </button>
        <button type="button" aria-label="Close receipt" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/30">
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
  return typeof document === "undefined" ? node : createPortal(node, document.body);
}
