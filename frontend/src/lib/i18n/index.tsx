"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { en, type MessageKey, type Messages } from "./en";

export type Lang = "en" | "pcm" | "ig";

// beta: a first draft waiting for review by a native speaker; shown with a "beta" mark.
export const LANGUAGES: { code: Lang; label: string; ready: boolean; beta?: boolean }[] = [
  { code: "en", label: "English", ready: true },
  { code: "pcm", label: "Pidgin", ready: true },
  { code: "ig", label: "Igbo", ready: true, beta: true },
];

// Translations load only when chosen, so English users don't download them.
const loaders: Record<Exclude<Lang, "en">, () => Promise<Messages>> = {
  pcm: () => import("./pcm").then((m) => m.pcm),
  ig: () => import("./ig").then((m) => m.ig),
};

const STORAGE_KEY = "afia.lang";

const format = (text: string, values?: Record<string, string | number>) =>
  values ? text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m)) : text;

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, values?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [messages, setMessages] = useState<Messages>({});
  // The latest choice wins, even if an earlier language's file arrives after it.
  const latest = useRef(0);

  const load = useCallback((next: Lang) => {
    if (next === "en") return Promise.resolve({});
    return loaders[next]();
  }, []);

  useEffect(() => {
    let stored: Lang | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY) as Lang | null;
    } catch {}
    const ready = LANGUAGES.find((l) => l.code === stored && l.ready);
    if (!ready || ready.code === "en") return;
    const request = ++latest.current;
    load(ready.code).then((m) => {
      if (request !== latest.current) return;
      setLangState(ready.code);
      setMessages(m);
    });
  }, [load]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback(
    (next: Lang) => {
      if (!LANGUAGES.find((l) => l.code === next)?.ready) return;
      const request = ++latest.current;
      load(next).then((m) => {
        if (request !== latest.current) return;
        setLangState(next);
        setMessages(m);
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {}
      });
    },
    [load]
  );

  const t = useCallback(
    (key: MessageKey, values?: Record<string, string | number>) => format(messages[key] ?? en[key], values),
    [messages]
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useT = () => {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useT must be used inside LanguageProvider");
  return ctx;
};
