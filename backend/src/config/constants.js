// Nigeria's bounding box, padded slightly so shops on the border are accepted.
const NIGERIA_BOUNDS = { minLat: 4.0, maxLat: 14.0, minLng: 2.6, maxLng: 14.75 };

// Where the map starts when the buyer's location is unknown: Okpara Square, Enugu, where Afia started.
const ENUGU_CENTER = { lat: 6.4413, lng: 7.4988 };

// Search radius options in metres; "all" covers the whole country.
const SEARCH_RADII = { 1: 1000, 3: 3000, 5: 5000, 10: 10000, all: 1500000 };
const DEFAULT_RADIUS_KM = 5;

const OTP = {
  length: 6,
  ttlMinutes: 5,
  maxSendsPerHour: 5,
  maxAttempts: 5,
};

const TOKENS = {
  accessTtl: "15m",
  // PIN sessions on a shared shop phone.
  deviceAccessTtl: "15m",
  refreshTtlDays: 30,
};

const UPLOADS = {
  maxImagesPerProduct: 5,
  maxFileBytes: 8 * 1024 * 1024,
  maxImageWidth: 1280,
};

const MAP_RESULT_LIMIT = 500;
const SEARCH_RESULT_LIMIT = 50;

module.exports = {
  NIGERIA_BOUNDS,
  ENUGU_CENTER,
  SEARCH_RADII,
  DEFAULT_RADIUS_KM,
  OTP,
  TOKENS,
  UPLOADS,
  MAP_RESULT_LIMIT,
  SEARCH_RESULT_LIMIT,
};
