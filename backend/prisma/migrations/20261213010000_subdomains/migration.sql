-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "subdomain" TEXT;

-- CreateTable
CREATE TABLE "RetiredSubdomain" (
    "name" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "retiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetiredSubdomain_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "RetiredSubdomain_shopId_idx" ON "RetiredSubdomain"("shopId");

-- CreateIndex
CREATE UNIQUE INDEX "Shop_subdomain_key" ON "Shop"("subdomain");

-- AddForeignKey
ALTER TABLE "RetiredSubdomain" ADD CONSTRAINT "RetiredSubdomain_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Lowercase letters, digits and inner hyphens, 3 to 30 long, no "xn--" lookalikes.
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_subdomain_format" CHECK ("subdomain" IS NULL OR ("subdomain" ~ '^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$' AND "subdomain" NOT LIKE '%--%'));
