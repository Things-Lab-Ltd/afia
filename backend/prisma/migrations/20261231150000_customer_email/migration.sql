-- Sellers can note a customer's email on a sale. It goes on the receipt (Invoice.customerEmail),
-- so the buyer finds it under My orders once that email is confirmed on their Afia account.
ALTER TABLE "Customer" ADD COLUMN "email" TEXT;
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_email_lower" CHECK ("email" IS NULL OR "email" = lower(btrim("email")));
CREATE INDEX "Customer_shopId_email_idx" ON "Customer"("shopId", "email");
