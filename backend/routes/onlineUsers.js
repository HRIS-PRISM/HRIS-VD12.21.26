const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken, requireSuperAdmin, logAudit } = require('../middleware/auth');
const { revokeSessionByHash, revokeAllSessions } = require('../utils/sessions');
const presence = require('../utils/presence');

/**
 * Everything here is for superadmin and technical accounts only.
 *
 *   GET  /online-users              who is online now (+ department, alerts)
 *   POST /online-users/logout       force sign-out of one session / a whole user
 *   GET  /online-users/history      past sign-ins from auth_sessions
 *   GET  /online-users/security     locked accounts + recent failed sign-ins
 *   POST /online-users/unlock       lift a temporary lockout
 */
const q = (sql, params = []) =>
  new Promise((resolve, reject) => db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows))));

const FULL_NAME_SQL = `NULLIF(TRIM(CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension)), '')`;

// ── Who is online now ───────────────────────────────────────────────────────
router.get('/online-users', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const online = presence.listOnline({ withHash: true });
    const numbers = online.map((u) => u.employeeNumber).filter(Boolean);

    const names = new Map();
    const depts = new Map();
    const knownIps = new Map(); // employee -> Set of IPs seen in earlier sign-ins

    if (numbers.length) {
      const hashes = online.flatMap((u) => u.sessions.map((s) => s.tokenHash)).filter(Boolean);

      const [nameRows, deptRows, ipRows] = await Promise.all([
        q(
          `SELECT p.agencyEmployeeNum AS n, ${FULL_NAME_SQL} AS fullName
             FROM person_table p WHERE p.agencyEmployeeNum IN (?)`,
          [numbers],
        ).catch((e) => (console.error('[online-users] names:', e.message), [])),
        q(
          `SELECT da.employeeNumber AS n, COALESCE(NULLIF(dt.description, ''), da.code) AS dept
             FROM department_assignment da
             LEFT JOIN department_table dt ON dt.code = da.code
            WHERE da.employeeNumber IN (?)
              AND da.id = (SELECT MAX(x.id) FROM department_assignment x WHERE x.employeeNumber = da.employeeNumber)`,
          [numbers],
        ).catch((e) => (console.error('[online-users] departments:', e.message), [])),
        // IPs this person signed in from during the last 90 days, apart from the sessions open now
        q(
          `SELECT DISTINCT employee_number AS n, ip_address AS ip
             FROM auth_sessions
            WHERE employee_number IN (?)
              AND created_at > NOW() - INTERVAL 90 DAY
              ${hashes.length ? 'AND session_token NOT IN (?)' : ''}`,
          hashes.length ? [numbers, hashes] : [numbers],
        ).catch((e) => (console.error('[online-users] history ips:', e.message), [])),
      ]);

      nameRows.forEach((r) => names.set(String(r.n), r.fullName));
      deptRows.forEach((r) => depts.set(String(r.n), r.dept));
      ipRows.forEach((r) => {
        const k = String(r.n);
        if (!knownIps.has(k)) knownIps.set(k, new Set());
        knownIps.get(k).add(r.ip);
      });
    }

    const users = online
      .map((u) => {
        const ips = [...new Set(u.sessions.map((s) => s.ip))];
        const history = knownIps.get(u.employeeNumber);
        const newIps = history && history.size ? ips.filter((ip) => !history.has(ip)) : [];
        const alerts = [];
        if (ips.length > 1) {
          alerts.push({ type: 'multi-location', message: `Signed in from ${ips.length} different IP addresses: ${ips.join(', ')}` });
        }
        if (newIps.length) {
          alerts.push({ type: 'new-ip', message: `First sign-in from ${newIps.join(', ')} in the last 90 days` });
        }
        return {
          ...u,
          fullName: names.get(u.employeeNumber) || u.username || '',
          department: depts.get(u.employeeNumber) || '',
          alerts,
          // the token hash never leaves the server
          sessions: u.sessions
            .map(({ tokenHash, ...rest }) => rest)
            .sort((a, b) => b.lastSeen - a.lastSeen),
        };
      })
      .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));

    res.json({
      serverTime: Date.now(),
      totalUsers: users.length,
      totalSessions: users.reduce((n, u) => n + u.sessions.length, 0),
      users,
    });
  } catch (e) {
    console.error('[online-users] list:', e.message);
    res.status(500).json({ error: 'Failed to load online users' });
  }
});

