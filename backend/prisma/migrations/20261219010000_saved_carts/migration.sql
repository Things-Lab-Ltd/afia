-- A signed-in buyer's cart at each shop, kept on the server so it follows them to any phone.
CREATE TABLE "SavedCart" (
    "userId" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedCart_pkey" PRIMARY KEY ("userId","shopId")
);

CREATE INDEX "SavedCart_userId_updatedAt_idx" ON "SavedCart"("userId", "updatedAt");
CREATE INDEX "SavedCart_shopId_idx" ON "SavedCart"("shopId");

ALTER TABLE "SavedCart" ADD CONSTRAINT "SavedCart_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SavedCart" ADD CONSTRAINT "SavedCart_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "Shop"("id") ON DELETE CASCADE ON UPDATE CASCADE;
