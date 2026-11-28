import { redirect } from "next/navigation";
import { SOLO_MODE } from "@/lib/solo-mode";

export default function OrgRoot({ params }: { params: { orgSlug: string } }) {
  // OpenSplit home surface: launch directly into Splits (Groups, Friends, Activity).
  redirect(`/orgs/${params.orgSlug}/${SOLO_MODE ? "settings" : "splits"}`);
}
