// Shared test setup: dummy env vars and an HTTP server on a random port.
process.env.JWT_SECRET ||= "test-access-secret";
process.env.JWT_REFRESH_SECRET ||= "test-refresh-secret";
process.env.OTP_SECRET ||= "test-otp-secret";
process.env.DATABASE_URL ||= "postgresql://test@127.0.0.1:1/none";

const startServer = async () => {
  const app = require("../src/app");
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((resolve) => server.close(resolve)) };
};

module.exports = { startServer };
