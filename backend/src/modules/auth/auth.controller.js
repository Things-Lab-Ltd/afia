const prisma = require("../../config/prismaClient");
const { requestOtp, verifyOtp } = require("./otp.service");
const account = require("./account.service");
const { sendSecurityEmail } = require("./securityEmail");
const {
  REFRESH_COOKIE,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  refreshCookieOptions,
} = require("./token.service");

const { publicUser } = account;
const { track } = require("../telemetry/telemetry.service");

// Sign-in analytics: which way people log in, how often it fails, and how many accounts are new.
const isNew = (user) => Date.now() - new Date(user.createdAt).getTime() < 60_000;
const tracked = (method, fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (err) {
    track("auth.login_failed", { path: req.path, props: { method, status: err.status ?? 500, code: err.code ?? null } });
    throw err;
  }
};

const issueSession = (res, user) => {
  res.cookie(REFRESH_COOKIE, signRefreshToken(user), refreshCookieOptions());
  return { accessToken: signAccessToken(user), user: publicUser(user) };
};

const sendCode = async (req, res) => {
  await requestOtp(req.body.phone);
  res.json({ message: "Code sent" });
};

// Verifying a code logs the owner in, creating their account on first use.
const verifyCode = async (req, res) => {
  const { phone, code } = req.body;
  await verifyOtp(phone, code);

  const user = await prisma.user.upsert({
    where: { phone },
    update: {},
    create: { phone },
  });
  track(isNew(user) ? "auth.signup" : "auth.login", { userId: user.id, props: { method: "phone" } });
  res.json(issueSession(res, await account.afterLogin(user)));
};

const refresh = async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE];
  if (!token) return res.status(401).json({ message: "Not authenticated" });

  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    return res.status(401).json({ message: "Session expired, please log in again" });
  }

  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  if (!user || user.tokenVersion !== payload.tv) {
    return res.status(401).json({ message: "Session ended, please log in again" });
  }

  res.json(issueSession(res, user));
};

const logout = async (req, res) => {
  track("auth.logout", {});
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(), maxAge: undefined });
  res.json({ message: "Logged out" });
};

// Ends every session on every device.
const logoutAll = async (req, res) => {
  const user = await prisma.user.update({ where: { id: req.user.id }, data: { tokenVersion: { increment: 1 } } });
  track("auth.logout_all", { userId: user.id });
  await sendSecurityEmail(user, "loggedOutEverywhere");
  res.clearCookie(REFRESH_COOKIE, { ...refreshCookieOptions(), maxAge: undefined });
  res.json({ message: "Logged out everywhere" });
};

const me = async (req, res) => {
  res.json({ user: publicUser(await prisma.user.findUnique({ where: { id: req.user.id } })) });
};

const updateMe = async (req, res) => {
  const { name, contactPhone } = req.body;
  // A PIN on the shared shop phone must not rename someone's account.
  if (req.device && name !== undefined) return res.status(403).json({ message: "Change your name from your own phone, not the shop phone." });
  const user = await prisma.user.update({ where: { id: req.user.id }, data: { name, contactPhone } });
  res.json({ user: publicUser(user) });
};

// Logs in (or keeps signed in) with a fresh session. passwordRemoved tells the app to explain why
// the old password stopped working (see provenEmailAccount).
const login = (fn, method) => async (req, res) => {
  const { user, passwordRemoved } = await fn(req.body, req.ip);
  track(method === "email_signup" || isNew(user) ? "auth.signup" : "auth.login", { userId: user.id, props: { method } });
  res.json({ ...issueSession(res, user), ...(passwordRemoved && { passwordRemoved: true }) });
};

// For the signed-in person. withSession: their other sessions ended, so this one gets new tokens.
// Loads the full account here (password hash included) rather than on every request.
// Never from a shared shop phone: a PIN there must not change how someone logs in.
const self = (fn, { withSession = false } = {}) => async (req, res) => {
  if (req.device) return res.status(403).json({ message: "Change how you log in from your own phone, not the shop phone." });
  const full = await prisma.user.findUnique({ where: { id: req.user.id } });
  const result = await fn(full, req.body);
  if (!result?.user) return res.json({ ok: true });
  res.json(withSession ? issueSession(res, result.user) : { user: publicUser(result.user) });
};

const accountHandlers = {
  options: (req, res) => res.json(account.options()),
  // No session yet: the account opens once the emailed code is entered (verifySignup).
  signup: async (req, res) => {
    await account.signup(req.body, req.ip);
    track("auth.signup_started", { props: { method: "email" } });
    res.status(202).json({ pending: true, message: "We sent a 6-digit code to your email." });
  },
  resendSignupCode: async (req, res) => {
    await account.resendSignupCode(req.body.email, req.ip);
    res.json({ message: "If you started signing up with that email, we sent it a new code." });
  },
  verifySignup: tracked("email_signup", login(account.verifySignup, "email_signup")),
  passwordLogin: tracked("password", login(account.passwordLogin, "password")),
  codeLogin: tracked("email_code", login(account.codeLogin, "email_code")),
  resetPassword: tracked("password_reset", login(account.resetPassword, "password_reset")),
  googleLogin: tracked("google", login(account.googleLogin, "google")),
  sendLoginCode: async (req, res) => {
    await account.sendLoginCode(req.body.email, req.ip);
    res.json({ message: "Code sent" });
  },
  sendResetCode: async (req, res) => {
    await account.sendResetCode(req.body.email, req.ip);
    track("auth.password_reset_requested", {});
    res.json({ message: "If that email has an Afia account, we sent it a code." });
  },
  linkGoogle: self(account.linkGoogle),
  unlinkGoogle: self(account.unlinkGoogle),
  addEmailLogin: self(account.addEmailLogin),
  changeEmail: self(account.changeEmail),
  changePassword: self(account.changePassword, { withSession: true }),
  sendVerifyCode: self(account.sendVerifyCode),
  verifyEmail: self(account.verifyEmail),
  sendPhoneCode: self(account.sendPhoneCode),
  addPhone: self(account.addPhone),
};

module.exports = { sendCode, verifyCode: tracked("phone", verifyCode), refresh, logout, logoutAll, me, updateMe, ...accountHandlers };
