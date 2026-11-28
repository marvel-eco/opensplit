import { redirect } from "next/navigation";

export default function OrgRoot({ params }: { params: { orgSlug: string } }) {
  // OpenSplit home surface: always launch directly into Splits (Groups, Friends, Activity).
  redirect(`/orgs/${params.orgSlug}/splits`);
}
