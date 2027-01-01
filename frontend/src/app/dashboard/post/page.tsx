"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clock, Flame, Plus, Share2, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/query";
import { useSeller } from "@/lib/seller";
import type { DailyPost, PostPlan, StoreAccent } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { FollowerLine } from "@/components/seller/Followers";
import PostPicture from "@/components/posts/PostPicture";
import ProductPicker from "@/components/posts/ProductPicker";
import ScheduleSheet, { clockTime, planDays } from "@/components/posts/ScheduleSheet";
import { useSharePost } from "@/components/posts/useSharePost";
import { Button, ButtonLink, IconButton } from "@/components/ui/Button";
import { Badge, Card, Skeleton } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

const todayWat = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// Daily Post: pictures and captions ready for the seller's WhatsApp Status, as many a day as they
// like (one can be made for them at a set time), and the visits and orders each one brought.
export default function DailyPostPage() {
  const { shop, shopPath } = useSeller();
  const router = useRouter();
  const toast = useToast();
  const history = useApi<{ posts: DailyPost[]; streak: number }>(shop && shopPath("/posts"));
  const schedule = useApi<{ plan: PostPlan; templates: string[]; storeAccent: StoreAccent }>(shop && shopPath("/post-plan"));
  const [picking, setPicking] = useState(false);
  const [making, setMaking] = useState(false);
  const [editPlan, setEditPlan] = useState(false);

  const posts = history.data?.posts;
  const { today, past, visits, orders } = useMemo(() => {
    const day = todayWat();
    const all = posts ?? [];
    return {
      today: all.filter((p) => p.day === day),
      past: all.filter((p) => p.day !== day),
      visits: all.reduce((n, p) => n + p.visits, 0),
      orders: all.reduce((n, p) => n + p.orders, 0),
    };
  }, [posts]);

  if (!shop) return null;
  const failed = history.error ?? schedule.error;
  if (!history.data || !schedule.data) return failed ? <p className="text-sm text-red-700">{errorMessage(failed)}</p> : <Skeleton className="h-96" />;
  const { plan, templates, storeAccent } = schedule.data;

  const add = async (productId: string | null) => {
    setMaking(true);
    try {
      const d = await api<{ post: DailyPost }>(shopPath("/posts"), { method: "POST", auth: true, body: productId ? { productId } : {} });
      router.push(`/dashboard/post/${d.post.id}`);
    } catch (err) {
      toast(errorMessage(err), "error");
      setMaking(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Daily Post" subtitle="WhatsApp Status posts, and what they brought you" />
      <FollowerLine href="/dashboard/promotions?tab=flash" />
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3 px-1">
            <h2 className="text-lg font-semibold">Today</h2>
            {history.data.streak > 0 && <Badge tone="amber" icon={<Flame className="size-3.5" />}>{history.data.streak}-day streak</Badge>}
          </div>
          {today.length > 0 && (
            <Card className="divide-y divide-dashed divide-stone-200 px-4">
              {today.map((p) => <TodayPost key={p.id} post={p} />)}
            </Card>
          )}
          <button type="button" onClick={() => setPicking(true)} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50 px-4 font-semibold text-brand-800 transition hover:border-brand-400 active:scale-[0.99]">
            <Plus className="size-5" /> {today.length ? "Add another post" : "Make a post"}
          </button>
        </section>

        <div className="space-y-5">
          <Card className="flex items-center gap-3 p-4">
            <Clock className="size-5 shrink-0 text-stone-500" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{plan.active ? `${planDays(plan.days)} at ${clockTime(plan.minuteOfDay)}` : "No daily reminder"}</p>
              <p className="text-sm text-stone-600">{plan.active ? "Afia makes a post and reminds you to share it" : "Let Afia make a post for you every day"}</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setEditPlan(true)}>{plan.active ? "Change" : "Set up"}</Button>
          </Card>

          <section className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
              <h2 className="text-lg font-semibold">Earlier posts</h2>
              {history.data.posts.length > 0 && <p className="text-sm text-stone-600 tabular">In all: {count(visits, "visit")} · {count(orders, "order")}</p>}
            </div>
            {!past.length ? (
              <p className="px-1 text-sm text-stone-600">Your posts from other days will be here. Each post&apos;s link counts the visits and orders it brings.</p>
            ) : (
              <Card className="divide-y divide-dashed divide-stone-200">
                {past.map((p) => (
                  <Link key={p.id} href={`/dashboard/post/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
                    <PostPicture picture={p.picture} className="w-11 rounded-lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{p.picture.product?.name ?? shop.name}</p>
                      <p className="text-xs text-stone-600">{formatDate(p.day)}{p.sharedAt ? "" : " · not shared"}</p>
                    </div>
                    <p className="text-right text-xs text-stone-600 tabular">
                      {count(p.visits, "visit")}
                      <br />
                      {count(p.orders, "order")}
                    </p>
                  </Link>
                ))}
              </Card>
            )}
          </section>
        </div>
      </div>
      <ProductPicker open={picking} onClose={() => setPicking(false)} onPick={add} busy={making} />
      {editPlan && <ScheduleSheet onClose={() => setEditPlan(false)} saved={plan} templates={templates} storeAccent={storeAccent} />}
    </div>
  );
}

function TodayPost({ post }: { post: DailyPost }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const { share, busy } = useSharePost(() => post);
  const [removing, setRemoving] = useState(false);
  const name = post.picture.product?.name ?? post.picture.shop.name;
  const href = `/dashboard/post/${post.id}`;

  const remove = async () => {
    if (!window.confirm(`Delete the post for ${name}? If it's already on your status, delete it there too.`)) return;
    setRemoving(true);
    try {
      await api(shopPath(`/posts/${post.id}`), { method: "DELETE", auth: true });
      toast("Post deleted");
    } catch (err) {
      toast(errorMessage(err), "error");
      setRemoving(false);
    }
  };

  return (
    <div className="flex gap-3.5 py-4">
      <Link href={href} className="shrink-0" aria-label={`Edit the post for ${name}`}>
        <PostPicture picture={post.picture} className="w-20 rounded-xl min-[360px]:w-24 sm:w-28" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2">
          {post.sharedAt ? <Badge tone="green" icon={<Check className="size-3.5" />}>Shared</Badge> : <Badge tone="amber">Ready to share</Badge>}
          <IconButton label={`Delete the post for ${name}`} className="-my-2 -mr-2" disabled={removing} onClick={remove}>
            <Trash2 className="size-4" />
          </IconButton>
        </div>
        <p className="mt-1.5 line-clamp-2 font-semibold leading-tight">{name}</p>
        <p className="mt-0.5 text-sm text-stone-600 tabular">{post.sharedAt || post.visits ? `${count(post.visits, "visit")} · ${count(post.orders, "order")}` : post.auto ? "Made for you" : "Made by you"}</p>
        <div className="mt-auto flex items-center gap-1.5 pt-2">
          <Button size="sm" variant={post.sharedAt ? "secondary" : "primary"} icon={<Share2 className="size-4" />} loading={busy === "share"} onClick={() => share(post.caption)}>Share</Button>
          <ButtonLink size="sm" variant="secondary" href={href}>Edit</ButtonLink>
        </div>
      </div>
    </div>
  );
}
