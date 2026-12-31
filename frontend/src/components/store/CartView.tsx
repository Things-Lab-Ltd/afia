"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, CreditCard, HandCoins, Loader2, MapPin, ShieldCheck, ShoppingBag, Store, Trash2, Truck, Wallet } from "lucide-react";
import { ApiError, api, errorMessage } from "@/lib/api";
import { track } from "@/lib/telemetry";
import { useAuth } from "@/lib/auth";
import { clearCart, saveBuyer, savedBuyer, setLineQuantity, useCart, type CartLine } from "@/lib/cart";
import { storeUrl } from "@/lib/config";
import { formatDate, isNigerianMobile, localPhone, money, telUrl, whatsappUrl } from "@/lib/format";
import { percentOff, unitPriceFor } from "@/lib/pricing";
import { goToPayment } from "@/lib/payments";
import { postCodeFor } from "@/lib/track";
import { designVars } from "@/lib/storeDesign";
import type { CheckoutPayment, PaymentStart, PlacedOrder, PublicBundle, PublicOffer, PublicProductSummary, PublicShop } from "@/lib/types";
import { WhatsAppGlyph } from "@/components/PlaceDetails";
import { EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Input, Segmented, Stepper, Textarea, Toggle } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import AccountLink from "@/components/shopper/AccountLink";

const NO_OFFERS = new Map<string, PublicOffer>();

type Line = CartLine & { product: PublicProductSummary | null; bundle: PublicBundle | null; offer: PublicOffer | null };
type Code = { code: string; kind: "PERCENT" | "AMOUNT"; percentBps: number | null; amountKobo: number | null; minSubtotalKobo: number };

// Cart and checkout for one shop. Shows current prices; the server prices the order itself.
export default function CartView({ slug }: { slug: string }) {
  const [shop, setShop] = useState<PublicShop | null>(null);
  // Current price and stock of what's in the cart, with the ids they were fetched for.
  const [fetched, setFetched] = useState<{ ids: string; map: Map<string, PublicProductSummary> } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const cart = useCart(shop?.id ?? null);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);

  useEffect(() => {
    api<{ shop: PublicShop }>(`/api/public/shops/${encodeURIComponent(slug)}`)
      .then((d) => {
        setShop(d.shop);
        document.title = `Cart · ${d.shop.name}`;
      })
      .catch((err) => setLoadError(errorMessage(err)));
  }, [slug]);

  const ids = useMemo(() => [...new Set((cart?.lines ?? []).flatMap((l) => (l.productId ? [l.productId] : [])))].sort().join(","), [cart]);
  // Accepted offers in the cart: their agreed price, and whether they still hold.
  const tokens = useMemo(() => [...new Set((cart?.lines ?? []).flatMap((l) => (l.offerToken ? [l.offerToken] : [])))].sort().join(","), [cart]);
  const [offers, setOffers] = useState<{ tokens: string; map: Map<string, PublicOffer> } | null>(null);
  useEffect(() => {
    if (!tokens) return;
    let cancelled = false;
    Promise.all(tokens.split(",").map((t) => api<{ offer: PublicOffer }>(`/api/public/offers/${t}`).then((d) => d.offer).catch(() => null)))
      .then((list) => !cancelled && setOffers({ tokens, map: new Map(list.filter((o): o is PublicOffer => Boolean(o)).map((o) => [o.token, o])) }));
    return () => {
      cancelled = true;
    };
  }, [tokens]);
  const offerMap = !tokens ? NO_OFFERS : offers?.tokens === tokens ? offers.map : null;
  useEffect(() => {
    if (!shop || !ids) return;
    api<{ products: PublicProductSummary[] }>(`/api/public/shops/${encodeURIComponent(slug)}/products?ids=${ids}`)
      .then((d) => setFetched({ ids, map: new Map(d.products.map((p) => [p.id, p])) }))
      .catch((err) => setLoadError(errorMessage(err)));
  }, [shop, slug, ids]);
  // Removing a line needs no new fetch; adding one waits for it.
  const products = !ids ? new Map<string, PublicProductSummary>() : fetched && ids.split(",").every((id) => fetched.ids.split(",").includes(id)) ? fetched.map : null;

  if (loadError) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <EmptyState icon={<Store className="size-7" />} title="Couldn’t open the cart" body={loadError} />
      </main>
    );
  }
  if (!shop || !products || !offerMap) {
    return (
      <main className="mx-auto max-w-2xl space-y-3 p-4">
        <Skeleton className="h-10 w-40" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </main>
    );
  }

  const back = storeUrl(shop);
  const vars = designVars(shop.design.theme === "night" ? "market" : shop.design.theme, shop.design.accent, shop.design.font);
  if (placed) return <Placed order={placed} back={back} style={vars} />;

  const lines: Line[] = (cart?.lines ?? []).map((l) => ({
    ...l,
    product: l.productId ? (products.get(l.productId) ?? null) : null,
    bundle: l.bundleId ? (shop.bundles.find((b) => b.id === l.bundleId) ?? null) : null,
    offer: l.offerToken ? (offerMap.get(l.offerToken) ?? null) : null,
  }));

  return (
    <main style={vars} className="mx-auto min-h-dvh max-w-2xl bg-[var(--st-bg)] px-4 pb-32 pt-4 text-[var(--st-text)]">
      <header className="mb-4 flex items-center gap-3">
        <a href={back} className="flex size-10 items-center justify-center rounded-full bg-white shadow-soft" aria-label={`Back to ${shop.name}`}>
          <ArrowLeft className="size-5" />
        </a>
        <div className="min-w-0">
          <p className="truncate text-xs font-bold uppercase tracking-[0.14em] text-[var(--st-muted)]">{shop.name}</p>
          <h1 className="font-display text-[34px] font-semibold leading-none tracking-tight">Your order</h1>
        </div>
      </header>
      {lines.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="size-7" />}
          title="Your cart is empty"
          body="Add things from the store and they'll show up here."
          action={
            <a href={back} className="font-semibold text-[var(--st-accent)]">
              Back to the store
            </a>
          }
        />
      ) : (
        <Checkout shop={shop} lines={lines} onPlaced={setPlaced} />
      )}
      <p className="mt-8 text-center text-sm text-[var(--st-muted)]">
        <AccountLink />
      </p>
    </main>
  );
}

