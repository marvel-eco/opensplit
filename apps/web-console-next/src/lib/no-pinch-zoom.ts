"use client";

import * as React from "react";

/** True for a touch move that is a pinch (two or more fingers). */
export function isPinch(e: { touches: { length: number } }): boolean {
  return e.touches.length > 1;
}

/**
 * Blocks pinch-zoom everywhere (AGENTS.md: "No pinch zoom"), with the
 * touch-action rule in globals.css. The viewport meta covers Android; iOS
 * Safari ignores user-scalable, so cancel its gesture and multi-touch events.
 */
export function useNoPinchZoom(): void {
  React.useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    const onTouchMove = (e: TouchEvent) => {
      if (isPinch(e)) e.preventDefault();
    };
    // Capture on window, so a component that stops propagation can't let a pinch through.
    const opts: AddEventListenerOptions = { passive: false, capture: true };
    const gestures = ["gesturestart", "gesturechange", "gestureend"] as const;
    for (const g of gestures) window.addEventListener(g, stop, opts);
    window.addEventListener("touchmove", onTouchMove, opts);
    return () => {
      for (const g of gestures) window.removeEventListener(g, stop, opts);
      window.removeEventListener("touchmove", onTouchMove, opts);
    };
  }, []);
}
