"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BrandMark } from "./brand-mark";

/**
 * Launch splash: the SplitEco mark draws itself while the first data loads,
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
          <BrandMark size={96} animate />
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.35 }}
            className="mt-5 text-[20px] font-bold"
          >
            SplitEco
          </motion.p>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4, delay: 0.7 }}
            className="mt-1 text-[15px] text-[var(--sw-muted)]"
          >
            Split fairly. Settle simply.
          </motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
