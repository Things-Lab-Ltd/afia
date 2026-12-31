-- One row per person who ever followed a shop, kept when they unfollow, so nobody counts as "new" twice.
CREATE TABLE "ShopFollowLog" (
    "shopId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "toldAt" TIMESTAMP(3),
    CONSTRAINT "ShopFollowLog_pkey" PRIMARY KEY ("shopId", "userId")
);
CREATE INDEX "ShopFollowLog_userId_idx" ON "ShopFollowLog"("userId");
CREATE INDEX "ShopFollowLog_toldAt_idx" ON "ShopFollowLog"("toldAt");
ALTER TABLE "ShopFollowLog" ADD CONSTRAINT "ShopFollowLog_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShopFollowLog" ADD CONSTRAINT "ShopFollowLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- People already following: counted, but not announced as new. The shop's own people aren't counted.
INSERT INTO "ShopFollowLog" ("shopId", "userId", "firstAt", "toldAt")
SELECT s."shopId", s."userId", s."createdAt", s."createdAt"
FROM "SavedShop" s JOIN "Shop" sh ON sh.id = s."shopId"
WHERE s.follow AND sh."ownerId" <> s."userId"
  AND NOT EXISTS (SELECT 1 FROM "ShopMember" m WHERE m."shopId" = s."shopId" AND m."userId" = s."userId" AND m.status = 'ACTIVE');
