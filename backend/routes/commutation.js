/**
 * commutationRoute.js
 *
 * Key change vs. previous version:
 *   OLD → UPDATE leave_assignment SET remaining_hours = 0, used_hours = total_hours
 *   NEW → INSERT leave_credit_usage (hours_delta = -remaining)
 *         UPDATE leave_assignment SET commuted = 1   ← lock flag only, no balance mutation
 *
 * Required one-time migration (see migration_leave_credit_usage.sql):
 *   ALTER TABLE leave_assignment ADD COLUMN commuted TINYINT(1) NOT NULL DEFAULT 0;
 *
 *   CREATE TABLE leave_credit_usage (
 *     id INT AUTO_INCREMENT PRIMARY KEY,
 *     leave_assignment_id INT NOT NULL,
 *     source_type VARCHAR(50) NOT NULL,  -- 'commutation' | 'leave_request'
 *     source_id   INT DEFAULT NULL,
 *     hours_delta DECIMAL(10,4) NOT NULL, -- negative = deduction
 *     voided_at   DATETIME DEFAULT NULL,
 *     created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 *     KEY idx_lcu_assignment (leave_assignment_id)
 *   );
 */

const express = require('express');
const router  = express.Router();
const db      = require('../db');
const jwt     = require('jsonwebtoken');
const { logAudit, authenticateToken, requireAdmin, requireSelfOrAdmin } = require('../middleware/auth');
const { auditDiff } = require('../utils/auditChanges');
const { withNamedLock } = require('../utils/namedLock');

/** leave_commutation.status as words, for the audit trail. */
const COMMUTATION_STATUS_LABELS = { 0: 'Pending', 1: 'Approved', 2: 'Released', 3: 'Cancelled' };
const commutationStatusLabel = (s) =>
  s == null ? null : COMMUTATION_STATUS_LABELS[Number(s)] || String(s);
const {
  getScDisplayRemainingHours,
  computeScBalances,
  refreshScPeriodLedgerOnRow,
  syncScEmployeeCarriesAsync,
  queryAsync,
  toNum: scToNum,
  isScCommutedLocked,
  assertScPeriodIsCurrentDisplay,
} = require('../utils/serviceCreditBalanceUtils');
const {
  computeCtoBalances,
  refreshCtoPeriodLedgerOnRow,
  syncCtoEmployeeCarriesAsync,
  queryAsync: ctoQueryAsync,
  toNum: ctoToNum,
  isCtoCommutedLocked,
  assertCtoPeriodIsCurrentDisplay,
} = require('../utils/ctoBalanceUtils');
const { notifyEarningsChanged } = require('../socket/socketService');
const { getPromiseConnection, refreshLeaveAssignmentCacheFromLedger } = require('../services/leaveCreditUsageService');

let io;
router.setSocketIO = (socketIO) => { io = socketIO; };

// ─── helpers ──────────────────────────────────────────────────────────────────

const parseDbHours = (val) => {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val).trim();
  if (!s) return 0;
  if (s.includes(':')) {
    const [hh, mm, ss] = s.split(':');
    return (Number(hh) || 0) + (Number(mm) || 0) / 60 + (Number(ss) || 0) / 3600;
  }
  const n = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const query = (sql, params = []) =>
  new Promise((resolve, reject) =>
    db.query(sql, params, (err, result) => (err ? reject(err) : resolve(result))),
  );

const getConnection = () =>
  new Promise((resolve, reject) => {
    db.getConnection((err, conn) => (err ? reject(err) : resolve(conn)));
  });

const connQuery = (conn, sql, params = []) =>
  new Promise((resolve, reject) => {
    conn.query(sql, params, (err, result) => (err ? reject(err) : resolve(result)));
  });

const getActorEmployeeNumber = (req, fallback = null) => {
  if (req.user?.employeeNumber) return String(req.user.employeeNumber);
  const authHeader = req.headers?.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (token) {
    try {
      const decoded = jwt.decode(token);
      if (decoded?.employeeNumber) return String(decoded.employeeNumber);
      if (decoded?.username)       return String(decoded.username);
    } catch (_) { /* ignore */ }
  }
  return fallback ? String(fallback) : 'unknown';
};

const insertTransactionLog = async (employeeId, message) => {
  try {
    await query(
      'INSERT INTO transaction_table (employee_id, message) VALUES (?, ?)',
      [employeeId, message],
    );
  } catch (_) { /* non-fatal */ }
};

const getEmployeeFullName = async (employeeNumber) => {
  try {
    const rows = await query(
      `SELECT CONCAT_WS(' ', firstName, middleName, lastName, nameExtension) AS fullName
         FROM person_table WHERE agencyEmployeeNum = ? LIMIT 1`,
      [employeeNumber],
    );
    return rows[0]?.fullName?.trim() || String(employeeNumber);
  } catch (_) { return String(employeeNumber); }
};

const formatUserDisplayName = (num, name) =>
  name && name !== String(num) ? `${name} (${num})` : String(num);

