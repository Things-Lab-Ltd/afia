-- Days each person used Afia while signed in (daily / weekly / monthly active users).
CREATE TABLE "UserActiveDay" (
    "userId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    CONSTRAINT "UserActiveDay_pkey" PRIMARY KEY ("userId","day")
);
CREATE INDEX "UserActiveDay_day_idx" ON "UserActiveDay"("day");
ALTER TABLE "UserActiveDay" ADD CONSTRAINT "UserActiveDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
