"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, TriangleAlert } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { storeLinkText } from "@/lib/config";
import { formatDate } from "@/lib/format";
import { useSeller } from "@/lib/seller";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import UsernameField, { type UsernameCheck } from "@/components/UsernameField";

// Change the shop's username (= store link). Limited to once every few weeks, and the old link
// stops working at once, so the owner has to confirm they understand that before saving.
export default function StoreLinkEditor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { shop, shopPath, refresh } = useSeller();
  const toast = useToast();
  const current = shop?.subdomain ?? "";
  const [name, setName] = useState(current);
  const [check, setCheck] = useState<UsernameCheck | null>(null);
  const [limits, setLimits] = useState<{ changeableAt: string | null; changeEveryDays: number } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onCheck = useCallback((c: UsernameCheck | null) => setCheck(c), []);

  // When can it change next? Asked once each time the sheet opens.
  useEffect(() => {
    if (!open || !current) return;
    api<UsernameCheck>(`${shopPath("/subdomain/check")}?name=${encodeURIComponent(current)}`, { auth: true })
      .then((c) => setLimits({ changeableAt: c.changeableAt ?? null, changeEveryDays: c.changeEveryDays ?? 30 }))
      .catch(() => {});
  }, [open, current, shopPath]);

  const locked = !!limits?.changeableAt;
  const days = limits?.changeEveryDays ?? 30;
  const ready = !locked && name !== current && check?.name === name && check.available && confirmed;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(shopPath("/subdomain"), { method: "PUT", auth: true, body: { name } });
      await refresh();
      toast(`Username changed. Your store link is now ${storeLinkText(name)}`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Change username"
      footer={
        !locked && (
          <Button className="w-full" size="lg" loading={busy} disabled={!ready} onClick={save}>
            Change username
          </Button>
        )
      }
    >
      <p className="text-sm text-stone-600">
        Now: <span className="font-semibold text-ink">{storeLinkText(current)}</span>
      </p>

      {locked ? (
        <div className="mt-4 flex gap-3 rounded-2xl bg-stone-50 p-4 text-sm text-stone-700">
          <CalendarClock className="mt-0.5 size-5 shrink-0 text-stone-500" />
          <p>
            You changed your username recently. You can change it again on <span className="font-semibold">{formatDate(limits!.changeableAt!)}</span>. Usernames can
            change once every {days} days.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4">
            <UsernameField
              value={name}
              onChange={(v) => {
                setName(v);
                setConfirmed(false);
                setError(null);
              }}
              checkPath={shopPath("/subdomain/check")}
              current={current}
              error={error}
              onCheck={onCheck}
            />
          </div>

          <div className="mt-4 rounded-2xl bg-red-50 p-4 text-sm text-red-800">
            <p className="flex items-center gap-2 font-semibold">
              <TriangleAlert className="size-4.5 shrink-0" /> Your old link will stop working
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                <span className="font-semibold">{storeLinkText(current)}</span> will no longer open your store, straight away. Buyers who use it will see
                &ldquo;store not found&rdquo;.
              </li>
              <li>Update it everywhere you shared it: WhatsApp status, Instagram bio, flyers and stickers.</li>
              <li>You can&apos;t change your username again for {days} days.</li>
            </ul>
            <label className="mt-3 flex items-start gap-2.5 font-semibold">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                disabled={!name || name === current}
                className="mt-0.5 size-4.5 shrink-0 accent-red-700"
              />
              I understand my old link will stop working.
            </label>
          </div>
        </>
      )}
    </Sheet>
  );
}
