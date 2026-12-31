"use client";

import { useApi } from "@/lib/query";
import { useState } from "react";
import { Ban, Check, ChevronRight, RotateCcw, Send, Trash2, UserPlus, Users } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { localPhone, relativeDay, whatsappUrl } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useSeller } from "@/lib/seller";
import type { MemberRole, ShopMember } from "@/lib/types";
import NoAccess from "@/components/seller/NoAccess";
import ShopPhones from "@/components/seller/ShopPhones";
import StaffBoard from "@/components/seller/StaffBoard";
import PageHeader from "@/components/seller/PageHeader";
import { Button } from "@/components/ui/Button";
import { Avatar, Badge, Card, EmptyState, Skeleton } from "@/components/ui/Display";
import { Field, Input, Segmented } from "@/components/ui/Field";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const ROLE_INFO: Record<MemberRole, string[]> = {
  STAFF: [
    "Record sales and send receipts",
    "See products and stock",
    "See only their own sales",
    "Ask you to approve cancels, stock changes and big discounts",
    "Can't see cost or lowest prices",
  ],
  MANAGER: ["Everything sales staff can do", "Cancel sales, change stock and prices", "See all sales, reports and activity", "Can't manage staff or shop settings"],
};

export default function StaffPage() {
  const { shop, can, shopPath } = useSeller();
  const [inviting, setInviting] = useState(false);
  const [selected, setSelected] = useState<ShopMember | null>(null);
  const allowed = can("staff.manage");
  const q = useApi<{ members: ShopMember[] }>(shop && allowed && shopPath("/members"));
  const members = q.data?.members ?? (q.error ? [] : null);
  const load = () => {
    q.refetch();
  };

  if (!shop) return null;
  if (!allowed) return <NoAccess what="staff settings" />;

  return (
    <div>
      <PageHeader
        title="Staff"
        subtitle={`People who work at ${shop.name}`}
        action={
          <Button icon={<UserPlus className="size-4.5" />} onClick={() => setInviting(true)}>
            Add staff
          </Button>
        }
      />

      {/* Desktop: the people on the left, the rules and shop phones on the right. */}
      <div className="grid gap-5 lg:grid-cols-2 lg:items-start [&>*]:min-w-0">
      <div>
      {members === null ? (
        <div className="space-y-2">
          <Skeleton className="h-18" />
          <Skeleton className="h-18" />
        </div>
      ) : members.length === 0 ? (
        <EmptyState
          className="mt-10"
          icon={<Users className="size-7" />}
          title="No staff yet"
          body="Add your sales staff with their email. They log in with it on their own phone, and every sale they record shows up for you."
          action={<Button onClick={() => setInviting(true)}>Add staff</Button>}
        />
      ) : (
        <Card className="divide-y divide-dashed divide-stone-200">
          {members.map((m) => (
            <button key={m.id} type="button" onClick={() => setSelected(m)} className="flex w-full items-center gap-3 p-4 text-left transition hover:bg-stone-50">
              <Avatar name={m.name} className={cn("size-11", m.status === "SUSPENDED" && "opacity-40 grayscale")} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{m.name}</span>
                <span className="block truncate text-sm text-stone-500">{contactLine(m)}</span>
              </span>
              <MemberBadges member={m} />
              <ChevronRight className="size-5 text-stone-400" />
            </button>
          ))}
        </Card>
      )}

      </div>
      <div className="[&>*:first-child]:mt-0">
      {/* Keyed so the form resets when the branch or saved value changes. */}
      <StaffRules key={`${shop.id}:${shop.staffMaxDiscountBps}`} />
      <StaffBoard />
      <ShopPhones />
      </div>
      </div>

      <InviteSheet open={inviting} onClose={() => setInviting(false)} onDone={load} />
      {selected && <MemberSheet member={selected} onClose={() => setSelected(null)} onDone={load} />}
    </div>
  );
}

function MemberBadges({ member }: { member: ShopMember }) {
  const { t } = useT();
  return (
    <span className="flex shrink-0 flex-col items-end gap-1">
      <Badge tone={member.role === "MANAGER" ? "blue" : "stone"}>{t(`role.${member.role}`)}</Badge>
      {member.status === "INVITED" && <span className="text-xs font-semibold text-marigold-700">Not logged in yet</span>}
      {member.status === "SUSPENDED" && <span className="text-xs font-semibold text-red-700">Suspended</span>}
    </span>
  );
}

