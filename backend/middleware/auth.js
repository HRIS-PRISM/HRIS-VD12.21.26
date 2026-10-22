const jwt = require('jsonwebtoken');
const db = require('../db');
const { JWT_SECRET, VERIFY_OPTIONS } = require('../config/jwt');
const { isSessionActive } = require('../utils/sessions');
const {
  broadcastNewAuditLog,
  broadcastNewAdminActionTrail,
} = require('../socket/socketService');
const { PAGE_ACCESS_ACTIVE_SQL } = require('../utils/pageAccess');
const { sourceFor, currentAuditSource, noteAudited } = require('../utils/auditRequestContext');
const {
  resolveCanonicalEmployeeNumber,
  fetchSupervisorDepartments,
  empMatchSql,
  bindEmpMatchParams,
} = require('../utils/supervisorPageAccess');

const ADMIN_ROLES = ['admin', 'administrator', 'superadmin', 'technical'];
const SUPERADMIN_ROLES = ['superadmin', 'technical'];
const TECHNICAL_ROLES = ['technical'];
/** Roles whose actions are written to admin_action_trail (excludes technical). */
const TRAILED_ADMIN_ROLES = ['superadmin', 'administrator', 'admin'];
/** users.status values that may not sign in or use a token ('Default'/'Active'/blank may). */
const BLOCKED_STATUSES = ['inactive', 'resigned', 'terminated', 'retired'];
const isBlockedStatus = (status) => BLOCKED_STATUSES.includes(String(status || '').trim().toLowerCase());

/**
 * Admin Action Trail should only capture consequential admin work — not browsing.
 * Routine VIEW / SEARCH / LOAD noise stays in audit_log only.
 */
const ADMIN_TRAIL_EXCLUDE = [
  'view',
  'open',
  'read',
  'search',
  'fetch',
  'load',
  'list',
  'get',
  'browse',
  'preview',
  'check',
  'verify',
  'access granted',
  'access denied',
  'login',
  'logout',
  'session',
  'refresh',
];

const ADMIN_TRAIL_INCLUDE = [
  'create',
  'add',
  'insert',
  'register',
  'update',
  'edit',
  'modify',
  'change',
  'delete',
  'remove',
  'destroy',
  'reset',
  'grant',
  'revoke',
  'assign',
  'unassign',
  'approve',
  'reject',
  'bulk',
  'import',
  'upload',
  'excel',
  'password',
  'role',
  'status',
  'branch',
  'privilege',
  'permission',
  'page access',
  'disable',
  'enable',
  'activate',
  'deactivate',
  'terminate',
  'process',
  'finalize',
  'release',
  'post',
  'generate',
  'send',
  // Leave / earnings / commutation work that changes balances
  'appl', // apply, applied
  'deduct',
  'void',
  'cancel',
  'revers', // reversal, reversed: undoing an approved deduction / earning
  'archiv', // archive, archived
  'deny', // deny, denies
  ' denied ', // "… denied <name>'s leave request"; not bare "access denied"
  'request denied', // "Leave Request Denied"
  'borrow', // borrowed leave credit limits, repayments
  'commut',
  'restor',
  'roll back',
  'rolled back',
  'charge',
  'fill',
  'adjust',
  'transfer',
  'carr', // carry, carried
  // System-wide request capture (utils/auditRequestContext): "Created …" (via 'create'), "Access denied: …"; 'submit' kept for older rows
  'submit',
  'access denied:',
  'saved',
];

