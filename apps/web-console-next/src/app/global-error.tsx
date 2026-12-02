"use client";

import * as React from "react";
import { useNoPinchZoom } from "@/lib/no-pinch-zoom";
import { SwStatusScreen } from "@/components/splits/sw-status-screen";

/**
 * Last-resort boundary for errors in the root layout itself. It replaces the
 * whole document, so the screen it renders carries its own CSS.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useNoPinchZoom();
  React.useEffect(() => {
    console.error("Global error boundary:", error);
  }, [error]);

  return (
    <html lang="en">
      {/* This page replaces the root layout, so it repeats the no-zoom viewport (AGENTS.md: "No pinch zoom"). */}
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
      </head>
      <body style={{ margin: 0, touchAction: "pan-x pan-y" }}>
        <SwStatusScreen
          mark="!"
          title="Something went wrong"
          message="SplitEco hit a snag. Your expenses are safe — try again, or head home."
          onRetry={reset}
          reference={error.digest}
        />
      </body>
    </html>
  );
}
