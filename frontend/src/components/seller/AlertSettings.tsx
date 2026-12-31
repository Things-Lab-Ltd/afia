"use client";

import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { koboToNaira, nairaToKobo } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Display";
import { Field, MoneyInput, Segmented, Select, ToggleRow } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { Settings2 } from "lucide-react";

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

const REPORT_LABEL = { OFF: "Off", DAILY: "Every day", WEEKLY: "Mondays" } as const;

// The signed-in person's alert settings for the active shop. Shown as a short summary; "Change"
// opens the choices, so the settings don't push the notifications out of view.
export default function AlertSettings({ className }: { className?: string }) {
  const { shop, shopPath } = useSeller();
  const toast = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [minPrice, setMinPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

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

  const mode = MODES.find((m) => m.value === settings.saleMode) ?? MODES[0];
  const saleSummary =
    settings.saleMode === "OVER_AMOUNT" && settings.saleMinKobo
      ? `Sales of ₦${Number(koboToNaira(settings.saleMinKobo)).toLocaleString("en-NG")} or more`
      : settings.saleMode === "EVENING"
        ? `Once in the evening, at ${hourLabel(settings.eveningHour)}`
        : mode.label;
  const summary = [
    settings.receivesSales && ["Sales", saleSummary],
    settings.receivesReport && ["WhatsApp report", settings.report === "OFF" ? "Off" : `${REPORT_LABEL[settings.report]} at ${hourLabel(settings.reportHour)}`],
    settings.receivesApprovals && ["Staff approvals", settings.approvals ? "On" : "Off"],
  ].filter(Boolean) as [string, string][];

  if (!open) {
    return (
      <Card className={className ? `p-4 ${className}` : "p-4"}>
        <div className="flex items-center gap-3">
          <h2 className="min-w-0 flex-1 truncate font-bold">Alerts for {shop.name}</h2>
          <Button variant="secondary" size="sm" icon={<Settings2 className="size-4" />} onClick={() => setOpen(true)}>
            Change
          </Button>
        </div>
        <dl className="mt-3 space-y-1.5 text-sm">
          {summary.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-stone-500">{k}</dt>
              <dd className="text-right font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
    );
  }

  return (
    <Card className={className ? `p-4 sm:p-5 ${className}` : "p-4 sm:p-5"}>
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1 truncate font-bold">Alerts for {shop.name}</h2>
        <Button size="sm" disabled={busy} onClick={() => setOpen(false)}>
          Done
        </Button>
      </div>
      {settings.receivesSales && (
        <fieldset className="mt-4 space-y-3" disabled={busy}>
          <legend className="sr-only">Sale alerts</legend>
          <Field label="Tell me about sales" htmlFor="sale-mode" hint={mode.hint}>
            <Select id="sale-mode" value={settings.saleMode} onChange={(e) => change({ saleMode: e.target.value as SaleMode })}>
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          {settings.saleMode === "OVER_AMOUNT" && (
            <div className="flex items-end gap-2">
              <Field label="Sales of at least" htmlFor="alert-min" className="flex-1">
                <MoneyInput id="alert-min" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} placeholder="50,000" />
              </Field>
              <Button loading={busy} disabled={!(nairaToKobo(minPrice) > 0)} onClick={() => save(settings)}>
                Save
              </Button>
            </div>
          )}
          {settings.saleMode === "EVENING" && (
            <Field label="Send it at" htmlFor="alert-hour">
              <Select id="alert-hour" value={settings.eveningHour} onChange={(e) => change({ eveningHour: Number(e.target.value) })}>
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <p className="text-xs text-stone-500">You never get alerts for sales you record yourself. Cancelled sales always alert unless this is off.</p>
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
          <ToggleRow checked={settings.approvals} onChange={(v) => change({ approvals: v })} label="Approval requests from staff" hint="When staff ask you to approve a cancel, stock change or big discount" />
        </div>
      )}
    </Card>
  );
}
