import type { ExpenseCategory } from "./types";

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = {
  STOCK_TRANSPORT: "Transport",
  RENT: "Rent",
  STAFF_PAY: "Staff pay",
  POWER: "Light & fuel",
  LEVY: "Levies & tax",
  PHONE_DATA: "Airtime & data",
  SHOP_SUPPLIES: "Shop supplies",
  FOOD: "Food",
  OTHER: "Other",
};

export const EXPENSE_CATEGORIES = Object.keys(EXPENSE_LABEL) as ExpenseCategory[];

// Enugu calendar date, YYYY-MM-DD.
export const watToday = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(d);
