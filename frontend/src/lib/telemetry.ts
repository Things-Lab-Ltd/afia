// Usage tracking for the admin dashboard: page views, taps on buttons and links, time spent in the
// app, errors and page speed. Nothing typed into forms is ever sent; queries are dropped from paths.
import { API_URL } from "./config";
import { getAccessToken } from "./api";

type Prop = string | number | boolean | null;
type Event = { name: string; path?: string; shopId?: string; props?: Record<string, Prop> };

const SESSION_IDLE_MS = 30 * 60_000;
const ACTIVE_WINDOW_MS = 60_000; // seconds only count while someone touched the page in the last minute
const FLUSH_MS = 30_000;

const queue: Event[] = [];
let seconds = 0;
let newSession = false;
let started = false;
let lastInteraction = Date.now();

const randomId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");

const store = (key: string, value?: string) => {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const visitorId = () => store("afia.vid") ?? store("afia.vid", randomId()) ?? "anonymous0";

const sessionId = () => {
  const now = Date.now();
  const last = Number(store("afia.sid.at") ?? 0);
  let sid = store("afia.sid");
  if (!sid || now - last > SESSION_IDLE_MS) {
    sid = store("afia.sid", randomId()) ?? "session00";
    newSession = true;
  }
  store("afia.sid.at", String(now));
  return sid;
};

export const isInstalledApp = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true);

export const currentPath = () => (typeof location === "undefined" ? undefined : location.pathname.slice(0, 300));

const clip = (v: Prop): Prop => (typeof v === "string" ? v.slice(0, 300) : v);

/** Record something that happened. Cheap: events are batched and sent every 30s. */
export function track(name: string, props?: Record<string, Prop>, extra: { shopId?: string } = {}) {
  if (typeof window === "undefined") return;
  const clean = props && Object.fromEntries(Object.entries(props).slice(0, 12).map(([k, v]) => [k.slice(0, 40), clip(v)]));
  queue.push({ name, path: currentPath(), ...extra, ...(clean ? { props: clean } : {}) });
  if (queue.length >= 40) flush();
}

export function flush(final = false) {
  if (typeof window === "undefined") return;
  const events = queue.splice(0, 40);
  const secs = Math.min(300, Math.round(seconds));
  if (!events.length && !secs && !newSession) return;
  seconds -= secs;
  const body = JSON.stringify({
    visitorId: visitorId(),
    sessionId: sessionId(),
    newSession: newSession || undefined,
    platform: isInstalledApp() ? "app" : "web",
    seconds: secs,
    events,
  });
  newSession = false;
  const token = getAccessToken();
  fetch(`${API_URL}/api/public/telemetry`, {
    method: "POST",
    keepalive: final || body.length < 60_000,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body,
  }).catch(() => {});
}

// Short readable name for whatever was tapped.
const labelOf = (el: Element) =>
  (el.getAttribute("data-track") || el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);

/** Starts the listeners once per page load. */
export function startTelemetry() {
  if (started || typeof window === "undefined") return;
  started = true;
  sessionId();

  const touch = () => {
    lastInteraction = Date.now();
    store("afia.sid.at", String(lastInteraction));
  };
  for (const type of ["pointerdown", "keydown", "scroll", "touchstart"]) window.addEventListener(type, touch, { passive: true, capture: true });

  // Time in the app: a tick every 5s while the page is visible and was used recently.
  setInterval(() => {
    if (document.visibilityState === "visible" && Date.now() - lastInteraction < ACTIVE_WINDOW_MS) seconds += 5;
  }, 5000);
  setInterval(() => flush(), FLUSH_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush(true);
  });
  window.addEventListener("pagehide", () => flush(true));

  // Taps on buttons and links (their label and where they go; never what was typed).
  document.addEventListener(
    "click",
    (e) => {
      const el = (e.target as Element | null)?.closest?.("a,button,[role=button],[data-track]");
      if (!el) return;
      const href = el.getAttribute("href");
      track("click", {
        label: labelOf(el) || el.tagName.toLowerCase(),
        kind: el.tagName.toLowerCase(),
        ...(href ? { to: href.split("?")[0].slice(0, 200) } : {}),
      });
    },
    { capture: true, passive: true }
  );

  window.addEventListener("error", (e) => {
    track("client_error", { message: String(e.message || "error").slice(0, 300), source: (e.filename || "").split("?")[0].slice(-120), line: e.lineno ?? null });
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as { message?: string } | undefined;
    track("client_error", { message: String(r?.message ?? r ?? "rejected").slice(0, 300), kind: "promise" });
  });

  window.addEventListener("appinstalled", () => track("app.installed"));
  window.addEventListener("beforeinstallprompt", () => track("app.install_prompt"));
  window.addEventListener("online", () => track("network.online"));
  window.addEventListener("offline", () => track("network.offline"));

  track("app.open", {
    installed: isInstalledApp(),
    lang: navigator.language?.slice(0, 10) ?? null,
    screen: `${screen.width}x${screen.height}`,
    referrer: document.referrer ? new URL(document.referrer).host.slice(0, 100) : null,
    notifications: typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  });
}
