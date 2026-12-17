"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { CloudOff, Loader2, RefreshCw } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { money, relativeDay } from "@/lib/format";
import { onOutboxChange, outbox, removeQueued, retryQueued, syncOutbox, type QueuedSale } from "@/lib/offline";
import { Button } from "@/components/ui/Button";
import { Sheet } from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";

const EMPTY: QueuedSale[] = [];
const subscribeOnline = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};

// Offline banner and the queue of sales waiting to send. Sends by itself when the network is back.
export default function Outbox() {
  const { user } = useAuth();
  const toast = useToast();
  const userId = user?.id ?? null;
  // Snapshot is cached by its JSON so React sees a stable value between changes.
  const [snap, setSnap] = useState<{ key: string; list: QueuedSale[] }>({ key: "[]", list: EMPTY });
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const refresh = () => {
      const list = outbox(userId);
      const key = JSON.stringify(list);
      setSnap((s) => (s.key === key ? s : { key, list }));
    };
    refresh();
    const off = onOutboxChange(refresh);
    const send = () =>
      syncOutbox(userId).then((n) => {
        if (n) toast(`${n} sale${n === 1 ? "" : "s"} from offline sent`);
      });
    send();
    window.addEventListener("online", send);
    const timer = setInterval(send, 30_000);
    // Keep the app's files on this phone so it opens without network.
    navigator.serviceWorker?.register("/sw.js", { scope: "/" }).catch(() => {});
    return () => {
      off();
      window.removeEventListener("online", send);
      clearInterval(timer);
    };
  }, [userId, toast]);

  const list = snap.list;
  const waiting = list.filter((s) => !s.error).length;
  const failed = list.filter((s) => s.error);
  if (!userId || (online && !list.length)) return null;

  const sendNow = async () => {
    setBusy(true);
    const n = await syncOutbox(userId);
    setBusy(false);
    toast(n ? `${n} sent` : "Still can't reach Afia. Will keep trying.");
  };

  const askApproval = async (s: QueuedSale) => {
    try {
      await api(`/api/shops/${s.shopId}/approvals`, { method: "POST", auth: true, body: { type: "SALE", sale: s.body, note: "Sold while offline" } });
      removeQueued(userId, s.clientRef);
      toast("Sent to the owner for approval");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`no-print flex w-full items-center gap-2 px-4 py-2 text-left text-sm font-semibold ${failed.length ? "bg-red-50 text-red-800" : "bg-marigold-50 text-marigold-700"}`}
      >
        {online ? <Loader2 className="size-4 animate-spin" /> : <CloudOff className="size-4" />}
        <span className="flex-1">
          {!online && "Offline. You can still record paid sales. "}
          {waiting > 0 && `${waiting} sale${waiting === 1 ? "" : "s"} waiting to send. `}
          {failed.length > 0 && `${failed.length} need${failed.length === 1 ? "s" : ""} your attention.`}
        </span>
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Sales saved on this phone"
        footer={
          <Button className="w-full" size="lg" loading={busy} disabled={!online || !waiting} icon={<RefreshCw className="size-4.5" />} onClick={sendNow}>
            Send now
          </Button>
        }
      >
        {list.length === 0 ? (
          <p className="text-sm text-stone-600">Nothing waiting.</p>
        ) : (
          <ul className="divide-y divide-dashed divide-stone-200">
            {list.map((s) => (
              <li key={s.clientRef} className="py-3">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{s.shopName}</span>
                  <span className="font-bold tabular">{money(s.totalKobo)}</span>
                </div>
                <p className="text-sm text-stone-500">{relativeDay(s.createdAt)}</p>
                {s.error && (
                  <div className="mt-2 rounded-2xl bg-red-50 p-3 text-sm text-red-800">
                    <p>{s.error.message}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {s.error.code === "APPROVAL_REQUIRED" ? (
                        <Button size="sm" onClick={() => askApproval(s)}>
                          Ask owner to approve
                        </Button>
                      ) : (
                        <Button size="sm" variant="secondary" onClick={() => retryQueued(userId, s.clientRef)}>
                          Try again
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          if (window.confirm("Delete this sale from the phone? It won't be recorded anywhere.")) removeQueued(userId, s.clientRef);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  );
}
