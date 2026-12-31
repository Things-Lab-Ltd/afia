const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const prisma = require("../src/config/prismaClient");
const { startServer } = require("./helpers");
const { signAccessToken } = require("../src/modules/auth/token.service");
const google = require("../src/modules/auth/google");
const { hashEmailCode } = require("../src/modules/auth/emailCode.service");
const { hashCode } = require("../src/modules/auth/otp.service");
// Phone login is off by default; these tests cover it for the day it is switched back on.
process.env.PHONE_LOGIN = "on";
const { hashPassword, verifyPassword, needsRehash, passwordProblem } = require("../src/modules/auth/password");

// Own emails and phones: test files run in parallel and each cleans up its own users.
const EMAILS = ["zz-auth-a@example.com", "zz-auth-b@example.com", "zz-auth-c@example.com"];
const PHONES = ["+2348000099961", "+2348000099962"];

const cleanup = async () => {
  const users = await prisma.user.findMany({ where: { OR: [{ email: { in: EMAILS } }, { phone: { in: PHONES } }, { googleId: { startsWith: "zz-google-" } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const shopIds = (await prisma.shop.findMany({ where: { ownerId: { in: ids } }, select: { id: true } })).map((s) => s.id);
  await prisma.activityLog.deleteMany({ where: { shopId: { in: shopIds } } }).catch(() => {});
  await prisma.invoice.deleteMany({ where: { shopId: { in: shopIds } } });
  await prisma.shop.deleteMany({ where: { id: { in: shopIds } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.emailCode.deleteMany({ where: { email: { in: EMAILS } } });
  await prisma.otpCode.deleteMany({ where: { phone: { in: PHONES } } });
};

const ready = async (t) => {
  try {
    await prisma.$queryRaw`SELECT 1 FROM "EmailCode" LIMIT 1`;
    return true;
  } catch {
    t.skip("database with migrations not available");
    return false;
  }
};

const setup = async (t) => {
  await cleanup();
  await prisma.rateLimitBucket.deleteMany({});
  const server = await startServer();
  const realVerify = google.verify;
  t.after(async () => {
    google.verify = realVerify;
    await server.close();
    await cleanup();
  });
  const call = async (method, path, body, token) => {
    const res = await fetch(`${server.base}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { server, call };
};

// Put a known code in place of the last one sent (the real one only goes to the console).
const knownEmailCode = async (email, purpose) => {
  await prisma.emailCode.updateMany({ where: { email, purpose, consumedAt: null }, data: { codeHash: hashEmailCode(email, purpose, "123456") } });
  return "123456";
};

test("passwords: scrypt hashes, checks and plain-language rules", async () => {
  const h = await hashPassword("a long sentence i remember");
  assert.match(h, /^scrypt\$15\$8\$3\$/);
  assert.equal(await verifyPassword("a long sentence i remember", h), true);
  assert.equal(await verifyPassword("a long sentence i rememberX", h), false);
  assert.equal(needsRehash(h), false);
  assert.equal(needsRehash("scrypt$14$8$1$abc$def"), true);
  assert.match(passwordProblem("short"), /at least 8/);
  assert.match(passwordProblem("password123"), /too easy/);
  assert.match(passwordProblem("aaaaaaaaaa"), /too easy/);
  assert.match(passwordProblem("chiomaokafor!!", { email: "chiomaokafor@gmail.com" }), /email/);
  assert.equal(passwordProblem("mama put sells the best rice"), null);
});

test("email + password: sign up, log in, wrong details, one account per email", async (t) => {
  if (!(await ready(t))) return;
  const { call } = await setup(t);
  const weak = await call("POST", "/auth/signup", { email: EMAILS[0], password: "12345678" });
  assert.equal(weak.status, 400);
  assert.match(weak.body.message, /too easy/);

  // Signing up only sends a code: no session, no account, until the code is entered.
  const started = await call("POST", "/auth/signup", { email: `  ${EMAILS[0].toUpperCase()} `, password: "plantain and egg sauce", name: "Ada" });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  assert.ok(!started.body.accessToken);
  assert.equal(await prisma.user.count({ where: { email: EMAILS[0] } }), 0);
  assert.equal((await call("POST", "/auth/password/login", { email: EMAILS[0], password: "plantain and egg sauce" })).status, 401, "no account yet");
  assert.equal((await call("POST", "/auth/signup/verify", { email: EMAILS[0], code: "000000" })).status, 400);
  // A new code carries the same sign-up; only the newest code works.
  assert.equal((await call("POST", "/auth/signup/resend", { email: EMAILS[0] })).status, 200);
  assert.equal((await call("POST", "/auth/signup/resend", { email: "zz-nobody@example.com" })).status, 200, "same answer for unknown emails");
  assert.equal(await prisma.emailCode.count({ where: { email: EMAILS[0], pendingPasswordHash: { not: null } } }), 1, "one pending copy");
  const made = await call("POST", "/auth/signup/verify", { email: EMAILS[0], code: await knownEmailCode(EMAILS[0], "SIGNUP") });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.ok(made.body.accessToken);
  assert.deepEqual([made.body.user.email, made.body.user.phone, made.body.user.hasPassword, made.body.user.emailVerified, made.body.user.name], [EMAILS[0], null, true, true, "Ada"]);
  assert.ok(!("passwordHash" in made.body.user));
  assert.equal(await prisma.emailCode.count({ where: { email: EMAILS[0], pendingPasswordHash: { not: null } } }), 0, "pending password cleared");
  assert.equal((await call("POST", "/auth/signup", { email: EMAILS[0], password: "another good password" })).status, 409);

  const ok = await call("POST", "/auth/password/login", { email: EMAILS[0].toUpperCase(), password: "plantain and egg sauce" });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.accessToken);
  const wrong = await call("POST", "/auth/password/login", { email: EMAILS[0], password: "plantain and egg saucE" });
  const nobody = await call("POST", "/auth/password/login", { email: "zz-nobody@example.com", password: "plantain and egg sauce" });
  assert.deepEqual([wrong.status, nobody.status], [401, 401]);
  assert.equal(wrong.body.message, nobody.body.message, "same answer: doesn't reveal who has an account");
  const bad = await call("POST", "/auth/password/login", { email: "not-an-email", password: "x" });
  assert.equal(bad.status, 400);
  assert.match(bad.body.message, /valid email/);

  // The database refuses an account with no way to log in, and un-normalised emails.
  await assert.rejects(prisma.user.create({ data: { name: "Nobody" } }));
  await assert.rejects(prisma.user.create({ data: { email: "Zz-Auth-C@Example.com" } }));
});

test("Google: new account, and taking over an unconfirmed email signed up by someone else", async (t) => {
  if (!(await ready(t))) return;
  const { call } = await setup(t);
  google.verify = async (credential) => {
    const [sub, email, verified] = credential.split("|");
    return { sub, email, emailVerified: verified === "yes", name: "Google Person" };
  };
  const cred = (sub, email, verified = "yes") => `${sub}|${email}|${verified}`.padEnd(24, ".");

  // Someone signs up with B's email first and sets a password B doesn't know.
  const squatter = await prisma.user.create({ data: { email: EMAILS[1], passwordHash: await hashPassword("the squatters password") } });
  const squat = { body: { user: { id: squatter.id } } };
  const squatToken = signAccessToken(squatter);
  const g = await call("POST", "/auth/google", { credential: cred("zz-google-b", EMAILS[1]) });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.deepEqual([g.body.user.id, g.body.user.google, g.body.user.emailVerified, g.body.user.hasPassword, g.body.passwordRemoved], [squat.body.user.id, true, true, false, true]);
  assert.equal((await call("POST", "/auth/password/login", { email: EMAILS[1], password: "the squatters password" })).status, 401, "old password gone");
  assert.equal((await call("GET", "/auth/me", null, squatToken)).status, 401, "old sessions ended");
  // Next time, found by Google's id.
  assert.equal((await call("POST", "/auth/google", { credential: cred("zz-google-b", EMAILS[1]) })).body.user.id, squat.body.user.id);

  // A new person: account made, email confirmed, name from Google.
  const fresh = await call("POST", "/auth/google", { credential: cred("zz-google-c", EMAILS[2]) });
  assert.deepEqual([fresh.body.user.email, fresh.body.user.emailVerified, fresh.body.user.name, fresh.body.user.phone], [EMAILS[2], true, "Google Person", null]);
  // Google says the email isn't confirmed: refused.
  assert.equal((await call("POST", "/auth/google", { credential: cred("zz-google-x", "zz-x@example.com", "no") })).status, 400);
  // Can't connect a Google account that another Afia account uses.
  assert.equal((await call("POST", "/auth/me/google", { credential: cred("zz-google-b", EMAILS[1]) }, fresh.body.accessToken)).status, 409);
  // Can't disconnect Google when it's the only way in.
  assert.equal((await call("DELETE", "/auth/me/google", null, fresh.body.accessToken)).status, 400);
});

test("email codes, password reset, adding a phone, and no-phone accounts own no orders", async (t) => {
  if (!(await ready(t))) return;
  const { call } = await setup(t);
  assert.equal((await call("GET", "/auth/options")).body.emailCodes, true, "console mail in development");

  // Log in with an emailed code: makes the account, confirmed.
  assert.equal((await call("POST", "/auth/email/code", { email: EMAILS[0] })).status, 200);
  assert.equal((await call("POST", "/auth/email/verify", { email: EMAILS[0], code: "000000" })).status, 400);
  const code = await knownEmailCode(EMAILS[0], "LOGIN");
  const s = await call("POST", "/auth/email/verify", { email: EMAILS[0], code });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.deepEqual([s.body.user.emailVerified, s.body.user.hasPassword], [true, false]);
  assert.equal((await call("POST", "/auth/email/verify", { email: EMAILS[0], code })).status, 400, "a code works once");
  const token = s.body.accessToken;

  // Set a password, then reset it with an emailed code (other sessions end).
  assert.equal((await call("POST", "/auth/me/email-login", { email: EMAILS[0], password: "first good password" }, token)).status, 200);
  assert.equal((await call("PUT", "/auth/me/password", { currentPassword: "not it", password: "second good password" }, token)).status, 400);
  const forgot = await call("POST", "/auth/password/forgot", { email: "zz-nobody@example.com" });
  assert.equal(forgot.status, 200, "same answer for unknown emails");
  await call("POST", "/auth/password/forgot", { email: EMAILS[0] });
  const reset = await call("POST", "/auth/password/reset", { email: EMAILS[0], code: await knownEmailCode(EMAILS[0], "RESET_PASSWORD"), password: "brand new password" });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal((await call("GET", "/auth/me", null, token)).status, 401, "old session ended");
  const t2 = reset.body.accessToken;
  assert.equal((await call("POST", "/auth/password/login", { email: EMAILS[0], password: "brand new password" })).status, 200);

  // No phone: owns no orders, even walk-in sales that have no phone.
  const owner = await prisma.user.create({ data: { phone: PHONES[1], name: "Shop owner" } });
  const shop = (await call("POST", "/shops", { name: "Zz Auth Shop", phone: "08000099962", type: "ONLINE" }, signAccessToken(owner))).body.shop;
  const walkIn = await prisma.invoice.create({ data: { shopId: shop.id, number: 1, subtotalKobo: 1000, totalKobo: 1000, paidKobo: 1000, status: "PAID", paidAt: new Date(), publicToken: crypto.randomBytes(16).toString("hex"), createdById: owner.id } });
  const orders = (await call("GET", "/me/orders", null, t2)).body;
  assert.deepEqual([orders.orders.length, orders.needsPhone], [0, true]);
  assert.equal((await call("POST", "/me/reviews", { token: walkIn.publicToken, rating: 5 }, t2)).status, 404);
  assert.equal((await call("POST", "/me/disputes", { token: walkIn.publicToken, reason: "OTHER", message: "Never came at all" }, t2)).status, 404);

  // Add a phone with an SMS code. Someone else's number is refused.
  assert.equal((await call("POST", "/auth/me/phone/code", { phone: "08000099962" }, t2)).status, 409);
  assert.equal((await call("POST", "/auth/me/phone/code", { phone: "08000099961" }, t2)).status, 200);
  await prisma.otpCode.updateMany({ where: { phone: PHONES[0], consumedAt: null }, data: { codeHash: hashCode(PHONES[0], "654321") } });
  const withPhone = await call("POST", "/auth/me/phone", { phone: "08000099961", code: "654321" }, t2);
  assert.equal(withPhone.body.user.phone, PHONES[0]);
  // Now the same person logs in by phone too and lands on the same account.
  await prisma.otpCode.create({ data: { phone: PHONES[0], codeHash: hashCode(PHONES[0], "111111"), expiresAt: new Date(Date.now() + 60_000) } });
  const byPhone = await call("POST", "/auth/otp/verify", { phone: "08000099961", code: "111111" });
  assert.equal(byPhone.body.user.email, EMAILS[0]);
});

test("email sign-up: unconfirmed accounts must enter a code, and can't be squatted", async (t) => {
  if (!(await ready(t))) return;
  const { call } = await setup(t);

  // An older account whose email was never confirmed: the right password sends a code instead of logging in.
  const older = await prisma.user.create({ data: { email: EMAILS[0], passwordHash: await hashPassword("my own old password"), name: "Older" } });
  const olderToken = signAccessToken(older);
  const blocked = await call("POST", "/auth/password/login", { email: EMAILS[0], password: "my own old password" });
  assert.deepEqual([blocked.status, blocked.body.code, Boolean(blocked.body.accessToken)], [403, "EMAIL_UNVERIFIED", false]);
  assert.equal((await call("POST", "/auth/password/login", { email: EMAILS[0], password: "wrong password here" })).status, 401, "no code for a wrong password");
  const confirmed = await call("POST", "/auth/signup/verify", { email: EMAILS[0], code: await knownEmailCode(EMAILS[0], "SIGNUP") });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.deepEqual([confirmed.body.user.id, confirmed.body.user.emailVerified, confirmed.body.user.name], [older.id, true, "Older"]);
  assert.equal((await call("GET", "/auth/me", null, olderToken)).status, 200, "same password: their sessions carry on");
  assert.equal((await call("POST", "/auth/password/login", { email: EMAILS[0], password: "my own old password" })).status, 200);

  // Someone's unconfirmed email-only account: the email's owner signs up and takes it, with a new password.
  const squatter = await prisma.user.create({ data: { email: EMAILS[1], passwordHash: await hashPassword("the squatters password") } });
  assert.equal((await call("POST", "/auth/signup", { email: EMAILS[1], password: "the real owners password" })).status, 202);
  const owner = await call("POST", "/auth/signup/verify", { email: EMAILS[1], code: await knownEmailCode(EMAILS[1], "SIGNUP") });
  assert.equal(owner.body.user.id, squatter.id);
  assert.equal((await call("GET", "/auth/me", null, signAccessToken(squatter))).status, 401, "squatter's sessions ended");
  assert.equal((await call("POST", "/auth/password/login", { email: EMAILS[1], password: "the squatters password" })).status, 401);
  assert.equal((await call("POST", "/auth/password/login", { email: EMAILS[1], password: "the real owners password" })).status, 200);

  // A phone account that listed someone else's email (a typo, never confirmed): it keeps its owner and
  // loses the email; the email's owner gets a new account.
  const phoneUser = await prisma.user.create({ data: { phone: PHONES[0], email: EMAILS[2], passwordHash: await hashPassword("phone users password") } });
  assert.equal((await call("POST", "/auth/signup", { email: EMAILS[2], password: "email owners password" })).status, 202);
  const fresh = await call("POST", "/auth/signup/verify", { email: EMAILS[2], code: await knownEmailCode(EMAILS[2], "SIGNUP") });
  assert.notEqual(fresh.body.user.id, phoneUser.id);
  assert.deepEqual([fresh.body.user.email, fresh.body.user.phone], [EMAILS[2], null]);
  const kept = await prisma.user.findUnique({ where: { id: phoneUser.id } });
  assert.deepEqual([kept.phone, kept.email, kept.passwordHash], [PHONES[0], null, null]);
  assert.equal((await call("GET", "/auth/me", null, signAccessToken(kept))).status, 200, "phone owner still signed in");
});

test("security emails: sent to the confirmed email on account changes, never to unconfirmed ones", async (t) => {
  if (!(await ready(t))) return;
  const { call } = await setup(t);
  const sent = [];
  const realLog = console.log;
  console.log = (...args) => {
    const m = typeof args[0] === "string" && args[0].match(/^\[email\] to (\S+): ([^\n]+)/);
    if (m) sent.push({ to: m[1], subject: m[2], text: args[0] });
    else realLog(...args);
  };
  t.after(() => (console.log = realLog));
  const subjects = (to) => sent.filter((m) => m.to === to).map((m) => m.subject);
  google.verify = async (credential) => ({ sub: credential.split("|")[0], email: EMAILS[0], emailVerified: true, name: "G" });

  const me = await prisma.user.create({ data: { email: EMAILS[0], emailVerifiedAt: new Date(), passwordHash: await hashPassword("first good password"), phone: PHONES[1] } });
  let token = signAccessToken(me);

  // Password changed.
  const changed = await call("PUT", "/auth/me/password", { currentPassword: "first good password", password: "second good password" }, token);
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  token = changed.body.accessToken;
  assert.match(sent.at(-1).text, /password was changed[\s\S]*Nigeria time[\s\S]*Forgot password/);

  // Google connected (once), then disconnected.
  assert.equal((await call("POST", "/auth/me/google", { credential: "zz-google-s|x".padEnd(24, ".") }, token)).status, 200);
  assert.equal((await call("POST", "/auth/me/google", { credential: "zz-google-s|x".padEnd(24, ".") }, token)).status, 200);
  assert.equal((await call("DELETE", "/auth/me/google", null, token)).status, 200);

  // Phone number changed (the code proves the new number).
  assert.equal((await call("POST", "/auth/me/phone/code", { phone: "08000099961" }, token)).status, 200);
  await prisma.otpCode.updateMany({ where: { phone: PHONES[0], consumedAt: null }, data: { codeHash: hashCode(PHONES[0], "654321") } });
  assert.equal((await call("POST", "/auth/me/phone", { phone: "08000099961", code: "654321" }, token)).status, 200);
  assert.match(sent.at(-1).text, /ending 9961/);

  // Password reset by code.
  await call("POST", "/auth/password/forgot", { email: EMAILS[0] });
  const reset = await call("POST", "/auth/password/reset", { email: EMAILS[0], code: await knownEmailCode(EMAILS[0], "RESET_PASSWORD"), password: "third good password" });
  token = reset.body.accessToken;

  // Logged out everywhere.
  assert.equal((await call("POST", "/auth/logout-all", null, token)).status, 200);

  assert.deepEqual(
    subjects(EMAILS[0]).filter((s) => !/code|Reset your Afia password/i.test(s)),
    [
      "Your Afia password was changed",
      "Google sign-in was added to your Afia account",
      "Google sign-in was removed from your Afia account",
      "A phone number was added to your Afia account",
      "Your Afia password was reset",
      "You were logged out of Afia everywhere",
    ]
  );

  // Email changed: the old (confirmed) address is told, with the new one partly hidden.
  token = signAccessToken(await prisma.user.findUnique({ where: { id: me.id } }));
  assert.equal((await call("PUT", "/auth/me/email", { email: EMAILS[1], currentPassword: "third good password" }, token)).status, 200);
  const notice = sent.find((m) => m.to === EMAILS[0] && /email on your Afia account was changed/.test(m.subject));
  assert.ok(notice);
  assert.match(notice.text, /zz\*+@example\.com/);
  assert.ok(!notice.text.includes(EMAILS[1]), "new address not shown in full");

  // The new address isn't confirmed yet: no account news goes to it.
  token = signAccessToken(await prisma.user.findUnique({ where: { id: me.id } }));
  assert.equal((await call("POST", "/auth/logout-all", null, token)).status, 200);
  assert.deepEqual(subjects(EMAILS[1]).filter((s) => !/^Confirm your email/.test(s)), [], "only the confirm-code email");

  // Someone set a password on an email they don't own; the owner confirms it: told the old password is gone.
  await prisma.user.create({ data: { email: EMAILS[2], passwordHash: await hashPassword("the squatters password") } });
  await call("POST", "/auth/email/code", { email: EMAILS[2] });
  assert.equal((await call("POST", "/auth/email/verify", { email: EMAILS[2], code: await knownEmailCode(EMAILS[2], "LOGIN") })).status, 200);
  assert.ok(subjects(EMAILS[2]).includes("Your Afia email is confirmed"));
});
