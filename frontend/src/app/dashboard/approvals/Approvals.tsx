"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Check, ClipboardCheck, ReceiptText, Undo2, Warehouse, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, money } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { useRealtimeEvent } from "@/lib/realtime";
import { useSeller } from "@/lib/seller";
import type { ApprovalRequest, ApprovalStatus, ApprovalType } from "@/lib/types";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { Field, Textarea } from "@/components/ui/Field";
import { Pills } from "@/components/ui/Pills";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

const TYPE: Record<ApprovalType, { icon: LucideIcon; className: string }> = {
  SALE: { icon: ReceiptText, className: "bg-brand-50 text-brand-700" },
  CANCEL_SALE: { icon: Undo2, className: "bg-red-50 text-red-700" },
  STOCK_CHANGE: { icon: Warehouse, className: "bg-sky-50 text-sky-700" },
};

const STATUS: Record<ApprovalStatus, { label: string; tone: "amber" | "green" | "red" | "stone" }> = {
  PENDING: { label: "Waiting", tone: "amber" },
  APPROVED: { label: "Approved", tone: "green" },
  REJECTED: { label: "Turned down", tone: "red" },
  WITHDRAWN: { label: "Withdrawn", tone: "stone" },
};

type Page = { requests: ApprovalRequest[]; nextCursor: string | null; pending: number };

