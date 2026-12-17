import type { ExpressionSpecification, StyleSpecification } from "maplibre-gl";

// Afia's own map style, drawn on OpenFreeMap's free OpenStreetMap vector tiles (OpenMapTiles schema).
// The point is that people can find their way: in Enugu, directions are given by landmarks ("after
// the First Bank, opposite the church"), so banks, churches, hospitals, schools, filling stations and
// bus stops show with icons from city zoom, colour-coded by kind, and the rest fill in closer up.
// Set NEXT_PUBLIC_MAP_TILES to point at self-hosted or MapTiler tiles later.
const TILES = process.env.NEXT_PUBLIC_MAP_TILES || "https://tiles.openfreemap.org/planet";
const FONT = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
const SPRITE = "https://tiles.openfreemap.org/sprites/ofm_f384/ofm";

const C = {
  land: "#f3f3ee",
  residential: "#ecece5",
  market: "#f4ecdc",
  campus: "#ede8f1",
  hospital: "#f6e6e4",
  park: "#d3ebcd",
  wood: "#cfe5c6",
  water: "#a8d2ea",
  waterLabel: "#3f7a97",
  building: "#e3e1d9",
  buildingLine: "#d2cfc4",
  buildingTop: "#e8e6df",
  road: "#ffffff",
  roadCase: "#d9d7cf",
  major: "#fff5cf",
  majorCase: "#e9cb83",
  motorway: "#fde29a",
  motorwayCase: "#d9a94a",
  rail: "#c9c4b8",
  text: "#33362f",
  textSoft: "#6e7268",
  road_text: "#5b5e56",
  halo: "#ffffff",
};

// Landmark colours by kind, the way people scan a map: red for health, purple for worship, and so on.
const KIND: [string[], string][] = [
  [["hospital", "pharmacy", "doctors", "dentist"], "#b23b30"],
  [["place_of_worship", "religious_christian", "religious_muslim"], "#6a4f9c"],
  [["bank", "atm", "post"], "#2c6a9e"],
  [["school", "college", "library", "kindergarten"], "#8b6324"],
  [["restaurant", "fast_food", "cafe", "bar", "lodging", "ice_cream", "bakery"], "#c0601a"],
  [["bus", "fuel", "railway", "parking", "car"], "#3a64b0"],
  [["shop", "grocery", "clothing_store", "marketplace", "commercial", "furniture", "hardware", "mobile_phone"], "#0f6647"],
];
const kindColor = ["match", ["get", "class"], ...KIND.flatMap(([classes, color]) => [classes, color]), "#5d6359"] as unknown as ExpressionSpecification;
const LANDMARK_CLASSES = KIND.flatMap(([classes]) => classes).concat(["police", "stadium", "park", "attraction", "museum", "cinema", "fire_station"]);
// Government offices: there are hundreds around the Secretariat, so they only show very close up.
const OFFICES = ["town_hall"];

const REGULAR = ["Noto Sans Regular"];
const BOLD = ["Noto Sans Bold"];
const ITALIC = ["Noto Sans Italic"];

const width = (stops: [number, number][]) => ["interpolate", ["exponential", 1.5], ["zoom"], ...stops.flat()] as unknown as number;
const isMinor = ["match", ["get", "class"], ["minor", "service", "track"], true, false];
const isMajor = ["match", ["get", "class"], ["primary", "secondary", "tertiary", "trunk"], true, false];

