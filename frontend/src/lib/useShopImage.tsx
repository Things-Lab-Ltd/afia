"use client";

import { useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { compressImage } from "@/lib/images";
import { useSeller } from "@/lib/seller";
import type { Shop } from "@/lib/types";
import { useToast } from "@/components/ui/Toast";

export type ShopImageKind = "logo" | "cover" | "front";

const DONE: Record<ShopImageKind, string> = { logo: "Logo updated", cover: "Cover photo updated", front: "Shop-front photo added" };

// Picking and uploading a shop's logo, cover or shop-front photo. Shared by the Store page and
// Shop details, so both behave the same. Render `inputs` once; call `pick(kind)` from a button.
export function useShopImage(shopId: string, onChange?: (shop: Shop) => void) {
  const toast = useToast();
  const { refresh } = useSeller();
  const [busy, setBusy] = useState<ShopImageKind | null>(null);
  const refs = { logo: useRef<HTMLInputElement>(null), cover: useRef<HTMLInputElement>(null), front: useRef<HTMLInputElement>(null) };

  const upload = async (kind: ShopImageKind, input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    setBusy(kind);
    try {
      const form = new FormData();
      form.append("image", await compressImage(file), `${kind}.webp`);
      const { shop } = await api<{ shop: Shop }>(`/api/shops/${shopId}/${kind}`, { method: "POST", auth: true, body: form });
      onChange?.(shop);
      await refresh();
      toast(DONE[kind]);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
      input.value = ""; // so picking the same file again still works
    }
  };

  const inputs = (["logo", "cover", "front"] as const).map((kind) => (
    <input key={kind} ref={refs[kind]} type="file" accept="image/*" className="hidden" onChange={(e) => upload(kind, e.currentTarget)} />
  ));

  return { busy, pick: (kind: ShopImageKind) => !busy && refs[kind].current?.click(), inputs };
}
