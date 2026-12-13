const jwt = require("jsonwebtoken");
const { TOKENS } = require("../../config/constants");

const REFRESH_COOKIE = "afia_refresh";
// Marks a phone as a shop's shared phone. Holds a random secret; the server keeps only its hash.
const DEVICE_COOKIE = "afia_device";

const signAccessToken = (user) =>
  jwt.sign({ sub: user.id, tv: user.tokenVersion, type: "access" }, process.env.JWT_SECRET, {
    expiresIn: TOKENS.accessTtl,
  });

const signRefreshToken = (user) =>
  jwt.sign({ sub: user.id, tv: user.tokenVersion, type: "refresh" }, process.env.JWT_REFRESH_SECRET, {
    expiresIn: `${TOKENS.refreshTtlDays}d`,
  });

// A session on a shared shop phone: one shop only, no refresh token. It ends when it expires and
// the person enters their PIN again.
const signDeviceAccessToken = (user, device) =>
  jwt.sign({ sub: user.id, tv: user.tokenVersion, type: "access", dev: device.id, shp: device.shopId }, process.env.JWT_SECRET, {
    expiresIn: TOKENS.deviceAccessTtl,
  });

const verifyRefreshToken = (token) => {
  const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
  if (payload.type !== "refresh") throw new Error("Not a refresh token");
  return payload;
};

// The frontend and API live on different domains in production, so the cookie must be SameSite=None.
const refreshCookieOptions = () => {
  const isProd = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/api/auth",
    maxAge: TOKENS.refreshTtlDays * 24 * 60 * 60 * 1000,
  };
};

const deviceCookieOptions = () => ({
  ...refreshCookieOptions(),
  path: "/api/device",
  maxAge: 365 * 24 * 60 * 60 * 1000,
});

module.exports = {
  REFRESH_COOKIE,
  DEVICE_COOKIE,
  deviceCookieOptions,
  signAccessToken,
  signDeviceAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  refreshCookieOptions,
};
