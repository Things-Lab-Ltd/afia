"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Copy, MessageCircle } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useSeller } from "@/lib/seller";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Display";
import { Pills } from "@/components/ui/Pills";
import { useToast } from "@/components/ui/Toast";

type Period = "day" | "week";
interface OwnerReport { period: Period; from: string; to: string; text: string }

export default function ReportPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-80 max-w-2xl" />}>
      <ReportView />
    </Suspense>
  );
}

// The owner's day or week in a few lines, to send to their own WhatsApp (and keep there).
function ReportView() {
  const params = useSearchParams();
  const router = useRouter();
  const period: Period = params.get("period") === "week" ? "week" : "day";
  const { shop, shopPath } = useSeller();
  const { user } = useAuth();
  const toast = useToast();
  const [report, setReport] = useState<OwnerReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!shop) return;
    let cancelled = false;
    api<{ report: OwnerReport }>(shopPath(`/owner-report?period=${period}`), { auth: true })
      .then((d) => !cancelled && setReport(d.report))
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [shop, shopPath, period]);

  if (!shop) return null;
  const shown = report?.period === period ? report : null;
  const ownNumber = user?.phone?.replace(/\D/g, "") ?? "";

  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Shop report" subtitle="Send it to your own WhatsApp to keep it" />
      <Pills value={period} onChange={(p) => router.replace(`/dashboard/report?period=${p}`)} options={[{ value: "day", label: "Today" }, { value: "week", label: "Last week" }]} />
      {!shown ? (
        error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-64" />
      ) : (
        // Desktop: the report as a slip of paper, with what to do with it beside it.
        <div className="grid gap-5 lg:grid-cols-[minmax(0,40rem)_minmax(0,20rem)] lg:items-start">
          <section className="rounded-t-[28px] rounded-b-md bg-white p-6 shadow-soft">
            <p className="mb-3 border-b-2 border-dashed border-stone-200 pb-3 text-xs font-bold uppercase tracking-[0.14em] text-stone-500">{shop.name} · {period === "day" ? "Today" : "Last week"}</p>
            <pre className="font-sans text-[15px] leading-relaxed whitespace-pre-wrap text-stone-800">{shown.text.replace(/\*/g, "")}</pre>
          </section>
          <div className="space-y-3 lg:sticky lg:top-6">
          <div className="grid grid-cols-2 gap-2">
            <a
              href={`https://wa.me/${ownNumber}?text=${encodeURIComponent(shown.text)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="col-span-2 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#25D366] px-4 py-3 text-sm font-semibold text-white hover:brightness-95"
            >
              <MessageCircle className="size-4" /> Send to my WhatsApp
            </a>
            <Button
              variant="secondary"
              className="col-span-2"
              icon={<Copy className="size-4" />}
              onClick={() =>
                navigator.clipboard.writeText(shown.text).then(
                  () => toast("Copied"),
                  () => toast("Couldn't copy", "error")
                )
              }
            >
              Copy
            </Button>
          </div>
          <p className="text-xs text-stone-500">Get it every day or every Monday: Alerts settings, “Shop report”.</p>
          </div>
        </div>
      )}
    </div>
  );
}
