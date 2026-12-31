"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { api, download, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import PageHeader from "@/components/seller/PageHeader";
import NoAccess from "@/components/seller/NoAccess";
import { Button } from "@/components/ui/Button";
import { Badge, Card } from "@/components/ui/Display";
import { ToggleRow } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

interface PreviewRow { line: number; name: string; priceKobo: number | null; quantity: number | null; errors: string[]; notes: string[]; duplicate: boolean }
interface Preview { format: "AFIA" | "META"; total: number; ready: number; duplicates: number; invalid: number; rows: PreviewRow[] }

const MAX_BYTES = 1_000_000;

// Bulk import: choose a CSV, see what will be added and what's wrong, then import.
export default function ImportProductsPage() {
  const router = useRouter();
  const toast = useToast();
  const { shop, shopPath, refresh, can } = useSeller();
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!shop) return null;
  if (!can("product.edit")) return <NoAccess what="adding products" />;

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPreview(null);
    if (/\.(xlsx?|numbers)$/i.test(file.name)) return setError("Save the sheet as CSV first: in Excel or Google Sheets, File → Download or Save as → CSV.");
    if (file.size > MAX_BYTES) return setError("The file is too big. Import up to 1,000 products at a time.");
    const text = await file.text();
    setCsv(text);
    setFileName(file.name);
    setBusy(true);
    try {
      setPreview(await api<Preview>(shopPath("/products/import/preview"), { method: "POST", auth: true, body: { csv: text } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    if (!csv) return;
    setBusy(true);
    try {
      const r = await api<{ created: number }>(shopPath("/products/import"), { method: "POST", auth: true, body: { csv, includeDuplicates } });
      refresh().catch(() => {});
      toast(`${r.created} product${r.created === 1 ? "" : "s"} added. Add photos so buyers can see them.`);
      router.replace("/dashboard/products");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const count = preview ? preview.ready + (includeDuplicates ? preview.duplicates : 0) : 0;
  const problems = preview?.rows.filter((r) => r.errors.length || r.notes.length || r.duplicate) ?? [];

  return (
    <div className="max-w-2xl space-y-4 pb-24 xl:max-w-none">
      <PageHeader title="Import products" subtitle="From a spreadsheet or your WhatsApp catalogue" back="/dashboard/products/new" />
      {/* Big screens: how to get the file on the left, the upload and what's in it on the right. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] xl:items-start">
      <Card className="space-y-3 p-4 text-sm text-stone-600">
        <p><span className="font-semibold text-stone-800">Spreadsheet:</span> use our template (name, price, quantity, cost, category, description, barcode), then save it as CSV.</p>
        <p><span className="font-semibold text-stone-800">WhatsApp or Facebook catalogue:</span> in Meta Commerce Manager, open your catalogue, Items, then Export to CSV. Upload that file here as it is.</p>
        <p>Photos aren&apos;t imported. Add them to each product after.</p>
        <Button variant="secondary" size="sm" icon={<Download className="size-4" />} onClick={() => download(shopPath("/products/import/template"), "afia-products.csv").catch((err) => toast(errorMessage(err), "error"))}>
          Download template
        </Button>
      </Card>

      <div className="min-w-0 space-y-4">
      <label className="flex cursor-pointer items-center gap-3 rounded-3xl border-2 border-dashed border-stone-200 bg-white p-5 hover:border-brand-400">
        <FileSpreadsheet className="size-8 text-brand-700" />
        <span className="flex-1">
          <span className="block font-semibold">{fileName || "Choose a CSV file"}</span>
          <span className="text-sm text-stone-500">Up to 1,000 products</span>
        </span>
        <input type="file" accept=".csv,text/csv" hidden onChange={(e) => choose(e.target.files?.[0])} />
      </label>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}

      {preview && (
        <>
          <Card className="grid grid-cols-3 divide-x divide-stone-100 text-center">
            <div className="p-3"><p className="text-2xl font-bold text-brand-700">{preview.ready}</p><p className="text-xs text-stone-500">ready</p></div>
            <div className="p-3"><p className="text-2xl font-bold">{preview.duplicates}</p><p className="text-xs text-stone-500">already in shop</p></div>
            <div className="p-3"><p className="text-2xl font-bold text-red-700">{preview.invalid}</p><p className="text-xs text-stone-500">with problems</p></div>
          </Card>
          {preview.format === "META" && <p className="text-sm text-stone-500">Read as a WhatsApp/Facebook catalogue file.</p>}
          {preview.duplicates > 0 && <ToggleRow checked={includeDuplicates} onChange={setIncludeDuplicates} label="Also add products with the same name as ones I have" />}
          {problems.length > 0 && (
            <Card className="max-h-96 divide-y divide-dashed divide-stone-200 overflow-y-auto">
              {problems.map((r) => (
                <div key={r.line} className="px-4 py-2.5 text-sm">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-stone-400">Row {r.line}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{r.name || "(no name)"}</span>
                    {r.errors.length ? <Badge tone="red">Skipped</Badge> : r.duplicate ? <Badge tone="amber">Already in shop</Badge> : <Badge tone="green">{r.priceKobo != null ? money(r.priceKobo) : "Call for price"}</Badge>}
                  </div>
                  {[...r.errors, ...r.notes].map((m) => <p key={m} className={r.errors.includes(m) ? "text-red-700" : "text-stone-500"}>{m}</p>)}
                </div>
              ))}
            </Card>
          )}
          <Button className="w-full" icon={<Upload className="size-4" />} loading={busy} disabled={!count} onClick={run}>
            {count ? `Add ${count} product${count === 1 ? "" : "s"}` : "Nothing to add"}
          </Button>
        </>
      )}
      </div>
      </div>
    </div>
  );
}
