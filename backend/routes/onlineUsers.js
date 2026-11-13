const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken, requireSuperAdmin } = require('../middleware/auth');
const presence = require('../utils/presence');

/**
 * GET /online-users
 * Superadmin and technical only.
 * Users with at least one open, signed-in browser tab right now, with the
 * device / IP / page of each tab.
 */
router.get('/online-users', authenticateToken, requireSuperAdmin, (req, res) => {
  const online = presence.listOnline();
  const numbers = online.map((u) => u.employeeNumber).filter(Boolean);

  const respond = (names, depts) => {
    const users = online
      .map((u) => ({
        ...u,
        fullName: names.get(u.employeeNumber) || u.username || '',
        department: depts.get(u.employeeNumber) || '',
        sessions: u.sessions.sort((a, b) => b.lastSeen - a.lastSeen),
      }))
      .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
    res.json({
      serverTime: Date.now(),
      totalUsers: users.length,
      totalSessions: users.reduce((n, u) => n + u.sessions.length, 0),
      users,
    });
  };

  if (numbers.length === 0) return respond(new Map(), new Map());

  db.query(
    `SELECT agencyEmployeeNum AS n,
            CONCAT_WS(' ', firstName, middleName, lastName, nameExtension) AS fullName
     FROM person_table WHERE agencyEmployeeNum IN (?)`,
    [numbers],
    (err, rows) => {
      const names = new Map();
      if (err) console.error('[online-users] name lookup:', err.message);
      else rows.forEach((r) => names.set(String(r.n), r.fullName));
      respond(names, new Map());
    },
  );
});

module.exports = router;
