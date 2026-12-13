-- Shop usernames: every shop has one (it's the store link), and changes are rate-limited.

-- Any shop without one gets a placeholder that fits the format; the owner can change it.
UPDATE "Shop" SET "subdomain" = 'shop-' || substr(replace("id", '-', ''), 1, 12) WHERE "subdomain" IS NULL;

-- AlterTable
ALTER TABLE "Shop" ADD COLUMN     "subdomainChangedAt" TIMESTAMP(3),
ALTER COLUMN "subdomain" SET NOT NULL;
