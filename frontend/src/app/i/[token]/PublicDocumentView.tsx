"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { FileDown, FileX, MapPin } from "lucide-react";
import { downloadDocumentPdf } from "@/lib/documentPdf";
import { useToast } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import type { PublicDocument } from "@/lib/types";
import DocumentView from "@/components/docs/DocumentView";
import OrderExtras from "@/components/trust/OrderExtras";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState, Skeleton } from "@/components/ui/Display";
import AccountLink from "@/components/shopper/AccountLink";

export default function PublicDocumentView() {
  const { token } = useParams<{ token: string }>();
  const [doc, setDoc] = useState<PublicDocument | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api<{ document: PublicDocument }>(`/api/public/documents/${encodeURIComponent(token)}`)
      .then((d) => {
        setDoc(d.document);
        document.title = `${d.document.status === "PAID" ? "Receipt" : "Invoice"} from ${d.document.shop.name}`;
      })
      .catch((err) => (err instanceof ApiError && err.status === 404 ? setMissing(true) : setError(true)));
  }, [token]);

  return (
    <div className="min-h-dvh bg-gradient-to-b from-stone-100 to-canvas px-4 py-6 sm:py-12 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl">
        {missing ? (
          <EmptyState icon={<FileX className="size-7" />} title="Document not found" body="The link may be wrong. Ask the shop to send it again." />
        ) : error ? (
          <EmptyState icon={<FileX className="size-7" />} title="Couldn't load this document" body="Check your connection and refresh." />
        ) : !doc ? (
          <Skeleton className="h-[560px] rounded-[28px]" />
        ) : (
          <>
            <DocumentView doc={doc} />
            <OrderExtras doc={doc} token={token} />
            <div className="no-print mt-5 flex flex-col gap-2 sm:flex-row">
              <Button
                variant="secondary"
                className="sm:flex-1"
                loading={pdfBusy}
                icon={<FileDown className="size-4.5" />}
                onClick={async () => {
                  setPdfBusy(true);
                  try {
                    await downloadDocumentPdf(token);
                  } catch (err) {
                    toast((err as Error).message, "error");
                  } finally {
                    setPdfBusy(false);
                  }
                }}
              >
                Download PDF
              </Button>
              <ButtonLink href={`/s/${doc.shop.slug}`} className="sm:flex-1" icon={<MapPin className="size-4.5" />}>
                Visit {doc.shop.name}
              </ButtonLink>
            </div>
            <p className="no-print mt-8 text-center text-sm text-stone-600">
              <AccountLink />
            </p>
            <p className="no-print mt-3 text-center text-sm text-stone-500">
              Sell in Enugu? <Link href="/" className="font-semibold text-brand-700">Get free invoices and receipts on Afia</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