// ── Force sign-out ──────────────────────────────────────────────────────────
/** body: { socketId } or { employeeNumber }. Cannot be used on your own account. */
router.post('/online-users/logout', authenticateToken, requireSuperAdmin, async (req, res) => {
  const me = String(req.user?.employeeNumber || '');
  const socketId = String(req.body?.socketId || '');
  const employeeNumber = String(req.body?.employeeNumber || '').trim();
  if (!socketId && !employeeNumber) {
    return res.status(400).json({ error: 'socketId or employeeNumber is required' });
  }

  let target;
  let ids;
  let scope;
  if (socketId) {
    const conn = presence.getConnection(socketId);
    if (!conn) return res.status(404).json({ error: 'That session is no longer online' });
    target = conn.employeeNumber;
    if (target === me) return res.status(400).json({ error: 'You cannot sign out your own session here' });
    ids = presence.socketIdsFor({ tokenHash: conn.tokenHash });
    if (!ids.includes(socketId)) ids.push(socketId);
    scope = 'one session';
    await revokeSessionByHash(conn.tokenHash);
  } else {
    target = employeeNumber;
    if (target === me) return res.status(400).json({ error: 'You cannot sign out your own account here' });
    ids = presence.socketIdsFor({ employeeNumber: target });
    scope = 'all sessions';
    await revokeAllSessions(target);
  }

  const io = req.app.locals.io;
  if (io) {
    ids.forEach((id) => {
      const sock = io.sockets.sockets.get(id);
      if (sock) {
        sock.emit('forceLogout', { reason: 'An administrator ended your session.' });
        sock.disconnect(true);
      }
      presence.removeConnection(id);
    });
  }

  try {
    logAudit(req.user, `Force logged out (${scope})`, 'Authentication', null, target, {
      outcome: 'success',
      audit_event: 'security',
      sessions_ended: ids.length,
    });
  } catch (e) {
    console.error('[online-users] audit error:', e.message);
  }
  res.json({ ok: true, ended: ids.length });
});

// ── Login history ───────────────────────────────────────────────────────────
const STATUS_SQL = `CASE
    WHEN s.is_active = 1 AND (s.expires_at IS NULL OR s.expires_at > NOW()) THEN 'active'
    WHEN s.is_active = 0 THEN 'signed_out'
    ELSE 'expired'
  END`;