// One landmark layer per zoom band: only the most important (low rank) when zoomed out, all of them
// close up. Collision handling keeps them from piling on top of each other.
const landmarks = (id: string, minzoom: number, maxzoom: number, maxRank: number, classes = LANDMARK_CLASSES) => ({
  id,
  type: "symbol" as const,
  source: "omt",
  "source-layer": "poi",
  minzoom,
  maxzoom,
  filter: ["all", ["has", "name"], ["<=", ["get", "rank"], maxRank], ["match", ["get", "class"], classes, true, false]] as never,
  layout: {
    "symbol-sort-key": ["get", "rank"] as never,
    "icon-image": ["coalesce", ["image", ["get", "class"]], ["image", "dot_11"]] as never,
    "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.8, 17, 1] as never,
    "text-field": ["get", "name:latin"] as never,
    "text-font": REGULAR,
    "text-size": ["interpolate", ["linear"], ["zoom"], 13, 11, 17, 12.5] as never,
    "text-max-width": 9,
    "text-variable-anchor": ["left", "right", "top", "bottom"] as never,
    "text-radial-offset": 0.95,
    "text-justify": "auto" as const,
    "text-optional": true,
  },
  paint: { "text-color": kindColor, "text-halo-color": C.halo, "text-halo-width": 1.6, "icon-opacity": 0.9 },
});

