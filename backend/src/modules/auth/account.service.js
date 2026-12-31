const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { limit } = require("../../utils/rateLimit");
const { hashPassword, verifyPassword, needsRehash, burnTime, passwordProblem } = require("./password");
const { requestEmailCode, verifyEmailCode } = require("./emailCode.service");
const { requestOtp, verifyOtp } = require("./otp.service");
const { mailAvailable } = require("./mail.service");
const { phoneLoginOn } = require("./phoneLogin");
const google = require("./google");
const { linkInvites } = require("../members/member.service");
const { sendSecurityEmail } = require("./securityEmail");

const MINUTE = 60_000;
const WRONG_LOGIN = "That email and password don't match. Check them and try again.";

// What the app may know about the signed-in person. Never the password hash or Google's id.
const publicUser = (u) => ({
  id: u.id,
  phone: u.phone,
  contactPhone: u.contactPhone ?? null,
  email: u.email,
  emailVerified: Boolean(u.emailVerifiedAt),
  name: u.name,
  role: u.role,
  hasPassword: Boolean(u.passwordHash),
  google: Boolean(u.googleId),
});

const options = () => ({ google: google.available() ? { clientId: process.env.GOOGLE_CLIENT_ID } : null, emailCodes: mailAvailable(), phoneCodes: phoneLoginOn() });

const checkPassword = (password, email) => {
  const problem = passwordProblem(password, { email });
  if (problem) throw new AppError(400, problem, [problem], "WEAK_PASSWORD");
};

// Staff invites (by email, or older ones by phone) attach to the account on login.
const afterLogin = async (user) => {
  await linkInvites(user);
  return prisma.user.findUnique({ where: { id: user.id } });
};

const isUniqueClash = (err) => err?.code === "P2002";

// Someone has just PROVEN they own this email (Google, or a code sent to it). If an account with it
// exists but its email was never confirmed, anyone could have typed that address: the proven owner
// takes the account, its password is removed and every session on it ends. This stops "pre-account
// hijacking" (sign up with someone's email first, wait for them to use it).
const provenEmailAccount = async (email, extra = {}) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const existing = await prisma.user.findUnique({ where: { email } });
      if (!existing) {
        const user = await prisma.user.create({ data: { email, emailVerifiedAt: new Date(), ...extra } });
        return { user, passwordRemoved: false };
      }
      if (existing.emailVerifiedAt) {
        const user = Object.keys(extra).length ? await prisma.user.update({ where: { id: existing.id }, data: extra }) : existing;
        return { user, passwordRemoved: false };
      }
      const user = await prisma.user.update({
        where: { id: existing.id },
        data: { emailVerifiedAt: new Date(), passwordHash: null, tokenVersion: { increment: 1 }, ...extra },
      });
      return { user, passwordRemoved: Boolean(existing.passwordHash) };
    } catch (err) {
      // Two sign-ins for the same new email at once: the second finds the first's account.
      if (!isUniqueClash(err) || attempt) throw err;
    }
  }
};

// ---- Email + password ----

const DAY = 24 * 60 * MINUTE;
const MAIL_OFF_SIGNUP = "Signing up with email isn't available right now. Try again in a little while, or use Google.";

