require('dotenv').config();

// Single source for the token-signing key. No fallback: a missing or short
// key would let anyone sign their own tokens, so the server refuses to start.
const JWT_SECRET = String(process.env.JWT_SECRET || '').trim();

if (JWT_SECRET.length < 32) {
  throw new Error(
    'JWT_SECRET is missing or shorter than 32 characters. Set a long random value in backend/.env before starting the server.',
  );
}

const SIGN_OPTIONS = { algorithm: 'HS256' };
const VERIFY_OPTIONS = { algorithms: ['HS256'] };

module.exports = { JWT_SECRET, SIGN_OPTIONS, VERIFY_OPTIONS };
