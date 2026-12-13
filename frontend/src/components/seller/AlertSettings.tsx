"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { koboToNaira, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { Field, MoneyInput, Segmented, Select, Toggle } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

type SaleMode = "EVERY" | "OVER_AMOUNT" | "HOURLY" | "EVENING" | "OFF";
interface Settings {
  saleMode: SaleMode;
  saleMinKobo: number | null;
  eveningHour: number;
  approvals: boolean;
  report: "OFF" | "DAILY" | "WEEKLY";
  reportHour: number;
  receivesReport: boolean;
  receivesSales: boolean;
  receivesApprovals: boolean;
}

const MODES: { value: SaleMode; label: string; hint: string }[] = [
  { value: "EVERY", label: "Every sale", hint: "Each sale your staff record, as it happens" },
  { value: "OVER_AMOUNT", label: "Big sales only", hint: "Sales at or over an amount you choose" },
  { value: "HOURLY", label: "Every hour", hint: "A short summary of each hour with sales" },
  { value: "EVENING", label: "Once in the evening", hint: "Today's total at a time you pick" },
  { value: "OFF", label: "Off", hint: "No sale alerts. Cancelled sales still show in Activity" },
];

const HOURS = [17, 18, 19, 20, 21, 22, 23];
const hourLabel = (h: number) => (h === 12 ? "12 noon" : h > 12 ? `${h - 12}pm` : `${h}am`);
const REPORT_HOURS = Array.from({ length: 18 }, (_, i) => i + 6);

// The signed-in person's alert settings for the active shop.
export default function AlertSettings() {
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [minPrice, setMinPrice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!shop) return;
    let cancelled = false;
    api<{ settings: Settings }>(shopPath("/notification-settings"), { auth: true })
      .then((d) => {
        if (cancelled) return;
        setSettings(d.settings);
        setMinPrice(koboToNaira(d.settings.saleMinKobo));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [shop, shopPath]);

  if (!shop || !settings || (!settings.receivesSales && !settings.receivesApprovals)) return null;

  const save = async (next: Settings) => {
    setBusy(true);
    try {
      const d = await api<{ settings: Settings }>(shopPath("/notification-settings"), {
        method: "PUT",
        auth: true,
        body: {
          saleMode: next.saleMode,
          saleMinKobo: next.saleMode === "OVER_AMOUNT" ? nairaToKobo(minPrice) || null : null,
          eveningHour: next.eveningHour,
          approvals: next.approvals,
          report: next.report,
          reportHour: next.reportHour,
        },
      });
      setSettings(d.settings);
      toast("Saved");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    // Amounts are saved with their own button, once typed.
    if (next.saleMode !== "OVER_AMOUNT") save(next);
  };

  return (
    <Card className="mb-4 p-4 sm:p-5">
      <h2 className="font-bold">Alerts for {shop.name}</h2>
      {settings.receivesSales && (
        <fieldset className="mt-3" disabled={busy}>
          <legend className="mb-2 text-sm font-semibold">Tell me about sales</legend>
          <div className="space-y-2">
            {MODES.map((m) => (
              <label
                key={m.value}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-2xl p-3 ring-1 transition",
                  settings.saleMode === m.value ? "bg-brand-50 ring-2 ring-brand-500" : "ring-stone-200 hover:ring-stone-300"
                )}
              >
                <input
                  type="radio"
                  name="sale-mode"
                  className="mt-1 accent-brand-700"
                  checked={settings.saleMode === m.value}
                  onChange={() => change({ saleMode: m.value })}
                />
                <span>
                  <span className="block font-semibold">{m.label}</span>
                  <span className="block text-sm text-stone-500">{m.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {settings.saleMode === "OVER_AMOUNT" && (
            <div className="mt-3 flex items-end gap-2">
              <Field label="Sales of at least" htmlFor="alert-min" className="flex-1">
                <MoneyInput id="alert-min" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} placeholder="50,000" />
              </Field>
              <Button loading={busy} disabled={!(nairaToKobo(minPrice) > 0)} onClick={() => save(settings)}>
                Save
              </Button>
            </div>
          )}
          {settings.saleMode === "EVENING" && (
            <Field label="Send it at" htmlFor="alert-hour" className="mt-3">
              <Select id="alert-hour" value={settings.eveningHour} onChange={(e) => change({ eveningHour: Number(e.target.value) })}>
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <p className="mt-2 text-xs text-stone-500">You never get alerts for sales you record yourself. Cancelled sales always alert unless this is off.</p>
        </fieldset>
      )}
      {settings.receivesReport && (
        <fieldset className="mt-4 space-y-3 border-t border-stone-100 pt-4" disabled={busy}>
          <legend className="sr-only">Shop report</legend>
          <p className="text-sm font-semibold">Shop report for WhatsApp</p>
          <Segmented
            value={settings.report}
            onChange={(report) => change({ report })}
            options={[{ value: "OFF", label: "Off" }, { value: "DAILY", label: "Every day" }, { value: "WEEKLY", label: "Mondays" }]}
          />
          {settings.report !== "OFF" && (
            <Field label="Remind me at" htmlFor="report-hour">
              <Select id="report-hour" value={settings.reportHour} onChange={(e) => change({ reportHour: Number(e.target.value) })}>
                {REPORT_HOURS.map((h) => (
                  <option key={h} value={h}>{hourLabel(h)}</option>
                ))}
              </Select>
            </Field>
          )}
          <p className="text-xs text-stone-500">Sales, profit, best sellers, debts and orders in a few lines. One tap sends it to your own WhatsApp.</p>
        </fieldset>
      )}
      {settings.receivesApprovals && (
        <div className="mt-4 border-t border-stone-100 pt-4">
          <Toggle checked={settings.approvals} onChange={(v) => change({ approvals: v })} label="Approval requests from staff" />
        </div>
      )}
    </Card>
  );
}
