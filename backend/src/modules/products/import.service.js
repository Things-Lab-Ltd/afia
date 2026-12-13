const prisma = require("../../config/prismaClient");
const AppError = require("../../utils/AppError");
const { parseCsv } = require("../../utils/csvParse");
const { row: csvRow, BOM } = require("../../utils/csv");
const { limit } = require("../../utils/rateLimit");
const { getShopAccess } = require("../access/access.service");
const { can } = require("../access/permissions");
const { logActivity } = require("../activity/activity.service");
const { createProductSchema } = require("./product.schemas");
const { describeIssues } = require("../../middleware/validateRequest");

// Bulk import (item 43) from a CSV: Afia's own template (any spreadsheet app can save as CSV), or a
// Meta / WhatsApp Business catalogue export. Rows are checked with the same rules as the product
// form. The file is read again on import: nothing the browser sends back is trusted. Photos in a
// catalogue file are links to other servers; Afia doesn't fetch them (the seller adds photos after).

const MAX_ROWS = 1000;
const CHUNK = 100;

const TEMPLATE_HEADERS = ["name", "price", "quantity", "cost", "category", "description", "barcode"];

const norm = (h) => String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const ALIASES = {
  name: ["name", "product", "product_name", "item", "title"],
  price: ["price", "selling_price", "price_naira", "amount"],
  quantity: ["quantity", "qty", "stock", "inventory", "quantity_to_sell_on_facebook"],
  cost: ["cost", "cost_price", "buying_price"],
  category: ["category", "product_type", "google_product_category"],
  description: ["description", "details"],
  barcode: ["barcode", "gtin", "ean", "upc", "sku_barcode"],
  availability: ["availability"],
  brand: ["brand"],
};

// "₦1,500", "1500.00 NGN", "NGN 1,500.50" → kobo. Empty → null. Anything else → NaN.
const toKobo = (v) => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const m = s.replace(/ngn|₦|naira|,|\s/gi, "").match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return NaN;
  return Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
};
const toInt = (v) => {
  const s = String(v ?? "").replace(/,/g, "").trim();
  if (!s) return null;
  return /^\d+$/.test(s) ? Number(s) : NaN;
};

const readFile = async (shopId, role, csv) => {
  let table;
  try {
    table = parseCsv(csv, { maxRows: MAX_ROWS + 1 });
  } catch {
    throw new AppError(400, `Import up to ${MAX_ROWS} products at a time. Split the file and import in parts.`);
  }
  if (table.length < 2) throw new AppError(400, "The file has no products under the header row");
  const headers = table[0].map(norm);
  const col = {};
  for (const [field, names] of Object.entries(ALIASES)) {
    const i = headers.findIndex((h) => names.includes(h));
    if (i >= 0) col[field] = i;
  }
  if (col.name == null || col.price == null) throw new AppError(400, "The file needs at least a name (or title) column and a price column");
  const format = headers.includes("title") && headers.includes("availability") ? "META" : "AFIA";

  const [categories, existing, codes] = await Promise.all([
    prisma.category.findMany({ select: { id: true, name: true, slug: true } }),
    prisma.product.findMany({ where: { shopId }, select: { name: true } }),
    prisma.shopBarcode.findMany({ where: { shopId }, select: { code: true } }),
  ]);
  const catBy = new Map(categories.flatMap((c) => [[c.name.toLowerCase(), c.id], [c.slug.toLowerCase(), c.id]]));
  const have = new Set(existing.map((p) => p.name.trim().toLowerCase()));
  const takenCodes = new Set(codes.map((c) => c.code));
  const seenNames = new Set();
  const seenCodes = new Set();
  const showCost = can(role, "product.cost");

  const rows = table.slice(1).map((cells, i) => {
    const get = (f) => (col[f] == null ? "" : String(cells[col[f]] ?? "").trim());
    const errors = [];
    const notes = [];
    const priceKobo = toKobo(get("price"));
    let quantity = toInt(get("quantity"));
    if (quantity == null && col.availability != null) quantity = /in stock|available/i.test(get("availability")) ? 1 : 0;
    const costKobo = showCost ? toKobo(get("cost")) : null;
    if (!showCost && get("cost")) notes.push("Cost left out: only the owner or a manager can set it");
    if (Number.isNaN(priceKobo)) errors.push("Price isn't a number");
    if (Number.isNaN(quantity)) errors.push("Quantity isn't a whole number");
    if (Number.isNaN(costKobo)) errors.push("Cost isn't a number");
    const catText = get("category").split(/[>/]/).pop().trim().toLowerCase();
    const categoryId = catText ? (catBy.get(catText) ?? null) : null;
    if (catText && !categoryId) notes.push(`Category "${get("category")}" not found, left empty`);
    const brand = get("brand");
    const description = [get("description"), brand && !get("description").toLowerCase().includes(brand.toLowerCase()) ? `Brand: ${brand}` : ""].filter(Boolean).join("\n") || null;
    const barcode = get("barcode") || null;

    let data = null;
    if (!errors.length) {
      const parsed = createProductSchema.safeParse({
        name: get("name"),
        priceKobo: priceKobo ?? null,
        priceMode: priceKobo == null ? "CALL_FOR_PRICE" : "SHOWN",
        quantity: quantity ?? 0,
        ...(costKobo != null && { costKobo }),
        categoryId,
        description,
        barcode,
      });
      if (parsed.success) data = parsed.data;
      else errors.push(...describeIssues(parsed.error.issues).errors);
    }
    if (data && priceKobo == null) notes.push("No price: set to Call for price");
    const key = get("name").toLowerCase();
    const duplicate = have.has(key);
    if (seenNames.has(key)) errors.push("Same name as an earlier row");
    seenNames.add(key);
    if (barcode) {
      if (takenCodes.has(barcode)) errors.push("Barcode already on one of your products");
      else if (seenCodes.has(barcode)) errors.push("Same barcode as an earlier row");
      seenCodes.add(barcode);
    }
    return { line: i + 2, name: get("name"), data: errors.length ? null : data, errors, notes, duplicate };
  });
  return { format, rows };
};

