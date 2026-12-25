const app = require("./app");

const REQUIRED = ["DATABASE_URL", "JWT_SECRET", "JWT_REFRESH_SECRET", "OTP_SECRET"];
// ID checks in production need their own fingerprint secret.
if (process.env.NODE_ENV === "production" && process.env.KYC_PROVIDER === "dojah") REQUIRED.push("KYC_HASH_SECRET");
const missing = REQUIRED.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const bus = require("./modules/realtime/bus");
const notificationWorker = require("./modules/notifications/notification.worker");
const push = require("./modules/notifications/push.service");
const stream = require("./modules/realtime/stream");
const telemetry = require("./modules/telemetry/telemetry.service");
telemetry.start();

const port = process.env.PORT || 4000;
const server = app.listen(port, () => console.log(`Afia API listening on http://localhost:${port}`));

// Live updates and background push. The API still serves requests if the bus can't connect yet;
// the bus keeps retrying on its own.
bus
  .start()
  .catch((err) => console.error("realtime bus not connected yet:", err.message))
  .finally(() => notificationWorker.start());
if (!push.enabled()) console.log("Push notifications off: set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT to turn them on.");

// Finish open requests and close connections cleanly when the host stops the process.
const shutdown = () => {
  notificationWorker.stop();
  telemetry.stop().catch(() => {});
  stream.closeAll();
  server.close(() => bus.stop().finally(() => process.exit(0)));
  // Open live streams keep the server busy; don't wait on them forever.
  setTimeout(() => process.exit(0), 10_000).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
