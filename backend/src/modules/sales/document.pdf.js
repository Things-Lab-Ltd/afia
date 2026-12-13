const path = require("path");
const PDFDocument = require("pdfkit");
const sharp = require("sharp");
const { naira } = require("../../utils/money");
const { appUrl } = require("../../utils/appUrl");

// A real A4 PDF of an invoice or receipt, built on the server (not a printout of the web page).
// Same content as the web document (frontend components/docs/DocumentView.tsx); keep them in step.

const FONT = path.join(__dirname, "../../../assets/fonts");
const C = { ink: "#17150f", muted: "#78716c", faint: "#a8a29e", line: "#e7e5e4", soft: "#f5f5f4", brand: "#128056", brandDark: "#0e513a", brandSoft: "#ecf7f1", amber: "#fbb53c", red: "#fca5a5" };
const M = 48; // page margin (points)

const dateFmt = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
const timeFmt = new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });
const date = (d) => dateFmt.format(new Date(d));
const dateTime = (d) => `${date(d)}, ${timeFmt.format(new Date(d))}`;
const localPhone = (p) => (p ? p.replace(/^\+234/, "0") : "");
const PAY = { CASH: "cash", TRANSFER: "bank transfer", POS: "POS", OTHER: "other means" };
const ORDER_STEP = { NEW: "New", CONFIRMED: "Confirmed", ON_THE_WAY: "On the way", READY_FOR_PICKUP: "Ready for pickup" };

const locationLine = (s) =>
  [
    s.shopNumber && `Shop ${s.shopNumber}`,
    s.line && (/^line\b/i.test(s.line) ? s.line : `Line ${s.line}`),
    s.floor && `Floor ${s.floor}`,
    s.building,
    s.addressLine,
    s.area,
    s.landmark && `near ${s.landmark.trim().replace(/^near\s+/i, "")}`,
  ]
    .filter(Boolean)
    .join(", ");

