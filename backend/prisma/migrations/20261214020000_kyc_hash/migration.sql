-- AlterTable
ALTER TABLE "ShopKyc" ADD COLUMN     "idHash" TEXT;

-- CreateIndex
CREATE INDEX "ShopKyc_idHash_idx" ON "ShopKyc"("idHash");

