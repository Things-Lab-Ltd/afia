"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { download, errorMessage } from "@/lib/api";
import { useSeller } from "@/lib/seller";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

// Downloads a CSV export of this shop. Opens in Excel or Google Sheets.
export default function ExportButton({ what, query = "", label = "Excel" }: { what: "sales" | "products" | "expenses"; query?: string; label?: string }) {
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!shop) return null;
  const run = async () => {
    setBusy(true);
    try {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
      await download(shopPath(`/export/${what}.csv${query}`), `${shop.slug}-${what}-${day}.csv`);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="secondary" size="sm" loading={busy} icon={<Download className="size-4" />} onClick={run}>
      {label}
    </Button>
  );
}
