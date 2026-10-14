const db = require('../db');

/**
 * A remittance is locked while the employee has a Processed payroll whose
 * period has not ended yet. Once that endDate passes, the remittance can be
 * edited again for the next payroll period.
 */
const LOCK_SQL = `
  SELECT startDate, endDate
  FROM payroll_processing
  WHERE employeeNumber = ?
    AND status = 1
    AND DATE(endDate) >= CURDATE()
  ORDER BY endDate DESC
  LIMIT 1
`;

/** Columns for a remittance list query aliased `r`: lockedFrom / lockedUntil (null when unlocked). */
const LOCK_COLUMNS_SQL = `
  (SELECT lk.startDate FROM payroll_processing lk
    WHERE lk.employeeNumber = r.employeeNumber AND lk.status = 1
      AND DATE(lk.endDate) >= CURDATE()
    ORDER BY lk.endDate DESC LIMIT 1) AS lockedFrom,
  (SELECT lk.endDate FROM payroll_processing lk
    WHERE lk.employeeNumber = r.employeeNumber AND lk.status = 1
      AND DATE(lk.endDate) >= CURDATE()
    ORDER BY lk.endDate DESC LIMIT 1) AS lockedUntil
`;

/**
 * Columns for a remittance list query aliased `r`: the latest Processed payroll
 * period (any date). Edits never change that payroll, so the page says so.
 */
const LAST_PROCESSED_COLUMNS_SQL = `
  (SELECT lp.startDate FROM payroll_processing lp
    WHERE lp.employeeNumber = r.employeeNumber AND lp.status = 1
    ORDER BY lp.endDate DESC LIMIT 1) AS lastProcessedFrom,
  (SELECT lp.endDate FROM payroll_processing lp
    WHERE lp.employeeNumber = r.employeeNumber AND lp.status = 1
    ORDER BY lp.endDate DESC LIMIT 1) AS lastProcessedUntil
`;

/**
 * What a remittance edit reaches: the Unprocessed payroll periods that will pick
 * it up, and the latest Processed period that keeps its original amounts.
 */
const getPayrollImpact = (employeeNumber, conn = db) =>
  new Promise((resolve, reject) => {
    if (!employeeNumber) return resolve(null);
    conn.query(
      `SELECT startDate, endDate, status
         FROM payroll_processing
        WHERE employeeNumber = ?
        ORDER BY endDate DESC`,
      [employeeNumber],
      (err, rows) => {
        if (err) return reject(err);
        const processed = rows.filter((p) => Number(p.status) === 1);
        const unprocessed = rows
          .filter((p) => Number(p.status) !== 1)
          .map(({ startDate, endDate }) => ({ startDate, endDate }));
        resolve({
          unprocessedPeriods: unprocessed,
          lastProcessed: processed[0]
            ? { startDate: processed[0].startDate, endDate: processed[0].endDate }
            : null,
        });
      },
    );
  });

/** Resolves { startDate, endDate } of the locking payroll period, or null. */
const getRemittanceLock = (employeeNumber, conn = db) =>
  new Promise((resolve, reject) => {
    if (!employeeNumber) return resolve(null);
    conn.query(LOCK_SQL, [employeeNumber], (err, rows) =>
      err ? reject(err) : resolve(rows?.[0] || null),
    );
  });

const lockMessage = (lock) =>
  `This remittance is locked because the payroll for ${lock.startDate} to ${lock.endDate} is already processed. ` +
  `It can be edited again after ${lock.endDate}.`;

module.exports = {
  LOCK_COLUMNS_SQL,
  LAST_PROCESSED_COLUMNS_SQL,
  getRemittanceLock,
  getPayrollImpact,
  lockMessage,
};
