const AppError = require("../../utils/AppError");
const service = require("./product.service");

const list = async (req, res) => {
  res.json({ products: await service.listProducts(req.params.shopId, req.user.id) });
};

const create = async (req, res) => {
  res.status(201).json({ product: await service.createProduct(req.params.shopId, req.user, req.body, req.files ?? []) });
};

const get = async (req, res) => {
  const { shopId, productId } = req.params;
  res.json({ product: await service.getOwnedProduct(shopId, productId, req.user.id) });
};

const update = async (req, res) => {
  const { shopId, productId } = req.params;
  res.json({ product: await service.updateProduct(shopId, productId, req.user, req.body) });
};

const remove = async (req, res) => {
  const { shopId, productId } = req.params;
  await service.deleteProduct(shopId, productId, req.user);
  res.status(204).end();
};

const addImages = async (req, res) => {
  if (!req.files?.length) throw new AppError(400, "Attach at least one image in the \"images\" field");
  const { shopId, productId } = req.params;
  res.json({ product: await service.addImages(shopId, productId, req.user, req.files) });
};

const removeImage = async (req, res) => {
  const { shopId, productId, imageId } = req.params;
  res.json({ product: await service.removeImage(shopId, productId, imageId, req.user) });
};

const getPublic = async (req, res) => {
  res.json({ product: await service.getPublicProduct(req.params.productId) });
};

module.exports = { list, create, get, update, remove, addImages, removeImage, getPublic };
