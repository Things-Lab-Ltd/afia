-- ID checks: the kind of CAC registration (RC company, BN business name, IT trustees), sent to the
-- records as company_type, and when the owner agreed to the check (NDPA 2023).
CREATE TYPE "CacCompanyType" AS ENUM ('COMPANY', 'BUSINESS_NAME', 'INCORPORATED_TRUSTEES');

ALTER TABLE "ShopKyc" ADD COLUMN "companyType" "CacCompanyType",
ADD COLUMN "consentAt" TIMESTAMP(3);

-- Only CAC checks have a registration type. (Older CAC checks have none, so it isn't required.)
ALTER TABLE "ShopKyc" ADD CONSTRAINT "ShopKyc_company_type" CHECK ("kind" = 'CAC' OR "companyType" IS NULL);
