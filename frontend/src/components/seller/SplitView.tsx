"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useSyncExternalStore } from "react";
import InvoiceDetail from "@/app/dashboard/sales/[invoiceId]/InvoiceDetail";

const DESKTOP = "(min-width: 1024px)";
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(DESKTOP);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

// True on a desktop-width screen (false while rendering on the server).
export const useDesktop = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DESKTOP).matches,
    () => false
  );

// Desktop lists (sales, orders): the chosen sale opens beside the list instead of on its own page.
// The choice lives in the URL (?open=<id>) so refresh and back keep it. Phones navigate as before.
export function useOpenSale(firstId: string | undefined) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const desktop = useDesktop();
  const asked = params.get("open");
  const openId = desktop ? (asked ?? firstId ?? null) : null;
  const select = useCallback(
    (id: string) => {
      const qs = new URLSearchParams(params.toString());
      qs.set("open", id);
      router.replace(`${pathname}?${qs}`, { scroll: false });
    },
    [params, pathname, router]
  );
  // Used as a link's onClick: on desktop, open beside the list; otherwise follow the link.
  const onOpen = useCallback(
    (id: string) => (e: React.MouseEvent) => {
      if (!desktop || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      select(id);
    },
    [desktop, select]
  );
  return { openId, onOpen, desktop };
}

// List on the left, the open sale on the right (desktop). Phones get the list only.
export function SplitView({ list, openId }: { list: React.ReactNode; openId: string | null }) {
  return (
    // Nothing open (e.g. an empty list): the list takes the whole width instead of a narrow column.
    <div className={openId ? "lg:grid lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]" : undefined}>
      <div className="min-w-0">{list}</div>
      {openId && (
        <section aria-label="Open sale" className="hidden min-w-0 rounded-[28px] bg-stone-100/70 p-5 ring-1 ring-stone-900/5 lg:sticky lg:top-6 lg:block lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto">
          <InvoiceDetail key={openId} id={openId} embedded />
        </section>
      )}
    </div>
  );
}
