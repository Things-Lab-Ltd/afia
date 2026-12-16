import type { Metadata } from "next";
import { Suspense } from "react";
import PageLoading from "@/components/PageLoading";
import PerRequest from "@/components/PerRequest";
import CartPage from "./CartPage";

export const metadata: Metadata = { title: "Your order", robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <PerRequest />
      <CartPage />
    </Suspense>
  );
}
