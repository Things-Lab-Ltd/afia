const crypto = require("crypto");
const { promisify } = require("util");

const scrypt = promisify(crypto.scrypt);

// scrypt, built into Node (no native add-on to build or patch). Settings are one of OWASP's
// recommended sets: N=2^15, r=8, p=3 (about 32 MB and ~100 ms a hash). They're written into every
// stored hash, so raising them later only needs this line: older hashes are upgraded at next login.
const PARAMS = { log2N: 15, r: 8, p: 3 };
const KEY_LENGTH = 32;
const SALT_BYTES = 16;
const maxmem = (log2N, r) => 128 * r * 2 ** log2N * 2;

const derive = (password, salt, { log2N, r, p }) => scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { N: 2 ** log2N, r, p, maxmem: maxmem(log2N, r) });

// Format: scrypt$<log2N>$<r>$<p>$<salt base64url>$<hash base64url>
const hashPassword = async (password) => {
  const salt = crypto.randomBytes(SALT_BYTES);
  const hash = await derive(password, salt, PARAMS);
  return ["scrypt", PARAMS.log2N, PARAMS.r, PARAMS.p, salt.toString("base64url"), hash.toString("base64url")].join("$");
};

const parse = (stored) => {
  const [kind, log2N, r, p, salt, hash] = String(stored).split("$");
  if (kind !== "scrypt" || !salt || !hash) return null;
  return { params: { log2N: Number(log2N), r: Number(r), p: Number(p) }, salt: Buffer.from(salt, "base64url"), hash: Buffer.from(hash, "base64url") };
};

const verifyPassword = async (password, stored) => {
  const parsed = parse(stored);
  if (!parsed) return false;
  const candidate = await derive(password, parsed.salt, parsed.params);
  return candidate.length === parsed.hash.length && crypto.timingSafeEqual(candidate, parsed.hash);
};

// True when the hash was made with older settings and should be redone (after a correct login).
const needsRehash = (stored) => {
  const parsed = parse(stored);
  return !parsed || parsed.params.log2N !== PARAMS.log2N || parsed.params.r !== PARAMS.r || parsed.params.p !== PARAMS.p;
};

// When there's no such account, still spend the same time, so response times don't reveal
// which emails have accounts.
let dummy;
const burnTime = async (password) => {
  dummy ??= hashPassword("not-a-real-password");
  await verifyPassword(password, await dummy);
};

// Passwords people reach for first. Not the whole breach list, but stops the worst ones.
const COMMON = new Set(
  "password password1 password123 passw0rd 12345678 123456789 1234567890 12341234 11111111 00000000 87654321 qwerty123 qwertyuiop 1q2w3e4r iloveyou princess sunshine football baseball welcome1 welcome123 admin123 letmein1 abc12345 abcd1234 nigeria1 nigeria123 lagos123 enugu123 jesus123 god12345 blessing 12345abc trustno1 monkey123 dragon123 master123 afia1234 password@1"
    .split(" ")
);

// What's wrong with a password, or null. Long passphrases are welcome; no forced symbols (NIST).
const passwordProblem = (password, { email } = {}) => {
  if (typeof password !== "string" || password.length < 8) return "Use at least 8 characters for your password";
  if (password.length > 128) return "Use at most 128 characters for your password";
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) return "That password is too easy to guess. Try a short sentence you'll remember";
  const local = email?.split("@")[0];
  if (local && local.length >= 4 && lower.includes(local.toLowerCase())) return "Don't use your email address in your password";
  return null;
};

module.exports = { hashPassword, verifyPassword, needsRehash, burnTime, passwordProblem };
