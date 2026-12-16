import { Suspense } from "react";
import type { Metadata } from "next";
import PageLoading from "@/components/PageLoading";
import PerRequest from "@/components/PerRequest";
import { notFoundMetadata, shopForMeta, shopMetadata } from "@/lib/publicMeta";
import PublicShopPage from "./PublicShopPage";

// Server-side so WhatsApp, Facebook and others show the store's name, text and picture.
export async function generateMetadata({ params }: PageProps<"/s/[slug]">): Promise<Metadata> {
  const shop = await shopForMeta((await params).slug);
  return shop ? shopMetadata(shop) : notFoundMetadata;
}

// The client view reads the URL with useParams(), which streams in after the static shell.
export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <PerRequest />
      <PublicShopPage />
    </Suspense>
  );
}
