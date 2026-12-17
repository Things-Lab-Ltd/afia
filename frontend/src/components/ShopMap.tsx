"use client";

import { useEffect, useRef } from "react";
import type { GeoJSONSource, MapGeoJSONFeature } from "maplibre-gl";
import * as maplibregl from "maplibre-gl";
import "@/lib/maplibre";
import { ENUGU_CENTER } from "@/lib/config";
import { AFIA_MAP_STYLE } from "@/lib/mapStyle";
import type { MapShop } from "@/lib/types";
import { avatarColor } from "@/components/ui/Display";

type Bbox = [number, number, number, number];
// A shop on the map; `hint` is a short line shown on its pin (a search result's price).
export type PinShop = MapShop & { hint?: string };

interface Props {
  shops: PinShop[];
  selectedSlug?: string | null;
  onBoundsChange: (bbox: Bbox) => void;
  onSelectShop: (slug: string) => void;
  onMapClick?: () => void;
  onLocate?: (lat: number, lng: number) => void;
  // Bump to re-centre on the buyer's location.
  locateSignal?: number;
  focus?: { lat: number; lng: number; zoom?: number } | null;
  // Fit the view around these places (e.g. where most search results are). A new object refits.
  frame?: { points: { lat: number; lng: number }[] } | null;
  // Space covered by overlays (search bar, side panel, card) so flyTo centres in the visible area.
  padding?: { top: number; bottom: number; left: number; right: number };
}

const toGeoJson = (shops: PinShop[]): GeoJSON.FeatureCollection<GeoJSON.Point> => ({
  type: "FeatureCollection",
  features: shops.map((s) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [s.longitude, s.latitude] },
    properties: { slug: s.slug, name: s.name, verified: s.status === "VERIFIED", logo: s.logoUrl ?? "", hint: s.hint ?? "" },
  })),
});

const bboxOf = (map: maplibregl.Map) => map.getBounds().toArray().flat() as Bbox;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function shopPin(props: { slug: string; name: string; verified: boolean; logo: string; hint: string }) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = props.hint ? "afia-pin has-hint" : "afia-pin";
  el.setAttribute("aria-label", props.name);
  el.dataset.slug = props.slug;
  const face = props.logo
    ? `<img src="${escapeHtml(props.logo)}" alt="" />`
    : `<span class="${avatarColor(props.name)}">${escapeHtml(props.name.trim().charAt(0).toUpperCase())}</span>`;
  el.innerHTML = `
    <span class="afia-pin-head">${face}${props.verified ? '<i class="afia-pin-check" aria-hidden="true"></i>' : ""}</span>
    <span class="afia-pin-label">${props.hint ? `<b>${escapeHtml(props.hint)}</b>` : ""}<span>${escapeHtml(props.name)}</span></span>`;
  return el;
}

function clusterPin(count: number) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "afia-cluster";
  el.setAttribute("aria-label", `${count} shops`);
  const size = count < 10 ? 40 : count < 50 ? 48 : 58;
  el.style.width = el.style.height = `${size}px`;
  el.textContent = count >= 1000 ? `${Math.round(count / 100) / 10}k` : String(count);
  return el;
}

