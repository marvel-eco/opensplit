"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { readStoredToken } from "@/lib/session";
import { readLastOrgSlug, defaultOrgDestination } from "@/lib/last-org";
import { parseInvite, rememberPendingJoin } from "@/lib/pending-join";
import { LaunchScreen } from "@/components/splits/launch-screen";

/** `/join?code=…`: an invite link. Keep the code, sign in if needed, open the app. */
export default function JoinPage() {
  const router = useRouter();
  React.useEffect(() => {
    const code = parseInvite(new URLSearchParams(window.location.search).get("code") ?? "");
    if (code) rememberPendingJoin(code);
    router.replace(readStoredToken() ? defaultOrgDestination(readLastOrgSlug()) : "/login");
  }, [router]);
  return <LaunchScreen />;
}