function shouldTrailAdminAction(action, tableName = '') {
  const a = String(action || '').toLowerCase().trim();
  const t = String(tableName || '').toLowerCase().trim();
  if (!a) return false;

  // Never trail browsing of the audit / trail modules themselves
  if (
    t.includes('audit') ||
    t.includes('admin_action') ||
    t.includes('admin action')
  ) {
    return false;
  }

  if (ADMIN_TRAIL_EXCLUDE.some((k) => a === k || a.startsWith(`${k} `) || a.includes(` ${k}`))) {
    // Still allow if the action is clearly a security/mutation phrase
    // e.g. "change role", "reset password" must stay
    const isSecurityMutation = ADMIN_TRAIL_INCLUDE.some((k) => a.includes(k));
    if (!isSecurityMutation) return false;
    // "view users" / "search users" style — exclude wins unless include is stronger
    if (
      ['view', 'open', 'read', 'search', 'fetch', 'load', 'list', 'get', 'browse'].some(
        (k) => a === k || a.startsWith(`${k} `),
      )
    ) {
      return false;
    }
  }

  return ADMIN_TRAIL_INCLUDE.some((k) => a.includes(k));
}

/** Short TTL cache so every API call does not re-hit users + canonical emp lookup. */
const ENRICH_TTL_MS = Math.max(
  5_000,
  parseInt(process.env.AUTH_ENRICH_TTL_MS || '60000', 10) || 60_000,
);
const enrichCache = new Map(); // key -> { expiresAt, value }

function enrichCacheKey(user) {
  if (user?.id != null) return `id:${user.id}`;
  if (user?.employeeNumber) return `emp:${String(user.employeeNumber).trim()}`;
  return null;
}

function getCachedEnrich(key) {
  const hit = enrichCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    enrichCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCachedEnrich(key, value) {
  if (!key) return;
  enrichCache.set(key, { value, expiresAt: Date.now() + ENRICH_TTL_MS });
  // Prevent unbounded growth under many unique tokens/users
  if (enrichCache.size > 2000) {
    const firstKey = enrichCache.keys().next().value;
    enrichCache.delete(firstKey);
  }
}

/**
 * Enrich JWT user with DB employeeNumber/role/email.
 * @param {object} user - decoded JWT payload
 * @returns {Promise<object>} enriched user (same shape + canonical employeeNumber)
 */
async function enrichUserFromDb(user) {
  if (!user) return user;

  const cacheKey = enrichCacheKey(user);
  if (cacheKey) {
    const cached = getCachedEnrich(cacheKey);
    if (cached) {
      return { ...user, ...cached };
    }
  }

  let enriched = user;

  if (user.id) {
    const [rows] = await db.promise().query(
      'SELECT employeeNumber, role, email, status FROM users WHERE id = ? LIMIT 1',
      [user.id],
    );
    if (rows[0]?.employeeNumber) {
      const canonical = await resolveCanonicalEmployeeNumber(rows[0].employeeNumber);
      enriched = {
        ...user,
        employeeNumber: canonical || String(rows[0].employeeNumber).trim(),
        role: rows[0].role || user.role,
        email: rows[0].email || user.email,
        status: rows[0].status ?? null,
      };
    } else if (!rows[0]) {
      // Account was deleted — treat its token like a blocked account
      enriched = { ...user, status: 'inactive' };
    }
  } else if (user.employeeNumber) {
    const canonical = await resolveCanonicalEmployeeNumber(user.employeeNumber);
    enriched = { ...user, employeeNumber: canonical || String(user.employeeNumber).trim() };
  }

  if (cacheKey && enriched !== user) {
    setCachedEnrich(cacheKey, {
      employeeNumber: enriched.employeeNumber,
      role: enriched.role,
      email: enriched.email,
      status: enriched.status,
    });
  } else if (cacheKey && user.employeeNumber) {
    setCachedEnrich(cacheKey, {
      employeeNumber: enriched.employeeNumber,
      role: enriched.role,
      email: enriched.email,
      status: enriched.status,
    });
  }

  return enriched;
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token || token === 'null' || token === 'undefined') {
    return res.status(401).json({ error: 'No token provided' });
  }

  jwt.verify(token, JWT_SECRET, VERIFY_OPTIONS, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid token' });
    }
    (async () => {
      // Logged-out, password-reset and pre-upgrade tokens have no active session row
      if (!(await isSessionActive(token))) {
        return res.status(401).json({ error: 'Session expired. Please log in again.', code: 'SESSION_INVALID' });
      }
      let enriched;
      try {
        enriched = await enrichUserFromDb(user);
      } catch {
        enriched = user;
      }
      if (isBlockedStatus(enriched?.status)) {
        return res.status(401).json({ error: 'This account is not active.', code: 'SESSION_INVALID' });
      }
      req.user = enriched;
      next();
    })().catch(next);
  });
}

