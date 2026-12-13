-- CreateEnum
CREATE TYPE "ReportFrequency" AS ENUM ('OFF', 'DAILY', 'WEEKLY');

-- CreateEnum
CREATE TYPE "PostMode" AS ENUM ('FIXED', 'ROTATE');

-- CreateEnum
CREATE TYPE "MarketRequestStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "ReferralStatus" AS ENUM ('PENDING', 'QUALIFIED');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('EARNED', 'PAID');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'AGENT';

-- AlterEnum
ALTER TYPE "StatKind" ADD VALUE 'POST_VISIT';

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "birthDay" INTEGER,
ADD COLUMN     "birthMonth" INTEGER;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "dailyPostId" TEXT;

-- AlterTable
ALTER TABLE "NotificationPreference" ADD COLUMN     "report" "ReportFrequency" NOT NULL DEFAULT 'OFF',
ADD COLUMN     "reportHour" INTEGER NOT NULL DEFAULT 20;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "priceUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "agentId" TEXT,
ADD COLUMN     "birthdayMessage" TEXT,
ADD COLUMN     "loyaltyEvery" INTEGER,
ADD COLUMN     "loyaltyMinKobo" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "loyaltyRewardBps" INTEGER,
ADD COLUMN     "loyaltyStartedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "referralCode" TEXT;

-- CreateTable
CREATE TABLE "PostPlan" (
    "shopId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "mode" "PostMode" NOT NULL DEFAULT 'ROTATE',
    "productIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "minuteOfDay" INTEGER NOT NULL DEFAULT 960,
    "days" INTEGER[] DEFAULT ARRAY[0, 1, 2, 3, 4, 5, 6]::INTEGER[],
    "captionTemplate" TEXT NOT NULL,
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PostPlan_pkey" PRIMARY KEY ("shopId")
);

-- CreateTable
CREATE TABLE "DailyPost" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "productId" TEXT,
    "caption" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "sharedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyRedemption" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "discountKobo" BIGINT NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchAreaStat" (
    "day" DATE NOT NULL,
    "cell" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "zeroCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SearchAreaStat_pkey" PRIMARY KEY ("day","cell","term")
);

-- CreateTable
CREATE TABLE "MarketRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "categoryId" TEXT,
    "area" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "maxPriceKobo" BIGINT,
    "status" "MarketRequestStatus" NOT NULL DEFAULT 'OPEN',
    "notified" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketResponse" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT,
    "priceKobo" BIGINT,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketRequestShop" (
    "requestId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketRequestShop_pkey" PRIMARY KEY ("requestId","shopId")
);

