"use client";

import * as React from "react";
import { SwStatusScreen } from "@/components/splits/sw-status-screen";

/** Segment error boundary for the signed-in app: a calm SplitEco screen instead of a white page. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    console.error("App segment error:", error);
  }, [error]);
  return (
    <SwStatusScreen
      mark="!"
      title="Something went wrong"
      message="SplitEco hit a snag. Your expenses are safe — try again, or head home."
      onRetry={reset}
      reference={error.digest}
    />
  );
}
