const { Client } = require("pg");

// Cross-server event bus on Postgres LISTEN/NOTIFY.
//
// publish() runs inside the caller's transaction: Postgres delivers the message only if that
// transaction commits, so clients never hear about a sale that rolled back. Every API server
// LISTENs and forwards events to the people connected to it.
//
// Uses DIRECT_URL because LISTEN needs a real session; a transaction-mode pooler drops it.

const CHANNEL = "afia_events";
// Postgres caps a NOTIFY payload at 8000 bytes. Events carry ids and short text only.
const MAX_PAYLOAD = 7500;

const handlers = new Set();
let client = null;
let stopped = false;
let retryMs = 1000;

const dispatch = (raw) => {
  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    return;
  }
  for (const handler of handlers) {
    try {
      handler(message);
    } catch (err) {
      console.error("realtime handler failed", err);
    }
  }
};

const connect = async () => {
  const c = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL });
  c.on("notification", (msg) => msg.channel === CHANNEL && dispatch(msg.payload));
  c.on("error", (err) => {
    console.error("realtime bus connection lost:", err.message);
    reconnect(c);
  });
  c.on("end", () => reconnect(c));
  await c.connect();
  await c.query(`LISTEN ${CHANNEL}`);
  client = c;
  retryMs = 1000;
};

// Tries again with growing gaps (1s, 2s, 4s… up to 30s) until it gets through or stop() is called.
const scheduleConnect = () => {
  setTimeout(() => {
    if (stopped || client) return;
    connect().catch((err) => {
      console.error("realtime bus reconnect failed:", err.message);
      retryMs = Math.min(retryMs * 2, 30_000);
      scheduleConnect();
    });
  }, retryMs).unref();
};

const reconnect = (dead) => {
  if (stopped || client !== dead) return;
  client = null;
  dead.removeAllListeners();
  dead.on("error", () => {});
  dead.end().catch(() => {});
  scheduleConnect();
};

const start = async () => {
  stopped = false;
  if (!client) await connect();
};

const stop = async () => {
  stopped = true;
  const c = client;
  client = null;
  if (c) {
    c.removeAllListeners();
    await c.end().catch(() => {});
  }
};

const subscribe = (handler) => {
  handlers.add(handler);
  return () => handlers.delete(handler);
};

// Queues { to: [userIds], event } for delivery when the transaction commits.
// Large recipient lists are split so no single payload passes the Postgres limit.
const publish = async (tx, userIds, event) => {
  const to = [...new Set(userIds)].filter(Boolean);
  if (!to.length) return;
  const eventJson = JSON.stringify(event);
  if (eventJson.length > MAX_PAYLOAD - 200) throw new Error(`realtime event too large: ${event.type}`);
  const perChunk = Math.max(1, Math.floor((MAX_PAYLOAD - eventJson.length) / 40));
  for (let i = 0; i < to.length; i += perChunk) {
    const payload = JSON.stringify({ to: to.slice(i, i + perChunk), event });
    await tx.$executeRaw`SELECT pg_notify(${CHANNEL}, ${payload})`;
  }
};

module.exports = { start, stop, subscribe, publish, CHANNEL };
