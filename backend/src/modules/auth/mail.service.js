// Sends email. MAIL_PROVIDER=resend uses Resend (needs RESEND_API_KEY and MAIL_FROM on a verified
// domain). Unset: printed to the console in development, and email is OFF in production, so the
// features that need it (email codes, password reset by email) say so instead of failing quietly.
const provider = () => {
  const name = process.env.MAIL_PROVIDER || (process.env.NODE_ENV === "production" ? "" : "console");
  if (name === "resend") return process.env.RESEND_API_KEY && process.env.MAIL_FROM ? "resend" : null;
  return name === "console" ? "console" : null;
};

const mailAvailable = () => provider() !== null;

// text is always sent; html (optional) is the designed version. replyTo: where answers go (MAIL_FROM
// is often a no-reply address).
const deliver = async ({ to, subject, text, html, replyTo }) => {
  const via = provider();
  if (!via) throw new Error("Email isn't set up (MAIL_PROVIDER)");

  if (via === "console") {
    console.log(`[email] to ${to}: ${subject}${replyTo ? ` (reply to ${replyTo})` : ""}\n${text}`);
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text, ...(html && { html }), ...(replyTo && { reply_to: replyTo }) }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend send failed (${res.status}): ${await res.text()}`);
};

// Every email is counted (sent / failed, by provider) for the admin dashboard. No addresses kept.
const sendMail = async (mail) => {
  const { track } = require("../telemetry/telemetry.service");
  try {
    await deliver(mail);
    track("email.sent", { props: { provider: provider() ?? "off" } });
  } catch (err) {
    track("email.failed", { props: { provider: provider() ?? "off", error: String(err.message).slice(0, 200) } });
    throw err;
  }
};

module.exports = { mailAvailable, sendMail };