const emitChange = (eventName) => {
  if (io) { io.emit(eventName); console.log(`[Socket.IO] Emitted ${eventName}`); }
};

let commutedColumnChecked = false;
let scCommuteColumnsChecked = false;
let ctoCommuteColumnsChecked = false;

const ensureScCommuteColumns = async () => {
  if (scCommuteColumnsChecked) return true;
  const dbName = process.env.DB_NAME;
  if (!dbName) return false;

  const laCol = await query(
    `SELECT IS_NULLABLE AS n FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'leave_commutation' AND COLUMN_NAME = 'leave_assignment_id'`,
    [dbName],
  );
  if (laCol[0]?.n === 'NO') {
    await query('ALTER TABLE leave_commutation MODIFY COLUMN leave_assignment_id INT NULL');
  }

  const scCol = await query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'leave_commutation' AND COLUMN_NAME = 'service_credit_id'`,
    [dbName],
  );
  if (Number(scCol[0]?.c) === 0) {
    await query(
      `ALTER TABLE leave_commutation
       ADD COLUMN service_credit_id INT NULL DEFAULT NULL
       COMMENT 'Source service_credit period when leave_code = SC'
       AFTER leave_assignment_id`,
    );
  }

  const scCommuted = await query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'service_credit' AND COLUMN_NAME = 'commuted'`,
    [dbName],
  );
  if (Number(scCommuted[0]?.c) === 0) {
    await query(
      `ALTER TABLE service_credit
       ADD COLUMN commuted TINYINT(1) NOT NULL DEFAULT 0
       COMMENT '1 = locked after transfer to leave_commutation'
       AFTER voided_at`,
    );
  }

  scCommuteColumnsChecked = true;
  return true;
};

const hasActiveScCommutation = async (serviceCreditId) => {
  const rows = await query(
    `SELECT id FROM leave_commutation
     WHERE service_credit_id = ? AND status != 3
     LIMIT 1`,
    [serviceCreditId],
  );
  return rows.length > 0;
};

const unmarkServiceCreditCommuted = async (serviceCreditId) => {
  if (!serviceCreditId) return;
  try {
    await query('UPDATE service_credit SET commuted = 0 WHERE id = ?', [serviceCreditId]);
  } catch (_) { /* non-fatal */ }
};

const ensureCtoCommuteColumns = async () => {
  if (ctoCommuteColumnsChecked) return true;
  const dbName = process.env.DB_NAME;
  if (!dbName) return false;

  await ensureScCommuteColumns();

  const ctoCol = await query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'leave_commutation' AND COLUMN_NAME = 'cto_credit_id'`,
    [dbName],
  );
  if (Number(ctoCol[0]?.c) === 0) {
    await query(
      `ALTER TABLE leave_commutation
       ADD COLUMN cto_credit_id INT NULL DEFAULT NULL
       COMMENT 'Source cto_credit row when leave_code = CTO'
       AFTER service_credit_id`,
    );
  }

  const ctoCommuted = await query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'cto_credit' AND COLUMN_NAME = 'commuted'`,
    [dbName],
  );
  if (Number(ctoCommuted[0]?.c) === 0) {
    await query(
      `ALTER TABLE cto_credit
       ADD COLUMN commuted TINYINT(1) NOT NULL DEFAULT 0
       COMMENT '1 = locked after transfer to leave_commutation'
       AFTER voided_at`,
    );
  }

  ctoCommuteColumnsChecked = true;
  return true;
};

const hasActiveCtoCommutation = async (ctoCreditId) => {
  const rows = await query(
    `SELECT id FROM leave_commutation
     WHERE cto_credit_id = ? AND status != 3
     LIMIT 1`,
    [ctoCreditId],
  );
  return rows.length > 0;
};

const unmarkCtoCreditCommuted = async (ctoCreditId) => {
  if (!ctoCreditId) return;
  try {
    await query('UPDATE cto_credit SET commuted = 0 WHERE id = ?', [ctoCreditId]);
  } catch (_) { /* non-fatal */ }
};

const ensureCommutedColumn = async () => {
  if (commutedColumnChecked) return true;
  const dbName = process.env.DB_NAME;
  if (!dbName) return false;
  const rows = await query(
    `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'leave_assignment' AND COLUMN_NAME = 'commuted'`,
    [dbName],
  );
  if (Number(rows[0]?.c) > 0) {
    commutedColumnChecked = true;
    return true;
  }
  await query(
    `ALTER TABLE leave_assignment
     ADD COLUMN commuted TINYINT(1) NOT NULL DEFAULT 0
     COMMENT '1 = locked after transfer to leave_commutation'`,
  );
  commutedColumnChecked = true;
  return true;
};

const markAssignmentCommuted = async (assignmentId) => {
  try {
    await ensureCommutedColumn();
    await query('UPDATE leave_assignment SET commuted = 1 WHERE id = ?', [assignmentId]);
  } catch (err) {
    if (!/unknown column/i.test(err.message)) throw err;
    console.warn('[commute] leave_assignment.commuted column missing — run migrations/add_leave_assignment_commuted.sql');
  }
};

