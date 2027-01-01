const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const s = require("./post.schemas");
const service = require("./post.service");

// /api/shops/:shopId/posts... (signed in, promo.manage)
const shopRouter = express.Router();
shopRouter.get("/:shopId/post-plan", async (req, res) => {
  res.json(await service.getPlan(req.params.shopId, req.user.id));
});
shopRouter.put("/:shopId/post-plan", validateRequest(s.planSchema), async (req, res) => {
  res.json({ plan: await service.savePlan(req.params.shopId, req.user, req.body) });
});
shopRouter.get("/:shopId/posts", async (req, res) => {
  res.json(await service.history(req.params.shopId, req.user.id));
});
shopRouter.post("/:shopId/posts", validateRequest(s.addSchema), async (req, res) => {
  res.status(201).json({ post: await service.addPost(req.params.shopId, req.user, req.body) });
});
shopRouter.post("/:shopId/posts/today", async (req, res) => {
  res.json({ post: await service.postToday(req.params.shopId, req.user) });
});
shopRouter.get("/:shopId/posts/:postId", async (req, res) => {
  res.json({ post: await service.getPost(req.params.shopId, req.user.id, req.params.postId) });
});
shopRouter.patch("/:shopId/posts/:postId", validateRequest(s.updateSchema), async (req, res) => {
  res.json({ post: await service.updatePost(req.params.shopId, req.params.postId, req.user, req.body) });
});
shopRouter.delete("/:shopId/posts/:postId", async (req, res) => {
  await service.removePost(req.params.shopId, req.params.postId, req.user);
  res.status(204).end();
});
shopRouter.post("/:shopId/posts/:postId/product", validateRequest(s.productSchema), async (req, res) => {
  res.json({ post: await service.changeProduct(req.params.shopId, req.params.postId, req.user, req.body) });
});
shopRouter.post("/:shopId/posts/:postId/shared", async (req, res) => {
  res.json(await service.markShared(req.params.shopId, req.params.postId, req.user));
});

// /api/public/posts/:code — what the status picture shows.
const publicRouter = express.Router();
publicRouter.get("/:code", async (req, res) => {
  res.set("Cache-Control", "public, max-age=300");
  res.json({ post: await service.publicPost(req.params.code) });
});

module.exports = { shopRouter, publicRouter };
