// A buyer's cart, one per shop, kept on their phone. Holds only ids and quantities: prices and stock
// are always read fresh from the server, which also prices the order itself. Signed in, CartSync also
// keeps each cart with their account, so it follows them to any phone and any store link.
import { useSyncExternalStore } from "react";
import { ROOT_DOMAIN } from "./config";
import { track } from "./telemetry";

// A product (optionally at an accepted offer's price) or a bundle.
export type CartLine =
  | { productId: string; variantId?: string; quantity: number; offerToken?: string; bundleId?: undefined }
  | { bundleId: string; quantity: number; productId?: undefined; variantId?: undefined; offerToken?: undefined };
export type LineKey = Pick<CartLine, "productId" | "variantId" | "bundleId" | "offerToken">;
export interface Cart {
  shopId: string;
  slug: string;
  // The shop's name, for the list of carts (older carts may not have it).
  name?: string;
  lines: CartLine[];
}

const MAX_LINES = 30;
const PREFIX = "afia:cart:";
const key = (shopId: string) => `${PREFIX}${shopId}`;
const listeners = new Set<() => void>();
// Told which shop's cart the buyer changed on this page (not changes copied from their account).
const changeListeners = new Set<(shopId: string) => void>();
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
const write = (shopId: string, cart: Cart | null, fromAccount = false) => {
  try {
    if (cart && cart.lines.length) localStorage.setItem(key(shopId), JSON.stringify(cart));
    else localStorage.removeItem(key(shopId));
  } catch {}
  listeners.forEach((l) => l());
  if (!fromAccount) changeListeners.forEach((l) => l(shopId));
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => (e.key === null || e.key.startsWith(PREFIX)) && fn();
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

// How many of one product (or one option of it) the cart already holds, offer lines included:
// they all come out of the same stock.
export const heldInCart = (cart: Cart | null, productId: string, variantId?: string | null) =>
  cart?.lines.reduce((n, l) => (l.productId === productId && (l.variantId ?? null) === (variantId ?? null) ? n + l.quantity : n), 0) ?? 0;

// Adds to the shop's cart and returns how many were added. stock (what the shop has, when known)
// caps the total in the cart: past it, fewer are added, and none at all is an error to show.
// The server checks stock again when the order is placed.
export const addToCart = (shop: { id: string; slug: string; name?: string }, line: CartLine, stock?: number): number => {
  const cart = read(shop.id) ?? { shopId: shop.id, slug: shop.slug, lines: [] };
  const existing = cart.lines.find((l) => same(l, line));
  if (!existing && cart.lines.length >= MAX_LINES) throw new Error(`Up to ${MAX_LINES} different items per order`);
  // An offer is for a fixed quantity, so adding it again doesn't add more.
  if (existing?.offerToken) return 0;
  let quantity = line.quantity;
  if (line.productId && stock !== undefined) {
    const room = Math.max(0, stock - heldInCart(cart, line.productId, line.variantId));
    if (room === 0) throw new Error(stock > 0 ? `You already have all ${stock} in your cart. That's all the shop has.` : "This is out of stock");
    quantity = Math.min(quantity, room);
  }
  const lines = existing
    ? cart.lines.map((l) => (same(l, line) ? ({ ...l, quantity: Math.min(999, l.quantity + quantity) } as CartLine) : l))
    : [...cart.lines, { ...line, quantity } as CartLine];
  write(shop.id, { ...cart, slug: shop.slug, ...(shop.name && { name: shop.name }), lines });
  // For the "sign up to keep your cart" card.
  window.dispatchEvent(new CustomEvent(CART_ADDED));
  track("cart.add", { quantity, kind: line.bundleId ? "bundle" : line.offerToken ? "offer" : "product", lines: lines.length }, { shopId: shop.id });
  return quantity;
};
export const CART_ADDED = "afia:cart-added";

export const setLineQuantity = (shopId: string, line: LineKey, quantity: number) => {
  const cart = read(shopId);
  if (!cart) return;
  const lines = quantity <= 0 ? cart.lines.filter((l) => !same(l, line)) : cart.lines.map((l) => (same(l, line) ? ({ ...l, quantity: Math.min(999, quantity) } as CartLine) : l));
  write(shopId, { ...cart, lines });
  if (quantity <= 0) track("cart.remove", { lines: lines.length }, { shopId });
};

export const clearCart = (shopId: string) => write(shopId, null);
export const cartCount = (cart: Cart | null) => cart?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0;

// Every cart on this phone (one per shop), for the cart list and the header count.
const cartIds = (): string[] => {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .map((k) => k.slice(PREFIX.length))
      .sort();
  } catch {
    return [];
  }
};
let allSnapshot: { sig: string; carts: Cart[] } = { sig: "", carts: [] };
const readAll = (): Cart[] => {
  // Carts saved by older versions of the app may lack the shop's address; those can't be listed.
  const carts = cartIds().flatMap((id) => {
    const c = read(id);
    if (!c?.slug || !Array.isArray(c.lines) || !c.lines.length) return [];
    return [c.shopId === id ? c : { ...c, shopId: id }];
  });
  // The same array while nothing changed, as useSyncExternalStore needs.
  const sig = carts.map((c) => snapshots.get(c.shopId)?.raw).join("\n");
  if (sig !== allSnapshot.sig) allSnapshot = { sig, carts };
  return allSnapshot.carts;
};
const NO_CARTS: Cart[] = [];
export const useAllCarts = () => useSyncExternalStore(subscribe, readAll, () => NO_CARTS);

// For CartSync: read and replace carts without counting it as the buyer's own change.
export const readCart = read;
export const listCarts = readAll;
export const putCartFromAccount = (cart: Cart) => write(cart.shopId, cart, true);
export const removeAllCarts = () => cartIds().forEach((id) => write(id, null, true));
export const onCartChange = (fn: (shopId: string) => void) => {
  changeListeners.add(fn);
  return () => {
    changeListeners.delete(fn);
  };
};
// Two lists of lines as one: the same item keeps the larger quantity.
export const mergeLines = (a: CartLine[], b: CartLine[]): CartLine[] => {
  const out = [...a];
  for (const line of b) {
    const i = out.findIndex((l) => same(l, line));
    if (i === -1) out.push(line);
    else out[i] = { ...out[i], quantity: Math.max(out[i].quantity, line.quantity) } as CartLine;
  }
  return out.slice(0, MAX_LINES);
};

// On the store's own address the cart is /cart; on the main site it's under /s/<slug>.
export const cartHref = (shop: { slug: string; subdomain?: string | null }) =>
  typeof window !== "undefined" && shop.subdomain && window.location.host === `${shop.subdomain}.${ROOT_DOMAIN}` ? "/cart" : `/s/${shop.slug}/cart`;

// The buyer's name, phone and (optional) email, remembered on this phone for next time.
const BUYER = "afia:buyer";
export type Buyer = { name: string; phone: string; email: string };
export const savedBuyer = (): Buyer => {
  try {
    return { name: "", phone: "", email: "", ...JSON.parse(localStorage.getItem(BUYER) || "{}") };
  } catch {
    return { name: "", phone: "", email: "" };
  }
};
export const saveBuyer = (b: Buyer) => {
  try {
    localStorage.setItem(BUYER, JSON.stringify(b));
  } catch {}
};