function Checkout({ shop, lines, onPlaced }: { shop: PublicShop; lines: Line[]; onPlaced: (o: PlacedOrder) => void }) {
  const { ordering } = shop;
  const [buyer, setBuyer] = useState(savedBuyer);
  // Signed in: their account email fills the receipt box, unless they typed one before.
  const { user } = useAuth();
  const accountEmail = user?.email ?? "";
  const [emailTouched, setEmailTouched] = useState(false);
  const email = emailTouched || buyer.email ? buyer.email : accountEmail;
  // ... and the phone on their account fills the phone box the same way.
  const accountPhone = user?.contactPhone ?? user?.phone ?? "";
  const [phoneTouched, setPhoneTouched] = useState(false);
  const phone = phoneTouched || buyer.phone ? buyer.phone : accountPhone ? localPhone(accountPhone) : "";
  const [fulfillment, setFulfillment] = useState<"PICKUP" | "DELIVERY">(ordering.pickup ? "PICKUP" : "DELIVERY");
  const [zoneId, setZoneId] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [reserve, setReserve] = useState(false);
  const [payment, setPayment] = useState<CheckoutPayment>("ON_DELIVERY");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What's wrong with each box, shown under it: "name", "phone", "address".
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const toast = useToast();
  // A problem is shown under the button and as a toast, so it's seen wherever the buyer has scrolled.
  const fail = (message: string) => {
    setError(message);
    toast(message, "error");
    // Bring the first box that needs fixing into view (after React has marked it).
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLElement>('[aria-invalid="true"]');
      box?.scrollIntoView({ block: "center", behavior: "smooth" });
      box?.focus({ preventScroll: true });
    });
  };
  const clearField = (key: string) => setFieldErrors((f) => (key in f ? Object.fromEntries(Object.entries(f).filter(([k]) => k !== key)) : f));
  // One per checkout: a double tap or a retry after a dropped connection places one order.
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID());

  const [codeInput, setCodeInput] = useState("");
  const [code, setCode] = useState<Code | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);

  // Bulk prices count every option of a product together (bundles included), as on the server.
  const qtyByProduct = new Map<string, number>();
  const count = (id: string, n: number) => qtyByProduct.set(id, (qtyByProduct.get(id) ?? 0) + n);
  for (const l of lines) {
    if (l.productId) count(l.productId, l.quantity);
    else l.bundle?.items.forEach((i) => count(i.productId, i.quantity * l.quantity));
  }
  const priced = lines.map((l) => {
    const key = l.bundleId ? `b:${l.bundleId}` : `p:${l.productId}:${l.variantId ?? ""}:${l.offerToken ?? ""}`;
    if (l.bundleId) {
      const b = l.bundle;
      return { ...l, key, gone: !b, stock: Infinity, unit: b ? b.priceKobo : null, image: b?.items[0]?.image ?? null, href: null, fixed: false, detail: b ? b.items.map((i) => `${i.quantity} × ${i.name}`).join(", ") : null, name: b?.name ?? "Bundle no longer available", why: "No longer available" };
    }
    const p = l.product;
    const variant = p && l.variantId ? p.variants.find((v) => v.id === l.variantId) : null;
    const stock = variant ? variant.quantity : (p?.quantity ?? 0);
    const name = p ? (variant ? `${p.name} (${variant.name})` : p.name) : "No longer available";
    if (l.offerToken) {
      const ok = l.offer?.status === "ACCEPTED";
      return { ...l, key, gone: !p || !ok, stock, unit: ok ? l.offer!.amountKobo : null, image: p?.images[0]?.url ?? null, href: `/p/${l.productId}`, fixed: true, detail: ok ? "Your agreed price" : null, name, why: l.offer?.status === "EXPIRED" ? "The agreed price has expired" : "This offer can't be used" };
    }
    const gone = !p || Boolean(l.variantId && !variant) || p.priceMode === "CALL_FOR_PRICE";
    const unit = p && !gone ? percentOff(unitPriceFor({ productPriceKobo: p.priceKobo, variantPriceKobo: variant?.priceKobo ?? null, tiers: p.priceTiers, totalQty: qtyByProduct.get(p.id)! })!, p.sale?.percentBps) : null;
    return { ...l, key, gone, stock, unit, image: p?.images[0]?.url ?? null, href: `/p/${l.productId}`, fixed: false, detail: p?.sale ? `${p.sale.percentBps / 100}% off today` : null, name, why: p?.priceMode === "CALL_FOR_PRICE" ? "Call the shop for the price" : "No longer available" };
  });
  const problems = priced.filter((l) => l.gone || l.stock < l.quantity);
  const zone = ordering.zones.find((z) => z.id === zoneId) ?? null;
  const subtotal = priced.reduce((s, l) => s + (l.unit ?? 0) * l.quantity, 0);
  const codeShort = code && subtotal < code.minSubtotalKobo;
  const codeOff = !code || codeShort ? 0 : code.kind === "PERCENT" ? Math.floor((subtotal * (code.percentBps ?? 0)) / 10_000) : Math.min(code.amountKobo ?? 0, subtotal);
  const fee = fulfillment === "DELIVERY" ? (zone?.feeKobo ?? 0) : 0;
  const total = subtotal - codeOff + fee;
  // Pay small small: the shop's minimum share now, the rest by the due date.
  const layaway = ordering.payOnline ? ordering.layaway : null;
  const firstPart = layaway ? Math.ceil((total * layaway.minBps) / 10_000) : total;
  const payNow = payment === "ONLINE" ? total : payment === "LAYAWAY" ? firstPart : 0;

  const applyCode = async () => {
    if (!codeInput.trim()) return;
    setCodeBusy(true);
    setError(null);
    try {
      const { discount } = await api<{ discount: Code }>(`/api/public/shops/${encodeURIComponent(shop.slug)}/discounts/check`, { method: "POST", body: { code: codeInput.trim() } });
      setCode(discount);
      setCodeInput("");
    } catch (err) {
      fail(errorMessage(err));
    } finally {
      setCodeBusy(false);
    }
  };

  // Shop not taking orders here: the cart becomes a WhatsApp message, nothing is saved.
  const cartMessage = `Hello ${shop.name}, I'd like to order:\n${priced.map((l) => `• ${l.quantity} × ${l.name}`).join("\n")}\nFrom your Afia store.`;

  const submit = async () => {
    setError(null);
    if (problems.length) return fail("Some items in your cart need fixing. Check the ones marked in red.");
    if (fulfillment === "DELIVERY" && ordering.zones.length && !zone) return fail("Choose where we should deliver to.");
    // The same checks the shop's server makes, so the buyer sees them at once, under the right box.
    const found: Record<string, string> = {};
    if (buyer.name.trim().length < 2) found.name = "Enter your name so the shop knows who's ordering.";
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) found.email = "That email doesn't look right. Leave it empty if you don't have one.";
    if (!isNigerianMobile(phone)) found.phone = phone.trim() ? "That phone number doesn't look right. Use a Nigerian number, like 0803 123 4567." : "Enter your phone number so the shop can reach you.";
    if (fulfillment === "DELIVERY" && address.trim().length < 5) found.address = "Enter the address we should deliver to.";
    setFieldErrors(found);
    track("checkout.start", { fulfillment, payment, items: lines.length, problems: Object.keys(found).join(",") || null }, { shopId: shop.id });
    if (Object.keys(found).length) return fail(Object.keys(found).length === 1 ? Object.values(found)[0] : "Please fill in the boxes marked in red.");
    setBusy(true);
    try {
      const { order, payment: paid } = await api<{ order: PlacedOrder; payment: PaymentStart | null }>(`/api/public/shops/${encodeURIComponent(shop.slug)}/orders`, {
        method: "POST",
        body: {
          items: lines.map((l) =>
            l.bundleId ? { bundleId: l.bundleId, quantity: l.quantity } : { productId: l.productId, ...(l.variantId && { variantId: l.variantId }), quantity: l.quantity, ...(l.offerToken && { offerToken: l.offerToken }) }
          ),
          ...(code && !codeShort && { discountCode: code.code }),
          buyer: { name: buyer.name, phone, ...(email.trim() && { email: email.trim() }) },
          fulfillment,
          ...(fulfillment === "DELIVERY" && { address, ...(zone && { zoneId: zone.id }) }),
          ...(note.trim() && { note: note.trim() }),
          reserve: payment === "ON_DELIVERY" && fulfillment === "PICKUP" && reserve,
          payment,
          ...(postCodeFor(shop.id) && { postCode: postCodeFor(shop.id) }),
          clientRef,
        },
      });
      saveBuyer({ ...buyer, phone, email: email.trim() });
      track("checkout.placed", { fulfillment, payment, items: lines.length, payNow: Boolean(paid) }, { shopId: shop.id });
      clearCart(shop.id);
      // Paying now: on to the payment page; the order is confirmed when the money arrives.
      if (paid) return goToPayment(paid);
      onPlaced(order);
    } catch (err) {
      track("checkout.failed", { status: err instanceof ApiError ? err.status : 0, code: err instanceof ApiError ? (err.code ?? null) : "network", message: errorMessage(err).slice(0, 200) }, { shopId: shop.id });
      // A real "no" from the server: the next try is a new order. A dropped connection keeps the same id.
      if (err instanceof ApiError) {
        setClientRef(crypto.randomUUID());
        const f = err.fields ?? {};
        const boxes = { ...(f["buyer.name"] && { name: f["buyer.name"] }), ...(f["buyer.phone"] && { phone: f["buyer.phone"] }), ...(f["buyer.email"] && { email: f["buyer.email"] }), ...(f.address && { address: f.address }) };
        setFieldErrors(boxes);
      }
      fail(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const card = "rounded-[var(--st-radius)] bg-[var(--st-surface)] p-4";
  return (
    <div className="space-y-4">
      <ul className={`${card} divide-y divide-[var(--st-line)] py-1`}>
        {priced.map((l) => (
          <li key={l.key} className="flex items-center gap-3 py-3">
            <ProductThumb src={l.image} name={l.name} className="size-14 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1">
              {l.href ? (
                <Link href={l.href} className="block truncate font-medium">
                  {l.name}
                </Link>
              ) : (
                <p className="truncate font-medium">{l.name}</p>
              )}
              {l.detail && !l.gone && <p className="truncate text-xs font-semibold text-[var(--st-accent)]">{l.detail}</p>}
              {l.gone ? (
                <p className="text-sm font-semibold text-red-600">{l.why}</p>
              ) : l.stock < l.quantity ? (
                <p className="text-sm font-semibold text-red-600">
                  {l.stock === 0 ? "Out of stock" : `Only ${l.stock} left`}
                  {l.stock > 0 && !l.fixed && (
                    <button type="button" onClick={() => setLineQuantity(shop.id, l, l.stock)} className="ml-2 underline underline-offset-2">
                      Change to {l.stock}
                    </button>
                  )}
                </p>
              ) : (
                <p className="text-sm tabular text-[var(--st-muted)]">{money(l.unit!)} each</p>
              )}
              <div className="mt-2 flex items-center gap-2">
                {l.fixed ? (
                  <span className="text-sm font-semibold">Qty {l.quantity}</span>
                ) : (
                  <Stepper size="sm" value={l.quantity} min={1} max={l.bundleId ? 20 : Math.max(1, Math.min(999, l.stock))} onChange={(q) => setLineQuantity(shop.id, l, q)} />
                )}
                <button type="button" onClick={() => setLineQuantity(shop.id, l, 0)} className="rounded-full p-2 text-[var(--st-muted)]" aria-label={`Remove ${l.name}`}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
            {l.unit != null && <p className="shrink-0 font-bold tabular">{money(l.unit * l.quantity)}</p>}
          </li>
        ))}
      </ul>

      {!ordering.acceptsOrders ? (
        <div className={`${card} space-y-3`}>
          <p className="text-sm">This shop takes orders by WhatsApp or phone. Send them your list:</p>
          {shop.whatsapp && (
            <a href={whatsappUrl(shop.whatsapp, cartMessage)} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-semibold text-white">
              <WhatsAppGlyph /> Send list on WhatsApp
            </a>
          )}
          <a href={telUrl(shop.phone)} className="flex h-12 items-center justify-center rounded-2xl font-semibold ring-1 ring-inset ring-[var(--st-line)]">
            Call the shop
          </a>
        </div>
      ) : (
        <>
          <div className={`${card} space-y-4`}>
            {ordering.pickup && (
              <Segmented
                value={fulfillment}
                onChange={setFulfillment}
                options={[
                  { value: "PICKUP", label: "Pick up", icon: <MapPin className="size-4" /> },
                  { value: "DELIVERY", label: "Delivery", icon: <Truck className="size-4" /> },
                ]}
              />
            )}
            {fulfillment === "DELIVERY" ? (
              <>
                {ordering.zones.length > 0 ? (
                  <Field label="Deliver to">
                    <div className="grid gap-2">
                      {ordering.zones.map((z) => (
                        <label key={z.id} className={`flex cursor-pointer items-center gap-3 rounded-2xl p-3 ring-1 ring-inset ${zoneId === z.id ? "ring-2 ring-[var(--st-accent)]" : "ring-[var(--st-line)]"}`}>
                          <input type="radio" name="zone" value={z.id} checked={zoneId === z.id} onChange={() => setZoneId(z.id)} className="accent-[var(--st-accent)]" />
                          <span className="flex-1">{z.name}</span>
                          <span className="font-semibold tabular">{z.feeKobo ? money(z.feeKobo) : "Free"}</span>
                        </label>
                      ))}
                    </div>
                  </Field>
                ) : (
                  <p className="text-sm text-[var(--st-muted)]">The shop will tell you the delivery fee.</p>
                )}
                <Field label="Delivery address" error={fieldErrors.address}>
                  <Textarea rows={2} maxLength={300} value={address} aria-invalid={Boolean(fieldErrors.address)} onChange={(e) => { setAddress(e.target.value); clearField("address"); }} placeholder="House number, street, area, landmark" />
                </Field>
              </>
            ) : (
              payment === "ON_DELIVERY" && <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">Reserve in store</p>
                  <p className="text-sm text-[var(--st-muted)]">Ask the shop to keep it aside until tomorrow evening.</p>
                </div>
                <Toggle checked={reserve} onChange={setReserve} label="Reserve in store" />
              </div>
            )}
          </div>

          <div className={`${card} space-y-3`}>
            <Field htmlFor="buyer-name" label="Your name" error={fieldErrors.name}>
              <Input id="buyer-name" value={buyer.name} maxLength={80} autoComplete="name" aria-invalid={Boolean(fieldErrors.name)} onChange={(e) => { setBuyer({ ...buyer, name: e.target.value }); clearField("name"); }} />
            </Field>
            <Field htmlFor="buyer-phone" label="Your phone number" hint="The shop uses this to reach you about the order." error={fieldErrors.phone}>
              <Input id="buyer-phone" value={phone} inputMode="tel" autoComplete="tel" aria-invalid={Boolean(fieldErrors.phone)} onChange={(e) => { setPhoneTouched(true); setBuyer({ ...buyer, phone: e.target.value }); clearField("phone"); }} placeholder="0803 123 4567" />
            </Field>
            <Field htmlFor="buyer-email" label="Your email" optional hint={payment === "ON_DELIVERY" ? "For your receipt." : "Your payment receipt is sent here."} error={fieldErrors.email}>
              <Input id="buyer-email" value={email} type="email" inputMode="email" autoComplete="email" maxLength={254} aria-invalid={Boolean(fieldErrors.email)} onChange={(e) => { setEmailTouched(true); setBuyer({ ...buyer, email: e.target.value }); clearField("email"); }} placeholder="you@gmail.com" />
            </Field>
            <Field htmlFor="buyer-note" label="Note for the shop" optional>
              <Input id="buyer-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>

          {ordering.payOnline && (
            <div className={`${card} space-y-2`}>
              <p className="font-semibold">How do you want to pay?</p>
              {(
                [
                  { value: "ONLINE", icon: <CreditCard className="size-5" />, title: `Pay now · ${money(total)}`, body: "Card or bank transfer. The shop is told once it's paid." },
                  ...(layaway
                    ? [{ value: "LAYAWAY", icon: <HandCoins className="size-5" />, title: `Pay small small · ${money(firstPart)} now`, body: `Pay at least ${layaway.minBps / 100}% now and the rest within ${layaway.days} days. The shop keeps it for you; you get it when it's fully paid.` }]
                    : []),
                  { value: "ON_DELIVERY", icon: <Wallet className="size-5" />, title: fulfillment === "DELIVERY" ? "Pay on delivery" : "Pay at the shop", body: "Pay the shop directly when you get it." },
                ] as { value: CheckoutPayment; icon: React.ReactNode; title: string; body: string }[]
              ).map((o) => (
                <label key={o.value} className={`flex cursor-pointer items-start gap-3 rounded-2xl p-3 ring-1 ring-inset ${payment === o.value ? "ring-2 ring-[var(--st-accent)]" : "ring-[var(--st-line)]"}`}>
                  <input type="radio" name="payment" value={o.value} checked={payment === o.value} onChange={() => setPayment(o.value)} className="mt-1 accent-[var(--st-accent)]" />
                  <span className="mt-0.5 text-[var(--st-accent)]">{o.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold tabular">{o.title}</span>
                    <span className="block text-sm text-[var(--st-muted)]">{o.body}</span>
                  </span>
                </label>
              ))}
              {payment !== "ON_DELIVERY" && (
                <p className="flex items-center gap-1.5 text-xs text-[var(--st-muted)]">
                  <ShieldCheck className="size-4 shrink-0" /> Paid securely to a verified seller. If something goes wrong, report a problem from your order.
                </p>
              )}
            </div>
          )}

          <dl className={`${card} relative space-y-1 pt-6 text-sm`}>
            {/* Receipt edge: notches cut in the page colour, a torn-paper dashed line between them. */}
            <span aria-hidden className="absolute -left-3 top-2 size-6 rounded-full bg-[var(--st-bg)]" />
            <span aria-hidden className="absolute -right-3 top-2 size-6 rounded-full bg-[var(--st-bg)]" />
            <span aria-hidden className="absolute inset-x-5 top-5 border-t-2 border-dashed border-[var(--st-line)]" />
            <div className="flex justify-between">
              <dt className="text-[var(--st-muted)]">Items</dt>
              <dd className="tabular">{money(subtotal)}</dd>
            </div>
            {code ? (
              <div className="flex items-center justify-between">
                <dt className="flex items-center gap-2">
                  <span className="rounded-full bg-[var(--st-accent)] px-2 py-0.5 text-xs font-bold text-[var(--st-accent-ink)]">{code.code}</span>
                  <button type="button" onClick={() => setCode(null)} className="text-xs font-semibold text-[var(--st-muted)] underline">
                    Remove
                  </button>
                </dt>
                <dd className="tabular">{codeShort ? `Needs ${money(code.minSubtotalKobo)}+` : `− ${money(codeOff)}`}</dd>
              </div>
            ) : (
              <div className="flex gap-2 py-1">
                <Input aria-label="Discount code" value={codeInput} maxLength={20} autoCapitalize="characters" placeholder="Discount code" onChange={(e) => setCodeInput(e.target.value)} />
                <button type="button" onClick={applyCode} disabled={codeBusy || !codeInput.trim()} className="shrink-0 rounded-2xl px-4 text-sm font-semibold ring-1 ring-inset ring-[var(--st-line)] disabled:opacity-50">
                  {codeBusy ? <Loader2 className="size-4 animate-spin" /> : "Apply"}
                </button>
              </div>
            )}
            {fulfillment === "DELIVERY" && (
              <div className="flex justify-between">
                <dt className="text-[var(--st-muted)]">Delivery</dt>
                <dd className="tabular">{zone ? (zone.feeKobo ? money(zone.feeKobo) : "Free") : ordering.zones.length ? "Choose area" : "Agreed with shop"}</dd>
              </div>
            )}
            <div className="!mt-3 flex items-baseline justify-between border-t-2 border-dashed border-[var(--st-line)] pt-3">
              <dt className="font-bold">Total</dt>
              <dd className="font-display text-2xl font-semibold tabular">{money(total)}</dd>
            </div>
            <p className="pt-1 text-xs text-[var(--st-muted)]">
              {payment === "ON_DELIVERY" ? "You pay the shop directly. Nothing is charged now." : `You pay ${money(payNow)} now${payment === "LAYAWAY" ? `, ${money(total - payNow)} later` : ""}.`}
            </p>
          </dl>
          {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
        </>
      )}

      {ordering.acceptsOrders && (
        <div className="pb-safe-3 fixed inset-x-0 bottom-0 z-30 border-t border-[var(--st-line)] bg-[var(--st-bg)]/95 px-3 pt-3 backdrop-blur-lg">
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="mx-auto flex h-13 w-full max-w-2xl items-center justify-center gap-2 rounded-2xl bg-[var(--st-accent)] text-lg font-semibold text-[var(--st-accent-ink)] disabled:opacity-60"
          >
            {busy && <Loader2 className="size-5 animate-spin" />}
            {payment !== "ON_DELIVERY" ? `Pay ${money(payNow)}` : `${fulfillment === "PICKUP" && reserve ? "Reserve" : "Place order"} · ${money(total)}`}
          </button>
        </div>
      )}
    </div>
  );
}

function Placed({ order, back, style }: { order: PlacedOrder; back: string; style: React.CSSProperties }) {
  const docUrl = `${window.location.protocol}//${window.location.host}/i/${order.publicToken}`;
  const how =
    order.fulfillment === "DELIVERY"
      ? `Delivery${order.deliveryZone ? ` to ${order.deliveryZone}` : ""}`
      : order.holdUntil
        ? `Reserved for pickup until ${formatDate(order.holdUntil)}`
        : "Pickup";
  const message = [
    `Hello ${order.shop.name}, I just placed order ${order.number} on Afia:`,
    ...order.items.map((i) => `• ${i.quantity} × ${i.description} — ${money(i.lineTotalKobo)}`),
    order.discountKobo ? `Discount: − ${money(order.discountKobo)}` : null,
    order.deliveryKobo ? `Delivery: ${money(order.deliveryKobo)}` : null,
    `Total: ${money(order.totalKobo)}`,
    how,
    docUrl,
  ]
    .filter(Boolean)
    .join("\n");
  const subtotal = order.items.reduce((sum, i) => sum + i.lineTotalKobo, 0);
  return (
    <main style={style} className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 bg-[var(--st-bg)] px-5 py-8 text-[var(--st-text)]">
      <div className="text-center">
        <CheckCircle2 className="mx-auto size-11 text-[var(--st-accent)]" />
        <h1 className="mt-3 font-display text-[34px] font-semibold leading-none tracking-tight">Order sent</h1>
        <p className="mt-2 text-[var(--st-muted)]">{order.shop.name} has it. You pay the shop directly.</p>
      </div>

      {/* The order as a receipt, so it can be checked against what the shop says. */}
      <section aria-label={`Order ${order.number}`} className="relative rounded-[var(--st-radius)] bg-[var(--st-surface)] px-5 pb-5 pt-4 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--st-muted)]">Order</p>
          <p className="truncate font-mono text-xs font-semibold">{order.number}</p>
        </div>
        <p className="mt-1 font-semibold">{how}</p>
        <div aria-hidden className="relative my-4">
          <span className="absolute -left-8 -top-3 size-6 rounded-full bg-[var(--st-bg)]" />
          <span className="absolute -right-8 -top-3 size-6 rounded-full bg-[var(--st-bg)]" />
          <span className="block border-t-2 border-dashed border-[var(--st-line)]" />
        </div>
        <ul className="space-y-2">
          {order.items.map((i, n) => (
            <li key={n} className="flex justify-between gap-3">
              <span className="min-w-0">
                <span className="tabular text-[var(--st-muted)]">{i.quantity} ×</span> {i.description}
              </span>
              <span className="shrink-0 tabular">{money(i.lineTotalKobo)}</span>
            </li>
          ))}
        </ul>
        {(order.discountKobo > 0 || order.deliveryKobo > 0) && (
          <dl className="mt-3 space-y-1 border-t border-[var(--st-line)] pt-3 text-[var(--st-muted)]">
            <div className="flex justify-between">
              <dt>Items</dt>
              <dd className="tabular">{money(subtotal)}</dd>
            </div>
            {order.discountKobo > 0 && (
              <div className="flex justify-between">
                <dt>Discount</dt>
                <dd className="tabular">− {money(order.discountKobo)}</dd>
              </div>
            )}
            {order.deliveryKobo > 0 && (
              <div className="flex justify-between">
                <dt>Delivery</dt>
                <dd className="tabular">{money(order.deliveryKobo)}</dd>
              </div>
            )}
          </dl>
        )}
        <div className="mt-3 flex items-baseline justify-between border-t-2 border-dashed border-[var(--st-line)] pt-3">
          <span className="font-bold">Total</span>
          <span className="font-display text-2xl font-semibold tabular">{money(order.totalKobo)}</span>
        </div>
      </section>

      {order.shop.whatsapp && (
        <a href={whatsappUrl(order.shop.whatsapp, message)} target="_blank" rel="noopener noreferrer" className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-semibold text-white">
          <WhatsAppGlyph /> Send it on WhatsApp too
        </a>
      )}
      <a href={`/i/${order.publicToken}`} className="flex h-12 w-full items-center justify-center rounded-2xl font-semibold ring-1 ring-inset ring-[var(--st-line)]">
        See your order
      </a>
      <a href={back} className="text-center text-sm font-semibold text-[var(--st-accent)]">
        Back to the store
      </a>
      <p className="text-center text-sm text-[var(--st-muted)]">
        <AccountLink />
      </p>
    </main>
  );
}
