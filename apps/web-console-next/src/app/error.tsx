"use client";

import * as React from "react";
import { SwStatusScreen } from "@/components/splits/sw-status-screen";

/** Root segment error boundary: a calm SplitEco screen instead of a white page. */
export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  React.useEffect(() => {
    console.error("Root error boundary:", error);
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
