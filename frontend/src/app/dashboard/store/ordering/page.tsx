"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { koboToNaira, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { ShopOrdering } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { Input, MoneyInput, Toggle } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

type Row = { key: string; name: string; fee: string };
let nextKey = 0;
const row = (name = "", fee = ""): Row => ({ key: `z${nextKey++}`, name, fee });

// Whether buyers can order from the storefront, and where the shop delivers.
export default function OrderingPage() {
  const { shop, shopPath, can } = useSeller();
  const toast = useToast();
  const [accepts, setAccepts] = useState(true);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = can("shop.edit");

  useEffect(() => {
    if (!shop) return;
    api<ShopOrdering>(shopPath("/ordering"), { auth: true })
      .then((d) => {
        setAccepts(d.acceptsOrders);
        setRows(d.zones.map((z) => row(z.name, koboToNaira(z.feeKobo))));
      })
      .catch((err) => setError(errorMessage(err)));
  }, [shop, shopPath]);

  if (!shop) return null;
  if (error && !rows) return <PageHeader title="Online orders" subtitle={error} back="/dashboard/store" />;
  if (!rows) {
    return (
      <div className="space-y-4">
        <PageHeader title="Online orders" back="/dashboard/store" />
        <Skeleton className="h-48" />
      </div>
    );
  }

  const update = (key: string, patch: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, by: -1 | 1) => {
    const list = [...rows];
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setRows(list);
  };

  const save = async () => {
    setError(null);
    const zones = rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), feeKobo: r.fee.trim() ? nairaToKobo(r.fee) : 0 }));
    if (zones.some((z) => Number.isNaN(z.feeKobo) || z.feeKobo < 0)) return setError("Check the delivery fees: numbers only.");
    setBusy(true);
    try {
      const d = await api<ShopOrdering>(shopPath("/ordering"), { method: "PUT", auth: true, body: { acceptsOrders: accepts, zones } });
      setRows(d.zones.map((z) => row(z.name, koboToNaira(z.feeKobo))));
      toast("Saved");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-4 pb-24 xl:max-w-none">
      <PageHeader title="Online orders" subtitle="How buyers order from your store link" back="/dashboard/store" />
      {/* Big screens: the on/off switch beside the delivery areas. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
      <Card className="flex items-start justify-between gap-3 p-4">
        <div>
          <p className="font-semibold">Take orders from the store</p>
          <p className="text-sm text-stone-500">
            Buyers fill a cart and send it to you. Orders show in Sales → Orders, and you get a notification. Off: the cart just becomes a WhatsApp message.
          </p>
        </div>
        <Toggle checked={accepts} onChange={setAccepts} label="Take orders from the store" />
      </Card>

      <Card className="space-y-3 p-4">
        <div>
          <h2 className="font-bold">Delivery areas</h2>
          <p className="text-sm text-stone-500">
            Where you deliver and the fee for each. Leave empty to agree the fee with each buyer.
            {shop.type === "PHYSICAL" && " Buyers can also pick up from your shop."}
          </p>
        </div>
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-center gap-2">
              <div className="flex flex-col">
                <button type="button" onClick={() => move(i, -1)} disabled={!editable || i === 0} className="p-0.5 text-stone-500 disabled:opacity-30" aria-label="Move up">
                  <ArrowUp className="size-4" />
                </button>
                <button type="button" onClick={() => move(i, 1)} disabled={!editable || i === rows.length - 1} className="p-0.5 text-stone-500 disabled:opacity-30" aria-label="Move down">
                  <ArrowDown className="size-4" />
                </button>
              </div>
              <Input className="flex-1" value={r.name} maxLength={60} disabled={!editable} placeholder="e.g. Independence Layout" onChange={(e) => update(r.key, { name: e.target.value })} />
              <MoneyInput wrapperClassName="w-32" value={r.fee} disabled={!editable} placeholder="0" onChange={(e) => update(r.key, { fee: e.target.value })} />
              {editable && (
                <button type="button" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} className="p-2 text-stone-400 hover:text-red-600" aria-label={`Remove ${r.name || "area"}`}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {editable && rows.length < 30 && (
          <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setRows([...rows, row()])}>
            Add area
          </Button>
        )}
      </Card>
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {editable ? (
        <Button className="w-full sm:w-auto sm:min-w-48" size="lg" loading={busy} onClick={save}>
          Save
        </Button>
      ) : (
        <p className="text-sm text-stone-500">Only the owner can change these.</p>
      )}
    </div>
  );
}
