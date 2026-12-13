"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MapPinned } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import type { Shop } from "@/lib/types";
import ShopForm from "@/components/ShopForm";
import ShopPhotos from "@/components/seller/ShopPhotos";
import PageHeader from "@/components/seller/PageHeader";
import { Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

export default function EditShopPage() {
  const { shopId } = useParams<{ shopId: string }>();
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useSeller();
  const [shop, setShop] = useState<Shop | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ shop: Shop }>(`/api/shops/${shopId}`, { auth: true })
      .then((d) => setShop(d.shop))
      .catch((err) => setError(errorMessage(err)));
  }, [shopId]);

  if (error) return <p className="rounded-2xl bg-red-50 p-4 text-red-700">{error}</p>;
  if (!shop) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Shop details" subtitle={shop.name} back="/dashboard/store" />
      <ShopPhotos shop={shop} onChange={(updated) => setShop(updated)} />
      {shop.type === "PHYSICAL" && shop.status === "VERIFIED" && (
        <p className="mb-4 flex items-center gap-2 rounded-2xl bg-marigold-50 p-3 text-sm font-medium text-marigold-700">
          <MapPinned className="size-4 shrink-0" /> Moving the pin sends your shop back for a quick location check.
        </p>
      )}
      <ShopForm
        initial={shop}
        submitLabel="Save changes"
        onSubmit={async (payload) => {
          await api(`/api/shops/${shopId}`, { method: "PATCH", auth: true, body: payload });
          await refresh();
          toast("Shop details saved");
          router.replace("/dashboard/store");
        }}
      />
    </div>
  );
}