const unmarkAssignmentCommuted = async (assignmentId) => {
  try {
    await ensureCommutedColumn();
    await query('UPDATE leave_assignment SET commuted = 0 WHERE id = ?', [assignmentId]);
  } catch (err) {
    if (!/unknown column/i.test(err.message)) throw err;
  }
};

const parsePeriodMonth = (semester) => {
  const raw = String(semester ?? '').trim();
  if (!raw) return null;
  const n = parseInt(raw.replace(/\D/g, '') || '0', 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const hasActiveCommutation = async (assignmentId) => {
  const rows = await query(
    `SELECT id FROM leave_commutation
     WHERE leave_assignment_id = ? AND status != 3
     LIMIT 1`,
    [assignmentId],
  );
  return rows.length > 0;
};

// ─── GET /leave_commutation ───────────────────────────────────────────────────

router.get('/leave_commutation', authenticateToken, requireAdmin, (req, res) => {
  const sql = `
    SELECT lc.*,
           lt.leave_description,
           CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension) AS fullName,
           p.firstName, p.lastName,
           DATE_FORMAT(lc.commuted_at, '%Y-%m-%d %H:%i:%s') AS commuted_at_fmt,
           DATE_FORMAT(lc.approved_at, '%Y-%m-%d %H:%i:%s') AS approved_at_fmt
    FROM leave_commutation lc
    LEFT JOIN leave_table  lt ON lc.leave_code     = lt.leave_code
    LEFT JOIN person_table p  ON lc.employeeNumber = p.agencyEmployeeNum
    ORDER BY lc.commuted_at DESC
  `;
  db.query(sql, (err, results) => {
    if (err) {
      console.error('[GET /leave_commutation]', err.message);
      return res.status(500).json({ error: 'Failed to fetch commutation records: ' + err.message });
    }
    res.json(results);
  });
});

// ─── GET /leave_commutation/employee/:employeeNumber ─────────────────────────

router.get('/leave_commutation/employee/:employeeNumber', authenticateToken, requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const sql = `
    SELECT lc.*,
           lt.leave_description,
           DATE_FORMAT(lc.commuted_at, '%Y-%m-%d %H:%i:%s') AS commuted_at_fmt,
           DATE_FORMAT(lc.approved_at, '%Y-%m-%d %H:%i:%s') AS approved_at_fmt
    FROM leave_commutation lc
    LEFT JOIN leave_table lt ON lc.leave_code = lt.leave_code
    WHERE lc.employeeNumber = ?
    ORDER BY lc.commuted_at DESC
  `;
  db.query(sql, [req.params.employeeNumber], (err, results) => {
    if (err) return res.status(500).json({ error: 'Failed to fetch records' });
    res.json(results);
  });
});

// ─── GET /leave_commutation/carried-forward/:employeeNumber/:leave_code ───────

router.get('/leave_commutation/carried-forward/:employeeNumber/:leave_code', authenticateToken, requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const { employeeNumber, leave_code } = req.params;
  const sql = `
    SELECT COALESCE(SUM(commuted_hours), 0) AS total_commuted_hours,
           COALESCE(SUM(commuted_days),  0) AS total_commuted_days
    FROM leave_commutation
    WHERE employeeNumber = ?
      AND TRIM(leave_code) = TRIM(?)
      AND status IN (0, 1)
  `;
  db.query(sql, [employeeNumber, leave_code], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to compute carry-forward' });
    res.json({
      commuted_hours: parseDbHours(rows[0]?.total_commuted_hours),
      commuted_days:  parseDbHours(rows[0]?.total_commuted_days),
    });
  });
});

// ─── POST /leave_commutation/commute/:assignmentId ───────────────────────────

