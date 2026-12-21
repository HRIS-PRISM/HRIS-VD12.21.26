const express = require('express');
const router = express.Router();
const db = require('../db');
const bcrypt = require('bcryptjs');
const transporter = require('../config/email');
const { authenticateToken, logAudit, employeeNumbersMatch } = require('../middleware/auth');
const { noteAudited } = require('../utils/auditRequestContext');
const {
  verificationCodes,
  generateVerificationCode,
  generateStepToken,
  safeEqual,
} = require('../utils/verificationCodes');
const { revokeAllSessions } = require('../utils/sessions');
const { limitByIp } = require('../utils/rateLimiter');
const passwordPolicy = require('../utils/passwordPolicy');

const FIFTEEN_MIN = 15 * 60 * 1000;
// Wrong codes allowed per requested code before it is thrown away
const MAX_CODE_ATTEMPTS = 5;

/**
 * Check a stored code record. Returns null when the code is right, else the
 * error message. Too many wrong tries delete the record (a new code is needed).
 */
const checkStoredCode = (key, storedData, code) => {
  if (!storedData) return 'No verification code found. Please request a new one.';
  if (Date.now() > storedData.expires) {
    verificationCodes.delete(key);
    return 'Verification code has expired. Please request a new one.';
  }
  if (!safeEqual(String(code || '').trim(), storedData.code)) {
    storedData.attempts = (storedData.attempts || 0) + 1;
    if (storedData.attempts >= MAX_CODE_ATTEMPTS) {
      verificationCodes.delete(key);
      return 'Too many wrong codes. Please request a new one.';
    }
    return 'Invalid verification code';
  }
  return null;
};

/**
 * The caller may only start or finish a password change for their own account.
 * (Each query also matches the email, so it can only hit the caller's own row.)
 */
const isOwnAccount = (req, employeeNumber) => employeeNumbersMatch(req.user?.employeeNumber, employeeNumber);

const RECAPTCHA_SECRET_KEY = '6LczLdwrAAAAAOJjTxN85KXGfCSZfM68l4YOYMr9';

// ── Audit Logs ───────────────────────────────────────────────────────────────
// Account security gets plain entries ("Changed password", "Changed email", …)
// instead of the generic request capture ("Created Verify Current Password"),
// and the in-between steps (sending / checking a code) are not logged on their
// own. Passwords and codes are never stored.
const ACCOUNT_MODULE = 'Account Settings';
const AUTH_MODULE = 'Authentication';
const securityAudit = (actor, action, module, details = {}) => {
  try {
    const target = typeof actor === 'object' ? actor?.employeeNumber : actor;
    logAudit(actor, action, module, null, target || null, { audit_event: 'security', ...details });
  } catch (e) {
    console.error('Audit log error:', e);
  }
};
const MASKED = '••••••';

// Update email
router.post('/update-email', authenticateToken, (req, res) => {
  const { email } = req.body;
  const userId = req.user.id;
  const employeeNumber = req.user.employeeNumber;

  if (!email) return res.status(400).json({ error: 'Email is required.' });
  if (!employeeNumber)
    return res.status(400).json({ error: 'employeeNumber missing in JWT' });

  db.query('SELECT email FROM users WHERE id = ? LIMIT 1', [userId], (oldErr, oldRows) => {
  const oldEmail = !oldErr && oldRows?.[0] ? oldRows[0].email || null : null;
  db.query('UPDATE users SET email = ? WHERE id = ?', [email, userId], (err, userResult) => {
    if (err)
      return res.status(500).json({ error: 'Failed to update users table.' });

    if (userResult.affectedRows === 0)
      return res.status(404).json({ error: 'User not found in users table.' });

    db.query(
      'UPDATE person_table SET emailAddress = ? WHERE agencyEmployeeNum = ?',
      [email, employeeNumber],
      (err, personResult) => {
        if (err)
          return res.status(500).json({ error: 'Failed to update person_table.' });

        if (personResult.affectedRows === 0)
          return res.status(404).json({
            error: 'User not found in person_table. Check employeeNumber.',
          });

        securityAudit(req.user, 'Changed email', ACCOUNT_MODULE, {
          operation: 'update',
          changes: [{ field: 'email', label: 'Email', old: oldEmail, new: email }],
        });
        res.json({ message: 'Email updated in both users and person_table.' });
      }
    );
  });
  });
});

