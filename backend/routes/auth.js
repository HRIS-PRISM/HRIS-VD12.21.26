const express = require('express');
const router = express.Router();
const db = require('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const transporter = require('../config/email');
const { JWT_SECRET, SIGN_OPTIONS } = require('../config/jwt');
const { logAudit, authenticateToken, isBlockedStatus } = require('../middleware/auth');
const { createSession, revokeSession } = require('../utils/sessions');
const { limitByIp } = require('../utils/rateLimiter');
const { createChallenge, getChallenge, refreshCode, verifyChallenge, CODE_TTL_MS } = require('../utils/loginChallenge');

const FIFTEEN_MIN = 15 * 60 * 1000;
const passwordPolicy = require('../utils/passwordPolicy');
const MAX_FAILED_LOGINS = 5;
// A wrong-password count older than this is forgotten
const FAIL_WINDOW_MIN = 15;
const SESSION_HOURS = 10;
// Probing detector: one IP failing against several different accounts
const PROBE_THRESHOLD = 3;
const probeByIp = new Map(); // ip -> { accounts:Set, first:number, flagged:boolean }
const noteFailedAttempt = (req, employeeNumber) => {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  let e = probeByIp.get(ip);
  if (!e || now - e.first > FIFTEEN_MIN) {
    e = { accounts: new Set(), first: now, flagged: false };
    probeByIp.set(ip, e);
  }
  e.accounts.add(String(employeeNumber || '').trim());
  if (!e.flagged && e.accounts.size >= PROBE_THRESHOLD) {
    e.flagged = true;
    auditAuth(
      employeeNumber,
      `Suspicious activity: failed sign-ins on ${e.accounts.size} different accounts from one device/IP (${[...e.accounts].slice(0, 10).join(', ')})`,
      'failed',
      { audit_event: 'security', accounts_tried: [...e.accounts].slice(0, 20) },
    );
  }
  if (probeByIp.size > 5000) probeByIp.clear();
};
// Same answer for an unknown employee number and a wrong password
const GENERIC_LOGIN_ERROR = 'Invalid employee number or password';
const attemptsLeftMessage = (left) => `${GENERIC_LOGIN_ERROR}. ${left} attempt${left === 1 ? '' : 's'} remaining.`;
const lockedMessage = (minutes) =>
  `Too many failed login attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;

// A number that is not an account gets the same countdown and the same lock as a real one,
// so the answer does not reveal which employee numbers exist. Kept in memory only.
const ghostFails = new Map(); // employeeNumber -> { count, last, lockedUntil, level, hard }
function ghostAttempt(employeeNumber, lock) {
  const key = String(employeeNumber || '').trim().toLowerCase().slice(0, 64);
  const now = Date.now();
  let g = ghostFails.get(key);
  if (g && g.hard) return { admin: true };
  if (g && g.lockedUntil > now) return { locked: true, seconds: Math.ceil((g.lockedUntil - now) / 1000) };
  if (!g) g = { count: 0, last: now, lockedUntil: 0, level: 0, hard: false };
  else if (now - g.last > FAIL_WINDOW_MIN * 60 * 1000) g.count = 0;
  g.count += 1;
  g.last = now;
  ghostFails.set(key, g);
  if (ghostFails.size > 5000) ghostFails.clear();
  if (g.count < lock.attempts) return { locked: false, left: lock.attempts - g.count };
  g.count = 0;
  g.level += 1;
  if (g.level >= passwordPolicy.HARD_LOCK_LEVEL) {
    g.hard = true;
    return { admin: true };
  }
  const seconds = lock.baseMinutes * passwordPolicy.LOCK_MULTIPLIERS[g.level - 1] * 60;
  g.lockedUntil = now + seconds * 1000;
  return { locked: true, seconds };
}
// Compared against when the employee number does not exist, so both cases take as long
const DUMMY_HASH = bcrypt.hashSync('no-such-account-placeholder', 10);

// audit_log.employeeNumber is NOT NULL: attempts that cannot be tied to an
// account (expired/forged sign-in, no employee number sent) are stored under
// this name instead of being rejected by MySQL and lost
const UNKNOWN_ACTOR = 'unknown';

/** Sign-in events for the audit trail (never the password or code itself). */
const auditAuth = (employeeNumber, action, outcome, extra = {}) => {
  const emp = employeeNumber ? String(employeeNumber).trim().slice(0, 64) : '';
  try {
    logAudit(
      { employeeNumber: emp || UNKNOWN_ACTOR },
      action,
      'Authentication',
      null,
      emp || null,
      { outcome, ...extra },
    );
  } catch (e) {
    console.error('[auth] audit error:', e.message);
  }
};

const USER_SELECT = `
  SELECT u.*,
         p.firstName,
         p.middleName,
         p.lastName,
         p.nameExtension,
         CONCAT(p.firstName,
                CASE WHEN p.middleName IS NOT NULL THEN CONCAT(' ', p.middleName) ELSE '' END,
                ' ', p.lastName,
                CASE WHEN p.nameExtension IS NOT NULL THEN CONCAT(' ', p.nameExtension) ELSE '' END
         ) AS fullName,
         (u.locked_until IS NOT NULL AND u.locked_until > NOW()) AS is_locked,
         GREATEST(TIMESTAMPDIFF(SECOND, NOW(), u.locked_until), 0) AS lock_seconds
  FROM users u
  LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
`;

const maskEmail = (email) => {
  const val = String(email || '').trim();
  const [local, domain] = val.split('@');
  if (!local || !domain) return '';
  return `${local.slice(0, 1)}${'*'.repeat(Math.max(local.length - 1, 4))}@${domain}`;
};

/**
 * Whether this account must pass the emailed code. Decided here, never by the
 * browser. Policy: a user's own saved choice in Settings always wins (on keeps
 * the code even when the global switch is off; off skips it). With no saved
 * choice, the global switch decides (on or not set → required). Lookup errors fail closed.
 */
async function isMfaRequired(employeeNumber) {
  try {
    const [prefRows] = await db
      .promise()
      .query('SELECT enable_mfa FROM user_preferences WHERE employee_number = ? LIMIT 1', [employeeNumber]);
    if (prefRows.length > 0 && prefRows[0].enable_mfa !== null) return Number(prefRows[0].enable_mfa) === 1;

    const [globalRows] = await db
      .promise()
      .query("SELECT setting_value FROM system_settings WHERE setting_key = 'global_mfa_enabled' LIMIT 1");
    const raw = globalRows.length > 0 ? globalRows[0].setting_value : null;
    return raw === null || raw === undefined || ['true', '1'].includes(String(raw).toLowerCase());
  } catch (e) {
    console.error('[auth] MFA policy lookup failed:', e.message);
    return true;
  }
}

/** Signs the token, records the session row and returns the login response body. */
async function issueSession(req, user) {
  const token = jwt.sign(
    {
      id: user.id,
      username: user.fullName,
      employeeNumber: user.employeeNumber,
      email: user.email,
      role: user.role,
      firstName: user.firstName,
      middleName: user.middleName,
      lastName: user.lastName,
      nameExtension: user.nameExtension,
    },
    JWT_SECRET,
    { ...SIGN_OPTIONS, expiresIn: `${SESSION_HOURS}h` },
  );

  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  // Without the session row the token is refused everywhere, so this must succeed
  await createSession(token, user.employeeNumber, req, expiresAt);

  auditAuth(user.employeeNumber, 'Logged in', 'success', { role: user.role });
  return {
    token,
    role: user.role,
    employeeNumber: user.employeeNumber,
    email: user.email,
    username: user.fullName,
    firstName: user.firstName,
    middleName: user.middleName,
    lastName: user.lastName,
    nameExtension: user.nameExtension,
    isDefaultPassword: user.isDefaultPassword === 1 || user.isDefaultPassword === true,
  };
}

async function sendLoginCodeEmail(user, code) {
  const fromEmail = process.env.GMAIL_USER;
  const minutes = Math.round(CODE_TTL_MS / 60000);
  await transporter.sendMail({
    from: fromEmail ? `"EARIST HR Testing" <${fromEmail}>` : '"EARIST HR Testing" <no-reply@example.com>',
    to: user.email,
    subject: 'Login Verification Code',
    html: `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background-color: #f4f4f4; padding: 20px;">
        <div style="background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
          <div style="background: linear-gradient(135deg, #8b3a3a 0%, #6d2323 100%); color: #ffffff; text-align: center; padding: 20px 20px;">
            <p style="margin: 0; font-size: 15px; opacity: 0.95; font-weight: 300;">Login Verification</p>
          </div>
          <div style="padding: 40px 30px; background-color: #ffffff;">
            <p style="color: #333333; margin: 0 0 12px 0; font-size: 16px;">Hello <strong>${user.fullName || ''}</strong>,</p>
            <p style="color: #555555; margin: 0 0 25px 0; font-size: 15px; line-height: 1.6;">We detected a login attempt to your account. For your security, please verify your identity by entering the verification code below:</p>
            <div style="background: linear-gradient(135deg, #fafafa 0%, #f5f5f5 100%); padding: 30px; text-align: center; margin: 30px 0; border-radius: 10px; border: 2px dashed #d0d0d0;">
              <p style="color: #888888; margin: 0 0 10px 0; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; font-weight: 500;">Your Verification Code</p>
              <h1 style="color: #000000; font-size: 25px; margin: 0; letter-spacing: 7px; font-weight: 800; text-decoration: none;">${code}</h1>
            </div>
            <div style="background-color: #fff8e1; border-left: 4px solid #ffc107; padding: 15px 20px; margin: 25px 0; border-radius: 5px;">
              <p style="color: #856404; margin: 0; font-size: 14px; line-height: 1.5;">⏱️ This code will expire in <strong>${minutes} minutes</strong>. Do not share it with anyone.</p>
            </div>
            <p style="color: #555555; margin: 0; font-size: 14px; line-height: 1.6;">If this login attempt wasn't made by you, we recommend securing your account immediately.</p>
          </div>
        </div>
        <div style="text-align: center; padding: 15px 0; color: #999999; font-size: 12px;">
          <p style="margin: 0;">This is an automated message. Please do not reply to this email.</p>
        </div>
      </div>
    `,
  });
}

// LOGIN — password, then (if required) an emailed code. A token is only
// returned here when no code is required, or from /verify-2fa-code.
router.post('/login', limitByIp('login', 20, FIFTEEN_MIN), async (req, res) => {
  const employeeNumber = String(req.body?.employeeNumber || '').trim();
  const password = String(req.body?.password || '');
  if (!employeeNumber || !password) {
    return res.status(400).json({ message: 'Please enter your employee number and password' });
  }

  try {
    const [rows] = await db.promise().query(`${USER_SELECT} WHERE u.employeeNumber = ? LIMIT 1`, [employeeNumber]);
    const user = rows[0];

    if (!user) {
      await bcrypt.compare(password, DUMMY_HASH);
      auditAuth(employeeNumber, 'Failed login: unknown employee number', 'failed');
      noteFailedAttempt(req, employeeNumber);
      const ghost = ghostAttempt(employeeNumber, await passwordPolicy.getLockoutSettings());
      if (ghost.locked) {
        return res.status(423).json({ message: lockedMessage(Math.ceil(ghost.seconds / 60)), retryAfter: ghost.seconds });
      }
      return res.status(400).json({ message: attemptsLeftMessage(ghost.left), attemptsLeft: ghost.left });
    }

    if (Number(user.admin_locked) === 1) {
      auditAuth(user.employeeNumber, 'Failed login: account locked until an administrator resets it', 'failed');
      return res.status(423).json({
        message: 'This account is locked because of repeated failed logins. Please contact an administrator to reset your password.',
        adminLocked: true,
      });
    }

    if (Number(user.is_locked) === 1) {
      const retryAfter = Math.max(Number(user.lock_seconds) || 0, 1);
      auditAuth(user.employeeNumber, 'Failed login: account temporarily locked', 'failed');
      return res.status(423).json({
        message: lockedMessage(Math.ceil(retryAfter / 60)),
        retryAfter,
      });
    }

    const isMatch = user.password ? await bcrypt.compare(password, user.password) : false;
    if (!isMatch) {
      const lock = await passwordPolicy.getLockoutSettings();
      auditAuth(user.employeeNumber, 'Failed login: wrong password', 'failed');
      noteFailedAttempt(req, user.employeeNumber);

      // Count in the database, not from the row read before the password check: quick or
      // overlapping attempts would otherwise overwrite each other and under-count.
      // Old failures expire on their own: a wrong password after a quiet period starts a fresh count
      await db.promise().query(
        `UPDATE users
            SET failed_login_count = IF(last_failed_login_at IS NULL OR last_failed_login_at < NOW() - INTERVAL ${FAIL_WINDOW_MIN} MINUTE, 1, failed_login_count + 1),
                last_failed_login_at = NOW()
          WHERE id = ?`,
        [user.id],
      );
      const [[cur]] = await db.promise().query(
        `SELECT failed_login_count, lockout_level, admin_locked,
                (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked,
                GREATEST(TIMESTAMPDIFF(SECOND, NOW(), locked_until), 0) AS lock_seconds
           FROM users WHERE id = ?`,
        [user.id],
      );

      // A parallel attempt already locked the account: do not count or escalate it again
      if (Number(cur.admin_locked) === 1 || Number(cur.is_locked) === 1) {
        const retryAfter = Math.max(Number(cur.lock_seconds) || 0, 1);
        return res.status(423).json({
          message: Number(cur.admin_locked) === 1
            ? 'This account is locked because of repeated failed logins. Please contact an administrator to reset your password.'
            : lockedMessage(Math.ceil(retryAfter / 60)),
          retryAfter,
          ...(Number(cur.admin_locked) === 1 ? { adminLocked: true } : {}),
        });
      }

      if (Number(cur.failed_login_count) < lock.attempts) {
        const left = lock.attempts - Number(cur.failed_login_count);
        return res.status(400).json({ message: attemptsLeftMessage(left), attemptsLeft: left });
      }

      // Too many wrong passwords. Each lock is longer than the last (the base time doubled each
      // time); after the last one an administrator has to reset the account. The guarded UPDATE
      // means only the request that really sets the lock escalates it: rapid clicking cannot
      // push an account up a level.
      const level = (Number(cur.lockout_level) || 0) + 1;
      if (level >= passwordPolicy.HARD_LOCK_LEVEL) {
        const [hardResult] = await db.promise().query(
          `UPDATE users SET admin_locked = 1, lockout_level = ?, failed_login_count = 0, locked_until = NULL, last_failed_login_at = NULL
            WHERE id = ? AND admin_locked = 0`,
          [level, user.id],
        );
        if (hardResult.affectedRows > 0) {
          auditAuth(user.employeeNumber, 'Account locked until an administrator resets it: repeated failed logins', 'failed', {
            audit_event: 'security',
          });
        }
        return res.status(423).json({ message: ADMIN_LOCKED_MESSAGE, adminLocked: true });
      }
      const minutes = lock.baseMinutes * passwordPolicy.LOCK_MULTIPLIERS[level - 1];
      const [lockResult] = await db.promise().query(
        `UPDATE users SET locked_until = NOW() + INTERVAL ? MINUTE, failed_login_count = 0, last_failed_login_at = NULL, lockout_level = ?
          WHERE id = ? AND (locked_until IS NULL OR locked_until <= NOW())`,
        [minutes, level, user.id],
      );
      if (lockResult.affectedRows > 0) {
        auditAuth(user.employeeNumber, `Account locked for ${minutes} minutes: too many failed logins (lock #${level})`, 'failed', {
          audit_event: 'security',
        });
      }
      return res.status(423).json({
        message: lockedMessage(minutes),
        retryAfter: minutes * 60,
      });
    }

    if (isBlockedStatus(user.status)) {
      auditAuth(user.employeeNumber, `Failed login: account status is ${user.status}`, 'failed');
      return res.status(403).json({ message: 'This account is not active. Please contact HR.' });
    }

    if (Number(user.failed_login_count) > 0 || user.locked_until || Number(user.lockout_level) > 0) {
      await db.promise().query('UPDATE users SET failed_login_count = 0, locked_until = NULL, lockout_level = 0, last_failed_login_at = NULL WHERE id = ?', [user.id]);
    }
    auditAuth(user.employeeNumber, 'Login password verified', 'success');

    if (!(await isMfaRequired(user.employeeNumber))) {
      return res.json(await issueSession(req, user));
    }

    if (!user.email) {
      auditAuth(user.employeeNumber, 'Failed login: no email on file for verification code', 'failed');
      return res.status(400).json({ message: 'No email address is on file for this account. Please contact HR.' });
    }

    const { challengeId, code } = createChallenge(user);
    try {
      await sendLoginCodeEmail(user, code);
    } catch (mailErr) {
      console.error('[auth] verification email error:', mailErr.message);
      auditAuth(user.employeeNumber, 'Failed to send login verification code', 'failed');
      return res.status(500).json({ message: 'Failed to send the verification code. Please try again.' });
    }
    auditAuth(user.employeeNumber, 'Sent login verification code', 'success');
    return res.json({
      mfaRequired: true,
      challengeId,
      maskedEmail: maskEmail(user.email),
      codeExpiresIn: Math.round(CODE_TTL_MS / 1000),
    });
  } catch (err) {
    console.error('[auth] login error:', err.message);
    return res.status(500).json({ message: 'Server error. Please try again.' });
  }
});

