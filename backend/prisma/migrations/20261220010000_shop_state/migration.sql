-- The state a shop is in (or an online store is based in): "Lagos", "FCT", ... Until now every
-- shop had to be in Enugu State, so existing shops are Enugu.
ALTER TABLE "Shop" ADD COLUMN "state" TEXT;
UPDATE "Shop" SET "state" = 'Enugu';
