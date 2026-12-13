const crypto = require("node:crypto");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const KEYLEN = 32;
// N=2^14 keeps a check around 30–50 ms; PIN guessing is mostly stopped by the lockouts anyway.
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// "scrypt$<salt>$<hash>", both base64url.
const hashPin = async (pin) => {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pin, salt, KEYLEN, PARAMS);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
};

// Runs a full scrypt even with no stored hash, so a missing PIN takes as long as a wrong one.
const DUMMY = `scrypt$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(KEYLEN).toString("base64url")}`;
const verifyPin = async (pin, stored) => {
  const [scheme, salt, hash] = (stored || DUMMY).split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(pin, Buffer.from(salt, "base64url"), expected.length, PARAMS);
  return Boolean(stored) && crypto.timingSafeEqual(actual, expected);
};

// Random device secrets are long enough that a fast hash is safe for lookup.
const newSecret = () => crypto.randomBytes(32).toString("base64url");
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("base64url");

module.exports = { hashPin, verifyPin, newSecret, sha256 };
