-- A transfer into the shop's Afia account number confirms itself when the money lands.
ALTER TABLE "Invoice" ADD COLUMN "toShopAccount" BOOLEAN NOT NULL DEFAULT false;
