-- Staff are invited by email (phone login is off until SMS codes can be sent). Older invites keep
-- their phone number; new ones carry an email, and a phone only if the owner adds one for WhatsApp.
ALTER TABLE "ShopMember" ADD COLUMN "email" TEXT;
ALTER TABLE "ShopMember" ALTER COLUMN "phone" DROP NOT NULL;

CREATE UNIQUE INDEX "ShopMember_shopId_email_key" ON "ShopMember"("shopId", "email");
CREATE INDEX "ShopMember_email_idx" ON "ShopMember"("email");

-- Every invite needs a way to find the person, and emails are stored trimmed and lower-case.
ALTER TABLE "ShopMember" ADD CONSTRAINT "ShopMember_contact" CHECK ("email" IS NOT NULL OR "phone" IS NOT NULL);
ALTER TABLE "ShopMember" ADD CONSTRAINT "ShopMember_email_lower" CHECK ("email" IS NULL OR "email" = lower(btrim("email")));
