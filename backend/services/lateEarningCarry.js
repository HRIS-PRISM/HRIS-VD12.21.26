/**
 * Late leave earnings (e.g. February's earning approved after March is already open).
 *
 * The earning stays on its own month (duplicate checks and that month's record stay right),
 * but each later period was opened from that month's OLD remaining balance, so it never
 * received the credit. This carries the amount forward: every later period of the same
 * leave code gets allocated_hours / carried_forward_hours += hours, and the ids touched are
 * stored on the earning (leave_earnings.late_carry) so a void undoes exactly those.
 *
 * Deductions already go to the current period, so this only applies to positive earnings.
 */
const { refreshLeaveAssignmentCacheFromLedger, parseDbHours } = require("./leaveCreditUsageService");
const { isAfterPeriod, sortPeriodsAsc, latestPeriodsByKey, isPeriodVoided } = require("../utils/leaveAssignmentBalanceUtils");

const parseCarry = (raw) => {
  if (!raw) return null;
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return v && Array.isArray(v.assignment_ids) ? v : null;
  } catch (_e) {
    return null;
  }
};

/**
 * Later periods that opened from the earning's month. A commuted period ends the chain
 * (it forwards nothing), and voided periods are skipped.
 */
const findCarryTargets = async (conn, rec) => {
  const [rows] = await conn.execute(
    `SELECT * FROM leave_assignment
      WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)
      FOR UPDATE`,
    [String(rec.employee_number), String(rec.leave_code)],
  );
  const later = sortPeriodsAsc(latestPeriodsByKey(rows || [])).filter(
    (r) => !isPeriodVoided(r) && isAfterPeriod(r, rec.period_year, rec.period_month),
  );
  const targets = [];
  for (const r of later) {
    if (Number(r.commuted) === 1) break;
    targets.push(r);
  }
  return targets;
};

/** Carry an approved positive earning into the later periods. Returns the ids touched. */
const applyLateEarningCarry = async (conn, rec) => {
  const hours = parseDbHours(rec.earned_hours);
  if (!(hours > 0)) return [];
  const existing = parseCarry(rec.late_carry);
  if (existing && !existing.reversed_at) return existing.assignment_ids; // already carried
  const targets = await findCarryTargets(conn, rec);
  if (!targets.length) return [];
  for (const t of targets) {
    await conn.execute(
      `UPDATE leave_assignment
          SET allocated_hours = allocated_hours + ?, carried_forward_hours = COALESCE(carried_forward_hours, 0) + ?
        WHERE id = ?`,
      [hours, hours, t.id],
    );
    await refreshLeaveAssignmentCacheFromLedger(conn, t.id);
  }
  const ids = targets.map((t) => Number(t.id));
  await conn.execute("UPDATE leave_earnings SET late_carry = ? WHERE id = ?", [
    JSON.stringify({ assignment_ids: ids, hours, carried_at: new Date().toISOString() }),
    rec.id,
  ]);
  return ids;
};

/**
 * Undo a carry when its earning is voided. `skipIds` are periods being voided in the same
 * operation (their balance no longer matters).
 */
const reverseLateEarningCarry = async (conn, rec, { skipIds = [] } = {}) => {
  const carry = parseCarry(rec.late_carry);
  if (!carry || carry.reversed_at) return [];
  const skip = new Set(skipIds.map(Number));
  const hours = parseDbHours(carry.hours);
  const touched = [];
  for (const id of carry.assignment_ids) {
    if (skip.has(Number(id))) continue;
    await conn.execute(
      `UPDATE leave_assignment
          SET allocated_hours = GREATEST(0, allocated_hours - ?),
              carried_forward_hours = GREATEST(0, COALESCE(carried_forward_hours, 0) - ?)
        WHERE id = ?`,
      [hours, hours, id],
    );
    await refreshLeaveAssignmentCacheFromLedger(conn, id);
    touched.push(Number(id));
  }
  // Keep the carry (marked reversed) so the later period's record still shows it for audit.
  await conn.execute("UPDATE leave_earnings SET late_carry = ? WHERE id = ?", [
    JSON.stringify({ ...carry, reversed_at: new Date().toISOString() }),
    rec.id,
  ]);
  return touched;
};

module.exports = { applyLateEarningCarry, reverseLateEarningCarry, parseCarry };