// Buyer map: Afia's own style, HTML shop pins (logo or initial) that cluster when zoomed out,
// a pulsing "you are here" dot, and bounds reporting so the page can load pins for the visible area.
export default function ShopMap({ shops, selectedSlug, onBoundsChange, onSelectShop, onMapClick, onLocate, locateSignal, focus, frame, padding }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const shopsRef = useRef(shops);
  const selectedRef = useRef(selectedSlug);
  const paddingRef = useRef(padding);
  const meMarker = useRef<maplibregl.Marker | null>(null);
  const callbacks = useRef({ onBoundsChange, onSelectShop, onMapClick, onLocate });
  const locateRef = useRef<() => void>(() => {});

  useEffect(() => {
    callbacks.current = { onBoundsChange, onSelectShop, onMapClick, onLocate };
    paddingRef.current = padding;
  });

  useEffect(() => {
    if (!container.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: AFIA_MAP_STYLE,
      center: ENUGU_CENTER,
      zoom: 14,
      maxPitch: 60,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

    const markers = new Map<string, maplibregl.Marker>();
    let onScreen = new Set<string>();

    // Re-creates only the markers whose cluster/shop came into view; called after every render.
    const syncMarkers = () => {
      if (!map.getSource("shops") || !map.isSourceLoaded("shops")) return;
      const next = new Set<string>();
      for (const f of map.querySourceFeatures("shops") as MapGeoJSONFeature[]) {
        const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
        const p = f.properties;
        const key = p.cluster ? `c${p.cluster_id}` : `s${p.slug}`;
        if (next.has(key)) continue;
        next.add(key);
        let marker = markers.get(key);
        if (!marker) {
          if (p.cluster) {
            const el = clusterPin(p.point_count);
            el.addEventListener("click", async (e) => {
              e.stopPropagation();
              const zoom = await (map.getSource("shops") as GeoJSONSource).getClusterExpansionZoom(p.cluster_id);
              map.easeTo({ center: coords, zoom: zoom + 0.5 });
            });
            marker = new maplibregl.Marker({ element: el }).setLngLat(coords);
          } else {
            const el = shopPin({ slug: p.slug, name: p.name, verified: Boolean(p.verified), logo: p.logo, hint: p.hint ?? "" });
            el.addEventListener("click", (e) => {
              e.stopPropagation();
              callbacks.current.onSelectShop(p.slug);
            });
            if (p.slug === selectedRef.current) el.classList.add("is-selected");
            marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(coords);
          }
          markers.set(key, marker);
        }
        if (!onScreen.has(key)) marker.addTo(map);
      }
      for (const key of onScreen) if (!next.has(key)) markers.get(key)?.remove();
      onScreen = next;
    };

    const locate = () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          const at: [number, number] = [coords.longitude, coords.latitude];
          if (!meMarker.current) {
            const el = document.createElement("div");
            el.className = "afia-me";
            el.innerHTML = "<span></span>";
            meMarker.current = new maplibregl.Marker({ element: el }).setLngLat(at).addTo(map);
          } else meMarker.current.setLngLat(at);
          map.flyTo({ center: at, zoom: Math.max(map.getZoom(), 14.5), padding: paddingRef.current, duration: 1200 });
          callbacks.current.onLocate?.(coords.latitude, coords.longitude);
        },
        () => {},
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    };
    locateRef.current = locate;

    map.on("load", () => {
      map.addSource("shops", { type: "geojson", data: toGeoJson(shopsRef.current), cluster: true, clusterRadius: 56, clusterMaxZoom: 15 });
      // Invisible layer: keeps the source's tiles loaded so querySourceFeatures can read them.
      map.addLayer({ id: "shops-hidden", type: "circle", source: "shops", paint: { "circle-radius": 0, "circle-opacity": 0 } });
      ready.current = true;
      callbacks.current.onBoundsChange(bboxOf(map));
      locate();
    });
    map.on("render", syncMarkers);
    // Shop names show under the pins once you're close enough to read them without clutter.
    const labels = () => container.current?.classList.toggle("afia-show-names", map.getZoom() >= 15);
    map.on("zoomend", labels);
    labels();
    map.on("moveend", () => ready.current && callbacks.current.onBoundsChange(bboxOf(map)));
    map.on("click", () => callbacks.current.onMapClick?.());

    return () => {
      ready.current = false;
      markers.forEach((m) => m.remove());
      meMarker.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    shopsRef.current = shops;
    (mapRef.current?.getSource("shops") as GeoJSONSource | undefined)?.setData(toGeoJson(shops));
  }, [shops]);

  useEffect(() => {
    selectedRef.current = selectedSlug;
    container.current?.querySelectorAll<HTMLElement>(".afia-pin").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.slug === selectedSlug);
      // Lift the selected pin above its neighbours.
      if (el.parentElement) el.parentElement.style.zIndex = el.dataset.slug === selectedSlug ? "5" : "";
    });
  }, [selectedSlug, shops]);

  useEffect(() => {
    if (locateSignal) locateRef.current();
  }, [locateSignal]);

  useEffect(() => {
    if (focus) mapRef.current?.flyTo({ center: [focus.lng, focus.lat], zoom: focus.zoom ?? Math.max(mapRef.current.getZoom(), 15.5), padding: paddingRef.current, duration: 900 });
  }, [focus]);

  useEffect(() => {
    const map = mapRef.current;
    if (!frame || !map || frame.points.length === 0) return;
    const go = () => {
      const lngs = frame.points.map((p) => p.lng);
      const lats = frame.points.map((p) => p.lat);
      const pad = paddingRef.current ?? { top: 0, bottom: 0, left: 0, right: 0 };
      // Room for the pins themselves (they stand above their point) on top of the overlays.
      map.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: { top: pad.top + 70, bottom: pad.bottom + 40, left: pad.left + 50, right: pad.right + 50 }, maxZoom: frame.points.length === 1 ? 15.3 : 16, duration: 1100 }
      );
    };
    if (map.loaded()) go();
    else map.once("load", go);
  }, [frame]);

  return <div ref={container} className="h-full w-full" />;
}
