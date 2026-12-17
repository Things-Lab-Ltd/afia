const { NIGERIA_BOUNDS, SEARCH_RADII, DEFAULT_RADIUS_KM } = require("../config/constants");

const isInNigeria = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= NIGERIA_BOUNDS.minLat &&
  lat <= NIGERIA_BOUNDS.maxLat &&
  lng >= NIGERIA_BOUNDS.minLng &&
  lng <= NIGERIA_BOUNDS.maxLng;

// bbox query param: "minLng,minLat,maxLng,maxLat" (MapLibre's getBounds().toArray().flat() order).
const parseBbox = (value) => {
  if (typeof value !== "string") return null;
  const parts = value.split(",").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [minLng, minLat, maxLng, maxLat] = parts;
  if (minLng >= maxLng || minLat >= maxLat) return null;
  if (minLat < -90 || maxLat > 90 || minLng < -180 || maxLng > 180) return null;
  return { minLng, minLat, maxLng, maxLat };
};

const radiusToMeters = (value) => {
  const key = value === undefined || value === "" ? String(DEFAULT_RADIUS_KM) : String(value);
  return SEARCH_RADII[key] ?? null;
};

// Straight-line distance in metres (haversine). Good to a few metres at city scale.
const distanceMeters = (lat1, lng1, lat2, lng2) => {
  const R = 6_371_000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
};

module.exports = { isInNigeria, parseBbox, radiusToMeters, distanceMeters };
