const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { inviteMemberSchema, updateMemberSchema } = require("./member.schemas");
const service = require("./member.service");

// Mounted at /api/shops/:shopId/members (auth applied by the shop router). Owner only.
const router = express.Router({ mergeParams: true });

router.get("/", async (req, res) => {
  res.json({ members: await service.listMembers(req.params.shopId, req.user.id) });
});
router.post("/", validateRequest(inviteMemberSchema), async (req, res) => {
  res.status(201).json({ member: await service.inviteMember(req.params.shopId, req.user, req.body) });
});
router.patch("/:memberId", validateRequest(updateMemberSchema), async (req, res) => {
  res.json({ member: await service.updateMember(req.params.shopId, req.params.memberId, req.user, req.body) });
});
router.delete("/:memberId", async (req, res) => {
  await service.removeMember(req.params.shopId, req.params.memberId, req.user);
  res.status(204).end();
});

module.exports = router;