// A sign-up waits in its emailed code until the code is entered. Keeps only the newest pending copy
// per email, and clears any left more than a day ago (the sign-up has to start again after that).
const tidyPendingSignups = async (email) => {
  const newest = await prisma.emailCode.findFirst({ where: { email, purpose: "SIGNUP" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const clear = { pendingPasswordHash: null, pendingName: null };
  if (newest) await prisma.emailCode.updateMany({ where: { email, purpose: "SIGNUP", pendingPasswordHash: { not: null }, createdAt: { lt: newest.createdAt } }, data: clear });
  prisma.emailCode.updateMany({ where: { purpose: "SIGNUP", pendingPasswordHash: { not: null }, createdAt: { lt: new Date(Date.now() - DAY) } }, data: clear }).catch(() => {});
};

const sendSignupCode = async (email, pending) => {
  await requestEmailCode(email, "SIGNUP", pending);
  await tidyPendingSignups(email);
};

// Nothing is made until the emailed code is entered (verifySignup), so a typed email proves nothing.
// An email whose account was never confirmed can be signed up again: the person who enters the code
// is its owner (see openSignupAccount).
const signup = async ({ email, password, name }, ip) => {
  await limit(`signup:ip:${ip}`, 10, 60 * MINUTE, "Too many accounts made from here. Try again in an hour.");
  if (!mailAvailable()) throw new AppError(503, MAIL_OFF_SIGNUP, undefined, "MAIL_OFF");
  checkPassword(password, email);
  const existing = await prisma.user.findUnique({ where: { email }, select: { emailVerifiedAt: true } });
  if (existing?.emailVerifiedAt) throw new AppError(409, "There's already an account with this email. Log in instead.", undefined, "EMAIL_TAKEN");
  await sendSignupCode(email, { passwordHash: await hashPassword(password), name: name || null });
};

// Always answers the same way, so it can't be used to find out who is signing up.
const resendSignupCode = async (email, ip) => {
  await limit(`signup:ip:${ip}`, 10, 60 * MINUTE, "Too many codes requested from here. Try again in an hour.");
  if (!mailAvailable()) throw new AppError(503, MAIL_OFF_SIGNUP, undefined, "MAIL_OFF");
  const last = await prisma.emailCode.findFirst({
    where: { email, purpose: "SIGNUP", consumedAt: null, pendingPasswordHash: { not: null }, createdAt: { gte: new Date(Date.now() - DAY) } },
    orderBy: { createdAt: "desc" },
  });
  if (last) await sendSignupCode(email, { passwordHash: last.pendingPasswordHash, name: last.pendingName });
};

// The code proved the email. Makes the account, or confirms the one already using this email:
// - same password (someone who signed up before codes were required): confirmed as it is;
// - an account only this email can open (never confirmed, no phone or Google): taken over, with the
//   new password, and its other sessions end (stops "sign up with someone's email first");
// - an account someone opens by phone or Google that merely listed this email, unconfirmed: it keeps
//   its owner and loses the email, and the new person gets an account of their own.
const openSignupAccount = async (email, pending) => {
  const fresh = { email, emailVerifiedAt: new Date(), passwordHash: pending.passwordHash, name: pending.name };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const existing = await prisma.user.findUnique({ where: { email } });
      if (!existing) return { user: await prisma.user.create({ data: fresh }) };
      const samePassword = existing.passwordHash === pending.passwordHash;
      if (!existing.emailVerifiedAt && !samePassword && (existing.phone || existing.googleId)) {
        const user = await prisma.$transaction(async (tx) => {
          await tx.user.update({ where: { id: existing.id }, data: { email: null, emailVerifiedAt: null, passwordHash: null } });
          return tx.user.create({ data: fresh });
        });
        return { user };
      }
      const replaced = existing.passwordHash && !samePassword;
      const user = await prisma.user.update({
        where: { id: existing.id },
        data: {
          emailVerifiedAt: existing.emailVerifiedAt ?? new Date(),
          passwordHash: pending.passwordHash,
          name: existing.name ?? pending.name,
          ...(replaced && { tokenVersion: { increment: 1 } }),
        },
      });
      // Someone else's password (never confirmed) is gone; or, rarely, a confirmed account's password changed.
      return { user, replaced: replaced ? (existing.emailVerifiedAt ? "passwordChanged" : "passwordRemoved") : null };
    } catch (err) {
      // Two confirmations for the same new email at once: the second finds the first's account.
      if (!isUniqueClash(err) || attempt) throw err;
    }
  }
};

const verifySignup = async ({ email, code }) => {
  const row = await verifyEmailCode(email, "SIGNUP", code);
  if (!row.pendingPasswordHash) throw new AppError(400, "That sign-up has expired. Please sign up again.");
  await prisma.emailCode.updateMany({ where: { email, purpose: "SIGNUP", pendingPasswordHash: { not: null } }, data: { pendingPasswordHash: null, pendingName: null } });
  const { user, replaced } = await openSignupAccount(email, { passwordHash: row.pendingPasswordHash, name: row.pendingName });
  if (replaced) await sendSecurityEmail(user, replaced);
  return { user: await afterLogin(user) };
};

const passwordLogin = async ({ email, password }, ip) => {
  await limit(`login:ip:${ip}`, 30, 15 * MINUTE);
  await limit(`login:email:${email}`, 10, 15 * MINUTE, "Too many tries for this email. Wait 15 minutes, or log in another way.");
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user?.passwordHash) {
    await burnTime(password);
    throw new AppError(401, WRONG_LOGIN);
  }
  if (!(await verifyPassword(password, user.passwordHash))) throw new AppError(401, WRONG_LOGIN);
  // Right password, email never confirmed: no way in until the emailed code is entered.
  if (!user.emailVerifiedAt) {
    if (!mailAvailable()) throw new AppError(503, "Your email isn't confirmed, and email isn't available right now. Try again in a little while, or log in with Google.", undefined, "MAIL_OFF");
    await sendSignupCode(email, { passwordHash: user.passwordHash, name: user.name });
    throw new AppError(403, `Confirm your email first. We sent a 6-digit code to ${email}.`, undefined, "EMAIL_UNVERIFIED");
  }
  if (needsRehash(user.passwordHash)) await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
  return { user: await afterLogin(user) };
};

