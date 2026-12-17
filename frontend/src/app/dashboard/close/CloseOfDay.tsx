"use client";

import FitAmount from "@/components/ui/FitAmount";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Vault } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, koboToNaira, money, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { DayClose, DayExpected } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, Skeleton } from "@/components/ui/Display";
import { Field, MoneyInput, Select, Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Day = { date: string; close: DayClose | null; expected: DayExpected | null; canRecount: boolean };

// Today and the 7 days before it, in Enugu time.
const recentDays = () => {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" });
  const label = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
  return Array.from({ length: 8 }, (_, i) => {
    const d = new Date(Date.now() - i * 86_400_000);
    return { value: fmt.format(d), label: i === 0 ? "Today" : i === 1 ? "Yesterday" : label.format(d) };
  });
};

const diffText = (kobo: number) => (kobo === 0 ? "Balanced" : kobo < 0 ? `${money(-kobo)} short` : `${money(kobo)} over`);
const diffTone = (kobo: number) => (kobo === 0 ? "text-brand-700" : kobo < 0 ? "text-red-700" : "text-marigold-700");

export default function CloseOfDay() {
  const params = useSearchParams();
  const toast = useToast();
  const { shop, can, shopPath } = useSeller();
  const days = recentDays();
  const [date, setDate] = useState(params.get("date") ?? days[0].value);
  const [day, setDay] = useState<Day | null>(null);
  const [opening, setOpening] = useState("");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<Day>(shopPath(`/day-close?date=${date}`), { auth: true })
      .then((d) => {
        setDay(d);
        setOpening(koboToNaira(d.close?.openingCashKobo ?? null));
        setCounted("");
        setNote("");
      })
      .catch((err) => toast(errorMessage(err), "error"));
  }, [date, shopPath, toast, setDay, setOpening, setCounted, setNote]);

  useEffect(() => {
    if (shop && can("day.close")) load();
  }, [shop, can, load]);

  if (!shop) return null;
  if (!can("day.close")) return <NoAccess what="close of day" />;

  const owner = day?.canRecount ?? false;
  const e = day?.expected;
  const openingKobo = opening.trim() ? nairaToKobo(opening) : 0;
  const countedKobo = counted.trim() ? nairaToKobo(counted) : null;
  const expectedCash = e ? openingKobo + e.cashSalesKobo - e.cashRefundsKobo - (e.cashExpensesKobo ?? 0) - (e.cashSuppliersKobo ?? 0) : null;
  const liveDiff = expectedCash != null && countedKobo != null ? countedKobo - expectedCash : null;
  const locked = day?.close && !owner;

  const submit = async () => {
    if (countedKobo == null) return;
    setBusy(true);
    try {
      await api(shopPath("/day-close"), {
        method: "POST",
        auth: true,
        body: { date, openingCashKobo: openingKobo, countedCashKobo: countedKobo, note: note.trim() || undefined },
      });
      toast(owner ? "Saved" : "Count sent to the owner");
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Close of day" subtitle={owner ? "Count the cash and check it against today's sales." : "Count the cash in the drawer."} />

      <Select value={date} onChange={(ev) => { setDay(null); setDate(ev.target.value); }} className="mb-4 w-full sm:w-60" aria-label="Day">
        {days.map((d) => (
          <option key={d.value} value={d.value}>
            {d.label}
          </option>
        ))}
      </Select>

      {!day ? (
        <Skeleton className="h-72" />
      ) : (
        // Desktop: what came in on the left, the count on the right.
        <div className="grid gap-5 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
          <div className="space-y-4">
          {e && (
            <Card className="p-5">
              <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-stone-500">What came in · {e.salesCount} sale{e.salesCount === 1 ? "" : "s"}</h2>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  ["Cash", e.cashSalesKobo],
                  ["Transfer", e.transferKobo],
                  ["POS", e.posKobo],
                  ["Other", e.otherKobo],
                ].map(([label, kobo]) => (
                  <div key={label as string} className="min-w-0 rounded-2xl bg-stone-50 p-3">
                    <dt className="text-stone-500">{label}</dt>
                    <dd className="mt-0.5"><FitAmount max="1.5rem" className="font-semibold tracking-tight">{money(kobo as number)}</FitAmount></dd>
                  </div>
                ))}
              </dl>
              {e.cashRefundsKobo > 0 && (
                <p className="mt-3 text-sm text-stone-600">Cash refunded for cancelled sales: {money(e.cashRefundsKobo)}</p>
              )}
              {e.cashExpensesKobo > 0 && (
                <Link href="/dashboard/expenses" className="mt-2 block text-sm text-stone-600 underline-offset-2 hover:underline">
                  Cash spent from the drawer: {money(e.cashExpensesKobo)}
                </Link>
              )}
              {e.cashSuppliersKobo > 0 && (
                <Link href="/dashboard/suppliers" className="mt-2 block text-sm text-stone-600 underline-offset-2 hover:underline">
                  Cash paid to suppliers: {money(e.cashSuppliersKobo)}
                </Link>
              )}
              {e.unconfirmedTransfers > 0 && (
                <Link href="/dashboard/sales?status=UNCONFIRMED" className="mt-3 block rounded-2xl bg-marigold-50 p-3 text-sm font-semibold text-marigold-700">
                  {e.unconfirmedTransfers} transfer{e.unconfirmedTransfers === 1 ? "" : "s"} not confirmed yet. Check your bank app →
                </Link>
              )}
            </Card>
          )}

          {day.close && (
            <Card className="flex items-start gap-3 p-4">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-brand-700" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">
                  Counted {money(day.close.countedCashKobo)} by {day.close.closedByName}
                </p>
                <p className="text-stone-500">{formatDateTime(day.close.updatedAt)}</p>
                {day.close.differenceKobo != null && (
                  <p className={cn("mt-1 font-bold", diffTone(day.close.differenceKobo))}>
                    {diffText(day.close.differenceKobo)} (expected {money(day.close.expectedCashKobo ?? 0)})
                  </p>
                )}
                {day.close.note && <p className="mt-1 italic text-stone-600">“{day.close.note}”</p>}
              </div>
            </Card>
          )}

          </div>
          <div className="lg:sticky lg:top-6">
          {locked ? (
            <p className="rounded-2xl bg-stone-50 p-4 text-sm text-stone-600">This day is closed. If the count was wrong, ask the owner to recount.</p>
          ) : (
            <Card className="space-y-4 p-4 sm:p-5">
              <h2 className="flex items-center gap-2 font-bold">
                <Vault className="size-5" /> {day.close ? "Recount" : "Count the cash"}
              </h2>
              <Field label="Cash you started the day with" htmlFor="opening" optional hint="Change left in the drawer this morning.">
                <MoneyInput id="opening" value={opening} onChange={(ev) => setOpening(ev.target.value)} placeholder="0" />
              </Field>
              <Field label="Cash in the drawer now" htmlFor="counted" hint={owner ? undefined : "Count every note. The owner checks it against the sales."}>
                <MoneyInput id="counted" value={counted} onChange={(ev) => setCounted(ev.target.value)} placeholder="0" />
              </Field>
              {liveDiff != null && expectedCash != null && (
                <p className={cn("rounded-2xl bg-stone-50 p-3 text-sm font-semibold", diffTone(liveDiff))}>
                  Expected {money(expectedCash)} · {diffText(liveDiff)}
                </p>
              )}
              <Field label="Note" htmlFor="close-note" optional>
                <Textarea id="close-note" rows={2} maxLength={300} value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="e.g. ₦2,000 taken for fuel" />
              </Field>
              <Button className="w-full" size="lg" loading={busy} disabled={countedKobo == null} onClick={submit}>
                {day.close ? "Save recount" : "Close the day"}
              </Button>
            </Card>
          )}
          </div>
        </div>
      )}
    </div>
  );
}
