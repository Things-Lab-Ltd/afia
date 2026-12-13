import type { Metadata } from "next";
import { Suspense } from "react";
import BuyerDisputeView from "./BuyerDisputeView";

export const metadata: Metadata = { title: "Problem with an order · Afia", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <BuyerDisputeView />
    </Suspense>
  );
}
