-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "barcode" TEXT;

-- AlterTable
ALTER TABLE "ProductVariant" ADD COLUMN     "barcode" TEXT;

-- CreateTable
CREATE TABLE "ShopBarcode" (
    "shopId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,

    CONSTRAINT "ShopBarcode_pkey" PRIMARY KEY ("shopId","code")
);

-- CreateIndex
CREATE INDEX "ShopBarcode_productId_idx" ON "ShopBarcode"("productId");

-- AddForeignKey
ALTER TABLE "ShopBarcode" ADD CONSTRAINT "ShopBarcode_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopBarcode" ADD CONSTRAINT "ShopBarcode_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopBarcode" ADD CONSTRAINT "ShopBarcode_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

