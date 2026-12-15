"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, api } from "@/lib/api";
import NotFoundView from "@/components/brand/NotFoundView";
import PageLoading from "@/components/PageLoading";
import PublicShopPage from "@/app/s/[slug]/PublicShopPage";

type Resolved = { slug: string; subdomain: string | null };

export default function Storefront() {
  const { sub } = useParams<{ sub: string }>();
  const [state, setState] = useState<{ sub: string; found: Resolved | null; failed?: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<Resolved>(`/api/public/shops/by-subdomain/${encodeURIComponent(sub)}`)
      .then((r) => {
        // Only a shop's current username opens it; old ones come back as not found.
        if (!cancelled) setState({ sub, found: r });
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setState({ sub, found: null });
        else setState({ sub, found: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [sub]);

  if (!state || state.sub !== sub) return <PageLoading />;
  if (state.failed) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="text-2xl font-bold">Couldn’t open this store</h1>
        <p className="text-stone-600">Check your connection and try again.</p>
        <button type="button" onClick={() => window.location.reload()} className="font-semibold text-brand-700">
          Try again
        </button>
      </div>
    );
  }
  if (!state.found) {
    return (
      <NotFoundView
        title="Store not found"
        message="No store uses this link. The shop may have changed its username: ask them for their new link, or search for them on Afia."
      />
    );
  }
  return <PublicShopPage slug={state.found.slug} />;
}
