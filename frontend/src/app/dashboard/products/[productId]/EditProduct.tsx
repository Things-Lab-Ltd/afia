"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ExternalLink, Minus, PackagePlus, Trash2 } from "lucide-react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatPrice, money } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import { uploadProductPhotos } from "@/lib/uploads";
import type { Product, ProductVariant } from "@/lib/types";
import ProductForm from "@/components/ProductForm";
import PageHeader from "@/components/seller/PageHeader";
import { Button, IconButton } from "@/components/ui/Button";
import { Card, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Input, Segmented, Stepper } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import { StockPill } from "../ProductsView";

type StockTarget = { variant: ProductVariant | null };

export default function EditProduct() {
  const { productId } = useParams<{ productId: string }>();
  const router = useRouter();
  const toast = useToast();
  const { shop, shopPath, can } = useSeller();
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stockFor, setStockFor] = useState<StockTarget | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const base = shopPath(`/products/${productId}`);

  useEffect(() => {
    if (!shop) return;
    api<{ product: Product }>(base, { auth: true })
      .then((d) => setProduct(d.product))
      .catch((err) => setError(errorMessage(err)));
  }, [base, shop]);

  if (error && !product) return <p className="rounded-2xl bg-red-50 p-4 text-red-700">{error}</p>;
  if (!product) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-64" />
        <Skeleton className="h-40" />
      </div>
    );
  }

  const variants = product.variants.filter((v) => v.isActive !== false);
  const canAdjust = can("stock.adjust");
  // Staff can't change stock, but can report a difference for the owner to approve.
  const asRequest = !canAdjust;

  const stockSlot = (
    <div className="rounded-2xl bg-stone-50 p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">In stock{variants.length ? " (all variants)" : ""}</p>
          <div className="mt-1 flex items-center gap-2">
            <span className="font-display text-2xl font-semibold tabular">{product.quantity}</span>
            <StockPill quantity={product.quantity} />
          </div>
        </div>
        {!variants.length && (
          <Button type="button" variant="secondary" size="sm" icon={<PackagePlus className="size-4" />} onClick={() => setStockFor({ variant: null })}>
            {asRequest ? "Report a difference" : "Update stock"}
          </Button>
        )}
      </div>
      {variants.length > 0 && (
        <ul className="mt-3 divide-y divide-stone-200/70">
          {variants.map((v) => (
            <li key={v.id} className="flex items-center gap-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{v.name}</span>
              <span className="text-sm font-semibold tabular">{v.quantity}</span>
              <StockPill quantity={v.quantity} />
              <Button type="button" variant="ghost" size="sm" onClick={() => setStockFor({ variant: v })}>
                {asRequest ? "Report" : "Update"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={product.name}
        subtitle={can("product.edit") ? "Edit product" : "Product details"}
        back="/dashboard/products"
        action={
          <div className="flex gap-1">
            <Link href={`/p/${product.id}`} className="flex size-10 items-center justify-center rounded-full text-stone-600 hover:bg-stone-100" aria-label="See it as buyers do">
              <ExternalLink className="size-5" />
            </Link>
            {can("product.edit") && (
              <IconButton label="Delete product" onClick={() => setDeleteOpen(true)} className="text-red-600 hover:bg-red-50">
                <Trash2 className="size-5" />
              </IconButton>
            )}
          </div>
        }
      />

      {can("product.edit") ? (
        <ProductForm
          initial={product}
          submitLabel="Save changes"
          showCost={can("product.cost")}
          onRemovePhoto={async (imageId) => {
            const d = await api<{ product: Product }>(`${base}/images/${imageId}`, { method: "DELETE", auth: true });
            setProduct(d.product);
          }}
          stockSlot={stockSlot}
          onSubmit={async (payload, photos) => {
            await api(base, { method: "PATCH", auth: true, body: payload });
            if (photos.length && shop) {
              try {
                setProduct((await uploadProductPhotos(shop.id, product.id, photos)).product);
              } catch (err) {
                // The details are saved; only the new photos are missing. Saving again retries just the photos.
                throw new ApiError(err instanceof ApiError ? err.status : 0, `Your changes are saved, but the new photos didn't upload. ${errorMessage(err)}`);
              }
            }
            toast("Saved");
            router.push("/dashboard/products");
          }}
        />
      ) : (
        <ReadOnlyProduct product={product} stockSlot={stockSlot} />
      )}

      <StockSheet
        target={stockFor}
        onClose={() => setStockFor(null)}
        productQuantity={product.quantity}
        asRequest={asRequest}
        onSave={async (change, reason, note) => {
          const variantId = stockFor?.variant?.id;
          if (asRequest) {
            await api(shopPath("/approvals"), {
              method: "POST",
              auth: true,
              body: { type: "STOCK_CHANGE", productId: product.id, stock: { change, reason, ...(variantId && { variantId }) }, note },
            });
            setStockFor(null);
            toast("Sent to the owner for approval");
            return;
          }
          const d = await api<{ product: Pick<Product, "quantity" | "variants"> }>(`${base}/stock`, {
            method: "POST",
            auth: true,
            body: { change, reason, note, ...(variantId && { variantId }) },
          });
          setProduct((p) => (p ? { ...p, quantity: d.product.quantity, variants: d.product.variants ?? p.variants } : p));
          setStockFor(null);
          toast(change > 0 ? `Added ${change} to stock` : `Removed ${-change} from stock`);
        }}
      />

      <Sheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete this product?"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setDeleteOpen(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={async () => {
                try {
                  await api(base, { method: "DELETE", auth: true });
                  toast("Product deleted");
                  router.replace("/dashboard/products");
                } catch (err) {
                  toast(errorMessage(err), "error");
                }
              }}
            >
              Delete
            </Button>
          </div>
        }
      >
        <p className="text-stone-600">
          {product.name} will be removed from your store and search. Past invoices and receipts keep their lines. To just stop showing it, turn off &quot;Show to buyers&quot;
          instead.
        </p>
      </Sheet>
    </div>
  );
}

// What sales staff see: price, bulk prices and stock, nothing to edit.
function ReadOnlyProduct({ product, stockSlot }: { product: Product; stockSlot: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <Card className="flex gap-4 p-4">
        <ProductThumb src={product.images[0]?.url} name={product.name} className="size-24 shrink-0 rounded-2xl" />
        <div className="min-w-0">
          <p className="font-display text-2xl font-semibold">{formatPrice(product.priceKobo, product.priceMode)}</p>
          {product.priceTiers?.map((t) => (
            <p key={t.minQty} className="text-sm text-stone-600">
              {t.minQty}+ : {money(t.priceKobo)} each
            </p>
          ))}
          {product.description && <p className="mt-2 text-sm text-stone-600">{product.description}</p>}
        </div>
      </Card>
      <Card className="p-4">{stockSlot}</Card>
    </div>
  );
}

function StockSheet({
  target,
  onClose,
  productQuantity,
  asRequest = false,
  onSave,
}: {
  target: StockTarget | null;
  onClose: () => void;
  productQuantity: number;
  /** Staff: the change goes to the owner as a request instead of happening now. */
  asRequest?: boolean;
  onSave: (change: number, reason: "RESTOCK" | "ADJUSTMENT", note: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState(1);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quantity = target?.variant ? target.variant.quantity : productQuantity;
  const after = mode === "add" ? quantity + amount : quantity - amount;

  return (
    <Sheet
      open={target !== null}
      onClose={onClose}
      title={`${asRequest ? "Report a stock difference" : "Update stock"}${target?.variant ? ` · ${target.variant.name}` : ""}`}
      footer={
        <Button
          size="lg"
          className="w-full"
          loading={busy}
          disabled={amount < 1 || after < 0 || (asRequest && note.trim().length < 3)}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onSave(mode === "add" ? amount : -amount, mode === "add" ? "RESTOCK" : "ADJUSTMENT", note);
              setAmount(1);
              setNote("");
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {asRequest
            ? `Ask to ${mode === "add" ? "add" : "remove"} ${amount}`
            : `${mode === "add" ? `Add ${amount}` : `Remove ${amount}`} · ${Math.max(after, 0)} in stock after`}
        </Button>
      }
    >
      <div className="space-y-5">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "add", label: asRequest ? "More than shown" : "New stock arrived", icon: <PackagePlus className="size-4" /> },
            { value: "remove", label: asRequest ? "Fewer than shown" : "Remove", icon: <Minus className="size-4" /> },
          ]}
        />
        <div className="flex flex-col items-center gap-2 py-2">
          <Stepper value={amount} onChange={setAmount} min={1} max={mode === "remove" ? Math.max(quantity, 1) : 100000} />
          <p className={cn("text-sm", after < 0 ? "text-red-700" : "text-stone-500")}>Now {quantity} in stock</p>
        </div>
        {(mode === "remove" || asRequest) && (
          <Field
            label="Reason"
            htmlFor="note"
            optional={!asRequest}
            hint={asRequest ? "The owner sees this before deciding." : "Damaged, missing, used in the shop…"}
          >
            <Input id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          </Field>
        )}
        {error && <p className="text-sm text-red-700">{error}</p>}
      </div>
    </Sheet>
  );
}
