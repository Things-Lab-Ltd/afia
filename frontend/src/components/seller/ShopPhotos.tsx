"use client";

import { Camera, ImagePlus, Loader2 } from "lucide-react";
import { useShopImage } from "@/lib/useShopImage";
import type { Shop } from "@/lib/types";
import { Avatar, Card } from "@/components/ui/Display";

// Logo, cover photo and (for physical shops) a shop-front photo used to confirm the location.
export default function ShopPhotos({ shop, onChange }: { shop: Shop; onChange: (shop: Shop) => void }) {
  const { busy, pick, inputs } = useShopImage(shop.id, (updated) => onChange({ ...shop, ...updated }));

  return (
    <Card className="mb-5 overflow-hidden">
      {inputs}
      <button type="button" onClick={() => pick("cover")} className="group relative block h-32 w-full bg-gradient-to-br from-brand-800 via-brand-700 to-brand-500">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {shop.coverUrl && <img src={shop.coverUrl} alt="" className="absolute inset-0 size-full object-cover" />}
        <span className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
          {busy === "cover" ? <Loader2 className="size-3.5 animate-spin" /> : <Camera className="size-3.5" />} Cover photo
        </span>
      </button>
      <div className="flex items-end gap-4 px-5 pb-5">
        <button type="button" onClick={() => pick("logo")} className="relative z-10 -mt-10" aria-label="Change logo">
          <Avatar name={shop.name} src={shop.logoUrl} className="size-20 rounded-3xl text-3xl ring-4 ring-white" />
          <span className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full bg-ink text-white ring-2 ring-white">
            {busy === "logo" ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
          </span>
        </button>
        <p className="pb-1 text-sm text-stone-500">Tap the logo or cover to change them.</p>
      </div>

      {shop.type === "PHYSICAL" && (
        <div className="flex items-center gap-4 border-t border-stone-100 p-5">
          <button
            type="button"
            onClick={() => pick("front")}
            className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-stone-100 text-stone-500 ring-1 ring-stone-200"
            aria-label="Add shop-front photo"
          >
            {busy === "front" ? (
              <Loader2 className="size-5 animate-spin" />
            ) : shop.shopFrontUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shop.shopFrontUrl} alt="Shop front" className="size-full object-cover" />
            ) : (
              <ImagePlus className="size-6" />
            )}
          </button>
              <div className="text-sm">
            <p className="font-semibold">Shop-front photo</p>
            <p className="text-stone-500">
              A clear photo of your entrance and signboard. Buyers use it to spot you, and the Afia team uses it to give the “Visit in store” badge.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}