function requireRoles(...roles) {
  const allowed = roles.flat();
  return (req, res, next) => {
    const role = String(req.user?.role || '').toLowerCase();
    if (req.user && allowed.includes(role)) {
      next();
    } else {
      res.status(403).json({ error: 'Insufficient permissions' });
    }
  };
}

function requireAdmin(req, res, next) {
  const role = String(req.user?.role || '').toLowerCase();
  if (req.user && ADMIN_ROLES.includes(role)) {
    next();
  } else {
    res.status(403).json({ error: 'Insufficient permissions' });
  }
}

function requireSuperAdmin(req, res, next) {
  const role = String(req.user?.role || '').toLowerCase();
  if (req.user && SUPERADMIN_ROLES.includes(role)) {
    next();
  } else {
    res.status(403).json({ error: 'Access denied. Superadmin role required.' });
  }
}

function requireTechnical(req, res, next) {
  const role = String(req.user?.role || '').toLowerCase();
  if (req.user && TECHNICAL_ROLES.includes(role)) {
    next();
  } else {
    res.status(403).json({ error: 'Access denied. Technical role required.' });
  }
}

function normalizeEmployeeNumber(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (/^\d+$/.test(raw)) {
    const stripped = raw.replace(/^0+/, '') || '0';
    return stripped;
  }
  return raw;
}

function employeeNumbersMatch(a, b) {
  const left = normalizeEmployeeNumber(a);
  const right = normalizeEmployeeNumber(b);
  if (!left || !right) return false;
  return left === right;
}

/** A signed-in employee asked for someone else's records: record it as a security event. */
function auditBlockedAccess(req, target) {
  try {
    logAudit(
      req.user,
      `Blocked attempt to access records of employee #${String(target || '').slice(0, 64)}`,
      'Access Control',
      null,
      target ? String(target).slice(0, 64) : null,
      {
        outcome: 'failed',
        audit_event: 'security',
        method: req.method,
        path: String(req.originalUrl || '').split('?')[0].slice(0, 200),
      },
    );
  } catch (e) {
    console.error('[auth] access audit error:', e.message);
  }
}

function requireSelfOrAdmin(paramName = 'employeeNumber') {
  return (req, res, next) => {
    (async () => {
      const target =
        req.params[paramName] ||
        req.body?.[paramName] ||
        req.query?.[paramName];
      const role = String(req.user?.role || '').toLowerCase();

      if (ADMIN_ROLES.includes(role)) {
        return next();
      }

      let caller = String(req.user?.employeeNumber || '').trim();
      if (!caller && req.user) {
        const enriched = await enrichUserFromDb(req.user);
        req.user = enriched;
        caller = String(enriched?.employeeNumber || '').trim();
      }

      if (target && caller && employeeNumbersMatch(target, caller)) {
        return next();
      }

      auditBlockedAccess(req, target);
      return res.status(403).json({ error: 'Access denied' });
    })().catch(next);
  };
}

