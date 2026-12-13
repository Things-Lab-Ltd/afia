const test = require("node:test");
const assert = require("node:assert/strict");
const { isInEnugu, parseBbox, radiusToMeters } = require("../src/utils/geo");
const { escapeLike } = require("../src/modules/discovery/discovery.service");

test("Enugu locations are inside the bounds", () => {
  assert.equal(isInEnugu(6.4413, 7.4988), true); // Okpara Square
  assert.equal(isInEnugu(6.8636, 7.3958), true); // Nsukka
});

test("places outside Enugu State are rejected", () => {
  assert.equal(isInEnugu(6.5244, 3.3792), false); // Lagos
  assert.equal(isInEnugu(9.0765, 7.3986), false); // Abuja
  assert.equal(isInEnugu(NaN, 7.5), false);
});

test("parses a MapLibre bbox string", () => {
  assert.deepEqual(parseBbox("7.45,6.40,7.55,6.50"), { minLng: 7.45, minLat: 6.4, maxLng: 7.55, maxLat: 6.5 });
});

test("rejects malformed or inverted bboxes", () => {
  for (const bad of ["7.45,6.40,7.55", "a,b,c,d", "7.55,6.40,7.45,6.50", "7.45,6.50,7.55,6.40", "0,-91,1,1", undefined]) {
    assert.equal(parseBbox(bad), null, String(bad));
  }
});

test("maps radius options to metres, defaulting to 5 km", () => {
  assert.equal(radiusToMeters(undefined), 5000);
  assert.equal(radiusToMeters("1"), 1000);
  assert.equal(radiusToMeters("all"), 150000);
  assert.equal(radiusToMeters("7"), null);
});

test("escapes LIKE wildcards in search terms", () => {
  assert.equal(escapeLike("50% off_now\\"), "50\\% off\\_now\\\\");
});
