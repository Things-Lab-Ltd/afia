const prisma = require("../../config/prismaClient");
const { mailAvailable, sendMail } = require("../auth/mail.service");
const { appUrl } = require("../../utils/appUrl");
const { naira } = require("../../utils/money");
const { renderEmail } = require("../../services/emailTemplate");

// Emails the buyer about their storefront order: when it's placed (or first paid online) and each
// time the shop moves it on. Only when the buyer gave an email; without one nothing is sent and
// nothing fails. Awaited by callers but never throws: an email problem must not undo an order.

const STEPS = {
  placed: { subject: (shop) => `Your order from ${shop} is in`, line: "The shop has your order and will confirm it soon." },
  paid: { subject: (shop) => `Payment received: your order from ${shop}`, line: "Your payment went through. The shop will confirm your order soon." },
  CONFIRMED: { subject: (shop) => `${shop} confirmed your order`, line: "The shop confirmed your order and is getting it ready." },
  ON_THE_WAY: { subject: () => "Your order is on the way", line: "Your order has left the shop and is on its way to you." },
  READY_FOR_PICKUP: { subject: () => "Your order is ready for pickup", line: "Your order is ready. You can pick it up at the shop." },
  COMPLETED: { subject: () => "Your order is complete", line: "Your order is complete. Thank you for buying on Afia." },
};

const emailBuyer = async (invoiceId, step) => {
  const s = STEPS[step];
  if (!s || !mailAvailable()) return;
  try {
    const inv = await prisma.invoice.findUnique({
      where: { id: invoiceId },
      select: {
        invoiceRef: true,
        customerName: true,
        customerEmail: true,
        publicToken: true,
        totalKobo: true,
        paidKobo: true,
        fulfillment: true,
        deliveryZone: true,
        items: { select: { description: true, quantity: true } },
        shop: { select: { name: true, phone: true, whatsapp: true } },
      },
    });
    if (!inv?.customerEmail || !inv.publicToken) return;
    const url = appUrl(`/i/${inv.publicToken}`);
    const items = inv.items.map((i) => `${i.quantity} × ${i.description}`).join(", ");
    const how = inv.fulfillment === "DELIVERY" ? `Delivery${inv.deliveryZone ? ` to ${inv.deliveryZone}` : ""}` : inv.fulfillment === "PICKUP" ? "Pickup at the shop" : null;
    const contact = inv.shop.whatsapp || inv.shop.phone;
    const details = [
      ["Order", inv.invoiceRef],
      ["Items", items.length > 300 ? `${items.slice(0, 297)}…` : items],
      ["Total", naira(inv.totalKobo)],
      ...(inv.paidKobo > 0n && inv.paidKobo < inv.totalKobo ? [["Paid so far", naira(inv.paidKobo)]] : []),
      ...(how ? [["How you get it", how]] : []),
      ...(contact ? [[`Contact ${inv.shop.name}`, contact]] : []),
    ];
    const hello = inv.customerName ? `Hi ${inv.customerName.split(" ")[0]},` : "Hi,";
    const subject = s.subject(inv.shop.name);
    await sendMail({
      to: inv.customerEmail,
      subject,
      ...renderEmail({
        preheader: s.line,
        tag: "Your order",
        tone: "brand",
        heading: subject,
        paragraphs: [hello, s.line],
        details,
        button: { label: "View your order", url },
        reason: `You got this email because you ordered from ${inv.shop.name} on Afia with this address.`,
        text: `${hello}\n\n${s.line}\n\n${details.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${url}`,
      }),
    });
  } catch (err) {
    console.error(`[mail] order ${invoiceId} (${step}):`, err.message);
  }
};

module.exports = { emailBuyer };
