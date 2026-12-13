import type { Metadata } from "next";
import { Suspense } from "react";
import OfferView from "./OfferView";

// Private link: keep it out of search engines and previews.
export const metadata: Metadata = { title: "Your offer · Afia", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <OfferView />
    </Suspense>
  );
}
