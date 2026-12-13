import { OG_SIZE, shopCard } from "@/lib/ogCard";
import { shopForMeta, slugForSubdomain } from "@/lib/publicMeta";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Store on Afia";

export default async function Image({ params }: { params: Promise<{ sub: string }> }) {
  const found = await slugForSubdomain((await params).sub);
  return shopCard(found ? await shopForMeta(found.slug) : null);
}
