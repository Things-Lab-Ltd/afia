"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Plus, Trash2, Truck } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { money, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { PaymentMethod, Product, ProductVariant, Purchase, Supplier } from "@/lib/types";
import MethodPicker from "@/components/seller/MethodPicker";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import ProductPicker from "@/components/seller/ProductPicker";
import { Button } from "@/components/ui/Button";
import { Card, ProductThumb } from "@/components/ui/Display";
import { Field, Input, MoneyInput, Select, Stepper, ToggleRow } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

type Line = { key: string; productId: string; variantId?: string; name: string; image?: string; quantity: number; cost: string };

const koboToNaira = (k: number | null | undefined) => (k == null ? "" : String(k / 100));

export default function NewPurchase() {
  const router = useRouter();
  const toast = useToast();
  const { shop, can, shopPath } = useSeller();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  // "" = open market, "new" = type a new one, else a supplier id.
  const [supplierId, setSupplierId] = useState("");
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [paidAll, setPaidAll] = useState(true);
  const [paidPart, setPaidPart] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [updateCost, setUpdateCost] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!shop) return;
    api<{ suppliers: Supplier[] }>(shopPath("/suppliers"), { auth: true })
      .then((d) => setSuppliers(d.suppliers))
      .catch(() => {});
  }, [shop, shopPath]);

  if (!shop) return null;
  if (!can("purchase.manage")) return <NoAccess what="purchases" />;

  const add = (p: Product, v?: ProductVariant) =>
    setLines((ls) => {
      const key = v ? `${p.id}:${v.id}` : p.id;
      const found = ls.find((l) => l.key === key);
      if (found) return ls.map((l) => (l === found ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...ls,
        { key, productId: p.id, variantId: v?.id, name: v ? `${p.name} — ${v.name}` : p.name, image: p.images[0]?.url, quantity: 1, cost: koboToNaira(v?.costKobo ?? p.costKobo) },
      ];
    });

  const costOf = (l: Line) => (l.cost.trim() ? nairaToKobo(l.cost) : NaN);
  const total = lines.reduce((n, l) => n + (Number.isNaN(costOf(l)) ? 0 : costOf(l) * l.quantity), 0);
  const partKobo = paidPart.trim() ? nairaToKobo(paidPart) : 0;
  const paidKobo = paidAll ? total : partKobo;

  const save = async () => {
    const missing = lines.find((l) => Number.isNaN(costOf(l)));
    if (!lines.length) return toast("Add what you bought", "error");
    if (missing) return toast(`Enter what you paid for each ${missing.name}`, "error");
    if (supplierId === "new" && !newName.trim()) return toast("Enter the supplier's name", "error");
    if (Number.isNaN(paidKobo) || paidKobo > total) return toast("What you paid can't be more than the total", "error");
    setBusy(true);
    try {
      const { purchase } = await api<{ purchase: Purchase }>(shopPath("/purchases"), {
        method: "POST",
        auth: true,
        body: {
          supplier: supplierId === "new" ? { name: newName.trim(), phone: newPhone.trim() || null } : supplierId ? { id: supplierId } : null,
          items: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity, unitCostKobo: costOf(l) })),
          ...(paidKobo > 0 && { paid: { amountKobo: paidKobo, method } }),
          updateCost,
          note: note.trim() || undefined,
        },
      });
      toast("Stock added");
      router.replace(`/dashboard/purchases/${purchase.id}`);
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl pb-40 sm:pb-8 xl:max-w-none">
      <PageHeader title="Stock bought" subtitle="Adds to your stock and keeps cost prices right." back="/dashboard/suppliers" />
      {/* Big screens: what was bought on the left, paying and the total beside it. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
      <div className="min-w-0 space-y-4">
        <Card className="p-4 sm:p-5">
          <Field label="Bought from" htmlFor="supplier">
            <Select id="supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Open market (no supplier)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="new">+ New supplier</option>
            </Select>
          </Field>
          {supplierId === "new" && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Supplier name" maxLength={80} aria-label="Supplier name" />
              <Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Phone (optional)" type="tel" aria-label="Supplier phone" />
            </div>
          )}
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold">What you bought</h2>
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setPickerOpen(true)}>
              Add
            </Button>
          </div>
          {lines.length === 0 ? (
            <button type="button" onClick={() => setPickerOpen(true)} className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-stone-200 py-8 text-stone-500">
              <Truck className="size-6" /> Tap to pick products
            </button>
          ) : (
            <ul className="divide-y divide-dashed divide-stone-200">
              {lines.map((l) => (
                <li key={l.key} className="flex flex-wrap items-center gap-3 py-3">
                  <ProductThumb src={l.image} name={l.name} className="size-11 shrink-0 rounded-xl" />
                  <p className="min-w-0 flex-1 truncate font-semibold">{l.name}</p>
                  <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x !== l))} className="text-stone-400 hover:text-red-700" aria-label={`Remove ${l.name}`}>
                    <Trash2 className="size-4.5" />
                  </button>
                  <div className="flex w-full items-center gap-3 pl-14">
                    <Stepper value={l.quantity} min={1} onChange={(q) => setLines((ls) => ls.map((x) => (x === l ? { ...x, quantity: q } : x)))} />
                    <span className="text-sm text-stone-500">×</span>
                    <MoneyInput
                      compact
                      wrapperClassName="w-32"
                      value={l.cost}
                      onChange={(e) => setLines((ls) => ls.map((x) => (x === l ? { ...x, cost: e.target.value } : x)))}
                      placeholder="Cost each"
                      aria-label={`Cost of each ${l.name}`}
                    />
                    <span className="ml-auto text-sm font-bold tabular">{Number.isNaN(costOf(l)) ? "—" : money(costOf(l) * l.quantity)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="min-w-0 space-y-4 xl:sticky xl:top-6">
        <Card className="space-y-4 p-4 sm:p-5">
          <ToggleRow checked={paidAll} onChange={setPaidAll} label="Paid it all now" />
          {!paidAll && (
            <Field label="How much did you pay now?" htmlFor="paid-part" optional>
              <MoneyInput id="paid-part" value={paidPart} onChange={(e) => setPaidPart(e.target.value)} placeholder="0" />
            </Field>
          )}
          {paidKobo > 0 && <MethodPicker value={method} onChange={setMethod} />}
          {!paidAll && total > 0 && !Number.isNaN(paidKobo) && paidKobo <= total && (
            <p className="text-sm font-semibold text-red-700 tabular">You’ll owe {money(total - paidKobo)}</p>
          )}
          <ToggleRow checked={updateCost} onChange={setUpdateCost} label="Update cost prices to these" />
          <Field label="Note" htmlFor="pur-note" optional>
            <Input id="pur-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Waybill from Onitsha" />
          </Field>
        </Card>

      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-lg sm:static sm:mt-5 sm:border-0 sm:bg-transparent lg:left-72">
        <div className="mx-auto flex max-w-2xl items-center gap-3 p-3 sm:p-0">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Total</p>
            <p className="font-display text-2xl font-semibold tabular">{money(total)}</p>
          </div>
          <Button size="lg" loading={busy} disabled={!lines.length} onClick={save}>
            Add to stock
          </Button>
        </div>
      </div>
      </div>
      </div>

      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} lines={lines} onPick={add} title="What did you buy?" />
    </div>
  );
}
