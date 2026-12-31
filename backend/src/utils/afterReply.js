const { AsyncLocalStorage } = require("node:async_hooks");
const { waitUntil } = require("@vercel/functions");

// Work done right after a reply goes out, so it never slows the person down. Our host (Vercel) may
// pause a server the moment it has answered; waitUntil keeps it awake until this work is done.
// Elsewhere (a normal server, local development) waitUntil does nothing and the work simply runs.

const requests = new AsyncLocalStorage();
// Alerts made where the request can't be told (a library lost track of it): the next reply sends them.
let stray = false;
let runner = null;

// The work: runner({ alerts }) where alerts says this request made notifications to send.
const setRunner = (fn) => {
  runner = fn;
};

const markAlerts = () => {
  const request = requests.getStore();
  if (request) request.alerts = true;
  else stray = true;
};

const afterReply = (req, res, next) => {
  const request = { alerts: false };
  // Asked for before the reply: afterwards could already be too late.
  waitUntil(
    new Promise((done) => {
      // "close" also comes when the person's connection drops half way.
      res.once("close", async () => {
        try {
          const alerts = request.alerts || stray;
          stray = false;
          await runner?.({ alerts });
        } catch (err) {
          console.error("after reply:", err.message);
        } finally {
          done();
        }
      });
    })
  );
  requests.run(request, next);
};

// Whether the host will really keep us awake (for the health check).
const keepsAwake = () => typeof globalThis[Symbol.for("@vercel/request-context")]?.get?.()?.waitUntil === "function";

module.exports = { afterReply, markAlerts, setRunner, keepsAwake };
