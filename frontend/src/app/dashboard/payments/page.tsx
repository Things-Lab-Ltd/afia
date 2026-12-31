"use client";

import { cn } from "@/components/ui/cn";
import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, BadgeCheck, Banknote, Building2, Copy, CreditCard, Landmark, ShieldAlert, ShieldCheck } from "lucide-react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDateTime, money } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import { useAuth } from "@/lib/auth";
import type { IncomingTransfer, PaymentSettings, User } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { Field, Input, Segmented, Select, Toggle } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

type Bank = { code: string; name: string };
type Waiting = { id: string; receiptRef: string; totalKobo: number; customerName: string | null; paidAt: string };

// Online payments: who you are (ID check), where money goes (payout account), what buyers can do
// (pay now, pay small small), your shop's own account number, and transfers to match to sales.
export default function PaymentsPage() {
  const { shop, shopPath, can } = useSeller();
  const [settings, setSettings] = useState<PaymentSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const owner = can("shop.edit");
  const load = useCallback(() => {
    api<PaymentSettings>(shopPath("/payments"), { auth: true })
      .then(setSettings)
      .catch((err) => setError(errorMessage(err)));
  }, [shopPath]);
  useEffect(() => {
    if (shop && owner) load();
  }, [shop, owner, load]);

  if (!shop) return null;
  if (!can("sale.confirmTransfer")) return <NoAccess />;
  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="Payments" subtitle="Get paid online, safely" />
      {/* Desktop: setting up online payments on the left, transfers to check on the right. */}
      <div className={cn("grid gap-5 [&>*]:min-w-0", owner && "lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start")}>
      <div className="grid items-start gap-4 [&>*]:min-w-0 min-[106rem]:grid-cols-2">
      {owner &&
        (!settings ? (
          error ? <p className="text-sm text-red-700">{error}</p> : <Skeleton className="h-64" />
        ) : !settings.available ? (
          <EmptyState icon={<CreditCard className="size-7" />} title="Online payments are coming" body="Afia is finishing its payment set-up. You can still take orders paid on delivery." />
        ) : (
          <>
            <Identity settings={settings} onDone={load} />
            <Payout settings={settings} onDone={load} />
            <Options settings={settings} onDone={load} />
            {settings.accountNumbers && <ShopAccount settings={settings} onDone={load} />}
          </>
        ))}
      </div>
      <div className={cn(owner && "lg:sticky lg:top-6")}>
        <Transfers />
      </div>
      </div>
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <span className={`grid size-8 place-items-center rounded-full text-sm font-bold ${done ? "bg-brand-600 text-white" : "bg-stone-200 text-stone-600"}`}>{done ? "✓" : n}</span>
        <h2 className="font-semibold">{title}</h2>
      </div>
      {children}
    </Card>
  );
}

type CompanyType = "COMPANY" | "BUSINESS_NAME" | "INCORPORATED_TRUSTEES";
const COMPANY_TYPES: { value: CompanyType; label: string; example: string }[] = [
  { value: "COMPANY", label: "Company (RC number)", example: "RC123456" },
  { value: "BUSINESS_NAME", label: "Business name (BN number)", example: "BN1234567" },
  { value: "INCORPORATED_TRUSTEES", label: "Incorporated trustees (IT number)", example: "IT12345" },
];