// ---- Email codes (only once email is set up) ----

const sendLoginCode = async (email, ip) => {
  await limit(`emailcode:ip:${ip}`, 20, 60 * MINUTE);
  await requestEmailCode(email, "LOGIN");
};

const codeLogin = async ({ email, code }) => {
  await verifyEmailCode(email, "LOGIN", code);
  const { user, passwordRemoved } = await provenEmailAccount(email);
  if (passwordRemoved) await sendSecurityEmail(user, "passwordRemoved");
  return { user: await afterLogin(user), passwordRemoved };
};

// Always answers the same way, so it can't be used to find out who has an account.
const sendResetCode = async (email, ip) => {
  await limit(`reset:ip:${ip}`, 10, 60 * MINUTE);
  if (!mailAvailable()) throw new AppError(503, "Resetting by email isn't available right now. Try again in a little while, or log in with Google and set a new password under Account.", undefined, "MAIL_OFF");
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user) await requestEmailCode(email, "RESET_PASSWORD");
};

const resetPassword = async ({ email, code, password }) => {
  checkPassword(password, email);
  await verifyEmailCode(email, "RESET_PASSWORD", code);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) throw new AppError(400, "That code isn't right. Check the email and try again.");
  // The code proves the email, and every other session ends (whoever had the old password).
  const user = await prisma.user.update({
    where: { id: existing.id },
    data: { passwordHash: await hashPassword(password), emailVerifiedAt: existing.emailVerifiedAt ?? new Date(), tokenVersion: { increment: 1 } },
  });
  await sendSecurityEmail(user, "passwordReset");
  return { user: await afterLogin(user) };
};

// ---- Google ----

const googleLogin = async ({ credential }, ip) => {
  await limit(`google:ip:${ip}`, 30, 15 * MINUTE);
  const g = await google.verify(credential);
  const linked = await prisma.user.findUnique({ where: { googleId: g.sub } });
  if (linked) return { user: await afterLogin(linked), passwordRemoved: false };
  if (!g.email || !g.emailVerified) throw new AppError(400, "Your Google account's email isn't confirmed by Google. Use another way to log in.");
  const { user, passwordRemoved } = await provenEmailAccount(g.email, { googleId: g.sub });
  if (passwordRemoved) await sendSecurityEmail(user, "passwordRemoved");
  if (!user.name && g.name) await prisma.user.update({ where: { id: user.id }, data: { name: g.name.slice(0, 80) } });
  return { user: await afterLogin(user), passwordRemoved };
};

// ---- Signed in: add or change ways to log in ----

const linkGoogle = async (user, { credential }) => {
  const g = await google.verify(credential);
  const owner = await prisma.user.findUnique({ where: { googleId: g.sub }, select: { id: true } });
  if (owner && owner.id !== user.id) throw new AppError(409, "That Google account is already used by another Afia account.");
  const data = { googleId: g.sub };
  if (g.email && g.emailVerified) {
    if (user.email === g.email) data.emailVerifiedAt = user.emailVerifiedAt ?? new Date();
    else if (!user.email && !(await prisma.user.findUnique({ where: { email: g.email }, select: { id: true } }))) Object.assign(data, { email: g.email, emailVerifiedAt: new Date() });
  }
  let updated;
  try {
    updated = await prisma.user.update({ where: { id: user.id }, data });
  } catch (err) {
    if (isUniqueClash(err)) throw new AppError(409, "That Google account is already used by another Afia account.");
    throw err;
  }
  if (user.googleId !== g.sub) await sendSecurityEmail(updated, "googleConnected");
  return { user: updated };
};

const unlinkGoogle = async (user) => {
  if (!user.googleId) return { user };
  // A phone only counts as a way back in while phone login is on.
  if (!(user.phone && phoneLoginOn()) && !user.passwordHash) throw new AppError(400, "Set a password first, so you can still log in.");
  const updated = await prisma.user.update({ where: { id: user.id }, data: { googleId: null } });
  await sendSecurityEmail(updated, "googleDisconnected");
  return { user: updated };
};

