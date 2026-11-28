import { OpenSplitApp } from "@/components/splits/opensplit-app";

export default async function SplitsPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  return <OpenSplitApp orgSlug={orgSlug} />;
}
