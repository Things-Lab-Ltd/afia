"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useReportWebVitals } from "next/web-vitals";
import { startTelemetry, track } from "@/lib/telemetry";

// Sends usage to the admin dashboard: a page view on every route change, time in app, taps,
// errors and page speed. See lib/telemetry.ts for what is (and isn't) collected.
const reported = new Set<string>();

export default function Telemetry() {
  const pathname = usePathname();

  useEffect(() => {
    startTelemetry();
  }, []);

  // One page view per route change (React may run effects twice in development).
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    track("page_view", { title: document.title.slice(0, 120) });
  }, [pathname]);

  useReportWebVitals((m) => {
    if (reported.has(m.id)) return;
    reported.add(m.id);
    track("web_vital", { metric: m.name, value: m.name === "CLS" ? m.value : m.value / 1000, rating: (m as { rating?: string }).rating ?? null });
  });

  return null;
}
