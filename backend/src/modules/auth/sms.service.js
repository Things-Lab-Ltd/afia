// Sends SMS. SMS_PROVIDER=termii uses Termii (needs TERMII_API_KEY). Otherwise texts are printed to
// the console in development, and SMS is OFF in production (console is never used there): phone
// login is then hidden and phone codes are refused, instead of "sending" codes nobody receives.
const provider = () => {
  const name = process.env.SMS_PROVIDER || "console";
  if (name === "termii") return process.env.TERMII_API_KEY ? "termii" : null;
  if (name === "console") return process.env.NODE_ENV === "production" ? null : "console";
  throw new Error(`Unknown SMS_PROVIDER "${name}"`);
};

const smsAvailable = () => provider() !== null;

const deliver = async (to, message) => {
  const via = provider();
  if (!via) throw new Error("SMS is off (set SMS_PROVIDER=termii and TERMII_API_KEY)");

  if (via === "console") {
    console.log(`[sms] to ${to}: ${message}`);
    return;
  }

  const res = await fetch(`${process.env.TERMII_BASE_URL}/api/sms/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: process.env.TERMII_API_KEY,
      to: to.replace(/^\+/, ""),
      from: process.env.TERMII_SENDER_ID,
      sms: message,
      type: "plain",
      // The DND route reaches numbers on Do-Not-Disturb, which most OTP recipients are.
      channel: "dnd",
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Termii send failed (${res.status}): ${body}`);
  }
};

// Every text is counted (sent / failed, by provider) for the admin dashboard. No numbers kept.
const sendSms = async (to, message) => {
  const { track } = require("../telemetry/telemetry.service");
  try {
    await deliver(to, message);
    track("sms.sent", { props: { provider: provider() ?? "off" } });
  } catch (err) {
    track("sms.failed", { props: { provider: provider() ?? "off", error: String(err.message).slice(0, 200) } });
    throw err;
  }
};

module.exports = { sendSms, smsAvailable };
