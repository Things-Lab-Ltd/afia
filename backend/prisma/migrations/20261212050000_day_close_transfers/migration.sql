-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "transferConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "transferConfirmedById" TEXT;

-- CreateTable
CREATE TABLE "DayClose" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "closedById" TEXT,
    "closedByName" TEXT NOT NULL,
    "openingCashKobo" BIGINT NOT NULL DEFAULT 0,
    "countedCashKobo" BIGINT NOT NULL,
    "expectedCashKobo" BIGINT NOT NULL,
    "differenceKobo" BIGINT NOT NULL,
    "cashSalesKobo" BIGINT NOT NULL,
    "cashRefundsKobo" BIGINT NOT NULL,
    "transferKobo" BIGINT NOT NULL,
    "posKobo" BIGINT NOT NULL,
    "otherKobo" BIGINT NOT NULL,
    "salesCount" INTEGER NOT NULL,
    "unconfirmedTransfers" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DayClose_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DayClose_shopId_businessDate_key" ON "DayClose"("shopId", "businessDate");

-- CreateIndex
CREATE INDEX "Invoice_shopId_cancelledAt_idx" ON "Invoice"("shopId", "cancelledAt");

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_transferConfirmedById_fkey" FOREIGN KEY ("transferConfirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Counts can't be negative.
ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_amounts_positive" CHECK ("countedCashKobo" >= 0 AND "openingCashKobo" >= 0);
