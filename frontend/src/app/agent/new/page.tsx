"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { localPhone } from "@/lib/format";
import ShopForm from "@/components/ShopForm";
import OtpInput from "@/components/OtpInput";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { Field, Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

type Step = "owner" | "shop" | "code";

// Sign a trader up on the spot: their details, their shop, then the code sent to their phone.
export default function AgentOnboard() {
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<Step>("owner");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [shop, setShop] = useState<Record<string, unknown> | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/agent/onboard/code", { method: "POST", auth: true, body: { ownerPhone } });
      setStep("code");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ shop: { name: string } }>("/api/agent/onboard", { method: "POST", auth: true, body: { ownerPhone, ownerName: ownerName.trim(), code, shop } });
      toast(`${r.shop.name} is on Afia`);
      router.replace("/agent");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-16">
      <header className="flex items-center gap-3">
        <Link href="/agent" className="flex size-10 items-center justify-center rounded-full bg-white shadow-soft" aria-label="Back">
          <ArrowLeft className="size-5" />
        </Link>
        <h1 className="text-2xl font-bold">Sign up a shop</h1>
      </header>
      {step === "owner" && (
        <Card className="space-y-4 p-4">
          <Field label="Trader's name" htmlFor="o-name">
            <Input id="o-name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Trader's phone number" hint="Their own number. They log in with it, and get the code on it." htmlFor="o-phone">
            <Input id="o-phone" type="tel" inputMode="tel" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="0803 000 0000" />
          </Field>
          <Button className="w-full" disabled={ownerName.trim().length < 2 || ownerPhone.replace(/\D/g, "").length < 10} onClick={() => setStep("shop")}>
            Next: the shop
          </Button>
        </Card>
      )}
      {step === "shop" && (
        <ShopForm
          stepped
          defaultPhone={ownerPhone}
          submitLabel="Next: confirm with the trader"
          onSubmit={async (payload) => {
            setShop(payload as unknown as Record<string, unknown>);
            await sendCode();
          }}
        />
      )}
      {step === "code" && (
        <Card className="space-y-4 p-4">
          <p className="text-sm text-stone-600">
            We sent a code to <span className="font-semibold">{localPhone(ownerPhone) || ownerPhone}</span>. Ask {ownerName.split(" ")[0]} to read it to you. Entering it means they agree to open this shop on Afia.
          </p>
          <OtpInput value={code} onChange={setCode} />
          <Button className="w-full" loading={busy} disabled={code.length < 6} onClick={finish}>Open the shop</Button>
          <button type="button" className="w-full text-sm font-semibold text-stone-500" disabled={busy} onClick={sendCode}>Send the code again</button>
        </Card>
      )}
      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </main>
  );
}
