import { OG_SIZE, productCard } from "@/lib/ogCard";
import { productForMeta } from "@/lib/publicMeta";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Product on Afia";

export default async function Image({ params }: { params: Promise<{ productId: string }> }) {
  return productCard(await productForMeta((await params).productId));
}