const commuteLeaveAssignment = async (req, res) => {
  const { assignmentId } = req.params;
  const { remarks } = req.body || {};
  const actorEmpNum = getActorEmployeeNumber(req);

  try {
    await ensureCommutedColumn();

    // 1. Load the assignment
    const rows = await query('SELECT * FROM leave_assignment WHERE id = ?', [assignmentId]);
    if (!rows.length) return res.status(404).json({ error: 'Leave assignment not found' });

    const asgn = rows[0];

    if (Number(asgn.commuted) === 1) {
      return res.status(400).json({
        error: 'This assignment is already commuted',
        detail: 'This period has already been transferred to Commutation.',
      });
    }

    if (await hasActiveCommutation(asgn.id)) {
      await markAssignmentCommuted(asgn.id);
      return res.status(400).json({
        error: 'This assignment is already commuted',
        detail: 'A commutation record already exists for this assignment.',
      });
    }

    // 2. Effective remaining. remaining_hours is already net of every active ledger line
    //    (refreshLeaveAssignmentCacheFromLedger), so the ledger must not be subtracted again.
    const remainingHours = Math.max(0, parseDbHours(asgn.remaining_hours));

    if (remainingHours <= 0) {
      return res.status(400).json({
        error:  'No remaining hours to commute',
        detail: 'This assignment already has zero effective remaining hours.',
      });
    }

    const commutedDays = remainingHours / 8;
    const periodMonth  = parsePeriodMonth(asgn.period_semester);

    // 3–5. Insert commutation + ledger + lock flag (transactional)
    const conn = await getConnection();
    let commutationId;
    try {
      await connQuery(conn, 'START TRANSACTION');

      const insertResult = await connQuery(
        conn,
        `INSERT INTO leave_commutation
           (leave_assignment_id, employeeNumber, leave_code, period_year, period_semester,
            commuted_hours, commuted_days, status, commuted_by, commuted_at, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, NOW(), ?)`,
        [
          asgn.id,
          asgn.employeeNumber,
          asgn.leave_code,
          asgn.period_year,
          asgn.period_semester || null,
          remainingHours,
          commutedDays,
          actorEmpNum,
          remarks     || null,
        ],
      );
      commutationId = insertResult.insertId;

      await connQuery(
        conn,
        `INSERT INTO leave_credit_usage
           (leave_assignment_id, employee_number, leave_code, period_year, period_month,
            hours_delta, source_type, source_id, remarks, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'commutation', ?, ?, ?, NOW())`,
        [
          asgn.id,
          String(asgn.employeeNumber || ''),
          String(asgn.leave_code || ''),
          asgn.period_year ?? null,
          periodMonth,
          -remainingHours,
          commutationId,
          remarks || `Commutation of ${remainingHours.toFixed(3)} hrs`,
          actorEmpNum,
        ],
      );

      await ensureCommutedColumn();
      const usedHrs = parseDbHours(asgn.used_hours);
      const allocHrs = parseDbHours(asgn.allocated_hours);
      const postDeduction = Math.max(0, allocHrs - usedHrs);
      await connQuery(
        conn,
        `UPDATE leave_assignment
         SET commuted = 1,
             remaining_hours = 0,
             carried_forward_hours = 0,
             total_hours = ?
         WHERE id = ?`,
        [postDeduction, asgn.id],
      );
      await connQuery(conn, 'COMMIT');
    } catch (txErr) {
      try { await connQuery(conn, 'ROLLBACK'); } catch (_) { /* ignore */ }
      throw txErr;
    } finally {
      conn.release();
    }

    // 6. Audit + transaction log
    try {
      const ltRows = await query(
        'SELECT leave_description FROM leave_table WHERE leave_code = ? LIMIT 1',
        [asgn.leave_code],
      );
      const leaveDesc       = ltRows[0]?.leave_description || asgn.leave_code;
      const commutedDaysStr = commutedDays.toFixed(2);

      logAudit(
        { employeeNumber: actorEmpNum },
        `Commute Leave - ${leaveDesc} (${commutedDaysStr} days)`,
        'leave_commutation',
        commutationId,
        asgn.employeeNumber,
        {
          operation: 'update',
          changes: [
            { field: 'remaining', label: `${asgn.leave_code} remaining (hrs)`, old: remainingHours.toFixed(3), new: '0.000' },
            { field: 'commuted', label: 'Commuted', old: null, new: `${commutedDaysStr} day(s)` },
          ],
        },
      );

      const [actorName, empName] = await Promise.all([
        getEmployeeFullName(actorEmpNum),
        getEmployeeFullName(String(asgn.employeeNumber)),
      ]);
      await insertTransactionLog(
        String(asgn.employeeNumber),
        `${formatUserDisplayName(actorEmpNum, actorName)} transferred ${leaveDesc} ` +
        `(${commutedDaysStr} days) to Leave Commutation for ` +
        `${formatUserDisplayName(String(asgn.employeeNumber), empName)}`,
      );
    } catch (logErr) {
      console.error('[commute] log error:', logErr.message);
    }

    emitChange('leaveCommutationChanged');
    emitChange('leaveAssignmentChanged');

    res.json({
      message:             'Leave commuted successfully',
      commutation_id:      commutationId,
      leave_assignment_id: asgn.id,
      employeeNumber:      asgn.employeeNumber,
      leave_code:          asgn.leave_code,
      period_year:         asgn.period_year,
      period_semester:     asgn.period_semester,
      commuted_hours:      remainingHours,
      commuted_days:       commutedDays,
      status:              0,
    });
  } catch (err) {
    console.error('[POST /commute] error:', err.message);
    res.status(500).json({ error: 'Commutation failed: ' + err.message });
  }
};
// One commutation of a period at a time: the "already commuted" check and the insert run under a lock.
router.post('/leave_commutation/commute/:assignmentId', authenticateToken, requireAdmin, (req, res) =>
  withNamedLock(`commute:leave:${req.params.assignmentId}`, () => commuteLeaveAssignment(req, res)).catch((e) => {
    if (!res.headersSent) res.status(e.status || 500).json({ error: e.message || 'Commutation failed' });
  }),
);

