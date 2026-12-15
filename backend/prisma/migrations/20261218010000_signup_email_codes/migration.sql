-- Email sign-up: the account is made only after the emailed code is entered.
ALTER TYPE "EmailCodePurpose" ADD VALUE 'SIGNUP';

ALTER TABLE "EmailCode" ADD COLUMN "pendingPasswordHash" TEXT,
ADD COLUMN "pendingName" TEXT;
