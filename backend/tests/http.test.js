const { startServer } = require("./helpers");
const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

// These requests are all rejected before any database call, so no database is needed.
let server;
test.before(async () => {
  server = await startServer();
});
test.after(() => server.close());

const call = (path, options = {}) =>
  fetch(`${server.base}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });

test("health check responds", async () => {
  const res = await call("/api/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, phoneAlerts: false, staysAwake: false });
});

test("unknown routes return JSON 404", async () => {
  const res = await call("/api/nope");
  assert.equal(res.status, 404);
  assert.equal((await res.json()).message, "Not found");
});

test("phone login is off unless PHONE_LOGIN=on: the routes refuse and options say so", async () => {
  const saved = process.env.PHONE_LOGIN;
  delete process.env.PHONE_LOGIN;
  try {
    for (const path of ["/api/auth/otp/request", "/api/auth/otp/verify", "/api/auth/me/phone/code", "/api/auth/me/phone"]) {
      const res = await call(path, { method: "POST", body: JSON.stringify({ phone: "08031234567", code: "123456" }) });
      assert.equal(res.status, 404, path);
      assert.equal((await res.json()).code, "PHONE_LOGIN_OFF", path);
    }
    assert.equal((await (await call("/api/auth/options")).json()).phoneCodes, false);
  } finally {
    if (saved !== undefined) process.env.PHONE_LOGIN = saved;
  }
});

test("OTP request rejects a bad phone number", async () => {
  process.env.PHONE_LOGIN = "on";
  const res = await call("/api/auth/otp/request", { method: "POST", body: JSON.stringify({ phone: "12345" }) });
  assert.equal(res.status, 400);
  assert.match((await res.json()).errors[0], /valid Nigerian mobile number/);
});

test("OTP verify rejects a code that isn't 6 digits", async () => {
  process.env.PHONE_LOGIN = "on";
  const res = await call("/api/auth/otp/verify", {
    method: "POST",
    body: JSON.stringify({ phone: "08031234567", code: "12ab" }),
  });
  assert.equal(res.status, 400);
});

test("malformed JSON gets a 400, not a 500", async () => {
  const res = await call("/api/auth/password/login", { method: "POST", body: "{bad" });
  assert.equal(res.status, 400);
});

test("owner routes need a token", async () => {
  for (const path of ["/api/shops", "/api/auth/me"]) {
    const res = await call(path);
    assert.equal(res.status, 401, path);
  }
});

test("owner routes reject a bad or wrong-type token", async () => {
  const refreshToken = jwt.sign({ sub: "u1", tv: 0, type: "refresh" }, process.env.JWT_SECRET);
  for (const token of ["garbage", refreshToken]) {
    const res = await call("/api/shops", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 401);
  }
});

test("refresh without a cookie is rejected", async () => {
  const res = await call("/api/auth/refresh", { method: "POST" });
  assert.equal(res.status, 401);
});

test("discovery validates its query", async () => {
  assert.equal((await call("/api/discover/map")).status, 400);
  assert.equal((await call("/api/discover/map?bbox=1,2,3")).status, 400);
  assert.equal((await call("/api/discover/search?q=a")).status, 400);
  assert.equal((await call("/api/discover/nearby?lat=6.4&lng=7.5&radius=2")).status, 400);
});

test("sales routes need a token", async () => {
  for (const path of ["/api/shops/x/summary", "/api/shops/x/invoices", "/api/shops/x/customers"]) {
    assert.equal((await call(path)).status, 401, path);
  }
});

test("form errors are plain words; field names go in a separate map", async () => {
  const res = await call("/api/public/shops/any-shop/orders", {
    method: "POST",
    body: JSON.stringify({ buyer: { name: "", phone: "12" }, fulfillment: "PICKUP", items: [], clientRef: "x" }),
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.ok(body.errors.includes("Enter your name"));
  assert.ok(body.errors.every((m) => !/buyer\.|^[a-z]+\.[a-z]+:|Invalid input|expected/.test(m)), body.errors.join(" | "));
  assert.equal(body.fields["buyer.name"], "Enter your name");
  assert.match(body.fields["buyer.phone"], /Nigerian phone number/);
  assert.equal(body.message, body.errors[0]);
});
