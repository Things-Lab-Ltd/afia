"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Shuffle } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { DailyPost } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import SharePost from "@/components/seller/SharePost";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { Field, Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

export default function PostPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 max-w-2xl" />}>
      <PostView />
    </Suspense>
  );
}

// One day's post: the picture, the caption, share, and its results. Opened from the reminder.
function PostView() {
  const { id } = useParams<{ id: string }>();
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [post, setPost] = useState<DailyPost | null>(null);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState<"caption" | "shuffle" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped when the picture changes, so the browser fetches the new one.
  const [version, setVersion] = useState(0);

  const load = useCallback(
    () =>
      api<{ post: DailyPost }>(shopPath(`/posts/${id}`), { auth: true }).then((d) => {
        setPost(d.post);
        setCaption(d.post.caption);
      }),
    [shopPath, id]
  );
  useEffect(() => {
    if (shop) load().catch((err) => setError(errorMessage(err)));
  }, [shop, load]);

  if (!shop) return null;
  if (!post) return <div className="max-w-2xl">{error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-96" />}</div>;

  const run = async (kind: "caption" | "shuffle", call: () => Promise<{ post: DailyPost }>) => {
    setBusy(kind);
    try {
      const d = await call();
      setPost(d.post);
      setCaption(d.post.caption);
      if (kind === "shuffle") setVersion((v) => v + 1);
      toast(kind === "caption" ? "Caption saved" : "New product picked");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  };
  const shown = { ...post, imageUrl: version ? `${post.imageUrl}?v=${version}` : post.imageUrl };

  return (
    <div className="max-w-2xl space-y-4 pb-24 xl:max-w-none">
      <PageHeader title="Status post" subtitle={formatDate(post.day)} back="/dashboard/post" />
      {/* Big screens: the picture and sharing beside the caption. */}
      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
      <Card className="space-y-4 p-4">
        <div className="flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.imageUrl} alt="Status picture" className="aspect-[9/16] w-56 rounded-2xl bg-stone-100 object-cover ring-1 ring-stone-200" />
        </div>
        <p className="text-center text-sm text-stone-600">
          {post.visits} visit{post.visits === 1 ? "" : "s"} · {post.orders} order{post.orders === 1 ? "" : "s"} from this post
        </p>
        <SharePost post={shown} onShared={() => load().catch(() => {})} />
        <p className="text-xs text-stone-500">On your phone: tap Share, choose WhatsApp, then My status. The caption is copied: paste it on the picture.</p>
      </Card>
      <Card className="space-y-3 p-4">
        <Field label="Caption" htmlFor="caption">
          <Textarea id="caption" rows={4} maxLength={1000} value={caption} onChange={(e) => setCaption(e.target.value)} />
        </Field>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="secondary" icon={<Shuffle className="size-4" />} loading={busy === "shuffle"} onClick={() => run("shuffle", () => api(shopPath(`/posts/${post.id}/product`), { method: "POST", auth: true, body: {} }))}>
            Another product
          </Button>
          <Button loading={busy === "caption"} disabled={!caption.trim() || caption === post.caption} onClick={() => run("caption", () => api(shopPath(`/posts/${post.id}`), { method: "PATCH", auth: true, body: { caption: caption.trim() } }))}>
            Save caption
          </Button>
        </div>
      </Card>
      </div>
    </div>
  );
}
