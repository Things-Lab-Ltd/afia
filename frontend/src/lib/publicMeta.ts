// Server-side reads for link previews (title, description, image). Cached for a few minutes: a
// shared link is opened by many people and by WhatsApp's own preview fetcher.
import { stateLabel } from "@/lib/states";
import { cacheLife } from "next/cache";
import type { Metadata } from "next";
import { storeUrl } from "./config";
import { priceLabel } from "./productPrice";
import type { PublicProduct, PublicShop } from "./types";

// Inside the server network in production (e.g. http://api:4000); the public URL otherwise.
const API = process.env.INTERNAL_API_URL || process.env.API_PROXY_TARGET || process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const getJson = async <T,>(path: string): Promise<T | null> => {
  try {
    const res = await fetch(`${API}${path}`, { headers: { Accept: "application/json" } });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
};

export async function shopForMeta(slug: string) {
  "use cache";
  cacheLife("minutes");
  return (await getJson<{ shop: PublicShop }>(`/api/public/shops/${encodeURIComponent(slug)}`))?.shop ?? null;
}

export async function slugForSubdomain(sub: string) {
  "use cache";
  cacheLife("minutes");
  return (await getJson<{ slug: string; moved?: boolean }>(`/api/public/shops/by-subdomain/${encodeURIComponent(sub)}`)) ?? null;
}

export async function productForMeta(id: string) {
  "use cache";
  cacheLife("minutes");
  return (await getJson<{ product: PublicProduct }>(`/api/public/products/${encodeURIComponent(id)}`))?.product ?? null;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export const shopDescription = (shop: PublicShop) => {
  const text = shop.design?.about.text || shop.description;
  if (text) return clip(text.replace(/\s+/g, " "), 180);
  const place = [shop.type === "PHYSICAL" ? shop.area : null, stateLabel(shop.state)].filter(Boolean).join(", ");
  const where = place ? ` in ${place}` : "";
  const what = shop.category?.name ?? "Shop";
  return `${what}${where}. ${shop.productCount} product${shop.productCount === 1 ? "" : "s"}. Order on WhatsApp or call.`;
};

export const shopMetadata = (shop: PublicShop): Metadata => {
  const url = storeUrl(shop);
  const description = shopDescription(shop);
  return {
    title: shop.name,
    description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Afia", url, title: shop.name, description },
    twitter: { card: "summary_large_image", title: shop.name, description },
  };
};

export const productMetadata = (product: PublicProduct): Metadata => {
  const title = `${product.name} · ${priceLabel(product)}`;
  const description = clip(product.description?.replace(/\s+/g, " ") || `From ${product.shop.name} on Afia.`, 180);
  return {
    title,
    description,
    openGraph: { type: "website", siteName: "Afia", title, description },
    twitter: { card: "summary_large_image", title, description },
  };
};

export const notFoundMetadata: Metadata = { title: "Not found", robots: { index: false } };
