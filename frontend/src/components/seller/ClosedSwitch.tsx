"use client";

import { useState } from "react";
import { DoorClosed, DoorOpen } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { enuguDate, isTemporarilyClosed, reopenLabel } from "@/lib/hours";
import { useSeller } from "@/lib/seller";
import type { Shop } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const QUICK = [
  { label: "Rest of today", offset: 1 },
  { label: "2 days", offset: 2 },
  { label: "A week", offset: 7 },
];

// "Closed today" switch: one tap marks the shop closed on the map and store page until a chosen day.
export default function ClosedSwitch({ className }: { className?: string }) {
  const { shop, can, refresh, shopPath } = useSeller();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reopenOn, setReopenOn] = useState(enuguDate(1));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  if (!shop || !can("shop.status")) return null;

  const closed = isTemporarilyClosed(shop.closedUntil);

  const save = async (value: string | null) => {
    setSaving(true);
    try {
      await api<{ shop: Shop }>(shopPath("/closed"), { method: "POST", auth: true, body: { reopenOn: value, note: value ? note : null } });
      await refresh();
      setOpen(false);
      toast(value ? "Marked closed. Buyers will see it on the map." : "You're open again");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className={cn("flex items-center gap-3 rounded-3xl p-4", closed ? "bg-marigold-50 ring-1 ring-marigold-300" : "bg-white shadow-soft ring-1 ring-stone-900/5", className)}>
        <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-2xl", closed ? "bg-marigold-100 text-marigold-700" : "bg-stone-100 text-stone-600")}>
          {closed ? <DoorClosed className="size-5" /> : <DoorOpen className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{closed ? "Shop marked closed" : "Not opening today?"}</p>
          <p className="truncate text-sm text-stone-500">
            {closed ? `${reopenLabel(shop.closedUntil!)}${shop.closedNote ? ` · ${shop.closedNote}` : ""}` : "Tell buyers before they make the trip"}
          </p>
        </div>
        {closed ? (
          <Button size="sm" onClick={() => save(null)} loading={saving}>
            Open now
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            Close
          </Button>
        )}
      </div>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Close the shop for a while"
        footer={
          <Button className="w-full" size="lg" loading={saving} onClick={() => save(reopenOn)}>
            Mark closed
          </Button>
        }
      >
        <div className="space-y-5">
          <div>
            <p className="mb-2 text-sm font-semibold text-stone-800">How long?</p>
            <div className="grid grid-cols-3 gap-2">
              {QUICK.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => setReopenOn(enuguDate(q.offset))}
                  className={cn(
                    "rounded-2xl px-3 py-3 text-sm font-semibold ring-1 ring-inset transition",
                    reopenOn === enuguDate(q.offset) ? "bg-brand-50 text-brand-800 ring-brand-300" : "ring-stone-200 hover:bg-stone-50"
                  )}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
          <Field label="Opening again on" htmlFor="reopen">
            <Input id="reopen" type="date" min={enuguDate(1)} max={enuguDate(60)} value={reopenOn} onChange={(e) => setReopenOn(e.target.value)} />
          </Field>
          <Field label="Reason" optional hint="Shown to buyers, e.g. “Travelled for a wedding”" htmlFor="note">
            <Input id="note" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Sheet>
    </>
  );
}
