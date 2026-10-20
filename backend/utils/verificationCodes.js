const crypto = require('crypto');

// Store verification codes temporarily (in production, use Redis or database)
const verificationCodes = new Map();

// Random 6-digit code from the OS's secure generator (not Math.random)
function generateVerificationCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Random one-time token handed out after a code is verified. */
function generateStepToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/** Constant-time string comparison (both sides hashed so lengths always match). */
function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(ha, hb) && a != null && b != null;
}

module.exports = {
  verificationCodes,
  generateVerificationCode,
  generateStepToken,
  safeEqual,
};
