import type { Metadata } from "next";
import { Suspense } from "react";
import TestPayView from "./TestPayView";

export const metadata: Metadata = { title: "Test payment · Afia", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <TestPayView />
    </Suspense>
  );
}
