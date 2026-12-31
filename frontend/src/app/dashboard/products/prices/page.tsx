"use client";

import { cn } from "@/components/ui/cn";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCheck, Tag } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { ageLabel, money } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { EmptyState, ProductThumb, Skeleton, LIST, COL } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

interface Stale { id: string; name: string; priceKobo: number | null; priceUpdatedAt: string; images: { url: string }[] }

// Prices nobody has touched for 30 days. Buyers see "price updated X ago" on each product.
export default function StalePricesPage() {
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [rows, setRows] = useState<Stale[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (shop) api<{ products: Stale[] }>(shopPath("/products/stale-prices"), { auth: true }).then((d) => setRows(d.products)).catch((err) => setError(errorMessage(err)));
  }, [shop, shopPath]);
  if (!shop) return null;
  const confirm = async (id: string) => {
    setBusy(id);
    try {
      await api(shopPath(`/products/${id}/confirm-price`), { method: "POST", auth: true });
      setRows((r) => r!.filter((p) => p.id !== id));
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-4 pb-24">
      <PageHeader title="Check your prices" subtitle="Not updated in 30 days. Buyers trust fresh prices." back="/dashboard/products" />
      {!rows ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-40" />
      ) : !rows.length ? (
        <EmptyState icon={<Tag className="size-7" />} title="All prices are fresh" body="We'll list products here when their price hasn't changed for 30 days." />
      ) : (
        <div className={LIST}>
          {rows.map((p) => (
            // Phones: the two actions sit under the name, so the name and age aren't squeezed.
            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <ProductThumb src={p.images[0]?.url} name={p.name} className="size-10" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.name}</p>
                <p className="truncate text-sm text-stone-500 md:hidden">{p.priceKobo != null ? money(Number(p.priceKobo)) : ""} · set {ageLabel(p.priceUpdatedAt)}</p>
              </div>
              <p className={cn(COL, "w-28 text-right font-semibold tabular text-stone-800")}>{p.priceKobo != null ? money(Number(p.priceKobo)) : ""}</p>
              <p className={cn(COL, "w-36 text-right")}>Set {ageLabel(p.priceUpdatedAt)}</p>
              <div className="flex w-full items-center justify-end gap-3 sm:w-auto">
                <Link href={`/dashboard/products/${p.id}`} className="text-sm font-semibold text-stone-600">Change</Link>
                <Button size="sm" variant="secondary" icon={<CheckCheck className="size-4" />} loading={busy === p.id} onClick={() => confirm(p.id)}>Still right</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
