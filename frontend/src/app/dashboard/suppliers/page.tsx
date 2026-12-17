"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PackagePlus, Truck, UserPlus } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { docNumber, localPhone, money, relativeDay } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Purchase, Supplier } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { Field, Input } from "@/components/ui/Field";
import { Pills } from "@/components/ui/Pills";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

export default function SuppliersPage() {
  const { shop, can, shopPath } = useSeller();
  const toast = useToast();
  const [tab, setTab] = useState<"suppliers" | "purchases">("suppliers");
  const [suppliers, setSuppliers] = useState<{ suppliers: Supplier[]; totalOwedKobo: number } | null>(null);
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [adding, setAdding] = useState(false);
  const allowed = can("purchase.manage");

  const load = useCallback(() => {
    api<{ suppliers: Supplier[]; totalOwedKobo: number }>(shopPath("/suppliers"), { auth: true })
      .then(setSuppliers)
      .catch((err) => toast(errorMessage(err), "error"));
    api<{ purchases: Purchase[] }>(shopPath("/purchases?limit=50"), { auth: true })
      .then((d) => setPurchases(d.purchases))
      .catch(() => setPurchases([]));
  }, [shopPath, toast]);

  useEffect(() => {
    if (shop && allowed) load();
  }, [shop, allowed, load]);

  if (!shop) return null;
  if (!allowed) return <NoAccess what="suppliers" />;

  return (
    <div >
      <PageHeader
        title="Suppliers"
        subtitle="Stock you bought in and what you still owe."
        action={
          <ButtonLink href="/dashboard/purchases/new" icon={<PackagePlus className="size-4.5" />}>
            Stock bought
          </ButtonLink>
        }
      />
      {suppliers && suppliers.totalOwedKobo > 0 && (
        <Card className="mb-4 p-5">
          <p className="text-sm font-semibold text-stone-500">You owe suppliers</p>
          <p className="font-display text-3xl font-bold tabular text-red-700">{money(suppliers.totalOwedKobo)}</p>
        </Card>
      )}
      <Pills
        className="mb-4"
        value={tab}
        onChange={setTab}
        options={[
          { value: "suppliers", label: "Suppliers" },
          { value: "purchases", label: "Purchases" },
        ]}
      />
      {tab === "suppliers" ? (
        !suppliers ? (
          <Skeleton className="h-40" />
        ) : (
          <>
            {suppliers.suppliers.length === 0 ? (
              <EmptyState
                className="mt-6"
                icon={<Truck className="size-7" />}
                title="No suppliers yet"
                body="They're added when you record stock you bought, or add one now."
                action={
                  <Button icon={<UserPlus className="size-4.5" />} onClick={() => setAdding(true)}>
                    Add supplier
                  </Button>
                }
              />
            ) : (
              <Card className="divide-y divide-dashed divide-stone-200">
                {suppliers.suppliers.map((s) => (
                  <div key={s.id} className="flex items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{s.name}</p>
                      <p className="text-sm text-stone-500">{s.phone ? localPhone(s.phone) : "No phone"}</p>
                    </div>
                    {(s.owedKobo ?? 0) > 0 ? <p className="font-bold text-red-700 tabular">{money(s.owedKobo!)}</p> : <p className="text-sm text-stone-400">Nothing owed</p>}
                  </div>
                ))}
              </Card>
            )}
            {suppliers.suppliers.length > 0 && (
              <div className="mt-4 flex justify-center">
                <Button variant="secondary" icon={<UserPlus className="size-4.5" />} onClick={() => setAdding(true)}>
                  Add supplier
                </Button>
              </div>
            )}
          </>
        )
      ) : !purchases ? (
        <Skeleton className="h-40" />
      ) : purchases.length === 0 ? (
        <EmptyState className="mt-6" icon={<PackagePlus className="size-7" />} title="No purchases yet" body="Record stock you buy so it adds to your stock and your cost prices stay right." />
      ) : (
        <Card className="divide-y divide-dashed divide-stone-200">
          {purchases.map((p) => {
            const left = p.totalKobo - p.paidKobo;
            return (
              <Link key={p.id} href={`/dashboard/purchases/${p.id}`} className="flex items-center gap-3 p-4 transition hover:bg-stone-50">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.supplier?.name ?? p.supplierName ?? "Open market"}</p>
                  <p className="text-sm text-stone-500">
                    {docNumber("PUR", p.number)} · {relativeDay(p.purchasedAt)} · {p._count?.items ?? 0} item{p._count?.items === 1 ? "" : "s"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-bold tabular">{money(p.totalKobo)}</p>
                  {left > 0 ? <Badge tone="amber">Owe {money(left)}</Badge> : <Badge tone="green">Paid</Badge>}
                </div>
              </Link>
            );
          })}
        </Card>
      )}
      <AddSupplier open={adding} onClose={() => setAdding(false)} onSaved={load} />
    </div>
  );
}

function AddSupplier({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(shopPath("/suppliers"), { method: "POST", auth: true, body: { name: name.trim(), phone: phone.trim() || null } });
      setName("");
      setPhone("");
      onSaved();
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add supplier"
      footer={
        <Button size="lg" className="w-full" loading={busy} disabled={!name.trim()} onClick={save}>
          Save supplier
        </Button>
      }
    >
      <Field label="Name" htmlFor="sup-name">
        <Input id="sup-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emeka Wholesale, Ogbete" />
      </Field>
      <Field label="Phone" htmlFor="sup-phone" optional className="mt-3">
        <Input id="sup-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 000 0000" />
      </Field>
    </Sheet>
  );
}
