const service = require("./invoice.service");
// The PDF maker is the slowest thing to load: only when someone asks for a PDF.
const pdf = () => require("./document.pdf");
const { limit } = require("../../utils/rateLimit");
const { getSummary, getStaffBoard } = require("./summary.service");
const debtors = require("./debtors.service");

const create = async (req, res) => {
  res.status(201).json({ invoice: await service.createInvoice(req.params.shopId, req.user, req.body) });
};

const list = async (req, res) => {
  res.json(await service.listInvoices(req.params.shopId, req.user.id, req.validatedQuery));
};

const get = async (req, res) => {
  res.json({ invoice: await service.getOwnedInvoice(req.params.shopId, req.params.invoiceId, req.user.id) });
};

const pay = async (req, res) => {
  res.json({ invoice: await service.payInvoice(req.params.shopId, req.params.invoiceId, req.user, req.body) });
};

const cancel = async (req, res) => {
  res.json({ invoice: await service.cancelInvoice(req.params.shopId, req.params.invoiceId, req.user) });
};

const confirmTransfer = async (req, res) => {
  res.json({ invoice: await service.confirmTransfer(req.params.shopId, req.params.invoiceId, req.user) });
};

const customers = async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
  res.json({ customers: await service.listCustomers(req.params.shopId, req.user.id, q) });
};

const summary = async (req, res) => {
  res.json(await getSummary(req.params.shopId, req.user.id));
};

const stock = async (req, res) => {
  const { shopId, productId } = req.params;
  res.json({ product: await service.adjustStock(shopId, productId, req.user, req.body) });
};

const publicDocument = async (req, res) => {
  res.json({ document: await service.getPublicDocument(req.params.token) });
};

// The same document as a downloadable A4 PDF. Building one costs CPU, so it's rate limited per IP.
const publicDocumentPdf = async (req, res) => {
  await limit(`doc-pdf:${req.ip}`, 60, 10 * 60_000, "Too many downloads. Please wait a few minutes and try again.");
  const doc = await service.getPublicDocument(req.params.token);
  const bytes = await pdf().renderDocumentPdf(doc, req.params.token);
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `${req.query.view === "1" ? "inline" : "attachment"}; filename="${pdf().fileName(doc)}"`,
    // Status changes (paid, cancelled) change the PDF, and it holds a customer's details.
    "Cache-Control": "private, no-store",
    // Lets the web app read the file name when it downloads across origins.
    "Access-Control-Expose-Headers": "Content-Disposition",
  });
  res.send(bytes);
};

const staffBoard = async (req, res) => {
  const period = ["today", "week", "month"].includes(req.query.period) ? req.query.period : "week";
  res.json(await getStaffBoard(req.params.shopId, req.user.id, period));
};

const addPayment = async (req, res) => {
  res.status(201).json({ invoice: await service.recordPayment(req.params.shopId, req.params.invoiceId, req.user, req.body) });
};
const listDebtors = async (req, res) => {
  res.json(await debtors.listDebtors(req.params.shopId, req.user.id));
};
const getDebtor = async (req, res) => {
  res.json(await debtors.getDebtor(req.params.shopId, req.params.customerId, req.user.id));
};
const markReminded = async (req, res) => {
  await debtors.markReminded(req.params.shopId, req.params.customerId, req.user);
  res.status(204).end();
};

module.exports = { addPayment, listDebtors, getDebtor, markReminded, staffBoard, create, list, get, pay, cancel, confirmTransfer, customers, summary, stock, publicDocument, publicDocumentPdf };
