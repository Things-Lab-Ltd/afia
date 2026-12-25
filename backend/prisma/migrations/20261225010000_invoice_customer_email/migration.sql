-- Optional buyer email from checkout: payment receipts go there.
ALTER TABLE "Invoice" ADD COLUMN "customerEmail" TEXT;
