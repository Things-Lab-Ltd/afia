-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "design" JSONB;

-- CreateIndex
CREATE INDEX "Product_shopId_isActive_createdAt_id_idx" ON "Product"("shopId", "isActive", "createdAt" DESC, "id");

-- CreateIndex
CREATE INDEX "Product_shopId_categoryId_idx" ON "Product"("shopId", "categoryId");


-- Design is a small settings object, never a dump of anything.
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_design_size" CHECK ("design" IS NULL OR (jsonb_typeof("design") = 'object' AND pg_column_size("design") < 16384));