function RolePicker({ value, onChange }: { value: MemberRole; onChange: (r: MemberRole) => void }) {
  const { t } = useT();
  return (
    <div>
      <Segmented<MemberRole>
        value={value}
        onChange={onChange}
        options={[
          { value: "STAFF", label: t("role.STAFF") },
          { value: "MANAGER", label: t("role.MANAGER") },
        ]}
      />
      <ul className="mt-3 space-y-1.5 text-sm text-stone-600">
        {ROLE_INFO[value].map((line) => (
          <li key={line} className="flex gap-2">
            <Check className="mt-0.5 size-4 shrink-0 text-brand-600" />
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

// The email they log in with, or the phone on older invites.
const contactLine = (m: ShopMember) => m.email ?? (m.phone ? localPhone(m.phone) : "");

const inviteMessage = (name: string, shopName: string, email: string, origin: string) =>
  `Hi ${name}, I've added you to ${shopName} on Afia. Open ${origin}/login and log in with ${email} to start recording sales. New to Afia? Tap "Create an account" and use that same email.`;

function InviteSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { shop, shops, shopPath } = useSeller();
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<MemberRole>("STAFF");
  // Other branches this owner runs; the same person can be added to several at once.
  const [also, setAlso] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ name: string; email: string; phone: string | null } | null>(null);
  const otherBranches = shops.filter((s) => s.id !== shop?.id && s.myRole === "OWNER");

  const reset = () => {
    setName("");
    setEmail("");
    setPhone("");
    setRole("STAFF");
    setAlso([]);
    setError(null);
    setSent(null);
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = { name, email, ...(phone.trim() && { phone }), role };
      const created = await api<{ member: ShopMember }>(shopPath("/members"), { method: "POST", auth: true, body });
      const failed: string[] = [];
      for (const id of also) {
        try {
          await api(`/api/shops/${id}/members`, { method: "POST", auth: true, body });
        } catch {
          failed.push(shops.find((s) => s.id === id)?.name ?? "a branch");
        }
      }
      if (failed.length) toast(`Couldn't add to ${failed.join(", ")}`, "error");
      onDone();
      setSent({ name: created.member.name, email: created.member.email ?? email.trim().toLowerCase(), phone: created.member.phone });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    reset();
    onClose();
  };

  if (sent) {
    return (
      <Sheet open={open} onClose={close} title={`${sent.name} is added`}>
        <p className="text-stone-600">
          They log in with <span className="font-semibold text-ink">{sent.email}</span>. We&apos;ve emailed them how. New to Afia? They choose
          &ldquo;Create an account&rdquo; with that same email. Their sales will show up on your dashboard.
        </p>
        <div className="mt-5 grid gap-2">
          <a
            href={whatsappUrl(sent.phone ?? "", inviteMessage(sent.name, shop?.name ?? "my shop", sent.email, window.location.origin))}
            target="_blank"
            rel="noreferrer"
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#25D366] font-semibold text-white"
          >
            <Send className="size-4.5" /> Send on WhatsApp
          </a>
          <Button variant="secondary" size="lg" onClick={close}>
            Done
          </Button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Add staff"
      footer={
        <Button className="w-full" size="lg" loading={saving} disabled={name.trim().length < 2 || !/^\S+@\S+\.\S+$/.test(email.trim())} onClick={submit}>
          Add {name.trim() ? name.trim().split(" ")[0] : "staff"}
        </Button>
      }
    >
      <div className="space-y-5">
        <Field label="Name" htmlFor="staff-name">
          <Input id="staff-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Chidi" autoFocus />
        </Field>
        <Field label="Email" hint="They log in with this email. We'll email them how to start." htmlFor="staff-email">
          <Input id="staff-email" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="chidi@gmail.com" />
        </Field>
        <Field label="Phone number" optional hint="Only to send them the invite on WhatsApp." htmlFor="staff-phone">
          <Input id="staff-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 123 4567" />
        </Field>
        <Field label="What can they do?">
          <RolePicker value={role} onChange={setRole} />
        </Field>
        {otherBranches.length > 0 && (
          <Field label="Also add to" optional>
            <div className="space-y-2">
              {otherBranches.map((b) => (
                <label key={b.id} className="flex items-center gap-3 rounded-2xl p-3 ring-1 ring-inset ring-stone-200">
                  <input
                    type="checkbox"
                    className="size-4.5 accent-brand-700"
                    checked={also.includes(b.id)}
                    onChange={(e) => setAlso((a) => (e.target.checked ? [...a, b.id] : a.filter((x) => x !== b.id)))}
                  />
                  <span className="font-semibold">{b.name}</span>
                </label>
              ))}
            </div>
          </Field>
        )}
        {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div>
    </Sheet>
  );
}

function MemberSheet({ member, onClose, onDone }: { member: ShopMember; onClose: () => void; onDone: () => void }) {
  const { shopPath } = useSeller();
  const toast = useToast();
  const [role, setRole] = useState<MemberRole>(member.role);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const path = shopPath(`/members/${member.id}`);

  const run = async (key: string, fn: () => Promise<unknown>, message: string) => {
    setBusy(key);
    try {
      await fn();
      toast(message);
      onDone();
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  };

  const suspended = member.status === "SUSPENDED";

  return (
    <Sheet open onClose={onClose} title={member.name}>
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Avatar name={member.name} className="size-12" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{contactLine(member)}</p>
            <p className="text-sm text-stone-500">
              {member.status === "INVITED" ? `Added ${relativeDay(member.createdAt)} · not logged in yet` : member.joinedAt ? `Joined ${relativeDay(member.joinedAt)}` : ""}
            </p>
          </div>
          <MemberBadges member={member} />
        </div>

        <Field label="Role">
          <RolePicker value={role} onChange={setRole} />
        </Field>
        {role !== member.role && (
          <Button className="w-full" loading={busy === "role"} onClick={() => run("role", () => api(path, { method: "PATCH", auth: true, body: { role } }), "Role updated")}>
            Save role
          </Button>
        )}

        <div className="grid gap-2 border-t border-stone-100 pt-5">
          <Button
            variant={suspended ? "soft" : "secondary"}
            icon={suspended ? <RotateCcw className="size-4.5" /> : <Ban className="size-4.5" />}
            loading={busy === "status"}
            onClick={() =>
              run(
                "status",
                () => api(path, { method: "PATCH", auth: true, body: { status: suspended ? "ACTIVE" : "SUSPENDED" } }),
                suspended ? "Access restored" : `${member.name} can no longer use this shop`
              )
            }
          >
            {suspended ? "Restore access" : "Suspend access now"}
          </Button>
          {!suspended && <p className="text-center text-xs text-stone-500">Takes effect immediately, even if they&apos;re logged in. Their past sales stay.</p>}
          {confirmRemove ? (
            <Button
              variant="danger"
              icon={<Trash2 className="size-4.5" />}
              loading={busy === "remove"}
              onClick={() => run("remove", () => api(path, { method: "DELETE", auth: true }), `${member.name} removed`)}
            >
              Yes, remove {member.name}
            </Button>
          ) : (
            <Button variant="ghost" className="text-red-700" onClick={() => setConfirmRemove(true)}>
              Remove from staff
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

// The limits staff work within. Anything over goes to Approvals.
function StaffRules() {
  const { shop, shopPath, refresh } = useSeller();
  const toast = useToast();
  const saved = shop ? String(shop.staffMaxDiscountBps / 100) : "0";
  const [percent, setPercent] = useState(saved);
  const [busy, setBusy] = useState(false);

  const value = Number(percent);
  const valid = percent.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= 100;
  const bps = valid ? Math.round(value * 100) : 0;

  const save = async () => {
    setBusy(true);
    try {
      await api(shopPath("/staff-rules"), { method: "PUT", auth: true, body: { staffMaxDiscountBps: bps } });
      await refresh();
      toast("Saved");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mt-6 p-4 sm:p-5">
      <h2 className="font-bold">Staff rules</h2>
      <p className="mb-4 text-sm text-stone-500">
        Managers aren&apos;t limited. When staff go over these, the sale waits in Approvals until you or a manager say yes.
      </p>
      <Field
        label="Biggest discount staff can give"
        htmlFor="max-discount"
        hint={valid ? (bps === 0 ? "Every discount needs approval." : `On a ₦10,000 sale, up to ₦${bps.toLocaleString("en-NG")}.`) : "Enter 0 to 100"}
      >
        <div className="flex gap-2">
          <div className="relative w-32">
            <Input id="max-discount" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} className="pr-8" />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-stone-400">%</span>
          </div>
          <Button variant="secondary" loading={busy} disabled={!valid || percent === saved} onClick={save}>
            Save
          </Button>
        </div>
      </Field>
      <p className="mt-3 text-sm text-stone-500">Set the lowest price for each product on its page, under the price.</p>
    </Card>
  );
}
