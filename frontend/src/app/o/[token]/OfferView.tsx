"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, Clock, HandCoins, XCircle } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { addToCart, cartHref } from "@/lib/cart";
import { storeUrl } from "@/lib/config";
import { formatDateTime, money, whatsappUrl } from "@/lib/format";
import type { PublicOffer } from "@/lib/types";
import { WhatsAppGlyph } from "@/components/PlaceDetails";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

export default function OfferView() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const toast = useToast();
  const [offer, setOffer] = useState<PublicOffer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ offer: PublicOffer }>(`/api/public/offers/${encodeURIComponent(token)}`)
      .then((d) => setOffer(d.offer))
      .catch((err) => setError(errorMessage(err)));
  }, [token]);

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState icon={<HandCoins className="size-7" />} title="Offer not found" body={error} action={<ButtonLink href="/explore">Back to the map</ButtonLink>} />
      </main>
    );
  }
  if (!offer) {
    return (
      <main className="mx-auto max-w-md space-y-3 p-4">
        <Skeleton className="h-28" />
        <Skeleton className="h-40" />
      </main>
    );
  }

  const shop = { slug: offer.shop.slug, subdomain: offer.shop.subdomain };
  const buy = async () => {
    try {
      // The cart is keyed by shop id; the public product gives it to us.
      const { product } = await api<{ product: { shop: { id: string; slug: string; subdomain: string | null } } }>(`/api/public/products/${offer.product.id}`);
      addToCart(product.shop, { productId: offer.product.id, ...(offer.variantId && { variantId: offer.variantId }), quantity: offer.quantity, offerToken: offer.token });
      router.push(cartHref(product.shop));
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  const status = {
    PENDING: { icon: <Clock className="size-6 text-amber-600" />, title: "Waiting for the seller", body: "They'll accept, decline or reply with their price. Check this link again later." },
    ACCEPTED: { icon: <CheckCircle2 className="size-6 text-brand-700" />, title: "Offer accepted", body: offer.expiresAt ? `Buy at this price before ${formatDateTime(offer.expiresAt)}.` : "" },
    DECLINED: { icon: <XCircle className="size-6 text-red-600" />, title: "Offer declined", body: "The seller didn't accept this price. You can still buy at the listed price or ask them on WhatsApp." },
    USED: { icon: <CheckCircle2 className="size-6 text-stone-500" />, title: "Already ordered", body: "You've placed an order with this offer." },
    EXPIRED: { icon: <Clock className="size-6 text-stone-500" />, title: "Offer expired", body: "The agreed price was only held for a while. You can make a new offer." },
  }[offer.status];

  return (
    <main className="mx-auto max-w-md space-y-4 p-4 pt-8">
      <Card className="flex items-center gap-3 p-4">
        <ProductThumb src={offer.product.image} name={offer.product.name} className="size-16 shrink-0 rounded-xl" />
        <div className="min-w-0">
          <p className="truncate font-semibold">{offer.product.name}</p>
          <p className="text-sm text-stone-500">{offer.shop.name}</p>
          <p className="mt-1 font-bold tabular">
            {offer.quantity} × {money(offer.amountKobo)}
          </p>
        </div>
      </Card>
      <Card className="space-y-2 p-5">
        <div className="flex items-center gap-2">
          {status.icon}
          <h1 className="text-xl font-bold">{status.title}</h1>
        </div>
        <p className="text-stone-600">{status.body}</p>
      </Card>
      {offer.status === "ACCEPTED" && (
        <Button className="w-full" size="lg" onClick={buy}>
          Buy at {money(offer.amountKobo * offer.quantity)}
        </Button>
      )}
      {offer.shop.whatsapp && (
        <a
          href={whatsappUrl(offer.shop.whatsapp, `Hello ${offer.shop.name}, about my offer on "${offer.product.name}" on Afia: ${typeof window === "undefined" ? "" : window.location.href}`)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-semibold text-white"
        >
          <WhatsAppGlyph /> Message the seller
        </a>
      )}
      <ButtonLink href={storeUrl(shop)} variant="secondary" className="w-full">
        Visit {offer.shop.name}
      </ButtonLink>
    </main>
  );
}
