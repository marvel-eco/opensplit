"use client";

import * as React from "react";

/** True for a touch move that is a pinch (two or more fingers). */
export function isPinch(e: { touches: { length: number } }): boolean {
  return e.touches.length > 1;
}

/**
 * Blocks pinch-zoom for an app feel. The viewport meta covers Android; iOS
 * Safari ignores user-scalable, so cancel its gesture and multi-touch events.
 */
export function useNoPinchZoom(): void {
  React.useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    const onTouchMove = (e: TouchEvent) => {
      if (isPinch(e)) e.preventDefault();
    };
    const opts: AddEventListenerOptions = { passive: false };
    document.addEventListener("gesturestart", stop, opts);
    document.addEventListener("gesturechange", stop, opts);
    document.addEventListener("touchmove", onTouchMove, opts);
    return () => {
      document.removeEventListener("gesturestart", stop);
      document.removeEventListener("gesturechange", stop);
      document.removeEventListener("touchmove", onTouchMove);
    };
  }, []);
}
