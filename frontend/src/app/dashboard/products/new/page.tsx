"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { api } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import { uploadProductPhotos } from "@/lib/uploads";
import type { Product } from "@/lib/types";
import ProductForm, { type PhotoSuggestion } from "@/components/ProductForm";
import PageHeader from "@/components/seller/PageHeader";
import NoAccess from "@/components/seller/NoAccess";
import { useToast } from "@/components/ui/Toast";

export default function NewProductPage() {
  const router = useRouter();
  const toast = useToast();
  const { shop, shopPath, refresh, can } = useSeller();
  // Whether reading photos (AI) is switched on for this server.
  const [aiOn, setAiOn] = useState(false);
  useEffect(() => {
    if (!shop) return;
    api<{ photoToProduct: boolean }>(shopPath("/products/from-photo"), { auth: true })
      .then((d) => setAiOn(d.photoToProduct))
      .catch(() => {});
  }, [shop, shopPath]);
  if (shop && !can("product.edit")) return <NoAccess what="adding products" />;

  const readPhoto = async (photo: Blob) => {
    const form = new FormData();
    form.append("image", photo, "photo.webp");
    return (await api<{ suggestion: PhotoSuggestion }>(shopPath("/products/from-photo"), { method: "POST", auth: true, body: form })).suggestion;
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="New product" subtitle={shop ? `Adding to ${shop.name}` : undefined} back="/dashboard/products" />
      <Link href="/dashboard/products/import" className="mb-4 flex items-center gap-3 rounded-2xl bg-white p-3 text-sm ring-1 ring-stone-200 hover:ring-stone-300">
        <FileSpreadsheet className="size-5 text-brand-700" />
        <span className="flex-1">Many products? <span className="font-semibold">Import from a spreadsheet or WhatsApp catalogue</span></span>
      </Link>
      <ProductForm
        submitLabel="Save product"
        readPhoto={aiOn ? readPhoto : undefined}
        showCost={can("product.cost")}
        onSubmit={async (payload, photos) => {
          const { product } = await api<{ product: Product }>(shopPath("/products"), { method: "POST", auth: true, body: payload });
          if (photos.length && shop) await uploadProductPhotos(shop.id, product.id, photos);
          refresh().catch(() => {});
          toast("Product added");
          router.replace("/dashboard/products");
        }}
      />
    </div>
  );
}