/** Query: page, pageSize, search, status (active|signed_out|expired), dateFrom, dateTo (YYYY-MM-DD) */
router.get('/online-users/history', authenticateToken, requireSuperAdmin, async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 0, 0);
  const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 10, 1), 100);
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim();
  const dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(req.query.dateFrom || '') ? req.query.dateFrom : null;
  const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(req.query.dateTo || '') ? req.query.dateTo : null;

  const where = [];
  const params = [];
  if (search) {
    where.push(`(s.employee_number LIKE ? OR s.ip_address LIKE ? OR ${FULL_NAME_SQL} LIKE ?)`);
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (['active', 'signed_out', 'expired'].includes(status)) {
    where.push(`(${STATUS_SQL}) = ?`);
    params.push(status);
  }
  if (dateFrom) {
    where.push('s.created_at >= ?');
    params.push(`${dateFrom} 00:00:00`);
  }
  if (dateTo) {
    where.push('s.created_at < ? + INTERVAL 1 DAY');
    params.push(`${dateTo} 00:00:00`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM auth_sessions s
      LEFT JOIN person_table p ON p.agencyEmployeeNum = s.employee_number
      LEFT JOIN users u ON u.employeeNumber = s.employee_number`;

  try {
    const [[{ total }], rows] = await Promise.all([
      q(`SELECT COUNT(*) AS total ${from} ${whereSql}`, params),
      q(
        `SELECT s.id, s.employee_number AS employeeNumber, ${FULL_NAME_SQL} AS fullName, u.role,
                s.ip_address AS ip, s.user_agent AS userAgent, s.created_at AS signedInAt,
                CASE WHEN s.is_active = 0 THEN s.last_activity ELSE s.expires_at END AS endedAt,
                ${STATUS_SQL} AS status
           ${from} ${whereSql}
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ? OFFSET ?`,
        [...params, pageSize, page * pageSize],
      ),
    ]);
    res.json({ total, page, pageSize, rows });
  } catch (e) {
    console.error('[online-users] history:', e.message);
    res.status(500).json({ error: 'Failed to load login history' });
  }
});

// ── Failed sign-ins and locked accounts ─────────────────────────────────────
router.get('/online-users/security', authenticateToken, requireSuperAdmin, async (req, res) => {
  try {
    const [locked, failed] = await Promise.all([
      q(
        `SELECT u.employeeNumber, u.role, ${FULL_NAME_SQL} AS fullName, u.locked_until AS lockedUntil,
                u.admin_locked AS adminLocked, u.lockout_level AS lockoutLevel
           FROM users u
           LEFT JOIN person_table p ON p.agencyEmployeeNum = u.employeeNumber
          WHERE (u.locked_until IS NOT NULL AND u.locked_until > NOW()) OR u.admin_locked = 1
          ORDER BY u.locked_until DESC`,
      ),
      q(
        `SELECT al.logID AS id, al.timestamp, al.action, al.targetEmployeeNumber AS employeeNumber,
                ${FULL_NAME_SQL} AS fullName, al.details_json AS details
           FROM audit_log al
           LEFT JOIN person_table p ON p.agencyEmployeeNum = al.targetEmployeeNumber
          WHERE al.table_name = 'Authentication'
            AND (al.action LIKE 'Failed login%' OR al.action LIKE 'Account locked%' OR al.action LIKE 'Suspicious activity%')
            AND al.timestamp > NOW() - INTERVAL 7 DAY
          ORDER BY al.timestamp DESC
          LIMIT 200`,
      ),
    ]);

    const recent = failed.map(({ details, ...r }) => {
      let ip = null;
      try {
        ip = JSON.parse(details || '{}')?._source?.ip || null;
      } catch (_) {}
      return { ...r, ip };
    });
    res.json({
      locked,
      recent,
      failedLast24h: recent.filter((r) => Date.now() - new Date(r.timestamp).getTime() < 864e5).length,
    });
  } catch (e) {
    console.error('[online-users] security:', e.message);
    res.status(500).json({ error: 'Failed to load security events' });
  }
});

/**
 * body: { employeeNumber }. Lifts a temporary lockout only. A hard lock
 * (admin_locked) is meant to end with a password reset, so it is refused here.
 */
router.post('/online-users/unlock', authenticateToken, requireSuperAdmin, async (req, res) => {
  const employeeNumber = String(req.body?.employeeNumber || '').trim();
  if (!employeeNumber) return res.status(400).json({ error: 'employeeNumber is required' });
  try {
    const rows = await q('SELECT admin_locked FROM users WHERE employeeNumber = ? LIMIT 1', [employeeNumber]);
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    if (Number(rows[0].admin_locked) === 1) {
      return res.status(409).json({
        error: 'This account is locked until its password is reset. Use Reset Password to unlock it.',
      });
    }
    await q('UPDATE users SET failed_login_count = 0, locked_until = NULL, lockout_level = 0, last_failed_login_at = NULL WHERE employeeNumber = ?', [
      employeeNumber,
    ]);
    try {
      logAudit(req.user, 'Unlocked account', 'Authentication', null, employeeNumber, {
        outcome: 'success',
        audit_event: 'security',
      });
    } catch (e) {
      console.error('[online-users] audit error:', e.message);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error('[online-users] unlock:', e.message);
    res.status(500).json({ error: 'Failed to unlock account' });
  }
});

module.exports = router;
