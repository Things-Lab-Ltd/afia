"use client";

import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatPrice } from "@/lib/format";
import { useApi } from "@/lib/query";
import { useSeller } from "@/lib/seller";
import type { PostPlan, Product, StoreAccent } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { ProductThumb, Skeleton } from "@/components/ui/Display";
import { Field, Input, Segmented, Textarea, ToggleRow } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";
import ColourPicker from "./ColourPicker";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 960;
};
// 960 -> "4:00 PM"
export const clockTime = (m: number) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")} ${m < 720 ? "AM" : "PM"}`;
export const planDays = (days: number[]) => (days.length === 7 ? "Every day" : days.map((d) => DAYS[d]).join(", "));

// When the planned post is made, which products, its colour and caption. Nothing changes until Save.
export default function ScheduleSheet({ onClose, saved, templates, storeAccent }: { onClose: () => void; saved: PostPlan; templates: string[]; storeAccent: StoreAccent }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [plan, setPlan] = useState(saved);
  const [saving, setSaving] = useState(false);
  const products = useApi<{ products: Product[] }>(plan.mode === "FIXED" && shopPath("/products")).data?.products.filter((p) => p.isActive);
  const set = (patch: Partial<PostPlan>) => setPlan({ ...plan, ...patch });

  const save = async () => {
    setSaving(true);
    try {
      const d = await api<{ plan: PostPlan }>(shopPath("/post-plan"), { method: "PUT", auth: true, body: plan });
      toast(d.plan.active ? `Saved. Your post will be ready at ${clockTime(d.plan.minuteOfDay)}.` : "Saved. The daily reminder is off.");
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
      setSaving(false);
    }
  };

  return (
    <Sheet open onClose={onClose} title="Schedule" className="sm:max-w-xl" footer={<Button className="w-full" loading={saving} onClick={save}>Save schedule</Button>}>
      <div className="space-y-5 pt-1">
        <ToggleRow checked={plan.active} onChange={(active) => set({ active })} label="Make a post for me" hint="At your time, Afia makes a post and reminds you to share it." />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Time" htmlFor="post-time">
            <Input id="post-time" type="time" value={toTime(plan.minuteOfDay)} onChange={(e) => set({ minuteOfDay: fromTime(e.target.value) })} />
          </Field>
          <Field label="What to post">
            <Segmented tight value={plan.mode} onChange={(mode) => set({ mode })} options={[{ value: "ROTATE", label: "All in turn" }, { value: "FIXED", label: "I choose" }]} />
          </Field>
        </div>
        {plan.mode === "ROTATE" ? (
          <p className="-mt-2 text-sm text-stone-600">A different product each time, the ones posted least first. Sold-out products are skipped.</p>
        ) : (
          <div>
            <p className="mb-1.5 text-sm font-semibold text-stone-800">Products, in turn ({plan.productIds.length} chosen)</p>
            {!products ? (
              <Skeleton className="h-24" />
            ) : (
              <div className="max-h-56 divide-y divide-dashed divide-stone-200 overflow-y-auto rounded-2xl ring-1 ring-stone-200">
                {products.map((p) => {
                  const on = plan.productIds.includes(p.id);
                  return (
                    <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2">
                      <input type="checkbox" checked={on} onChange={() => set({ productIds: on ? plan.productIds.filter((x) => x !== p.id) : [...plan.productIds, p.id].slice(0, 30) })} className="size-4 accent-brand-600" />
                      <ProductThumb src={p.images[0]?.url} name={p.name} className="size-9 rounded-lg" />
                      <span className="min-w-0 flex-1 truncate text-sm">{p.name}</span>
                      <span className="text-xs text-stone-600">{p.quantity > 0 ? formatPrice(p.priceKobo, p.priceMode) : "Sold out"}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <div>
          <p className="mb-1.5 text-sm font-semibold text-stone-800">Days</p>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map((d, i) => {
              const on = plan.days.includes(i);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => set({ days: on ? plan.days.filter((x) => x !== i) : [...plan.days, i].sort() })} className={cn("rounded-full px-3 py-1.5 text-sm font-semibold ring-1", on ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-stone-700 ring-stone-200")}>
                  {d}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-semibold text-stone-800">Colour for new posts</p>
          <ColourPicker value={plan.accent ?? storeAccent} onChange={(accent) => set({ accent })} />
          {plan.accent && (
            <button type="button" onClick={() => set({ accent: null })} className="mt-2 text-sm font-semibold text-brand-700">
              Use my store&apos;s colour
            </button>
          )}
        </div>
        <div className="space-y-2">
          <Field label="Caption" hint="{name}, {price}, {shop} and {link} are filled in for each post" htmlFor="post-caption">
            <Textarea id="post-caption" rows={3} maxLength={500} value={plan.captionTemplate} onChange={(e) => set({ captionTemplate: e.target.value })} />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {templates.map((t, i) => (
              <button key={t} type="button" onClick={() => set({ captionTemplate: t })} className="rounded-full bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-200">
                Idea {i + 1}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
