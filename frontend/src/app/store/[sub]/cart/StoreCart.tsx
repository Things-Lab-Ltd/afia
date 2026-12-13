"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import PageLoading from "@/components/PageLoading";
import CartView from "@/components/store/CartView";

export default function StoreCart() {
  const { sub } = useParams<{ sub: string }>();
  const [slug, setSlug] = useState<{ sub: string; slug: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    api<{ slug: string }>(`/api/public/shops/by-subdomain/${encodeURIComponent(sub)}`)
      .then((r) => !cancelled && setSlug({ sub, slug: r.slug }))
      .catch(() => !cancelled && setSlug({ sub, slug: null }));
    return () => {
      cancelled = true;
    };
  }, [sub]);
  if (!slug || slug.sub !== sub) return <PageLoading />;
  if (!slug.slug) return <p className="p-6 text-center">This store doesn’t exist.</p>;
  return <CartView slug={slug.slug} />;
}
