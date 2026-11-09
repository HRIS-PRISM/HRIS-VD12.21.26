const db = require('../db');

/**
 * Where one employee + pay period stands in the payroll flow:
 * Payroll Processing (Pending) → Payroll Processed → Payroll Released.
 *
 * Dates are compared on their first 10 characters so a DATE column and a
 * "YYYY-MM-DD" string (or a stored timestamp string) match.
 */
const STAGE_SQL = `
  SELECT
    (SELECT COUNT(*) FROM payroll_processing
      WHERE employeeNumber = ? AND LEFT(CAST(startDate AS CHAR), 10) = ? AND LEFT(CAST(endDate AS CHAR), 10) = ?
        AND status = 1) AS processingProcessed,
    (SELECT COUNT(*) FROM payroll_processed
      WHERE employeeNumber = ? AND LEFT(CAST(startDate AS CHAR), 10) = ? AND LEFT(CAST(endDate AS CHAR), 10) = ?) AS processedCount,
    (SELECT COUNT(*) FROM payroll_released
      WHERE employeeNumber = ? AND LEFT(CAST(startDate AS CHAR), 10) = ? AND LEFT(CAST(endDate AS CHAR), 10) = ?) AS releasedCount
`;

const ymd = (v) => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v ?? '').slice(0, 10);
};

/**
 * { processed, released } for one employee + period.
 * `processed` is true when the period is in Payroll Processed or its
 * Payroll Processing row is marked Processed.
 * `conn` may be a pool or a promise connection inside a transaction.
 */
async function getPayrollStage(employeeNumber, startDate, endDate, conn = db.promise()) {
  const emp = String(employeeNumber ?? '').trim();
  const sd = ymd(startDate);
  const ed = ymd(endDate);
  const [rows] = await conn.query(STAGE_SQL, [emp, sd, ed, emp, sd, ed, emp, sd, ed]);
  const r = rows?.[0] || {};
  const released = Number(r.releasedCount) > 0;
  const processed = released || Number(r.processedCount) > 0 || Number(r.processingProcessed) > 0;
  return { processed, released };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

/** "2026-02-01" → "February 2026" */
const periodText = (startDate) => {
  const m = ymd(startDate).match(/^(\d{4})-(\d{2})/);
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : 'this period';
};

/** Refusal text for a change to a payroll that is no longer Pending. */
function stageLockMessage(stage, verb, startDate) {
  const period = periodText(startDate);
  if (stage.released) {
    return `Cannot ${verb}: the ${period} payroll is already released. Released payroll cannot be changed.`;
  }
  return `Cannot ${verb}: the ${period} payroll is already processed. Remove it from Payroll Processed first.`;
}

module.exports = { getPayrollStage, stageLockMessage, payrollStageYmd: ymd, payrollPeriodText: periodText };
