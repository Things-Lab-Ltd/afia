"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { FlaskConical } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { Button } from "@/components/ui/Button";

// Development only: stands in for the payment provider's page. The server refuses it once one is set up.
export default function TestPayView() {
  const { reference } = useParams<{ reference: string }>();
  const router = useRouter();
  const [busy, setBusy] = useState<"pay" | "fail" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const finish = async (success: boolean) => {
    setBusy(success ? "pay" : "fail");
    setError(null);
    try {
      await api(`/api/public/payments/test/${encodeURIComponent(reference)}`, { method: "POST", body: { success } });
      router.replace(`/pay/return?reference=${encodeURIComponent(reference)}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-amber-50 p-6">
      <div className="w-full max-w-sm space-y-4 rounded-[28px] bg-white p-6 text-center shadow-sm ring-2 ring-amber-300">
        <FlaskConical className="mx-auto size-12 text-amber-600" />
        <h1 className="text-xl font-bold">Test payment</h1>
        <p className="text-sm text-stone-600">No payment provider is connected on this server, so no real money moves. Choose what happens.</p>
        {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-800">{error}</p>}
        <Button className="w-full" loading={busy === "pay"} disabled={busy !== null} onClick={() => finish(true)}>
          Pay (test)
        </Button>
        <Button variant="secondary" className="w-full" loading={busy === "fail"} disabled={busy !== null} onClick={() => finish(false)}>
          Fail the payment
        </Button>
      </div>
    </main>
  );
}