// Resend the login code — only for a sign-in whose password was already verified
router.post('/send-2fa-code', limitByIp('otp-send', 10, FIFTEEN_MIN), async (req, res) => {
  const result = refreshCode(req.body?.challengeId);
  if (result.error) {
    if (result.retryAfter) res.set('Retry-After', String(result.retryAfter));
    return res.status(result.status).json({ error: result.error, retryAfter: result.retryAfter });
  }

  const c = result.challenge;
  try {
    const [rows] = await db.promise().query(`${USER_SELECT} WHERE u.id = ? LIMIT 1`, [c.userId]);
    if (!rows[0]) return res.status(400).json({ error: 'Your sign-in expired. Please log in again.' });
    await sendLoginCodeEmail(rows[0], result.code);
    auditAuth(c.employeeNumber, 'Sent login verification code', 'success');
    return res.json({ message: 'Verification code sent', codeExpiresIn: Math.round(CODE_TTL_MS / 1000) });
  } catch (err) {
    console.error('[auth] resend code error:', err.message);
    auditAuth(c.employeeNumber, 'Failed to send login verification code', 'failed');
    return res.status(500).json({ error: 'Failed to send email' });
  }
});

// Verify the login code; a correct code completes the sign-in
router.post('/verify-2fa-code', limitByIp('otp-verify', 30, FIFTEEN_MIN), async (req, res) => {
  const { challengeId, code } = req.body || {};
  const pending = getChallenge(challengeId);
  const result = verifyChallenge(challengeId, code);

  if (!result.ok) {
    const emp = result.challenge?.employeeNumber || pending?.employeeNumber || null;
    auditAuth(emp, `Failed verification code: ${result.reason}`, 'failed');
    noteFailedAttempt(req, emp);
    if (result.locked) {
      // Same lock time as wrong passwords (the Lock duration setting), not a fixed 15 minutes
      const { baseMinutes: lockMinutes } = await passwordPolicy.getLockoutSettings();
      // Re-entering the password would otherwise hand out a fresh set of attempts
      try {
        await db.promise().query(
          'UPDATE users SET locked_until = NOW() + INTERVAL ? MINUTE, failed_login_count = 0 WHERE id = ?',
          [lockMinutes, result.challenge.userId],
        );
      } catch (e) {
        console.error('[auth] OTP lock error:', e.message);
      }
      auditAuth(emp, `Account locked for ${lockMinutes} minutes: too many wrong verification codes`, 'failed', {
        audit_event: 'security',
      });
      return res.status(429).json({
        error: `Too many wrong codes. Your account is locked for ${lockMinutes} minute${lockMinutes === 1 ? '' : 's'}.`,
        retryAfter: lockMinutes * 60,
        restart: true,
      });
    }
    return res.status(400).json({
      error: result.error,
      attemptsLeft: result.attemptsLeft,
      restart: result.locked || result.reason === 'no challenge',
    });
  }

  try {
    // Re-read the account: role or status may have changed while the code was pending
    const [rows] = await db.promise().query(`${USER_SELECT} WHERE u.id = ? LIMIT 1`, [result.challenge.userId]);
    const user = rows[0];
    if (!user || isBlockedStatus(user.status)) {
      auditAuth(result.challenge.employeeNumber, 'Failed login: account not active', 'failed');
      return res.status(403).json({ error: 'This account is not active. Please contact HR.', restart: true });
    }
    auditAuth(user.employeeNumber, 'Verification code accepted', 'success');
    return res.json({ verified: true, ...(await issueSession(req, user)) });
  } catch (err) {
    console.error('[auth] verify/login error:', err.message);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
});

// LOGOUT — ends the session so the token stops working right away
router.post('/logout', authenticateToken, async (req, res) => {
  const token = String(req.headers.authorization || '').split(' ')[1] || null;
  const emp = req.user?.employeeNumber || null;
  if (token) await revokeSession(token);
  const idle = String(req.body?.reason || '') === 'idle-timeout';
  auditAuth(emp, idle ? 'Logged out (session timed out from inactivity)' : 'Logged out', 'success');
  res.json({ ok: true });
});

// Retired: it issued a token from an email + employee number alone.
// Sign-in now finishes in /login (no code required) or /verify-2fa-code.
router.post('/complete-2fa-login', (req, res) => {
  auditAuth(req.body?.employeeNumber || null, 'Blocked call to retired /complete-2fa-login', 'failed', {
    audit_event: 'security',
  });
  res.status(410).json({ error: 'This sign-in step is no longer used. Please log in again.' });
});

module.exports = router;
