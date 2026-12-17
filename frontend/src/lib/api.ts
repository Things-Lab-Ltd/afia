import { API_URL } from "./config";
import type { User } from "./types";

export interface Session {
  accessToken: string;
  user: User;
}

export class ApiError extends Error {
  // code is a stable reason the app can act on, e.g. "APPROVAL_REQUIRED".
  // fields maps a form field ("buyer.phone") to what's wrong with it, so a form can mark that box.
  constructor(public status: number, message: string, public errors?: string[], public code?: string, public fields?: Record<string, string>) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<Session | null> | null = null;
// A PIN session on a shared shop phone: no refresh cookie, so when it ends the phone locks.
let deviceSession = false;
// True when the last refresh failed because the server couldn't be reached (not because it said no).
let lastRefreshOffline = false;
export const refreshFailedOffline = () => lastRefreshOffline;
const endedListeners = new Set<() => void>();

export const setAccessToken = (token: string | null, { device = false } = {}) => {
  accessToken = token;
  deviceSession = Boolean(token) && device;
};
export const isDeviceSession = () => deviceSession;

// Told when the server says the session is over (logged out elsewhere, shop phone timed out).
export const onSessionEnded = (listener: () => void) => {
  endedListeners.add(listener);
  return () => {
    endedListeners.delete(listener);
  };
};
const endSession = () => {
  accessToken = null;
  deviceSession = false;
  endedListeners.forEach((l) => l());
};

// For the live stream, which needs the token on a long-lived fetch it manages itself.
export const getAccessToken = () => accessToken;

// Uses the httpOnly refresh cookie to get a new access token. Concurrent callers share one request.
export const refreshAccessToken = () => {
  if (deviceSession) {
    endSession();
    return Promise.resolve(null);
  }
  refreshing ??= fetch(`${API_URL}/api/auth/refresh`, { method: "POST", credentials: "include" })
    .then(async (res) => {
      lastRefreshOffline = false;
      // Only a real "no" ends the session; a network blip shouldn't log anyone out.
      if (res.status === 401 && accessToken) endSession();
      if (!res.ok) return null;
      const data: Session = await res.json();
      accessToken = data.accessToken;
      return data;
    })
    .catch(() => {
      lastRefreshOffline = true;
      return null;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
};

// Told after any change the server accepted (POST, PUT, PATCH, DELETE), so screens can re-read
// their data instead of waiting for a reload. Bursts are merged into one call.
const writeListeners = new Set<(path: string) => void>();
export const onWrite = (listener: (path: string) => void) => {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
};
let writeTimer: ReturnType<typeof setTimeout> | undefined;
let writtenPath = "";
const notifyWrite = (path: string) => {
  writtenPath = path;
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => writeListeners.forEach((l) => l(writtenPath)), 60);
};
// Calls that don't change shop data: signing in, analytics, reading in bulk.
const QUIET_WRITES = /^\/api\/(auth|track|events|analytics)\b/;

type Options = Omit<RequestInit, "body"> & { body?: unknown; auth?: boolean };

export async function api<T>(path: string, { body, auth = false, headers, ...init }: Options = {}): Promise<T> {
  const isForm = body instanceof FormData;

  const send = () =>
    fetch(`${API_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        ...(body !== undefined && !isForm && { "Content-Type": "application/json" }),
        ...(auth && accessToken && { Authorization: `Bearer ${accessToken}` }),
        ...headers,
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });

  let res = await send();
  if (res.status === 401 && auth && (await refreshAccessToken())) res = await send();

  const method = (init.method ?? "GET").toUpperCase();
  const wrote = res.ok && method !== "GET" && method !== "HEAD" && !QUIET_WRITES.test(path);
  if (res.status === 204) {
    if (wrote) notifyWrite(path);
    return undefined as T;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.message ?? "Something went wrong. Try again.", data.errors, data.code, data.fields);
  if (wrote) notifyWrite(path);
  return data as T;
}

// Several problems read as sentences: "Enter your name. Enter a Nigerian phone number…"
export const sentences = (messages: string[]) => messages.map((m) => (/[.!?]$/.test(m.trim()) ? m.trim() : `${m.trim()}.`)).join(" ");

export const errorMessage = (err: unknown) => {
  if (err instanceof ApiError) return err.errors?.length ? sentences(err.errors) : err.message;
  return "Network error. Check your connection and try again.";
};

// Downloads a file the API streams (e.g. a CSV export), with the same auth and refresh as api().
export async function download(path: string, filename: string) {
  const send = () =>
    fetch(`${API_URL}${path}`, {
      credentials: "include",
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
  let res = await send();
  if (res.status === 401 && (await refreshAccessToken())) res = await send();
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.message ?? "Download failed", data.errors, data.code);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
