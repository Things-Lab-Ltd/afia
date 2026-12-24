const test = require("node:test");
const assert = require("node:assert/strict");
const { smsAvailable, sendSms } = require("../src/modules/auth/sms.service");

// Phone login is only offered when texts really go out: never the console in production.
const withEnv = async (env, fn) => {
  const saved = { NODE_ENV: process.env.NODE_ENV, SMS_PROVIDER: process.env.SMS_PROVIDER, TERMII_API_KEY: process.env.TERMII_API_KEY };
  Object.assign(process.env, env);
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k];
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
};

test("SMS is off in production without Termii, even if SMS_PROVIDER=console", async () => {
  await withEnv({ NODE_ENV: "production", SMS_PROVIDER: undefined }, async () => {
    assert.equal(smsAvailable(), false);
    await assert.rejects(sendSms("+2348000000000", "hi"), /SMS is off/);
  });
  await withEnv({ NODE_ENV: "production", SMS_PROVIDER: "console" }, () => assert.equal(smsAvailable(), false));
  await withEnv({ NODE_ENV: "production", SMS_PROVIDER: "termii", TERMII_API_KEY: undefined }, () => assert.equal(smsAvailable(), false));
});

test("SMS is on with Termii configured, or the console outside production", async () => {
  await withEnv({ NODE_ENV: "production", SMS_PROVIDER: "termii", TERMII_API_KEY: "k" }, () => assert.equal(smsAvailable(), true));
  await withEnv({ NODE_ENV: "development", SMS_PROVIDER: undefined }, () => assert.equal(smsAvailable(), true));
});
