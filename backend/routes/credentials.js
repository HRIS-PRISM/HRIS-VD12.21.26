const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { authenticateToken, logAudit, requireAdmin } = require('../middleware/auth');
const cred = require('../utils/credentials');

const { q } = cred;

// Every request is capped and mails go out one at a time, so a slip of the finger
// can never become a mass mailing again.
const MAX_BATCH = 25;
const SEND_DELAY_MS = 1200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cleanList = (value) =>
  Array.isArray(value)
    ? [...new Set(value.map((v) => String(v ?? '').trim()).filter(Boolean))]
    : [];

const surnameDefault = (lastName) =>
  String(lastName || '').trim().toUpperCase().replace(/\s+/g, '');

const formatName = ({ firstName, middleName, lastName, nameExtension } = {}) => {
  const last = String(lastName || '').trim();
  const first = String(firstName || '').trim();
  const mid = String(middleName || '').trim();
  const middle = mid ? `${mid.replace(/\./g, '').charAt(0).toUpperCase()}.` : '';
  const given = [first, middle].filter(Boolean).join(' ');
  const name = last && given ? `${last}, ${given}` : last || given;
  const ext = String(nameExtension || '').trim();
  return ext && name ? `${name} ${ext}` : name;
};

const audit = (req, action, employeeNumber, changes) => {
  try {
    logAudit(req.user, action, 'users', employeeNumber, employeeNumber, {
      audit_event: 'security',
      operation: 'update',
      changes,
    });
  } catch (e) {
    console.error('Audit log error:', e);
  }
};

