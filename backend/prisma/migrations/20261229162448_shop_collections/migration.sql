-- CreateTable
CREATE TABLE "ShopCollection" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShopCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_ProductToShopCollection" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ProductToShopCollection_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "ShopCollection_shopId_position_idx" ON "ShopCollection"("shopId", "position");

-- CreateIndex
CREATE INDEX "_ProductToShopCollection_B_index" ON "_ProductToShopCollection"("B");

-- AddForeignKey
ALTER TABLE "ShopCollection" ADD CONSTRAINT "ShopCollection_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ProductToShopCollection" ADD CONSTRAINT "_ProductToShopCollection_A_fkey" FOREIGN KEY ("A") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ProductToShopCollection" ADD CONSTRAINT "_ProductToShopCollection_B_fkey" FOREIGN KEY ("B") REFERENCES "ShopCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
