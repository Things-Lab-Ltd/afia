-- Sellers can make several posts a day, choose each one's colour and remove posts.
ALTER TABLE "PostPlan" ADD COLUMN "accent" TEXT;
ALTER TABLE "DailyPost" ADD COLUMN "accent" TEXT,
  ADD COLUMN "auto" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

-- Every post so far was the day's only one: count it as the planned post, so today's isn't made twice.
UPDATE "DailyPost" SET "auto" = true;

DROP INDEX "DailyPost_shopId_day_key";
-- The planned post is still made once a day, even if two servers try.
CREATE UNIQUE INDEX "DailyPost_auto_day" ON "DailyPost"("shopId", "day") WHERE "auto";
