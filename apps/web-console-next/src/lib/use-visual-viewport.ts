"use client";

import * as React from "react";

/**
 * The part of the screen the keyboard leaves visible. iPhone Safari keeps the
 * layout viewport full height when the keyboard opens and slides the page up,
 * so a full-screen sheet's bottom toolbar ends up hidden behind the keyboard.
 * Sizing the sheet to the visual viewport keeps that toolbar sitting right on
 * top of the keyboard, the way the native Splitwise app does.
 */
export function useVisualViewport(enabled: boolean): React.CSSProperties | undefined {
  const [box, setBox] = React.useState<{ top: number; height: number } | null>(null);
  React.useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!enabled || !vv) {
      setBox(null);
      return;
    }
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const keyboardOpen = window.innerHeight - vv.height > 80;
        setBox(keyboardOpen ? { top: vv.offsetTop, height: vv.height } : null);
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [enabled]);
  return box ? { top: box.top, height: box.height, bottom: "auto" } : undefined;
}