// ─── POST /leave_commutation/commute-sc/:serviceCreditId ─────────────────────
// Transfer remaining SC period balance to Leave Commutation (mirrors leave commute).

async function commuteServiceCreditPeriod(req, res) {
  const serviceCreditId = parseInt(req.params.serviceCreditId, 10);
  const { remarks } = req.body || {};
  const actorEmpNum = getActorEmployeeNumber(req);

  if (!Number.isFinite(serviceCreditId) || serviceCreditId <= 0) {
    return res.status(400).json({ error: 'Invalid service credit id' });
  }

  try {
    await ensureScCommuteColumns();

    const rows = await query('SELECT * FROM service_credit WHERE id = ?', [serviceCreditId]);
    if (!rows.length) return res.status(404).json({ error: 'Service credit period not found' });

    const periodRow = rows[0];
    if (periodRow.voided_at) {
      return res.status(400).json({ error: 'This period is voided and cannot be commuted' });
    }
    if (isScCommutedLocked(periodRow)) {
      return res.status(400).json({
        error: 'This period is already commuted',
        detail: 'This period has already been transferred to Commutation.',
      });
    }

    const emp = String(periodRow.employeeNumber || '').trim();
    const scType = periodRow.sc_type || 'non_commutative';

    const allRows = await queryAsync(
      db,
      `SELECT * FROM service_credit WHERE employeeNumber = ? AND sc_type = ?`,
      [emp, scType],
    );
    const currentCheck = assertScPeriodIsCurrentDisplay(periodRow, allRows);
    if (!currentCheck.ok) {
      return res.status(400).json({ error: currentCheck.error });
    }

    if (await hasActiveScCommutation(serviceCreditId)) {
      await query('UPDATE service_credit SET commuted = 1 WHERE id = ?', [serviceCreditId]);
      return res.status(400).json({
        error: 'This period is already commuted',
        detail: 'A commutation record already exists for this service credit period.',
      });
    }

    const earnings = await queryAsync(
      db,
      `SELECT * FROM sc_earnings
       WHERE employee_number = ? AND sc_type = ? AND voided_at IS NULL AND (voided IS NULL OR voided = 0)`,
      [emp, scType],
    );

    const bal = computeScBalances(periodRow, { earningsList: earnings });
    const remainingHours = scToNum(bal.remainingBalance);
    if (remainingHours <= 0) {
      return res.status(400).json({
        error: 'No remaining hours to commute',
        detail: 'This period already has zero effective remaining hours.',
      });
    }

    const commutedDays = remainingHours / 8;

    const conn = await getConnection();
    let commutationId;
    try {
      await connQuery(conn, 'START TRANSACTION');

      const insertResult = await connQuery(
        conn,
        `INSERT INTO leave_commutation
           (leave_assignment_id, service_credit_id, employeeNumber, leave_code, period_year, period_semester,
            commuted_hours, commuted_days, status, commuted_by, commuted_at, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NOW(), ?)`,
        [
          null,
          serviceCreditId,
          emp,
          'SC',
          periodRow.period_year ?? null,
          periodRow.period_month ?? null,
          remainingHours,
          commutedDays,
          actorEmpNum,
          remarks || `Transferred Service Credit (${commutedDays.toFixed(2)} days) to Leave Commutation.`,
        ],
      );
      commutationId = insertResult.insertId;

      await connQuery(
        conn,
        `UPDATE service_credit SET commuted = 1, remaining_hours = 0 WHERE id = ?`,
        [serviceCreditId],
      );

      await connQuery(
        conn,
        `INSERT INTO service_credit_usage
           (service_credit_id, employeeNumber, action, hours_applied, target_leave_code)
         VALUES (?, ?, 'commute', ?, NULL)`,
        [serviceCreditId, emp, remainingHours],
      );

      await connQuery(conn, 'COMMIT');
    } catch (txErr) {
      try { await connQuery(conn, 'ROLLBACK'); } catch (_) { /* ignore */ }
      throw txErr;
    } finally {
      conn.release();
    }

    try {
      await refreshScPeriodLedgerOnRow(db, { ...periodRow, commuted: 1 });
    } catch (e) {
      console.error('[commute-sc] ledger refresh:', e.message);
    }

    try {
      await syncScEmployeeCarriesAsync(db, emp, scType);
    } catch (e) {
      console.error('[commute-sc] carry resync after commute:', e.message);
    }

    try {
      const commutedDaysStr = commutedDays.toFixed(2);
      logAudit(
        { employeeNumber: actorEmpNum },
        `Commute Service Credit (${commutedDaysStr} days)`,
        'leave_commutation',
        commutationId,
        emp,
        {
          service_credit_id: serviceCreditId,
          commuted_hours: remainingHours,
          commuted_days: commutedDays,
          sc_type: scType,
          operation: 'update',
          changes: [
            { field: 'remaining', label: 'Service Credit remaining (hrs)', old: Number(remainingHours).toFixed(3), new: '0.000' },
            { field: 'commuted', label: 'Commuted', old: null, new: `${commutedDaysStr} day(s)` },
          ],
        },
      );

      const [actorName, empName] = await Promise.all([
        getEmployeeFullName(actorEmpNum),
        getEmployeeFullName(emp),
      ]);
      await insertTransactionLog(
        emp,
        `${formatUserDisplayName(actorEmpNum, actorName)} transferred Service Credit ` +
        `(${commutedDaysStr} days) to Leave Commutation for ` +
        `${formatUserDisplayName(emp, empName)}`,
      );
    } catch (logErr) {
      console.error('[commute-sc] log error:', logErr.message);
    }

    emitChange('leaveCommutationChanged');
    notifyEarningsChanged('updated', {
      module: 'sc',
      employeeNumber: emp,
      period_year: periodRow.period_year,
      period_month: periodRow.period_month,
      service_credit_id: serviceCreditId,
      source: 'commute',
    });

    res.json({
      message: 'Service Credit commuted successfully',
      commutation_id: commutationId,
      service_credit_id: serviceCreditId,
      employeeNumber: emp,
      leave_code: 'SC',
      period_year: periodRow.period_year,
      period_semester: periodRow.period_month,
      commuted_hours: remainingHours,
      commuted_days: commutedDays,
      status: 0,
    });
  } catch (err) {
    console.error('[POST /commute-sc] error:', err.message);
    res.status(500).json({ error: 'Commutation failed: ' + err.message });
  }
}