// The shop's logo as a small PNG, only from our own storage (never an arbitrary address), or null.
const LOGO_HOSTS = () => [new URL(process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 4000}`).origin, "https://res.cloudinary.com"];
const loadLogo = async (url) => {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!LOGO_HOSTS().includes(u.origin) || (u.origin === "https://res.cloudinary.com" && !u.pathname.includes("/afia/"))) return null;
    const res = await fetch(u, { signal: AbortSignal.timeout(3000), redirect: "error" });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > 2_000_000) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 2_000_000) return null;
    return await sharp(buf).resize(160, 160, { fit: "cover" }).png().toBuffer();
  } catch {
    return null; // a missing logo must never stop the PDF
  }
};

// What the document is: kind label and its number.
const kindOf = (doc) => {
  const receipt = doc.status === "PAID";
  return { receipt, label: receipt ? "RECEIPT" : doc.source === "STOREFRONT" ? "ORDER" : "INVOICE", ref: receipt ? doc.receiptRef : doc.invoiceRef };
};

const fileName = (doc) => `${kindOf(doc).ref}.pdf`;

// Renders the document; resolves with the PDF bytes.
const renderDocumentPdf = async (doc, token) => {
  const logo = await loadLogo(doc.shop.logoUrl);
  const { receipt, label, ref } = kindOf(doc);
  const cancelled = doc.status === "CANCELLED";
  const order = doc.source === "STOREFRONT";

  const pdf = new PDFDocument({
    size: "A4",
    margins: { top: M, bottom: M, left: M, right: M },
    bufferPages: true,
    info: { Title: `${label[0]}${label.slice(1).toLowerCase()} ${ref} from ${doc.shop.name}`, Author: doc.shop.name, Creator: "Afia", Producer: "Afia" },
  });
  pdf.registerFont("R", path.join(FONT, "NotoSans-Regular.ttf"));
  pdf.registerFont("B", path.join(FONT, "NotoSans-Bold.ttf"));
  const chunks = [];
  pdf.on("data", (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
  });

  const W = pdf.page.width - 2 * M; // content width
  const L = M;
  const R = M + W;
  const text = (s, x, y, o = {}) => pdf.font(o.bold ? "B" : "R").fontSize(o.size ?? 10).fillColor(o.color ?? C.ink).text(String(s), x, y, { lineBreak: o.width != null, ...o });
  const hr = (y, color = C.line, dash) => {
    pdf.save().moveTo(L, y).lineTo(R, y).lineWidth(0.8).strokeColor(color);
    if (dash) pdf.dash(3, { space: 3 });
    pdf.stroke().restore();
  };
  // Starts a new page when fewer than `need` points are left.
  const room = (need) => {
    if (pdf.y + need > pdf.page.height - M - 30) {
      pdf.addPage();
      pdf.y = M;
      return true;
    }
    return false;
  };

  // Top colour strip: green paid, amber unpaid, grey cancelled.
  pdf.rect(0, 0, pdf.page.width, 8).fill(receipt ? C.brand : cancelled ? C.line : C.amber);

  // Header: logo + shop, and the kind + number on the right.
  let y = M;
  if (logo) {
    pdf.save().roundedRect(L, y, 48, 48, 12).clip().image(logo, L, y, { width: 48, height: 48 }).restore();
  } else {
    pdf.roundedRect(L, y, 48, 48, 12).fill(C.brandSoft);
    text(doc.shop.name.trim()[0]?.toUpperCase() ?? "A", L, y + 11, { bold: true, size: 20, color: C.brandDark, width: 48, align: "center" });
  }
  const headW = W - 60 - 200;
  // The full shop name, wrapped (never cut short).
  text(doc.shop.name, L + 60, y + 2, { bold: true, size: 16, width: headW, lineGap: -2 });
  text(localPhone(doc.shop.phone), L + 60, pdf.y + 2, { size: 10, color: C.muted, width: headW });
  const headBottom = Math.max(y + 48, pdf.y);
  text(label, R - 200, y + 4, { bold: true, size: 9, color: C.faint, width: 200, align: "right", characterSpacing: 1.5 });
  text(ref, R - 200, y + 18, { bold: true, size: 14, width: 200, align: "right" });
  y = headBottom + 16;
  hr(y);
  y += 16;

  // Status line.
  if (receipt) {
    const how = doc.paymentMethod === "ONLINE" ? "Paid online" : `Paid${doc.paymentMethod ? ` by ${PAY[doc.paymentMethod]}` : ""}`;
    pdf.roundedRect(L, y, W, 44, 10).fill(C.brandSoft);
    text(how, L + 14, y + 7, { bold: true, size: 11, color: C.brandDark });
    if (doc.paidAt) text(dateTime(doc.paidAt), L + 14, y + 23, { size: 9.5, color: C.brandDark });
    y += 58;
  } else if (order && doc.orderStatus && !cancelled) {
    const where = doc.fulfillment === "DELIVERY" ? `Delivery${doc.deliveryZone ? ` to ${doc.deliveryZone}` : ""}` : "Pickup from the shop";
    const step = doc.orderStatus === "COMPLETED" ? (doc.fulfillment === "PICKUP" ? "Collected" : "Delivered") : ORDER_STEP[doc.orderStatus];
    pdf.roundedRect(L, y, W, 44, 10).fill(C.soft);
    text(where, L + 14, y + 7, { size: 9.5, color: C.muted });
    text(step, L + 14, y + 21, { bold: true, size: 11 });
    y += 58;
  }

  // Billed to / issued.
  const half = W / 2 - 10;
  text("Billed to", L, y, { bold: true, size: 9, color: C.faint });
  text(doc.customerName || "Walk-in customer", L, y + 13, { bold: true, size: 10.5, width: half });
  let leftY = pdf.y;
  if (doc.customerPhone) leftY = (text(localPhone(doc.customerPhone), L, leftY + 1, { size: 9.5, color: C.muted, width: half }), pdf.y);
  text("Issued", R - half, y, { bold: true, size: 9, color: C.faint, width: half, align: "right" });
  text(date(doc.issuedAt), R - half, y + 13, { bold: true, size: 10.5, width: half, align: "right" });
  let rightY = pdf.y;
  const sub = !receipt && doc.dueAt ? `Due ${date(doc.dueAt)}` : receipt ? `For ${order ? "order" : "invoice"} ${doc.invoiceRef}` : null;
  if (sub) rightY = (text(sub, R - half, rightY + 1, { size: 9.5, color: C.muted, width: half, align: "right" }), pdf.y);
  y = Math.max(leftY, rightY) + 22;

  // Items. Columns: item | qty | amount.
  const qtyX = R - 190;
  const amtW = 120;
  const itemW = qtyX - L - 10;
  const head = (at) => {
    text("ITEM", L, at, { bold: true, size: 8.5, color: C.faint, characterSpacing: 0.8 });
    text("QTY", qtyX, at, { bold: true, size: 8.5, color: C.faint, width: 60, align: "center", characterSpacing: 0.8 });
    text("AMOUNT", R - amtW, at, { bold: true, size: 8.5, color: C.faint, width: amtW, align: "right", characterSpacing: 0.8 });
    pdf.y = at + 16;
    hr(pdf.y, "#d6d3d1");
    pdf.y += 8;
  };
  head(y);
  const itemsTop = y;
  for (const item of doc.items) {
    const h = pdf.font("B").fontSize(10).heightOfString(item.description, { width: itemW }) + 18;
    if (room(h + 10)) head(pdf.y);
    const top = pdf.y;
    text(item.description, L, top, { bold: true, size: 10, width: itemW });
    text(`${naira(item.unitPriceKobo)} each`, L, pdf.y + 1, { size: 9, color: C.muted, width: itemW });
    const bottom = pdf.y;
    text(String(item.quantity), qtyX, top, { size: 10, width: 60, align: "center" });
    text(naira(item.lineTotalKobo), R - amtW, top, { bold: true, size: 10, width: amtW, align: "right" });
    pdf.y = Math.max(bottom, top + 14) + 6;
    hr(pdf.y, "#f0efed");
    pdf.y += 7;
  }

  // Totals, right-aligned.
  room(120);
  const tW = 240;
  const tX = R - tW;
  const row = (k, v, o = {}) => {
    const at = pdf.y;
    text(k, tX, at, { size: o.size ?? 10, bold: o.bold, color: o.bold ? C.ink : C.muted });
    text(v, tX, at, { size: o.size ?? 10, bold: true, width: tW, align: "right" });
    pdf.y = at + (o.size ?? 10) + 8;
  };
  pdf.y += 4;
  row("Subtotal", naira(doc.subtotalKobo));
  if (doc.discountKobo > 0) row("Discount", `− ${naira(doc.discountKobo)}`);
  if (doc.deliveryKobo > 0) row("Delivery", naira(doc.deliveryKobo));
  pdf.save().moveTo(tX, pdf.y).lineTo(R, pdf.y).lineWidth(0.8).strokeColor("#d6d3d1").stroke().restore();
  pdf.y += 8;
  row(receipt ? "Total paid" : "Total due", naira(doc.totalKobo), { bold: true, size: 14 });
  if (!receipt && !cancelled && (doc.paidKobo ?? 0) > 0) {
    row("Paid so far", `− ${naira(doc.paidKobo)}`);
    row("Balance", naira(doc.totalKobo - doc.paidKobo), { bold: true, size: 12 });
  }

  // Note.
  if (doc.note) {
    pdf.y += 10;
    const h = pdf.font("R").fontSize(9.5).heightOfString(doc.note, { width: W - 28 }) + 34;
    room(h);
    const at = pdf.y;
    pdf.roundedRect(L, at, W, h, 10).fill(C.soft);
    text("Note", L + 14, at + 9, { bold: true, size: 9, color: C.muted });
    text(doc.note, L + 14, at + 23, { size: 9.5, width: W - 28 });
    pdf.y = at + h;
  }

  // Footer.
  pdf.y += 22;
  room(90);
  hr(pdf.y, C.line, true);
  pdf.y += 14;
  const centre = (s, o = {}) => text(s, L, pdf.y, { size: 9.5, color: C.muted, width: W, align: "center", ...o });
  const where = locationLine(doc.shop);
  if (where) (centre(where), (pdf.y += 3));
  if (doc.servedBy) (centre(`Served by ${doc.servedBy}`), (pdf.y += 3));
  centre(receipt ? "Thank you for your patronage!" : "Thank you for your business.");
  pdf.y += 8;
  const link = appUrl(`/i/${token}`);
  centre("Made with Afia · view online", { size: 8.5, color: C.faint, link, underline: false });

  // "Cancelled" stamp across every page.
  if (cancelled) {
    const range = pdf.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      pdf.switchToPage(i);
      const cx = pdf.page.width / 2;
      const cy = i === range.start ? itemsTop + 50 : pdf.page.height / 2; // over the items, not the footer
      pdf.save().rotate(-12, { origin: [cx, cy] }).opacity(0.55);
      pdf.roundedRect(cx - 150, cy - 34, 300, 68, 14).lineWidth(4).strokeColor(C.red).stroke();
      text("CANCELLED", cx - 150, cy - 17, { bold: true, size: 30, color: C.red, width: 300, align: "center", characterSpacing: 4 });
      pdf.restore();
    }
  }

  // Page numbers when it runs past one page.
  const range = pdf.bufferedPageRange();
  if (range.count > 1) {
    for (let i = range.start; i < range.start + range.count; i++) {
      pdf.switchToPage(i);
      text(`${ref} · page ${i - range.start + 1} of ${range.count}`, L, pdf.page.height - M + 14, { size: 8, color: C.faint, width: W, align: "center", height: 12 });
    }
  }

  pdf.end();
  return done;
};

module.exports = { renderDocumentPdf, fileName };
