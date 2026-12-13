-- CreateEnum
CREATE TYPE "StatKind" AS ENUM ('STORE_VIEW', 'PRODUCT_VIEW', 'WHATSAPP_TAP', 'CALL_TAP', 'DIRECTIONS_TAP', 'SHARE', 'SEARCH');

-- CreateTable
CREATE TABLE "ShopStat" (
    "shopId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "kind" "StatKind" NOT NULL,
    "key" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ShopStat_pkey" PRIMARY KEY ("shopId","day","kind","key")
);

-- CreateTable
CREATE TABLE "SearchStat" (
    "day" DATE NOT NULL,
    "term" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "zeroCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SearchStat_pkey" PRIMARY KEY ("day","term")
);

-- CreateIndex
CREATE INDEX "ShopStat_shopId_kind_day_idx" ON "ShopStat"("shopId", "kind", "day");

-- AddForeignKey
ALTER TABLE "ShopStat" ADD CONSTRAINT "ShopStat_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "ShopStat" ADD CONSTRAINT "ShopStat_count" CHECK ("count" >= 0 AND char_length("key") <= 60);
ALTER TABLE "SearchStat" ADD CONSTRAINT "SearchStat_counts" CHECK ("count" >= 0 AND "zeroCount" >= 0 AND "zeroCount" <= "count" AND char_length("term") BETWEEN 1 AND 60);
