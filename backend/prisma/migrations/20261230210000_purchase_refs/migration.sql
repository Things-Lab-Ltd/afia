-- Purchases get document numbers in the same format as invoices and receipts (see
-- 20261216020000_document_numbers), e.g. PK7QM26121809001: P purchase, the shop's 4-character
-- code, the date and hour bought in Enugu (YYMMDDHH), then the count for that shop that day.
-- Replaces the old "PUR-0002" label. Purchase.number stays as the internal counter.

ALTER TABLE "DocCounter" DROP CONSTRAINT "DocCounter_valid";
ALTER TABLE "DocCounter" ADD CONSTRAINT "DocCounter_valid" CHECK ("kind" IN ('I', 'O', 'R', 'P') AND "value" > 0);

-- Existing purchases, numbered in the order they were bought.
ALTER TABLE "Purchase" ADD COLUMN "ref" TEXT;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT "id", "shopId", "purchasedAt" FROM "Purchase" ORDER BY "purchasedAt", "number", "id" LOOP
    UPDATE "Purchase" SET "ref" = afia_next_ref(r."shopId", 'P', r."purchasedAt") WHERE "id" = r."id";
  END LOOP;
END $$;
ALTER TABLE "Purchase" ALTER COLUMN "ref" SET NOT NULL, ALTER COLUMN "ref" SET DEFAULT '';
CREATE UNIQUE INDEX "Purchase_ref_key" ON "Purchase"("ref");

-- Stock history notes that named a purchase by its old label now use the new number. (The
-- activity log is append-only, so its old lines keep the old label.)
UPDATE "StockMovement" m SET "note" = replace(m."note", 'PUR-' || lpad(p."number"::text, 4, '0'), p."ref")
FROM "Purchase" p WHERE m."purchaseId" = p."id" AND m."note" LIKE '%PUR-%';

-- New purchases get their number on insert. A number given can't be changed.
CREATE FUNCTION afia_purchase_ref() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."ref" IS NULL OR NEW."ref" = '' THEN
      NEW."ref" := afia_next_ref(NEW."shopId", 'P', COALESCE(NEW."purchasedAt", now() AT TIME ZONE 'UTC'));
    END IF;
  ELSIF NEW."ref" IS DISTINCT FROM OLD."ref" THEN
    RAISE EXCEPTION 'A purchase number cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Purchase_ref" BEFORE INSERT OR UPDATE ON "Purchase" FOR EACH ROW EXECUTE FUNCTION afia_purchase_ref();

ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_ref_format" CHECK ("ref" ~ '^P[A-HJ-NP-Z2-9]{4}[0-9]{11,}$');