/** Staff supervisors: allow when supervisor_assignment or active page_access exists. */
function requireSupervisorModuleAccess(...componentIdentifiers) {
  const identifiers = componentIdentifiers.flat().filter(Boolean);
  return (req, res, next) => {
    (async () => {
      const role = String(req.user?.role || '').toLowerCase();
      if (ADMIN_ROLES.includes(role)) {
        return next();
      }

      let emp = String(req.user?.employeeNumber || '').trim();
      if (!emp && req.user) {
        const enriched = await enrichUserFromDb(req.user);
        req.user = enriched;
        emp = String(enriched?.employeeNumber || '').trim();
      }
      if (!emp) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const { departments } = await fetchSupervisorDepartments(emp);
      if (departments.length > 0) {
        return next();
      }

      for (const identifier of identifiers) {
        const [pageRows] = await db.promise().query(
          'SELECT id FROM pages WHERE component_identifier = ? LIMIT 1',
          [identifier],
        );
        if (!pageRows[0]?.id) continue;

        const [accessRows] = await db.promise().query(
          `SELECT 1 FROM page_access pa
           WHERE ${empMatchSql('pa.employeeNumber')}
             AND pa.page_id = ?
             AND ${PAGE_ACCESS_ACTIVE_SQL}
           LIMIT 1`,
          [...bindEmpMatchParams(emp), pageRows[0].id],
        );
        if (accessRows.length > 0) {
          return next();
        }
      }

      return res.status(403).json({ error: 'Supervisor assignment required' });
    })().catch(next);
  };
}

function isAdminRole(role) {
  return ADMIN_ROLES.includes(String(role || '').toLowerCase());
}

function scopeEmployeeNumberFromUser(req) {
  if (isAdminRole(req.user?.role)) {
    return null;
  }
  return String(req.user?.employeeNumber || '').trim() || null;
}

/** Supervisor workflow: JWT user must match supervisorEmployeeNumber param/body (admins bypass). */
function requireSupervisorSelfOrAdmin(paramName = 'supervisorEmployeeNumber') {
  return (req, res, next) => {
    (async () => {
      const role = String(req.user?.role || '').toLowerCase();
      if (ADMIN_ROLES.includes(role)) {
        return next();
      }

      const target =
        req.params[paramName] ||
        req.body?.[paramName] ||
        req.query?.[paramName];

      let caller = String(req.user?.employeeNumber || '').trim();
      if (!caller && req.user) {
        const enriched = await enrichUserFromDb(req.user);
        req.user = enriched;
        caller = String(enriched?.employeeNumber || '').trim();
      }

      // Safety: /context/me may match :param routes if /me handler is missing — treat as self.
      if (target && String(target).toLowerCase() === 'me') {
        if (!caller) {
          return res.status(403).json({ error: 'Access denied' });
        }
        return next();
      }

      if (target && caller && employeeNumbersMatch(target, caller)) {
        return next();
      }

      auditBlockedAccess(req, target);
      return res.status(403).json({ error: 'Access denied' });
    })().catch(next);
  };
}

function requirePageAccess(componentIdentifier) {
  return (req, res, next) => {
    const role = String(req.user?.role || '').toLowerCase();
    const employeeNumber = String(req.user?.employeeNumber || '').trim();

    if (role === 'superadmin' || role === 'technical') {
      return next();
    }

    if (role !== 'administrator' && role !== 'admin') {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    if (!employeeNumber) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }

    const pageQuery =
      'SELECT id FROM pages WHERE component_identifier = ? LIMIT 1';

    db.query(pageQuery, [componentIdentifier], (pageErr, pageRows) => {
      if (pageErr) {
        console.error('Error checking page access:', pageErr);
        return res.status(500).json({ error: 'Failed to verify page access' });
      }
      if (!Array.isArray(pageRows) || pageRows.length === 0) {
        return res.status(403).json({ error: 'Insufficient permissions' });
      }

      const pageId = pageRows[0].id;
      const accessQuery = `
        SELECT 1
        FROM page_access pa
        WHERE pa.employeeNumber = ?
          AND pa.page_id = ?
          AND ${PAGE_ACCESS_ACTIVE_SQL}
        LIMIT 1
      `;

      db.query(accessQuery, [employeeNumber, pageId], (accessErr, accessRows) => {
        if (accessErr) {
          console.error('Error checking page access:', accessErr);
          return res.status(500).json({ error: 'Failed to verify page access' });
        }
        if (Array.isArray(accessRows) && accessRows.length > 0) {
          return next();
        }
        return res.status(403).json({ error: 'Insufficient permissions' });
      });
    });
  };
}

