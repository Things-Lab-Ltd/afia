import type { Metadata } from "next";
import { Suspense } from "react";
import AccountView from "./AccountView";

export const metadata: Metadata = { title: "My account · Afia", robots: { index: false, follow: false } };

export default function Page() {
  return (
    <Suspense>
      <AccountView />
    </Suspense>
  );
}
