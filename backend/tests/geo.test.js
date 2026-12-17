const test = require("node:test");
const assert = require("node:assert/strict");
const { isInNigeria, parseBbox, radiusToMeters } = require("../src/utils/geo");
const { guessState } = require("../src/utils/states");
const { escapeLike } = require("../src/modules/discovery/discovery.service");

test("places across Nigeria are inside the bounds", () => {
  assert.equal(isInNigeria(6.4413, 7.4988), true); // Okpara Square, Enugu
  assert.equal(isInNigeria(6.5244, 3.3792), true); // Lagos
  assert.equal(isInNigeria(9.0765, 7.3986), true); // Abuja
  assert.equal(isInNigeria(13.0059, 5.2476), true); // Sokoto
  assert.equal(isInNigeria(4.8156, 7.0498), true); // Port Harcourt
});

test("places outside Nigeria are rejected", () => {
  assert.equal(isInNigeria(5.6037, -0.187), false); // Accra
  assert.equal(isInNigeria(51.5072, -0.1276), false); // London
  assert.equal(isInNigeria(NaN, 7.5), false);
});

test("guesses a shop's state from its pin", () => {
  assert.equal(guessState(6.4413, 7.4988), "Enugu");
  assert.equal(guessState(6.8636, 7.3958), "Enugu"); // Nsukka
  assert.equal(guessState(6.6018, 3.3515), "Lagos"); // Ikeja
  assert.equal(guessState(9.0579, 7.4951), "FCT"); // Wuse, Abuja
  assert.equal(guessState(12.0022, 8.592), "Kano");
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
  assert.equal(radiusToMeters("all"), 1500000);
  assert.equal(radiusToMeters("7"), null);
});

test("escapes LIKE wildcards in search terms", () => {
  assert.equal(escapeLike("50% off_now\\"), "50\\% off\\_now\\\\");
});
