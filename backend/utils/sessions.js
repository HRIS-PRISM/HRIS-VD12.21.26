const crypto = require('crypto');
const db = require('../db');

/**
 * Login sessions (auth_sessions). The row stores a SHA-256 hash of the token,
 * never the token itself, so the column length is fixed (64) and a leaked
 * table cannot be replayed. A token only works while its row is active.
 */

const hashToken = (token) => crypto.createHash('sha256').update(String(token || '')).digest('hex');

// Short cache so every API call does not hit auth_sessions
const ACTIVE_TTL_MS = 30_000;
const activeCache = new Map(); // hash -> expiresAt (ms)

const clientIp = (req) => {
  let ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
  if (String(ip).includes(',')) ip = String(ip).split(',')[0].trim();
  return String(ip).slice(0, 45);
};

function createSession(token, employeeNumber, req, expiresAt) {
  return new Promise((resolve, reject) => {
    db.query(
      `INSERT INTO auth_sessions (session_token, employee_number, ip_address, user_agent, created_at, expires_at, last_activity, is_active)
       VALUES (?, ?, ?, ?, NOW(), ?, NOW(), 1)`,
      [hashToken(token), String(employeeNumber), clientIp(req), req.headers['user-agent'] || 'unknown', expiresAt],
      (err) => (err ? reject(err) : resolve()),
    );
  });
}

function isSessionActive(token) {
  const hash = hashToken(token);
  const cached = activeCache.get(hash);
  if (cached && cached > Date.now()) return Promise.resolve(true);
  activeCache.delete(hash);

  return new Promise((resolve) => {
    db.query(
      'SELECT 1 FROM auth_sessions WHERE session_token = ? AND is_active = 1 AND expires_at > NOW() LIMIT 1',
      [hash],
      (err, rows) => {
        if (err) {
          console.error('[sessions] lookup error:', err.message);
          return resolve(false);
        }
        const ok = Array.isArray(rows) && rows.length > 0;
        if (ok) {
          activeCache.set(hash, Date.now() + ACTIVE_TTL_MS);
          if (activeCache.size > 5000) activeCache.delete(activeCache.keys().next().value);
        }
        resolve(ok);
      },
    );
  });
}

function revokeSession(token) {
  const hash = hashToken(token);
  activeCache.delete(hash);
  return new Promise((resolve) => {
    db.query(
      'UPDATE auth_sessions SET is_active = 0, last_activity = NOW() WHERE session_token = ?',
      [hash],
      (err) => {
        if (err) console.error('[sessions] revoke error:', err.message);
        resolve();
      },
    );
  });
}

function revokeSessionByHash(hash) {
  activeCache.delete(hash);
  return new Promise((resolve) => {
    db.query(
      'UPDATE auth_sessions SET is_active = 0, last_activity = NOW() WHERE session_token = ?',
      [hash],
      (err) => {
        if (err) console.error('[sessions] revoke-by-hash error:', err.message);
        resolve();
      },
    );
  });
}

/** Ends every session of an employee (password reset/change, deactivation). */
function revokeAllSessions(employeeNumber, { exceptToken = null } = {}) {
  // The cache only holds hashes, so clear it entirely; it refills within one lookup
  activeCache.clear();
  const params = [String(employeeNumber)];
  let sql = 'UPDATE auth_sessions SET is_active = 0, last_activity = NOW() WHERE employee_number = ? AND is_active = 1';
  if (exceptToken) {
    sql += ' AND session_token <> ?';
    params.push(hashToken(exceptToken));
  }
  return new Promise((resolve) => {
    db.query(sql, params, (err) => {
      if (err) console.error('[sessions] revoke-all error:', err.message);
      resolve();
    });
  });
}

module.exports = { hashToken, clientIp, createSession, isSessionActive, revokeSession, revokeSessionByHash, revokeAllSessions };
