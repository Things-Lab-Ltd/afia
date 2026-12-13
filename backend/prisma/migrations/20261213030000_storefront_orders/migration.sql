-- CreateEnum
CREATE TYPE "InvoiceSource" AS ENUM ('POS', 'STOREFRONT');

-- CreateEnum
CREATE TYPE "Fulfillment" AS ENUM ('PICKUP', 'DELIVERY');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('NEW', 'CONFIRMED', 'ON_THE_WAY', 'READY_FOR_PICKUP', 'COMPLETED');

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "buyerNote" TEXT,
ADD COLUMN     "deliveryAddress" TEXT,
ADD COLUMN     "deliveryZone" TEXT,
ADD COLUMN     "fulfillment" "Fulfillment",
ADD COLUMN     "holdUntil" TIMESTAMP(3),
ADD COLUMN     "orderStatus" "OrderStatus",
ADD COLUMN     "orderStatusAt" TIMESTAMP(3),
ADD COLUMN     "source" "InvoiceSource" NOT NULL DEFAULT 'POS';

-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "acceptsOrders" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "DeliveryZone" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "feeKobo" BIGINT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key","windowStart")
);

-- CreateIndex
CREATE INDEX "DeliveryZone_shopId_position_idx" ON "DeliveryZone"("shopId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryZone_shopId_name_key" ON "DeliveryZone"("shopId", "name");

-- CreateIndex
CREATE INDEX "RateLimitBucket_windowStart_idx" ON "RateLimitBucket"("windowStart");

-- CreateIndex
CREATE INDEX "Invoice_shopId_source_orderStatus_createdAt_idx" ON "Invoice"("shopId", "source", "orderStatus", "createdAt");

-- AddForeignKey
ALTER TABLE "DeliveryZone" ADD CONSTRAINT "DeliveryZone_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Orders always carry their progress and how they're fulfilled; app sales never do.
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_order_fields" CHECK (
  ("source" = 'POS' AND "orderStatus" IS NULL AND "fulfillment" IS NULL)
  OR ("source" = 'STOREFRONT' AND "orderStatus" IS NOT NULL AND "fulfillment" IS NOT NULL)
);
ALTER TABLE "DeliveryZone" ADD CONSTRAINT "DeliveryZone_fee_range" CHECK ("feeKobo" >= 0 AND "feeKobo" <= 10000000);
ALTER TABLE "RateLimitBucket" ADD CONSTRAINT "RateLimitBucket_count_positive" CHECK ("count" >= 0);
