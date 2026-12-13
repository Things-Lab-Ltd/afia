-- CreateEnum
CREATE TYPE "ApprovalType" AS ENUM ('SALE', 'CANCEL_SALE', 'STOCK_CHANGE');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "approvedById" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "minPriceKobo" BIGINT;

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "minPriceKobo" BIGINT;

-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "staffMaxDiscountBps" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ApprovalRequest" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "type" "ApprovalType" NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT,
    "requestedByName" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "reasons" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "note" TEXT,
    "amountKobo" BIGINT,
    "invoiceId" TEXT,
    "productId" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApprovalRequest_shopId_status_createdAt_idx" ON "ApprovalRequest"("shopId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ApprovalRequest_requestedById_createdAt_idx" ON "ApprovalRequest"("requestedById", "createdAt");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRequest" ADD CONSTRAINT "ApprovalRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Discount limit is a share of the listed total: 0% to 100%.
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_staffMaxDiscountBps_range" CHECK ("staffMaxDiscountBps" BETWEEN 0 AND 10000);

-- At most one open cancel request per invoice, even if two arrive at the same moment.
CREATE UNIQUE INDEX "ApprovalRequest_one_pending_cancel" ON "ApprovalRequest"("invoiceId") WHERE "type" = 'CANCEL_SALE' AND "status" = 'PENDING';
