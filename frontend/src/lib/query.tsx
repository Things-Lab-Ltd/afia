"use client";

import { keepPreviousData, QueryClient, QueryClientProvider, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, ApiError, errorMessage, onWrite } from "./api";

// One cache for everything the app reads from the API. A screen asks for a path with useApi();
// the same path on two screens is fetched once, and coming back to a screen shows the last data
// at once while a fresh copy loads behind it.
export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 20_000,
            gcTime: 10 * 60_000,
            refetchOnWindowFocus: true,
            // A "no" from the server won't change on retry; a dropped connection might.
            retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
          },
        },
      })
  );
  // Anything saved anywhere: re-read what's on screen, mark the rest as old.
  useEffect(() => onWrite(() => client.invalidateQueries({ queryKey: ["api"] })), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

type UseApiOptions = {
  // Send the session (default true; false for public pages).
  auth?: boolean;
  // Keep showing the last result while a new path loads (filters, paging, date ranges).
  keepPrevious?: boolean;
  refetchInterval?: number;
  // Don't show a toast if it fails (extras that simply hide when they can't load).
  quiet?: boolean;
};

// Reads path from the API through the shared cache. Pass null to wait (e.g. until the shop is known).
export function useApi<T>(path: string | null | false | undefined, { auth = true, keepPrevious = false, refetchInterval, quiet = false }: UseApiOptions = {}) {
  return useQuery<T, Error>({
    meta: { quiet },
    queryKey: ["api", path, auth],
    queryFn: () => api<T>(path as string, { auth }),
    enabled: Boolean(path),
    placeholderData: keepPrevious ? keepPreviousData : undefined,
    refetchInterval,
  });
}

// Re-read every cached API path: after a change the server tells us about live.
export function useRefreshAll() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ["api"] });
}

type Page = { nextCursor: string | null } & Record<string, unknown>;

// A list the API sends in pages (cursor). Returns every loaded item, the error as text, and
// loadMore(). Comes back fresh after any change, keeping the pages already loaded.
export function useApiPages<Item>(path: string | null | false | undefined, itemsKey: string) {
  const query = useInfiniteQuery<Page, Error>({
    queryKey: ["api", path, "pages"],
    queryFn: ({ pageParam }) =>
      api<Page>(pageParam ? `${path}${String(path).includes("?") ? "&" : "?"}cursor=${encodeURIComponent(String(pageParam))}` : (path as string), { auth: true }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(path),
    placeholderData: keepPreviousData,
  });
  const items = query.data ? query.data.pages.flatMap((p) => (p[itemsKey] as Item[]) ?? []) : null;
  return {
    items,
    error: query.error ? errorMessage(query.error) : null,
    hasMore: Boolean(query.hasNextPage),
    loadingMore: query.isFetchingNextPage,
    loadMore: () => query.fetchNextPage(),
    // Shows the old list faded while a new filter loads.
    switching: query.isPlaceholderData,
  };
}

// Change one cached item in place right after the user acts on it, before the fresh copy arrives.
export function usePatchPages<Item extends { id: string }>() {
  const client = useQueryClient();
  return (itemsKey: string, updated: Partial<Item> & { id: string }) =>
    client.setQueriesData<{ pages: Record<string, unknown>[]; pageParams: unknown[] }>({ queryKey: ["api"] }, (data) => {
      if (!data || !("pages" in data)) return data;
      return {
        ...data,
        pages: data.pages.map((p) => ({
          ...p,
          [itemsKey]: Array.isArray(p[itemsKey]) ? (p[itemsKey] as Item[]).map((x) => (x.id === updated.id ? { ...x, ...updated } : x)) : p[itemsKey],
        })),
      };
    });
}

// Shows a toast when a screen's data fails to load and there's nothing to show instead.
// Mounted once, inside the toast provider. Refreshes that fail while old data is on screen stay quiet.
export function QueryErrorToasts({ toast }: { toast: (message: string, tone?: "error") => void }) {
  const client = useQueryClient();
  useEffect(
    () =>
      client.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "error") return;
        if (event.query.state.data !== undefined || event.query.meta?.quiet) return;
        const err = event.action.error;
        // Signed out: the app sends people to log in instead.
        if (err instanceof ApiError && err.status === 401) return;
        toast(errorMessage(err), "error");
      }),
    [client, toast]
  );
  return null;
}

// Put a fresh copy the server just sent back (after a save) straight into the cache for a path,
// so the screen updates at once without another request.
export function useSetApiData() {
  const client = useQueryClient();
  return <T,>(path: string, data: T) => client.setQueryData(["api", path, true], data);
}
