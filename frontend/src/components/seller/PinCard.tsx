"use client";

import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSeller } from "@/lib/seller";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

// Shown on home when the shop has a shared phone: set or change your PIN for it (on your own phone).
export default function PinCard() {
  const { onShopPhone } = useAuth();
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const show = Boolean(shop && !onShopPhone && (shop._count?.devices ?? 0) > 0);

  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    api<{ hasPin: boolean }>(shopPath("/my-pin"), { auth: true })
      .then((d) => !cancelled && setHasPin(d.hasPin))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [show, shopPath]);

  if (!show || hasPin === null) return null;

  const close = () => {
    setOpen(false);
    setPin("");
    setAgain("");
  };
  const save = async () => {
    if (pin !== again) return toast("The two PINs don't match", "error");
    setBusy(true);
    try {
      await api(shopPath("/my-pin"), { method: "PUT", auth: true, body: { pin } });
      setHasPin(true);
      close();
      toast("PIN saved. Use it on the shop phone.");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);

  return (
    <Card className="flex items-center gap-3 p-4">
      <span className={`flex size-11 items-center justify-center rounded-2xl ${hasPin ? "bg-stone-100 text-stone-500" : "bg-marigold-100 text-marigold-700"}`}>
        <KeyRound className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">PIN for the shop phone</p>
        <p className="text-xs text-stone-500">{hasPin ? "Set. You can change it any time." : "Set one so you can sell on the shop phone."}</p>
      </div>
      <Button variant={hasPin ? "secondary" : "primary"} onClick={() => setOpen(true)}>
        {hasPin ? "Change" : "Set PIN"}
      </Button>
      <Sheet
        open={open}
        onClose={close}
        title={hasPin ? "Change your PIN" : "Set your PIN"}
        footer={
          <Button className="w-full" size="lg" loading={busy} disabled={pin.length !== 4 || again.length !== 4} onClick={save}>
            Save PIN
          </Button>
        }
      >
        <p className="text-sm text-stone-600">4 digits. Don’t share it: every sale on the shop phone is recorded under your name.</p>
        <Field label="New PIN" htmlFor="pin-1" className="mt-4">
          <Input id="pin-1" type="password" inputMode="numeric" autoComplete="new-password" value={pin} onChange={(e) => setPin(digits(e.target.value))} className="tracking-[0.5em]" />
        </Field>
        <Field label="Type it again" htmlFor="pin-2" className="mt-3">
          <Input id="pin-2" type="password" inputMode="numeric" autoComplete="new-password" value={again} onChange={(e) => setAgain(digits(e.target.value))} className="tracking-[0.5em]" />
        </Field>
      </Sheet>
    </Card>
  );
}
