import { Navigation, Phone } from "lucide-react";
import { directionsUrl, telUrl, whatsappUrl } from "@/lib/format";
import { WhatsAppGlyph } from "./PlaceDetails";

// Phone-only bottom bar: the three things a buyer does next.
// lat/lng are null for online-only stores, which have no directions.
export default function StickyContact({
  phone,
  whatsapp,
  lat,
  lng,
  message,
}: {
  phone: string;
  whatsapp: string | null;
  lat: number | null;
  lng: number | null;
  message: string;
}) {
  return (
    <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 text-ink backdrop-blur-lg lg:hidden">
      <div className="mx-auto flex max-w-2xl gap-2 p-3">
        {lat != null && lng != null && (
          <a href={directionsUrl(lat, lng)} target="_blank" rel="noopener noreferrer" className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-stone-100 text-stone-700" aria-label="Directions">
            <Navigation className="size-5" />
          </a>
        )}
        <a href={telUrl(phone)} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-white font-semibold ring-1 ring-inset ring-stone-200">
          <Phone className="size-4.5" /> Call
        </a>
        {whatsapp && (
          <a href={whatsappUrl(whatsapp, message)} target="_blank" rel="noopener noreferrer" className="flex h-12 flex-[1.4] items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-semibold text-white">
            <WhatsAppGlyph /> WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}
