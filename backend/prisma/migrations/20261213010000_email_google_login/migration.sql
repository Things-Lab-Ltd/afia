-- CreateEnum
CREATE TYPE "EmailCodePurpose" AS ENUM ('LOGIN', 'VERIFY', 'RESET_PASSWORD');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "email" TEXT,
ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "googleId" TEXT,
ADD COLUMN     "passwordHash" TEXT,
ALTER COLUMN "phone" DROP NOT NULL;

-- CreateTable
CREATE TABLE "EmailCode" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" "EmailCodePurpose" NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailCode_email_purpose_createdAt_idx" ON "EmailCode"("email", "purpose", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");


-- Hand-written: every account keeps at least one way to log in.
ALTER TABLE "User" ADD CONSTRAINT "User_has_login" CHECK ("phone" IS NOT NULL OR "email" IS NOT NULL OR "googleId" IS NOT NULL);
-- Emails are compared exactly, so they're stored trimmed and lower-case (the API normalises them).
ALTER TABLE "User" ADD CONSTRAINT "User_email_normalised" CHECK ("email" IS NULL OR ("email" = lower(btrim("email")) AND length("email") BETWEEN 3 AND 254));
-- A password is used with an email, so there's no password without one.
ALTER TABLE "User" ADD CONSTRAINT "User_password_needs_email" CHECK ("passwordHash" IS NULL OR "email" IS NOT NULL);
-- A verified mark only makes sense with an email.
ALTER TABLE "User" ADD CONSTRAINT "User_verified_needs_email" CHECK ("emailVerifiedAt" IS NULL OR "email" IS NOT NULL);
ALTER TABLE "EmailCode" ADD CONSTRAINT "EmailCode_email_normalised" CHECK ("email" = lower(btrim("email")));
