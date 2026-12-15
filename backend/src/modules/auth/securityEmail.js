const { mailAvailable, sendMail } = require("./mail.service");
const { appUrl } = require("../../utils/appUrl");
const { renderEmail } = require("../../services/emailTemplate");

// "Something changed on your account" emails. Always sent (not a preference): they're how someone
// finds out their account is being taken over. Only to a confirmed email, so a typo'd address never
// gets someone else's account news. Awaited but never fails the change itself: hosting may stop work
// left running after the reply, and a mail outage must not block a password change.

const when = () =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date());

// Enough to recognise, not enough to read off a stolen inbox: "ad***@gmail.com", "phone ending 4567".
const maskEmail = (email) => {
  const [user, domain] = email.split("@");
  return `${user.slice(0, Math.min(2, user.length - 1))}***@${domain}`;
};
const lastDigits = (phone) => phone.slice(-4);

// heading: the designed email's title; line: what happened; details: extra rows beside "When".
const MESSAGES = {
  passwordChanged: () => ({
    subject: "Your Afia password was changed",
    heading: "Your password was changed",
    line: "Your Afia password was changed. You've been logged out on your other devices.",
  }),
  passwordReset: () => ({
    subject: "Your Afia password was reset",
    heading: "Your password was reset",
    line: "Your Afia password was reset with a code sent to this email. You've been logged out on your other devices.",
  }),
  emailChanged: ({ newEmail }) => ({
    subject: "The email on your Afia account was changed",
    heading: "Your email was changed",
    line: `The email on your Afia account was changed to ${maskEmail(newEmail)}. This address won't get Afia emails any more.`,
    details: [["New email", maskEmail(newEmail)]],
  }),
  googleConnected: () => ({
    subject: "Google sign-in was added to your Afia account",
    heading: "Google sign-in was added",
    line: "A Google account was connected to your Afia account. It can now be used to log in.",
  }),
  googleDisconnected: () => ({
    subject: "Google sign-in was removed from your Afia account",
    heading: "Google sign-in was removed",
    line: "Google sign-in was removed from your Afia account. Your Google account can't be used to log in any more.",
  }),
  phoneAdded: ({ phone }) => ({
    subject: "A phone number was added to your Afia account",
    heading: "A phone number was added",
    line: `The phone number ending ${lastDigits(phone)} can now be used to log in to your Afia account.`,
    details: [["Phone number", `Ending ${lastDigits(phone)}`]],
  }),
  passwordRemoved: () => ({
    subject: "Your Afia email is confirmed",
    heading: "Your email is confirmed",
    tone: "brand",
    tag: "Account update",
    line: "You confirmed this email on Afia. A password had been set on the account before the email was confirmed, so it no longer works and any devices using it were logged out.",
  }),
  loggedOutEverywhere: () => ({
    subject: "You were logged out of Afia everywhere",
    heading: "You were logged out everywhere",
    line: "Your Afia account was logged out on every device.",
  }),
};

// SUPPORT_EMAIL as a bare address, whether it was set as "support@x.ng" or "Afia Support <support@x.ng>".
// Anything that isn't one address is ignored (and logged once), so a typo never ends up in an email.
let warned = false;
const supportEmail = () => {
  const raw = (process.env.SUPPORT_EMAIL || "").trim();
  if (!raw) return null;
  const address = (raw.match(/<([^<>]+)>\s*$/)?.[1] ?? raw).trim().toLowerCase();
  if (/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/.test(address)) return address;
  if (!warned) console.error('[mail] SUPPORT_EMAIL isn\'t an email address (use e.g. support@gaafia.ng); leaving it out.');
  warned = true;
  return null;
};

// The text copy spells out the link; the designed one has a button for it.
const notYou = (withButton = false) => {
  const support = supportEmail();
  const act = withButton ? `tap the button above now and choose "Forgot password?" to set a new one.` : `go to ${appUrl("/login")} now and reset your password with "Forgot password?".`;
  return `If it wasn't you, ${act}${support ? ` If you can't get in, email ${support}.` : ""}`;
};
const footer = () => [`If this was you, there's nothing to do.`, notYou()].join("\n\n");

const securityEmail = (kind, details) => {
  const m = MESSAGES[kind](details);
  const at = `${when()} (Nigeria time)`;
  return {
    subject: m.subject,
    ...renderEmail({
      preheader: m.line,
      tag: m.tag ?? "Security alert",
      tone: m.tone ?? "alert",
      heading: m.heading,
      paragraphs: [m.line],
      details: [...(m.details ?? []), ["When", at]],
      button: { label: "Not you? Secure your account", url: appUrl("/login") },
      after: ["If this was you, there's nothing to do.", notYou(true)],
      reason: "You got this email because it's the confirmed email on an Afia account. We always send these, to keep your account safe.",
      text: `${m.line}\n\nWhen: ${at}\n\n${footer()}`,
    }),
  };
};

// user: the account as it is now (or was, for the old email). Returns quietly whatever happens.
const sendSecurityEmail = async (user, kind, details = {}) => {
  try {
    if (!user?.email || !user.emailVerifiedAt || !mailAvailable()) return;
    await sendMail({ to: user.email, ...securityEmail(kind, details), replyTo: supportEmail() || undefined });
  } catch (err) {
    console.error(`[mail] security email "${kind}" failed:`, err.message);
  }
};

module.exports = { sendSecurityEmail, securityEmail, maskEmail, supportEmail };
