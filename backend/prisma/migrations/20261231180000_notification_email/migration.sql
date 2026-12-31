-- Important notifications are also emailed (to a confirmed email). Existing rows stay NONE.
ALTER TABLE "Notification" ADD COLUMN "emailState" "PushState" NOT NULL DEFAULT 'NONE';
ALTER TABLE "Notification" ADD COLUMN "emailAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Notification" ADD COLUMN "emailNextAt" TIMESTAMP(3);
CREATE INDEX "Notification_emailState_createdAt_idx" ON "Notification"("emailState", "createdAt");
