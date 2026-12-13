import type { StyleSpecification } from "maplibre-gl";

// Afia's own map style, drawn on OpenFreeMap's free OpenStreetMap vector tiles (OpenMapTiles schema).
// Warm and quiet so shop pins carry the colour; landmarks stay readable because that's how people in
// Enugu give directions. Set NEXT_PUBLIC_MAP_TILES to point at self-hosted or MapTiler tiles later.
const TILES = process.env.NEXT_PUBLIC_MAP_TILES || "https://tiles.openfreemap.org/planet";
const FONT = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

const C = {
  land: "#f4f1ea",
  landDeep: "#ece7dc",
  park: "#dcebd5",
  wood: "#d3e5cb",
  water: "#b9dcea",
  waterLabel: "#4a7f96",
  building: "#e6dfd2",
  buildingTop: "#ebe5da",
  buildingSide: "#d8cfbf",
  road: "#ffffff",
  roadCase: "#e1dacd",
  major: "#fff4d6",
  majorCase: "#ecd9a6",
  motorway: "#fde4a8",
  motorwayCase: "#e5c27a",
  rail: "#d2c9b8",
  text: "#4b463c",
  textSoft: "#8a8373",
  halo: "#fbfaf6",
  poi: "#7a7262",
};

const REGULAR = ["Noto Sans Regular"];
const BOLD = ["Noto Sans Bold"];
const ITALIC = ["Noto Sans Italic"];

const width = (stops: [number, number][]) => ["interpolate", ["exponential", 1.5], ["zoom"], ...stops.flat()] as unknown as number;
const isMinor = ["match", ["get", "class"], ["minor", "service", "track"], true, false];
const isMajor = ["match", ["get", "class"], ["primary", "secondary", "tertiary", "trunk"], true, false];