// Forgot password
// Same answer whether or not the email has an account, so the form cannot be
// used to find out which emails are registered (the audit log keeps the truth)
const FORGOT_SENT_MESSAGE = 'If an account uses this email, a verification code has been sent to it.';

router.post('/forgot-password', limitByIp('forgot-password', 5, FIFTEEN_MIN), async (req, res) => {
  const { email, recaptchaToken } = req.body;

  if (!email) return res.status(400).json({ error: 'Email is required' });
  if (!recaptchaToken)
    return res.status(400).json({ error: 'Please verify that you are not a robot.' });

  try {
    const verificationURL = `https://www.google.com/recaptcha/api/siteverify?secret=${RECAPTCHA_SECRET_KEY}&response=${recaptchaToken}`;
    const response = await fetch(verificationURL, { method: 'POST' });
    const data = await response.json();

    if (!data.success) {
      return res.status(400).json({ error: 'reCAPTCHA verification failed.' });
    }
  } catch (err) {
    console.error('reCAPTCHA error:', err);
    return res.status(500).json({ error: 'Server error during reCAPTCHA verification.' });
  }

  try {
    const query = 'SELECT * FROM users WHERE email = ?';
    db.query(query, [email], async (err, results) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Database error' });
      }

      if (results.length === 0) {
        return res.json({ message: FORGOT_SENT_MESSAGE });
      }

      const user = results[0];
      const verificationCode = generateVerificationCode();

      verificationCodes.set(email, {
        code: verificationCode,
        expires: Date.now() + 15 * 60 * 1000,
        userId: user.id,
        attempts: 0,
        resetToken: null, // set once the code is verified; required to reset
        // For the Audit Logs of the next steps (they run before login)
        employeeNumber: user.employeeNumber || null,
      });

      const mailOptions = {
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'Password Reset Verification Code',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #A31D1D;">Password Reset Request</h2>
            <p>Hello ${user.username},</p>
            <p>You requested to reset your password. Below is the verification code:</p>
            <div style="background: #f5f5f5; padding: 20px; text-align: center; margin: 20px 0; border-radius: 5px;">
              <h1 style="color: #A31D1D; font-size: 32px; margin: 0; letter-spacing: 5px;">${verificationCode}</h1>
            </div>
            <p>This code will expire in 15 minutes. Make sure to use it before expiration.</p>
            <p>Please ignore this message if you didn't request this password reset.</p>
            <hr style="margin: 30px 0;">
            <p style="color: #666; font-size: 12px;">This is an automated message from your HRIS system.</p>
          </div>
        `,
      };

      await transporter.sendMail(mailOptions);
      securityAudit(user.employeeNumber, 'Password reset code requested', AUTH_MODULE, { email });
      res.json({ message: FORGOT_SENT_MESSAGE });
    });
  } catch (error) {
    console.error('Error sending email:', error);
    res.status(500).json({ error: 'Failed to send verification code' });
  }
});

// Verify reset code
router.post('/verify-reset-code', limitByIp('verify-reset-code', 10, FIFTEEN_MIN), (req, res) => {
  const { email, code } = req.body;

  if (!email || !code) {
    return res.status(400).json({ error: 'Email and verification code are required' });
  }

  const storedData = verificationCodes.get(email);
  const codeError = checkStoredCode(email, storedData, code);
  if (codeError) {
    if (storedData?.employeeNumber) {
      securityAudit(storedData.employeeNumber, 'Password reset failed: wrong verification code', AUTH_MODULE, {
        outcome: 'failed',
      });
    }
    return res.status(400).json({ error: codeError });
  }

  // One-time token the reset step must present — proof this code was verified
  storedData.resetToken = generateStepToken();
  noteAudited(); // a correct code is a step, not an action — "reset completed" is logged
  res.json({
    message: 'Code verified successfully',
    verified: true,
    resetToken: storedData.resetToken,
  });
});

// Reset password
router.post('/reset-password', async (req, res) => {
  const { email, resetToken, newPassword, confirmPassword } = req.body;

  if (!email || !newPassword || !confirmPassword) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  if (newPassword !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match' });
  }

  // The rules set in Admin Security (length, case, number, symbol, common words)
  const policy = await passwordPolicy.getPolicy();
  const policyProblem = passwordPolicy.validate(policy, newPassword);
  if (policyProblem) {
    return res.status(400).json({ error: policyProblem });
  }

  const storedData = verificationCodes.get(email);

  // Only after /verify-reset-code accepted the emailed code
  if (
    !storedData ||
    Date.now() > storedData.expires ||
    !storedData.resetToken ||
    !safeEqual(resetToken, storedData.resetToken)
  ) {
    if (storedData?.employeeNumber) {
      securityAudit(storedData.employeeNumber, 'Password reset refused: code not verified', AUTH_MODULE, {
        outcome: 'failed',
      });
    }
    return res.status(400).json({ error: 'Invalid or expired session. Please start over.' });
  }

  try {
    let previousHash = null;
    if (storedData.employeeNumber) {
      const reuse = await passwordPolicy.checkReuse(storedData.employeeNumber, newPassword, policy);
      if (reuse.reused) return res.status(400).json({ error: passwordPolicy.reuseMessage(policy) });
      previousHash = reuse.currentHash;
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    // The account the code was sent for — not every account sharing the email
    const query = "UPDATE users SET password = ?, isDefaultPassword = 0, password_set_by = 'self', password_updated_at = NOW(), failed_login_count = 0, locked_until = NULL WHERE id = ?";
    db.query(query, [hashedPassword, storedData.userId], async (err, result) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Failed to update password' });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      verificationCodes.delete(email);
      if (storedData.employeeNumber) {
        await passwordPolicy.recordHistory(storedData.employeeNumber, previousHash);
        // Anyone signed in with the old password is signed out
        await revokeAllSessions(storedData.employeeNumber);
        securityAudit(storedData.employeeNumber, 'Password reset completed', AUTH_MODULE, {
          operation: 'update',
          changes: [{ field: 'password', label: 'Password', old: MASKED, new: `${MASKED} (reset)` }],
        });
      }
      res.json({ message: 'Password updated successfully' });
    });
  } catch (error) {
    console.error('Error updating password:', error);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

// Verify reCAPTCHA
router.post('/verify-recaptcha', async (req, res) => {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({ success: false, error: 'reCAPTCHA token is required.' });
  }

  try {
    const verificationURL = `https://www.google.com/recaptcha/api/siteverify?secret=${RECAPTCHA_SECRET_KEY}&response=${token}`;
    const response = await fetch(verificationURL, { method: 'POST' });
    const data = await response.json();

    if (data.success) {
      return res.json({ success: true, message: 'reCAPTCHA verified.' });
    } else {
      return res.status(400).json({ success: false, error: 'reCAPTCHA verification failed.' });
    }
  } catch (err) {
    console.error('Error verifying reCAPTCHA:', err);
    return res.status(500).json({
      success: false,
      error: 'Server error during reCAPTCHA verification.',
    });
  }
});

// Verify current password
router.post('/verify-current-password', authenticateToken, async (req, res) => {
  try {
    const { email, employeeNumber, currentPassword } = req.body;
    // "Ask for current password" in Admin Security; when it is off, the emailed code is the check
    const { requireCurrent } = await passwordPolicy.getPolicy();

    if (!email || !employeeNumber || (requireCurrent && !currentPassword)) {
      return res.status(400).json({
        error: requireCurrent
          ? 'Email, employee number, and current password are required'
          : 'Email and employee number are required',
      });
    }

    const query = 'SELECT password FROM users WHERE email = ? AND employeeNumber = ? LIMIT 1';
    db.query(query, [email, employeeNumber], async (err, results) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Database error' });
      }

      if (results.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const user = results[0];
      const isMatch = requireCurrent ? await bcrypt.compare(currentPassword, user.password) : true;

      if (!isMatch) {
        securityAudit(req.user, 'Password change failed: wrong current password', ACCOUNT_MODULE, {
          outcome: 'failed',
        });
        return res.status(400).json({ error: 'Current password is incorrect' });
      }

      noteAudited(); // first step of a password change — "Changed password" is logged at the end
      res.json({ message: 'Password verified', verified: true });
    });
  } catch (error) {
    console.error('Error verifying password:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Send password change code
router.post('/send-password-change-code', authenticateToken, async (req, res) => {
  try {
    const { email, employeeNumber } = req.body;

    if (!email || !employeeNumber) {
      return res.status(400).json({
        error: 'Email and employee number are required',
      });
    }

    if (!isOwnAccount(req, employeeNumber)) {
      securityAudit(req.user, 'Password change refused: not the signed-in account', ACCOUNT_MODULE, {
        outcome: 'failed',
        target_employee: String(employeeNumber),
      });
      return res.status(403).json({ error: 'You can only change your own password.' });
    }

    const query = `
      SELECT p.firstName, p.middleName, p.lastName, p.nameExtension,
             CONCAT(
               p.firstName,
               CASE WHEN p.middleName IS NOT NULL AND p.middleName != '' THEN CONCAT(' ', p.middleName) ELSE '' END,
               ' ',
               p.lastName,
               CASE WHEN p.nameExtension IS NOT NULL AND p.nameExtension != '' THEN CONCAT(' ', p.nameExtension) ELSE '' END
             ) as fullName
      FROM users u
      LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
      WHERE u.email = ? AND u.employeeNumber = ?
      LIMIT 1
    `;

    db.query(query, [email, employeeNumber], async (err, result) => {
      if (err) {
        console.error('DB error:', err);
        return res.status(500).json({ error: 'Database error' });
      }
      if (result.length === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      const user = result[0];
      const code = generateVerificationCode();

      verificationCodes.set(`${email}:${employeeNumber}`, {
        code,
        expires: Date.now() + 10 * 60 * 1000,
        attempts: 0,
        changeToken: null, // set once the code is verified; required to finish
      });

      try {
        await transporter.sendMail({
          from: process.env.GMAIL_USER,
          to: email,
          subject: 'Password Change Verification Code',
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              <h2 style="color: #A31D1D;">Password Change Request</h2>
              <p>Hello ${user.fullName},</p>
              <p>You requested to change your password. Your verification code is:</p>
              <div style="background: #f5f5f5; padding: 20px; text-align: center; margin: 20px 0; border-radius: 5px;">
                <h1 style="color: #A31D1D; font-size: 32px; margin: 0; letter-spacing: 5px;">${code}</h1>
              </div>
              <p>This code will expire in 10 minutes.</p>
              <p>If you didn't request this, please ignore this email and contact HRIS immediately.</p>
              <hr style="margin: 30px 0;">
              <p style="color: #666; font-size: 12px;">This is an automated message from your HRIS system.</p>
            </div>
          `,
        });

        noteAudited(); // step of a password change, not an action of its own
        res.json({ message: 'Verification code sent successfully' });
      } catch (emailErr) {
        console.error('Email send error:', emailErr);
        res.status(500).json({ error: 'Failed to send email' });
      }
    });
  } catch (error) {
    console.error('Error sending password change code:', error);
    res.status(500).json({ error: 'Failed to send verification code' });
  }
});

// Verify password change code
router.post(
  '/verify-password-change-code',
  limitByIp('verify-password-change-code', 10, FIFTEEN_MIN),
  authenticateToken,
  async (req, res) => {
  try {
    const { email, employeeNumber, code } = req.body;

    if (!email || !employeeNumber || !code) {
      return res.status(400).json({
        error: 'Email, employee number, and code are required',
      });
    }

    if (!isOwnAccount(req, employeeNumber)) {
      return res.status(403).json({ error: 'You can only change your own password.' });
    }

    const key = `${email}:${employeeNumber}`;
    const storedData = verificationCodes.get(key);
    const codeError = checkStoredCode(key, storedData, code);
    if (codeError) {
      securityAudit(String(employeeNumber), 'Password change failed: wrong verification code', ACCOUNT_MODULE, {
        outcome: 'failed',
      });
      return res.status(400).json({ error: codeError });
    }

    storedData.changeToken = generateStepToken();
    noteAudited(); // step of a password change, not an action of its own
    res.json({ verified: true, message: 'Code verified successfully', changeToken: storedData.changeToken });
  } catch (error) {
    console.error('Error verifying code:', error);
    res.status(500).json({ error: 'Verification failed' });
  }
});

// Complete password change
router.post('/complete-password-change', authenticateToken, async (req, res) => {
  try {
    const { email, employeeNumber, changeToken, newPassword, confirmPassword } = req.body;

    if (!email || !employeeNumber || !newPassword || !confirmPassword) {
      return res.status(400).json({
        error: 'Email, employee number, new password, and confirm password are required',
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    const policy = await passwordPolicy.getPolicy();
    const policyProblem = passwordPolicy.validate(policy, newPassword);
    if (policyProblem) {
      return res.status(400).json({ error: policyProblem });
    }

    if (!isOwnAccount(req, employeeNumber)) {
      securityAudit(req.user, 'Password change refused: not the signed-in account', ACCOUNT_MODULE, {
        outcome: 'failed',
        target_employee: String(employeeNumber),
      });
      return res.status(403).json({ error: 'You can only change your own password.' });
    }

    // Only after /verify-password-change-code accepted the emailed code
    const storedData = verificationCodes.get(`${email}:${employeeNumber}`);
    if (
      !storedData ||
      Date.now() > storedData.expires ||
      !storedData.changeToken ||
      !safeEqual(changeToken, storedData.changeToken)
    ) {
      return res.status(400).json({ error: 'Invalid or expired session. Please start over.' });
    }

    const reuse = await passwordPolicy.checkReuse(String(employeeNumber), newPassword, policy);
    if (reuse.reused) {
      return res.status(400).json({ error: passwordPolicy.reuseMessage(policy) });
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const query = "UPDATE users SET password = ?, isDefaultPassword = 0, password_set_by = 'self', password_updated_at = NOW() WHERE email = ? AND employeeNumber = ?";
    db.query(query, [hashedPassword, email, employeeNumber], async (err, result) => {
      if (err) {
        console.error('Database error:', err);
        return res.status(500).json({ error: 'Failed to update password' });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'User not found' });
      }

      verificationCodes.delete(`${email}:${employeeNumber}`);
      await passwordPolicy.recordHistory(String(employeeNumber), reuse.currentHash);
      // Other devices signed in with the old password are signed out; this one stays
      const currentToken = String(req.headers.authorization || '').split(' ')[1] || null;
      await revokeAllSessions(req.user.employeeNumber, { exceptToken: currentToken });
      securityAudit(String(employeeNumber), 'Changed password', ACCOUNT_MODULE, {
        operation: 'update',
        changes: [{ field: 'password', label: 'Password', old: MASKED, new: `${MASKED} (changed)` }],
      });
      res.json({ message: 'Password changed successfully' });
    });
  } catch (error) {
    console.error('Error changing password:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;