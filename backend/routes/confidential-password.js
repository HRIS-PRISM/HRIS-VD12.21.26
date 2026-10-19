const express = require('express');
const router = express.Router();
const db = require('../db');
const bcrypt = require('bcryptjs');
const { authenticateToken, logAudit, requireSuperAdmin, requireAdmin } = require('../middleware/auth');
const {
  getCurrentTemporaryPassword,
  verifyTemporaryPassword,
} = require('../utils/temporaryConfidentialPassword');

// GET: Check if password exists (superadmin only)
router.get('/api/confidential-password/exists', authenticateToken, requireSuperAdmin, (req, res) => {
  const query = 'SELECT id, created_at, updated_at, created_by, updated_by FROM confidential_password ORDER BY id DESC LIMIT 1';
  
  db.query(query, (err, results) => {
    if (err) {
      console.error('Error checking password existence:', err);
      return res.status(500).json({ error: 'Failed to check password existence' });
    }

    res.json({ exists: results.length > 0, passwordInfo: results[0] || null });
  });
});

// POST: Create or update confidential password (superadmin only)
router.post('/api/confidential-password', authenticateToken, requireSuperAdmin, async (req, res) => {
  const { password } = req.body;
  const employeeNumber = req.user.employeeNumber;

  if (!password) {
    return res.status(400).json({ error: 'Password is required' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long' });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    // Check if password already exists
    const checkQuery = 'SELECT id FROM confidential_password ORDER BY id DESC LIMIT 1';
    db.query(checkQuery, async (err, results) => {
      if (err) {
        console.error('Error checking existing password:', err);
        return res.status(500).json({ error: 'Failed to check existing password' });
      }

      if (results.length > 0) {
        // Update existing password
        const updateQuery = `
          UPDATE confidential_password 
          SET password_hash = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP 
          WHERE id = ?
        `;
        db.query(updateQuery, [hashedPassword, employeeNumber, results[0].id], (updateErr) => {
          if (updateErr) {
            console.error('Error updating password:', updateErr);
            return res.status(500).json({ error: 'Failed to update password' });
          }

          // Log audit
          try {
            // The password itself is never written to the audit trail — only that it changed
            logAudit(req.user, 'Update', 'confidential_password', results[0].id, null, {
              operation: 'update',
              changes: [{ field: 'password', label: 'Confidential password', old: '••••••', new: '•••••• (changed)' }],
            });
          } catch (e) {
            console.error('Audit log error:', e);
          }

          res.json({ message: 'Confidential password updated successfully' });
        });
      } else {
        // Create new password
        const insertQuery = `
          INSERT INTO confidential_password (password_hash, created_by, updated_by) 
          VALUES (?, ?, ?)
        `;
        db.query(insertQuery, [hashedPassword, employeeNumber, employeeNumber], (insertErr, insertResult) => {
          if (insertErr) {
            console.error('Error creating password:', insertErr);
            return res.status(500).json({ error: 'Failed to create password' });
          }

          // Log audit
          try {
            logAudit(req.user, 'Create', 'confidential_password', insertResult.insertId, null, {
              operation: 'create',
              changes: [{ field: 'password', label: 'Confidential password', old: null, new: '•••••• (set)' }],
            });
          } catch (e) {
            console.error('Audit log error:', e);
          }

          res.json({ message: 'Confidential password created successfully' });
        });
      }
    });
  } catch (error) {
    console.error('Error processing password:', error);
    res.status(500).json({ error: 'Failed to process password' });
  }
});

// GET: Current rotating temporary password (admin roles — shown in module unlock modals)
router.get('/api/confidential-password/temporary', authenticateToken, requireAdmin, (req, res) => {
  try {
    const info = getCurrentTemporaryPassword();
    res.json({
      ...info,
      note: 'This password rotates automatically. The permanent password from System Administration still works.',
    });
  } catch (error) {
    console.error('Error generating temporary password:', error);
    res.status(500).json({ error: 'Failed to generate temporary password' });
  }
});

/**
 * A wrong confidential password is worth tracing (someone trying to unlock a
 * protected payroll action); a correct one is not an action and is not logged.
 */
/**
 * Every authorization attempt — who tried, for what (the dialog sends `purpose`,
 * e.g. "open Audit Logs" / "delete processed payroll") and whether it passed.
 */
const logVerifyAttempt = (req, ok, method = null) => {
  const purpose = String(req.body?.purpose || '').replace(/\s+/g, ' ').trim().slice(0, 120) || null;
  // Employee(s) the protected action is for (e.g. whose processed payroll is being deleted)
  const targets = [...new Set(
    (Array.isArray(req.body?.targetEmployeeNumbers) ? req.body.targetEmployeeNumbers : [])
      .map((v) => String(v ?? '').trim().slice(0, 50))
      .filter(Boolean),
  )].slice(0, 100);
  const targetName = String(req.body?.targetName || '').trim().slice(0, 150) || null;
  const single = targets.length === 1;
  const ofText = targets.length > 1 ? ` of ${targets.length} employees` : '';
  const forText = purpose ? ` to ${purpose}${ofText}` : '';
  try {
    logAudit(
      req.user,
      ok ? 'Passed confidential password check' : 'Failed confidential password check',
      'Authorization',
      null,
      single ? targets[0] : targets.length ? '#selected' : null,
      {
        description: ok
          ? `Authorized with the confidential password${forText}`
          : `Entered a wrong confidential password${forText}`,
        purpose,
        target_name: single ? targetName : targets.length ? `${targets.length} employees` : null,
        employees: targets.length > 1 ? targets.join(', ') : null,
        password_type: method,
        outcome: ok ? 'success' : 'failed',
        status: ok ? 200 : 401,
      },
    );
  } catch (e) {
    console.error('Audit log error:', e);
  }
};
const logFailedVerify = (req) => logVerifyAttempt(req, false);

// POST: Verify confidential password (static or current rotating temporary)
router.post('/api/confidential-password/verify', authenticateToken, async (req, res) => {
  const { password } = req.body;

  if (!password) {
    return res.status(400).json({ error: 'Password is required' });
  }

  try {
    if (verifyTemporaryPassword(password)) {
      logVerifyAttempt(req, true, 'temporary');
      return res.json({
        verified: true,
        message: 'Temporary password verified successfully',
        method: 'temporary',
      });
    }

    const query = 'SELECT password_hash FROM confidential_password ORDER BY id DESC LIMIT 1';
    db.query(query, async (err, results) => {
      if (err) {
        console.error('Error fetching password:', err);
        return res.status(500).json({ error: 'Failed to verify password' });
      }

      if (results.length === 0) {
        logFailedVerify(req);
        return res.status(401).json({
          error:
            'Incorrect password. Use the current temporary password shown in this dialog, or ask superadmin to set a permanent confidential password.',
        });
      }

      const isMatch = await bcrypt.compare(password, results[0].password_hash);

      if (!isMatch) {
        logFailedVerify(req);
        return res.status(401).json({ error: 'Incorrect password' });
      }

      logVerifyAttempt(req, true, 'permanent');
      res.json({
        verified: true,
        message: 'Password verified successfully',
        method: 'permanent',
      });
    });
  } catch (error) {
    console.error('Error verifying password:', error);
    res.status(500).json({ error: 'Failed to verify password' });
  }
});

module.exports = router;




