import { Suspense } from "react";
import type { Metadata } from "next";
import PageLoading from "@/components/PageLoading";
import PerRequest from "@/components/PerRequest";
import { notFoundMetadata, productForMeta, productMetadata } from "@/lib/publicMeta";
import PublicProductPage from "./PublicProductPage";

export async function generateMetadata({ params }: PageProps<"/p/[productId]">): Promise<Metadata> {
  const product = await productForMeta((await params).productId);
  return product ? productMetadata(product) : notFoundMetadata;
}

// The client view reads the URL with useParams(), which streams in after the static shell.
export default function Page() {
  return (
    <Suspense fallback={<PageLoading />}>
      <PerRequest />
      <PublicProductPage />
    </Suspense>
  );
}