function Identity({ settings, onDone }: { settings: PaymentSettings; onDone: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [kind, setKind] = useState<"BVN" | "NIN" | "CAC">("NIN");
  const [number, setNumber] = useState("");
  const [companyType, setCompanyType] = useState<CompanyType>("COMPANY");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const verified = settings.kycStatus === "VERIFIED";
  const manual = settings.idChecks === "manual";
  // BVN and NIN are matched to the owner's name. People who signed up with a phone number may not have
  // given one yet, so it's asked for here rather than sending them to their profile.
  const { user, setUser } = useAuth();
  const [fullName, setFullName] = useState(user?.name ?? "");
  const words = (n: string) => n.trim().split(/\s+/).filter(Boolean).length;
  const needsName = kind !== "CAC" && words(user?.name ?? "") < 2;
  const check = async () => {
    if (needsName && words(fullName) < 2) return toast("Enter your first and last name, as on your ID", "error");
    setBusy(true);
    try {
      if (needsName) setUser((await api<{ user: User }>("/api/auth/me", { method: "PATCH", auth: true, body: { name: fullName.trim() } })).user);
      const { check } = await api<{ check: { status: string; failureReason: string | null } }>(shopPath("/payments/verify"), { method: "POST", auth: true, body: { kind, number: number.trim(), consent, ...(kind === "CAC" && { companyType }) } });
      toast(
        check.status === "VERIFIED" ? "Verified. Buyers will see the Verified seller badge." : check.status === "PENDING" ? "Request sent. Afia will check and let you know." : check.failureReason ?? "Not verified",
        check.status === "FAILED" ? "error" : "success"
      );
      setNumber("");
      onDone();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Step n={1} title="Verify who you are" done={verified}>
      {verified ? (
        <p className="flex items-center gap-2 text-sm text-brand-800">
          <BadgeCheck className="size-5" /> Verified seller{settings.lastCheck ? ` (${settings.lastCheck.kind} ····${settings.lastCheck.idLast4})` : ""}
        </p>
      ) : settings.kycStatus === "PENDING" ? (
        <p className="flex items-center gap-2 text-sm text-amber-800"><ShieldAlert className="size-5 shrink-0" /> Afia is checking this by hand and may call or message you to confirm. We&apos;ll tell you when it&apos;s done.</p>
      ) : (
        <>
          <p className="text-sm text-stone-600">
            {manual
              ? "Buyers pay you before they see you, so Afia checks the owner first. Send your ID number and our team will verify you by hand, usually within a day. Only its last 4 digits are kept."
              : "Buyers pay you before they see you, so Afia checks the owner first. Your number is checked once and never stored; only its last 4 digits are kept."}
          </p>
          {settings.lastCheck?.status === "FAILED" && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800">Last try: {settings.lastCheck.failureReason}</p>}
          <Segmented value={kind} onChange={setKind} options={[{ value: "NIN", label: "NIN" }, { value: "BVN", label: "BVN" }, { value: "CAC", label: "CAC" }]} />
          {kind === "CAC" && (
            <Field label="Type of registration" htmlFor="cac-type">
              <Select id="cac-type" value={companyType} onChange={(e) => setCompanyType(e.target.value as CompanyType)}>
                {COMPANY_TYPES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {needsName && (
            <Field label="Your full name" hint={`First and last name, as on your ${kind}.`}>
              <Input value={fullName} autoComplete="name" maxLength={80} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Nkechi Okafor" />
            </Field>
          )}
          <Field label={kind === "CAC" ? "Registration number" : `Your ${kind}`} hint={kind === "CAC" ? `As on your CAC certificate, like ${COMPANY_TYPES.find((c) => c.value === companyType)!.example}` : "11 digits. The name on it must match your Afia profile name."}>
            <Input value={number} inputMode={kind === "CAC" ? "text" : "numeric"} maxLength={kind === "CAC" ? 12 : 11} autoComplete="off" onChange={(e) => setNumber(e.target.value)} />
          </Field>
          {/* Consent before any lookup (Nigeria Data Protection Act 2023). Recorded with each check. */}
          <label className="flex items-start gap-2.5 text-sm text-stone-700">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-4.5 shrink-0 accent-brand-600" />
            <span>
              {manual
                ? `I agree that Afia's team may check this ${kind === "CAC" ? "registration" : kind} and contact me to confirm who runs this shop.`
                : `I agree that Afia may check this ${kind === "CAC" ? "registration" : kind} against the official records (${kind === "CAC" ? "CAC" : kind === "BVN" ? "the BVN records" : "NIMC"}) through its verification partner, to confirm who runs this shop.`}
            </span>
          </label>
          <Button loading={busy} disabled={number.trim().length < 6 || !consent} icon={<ShieldCheck className="size-4.5" />} onClick={check}>{manual ? "Request verification" : "Verify"}</Button>
        </>
      )}
    </Step>
  );
}

function Payout({ settings, onDone }: { settings: PaymentSettings; onDone: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  // Saved with the payment provider Afia used before: entered again (filled in) to keep taking payments.
  const redo = Boolean(settings.payout?.needsUpdate);
  const [editing, setEditing] = useState(!settings.payout || redo);
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [bankCode, setBankCode] = useState(settings.payout?.bankCode ?? "");
  const [accountNumber, setAccountNumber] = useState(redo ? (settings.payout?.accountNumber ?? "") : "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (editing && !banks) api<{ banks: Bank[] }>(shopPath("/payments/banks"), { auth: true }).then((d) => setBanks(d.banks)).catch(() => setBanks([]));
  }, [editing, banks, shopPath]);
  const save = async () => {
    setBusy(true);
    try {
      const { payout } = await api<{ payout: PaymentSettings["payout"] }>(shopPath("/payments/payout"), { method: "PUT", auth: true, body: { bankCode, accountNumber } });
      toast(`Payments will go to ${payout!.accountName}`);
      setEditing(false);
      onDone();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Step n={2} title="Where we pay you" done={Boolean(settings.payout) && !redo}>
      {settings.payout && !editing ? (
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Landmark className="size-5 text-stone-500" />
            <div>
              <p className="font-semibold">{settings.payout.accountName}</p>
              <p className="text-sm text-stone-500">{settings.payout.bankName} ····{settings.payout.accountNumber.slice(-4)}</p>
            </div>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Change</Button>
        </div>
      ) : (
        <>
          {redo && (
            <p className="rounded-2xl bg-marigold-50 p-3 text-sm text-marigold-700 ring-1 ring-marigold-300">
              Afia has a new payment partner. Check your bank details below and save them again so buyers can keep paying you online.
            </p>
          )}
          <p className="text-sm text-stone-600">Money buyers pay you online is sent to this account every evening.{settings.feeBps ? ` Afia keeps ${settings.feeBps / 100}% of each online payment.` : ""}</p>
          <Field label="Bank">
            <Select value={bankCode} onChange={(e) => setBankCode(e.target.value)} disabled={!banks}>
              <option value="">{banks ? "Choose your bank" : "Loading banks…"}</option>
              {banks?.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </Select>
          </Field>
          <Field label="Account number" hint="We check the name with your bank before saving.">
            <Input value={accountNumber} inputMode="numeric" maxLength={10} onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <div className="flex gap-2">
            <Button loading={busy} disabled={!bankCode || accountNumber.length !== 10} onClick={save}>Save account</Button>
            {settings.payout && !redo && <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </>
      )}
    </Step>
  );
}

function Options({ settings, onDone }: { settings: PaymentSettings; onDone: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const ready = settings.kycStatus === "VERIFIED" && Boolean(settings.payout) && !settings.payout?.needsUpdate;
  const change = async (body: object) => {
    try {
      await api(shopPath("/payments/options"), { method: "PATCH", auth: true, body });
      onDone();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  return (
    <Step n={3} title="What buyers can do" done={settings.cardPayments}>
      {!ready && <p className="text-sm text-stone-500">Finish steps 1 and 2 first.</p>}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">Pay now online</p>
          <p className="text-sm text-stone-500">Card or bank transfer at checkout. You&apos;re told when the money is in.</p>
        </div>
        <Toggle checked={settings.cardPayments} onChange={(v) => ready && change({ cardPayments: v })} label="Pay now online" />
      </div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold">Pay small small</p>
          <p className="text-sm text-stone-500">Buyers pay part now and the rest later. You keep the item for them until it&apos;s fully paid.</p>
        </div>
        <Toggle checked={settings.layaway} onChange={(v) => settings.cardPayments && change({ layaway: v })} label="Pay small small" />
      </div>
      {settings.layaway && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="First payment at least">
            <Select value={settings.layawayMinBps} onChange={(e) => change({ layawayMinBps: Number(e.target.value) })}>
              {[1000, 2000, 2500, 3000, 4000, 5000].map((b) => <option key={b} value={b}>{b / 100}%</option>)}
            </Select>
          </Field>
          <Field label="Rest paid within">
            <Select value={settings.layawayDays} onChange={(e) => change({ layawayDays: Number(e.target.value) })}>
              {[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}
            </Select>
          </Field>
        </div>
      )}
    </Step>
  );
}

function ShopAccount({ settings, onDone }: { settings: PaymentSettings; onDone: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [bvn, setBvn] = useState("");
  const [bvnError, setBvnError] = useState<string | null>(null);
  const acct = settings.dedicatedAccount;
  const needsBvn = Boolean(settings.accountNeedsBvn) && !acct;
  const create = async () => {
    const digits = bvn.replace(/\D/g, "");
    if (needsBvn && digits.length !== 11) return setBvnError("A BVN is 11 digits");
    setBusy(true);
    try {
      const { account } = await api<{ account: { accountNumber: string | null } }>(shopPath("/payments/account"), {
        method: "POST",
        auth: true,
        body: needsBvn ? { bvn: digits } : {},
      });
      if (acct && !account.accountNumber) toast("Still being checked. We'll tell you when it's ready.");
      setBvn("");
      onDone();
    } catch (err) {
      if (err instanceof ApiError && (err.code === "BVN_REFUSED" || err.code === "BVN_REQUIRED")) setBvnError(err.message);
      else toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };
  const ready = settings.kycStatus === "VERIFIED" && Boolean(settings.payout) && !settings.payout?.needsUpdate;
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <Building2 className="size-5 text-stone-500" />
        <h2 className="font-semibold">Your shop&apos;s account number</h2>
      </div>
      {acct?.accountNumber ? (
        <>
          <div className="flex items-center justify-between rounded-2xl bg-stone-50 p-3">
            <div>
              <p className="text-2xl font-bold tracking-wider tabular">{acct.accountNumber}</p>
              <p className="text-sm text-stone-500">{acct.bankName} · {acct.accountName}</p>
            </div>
            <Button size="sm" variant="ghost" icon={<Copy className="size-4" />} onClick={() => navigator.clipboard?.writeText(acct.accountNumber!).then(() => toast("Copied"))}>Copy</Button>
          </div>
          <p className="text-sm text-stone-600">
            Give this to customers who pay by transfer. When the money lands, the sale it&apos;s for confirms by itself.
            {settings.accountNeedsBvn && " The money is paid out to your bank every evening with your other sales."}
          </p>
        </>
      ) : acct ? (
        <>
          <p className="text-sm text-stone-600">
            {settings.accountNeedsBvn
              ? "Our payment partner is checking the BVN with the bank. This is usually quick, and we'll notify you the moment your number is ready."
              : "Your account number is being created. Check back in a few minutes."}
          </p>
          <Button variant="secondary" loading={busy} onClick={create}>Check again</Button>
        </>
      ) : (
        <>
          <p className="text-sm text-stone-600">
            Get an account number just for this shop. Transfers into it confirm the sale by themselves, so nobody has to check your bank app.
            {settings.accountNeedsBvn && " The money is paid out to your bank every evening with your other sales."}
          </p>
          {!ready && <p className="text-sm text-stone-500">First verify your identity and save the bank account to pay you into (above).</p>}
          {needsBvn && (
            <Field
              label="Shop owner's BVN"
              htmlFor="owner-bvn"
              hint="The bank needs the account holder's BVN to open the number. Afia sends it straight to our payment partner and doesn't keep it."
              error={bvnError}
            >
              <Input
                id="owner-bvn"
                value={bvn}
                onChange={(e) => {
                  setBvn(e.target.value);
                  setBvnError(null);
                }}
                inputMode="numeric"
                autoComplete="off"
                maxLength={14}
                placeholder="11 digits"
                disabled={!ready}
                className="tabular tracking-wider"
              />
            </Field>
          )}
          <Button loading={busy} disabled={!ready} icon={<Banknote className="size-4.5" />} onClick={create}>Get an account number</Button>
        </>
      )}
    </Card>
  );
}

function Transfers() {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [data, setData] = useState<{ transfers: IncomingTransfer[]; waiting: Waiting[] } | null>(null);
  const [pick, setPick] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    api<{ transfers: IncomingTransfer[]; waiting: Waiting[] }>(shopPath("/transfers"), { auth: true }).then(setData).catch(() => {});
  }, [shopPath]);
  useEffect(load, [load]);
  if (!data) return null;
  if (!data.transfers.length)
    return (
      <Card className="space-y-2 p-5">
        <div className="flex items-center gap-3">
          <ArrowDownLeft className="size-5 text-brand-600" />
          <h2 className="font-semibold">Money in, not yet matched</h2>
        </div>
        <p className="text-sm text-stone-600">Nothing to check. When a transfer comes in that Afia can&rsquo;t tie to a sale, it shows here so you can match it.</p>
      </Card>
    );
  const match = async (t: IncomingTransfer) => {
    try {
      await api(shopPath(`/transfers/${t.id}/match`), { method: "POST", auth: true, body: { invoiceId: pick[t.id] } });
      toast("Matched. The sale is confirmed.");
      load();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-3">
        <ArrowDownLeft className="size-5 text-brand-600" />
        <h2 className="font-semibold">Money in, not yet matched</h2>
        <Badge tone="amber">{data.transfers.length}</Badge>
      </div>
      {data.transfers.map((t) => {
        const fits = data.waiting.filter((w) => w.totalKobo === t.amountKobo);
        return (
          <div key={t.id} className="space-y-2 rounded-2xl bg-stone-50 p-3">
            <p className="font-semibold tabular">{money(t.amountKobo)} <span className="font-normal text-stone-500">from {t.senderName ?? "someone"}{t.senderBank ? ` (${t.senderBank})` : ""}</span></p>
            <p className="text-xs text-stone-500">{formatDateTime(t.receivedAt)}{t.narration ? ` · “${t.narration}”` : ""}</p>
            {fits.length ? (
              <div className="flex gap-2">
                <Select value={pick[t.id] ?? ""} onChange={(e) => setPick({ ...pick, [t.id]: e.target.value })}>
                  <option value="">Which sale is it for?</option>
                  {fits.map((w) => <option key={w.id} value={w.id}>{w.receiptRef} · {w.customerName ?? "Walk-in"} · {formatDateTime(w.paidAt)}</option>)}
                </Select>
                <Button size="sm" disabled={!pick[t.id]} onClick={() => match(t)}>Match</Button>
              </div>
            ) : (
              <p className="text-sm text-stone-600">No transfer sale of this amount is waiting. Record the sale as paid by transfer, then match it here.</p>
            )}
          </div>
        );
      })}
    </Card>
  );
}
