const express = require('express');
const router = express.Router();
const db = require('../db');
const {
  authenticateToken,
  requireSuperAdmin,
  shouldTrailAdminAction,
} = require('../middleware/auth');

/**
 * GET /admin-action-trail
 * Superadmin + technical only. Read-only trail of admin/superadmin actions.
 * Query: action, table_name|module, employeeNumber, actor_role, dateFrom, dateTo
 */
router.get(
  '/admin-action-trail',
  authenticateToken,
  requireSuperAdmin,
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

    const conditions = [];
    const params = [];

    if (action && String(action).trim()) {
      conditions.push('aat.action LIKE ?');
      params.push(`%${String(action).trim()}%`);
    }

    const tableFilter = table_name || moduleName;
    if (tableFilter && String(tableFilter).trim()) {
      conditions.push('aat.table_name LIKE ?');
      params.push(`%${String(tableFilter).trim()}%`);
    }

    if (employeeNumber && String(employeeNumber).trim()) {
      conditions.push('aat.employeeNumber LIKE ?');
      params.push(`%${String(employeeNumber).trim()}%`);
    }

    if (actor_role && String(actor_role).trim()) {
      conditions.push('LOWER(aat.actor_role) = ?');
      params.push(String(actor_role).trim().toLowerCase());
    }

    if (dateFrom && String(dateFrom).trim()) {
      conditions.push('DATE(aat.timestamp) >= ?');
      params.push(String(dateFrom).trim());
    }

    if (dateTo && String(dateTo).trim()) {
      conditions.push('DATE(aat.timestamp) <= ?');
      params.push(String(dateTo).trim());
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const query = `
      SELECT
        aat.*,
        COALESCE(
          NULLIF(TRIM(CONCAT(p1.firstName, ' ', COALESCE(p1.middleName, ''), ' ', p1.lastName)), ''),
          u1.username
        ) AS actorName,
        COALESCE(
          NULLIF(TRIM(CONCAT(p2.firstName, ' ', COALESCE(p2.middleName, ''), ' ', p2.lastName)), ''),
          u2.username
        ) AS targetName
      FROM admin_action_trail aat
      LEFT JOIN person_table p1 ON p1.agencyEmployeeNum = aat.employeeNumber
      LEFT JOIN person_table p2 ON p2.agencyEmployeeNum = aat.targetEmployeeNumber
      LEFT JOIN users u1 ON u1.employeeNumber = aat.employeeNumber
      LEFT JOIN users u2 ON u2.employeeNumber = aat.targetEmployeeNumber
      ${whereClause}
      ORDER BY aat.timestamp DESC
      LIMIT 5000
    `;

    db.query(query, params, (err, result) => {
      if (err) {
        console.error('Error fetching admin action trail:', err);
        return res
          .status(500)
          .json({ error: 'Failed to fetch admin action trail' });
      }
      // Hide legacy noise (views/searches) that was trailed before the filter existed
      const crucial = (Array.isArray(result) ? result : []).filter((row) =>
        shouldTrailAdminAction(row.action, row.table_name),
      );
      res.json(crucial);
    });
  },
);

module.exports = router;
