"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "@/lib/maplibre";
import { AFIA_MAP_STYLE } from "@/lib/mapStyle";

// Small still map with one pin: "here's where the shop is". Tap opens directions.
export default function MiniMap({ lat, lng, name, href }: { lat: number; lng: number; name: string; href: string }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: AFIA_MAP_STYLE,
      center: [lng, lat],
      zoom: 16,
      interactive: false,
      attributionControl: false,
    });
    const el = document.createElement("div");
    el.className = "afia-pin is-selected";
    el.innerHTML = `<span class="afia-pin-head"><span class="bg-brand-50 text-brand-800">${name.trim().charAt(0).toUpperCase().replace(/[<>&"']/g, "")}</span></span>`;
    new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([lng, lat]).addTo(map);
    // The map draws at the box's size when it starts; redraw when the box changes (the page finishing
    // its layout, a phone turning), or it stays the old width with blank space beside it.
    const resize = new ResizeObserver(() => map.resize());
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      map.remove();
    };
  }, [lat, lng, name]);

  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="relative block h-40 overflow-hidden rounded-2xl bg-[#f4f1ea]" aria-label="Open directions">
      <div className="pointer-events-none absolute inset-0">
        <div ref={container} className="size-full" />
      </div>
      <span className="absolute bottom-2 right-2 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-brand-800 shadow-soft">Get directions</span>
    </a>
  );
}
