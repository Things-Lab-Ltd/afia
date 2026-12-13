-- Document numbers people can read and trust, e.g. RK7QM26121314004:
--   R receipt / I invoice / O online order, then the shop's fixed 4-character code, then the date
--   and hour issued in Enugu (YYMMDDHH), then the count for that shop, kind and day (001, 002 …).
-- The database assigns them (trigger below), so every way a sale is made gets one, two tills
-- selling at the same moment can't get the same number, and a number never changes once given.

-- Shop codes: letters and digits that can't be misread (no I, O, 0 or 1). 32^4 ≈ 1 million codes.
CREATE FUNCTION afia_shop_code() RETURNS text LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
BEGIN
  LOOP
    candidate := '';
    FOR i IN 1..4 LOOP
      candidate := candidate || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM "Shop" WHERE "code" = candidate);
  END LOOP;
  RETURN candidate;
END $$;

ALTER TABLE "Shop" ADD COLUMN "code" TEXT;
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT "id" FROM "Shop" ORDER BY "createdAt", "id" LOOP
    UPDATE "Shop" SET "code" = afia_shop_code() WHERE "id" = s."id";
  END LOOP;
END $$;
ALTER TABLE "Shop" ALTER COLUMN "code" SET NOT NULL, ALTER COLUMN "code" SET DEFAULT afia_shop_code();
CREATE UNIQUE INDEX "Shop_code_key" ON "Shop"("code");
ALTER TABLE "Shop" ADD CONSTRAINT "Shop_code_format" CHECK ("code" ~ '^[A-HJ-NP-Z2-9]{4}$');

-- CreateTable
CREATE TABLE "DocCounter" (
    "shopId" TEXT NOT NULL,
    "kind" CHAR(1) NOT NULL,
    "day" DATE NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "DocCounter_pkey" PRIMARY KEY ("shopId","kind","day")
);
ALTER TABLE "DocCounter" ADD CONSTRAINT "DocCounter_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocCounter" ADD CONSTRAINT "DocCounter_valid" CHECK ("kind" IN ('I', 'O', 'R') AND "value" > 0);

-- The next number of a kind for a shop, for a moment in time (UTC, as Prisma stores it). The
-- counter row is locked until the transaction ends, so concurrent sales queue for their number.
CREATE FUNCTION afia_next_ref(shop_id text, doc_kind char, at_utc timestamp) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  local_time timestamp := (at_utc AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Lagos';
  shop_code text;
  n int;
BEGIN
  SELECT "code" INTO STRICT shop_code FROM "Shop" WHERE "id" = shop_id;
  INSERT INTO "DocCounter" ("shopId", "kind", "day", "value") VALUES (shop_id, doc_kind, local_time::date, 1)
  ON CONFLICT ("shopId", "kind", "day") DO UPDATE SET "value" = "DocCounter"."value" + 1
  RETURNING "value" INTO n;
  RETURN doc_kind || shop_code || to_char(local_time, 'YYMMDDHH24') || CASE WHEN n < 1000 THEN lpad(n::text, 3, '0') ELSE n::text END;
END $$;

-- Existing sales, numbered in the order they happened.
ALTER TABLE "Invoice" ADD COLUMN "invoiceRef" TEXT, ADD COLUMN "receiptRef" TEXT;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT "id", "shopId", "source", "issuedAt" FROM "Invoice" ORDER BY "issuedAt", "id" LOOP
    UPDATE "Invoice" SET "invoiceRef" = afia_next_ref(r."shopId", CASE WHEN r."source" = 'STOREFRONT' THEN 'O' ELSE 'I' END, r."issuedAt") WHERE "id" = r."id";
  END LOOP;
  FOR r IN SELECT "id", "shopId", "paidAt", "issuedAt" FROM "Invoice" WHERE "receiptNumber" IS NOT NULL ORDER BY COALESCE("paidAt", "issuedAt"), "id" LOOP
    UPDATE "Invoice" SET "receiptRef" = afia_next_ref(r."shopId", 'R', COALESCE(r."paidAt", r."issuedAt")) WHERE "id" = r."id";
  END LOOP;
END $$;
ALTER TABLE "Invoice" ALTER COLUMN "invoiceRef" SET NOT NULL, ALTER COLUMN "invoiceRef" SET DEFAULT '';
CREATE UNIQUE INDEX "Invoice_invoiceRef_key" ON "Invoice"("invoiceRef");
CREATE UNIQUE INDEX "Invoice_receiptRef_key" ON "Invoice"("receiptRef");

-- New sales get their number on insert; receipts the moment receiptNumber is set. Numbers given
-- can't be changed or taken away.
CREATE FUNCTION afia_invoice_refs() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE now_utc constant timestamp := now() AT TIME ZONE 'UTC';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."invoiceRef" IS NULL OR NEW."invoiceRef" = '' THEN
      NEW."invoiceRef" := afia_next_ref(NEW."shopId", CASE WHEN NEW."source" = 'STOREFRONT' THEN 'O' ELSE 'I' END, COALESCE(NEW."issuedAt", now_utc));
    END IF;
  ELSE
    IF NEW."invoiceRef" IS DISTINCT FROM OLD."invoiceRef" THEN
      RAISE EXCEPTION 'An invoice number cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD."receiptRef" IS NOT NULL AND NEW."receiptRef" IS DISTINCT FROM OLD."receiptRef" THEN
      RAISE EXCEPTION 'A receipt number cannot be changed' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW."receiptNumber" IS NOT NULL AND NEW."receiptRef" IS NULL THEN
    NEW."receiptRef" := afia_next_ref(NEW."shopId", 'R', COALESCE(NEW."paidAt", now_utc));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Invoice_refs" BEFORE INSERT OR UPDATE ON "Invoice" FOR EACH ROW EXECUTE FUNCTION afia_invoice_refs();

ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_ref_format" CHECK (
  "invoiceRef" ~ '^[IO][A-HJ-NP-Z2-9]{4}[0-9]{11,}$'
  AND ("receiptRef" IS NULL OR "receiptRef" ~ '^R[A-HJ-NP-Z2-9]{4}[0-9]{11,}$')
  AND (("receiptNumber" IS NULL) = ("receiptRef" IS NULL))
);
