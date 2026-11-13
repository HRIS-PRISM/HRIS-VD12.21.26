const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken, logAudit } = require('../middleware/auth');
const { auditDiff, fetchAuditRow } = require('../utils/auditChanges');

const AUDIT_LOGS_COMPONENT_IDENTIFIER = 'audit-logs';

const canAccessAuditLogs = (req, callback) => {
  const role = String(req.user?.role || '').toLowerCase();
  const employeeNumber = String(req.user?.employeeNumber || '').trim();

  if (role === 'superadmin' || role === 'technical') {
    return callback(null, true);
  }

  if (!employeeNumber) {
    return callback(null, false);
  }
  // Align with earningsRoutes requireAdmin: `admin` and `administrator` may view audit trail when granted page access.
  if (role !== 'administrator' && role !== 'admin') {
    return callback(null, false);
  }

  const pageQuery =
    'SELECT id FROM pages WHERE component_identifier = ? LIMIT 1';

  db.query(pageQuery, [AUDIT_LOGS_COMPONENT_IDENTIFIER], (pageErr, pageRows) => {
    if (pageErr) return callback(pageErr, false);
    if (!Array.isArray(pageRows) || pageRows.length === 0) {
      return callback(null, false);
    }

    const pageId = pageRows[0].id;
    const accessQuery = `
      SELECT 1
      FROM page_access pa
      WHERE pa.employeeNumber = ?
        AND pa.page_id = ?
        AND COALESCE(pa.page_privilege, '') NOT IN ('', '0')
        AND (pa.expires_at IS NULL OR pa.expires_at > NOW())
      LIMIT 1
    `;

    db.query(accessQuery, [employeeNumber, pageId], (accessErr, accessRows) => {
      if (accessErr) return callback(accessErr, false);
      return callback(null, Array.isArray(accessRows) && accessRows.length > 0);
    });
  });
};

// GET audit logs
router.get('/audit-logs', authenticateToken, (req, res) => {
  canAccessAuditLogs(req, (accessErr, hasAccess) => {
    if (accessErr) {
      console.error('Error checking audit log access:', accessErr);
      return res.status(500).json({ error: 'Failed to verify audit log access' });
    }

    if (!hasAccess) {
      return res.status(403).json({
        error:
          'Unauthorized: only superadmin or administrators with page access can view audit logs',
      });
    }

    // Optional: only the newest N rows (the page loads in chunks so it opens fast)
    const reqLimit = parseInt(req.query.limit, 10);
    const limit = Number.isFinite(reqLimit) && reqLimit > 0 ? Math.min(reqLimit, 50000) : 0;

    const query = `
      SELECT
        al.*,
        LOWER(u1.role) AS actor_role,
        COALESCE(
          NULLIF(TRIM(CONCAT(p1.firstName, ' ', COALESCE(p1.middleName, ''), ' ', p1.lastName)), ''),
          u1.username
        ) AS actorName,
        COALESCE(
          NULLIF(TRIM(CONCAT(p2.firstName, ' ', COALESCE(p2.middleName, ''), ' ', p2.lastName)), ''),
          u2.username
        ) AS targetName
      FROM (
        SELECT * FROM audit_log ORDER BY timestamp DESC${limit ? ' LIMIT ?' : ''}
      ) al
      LEFT JOIN person_table p1 ON p1.agencyEmployeeNum = al.employeeNumber
      LEFT JOIN person_table p2 ON p2.agencyEmployeeNum = al.targetEmployeeNumber
      LEFT JOIN users u1 ON u1.employeeNumber = al.employeeNumber
      LEFT JOIN users u2 ON u2.employeeNumber = al.targetEmployeeNumber
      ORDER BY al.timestamp DESC
    `;

    db.query(query, limit ? [limit] : [], (err, result) => {
      if (err) {
        console.error('Error fetching audit logs:', err);
        return res.status(500).json({ error: 'Failed to fetch audit logs' });
      }

      try {
        logAudit(req.user, 'Viewed Audit Trail', 'audit_log', null, null, {
          records_shown: Array.isArray(result) ? result.length : 0,
          role: req.user?.role || null,
        });
      } catch (e) {
        console.error('Audit log error:', e);
      }

      res.json(result);
    });
  });
});

// POST: one entry per print / download done in the browser (window.print, PDF / Excel /
// CSV files built client-side, file downloads). The server never sees those, so the
// page reports them here. Worded on the server so the client cannot word its own entry.
const OUTPUT_VERBS = { print: 'Printed', download: 'Downloaded' };
const clip = (v, n) => {
  const s = v == null ? '' : String(v).trim();
  return s ? s.slice(0, n) : null;
};