-- CreateTable
CREATE TABLE "Referral" (
    "id" TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "referredUserId" TEXT NOT NULL,
    "status" "ReferralStatus" NOT NULL DEFAULT 'PENDING',
    "rewardMonths" INTEGER NOT NULL DEFAULT 0,
    "qualifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Agent" (
    "userId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "commissionKobo" BIGINT NOT NULL,
    "area" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AgentCommission" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "amountKobo" BIGINT NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'EARNED',
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "paidById" TEXT,

    CONSTRAINT "AgentCommission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PostPlan_active_minuteOfDay_idx" ON "PostPlan"("active", "minuteOfDay");

-- CreateIndex
CREATE UNIQUE INDEX "DailyPost_code_key" ON "DailyPost"("code");

-- CreateIndex
CREATE INDEX "DailyPost_shopId_day_idx" ON "DailyPost"("shopId", "day" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "DailyPost_shopId_day_key" ON "DailyPost"("shopId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyRedemption_invoiceId_key" ON "LoyaltyRedemption"("invoiceId");

-- CreateIndex
CREATE INDEX "LoyaltyRedemption_customerId_idx" ON "LoyaltyRedemption"("customerId");

-- CreateIndex
CREATE INDEX "SearchAreaStat_cell_day_idx" ON "SearchAreaStat"("cell", "day");

-- CreateIndex
CREATE INDEX "MarketRequest_userId_createdAt_idx" ON "MarketRequest"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketRequest_status_expiresAt_idx" ON "MarketRequest"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarketResponse_requestId_shopId_key" ON "MarketResponse"("requestId", "shopId");

-- CreateIndex
CREATE INDEX "MarketRequestShop_shopId_createdAt_idx" ON "MarketRequestShop"("shopId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Referral_referredUserId_key" ON "Referral"("referredUserId");

-- CreateIndex
CREATE INDEX "Referral_referrerId_createdAt_idx" ON "Referral"("referrerId", "createdAt");

-- CreateIndex
CREATE INDEX "Referral_status_createdAt_idx" ON "Referral"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AgentCommission_shopId_key" ON "AgentCommission"("shopId");

-- CreateIndex
CREATE INDEX "AgentCommission_agentId_status_idx" ON "AgentCommission"("agentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "User_referralCode_key" ON "User"("referralCode");

-- AddForeignKey
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_dailyPostId_fkey" FOREIGN KEY ("dailyPostId") REFERENCES "DailyPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PostPlan" ADD CONSTRAINT "PostPlan_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPost" ADD CONSTRAINT "DailyPost_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyPost" ADD CONSTRAINT "DailyPost_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketRequest" ADD CONSTRAINT "MarketRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketResponse" ADD CONSTRAINT "MarketResponse_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "MarketRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketResponse" ADD CONSTRAINT "MarketResponse_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketResponse" ADD CONSTRAINT "MarketResponse_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_referrerId_fkey" FOREIGN KEY ("referrerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_referredUserId_fkey" FOREIGN KEY ("referredUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentCommission" ADD CONSTRAINT "AgentCommission_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentCommission" ADD CONSTRAINT "AgentCommission_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written.
-- Existing prices: last changed no later than the product's last edit.
UPDATE "Product" SET "priceUpdatedAt" = "updatedAt";

-- Price freshness follows every price change, whatever path makes it.
CREATE FUNCTION "Product_price_touched"() RETURNS trigger AS $$
BEGIN
  IF NEW."priceKobo" IS DISTINCT FROM OLD."priceKobo"
     OR NEW."priceTiers"::text IS DISTINCT FROM OLD."priceTiers"::text
     OR NEW."priceMode" IS DISTINCT FROM OLD."priceMode" THEN
    NEW."priceUpdatedAt" := now();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Product_price_touched" BEFORE UPDATE ON "Product" FOR EACH ROW EXECUTE FUNCTION "Product_price_touched"();

CREATE FUNCTION "ProductVariant_price_touched"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."priceKobo" IS DISTINCT FROM OLD."priceKobo" THEN
    UPDATE "Product" SET "priceUpdatedAt" = now() WHERE id = NEW."productId";
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ProductVariant_price_touched" AFTER INSERT OR UPDATE OF "priceKobo" ON "ProductVariant" FOR EACH ROW EXECUTE FUNCTION "ProductVariant_price_touched"();

ALTER TABLE "Shop" ADD CONSTRAINT "Shop_loyalty" CHECK (
  ("loyaltyEvery" IS NULL OR "loyaltyEvery" BETWEEN 2 AND 50)
  AND ("loyaltyRewardBps" IS NULL OR "loyaltyRewardBps" BETWEEN 100 AND 10000)
  AND "loyaltyMinKobo" >= 0
  AND ("birthdayMessage" IS NULL OR char_length("birthdayMessage") <= 500));
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_birthday" CHECK (
  ("birthMonth" IS NULL AND "birthDay" IS NULL)
  OR ("birthMonth" BETWEEN 1 AND 12 AND "birthDay" BETWEEN 1 AND
      CASE WHEN "birthMonth" = 2 THEN 29 WHEN "birthMonth" IN (4, 6, 9, 11) THEN 30 ELSE 31 END));
CREATE INDEX "Customer_birthday_idx" ON "Customer" ("shopId", "birthMonth", "birthDay") WHERE "birthMonth" IS NOT NULL;
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_reportHour" CHECK ("reportHour" BETWEEN 6 AND 23);
ALTER TABLE "PostPlan" ADD CONSTRAINT "PostPlan_time" CHECK (
  "minuteOfDay" BETWEEN 0 AND 1439 AND cardinality("days") BETWEEN 1 AND 7 AND "days" <@ ARRAY[0,1,2,3,4,5,6]
  AND cardinality("productIds") <= 30 AND char_length("captionTemplate") BETWEEN 1 AND 500);
ALTER TABLE "DailyPost" ADD CONSTRAINT "DailyPost_caption" CHECK (char_length("caption") <= 1000);
ALTER TABLE "LoyaltyRedemption" ADD CONSTRAINT "LoyaltyRedemption_discount" CHECK ("discountKobo" >= 0);
ALTER TABLE "MarketRequest" ADD CONSTRAINT "MarketRequest_text" CHECK (char_length("text") BETWEEN 3 AND 300 AND ("maxPriceKobo" IS NULL OR "maxPriceKobo" > 0));
ALTER TABLE "MarketResponse" ADD CONSTRAINT "MarketResponse_message" CHECK (char_length("message") BETWEEN 1 AND 500 AND ("priceKobo" IS NULL OR "priceKobo" > 0));
ALTER TABLE "Referral" ADD CONSTRAINT "Referral_not_self" CHECK ("referrerId" <> "referredUserId" AND "rewardMonths" >= 0);
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_commission" CHECK ("commissionKobo" >= 0);
ALTER TABLE "AgentCommission" ADD CONSTRAINT "AgentCommission_amount" CHECK ("amountKobo" >= 0);
