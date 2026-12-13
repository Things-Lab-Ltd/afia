// Sales recorded while the network is down wait here and are sent when it comes back.
// Kept per person: only the person who made a sale ever sends it, so it's credited to them.
import { ApiError, api, errorMessage } from "./api";
import type { Product } from "./types";

export interface QueuedSale {
  clientRef: string;
  shopId: string;
  shopName: string;
  totalKobo: number;
  createdAt: string;
  body: Record<string, unknown>;
  // Set when the server refused it (e.g. needs approval); it stays until dealt with.
  error?: { message: string; code?: string };
}

const outboxKey = (userId: string) => `afia:outbox:${userId}`;
const productsKey = (shopId: string) => `afia:products:${shopId}`;
const listeners = new Set<() => void>();

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or blocked; the sale stays on screen with an error instead
    throw new Error("This phone's storage is full, so the sale couldn't be saved offline.");
  }
};

export const onOutboxChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const changed = () => listeners.forEach((l) => l());

export const outbox = (userId: string) => read<QueuedSale[]>(outboxKey(userId), []);

export const enqueueSale = (userId: string, sale: QueuedSale) => {
  const list = outbox(userId).filter((s) => s.clientRef !== sale.clientRef);
  write(outboxKey(userId), [...list, sale]);
  changed();
};

export const removeQueued = (userId: string, clientRef: string) => {
  write(outboxKey(userId), outbox(userId).filter((s) => s.clientRef !== clientRef));
  changed();
};

const markError = (userId: string, clientRef: string, error: QueuedSale["error"]) => {
  write(outboxKey(userId), outbox(userId).map((s) => (s.clientRef === clientRef ? { ...s, error } : s)));
  changed();
};

// A fetch that never reached the server (offline, timed out), as opposed to the server saying no.
export const isOfflineError = (err: unknown) => !(err instanceof ApiError);

let syncing: Promise<number> | null = null;

// Sends waiting sales oldest first. Stops at the first network failure. Safe to call often:
// the server saves each clientRef once.
export const syncOutbox = (userId: string) => {
  syncing ??= (async () => {
    let sent = 0;
    for (const sale of outbox(userId)) {
      if (sale.error) continue;
      try {
        await api(`/api/shops/${sale.shopId}/invoices`, { method: "POST", auth: true, body: sale.body });
        removeQueued(userId, sale.clientRef);
        sent += 1;
      } catch (err) {
        if (isOfflineError(err)) break;
        const e = err as ApiError;
        // Signed out or token gone: try again after they're back in.
        if (e.status === 401) break;
        markError(userId, sale.clientRef, { message: errorMessage(e), code: e.code });
      }
    }
    return sent;
  })().finally(() => {
    syncing = null;
  });
  return syncing;
};

export const retryQueued = (userId: string, clientRef: string) => {
  write(outboxKey(userId), outbox(userId).map((s) => (s.clientRef === clientRef ? { ...s, error: undefined } : s)));
  changed();
  return syncOutbox(userId);
};

// The last product list seen for a shop, so products can be picked with no network.
export const cacheProducts = (shopId: string, products: Product[]) => {
  try {
    localStorage.setItem(productsKey(shopId), JSON.stringify(products));
  } catch {
    // not worth failing over
  }
};
export const cachedProducts = (shopId: string) => read<Product[] | null>(productsKey(shopId), null);
