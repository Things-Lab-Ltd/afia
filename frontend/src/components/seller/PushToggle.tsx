"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { errorMessage } from "@/lib/api";
import { disablePush, enablePush, pushStatus, type PushStatus } from "@/lib/push";
import { Button } from "@/components/ui/Button";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/components/ui/cn";

const TEXT: Record<PushStatus, string> = {
  on: "Notifications are on for this phone.",
  off: "Get approvals and sales on this phone, even when Afia is closed.",
  blocked: "Notifications are blocked for Afia in this browser's settings. Allow them there, then come back.",
  unsupported: "This browser can't show notifications. On iPhone, add Afia to your home screen first.",
  "off-server": "",
};

export default function PushToggle({ className, offText }: { className?: string; offText?: string }) {
  const toast = useToast();
  const { onShopPhone } = useAuth();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushStatus()
      .then(setStatus)
      .catch(() => setStatus("unsupported"));
  }, []);

  // Nothing to offer until the server has push keys, and never on the shared shop phone.
  if (!status || status === "off-server" || onShopPhone) return null;

  const toggle = async () => {
    setBusy(true);
    try {
      setStatus(status === "on" ? await disablePush() : await enablePush());
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("flex items-center gap-3 rounded-2xl bg-brand-50 p-3", className)}>
      <BellRing className="size-5 shrink-0 text-brand-700" />
      <p className="min-w-0 flex-1 text-sm text-brand-900">{status === "off" && offText ? offText : TEXT[status]}</p>
      {(status === "on" || status === "off") && (
        <Button size="sm" variant={status === "on" ? "secondary" : "primary"} loading={busy} onClick={toggle}>
          {status === "on" ? "Turn off" : "Turn on"}
        </Button>
      )}
    </div>
  );
}