function logAudit(
  user,
  action,
  tableName,
  recordId,
  targetEmployeeNumber = null,
  details = null,
) {
  const auditQuery = `
    INSERT INTO audit_log (employeeNumber, action, table_name, record_id, targetEmployeeNumber, details_json, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, NOW())
  `;

  // An object without employeeNumber must give null, not the object itself
  // (mysql2 would expand it into `employeeNumber` = NULL and the insert fails)
  const employeeNumber =
    user && typeof user === 'object' ? user.employeeNumber || null : user || null;

  const actorRole =
    user && typeof user === 'object' && user.role
      ? String(user.role).toLowerCase()
      : null;

  // record_id holds numeric ids only; a period ("2026-10-01 to 2026-10-31") or other
  // reference is kept as text in details.record_ref instead of being cut to "2026".
  let safeRecordId = null;
  let recordRef = null;
  if (recordId !== undefined && recordId !== null && recordId !== '') {
    const raw = typeof recordId === 'bigint' ? String(recordId) : String(recordId).trim();
    if (/^\d+$/.test(raw) && Number(raw) > 0 && Number(raw) <= 2147483647) safeRecordId = Number(raw);
    else recordRef = raw.slice(0, 200);
  }

  // Every entry records where it came from (IP + device) for the security trail
  let detailsObj = null;
  if (details != null) {
    if (typeof details === 'string') {
      try {
        const parsed = JSON.parse(details);
        detailsObj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : { message: details };
      } catch {
        detailsObj = { message: details };
      }
    } else if (typeof details === 'object') {
      detailsObj = Array.isArray(details) ? { items: details } : { ...details };
    }
  }
  const source = sourceFor(employeeNumber);
  // Page a panel was opened from (X-Audit-Source), e.g. the Official Time
  // panel inside Daily Time Record (Overall)
  const pageSource = currentAuditSource();
  if (source || recordRef || pageSource) {
    detailsObj = {
      ...(detailsObj || {}),
      ...(recordRef && detailsObj?.record_ref == null ? { record_ref: recordRef } : {}),
      ...(source && !detailsObj?._source ? { _source: source } : {}),
      ...(pageSource && !detailsObj?.audit_source ? { audit_source: pageSource } : {}),
    };
  }
  noteAudited(employeeNumber);

  let detailsJson = null;
  if (detailsObj != null) {
    try {
      detailsJson = JSON.stringify(detailsObj);
    } catch (e) {
      detailsJson = JSON.stringify({
        error: 'Failed to serialize audit details',
      });
    }
  }

  const timestamp = new Date().toISOString();

  // Most callers pass only { employeeNumber } (no role) — look it up once and share it
  let rolePromise = null;
  const resolveActorRole = () => {
    if (!rolePromise) {
      rolePromise = actorRole
        ? Promise.resolve(actorRole)
        : !employeeNumber
          ? Promise.resolve('')
          : new Promise((resolve) => {
              db.query(
                'SELECT role FROM users WHERE employeeNumber = ? LIMIT 1',
                [String(employeeNumber)],
                (roleErr, rows) =>
                  resolve(roleErr ? '' : String(rows?.[0]?.role || '').toLowerCase()),
              );
            });
    }
    return rolePromise;
  };

  db.query(
    auditQuery,
    [
      employeeNumber,
      action,
      tableName,
      safeRecordId,
      targetEmployeeNumber,
      detailsJson,
    ],
    (err, result) => {
      if (err) {
        console.error('Error inserting audit log:', err);
        return;
      }

      // Broadcast the stored NOW() value, not the Node clock: loaded rows carry the
      // DB's naive DATETIME string, and mixing the two formats misorders live rows
      // (a fresh login stuck at the top) whenever MySQL and the browser differ in timezone
      db.query(
        'SELECT timestamp FROM audit_log WHERE logID = ? LIMIT 1',
        [result.insertId],
        (tsErr, tsRows) => {
          // Role travels with the live row so the Role column fills in right away
          // Same name the stored rows get from GET /audit-logs, so live rows aren't left as "Employee #…"
          const nameOf = (num) =>
            !num
              ? Promise.resolve(null)
              : new Promise((resolve) => {
                  db.query(
                    `SELECT COALESCE(
                       NULLIF(TRIM(CONCAT(p.firstName, ' ', COALESCE(p.middleName, ''), ' ', p.lastName)), ''),
                       u.username
                     ) AS name
                     FROM users u
                     LEFT JOIN person_table p ON p.agencyEmployeeNum = u.employeeNumber
                     WHERE u.employeeNumber = ? LIMIT 1`,
                    [String(num)],
                    (nameErr, rows) => resolve(nameErr ? null : rows?.[0]?.name || null),
                  );
                });
          Promise.all([resolveActorRole(), nameOf(employeeNumber), nameOf(targetEmployeeNumber)]).then(([role, actorName, targetName]) => {
            const entry = {
              id: result.insertId,
              logID: result.insertId,
              employeeNumber,
              actorName,
              targetName,
              actor_role: role || null,
              action,
              table_name: tableName,
              record_id: safeRecordId,
              targetEmployeeNumber: targetEmployeeNumber || null,
              details_json: detailsJson,
              timestamp: (!tsErr && tsRows?.[0]?.timestamp) || timestamp,
            };
            broadcastNewAuditLog(entry);

            // Admin Action Trail page shows the audit_log rows of admin / superadmin actors
            if (TRAILED_ADMIN_ROLES.includes(role)) {
              broadcastNewAdminActionTrail(entry);
            }
          });
        },
      );
    },
  );

  const writeTrail = (role) => {
    if (!role || !TRAILED_ADMIN_ROLES.includes(role)) return;
    // Skip views/searches/loads — trail only consequential admin work
    if (!shouldTrailAdminAction(action, tableName)) {
      return;
    }
    const actorRole = role;

    const trailQuery = `
      INSERT INTO admin_action_trail
        (employeeNumber, actor_role, action, table_name, record_id, targetEmployeeNumber, details_json, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?, NOW())
    `;

    db.query(
      trailQuery,
      [
        employeeNumber,
        actorRole,
        action,
        tableName,
        safeRecordId,
        targetEmployeeNumber,
        detailsJson,
      ],
      (trailErr) => {
        // Live updates come from the audit_log insert above (the page reads audit_log)
        if (trailErr) console.error('Error inserting admin action trail:', trailErr);
      },
    );
  };

  resolveActorRole().then(writeTrail);
}

function insertAuditLog(employeeNumber, action) {
  const sql = `INSERT INTO audit_log (employeeNumber, action) VALUES (?, ?)`;
  db.query(sql, [employeeNumber, action], (err) => {
    if (err) {
      console.error('Error inserting audit log:', err);
    }
  });
}

module.exports = {
  authenticateToken,
  requireRoles,
  requireAdmin,
  requireSuperAdmin,
  requireTechnical,
  requireSelfOrAdmin,
  requireSupervisorSelfOrAdmin,
  requireSupervisorModuleAccess,
  requirePageAccess,
  enrichUserFromDb,
  isAdminRole,
  scopeEmployeeNumberFromUser,
  normalizeEmployeeNumber,
  employeeNumbersMatch,
  logAudit,
  insertAuditLog,
  shouldTrailAdminAction,
  isBlockedStatus,
  BLOCKED_STATUSES,
  ADMIN_ROLES,
  SUPERADMIN_ROLES,
  TRAILED_ADMIN_ROLES,
};
