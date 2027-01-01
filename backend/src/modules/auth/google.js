const AppError = require("../../utils/AppError");

// "Sign in with Google": the browser gets an ID token from Google and sends it here. We check it
// with Google's own library (signature, expiry, issuer) and that it was made for OUR client id,
// so a token made for another site can't be replayed here. Off when GOOGLE_CLIENT_ID is unset.
let client;
const clientId = () => process.env.GOOGLE_CLIENT_ID || null;

const google = {
  available: () => Boolean(clientId()),

  // Returns { sub, email, emailVerified, name }. Tests replace this function; there is no test
  // token that works on a real server.
  async verify(credential) {
    if (!clientId()) throw new AppError(503, "Google sign-in isn't set up yet.", undefined, "GOOGLE_OFF");
    // Loaded when first used, so starting the server stays quick.
    client ??= new (require("google-auth-library").OAuth2Client)(clientId());
    let payload;
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId() });
      payload = ticket.getPayload();
    } catch {
      throw new AppError(401, "Google sign-in didn't go through. Please try again.");
    }
    if (!payload?.sub) throw new AppError(401, "Google sign-in didn't go through. Please try again.");
    return { sub: payload.sub, email: payload.email ? payload.email.trim().toLowerCase() : null, emailVerified: payload.email_verified === true, name: payload.name || null };
  },
};

module.exports = google;
