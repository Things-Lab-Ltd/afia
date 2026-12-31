const prisma = require("../../config/prismaClient");
const bus = require("../realtime/bus");
const push = require("./push.service");
const emailOutbox = require("./email.outbox");
const { runDigests } = require("./digest");
const { runFanoutOnce } = require("../buyers/fanout");
const { setRunner } = require("../../utils/afterReply");
const { runStockAlertsOnce } = require("../buyers/stockAlert.service");

// Background jobs for notifications, run by every API server:
// - sends phone pushes right after the reply that created them (afterReply.js), when the bus says
//   there's a new one, and every few seconds as a safety net;
// - our host pauses a server with nothing to answer, and its timers with it, so a reply also runs
//   the once-a-minute jobs when they're due;
// - gives up on pushes older than a day, and clears old read notifications;
// - sends shops' messages to their followers, and back-in-stock alerts, a batch at a time.

const POLL_MS = 10_000;
const TICK_MS = 60_000;
const HOUSEKEEPING_MS = 60 * 60 * 1000;
const KEEP_READ_DAYS = 90;

let draining = null;
let again = false;
let timers = [];
let unsubscribe = null;

// Already sending: goes round again for what just arrived. Everyone who asks waits for the end, so
// a server isn't paused while alerts it was asked to send are still going out.
const drain = () => {
  if (draining) {
    again = true;
    return draining;
  }
  draining = (async () => {
    try {
      do {
        again = false;
        await Promise.all([
          (async () => { while ((await push.drainOnce()) > 0); })(),
          (async () => { while ((await emailOutbox.drainOnce()) > 0); })(),
        ]);
      } while (again);
    } catch (err) {
      console.error("push worker:", err.message);
    } finally {
      draining = null;
    }
  })();
  return draining;
};

let fanning = false;
const fanouts = async () => {
  if (fanning) return;
  fanning = true;
  try {
    // A few batches per tick, then yield; the next tick carries on.
    for (let i = 0; i < 20 && (await runFanoutOnce()) > 0; i++);
    for (let i = 0; i < 20 && (await runStockAlertsOnce()) > 0; i++);
  } catch (err) {
    console.error("follower messages:", err.message);
  } finally {
    fanning = false;
  }
};

// Every minute: online checkouts nobody finished, overdue pay small small, refunds waiting to be sent,
// Daily Posts due, owner reports, birthdays, referral and agent checks.
let sweeping = false;
const minutely = async () => {
  if (sweeping) return;
  sweeping = true;
  try {
    // Each job on its own, so one failing never stops the others.
    const jobs = [
      ["payments sweep", () => require("../payments/checkout.service").sweep()],
      ["daily posts", () => require("../posts/post.service").runPosts()],
      ["owner reports", () => require("../reports/ownerReport.service").runReports()],
      ["birthdays", () => require("../loyalty/loyalty.service").runBirthdays()],
      ["follower news", () => require("../buyers/followers.service").runFollowerNews()],
      // Referral rewards and agent commissions: every 15 minutes is plenty.
      ["growth", () => (new Date().getUTCMinutes() % 15 === 0 ? Promise.all([require("../growth/referral.service").runReferrals(), require("../growth/agent.service").runCommissions()]) : Promise.resolve())],
    ];
    for (const [name, run] of jobs) await run().catch((err) => console.error(`${name}:`, err.message));
  } finally {
    sweeping = false;
  }
};

const housekeeping = async () => {
  try {
    await prisma.$executeRaw`
      UPDATE "Notification" SET "pushState" = 'FAILED', "pushNextAt" = NULL
      WHERE "pushState" = 'PENDING' AND "createdAt" <= now() - interval '1 day'`;
    await prisma.$executeRaw`
      UPDATE "Notification" SET "emailState" = 'FAILED', "emailNextAt" = NULL
      WHERE "emailState" = 'PENDING' AND "createdAt" <= now() - interval '1 day'`;
    await prisma.$executeRaw`
      DELETE FROM "Notification"
      WHERE "readAt" IS NOT NULL AND "createdAt" < now() - make_interval(days => ${KEEP_READ_DAYS})`;
    await prisma.$executeRaw`DELETE FROM "DigestRun" WHERE "createdAt" < now() - interval '30 days'`;
    await prisma.$executeRaw`DELETE FROM "Fanout" WHERE "doneAt" < now() - interval '30 days'`;
    // Insights look back at most 90 days (plus 90 to compare); keep a little over a year.
    await prisma.$executeRaw`DELETE FROM "ShopStat" WHERE "day" < CURRENT_DATE - 400`;
    await prisma.$executeRaw`DELETE FROM "SearchStat" WHERE "day" < CURRENT_DATE - 400`;
  } catch (err) {
    console.error("notification housekeeping:", err.message);
  }
};

// The once-a-minute jobs, then whatever alerts they made.
let lastTick = 0;
const tick = async () => {
  lastTick = Date.now();
  await Promise.all([fanouts(), runDigests().catch((err) => console.error("sales summaries:", err.message)), minutely()]);
  await drain();
};

// After a reply: this request's alerts first, then the minute's jobs if no timer has run them.
const afterReply = async ({ alerts }) => {
  if (alerts) await drain();
  if (Date.now() - lastTick >= TICK_MS) await tick();
};

const start = () => {
  if (timers.length) return;
  setRunner(afterReply);
  let pending = null;
  unsubscribe = bus.subscribe(({ event }) => {
    if (event?.type !== "notification") return;
    // Many notifications in one commit wake the worker once.
    clearTimeout(pending);
    pending = setTimeout(drain, 200);
  });
  timers = [setInterval(drain, POLL_MS), setInterval(housekeeping, HOUSEKEEPING_MS), setInterval(fanouts, POLL_MS), setInterval(tick, TICK_MS)];
  timers.forEach((t) => t.unref());
  housekeeping();
};

const stop = () => {
  timers.forEach(clearInterval);
  timers = [];
  setRunner(null);
  unsubscribe?.();
};

module.exports = { start, stop, drain, fanouts, minutely };
