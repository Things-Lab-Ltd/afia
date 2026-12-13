const AppError = require("../../utils/AppError");
const service = require("./shop.service");

const list = async (req, res) => {
  res.json({ shops: await service.listMyShops(req.user.id) });
};

const create = async (req, res) => {
  res.status(201).json({ shop: await service.createShop(req.user, req.body) });
};

const get = async (req, res) => {
  res.json({ shop: await service.getShopForUser(req.params.shopId, req.user.id) });
};

const update = async (req, res) => {
  res.json({ shop: await service.updateShop(req.params.shopId, req.user, req.body) });
};

const remove = async (req, res) => {
  await service.deleteShop(req.params.shopId, req.user);
  res.status(204).end();
};

const uploadImage = (kind) => async (req, res) => {
  if (!req.file) throw new AppError(400, "Attach an image in the \"image\" field");
  res.json({ shop: await service.setShopImage(req.params.shopId, req.user, kind, req.file) });
};

const setClosed = async (req, res) => {
  res.json({ shop: await service.setClosed(req.params.shopId, req.user, req.body) });
};

const setStaffRules = async (req, res) => {
  res.json({ shop: await service.setStaffRules(req.params.shopId, req.user, req.body) });
};

const getPublic = async (req, res) => {
  res.json({ shop: await service.getPublicShop(req.params.slug) });
};

module.exports = { list, create, get, update, remove, uploadImage, setClosed, setStaffRules, getPublic };
