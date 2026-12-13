"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Bike, CheckCircle2, MapPin, Package, Phone, Store, TriangleAlert } from "lucide-react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { localPhone, money, nearLandmark, telUrl } from "@/lib/format";
import type { RiderView as Rider } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/Display";
import { DeliverySteps as Steps } from "@/components/trust/DeliverySteps";

// For the rider: what to pick up, where to take it, what to collect, and two big buttons.
export default function RiderView() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Rider | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ delivery: Rider }>(`/api/public/deliveries/${encodeURIComponent(token)}`)
      .then((d) => setData(d.delivery))
      .catch((err) => (err instanceof ApiError && err.status === 404 ? setMissing(true) : setError(errorMessage(err))));
  }, [token]);

  const move = async (status: "PICKED_UP" | "DELIVERED") => {
    if (status === "DELIVERED" && !window.confirm("Mark this order delivered?")) return;
    setBusy(true);
    setError(null);
    try {
      const { delivery } = await api<{ delivery: Rider }>(`/api/public/deliveries/${encodeURIComponent(token)}/status`, { method: "POST", body: { status } });
      setData(delivery);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (missing) return <Shell><EmptyState icon={<TriangleAlert className="size-7" />} title="This link isn't active" body="The shop may have given the delivery to someone else. Call the shop." /></Shell>;
  if (!data) return <Shell>{error ? <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p> : <Skeleton className="h-96 rounded-[28px]" />}</Shell>;

  const shopPlace = [data.shop.addressLine, data.shop.area, data.shop.landmark && nearLandmark(data.shop.landmark)].filter(Boolean).join(", ");
  return (
    <Shell>
      <header className="flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl bg-brand-600 text-white"><Bike className="size-6" /></span>
        <div>
          <p className="text-sm text-stone-500">Hi {data.riderName}</p>
          <h1 className="text-xl font-bold">Delivery {data.order}</h1>
        </div>
      </header>

      <Steps status={data.status} />

      <section className="space-y-1 rounded-2xl bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-stone-500"><Store className="size-4" /> Pick up from</p>
        <p className="font-semibold">{data.shop.name}</p>
        {shopPlace && <p className="text-sm text-stone-600">{shopPlace}</p>}
        <a href={telUrl(data.shop.phone)} className="inline-flex items-center gap-1.5 pt-1 text-sm font-semibold text-brand-700"><Phone className="size-4" /> Call the shop · {localPhone(data.shop.phone)}</a>
      </section>

      <section className="space-y-1 rounded-2xl bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-stone-500"><MapPin className="size-4" /> Deliver to</p>
        <p className="font-semibold">{data.buyer.name}</p>
        {data.buyer.address && <p className="text-sm text-stone-700">{data.buyer.address}</p>}
        {data.buyer.area && <p className="text-sm text-stone-500">{data.buyer.area}</p>}
        {data.buyer.note && <p className="rounded-xl bg-stone-50 p-2 text-sm">“{data.buyer.note}”</p>}
        {data.buyer.phone && <a href={telUrl(data.buyer.phone)} className="inline-flex items-center gap-1.5 pt-1 text-sm font-semibold text-brand-700"><Phone className="size-4" /> Call the buyer · {localPhone(data.buyer.phone)}</a>}
      </section>

      <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-semibold text-stone-500"><Package className="size-4" /> Items</p>
        <ul className="text-sm">
          {data.items.map((i, n) => <li key={n}>{i.quantity} × {i.description}</li>)}
        </ul>
        <p className={`rounded-xl p-3 text-center font-bold ${data.collectKobo > 0 ? "bg-amber-50 text-amber-900" : "bg-brand-50 text-brand-800"}`}>
          {data.collectKobo > 0 ? `Collect ${money(data.collectKobo)} from the buyer` : "Already paid. Collect nothing."}
        </p>
      </section>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
      {data.status === "DELIVERED" ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-brand-50 p-4 font-semibold text-brand-800"><CheckCircle2 className="size-5" /> Delivered. Thank you!</p>
      ) : (
        <div className="grid gap-2">
          {data.status === "ASSIGNED" && <Button className="h-14 text-lg" loading={busy} onClick={() => move("PICKED_UP")}>I&apos;ve picked it up</Button>}
          <Button className="h-14 text-lg" variant={data.status === "ASSIGNED" ? "secondary" : "primary"} loading={busy && data.status !== "ASSIGNED"} disabled={busy} onClick={() => move("DELIVERED")}>
            Delivered
          </Button>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-stone-100 p-4">
      <div className="mx-auto max-w-md space-y-4">{children}</div>
    </main>
  );
}
