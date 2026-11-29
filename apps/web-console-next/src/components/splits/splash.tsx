"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";

/**
 * Launch splash: the OpenSplit mark draws itself while the first data loads,
 * then the whole screen fades away. Shown once per app session, for at least
 * ~0.9s so it never flickers, and never more than ~2.5s.
 */
export function Splash({ ready }: { ready: boolean }) {
  const [show, setShow] = React.useState(false);
  const [minDone, setMinDone] = React.useState(false);
  const [maxDone, setMaxDone] = React.useState(false);

  React.useEffect(() => {
    let seen = false;
    try {
      seen = window.sessionStorage.getItem("opensplit.splash") === "1";
      window.sessionStorage.setItem("opensplit.splash", "1");
    } catch {
      // storage blocked: show it
    }
    if (seen) return;
    setShow(true);
    const a = window.setTimeout(() => setMinDone(true), 900);
    const b = window.setTimeout(() => setMaxDone(true), 2500);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, []);

  const visible = show && !(minDone && (ready || maxDone));

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
          className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-[var(--sw-bg)]"
          aria-hidden
        >
          <motion.div
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 18 }}
            className="relative h-24 w-24 rounded-[28px] bg-[var(--sw-teal)] shadow-[0_12px_32px_rgba(31,138,109,0.35)]"
          >
            <svg viewBox="0 0 96 96" className="absolute inset-0 h-full w-full">
              <motion.circle
                cx="48"
                cy="48"
                r="22"
                fill="none"
                stroke="#fff"
                strokeWidth="7"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.6, delay: 0.15, ease: "easeInOut" }}
              />
              <motion.line
                x1="31"
                y1="65"
                x2="65"
                y2="31"
                stroke="#fff"
                strokeWidth="7"
                strokeLinecap="round"
                initial={{ pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.35, delay: 0.6, ease: "easeOut" }}
              />
            </svg>
          </motion.div>
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.35 }}
            className="mt-5 text-[20px] font-bold"
          >
            OpenSplit
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
