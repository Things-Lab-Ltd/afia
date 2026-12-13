const { AsyncLocalStorage } = require("node:async_hooks");

// Per-request facts that deep code needs without threading them through every call,
// e.g. "this request comes from a shared shop phone, limited to one shop".
const storage = new AsyncLocalStorage();

const runWith = (context, fn) => storage.run(context, fn);
const current = () => storage.getStore() ?? {};

module.exports = { runWith, current };
