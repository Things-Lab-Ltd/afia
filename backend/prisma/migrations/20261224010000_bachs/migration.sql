-- Payments through Bachs: the checkout and charge ids, and the shop's share of each payment.
ALTER TABLE "PaymentAttempt" ADD COLUMN "providerRef" TEXT;
ALTER TABLE "PaymentAttempt" ADD COLUMN "chargeId" TEXT;
ALTER TABLE "PaymentAttempt" ADD COLUMN "sellerShareKobo" BIGINT;
CREATE UNIQUE INDEX "PaymentAttempt_providerRef_key" ON "PaymentAttempt"("providerRef");

-- Which provider a shop's payout account was made with. Existing ones are Paystack's, or the
-- development test gateway's.
ALTER TABLE "ShopPayout" ADD COLUMN "provider" TEXT NOT NULL DEFAULT 'paystack';
UPDATE "ShopPayout" SET "provider" = 'test' WHERE "subaccountCode" LIKE 'ACCT_test_%';
