const { z } = require("zod");
const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { BOM, row } = require("../../utils/csv");
const { watDate, watDateStart, DAY_MS } = require("../../utils/time");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");

const BATCH = 500;
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const rangeSchema = z.object({ from: ymd.optional(), to: ymd.optional() });

const naira = (kobo) => (kobo == null ? "" : (Number(kobo) / 100).toFixed(2));
// Enugu local time, as Excel reads it: "2026-12-12 14:05".
const local = (d) => (d ? new Date(d.getTime() + 3_600_000).toISOString().slice(0, 16).replace("T", " ") : "");

const rangeFor = ({ from, to }) => {
  const toDay = to ?? watDate();
  const fromDay = from ?? `${toDay.slice(0, 8)}01`;
  const start = watDateStart(fromDay);
  const end = new Date(watDateStart(toDay).getTime() + DAY_MS);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw new AppError(400, "Pick a valid date range");
  if (end.getTime() - start.getTime() > 366 * DAY_MS) throw new AppError(400, "Export at most a year at a time");
  return { start, end, label: `${fromDay}_to_${toDay}` };
};

// Pages through a table by id so memory stays flat however big the shop gets.
async function* batches(find) {
  let cursor;
  for (;;) {
    const rows = await find({ take: BATCH, ...(cursor && { cursor: { id: cursor }, skip: 1 }) });
    if (!rows.length) return;
    yield rows;
    if (rows.length < BATCH) return;
    cursor = rows[rows.length - 1].id;
  }
}

const sales = async (shopId, userId, query) => {
  await getShopAccess(shopId, userId, "reports.view");
  const { start, end, label } = rangeFor(query);
  async function* lines() {
    yield BOM + row(["Invoice", "Receipt", "Date", "Status", "Customer", "Customer phone", "Items", "Discount (₦)", "Delivery (₦)", "Total (₦)", "Paid so far (₦)", "Paid with", "On credit", "Sold by"]);
    for await (const rows of batches((page) =>
      prisma.invoice.findMany({
        where: { shopId, issuedAt: { gte: start, lt: end } },
        orderBy: { id: "asc" },
        select: {
          id: true, number: true, invoiceRef: true, receiptNumber: true, receiptRef: true, issuedAt: true, status: true, customerName: true, customerPhone: true,
          discountKobo: true, deliveryKobo: true, totalKobo: true, paidKobo: true, paymentMethod: true, creditAt: true,
          _count: { select: { items: true } }, createdBy: { select: { name: true, phone: true } },
        },
        ...page,
      })
    )) {
      yield rows
        .map((i) =>
          row([
            i.invoiceRef,
            i.receiptRef ?? "",
            local(i.issuedAt),
            i.status.toLowerCase(),
            i.customerName,
            i.customerPhone,
            i._count.items,
            naira(i.discountKobo),
            naira(i.deliveryKobo),
            naira(i.totalKobo),
            naira(i.paidKobo),
            i.paymentMethod?.toLowerCase(),
            i.creditAt ? "yes" : "",
            i.createdBy?.name || i.createdBy?.phone,
          ])
        )
        .join("");
    }
  }
  return { filename: `sales_${label}.csv`, lines };
};

const products = async (shopId, userId) => {
  const { role } = await getShopAccess(shopId, userId, "product.view");
  const withCost = can(role, "product.cost");
  async function* lines() {
    yield BOM + row(["Product", "Option", "Barcode", "Price (₦)", ...(withCost ? ["Cost (₦)", "Lowest price (₦)"] : []), "In stock", "Shown to buyers"]);
    for await (const rows of batches((page) =>
      prisma.product.findMany({
        where: { shopId },
        orderBy: { id: "asc" },
        select: {
          id: true, name: true, barcode: true, priceKobo: true, costKobo: true, minPriceKobo: true, quantity: true, isActive: true,
          variants: { where: { isActive: true }, orderBy: { position: "asc" }, select: { name: true, barcode: true, priceKobo: true, costKobo: true, minPriceKobo: true, quantity: true } },
        },
        ...page,
      })
    )) {
      yield rows
        .flatMap((p) =>
          (p.variants.length ? p.variants : [null]).map((v) =>
            row([
              p.name,
              v?.name ?? "",
              v?.barcode ?? p.barcode,
              naira(v?.priceKobo ?? p.priceKobo),
              ...(withCost ? [naira(v?.costKobo ?? p.costKobo), naira(v?.minPriceKobo ?? p.minPriceKobo)] : []),
              v ? v.quantity : p.quantity,
              p.isActive ? "yes" : "no",
            ])
          )
        )
        .join("");
    }
  }
  return { filename: "products.csv", lines };
};

const expenses = async (shopId, userId, query) => {
  await getShopAccess(shopId, userId, "expense.manage");
  const { start, end, label } = rangeFor(query);
  async function* lines() {
    yield BOM + row(["Date", "Category", "Amount (₦)", "Paid with", "Note", "Recorded by"]);
    for await (const rows of batches((page) =>
      prisma.expense.findMany({
        where: { shopId, spentAt: { gte: start, lt: end } },
        orderBy: { id: "asc" },
        include: { createdBy: { select: { name: true, phone: true } } },
        ...page,
      })
    )) {
      yield rows.map((e) => row([local(e.spentAt), e.category.toLowerCase().replace(/_/g, " "), naira(e.amountKobo), e.method.toLowerCase(), e.note, e.createdBy?.name || e.createdBy?.phone])).join("");
    }
  }
  return { filename: `expenses_${label}.csv`, lines };
};

module.exports = { rangeSchema, sales, products, expenses };
