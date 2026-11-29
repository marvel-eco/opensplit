"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { pickAccountBillingOrg } from "@/components/billing/account-org";
import { useSession } from "@/lib/session";
import { readLastOrgSlug, defaultOrgDestination } from "@/lib/last-org";
import { useApiQuery, qk } from "@/lib/query";
import { wrap } from "@/lib/api";

/** OpenSplit has no org chooser: go straight to your splits. */
export default function OrgsPage() {
  const { client } = useSession();
  const router = useRouter();
  const orgs = useApiQuery(qk.orgs(), () => wrap(async () => (await client.organizations.list()).organizations));
  React.useEffect(() => {
    if (!orgs.data || orgs.data.length === 0) return;
    const last = readLastOrgSlug();
    const slug = orgs.data.some((o) => o.slug === last) ? last! : pickAccountBillingOrg(orgs.data)!.slug;
    router.replace(defaultOrgDestination(slug));
  }, [orgs.data, router]);
  return null;
}
