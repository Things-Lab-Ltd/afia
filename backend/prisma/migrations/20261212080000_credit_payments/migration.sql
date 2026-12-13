-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "creditAt" TIMESTAMP(3),
ADD COLUMN     "paidKobo" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "remindedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "InvoicePayment" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountKobo" BIGINT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receivedById" TEXT,
    "note" TEXT,

    CONSTRAINT "InvoicePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoicePayment_shopId_receivedAt_idx" ON "InvoicePayment"("shopId", "receivedAt");

-- CreateIndex
CREATE INDEX "InvoicePayment_invoiceId_idx" ON "InvoicePayment"("invoiceId");

-- CreateIndex
CREATE INDEX "Invoice_shopId_creditAt_idx" ON "Invoice"("shopId", "creditAt");

-- AddForeignKey
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_amount_positive" CHECK ("amountKobo" > 0);
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_paid_within_total" CHECK ("paidKobo" >= 0 AND "paidKobo" <= "totalKobo");

-- Backfill: every invoice that was ever paid gets its payment row, so the ledger is complete.
INSERT INTO "InvoicePayment" ("id", "shopId", "invoiceId", "amountKobo", "method", "receivedAt", "receivedById")
SELECT gen_random_uuid(), "shopId", "id", "totalKobo", COALESCE("paymentMethod", 'OTHER'), "paidAt", "paidById"
FROM "Invoice"
WHERE "paidAt" IS NOT NULL AND "totalKobo" > 0;

UPDATE "Invoice" SET "paidKobo" = "totalKobo" WHERE "paidAt" IS NOT NULL;

-- Who owes: open credit sales per shop.
CREATE INDEX "Invoice_open_credit" ON "Invoice"("shopId", "customerId") WHERE "creditAt" IS NOT NULL AND status = 'UNPAID';
