"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Banknote, Check, ChevronRight, CreditCard, Gift, Landmark, PenLine, Plus, ScanBarcode, Search, Trash2, UserRound, X } from "lucide-react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { localPhone, money, nairaToKobo } from "@/lib/format";
import { tierFor, unitPriceFor } from "@/lib/pricing";
import { useSeller } from "@/lib/seller";
import TransferAccountPick from "@/components/seller/TransferAccountPick";
import type { Customer, CustomerCard, Invoice, PaymentMethod, PriceTier, Product, ProductVariant } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import ProductPicker from "@/components/seller/ProductPicker";
import BarcodeScanner from "@/components/seller/BarcodeScanner";
import { useAuth } from "@/lib/auth";
import { enqueueSale, isOfflineError } from "@/lib/offline";
import { useToast } from "@/components/ui/Toast";
import { useT } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n/en";
import { Button } from "@/components/ui/Button";
import { ProductThumb } from "@/components/ui/Display";
import FitAmount from "@/components/ui/FitAmount";
import { Field, Input, MoneyInput, Segmented, Stepper, Textarea } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/components/ui/cn";

type Line = {
  key: string;
  productId?: string;
  variantId?: string;
  name: string;
  image?: string;
  // Naira text as typed; empty means "use the product's price".
  price: string;
  defaultPriceKobo: number | null;
  variantPriceKobo?: number | null;
  tiers?: PriceTier[] | null;
  quantity: number;
  stock?: number;
};


type CustomerChoice = { id?: string; name: string; phone?: string; email?: string } | null;

const METHODS: { value: PaymentMethod; label: MessageKey; icon: React.ReactNode }[] = [
  { value: "CASH", label: "sale.cash", icon: <Banknote className="size-5" /> },
  { value: "TRANSFER", label: "sale.transfer", icon: <Landmark className="size-5" /> },
  { value: "POS", label: "sale.pos", icon: <CreditCard className="size-5" /> },
];

// How many of each product are on the sale, all variants together (bulk prices count them as one).
const totalsByProduct = (lines: Line[]) => {
  const totals = new Map<string, number>();
  for (const l of lines) if (l.productId) totals.set(l.productId, (totals.get(l.productId) ?? 0) + l.quantity);
  return totals;
};

const autoUnitKobo = (l: Line, totals: Map<string, number>) =>
  unitPriceFor({
    productPriceKobo: l.defaultPriceKobo,
    variantPriceKobo: l.variantPriceKobo,
    tiers: l.tiers,
    totalQty: l.productId ? totals.get(l.productId) ?? l.quantity : l.quantity,
  });

const lineUnitKobo = (l: Line, totals: Map<string, number>) => (l.price.trim() ? nairaToKobo(l.price) : autoUnitKobo(l, totals));

