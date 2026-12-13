"use client";

import { useEffect, useRef, useState } from "react";

// Google's own "Sign in with Google" button (Google Identity Services). Google gives the page an
// ID token ("credential"); the API checks it. Nothing else about the Google account is kept.
const SCRIPT = "https://accounts.google.com/gsi/client";

interface GoogleId {
  initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: "popup"; use_fedcm_for_prompt?: boolean }) => void;
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let loading: Promise<void> | null = null;
const loadScript = () =>
  (loading ??= new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("Google sign-in couldn't load"));
    };
    document.head.appendChild(s);
  }));

export default function GoogleButton({ clientId, onCredential, text = "continue_with" }: { clientId: string; onCredential: (credential: string) => void; text?: "continue_with" | "signin_with" | "signup_with" }) {
  const box = useRef<HTMLDivElement>(null);
  const handler = useRef(onCredential);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    handler.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let alive = true;
    loadScript()
      .then(() => {
        const id = window.google?.accounts.id;
        if (!alive || !id || !box.current) return;
        id.initialize({ client_id: clientId, ux_mode: "popup", callback: (r) => r.credential && handler.current(r.credential) });
        id.renderButton(box.current, { type: "standard", theme: "outline", size: "large", shape: "pill", text, logo_alignment: "center", width: box.current.offsetWidth || 320 });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [clientId, text]);

  if (failed) return <p className="text-center text-sm text-stone-500">Google sign-in couldn&apos;t load. Check your connection.</p>;
  return <div ref={box} className="flex min-h-11 w-full justify-center" />;
}
