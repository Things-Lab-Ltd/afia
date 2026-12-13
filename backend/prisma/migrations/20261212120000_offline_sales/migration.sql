-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "clientRef" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_shopId_clientRef_key" ON "Invoice"("shopId", "clientRef");

