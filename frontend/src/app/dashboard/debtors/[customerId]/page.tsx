"use client";

import { useApi } from "@/lib/query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CheckCircle2, ChevronRight, Phone } from "lucide-react";
import { api } from "@/lib/api";
import { owingFor, reminderMessage } from "@/lib/debt";
import { localPhone, money, relativeDay, telUrl, whatsappUrl } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { DebtorInvoice } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, EmptyState, Skeleton } from "@/components/ui/Display";

type Detail = { customer: { id: string; name: string; phone: string | null }; owedKobo: number; invoices: DebtorInvoice[] };

export default function DebtorDetail() {
  const { customerId } = useParams<{ customerId: string }>();
  const { shop, shopPath } = useSeller();
  const q = useApi<Detail>(shop && shopPath(`/debtors/${customerId}`));
  const data = q.data ?? null;
  const load = () => q.refetch();

  if (!shop || !data) return <Skeleton className="h-64 max-w-2xl" />;
  const { customer, owedKobo, invoices } = data;
  const lastReminded = invoices.reduce<string | null>((latest, i) => (i.remindedAt && (!latest || i.remindedAt > latest) ? i.remindedAt : latest), null);
  // One sale: link straight to it. Several: the message gives the total.
  const link = invoices.length === 1 ? `${window.location.origin}/i/${invoices[0].publicToken}` : undefined;
  const message = reminderMessage({ name: customer.name, shopName: shop.name, owedKobo, link });

  const remind = () => {
    if (!customer.phone) return;
    window.open(whatsappUrl(customer.phone, message), "_blank", "noopener");
    api(shopPath(`/debtors/${customer.id}/reminded`), { method: "POST", auth: true })
      .then(load)
      .catch(() => {});
  };

  return (
    <div className="max-w-2xl xl:max-w-none">
      <PageHeader title={customer.name} subtitle={customer.phone ? localPhone(customer.phone) : "No phone number"} back="/dashboard/debtors" />
      {/* Phones: what they owe, then the sales. Big screens: the sales on the left, what they owe beside them. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
      <Card className="p-5 xl:sticky xl:top-6 xl:order-2">
        <p className="text-sm font-semibold text-stone-500">Owes you</p>
        <p className="font-display text-3xl font-semibold tabular text-red-700">{money(owedKobo)}</p>
        {lastReminded && <p className="mt-1 text-sm text-stone-500">Last reminded {relativeDay(lastReminded).toLowerCase()}</p>}
        {customer.phone ? (
          <div className="mt-4 flex gap-2">
            <Button className="flex-1" onClick={remind} disabled={owedKobo <= 0}>
              Remind on WhatsApp
            </Button>
            <ButtonLink href={telUrl(customer.phone)} variant="secondary" icon={<Phone className="size-4" />}>
              Call
            </ButtonLink>
          </div>
        ) : (
          <p className="mt-3 text-sm text-stone-500">Add their phone number on their next sale to send reminders.</p>
        )}
      </Card>
      <div className="min-w-0 xl:order-1">
      {invoices.length === 0 ? (
        <EmptyState className="mt-2 xl:mt-0" icon={<CheckCircle2 className="size-7" />} title="All paid up" body={`${customer.name} doesn't owe anything now.`} />
      ) : (
        <Card className="divide-y divide-dashed divide-stone-200">
          {invoices.map((i) => {
            const left = i.totalKobo - i.paidKobo;
            return (
              <Link key={i.id} href={`/dashboard/sales/${i.id}`} className="flex items-center gap-3 p-4 transition hover:bg-stone-50">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {i.invoiceRef} · {i._count.items} item{i._count.items === 1 ? "" : "s"}
                  </p>
                  <p className="text-sm text-stone-500 tabular">
                    {money(i.totalKobo)} total{i.paidKobo > 0 && ` · ${money(i.paidKobo)} paid`} · {owingFor(i.creditAt).toLowerCase()}
                  </p>
                </div>
                <p className="font-bold tabular">{money(left)}</p>
                <ChevronRight className="size-4 text-stone-400" />
              </Link>
            );
          })}
        </Card>
      )}
      {invoices.length > 0 && <p className="mt-2 px-1 text-sm text-stone-500">Open a sale to record money they’ve paid.</p>}
      </div>
      </div>
    </div>
  );
}
