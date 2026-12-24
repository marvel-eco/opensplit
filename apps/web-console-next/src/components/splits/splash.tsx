"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SplashPicture } from "./splash-picture";

function seenThisSession(): boolean {
  try {
    return window.sessionStorage.getItem("opensplit.splash") === "1";
  } catch {
    return false; // storage blocked: show it
  }
}

/**
 * Launch splash: picks up the launch screen's picture exactly where it is, the
 * coin's halves close and part once while the first data loads, then the whole
 * screen fades away. Shown once per app session, for at least ~0.9s so it never
 * flickers, and never more than ~2.5s.
 */
export function Splash({ ready }: { ready: boolean }) {
  // Decided on the first render, so there is no frame of the app between the launch screen and this.
  const [show] = React.useState(() => !seenThisSession());
  const [minDone, setMinDone] = React.useState(false);
  const [maxDone, setMaxDone] = React.useState(false);

  React.useEffect(() => {
    if (!show) return;
    try {
      window.sessionStorage.setItem("opensplit.splash", "1");
    } catch {
      // storage blocked: shown again next time
    }
    const a = window.setTimeout(() => setMinDone(true), 900);
    const b = window.setTimeout(() => setMaxDone(true), 2500);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [show]);

  const visible = show && !(minDone && (ready || maxDone));

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
          className="fixed inset-0 z-[200] bg-[var(--sw-bg)]"
          aria-hidden
        >
          <SplashPicture beat />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
