// A buyer's cart, one per shop, kept on their phone. Holds only ids and quantities: prices and stock
// are always read fresh from the server, which also prices the order itself.
import { useSyncExternalStore } from "react";
import { ROOT_DOMAIN } from "./config";

// A product (optionally at an accepted offer's price) or a bundle.
export type CartLine =
  | { productId: string; variantId?: string; quantity: number; offerToken?: string; bundleId?: undefined }
  | { bundleId: string; quantity: number; productId?: undefined; variantId?: undefined; offerToken?: undefined };
export type LineKey = Pick<CartLine, "productId" | "variantId" | "bundleId" | "offerToken">;
export interface Cart {
  shopId: string;
  slug: string;
  lines: CartLine[];
}

const MAX_LINES = 30;
const key = (shopId: string) => `afia:cart:${shopId}`;
const listeners = new Set<() => void>();
const snapshots = new Map<string, { raw: string | null; cart: Cart | null }>();

const read = (shopId: string): Cart | null => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key(shopId));
  } catch {}
  const hit = snapshots.get(shopId);
  if (hit && hit.raw === raw) return hit.cart;
  let cart: Cart | null = null;
  try {
    cart = raw ? (JSON.parse(raw) as Cart) : null;
  } catch {}
  snapshots.set(shopId, { raw, cart });
  return cart;
};
const write = (shopId: string, cart: Cart | null) => {
  try {
    if (cart && cart.lines.length) localStorage.setItem(key(shopId), JSON.stringify(cart));
    else localStorage.removeItem(key(shopId));
  } catch {}
  listeners.forEach((l) => l());
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => e.key?.startsWith("afia:cart:") && fn();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", onStorage);
  };
};

export const useCart = (shopId: string | null) =>
  useSyncExternalStore(
    subscribe,
    () => (shopId ? read(shopId) : null),
    () => null
  );

// Offer lines and bundles are their own lines; plain products merge by product and option.
const same = (a: LineKey, b: LineKey) =>
  a.bundleId || b.bundleId
    ? a.bundleId === b.bundleId
    : a.productId === b.productId && (a.variantId ?? null) === (b.variantId ?? null) && (a.offerToken ?? null) === (b.offerToken ?? null);

export const addToCart = (shop: { id: string; slug: string }, line: CartLine) => {
  const cart = read(shop.id) ?? { shopId: shop.id, slug: shop.slug, lines: [] };
  const existing = cart.lines.find((l) => same(l, line));
  if (!existing && cart.lines.length >= MAX_LINES) throw new Error(`Up to ${MAX_LINES} different items per order`);
  // An offer is for a fixed quantity, so adding it again doesn't add more.
  const lines = existing
    ? cart.lines.map((l) => (same(l, line) && !l.offerToken ? { ...l, quantity: Math.min(999, l.quantity + line.quantity) } : l))
    : [...cart.lines, line];
  write(shop.id, { ...cart, slug: shop.slug, lines });
};

export const setLineQuantity = (shopId: string, line: LineKey, quantity: number) => {
  const cart = read(shopId);
  if (!cart) return;
  const lines = quantity <= 0 ? cart.lines.filter((l) => !same(l, line)) : cart.lines.map((l) => (same(l, line) ? ({ ...l, quantity: Math.min(999, quantity) } as CartLine) : l));
  write(shopId, { ...cart, lines });
};

export const clearCart = (shopId: string) => write(shopId, null);
export const cartCount = (cart: Cart | null) => cart?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0;

// On the store's own address the cart is /cart; on the main site it's under /s/<slug>.
export const cartHref = (shop: { slug: string; subdomain?: string | null }) =>
  typeof window !== "undefined" && shop.subdomain && window.location.host === `${shop.subdomain}.${ROOT_DOMAIN}` ? "/cart" : `/s/${shop.slug}/cart`;

// The buyer's name and phone, remembered on this phone for next time.
const BUYER = "afia:buyer";
export const savedBuyer = (): { name: string; phone: string } => {
  try {
    return { name: "", phone: "", ...JSON.parse(localStorage.getItem(BUYER) || "{}") };
  } catch {
    return { name: "", phone: "" };
  }
};
export const saveBuyer = (b: { name: string; phone: string }) => {
  try {
    localStorage.setItem(BUYER, JSON.stringify(b));
  } catch {}
};
