"use client";

import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { currentFix } from "@/lib/location";
import { useSeller } from "@/lib/seller";
import type { Shift } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { useToast } from "@/components/ui/Toast";

const time = (iso: string) => new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(iso));

// Clock in / out for staff and managers. Location is read once, at the tap.
export default function ShiftCard() {
  const { shop, shopPath, can, role } = useSeller();
  const toast = useToast();
  const [shift, setShift] = useState<Shift | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const show = Boolean(shop && can("shift.clock") && role !== "OWNER");

  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    api<{ shift: Shift | null }>(shopPath("/shifts/me"), { auth: true })
      .then((d) => !cancelled && setShift(d.shift))
      .catch(() => !cancelled && setShift(null));
    return () => {
      cancelled = true;
    };
  }, [show, shopPath]);

  if (!show || shift === undefined) return null;

  const clock = async () => {
    setBusy(true);
    try {
      const fix = await currentFix();
      const d = await api<{ shift: Shift }>(shopPath(shift ? "/shifts/clock-out" : "/shifts/clock-in"), { method: "POST", auth: true, body: fix });
      setShift(shift ? null : d.shift);
      toast(shift ? "Clocked out. See you next time." : "Clocked in");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex items-center gap-3 p-4">
      <span className={`flex size-11 items-center justify-center rounded-2xl ${shift ? "bg-brand-50 text-brand-700" : "bg-stone-100 text-stone-500"}`}>
        <Clock3 className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{shift ? `Clocked in since ${time(shift.clockInAt)}` : "Not clocked in"}</p>
        <p className="text-xs text-stone-500">Your location is checked once when you tap, never tracked.</p>
      </div>
      <Button variant={shift ? "secondary" : "primary"} loading={busy} onClick={clock}>
        {shift ? "Clock out" : "Clock in"}
      </Button>
    </Card>
  );
}
