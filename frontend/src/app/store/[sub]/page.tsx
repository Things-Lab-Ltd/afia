import { Suspense } from "react";
import type { Metadata } from "next";
import PageLoading from "@/components/PageLoading";
import { notFoundMetadata, shopForMeta, shopMetadata, slugForSubdomain } from "@/lib/publicMeta";
import Storefront from "./Storefront";

export async function generateMetadata({ params }: PageProps<"/store/[sub]">): Promise<Metadata> {
  const found = await slugForSubdomain((await params).sub);
  const shop = found ? await shopForMeta(found.slug) : null;
  return shop ? shopMetadata(shop) : notFoundMetadata;
}

// Reached through proxy.ts from <name>.afia.ng/.
export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Storefront />
    </Suspense>
  );
}
