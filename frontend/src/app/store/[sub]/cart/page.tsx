import type { Metadata } from "next";
import { Suspense } from "react";
import PageLoading from "@/components/PageLoading";
import StoreCart from "./StoreCart";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

// Reached through proxy.ts from <name>.afia.ng/cart.
export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <StoreCart />
    </Suspense>
  );
}
