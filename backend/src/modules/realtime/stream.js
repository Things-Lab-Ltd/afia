const express = require("express");
const { requireAuth } = require("../../middleware/auth.middleware");
const bus = require("./bus");

// Live updates over Server-Sent Events: GET /api/stream with the usual Bearer token.
// The browser reads it with fetch (not EventSource), so the token never goes in a URL.
//
// A stream ends when its access token expires; the client reconnects with a fresh token. That way
// a logged-out or suspended account stops receiving within one token lifetime.

const MAX_STREAMS_PER_USER = 5;
const HEARTBEAT_MS = 25_000;

// userId -> Set of open responses on this server.
const streams = new Map();

const send = (res, event) => res.write(`data: ${JSON.stringify(event)}\n\n`);

bus.subscribe(({ to, event }) => {
  if (!Array.isArray(to)) return;
  for (const userId of to) {
    for (const res of streams.get(userId) ?? []) send(res, event);
  }
});

const router = express.Router();

router.get("/", requireAuth, (req, res) => {
  const userId = req.user.id;
  res.set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    // Stops nginx-style proxies holding events back.
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  // Ask the browser to wait a little before reconnecting after a drop.
  res.write("retry: 3000\n\n");

  const mine = streams.get(userId) ?? new Set();
  streams.set(userId, mine);
  // Too many tabs or a reconnect loop: drop the oldest stream.
  if (mine.size >= MAX_STREAMS_PER_USER) mine.values().next().value.end();
  mine.add(res);
  send(res, { type: "ready" });

  const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);
  const msLeft = Math.max(0, req.tokenExp * 1000 - Date.now());
  const expiry = setTimeout(() => {
    send(res, { type: "reauth" });
    res.end();
  }, msLeft);

  const cleanup = () => {
    clearInterval(heartbeat);
    clearTimeout(expiry);
    mine.delete(res);
    if (!mine.size) streams.delete(userId);
  };
  res.on("close", cleanup);
});

const openStreamCount = () => [...streams.values()].reduce((n, set) => n + set.size, 0);

// On shutdown: end every stream so clients reconnect to another server straight away.
const closeAll = () => {
  for (const set of streams.values()) for (const res of set) res.end();
};

module.exports = { router, openStreamCount, closeAll };
