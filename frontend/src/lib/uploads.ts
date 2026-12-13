import { api } from "./api";
import type { Product } from "./types";

export const uploadProductPhotos = (shopId: string, productId: string, photos: Blob[]) => {
  const form = new FormData();
  photos.forEach((blob, i) => form.append("images", blob, `photo-${i}.webp`));
  return api<{ product: Product }>(`/api/shops/${shopId}/products/${productId}/images`, {
    method: "POST",
    auth: true,
    body: form,
  });
};
