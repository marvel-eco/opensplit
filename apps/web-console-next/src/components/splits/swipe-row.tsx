"use client";

import * as React from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { Repeat, Trash2 } from "lucide-react";

const OPEN_X = -88;
const REPEAT_AT = 72;

/**
 * A feed row you can swipe (phones).
 *
 * Right: "Add again" fires on release, past a short pull. Left: the row stays
 * open on a Delete button, which has to be tapped — deleting changes other
 * people's balances, so a stray swipe must not do it.
 */
export function SwipeRow({
  enabled,
  onRepeat,
  onDelete,
  children,
}: {
  enabled: boolean;
  onRepeat?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
  children: React.ReactNode;
}) {
  const x = useMotionValue(0);
  const repeatOpacity = useTransform(x, [0, REPEAT_AT], [0, 1]);
  const deleteOpacity = useTransform(x, [OPEN_X / 2, 0], [1, 0]);
  const [open, setOpen] = React.useState(false);
  const moved = React.useRef(false);
  const wrap = React.useRef<HTMLDivElement>(null);

  const close = React.useCallback(() => {
    setOpen(false);
    void animate(x, 0, { type: "spring", stiffness: 500, damping: 40 });
  }, [x]);

  // An open row closes when you touch anywhere else.
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, close]);

  if (!enabled || (!onRepeat && !onDelete)) return <>{children}</>;

  return (
    <div ref={wrap} className="relative overflow-hidden">
      {onRepeat && (
        <motion.div
          aria-hidden
          style={{ opacity: repeatOpacity }}
          className="absolute inset-y-0 left-0 flex w-1/2 items-center gap-2 bg-[var(--sw-main)] pl-5 text-[15px] font-bold text-[var(--sw-on-main)]"
        >
          <Repeat className="h-5 w-5" /> Add again
        </motion.div>
      )}
      {onDelete && (
        <motion.button
          type="button"
          tabIndex={open ? 0 : -1}
          aria-hidden={!open}
          style={{ opacity: deleteOpacity, width: -OPEN_X }}
          onClick={() => {
            close();
            onDelete();
          }}
          className="absolute inset-y-0 right-0 flex flex-col items-center justify-center gap-0.5 bg-[#d64545] text-[13px] font-bold text-white"
        >
          <Trash2 className="h-5 w-5" /> Delete
        </motion.button>
      )}
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: onDelete ? OPEN_X : 0, right: 0 }}
        dragElastic={{ left: 0.08, right: onRepeat ? 0.5 : 0 }}
        dragMomentum={false}
        style={{ x }}
        onDragStart={() => {
          moved.current = true;
        }}
        onDragEnd={(_, info) => {
          // The click that ends a drag must not open the row's details.
          window.setTimeout(() => (moved.current = false), 0);
          if (onRepeat && !open && info.offset.x > REPEAT_AT) {
            void animate(x, 0, { type: "spring", stiffness: 500, damping: 40 });
            onRepeat();
            return;
          }
          if (onDelete && (x.get() < OPEN_X / 2 || info.velocity.x < -500)) {
            setOpen(true);
            void animate(x, OPEN_X, { type: "spring", stiffness: 500, damping: 40 });
          } else close();
        }}
        onClickCapture={(e) => {
          if (moved.current || open) {
            e.stopPropagation();
            e.preventDefault();
            if (open && !moved.current) close();
          }
        }}
        className="relative bg-[var(--sw-bg)]"
      >
        {children}
      </motion.div>
    </div>
  );
}
