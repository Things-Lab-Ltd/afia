import type { Metadata } from "next";
import { Suspense } from "react";
import RiderView from "./RiderView";

// The rider's private link: keep it out of search engines and link previews.
export const metadata: Metadata = { title: "Delivery · Afia", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <RiderView />
    </Suspense>
  );
}