export const AFIA_MAP_STYLE: StyleSpecification = {
  version: 8,
  name: "Afia",
  glyphs: FONT,
  sources: {
    omt: { type: "vector", url: TILES, attribution: '© <a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": C.land } },
    {
      id: "landuse",
      type: "fill",
      source: "omt",
      "source-layer": "landuse",
      filter: ["match", ["get", "class"], ["residential", "commercial", "retail", "industrial"], true, false],
      paint: { "fill-color": C.landDeep, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 15, 0.3] },
    },
    {
      id: "landuse-campus",
      type: "fill",
      source: "omt",
      "source-layer": "landuse",
      filter: ["match", ["get", "class"], ["school", "university", "college", "hospital"], true, false],
      paint: { "fill-color": "#efe6f0", "fill-opacity": 0.7 },
    },
    { id: "wood", type: "fill", source: "omt", "source-layer": "landcover", filter: ["match", ["get", "class"], ["wood", "grass", "farmland"], true, false], paint: { "fill-color": C.wood, "fill-opacity": 0.55 } },
    { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": C.park } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": C.water } },
    { id: "waterway", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": C.water, "line-width": width([[10, 0.8], [18, 6]]) } },

    // Roads: casings first, then fills, so junctions join cleanly.
    { id: "road-minor-case", type: "line", source: "omt", "source-layer": "transportation", minzoom: 13, filter: isMinor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.roadCase, "line-width": width([[13, 2], [18, 20]]) } },
    { id: "road-major-case", type: "line", source: "omt", "source-layer": "transportation", filter: isMajor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.majorCase, "line-width": width([[8, 1.5], [18, 30]]) } },
    { id: "road-motorway-case", type: "line", source: "omt", "source-layer": "transportation", filter: ["==", ["get", "class"], "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.motorwayCase, "line-width": width([[6, 1.5], [18, 34]]) } },
    { id: "path", type: "line", source: "omt", "source-layer": "transportation", minzoom: 15, filter: ["==", ["get", "class"], "path"], paint: { "line-color": "#d6ccb8", "line-width": 1.2, "line-dasharray": [2, 1.5] } },
    { id: "rail", type: "line", source: "omt", "source-layer": "transportation", filter: ["match", ["get", "class"], ["rail", "transit"], true, false], paint: { "line-color": C.rail, "line-width": width([[10, 1], [18, 3]]), "line-dasharray": [3, 2] } },
    { id: "road-minor", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: isMinor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.road, "line-width": width([[12, 0.8], [18, 17]]) } },
    { id: "road-major", type: "line", source: "omt", "source-layer": "transportation", filter: isMajor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.major, "line-width": width([[8, 0.8], [18, 26]]) } },
    { id: "road-motorway", type: "line", source: "omt", "source-layer": "transportation", filter: ["==", ["get", "class"], "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.motorway, "line-width": width([[6, 0.8], [18, 30]]) } },

    // Flat footprints, rising into 3D when zoomed in close (tilt the map to see them).
    { id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, maxzoom: 16, paint: { "fill-color": C.building, "fill-outline-color": C.buildingSide } },
    {
      id: "building-3d",
      type: "fill-extrusion",
      source: "omt",
      "source-layer": "building",
      minzoom: 16,
      paint: {
        "fill-extrusion-color": C.buildingTop,
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.85,
      },
    },

    { id: "boundary", type: "line", source: "omt", "source-layer": "boundary", filter: ["<=", ["get", "admin_level"], 4], paint: { "line-color": "#c9bfae", "line-width": 1, "line-dasharray": [3, 2] } },

    // Labels
    { id: "water-name", type: "symbol", source: "omt", "source-layer": "water_name", layout: { "text-field": ["get", "name:latin"], "text-font": ITALIC, "text-size": 12 }, paint: { "text-color": C.waterLabel, "text-halo-color": C.halo, "text-halo-width": 1 } },
    {
      id: "road-name",
      type: "symbol",
      source: "omt",
      "source-layer": "transportation_name",
      minzoom: 13,
      layout: { "symbol-placement": "line", "text-field": ["get", "name:latin"], "text-font": REGULAR, "text-size": ["interpolate", ["linear"], ["zoom"], 13, 10, 18, 13], "text-max-angle": 30 },
      paint: { "text-color": C.textSoft, "text-halo-color": C.halo, "text-halo-width": 1.5 },
    },
    {
      // Landmarks people navigate by: markets, banks, churches, schools, hospitals, filling stations.
      id: "landmark",
      type: "symbol",
      source: "omt",
      "source-layer": "poi",
      minzoom: 15,
      filter: [
        "all",
        ["<=", ["get", "rank"], 25],
        ["match", ["get", "class"], ["shop", "grocery", "bank", "place_of_worship", "school", "college", "hospital", "fuel", "marketplace", "lodging", "restaurant", "fast_food", "cafe", "town_hall", "police", "stadium", "attraction"], true, false],
      ],
      layout: { "text-field": ["get", "name:latin"], "text-font": REGULAR, "text-size": 11, "text-max-width": 8, "text-optional": true },
      paint: { "text-color": C.poi, "text-halo-color": C.halo, "text-halo-width": 1.5 },
    },
    {
      id: "place-minor",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      filter: ["match", ["get", "class"], ["suburb", "neighbourhood", "quarter", "village", "hamlet"], true, false],
      minzoom: 11,
      layout: { "text-field": ["get", "name:latin"], "text-font": BOLD, "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 16, 13], "text-transform": "uppercase", "text-letter-spacing": 0.08, "text-max-width": 8 },
      paint: { "text-color": C.textSoft, "text-halo-color": C.halo, "text-halo-width": 1.5 },
    },
    {
      id: "place-major",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      filter: ["match", ["get", "class"], ["city", "town"], true, false],
      layout: { "text-field": ["get", "name:latin"], "text-font": BOLD, "text-size": ["interpolate", ["linear"], ["zoom"], 6, 12, 14, 18] },
      paint: { "text-color": C.text, "text-halo-color": C.halo, "text-halo-width": 2 },
    },
  ],
};
