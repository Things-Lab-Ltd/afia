import type { Metadata } from "next";
import { Suspense } from "react";
import Explore from "./Explore";

export const metadata: Metadata = { title: "Explore shops near you" };

// Explore reads ?q= and ?category= with useSearchParams, which needs a Suspense boundary.
export default function ExplorePage() {
  return (
    <Suspense fallback={<div className="h-dvh w-full animate-pulse bg-stone-200" />}>
      <Explore />
    </Suspense>
  );
}
