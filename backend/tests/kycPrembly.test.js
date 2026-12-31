// Checks the real Prembly adapter against a fake Prembly server shaped like docs.prembly.com.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

test("prembly adapter speaks Prembly's documented API", async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      seen.push({ method: req.method, path: req.url, body, key: req.headers["x-api-key"] });
      const send = (code, json) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(json)); };
      const none = () => send(200, { status: false, response_code: "01", detail: "No record found" });
      if (req.url === "/api/v1/verification/api/nin/")
        return body.number_nin === "70123456789" ? send(200, { status: true, response_code: "00", data: { firstname: "John", surname: "Doe" }, verification: { status: "VERIFIED", reference: "ref-nin" } }) : none();
      if (req.url === "/api/v1/verification/api/bvn_basic/") {
        if (body.number === "22222222222") return send(200, { status: true, response_code: "00", bvn_data: { firstName: "John", lastName: "Musa" }, verification: { reference: "ref-bvn" } });
        if (body.number === "33333333333") return send(200, { status: true, response_code: "00", data: { bvn: "33333333333" } });
        if (body.number === "44444444444") return send(200, { status: false, response_code: "02", detail: "Source unavailable" });
        if (body.number === "55555555555") return send(400, { status: false, response_code: "04", detail: "Insufficient balance" });
        return none();
      }
      if (req.url === "/api/v1/verification/api/cac_advance/")
        return body.rc_number === "1261103" && body.company_type === "RC" ? send(200, { status: true, response_code: "00", data: { company_name: "ZZ LIMITED" }, verification: { reference: "ref-cac" } }) : none();
      send(500, {});
    });
  });
  await new Promise((r) => srv.listen(0, r));
  const before = { ...process.env };
  Object.assign(process.env, { KYC_PROVIDER: "", PREMBLY_API_KEY: "live_sk_abc", PREMBLY_BASE_URL: `http://127.0.0.1:${srv.address().port}/`, NODE_ENV: "test" });
  delete require.cache[require.resolve("../src/modules/payments/kycProvider")];
  const { kycProvider, sandboxKey } = require("../src/modules/payments/kycProvider");
  try {
    const p = kycProvider();
    assert.equal(p.name, "prembly");
    assert.equal(sandboxKey(), false);
    assert.deepEqual(await p.lookup({ kind: "NIN", number: "70123456789" }), { found: true, firstName: "John", lastName: "Doe", providerRef: "ref-nin" });
    assert.deepEqual(await p.lookup({ kind: "NIN", number: "70000000000" }), { found: false });
    assert.deepEqual(await p.lookup({ kind: "BVN", number: "22222222222" }), { found: true, firstName: "John", lastName: "Musa", providerRef: "ref-bvn" });
    // Found but no names: the service sends it to Afia by hand.
    assert.deepEqual(await p.lookup({ kind: "BVN", number: "33333333333" }), { found: true, firstName: null, lastName: null, providerRef: null });
    assert.deepEqual(await p.lookup({ kind: "BVN", number: "11111111111" }), { found: false });
    await assert.rejects(p.lookup({ kind: "BVN", number: "44444444444" }), /aren't answering/);
    await assert.rejects(p.lookup({ kind: "BVN", number: "55555555555" }), /had a problem/);
    assert.equal((await p.lookup({ kind: "CAC", number: "1261103", companyType: "COMPANY" })).businessName, "ZZ LIMITED");
    assert.deepEqual(await p.lookup({ kind: "CAC", number: "1261103", companyType: "BUSINESS_NAME" }), { found: false });
    assert.equal(seen[0].method, "POST");
    assert.equal(seen[0].key, "live_sk_abc");
    assert.equal(seen.find((s) => s.path.includes("cac")).body.company_type, "RC");

    // Production: a sandbox key never decides real sellers, and no fingerprint secret means manual.
    process.env.NODE_ENV = "production";
    process.env.KYC_HASH_SECRET = "h";
    assert.equal(kycProvider().name, "prembly");
    process.env.PREMBLY_API_KEY = "test_sk_abc";
    assert.equal(kycProvider(), null);
    process.env.PREMBLY_ALLOW_SANDBOX = "1";
    assert.equal(kycProvider().name, "prembly");
    process.env.PREMBLY_API_KEY = "live_sk_abc";
    delete process.env.KYC_HASH_SECRET;
    assert.equal(kycProvider(), null);
  } finally {
    for (const k of ["KYC_PROVIDER", "PREMBLY_API_KEY", "PREMBLY_BASE_URL", "NODE_ENV", "KYC_HASH_SECRET", "PREMBLY_ALLOW_SANDBOX"]) {
      if (before[k] === undefined) delete process.env[k];
      else process.env[k] = before[k];
    }
    srv.close();
  }
});
