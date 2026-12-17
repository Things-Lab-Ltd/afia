"use client";

import { Download, FileSpreadsheet, ImageDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

export type CsvRow = Record<string, string | number | null>;

// Turns rows into a CSV file and downloads it. Money columns are written in naira with kobo
// (e.g. 1250.50) so a spreadsheet can add them up.
export function downloadCsv(filename: string, rows: CsvRow[]) {
  if (!rows.length) return;
  const head = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const csv = [head.map(cell).join(","), ...rows.map((r) => head.map((h) => cell(r[h])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Saves a piece of the page as a PNG, at twice the screen's sharpness, on a white background.
export async function downloadPng(node: HTMLElement, filename: string) {
  const { toPng } = await import("html-to-image");
  const url = await toPng(node, {
    pixelRatio: 2,
    backgroundColor: "#ffffff",
    // Leave the download buttons out of the picture.
    filter: (el) => !(el instanceof HTMLElement && el.dataset.noExport !== undefined),
  });
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".png") ? filename : `${filename}.png`;
  a.click();
}

// A white card holding one chart, with a title, a short line under it, optional controls on the
// right, and a download menu (picture or spreadsheet).
export function ChartCard({
  title,
  subtitle,
  filename,
  csv,
  controls,
  className,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  filename: string;
  csv?: () => CsvRow[];
  controls?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const savePicture = async () => {
    setOpen(false);
    if (!ref.current) return;
    try {
      await downloadPng(ref.current, filename);
    } catch {
      toast("Couldn't save the picture. Try again.", "error");
    }
  };

  return (
    <section ref={ref} className={cn("min-w-0 rounded-3xl bg-white p-5 shadow-soft ring-1 ring-stone-900/5", className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 text-sm text-stone-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-2" data-no-export>
          {controls}
          <div ref={menu} className="relative">
            <button
              type="button"
              aria-label={`Download ${title}`}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="grid size-9 place-items-center rounded-xl text-stone-500 ring-1 ring-stone-900/10 transition hover:bg-stone-50 hover:text-ink"
            >
              <Download className="size-4" />
            </button>
            {open && (
              <div role="menu" className="absolute right-0 top-11 z-20 w-48 animate-pop overflow-hidden rounded-2xl bg-white p-1 shadow-lift ring-1 ring-stone-900/10">
                <button type="button" role="menuitem" onClick={savePicture} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-stone-50">
                  <ImageDown className="size-4 text-stone-500" /> Save as picture
                </button>
                {csv && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      downloadCsv(filename, csv());
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-stone-50"
                  >
                    <FileSpreadsheet className="size-4 text-stone-500" /> Download spreadsheet
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      {children}
    </section>
  );
}
