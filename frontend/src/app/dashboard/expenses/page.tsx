"use client";

import { useApi } from "@/lib/query";
import { useState } from "react";
import { Plus, Trash2, Wallet } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { EXPENSE_CATEGORIES, EXPENSE_LABEL, watToday } from "@/lib/expenses";
import { money, nairaToKobo, relativeDay } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import type { Expense, ExpenseCategory, PaymentMethod } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import ExportButton from "@/components/seller/ExportButton";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card, EmptyState, Skeleton, LIST, LIST_ROW, COL } from "@/components/ui/Display";
import { Field, Input, MoneyInput } from "@/components/ui/Field";
import { Pills } from "@/components/ui/Pills";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type Page = { expenses: Expense[]; nextCursor: string | null; totalKobo?: number };

export default function ExpensesPage() {
  const { shop, can, shopPath } = useSeller();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const allowed = can("expense.record");
  const manager = can("expense.manage");
  // This month so far.
  const q = useApi<Page>(shop && allowed && shopPath(`/expenses?from=${watToday().slice(0, 8)}01&limit=100`));
  const page = q.data ?? null;
  const load = () => q.refetch();

  if (!shop) return null;
  if (!allowed) return <NoAccess what="expenses" />;

  const remove = async (e: Expense) => {
    if (!window.confirm(`Remove ${money(e.amountKobo)} for ${EXPENSE_LABEL[e.category].toLowerCase()}?`)) return;
    try {
      await api(shopPath(`/expenses/${e.id}`), { method: "DELETE", auth: true });
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  return (
    <div >
      <PageHeader
        title="Expenses"
        subtitle={manager ? "What the shop spent this month." : "What you spent for the shop this month."}
        action={
          <Button icon={<Plus className="size-4.5" />} onClick={() => setOpen(true)}>
            Add
          </Button>
        }
      />
      {!page ? (
        <Skeleton className="h-48" />
      ) : page.expenses.length === 0 ? (
        <EmptyState
          className="mt-10"
          icon={<Wallet className="size-7" />}
          title="No expenses this month"
          body="Record transport, rent, fuel and the rest, so you see your real profit."
          action={<Button onClick={() => setOpen(true)}>Add an expense</Button>}
        />
      ) : (
        <>
          <Card className="mb-4 flex items-end justify-between gap-3 p-5">
            <div>
              <p className="text-sm font-semibold text-stone-500">Spent this month</p>
              <p className="font-display text-3xl font-semibold tabular">{money(page.totalKobo ?? 0)}</p>
            </div>
            {manager && <ExportButton what="expenses" />}
          </Card>
          <div className={LIST}>
            {page.expenses.map((e) => (
              <div key={e.id} className={LIST_ROW}>
                <div className="min-w-0 flex-1 md:flex md:items-center md:gap-6">
                  <p className="font-semibold md:w-52 md:shrink-0">{EXPENSE_LABEL[e.category]}</p>
                  <p className="truncate text-sm text-stone-500 md:hidden">
                    {relativeDay(e.spentAt)} · {e.method.toLowerCase()}
                    {manager && e.createdBy && ` · ${e.createdBy.name || "staff"}`}
                    {e.note && ` · ${e.note}`}
                  </p>
                  <p className="hidden min-w-0 flex-1 truncate text-sm text-stone-600 md:block">{e.note ?? ""}</p>
                </div>
                {manager && <p className={cn(COL, "w-36 truncate")}>{e.createdBy ? e.createdBy.name || "Staff" : ""}</p>}
                <p className={cn(COL, "w-20 capitalize")}>{e.method.toLowerCase()}</p>
                <p className={cn(COL, "w-28 text-right")}>{relativeDay(e.spentAt)}</p>
                <p className="w-28 shrink-0 text-right font-bold tabular">{money(e.amountKobo)}</p>
                {(manager || watToday(new Date(e.createdAt)) === watToday()) && (
                  <button onClick={() => remove(e)} className="flex size-9 items-center justify-center rounded-full text-stone-400 hover:bg-red-50 hover:text-red-700" aria-label="Remove expense">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <AddExpense open={open} onClose={() => setOpen(false)} onSaved={load} backdateDays={manager ? 366 : 3} />
    </div>
  );
}

function AddExpense({ open, onClose, onSaved, backdateDays }: { open: boolean; onClose: () => void; onSaved: () => void; backdateDays: number }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [category, setCategory] = useState<ExpenseCategory>("STOCK_TRANSPORT");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(watToday());
  const [busy, setBusy] = useState(false);
  const amountKobo = amount.trim() ? nairaToKobo(amount) : 0;
  // Read the clock once, not on every render.
  const [minDate] = useState(() => watToday(new Date(Date.now() - backdateDays * 86_400_000)));

  const save = async () => {
    if (!amountKobo || Number.isNaN(amountKobo)) return toast("Enter the amount", "error");
    setBusy(true);
    try {
      await api(shopPath("/expenses"), {
        method: "POST",
        auth: true,
        body: { category, amountKobo, method, note: note.trim() || undefined, date: date === watToday() ? undefined : date },
      });
      toast("Expense recorded");
      setAmount("");
      setNote("");
      onSaved();
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add an expense"
      footer={
        <Button size="lg" className="w-full" loading={busy} onClick={save}>
          Save{amountKobo > 0 && !Number.isNaN(amountKobo) ? ` ${money(amountKobo)}` : ""}
        </Button>
      }
    >
      <p className="mb-2 text-sm font-semibold text-stone-700">What for?</p>
      <div className="flex flex-wrap gap-2">
        {EXPENSE_CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={cn(
              "rounded-full px-3.5 py-2 text-sm font-semibold ring-1 transition",
              category === c ? "bg-brand-700 text-white ring-brand-700" : "bg-white text-stone-700 ring-stone-200 hover:ring-stone-300"
            )}
          >
            {EXPENSE_LABEL[c]}
          </button>
        ))}
      </div>
      <Field label="Amount" htmlFor="exp-amount" className="mt-4">
        <MoneyInput id="exp-amount" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
      </Field>
      <p className="mb-2 mt-4 text-sm font-semibold text-stone-700">Paid with</p>
      <Pills
        value={method}
        onChange={setMethod}
        options={[
          { value: "CASH", label: "Cash from drawer" },
          { value: "TRANSFER", label: "Transfer" },
          { value: "POS", label: "POS" },
        ]}
      />
      <Field label="Note" htmlFor="exp-note" optional className="mt-4">
        <Input id="exp-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Keke from Ogbete" />
      </Field>
      <Field label="Date" htmlFor="exp-date" className="mt-4">
        <Input id="exp-date" type="date" min={minDate} max={watToday()} value={date} onChange={(e) => setDate(e.target.value || watToday())} />
      </Field>
    </Sheet>
  );
}
