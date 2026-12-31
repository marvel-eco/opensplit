import type { Metadata } from "next";
import { PayLinkPage } from "@/components/splits/pay-link-page";

// The same words for every link: a chat app shows them as its preview, and a
// preview must not give away names or amounts. Never listed by search engines,
// and the address (which holds the code) is never passed on as a referrer.
export const metadata: Metadata = {
  title: "A payment between friends · SplitEco",
  description: "See the amount and how it adds up. You don't need an account.",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
  openGraph: {
    title: "A payment between friends",
    description: "See the amount and how it adds up. You don't need an account.",
    siteName: "SplitEco",
    images: [{ url: "/icons/icon-512.png", width: 512, height: 512 }],
  },
};

/** `/pay/{code}` (PQ-2): what a friend without an account sees when they open a payment request. */
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <PayLinkPage code={code} />;
}
