import type { Metadata } from "next";
import { Suspense } from "react";
import PageLoading from "@/components/PageLoading";
import SearchPage from "./SearchPage";

export const metadata: Metadata = { title: "Search", robots: { index: false } };

// SearchPage reads the search and filters from the address with useSearchParams.
export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SearchPage />
    </Suspense>
  );
}