// ─── Settings ────────────────────────────────────────────────────────────────
router.get('/credentials/settings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    res.json({
      enabled: await cred.isEnabled(),
      pendingDays: await cred.getPendingDays(),
      maxBatch: MAX_BATCH,
    });
  } catch (err) {
    console.error('credentials settings error:', err);
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

router.put('/credentials/settings', authenticateToken, requireAdmin, async (req, res) => {
  const { enabled, pendingDays } = req.body || {};
  try {
    if (enabled !== undefined) {
      if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be true or false' });
      const before = await cred.isEnabled();
      await cred.setSetting(cred.SETTING_ENABLED, enabled);
      if (before !== enabled) {
        audit(req, `Credential email sender turned ${enabled ? 'on' : 'off'}`, req.user?.employeeNumber, [
          { field: 'credential_email_enabled', label: 'Credential email sender', old: before ? 'On' : 'Off', new: enabled ? 'On' : 'Off' },
        ]);
      }
    }
    if (pendingDays !== undefined) {
      const n = parseInt(pendingDays, 10);
      if (!Number.isInteger(n) || n < 1 || n > 365) {
        return res.status(400).json({ error: 'pendingDays must be between 1 and 365' });
      }
      const before = await cred.getPendingDays();
      await cred.setSetting(cred.SETTING_PENDING_DAYS, n);
      if (before !== n) {
        audit(req, 'Pending credential lifetime changed', req.user?.employeeNumber, [
          { field: 'credential_pending_days', label: 'Pending credential lifetime (days)', old: String(before), new: String(n) },
        ]);
      }
    }
    res.json({
      enabled: await cred.isEnabled(),
      pendingDays: await cred.getPendingDays(),
      maxBatch: MAX_BATCH,
    });
  } catch (err) {
    console.error('credentials settings update error:', err);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// ─── Roster ──────────────────────────────────────────────────────────────────
router.get('/credentials/roster', authenticateToken, requireAdmin, async (req, res) => {
  try {
    await cred.purgeExpired();
    const days = await cred.getPendingDays();
    const rows = await q(`
      SELECT
        u.employeeNumber, u.email, u.role,
        u.password_set_by AS passwordSetBy, u.password_updated_at AS passwordUpdatedAt, u.admin_locked AS adminLocked,
        p.firstName, p.middleName, p.lastName, p.nameExtension,
        da.code AS department,
        pc.generated_at AS pendingAt,
        l.lastSentAt, l.sendCount
      FROM users u
      LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
      LEFT JOIN (
        SELECT employeeNumber, MAX(id) AS max_id FROM department_assignment GROUP BY employeeNumber
      ) dm ON dm.employeeNumber = u.employeeNumber
      LEFT JOIN department_assignment da ON da.id = dm.max_id
      LEFT JOIN pending_credentials pc ON pc.employeeNumber = u.employeeNumber
      LEFT JOIN (
        SELECT employeeNumber, MAX(sent_at) AS lastSentAt, COUNT(*) AS sendCount
        FROM credential_email_log WHERE status = 'sent' GROUP BY employeeNumber
      ) l ON l.employeeNumber = u.employeeNumber
      ORDER BY p.lastName, p.firstName ASC
    `);
    res.json(
      rows.map((r) => ({
        employeeNumber: r.employeeNumber,
        fullName: formatName(r),
        email: r.email || '',
        department: r.department || '',
        role: r.role,
        passwordSetBy: r.passwordSetBy || null,
        adminLocked: Number(r.adminLocked) === 1,
        passwordUpdatedAt: r.passwordUpdatedAt || null,
        pending: !!r.pendingAt,
        pendingAt: r.pendingAt,
        pendingExpiresAt: r.pendingAt ? new Date(new Date(r.pendingAt).getTime() + days * 86400000) : null,
        lastSentAt: r.lastSentAt,
        sendCount: Number(r.sendCount) || 0,
      })),
    );
  } catch (err) {
    console.error('credentials roster error:', err);
    res.status(500).json({ error: 'Failed to load the employee list', details: err.message });
  }
});

router.get('/credentials/log', authenticateToken, requireAdmin, async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
  try {
    const rows = await q(
      `SELECT l.id, l.employeeNumber, l.email, l.status, l.error, l.sent_by, l.sent_at,
              p.firstName, p.middleName, p.lastName, p.nameExtension
         FROM credential_email_log l
         LEFT JOIN person_table p ON l.employeeNumber = p.agencyEmployeeNum
        ORDER BY l.id DESC LIMIT ?`,
      [limit],
    );
    res.json(rows.map((r) => ({ ...r, fullName: formatName(r) })));
  } catch (err) {
    console.error('credentials log error:', err);
    res.status(500).json({ error: 'Failed to load the email log' });
  }
});

// ─── Prepare: give the SELECTED people a generated password, send nothing ────
router.post('/credentials/prepare', authenticateToken, requireAdmin, async (req, res) => {
  const list = cleanList(req.body?.employeeNumbers);
  if (!list.length) return res.status(400).json({ error: 'Select at least one employee' });
  if (list.length > MAX_BATCH) return res.status(400).json({ error: `At most ${MAX_BATCH} employees per request` });
  const level = cred.normalizeLevel(req.body?.level);
  const by = req.user?.employeeNumber || null;

  try {
    const users = await q(
      `SELECT u.employeeNumber, u.password, p.lastName
         FROM users u LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
        WHERE u.employeeNumber IN (?)`,
      [list],
    );
    const byNum = new Map(users.map((u) => [String(u.employeeNumber), u]));
    const pendingRows = await q('SELECT employeeNumber FROM pending_credentials WHERE employeeNumber IN (?)', [list]);
    const pending = new Set(pendingRows.map((r) => String(r.employeeNumber)));

    const results = [];
    for (const emp of list) {
      const user = byNum.get(emp);
      if (!user) { results.push({ employeeNumber: emp, status: 'skipped', reason: 'Not found' }); continue; }
      if (String(by) === emp) { results.push({ employeeNumber: emp, status: 'skipped', reason: 'Your own account' }); continue; }
      if (pending.has(emp)) { results.push({ employeeNumber: emp, status: 'skipped', reason: 'Already prepared' }); continue; }
      const def = surnameDefault(user.lastName);
      // Only accounts still on the surname default are touched: a password an employee
      // chose (or one set in a file) is never overwritten from here.
      const isDefault = def && user.password ? await bcrypt.compare(def, user.password) : false;
      if (!isDefault) {
        results.push({ employeeNumber: emp, status: 'skipped', reason: 'Password was changed or is not the default' });
        continue;
      }
      const password = cred.generatePassword(level);
      await q(
        'UPDATE users SET password = ?, failed_login_count = 0, locked_until = NULL, lockout_level = 0, admin_locked = 0 WHERE employeeNumber = ?',
        [await bcrypt.hash(password, 10), emp],
      );
      await cred.storePending(emp, password, level, by);
      audit(req, 'Prepared login credentials', emp, [
        { field: 'password', label: 'Password', old: '••••••', new: '•••••• (generated, not sent)' },
      ]);
      results.push({ employeeNumber: emp, status: 'prepared' });
    }
    res.json({ results });
  } catch (err) {
    console.error('credentials prepare error:', err);
    res.status(500).json({ error: 'Failed to prepare credentials' });
  }
});

// ─── Reset one account to a generated password (nothing is emailed) ──────────
router.post('/users/reset-password', authenticateToken, requireAdmin, async (req, res) => {
  const employeeNumber = String(req.body?.employeeNumber || '').trim();
  if (!employeeNumber) return res.status(400).json({ error: 'Employee number is required' });
  const level = cred.normalizeLevel(req.body?.level);

  try {
    const rows = await q('SELECT employeeNumber, email FROM users WHERE employeeNumber = ? LIMIT 1', [employeeNumber]);
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });

    const password = cred.generatePassword(level);
    await q(
      'UPDATE users SET password = ?, failed_login_count = 0, locked_until = NULL, lockout_level = 0, admin_locked = 0 WHERE employeeNumber = ?',
      [await bcrypt.hash(password, 10), employeeNumber],
    );
    await cred.storePending(employeeNumber, password, level, req.user?.employeeNumber);
    audit(req, 'Reset Password', employeeNumber, [
      { field: 'password', label: 'Password', old: '••••••', new: '•••••• (reset, not sent)' },
    ]);
    res.json({
      message: 'Password reset. The new password is waiting to be sent; nothing was emailed.',
      employeeNumber,
      hasEmail: !!rows[0].email,
    });
  } catch (err) {
    console.error('Error during password reset:', err);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

// ─── Send ────────────────────────────────────────────────────────────────────
router.post('/credentials/send', authenticateToken, requireAdmin, async (req, res) => {
  const list = cleanList(req.body?.employeeNumbers);
  const dryRun = req.body?.dryRun === true;
  if (!list.length) return res.status(400).json({ error: 'Select at least one employee' });
  if (list.length > MAX_BATCH) return res.status(400).json({ error: `At most ${MAX_BATCH} employees per request` });

  try {
    if (!dryRun) {
      if (!(await cred.isEnabled())) {
        return res.status(403).json({ error: 'The credential email sender is turned off.' });
      }
    }
    await cred.purgeExpired();
    const by = req.user?.employeeNumber || null;

    const rows = await q(
      `SELECT u.employeeNumber, u.email, u.password,
              p.firstName, p.middleName, p.lastName, p.nameExtension,
              pc.password_enc
         FROM users u
         LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
         LEFT JOIN pending_credentials pc ON pc.employeeNumber = u.employeeNumber
        WHERE u.employeeNumber IN (?)`,
      [list],
    );
    const byNum = new Map(rows.map((r) => [String(r.employeeNumber), r]));

    // Decide who is eligible first, so a dry run and a real send agree
    const plan = [];
    for (const emp of list) {
      const r = byNum.get(emp);
      if (!r) { plan.push({ employeeNumber: emp, status: 'skipped', reason: 'Not found' }); continue; }
      const base = { employeeNumber: emp, fullName: formatName(r), email: r.email || '' };
      if (!r.email || !EMAIL_RE.test(r.email)) { plan.push({ ...base, status: 'skipped', reason: 'No valid email address' }); continue; }
      if (!r.password_enc) { plan.push({ ...base, status: 'skipped', reason: 'No pending password (prepare or reset first)' }); continue; }
      let plain;
      try {
        plain = cred.decrypt(r.password_enc);
      } catch {
        plan.push({ ...base, status: 'skipped', reason: 'Stored password could not be read (reset again)' });
        continue;
      }
      // The employee set their own password after it was generated: nothing to send
      const stillValid = r.password ? await bcrypt.compare(plain, r.password) : false;
      if (!stillValid) {
        await cred.clearPending(emp);
        plan.push({ ...base, status: 'skipped', reason: 'Password was already changed' });
        continue;
      }
      plan.push({ ...base, status: 'ready', plain });
    }

    if (dryRun) {
      return res.json({
        dryRun: true,
        results: plan.map(({ plain, ...rest }) => (rest.status === 'ready' ? { ...rest, status: 'would-send' } : rest)),
      });
    }

    const results = [];
    let sentAny = false;
    for (const item of plan) {
      if (item.status !== 'ready') {
        const { plain, ...rest } = item;
        results.push(rest);
        continue;
      }
      if (sentAny) await sleep(SEND_DELAY_MS);
      sentAny = true;
      const { plain, ...rest } = item;
      try {
        await cred.sendCredentialEmail({
          to: item.email,
          fullName: item.fullName || item.employeeNumber,
          employeeNumber: item.employeeNumber,
          password: plain,
        });
        await cred.clearPending(item.employeeNumber);
        await cred.logSend(item.employeeNumber, item.email, 'sent', null, by);
        audit(req, 'Sent login credentials by email', item.employeeNumber, [
          { field: 'email', label: 'Credentials sent to', old: null, new: item.email },
        ]);
        results.push({ ...rest, status: 'sent' });
      } catch (mailErr) {
        console.error(`Credential email to ${item.employeeNumber} failed:`, mailErr.message);
        await cred.logSend(item.employeeNumber, item.email, 'failed', mailErr.message, by);
        results.push({ ...rest, status: 'failed', reason: 'The email could not be sent' });
      }
    }
    res.json({ results });
  } catch (err) {
    console.error('credentials send error:', err);
    res.status(500).json({ error: 'Failed to send credentials' });
  }
});

module.exports = router;
