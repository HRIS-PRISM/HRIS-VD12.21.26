const crypto = require('crypto');
const { generateVerificationCode, safeEqual } = require('./verificationCodes');

/**
 * Pending sign-ins waiting for their emailed OTP. A challenge is only created
 * after the password is verified, so the OTP step can never be reached (or
 * skipped) without it. Kept in memory: it lives for a few minutes at most, and
 * a restart only means the user types the password again.
 */
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;

const challenges = new Map(); // challengeId -> challenge

const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

setInterval(() => {
  const now = Date.now();
  for (const [id, c] of challenges) if (c.expiresAt <= now) challenges.delete(id);
}, 60_000).unref();

/** New challenge for a user whose password was just verified. Returns { challengeId, code }. */
function createChallenge(user) {
  const challengeId = crypto.randomBytes(32).toString('base64url');
  const code = generateVerificationCode();
  const now = Date.now();
  challenges.set(challengeId, {
    userId: user.id,
    employeeNumber: String(user.employeeNumber),
    email: user.email,
    codeHash: hashCode(code),
    codeExpiresAt: now + CODE_TTL_MS,
    attempts: 0,
    sends: 1,
    lastSentAt: now,
    expiresAt: now + CHALLENGE_TTL_MS,
  });
  return { challengeId, code };
}

function getChallenge(challengeId) {
  const c = challenges.get(String(challengeId || ''));
  if (!c) return null;
  if (c.expiresAt <= Date.now()) {
    challenges.delete(String(challengeId));
    return null;
  }
  return c;
}

/** New code for resend. Returns { code } or { error, status, retryAfter }. */
function refreshCode(challengeId) {
  const c = getChallenge(challengeId);
  if (!c) return { error: 'Your sign-in expired. Please log in again.', status: 400 };
  const now = Date.now();
  const wait = c.lastSentAt + RESEND_COOLDOWN_MS - now;
  if (wait > 0) {
    return { error: 'Please wait before requesting another code.', status: 429, retryAfter: Math.ceil(wait / 1000) };
  }
  if (c.sends >= MAX_SENDS) {
    challenges.delete(String(challengeId));
    return { error: 'Too many codes requested. Please log in again.', status: 429 };
  }
  const code = generateVerificationCode();
  c.codeHash = hashCode(code);
  c.codeExpiresAt = now + CODE_TTL_MS;
  c.sends += 1;
  c.lastSentAt = now;
  // attempts are not reset: requesting a new code must not hand out new guesses
  return { code, challenge: c };
}

/**
 * Check a code. Returns { ok: true, challenge } (challenge is consumed) or
 * { ok: false, error, reason, challenge? }.
 */
function verifyChallenge(challengeId, code) {
  const c = getChallenge(challengeId);
  if (!c) return { ok: false, reason: 'no challenge', error: 'Your sign-in expired. Please log in again.' };
  if (Date.now() > c.codeExpiresAt) {
    return { ok: false, reason: 'expired', challenge: c, error: 'Code expired. Please request a new one.' };
  }
  if (!safeEqual(hashCode(String(code || '').trim()), c.codeHash)) {
    c.attempts += 1;
    if (c.attempts >= MAX_ATTEMPTS) {
      challenges.delete(String(challengeId));
      return { ok: false, reason: 'too many attempts', challenge: c, locked: true, error: 'Too many wrong codes. Please log in again.' };
    }
    const left = MAX_ATTEMPTS - c.attempts;
    return { ok: false, reason: 'wrong code', challenge: c, attemptsLeft: left, error: `Invalid code. ${left} attempt${left === 1 ? '' : 's'} left.` };
  }
  challenges.delete(String(challengeId));
  return { ok: true, challenge: c };
}

module.exports = { createChallenge, getChallenge, refreshCode, verifyChallenge, CODE_TTL_MS };
