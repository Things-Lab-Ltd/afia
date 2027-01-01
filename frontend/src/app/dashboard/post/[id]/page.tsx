"use client";

import { Suspense, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Copy, Download, Share2, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi, useSetApiData } from "@/lib/query";
import { useSeller } from "@/lib/seller";
import type { DailyPost, StoreAccent } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import ColourPicker from "@/components/posts/ColourPicker";
import PostPicture from "@/components/posts/PostPicture";
import ProductPicker from "@/components/posts/ProductPicker";
import { useSharePost } from "@/components/posts/useSharePost";
import { Button } from "@/components/ui/Button";
import { Card, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

export default function PostPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 max-w-2xl" />}>
      <PostLoader />
    </Suspense>
  );
}

function PostLoader() {
  const { id } = useParams<{ id: string }>();
  const { shop, shopPath } = useSeller();
  const path = shop ? shopPath(`/posts/${id}`) : null;
  const { data, error } = useApi<{ post: DailyPost }>(path);
  if (!shop || !path) return null;
  if (!data) return error ? <p className="text-sm text-red-700">{errorMessage(error)}</p> : <Skeleton className="h-96" />;
  return <PostEditor key={id} path={path} post={data.post} />;
}

// One post: its picture, product, colour and caption. Every change saves by itself.
function PostEditor({ path, post: saved }: { path: string; post: DailyPost }) {
  const router = useRouter();
  const toast = useToast();
  const setData = useSetApiData();
  // Shown at once while it's being saved; the saved post takes over after.
  const [draft, setDraft] = useState<{ accent: StoreAccent; keepAccent: boolean } | null>(null);
  // The caption while it's being typed; null: as saved.
  const [typed, setTyped] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState<"product" | "delete" | null>(null);

  // Saves run one after another, so the last thing tapped is what stays. Sharing waits for them.
  const queue = useRef<Promise<DailyPost>>(Promise.resolve(saved));
  const waiting = useRef(0);
  const send = (call: () => Promise<{ post: DailyPost }>) => {
    waiting.current += 1;
    const before = queue.current;
    const next = before.then(async (last) => {
      try {
        const d = await call();
        setData(path, d);
        return d.post;
      } catch (err) {
        toast(errorMessage(err), "error");
        return last;
      } finally {
        waiting.current -= 1;
        if (!waiting.current) setDraft(null);
      }
    });
    queue.current = next;
    return next;
  };
  const { share, save, copy, busy: sharing } = useSharePost(() => (waiting.current ? queue.current : saved));

  const accent = draft?.accent ?? saved.picture.shop.accent ?? "green";
  const keepAccent = draft?.keepAccent ?? saved.keepAccent ?? false;
  const picture = { ...saved.picture, shop: { ...saved.picture.shop, accent } };
  const caption = typed ?? saved.caption;
  const patch = (body: object) => send(() => api<{ post: DailyPost }>(path, { method: "PATCH", auth: true, body }));

  const colour = (next: StoreAccent) => {
    setDraft({ accent: next, keepAccent });
    patch({ accent: next, ...(keepAccent && { keepAccent: true }) });
  };
  const keep = (on: boolean) => {
    setDraft({ accent, keepAccent: on });
    patch({ accent, keepAccent: on });
  };
  const saveCaption = () => {
    const text = caption.trim();
    if (typed === null || text === saved.caption) return setTyped(null);
    if (!text) {
      setTyped(null);
      return toast("A post needs a caption, so the old one is back.", "error");
    }
    patch({ caption: text }).then((p) => {
      if (p.caption === text) setTyped((now) => (now?.trim() === text ? null : now));
    });
  };
  const changeProduct = async (productId: string | null) => {
    setBusy("product");
    const before = await queue.current;
    const after = await send(() => api<{ post: DailyPost }>(`${path}/product`, { method: "POST", auth: true, body: productId ? { productId } : {} }));
    setBusy(null);
    if (after === before) return;
    setTyped(null);
    setPicking(false);
  };
  const remove = async () => {
    if (!window.confirm("Delete this post? If it's already on your status, delete it there too.")) return;
    setBusy("delete");
    try {
      await api(path, { method: "DELETE", auth: true });
      toast("Post deleted");
      router.replace("/dashboard/post");
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(null);
    }
  };

  const product = saved.picture.product;
  return (
    <div className="max-w-5xl pb-24">
      <PageHeader
        title="Edit post"
        subtitle={`${formatDate(saved.day)}${saved.sharedAt ? ` · shared · ${saved.visits} visit${saved.visits === 1 ? "" : "s"} · ${saved.orders} order${saved.orders === 1 ? "" : "s"}` : ""}`}
        back="/dashboard/post"
        action={<Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} loading={busy === "delete"} onClick={remove}>Delete</Button>}
      />
      <div className="grid gap-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] md:items-start lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:gap-10">
        <PostPicture picture={picture} className="mx-auto w-full max-w-64 rounded-2xl shadow-soft md:sticky md:top-6 md:max-w-none" />
        <div className="space-y-6">
          <div>
            <p className="mb-1.5 text-sm font-semibold text-stone-800">Product</p>
            <Card className="flex items-center gap-3 p-3">
              <ProductThumb src={product?.image} name={product?.name ?? saved.picture.shop.name} className="size-12 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 font-semibold leading-tight">{product?.name ?? "Your shop"}</p>
                {product && <p className="text-sm text-stone-600 tabular first-letter:uppercase">{product.price}</p>}
              </div>
              <Button size="sm" variant="secondary" onClick={() => setPicking(true)}>Change</Button>
            </Card>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold text-stone-800">Colour</p>
            <ColourPicker value={accent} onChange={colour} />
            <label className="mt-3 flex w-fit cursor-pointer items-center gap-2.5 text-sm text-stone-700">
              <input type="checkbox" checked={keepAccent} onChange={(e) => keep(e.target.checked)} className="size-5 accent-brand-700" />
              Use this colour for my next posts too
            </label>
          </div>
          <Field label="Caption" htmlFor="caption">
            <Textarea id="caption" rows={4} maxLength={1000} value={caption} onChange={(e) => setTyped(e.target.value)} onBlur={saveCaption} />
          </Field>
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2 2xl:grid-cols-[2fr_1fr_1fr]">
              <Button className="col-span-2 whitespace-nowrap 2xl:col-span-1" icon={<Share2 className="size-4" />} loading={sharing === "share"} onClick={() => share(caption.trim())}>Share to WhatsApp Status</Button>
              <Button variant="secondary" className="min-w-0 whitespace-nowrap !px-2" icon={<Copy className="size-4" />} onClick={() => copy(caption.trim())}>Copy caption</Button>
              <Button variant="secondary" className="min-w-0 whitespace-nowrap !px-2" icon={<Download className="size-4" />} loading={sharing === "save"} onClick={save}>Save picture</Button>
            </div>
            <p className="text-sm text-stone-600">Tap Share, choose WhatsApp, then My status. The caption is copied: paste it under the picture.</p>
          </div>
        </div>
      </div>
      <ProductPicker open={picking} onClose={() => setPicking(false)} onPick={changeProduct} current={saved.product?.id} busy={busy === "product"} />
    </div>
  );
}