router.post('/leave_commutation/commute-sc/:serviceCreditId', authenticateToken, requireAdmin, (req, res) =>
  withNamedLock(`commute:sc:${req.params.serviceCreditId}`, () => commuteServiceCreditPeriod(req, res)).catch((e) => {
    if (!res.headersSent) res.status(e.status || 500).json({ error: e.message || 'Commutation failed' });
  }),
);

// ─── POST /leave_commutation/commute-cto/:ctoCreditId ────────────────────────
// Transfer remaining CTO period balance to Leave Commutation (mirrors commute-sc).

async function commuteCtoPeriod(req, res) {
  const ctoCreditId = parseInt(req.params.ctoCreditId, 10);
  const { remarks } = req.body || {};
  const actorEmpNum = getActorEmployeeNumber(req);

  if (!Number.isFinite(ctoCreditId) || ctoCreditId <= 0) {
    return res.status(400).json({ error: 'Invalid CTO credit id' });
  }

  try {
    await ensureCtoCommuteColumns();

    const rows = await query('SELECT * FROM cto_credit WHERE id = ?', [ctoCreditId]);
    if (!rows.length) return res.status(404).json({ error: 'CTO credit period not found' });

    const periodRow = rows[0];
    if (periodRow.voided_at) {
      return res.status(400).json({ error: 'This period is voided and cannot be commuted' });
    }
    if (isCtoCommutedLocked(periodRow)) {
      return res.status(400).json({
        error: 'This period is already commuted',
        detail: 'This period has already been transferred to Commutation.',
      });
    }

    const emp = String(periodRow.employeeNumber || '').trim();

    const allRows = await ctoQueryAsync(
      db,
      `SELECT * FROM cto_credit WHERE employeeNumber = ?`,
      [emp],
    );
    const currentCheck = assertCtoPeriodIsCurrentDisplay(periodRow, allRows);
    if (!currentCheck.ok) {
      return res.status(400).json({ error: currentCheck.error });
    }

    if (await hasActiveCtoCommutation(ctoCreditId)) {
      await query('UPDATE cto_credit SET commuted = 1 WHERE id = ?', [ctoCreditId]);
      return res.status(400).json({
        error: 'This period is already commuted',
        detail: 'A commutation record already exists for this CTO period.',
      });
    }

    const earnings = await ctoQueryAsync(
      db,
      `SELECT * FROM cto_earnings
       WHERE employee_number = ? AND voided_at IS NULL AND (voided IS NULL OR voided = 0)`,
      [emp],
    );

    const bal = computeCtoBalances(periodRow, { earningsList: earnings });
    const remainingHours = ctoToNum(bal.remainingBalance);
    if (remainingHours <= 0) {
      return res.status(400).json({
        error: 'No remaining hours to commute',
        detail: 'This period already has zero effective remaining hours.',
      });
    }

    const commutedDays = remainingHours / 8;

    const conn = await getConnection();
    let commutationId;
    try {
      await connQuery(conn, 'START TRANSACTION');

      const insertResult = await connQuery(
        conn,
        `INSERT INTO leave_commutation
           (leave_assignment_id, service_credit_id, cto_credit_id, employeeNumber, leave_code, period_year, period_semester,
            commuted_hours, commuted_days, status, commuted_by, commuted_at, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NOW(), ?)`,
        [
          null,
          null,
          ctoCreditId,
          emp,
          'CTO',
          periodRow.period_year ?? null,
          periodRow.period_month ?? null,
          remainingHours,
          commutedDays,
          actorEmpNum,
          remarks || `Transferred CTO (${commutedDays.toFixed(2)} days) to Leave Commutation.`,
        ],
      );
      commutationId = insertResult.insertId;

      await connQuery(
        conn,
        `UPDATE cto_credit SET commuted = 1, remaining_hours = 0 WHERE id = ?`,
        [ctoCreditId],
      );

      await connQuery(
        conn,
        `INSERT INTO cto_usage
           (cto_credit_id, employeeNumber, action, hours_applied, date_used, remarks)
         VALUES (?, ?, 'commute', ?, NULL, ?)`,
        [
          ctoCreditId,
          emp,
          remainingHours,
          `Commuted ${remainingHours.toFixed(3)} hrs to Leave Commutation`,
        ],
      );

      await connQuery(conn, 'COMMIT');
    } catch (txErr) {
      try { await connQuery(conn, 'ROLLBACK'); } catch (_) { /* ignore */ }
      throw txErr;
    } finally {
      conn.release();
    }

    try {
      await refreshCtoPeriodLedgerOnRow(db, { ...periodRow, commuted: 1 });
    } catch (e) {
      console.error('[commute-cto] ledger refresh:', e.message);
    }

    try {
      await syncCtoEmployeeCarriesAsync(db, emp);
    } catch (e) {
      console.error('[commute-cto] carry resync after commute:', e.message);
    }

    try {
      const commutedDaysStr = commutedDays.toFixed(2);
      logAudit(
        { employeeNumber: actorEmpNum },
        `Commute CTO (${commutedDaysStr} days)`,
        'leave_commutation',
        commutationId,
        emp,
        {
          cto_credit_id: ctoCreditId,
          commuted_hours: remainingHours,
          commuted_days: commutedDays,
          operation: 'update',
          changes: [
            { field: 'remaining', label: 'CTO remaining (hrs)', old: Number(remainingHours).toFixed(3), new: '0.000' },
            { field: 'commuted', label: 'Commuted', old: null, new: `${commutedDaysStr} day(s)` },
          ],
        },
      );

      const [actorName, empName] = await Promise.all([
        getEmployeeFullName(actorEmpNum),
        getEmployeeFullName(emp),
      ]);
      await insertTransactionLog(
        emp,
        `${formatUserDisplayName(actorEmpNum, actorName)} transferred CTO ` +
        `(${commutedDaysStr} days) to Leave Commutation for ` +
        `${formatUserDisplayName(emp, empName)}`,
      );
    } catch (logErr) {
      console.error('[commute-cto] log error:', logErr.message);
    }

    emitChange('leaveCommutationChanged');
    notifyEarningsChanged('updated', {
      module: 'cto',
      employeeNumber: emp,
      period_year: periodRow.period_year,
      period_month: periodRow.period_month,
      cto_credit_id: ctoCreditId,
      source: 'commute',
    });

    res.json({
      message: 'CTO commuted successfully',
      commutation_id: commutationId,
      cto_credit_id: ctoCreditId,
      employeeNumber: emp,
      leave_code: 'CTO',
      period_year: periodRow.period_year,
      period_semester: periodRow.period_month,
      commuted_hours: remainingHours,
      commuted_days: commutedDays,
      status: 0,
    });
  } catch (err) {
    console.error('[POST /commute-cto] error:', err.message);
    res.status(500).json({ error: 'Commutation failed: ' + err.message });
  }
}

