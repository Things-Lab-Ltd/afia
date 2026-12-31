"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { api } from "@/lib/api";
import { useSeller } from "@/lib/seller";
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
    <div className="max-w-2xl xl:max-w-none">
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
          // One request: the product and its photos are saved together or not at all.
          const form = new FormData();
          form.append("data", JSON.stringify(payload));
          photos.forEach((blob, i) => form.append("images", blob, `photo-${i}.webp`));
          await api<{ product: Product }>(shopPath("/products"), { method: "POST", auth: true, body: form });
          refresh().catch(() => {});
          toast(photos.length ? "Product added" : "Product added. Add a photo when you can, so buyers can see it.");
          router.replace("/dashboard/products");
        }}
      />
    </div>
  );
}