router.post('/audit/output', authenticateToken, (req, res) => {
  const { kind, module, item, format, fileName, targetEmployeeNumber, periodStart, periodEnd, recordsCount } =
    req.body || {};
  const verb = OUTPUT_VERBS[kind];
  const moduleName = clip(module, 120);
  const itemName = clip(item, 150) || moduleName;
  if (!verb || !moduleName) {
    return res.status(400).json({ error: 'kind (print|download) and module are required' });
  }

  const target = clip(targetEmployeeNumber, 50);
  const start = clip(periodStart, 20);
  const end = clip(periodEnd, 20);
  try {
    logAudit(req.user, `${verb} ${itemName}`, moduleName, start && end ? `${start} to ${end}` : null, target, {
      audit_event: 'output',
      output_kind: kind,
      item: itemName,
      file_format: clip(format, 20),
      file: clip(fileName, 200),
      period_start: start,
      period_end: end,
      records_count: Number.isFinite(Number(recordsCount)) && recordsCount !== null ? Number(recordsCount) : null,
    });
  } catch (e) {
    console.error('Audit log error:', e);
  }
  res.json({ ok: true });
});

// POST: one entry per self-service page opened on screen whose data loads read-only
// (e.g. Personal Data Sheet pages 1–4). The record is the caller's own, taken from the
// verified token, so the client cannot log a view of someone else's record.
router.post('/audit/view', authenticateToken, (req, res) => {
  const { module, item } = req.body || {};
  const moduleName = clip(module, 120);
  const itemName = clip(item, 150) || moduleName;
  const actor = clip(req.user?.employeeNumber, 50);
  if (!moduleName || !actor) {
    return res.status(400).json({ error: 'module is required' });
  }
  try {
    logAudit(req.user, `Viewed own ${itemName}`, moduleName, null, actor, {
      audit_event: 'view',
      access: 'On screen',
      own_record: true,
      item: itemName,
    });
  } catch (e) {
    console.error('Audit log error:', e);
  }
  res.json({ ok: true });
});

// POST: one entry per on/off setting changed in the browser (kept in the browser, so the
// server never sees it), e.g. the "Break 1:00" missing-break charge toggle.
router.post('/audit/setting', authenticateToken, (req, res) => {
  const { module, setting, enabled, auditSource } = req.body || {};
  const moduleName = clip(module, 120);
  const settingName = clip(setting, 120);
  if (!moduleName || !settingName || typeof enabled !== 'boolean') {
    return res.status(400).json({ error: 'module, setting and enabled (boolean) are required' });
  }
  try {
    logAudit(req.user, `Turned ${enabled ? 'on' : 'off'} ${settingName}`, moduleName, null, null, {
      audit_event: 'setting',
      setting: settingName,
      enabled,
      audit_source: clip(auditSource, 80),
      changes: [{ field: 'setting', label: settingName, old: enabled ? 'Off' : 'On', new: enabled ? 'On' : 'Off' }],
    });
  } catch (e) {
    console.error('Audit log error:', e);
  }
  res.json({ ok: true });
});

// DELETE audit log
router.delete('/audit-logs/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  // Keep a copy of the entry being removed so the deletion itself is traceable
  const before = await fetchAuditRow('audit_log', id);
  canAccessAuditLogs(req, (accessErr, hasAccess) => {
    if (accessErr) {
      console.error('Error checking audit log delete access:', accessErr);
      return res
        .status(500)
        .json({ error: 'Failed to verify audit log delete access' });
    }

    if (!hasAccess) {
      return res.status(403).json({
        error:
          'Unauthorized: only superadmin or administrators with page access can delete audit logs',
      });
    }

    const query = 'DELETE FROM audit_log WHERE id = ?';
    db.query(query, [id], (err, result) => {
      if (err) {
        console.error('Error deleting audit log:', err);
        return res.status(500).json({ error: 'Failed to delete audit log' });
      }

      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Audit log not found' });
      }

      try {
        logAudit(req.user, 'Delete', 'audit_log', id, before?.targetEmployeeNumber || null,
          auditDiff('delete', before && {
            employeeNumber: before.employeeNumber,
            action: before.action,
            table_name: before.table_name,
            logged_at: before.timestamp,
          }, null, { labels: { employeeNumber: 'Done by', table_name: 'Module', logged_at: 'Logged at' } }));
      } catch (e) {
        console.error('Audit log error:', e);
      }

      res.json({ message: 'Audit log deleted successfully' });
    });
  });
});

module.exports = router;