export default function Approvals() {
  const params = useSearchParams();
  const toast = useToast();
  const { user } = useAuth();
  const { shop, can, shopPath } = useSeller();
  const approver = can("approvals.decide");
  const [tab, setTab] = useState<"PENDING" | "ALL">("PENDING");
  const [rows, setRows] = useState<ApprovalRequest[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ApprovalRequest | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    if (params.get("sent") === "1") toast("Sent for approval. You'll see the answer here.");
  }, [params, toast]);

  const fetchPage = useCallback(
    (after: string | null) => {
      const q = new URLSearchParams({ limit: "30" });
      if (tab === "PENDING") q.set("status", "PENDING");
      if (after) q.set("cursor", after);
      return api<Page>(shopPath(`/approvals?${q}`), { auth: true });
    },
    [tab, shopPath]
  );

  const reload = useCallback(() => {
    fetchPage(null)
      .then((d) => {
        setRows(d.requests);
        setCursor(d.nextCursor);
        setPending(d.pending);
      })
      .catch((err) => toast(errorMessage(err), "error"));
  }, [fetchPage, toast]);

  useEffect(() => {
    if (shop) reload();
  }, [shop, reload]);

  // New requests and decisions made elsewhere show up without a refresh.
  useRealtimeEvent((e) => {
    if (e.type === "resumed" || (e.type === "changed" && e.topic === "approvals") || (e.type === "notification" && e.notification.type.startsWith("approval."))) reload();
  });

  const act = async (r: ApprovalRequest, action: "approve" | "reject" | "withdraw", body?: object) => {
    setBusyId(r.id);
    try {
      await api(shopPath(`/approvals/${r.id}/${action}`), { method: "POST", auth: true, body: body ?? {} });
      toast({ approve: "Approved", reject: "Turned down", withdraw: "Withdrawn" }[action]);
      setRejecting(null);
      setRejectNote("");
      reload();
    } catch (err) {
      toast(errorMessage(err), "error");
      // Someone else may have decided it already; show the current state.
      reload();
    } finally {
      setBusyId(null);
    }
  };

  const more = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const d = await fetchPage(cursor);
      setRows((r) => [...(r ?? []), ...d.requests]);
      setCursor(d.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div >
      <PageHeader
        title="Approvals"
        subtitle={approver ? "Requests from your staff. Nothing happens until you approve." : "Things you asked the owner to approve."}
      />
      <Pills
        className="mb-4"
        value={tab}
        onChange={(next) => {
          setRows(null);
          setTab(next);
        }}
        options={[
          { value: "PENDING", label: pending ? `Waiting (${pending})` : "Waiting" },
          { value: "ALL", label: "All" },
        ]}
      />

      {rows === null ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          className="mt-10"
          icon={<ClipboardCheck className="size-7" />}
          title={tab === "PENDING" ? "Nothing waiting" : "No requests yet"}
          body={approver ? "When staff go over a limit or need a sale cancelled, it shows up here." : undefined}
        />
      ) : (
        // One request per row: the details on the left, the decision on the right (laptop and up).
        <ul className="space-y-3">
          {rows.map((r) => {
            const { icon: Icon, className } = TYPE[r.type];
            const mine = r.requestedBy?.id === user?.id;
            return (
              <li key={r.id}>
                <Card className="p-4 md:flex md:items-start md:gap-6 md:p-5">
                  <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-3">
                    <span className={`flex size-10 shrink-0 items-center justify-center rounded-2xl ${className}`}>
                      <Icon className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold">{r.summary}</p>
                        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                      </div>
                      <p className="text-sm text-stone-500">
                        {mine ? "You" : r.requestedByName} · {formatDateTime(r.createdAt)}
                      </p>
                    </div>
                  </div>

                  <ul className="mt-3 space-y-1">
                    {r.reasons.map((reason) => (
                      <li key={reason} className="rounded-xl bg-marigold-50 px-3 py-2 text-sm text-marigold-700">
                        {reason}
                      </li>
                    ))}
                  </ul>
                  {r.note && <p className="mt-2 text-sm italic text-stone-700">“{r.note}”</p>}

                  {r.invoice && (
                    <Link href={`/dashboard/sales/${r.invoice.id}`} className="mt-2 inline-block text-sm font-semibold text-brand-700">
                      {r.invoice.receiptRef ?? r.invoice.invoiceRef} · {money(r.invoice.totalKobo)}
                    </Link>
                  )}
                  {r.product && (
                    <Link href={`/dashboard/products/${r.product.id}`} className="mt-2 inline-block text-sm font-semibold text-brand-700">
                      {r.product.name}
                    </Link>
                  )}

                  {r.status !== "PENDING" && r.decidedBy && r.status !== "WITHDRAWN" && (
                    <p className="mt-2 text-sm text-stone-500">
                      {STATUS[r.status].label} by {r.decidedBy.name || "the owner"}
                      {r.decidedAt && ` · ${formatDateTime(r.decidedAt)}`}
                      {r.decisionNote && <span className="block text-stone-700">“{r.decisionNote}”</span>}
                    </p>
                  )}

                  </div>
                  {r.status === "PENDING" && ((approver && !mine) || mine) && (
                  <div className="md:w-72 md:shrink-0">
                  {r.status === "PENDING" && approver && !mine && (
                    <div className="mt-4 flex gap-2 md:mt-0">
                      <Button variant="secondary" className="flex-1" icon={<X className="size-4" />} onClick={() => setRejecting(r)}>
                        Turn down
                      </Button>
                      <Button className="flex-1" icon={<Check className="size-4" />} loading={busyId === r.id} onClick={() => act(r, "approve")}>
                        Approve
                      </Button>
                    </div>
                  )}
                  {r.status === "PENDING" && mine && (
                    <Button variant="secondary" className="mt-4 w-full md:mt-0" loading={busyId === r.id} onClick={() => act(r, "withdraw")}>
                      Withdraw request
                    </Button>
                  )}
                  </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {cursor && (
        <Button variant="secondary" className="mt-4 w-full" loading={loadingMore} onClick={more}>
          Load more
        </Button>
      )}

      <Sheet
        open={rejecting != null}
        onClose={() => setRejecting(null)}
        title="Turn down this request"
        footer={
          <Button
            className="w-full"
            size="lg"
            variant="danger"
            disabled={rejectNote.trim().length < 3}
            loading={busyId === rejecting?.id}
            onClick={() => rejecting && act(rejecting, "reject", { note: rejectNote.trim() })}
          >
            Turn down
          </Button>
        }
      >
        <p className="mb-3 text-sm text-stone-600">{rejecting?.summary}</p>
        <Field label="Tell them why" htmlFor="reject-note" hint={`${rejecting?.requestedByName ?? "They"} will see this.`}>
          <Textarea id="reject-note" rows={3} maxLength={300} value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} autoFocus />
        </Field>
      </Sheet>
    </div>
  );
}
