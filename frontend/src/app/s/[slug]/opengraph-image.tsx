import { OG_SIZE, shopCard } from "@/lib/ogCard";
import { shopForMeta } from "@/lib/publicMeta";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Store on Afia";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  return shopCard(await shopForMeta((await params).slug));
}
