class AppError extends Error {
  // code is a stable machine-readable reason the client can act on, e.g. "APPROVAL_REQUIRED".
  constructor(status, message, details, code) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

module.exports = AppError;