export default function NewSale() {
  const router = useRouter();
  const params = useSearchParams();
  const { shop, shopPath, can } = useSeller();
  const [lines, setLines] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<CustomerChoice>(null);
  const [mode, setMode] = useState<"paid" | "invoice" | "credit">(params.get("paid") ? "paid" : params.get("credit") ? "credit" : "invoice");
  // On credit: what the customer pays now, if anything.
  const [deposit, setDeposit] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("TRANSFER");
  // With an Afia account number, a transfer usually goes there (and confirms itself).
  const [toShopAccount, setToShopAccount] = useState(true);
  const [discount, setDiscount] = useState("");
  const [delivery, setDelivery] = useState("");
  const [note, setNote] = useState("");
  const [showExtras, setShowExtras] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  // One id per sale on this screen: if it's sent twice (e.g. after the network drops), it's saved once.
  const [clientRef] = useState(() => crypto.randomUUID());
  const { user } = useAuth();
  const toast = useToast();
  const { t } = useT();
  const [customOpen, setCustomOpen] = useState(false);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [shortages, setShortages] = useState<string[] | null>(null);
  // Set while a staff sale over their limits is waiting to be sent for approval.
  const [approval, setApproval] = useState<{ reasons: string[]; force: boolean } | null>(null);
  const [approvalNote, setApprovalNote] = useState("");
  // Which action "Sell anyway" retries after a stock warning.
  const [retry, setRetry] = useState<"sale" | "approval">("sale");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The chosen customer's loyalty card, and whether to use their reward on this sale.
  const [card, setCard] = useState<CustomerCard | null>(null);
  const [useReward, setUseReward] = useState(false);
  useEffect(() => {
    if (!customer?.id) return;
    let cancelled = false;
    api<CustomerCard>(shopPath(`/customers/${customer.id}/card`), { auth: true })
      .then((c) => !cancelled && setCard(c))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [customer?.id, shopPath]);
  const loyalty = card && card.customer.id === customer?.id && card.loyalty.enabled ? card.loyalty : null;
  const rewarding = Boolean(useReward && loyalty?.ready);

  const totals = totalsByProduct(lines);
  const subtotal = lines.reduce((sum, l) => sum + (lineUnitKobo(l, totals) ?? 0) * l.quantity, 0);
  const manualDiscountKobo = discount.trim() ? nairaToKobo(discount) : 0;
  // Same rounding as the server: whole kobo, down.
  const rewardKobo = rewarding && loyalty?.rewardBps ? Math.floor((subtotal * loyalty.rewardBps) / 10_000) : 0;
  const discountKobo = manualDiscountKobo + rewardKobo;
  const deliveryKobo = delivery.trim() ? nairaToKobo(delivery) : 0;
  const total = Math.max(subtotal - discountKobo + deliveryKobo, 0);
  const depositKobo = deposit.trim() ? nairaToKobo(deposit) : 0;
  const missingPrice = lines.find((l) => lineUnitKobo(l, totals) == null || Number.isNaN(lineUnitKobo(l, totals)));

  const addProduct = (p: Product, v?: ProductVariant) =>
    setLines((ls) => {
      const key = v ? `${p.id}:${v.id}` : p.id;
      const existing = ls.find((l) => l.key === key);
      if (existing) return ls.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...ls,
        {
          key,
          productId: p.id,
          variantId: v?.id,
          name: v ? `${p.name} — ${v.name}` : p.name,
          image: p.images[0]?.url,
          price: "",
          defaultPriceKobo: p.priceKobo,
          variantPriceKobo: v?.priceKobo ?? null,
          tiers: p.priceTiers,
          quantity: 1,
          stock: v ? v.quantity : p.quantity,
        },
      ];
    });

  // A scanned code adds that product (and option) to the sale.
  const onScan = (code: string) => {
    setScanOpen(false);
    api<{ product: Product; variantId: string | null }>(shopPath(`/products/barcode/${encodeURIComponent(code)}`), { auth: true })
      .then(({ product, variantId }) => {
        const variant = variantId ? product.variants.find((v) => v.id === variantId) : undefined;
        const hasOptions = product.variants.some((v) => v.isActive !== false);
        if (hasOptions && !variant) {
          toast(`${product.name}: pick the size or colour`);
          setPickerOpen(true);
          return;
        }
        addProduct(product, variant);
        toast(`Added ${variant ? `${product.name} — ${variant.name}` : product.name}`);
      })
      .catch((err) => toast(errorMessage(err), "error"));
  };

  const saleBody = (force: boolean) => ({
    customer: customer ? { id: customer.id, name: customer.name || undefined, phone: customer.phone || undefined, email: customer.email || undefined } : null,
    items: lines.map((l) => ({
      productId: l.productId,
      variantId: l.variantId,
      description: l.productId ? undefined : l.name,
      // Only sent when the seller typed a price; otherwise the server prices it (including bulk prices).
      unitPriceKobo: l.price.trim() || !l.productId ? lineUnitKobo(l, totals) : undefined,
      quantity: l.quantity,
    })),
    discountKobo: manualDiscountKobo,
    deliveryKobo,
    loyalty: rewarding,
    note: note.trim() || null,
    ...(mode === "paid" && { paid: { method, toShopAccount: method === "TRANSFER" && Boolean(shop?.shopAccount) && toShopAccount } }),
    ...(mode === "credit" && { credit: depositKobo > 0 ? { firstPayment: { amountKobo: depositKobo, method } } : {} }),
    force,
    clientRef,
  });

  const submit = async (force = false) => {
    if (!lines.length) return setError("Add at least one item.");
    if (missingPrice) return setError(`Enter a price for ${missingPrice.name}.`);
    if (mode === "credit" && !customer?.name) return setError("Add the customer so you know who owes.");
    if (mode === "credit" && (Number.isNaN(depositKobo) || depositKobo > total)) return setError("What they pay now can't be more than the total.");
    setBusy(true);
    setError(null);
    try {
      const { invoice } = await api<{ invoice: Invoice }>(shopPath("/invoices"), { method: "POST", auth: true, body: saleBody(force) });
      router.replace(`/dashboard/sales/${invoice.id}?new=1`);
    } catch (err) {
      setBusy(false);
      // No network: a paid sale is kept on this phone and sent when the connection is back.
      // The goods have already gone, so it's sent with force (stock can't block it later).
      if (isOfflineError(err) && rewarding) {
        setError("Using a loyalty reward needs the internet. Turn the reward off to save this sale on the phone.");
        return;
      }
      if (isOfflineError(err) && mode === "paid" && user && shop) {
        try {
          enqueueSale(user.id, {
            clientRef,
            shopId: shop.id,
            shopName: shop.name,
            totalKobo: total,
            createdAt: new Date().toISOString(),
            body: { ...saleBody(true), soldAt: new Date().toISOString() },
          });
          toast("No network. Sale saved on this phone and will send by itself.");
          router.replace("/dashboard/sales");
        } catch (e) {
          setError(e instanceof Error ? e.message : errorMessage(err));
        }
        return;
      }
      if (err instanceof ApiError && err.code === "APPROVAL_REQUIRED") {
        setApproval({ reasons: err.errors ?? [err.message], force });
        return;
      }
      if (err instanceof ApiError && err.status === 409 && err.errors) {
        setRetry("sale");
        setShortages(err.errors);
        return;
      }
      setError(errorMessage(err));
    }
  };

  const sendForApproval = async (force: boolean) => {
    setBusy(true);
    try {
      await api(shopPath("/approvals"), {
        method: "POST",
        auth: true,
        body: { type: "SALE", sale: saleBody(force), note: approvalNote.trim() || undefined },
      });
      router.replace("/dashboard/approvals?sent=1");
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409 && err.errors) {
        setApproval(null);
        setRetry("approval");
        setShortages(err.errors);
        return;
      }
      setError(errorMessage(err));
      setApproval(null);
    }
  };

  const amountOk = (k: number | null | undefined): k is number => k != null && !Number.isNaN(k);
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
  const submitLabel = mode === "paid" ? "Record sale" : mode === "credit" ? "Record credit sale" : "Create invoice";
  const addButtons = (
    <>
      <Button type="button" variant="soft" icon={<Plus className="size-4.5" />} onClick={() => setPickerOpen(true)} className="lg:hidden">
        Products
      </Button>
      <Button type="button" variant="secondary" icon={<ScanBarcode className="size-4.5" />} onClick={() => setScanOpen(true)}>
        Scan
      </Button>
      <Button type="button" variant="secondary" icon={<PenLine className="size-4" />} onClick={() => setCustomOpen(true)}>
        <span className="lg:hidden">Custom</span>
        <span className="hidden lg:inline">Custom item</span>
      </Button>
    </>
  );

  return (
    <div className="max-w-2xl pb-40 lg:max-w-none lg:pb-8">
      <PageHeader title={t(mode === "paid" ? "sale.titlePaid" : mode === "credit" ? "sale.titleCredit" : "sale.titleInvoice")} subtitle={shop?.name} back="/dashboard/sales" />

      {/* Desktop: the shelf on the left, the receipt on the right. Phones: the receipt, products in a sheet. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start lg:gap-8 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <section aria-label="Products" className="hidden min-w-0 lg:block">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-stone-500">Tap to add</h2>
            <div className="flex gap-2">{addButtons}</div>
          </div>
          <ProductPicker inline open lines={lines} onPick={addProduct} onClose={() => {}} />
        </section>

        <div className="space-y-4 lg:sticky lg:top-6 lg:flex lg:max-h-[calc(100dvh-8.5rem)] lg:min-h-[30rem] lg:flex-col lg:gap-4 lg:space-y-0 lg:[&>*]:shrink-0">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "paid", label: t("sale.paidNow") },
              { value: "credit", label: t("sale.onCredit") },
              { value: "invoice", label: t("sale.invoice") },
            ]}
          />

          {/* The receipt: fills up as items go on, total at the foot. */}
          <section className="relative rounded-t-[28px] rounded-b-md bg-white shadow-soft lg:flex lg:min-h-0 lg:shrink! lg:flex-col lg:[&>*]:shrink-0">
            <button type="button" onClick={() => setCustomerOpen(true)} className="flex w-full items-center gap-3 rounded-t-[28px] px-5 pb-3 pt-4 text-left transition hover:bg-stone-50/70">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-stone-100 text-stone-500">
                <UserRound className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-stone-400">{t("sale.customer")}</span>
                <span className="block truncate font-semibold">{customer ? customer.name || localPhone(customer.phone) || customer.email : t("sale.walkIn")}</span>
                {customer && customer.name && (customer.phone || customer.email) && (
                  <span className="block truncate text-sm text-stone-500">{[localPhone(customer.phone), customer.email].filter(Boolean).join(" · ")}</span>
                )}
              </span>
              {customer ? (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    setCustomer(null);
                  }}
                  className="flex size-8 items-center justify-center rounded-full bg-stone-100 text-stone-500"
                  aria-label="Remove customer"
                >
                  <X className="size-4" />
                </span>
              ) : (
                <span className="text-sm font-semibold text-brand-700">{t("sale.add")}</span>
              )}
            </button>

            {loyalty && (
              <div className={cn("mx-5 mb-2 flex items-center gap-3 rounded-2xl p-3 ring-1", loyalty.ready ? "bg-amber-50 ring-amber-200" : "bg-stone-50 ring-stone-900/5")}>
                <Gift className={cn("size-5 shrink-0", loyalty.ready ? "text-amber-600" : "text-stone-400")} />
                <div className="min-w-0 flex-1 text-sm">
                  {loyalty.ready ? (
                    <p className="font-semibold">Reward earned: {(loyalty.rewardBps ?? 0) / 100}% off this sale</p>
                  ) : (
                    <p>
                      Loyalty: <span className="font-semibold">{loyalty.stamps} of {loyalty.every}</span> purchases. Reward after {(loyalty.every ?? 0) - loyalty.stamps} more.
                    </p>
                  )}
                </div>
                {loyalty.ready && (
                  <button type="button" onClick={() => setUseReward((v) => !v)} aria-pressed={useReward} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold", useReward ? "bg-amber-600 text-white" : "bg-white text-amber-700 ring-1 ring-amber-300")}>
                    {useReward ? "Using it" : "Use it"}
                  </button>
                )}
              </div>
            )}

            <Perforation />

            {/* Items: on desktop this is the part that scrolls, so the total and button stay on screen. */}
            <div className="px-5 pt-3 lg:flex lg:min-h-0 lg:shrink! lg:flex-col">
              <div className="flex items-baseline justify-between">
                <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-stone-500">Items</h2>
                {lines.length > 0 && <span className="text-xs font-semibold text-stone-500 tabular">{itemCount === 1 ? "1 item" : `${itemCount} items`}</span>}
              </div>

              {lines.length === 0 ? (
                <p className="py-5 text-center text-sm text-stone-500">
                  <span className="lg:hidden">What did the customer buy?</span>
                  <span className="hidden lg:inline">Tap products on the left to add them.</span>
                </p>
              ) : (
                <ul className="lg:-mr-3 lg:min-h-0 lg:overflow-y-auto lg:pr-3">
                  {lines.map((l) => {
                    const unit = lineUnitKobo(l, totals);
                    const auto = autoUnitKobo(l, totals);
                    const bulk = !l.price.trim() && l.variantPriceKobo == null && l.productId ? tierFor(l.tiers, totals.get(l.productId) ?? 0) : null;
                    const needsPrice = l.defaultPriceKobo == null && l.variantPriceKobo == null && l.productId;
                    const over = l.stock != null && l.quantity > l.stock;
                    return (
                      <li key={l.key} className="border-b border-dashed border-stone-200 py-2.5 last:border-0">
                        <div className="flex gap-3">
                          <ProductThumb src={l.image} name={l.name} className="size-10 shrink-0 rounded-xl" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 text-[15px] font-semibold leading-snug">{l.name}</p>
                              <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x !== l))} className="-mr-1 -mt-0.5 shrink-0 p-1 text-stone-400 hover:text-red-600" aria-label="Remove item">
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                              <p className="text-xs text-stone-500 tabular">
                                {amountOk(unit) ? `${money(unit)} each` : "Enter a price"}
                                {!needsPrice && l.price === "" && l.productId && (
                                  <button type="button" onClick={() => setLines((ls) => ls.map((x) => (x === l ? { ...x, price: String((auto ?? 0) / 100) } : x)))} className="ml-1.5 font-semibold text-brand-700 hover:underline">
                                    Change
                                  </button>
                                )}
                              </p>
                              <div className="ml-auto flex items-center gap-3">
                                <Stepper size="sm" value={l.quantity} min={1} onChange={(q) => setLines((ls) => ls.map((x) => (x === l ? { ...x, quantity: q } : x)))} />
                                <span className="min-w-[5.5rem] text-right font-bold tabular">{amountOk(unit) ? money(unit * l.quantity) : "—"}</span>
                              </div>
                            </div>
                            {(bulk || over) && (
                              <p className="mt-1 text-xs">
                                {bulk && <span className="mr-2 font-semibold text-brand-700">Bulk price ({bulk.minQty}+)</span>}
                                {over && <span className="font-semibold text-marigold-700">Only {l.stock} in stock</span>}
                              </p>
                            )}
                            {(needsPrice || l.price !== "") && (
                              <div className="mt-2">
                                <MoneyInput
                                  value={l.price}
                                  placeholder={needsPrice ? "Price agreed" : undefined}
                                  onChange={(e) => setLines((ls) => ls.map((x) => (x === l ? { ...x, price: e.target.value } : x)))}
                                  className="h-10 py-2"
                                  aria-label={`Price for ${l.name}`}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-2 grid grid-cols-3 gap-2 lg:hidden">{addButtons}</div>
            </div>

            {/* Discount, delivery, note */}
            <div className="px-5 pt-3">
              {!showExtras && !discount && !delivery && !note ? (
                <button type="button" onClick={() => setShowExtras(true)} className="flex w-full items-center justify-between rounded-2xl bg-stone-50 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-100">
                  Add discount, delivery or a note <ChevronRight className="size-4 text-stone-400" />
                </button>
              ) : (
                <div className="space-y-3 rounded-2xl bg-stone-50 p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      label="Discount"
                      htmlFor="discount"
                      hint={
                        shop && !can("sale.discount")
                          ? shop.staffMaxDiscountBps > 0
                            ? `Up to ${shop.staffMaxDiscountBps / 100}% without approval`
                            : "Needs the owner's approval"
                          : undefined
                      }
                    >
                      <MoneyInput id="discount" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
                    </Field>
                    <Field label="Delivery" htmlFor="delivery">
                      <MoneyInput id="delivery" value={delivery} onChange={(e) => setDelivery(e.target.value)} placeholder="0" />
                    </Field>
                  </div>
                  <Field label="Note on the document" htmlFor="note" optional>
                    <Textarea id="note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Account: 0123456789, GTBank" />
                  </Field>
                </div>
              )}
            </div>

            {mode === "credit" && (
              <div className="mx-5 mt-3 rounded-2xl bg-marigold-50 p-4">
                <h2 className="font-bold">They take the goods now and pay later</h2>
                <p className="mt-1 text-sm text-stone-600">Stock goes down now. They’ll show in “Who owes me” until it’s paid off.</p>
                <Field label="Paying anything now?" htmlFor="deposit" optional className="mt-3">
                  <MoneyInput id="deposit" value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0" />
                </Field>
                {depositKobo > 0 && depositKobo <= total && <p className="mt-2 text-sm font-semibold text-stone-700 tabular">Owing after this: {money(total - depositKobo)}</p>}
              </div>
            )}

            {/* Totals */}
            <div className="mt-4">
              <Perforation />
              <dl className="space-y-1 px-5 pt-3 text-sm text-stone-600 tabular">
                {(discountKobo > 0 || deliveryKobo > 0) && (
                  <div className="flex justify-between">
                    <dt>Subtotal</dt>
                    <dd>{money(subtotal)}</dd>
                  </div>
                )}
                {discountKobo > 0 && (
                  <div className="flex justify-between">
                    <dt>{rewardKobo ? "Discount (with reward)" : "Discount"}</dt>
                    <dd>− {money(discountKobo)}</dd>
                  </div>
                )}
                {deliveryKobo > 0 && (
                  <div className="flex justify-between">
                    <dt>Delivery</dt>
                    <dd>+ {money(deliveryKobo)}</dd>
                  </div>
                )}
                <div className="flex items-end justify-between gap-4 pt-1 text-ink">
                  <dt className="pb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-stone-500">{t("sale.total")}</dt>
                  <dd className="min-w-0 flex-1 text-right">
                    <FitAmount className="ml-auto leading-none tracking-tight text-brand-950" max="3rem">
                      {money(total)}
                    </FitAmount>
                  </dd>
                </div>
              </dl>
            </div>

            {/* How they paid */}
            {(mode === "paid" || (mode === "credit" && depositKobo > 0)) && (
              <div className="px-5 pt-4">
                <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-stone-500">{t(mode === "credit" ? "sale.howPaidPart" : "sale.howPaid")}</h2>
                <div className="grid grid-cols-3 gap-2" role="radiogroup">
                  {METHODS.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      role="radio"
                      aria-checked={method === m.value}
                      onClick={() => setMethod(m.value)}
                      className={cn(
                        "flex h-11 items-center justify-center gap-1.5 rounded-2xl text-sm font-semibold ring-1 transition [&>svg]:size-4.5",
                        method === m.value ? "bg-brand-50 text-brand-800 ring-2 ring-brand-500" : "bg-white text-stone-600 ring-stone-200 hover:ring-stone-300"
                      )}
                    >
                      {m.icon}
                      {t(m.label)}
                    </button>
                  ))}
                </div>
                {mode === "paid" && method === "TRANSFER" && shop?.shopAccount && (
                  <TransferAccountPick
                    value={toShopAccount}
                    onChange={setToShopAccount}
                    account={shop.shopAccount}
                    labels={{ title: t("sale.toWhere"), afia: t("sale.toAfia"), afiaHint: t("sale.toAfiaHint"), own: t("sale.toOwn"), ownHint: t("sale.toOwnHint") }}
                  />
                )}
              </div>
            )}

            {/* Desktop: the button sits on the receipt. Phones: in the bar at the bottom. */}
            <div className="hidden px-5 pb-5 pt-4 lg:block">
              <Button size="lg" className="w-full" loading={busy} disabled={!lines.length} onClick={() => submit(false)} icon={<Check className="size-5" />}>
                {submitLabel}
              </Button>
            </div>
            <div className="h-5 lg:hidden" />
            <TornEdge />
          </section>

          {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}
        </div>
      </div>

      {/* Phones: total and button always in reach. */}
      <div className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 backdrop-blur-lg lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-stone-400">{t("sale.total")}</p>
            <FitAmount className="leading-none tracking-tight" max="1.75rem">
              {money(total)}
            </FitAmount>
          </div>
          <Button size="lg" loading={busy} disabled={!lines.length} onClick={() => submit(false)} icon={<Check className="size-5" />}>
            {submitLabel}
          </Button>
        </div>
      </div>

      <BarcodeScanner open={scanOpen} onClose={() => setScanOpen(false)} onScan={onScan} />
      <ProductPicker open={pickerOpen} onClose={() => setPickerOpen(false)} lines={lines} onPick={addProduct} />
      <CustomItemSheet
        open={customOpen}
        onClose={() => setCustomOpen(false)}
        onAdd={(name, price, quantity) => {
          setLines((ls) => [...ls, { key: `custom-${Date.now()}`, name, price, defaultPriceKobo: null, quantity }]);
          setCustomOpen(false);
        }}
      />
      <CustomerSheet open={customerOpen} onClose={() => setCustomerOpen(false)} onPick={(c) => { setCustomer(c); setCustomerOpen(false); }} />
      <Sheet
        open={shortages != null}
        onClose={() => setShortages(null)}
        title="Not enough in stock"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setShortages(null)}>
              Go back
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                setShortages(null);
                if (retry === "approval") sendForApproval(true);
                else submit(true);
              }}
            >
              Sell anyway
            </Button>
          </div>
        }
      >
        <ul className="space-y-2">
          {shortages?.map((s) => (
            <li key={s} className="rounded-2xl bg-marigold-50 px-4 py-3 text-sm font-medium text-marigold-700">
              {s}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-stone-500">If you sell anyway, stock for these goes to 0. Update stock later if you find more.</p>
      </Sheet>
      <Sheet
        open={approval != null}
        onClose={() => setApproval(null)}
        title="This sale needs approval"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setApproval(null)}>
              Change price
            </Button>
            <Button className="flex-1" loading={busy} onClick={() => approval && sendForApproval(approval.force)}>
              Ask for approval
            </Button>
          </div>
        }
      >
        <ul className="space-y-2">
          {approval?.reasons.map((r) => (
            <li key={r} className="rounded-2xl bg-marigold-50 px-4 py-3 text-sm font-medium text-marigold-700">
              {r}
            </li>
          ))}
        </ul>
        <Field label="Message to the owner" htmlFor="approval-note" optional className="mt-4">
          <Textarea id="approval-note" rows={2} maxLength={300} value={approvalNote} onChange={(e) => setApprovalNote(e.target.value)} placeholder="e.g. She buys from us every week" />
        </Field>
        <p className="mt-3 text-sm text-stone-500">
          Nothing is recorded until the owner or a manager approves. {mode === "paid" ? "Don't give out the goods until then." : ""}
        </p>
      </Sheet>
    </div>
  );
}

