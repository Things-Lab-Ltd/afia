-- CreateEnum
CREATE TYPE "SaleAlertMode" AS ENUM ('EVERY', 'OVER_AMOUNT', 'HOURLY', 'EVENING', 'OFF');

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "saleMode" "SaleAlertMode" NOT NULL DEFAULT 'EVERY',
    "saleMinKobo" BIGINT,
    "eveningHour" INTEGER NOT NULL DEFAULT 20,
    "approvals" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigestRun" (
    "userId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigestRun_pkey" PRIMARY KEY ("userId","shopId","kind","periodStart")
);

-- CreateIndex
CREATE INDEX "NotificationPreference_shopId_idx" ON "NotificationPreference"("shopId");

-- CreateIndex
CREATE INDEX "NotificationPreference_saleMode_eveningHour_idx" ON "NotificationPreference"("saleMode", "eveningHour");

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreference_userId_shopId_key" ON "NotificationPreference"("userId", "shopId");

-- CreateIndex
CREATE INDEX "DigestRun_createdAt_idx" ON "DigestRun"("createdAt");

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Evening summary hour in Enugu time, and a positive threshold for "sales over".
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_eveningHour_range" CHECK ("eveningHour" BETWEEN 17 AND 23);
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_saleMin_needed" CHECK ("saleMode" <> 'OVER_AMOUNT' OR "saleMinKobo" > 0);
