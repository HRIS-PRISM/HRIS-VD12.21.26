const express = require('express');
const router = express.Router();
const db = require('../db');
const {
  authenticateToken,
  requirePageAccess,
  logAudit,
  TRAILED_ADMIN_ROLES,
} = require('../middleware/auth');

/**
 * GET /admin-action-trail
 * Superadmin + technical, or an administrator granted the 'admin-action-trail' page. Same audit_log feed as /audit-logs, limited to
 * entries whose actor is an admin / administrator / superadmin.
 * Optional query: action, table_name|module, employeeNumber, actor_role, dateFrom, dateTo
 */
router.get(
  '/admin-action-trail',
  authenticateToken,
  requirePageAccess('admin-action-trail'),
  (req, res) => {
    const {
      action,
      table_name,
      module: moduleName,
      employeeNumber,
      actor_role,
      dateFrom,
      dateTo,
    } = req.query;

    const conditions = [
      `LOWER(u1.role) IN (${TRAILED_ADMIN_ROLES.map(() => '?').join(', ')})`,
    ];
    const params = [...TRAILED_ADMIN_ROLES];

    if (action && String(action).trim()) {
      conditions.push('al.action LIKE ?');
      params.push(`%${String(action).trim()}%`);
    }

    const tableFilter = table_name || moduleName;
    if (tableFilter && String(tableFilter).trim()) {
      conditions.push('al.table_name LIKE ?');
      params.push(`%${String(tableFilter).trim()}%`);
    }

    if (employeeNumber && String(employeeNumber).trim()) {
      conditions.push('al.employeeNumber LIKE ?');
      params.push(`%${String(employeeNumber).trim()}%`);
    }

    if (actor_role && String(actor_role).trim()) {
      conditions.push('LOWER(u1.role) = ?');
      params.push(String(actor_role).trim().toLowerCase());
    }

    if (dateFrom && String(dateFrom).trim()) {
      conditions.push('DATE(al.timestamp) >= ?');
      params.push(String(dateFrom).trim());
    }

    if (dateTo && String(dateTo).trim()) {
      conditions.push('DATE(al.timestamp) <= ?');
      params.push(String(dateTo).trim());
    }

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
      FROM audit_log al
      INNER JOIN users u1 ON u1.employeeNumber = al.employeeNumber
      LEFT JOIN person_table p1 ON p1.agencyEmployeeNum = al.employeeNumber
      LEFT JOIN person_table p2 ON p2.agencyEmployeeNum = al.targetEmployeeNumber
      LEFT JOIN users u2 ON u2.employeeNumber = al.targetEmployeeNumber
      WHERE ${conditions.join(' AND ')}
      ORDER BY al.timestamp DESC
    `;

    db.query(query, params, (err, result) => {
      if (err) {
        console.error('Error fetching admin action trail:', err);
        return res
          .status(500)
          .json({ error: 'Failed to fetch admin action trail' });
      }

      try {
        logAudit(req.user, 'Viewed Admin Action Trail', 'admin_action_trail', null, null, {
          records_shown: Array.isArray(result) ? result.length : 0,
          role: req.user?.role || null,
        });
      } catch (e) {
        console.error('Audit log error:', e);
      }

      res.json(result);
    });
  },
);

module.exports = router;
