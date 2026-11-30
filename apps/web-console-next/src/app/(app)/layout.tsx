"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LastOrgRecorder } from "@/components/shell/last-org-recorder";
import { useRequireAuth } from "@/lib/use-async";
import { useSession } from "@/lib/session";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { LaunchScreen } from "@/components/splits/launch-screen";

/**
 * App shell. The frame (sidebar + topbar rails) paints immediately so there's
 * no full-screen blank flash; the data-dependent shell content and page
 * children mount only once the session token has hydrated (`ready`), which
 * avoids firing requests with no token. `useRequireAuth` still redirects to
 * /login when there is genuinely no token (Task 0130 / PERF1).
 *
 * On mobile the desktop sidebar collapses (it's `hidden md:flex`); navigation
 * is provided by the topbar hamburger drawer and the bottom tab bar, so the
 * main column reserves bottom space for the tab bar + home-indicator inset.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  // SplitEco is one full-screen app (the splits page); no console shell around it.
  const ready = useRequireAuth();
  return (
    <div className="min-h-screen bg-background">
      {ready ? children : <LaunchScreen />}
      {ready && <LastOrgRecorder />}
      {ready && <OnboardingGate />}
    </div>
  );
}

/**
 * Invisible guard: the console has no working view without an organization, so
 * an authenticated user with zero orgs is sent to the mandatory `/onboarding`
 * flow (create the parent org + pick a plan) from anywhere in the shell. Backed
 * by the shared `orgs` query the shell already fetches, so this adds no extra
 * request; on fetch errors it stays put rather than guessing.
 */
function OnboardingGate() {
  const router = useRouter();
  const { client } = useSession();
  const orgs = useApiQuery(qk.orgs(), () =>
    wrap(async () => (await client.organizations.list()).organizations),
  );
  React.useEffect(() => {
    if (orgs.data && orgs.data.length === 0) router.replace("/onboarding");
  }, [orgs.data, router]);
  return null;
}