router.post('/leave_commutation/commute-cto/:ctoCreditId', authenticateToken, requireAdmin, (req, res) =>
  withNamedLock(`commute:cto:${req.params.ctoCreditId}`, () => commuteCtoPeriod(req, res)).catch((e) => {
    if (!res.headersSent) res.status(e.status || 500).json({ error: e.message || 'Commutation failed' });
  }),
);

// ─── PUT /leave_commutation/:id ───────────────────────────────────────────────
// Edits approval details (approved_by is the signatory named on the form). Status may move
// between Pending/Approved/Released only; cancelling goes through DELETE so the source
// balance is restored in the same step.

router.put('/leave_commutation/:id', authenticateToken, requireAdmin, (req, res) => {
  const { id } = req.params;
  const { status, approved_by, remarks } = req.body || {};
  const actorEmpNum = getActorEmployeeNumber(req);

  if (status !== undefined && ![0, 1, 2].includes(Number(status))) {
    return res.status(400).json({
      error: 'Status must be 0 (Pending), 1 (Approved) or 2 (Released). Use cancel to void a commutation.',
    });
  }

  db.query('SELECT * FROM leave_commutation WHERE id = ?', [id], (err, rows) => {
    if (err)          return res.status(500).json({ error: err.message });
    if (!rows.length) return res.status(404).json({ error: 'Record not found' });

    const current    = rows[0];
    if (Number(current.status) === 3) {
      return res.status(409).json({ error: 'This commutation was cancelled and can no longer be edited.' });
    }
    const newStatus  = status !== undefined ? Number(status) : current.status;
    const approvedAt =
      newStatus === 1 && current.status !== 1 ? new Date() : current.approved_at;

    db.query(
      `UPDATE leave_commutation
          SET status = ?, approved_by = ?, approved_at = ?, remarks = ?
        WHERE id = ?`,
      [
        newStatus,
        approved_by !== undefined ? approved_by : current.approved_by,
        approvedAt,
        remarks     !== undefined ? remarks     : current.remarks,
        id,
      ],
      (updateErr) => {
        if (updateErr) return res.status(500).json({ error: updateErr.message });
        logAudit(
          { employeeNumber: actorEmpNum },
          `Update Leave Commutation #${id}`,
          'leave_commutation',
          id,
          current.employeeNumber,
          auditDiff(
            'update',
            { status: commutationStatusLabel(current.status), approved_by: current.approved_by, remarks: current.remarks },
            { status: commutationStatusLabel(newStatus), approved_by: approved_by !== undefined ? approved_by : current.approved_by,
              remarks: remarks !== undefined ? remarks : current.remarks },
            {
              extra: {
                before: { status: current.status, approved_by: current.approved_by, remarks: current.remarks },
                after: { status: newStatus, approved_by: approved_by !== undefined ? approved_by : current.approved_by,
                         remarks: remarks !== undefined ? remarks : current.remarks },
              },
            },
          ),
        );
        emitChange('leaveCommutationChanged');
        res.json({ id, status: newStatus, approved_by, approved_at: approvedAt, remarks });
      },
    );
  });
});

