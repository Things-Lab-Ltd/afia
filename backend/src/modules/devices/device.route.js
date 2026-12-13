const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { requirePersonalDevice } = require("../../middleware/auth.middleware");
const { DEVICE_COOKIE, deviceCookieOptions } = require("../auth/token.service");
const service = require("./device.service");

// Owner side, mounted at /api/shops/:shopId (auth applied by the shop router).
const shopRouter = express.Router({ mergeParams: true });

shopRouter.get("/devices", async (req, res) => {
  res.json({ devices: await service.listDevices(req.params.shopId, req.user.id) });
});
// Run on the phone that becomes the shop phone: it receives the device cookie.
shopRouter.post("/devices", requirePersonalDevice, validateRequest(service.deviceSchema), async (req, res) => {
  const { device, secret } = await service.createDevice(req.params.shopId, req.user, req.body);
  res.cookie(DEVICE_COOKIE, secret, deviceCookieOptions());
  res.status(201).json({ device });
});
shopRouter.delete("/devices/:deviceId", async (req, res) => {
  await service.revokeDevice(req.params.shopId, req.params.deviceId, req.user);
  res.status(204).end();
});
shopRouter.get("/my-pin", async (req, res) => {
  res.json({ hasPin: await service.hasPin(req.params.shopId, req.user.id) });
});
shopRouter.put("/my-pin", requirePersonalDevice, validateRequest(service.pinSchema), async (req, res) => {
  await service.setPin(req.params.shopId, req.user, req.body);
  res.json({ hasPin: true });
});
shopRouter.delete("/my-pin", requirePersonalDevice, async (req, res) => {
  await service.removePin(req.params.shopId, req.user.id);
  res.json({ hasPin: false });
});

// The shop phone, mounted at /api/device. Identified by its httpOnly cookie, no login.
const deviceRouter = express.Router();

deviceRouter.get("/", async (req, res) => {
  res.json(await service.describeDevice(req.cookies?.[DEVICE_COOKIE]));
});
deviceRouter.post("/unlock", validateRequest(service.unlockSchema), async (req, res) => {
  res.json(await service.unlock(req.cookies?.[DEVICE_COOKIE], req.body));
});
// Turns this phone back into an ordinary phone (the owner removes it from their list separately).
deviceRouter.post("/forget", (req, res) => {
  res.clearCookie(DEVICE_COOKIE, { ...deviceCookieOptions(), maxAge: undefined });
  res.status(204).end();
});

module.exports = { shopRouter, deviceRouter };