export const AFIA_MAP_STYLE: StyleSpecification = {
  version: 8,
  name: "Afia",
  glyphs: FONT,
  sprite: SPRITE,
  sources: {
    omt: { type: "vector", url: TILES, attribution: '© <a href="https://openfreemap.org">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": C.land } },
    { id: "landuse-residential", type: "fill", source: "omt", "source-layer": "landuse", filter: ["match", ["get", "class"], ["residential", "neighbourhood", "suburb"], true, false], paint: { "fill-color": C.residential, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0.9, 16, 0.5] } },
    // Markets and shopping streets get a warm tint, so trading districts like Ogbete stand out.
    { id: "landuse-market", type: "fill", source: "omt", "source-layer": "landuse", filter: ["match", ["get", "class"], ["commercial", "retail"], true, false], paint: { "fill-color": C.market } },
    { id: "landuse-campus", type: "fill", source: "omt", "source-layer": "landuse", filter: ["match", ["get", "class"], ["school", "university", "college"], true, false], paint: { "fill-color": C.campus } },
    { id: "landuse-hospital", type: "fill", source: "omt", "source-layer": "landuse", filter: ["==", ["get", "class"], "hospital"], paint: { "fill-color": C.hospital } },
    { id: "wood", type: "fill", source: "omt", "source-layer": "landcover", filter: ["match", ["get", "class"], ["wood", "grass", "farmland"], true, false], paint: { "fill-color": C.wood, "fill-opacity": 0.6 } },
    { id: "park", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": C.park } },
    { id: "landuse-pitch", type: "fill", source: "omt", "source-layer": "landuse", filter: ["match", ["get", "class"], ["stadium", "pitch", "cemetery"], true, false], paint: { "fill-color": C.park, "fill-opacity": 0.8 } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": C.water } },
    { id: "waterway", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": C.water, "line-width": width([[10, 0.8], [18, 6]]) } },

    // Buildings first, under the roads, so streets read cleanly over dense blocks.
    { id: "building", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, maxzoom: 16.5, paint: { "fill-color": C.building, "fill-outline-color": C.buildingLine, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0, 14.6, 1] } },

    // Roads: casings first, then fills, so junctions join cleanly.
    { id: "road-minor-case", type: "line", source: "omt", "source-layer": "transportation", minzoom: 13, filter: isMinor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.roadCase, "line-width": width([[13, 1.6], [18, 20]]) } },
    { id: "road-major-case", type: "line", source: "omt", "source-layer": "transportation", filter: isMajor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.majorCase, "line-width": width([[8, 1.5], [18, 30]]) } },
    { id: "road-motorway-case", type: "line", source: "omt", "source-layer": "transportation", filter: ["==", ["get", "class"], "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.motorwayCase, "line-width": width([[6, 1.5], [18, 34]]) } },
    { id: "path", type: "line", source: "omt", "source-layer": "transportation", minzoom: 15, filter: ["==", ["get", "class"], "path"], paint: { "line-color": "#cfc8b6", "line-width": 1.2, "line-dasharray": [2, 1.5] } },
    { id: "rail", type: "line", source: "omt", "source-layer": "transportation", filter: ["match", ["get", "class"], ["rail", "transit"], true, false], paint: { "line-color": C.rail, "line-width": width([[10, 1], [18, 3]]), "line-dasharray": [3, 2] } },
    { id: "road-minor", type: "line", source: "omt", "source-layer": "transportation", minzoom: 12, filter: isMinor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.road, "line-width": width([[12, 0.7], [18, 17]]) } },
    { id: "road-major", type: "line", source: "omt", "source-layer": "transportation", filter: isMajor as never, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.major, "line-width": width([[8, 0.8], [18, 26]]) } },
    { id: "road-motorway", type: "line", source: "omt", "source-layer": "transportation", filter: ["==", ["get", "class"], "motorway"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": C.motorway, "line-width": width([[6, 0.8], [18, 30]]) } },

    // Rising into 3D when zoomed in close (tilt the map to see them).
    {
      id: "building-3d",
      type: "fill-extrusion",
      source: "omt",
      "source-layer": "building",
      minzoom: 16.5,
      paint: {
        "fill-extrusion-color": C.buildingTop,
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.85,
      },
    },

    { id: "boundary", type: "line", source: "omt", "source-layer": "boundary", filter: ["<=", ["get", "admin_level"], 4], paint: { "line-color": "#c4bcab", "line-width": 1, "line-dasharray": [3, 2] } },

    // Labels
    { id: "water-name", type: "symbol", source: "omt", "source-layer": "water_name", layout: { "text-field": ["get", "name:latin"], "text-font": ITALIC, "text-size": 12 }, paint: { "text-color": C.waterLabel, "text-halo-color": C.halo, "text-halo-width": 1 } },
    {
      id: "road-name-major",
      type: "symbol",
      source: "omt",
      "source-layer": "transportation_name",
      minzoom: 12.5,
      filter: isMajor as never,
      layout: { "symbol-placement": "line", "text-field": ["get", "name:latin"], "text-font": BOLD, "text-size": ["interpolate", ["linear"], ["zoom"], 12.5, 10, 18, 13.5], "text-max-angle": 30, "symbol-spacing": 320 },
      paint: { "text-color": C.road_text, "text-halo-color": C.halo, "text-halo-width": 1.8 },
    },
    {
      id: "road-name",
      type: "symbol",
      source: "omt",
      "source-layer": "transportation_name",
      minzoom: 14.5,
      filter: ["!", isMajor] as never,
      layout: { "symbol-placement": "line", "text-field": ["get", "name:latin"], "text-font": REGULAR, "text-size": ["interpolate", ["linear"], ["zoom"], 14.5, 10, 18, 12.5], "text-max-angle": 30 },
      paint: { "text-color": C.textSoft, "text-halo-color": C.halo, "text-halo-width": 1.5 },
    },
    landmarks("landmark-major", 13, 15, 6),
    landmarks("landmark", 15, 24, 60),
    landmarks("landmark-office", 16.5, 24, 60, OFFICES),
    {
      id: "place-minor",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      filter: ["match", ["get", "class"], ["suburb", "neighbourhood", "quarter", "village", "hamlet"], true, false],
      minzoom: 11,
      layout: { "text-field": ["get", "name:latin"], "text-font": BOLD, "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10.5, 16, 14], "text-transform": "uppercase", "text-letter-spacing": 0.1, "text-max-width": 8 },
      paint: { "text-color": "#7b7f74", "text-halo-color": C.halo, "text-halo-width": 2 },
    },
    {
      id: "place-major",
      type: "symbol",
      source: "omt",
      "source-layer": "place",
      filter: ["match", ["get", "class"], ["city", "town"], true, false],
      layout: { "text-field": ["get", "name:latin"], "text-font": BOLD, "text-size": ["interpolate", ["linear"], ["zoom"], 6, 13, 14, 20] },
      paint: { "text-color": C.text, "text-halo-color": C.halo, "text-halo-width": 2.2 },
    },
  ],
};
