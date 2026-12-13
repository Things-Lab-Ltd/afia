"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Store } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { mainUrl } from "@/lib/config";
import type { PublicShop } from "@/lib/types";
import StoreView from "@/components/store/StoreView";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/Display";

// Used at /s/<slug> and, through the proxy, at <name>.afia.ng (which passes the slug in).
export default function PublicShopPage({ slug: given }: { slug?: string } = {}) {
  const params = useParams<{ slug?: string }>();
  const slug = given ?? params.slug ?? "";
  const [shop, setShop] = useState<PublicShop | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ shop: PublicShop }>(`/api/public/shops/${slug}`)
      .then((d) => {
        setShop(d.shop);
        document.title = `${d.shop.name} · Afia`;
      })
      .catch((err) => setError(errorMessage(err)));
  }, [slug]);


  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState icon={<Store className="size-7" />} title="Shop not found" body={error} action={<ButtonLink href={mainUrl("/explore")}>Back to the map</ButtonLink>} />
      </main>
    );
  }
  if (!shop) {
    return (
      <main className="mx-auto max-w-6xl space-y-4 p-4">
        <Skeleton className="h-48 rounded-[28px]" />
        <Skeleton className="h-24" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="aspect-[3/4]" />
          ))}
        </div>
      </main>
    );
  }

  return <StoreView shop={shop} />;
}
