"use client";

import * as React from "react";
import { createPortal } from "react-dom";

/**
 * iPhone Safari (iOS 26) draws a frosted edge behind the status bar unless it
 * finds a header pinned to the top of the page, whose colour it then uses.
 * The app lives in one full-screen box, so Safari never sees our headers and
 * falls back to the grey blur. This puts a solid, top-level fixed bar in the
 * status-bar area (zero height on screens with no notch) for Safari to pick up.
 */
export function StatusBarFill({ color }: { color: string }): React.ReactElement | null {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(
    <div
      aria-hidden
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        height: "env(safe-area-inset-top)",
        background: color,
        zIndex: 2147483000,
        pointerEvents: "none",
      }}
    />,
    document.body,
  ) as unknown as React.ReactElement;
}
