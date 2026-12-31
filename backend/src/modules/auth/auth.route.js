const express = require("express");
const validateRequest = require("../../middleware/validateRequest");
const { requireAuth } = require("../../middleware/auth.middleware");
const schemas = require("./auth.schemas");
const { requestOtpSchema, verifyOtpSchema, updateMeSchema } = schemas;
const controller = require("./auth.controller");
const { requirePhoneLogin } = require("./phoneLogin");

const router = express.Router();

// Phone + SMS code login is off for now (see phoneLogin.js).
router.post("/otp/request", requirePhoneLogin, validateRequest(requestOtpSchema), controller.sendCode);
router.post("/otp/verify", requirePhoneLogin, validateRequest(verifyOtpSchema), controller.verifyCode);
// Which ways to log in are switched on (Google needs GOOGLE_CLIENT_ID; email codes need email set up).
router.get("/options", controller.options);
router.post("/signup", validateRequest(schemas.signupSchema), controller.signup);
router.post("/signup/resend", validateRequest(schemas.emailOnlySchema), controller.resendSignupCode);
router.post("/signup/verify", validateRequest(schemas.emailCodeLoginSchema), controller.verifySignup);
router.post("/password/login", validateRequest(schemas.passwordLoginSchema), controller.passwordLogin);
router.post("/password/forgot", validateRequest(schemas.emailOnlySchema), controller.sendResetCode);
router.post("/password/reset", validateRequest(schemas.resetPasswordSchema), controller.resetPassword);
router.post("/email/code", validateRequest(schemas.emailOnlySchema), controller.sendLoginCode);
router.post("/email/verify", validateRequest(schemas.emailCodeLoginSchema), controller.codeLogin);
router.post("/google", validateRequest(schemas.googleSchema), controller.googleLogin);

// Signed in: add or change ways to log in.
router.post("/me/google", requireAuth, validateRequest(schemas.googleSchema), controller.linkGoogle);
router.delete("/me/google", requireAuth, controller.unlinkGoogle);
router.post("/me/email-login", requireAuth, validateRequest(schemas.addEmailLoginSchema), controller.addEmailLogin);
router.put("/me/email", requireAuth, validateRequest(schemas.changeEmailSchema), controller.changeEmail);
router.put("/me/password", requireAuth, validateRequest(schemas.changePasswordSchema), controller.changePassword);
router.post("/me/email/code", requireAuth, controller.sendVerifyCode);
router.post("/me/email/verify", requireAuth, validateRequest(schemas.codeOnlySchema), controller.verifyEmail);
router.post("/me/phone/code", requirePhoneLogin, requireAuth, validateRequest(schemas.phoneOnlySchema), controller.sendPhoneCode);
router.post("/me/phone", requirePhoneLogin, requireAuth, validateRequest(schemas.addPhoneSchema), controller.addPhone);

router.post("/refresh", controller.refresh);
router.post("/logout", controller.logout);
router.post("/logout-all", requireAuth, controller.logoutAll);
router.get("/me", requireAuth, controller.me);
router.patch("/me", requireAuth, validateRequest(updateMeSchema), controller.updateMe);

module.exports = router;
