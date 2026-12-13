-- AlterTable
ALTER TABLE "DayClose" ADD COLUMN     "cashExpensesKobo" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "DayClose" ADD CONSTRAINT "DayClose_cash_expenses_nonneg" CHECK ("cashExpensesKobo" >= 0);
