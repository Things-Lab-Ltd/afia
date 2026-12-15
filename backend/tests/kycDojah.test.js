// Checks the real Dojah adapter against a fake Dojah server shaped like docs.dojah.io.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
test("dojah adapter speaks Dojah's documented API", async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    seen.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), appId: req.headers.appid, auth: req.headers.authorization });
    const send = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    if (u.pathname === "/api/v1/kyc/nin") return u.searchParams.get("nin") === "70123456789" ? send(200, { entity: { first_name: "John", last_name: "Doe" } }) : send(404, { error: "not found" });
    if (u.pathname === "/api/v1/kyc/bvn") return u.searchParams.get("bvn") === "22222222222" ? send(200, { entity: { bvn: { value: "2*****22222", status: true }, first_name: { confidence_value: 100, status: true }, last_name: { confidence_value: 40, status: u.searchParams.get("last_name") === "Musa" } } }) : send(400, { error: "BVN not found" });
    if (u.pathname === "/api/v1/kyc/cac/basic") return u.searchParams.get("rc_number") === "1261103" && u.searchParams.get("company_type") === "COMPANY" ? send(200, { entity: { company_name: "ZZ LIMITED" } }) : send(404, {});
    if (u.pathname === "/402") return send(402, {});
    send(500, {});
  });
  await new Promise((r) => srv.listen(0, r));
  Object.assign(process.env, { KYC_PROVIDER: "dojah", DOJAH_APP_ID: "app1", DOJAH_SECRET_KEY: "sk1", DOJAH_BASE_URL: `http://127.0.0.1:${srv.address().port}/` });
  const { kycProvider } = require("../src/modules/payments/kycProvider");
  const p = kycProvider();
  assert.equal(p.name, "dojah");
  assert.deepEqual(await p.lookup({ kind: "NIN", number: "70123456789" }), { found: true, firstName: "John", lastName: "Doe", providerRef: null });
  assert.deepEqual(await p.lookup({ kind: "NIN", number: "70000000000" }), { found: false });
  assert.equal((await p.lookup({ kind: "BVN", number: "22222222222", firstName: "John", lastName: "Musa" })).nameMatched, true);
  assert.equal((await p.lookup({ kind: "BVN", number: "22222222222", firstName: "John", lastName: "Okafor" })).nameMatched, false);
  assert.deepEqual(await p.lookup({ kind: "BVN", number: "11111111111", firstName: "a", lastName: "b" }), { found: false });
  assert.equal((await p.lookup({ kind: "CAC", number: "1261103", companyType: "COMPANY" })).businessName, "ZZ LIMITED");
  assert.deepEqual(await p.lookup({ kind: "CAC", number: "1261103", companyType: "BUSINESS_NAME" }), { found: false });
  assert.deepEqual(seen[2].q, { bvn: "22222222222", first_name: "John", last_name: "Musa" });
  assert.equal(seen[0].appId, "app1"); assert.equal(seen[0].auth, "sk1", "raw secret, no Bearer");
  srv.close();
});
