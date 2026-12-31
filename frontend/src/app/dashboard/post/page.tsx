"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, Flame, ImagePlus, Megaphone } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatPrice } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { DailyPost, PostPlan, Product } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { FollowerLine } from "@/components/seller/Followers";
import SharePost from "@/components/seller/SharePost";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Input, Segmented, Textarea, Toggle } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 960;
};
const todayWat = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);

// Daily Post: a reminder at the seller's chosen time with a status picture and caption ready to share.
export default function DailyPostPage() {
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [plan, setPlan] = useState<PostPlan | null>(null);
  const [templates, setTemplates] = useState<string[]>([]);
  const [posts, setPosts] = useState<DailyPost[] | null>(null);
  const [streak, setStreak] = useState(0);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPosts = useCallback(
    () =>
      api<{ posts: DailyPost[]; streak: number }>(shopPath("/posts"), { auth: true }).then((d) => {
        setPosts(d.posts);
        setStreak(d.streak);
      }),
    [shopPath]
  );
  useEffect(() => {
    if (!shop) return;
    Promise.all([
      api<{ plan: PostPlan; templates: string[] }>(shopPath("/post-plan"), { auth: true }).then((d) => {
        setPlan(d.plan);
        setTemplates(d.templates);
      }),
      loadPosts(),
    ]).catch((err) => setError(errorMessage(err)));
  }, [shop, shopPath, loadPosts]);
  useEffect(() => {
    if (plan?.mode === "FIXED" && !products) api<{ products: Product[] }>(shopPath("/products"), { auth: true }).then((d) => setProducts(d.products.filter((p) => p.isActive))).catch(() => setProducts([]));
  }, [plan?.mode, products, shopPath]);

  const today = useMemo(() => posts?.find((p) => p.day === todayWat()) ?? null, [posts]);
  const totals = useMemo(() => (posts ?? []).reduce((t, p) => ({ visits: t.visits + p.visits, orders: t.orders + p.orders }), { visits: 0, orders: 0 }), [posts]);

  if (!shop) return null;
  if (!plan || !posts) return <div>{error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-60" />}</div>;

  const set = (patch: Partial<PostPlan>) => setPlan({ ...plan, ...patch });
  const save = async () => {
    setSaving(true);
    try {
      const d = await api<{ plan: PostPlan }>(shopPath("/post-plan"), { method: "PUT", auth: true, body: plan });
      setPlan(d.plan);
      toast(d.plan.active ? `Saved. We'll remind you at ${toTime(d.plan.minuteOfDay)}.` : "Saved. Daily Post is off.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };
  const makeNow = async () => {
    setMaking(true);
    try {
      await api(shopPath("/posts/today"), { method: "POST", auth: true });
      await loadPosts();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setMaking(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Daily Post" subtitle="A WhatsApp Status post ready every day, and what it brought you" />
      <FollowerLine href="/dashboard/promotions?tab=flash" />
      {/* Desktop: today's post and the schedule side by side, results under them. */}
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">

      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Today</h2>
          {streak > 0 && <Badge tone="amber" icon={<Flame className="size-3.5" />}>{streak}-day streak</Badge>}
        </div>
        {today ? (
          <div className="flex gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={today.imageUrl} alt="Today's status picture" className="aspect-[9/16] w-28 shrink-0 rounded-xl bg-stone-100 object-cover ring-1 ring-stone-200" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="line-clamp-4 text-sm text-stone-700">{today.caption}</p>
              <p className="text-xs text-stone-500">
                {today.visits} visit{today.visits === 1 ? "" : "s"} · {today.orders} order{today.orders === 1 ? "" : "s"}
                {today.sharedAt && " · shared"}
              </p>
              <Link href={`/dashboard/post/${today.id}`} className="text-sm font-semibold text-brand-700">Change product or caption</Link>
            </div>
          </div>
        ) : (
          <p className="text-sm text-stone-500">No post yet today.{plan.active ? ` It will be ready at ${toTime(plan.minuteOfDay)}.` : ""}</p>
        )}
        {today ? <SharePost post={today} onShared={loadPosts} /> : <Button className="w-full" icon={<ImagePlus className="size-4" />} loading={making} onClick={makeNow}>Make today&apos;s post now</Button>}
      </Card>

      <Card className="space-y-4 p-4">
        <div className="flex items-center gap-2">
          <CalendarClock className="size-5 text-stone-500" />
          <h2 className="flex-1 font-semibold">Schedule</h2>
          <Toggle checked={plan.active} onChange={(active) => set({ active })} label="Remind me every day" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Time" htmlFor="post-time">
            <Input id="post-time" type="time" value={toTime(plan.minuteOfDay)} onChange={(e) => set({ minuteOfDay: fromTime(e.target.value) })} />
          </Field>
          <Field label="What to post">
            <Segmented tight value={plan.mode} onChange={(mode) => set({ mode })} options={[{ value: "ROTATE", label: "Rotate" }, { value: "FIXED", label: "I choose" }]} />
          </Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-semibold text-stone-800">Days</p>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => {
              const on = plan.days.includes(i);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => set({ days: on ? plan.days.filter((x) => x !== i) : [...plan.days, i].sort() })} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold ring-1", on ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-stone-600 ring-stone-200")}>
                  {d}
                </button>
              );
            })}
          </div>
        </div>
        {plan.mode === "ROTATE" ? (
          <p className="text-sm text-stone-500">A different product each day, the ones posted least first. Sold-out products are skipped.</p>
        ) : (
          <div>
            <p className="mb-1.5 text-sm font-semibold text-stone-800">Products, in turn ({plan.productIds.length} chosen)</p>
            {!products ? (
              <Skeleton className="h-24" />
            ) : (
              <div className="max-h-64 divide-y divide-dashed divide-stone-200 overflow-y-auto rounded-2xl ring-1 ring-stone-200">
                {products.map((p) => {
                  const on = plan.productIds.includes(p.id);
                  return (
                    <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2">
                      <input type="checkbox" checked={on} onChange={() => set({ productIds: on ? plan.productIds.filter((x) => x !== p.id) : [...plan.productIds, p.id].slice(0, 30) })} className="size-4 accent-brand-600" />
                      <ProductThumb src={p.images[0]?.url} name={p.name} className="size-9" />
                      <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                      <span className="text-xs text-stone-500">{p.quantity > 0 ? formatPrice(p.priceKobo, p.priceMode) : "Sold out"}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <Field label="Caption" hint="{name}, {price}, {shop} and {link} are filled in for each post" htmlFor="post-caption">
          <Textarea id="post-caption" rows={3} maxLength={500} value={plan.captionTemplate} onChange={(e) => set({ captionTemplate: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {templates.map((t, i) => (
            <button key={t} type="button" onClick={() => set({ captionTemplate: t })} className="rounded-full bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-200">
              Idea {i + 1}
            </button>
          ))}
        </div>
        <Button className="w-full" loading={saving} onClick={save}>Save schedule</Button>
      </Card>

      <section className="space-y-2">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="font-semibold">Past posts</h2>
          {posts.length > 0 && <p className="text-sm text-stone-500">{totals.visits} visits · {totals.orders} orders</p>}
        </div>
        {!posts.length ? (
          <EmptyState icon={<Megaphone className="size-7" />} title="No posts yet" body="Post on your status every day. Each post's link counts the visits and orders it brings." />
        ) : (
          <Card className="divide-y divide-dashed divide-stone-200">
            {posts.map((p) => (
              <Link key={p.id} href={`/dashboard/post/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-stone-50">
                <ProductThumb src={p.product?.image} name={p.product?.name ?? shop.name} className="size-10" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{p.product?.name ?? shop.name}</p>
                  <p className="text-xs text-stone-500">{formatDate(p.day)}{p.sharedAt ? "" : " · not shared"}</p>
                </div>
                <p className="text-right text-xs text-stone-600">
                  {p.visits} visit{p.visits === 1 ? "" : "s"}
                  <br />
                  {p.orders} order{p.orders === 1 ? "" : "s"}
                </p>
              </Link>
            ))}
          </Card>
        )}
      </section>
      </div>
    </div>
  );
}