const summary = ({ format, rows }) => ({
  format,
  total: rows.length,
  ready: rows.filter((r) => r.data && !r.duplicate).length,
  duplicates: rows.filter((r) => r.data && r.duplicate).length,
  invalid: rows.filter((r) => !r.data).length,
});

const view = (r) => ({
  line: r.line,
  name: r.name,
  priceKobo: r.data?.priceKobo ?? null,
  quantity: r.data?.quantity ?? null,
  errors: r.errors,
  notes: r.notes,
  duplicate: r.duplicate,
});

const previewImport = async (shopId, userId, { csv }) => {
  const { role } = await getShopAccess(shopId, userId, "product.edit");
  const read = await readFile(shopId, role, csv);
  return { ...summary(read), rows: read.rows.map(view) };
};

// Adds the rows that passed. Products with the same name as one already in the shop are skipped
// unless the seller asked for them too.
const runImport = async (shopId, user, { csv, includeDuplicates }) => {
  const { role } = await getShopAccess(shopId, user.id, "product.edit");
  await limit(`import:${shopId}`, 10, 3_600_000, "Too many imports this hour. Try again later.");
  const read = await readFile(shopId, role, csv);
  const todo = read.rows.filter((r) => r.data && (includeDuplicates || !r.duplicate));
  let created = 0;
  for (let i = 0; i < todo.length; i += CHUNK) {
    const chunk = todo.slice(i, i + CHUNK);
    await prisma.$transaction(async (tx) => {
      for (const r of chunk) {
        const p = await tx.product.create({ data: { ...r.data, shopId }, select: { id: true } });
        if (r.data.barcode) await tx.shopBarcode.create({ data: { shopId, code: r.data.barcode, productId: p.id } });
      }
    });
    created += chunk.length;
  }
  if (created) {
    await logActivity(null, {
      shopId,
      actor: user,
      action: "product.imported",
      entityType: "shop",
      entityId: shopId,
      summary: `Imported ${created} product${created === 1 ? "" : "s"} from a ${read.format === "META" ? "WhatsApp/Facebook catalogue" : "spreadsheet"}`,
    });
  }
  return { created, ...summary(read) };
};

const template = () =>
  BOM +
  csvRow(TEMPLATE_HEADERS) +
  csvRow(["Indomie Chicken 70g (carton)", "9500", "12", "8800", "", "Carton of 40 packs", ""]) +
  csvRow(["Peak Milk Tin 160g", "650", "48", "", "", "", "6151100050119"]);

module.exports = { previewImport, runImport, template, toKobo, MAX_ROWS };
