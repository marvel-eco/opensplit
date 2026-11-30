"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { pickAccountBillingOrg } from "@/components/billing/account-org";
import { useSession } from "@/lib/session";
import { readLastOrgSlug, defaultOrgDestination } from "@/lib/last-org";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";
import { LaunchScreen } from "@/components/splits/launch-screen";

/** SplitEco has no org chooser: go straight to your splits. */
export default function OrgsPage() {
  const { client } = useSession();
  const router = useRouter();
  const orgs = useApiQuery(qk.orgs(), () => wrap(async () => (await client.organizations.list()).organizations));
  React.useEffect(() => {
    if (!orgs.data || orgs.data.length === 0) return;
    const last = readLastOrgSlug();
    const slug = orgs.data.some((o) => o.slug === last) ? last! : pickAccountBillingOrg(orgs.data)!.slug;
    // Keep "?share=1" so a photo shared into the app opens the scanner.
    const share = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("share") === "1";
    router.replace(defaultOrgDestination(slug) + (share ? "?share=1" : ""));
  }, [orgs.data, router]);
  return <LaunchScreen />;
}
