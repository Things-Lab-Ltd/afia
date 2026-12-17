"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Smartphone, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { relativeDay } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { ShopDevice } from "@/lib/types";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { Field, Input } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

// Owner's list of shared shop phones, and the button that turns the phone in hand into one.
export default function ShopPhones() {
  const router = useRouter();
  const toast = useToast();
  const { logout, loadShopPhone } = useAuth();
  const { shop, shopPath, refresh } = useSeller();
  const [devices, setDevices] = useState<ShopDevice[] | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("Shop phone");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<{ devices: ShopDevice[] }>(shopPath("/devices"), { auth: true })
      .then((d) => setDevices(d.devices))
      .catch(() => setDevices([]));
  }, [shopPath]);

  useEffect(() => {
    if (shop) load();
  }, [shop, load]);

  const setUp = async () => {
    setBusy(true);
    try {
      await api(shopPath("/devices"), { method: "POST", auth: true, body: { name: name.trim() || "Shop phone" } });
      // This phone is now shared: sign the owner out of it and show the PIN screen.
      await logout();
      await loadShopPhone();
      router.replace("/shop-phone");
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(false);
    }
  };

  const remove = async (d: ShopDevice) => {
    if (!window.confirm(`Remove "${d.name}"? Whoever is using it is signed out at once.`)) return;
    try {
      await api(shopPath(`/devices/${d.id}`), { method: "DELETE", auth: true });
      setDevices((list) => list?.filter((x) => x.id !== d.id) ?? null);
      refresh().catch(() => {});
      toast("Shop phone removed");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  return (
    <Card className="mt-6 p-5">
      <h2 className="flex items-center gap-2 font-bold">
        <Smartphone className="size-5 text-brand-700" /> Shop phone
      </h2>
      <p className="mt-1 text-sm text-stone-600">
        One phone at the counter for everyone. Each person taps their name and enters their own 4-digit PIN, so every sale shows who made it.
      </p>
      {devices && devices.length > 0 && (
        <ul className="mt-4 divide-y divide-dashed divide-stone-200 rounded-2xl ring-1 ring-stone-200">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{d.name}</p>
                <p className="text-xs text-stone-500">Last used {relativeDay(d.lastUsedAt)}</p>
              </div>
              <button onClick={() => remove(d)} className="flex size-10 items-center justify-center rounded-full text-red-700 hover:bg-red-50" aria-label={`Remove ${d.name}`}>
                <Trash2 className="size-4.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="secondary" className="mt-4" onClick={() => setOpen(true)}>
        Make this phone the shop phone
      </Button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Make this the shop phone"
        footer={
          <Button className="w-full" size="lg" loading={busy} onClick={setUp}>
            Set up and sign me out here
          </Button>
        }
      >
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-stone-700">
          <li>Do this on the phone that stays in the shop, not your own phone.</li>
          <li>You’ll be signed out on this phone. It will show a PIN screen for {shop?.name ?? "this shop"} only.</li>
          <li>Staff set their PIN on their own phones first (Afia home → “PIN for the shop phone”). You set yours the same way.</li>
          <li>Staff settings and shop settings can’t be changed from the shop phone.</li>
        </ul>
        <Field label="Name for this phone" htmlFor="device-name" className="mt-4">
          <Input id="device-name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </Sheet>
    </Card>
  );
}
