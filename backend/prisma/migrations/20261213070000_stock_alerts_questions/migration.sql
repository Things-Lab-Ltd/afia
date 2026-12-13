-- CreateTable
CREATE TABLE "StockAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "variantKey" TEXT NOT NULL DEFAULT '',
    "readyAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductQuestion" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "askerName" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "answeredAt" TIMESTAMP(3),
    "answeredById" TEXT,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockAlert_productId_idx" ON "StockAlert"("productId");

-- CreateIndex
CREATE INDEX "StockAlert_readyAt_idx" ON "StockAlert"("readyAt");

-- CreateIndex
CREATE INDEX "StockAlert_userId_createdAt_idx" ON "StockAlert"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StockAlert_userId_productId_variantKey_key" ON "StockAlert"("userId", "productId", "variantKey");

-- CreateIndex
CREATE INDEX "ProductQuestion_productId_answeredAt_idx" ON "ProductQuestion"("productId", "answeredAt");

-- CreateIndex
CREATE INDEX "ProductQuestion_shopId_answeredAt_createdAt_idx" ON "ProductQuestion"("shopId", "answeredAt", "createdAt");

-- CreateIndex
CREATE INDEX "ProductQuestion_userId_createdAt_idx" ON "ProductQuestion"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "StockAlert" ADD CONSTRAINT "StockAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockAlert" ADD CONSTRAINT "StockAlert_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockAlert" ADD CONSTRAINT "StockAlert_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "StockAlert" ADD CONSTRAINT "StockAlert_variant_key" CHECK ("variantKey" = COALESCE("variantId", ''));
ALTER TABLE "ProductQuestion" ADD CONSTRAINT "ProductQuestion_lengths" CHECK (
  char_length("question") BETWEEN 3 AND 500 AND ("answer" IS NULL OR char_length("answer") BETWEEN 1 AND 1000)
  AND (("answer" IS NULL) = ("answeredAt" IS NULL))
);

-- Back in stock: mark waiting alerts ready, however the stock changed (sale cancelled, stock
-- bought in, owner edit, stock count, raw SQL). The worker double-checks before sending.
CREATE FUNCTION afia_product_restocked() RETURNS trigger AS $$
BEGIN
  IF NEW."isActive" AND NEW."quantity" > 0 AND (NOT OLD."isActive" OR OLD."quantity" <= 0) THEN
    UPDATE "StockAlert" SET "readyAt" = now()
    WHERE "productId" = NEW."id" AND "readyAt" IS NULL AND ("variantId" IS NULL OR NOT OLD."isActive");
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "Product_restocked" AFTER UPDATE OF "quantity", "isActive" ON "Product"
  FOR EACH ROW EXECUTE FUNCTION afia_product_restocked();

CREATE FUNCTION afia_variant_restocked() RETURNS trigger AS $$
BEGIN
  IF NEW."isActive" AND NEW."quantity" > 0 AND (NOT OLD."isActive" OR OLD."quantity" <= 0) THEN
    UPDATE "StockAlert" SET "readyAt" = now() WHERE "variantId" = NEW."id" AND "readyAt" IS NULL;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ProductVariant_restocked" AFTER UPDATE OF "quantity", "isActive" ON "ProductVariant"
  FOR EACH ROW EXECUTE FUNCTION afia_variant_restocked();
