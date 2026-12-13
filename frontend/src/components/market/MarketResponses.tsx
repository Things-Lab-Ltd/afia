import Link from "next/link";
import { BadgeCheck, MessageCircle, Phone } from "lucide-react";
import { money, telUrl, whatsappUrl } from "@/lib/format";
import type { MarketResponse } from "@/lib/types";
import { Card, ProductThumb } from "@/components/ui/Display";

// Shops' answers to a buyer's request, with ways to contact them.
export default function MarketResponses({ responses, ask }: { responses: MarketResponse[]; ask: string }) {
  return (
    <div className="space-y-2">
      {responses.map((r) => (
        <Card key={r.id} className="space-y-3 p-4">
          <div className="flex items-center gap-2">
            <Link href={`/s/${r.shop.slug}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">{r.shop.name}</Link>
            {r.shop.verified && <BadgeCheck className="size-4 text-brand-600" aria-label="Verified seller" />}
            {r.priceKobo != null && <span className="font-bold tabular">{money(r.priceKobo)}</span>}
          </div>
          {r.shop.area && <p className="-mt-2 text-xs text-stone-500">{r.shop.area}</p>}
          <p className="text-sm text-stone-700">{r.message}</p>
          {r.product && (
            <Link href={`/p/${r.product.id}`} className="flex items-center gap-3 rounded-2xl bg-stone-50 p-2 hover:bg-stone-100">
              <ProductThumb src={r.product.image} name={r.product.name} className="size-10" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.product.name}</span>
            </Link>
          )}
          <div className="grid grid-cols-2 gap-2">
            <a href={whatsappUrl(r.shop.whatsapp || r.shop.phone, `Hello ${r.shop.name}, I asked on Afia for "${ask}". Is it still available?`)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-3 py-2.5 text-sm font-semibold text-white">
              <MessageCircle className="size-4" /> WhatsApp
            </a>
            <a href={telUrl(r.shop.phone)} className="inline-flex items-center justify-center gap-2 rounded-2xl bg-stone-100 px-3 py-2.5 text-sm font-semibold text-stone-800">
              <Phone className="size-4" /> Call
            </a>
          </div>
        </Card>
      ))}
    </div>
  );
}
