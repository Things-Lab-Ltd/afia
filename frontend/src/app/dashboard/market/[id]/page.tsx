"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, money, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { MarketRequest, Product } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, Card, Skeleton } from "@/components/ui/Display";
import { Field, MoneyInput, Select, Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

export default function MarketRequestPage() {
  return (
    <Suspense fallback={<Skeleton className="h-80 max-w-2xl" />}>
      <RequestView />
    </Suspense>
  );
}

// One buyer request: answer with a message, a price and (optionally) the product.
function RequestView() {
  const { id } = useParams<{ id: string }>();
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [req, setReq] = useState<MarketRequest | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [message, setMessage] = useState("Yes, we have it. ");
  const [price, setPrice] = useState("");
  const [productId, setProductId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!shop) return;
    api<{ request: MarketRequest }>(shopPath(`/market-requests/${id}`), { auth: true }).then((d) => setReq(d.request)).catch((err) => setError(errorMessage(err)));
    api<{ products: Product[] }>(shopPath("/products"), { auth: true }).then((d) => setProducts(d.products.filter((p) => p.isActive))).catch(() => {});
  }, [shop, shopPath, id]);
  if (!shop) return null;
  if (!req) return <div className="max-w-2xl">{error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-60" />}</div>;

  const pick = (pid: string) => {
    setProductId(pid);
    const p = products.find((x) => x.id === pid);
    if (p?.priceKobo != null && !price) setPrice(String(p.priceKobo / 100));
  };
  const send = async () => {
    setBusy(true);
    try {
      await api(shopPath(`/market-requests/${id}/respond`), {
        method: "POST",
        auth: true,
        body: { message: message.trim(), ...(price.trim() && { priceKobo: nairaToKobo(price) }), ...(productId && { productId }) },
      });
      const d = await api<{ request: MarketRequest }>(shopPath(`/market-requests/${id}`), { auth: true });
      setReq(d.request);
      toast("Sent. The buyer can now WhatsApp or call you.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  const mine = req.responses[0];
  return (
    <div className="max-w-2xl space-y-4 pb-24 xl:max-w-none">
      <PageHeader title="Buyer request" back="/dashboard/market" />
      {/* Big screens: the request beside your answer. */}
      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
      <Card className="space-y-2 p-4">
        <div className="flex items-start gap-2">
          <p className="flex-1 text-lg font-semibold">“{req.text}”</p>
          <Badge tone={req.status === "OPEN" ? "green" : "stone"}>{req.status === "OPEN" ? "Open" : "Closed"}</Badge>
        </div>
        <p className="text-sm text-stone-500">{[req.area, req.maxPriceKobo ? `budget up to ${money(req.maxPriceKobo)}` : null, formatDateTime(req.createdAt)].filter(Boolean).join(" · ")}</p>
      </Card>
      {mine ? (
        <Card className="space-y-1 p-4">
          <p className="text-sm font-semibold text-brand-800">You answered</p>
          <p className="text-sm">{mine.message}</p>
          {mine.priceKobo != null && <p className="font-bold">{money(mine.priceKobo)}</p>}
          {mine.product && <p className="text-sm text-stone-500">{mine.product.name}</p>}
        </Card>
      ) : req.status === "OPEN" ? (
        <Card className="space-y-4 p-4">
          <Field label="Your product" optional htmlFor="mr-product">
            <Select id="mr-product" value={productId} onChange={(e) => pick(e.target.value)}>
              <option value="">Don&apos;t link a product</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="Price" optional htmlFor="mr-price">
            <MoneyInput id="mr-price" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label="Message" htmlFor="mr-msg" hint="The buyer sees your shop name, phone and this message">
            <Textarea id="mr-msg" rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <Button className="w-full" loading={busy} disabled={!message.trim()} onClick={send}>Send answer</Button>
        </Card>
      ) : (
        <p className="text-sm text-stone-500">The buyer closed this request.</p>
      )}
      </div>
    </div>
  );
}
