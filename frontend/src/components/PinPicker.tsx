"use client";

import { LocateFixed } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "@/lib/maplibre";
import { ENUGU_CENTER } from "@/lib/config";
import { AFIA_MAP_STYLE } from "@/lib/mapStyle";

interface Props {
  value: { lat: number; lng: number } | null;
  onChange: (value: { lat: number; lng: number }) => void;
  // Where to look before there's a pin, e.g. the capital of the state the seller picked.
  near?: [number, number] | null;
}

// Owner pin drop: the pin stays in the middle of the map and the owner moves the map under it.
// Easier on a phone than dragging a small marker.
export default function PinPicker({ value, onChange, near }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const onChangeRef = useRef(onChange);
  const initial = useRef(value);
  const lastNear = useRef(near);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (!container.current) return;
    const start = initial.current;
    const map = new maplibregl.Map({
      container: container.current,
      style: AFIA_MAP_STYLE,
      center: start ? [start.lng, start.lat] : (lastNear.current ?? ENUGU_CENTER),
      zoom: start ? 17 : 13,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    const report = () => {
      const c = map.getCenter();
      onChangeRef.current({ lat: Number(c.lat.toFixed(6)), lng: Number(c.lng.toFixed(6)) });
    };
    map.on("moveend", report);
    map.on("load", () => {
      if (start) report();
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // A different state picked before any pin is placed: go there. Once there's a pin, changing the
  // state (say, correcting a wrong guess near a border) leaves the pin where it is.
  const hasPin = value != null;
  useEffect(() => {
    if (near && near !== lastNear.current && !hasPin) mapRef.current?.flyTo({ center: near, zoom: 13, duration: 900 });
    lastNear.current = near;
  }, [near, hasPin]);

  const useMyLocation = () => {
    if (!navigator.geolocation) return setGeoError("Your browser can't share location. Move the map instead.");
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        mapRef.current?.flyTo({ center: [pos.coords.longitude, pos.coords.latitude], zoom: 18 });
      },
      () => {
        setLocating(false);
        setGeoError("Couldn't get your location. Turn on location, or move the map to your shop.");
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  return (
    <div className="space-y-2">
      <div className="relative h-80 overflow-hidden rounded-3xl bg-[#f4f1ea] ring-1 ring-stone-900/5">
        <div ref={container} className="h-full w-full" />
        {/* Fixed centre pin; its tip marks the map centre. */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full">
          <svg width="36" height="48" viewBox="0 0 36 48" aria-hidden="true">
            <path d="M18 0C8 0 0 8 0 18c0 13 18 30 18 30s18-17 18-30C36 8 28 0 18 0z" fill="#0f6647" />
            <circle cx="18" cy="18" r="7" fill="#fff" />
          </svg>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={useMyLocation} className="flex h-10 items-center gap-2 rounded-full bg-brand-50 px-4 text-sm font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-60" disabled={locating}>
          <LocateFixed className="size-4" /> {locating ? "Finding you…" : "Use my location"}
        </button>
        <p className="text-sm text-stone-500">
          {value ? "Move the map until the pin sits on your shop entrance." : "Move the map to your shop. The pin marks it."}
        </p>
      </div>
      {geoError && <p className="text-sm text-red-700">{geoError}</p>}
    </div>
  );
}
