// Receipts for cheap 58mm Bluetooth thermal printers (ESC/POS, 32 characters a line in the normal font).
// These printers only know basic ASCII reliably, so ₦ becomes "N" and accents are dropped.
import type { PublicDocument } from "./types";

const WIDTH = 32;
const ESC = 0x1b;
const GS = 0x1d;

const ascii = (text: string) =>
  text
    .replace(/₦/g, "N")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e\n]/g, "?");

const naira = (kobo: number) => `N${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Wraps on spaces; breaks words longer than a line.
const wrap = (text: string, width = WIDTH) => {
  const out: string[] = [];
  for (const para of ascii(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      for (let w = word; w; ) {
        const room = line ? width - line.length - 1 : width;
        if (w.length <= room) {
          line = line ? `${line} ${w}` : w;
          w = "";
        } else if (!line) {
          out.push(w.slice(0, width));
          w = w.slice(width);
        } else {
          out.push(line);
          line = "";
        }
      }
    }
    out.push(line);
  }
  return out;
};

// "Label ........ value" on one line.
const pair = (left: string, right: string) => {
  const l = ascii(left);
  const r = ascii(right);
  const space = WIDTH - l.length - r.length;
  return space >= 1 ? l + " ".repeat(space) : `${l}\n${" ".repeat(Math.max(0, WIDTH - r.length))}${r}`;
};

class Builder {
  private bytes: number[] = [];
  raw(...b: number[]) {
    this.bytes.push(...b);
    return this;
  }
  text(s: string) {
    for (const ch of ascii(s)) this.bytes.push(ch.charCodeAt(0));
    return this;
  }
  line(s = "") {
    return this.text(s).raw(0x0a);
  }
  lines(list: string[]) {
    list.forEach((l) => this.line(l));
    return this;
  }
  align(a: "left" | "center") {
    return this.raw(ESC, 0x61, a === "center" ? 1 : 0);
  }
  bold(on: boolean) {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }
  big(on: boolean) {
    return this.raw(GS, 0x21, on ? 0x11 : 0x00);
  }
  rule() {
    return this.line("-".repeat(WIDTH));
  }
  build() {
    return new Uint8Array(this.bytes);
  }
}

export function receiptBytes(doc: PublicDocument, { link }: { link?: string } = {}) {
  const paid = doc.status === "PAID";
  const number = paid && doc.receiptRef ? doc.receiptRef : doc.invoiceRef;
  const when = new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(doc.paidAt ?? doc.issuedAt));
  const b = new Builder().raw(ESC, 0x40); // reset

  b.align("center").bold(true).lines(wrap(doc.shop.name)).bold(false);
  const where = [doc.shop.shopNumber && `Shop ${doc.shop.shopNumber}`, doc.shop.building, doc.shop.area].filter(Boolean).join(", ");
  if (where) b.lines(wrap(where));
  if (doc.shop.phone) b.line(doc.shop.phone.replace(/^\+234/, "0"));
  b.line().bold(true).line(paid ? `RECEIPT ${number}` : doc.status === "CANCELLED" ? `CANCELLED ${number}` : `INVOICE ${number}`).bold(false).line(when);
  b.align("left").rule();

  for (const item of doc.items) {
    b.lines(wrap(item.description));
    b.line(pair(`  ${item.quantity} x ${naira(item.unitPriceKobo)}`, naira(item.lineTotalKobo)));
  }
  b.rule();
  if (doc.discountKobo > 0 || doc.deliveryKobo > 0) b.line(pair("Subtotal", naira(doc.subtotalKobo)));
  if (doc.discountKobo > 0) b.line(pair("Discount", `-${naira(doc.discountKobo)}`));
  if (doc.deliveryKobo > 0) b.line(pair("Delivery", naira(doc.deliveryKobo)));
  b.bold(true).line(pair(paid ? "TOTAL PAID" : "TOTAL", naira(doc.totalKobo))).bold(false);
  if (!paid && (doc.paidKobo ?? 0) > 0) {
    b.line(pair("Paid so far", naira(doc.paidKobo!)));
    b.bold(true).line(pair("BALANCE", naira(doc.totalKobo - doc.paidKobo!))).bold(false);
  }
  if (paid && doc.paymentMethod) b.line(pair("Paid with", doc.paymentMethod.toLowerCase()));
  if (doc.customerName) b.line(pair("Customer", doc.customerName));
  if (doc.servedBy) b.line(pair("Served by", doc.servedBy));
  b.rule().align("center").line("Thank you!");
  if (link) b.lines(wrap(link));
  // Feed past the tear bar, then cut on printers that have a cutter.
  return b.line().line().line().raw(GS, 0x56, 0x42, 0x00).build();
}