const emailTaken = async (email, userId) => {
  const other = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  return Boolean(other && other.id !== userId);
};

const requireCurrentPassword = async (user, currentPassword) => {
  if (!user.passwordHash) return;
  await limit(`login:email:${user.email}`, 10, 15 * MINUTE, "Too many tries. Wait 15 minutes and try again.");
  if (!currentPassword || !(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new AppError(400, "Your current password isn't right.", ["Your current password isn't right."], "WRONG_PASSWORD");
  }
};

// Add email + password to an account that logs in another way (phone or Google).
const addEmailLogin = async (user, { email, password }) => {
  if (user.passwordHash) throw new AppError(400, "You already have a password. Change it instead.");
  checkPassword(password, email);
  if (await emailTaken(email, user.id)) throw new AppError(409, "That email is used by another Afia account.", undefined, "EMAIL_TAKEN");
  const sameEmail = user.email === email;
  try {
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { email, passwordHash: await hashPassword(password), ...(!sameEmail && { emailVerifiedAt: null }) },
    });
    if (!updated.emailVerifiedAt && mailAvailable()) requestEmailCode(email, "VERIFY").catch((err) => console.error("verify email send failed", err.message));
    return { user: updated };
  } catch (err) {
    if (isUniqueClash(err)) throw new AppError(409, "That email is used by another Afia account.", undefined, "EMAIL_TAKEN");
    throw err;
  }
};

const changeEmail = async (user, { email, currentPassword }) => {
  if (user.email === email) return { user };
  await requireCurrentPassword(user, currentPassword);
  if (await emailTaken(email, user.id)) throw new AppError(409, "That email is used by another Afia account.", undefined, "EMAIL_TAKEN");
  try {
    const updated = await prisma.user.update({ where: { id: user.id }, data: { email, emailVerifiedAt: null } });
    if (mailAvailable()) requestEmailCode(email, "VERIFY").catch((err) => console.error("verify email send failed", err.message));
    await sendSecurityEmail(user, "emailChanged", { newEmail: email });
    return { user: updated };
  } catch (err) {
    if (isUniqueClash(err)) throw new AppError(409, "That email is used by another Afia account.", undefined, "EMAIL_TAKEN");
    throw err;
  }
};

// Changing the password logs out every other device; this one gets a fresh session.
const changePassword = async (user, { currentPassword, password }) => {
  if (!user.passwordHash) throw new AppError(400, "Add an email and password first.");
  await requireCurrentPassword(user, currentPassword);
  checkPassword(password, user.email);
  const updated = await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } } });
  await sendSecurityEmail(updated, "passwordChanged");
  return { user: updated };
};

const sendVerifyCode = async (user) => {
  if (!user.email) throw new AppError(400, "Add an email first.");
  if (user.emailVerifiedAt) return;
  await requestEmailCode(user.email, "VERIFY");
};

const verifyEmail = async (user, { code }) => {
  if (!user.email) throw new AppError(400, "Add an email first.");
  if (user.emailVerifiedAt) return { user };
  await verifyEmailCode(user.email, "VERIFY", code);
  return { user: await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } }) };
};

// Add (or change) the phone number: a code is texted to it, which proves it's theirs.
const sendPhoneCode = async (user, { phone }) => {
  await limit(`addphone:user:${user.id}`, 5, 60 * MINUTE, "Too many codes requested. Try again in an hour.");
  if (user.phone === phone) throw new AppError(400, "That's already your number.");
  const other = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
  if (other) throw new AppError(409, "That number is on another Afia account. Log in with it instead, or use another number.", undefined, "PHONE_TAKEN");
  await requestOtp(phone);
};

const addPhone = async (user, { phone, code }) => {
  await verifyOtp(phone, code);
  try {
    const updated = await prisma.user.update({ where: { id: user.id }, data: { phone } });
    await sendSecurityEmail(updated, "phoneAdded", { phone });
    return { user: await afterLogin(updated) };
  } catch (err) {
    if (isUniqueClash(err)) throw new AppError(409, "That number is on another Afia account.", undefined, "PHONE_TAKEN");
    throw err;
  }
};

module.exports = {
  publicUser,
  options,
  signup,
  resendSignupCode,
  verifySignup,
  passwordLogin,
  sendLoginCode,
  codeLogin,
  sendResetCode,
  resetPassword,
  googleLogin,
  linkGoogle,
  unlinkGoogle,
  addEmailLogin,
  changeEmail,
  changePassword,
  sendVerifyCode,
  verifyEmail,
  sendPhoneCode,
  addPhone,
  afterLogin,
};
