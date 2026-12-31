const AppError = require("../../utils/AppError");
const { smsAvailable } = require("./sms.service");

// Logging in (or signing up) with a phone number and an SMS code is OFF until the SMS sender is
// approved and codes really arrive. Email + password (and Google) are the ways in. To bring phone
// login back, set PHONE_LOGIN=on together with a working SMS provider (see sms.service.js).
const phoneLoginOn = () => process.env.PHONE_LOGIN === "on" && smsAvailable();

// For the phone login routes: answer as if they weren't there while phone login is off.
const requirePhoneLogin = (req, res, next) =>
  next(phoneLoginOn() ? undefined : new AppError(404, "Logging in with a phone number isn't available. Use your email and password.", undefined, "PHONE_LOGIN_OFF"));

module.exports = { phoneLoginOn, requirePhoneLogin };
