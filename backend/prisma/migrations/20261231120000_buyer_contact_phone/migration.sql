-- A phone number the person typed in themselves (not proven by an SMS code). Used so shops can
-- reach them and to fill in checkout. It is never used to log in, and never to show receipts.
ALTER TABLE "User" ADD COLUMN "contactPhone" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_contactPhone_format" CHECK ("contactPhone" IS NULL OR "contactPhone" ~ '^\+234[0-9]{10}$');

-- A signed-in buyer's orders are also found by the email on the order.
CREATE INDEX "Invoice_customerEmail_createdAt_idx" ON "Invoice"("customerEmail", "createdAt" DESC);
