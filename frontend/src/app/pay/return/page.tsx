import type { Metadata } from "next";
import { Suspense } from "react";
import PayReturnView from "./PayReturnView";

export const metadata: Metadata = { title: "Payment · Afia", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <PayReturnView />
    </Suspense>
  );
}
