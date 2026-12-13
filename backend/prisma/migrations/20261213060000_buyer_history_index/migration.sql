-- DropIndex
DROP INDEX "Customer_phone_idx";

-- CreateIndex
CREATE INDEX "Invoice_customerPhone_createdAt_idx" ON "Invoice"("customerPhone", "createdAt" DESC);

