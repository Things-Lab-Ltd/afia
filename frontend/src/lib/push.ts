import { api } from "./api";
import { track } from "./telemetry";

// Phone and browser notifications (Web Push). Needs HTTPS (or localhost) and a service worker.

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const registration = () => navigator.serviceWorker.register("/sw.js", { scope: "/" });

const keyBytes = (base64: string) => {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export type PushStatus = "unsupported" | "off-server" | "blocked" | "on" | "off";

export async function pushStatus(): Promise<PushStatus> {
  if (!pushSupported()) return "unsupported";
  const { publicKey } = await api<{ publicKey: string | null }>("/api/notifications/push/key", { auth: true });
  if (!publicKey) return "off-server";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

export async function enablePush(): Promise<PushStatus> {
  const { publicKey } = await api<{ publicKey: string | null }>("/api/notifications/push/key", { auth: true });
  if (!publicKey) return "off-server";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    track(permission === "denied" ? "push.blocked" : "push.dismissed");
    return permission === "denied" ? "blocked" : "off";
  }
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await api("/api/notifications/push/subscriptions", { method: "POST", auth: true, body: sub.toJSON() });
  track("push.enabled");
  return "on";
}

export async function disablePush(): Promise<PushStatus> {
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await api("/api/notifications/push/subscriptions", { method: "DELETE", auth: true, body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  }
  track("push.disabled");
  return "off";
}