// ─── DELETE /leave_commutation/:id ────────────────────────────────────────────
// Cancels the commutation (status 3): voids its usage row and unlocks the source period so
// the balance is restored. The record is kept for the audit trail. Released commutations
// (already paid) cannot be cancelled.

router.delete('/leave_commutation/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const actorEmpNum = getActorEmployeeNumber(req);

    const lcRows = await query(
      'SELECT id, employeeNumber, status, leave_assignment_id, service_credit_id, cto_credit_id FROM leave_commutation WHERE id = ?',
      [id],
    );
    if (!lcRows.length) return res.status(404).json({ error: 'Record not found' });
    const row = lcRows[0];
    if (Number(row.status) === 3) {
      return res.status(409).json({ error: 'This commutation is already cancelled.' });
    }
    if (Number(row.status) === 2) {
      return res.status(409).json({
        error: 'This commutation was already released (paid) and cannot be cancelled. Record a correction instead.',
      });
    }

    await query(
      `UPDATE leave_credit_usage SET voided_at = NOW()
        WHERE source_type = 'commutation' AND source_id = ? AND voided_at IS NULL`,
      [id],
    );
    if (row.leave_assignment_id) {
      await unmarkAssignmentCommuted(row.leave_assignment_id);
      // Commuting set remaining_hours to 0 directly; rebuild it from the ledger (the commutation
      // line is voided above) so the credits really come back.
      const conn = await getPromiseConnection();
      try {
        await conn.beginTransaction();
        await refreshLeaveAssignmentCacheFromLedger(conn, row.leave_assignment_id);
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if (row.service_credit_id) {
      await unmarkServiceCreditCommuted(row.service_credit_id);
    }
    if (row.cto_credit_id) {
      await unmarkCtoCreditCommuted(row.cto_credit_id);
    }

    await query(
      `UPDATE leave_commutation SET status = 3, remarks = CONCAT(COALESCE(remarks, ''), ?) WHERE id = ?`,
      [` [Cancelled by ${actorEmpNum} on ${new Date().toISOString().slice(0, 10)}]`, id],
    );
    logAudit(
      { employeeNumber: actorEmpNum },
      `Cancel Leave Commutation #${id}`,
      'leave_commutation',
      id,
      row.employeeNumber,
      auditDiff('update', { status: commutationStatusLabel(row.status) }, { status: commutationStatusLabel(3) }),
    );
    try {
      const [actorName, empName] = await Promise.all([
        getEmployeeFullName(actorEmpNum),
        getEmployeeFullName(row.employeeNumber),
      ]);
      await insertTransactionLog(
        row.employeeNumber,
        `${formatUserDisplayName(actorEmpNum, actorName)} cancelled leave commutation #${id} for ${formatUserDisplayName(row.employeeNumber, empName)}; the commuted credits were returned to the balance.`,
      );
    } catch (_l) { /* non-fatal */ }

    emitChange('leaveCommutationChanged');
    emitChange('leaveAssignmentChanged');
    res.json({ message: 'Commutation cancelled and balance restored' });
  } catch (err) {
    console.error('[DELETE /leave_commutation]', err.message);
    res.status(500).json({ error: 'Failed to cancel commutation: ' + err.message });
  }
});

module.exports = router;
module.exports.commuteServiceCreditPeriod = commuteServiceCreditPeriod;
module.exports.commuteCtoPeriod = commuteCtoPeriod;