function CustomItemSheet({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (name: string, price: string, quantity: number) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState(1);
  const valid = name.trim().length > 0 && nairaToKobo(price) >= 0 && price.trim() !== "";
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Custom item"
      footer={
        <Button
          className="w-full"
          size="lg"
          disabled={!valid}
          onClick={() => {
            onAdd(name.trim(), price, quantity);
            setName("");
            setPrice("");
            setQuantity(1);
          }}
        >
          Add item
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-stone-500">For services or things not in your product list, like repairs, fitting or delivery. Doesn&apos;t affect stock.</p>
        <Field label="Description" htmlFor="custom-name">
          <Input id="custom-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Screen repair" maxLength={200} />
        </Field>
        <div className="flex items-end gap-3">
          <Field label="Price" htmlFor="custom-price" className="flex-1">
            <MoneyInput id="custom-price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0" />
          </Field>
          <Stepper value={quantity} onChange={setQuantity} min={1} />
        </div>
      </div>
    </Sheet>
  );
}

function CustomerSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (c: CustomerChoice) => void }) {
  const { shopPath } = useSeller();
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const emailOk = !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      api<{ customers: Customer[] }>(`${shopPath("/customers")}?q=${encodeURIComponent(query.trim())}`, { auth: true })
        .then((d) => setCustomers(d.customers))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [open, query, shopPath]);

  return (
    <Sheet open={open} onClose={onClose} title="Customer">
      <div className="space-y-5">
        <div className="space-y-3 rounded-3xl bg-stone-50 p-4">
          <p className="text-sm font-semibold">New customer</p>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" maxLength={80} />
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (to send them the receipt)" type="tel" inputMode="tel" />
          <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" type="email" inputMode="email" autoCapitalize="none" maxLength={254} aria-invalid={!emailOk || undefined} />
          <p className={cn("text-xs", emailOk ? "text-stone-500" : "font-medium text-red-700")}>
            {emailOk ? "With their email, this receipt shows in their Afia account." : "That email doesn't look right, like ada@gmail.com."}
          </p>
          <Button className="w-full" disabled={(!name.trim() && !phone.trim() && !email.trim()) || !emailOk} onClick={() => onPick({ name: name.trim(), phone: phone.trim() || undefined, email: email.trim().toLowerCase() || undefined })}>
            Use this customer
          </Button>
        </div>
        <div>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-stone-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search past customers" className="pl-10" />
          </div>
          {customers.length === 0 ? (
            <p className="py-4 text-center text-sm text-stone-500">{query ? "No match." : "Customers you sell to will show here."}</p>
          ) : (
            <ul className="-mx-2">
              {customers.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onPick({ id: c.id, name: c.name, phone: c.phone ?? undefined, email: c.email ?? undefined })} className="flex w-full items-center gap-3 rounded-2xl p-2 text-left hover:bg-stone-50">
                    <span className="flex size-10 items-center justify-center rounded-2xl bg-brand-50 font-display font-semibold text-brand-700">{c.name.charAt(0).toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{c.name}</span>
                      <span className="block text-sm text-stone-500">
                        {[localPhone(c.phone), c.email, `${c._count.invoices} ${c._count.invoices === 1 ? "sale" : "sales"}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Sheet>
  );
}

// A dashed tear line with notches either side, like a till roll.
function Perforation() {
  return (
    <div aria-hidden className="relative h-4">
      <span className="absolute -left-2 top-1/2 size-4 -translate-y-1/2 rounded-full bg-canvas" />
      <span className="absolute inset-x-4 top-1/2 border-t-2 border-dashed border-stone-200" />
      <span className="absolute -right-2 top-1/2 size-4 -translate-y-1/2 rounded-full bg-canvas" />
    </div>
  );
}

// The torn bottom edge of the receipt.
function TornEdge() {
  return (
    <div
      aria-hidden
      className="absolute inset-x-0 -bottom-2.5 h-3"
      style={{ background: "linear-gradient(-45deg, transparent 6px, white 0) 0 0 / 12px 12px repeat-x, linear-gradient(45deg, transparent 6px, white 0) 0 0 / 12px 12px repeat-x" }}
    />
  );
}
