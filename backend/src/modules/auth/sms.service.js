// Sends SMS through Termii in production; logs to the console in development.
const sendSms = async (to, message) => {
  const provider = process.env.SMS_PROVIDER || "console";

  if (provider === "console") {
    console.log(`[sms] to ${to}: ${message}`);
    return;
  }

  if (provider !== "termii") throw new Error(`Unknown SMS_PROVIDER "${provider}"`);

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

module.exports = { sendSms };
