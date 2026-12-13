-- Suspension gets its own fields instead of reusing the verification rejection reason.
ALTER TABLE "Shop" ADD COLUMN "suspendedAt" TIMESTAMP(3),
ADD COLUMN "suspendedReason" TEXT;

UPDATE "Shop" SET "suspendedAt" = "updatedAt", "suspendedReason" = "rejectionReason", "rejectionReason" = NULL
WHERE status = 'SUSPENDED';
