const leaveWorkflow=require('../services/leaveWorkflow');
leaveWorkflow.ensure().catch(e=>console.error('Leave workflow setup:',e.code||e.message));
const express = require("express");
const router = express.Router();
const db = require("../db");
const jwt = require("jsonwebtoken");
const {
  logAudit,
  authenticateToken,
  requireAdmin,
  requireSelfOrAdmin,
  isAdminRole,
  employeeNumbersMatch,
} = require("../middleware/auth");
const { notifyAttendanceChanged } = require("../socket/socketService");
const { auditDiff, diffRows, fetchAuditRow } = require("../utils/auditChanges");
const {
  SALARY_VALUE: DEDUCTION_SALARY,
  buildHalfDayPolicySuggestionCore,
} = require("../services/deductionPolicyService");
const {
  getPromiseConnection,
  insertCreditUsageLine,
  refreshLeaveAssignmentCacheFromLedger,
  fetchLedgerSumForAssignment,
} = require("../services/leaveCreditUsageService");
const attendanceWriter = require("../services/attendanceResultWriter");
const { reverseLateEarningCarry } = require("../services/lateEarningCarry");
const { getCtoCreditRunningTotals } = require("../services/ctoCreditRunningTotals");
const { appendCtoDeductionSnapshotRowAsync } = require("../services/ctoLedgerSnapshots");
const { withNamedLock } = require("../utils/namedLock");
const leaveBorrow = require("../services/leaveBorrowService");
const {
  getServiceCreditRunningTotals,
  getScRemainingHoursTotal,
} = require("../services/serviceCreditRunningTotals");
const {
  toNum,
  getActivePeriods,
  sortPeriodsDesc,
  getLeaveTypeStatsActive,
  getPriorPeriodCarryForwardHoursForEmployee,
  recomputeAssignmentLedgerFields,
  buildNewPeriodAssignmentFields,
  repairPeriodCarryForwardIfEmpty,
  isCommutedLocked,
  isPeriodVoided,
  assertPeriodIsCurrentDisplay,
  resolveCurrentDisplayPeriod,
  latestPeriodsByKey,
  loadLeavePeriodHistoryAsync,
} = require("../utils/leaveAssignmentBalanceUtils");
const { isApprovedHalfDayInReviewJson } = require("../utils/halfDayReviewUtils");
const { resolveDeductionDayHours, resolveHoursPerDay, resolveLeaveDayHours, describeDayBasis, usesScheduleHours, FIXED_DAY_HOURS, loadBalanceTypeMap, invalidateBalanceTypeCache, normBalanceType, balanceTypeFor } = require("../services/hoursPerDayService");
const { leaveCreditName } = require("../utils/leaveCreditNames");
const leaveRules = require("../services/leaveRequestRules");
const salaryShortfallVoid = require("../services/salaryShortfallVoidService");

let io;
router.setSocketIO = (socketIO) => {
  io = socketIO;
};

const emitLeaveChange = (eventName) => {
  if (io) {
    io.emit(eventName);
    console.log(`[Socket.IO] Emitted ${eventName}`);
  }
};

router.use(authenticateToken);

// Convert DB hour values to numeric hours.
// Supports numeric values (number or numeric string) and HH:MM[:SS] strings like "33:29:49".
const parseDbHours = (val) => {
  if (val === null || val === undefined) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;

  const s = String(val).trim();
  if (!s) return 0;

  // Handle HH:MM or HH:MM:SS
  if (s.includes(":")) {
    const [hh, mm, ss] = s.split(":");
    const h = Number(hh) || 0;
    const m = Number(mm) || 0;
    const sec = Number(ss) || 0;
    return h + m / 60 + sec / 3600;
  }

  // Handle "1,234.50"
  const n = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const normalizeAssignmentRow = (r) => ({
  ...r,
  total_hours: parseDbHours(r.total_hours),
  remaining_hours: parseDbHours(r.remaining_hours),
  used_hours: parseDbHours(r.used_hours),
  carried_forward_hours: parseDbHours(r.carried_forward_hours),
  allocated_hours: parseDbHours(r.allocated_hours),
  commuted_hours: parseDbHours(r.commuted_hours),
  commuted_days: parseDbHours(r.commuted_days),
});

const semRank = (s) => {
  const v = String(s || "").toLowerCase().trim();
  if (!v) return 0;
  if (v.includes("2nd") || v === "2") return 3;
  if (v.includes("1st") || v === "1") return 2;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : 1;
};

/**
 * HR modal context: employee employment type (label only). Hours/day comes from
 * resolveHoursPerDay (hoursPerDayService), never from leave_table.leave_hours, which is an
 * entitlement. Actual deduction is always what HR saves on leave_request
 * (deduction_applied_hours / hr_approval_rate).
 */
const fetchEmploymentTypeName = (employeeNumber) =>
  new Promise((resolve) => {
    db.query(
      `SELECT etc.typeName AS employment_type_name
       FROM users u
       LEFT JOIN employment_category ec
         ON CAST(ec.employeeNumber AS CHAR) = CAST(u.employeeNumber AS CHAR)
       LEFT JOIN employment_type_config etc
         ON etc.id = COALESCE(ec.employmentCategory, u.employmentCategory)
       WHERE CAST(u.employeeNumber AS CHAR) = CAST(? AS CHAR)
       LIMIT 1`,
      [employeeNumber],
      (err, rows) => resolve((!err && rows?.[0]?.employment_type_name) || null),
    );
  });

const getScRemainingHours = (employeeNumber, scType = "non_commutative") =>
  new Promise((resolve, reject) => {
    const emp = String(employeeNumber || "").trim();
    const st = String(scType || "non_commutative").trim() || "non_commutative";
    if (!emp) return resolve(0);
    getServiceCreditRunningTotals(emp, st, (err, cur) => {
      if (err) return reject(err);
      const n = Number(cur?.remaining);
      resolve(Number.isFinite(n) ? n : 0);
    });
  });

const getScRemainingHoursAllTypes = (employeeNumber) =>
  new Promise((resolve, reject) => {
    const emp = String(employeeNumber || "").trim();
    if (!emp) return resolve(0);
    getScRemainingHoursTotal(emp, (err, total) => {
      if (err) return reject(err);
      const n = Number(total);
      resolve(Number.isFinite(n) ? n : 0);
    });
  });

/**
 * Apply SC balance delta via service_credit ledger (NOT leave_assignment).
 * deltaHours > 0: deduct remaining; deltaHours < 0: restore remaining.
 */
const applyHoursDeltaAcrossServiceCreditUnlocked = async ({
  req,
  employeeNumber,
  deltaHours,
  leaveDateOnly,
  requestId = null,
  reason,
  scType = "non_commutative",
  actorEmployeeNumber = null,
}) => {
  const emp = String(employeeNumber || "").trim();
  const st = String(scType || "non_commutative").trim() || "non_commutative";
  const abs = Math.abs(Number(deltaHours) || 0);
  if (!emp || !abs) return;

  const y = parseInt(String(leaveDateOnly || "").slice(0, 4), 10);
  const m = parseInt(String(leaveDateOnly || "").slice(5, 7), 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    throw new Error("Invalid leave_date for SC ledger period");
  }

  const cur = await new Promise((resolve, reject) => {
    getServiceCreditRunningTotals(emp, st, (err, totals) =>
      err ? reject(err) : resolve(totals || { earned: 0, used: 0, remaining: 0 }),
    );
  });

  const remainingBefore = Number(cur.remaining) || 0;
  const earnedSnap = Number(cur.earned) || 0;
  const usedBefore = Number(cur.used) || 0;

  let apply = abs;
  if (deltaHours > 0) {
    if (remainingBefore + 1e-6 < abs) {
      throw new Error(
        `Insufficient Service Credit (SC) balance. Need ${abs} hours but only ${remainingBefore} available.`,
      );
    }
  } else {
    // restore: don't restore more than what has been used
    apply = Math.min(abs, Math.max(0, usedBefore));
    if (apply <= 0) return;
  }

  const remainingAfter = deltaHours > 0 ? remainingBefore - apply : remainingBefore + apply;
  const usedAfter = deltaHours > 0 ? usedBefore + apply : Math.max(0, usedBefore - apply);
  const action = deltaHours > 0 ? "offset" : "restore";
  const remarks = [
    requestId != null ? `leave_request:${requestId}` : null,
    "SC",
    action === "offset" ? "deduct" : "restore",
    leaveDateOnly ? String(leaveDateOnly) : null,
    reason || null,
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 500);

  const newScId = await new Promise((resolve, reject) => {
    db.query(
      `INSERT INTO service_credit
        (employeeNumber, sc_type, ot_hours_regular, ot_hours_holiday, ot_hours_night_diff, total_ot_hours,
         earned_hours, remaining_hours, used_hours, period_year, period_month, remarks, emp_category_snapshot)
       VALUES (?, ?, 0, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?)`,
      [
        emp,
        st,
        earnedSnap,
        remainingAfter,
        usedAfter,
        y,
        m,
        remarks,
        null,
      ],
      (err, res) => {
        if (err) return reject(err);
        resolve(res.insertId);
      },
    );
  });

  // Minimal column set (matches serviceCredit.js inserts; other columns may exist but are optional).
  db.query(
    `INSERT INTO service_credit_usage
     (service_credit_id, employeeNumber, action, hours_applied, target_leave_code)
     VALUES (?,?,?,?,?)`,
    [newScId, emp, action, apply, null],
    (e) => {
      if (e) console.error("[leave] SC usage insert:", e.message);
    },
  );
};

/** Serialised per employee so concurrent SC approvals cannot read the same balance. */
const applyHoursDeltaAcrossServiceCredit = (args) =>
  withNamedLock(`sc:${String(args?.employeeNumber || "").trim()}`, () => applyHoursDeltaAcrossServiceCreditUnlocked(args));

/** Normalize leave_date / DB date to YYYY-MM-DD */
const toMysqlDateOnly = (leaveDateRaw) => {
  if (leaveDateRaw == null) return null;
  if (leaveDateRaw instanceof Date && !isNaN(leaveDateRaw.getTime())) {
    const y = leaveDateRaw.getFullYear();
    const m = String(leaveDateRaw.getMonth() + 1).padStart(2, "0");
    const d = String(leaveDateRaw.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const s = String(leaveDateRaw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s);
  if (!Number.isNaN(t)) {
    const dt = new Date(t);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return null;
};

const punchFieldEmpty = (v) =>
  v == null ||
  String(v).trim() === "" ||
  String(v).trim().toUpperCase() === "N/A";

/**
 * When HR approves leave, ensure attendancerecord exists for that date with official
 * schedule times so DTR / modules show a full day (tardiness already zeroed in UI when ON LEAVE).
 * Only inserts or fills rows that have no punch data yet (does not overwrite real device punches).
 */
const syncApprovedLeaveToAttendanceRecord = (employeeNumber, leaveDateRaw) =>
  new Promise((resolve, reject) => {
    const leaveDate = toMysqlDateOnly(leaveDateRaw);
    const emp = String(employeeNumber || "").trim();
    if (!leaveDate || !emp) return resolve({ skipped: true, reason: "bad-args" });

    const otSql = `
      SELECT officialTimeIN, officialTimeOUT, officialBreaktimeIN, officialBreaktimeOUT
      FROM officialtime
      WHERE employeeID = ?
        AND day = DAYNAME(?)
        AND ? BETWEEN startDate AND endDate
      ORDER BY startDate DESC
      LIMIT 1
    `;
    db.query(otSql, [emp, leaveDate, leaveDate], (e1, otRows) => {
      if (e1) return reject(e1);
      const ot = otRows?.[0];
      if (
        !ot ||
        punchFieldEmpty(ot.officialTimeIN) ||
        punchFieldEmpty(ot.officialTimeOUT)
      ) {
        return resolve({ skipped: true, reason: "no-official-time" });
      }

      const timeIN = ot.officialTimeIN;
      const timeOUT = ot.officialTimeOUT;
      const breaktimeIN = ot.officialBreaktimeIN || null;
      const breaktimeOUT = ot.officialBreaktimeOUT || null;

      const exSql = `SELECT id, timeIN, breaktimeIN, breaktimeOUT, timeOUT FROM attendancerecord WHERE personID = ? AND date = ? LIMIT 1`;
      db.query(exSql, [emp, leaveDate], (e2, exRows) => {
        if (e2) return reject(e2);
        const ex = exRows?.[0];

        const notifyUpdated = (recordId) => {
          notifyAttendanceChanged("updated", {
            scope: "leave-hr-approved",
            personIDs: [emp],
            recordIds: recordId ? [recordId] : [],
          });
        };

        if (ex) {
          const allEmpty =
            punchFieldEmpty(ex.timeIN) &&
            punchFieldEmpty(ex.breaktimeIN) &&
            punchFieldEmpty(ex.breaktimeOUT) &&
            punchFieldEmpty(ex.timeOUT);
          if (!allEmpty) {
            return resolve({ skipped: true, reason: "existing-punches" });
          }
          const up = `UPDATE attendancerecord SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ? WHERE id = ?`;
          db.query(
            up,
            [timeIN, breaktimeIN, breaktimeOUT, timeOUT, ex.id],
            (e3) => {
              if (e3) return reject(e3);
              notifyUpdated(ex.id);
              resolve({ updated: true });
            },
          );
          return;
        }

        db.query(`SELECT DAYNAME(?) AS dow`, [leaveDate], (e4, drows) => {
          if (e4) return reject(e4);
          const dow = drows?.[0]?.dow || "Monday";
          const ins = `INSERT INTO attendancerecord (personID, date, day, timeIN, breaktimeIN, breaktimeOUT, timeOUT) VALUES (?, ?, ?, ?, ?, ?, ?)`;
          db.query(
            ins,
            [emp, leaveDate, dow, timeIN, breaktimeIN, breaktimeOUT, timeOUT],
            (e5) => {
              if (e5) return reject(e5);
              notifyAttendanceChanged("updated", {
                scope: "leave-hr-approved",
                personIDs: [emp],
              });
              resolve({ inserted: true });
            },
          );
        });
      });
    });
  });

const getLeaveAssignmentsForCode = (employeeNumber, leave_code) =>
  new Promise((resolve) => {
    db.query(
      `SELECT *
       FROM leave_assignment
       WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)
       ORDER BY period_year DESC,
         CASE
           WHEN period_semester IN ('2nd','2nd semester','2') THEN 3
           WHEN period_semester IN ('1st','1st semester','1') THEN 2
           ELSE 1
         END DESC,
         id DESC`,
      [employeeNumber, leave_code],
      (err, rows) => {
        if (err) return resolve([]);
        resolve(Array.isArray(rows) ? rows.map(normalizeAssignmentRow) : []);
      },
    );
  });

/** Matches Assignment Management: latest active period only (not SUM of all historical rows). */
const getTotalRemainingHours = async (employeeNumber, leave_code) => {
  const rows = await getLeaveAssignmentsForCode(employeeNumber, leave_code);
  return getLeaveTypeStatsActive(rows).remainingHours;
};

const safeJsonStringify = (value) => {
  try {
    return JSON.stringify(value ?? null);
  } catch (_e) {
    return null;
  }
};

const nearlyEqual = (a, b, tolerance = 0.0001) => {
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= tolerance;
};

const getActorEmployeeNumber = (req, fallback = null) => {
  if (req.user?.employeeNumber) return String(req.user.employeeNumber);

  const authHeader = req.headers?.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  if (token) {
    try {
      const decoded = jwt.decode(token);
      if (decoded?.employeeNumber) return String(decoded.employeeNumber);
      if (decoded?.username) return String(decoded.username);
    } catch (err) {
      console.warn("[leave] Failed to decode auth token:", err.message);
    }
  }

  return fallback ? String(fallback) : "unknown";
};

const buildDeductionSuggestion = async ({
  employeeNumber,
  leave_code,
  leave_date = null,
  has_leave_form = true,
  is_half_day_absence = false,
  requested_rate_decimal = null,
}) => {
  const hasLeaveForm = has_leave_form !== false;
  const isHalfDayAbsence = Boolean(is_half_day_absence);

  const suggestedLeaveCode = hasLeaveForm
    ? leave_code
    : isHalfDayAbsence
      ? "VL"
      : leave_code || "VL";

  // Fixed-day grants (Wellness etc.) are 8 ledger hours a day; VL/SL/FL follow the official time.
  const dayInfo = await resolveLeaveDayHours(employeeNumber, leave_date, suggestedLeaveCode);
  const hoursPerDay = dayInfo.hoursPerDay;

  const requestedRate = parseFloat(requested_rate_decimal);
  const defaultRate = isHalfDayAbsence ? 0.5 : 1;
  const recommendedRate =
    Number.isFinite(requestedRate) && requestedRate > 0
      ? requestedRate
      : defaultRate;
  const recommendedHours = Number((recommendedRate * hoursPerDay).toFixed(4));

  // CTO and SC credits live in their own ledgers, not leave_assignment, so they need their own lookup;
  // otherwise a CTO/SC leave always looks like it has no balance and is pushed to Salary.
  const availableHours = suggestedLeaveCode
    ? await getRemainingForChargeCode(employeeNumber, suggestedLeaveCode)
    : 0;
  let hasSufficientBalance = availableHours >= recommendedHours;
  let recommendedChargeTo = hasSufficientBalance
    ? suggestedLeaveCode
    : DEDUCTION_SALARY;
  let fallbackNote = null;
  // CSC MC 41 s.1998, Sec. 56: sick leave may be charged to VL once SL runs out.
  if (!hasSufficientBalance && hasLeaveForm && suggestedLeaveCode) {
    for (const alt of leaveRules.allowedChargeCodes(suggestedLeaveCode).slice(1)) {
      const altHours = await getRemainingForChargeCode(employeeNumber, alt);
      if (altHours >= recommendedHours) {
        recommendedChargeTo = alt;
        hasSufficientBalance = true;
        fallbackNote = `${String(suggestedLeaveCode).toUpperCase()} balance is short; charged to ${alt} (CSC MC 41 s.1998, Sec. 56).`;
        break;
      }
    }
  }

  return {
    employeeNumber: String(employeeNumber || ""),
    leave_code: leave_code || null,
    leave_date: toMysqlDateOnly(leave_date),
    has_leave_form: hasLeaveForm,
    is_half_day_absence: isHalfDayAbsence,
    recommended_leave_code: suggestedLeaveCode || null,
    recommended_charge_to: recommendedChargeTo,
    recommended_rate_decimal: Number(recommendedRate.toFixed(3)),
    recommended_hours: recommendedHours,
    hours_per_day: Number(hoursPerDay.toFixed(4)),
    day_basis: dayInfo.fixedDay ? "fixed_day" : dayInfo.rateSource,
    balance_type: dayInfo.fixedDay ? "day" : "hour",
    day_basis_note: describeDayBasis(suggestedLeaveCode, dayInfo),
    schedule_hours_per_day: dayInfo.fixedDay ? Number(Number(dayInfo.scheduleHoursPerDay).toFixed(4)) : null,
    available_hours: Number((availableHours || 0).toFixed(4)),
    has_sufficient_balance: hasSufficientBalance,
    recommendation_reason: fallbackNote
      ? fallbackNote
      : hasLeaveForm
      ? "Leave form exists; prefill based on selected leave type."
      : isHalfDayAbsence
        ? "No leave form + half-day absence; prefill VL 0.5 day."
        : "No leave form; default prefill applied.",
  };
};

const getFiledLeaveRequestForDate = ({ employeeNumber, leave_date }) =>
  new Promise((resolve, reject) => {
    const dateOnly = toMysqlDateOnly(leave_date);
    if (!employeeNumber || !dateOnly) return resolve(null);
    db.query(
      `SELECT lr.id, lr.leave_code, lr.status, lt.leave_description
       FROM leave_request lr
       LEFT JOIN leave_table lt ON TRIM(lt.leave_code) = TRIM(lr.leave_code)
       WHERE CAST(lr.employeeNumber AS CHAR) = CAST(? AS CHAR)
         AND DATE(lr.leave_date) = DATE(?)
         AND lr.status IN (0, 1, 2)
       ORDER BY lr.status DESC, lr.id DESC
       LIMIT 1`,
      [employeeNumber, dateOnly],
      (err, rows) => {
        if (err) return reject(err);
        resolve(rows?.[0] || null);
      },
    );
  });

/** Latest CTO snapshot remaining (aligned with ctoCreditRunningTotals / earnings module). */
const getCtoRemainingHours = (employeeNumber) =>
  new Promise((resolve) => {
    const emp = String(employeeNumber || "").trim();
    if (!emp) return resolve(0);
    getCtoCreditRunningTotals(emp, (err, cur) => {
      if (err) return resolve(0);
      const n = Number(cur?.remaining);
      resolve(Number.isFinite(n) ? n : 0);
    });
  });

const buildHalfDayPolicySuggestion = async ({
  employeeNumber,
  leave_date,
  preferred_charge_to = null,
}) => {
  const core = await buildHalfDayPolicySuggestionCore({
    employeeNumber,
    leave_date: toMysqlDateOnly(leave_date),
    preferred_charge_to,
    getFiledLeaveRequestForDate,
  });
  return core;
};

const insertDeductionDecisionLog = ({
  leaveRequestId = null,
  employeeNumber,
  leave_code = null,
  leave_date = null,
  decision = "accepted",
  decisionSource = "hr_approval",
  actorEmployeeNumber = null,
  systemRecommendation = null,
  finalApplied = null,
  overrideReason = null,
}) =>
  new Promise((resolve) => {
    const sql = `
      INSERT INTO deduction_decision_log (
        leave_request_id,
        employeeNumber,
        leave_code,
        leave_date,
        decision,
        decision_source,
        actor_employeeNumber,
        system_recommendation_json,
        final_applied_json,
        override_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    db.query(
      sql,
      [
        leaveRequestId,
        String(employeeNumber || ""),
        leave_code || null,
        toMysqlDateOnly(leave_date),
        decision || "accepted",
        decisionSource || "hr_approval",
        actorEmployeeNumber ? String(actorEmployeeNumber) : null,
        safeJsonStringify(systemRecommendation),
        safeJsonStringify(finalApplied),
        overrideReason || null,
      ],
      (err, result) => {
        if (err) {
          console.error("[leave] Failed to insert deduction decision log:", err.message);
          return resolve(null);
        }
        resolve(result && result.insertId != null ? result.insertId : null);
      },
    );
  });

/** Half-day policy applies are logged via transaction_table + audit_log (leave_transaction) only;
 *  earnings_audit_log is reserved for leave / SC / CTO ledger rows. */

/** Mirrors POST /api/leave-salary-shortfall so SalaryShortfallRegistry lists half-day salary applies. */
const insertLeaveSalaryShortfallForHalfDaySalary = async ({
  employeeNumber,
  leaveDateOnly,
  shortfallDaysDecimal,
  shortfallHours,
  decisionLogId,
}) => {
  const { hoursPerDay: dayLen } = await resolveDeductionDayHours(employeeNumber);
  return new Promise((resolve) => {
    const s = String(leaveDateOnly || "").slice(0, 10);
    const parts = s.split("-");
    const py = parseInt(parts[0], 10);
    const pm = parseInt(parts[1], 10);
    if (!Number.isFinite(py) || !Number.isFinite(pm) || pm < 1 || pm > 12) {
      return resolve();
    }
    const hoursGiven = Number(shortfallHours);
    // Hours missed come from official time; they become days with the deduction ruler.
    const daysFromPolicy = Number.isFinite(hoursGiven) && hoursGiven > 0 ? hoursGiven / dayLen : Math.abs(Number(shortfallDaysDecimal));
    const hrsIn = Number(shortfallHours);
    const posDays =
      daysFromPolicy > 0
        ? Number(daysFromPolicy.toFixed(6))
        : Number.isFinite(hrsIn) && hrsIn > 0
          ? Number((hrsIn / dayLen).toFixed(6))
          : 0;
    if (!(posDays > 0)) return resolve();
    const posHrs =
      Number.isFinite(hrsIn) && hrsIn > 0
        ? Number(hrsIn.toFixed(6))
        : Number((posDays * dayLen).toFixed(6));
    const negDays = Number((-posDays).toFixed(6));
    const remarks = `Half-day attendance charged to salary — date ${s}${
      decisionLogId != null ? ` (policy ref #${decisionLogId})` : ""
    }`;
    db.query(
      `INSERT INTO leave_salary_shortfall (
        employee_number, period_year, period_month,
        negative_balance_days, shortfall_days, shortfall_hours,
        leave_code, entry_type, leave_earning_id, remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        String(employeeNumber || ""),
        py,
        pm,
        negDays,
        posDays,
        posHrs,
        "HALF_DAY",
        "HALF_DAY_POLICY_SALARY",
        remarks.slice(0, 4000),
      ],
      (err) => {
        if (err) {
          console.error("[leave] leave_salary_shortfall insert (half-day salary):", err.message);
        }
        resolve();
      },
    );
  });
};

const getHalfDayDeductionAppliedLogs = ({
  employeeNumber,
  leave_code,
  leave_date,
  decisionSource = "half_day_policy_manual_apply",
}) =>
  new Promise((resolve) => {
    const sql = `
      SELECT id, decision, decision_source, leave_date
      FROM deduction_decision_log
      WHERE employeeNumber = ?
        AND leave_code = ?
        AND leave_date = ?
        AND decision_source = ?
        AND decision IN ('accepted','overridden')
      ORDER BY id DESC
    `;
    db.query(
      sql,
      [
        String(employeeNumber || ""),
        String(leave_code || ""),
        toMysqlDateOnly(leave_date),
        decisionSource,
      ],
      (err, rows) => {
        if (err) {
          console.error("[leave] Failed to fetch half-day applied logs:", err.message);
          return resolve([]);
        }
        resolve(Array.isArray(rows) ? rows : []);
      },
    );
  });

const getHalfDayDeductionAppliedDates = ({
  employeeNumber,
  leave_code = "VL",
  startDate,
  endDate,
  decisionSource = "half_day_policy_manual_apply",
}) =>
  new Promise((resolve) => {
    const allCodes =
      !leave_code ||
      String(leave_code).trim() === "*" ||
      String(leave_code).trim().toUpperCase() === "__ALL__";
    const sql = `
      SELECT DISTINCT DATE_FORMAT(leave_date, '%Y-%m-%d') AS leave_date
      FROM deduction_decision_log
      WHERE employeeNumber = ?
        ${allCodes ? "" : "AND leave_code = ?"}
        AND decision_source = ?
        AND decision IN ('accepted','overridden')
        AND leave_date BETWEEN ? AND ?
      ORDER BY leave_date ASC
    `;
    const params = allCodes
      ? [
          String(employeeNumber || ""),
          decisionSource,
          toMysqlDateOnly(startDate),
          toMysqlDateOnly(endDate),
        ]
      : [
          String(employeeNumber || ""),
          String(leave_code || ""),
          decisionSource,
          toMysqlDateOnly(startDate),
          toMysqlDateOnly(endDate),
        ];
    db.query(
      sql,
      params,
      (err, rows) => {
        if (err) {
          console.error("[leave] Failed to fetch half-day applied dates:", err.message);
          return resolve([]);
        }
        resolve(
          (Array.isArray(rows) ? rows : [])
            .map((r) => r?.leave_date)
            .filter(Boolean),
        );
      },
    );
  });

/** Business-rule failure carrying the HTTP status to return (e.g. 409 insufficient credits). */
class LeaveRuleError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const periodFieldsOf = (row) => {
  let periodMonth = null;
  if (row.period_semester != null && String(row.period_semester).trim() !== "") {
    const n = parseInt(String(row.period_semester).replace(/\D/g, "") || "0", 10);
    periodMonth = Number.isFinite(n) && n > 0 ? n : null;
  }
  const y = row.period_year != null ? parseInt(row.period_year, 10) : NaN;
  return { period_year: Number.isFinite(y) ? y : null, period_month: periodMonth };
};

/**
 * Periods that predate the ledger keep usage only in leave_assignment.used_hours. Before the
 * first ledger line touches such a period, write that usage as a LEGACY_OPENING line (same
 * convention as scripts/backfill_leave_credit_usage.js) so the ledger total stays correct.
 */
const ensureLegacyOpeningLine = async (conn, assignmentId, lockedRow, employeeNumber, leave_code) => {
  const legacyUsed = parseDbHours(lockedRow.used_hours) || 0;
  if (legacyUsed <= 0) return;
  const [cnt] = await conn.execute(
    `SELECT COUNT(*) AS c FROM leave_credit_usage
     WHERE leave_assignment_id = ? AND employee_number = ? AND TRIM(leave_code) = TRIM(?)
       AND LOWER(source_type) <> 'commutation'`,
    [assignmentId, employeeNumber, leave_code],
  );
  if ((parseInt(cnt?.[0]?.c, 10) || 0) > 0) return;
  await insertCreditUsageLine(conn, {
    leave_assignment_id: assignmentId,
    employee_number: employeeNumber,
    leave_code,
    ...periodFieldsOf(lockedRow),
    hours_delta: -legacyUsed,
    source_type: "LEGACY_OPENING",
    source_id: null,
    remarks: "Materialized from leave_assignment.used_hours before first ledger entry",
    created_by: "system",
  });
};

/**
 * Deduct (deltaHours > 0) from, or restore (deltaHours < 0) to, the CURRENT active period.
 * Prior periods are never charged: their remaining was already carried into the current
 * period's opening balance, so charging them would consume the same credits twice.
 * A deduction larger than the available balance is rejected (409), never truncated.
 *
 * Pass `conn` to join the caller's transaction; pass `afterCommit` (array) to defer the
 * audit entry until the caller commits. Returns the hours actually applied.
 */
const applyHoursDeltaAcrossAssignments = async ({
  req,
  actorEmployeeNumber,
  employeeNumber,
  leave_code,
  deltaHours,
  requestId = null,
  reason,
  sourceType = null,
  metadata = null,
  conn: outerConn = null,
  afterCommit = null,
}) => {
  const abs = Math.abs(Number(deltaHours) || 0);
  if (!employeeNumber || !leave_code || !abs) return 0;

  const allRows = await getLeaveAssignmentsForCode(employeeNumber, leave_code);
  const current = sortPeriodsDesc(getActivePeriods(allRows))[0];
  if (!current) {
    if (Number(deltaHours) > 0) {
      throw new LeaveRuleError(
        409,
        "NO_ACTIVE_ASSIGNMENT",
        `No active leave_assignment for leave code "${leave_code}". Assign credits first or choose a different charge-to balance.`,
      );
    }
    return 0;
  }

  const resolvedSourceType =
    sourceType ||
    (requestId != null ? "LEAVE_REQUEST" : "LEAVE_BALANCE_ADJUSTMENT");
  const createdBy = String(actorEmployeeNumber || getActorEmployeeNumber(req));

  const conn = outerConn || (await getPromiseConnection());
  const ownsTx = !outerConn;
  try {
    if (ownsTx) await conn.beginTransaction();

    const [freshRows] = await conn.execute(
      `SELECT remaining_hours, used_hours, period_year, period_semester
       FROM leave_assignment WHERE id = ? FOR UPDATE`,
      [current.id],
    );
    const fr = freshRows?.[0];
    if (!fr) {
      throw new LeaveRuleError(409, "NO_ACTIVE_ASSIGNMENT", `Leave assignment for "${leave_code}" not found.`);
    }
    const curRem = parseDbHours(fr.remaining_hours) || 0;
    const curUsed = parseDbHours(fr.used_hours) || 0;

    let applied;
    if (deltaHours > 0) {
      if (curRem + 1e-6 < abs) {
        throw new LeaveRuleError(
          409,
          "INSUFFICIENT_CREDITS",
          `Insufficient ${leave_code} balance: ${Number(abs.toFixed(4))} hours requested but only ${curRem.toFixed(3)} hours available.`,
        );
      }
      applied = abs;
    } else {
      applied = Math.min(abs, curUsed);
      if (applied <= 0) {
        if (ownsTx) await conn.commit();
        return 0;
      }
    }
    const signedDelta = deltaHours > 0 ? -applied : applied;

    await ensureLegacyOpeningLine(conn, current.id, fr, employeeNumber, leave_code);
    await insertCreditUsageLine(conn, {
      leave_assignment_id: current.id,
      employee_number: employeeNumber,
      leave_code,
      ...periodFieldsOf(fr),
      hours_delta: signedDelta,
      source_type: resolvedSourceType,
      source_id: requestId,
      remarks: reason || null,
      metadata,
      created_by: createdBy,
    });
    const refreshed = await refreshLeaveAssignmentCacheFromLedger(conn, current.id);

    const audit = () =>
      auditLeaveBalanceAdjustment({
        req,
        actorEmployeeNumber,
        employeeNumber,
        leave_code,
        requestId,
        reason,
        oldRemaining: curRem,
        newRemaining: refreshed?.remaining ?? curRem + signedDelta,
        oldUsed: curUsed,
        newUsed: refreshed?.used ?? curUsed - signedDelta,
        deltaHours: signedDelta,
        assignmentRowId: current.id,
        sourceType: resolvedSourceType,
        leaveDate: metadata?.leave_date || null,
      });

    if (ownsTx) {
      await conn.commit();
      audit();
    } else if (Array.isArray(afterCommit)) {
      afterCommit.push(audit);
    }
    return applied;
  } catch (e) {
    if (ownsTx) await conn.rollback();
    throw e;
  } finally {
    if (ownsTx) conn.release();
  }
};

/**
 * Reverse every active ledger line posted for a leave request, on the exact assignment rows
 * it was charged to. Inserts one opposite line per assignment so the request nets to zero;
 * running it again is a no-op. Returns total hours restored.
 */
const reverseLeaveRequestLedger = async ({
  conn,
  requestId,
  employeeNumber,
  actorEmployeeNumber,
  reason,
  metadata = null,
  afterCommit = null,
  req = null,
}) => {
  const [lines] = await conn.execute(
    `SELECT leave_assignment_id, leave_code, SUM(hours_delta) AS net
     FROM leave_credit_usage
     WHERE source_type = 'LEAVE_REQUEST' AND source_id = ? AND voided_at IS NULL
     GROUP BY leave_assignment_id, leave_code`,
    [requestId],
  );
  let restored = 0;
  for (const line of lines || []) {
    const net = parseDbHours(line.net);
    if (net >= -1e-6) continue;
    const [locked] = await conn.execute(
      `SELECT remaining_hours, used_hours, period_year, period_semester
       FROM leave_assignment WHERE id = ? FOR UPDATE`,
      [line.leave_assignment_id],
    );
    const fr = locked?.[0];
    if (!fr) continue;
    const putBack = -net;
    await insertCreditUsageLine(conn, {
      leave_assignment_id: line.leave_assignment_id,
      employee_number: employeeNumber,
      leave_code: line.leave_code,
      ...periodFieldsOf(fr),
      hours_delta: putBack,
      source_type: "LEAVE_REQUEST",
      source_id: requestId,
      remarks: reason || null,
      metadata: { ...(metadata || {}), reversal: true },
      created_by: String(actorEmployeeNumber || "unknown"),
    });
    const refreshed = await refreshLeaveAssignmentCacheFromLedger(conn, line.leave_assignment_id);
    restored += putBack;
    const audit = () =>
      auditLeaveBalanceAdjustment({
        req,
        actorEmployeeNumber,
        employeeNumber,
        leave_code: line.leave_code,
        requestId,
        reason,
        oldRemaining: parseDbHours(fr.remaining_hours),
        newRemaining: refreshed?.remaining,
        oldUsed: parseDbHours(fr.used_hours),
        newUsed: refreshed?.used,
        deltaHours: putBack,
        assignmentRowId: line.leave_assignment_id,
        sourceType: "LEAVE_REQUEST",
        leaveDate: metadata?.leave_date || null,
      });
    if (Array.isArray(afterCommit)) afterCommit.push(audit);
    else audit();
  }
  return restored;
};

/** Whether any ledger line (active or voided) was ever posted for this leave request. */
const hasLeaveRequestLedgerHistory = async (conn, requestId) => {
  const [rows] = await conn.execute(
    `SELECT COUNT(*) AS c FROM leave_credit_usage WHERE source_type = 'LEAVE_REQUEST' AND source_id = ?`,
    [requestId],
  );
  return (parseInt(rows?.[0]?.c, 10) || 0) > 0;
};

const insertTransactionLog = (
  employeeId,
  message,
  actorEmployeeNumber = null,
  auditDetailsPayload = null,
) =>
  new Promise((resolve) => {
    if (!employeeId || !message) return resolve();

    db.query(
      "INSERT INTO transaction_table (employee_id, message) VALUES (?, ?)",
      [employeeId, message],
      (err, result) => {
        if (err) {
          console.error("[leave] Failed to insert transaction log:", err.message);
          return resolve();
        }
        // Mirror to audit_log so it appears in the Audit Trail in real-time
        try {
          let detailsJson = null;
          if (auditDetailsPayload != null) {
            try {
              detailsJson =
                typeof auditDetailsPayload === "string"
                  ? auditDetailsPayload
                  : JSON.stringify({
                      message,
                      ...auditDetailsPayload,
                    });
            } catch (e) {
              detailsJson = JSON.stringify({ message });
            }
          }
          const auditLabel =
            (auditDetailsPayload &&
              typeof auditDetailsPayload === "object" &&
              auditDetailsPayload.audit_action) ||
            (auditDetailsPayload != null
              ? "Half-day deduction applied"
              : message);
          logAudit(
            { employeeNumber: actorEmployeeNumber || employeeId },
            auditLabel,
            "leave_transaction",
            result.insertId,
            employeeId,
            detailsJson,
          );
        } catch (e) {
          console.error("[leave] Failed to mirror to audit_log:", e.message);
        }
        resolve();
      },
    );
  });

const getEmployeeFullName = (employeeNumber) =>
  new Promise((resolve) => {
    if (!employeeNumber) return resolve("");

    db.query(
      `SELECT CONCAT_WS(' ', firstName, middleName, lastName, nameExtension) AS fullName
       FROM person_table
       WHERE agencyEmployeeNum = ?
       LIMIT 1`,
      [employeeNumber],
      (err, rows) => {
        if (err) {
          console.error("[leave] Failed to fetch employee full name:", err.message);
          return resolve("");
        }
        resolve((rows && rows[0] && rows[0].fullName) || "");
      },
    );
  });

const formatUserDisplayName = (employeeNumber, fullName) => {
  const emp = employeeNumber ? String(employeeNumber) : "unknown";
  const name = (fullName || "").trim();
  return name ? `${name} (${emp})` : emp;
};

/** Same pattern as earnings transaction logs (before → after, signed delta). */
const formatBalanceUpdatedSuffix = (beforeH, afterH, deltaH) => {
  const before = Number(beforeH || 0);
  const after = Number(afterH || 0);
  const delta = Number(deltaH || 0);
  const sign = delta >= 0 ? "−" : "+";
  return ` Balance updated: ${before.toFixed(3)} hrs → ${after.toFixed(3)} hrs (${sign}${Math.abs(delta).toFixed(3)} hrs).`;
};

/** HR modal "charge to" — may differ from leave_code on the filed request (e.g. Half Day form → VL balance). */
const resolveHrDeductionChargeCode = ({
  charge_to = null,
  decision_context = null,
  requestLeaveCode = null,
  systemRecommendation = null,
}) => {
  const raw =
    charge_to ||
    decision_context?.charge_to ||
    systemRecommendation?.recommended_charge_to ||
    requestLeaveCode;
  const code = String(raw || requestLeaveCode || "").trim();
  return code || String(requestLeaveCode || "").trim();
};

const buildLeaveTransactionMessage = ({
  action,
  actorDisplayName,
  requesterDisplayName,
  leaveDesc,
  leaveDates,
}) => {
  if (!action) return null;

  const dateStr = (() => {
    if (!leaveDates) return '';
    const arr = Array.isArray(leaveDates)
      ? leaveDates.filter(Boolean)
      : String(leaveDates).split(',').map((s) => s.trim()).filter(Boolean);
    if (!arr.length) return '';
    if (arr.length === 1) return ` on ${arr[0]}`;
    const sorted = [...arr].sort();
    return ` from ${sorted[0]} to ${sorted[sorted.length - 1]} (${arr.length} day(s))`;
  })();

  if (action === "request") {
    if (
      requesterDisplayName &&
      actorDisplayName &&
      requesterDisplayName !== actorDisplayName
    ) {
      return `${actorDisplayName} submitted a ${leaveDesc} request${dateStr} for ${requesterDisplayName}.`;
    }
    return `${actorDisplayName} submitted a ${leaveDesc} request${dateStr}.`;
  }

  if (action === "denied") {
    return `${actorDisplayName} denied ${requesterDisplayName}'s ${leaveDesc} request.`;
  }

  if (action === "immediateSupervisor_approved") {
    return `Immediate Supervisor ${actorDisplayName} approved ${requesterDisplayName}'s ${leaveDesc} request.`;
  }

  if (action === "hr_approved") {
    return `HR Officer ${actorDisplayName} fully approved ${requesterDisplayName}'s ${leaveDesc} request.`;
  }

  if (action === "cancelled") {
    return `${actorDisplayName} cancelled their ${leaveDesc} request.`;
  }

  return null;
};

const statusToLeaveAction = (statusValue) => {
  const s = Number(statusValue);
  if (s === 1) return "immediateSupervisor_approved";
  if (s === 2) return "hr_approved";
  if (s === 3) return "denied";
  if (s === 4) return "cancelled";
  return null;
};

/** 62 → "62 hrs (7.750 d)" — days use the employee's hours per day, same as the leave ledger. */
const formatHrsDays = (hours, hoursPerDay) => {
  const h = Number(hours);
  if (!Number.isFinite(h)) return null;
  const hrs = Number(h.toFixed(3));
  const hpd = Number(hoursPerDay);
  return Number.isFinite(hpd) && hpd > 0
    ? `${hrs} hrs (${(h / hpd).toFixed(3)} d)`
    : `${hrs} hrs`;
};

const AUDIT_MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-02-12" → "Feb 12, 2026" */
const fmtAuditDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
  return m ? `${AUDIT_MONTH_SHORT[parseInt(m[2], 10) - 1]} ${parseInt(m[3], 10)}, ${m[1]}` : String(d);
};

const auditLeaveBalanceAdjustment = async ({
  req,
  actorEmployeeNumber,
  employeeNumber,
  leave_code,
  requestId = null,
  reason,
  oldRemaining,
  newRemaining,
  oldUsed,
  newUsed,
  deltaHours,
  assignmentRowId = null,
  sourceType = null,
  leaveDate = null,
}) => {
  try {
    let hoursPerDay = null;
    try {
      ({ hoursPerDay } = await resolveLeaveDayHours(employeeNumber, leaveDate, leave_code));
    } catch {
      hoursPerDay = null;
    }
    const details = {
      reason,
      hours_per_day: hoursPerDay,
      source: "leave_request_status_change",
      request_id: requestId,
      employeeNumber,
      leave_code,
      delta_hours: deltaHours,
      before: {
        remaining_hours: oldRemaining,
        used_hours: oldUsed,
      },
      after: {
        remaining_hours: newRemaining,
        used_hours: newUsed,
      },
      assignment_row_id: assignmentRowId,
      ...auditDiff(
        "update",
        {
          remaining_hours: formatHrsDays(oldRemaining, hoursPerDay),
          used_hours: formatHrsDays(oldUsed, hoursPerDay),
        },
        {
          remaining_hours: formatHrsDays(newRemaining, hoursPerDay),
          used_hours: formatHrsDays(newUsed, hoursPerDay),
        },
        { labels: { remaining_hours: `${leave_code} remaining`, used_hours: `${leave_code} used` } },
      ),
    };
    // "Deducted 4 hrs (0.500 days) from Vacation Leave (VL) for a half-day absence on Feb 12, 2026"
    const amount = formatHrsDays(Math.abs(Number(deltaHours) || 0), hoursPerDay).replace(/ d\)$/, " days)");
    const name = leaveCreditName(leave_code);
    const isDeduction = Number(deltaHours) < 0;
    const onDate = leaveDate ? ` on ${fmtAuditDate(leaveDate)}` : "";
    const why =
      String(sourceType || "").toUpperCase() === "HALF_DAY_POLICY"
        ? ` for a half-day absence${onDate}`
        : requestId != null
          ? isDeduction
            ? ` for leave request #${requestId}${onDate}`
            : ` from leave request #${requestId}${onDate} (reversed)`
          : onDate;
    details.description = isDeduction
      ? `Deducted ${amount} from ${name}${why}`
      : `Restored ${amount} to ${name}${why}`;
    if (leaveDate) details.leave_date = leaveDate;
    // Shown under the description so each entry can be checked at a glance
    details.amount_label = `${isDeduction ? "−" : "+"}${amount}`;
    if (Number.isFinite(Number(oldRemaining)) && Number.isFinite(Number(newRemaining))) {
      details.balance_label = `${Number(oldRemaining).toFixed(3)} → ${Number(newRemaining).toFixed(3)} hrs`;
    }
    logAudit(
      { employeeNumber: actorEmployeeNumber },
      isDeduction ? `Applied deduction - ${name}` : `Restored credits - ${name}`,
      "leave_assignment",
      assignmentRowId,
      employeeNumber,
      details,
    );
  } catch (e) {
    console.error("[leave] Failed to audit leave balance adjustment:", e.message);
  }
};

// ============================================
// EMPLOYEES
// ============================================
router.get("/employees", requireAdmin, (req, res) => {
  const query = `
    SELECT u.employeeNumber, u.email, u.role,
      p.firstName, p.middleName, p.lastName, p.nameExtension,
      CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension) as fullName
    FROM users u
    LEFT JOIN person_table p ON u.employeeNumber = p.agencyEmployeeNum
    WHERE u.role != 'superadmin'
    ORDER BY p.lastName, p.firstName
  `;
  db.query(query, (err, results) => {
    if (err) {
      console.error("Error fetching employees:", err);
      return res.status(500).json({ error: "Failed to fetch employees" });
    }
    res.json(results);
  });
});

// ============================================
// LEAVE TABLE
// ============================================
// Read-only list of leave types: every signed-in user needs it (employees pick a
// leave type when filing and see it in their leave table). Adding / editing /
// deleting leave types below stays admin-only.
router.get("/leave_table", (req, res) => {
  db.query("SELECT * FROM leave_table ORDER BY leave_code", async (err, results) => {
    if (err)
      return res.status(500).json({ error: "Failed to fetch leave types" });
    // balance_type is always present for the UI; balance_type_column tells it whether changes can be saved yet
    const { map, hasColumn } = await loadBalanceTypeMap();
    res.json(results.map((r) => ({ ...r, balance_type: balanceTypeFor(r.leave_code, map), balance_type_column: hasColumn })));
  });
});

const normalizeLeaveTableHours = (leave_hours) => {
  if (leave_hours === null || leave_hours === undefined || leave_hours === "") return 0;
  if (typeof leave_hours === "number")
    return Number.isFinite(leave_hours) ? leave_hours : 0;
  const n = parseFloat(String(leave_hours).replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

router.post("/leave_table", requireAdmin, async (req, res) => {
  const { leave_code, leave_description, leave_hours, gender_restriction } = req.body;
  const hoursVal = normalizeLeaveTableHours(leave_hours);
  const genderVal =
    gender_restriction && String(gender_restriction).trim()
      ? String(gender_restriction).trim()
      : null;
  const { hasColumn: hasBalanceType } = await loadBalanceTypeMap();
  // New leave types default to a fixed-day grant unless HR picks the official-time basis
  const balanceTypeVal = normBalanceType(req.body.balance_type) || balanceTypeFor(leave_code);
  db.query(
    hasBalanceType
      ? "INSERT INTO leave_table (leave_code, leave_description, leave_hours, gender_restriction, balance_type) VALUES (?, ?, ?, ?, ?)"
      : "INSERT INTO leave_table (leave_code, leave_description, leave_hours, gender_restriction) VALUES (?, ?, ?, ?)",
    hasBalanceType
      ? [leave_code, leave_description, hoursVal, genderVal, balanceTypeVal]
      : [leave_code, leave_description, hoursVal, genderVal],
    (err, result) => {
      if (err) {
        console.error("[leave_table] INSERT error:", err.code, err.sqlMessage || err.message);
        logAudit(
          { employeeNumber: getActorEmployeeNumber(req) },
          "Insert Failed",
          "leave_table",
          null,
          null,
          {
            description: err.code === "ER_DUP_ENTRY"
              ? `Could not add leave type "${leave_code}": the code already exists`
              : `Could not add leave type "${leave_code}"`,
            outcome: "failed",
            error_message: err.code === "ER_DUP_ENTRY"
              ? "A leave type with this code already exists."
              : String(err.sqlMessage || err.message || "").slice(0, 300),
          },
        );
        if (err.code === "ER_DUP_ENTRY") {
          return res
            .status(409)
            .json({ error: "A leave type with this code already exists." });
        }
        if (err.code === "ER_BAD_FIELD_ERROR") {
          return res.status(500).json({
            error:
              "Database schema is missing column gender_restriction on leave_table. Run backend/migrations/add_leave_table_gender_restriction.sql",
          });
        }
        return res.status(500).json({ error: "Failed to create leave type" });
      }
      invalidateBalanceTypeCache();
      logAudit({ employeeNumber: getActorEmployeeNumber(req) }, 'Insert', 'leave_table', result.insertId, null,
        auditDiff('create', null, { leave_code, leave_description, leave_hours: hoursVal, gender_restriction: genderVal, ...(hasBalanceType ? { balance_type: balanceTypeVal } : {}) }));
      res.json({
        id: result.insertId,
        leave_code,
        leave_description,
        leave_hours: hoursVal,
        balance_type: balanceTypeVal,
      });
    },
  );
});

router.put("/leave_table/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  const before = await fetchAuditRow("leave_table", id);
  const { leave_code, leave_description, leave_hours, gender_restriction } = req.body;
  const hoursVal = normalizeLeaveTableHours(leave_hours);
  const genderVal =
    gender_restriction && String(gender_restriction).trim()
      ? String(gender_restriction).trim()
      : null;
  const { hasColumn: hasBalanceType, map: balanceTypeMap } = await loadBalanceTypeMap();
  const oldBalanceType = balanceTypeFor(before?.leave_code ?? leave_code, balanceTypeMap);
  const requestedBalanceType = normBalanceType(req.body.balance_type);
  const balanceTypeVal = requestedBalanceType || oldBalanceType;
  if (!hasBalanceType && balanceTypeVal !== oldBalanceType) {
    return res.status(409).json({
      error: "The balance type setting needs a database update first. Run backend/migrations/add_leave_table_balance_type.sql",
    });
  }
  db.query(
    hasBalanceType
      ? "UPDATE leave_table SET leave_code = ?, leave_description = ?, leave_hours = ?, gender_restriction = ?, balance_type = ? WHERE id = ?"
      : "UPDATE leave_table SET leave_code = ?, leave_description = ?, leave_hours = ?, gender_restriction = ? WHERE id = ?",
    hasBalanceType
      ? [leave_code, leave_description, hoursVal, genderVal, balanceTypeVal, id]
      : [leave_code, leave_description, hoursVal, genderVal, id],
    (err) => {
      if (err) {
        console.error("[leave_table] UPDATE error:", err.code, err.sqlMessage || err.message);
        logAudit(
          { employeeNumber: getActorEmployeeNumber(req) },
          "Update Failed",
          "leave_table",
          id,
          null,
        );
        if (err.code === "ER_DUP_ENTRY") {
          return res
            .status(409)
            .json({ error: "A leave type with this code already exists." });
        }
        if (err.code === "ER_BAD_FIELD_ERROR") {
          return res.status(500).json({
            error:
              "Database schema is missing column gender_restriction on leave_table. Run backend/migrations/add_leave_table_gender_restriction.sql",
          });
        }
        return res.status(500).json({ error: "Failed to update leave type" });
      }
      invalidateBalanceTypeCache();
      const balanceTypeLabel = (v) => (v === "day" ? "Day-based balance" : "Hour-based balance");
      logAudit({ employeeNumber: getActorEmployeeNumber(req) }, "Update", "leave_table", id, null, {
        ...auditDiff("update", before, { leave_code, leave_description, leave_hours: hoursVal, gender_restriction: genderVal, ...(hasBalanceType ? { balance_type: balanceTypeVal } : {}) }),
        ...(balanceTypeVal !== oldBalanceType
          ? {
              description: `Changed balance type of ${leave_code} from ${balanceTypeLabel(oldBalanceType)} to ${balanceTypeLabel(balanceTypeVal)}. Applies to future approvals only; deductions already approved keep their stored hours.`,
            }
          : {}),
      });
      res.json({ id, leave_code, leave_description, leave_hours: hoursVal, balance_type: balanceTypeVal });
    },
  );
});

router.delete("/leave_table/:id", requireAdmin, async (req, res) => {
  const before = await fetchAuditRow("leave_table", req.params.id);
  db.query("DELETE FROM leave_table WHERE id = ?", [req.params.id], (err) => {
    if (err) {
      logAudit({ employeeNumber: getActorEmployeeNumber(req) }, 'Delete Failed', 'leave_table', req.params.id, null);
      return res.status(500).json({ error: "Failed to delete leave type" });
    }
    invalidateBalanceTypeCache();
    logAudit({ employeeNumber: getActorEmployeeNumber(req) }, 'Delete', 'leave_table', req.params.id, null,
      auditDiff('delete', before, null));
    res.json({ message: "Leave type deleted successfully" });
  });
});

// ============================================
// LEAVE ASSIGNMENT
// ============================================
router.get("/leave_assignment", requireAdmin, (req, res) => {
  const query = `
    SELECT la.id, la.employeeNumber, la.leave_code, la.total_hours, la.remaining_hours, la.used_hours,
      la.approve_date AS approved_date, la.carried_forward_hours, la.allocated_hours, la.period_year, la.period_semester,
      COALESCE(la.commuted, 0) AS commuted, la.voided_at,
      lc.commuted_hours, lc.commuted_days, lc.commutation_id,
      lt.leave_description, lt.leave_hours as default_hours,
      p.firstName, p.middleName, p.lastName, p.nameExtension,
      CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension) as fullName
    FROM leave_assignment la
    LEFT JOIN (
      SELECT leave_assignment_id,
             MAX(id) AS commutation_id,
             MAX(commuted_hours) AS commuted_hours,
             MAX(commuted_days) AS commuted_days
      FROM leave_commutation
      WHERE status != 3
      GROUP BY leave_assignment_id
    ) lc ON lc.leave_assignment_id = la.id
    LEFT JOIN leave_table lt ON la.leave_code = lt.leave_code
    LEFT JOIN person_table p ON la.employeeNumber = p.agencyEmployeeNum
    ORDER BY p.lastName, p.firstName, la.leave_code
  `;
  db.query(query, (err, results) => {
    if (err) {
      console.error("[GET /leave_assignment] DB Error:", err.message);
      return res
        .status(500)
        .json({ error: "Failed to fetch leave assignments: " + err.message });
    }
    // Normalize hour fields so frontend receives numeric hour values
    const out = Array.isArray(results) ? results.map(normalizeAssignmentRow) : results;
    res.json(out);
  });
});

router.get("/leave_assignment/employee/:employeeNumber", requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const query = `
    SELECT la.id, la.employeeNumber, la.leave_code, la.total_hours, la.remaining_hours, la.used_hours,
      la.approve_date AS approved_date, la.carried_forward_hours, la.allocated_hours, la.period_year, la.period_semester,
      COALESCE(la.commuted, 0) AS commuted, la.voided_at,
      lc.commuted_hours, lc.commuted_days, lc.commutation_id,
      lt.leave_description,
      (SELECT MAX(le.period_year * 100 + le.period_month) FROM leave_earnings le
        WHERE le.employee_number = la.employeeNumber AND TRIM(le.leave_code) = TRIM(la.leave_code)
          AND le.period_year = la.period_year AND le.period_month IS NOT NULL
          AND le.earn_status = 'approved' AND COALESCE(le.voided, 0) = 0) AS last_earned_period
    FROM leave_assignment la
    LEFT JOIN (
      SELECT leave_assignment_id,
             MAX(id) AS commutation_id,
             MAX(commuted_hours) AS commuted_hours,
             MAX(commuted_days) AS commuted_days
      FROM leave_commutation
      WHERE status != 3
      GROUP BY leave_assignment_id
    ) lc ON lc.leave_assignment_id = la.id
    LEFT JOIN leave_table lt ON la.leave_code = lt.leave_code
    WHERE la.employeeNumber = ?
  `;
  db.query(query, [req.params.employeeNumber], (err, results) => {
    if (err)
      return res
        .status(500)
        .json({ error: "Failed to fetch leave assignments" });
    const out = Array.isArray(results) ? results.map(normalizeAssignmentRow) : results;
    res.json(out);
  });
});

router.get(
  "/leave_assignment/calculate-carryforward/:employeeNumber/:leave_code",
  requireSelfOrAdmin('employeeNumber'),
  async (req, res) => {
    const { employeeNumber, leave_code } = req.params;
    const { period_year, period_month } = req.query;
    const targetYear = period_year ? parseInt(period_year, 10) : new Date().getFullYear();
    const targetMonth =
      period_month != null && String(period_month).trim() !== ""
        ? parseInt(period_month, 10)
        : null;

    try {
      const suggestedCarryForward = await getPriorPeriodCarryForwardHoursForEmployee(
        db,
        employeeNumber,
        leave_code,
        targetYear,
        targetMonth,
      );
      res.json({
        hasHistory: suggestedCarryForward > 0,
        suggestedCarryForward,
        previousPeriod: null,
      });
    } catch (err) {
      console.error("[GET calculate-carryforward]", err.message);
      res.status(500).json({ error: "Failed to calculate carry forward" });
    }
  },
);

router.post("/leave_assignment", requireAdmin, async (req, res) => {
  const {
    employeeNumber,
    leave_code,
    total_hours,
    allocated_hours,
    period_year,
    period_semester,
  } = req.body;

  const currentYear = period_year || new Date().getFullYear();
  const semester = period_semester ?? null;
  const semNum = semester != null && String(semester).trim() !== ""
    ? parseInt(String(semester), 10)
    : null;
  const targetMonth = Number.isFinite(semNum) && semNum > 0 ? semNum : null;

  const queryAsync = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
    });

  try {
    const existing = await queryAsync(
  "SELECT id FROM leave_assignment WHERE employeeNumber = ? AND leave_code = ? AND period_year = ? AND period_semester <=> ? AND voided_at IS NULL",
  [employeeNumber, leave_code, currentYear, semester],
);
if (existing.length > 0) {
  return res.status(400).json({
    error: "This employee already has an assignment for this leave type and period",
  });
}

    const openingBalance = await getPriorPeriodCarryForwardHoursForEmployee(
      db,
      employeeNumber,
      leave_code,
      currentYear,
      targetMonth,
    );

    let clientAllocated = null;
    const hasAllocated =
      allocated_hours !== undefined && allocated_hours !== null && allocated_hours !== "";
    const hasTotal =
      req.body.hasOwnProperty("total_hours") &&
      total_hours !== null &&
      total_hours !== undefined &&
      total_hours !== "";

    if (hasAllocated) {
      clientAllocated = Math.max(0, parseDbHours(allocated_hours));
    } else if (hasTotal) {
      clientAllocated = Math.max(0, parseDbHours(total_hours));
    }

    const fields = await buildNewPeriodAssignmentFields(db, {
      employeeNumber,
      leave_code,
      period_year: currentYear,
      period_semester: semester,
      allocated_hours: clientAllocated ?? openingBalance,
      used_hours: 0,
    });

    const insertResult = await new Promise((resolve, reject) => {
      db.query(
        `INSERT INTO leave_assignment
          (leave_code, employeeNumber, total_hours, remaining_hours, used_hours,
           approve_date, carried_forward_hours, allocated_hours, period_year, period_semester, earning_status)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
        [
          leave_code,
          employeeNumber,
          fields.total_hours,
          fields.remaining_hours,
          fields.used_hours,
          fields.carried_forward_hours,
          fields.allocated_hours,
          currentYear,
          semester,
          fields.earning_status,
        ],
        (err, result) => (err ? reject(err) : resolve(result)),
      );
    });

    const insertedId = insertResult.insertId;
    const actorEmpNum = getActorEmployeeNumber(req, employeeNumber);
    try {
      const [empName, actorName] = await Promise.all([
        getEmployeeFullName(String(employeeNumber)),
        getEmployeeFullName(actorEmpNum),
      ]);
      const ltRows = await queryAsync(
        "SELECT leave_description FROM leave_table WHERE leave_code = ? LIMIT 1",
        [leave_code],
      );
      const leaveDesc = ltRows[0]?.leave_description || leave_code;
      const actorDisplay = formatUserDisplayName(actorEmpNum, actorName);
      const empDisplay = formatUserDisplayName(String(employeeNumber), empName);
      logAudit(
        { employeeNumber: actorEmpNum },
        `Assign Leave - ${leaveDesc} (${fields.allocated_hours} hrs)`,
        "leave_assignment",
        insertedId,
        employeeNumber,
        auditDiff("create", null, {
          leave_code,
          period: `${currentYear}${semester ? ` · ${semester}` : ""}`,
          allocated_hours: fields.allocated_hours,
          carried_forward_hours: fields.carried_forward_hours,
          total_hours: fields.total_hours,
          remaining_hours: fields.remaining_hours,
        }),
      );
      await insertTransactionLog(
        String(employeeNumber),
        `${actorDisplay} assigned ${leaveDesc} (${fields.allocated_hours} hrs) to ${empDisplay}`,
        actorEmpNum,
      );
    } catch (e) {
      console.error("[leave] Assign log error:", e.message);
    }

    emitLeaveChange("leaveAssignmentChanged");
    res.json({
      id: insertedId,
      leave_code,
      employeeNumber,
      total_hours: fields.total_hours,
      remaining_hours: fields.remaining_hours,
      used_hours: fields.used_hours,
      approved_date: null,
      carried_forward_hours: fields.carried_forward_hours,
      allocated_hours: fields.allocated_hours,
      period_year: currentYear,
      period_semester: semester,
      earning_status: fields.earning_status,
    });
  } catch (err) {
    console.error("[POST leave_assignment]", err.message);
    logAudit(
      { employeeNumber: getActorEmployeeNumber(req, employeeNumber) },
      "Assign Leave Failed",
      "leave_assignment",
      null,
      employeeNumber,
    );
    res.status(500).json({ error: "Failed to create leave assignment: " + err.message });
  }
});

/**
 * Month names of `year` already in Payroll Processing for this employee, from `fromMonth` onward.
 * An edit only changes this period and what follows it, never earlier (already closed) months, so
 * a paid month BEFORE the period does not lock it; a paid month in or after it does.
 * Without `fromMonth` the whole year is checked.
 */
const payrollLockedMonthsInYear = (employeeNumber, year, fromMonth = 1) => {
  const y = parseInt(year, 10);
  if (!Number.isFinite(y)) return Promise.resolve([]);
  const from = Math.min(12, Math.max(1, parseInt(fromMonth, 10) || 1));
  return leaveRules.findPayrollLockedMonths(
    employeeNumber,
    Array.from({ length: 13 - from }, (_, i) => `${y}-${String(from + i).padStart(2, "0")}-01`),
  );
};

const payrollLockedAssignmentError = (verb, months) => ({
  code: "PAYROLL_LOCKED",
  payroll_locked_months: months,
  error: `Cannot ${verb}: ${months.join(", ")} is already in Payroll Processing. Remove it there first to change this assignment.`,
});

/** Editing or deleting a leave assignment must say why (kept in the audit log, admin trail and history). */
const MIN_CHANGE_REASON = 5;
const readChangeReason = (req) => {
  const reason = String(req.body?.reason || "").trim().slice(0, 500);
  return reason.length >= MIN_CHANGE_REASON ? reason : null;
};
const REASON_REQUIRED_ERROR = `A reason (at least ${MIN_CHANGE_REASON} characters) is required.`;

router.put("/leave_assignment/:id", requireAdmin, async (req, res) => {
  const { id } = req.params;
  const {
    employeeNumber,
    leave_code,
    allocated_hours,
    period_year,
    period_semester,
  } = req.body;
  // Topping up an existing period is an add, not an edit; every other change needs a reason
  const isAddCredits = req.body?.add_credits === true;
  const changeReason = readChangeReason(req);
  if (!isAddCredits && !changeReason) {
    return res.status(400).json({ error: REASON_REQUIRED_ERROR, code: "REASON_REQUIRED" });
  }

  const queryAsync = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
    });

  try {
    const current = await queryAsync("SELECT * FROM leave_assignment WHERE id = ?", [id]);
    if (!current.length) {
      return res.status(404).json({ error: "Assignment not found" });
    }
    const row = current[0];

    if (isCommutedLocked(row)) {
      return res.status(400).json({ error: "This assignment is commuted and cannot be modified" });
    }

    // Later periods opened from this one's balance; editing it now would leave them out of
    // step. Only the current period can be edited — correct older months there.
    const siblingRows = (await queryAsync(
      `SELECT * FROM leave_assignment WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)`,
      [row.employeeNumber, row.leave_code],
    )).map(normalizeAssignmentRow);
    if (!assertPeriodIsCurrentDisplay(row, siblingRows).ok) {
      return res.status(409).json({
        error: "Previous periods are read-only. Make the correction in the current period.",
        code: "PREVIOUS_PERIOD_READ_ONLY",
      });
    }

    // Payroll already used this year's balance (both the current year and a requested new one)
    const yearsToCheck = [...new Set([row.period_year, period_year].filter((y) => y != null && y !== ""))];
    const lockedMonths = (
      await Promise.all(
        yearsToCheck.map((y) =>
          // the row's own year: from its month on; a requested different year: all of it
          payrollLockedMonthsInYear(row.employeeNumber, y, String(y) === String(row.period_year) ? row.period_semester : 1),
        ),
      )
    ).flat();
    if (lockedMonths.length) {
      return res.status(409).json(payrollLockedAssignmentError("edit this assignment", lockedMonths));
    }

    const newAllocated =
      allocated_hours !== undefined && allocated_hours !== ""
        ? parseDbHours(allocated_hours)
        : parseDbHours(row.allocated_hours);

    const currentUsed = parseDbHours(row.used_hours) || 0;
    const newYear = period_year !== undefined ? period_year : row.period_year;
    const newSemester =
      period_semester !== undefined ? period_semester : row.period_semester;

    let working = {
      ...row,
      employeeNumber: employeeNumber ?? row.employeeNumber,
      leave_code: leave_code ?? row.leave_code,
      allocated_hours: newAllocated,
      used_hours: currentUsed,
      period_year: newYear,
      period_semester: newSemester,
      carried_forward_hours: toNum(row.carried_forward_hours),
    };

    working = await repairPeriodCarryForwardIfEmpty(db, working);
    working.allocated_hours = Math.max(toNum(working.allocated_hours), newAllocated);

    const recomputed = await recomputeAssignmentLedgerFields(db, working, currentUsed);

    await queryAsync(
      `UPDATE leave_assignment SET
         leave_code = ?, employeeNumber = ?, total_hours = ?, remaining_hours = ?,
         used_hours = ?, carried_forward_hours = ?, allocated_hours = ?,
         period_year = ?, period_semester = ?, earning_status = ?
       WHERE id = ?`,
      [
        working.leave_code,
        working.employeeNumber,
        recomputed.total_hours,
        recomputed.remaining_hours,
        recomputed.used_hours,
        recomputed.carried_forward_hours,
        recomputed.allocated_hours,
        newYear,
        newSemester,
        recomputed.earning_status,
        id,
      ],
    );

    const actorEmpNum = getActorEmployeeNumber(req);
try {
      const [empName, actorName] = await Promise.all([
        getEmployeeFullName(String(working.employeeNumber)),
        getEmployeeFullName(actorEmpNum),
      ]);
      const ltRows = await queryAsync(
        "SELECT leave_description FROM leave_table WHERE leave_code = ? LIMIT 1",
        [working.leave_code],
      );
      const leaveDesc = ltRows[0]?.leave_description || working.leave_code;
      const actorDisplay = formatUserDisplayName(actorEmpNum, actorName);
      const empDisplay = formatUserDisplayName(String(working.employeeNumber), empName);

      // Capture before/after for the transaction log
      const beforeRemaining = parseDbHours(row.remaining_hours);
      const afterRemaining = recomputed.remaining_hours;
      const beforeAllocated = parseDbHours(row.allocated_hours);
      const afterAllocated = recomputed.allocated_hours;
      const deltaHrs = afterRemaining - beforeRemaining;
      const sign = deltaHrs >= 0 ? "+" : "−";
      const balanceSuffix = ` Balance updated: ${beforeRemaining.toFixed(3)} hrs → ${afterRemaining.toFixed(3)} hrs (${sign}${Math.abs(deltaHrs).toFixed(3)} hrs).`;

      logAudit(
        { employeeNumber: actorEmpNum },
        `Update Leave Assignment - ${leaveDesc} (${recomputed.allocated_hours} hrs)`,
        "leave_assignment",
        id,
        working.employeeNumber,
        {
          ...auditDiff("update", row, {
            leave_code: working.leave_code,
            employeeNumber: working.employeeNumber,
            total_hours: recomputed.total_hours,
            remaining_hours: recomputed.remaining_hours,
            used_hours: recomputed.used_hours,
            carried_forward_hours: recomputed.carried_forward_hours,
            allocated_hours: recomputed.allocated_hours,
            period_year: newYear,
            period_semester: newSemester,
            earning_status: recomputed.earning_status,
          }),
          remarks: changeReason,
        },
      );
      await insertTransactionLog(
        String(working.employeeNumber),
        `${actorDisplay} updated ${leaveDesc} assignment for ${empDisplay} (allocated: ${beforeAllocated.toFixed(3)} hrs → ${afterAllocated.toFixed(3)} hrs).${balanceSuffix}${changeReason ? ` Reason: ${changeReason}.` : ""}`,
        actorEmpNum,
      );
    } catch (e) {
      console.error("[leave] Update assignment log error:", e.message);
    }

    emitLeaveChange("leaveAssignmentChanged");
    res.json({
      id,
      leave_code: working.leave_code,
      employeeNumber: working.employeeNumber,
      total_hours: recomputed.total_hours,
      remaining_hours: recomputed.remaining_hours,
      used_hours: recomputed.used_hours,
      carried_forward_hours: 0,
      allocated_hours: recomputed.allocated_hours,
      period_year: newYear,
      period_semester: newSemester,
      earning_status: recomputed.earning_status,
    });
  } catch (err) {
    console.error("[PUT leave_assignment]", err.message);
    logAudit(
      { employeeNumber: getActorEmployeeNumber(req) },
      "Update Leave Assignment Failed",
      "leave_assignment",
      id,
      employeeNumber,
    );
    res.status(500).json({ error: "Failed to update leave assignment" });
  }
});

/**
 * Deletes a period. Only its VOIDED ledger lines (already reversed, net zero) go with it:
 * the database ties every ledger line to its period, so they cannot stay behind.
 * Calls done(err, removedVoidedLines). Nothing is deleted if an active line exists.
 */
const deleteAssignmentWithVoidedLines = async (id, done) => {
  let conn;
  let result;
  try {
    conn = await db.promise().getConnection();
    await conn.beginTransaction();
    const [[active]] = await conn.query(
      `SELECT COUNT(*) AS n FROM leave_credit_usage lcu
       JOIN leave_assignment la ON la.id = lcu.leave_assignment_id
         AND la.employeeNumber = lcu.employee_number AND TRIM(la.leave_code) = TRIM(lcu.leave_code)
       WHERE lcu.leave_assignment_id = ? AND lcu.voided_at IS NULL FOR UPDATE`,
      [id],
    );
    if (Number(active.n) > 0) {
      throw Object.assign(new Error("This period still has active deductions."), { code: "HAS_ACTIVE_LINES" });
    }
    const [voided] = await conn.query(
      `SELECT lcu.id, lcu.source_type, lcu.hours_delta, lcu.remarks, lcu.created_at, lcu.voided_at
       FROM leave_credit_usage lcu
       JOIN leave_assignment la ON la.id = lcu.leave_assignment_id
         AND la.employeeNumber = lcu.employee_number AND TRIM(la.leave_code) = TRIM(lcu.leave_code)
       WHERE lcu.leave_assignment_id = ?`,
      [id],
    );
    await conn.query(
      `DELETE lcu FROM leave_credit_usage lcu
       JOIN leave_assignment la ON la.id = lcu.leave_assignment_id
         AND la.employeeNumber = lcu.employee_number AND TRIM(la.leave_code) = TRIM(lcu.leave_code)
       WHERE lcu.leave_assignment_id = ?`,
      [id],
    );
    await conn.query("DELETE FROM leave_assignment WHERE id = ?", [id]);
    await conn.commit();
    result = [null, voided];
  } catch (e) {
    try { if (conn) await conn.rollback(); } catch { /* connection already gone */ }
    result = [e];
  } finally {
    if (conn) conn.release();
  }
  done(...result);
};

router.delete("/leave_assignment/:id", requireAdmin, (req, res) => {
  const actorEmpNum = getActorEmployeeNumber(req);
  const changeReason = readChangeReason(req);
  if (!changeReason) {
    return res.status(400).json({ error: REASON_REQUIRED_ERROR, code: "REASON_REQUIRED" });
  }
  // Fetch first so we have employee info for logging
  db.query(
    `SELECT la.*,
            (SELECT COUNT(*) FROM leave_credit_usage lcu WHERE lcu.leave_assignment_id = la.id AND lcu.employee_number = la.employeeNumber AND TRIM(lcu.leave_code) = TRIM(la.leave_code) AND lcu.voided_at IS NULL) AS ledger_lines,
            (SELECT COUNT(*) FROM leave_earnings le
              WHERE le.employee_number = la.employeeNumber AND TRIM(le.leave_code) = TRIM(la.leave_code)
                AND le.period_year <=> la.period_year
                AND (le.period_month = la.period_semester OR (le.period_month IS NULL AND la.period_semester IS NULL))
                AND le.earn_status = 'approved' AND COALESCE(le.is_applied, 0) = 1
                AND COALESCE(le.voided, 0) = 0) AS applied_earnings
     FROM leave_assignment la WHERE la.id = ?`,
    [req.params.id],
    (fetchErr, rows) => {
      if (fetchErr) return res.status(500).json({ error: "Failed to load leave assignment" });
      const targetRecord = rows && rows[0] ? rows[0] : null;
      if (!targetRecord) return res.status(404).json({ error: "Leave assignment not found" });
      if (Number(targetRecord.ledger_lines) > 0 || Number(targetRecord.applied_earnings) > 0) {
        return res.status(409).json({
          error: "This period still has active deductions or earnings. Void or reverse them first, or void the period instead so its history is kept.",
          code: "HAS_LEDGER_HISTORY",
        });
      }
      payrollLockedMonthsInYear(targetRecord.employeeNumber, targetRecord.period_year, targetRecord.period_semester)
        .then((lockedMonths) => {
          if (lockedMonths.length) {
            return res.status(409).json(payrollLockedAssignmentError("delete this assignment", lockedMonths));
          }
          deleteAssignment();
        })
        .catch((e) => res.status(500).json({ error: e.message || "Failed to check the payroll lock" }));

      const deleteAssignment = () => deleteAssignmentWithVoidedLines(
        req.params.id,
        (err, removedVoided = []) => {
          if (err && err.code === "HAS_ACTIVE_LINES") {
            return res.status(409).json({
              error: "This period still has active deductions or earnings. Void or reverse them first, or void the period instead so its history is kept.",
              code: "HAS_LEDGER_HISTORY",
            });
          }
          if (err) {
            if (targetRecord) logAudit({ employeeNumber: actorEmpNum }, 'Delete Leave Assignment Failed', 'leave_assignment', req.params.id, targetRecord.employeeNumber);
            return res
              .status(500)
              .json({ error: "Failed to delete leave assignment" });
          }
          if (targetRecord) {
            (async () => {
              try {
                const [empName, actorName] = await Promise.all([
                  getEmployeeFullName(String(targetRecord.employeeNumber)),
                  getEmployeeFullName(actorEmpNum),
                ]);
                const leaveDesc = await new Promise(resolve =>
                  db.query('SELECT leave_description FROM leave_table WHERE leave_code = ? LIMIT 1', [targetRecord.leave_code], (e, r) =>
                    resolve((r && r[0] && r[0].leave_description) || targetRecord.leave_code)
                  )
                );
                const actorDisplay = formatUserDisplayName(actorEmpNum, actorName);
                const empDisplay = formatUserDisplayName(String(targetRecord.employeeNumber), empName);
                logAudit({ employeeNumber: actorEmpNum }, `Delete Leave Assignment - ${leaveDesc}`, 'leave_assignment', req.params.id, targetRecord.employeeNumber,
                  { ...auditDiff('delete', targetRecord, null, { skip: ['ledger_lines', 'applied_earnings'] }), removed_voided_ledger_lines: removedVoided, remarks: changeReason });
                // The voided lines went with the period, so what they were stays on record here
                const voidedNote = removedVoided.length
                  ? ` (${removedVoided.length} already-voided ledger line(s) were removed with it: ${removedVoided
                      .map((l) => `${l.source_type} ${Number(l.hours_delta)} h`).join(', ')})`
                  : '';
                await insertTransactionLog(String(targetRecord.employeeNumber), `${actorDisplay} deleted ${leaveDesc} assignment for ${empDisplay}${voidedNote}. Reason: ${changeReason}.`, actorEmpNum);
              } catch (e) { console.error('[leave] Delete assignment log error:', e.message); }
            })();
          }
          emitLeaveChange("leaveAssignmentChanged");
          res.json({ message: "Leave assignment deleted successfully" });
        },
      );
    },
  );
});

// ─── GET /leave_assignment/period-history ─────────────────────────────────────
router.get("/leave_assignment/period-history", requireAdmin, async (req, res) => {
  const emp = String(req.query.employeeNumber || "").trim();
  const leaveCode = String(req.query.leave_code || "").trim();
  const py = req.query.period_year;
  const semRaw = req.query.period_semester ?? req.query.period_month;

  if (!emp || !leaveCode || py == null || String(py).trim() === "") {
    return res.status(400).json({ error: "employeeNumber, leave_code, and period_year are required" });
  }

  const sem =
    semRaw != null && String(semRaw).trim() !== ""
      ? (/^\d+$/.test(String(semRaw).trim()) ? parseInt(String(semRaw), 10) : semRaw)
      : null;

  try {
    const history = await loadLeavePeriodHistoryAsync(db, emp, leaveCode, py, sem);
    res.json(history);
  } catch (e) {
    console.error("[leave] period-history:", e.message);
    res.status(500).json({ error: e.message || "Failed to load period transaction record" });
  }
});

// ─── DELETE /leave_assignment/:id/void-period ───────────────────────────────
// Roll back attendance deductions (absence / tardiness / half-day) and earnings for this leave
// type and year; the assignment and approved leave requests / commutations are kept.
const voidPeriodHandler = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid id" });
  }

  const queryAsync = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
    });

  try {
    const seedRows = await queryAsync("SELECT * FROM leave_assignment WHERE id = ? LIMIT 1", [id]);
    const seed = seedRows[0];
    if (!seed) {
      return res.status(404).json({ error: "Leave assignment period not found" });
    }

    let rec = seed.voided_at ? null : seed;
    if (!rec) {
      const latestRows = await queryAsync(
        `SELECT * FROM leave_assignment
         WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)
           AND period_year <=> ? AND period_semester <=> ?
         ORDER BY id DESC LIMIT 1`,
        [seed.employeeNumber, seed.leave_code, seed.period_year, seed.period_semester],
      );
      if (latestRows[0] && !latestRows[0].voided_at) rec = latestRows[0];
    }
    if (!rec) {
      return res.status(404).json({ error: "Period not found or already voided" });
    }

    if (isCommutedLocked(rec)) {
      return res.status(400).json({ error: "Cannot void a commuted period" });
    }
    if (isPeriodVoided(rec)) {
      return res.status(400).json({ error: "Period is already voided" });
    }

    const allRows = (await queryAsync(
      `SELECT * FROM leave_assignment WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)`,
      [rec.employeeNumber, rec.leave_code],
    )).map(normalizeAssignmentRow);

    const currentCheck = assertPeriodIsCurrentDisplay(rec, allRows);
    if (!currentCheck.ok) {
      return res.status(400).json({ error: currentCheck.error });
    }

    const voidId = rec.id;
    const emp = String(rec.employeeNumber || "").trim();
    const leaveCode = String(rec.leave_code || "").trim();
    const py = rec.period_year;
    const sem = rec.period_semester ?? rec.period_month;
    const beforeRemaining = toNum(rec.remaining_hours);
    const actorEmpNum = getActorEmployeeNumber(req);

    // Rollback-only void: undo the attendance deductions (absence / tardiness / half-day) and the
    // earnings for this leave type and year, and keep the assignment itself. Leave requests,
    // commutations and legacy opening lines stay, so the balance returns to what HR assigned
    // minus any approved leave actually taken.
    const KEPT_LEDGER_SOURCES = ["leave_request", "commutation", "legacy_opening"];
    const periodRank = (r) => {
      const s = r.period_semester ?? r.period_month;
      return s == null || String(s).trim() === "" ? 0 : parseInt(s, 10) || 0;
    };

    // Payroll lock: refuse when any month this rollback touches is already in Payroll Processing
    // (same rule the Leave Assignment and Abstract screens show). Months come from the deduction
    // lines, earnings and half-day decisions that would be rolled back.
    {
      const monthRows = await queryAsync(
        `SELECT DISTINCT m FROM (
           SELECT lcu.period_month AS m FROM leave_credit_usage lcu
             JOIN leave_assignment la ON la.id = lcu.leave_assignment_id
            WHERE la.employeeNumber = ? AND TRIM(la.leave_code) = TRIM(?) AND la.period_year <=> ?
              AND la.voided_at IS NULL AND lcu.voided_at IS NULL
              AND LOWER(lcu.source_type) NOT IN ('leave_request','commutation','legacy_opening')
           UNION
           SELECT period_month FROM leave_earnings
            WHERE employee_number = ? AND TRIM(leave_code) = TRIM(?) AND period_year <=> ?
              AND voided_at IS NULL AND earn_status IN ('approved','pending')
           UNION
           SELECT MONTH(leave_date) FROM deduction_decision_log
            WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?) AND YEAR(leave_date) = ?
              AND decision_source = 'half_day_policy_manual_apply' AND decision IN ('accepted','overridden')
         ) t WHERE m BETWEEN 1 AND 12`,
        [emp, leaveCode, py, emp, leaveCode, py, emp, leaveCode, py],
      );
      const months = monthRows.map((r) => parseInt(r.m, 10)).filter((m) => Number.isFinite(m));
      if (months.length) {
        const bounds = months.map((m) => {
          const mm = String(m).padStart(2, "0");
          return [`${py}-${mm}-01`, `${py}-${mm}-${String(new Date(py, m, 0).getDate()).padStart(2, "0")}`];
        });
        const locked = await queryAsync(
          `SELECT startDate FROM payroll_processing
            WHERE TRIM(CAST(employeeNumber AS CHAR)) IN (?, ?)
              AND (${bounds.map(() => "(LEFT(startDate,10) = ? AND LEFT(endDate,10) = ?)").join(" OR ")})`,
          [emp, emp.replace(/^0+/, "") || emp, ...bounds.flat()],
        );
        if (locked.length) {
          const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
          const names = [...new Set(locked.map((l) => MONTHS[parseInt(String(l.startDate).slice(5, 7), 10) - 1]).filter(Boolean))];
          return res.status(409).json({
            code: "PAYROLL_LOCKED",
            error: `Cannot void: ${names.join(", ")} ${py} is already in Payroll Processing. Remove it there first.`,
          });
        }
      }
    }

    // Salary deductions of the year (charged to this balance, and the generic "charged to salary" ones)
    // go with the rollback too; payroll must not have used them yet. Checked before anything changes.
    try {
      await salaryShortfallVoid.assertNotLocked(emp, py, [leaveCode]);
    } catch (se) {
      return res.status(se.status || 500).json({ error: se.message, code: se.code || "SALARY_VOID_FAILED" });
    }

    // Borrowed credits of this type and year go with the rollback: repayments are given back and the
    // covered attendance lines removed, before the ledger below is rebuilt.
    let borrowsVoided = [];
    try {
      borrowsVoided = await leaveBorrow.voidBorrowsForYear(
        emp,
        leaveCode,
        py,
        `Leave year rollback ${py}: ${String(req.body?.reason || "").trim() || "no reason given"}`,
        actorEmpNum,
      );
    } catch (be) {
      return res.status(be.status || 500).json({ error: be.message || "Could not void the borrowed credits", code: be.code || "BORROW_VOID_FAILED" });
    }

    // The salary deductions: marked voided (not deleted), logged to the audit log and the transaction history
    let salaryVoided = [];
    try {
      salaryVoided = await salaryShortfallVoid.voidForYear({
        employeeNumber: emp,
        year: py,
        types: [leaveCode],
        reason: String(req.body?.reason || "").trim() || `Leave year rollback ${py}`,
        actor: actorEmpNum,
      });
    } catch (se) {
      return res.status(se.status || 500).json({ error: se.message || "Could not void the salary deductions", code: se.code || "SALARY_VOID_FAILED" });
    }

    let summary;
    const conn = await getPromiseConnection();
    try {
      await conn.beginTransaction();

      const [chainRaw] = await conn.execute(
        `SELECT * FROM leave_assignment
         WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)
           AND period_year <=> ? AND voided_at IS NULL
         FOR UPDATE`,
        [emp, leaveCode, py],
      );
      // Oldest period first (annual row before monthly rows), then by id.
      const chain = [...chainRaw].sort((a, b) => periodRank(a) - periodRank(b) || a.id - b.id);
      if (!chain.some((r) => r.id === voidId)) {
        await conn.rollback();
        return res.status(409).json({ error: "Period changed while voiding; reload and try again." });
      }
      const chainIds = chain.map((r) => r.id);
      const ph = (arr) => arr.map(() => "?").join(",");

      // 1) Attendance deduction ledger lines.
      const [usageRows] = await conn.execute(
        `SELECT id, hours_delta FROM leave_credit_usage
         WHERE leave_assignment_id IN (${ph(chainIds)}) AND voided_at IS NULL
           AND LOWER(source_type) NOT IN (${ph(KEPT_LEDGER_SOURCES)})`,
        [...chainIds, ...KEPT_LEDGER_SOURCES],
      );
      const usageIds = usageRows.map((r) => r.id);
      if (usageIds.length) {
        await conn.execute(
          `UPDATE leave_credit_usage SET voided_at = NOW() WHERE id IN (${ph(usageIds)})`,
          usageIds,
        );
      }

      // 2) Earnings (positive earned/adjustments and the negative deduction entries).
      const [earnRows] = await conn.execute(
        `SELECT * FROM leave_earnings
         WHERE employee_number = ? AND TRIM(leave_code) = TRIM(?) AND period_year <=> ?
           AND voided_at IS NULL AND earn_status IN ('approved','pending')
         FOR UPDATE`,
        [emp, leaveCode, py],
      );
      const earningIds = earnRows.map((r) => r.id);
      // Late earnings carried into periods outside this chain (e.g. next year): take them back.
      for (const er of earnRows) {
        await reverseLateEarningCarry(conn, er, { skipIds: chainIds });
      }
      if (earningIds.length) {
        await conn.execute(
          `UPDATE leave_earnings SET voided_at = NOW(), voided = 1, is_applied = 0 WHERE id IN (${ph(earningIds)})`,
          earningIds,
        );
      }

      // 3) Half-day decisions charged to this leave: reopen those dates for deduction.
      const [ddlRows] = await conn.execute(
        `SELECT id FROM deduction_decision_log
         WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)
           AND decision_source = 'half_day_policy_manual_apply'
           AND decision IN ('accepted','overridden')
           AND YEAR(leave_date) = ?
         FOR UPDATE`,
        [emp, leaveCode, py],
      );
      const decisionIds = ddlRows.map((r) => r.id);
      if (decisionIds.length) {
        await conn.execute(
          `UPDATE deduction_decision_log
           SET decision = 'voided',
               override_reason = CONCAT_WS(' | ', NULLIF(override_reason, ''), ?)
           WHERE id IN (${ph(decisionIds)})`,
          [`Rolled back by leave void (${actorEmpNum}, ${new Date().toISOString().slice(0, 10)})`, ...decisionIds],
        );
      }

      // 4) Derived rows that pointed at what was rolled back (attendance coverage, salary shortfall).
      const sourceKeys = [
        ...usageIds.map((i) => `LEAVE_CREDIT_USAGE:${i}`),
        ...earningIds.map((i) => `LEAVE_EARNING:${i}`),
        ...decisionIds.map((i) => `HALF_DAY_DDL:${i}`),
      ];
      let attendanceRemoved = 0;
      if (sourceKeys.length) {
        const [r] = await conn.execute(
          `DELETE FROM attendance_result
           WHERE source_key IN (${ph(sourceKeys)})
              ${earningIds.length ? `OR leave_earning_id IN (${ph(earningIds)})` : ""}`,
          [...sourceKeys, ...earningIds],
        );
        attendanceRemoved = r.affectedRows || 0;
      }
      // Every attendance deduction on this leave type for the year is now rolled back, so any
      // remaining coverage row for it is stale (e.g. pointing at a rejected earning or a deleted
      // decision). Keep only rows tied to ledger lines that are still active (leave requests).
      const [keptUsage] = await conn.execute(
        `SELECT id FROM leave_credit_usage WHERE leave_assignment_id IN (${ph(chainIds)}) AND voided_at IS NULL`,
        chainIds,
      );
      const keptKeys = keptUsage.map((r) => `LEAVE_CREDIT_USAGE:${r.id}`);
      const [stale] = await conn.execute(
        `DELETE FROM attendance_result
         WHERE TRIM(CAST(employee_number AS CHAR)) = ? AND TRIM(leave_used) = TRIM(?) AND YEAR(result_date) = ?
           AND (source_key LIKE 'LEAVE_EARNING:%' OR source_key LIKE 'HALF_DAY_DDL:%' OR source_key LIKE 'LEAVE_CREDIT_USAGE:%')
           ${keptKeys.length ? `AND source_key NOT IN (${ph(keptKeys)})` : ""}`,
        [emp, leaveCode, py, ...keptKeys],
      );
      attendanceRemoved += stale.affectedRows || 0;
      let shortfallRemoved = 0;
      if (earningIds.length) {
        const [r] = await conn.execute(
          `DELETE FROM leave_salary_shortfall WHERE leave_earning_id IN (${ph(earningIds)})`,
          earningIds,
        );
        shortfallRemoved = r.affectedRows || 0;
      }

      // 5) Rebuild the balances down the chain. Carry-forward rows (allocated == carried) were
      //    snapshots of the prior period's remaining, so re-base them on the refreshed prior row.
      let prevRemaining = null;
      for (const row of chain) {
        const alloc = toNum(row.allocated_hours);
        const carried = toNum(row.carried_forward_hours);
        if (prevRemaining != null && carried > 0 && Math.abs(alloc - carried) < 1e-6) {
          await conn.execute(
            `UPDATE leave_assignment SET allocated_hours = ?, carried_forward_hours = ? WHERE id = ?`,
            [prevRemaining, prevRemaining, row.id],
          );
        }
        const refreshed = await refreshLeaveAssignmentCacheFromLedger(conn, row.id);
        if (refreshed && !refreshed.skipped) prevRemaining = refreshed.remaining;
      }

      const [[after]] = await conn.execute(
        `SELECT remaining_hours FROM leave_assignment WHERE id = ?`,
        [voidId],
      );
      summary = {
        // Hours put back by reversing deductions, and approved earned hours cancelled
        // Net: a line that already gave hours back (+) offsets its deduction (−)
        restoredHours: Math.max(0, -usageRows.reduce((s, r) => s + toNum(r.hours_delta), 0)),
        cancelledEarnedHours: earnRows
          .filter((r) => r.earn_status === "approved" && toNum(r.earned_hours) > 0)
          .reduce((s, r) => s + toNum(r.earned_hours), 0),
        ledgerLines: usageIds.length,
        earnings: earningIds.length,
        halfDays: decisionIds.length,
        attendanceRemoved,
        shortfallRemoved,
        remainingAfter: toNum(after?.remaining_hours),
      };

      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }

    try {
      const [empName, actorName, leaveDesc] = await Promise.all([
        getEmployeeFullName(emp),
        getEmployeeFullName(actorEmpNum),
        new Promise((resolve) =>
          db.query(
            "SELECT leave_description FROM leave_table WHERE leave_code = ? LIMIT 1",
            [leaveCode],
            (e, r) => resolve((r && r[0] && r[0].leave_description) || leaveCode),
          ),
        ),
      ]);
      const actorDisplay = formatUserDisplayName(actorEmpNum, actorName);
      const empDisplay = formatUserDisplayName(emp, empName);
      const periodLbl = `${py}${sem != null ? ` / ${sem}` : ""}`;
      // Reason typed in the Void dialog (Abstract); plain text, capped
      const voidReason = String(req.body?.reason || "").trim().slice(0, 500) || null;
      // "30.464 hrs (3.808 days)" — 8 hrs = 1 day (CSC)
      const { hoursPerDay: voidDayLen } = await resolveLeaveDayHours(emp, null, leaveCode);
      const hd = (h) => `${toNum(h).toFixed(3)} hrs (${(toNum(h) / voidDayLen).toFixed(3)} days)`;
      const creditLbl = `${leaveDesc} (${leaveCode})`;
      const description =
        `Reversed ${py} ${creditLbl} deductions and earnings: ` +
        `${summary.restoredHours > 0 ? `${hd(summary.restoredHours)} of deductions restored to ${leaveCode}` : "no deductions to restore"}` +
        `${summary.cancelledEarnedHours > 0 ? `; ${hd(summary.cancelledEarnedHours)} of earned ${leaveCode} cancelled` : ""}`;
      logAudit(
        { employeeNumber: actorEmpNum },
        `Reversed deductions & earnings - ${creditLbl}`,
        "leave_assignment",
        voidId,
        emp,
        {
          // An update of the leave card, not a deletion (entries stay, marked reversed)
          operation: "update",
          description,
          amount_label: [
            summary.restoredHours > 0 ? `+${hd(summary.restoredHours)} restored` : null,
            summary.cancelledEarnedHours > 0 ? `−${hd(summary.cancelledEarnedHours)} cancelled` : null,
          ].filter(Boolean).join(" · ") || "none",
          balance_label: `${beforeRemaining.toFixed(3)} → ${summary.remainingAfter.toFixed(3)} hrs`,
          remarks: voidReason,
          period: periodLbl,
          changes: [
            { field: "remaining_hours", label: `${creditLbl} balance (hrs)`, old: beforeRemaining.toFixed(3), new: summary.remainingAfter.toFixed(3) },
            { field: "ledger", label: "Deductions reversed (credits restored)", old: null, new: `${summary.ledgerLines} · ${hd(summary.restoredHours)}` },
            { field: "earnings", label: "Earned credits cancelled", old: null, new: `${summary.earnings} · ${hd(summary.cancelledEarnedHours)}` },
            { field: "half_days", label: "Half-day charges reversed", old: null, new: String(summary.halfDays) },
            { field: "attendance", label: "Attendance results cleared", old: null, new: String(summary.attendanceRemoved) },
            { field: "shortfall", label: "Salary shortfalls cleared", old: null, new: String(summary.shortfallRemoved) },
          ],
        },
      );
      await insertTransactionLog(
        String(emp),
        `${actorDisplay} updated ${empDisplay}'s leave credits: ${description}. ` +
          `${summary.ledgerLines} deduction line(s), ${summary.earnings} earning(s) and ${summary.halfDays} half-day charge(s) reversed; ` +
          `${summary.attendanceRemoved} attendance result(s) and ${summary.shortfallRemoved} salary shortfall(s) cleared. ` +
          `Remaining ${beforeRemaining.toFixed(3)} → ${summary.remainingAfter.toFixed(3)} hrs.` +
          `${voidReason ? ` Reason: ${voidReason}.` : ""}`,
        actorEmpNum,
      );
    } catch (e) {
      console.error("[leave] void-period audit:", e.message);
    }

    emitLeaveChange("leaveAssignmentChanged");
    res.json({
      message: "Deductions and earnings rolled back",
      id: voidId,
      borrows_voided: borrowsVoided.length,
      salary_deductions_voided: salaryVoided.length,
      employeeNumber: emp,
      leave_code: leaveCode,
      ...summary,
    });
  } catch (e) {
    console.error("[leave] void-period:", e.message);
    res.status(500).json({ error: e.message || "Failed to void period" });
  }
};
router.delete("/leave_assignment/:id/void-period", requireAdmin, voidPeriodHandler);

// ─── POST /leave_assignment/void-line ───────────────────────────────────────
// Void ONE deduction line of the current period's ledger (half-day policy, tardiness, attendance
// adjustment). The line stays listed as voided, the credits go back to the balance, and the rows
// derived from it (half-day decision, attendance result) are reopened. Earnings are voided from
// Earnings Management; leave requests are cancelled from Leave Requests.
const VOIDABLE_LINE_SOURCES = ["HALF_DAY_POLICY", "TARDINESS_DEDUCTION", "ATTENDANCE", "LEAVE_EARNING"];
router.post("/leave_assignment/void-line", requireAdmin, async (req, res) => {
  const usageId = parseInt(req.body?.usage_id, 10);
  const reason = String(req.body?.reason || "").trim().slice(0, 500);
  if (!Number.isFinite(usageId) || usageId <= 0) {
    return res.status(400).json({ error: "usage_id is required" });
  }
  if (reason.length < 5) {
    return res.status(400).json({ error: "A reason of at least 5 characters is required to void a deduction." });
  }

  const queryAsync = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
    });
  const actorEmpNum = getActorEmployeeNumber(req);

  try {
    const [seed] = await queryAsync("SELECT * FROM leave_credit_usage WHERE id = ? LIMIT 1", [usageId]);
    if (!seed) return res.status(404).json({ error: "Deduction line not found" });
    const emp = String(seed.employee_number || "").trim();
    const leaveCode = String(seed.leave_code || "").trim();

    // Approved leave request: void = cancel the approval, credits go back (same as Leave Requests)
    if (String(seed.source_type || "").toUpperCase() === "LEAVE_REQUEST") {
      if (seed.voided_at || toNum(seed.hours_delta) >= 0) {
        throw new LeaveRuleError(409, "ALREADY_VOIDED", "This deduction is already voided.");
      }
      const [reqRow] = await queryAsync("SELECT id, leave_date, status FROM leave_request WHERE id = ? LIMIT 1", [seed.source_id]);
      if (!reqRow || Number(reqRow.status) !== 2) {
        throw new LeaveRuleError(409, "NOT_VOIDABLE", "This leave request is no longer approved.");
      }
      await leaveRules.assertNotPayrollLocked(emp, [String(reqRow.leave_date).slice(0, 10)], "void this leave request");
      const tr = await transitionLeaveRequest({
        req,
        requestId: Number(reqRow.id),
        newStatus: 4,
        actorEmployeeNumber: actorEmpNum,
        isAdmin: true,
        reversalInput: { reason: `Leave request voided · ${reason}`, metadata: { source: "leave_assignment_void", void_reason: reason } },
      });
      await runLeaveTransitionSideEffects({ result: tr, actorEmployeeNumber: actorEmpNum, mode: "single" });
      emitLeaveChange("leaveRequestChanged");
      emitLeaveChange("leaveAssignmentChanged");
      return res.json({ message: "Leave request voided and credits restored", usage_id: usageId, employeeNumber: emp, leave_code: leaveCode, restored: tr?.restored ?? 0 });
    }

    const result = await withNamedLock(`halfday:${emp}`, async () => {
      const [line] = await queryAsync("SELECT * FROM leave_credit_usage WHERE id = ? LIMIT 1", [usageId]);
      if (!line || line.voided_at) {
        throw new LeaveRuleError(409, "ALREADY_VOIDED", "This deduction is already voided.");
      }
      const source = String(line.source_type || "").toUpperCase();
      if (!VOIDABLE_LINE_SOURCES.includes(source) || toNum(line.hours_delta) >= 0) {
        throw new LeaveRuleError(400, "NOT_VOIDABLE", "Only half-day, absence, tardiness and attendance deductions can be voided here. Cancel leave requests from Leave Requests and void earned credits from Earnings Management.");
      }
      // Absence / tardiness offsets are negative earnings: the earning goes with the ledger line
      let earning = null;
      if (source === "LEAVE_EARNING") {
        [earning] = await queryAsync("SELECT * FROM leave_earnings WHERE id = ? LIMIT 1", [line.source_id]);
        if (!earning || toNum(earning.earned_hours) >= 0 || earning.earn_status !== "approved") {
          throw new LeaveRuleError(400, "NOT_VOIDABLE", "This line is not a voidable deduction.");
        }
        if (earning.voided_at || Number(earning.voided) === 1) {
          throw new LeaveRuleError(409, "ALREADY_VOIDED", "This deduction is already voided.");
        }
      }

      const [rec] = await queryAsync("SELECT * FROM leave_assignment WHERE id = ? LIMIT 1", [line.leave_assignment_id]);
      if (!rec || isPeriodVoided(rec)) throw new LeaveRuleError(400, "PERIOD_VOIDED", "This period is voided.");
      if (isCommutedLocked(rec)) throw new LeaveRuleError(400, "PERIOD_COMMUTED", "Cannot void a deduction of a commuted period.");
      const allRows = (await queryAsync(
        `SELECT * FROM leave_assignment WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)`,
        [rec.employeeNumber, rec.leave_code],
      )).map(normalizeAssignmentRow);
      const currentCheck = assertPeriodIsCurrentDisplay(rec, allRows);
      if (!currentCheck.ok) throw new LeaveRuleError(400, "NOT_CURRENT_PERIOD", currentCheck.error);

      let meta = {};
      try { meta = line.metadata ? (typeof line.metadata === "object" ? line.metadata : JSON.parse(line.metadata)) : {}; } catch (_e) { meta = {}; }
      const leaveDate = /^\d{4}-\d{2}-\d{2}/.test(String(meta.leave_date || "")) ? String(meta.leave_date).slice(0, 10) : null;

      // Payroll lock: the month the deduction belongs to must not be in Payroll Processing yet
      const year = parseInt(leaveDate ? leaveDate.slice(0, 4) : (earning ? earning.period_year : (line.period_year ?? rec.period_year)), 10);
      const month = parseInt(leaveDate ? leaveDate.slice(5, 7) : (earning ? earning.period_month : line.period_month), 10);
      if (Number.isFinite(year) && month >= 1 && month <= 12) {
        const mm = String(month).padStart(2, "0");
        const start = `${year}-${mm}-01`;
        const end = `${year}-${mm}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
        const locked = await queryAsync(
          `SELECT startDate FROM payroll_processing
            WHERE TRIM(CAST(employeeNumber AS CHAR)) IN (?, ?)
              AND LEFT(startDate,10) = ? AND LEFT(endDate,10) = ? LIMIT 1`,
          [emp, emp.replace(/^0+/, "") || emp, start, end],
        );
        if (locked.length) {
          const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
          throw new LeaveRuleError(409, "PAYROLL_LOCKED", `Cannot void: ${MONTHS[month - 1]} ${year} is already in Payroll Processing. Remove it there first.`);
        }
      }

      const conn = await getPromiseConnection();
      let summary;
      try {
        await conn.beginTransaction();
        const [[locked]] = await conn.execute(`SELECT remaining_hours, used_hours FROM leave_assignment WHERE id = ? FOR UPDATE`, [rec.id]);
        const beforeRemaining = parseDbHours(locked.remaining_hours);
        const hours = -toNum(line.hours_delta);

        const [upd] = await conn.execute(
          `UPDATE leave_credit_usage SET voided_at = NOW(), metadata = ? WHERE id = ? AND voided_at IS NULL`,
          [JSON.stringify({ ...meta, void: { by: actorEmpNum, at: new Date().toISOString(), reason } }), usageId],
        );
        if (!upd.affectedRows) throw new LeaveRuleError(409, "ALREADY_VOIDED", "This deduction is already voided.");

        // Half-day: reopen the date for deduction
        let decisionId = null;
        if (source === "HALF_DAY_POLICY" && leaveDate) {
          const [ddl] = await conn.execute(
            `SELECT id FROM deduction_decision_log
             WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?) AND DATE(leave_date) = ?
               AND decision_source = 'half_day_policy_manual_apply' AND decision IN ('accepted','overridden')
             ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [emp, leaveCode, leaveDate],
          );
          decisionId = ddl[0]?.id ?? null;
          if (decisionId) {
            await conn.execute(
              `UPDATE deduction_decision_log
               SET decision = 'voided', override_reason = CONCAT_WS(' | ', NULLIF(override_reason, ''), ?)
               WHERE id = ?`,
              [`Voided (${actorEmpNum}, ${new Date().toISOString().slice(0, 10)}): ${reason}`, decisionId],
            );
          }
        }
        let shortfallRemoved = 0;
        if (earning) {
          await conn.execute(
            `UPDATE leave_earnings SET voided_at = NOW(), voided = 1, is_applied = 0, void_reason = ?, voided_by = ? WHERE id = ? AND voided_at IS NULL`,
            [reason, String(actorEmpNum || ""), earning.id],
          );
          const [sf] = await conn.execute(`DELETE FROM leave_salary_shortfall WHERE leave_earning_id = ?`, [earning.id]);
          shortfallRemoved = sf.affectedRows || 0;
        }
        const keys = [
          `LEAVE_CREDIT_USAGE:${usageId}`,
          ...(decisionId ? [`HALF_DAY_DDL:${decisionId}`] : []),
          ...(earning ? [`LEAVE_EARNING:${earning.id}`] : []),
        ];
        const [ar] = await conn.execute(
          `DELETE FROM attendance_result WHERE source_key IN (${keys.map(() => "?").join(",")})`,
          keys,
        );

        const refreshed = await refreshLeaveAssignmentCacheFromLedger(conn, rec.id);
        summary = {
          hours,
          beforeRemaining,
          remainingAfter: toNum(refreshed?.remaining),
          decisionId,
          attendanceRemoved: ar.affectedRows || 0,
          shortfallRemoved,
          earningId: earning ? earning.id : null,
          leaveDate,
          assignmentId: rec.id,
          periodYear: rec.period_year,
          periodSem: rec.period_semester ?? rec.period_month,
          label: line.remarks || null,
        };
        await conn.commit();
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }
      return summary;
    });

    // Audit log + admin action trail (logAudit), and the employee's transaction history
    try {
      const [empName, actorName, leaveDesc, { hoursPerDay }] = await Promise.all([
        getEmployeeFullName(emp),
        getEmployeeFullName(actorEmpNum),
        queryAsync("SELECT leave_description FROM leave_table WHERE leave_code = ? LIMIT 1", [leaveCode])
          .then((r) => (r[0] && r[0].leave_description) || leaveCode).catch(() => leaveCode),
        resolveLeaveDayHours(emp, null, leaveCode),
      ]);
      const actorDisplay = formatUserDisplayName(actorEmpNum, actorName);
      const empDisplay = formatUserDisplayName(emp, empName);
      const hd = (h) => `${toNum(h).toFixed(3)} hrs (${(toNum(h) / hoursPerDay).toFixed(3)} days)`;
      const creditLbl = `${leaveDesc} (${leaveCode})`;
      const what = result.label ? `"${result.label}"` : "deduction";
      const description = `Voided ${what} on ${creditLbl}${result.leaveDate ? ` for ${result.leaveDate}` : ""}: ${hd(result.hours)} restored`;
      logAudit(
        { employeeNumber: actorEmpNum },
        `Voided deduction - ${creditLbl}`,
        "leave_assignment",
        result.assignmentId,
        emp,
        {
          operation: "update",
          description,
          amount_label: `+${hd(result.hours)} restored`,
          balance_label: `${result.beforeRemaining.toFixed(3)} → ${result.remainingAfter.toFixed(3)} hrs`,
          remarks: reason,
          period: `${result.periodYear}${result.periodSem != null ? ` / ${result.periodSem}` : ""}`,
          changes: [
            { field: "remaining_hours", label: `${creditLbl} balance (hrs)`, old: result.beforeRemaining.toFixed(3), new: result.remainingAfter.toFixed(3) },
            { field: "ledger", label: "Deduction voided (credits restored)", old: `#${usageId} · ${hd(result.hours)}`, new: "voided" },
            ...(result.decisionId ? [{ field: "half_day", label: "Half-day charge reopened", old: `decision #${result.decisionId}`, new: "voided" }] : []),
            ...(result.earningId ? [{ field: "earning", label: "Absence/tardiness deduction entry voided", old: `earning #${result.earningId}`, new: "voided" }] : []),
            { field: "attendance", label: "Attendance results cleared", old: null, new: String(result.attendanceRemoved) },
            ...(result.shortfallRemoved ? [{ field: "shortfall", label: "Salary shortfalls cleared", old: null, new: String(result.shortfallRemoved) }] : []),
          ],
        },
      );
      await insertTransactionLog(
        emp,
        `${actorDisplay} voided a ${creditLbl} deduction for ${empDisplay}: ${description}. ` +
          `Remaining ${result.beforeRemaining.toFixed(3)} → ${result.remainingAfter.toFixed(3)} hrs. Reason: ${reason}.`,
        actorEmpNum,
      );
    } catch (e) {
      console.error("[leave] void-line audit:", e.message);
    }

    emitLeaveChange("leaveAssignmentChanged");
    res.json({ message: "Deduction voided and credits restored", usage_id: usageId, employeeNumber: emp, leave_code: leaveCode, ...result });
  } catch (e) {
    sendLeaveError(res, e, "Failed to void the deduction");
  }
});

// ─── POST /leave_assignment/void-rollback ───────────────────────────────────
// Same rollback as Void in Leave Assignment, addressed by employee + leave type + year
// (used by the Abstract tab). Resolves the leave type's current period and voids that.
router.post("/leave_assignment/void-rollback", requireAdmin, async (req, res) => {
  const emp = String(req.body?.employeeNumber || "").trim();
  const leaveCode = String(req.body?.leave_code || "").trim().toUpperCase();
  const year = parseInt(req.body?.year, 10);
  if (!emp || !leaveCode || !Number.isFinite(year)) {
    return res.status(400).json({ error: "employeeNumber, leave_code and year are required" });
  }
  try {
    const rows = await new Promise((resolve, reject) =>
      db.query(
        `SELECT * FROM leave_assignment WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)`,
        [emp, leaveCode],
        (err, r) => (err ? reject(err) : resolve((r || []).map(normalizeAssignmentRow))),
      ),
    );
    const current = resolveCurrentDisplayPeriod(latestPeriodsByKey(rows));
    if (!current) {
      return res.status(404).json({ error: `${leaveCode} has no active assignment for this employee.` });
    }
    if (parseInt(current.period_year, 10) !== year) {
      return res.status(409).json({
        error: `The current ${leaveCode} period is in ${current.period_year}, not ${year}. Void it from Leave Assignment instead.`,
      });
    }
    req.params.id = String(current.id);
    return voidPeriodHandler(req, res);
  } catch (e) {
    console.error("[leave] void-rollback:", e.message);
    return res.status(500).json({ error: e.message || "Failed to void" });
  }
});

// ============================================
// LEAVE REQUESTS
// ============================================
router.get("/leave_request", requireAdmin, (req, res) => {
  const query = `
    SELECT lr.*, lt.leave_description, p.firstName, p.lastName,
      CONCAT_WS(' ', p.firstName, p.middleName, p.lastName, p.nameExtension) as fullName,
      DATE_FORMAT(lr.leave_date, '%Y-%m-%d') as leave_date,
      DATE_FORMAT(lr.created_at, '%Y-%m-%d %H:%i:%s') as created_at
    FROM leave_request lr
    LEFT JOIN leave_table lt ON lr.leave_code = lt.leave_code
    LEFT JOIN person_table p ON lr.employeeNumber = p.agencyEmployeeNum
    ORDER BY lr.created_at DESC
  `;
  db.query(query, (err, results) => {
    if (err)
      return res.status(500).json({ error: "Failed to fetch leave requests" });
    // A saved HR credit review leaves the request at "supervisor approved" until the President decides, so flag it here.
    db.query(
      "SELECT request_id, reviewer_name, DATE_FORMAT(reviewed_at, '%Y-%m-%d %H:%i:%s') AS reviewed_at FROM leave_workflow_review",
      (rErr, reviews) => {
        if (rErr) return res.json(results);
        const byId = new Map((reviews || []).map((r) => [Number(r.request_id), r]));
        res.json(results.map((r) => {
          const rv = byId.get(Number(r.id));
          return rv ? { ...r, hr_review_saved: 1, hr_reviewer_name: rv.reviewer_name, hr_reviewed_at: rv.reviewed_at } : r;
        }));
      },
    );
  });
});

router.get("/leave_request/transactions", requireAdmin, (req, res) => {
  const query = `
    SELECT *
    FROM transaction_table
    ORDER BY id ASC
  `;
  db.query(query, (err, results) => {
    if (err) {
      console.error("Error fetching all transaction logs:", err);
      return res.status(500).json({ error: "Failed to fetch transaction logs" });
    }
    res.json(results);
  });
});

// HR: employment category hours/day for leave deduction (LeaveRequest.jsx modal).
router.post("/leave_request/deduction-suggestion", requireAdmin, (req, res) => {
  const {
    employeeNumber,
    leave_code,
    leave_date = null,
    has_leave_form = true,
    is_half_day_absence = false,
    requested_rate_decimal = null,
  } = req.body || {};

  if (!employeeNumber) {
    return res.status(400).json({ error: "employeeNumber is required" });
  }
  if (has_leave_form !== false && !leave_code) {
    return res
      .status(400)
      .json({ error: "leave_code is required when has_leave_form is true" });
  }

  (async () => {
    try {
      if (Boolean(is_half_day_absence)) {
        const suggestion = await buildHalfDayPolicySuggestion({
          employeeNumber,
          leave_date,
        });
        return res.json(suggestion);
      }
      const suggestion = await buildDeductionSuggestion({
        employeeNumber,
        leave_code,
        leave_date,
        has_leave_form,
        is_half_day_absence,
        requested_rate_decimal,
      });
      res.json(suggestion);
    } catch (e) {
      console.error("[deduction-suggestion]", e.message);
      res.status(500).json({ error: "Failed to compute deduction suggestion" });
    }
  })();
});

router.post("/leave_request/halfday-deduction-suggestion", requireAdmin, (req, res) => {
  const { employeeNumber, leave_date, preferred_charge_to = null } = req.body || {};
  if (!employeeNumber || !leave_date) {
    return res
      .status(400)
      .json({ error: "employeeNumber and leave_date are required" });
  }
  (async () => {
    try {
      const suggestion = await buildHalfDayPolicySuggestion({
        employeeNumber,
        leave_date,
        preferred_charge_to,
      });
      res.json(suggestion);
    } catch (e) {
      console.error("[halfday-deduction-suggestion]", e.message);
      res.status(500).json({ error: "Failed to compute half-day deduction suggestion" });
    }
  })();
});

// Fetch already-applied half-day deductions (used to disable duplicate UI actions after reload)
router.post("/leave_request/halfday-deduction-applied-dates", requireAdmin, (req, res) => {
  const { employeeNumber, leave_code = "VL", startDate, endDate } = req.body || {};
  if (!employeeNumber || !startDate || !endDate) {
    return res.status(400).json({
      error: "employeeNumber, startDate, and endDate are required",
    });
  }

  (async () => {
    try {
      const dates = await getHalfDayDeductionAppliedDates({
        employeeNumber,
        leave_code,
        startDate,
        endDate,
        decisionSource: "half_day_policy_manual_apply",
      });
      res.json({ dates });
    } catch (e) {
      console.error("[halfday-deduction-applied-dates]", e.message);
      res.status(500).json({ error: "Failed to fetch applied half-day dates" });
    }
  })();
});

router.post("/leave_request/halfday-deduction-apply", requireAdmin, (req, res) => {
  const {
    employeeNumber,
    leave_date,
    chosen_charge_to,
    rate_decimal,
    deduction_hours,
    decision_context = {},
  } = req.body || {};
  const actorEmployeeNumber = getActorEmployeeNumber(req);
  if (!employeeNumber || !leave_date || !chosen_charge_to) {
    return res.status(400).json({
      error: "employeeNumber, leave_date, and chosen_charge_to are required",
    });
  }

  withNamedLock(`halfday:${String(employeeNumber).trim()}`, async () => {
    try {
      const leaveDateNorm = String(leave_date).trim().slice(0, 10);
      const attendanceRows = await new Promise((resolve, reject) => {
        db.query(
          `SELECT half_day_review
           FROM overall_attendance_record
           WHERE CAST(personID AS CHAR) = CAST(? AS CHAR)
             AND startDate <= ?
             AND endDate >= ?
           ORDER BY startDate DESC
           LIMIT 1`,
          [employeeNumber, leaveDateNorm, leaveDateNorm],
          (err, rows) => (err ? reject(err) : resolve(rows || [])),
        );
      });
      const reviewRaw = attendanceRows[0]?.half_day_review;
      if (!isApprovedHalfDayInReviewJson(reviewRaw, leaveDateNorm)) {
        return res.status(400).json({
          error:
            "Half-day leave deduction requires HR approval in the attendance module (rendered hours confirmed).",
        });
      }

      const suggestion = await buildHalfDayPolicySuggestion({
        employeeNumber,
        leave_date,
        preferred_charge_to: chosen_charge_to,
      });
      const chargeTo = String(chosen_charge_to || "").trim().toUpperCase();
      if (!suggestion.allowed_charge_to.includes(chargeTo)) {
        return res.status(400).json({
          error: `Invalid charge_to for half-day policy. Allowed: ${suggestion.allowed_charge_to.join(", ")}`,
        });
      }

      // Prevent duplicates even if the UI state resets after reload.
      // We consider duplicates as any prior accepted/overridden half-day policy apply for the same employee/date/leave_code.
      const alreadyAppliedLogs = await getHalfDayDeductionAppliedLogs({
        employeeNumber,
        leave_code: chargeTo,
        leave_date,
        decisionSource: "half_day_policy_manual_apply",
      });
      if (alreadyAppliedLogs.length > 0) {
        await insertDeductionDecisionLog({
          leaveRequestId: suggestion?.filed_leave_request?.id || null,
          employeeNumber,
          leave_code: chargeTo,
          leave_date,
          decision: "duplicate_rejected",
          decisionSource: "half_day_policy_manual_apply",
          actorEmployeeNumber,
          systemRecommendation: suggestion,
          finalApplied: {
            charge_to: chargeTo,
            attempted_rate_decimal: rate_decimal,
            attempted_deduction_hours: deduction_hours,
            available_hours_before: Number(suggestion.available_hours || 0),
            hours_per_day: Number(suggestion.hours_per_day || 8),
            has_leave_form: suggestion.has_leave_form,
            duplicate_check: {
              already_applied_count: alreadyAppliedLogs.length,
              existing_decisions: alreadyAppliedLogs.map((r) => r?.decision).filter(Boolean),
            },
          },
          overrideReason: null,
        });

        return res.status(400).json({
          error: "This half-day is already deducted.",
          already_applied: alreadyAppliedLogs,
        });
      }

      if (chargeTo !== DEDUCTION_SALARY && !suggestion.has_sufficient_balance) {
        return res.status(400).json({
          error: `Insufficient ${chargeTo} balance for half-day deduction`,
          suggestion,
        });
      }

      const inputHours = parseFloat(deduction_hours);
      const inputRate = parseFloat(rate_decimal);
      const effectiveHoursPerDay = Number(suggestion.hours_per_day || 8);
      const hours = Number.isFinite(inputHours) && inputHours > 0
        ? Number(inputHours.toFixed(4))
        : Number.isFinite(inputRate) && inputRate > 0
          ? Number((inputRate * effectiveHoursPerDay).toFixed(4))
          : Number(suggestion.recommended_hours || 0);
      if (!(Number.isFinite(hours) && hours > 0)) {
        return res.status(400).json({
          error: "A positive rate_decimal and/or deduction_hours is required",
        });
      }
      const appliedRate = Number((hours / (effectiveHoursPerDay || 8)).toFixed(3));
      const availableBefore = Number(suggestion.available_hours || 0);
      if (chargeTo !== DEDUCTION_SALARY && availableBefore < hours) {
        return res.status(400).json({
          error: `Insufficient ${chargeTo} balance for ${hours} hours deduction`,
          suggestion,
        });
      }
      let availableAfter = availableBefore;
      const leaveDateOnly = toMysqlDateOnly(leave_date);
      let ctoHalfDayLedger = null;

      if (chargeTo === DEDUCTION_SALARY) {
        const overrideReason = String(decision_context?.override_reason || "").trim() || null;
        const systemRecommendation = decision_context?.system_recommendation || suggestion;
        const decision =
          overrideReason ||
          String(systemRecommendation?.recommended_charge_to || "").toUpperCase() !== chargeTo
            ? "overridden"
            : "accepted";

        const decisionLogId = await insertDeductionDecisionLog({
          leaveRequestId: suggestion?.filed_leave_request?.id || null,
          employeeNumber,
          leave_code: chargeTo,
          leave_date,
          decision,
          decisionSource: "half_day_policy_manual_apply",
          actorEmployeeNumber,
          systemRecommendation,
          finalApplied: {
            charge_to: chargeTo,
            applied_rate_decimal: appliedRate,
            applied_hours: hours,
            requested_rate_decimal: rate_decimal,
            requested_deduction_hours: deduction_hours,
            effective_hours_per_day: effectiveHoursPerDay,
            available_hours_before: availableBefore,
            available_hours_after: availableBefore,
            has_leave_form: suggestion.has_leave_form,
            salary_deduction: true,
          },
          overrideReason,
        });

        const [empName, actorName] = await Promise.all([
          getEmployeeFullName(String(employeeNumber)),
          getEmployeeFullName(actorEmployeeNumber),
        ]);
        const actorDisplay = formatUserDisplayName(actorEmployeeNumber, actorName);
        const empDisplay = formatUserDisplayName(String(employeeNumber), empName);
        const txMsg = `${actorDisplay} recorded half-day as salary deduction (${hours} hrs policy equivalent) for ${empDisplay} (${leaveDateOnly}). Balance unchanged (salary deduction).`;
        await insertTransactionLog(String(employeeNumber), txMsg, actorEmployeeNumber, {
          deduction_decision_log_id: decisionLogId,
          charge_to: chargeTo,
          deducted_hours: hours,
          leave_date: leaveDateOnly,
          salary_deduction: true,
        });

        await insertLeaveSalaryShortfallForHalfDaySalary({
          employeeNumber,
          leaveDateOnly,
          shortfallDaysDecimal: appliedRate,
          shortfallHours: hours,
          decisionLogId,
        });

        try {
          await attendanceWriter.upsertFromHalfDaySalary({
            employee_number: String(employeeNumber),
            leave_date_only: leaveDateOnly,
            hours,
            deduction_decision_log_id: decisionLogId,
            remarks: `Half-day salary (policy ref #${decisionLogId})`,
          });
        } catch (e) {
          console.error("[leave] attendance_result (half-day salary):", e.message);
        }

        return res.json({
          message: "Half-day recorded as salary deduction (no leave credits posted).",
          employeeNumber,
          leave_date: leaveDateOnly,
          charge_to: chargeTo,
          deducted_hours: hours,
        });
      }

      if (chargeTo === "CTO") {
        const y = parseInt(String(leaveDateOnly).slice(0, 4), 10);
        const m = parseInt(String(leaveDateOnly).slice(5, 7), 10);
        if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
          return res.status(400).json({ error: "Invalid leave_date for CTO ledger period" });
        }
        const baseRemark = `Half-day policy · ${leaveDateOnly}`;
        ctoHalfDayLedger = await appendCtoDeductionSnapshotRowAsync({
          employeeNumber,
          needHours: hours,
          period_year: y,
          period_month: m,
          expiry_date: null,
          remarksForLedger: baseRemark,
          emp_category_snapshot: null,
          usageDateUsed: leaveDateOnly,
          usageAction: "offset",
        });
        if (
          !Number.isFinite(ctoHalfDayLedger?.deducted) ||
          ctoHalfDayLedger.deducted + 1e-6 < hours
        ) {
          return res.status(400).json({
            error: "CTO deduction failed due to insufficient remaining credits",
          });
        }
        availableAfter = await getCtoRemainingHours(employeeNumber);
      } else if (chargeTo === "SC") {
        await applyHoursDeltaAcrossServiceCredit({
          req,
          actorEmployeeNumber,
          employeeNumber,
          deltaHours: hours,
          leaveDateOnly,
          requestId: null,
          reason: `Half-day policy deduction (SC) — deducted ${hours} hours`,
          scType: "non_commutative",
        });
        availableAfter = await getScRemainingHoursAllTypes(employeeNumber);
      } else {
        await applyHoursDeltaAcrossAssignments({
          req,
          actorEmployeeNumber,
          employeeNumber,
          leave_code: chargeTo,
          deltaHours: hours,
          requestId: null,
          reason: `Half-day policy deduction (${chargeTo}) — deducted ${hours} hours`,
          sourceType: "HALF_DAY_POLICY",
          metadata: { leave_date: leaveDateOnly },
        });
        availableAfter = await getTotalRemainingHours(employeeNumber, chargeTo);
      }

      const overrideReason = String(decision_context?.override_reason || "").trim() || null;
      const systemRecommendation = decision_context?.system_recommendation || suggestion;
      const decision =
        overrideReason ||
        String(systemRecommendation?.recommended_charge_to || "").toUpperCase() !== chargeTo
          ? "overridden"
          : "accepted";

      const decisionLogId = await insertDeductionDecisionLog({
        leaveRequestId: suggestion?.filed_leave_request?.id || null,
        employeeNumber,
        leave_code: chargeTo,
        leave_date,
        decision,
        decisionSource: "half_day_policy_manual_apply",
        actorEmployeeNumber,
        systemRecommendation,
        finalApplied: {
          charge_to: chargeTo,
          applied_rate_decimal: appliedRate,
          applied_hours: hours,
          requested_rate_decimal: rate_decimal,
          requested_deduction_hours: deduction_hours,
          effective_hours_per_day: effectiveHoursPerDay,
          available_hours_before: availableBefore,
          available_hours_after: Number((availableAfter || 0).toFixed(4)),
          has_leave_form: suggestion.has_leave_form,
          ...(ctoHalfDayLedger?.newCtoCreditId
            ? {
                cto_credit_id: ctoHalfDayLedger.newCtoCreditId,
                cto_usage_id: ctoHalfDayLedger.usageId,
              }
            : {}),
        },
        overrideReason,
      });

      if (
        chargeTo === "CTO" &&
        decisionLogId &&
        ctoHalfDayLedger?.usageId &&
        ctoHalfDayLedger?.newCtoCreditId
      ) {
        const rmk = `Half-day policy · ${leaveDateOnly} · deduction_decision_log #${decisionLogId}`;
        await new Promise((resolve, reject) => {
          db.query(
            `UPDATE cto_usage SET remarks = ? WHERE id = ?`,
            [rmk, ctoHalfDayLedger.usageId],
            (e) => (e ? reject(e) : resolve()),
          );
        });
        await new Promise((resolve, reject) => {
          db.query(
            `UPDATE cto_credit SET remarks = ? WHERE id = ?`,
            [rmk, ctoHalfDayLedger.newCtoCreditId],
            (e) => (e ? reject(e) : resolve()),
          );
        });
      }

      const [empName, actorName] = await Promise.all([
        getEmployeeFullName(String(employeeNumber)),
        getEmployeeFullName(actorEmployeeNumber),
      ]);
      const actorDisplay = formatUserDisplayName(actorEmployeeNumber, actorName);
      const empDisplay = formatUserDisplayName(String(employeeNumber), empName);
      const beforeH = Number(availableBefore || 0);
      const afterH = Number(availableAfter || 0);
      const txMsg = `${actorDisplay} applied half-day deduction of ${hours} hrs to ${chargeTo} for ${empDisplay} (${leaveDateOnly}). Balance updated: ${beforeH.toFixed(3)} hrs → ${afterH.toFixed(3)} hrs (−${Number(hours).toFixed(3)} hrs).`;
      await insertTransactionLog(String(employeeNumber), txMsg, actorEmployeeNumber, {
        deduction_decision_log_id: decisionLogId,
        charge_to: chargeTo,
        deducted_hours: hours,
        leave_date: leaveDateOnly,
        salary_deduction: false,
        available_hours_after: Number((availableAfter || 0).toFixed(4)),
      });

      try {
        await attendanceWriter.upsertFromHalfDayLeaveCovered({
          employee_number: String(employeeNumber),
          leave_date_only: leaveDateOnly,
          hours,
          charge_to: chargeTo,
          deduction_decision_log_id: decisionLogId,
          remarks: `Half-day leave-covered (policy ref #${decisionLogId})`,
        });
      } catch (e) {
        console.error("[leave] attendance_result (half-day leave):", e.message);
      }

      emitLeaveChange("leaveAssignmentChanged");
      res.json({
        message: "Half-day deduction applied successfully",
        employeeNumber,
        leave_date: leaveDateOnly,
        charge_to: chargeTo,
        deducted_hours: hours,
      });
    } catch (e) {
      sendLeaveError(res, e, "Half-day deduction apply failed");
    }
  }).catch((e) => sendLeaveError(res, e, "Half-day deduction apply failed"));
});

// HR: employment category hours/day for leave deduction (LeaveRequest.jsx modal).
router.post("/leave_request/hr-deduction-context", requireAdmin, (req, res) => {
  const { employeeNumber, leave_code } = req.body || {};
  if (!employeeNumber || !leave_code) {
    return res
      .status(400)
      .json({ error: "employeeNumber and leave_code are required" });
  }
  (async () => {
    try {
      const [dayInfo, employmentTypeName, profile] = await Promise.all([
        resolveLeaveDayHours(employeeNumber, req.body?.leave_date || null, leave_code),
        fetchEmploymentTypeName(employeeNumber),
        leaveRules.fetchEmployeeProfile(employeeNumber),
      ]);
      const { hoursPerDay, rateSource } = dayInfo;
      res.json({
        hoursPerDay,
        rateSource,
        balance_type: dayInfo.fixedDay ? "day" : "hour",
        day_basis_note: describeDayBasis(leave_code, dayInfo),
        schedule_hours_per_day: dayInfo.fixedDay ? dayInfo.scheduleHoursPerDay : null,
        employmentTypeName,
        cscCategory: profile.categoryCode,
        allowed_charge_codes: leaveRules.allowedChargeCodes(leave_code, profile.categoryCode),
      });
    } catch (e) {
      console.error("[hr-deduction-context]", e.message);
      res.status(500).json({ error: "Failed to load deduction context" });
    }
  })();
});

// Non-working days (holidays + days outside the official time schedule) for the date picker.
router.get("/leave_request/calendar/:employeeNumber", requireSelfOrAdmin('employeeNumber'), async (req, res) => {
  const start = String(req.query.start || "").slice(0, 10);
  const end = String(req.query.end || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
    return res.status(400).json({ error: "start and end (YYYY-MM-DD) are required" });
  }
  try {
    const [cal, profile] = await Promise.all([
      leaveRules.describeCalendar(req.params.employeeNumber, start, end),
      leaveRules.fetchEmployeeProfile(req.params.employeeNumber),
    ]);
    res.json({
      ...cal,
      cscCategory: profile.categoryCode,
      categoryLabel: profile.categoryLabel,
      noLeaveBenefits: profile.isJobOrder,
      sex: profile.sex,
    });
  } catch (e) {
    console.error("[leave_request/calendar]", e.message);
    res.status(500).json({ error: "Failed to load leave calendar" });
  }
});

router.get("/leave_request/:employeeNumber", requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const query = `
    SELECT lr.*, lt.leave_description,
      DATE_FORMAT(lr.leave_date, '%Y-%m-%d') as leave_date,
      DATE_FORMAT(lr.created_at, '%Y-%m-%d %H:%i:%s') as created_at
    FROM leave_request lr
    LEFT JOIN leave_table lt ON lr.leave_code = lt.leave_code
    WHERE lr.employeeNumber = ?
    ORDER BY lr.created_at DESC
  `;
  db.query(query, [req.params.employeeNumber], (err, results) => {
    if (err)
      return res.status(500).json({ error: "Failed to fetch leave requests" });
    res.json(results);
  });
});

router.get("/leave_request/transactions/:employeeNumber", requireSelfOrAdmin('employeeNumber'), (req, res) => {
  const query = `
    SELECT *
    FROM transaction_table
    WHERE employee_id = ?
    ORDER BY id ASC
  `;
  db.query(query, [req.params.employeeNumber], (err, results) => {
    if (err) {
      console.error("Error fetching transaction logs:", err);
      return res.status(500).json({ error: "Failed to fetch transaction logs" });
    }
    res.json(results);
  });
});

// ============================================================
// Leave request lifecycle
//
// Status: 0 Pending, 1 Approved by Supervisor, 2 Approved by HR, 3 Denied, 4 Cancelled.
// Credits move only on HR approval (-> 2, deduct) and on reversal of an HR approval
// (2 -> 3/4, restore the exact ledger lines). Every transition runs in one transaction
// with the request row locked, so a deduction can never be applied twice.
// ============================================================
const LEAVE_STATUS_LABELS = {
  0: "Pending",
  1: "Approved by Supervisor",
  2: "Approved by HR",
  3: "Denied",
  4: "Cancelled",
};
const ALLOWED_LEAVE_TRANSITIONS = { 0: [1, 2, 3, 4], 1: [2, 3, 4], 2: [3, 4], 3: [], 4: [] };

const assertLeaveStatusTransition = (oldStatus, newStatus) => {
  if (!Object.prototype.hasOwnProperty.call(LEAVE_STATUS_LABELS, newStatus)) {
    throw new LeaveRuleError(400, "INVALID_STATUS", "Invalid status value");
  }
  if (!(ALLOWED_LEAVE_TRANSITIONS[oldStatus] || []).includes(newStatus)) {
    throw new LeaveRuleError(
      409,
      "INVALID_TRANSITION",
      `Cannot change a leave request from "${LEAVE_STATUS_LABELS[oldStatus] ?? oldStatus}" to "${LEAVE_STATUS_LABELS[newStatus]}".`,
    );
  }
};

const isCtoCode = (code) => String(code || "").trim().toUpperCase() === "CTO";
const isScCode = (code) => String(code || "").trim().toUpperCase() === "SC";

const getRemainingForChargeCode = (employeeNumber, code) =>
  isCtoCode(code)
    ? getCtoRemainingHours(employeeNumber)
    : isScCode(code)
      ? getScRemainingHours(employeeNumber)
      : getTotalRemainingHours(employeeNumber, code);

const sendLeaveError = (res, e, fallback) => {
  const status = Number(e?.status) || 500;
  if (status >= 500) console.error(`[leave] ${fallback}:`, e?.message);
  if (!res.headersSent) {
    res.status(status).json({ error: e?.message || fallback, code: e?.code || null });
  }
};

const resolveDeductionHours = ({ deduction_hours, rate_decimal, hoursPerDay }) => {
  const dh = parseFloat(deduction_hours);
  const rr = parseFloat(rate_decimal);
  if (Number.isFinite(dh) && dh > 0) {
    return {
      delta: dh,
      storedRate:
        Number.isFinite(rr) && rr > 0
          ? Number(rr.toFixed(3))
          : Number((dh / hoursPerDay).toFixed(3)),
    };
  }
  if (Number.isFinite(rr) && rr > 0) {
    return { delta: Number((rr * hoursPerDay).toFixed(4)), storedRate: Number(rr.toFixed(3)) };
  }
  throw new LeaveRuleError(
    400,
    "DEDUCTION_REQUIRED",
    "HR approval requires a positive deduction_hours and/or rate_decimal in the request body.",
  );
};

/** SC/CTO ledgers use their own connections; surface their shortfalls as 409s. */
const applyScDelta = async (args) => {
  try {
    await applyHoursDeltaAcrossServiceCredit(args);
  } catch (e) {
    if (/insufficient/i.test(e?.message || "")) {
      throw new LeaveRuleError(409, "INSUFFICIENT_CREDITS", e.message);
    }
    throw e;
  }
};

const ctoPeriodOf = (leaveDateOnly) => {
  const y = parseInt(String(leaveDateOnly).slice(0, 4), 10);
  const m = parseInt(String(leaveDateOnly).slice(5, 7), 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    throw new LeaveRuleError(400, "INVALID_DATE", "Invalid leave_date for CTO ledger period");
  }
  return { y, m };
};

/**
 * Move one leave request to `newStatus`. Authorization, transition rules, the credit
 * movement and the status update all happen while the request row is locked.
 * Non-admins may only cancel their own request while it is still Pending/Supervisor-approved.
 * Employee, leave type and date always come from the stored request, never the payload.
 */
const transitionLeaveRequest = async ({
  req,
  requestId,
  newStatus,
  actorEmployeeNumber,
  isAdmin,
  deductionInput = {},
  // Optional wording/tags for the restore ledger line when an approval is reversed.
  reversalInput = {},
}) => {
  let { deduction_hours, rate_decimal, charge_to, decision_context } = deductionInput;
  await leaveWorkflow.ensure();
  const conn = await getPromiseConnection();
  const afterCommit = [];
  // SC/CTO ledgers write through the pool (outside this transaction). If anything after
  // that write fails, this undoes it so the balance and the request stay in step.
  let undoExternal = null;
  let result;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute("SELECT * FROM leave_request WHERE id = ? FOR UPDATE", [requestId]);
    const request = rows?.[0];
    if (!request) throw new LeaveRuleError(404, "NOT_FOUND", "Leave request not found");
    const oldStatus = parseInt(request.status, 10);

    if(newStatus===1) throw new LeaveRuleError(403,'MANAGER_REQUIRED','Use the assigned manager review to pre-approve leave.');
    if(newStatus===2){
      if(req.leavePresidentDecision?.requestId!==requestId && req.leaveHrFallback?.requestId!==requestId)throw new LeaveRuleError(403,'PRESIDENT_REQUIRED','Use the authorized final approval workflow.');
      const reviewed=req.leaveHrFallback?.requestId===requestId
        ? (req.leaveHrFallback.mode==='president_signed_on_paper'
          ? await leaveWorkflow.authorizeHrRecordedFinal(conn,actorEmployeeNumber,request,deductionInput,req.leaveHrFallback.reason)
          : await leaveWorkflow.authorizeHrFallback(conn,actorEmployeeNumber,request,deductionInput,req.leaveHrFallback.reason))
        : await leaveWorkflow.authorizeFinal(conn,actorEmployeeNumber,request,req.leavePresidentDecision.version);
      ({deduction_hours,rate_decimal,charge_to,decision_context}=reviewed);
    }
    if (!isAdmin) {
      const own = employeeNumbersMatch(request.employeeNumber, req.user?.employeeNumber);
      if (!own || newStatus !== 4 || ![0, 1].includes(oldStatus)) {
        throw new LeaveRuleError(
          403,
          "FORBIDDEN",
          "You can only cancel your own leave requests that are not yet approved by HR.",
        );
      }
    }
    assertLeaveStatusTransition(oldStatus, newStatus);

    const employeeNumber = String(request.employeeNumber);
    const leave_code = request.leave_code;
    const leave_date = toMysqlDateOnly(request.leave_date);
    const base = { requestId, employeeNumber, leave_code, leave_date, oldStatus, newStatus };

    // Payroll lock: once the leave date's month is in Payroll Processing, its credits are final.
    if (newStatus === 2 || oldStatus === 2) {
      await leaveRules.assertNotPayrollLocked(
        employeeNumber,
        [leave_date],
        newStatus === 2 ? "approve this leave" : "reverse this HR-approved leave",
      );
    }

    if (newStatus === 2) {
      const fallbackSuggestion = await buildDeductionSuggestion({
        employeeNumber,
        leave_code,
        leave_date,
        has_leave_form: true,
        is_half_day_absence: false,
        requested_rate_decimal: parseFloat(rate_decimal) || null,
      });
      const systemRecommendation = decision_context?.system_recommendation || fallbackSuggestion;
      const chargeCode = resolveHrDeductionChargeCode({
        charge_to,
        decision_context,
        requestLeaveCode: leave_code,
        systemRecommendation,
      });
      if (!chargeCode || chargeCode === DEDUCTION_SALARY) {
        throw new LeaveRuleError(
          409,
          "INSUFFICIENT_CREDITS",
          "This leave cannot be approved as a salary deduction. Choose a leave balance with enough credits, or deny the request.",
        );
      }
      const profile = await leaveRules.fetchEmployeeProfile(employeeNumber);
      // HR may deliberately charge another balance than the CSC default (e.g. a force leave taken
      // out of VL); that needs an explicit switch and a written reason, and is kept in the decision log.
      const chargeSwitched =
        isAdmin &&
        decision_context?.charge_override === true &&
        String(decision_context?.override_reason || '').trim() !== '';
      if (!chargeSwitched) {
        leaveRules.assertChargeAllowed(leave_code, chargeCode, profile.categoryCode);
      }
      // Day length follows the balance being charged: 8 h for fixed-day grants, official time for VL/SL/FL.
      const dayInfo = await resolveLeaveDayHours(employeeNumber, leave_date, chargeCode);
      const hoursPerDay = dayInfo.hoursPerDay;
      const { delta, storedRate } = resolveDeductionHours({ deduction_hours, rate_decimal, hoursPerDay });
      const availableBefore = await getRemainingForChargeCode(employeeNumber, chargeCode);

      if (isCtoCode(chargeCode)) {
        const { y, m } = ctoPeriodOf(leave_date);
        const ctoLedger = await appendCtoDeductionSnapshotRowAsync({
          employeeNumber,
          needHours: delta,
          period_year: y,
          period_month: m,
          expiry_date: null,
          remarksForLedger: `Leave request HR approval · ${leave_date} · leave_request:${requestId}`,
          emp_category_snapshot: null,
          usageDateUsed: leave_date,
          usageAction: "offset",
        });
        const ctoTaken = Number(ctoLedger?.deducted) || 0;
        if (ctoTaken > 0) {
          undoExternal = () =>
            appendCtoDeductionSnapshotRowAsync({
              employeeNumber,
              needHours: -ctoTaken,
              period_year: y,
              period_month: m,
              expiry_date: null,
              remarksForLedger: `Leave request approval rolled back · ${leave_date} · leave_request:${requestId}`,
              emp_category_snapshot: null,
              usageDateUsed: leave_date,
              usageAction: "restore",
            });
        }
        if (!Number.isFinite(ctoLedger?.deducted) || ctoLedger.deducted + 1e-6 < delta) {
          throw new LeaveRuleError(409, "INSUFFICIENT_CREDITS", "CTO deduction failed due to insufficient remaining credits");
        }
      } else if (isScCode(chargeCode)) {
        await applyScDelta({
          req,
          actorEmployeeNumber,
          employeeNumber,
          deltaHours: delta,
          leaveDateOnly: leave_date,
          requestId,
          reason: `HR Approved — deducted ${delta} hours from SC balance`,
          scType: "non_commutative",
        });
        undoExternal = () =>
          applyScDelta({
            req,
            actorEmployeeNumber,
            employeeNumber,
            deltaHours: -delta,
            leaveDateOnly: leave_date,
            requestId,
            reason: `HR approval rolled back — restored ${delta} hours to SC`,
            scType: "non_commutative",
          });
      } else {
        await applyHoursDeltaAcrossAssignments({
          req,
          actorEmployeeNumber,
          employeeNumber,
          leave_code: chargeCode,
          deltaHours: delta,
          requestId,
          reason: `HR Approved — deducted ${delta} hours from ${chargeCode} balance`,
          metadata: { ...(decision_context?.source ? { source: decision_context.source } : {}), leave_date },
          conn,
          afterCommit,
        });
      }

      // Leave balances are read through the pool, which cannot see this uncommitted
      // transaction, so derive the after-balance; SC/CTO ledgers are already committed.
      const availableAfter =
        isCtoCode(chargeCode) || isScCode(chargeCode)
          ? await getRemainingForChargeCode(employeeNumber, chargeCode)
          : Math.max(0, availableBefore - delta);

      await conn.execute(
        `UPDATE leave_request
            SET status = 2, deduction_applied_hours = ?, hr_approval_rate = ?, deduction_charge_to = ?,
                deduction_balance_before_hours = ?, deduction_balance_after_hours = ?
          WHERE id = ?`,
        [
          delta,
          storedRate,
          chargeCode,
          Number(availableBefore.toFixed(4)),
          Number(availableAfter.toFixed(4)),
          requestId,
        ],
      );
      result = {
        ...base,
        kind: "deduct",
        chargeCode,
        delta,
        storedRate,
        availableBefore,
        availableAfter,
        systemRecommendation,
        dayInfo,
      };
    } else if (oldStatus === 2) {
      const chargeCode = String(request.deduction_charge_to || "").trim() || leave_code;
      const recorded = parseFloat(request.deduction_applied_hours);
      const recordedHours = Number.isFinite(recorded) && recorded > 0 ? recorded : 0;
      const reason = reversalInput.reason || `HR approval reversed (${newStatus === 3 ? "denied" : "cancelled"})`;
      const availableBefore = await getRemainingForChargeCode(employeeNumber, chargeCode);
      let restored = 0;

      if (isCtoCode(chargeCode)) {
        if (recordedHours > 0) {
          const { y, m } = ctoPeriodOf(leave_date);
          await appendCtoDeductionSnapshotRowAsync({
            employeeNumber,
            needHours: -recordedHours,
            period_year: y,
            period_month: m,
            expiry_date: null,
            remarksForLedger: `Leave request HR reversal · ${leave_date} · leave_request:${requestId}`,
            emp_category_snapshot: null,
            usageDateUsed: leave_date,
            usageAction: "restore",
          });
          restored = recordedHours;
          undoExternal = () =>
            appendCtoDeductionSnapshotRowAsync({
              employeeNumber,
              needHours: recordedHours,
              period_year: y,
              period_month: m,
              expiry_date: null,
              remarksForLedger: `Leave request reversal rolled back · ${leave_date} · leave_request:${requestId}`,
              emp_category_snapshot: null,
              usageDateUsed: leave_date,
              usageAction: "offset",
            });
        }
      } else if (isScCode(chargeCode)) {
        if (recordedHours > 0) {
          await applyScDelta({
            req,
            actorEmployeeNumber,
            employeeNumber,
            deltaHours: -recordedHours,
            leaveDateOnly: leave_date,
            requestId,
            reason: `${reason} — restored ${recordedHours} hours to SC`,
            scType: "non_commutative",
          });
          restored = recordedHours;
          undoExternal = () =>
            applyScDelta({
              req,
              actorEmployeeNumber,
              employeeNumber,
              deltaHours: recordedHours,
              leaveDateOnly: leave_date,
              requestId,
              reason: `Reversal rolled back — deducted ${recordedHours} hours from SC again`,
              scType: "non_commutative",
            });
        }
      } else {
        restored = await reverseLeaveRequestLedger({
          conn,
          requestId,
          employeeNumber,
          actorEmployeeNumber,
          reason,
          metadata: { ...(reversalInput.metadata || {}), leave_date },
          afterCommit,
          req,
        });
        if (restored === 0 && recordedHours > 0 && !(await hasLeaveRequestLedgerHistory(conn, requestId))) {
          // Approved before the credit ledger existed: restore the recorded hours.
          restored = await applyHoursDeltaAcrossAssignments({
            req,
            actorEmployeeNumber,
            employeeNumber,
            leave_code: chargeCode,
            deltaHours: -recordedHours,
            requestId,
            reason: `${reason} — restored ${recordedHours} hours to ${chargeCode}`,
            metadata: { leave_date },
            conn,
            afterCommit,
          });
        }
      }

      const availableAfter =
        isCtoCode(chargeCode) || isScCode(chargeCode)
          ? await getRemainingForChargeCode(employeeNumber, chargeCode)
          : availableBefore + restored;

      await conn.execute(
        `UPDATE leave_request
            SET status = ?, deduction_applied_hours = NULL, hr_approval_rate = NULL, deduction_charge_to = NULL,
                deduction_balance_before_hours = NULL, deduction_balance_after_hours = NULL
          WHERE id = ?`,
        [newStatus, requestId],
      );
      result = { ...base, kind: "restore", chargeCode, restored, availableBefore, availableAfter };
    } else {
      await conn.execute("UPDATE leave_request SET status = ? WHERE id = ?", [newStatus, requestId]);
      result = { ...base, kind: "status" };
    }

    if(newStatus===2 && !req.leaveHrFallback)await leaveWorkflow.event(conn,requestId,'president_approved',actorEmployeeNumber,'EARIST President');
    await conn.commit();
  } catch (e) {
    try {
      await conn.rollback();
    } catch (_r) {}
    if (undoExternal) {
      try {
        await undoExternal();
      } catch (undoErr) {
        console.error(`[leave] could not undo SC/CTO write for leave_request:${requestId}:`, undoErr.message);
      }
    }
    throw e;
  } finally {
    conn.release();
  }

  // Balance-adjustment audits are written after the request's own audit entry
  // (runLeaveTransitionSideEffects calls runPendingAudits right after logging
  // "Approved …"), so the trail reads approval first, then what it deducted.
  // The timer is only a fallback for callers that never run the side effects.
  let pendingAuditsDone = false;
  const runPendingAudits = () => {
    if (pendingAuditsDone) return;
    pendingAuditsDone = true;
    afterCommit.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error("[leave] post-commit audit:", e.message);
      }
    });
  };
  if (result && typeof result === "object") {
    result.runPendingAudits = runPendingAudits;
    const fallback = setTimeout(runPendingAudits, 5000);
    if (typeof fallback.unref === "function") fallback.unref();
  } else {
    runPendingAudits();
  }
  return result;
};

const getLeaveDescription = (code) =>
  new Promise((resolve) =>
    db.query(
      "SELECT leave_description FROM leave_table WHERE TRIM(leave_code) = TRIM(?) LIMIT 1",
      [code],
      (e, r) => resolve((r && r[0] && r[0].leave_description) || code),
    ),
  );

/** Logs, decision record and DTR sync after a committed transition. Never throws. */
const runLeaveTransitionSideEffects = async ({ result, actorEmployeeNumber, mode, decision_context }) => {
  const { requestId, employeeNumber, leave_code, leave_date, newStatus } = result;
  // "via Daily Time Record (Overall)": which screen the decision was made from
  const sourceLabel = String(decision_context?.audit_source || "").trim().slice(0, 80);
  const withSource = (text) => (sourceLabel && text ? `${String(text).replace(/\.$/, "")} via ${sourceLabel}.` : text);
  try {
    const [empName, actorName, leaveDesc] = await Promise.all([
      getEmployeeFullName(employeeNumber),
      getEmployeeFullName(actorEmployeeNumber),
      getLeaveDescription(leave_code),
    ]);
    const actorDisplay = formatUserDisplayName(actorEmployeeNumber, actorName);
    const empDisplay = formatUserDisplayName(employeeNumber, empName);

    if (result.kind === "deduct") {
      const { chargeCode, delta, storedRate, availableBefore, availableAfter, systemRecommendation, dayInfo } = result;
      const dayBasisNote = describeDayBasis(chargeCode, dayInfo);
      try {
        await syncApprovedLeaveToAttendanceRecord(employeeNumber, leave_date);
      } catch (syncErr) {
        console.error("[leave] attendance sync (HR approve):", syncErr.message);
      }
      const overrideReason = (decision_context?.override_reason || "").trim() || null;
      const chargeDiffers =
        mode === "single" &&
        String(chargeCode).trim().toUpperCase() !==
          String(systemRecommendation?.recommended_charge_to || "").trim().toUpperCase();
      const decision =
        overrideReason ||
        !nearlyEqual(systemRecommendation?.recommended_hours, delta) ||
        !nearlyEqual(systemRecommendation?.recommended_rate_decimal, storedRate) ||
        chargeDiffers
          ? "overridden"
          : "accepted";
      await insertDeductionDecisionLog({
        leaveRequestId: requestId,
        employeeNumber,
        leave_code,
        leave_date,
        decision,
        decisionSource: mode === "bulk" ? "hr_bulk_approval" : "hr_single_approval",
        actorEmployeeNumber,
        systemRecommendation,
        finalApplied: {
          applied_rate_decimal: storedRate,
          applied_hours: delta,
          applied_days: storedRate,
          hours_per_day: dayInfo?.hoursPerDay ?? null,
          day_basis: dayInfo?.fixedDay ? "fixed_day" : dayInfo?.rateSource ?? null,
          day_basis_note: dayBasisNote,
          schedule_hours_per_day: dayInfo?.fixedDay ? dayInfo.scheduleHoursPerDay : null,
          charge_to: chargeCode,
          request_leave_code: leave_code,
          available_hours_before: availableBefore,
          available_hours_after: availableAfter,
        },
        overrideReason,
      });
      const chargeDesc = await getLeaveDescription(chargeCode);
      const auditSource = String(decision_context?.audit_source || "").trim().slice(0, 80);
      const viaSuffix = auditSource ? ` via ${auditSource}` : "";
      const txMsg = `${actorDisplay} deducted ${delta} hrs (${storedRate} day${Number(storedRate) === 1 ? "" : "s"}) from ${chargeDesc} (${chargeCode}) balance for ${empDisplay} (${mode === "bulk" ? "HR bulk approval" : "HR approval"}${viaSuffix}). Day basis: ${dayBasisNote}.${formatBalanceUpdatedSuffix(availableBefore, availableAfter, delta)}`;
      await insertTransactionLog(employeeNumber, txMsg, actorEmployeeNumber, {
        ...(auditSource ? { audit_source: auditSource } : {}),
        audit_action: mode === "bulk" ? "HR leave bulk approval deduction" : "HR leave approval deduction",
        transaction_message: txMsg,
        leave_request_id: requestId,
        request_leave_code: leave_code,
        charge_to: chargeCode,
        deducted_hours: delta,
        deducted_days: storedRate,
        hours_per_day: dayInfo?.hoursPerDay ?? null,
        day_basis: dayInfo?.fixedDay ? "fixed_day" : dayInfo?.rateSource ?? null,
        day_basis_note: dayBasisNote,
        available_hours_before: availableBefore,
        available_hours_after: availableAfter,
      });
    } else {
      if (result.kind === "restore") {
        // The date counts as a working day again; attendance/earnings screens recount it.
        try {
          notifyAttendanceChanged("updated", {
            scope: "leave-hr-reversed",
            personIDs: [employeeNumber],
            dates: [leave_date],
          });
        } catch (_n) {}
        // Reversed from the Leave module: put back a DTR row this request filled.
        try {
          await restoreAttendanceLeaveFill({
            employeeNumber,
            leave_date,
            requestId,
            actorEmployeeNumber,
            reason: `leave request ${newStatus === 3 ? "denied" : "cancelled"}`,
          });
        } catch (fillErr) {
          console.error("[leave] restore leave fill:", fillErr.message);
        }
        const { chargeCode, restored, availableBefore, availableAfter } = result;
        const chargeDesc = await getLeaveDescription(chargeCode);
        const txMsg = `${withSource(`${actorDisplay} restored ${restored} hrs to ${chargeDesc} (${chargeCode}) balance for ${empDisplay} (reversal).`)}${formatBalanceUpdatedSuffix(availableBefore, availableAfter, -restored)}`;
        await insertTransactionLog(employeeNumber, txMsg, actorEmployeeNumber, {
          audit_action: "HR leave approval reversal",
          transaction_message: txMsg,
          leave_request_id: requestId,
          charge_to: chargeCode,
          restored_hours: restored,
          available_hours_before: availableBefore,
          available_hours_after: availableAfter,
        });
      }
      const action = statusToLeaveAction(newStatus);
      const message =
        action &&
        buildLeaveTransactionMessage({
          action,
          actorDisplayName: actorDisplay,
          requesterDisplayName: empDisplay,
          leaveDesc,
          leaveDates: leave_date,
        });
      if (message) await insertTransactionLog(employeeNumber, withSource(message), actorEmployeeNumber);
    }

    // A status change is an UPDATE; the description says which decision it was:
    //   "Approved (HR) John's Sick Leave for Feb 24, 2026"
    const leaveDateText = leave_date
      ? new Date(`${String(leave_date).slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", {
        month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
      })
      : null;
    const forDate = leaveDateText ? ` for ${leaveDateText}` : "";
    const decisionText =
      {
        immediateSupervisor_approved: `Approved (supervisor) the ${leaveDesc} request${forDate}`,
        hr_approved: `Approved (HR, final) the ${leaveDesc} request${forDate}`,
        denied: `Denied the ${leaveDesc} request${forDate}`,
        cancelled: `Cancelled the ${leaveDesc} request${forDate}`,
      }[statusToLeaveAction(newStatus)] || `Updated the ${leaveDesc} request${forDate}`;
    const transitionChanges = [
      {
        field: "status",
        label: `Status (${leave_date ? String(leave_date).slice(0, 10) : "leave"})`,
        old: LEAVE_STATUS_LABELS[result.oldStatus] ?? String(result.oldStatus ?? ""),
        new: LEAVE_STATUS_LABELS[newStatus] ?? String(newStatus),
      },
    ];
    if (result.kind === "deduct" || result.kind === "restore") {
      // Hours and days, the days on the same hours-per-day as the leave ledger
      let hoursPerDay = null;
      try {
        ({ hoursPerDay } = await resolveLeaveDayHours(employeeNumber, result.leave_date, result.chargeCode));
      } catch {
        hoursPerDay = null;
      }
      if (result.kind === "deduct" && result.dayInfo) {
        transitionChanges.push({
          field: "day_basis",
          label: "Day length used",
          old: null,
          new: describeDayBasis(result.chargeCode, result.dayInfo),
        });
      }
      transitionChanges.push({
        field: "balance",
        label: `${result.chargeCode} balance`,
        old: result.availableBefore != null ? formatHrsDays(result.availableBefore, hoursPerDay) : null,
        new: result.availableAfter != null ? formatHrsDays(result.availableAfter, hoursPerDay) : null,
      });
    }
    logAudit(
      { employeeNumber: actorEmployeeNumber },
      "Updated leave request",
      "leave_request",
      requestId,
      employeeNumber,
      {
        operation: "update",
        description: sourceLabel ? `${decisionText} via ${sourceLabel}` : decisionText,
        leave_code,
        leave_date: leave_date ? String(leave_date).slice(0, 10) : null,
        ...(decision_context?.audit_source ? { source: String(decision_context.audit_source).slice(0, 80) } : {}),
        changes: transitionChanges,
      },
    );
  } catch (e) {
    console.error("[leave] transition side effects:", e.message);
  } finally {
    // The balance it deducted / restored is logged right after the decision
    if (typeof result.runPendingAudits === "function") result.runPendingAudits();
  }
};

// ============================================================
// Attendance Fill Leave (Attendance Modification → FILL REMARKS)
//
// HR fills one DTR day as leave in a single step: a leave_request is filed and moved
// straight to "Approved by HR" through transitionLeaveRequest, so credits, the ledger,
// the payroll lock and the DTR "on leave" handling are the same as a normal approval.
// The attendancerecord row gets the official schedule plus a `leave_fill` JSON that keeps
// the row as it was before (null when the fill created the row).
// Void cancels that request (the normal reversal restores the credits) and puts the row
// back. Cancelling/denying the request from the Leave module restores the row the same way.
// ============================================================
const LEAVE_FILL_TIME_FIELDS = ["timeIN", "breaktimeIN", "breaktimeOUT", "timeOUT"];

const leaveFillQuery = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });

const parseLeaveFill = (raw) => {
  if (!raw) return null;
  if (typeof raw === "object") return raw;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch (_e) {
    return null;
  }
};

const fetchAttendanceRowForFill = async (employeeNumber, date) => {
  const rows = await leaveFillQuery(
    `SELECT id, timeIN, breaktimeIN, breaktimeOUT, timeOUT, remarks, autofill_remarks, leave_fill
       FROM attendancerecord WHERE personID = ? AND date = ? LIMIT 1`,
    [employeeNumber, date],
  );
  return rows?.[0] || null;
};

/** Official schedule for the date (same lookup as syncApprovedLeaveToAttendanceRecord). */
const fetchOfficialTimeForFill = async (employeeNumber, date) => {
  const rows = await leaveFillQuery(
    `SELECT officialTimeIN, officialTimeOUT, officialBreaktimeIN, officialBreaktimeOUT
       FROM officialtime
      WHERE employeeID = ? AND day = DAYNAME(?) AND ? BETWEEN startDate AND endDate
      ORDER BY startDate DESC LIMIT 1`,
    [employeeNumber, date, date],
  );
  const ot = rows?.[0];
  if (!ot || punchFieldEmpty(ot.officialTimeIN) || punchFieldEmpty(ot.officialTimeOUT)) return null;
  return {
    timeIN: ot.officialTimeIN,
    breaktimeIN: ot.officialBreaktimeIN || null,
    breaktimeOUT: ot.officialBreaktimeOUT || null,
    timeOUT: ot.officialTimeOUT,
  };
};

/** "08:00:00 AM" / "08:00 AM" / "13:00:00" → minutes after midnight (null if unreadable). */
const clockToMinutes = (v) => {
  const m = String(v || "").trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10) % (m[3] ? 12 : 24);
  if (m[3] && m[3].toUpperCase() === "PM") h += 12;
  return h * 60 + parseInt(m[2], 10);
};

const scheduleHours = (inV, outV, brkIn, brkOut) => {
  const a = clockToMinutes(inV);
  const b = clockToMinutes(outV);
  if (a == null || b == null || b <= a) return 0;
  const bi = clockToMinutes(brkIn);
  const bo = clockToMinutes(brkOut);
  const brk = bi != null && bo != null && bo > bi ? bo - bi : 0;
  return Number(((b - a - brk) / 60).toFixed(2));
};

const WEEKDAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** The official-time week in force on `date`: hours per weekday and the weekly total. */
const fetchOfficialWeekForFill = async (employeeNumber, date) => {
  const rows = await leaveFillQuery(
    `SELECT day, officialTimeIN, officialTimeOUT, officialBreaktimeIN, officialBreaktimeOUT, startDate
       FROM officialtime
      WHERE employeeID = ? AND ? BETWEEN startDate AND endDate
      ORDER BY startDate DESC`,
    [employeeNumber, date],
  );
  const byDay = new Map();
  (rows || []).forEach((r) => {
    if (!byDay.has(r.day)) byDay.set(r.day, r); // latest version per weekday
  });
  const days = WEEKDAY_ORDER.filter((d) => byDay.has(d))
    .map((d) => {
      const r = byDay.get(d);
      return { day: d, hours: scheduleHours(r.officialTimeIN, r.officialTimeOUT, r.officialBreaktimeIN, r.officialBreaktimeOUT) };
    })
    .filter((d) => d.hours > 0);
  return { days, weeklyHours: Number(days.reduce((s, d) => s + d.hours, 0).toFixed(2)) };
};

const CSC_CATEGORY_LABELS = {
  non_academic: "Non-Academic",
  academic_40: "Academic — 40 hours",
  academic_30: "Academic — 30 hours",
  jo_cos: "Job Order / COS",
};

/** Adjustment Report rows (same table the Attendance Modification save writes). */
const writeLeaveFillAdjustmentLog = (approvedBy, { personID, date, operationType, remarks, changes }) => {
  const rows = (changes || []).filter((c) => String(c.before ?? "") !== String(c.after ?? ""));
  if (!rows.length) return;
  const typeOf = { timeIN: "Time In", breaktimeIN: "Breaktime In", breaktimeOUT: "Breaktime Out", timeOUT: "Time Out" };
  const values = rows.map(({ field, before, after }) => [
    String(personID),
    String(date),
    null,
    field,
    typeOf[field] || "Manual Entry",
    before || null,
    after || null,
    operationType,
    remarks || null,
    null,
    approvedBy || null,
  ]);
  db.query(
    `INSERT INTO attendance_adjustment_log
       (personID, originalDate, dayOfWeek, fieldName, adjustmentType,
        valueBefore, valueAfter, operationType, remarks, autofill_remarks, approvedBy)
     VALUES ?`,
    [values],
    (err) => {
      if (err) console.error("[leave-fill] adjustment log:", err.message);
    },
  );
};

/** Non-empty times/remarks of a row — what `leave_fill.previous` keeps for Void. */
const LEAVE_FILL_SNAPSHOT_FIELDS = [...LEAVE_FILL_TIME_FIELDS, "remarks", "autofill_remarks"];
const snapshotForFill = (row) =>
  Object.fromEntries(
    LEAVE_FILL_SNAPSHOT_FIELDS.map((k) => [k, row?.[k]]).filter(([, v]) => v != null && String(v).trim() !== ""),
  );

/**
 * The fill's leave details, read from its leave_request (leave_fill itself only keeps the
 * request id, who filled it and the pre-fill times).
 */
const fetchLeaveFillInfo = async (requestId) => {
  const rows = await leaveFillQuery(
    `SELECT lr.id, lr.status, lr.leave_code, lr.deduction_charge_to, lr.deduction_applied_hours,
            lr.deduction_balance_before_hours, lr.deduction_balance_after_hours, lr.created_at,
            lt.leave_description, ltc.leave_description AS charge_description
       FROM leave_request lr
       LEFT JOIN leave_table lt ON TRIM(lt.leave_code) = TRIM(lr.leave_code)
       LEFT JOIN leave_table ltc ON TRIM(ltc.leave_code) = TRIM(lr.deduction_charge_to)
      WHERE lr.id = ? LIMIT 1`,
    [requestId],
  );
  return rows?.[0] || null;
};

/**
 * Put the attendancerecord row back to how it was before the leave fill.
 * When `requestId` is given, only a fill made by that leave request is restored.
 * Safe to call twice: the second call finds no fill and does nothing.
 */
const restoreAttendanceLeaveFill = async ({ employeeNumber, leave_date, requestId = null, actorEmployeeNumber = null, reason = "" }) => {
  const emp = String(employeeNumber || "").trim();
  const date = toMysqlDateOnly(leave_date);
  if (!emp || !date) return { restored: false };
  const row = await fetchAttendanceRowForFill(emp, date);
  const fill = parseLeaveFill(row?.leave_fill);
  if (!row || !fill) return { restored: false };
  if (requestId != null && Number(fill.leave_request_id) !== Number(requestId)) return { restored: false };
  const info = await fetchLeaveFillInfo(fill.leave_request_id).catch(() => null);

  // Fields missing from `previous` were empty before the fill. The row is always kept so
  // the void reason stays on record; empty times read as a day without punches.
  const prev = fill.previous || {};
  const voidReason = String(reason || "").trim() || "Voided";
  await leaveFillQuery(
    `UPDATE attendancerecord
        SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?,
            remarks = ?, autofill_remarks = ?, leave_fill = NULL, leave_fill_void_reason = ?
      WHERE id = ?`,
    [
      prev?.timeIN ?? null,
      prev?.breaktimeIN ?? null,
      prev?.breaktimeOUT ?? null,
      prev?.timeOUT ?? null,
      prev?.remarks ?? null,
      prev?.autofill_remarks ?? null,
      voidReason,
      row.id,
    ],
  );

  writeLeaveFillAdjustmentLog(actorEmployeeNumber, {
    personID: emp,
    date,
    operationType: "UPDATE",
    remarks: `Leave fill voided (${info?.leave_code || "leave"} · leave_request #${fill.leave_request_id}) · ${voidReason}`,
    changes: LEAVE_FILL_TIME_FIELDS.map((f) => ({ field: f, before: row[f], after: prev[f] ?? null })),
  });
  try {
    notifyAttendanceChanged("updated", {
      scope: "leave-fill-voided",
      personIDs: [emp],
      dates: [date],
      recordIds: [row.id],
    });
  } catch (_n) {}
  return { restored: true, voidReason };
};

/**
 * Everything the Fill Leave dropdown and modal need for one employee/day, computed by
 * the same functions the approval uses (balances are the server's, not the browser's).
 */
const buildAttendanceFillContext = async (employeeNumber, date) => {
  const { map: balanceTypeMap } = await loadBalanceTypeMap();
  const [profile, leaveRows, { hoursPerDay, rateSource }, employmentTypeName, employeeName] = await Promise.all([
    leaveRules.fetchEmployeeProfile(employeeNumber),
    leaveFillQuery("SELECT leave_code, leave_description, gender_restriction FROM leave_table ORDER BY leave_code").catch(() =>
      leaveFillQuery("SELECT leave_code, leave_description FROM leave_table ORDER BY leave_code"),
    ),
    resolveHoursPerDay(employeeNumber, date),
    fetchEmploymentTypeName(employeeNumber),
    getEmployeeFullName(employeeNumber),
  ]);

  const types = (leaveRows || [])
    .map((r) => ({
      code: String(r.leave_code || "").trim().toUpperCase(),
      description: r.leave_description || r.leave_code,
      gender_restriction: r.gender_restriction || null,
    }))
    .filter((t) => t.code && !leaveRules.genderMismatch(t.gender_restriction, profile.sex));

  const chargeCodesByType = {};
  const allCodes = new Set();
  types.forEach((t) => {
    chargeCodesByType[t.code] = leaveRules.allowedChargeCodes(t.code, profile.categoryCode);
    chargeCodesByType[t.code].forEach((c) => allCodes.add(c));
  });
  const balanceHours = {};
  await Promise.all(
    [...allCodes].map(async (c) => {
      const h = await getRemainingForChargeCode(employeeNumber, c).catch(() => 0);
      balanceHours[c] = Number((Number(h) || 0).toFixed(4));
    }),
  );
  const descByCode = Object.fromEntries(types.map((t) => [t.code, t.description]));

  const [nonWorking, officialTime, officialWeek, existingRequest, payrollLockedMonths, row] = await Promise.all([
    leaveRules.findNonWorkingDates(employeeNumber, [date]),
    fetchOfficialTimeForFill(employeeNumber, date),
    fetchOfficialWeekForFill(employeeNumber, date),
    getFiledLeaveRequestForDate({ employeeNumber, leave_date: date }),
    leaveRules.findPayrollLockedMonths(employeeNumber, [date]),
    fetchAttendanceRowForFill(employeeNumber, date),
  ]);
  const holiday = (nonWorking || []).find((n) => n.kind === "holiday") || null;

  return {
    employeeNumber,
    employeeName: employeeName || "",
    leave_date: date,
    employmentTypeName: employmentTypeName || profile.categoryLabel || null,
    cscCategory: profile.categoryCode,
    cscCategoryLabel: CSC_CATEGORY_LABELS[profile.categoryCode] || null,
    noLeaveBenefits: profile.isJobOrder,
    hoursPerDay: Number((Number(hoursPerDay) || 8).toFixed(4)),
    rateSource: rateSource || null,
    holiday,
    officialTime,
    officialDayHours: officialTime
      ? scheduleHours(officialTime.timeIN, officialTime.timeOUT, officialTime.breaktimeIN, officialTime.breaktimeOUT)
      : 0,
    officialWeek,
    existingRequest: existingRequest
      ? { id: existingRequest.id, leave_code: existingRequest.leave_code, status: Number(existingRequest.status), leave_description: existingRequest.leave_description }
      : null,
    payrollLockedMonths,
    alreadyFilled: !!parseLeaveFill(row?.leave_fill),
    leaveTypes: types.map((t) => ({
      code: t.code,
      description: t.description,
      day_hours: usesScheduleHours(t.code, balanceTypeMap) ? Number((Number(hoursPerDay) || 8).toFixed(4)) : FIXED_DAY_HOURS,
      remaining_hours: balanceHours[t.code] ?? 0,
      allowed_charge_codes: chargeCodesByType[t.code],
    })),
    balances: Object.fromEntries(
      [...allCodes].map((c) => [c, { code: c, description: descByCode[c] || c, remaining_hours: balanceHours[c] ?? 0 }]),
    ),
  };
};

const readFillParams = (src) => ({
  emp: String(src?.employeeNumber || "").trim(),
  date: toMysqlDateOnly(src?.leave_date || src?.date),
});

// Leave types (with current balances) and day checks for the Fill Leave dropdown + modal.
router.get("/leave_request/attendance-fill/options", requireAdmin, async (req, res) => {
  const { emp, date } = readFillParams(req.query);
  if (!emp || !date) return res.status(400).json({ error: "employeeNumber and date (YYYY-MM-DD) are required" });
  try {
    res.json(await buildAttendanceFillContext(emp, date));
  } catch (e) {
    sendLeaveError(res, e, "Failed to load leave fill options");
  }
});

// Fill a DTR day as HR-approved leave and deduct the chosen balance.
router.post("/leave_request/attendance-fill", requireAdmin, async (req, res) => {
  const { emp, date } = readFillParams(req.body);
  const code = String(req.body?.leave_code || "").trim().toUpperCase();
  const chargeTo = String(req.body?.charge_to || code).trim().toUpperCase();
  const { deduction_hours, rate_decimal } = req.body || {};
  const overrideReason = String(req.body?.override_reason || "").trim();
  // HR override for a holiday: same rule as filing in Leave Requests (admin roles + a reason).
  const holidayOverrideReason = String(req.body?.non_working_override_reason || "").trim();
  const holidayOverride = isAdminRole(req.user?.role) && req.body?.allow_non_working_days === true && !!holidayOverrideReason;
  // Filling here skips the manager/President steps, so it goes through the HR fallback (reason recorded in the workflow events).
  const approvalReason = String(req.body?.approval_override_reason || "").trim();
  const actorEmployeeNumber = getActorEmployeeNumber(req);
  if (!emp || !date || !code) {
    return res.status(400).json({ error: "employeeNumber, leave_date and leave_code are required" });
  }
  if (approvalReason.length < 10 || approvalReason.length > 1000) {
    return res.status(400).json({ error: "Enter an override reason of 10 to 1000 characters." });
  }

  let requestId = null;
  try {
    const ctx = await buildAttendanceFillContext(emp, date);
    const leaveType = ctx.leaveTypes.find((t) => t.code === code);
    if (ctx.noLeaveBenefits) {
      await leaveRules.assertEligibleToFile(emp, { leave_code: code });
    }
    if (!leaveType) throw new LeaveRuleError(400, "UNKNOWN_LEAVE_TYPE", `Leave type "${code}" is not available for this employee.`);
    if (ctx.holiday && !holidayOverride) {
      throw new LeaveRuleError(400, "NON_WORKING_DAY", `${date} is a holiday (${ctx.holiday.reason}). Leave is not counted on holidays.`);
    }
    if (!ctx.officialTime) {
      throw new LeaveRuleError(400, "NO_OFFICIAL_TIME", `No official time on ${date}, so there is no workday to fill as leave.`);
    }
    if (ctx.alreadyFilled) throw new LeaveRuleError(409, "ALREADY_FILLED", `${date} is already filled as leave. Void it first.`);
    if (ctx.existingRequest) {
      throw new LeaveRuleError(
        409,
        "DUPLICATE_LEAVE_DATE",
        `A ${ctx.existingRequest.leave_description || ctx.existingRequest.leave_code} request (${LEAVE_STATUS_LABELS[ctx.existingRequest.status] || "open"}) already exists for ${date}. Handle it in Leave Requests.`,
      );
    }
    await leaveRules.assertNotPayrollLocked(emp, [date], "fill leave");
    leaveRules.assertChargeAllowed(code, chargeTo, ctx.cscCategory);

    const before = await fetchAttendanceRowForFill(emp, date);

    const ins = await leaveFillQuery(
      "INSERT INTO leave_request (employeeNumber, leave_code, leave_date, status, created_at) VALUES (?, ?, ?, 0, NOW())",
      [emp, code, date],
    );
    requestId = ins.insertId;
    req.leaveHrFallback = { requestId, reason: approvalReason };

    const decision_context = {
      charge_to: chargeTo,
      override_reason: overrideReason || null,
      source: "attendance_fill",
      ...(ctx.holiday && holidayOverride ? { holiday_override_reason: holidayOverrideReason } : {}),
    };
    let result;
    try {
      result = await transitionLeaveRequest({
        req,
        requestId,
        newStatus: 2,
        actorEmployeeNumber,
        isAdmin: true,
        deductionInput: { deduction_hours, rate_decimal, charge_to: chargeTo, decision_context },
      });
    } catch (e) {
      // Nothing was deducted (the transition rolled back), so drop the pending row.
      await leaveFillQuery("DELETE FROM leave_request WHERE id = ? AND status = 0", [requestId]).catch(() => {});
      throw e;
    }

    // Only what leave_request does not already hold: the link, who filled, pre-fill times.
    const previous = snapshotForFill(before);
    const fill = {
      leave_request_id: requestId,
      filled_by: actorEmployeeNumber,
      ...(Object.keys(previous).length ? { previous } : {}),
    };
    const ot = ctx.officialTime;
    try {
      if (before) {
        await leaveFillQuery(
          "UPDATE attendancerecord SET timeIN = ?, breaktimeIN = ?, breaktimeOUT = ?, timeOUT = ?, leave_fill = ?, leave_fill_void_reason = NULL WHERE id = ?",
          [ot.timeIN, ot.breaktimeIN, ot.breaktimeOUT, ot.timeOUT, JSON.stringify(fill), before.id],
        );
      } else {
        await leaveFillQuery(
          `INSERT INTO attendancerecord (personID, date, day, timeIN, breaktimeIN, breaktimeOUT, timeOUT, leave_fill)
           VALUES (?, ?, DAYNAME(?), ?, ?, ?, ?, ?)`,
          [emp, date, date, ot.timeIN, ot.breaktimeIN, ot.breaktimeOUT, ot.timeOUT, JSON.stringify(fill)],
        );
      }
    } catch (writeErr) {
      // Keep credits and DTR in step: undo the approval (restores the credits).
      console.error("[leave-fill] attendance write:", writeErr.message);
      try {
        const undo = await transitionLeaveRequest({ req, requestId, newStatus: 4, actorEmployeeNumber, isAdmin: true });
        await runLeaveTransitionSideEffects({ result: undo, actorEmployeeNumber, mode: "single" });
      } catch (undoErr) {
        console.error(`[leave-fill] could not undo leave_request:${requestId}:`, undoErr.message);
      }
      throw new LeaveRuleError(500, "FILL_WRITE_FAILED", "Could not update the attendance record. The deduction was undone.");
    }

    const { hoursPerDay: fillDayLen } = await resolveLeaveDayHours(emp, date, result.chargeCode || code);
    writeLeaveFillAdjustmentLog(actorEmployeeNumber, {
      personID: emp,
      date,
      operationType: before ? "UPDATE" : "INSERT",
      remarks: `Leave fill: ${leaveType.description} (${code})${result.chargeCode !== code ? ` charged to ${result.chargeCode}` : ""} · −${(result.delta / fillDayLen).toFixed(3)}d · leave_request #${requestId}`,
      changes: LEAVE_FILL_TIME_FIELDS.map((f) => ({ field: f, before: before ? before[f] : null, after: ot[f] })),
    });

    // Ledger/decision logs and DTR sync (the sync skips: the row now has the schedule).
    await runLeaveTransitionSideEffects({ result, actorEmployeeNumber, mode: "single", decision_context });
    try {
      logAudit(
        { employeeNumber: actorEmployeeNumber },
        `Filled Leave | ${date} | ${leaveType.description} (${code})`,
        "Attendance Leave Fill",
        requestId,
        emp,
        {
          operation: before ? "update" : "create",
          changes: [
            ...diffRows(
              before ? "update" : "create",
              before ? Object.fromEntries(LEAVE_FILL_TIME_FIELDS.map((f) => [f, before[f]])) : null,
              Object.fromEntries(LEAVE_FILL_TIME_FIELDS.map((f) => [f, ot[f]])),
            ).map((c) => ({ ...c, date })),
            { field: "leave", label: "Charged to", date, old: null, new: `${result.chargeCode} · −${(result.delta / fillDayLen).toFixed(3)} day(s)` },
          ],
        },
      );
    } catch (_a) {}
    try {
      const actorName = await getEmployeeFullName(actorEmployeeNumber);
      await insertTransactionLog(
        emp,
        `${formatUserDisplayName(actorEmployeeNumber, actorName)} filled ${date} as ${leaveType.description} (${code}) from Attendance Modification (leave request #${requestId}).`,
        actorEmployeeNumber,
      );
    } catch (_l) {}
    try {
      notifyAttendanceChanged("updated", { scope: "leave-fill", personIDs: [emp], dates: [date] });
    } catch (_n) {}
    emitLeaveChange("leaveRequestChanged");
    emitLeaveChange("leaveAssignmentChanged");

    res.json({
      message: "Leave filled",
      leave_date: date,
      // Same shape the attendance view endpoints return for the row.
      row: {
        timeIN: ot.timeIN,
        breaktimeIN: ot.breaktimeIN,
        breaktimeOUT: ot.breaktimeOUT,
        timeOUT: ot.timeOUT,
        leave_fill: JSON.stringify(fill),
        leave_fill_code: code,
        leave_fill_description: leaveType.description,
        leave_fill_charge_to: result.chargeCode,
        leave_fill_void_reason: null,
      },
      deducted_hours: result.delta,
    });
  } catch (e) {
    if (!(e instanceof LeaveRuleError) && !(e instanceof leaveRules.LeaveRequestRuleError)) {
      console.error("[leave-fill]", e?.message);
    }
    sendLeaveError(res, e, "Failed to fill leave");
  }
});

// Details for the View dialog: the stored fill, its leave request, and whether Void is allowed.
router.get("/leave_request/attendance-fill/detail", requireAdmin, async (req, res) => {
  const { emp, date } = readFillParams(req.query);
  if (!emp || !date) return res.status(400).json({ error: "employeeNumber and date (YYYY-MM-DD) are required" });
  try {
    const row = await fetchAttendanceRowForFill(emp, date);
    const fill = parseLeaveFill(row?.leave_fill);
    if (!fill) return res.status(404).json({ error: "This day is not filled as leave." });
    const [info, payrollLockedMonths, filledByName] = await Promise.all([
      fetchLeaveFillInfo(fill.leave_request_id),
      leaveRules.findPayrollLockedMonths(emp, [date]),
      fill.filled_by ? getEmployeeFullName(fill.filled_by) : Promise.resolve(""),
    ]);
    const status = info ? Number(info.status) : null;
    const num = (v) => (v == null ? null : Number(v));
    res.json({
      leave_date: date,
      leave_fill: {
        leave_request_id: fill.leave_request_id,
        leave_code: info?.leave_code || null,
        leave_description: info?.leave_description || info?.leave_code || null,
        charge_to: info?.deduction_charge_to || null,
        charge_description: info?.charge_description || info?.deduction_charge_to || null,
        deduction_hours: num(info?.deduction_applied_hours),
        balance_before_hours: num(info?.deduction_balance_before_hours),
        balance_after_hours: num(info?.deduction_balance_after_hours),
        filled_by: fill.filled_by || null,
        filled_by_name: fill.filled_by ? formatUserDisplayName(fill.filled_by, filledByName) : null,
        filled_at: info?.created_at || null,
        previous: fill.previous || {},
      },
      current: Object.fromEntries(LEAVE_FILL_TIME_FIELDS.map((f) => [f, row[f] ?? null])),
      request: info ? { id: info.id, status, status_label: LEAVE_STATUS_LABELS[status] || String(status) } : null,
      payrollLockedMonths,
      canVoid: payrollLockedMonths.length === 0,
    });
  } catch (e) {
    sendLeaveError(res, e, "Failed to load leave fill");
  }
});

// Void a leave fill: cancel its HR-approved request (credits restored) and restore the DTR row.
router.post("/leave_request/attendance-fill/void", requireAdmin, async (req, res) => {
  const { emp, date } = readFillParams(req.body);
  const reason = String(req.body?.reason || "").trim();
  const actorEmployeeNumber = getActorEmployeeNumber(req);
  if (!emp || !date) return res.status(400).json({ error: "employeeNumber and leave_date are required" });
  if (!reason) return res.status(400).json({ error: "A reason is required to void a leave fill." });
  try {
    const row = await fetchAttendanceRowForFill(emp, date);
    const fill = parseLeaveFill(row?.leave_fill);
    if (!fill) throw new LeaveRuleError(404, "NOT_FILLED", "This day is not filled as leave.");
    await leaveRules.assertNotPayrollLocked(emp, [date], "void this leave fill");

    // Read before the reversal, which clears the request's deduction fields.
    const info = await fetchLeaveFillInfo(fill.leave_request_id);
    let result = null;
    if (info && Number(info.status) === 2) {
      result = await transitionLeaveRequest({
        req,
        requestId: Number(fill.leave_request_id),
        newStatus: 4,
        actorEmployeeNumber,
        isAdmin: true,
        reversalInput: {
          reason: `Leave fill voided · ${reason}`,
          metadata: { source: "attendance_fill_void", void_reason: reason },
        },
      });
    }
    // Restore first (with the void reason); the side effects below then find nothing to restore.
    const restoredFill = await restoreAttendanceLeaveFill({ employeeNumber: emp, leave_date: date, actorEmployeeNumber, reason });
    if (result) await runLeaveTransitionSideEffects({ result, actorEmployeeNumber, mode: "single" });

    try {
      const prev = fill.previous || {};
      logAudit(
        { employeeNumber: actorEmployeeNumber },
        `Voided Leave Fill | ${date} | ${info?.leave_description || info?.leave_code || "Leave"}`,
        "Attendance Leave Fill",
        Number(fill.leave_request_id) || null,
        emp,
        {
          operation: "update",
          void_reason: reason,
          remarks: reason,
          changes: diffRows(
            "update",
            Object.fromEntries(LEAVE_FILL_TIME_FIELDS.map((f) => [f, row?.[f] ?? null])),
            Object.fromEntries(LEAVE_FILL_TIME_FIELDS.map((f) => [f, prev[f] ?? null])),
          ).map((c) => ({ ...c, date })),
        },
      );
    } catch (_a) {}

    try {
      const actorName = await getEmployeeFullName(actorEmployeeNumber);
      await insertTransactionLog(
        emp,
        `${formatUserDisplayName(actorEmployeeNumber, actorName)} voided the ${info?.leave_description || info?.leave_code || "leave"} leave fill for ${date} (leave request #${fill.leave_request_id}). Reason: ${reason}`,
        actorEmployeeNumber,
      );
    } catch (_l) {}
    emitLeaveChange("leaveRequestChanged");
    emitLeaveChange("leaveAssignmentChanged");

    res.json({
      message: "Leave fill voided",
      leave_date: date,
      restored_hours: result?.restored ?? 0,
      charge_to: result?.chargeCode || info?.deduction_charge_to || null,
      previous: fill.previous || {},
      void_reason: restoredFill?.voidReason || reason,
    });
  } catch (e) {
    sendLeaveError(res, e, "Failed to void leave fill");
  }
});

// ============================================================
// POST /leave_request
//
// Files one Pending row per date. Credits are never touched here; they move only when HR
// approves. Non-admins may file only for themselves.
// ============================================================
router.post("/leave_request", async (req, res) => {
  try{await leaveWorkflow.ensure();}catch(e){return res.status(503).json({error:'Leave filing is temporarily unavailable.'});}
  const applicationId=require('crypto').randomUUID();
  const { employeeNumber, leave_code, leave_dates } = req.body || {};
  const actorEmployeeNumber = getActorEmployeeNumber(req, employeeNumber);
  const emp = String(employeeNumber || "").trim();
  const code = String(leave_code || "").trim();

  if (!emp || !code) {
    return res.status(400).json({ error: "employeeNumber and leave_code are required" });
  }
  if (!isAdminRole(req.user?.role) && !employeeNumbersMatch(emp, req.user?.employeeNumber)) {
    return res.status(403).json({ error: "You can only file leave requests for yourself." });
  }

  const rawDates = (Array.isArray(leave_dates) ? leave_dates : [leave_dates]).filter(
    (d) => d != null && String(d).trim() !== "",
  );
  const dates = [...new Set(rawDates.map(toMysqlDateOnly))];
  if (!rawDates.length || dates.some((d) => !d)) {
    return res.status(400).json({ error: "At least one valid leave date (YYYY-MM-DD) is required" });
  }
  dates.sort();

  const queryAsync = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
    });

  try {
    const leaveTypeRows = await queryAsync(
      "SELECT leave_code, leave_description, gender_restriction FROM leave_table WHERE TRIM(leave_code) = TRIM(?) LIMIT 1",
      [code],
    ).catch(() =>
      // Older schema without gender_restriction.
      queryAsync("SELECT leave_code, leave_description FROM leave_table WHERE TRIM(leave_code) = TRIM(?) LIMIT 1", [code]),
    );
    if (!leaveTypeRows.length) {
      return res.status(400).json({ error: `Unknown leave type "${code}"` });
    }
    const leave_description = leaveTypeRows[0].leave_description || code;

    // CSC eligibility: JO/COS have no leave benefits; gender-restricted types.
    await leaveRules.assertEligibleToFile(emp, leaveTypeRows[0]);

    // Holidays are refused (HR may override with a reason). Days outside the employee's
    // official-time schedule are allowed, with a warning returned in `notices`.
    const nonWorkingAll = await leaveRules.findNonWorkingDates(emp, dates);
    const nonWorking = nonWorkingAll.filter((n) => n.kind === "holiday");
    const unscheduled = nonWorkingAll.filter((n) => n.kind === "no_schedule");
    const overrideReason = String(req.body?.non_working_override_reason || "").trim();
    const hrOverride = isAdminRole(req.user?.role) && req.body?.allow_non_working_days === true && overrideReason;
    if (nonWorking.length && !hrOverride) {
      return res.status(400).json({
        code: "NON_WORKING_DAY",
        error: `Leave is not counted on holidays (CSC MC 41 s.1998). Holiday: ${nonWorking
          .map((n) => `${n.date} (${n.reason})`)
          .join(", ")}.`,
        dates: nonWorking,
      });
    }
    const notices = leaveRules.filingNotices(code, dates);
    if (unscheduled.length) {
      notices.push({
        code: "NO_SCHEDULE",
        message: `No official time schedule on: ${unscheduled.map((n) => `${n.date} (${n.reason})`).join(", ")}. HR will check these dates.`,
        dates: unscheduled,
      });
    }

    const dupResult = await withNamedLock(`file:${emp}`, async () => {
    const duplicates = await queryAsync(
      `SELECT DATE_FORMAT(leave_date, '%Y-%m-%d') AS d
       FROM leave_request
       WHERE CAST(employeeNumber AS CHAR) = CAST(? AS CHAR)
         AND leave_date IN (${dates.map(() => "?").join(",")})
         AND status IN (0, 1, 2)`,
      [emp, ...dates],
    );
    if (duplicates.length) {
      return { taken: [...new Set(duplicates.map((r) => r.d))].sort() };
    }

    const conn = await getPromiseConnection();
    try {
      await conn.beginTransaction();
      for (const date of dates) {
        await conn.execute(
          "INSERT INTO leave_request (employeeNumber, leave_code, leave_date, status, created_at,application_id) VALUES (?, ?, ?, 0, NOW(),?)",
          [emp, code, date,applicationId],
        );
      }
      await conn.commit();
    } catch (txErr) {
      await conn.rollback();
      throw txErr;
    } finally {
      conn.release();
    }
    return {};
    });
    if (dupResult.taken) {
      return res.status(409).json({
        error: `A leave request already exists for: ${dupResult.taken.join(", ")}`,
        code: "DUPLICATE_LEAVE_DATE",
        dates: dupResult.taken,
      });
    }

    try {
      const [actorFullName, requesterFullName] = await Promise.all([
        getEmployeeFullName(actorEmployeeNumber),
        getEmployeeFullName(emp),
      ]);
      const requestMessage = buildLeaveTransactionMessage({
        action: "request",
        actorDisplayName: formatUserDisplayName(actorEmployeeNumber, actorFullName),
        requesterDisplayName: formatUserDisplayName(emp, requesterFullName),
        leaveDesc: leave_description,
        leaveDates: dates,
      });
      await insertTransactionLog(emp, requestMessage, actorEmployeeNumber);
      if (nonWorking.length && hrOverride) {
        await insertTransactionLog(
          emp,
          `Filed on non-working day(s) by HR override: ${nonWorking.map((n) => `${n.date} (${n.reason})`).join(", ")} — reason: ${overrideReason}`,
          actorEmployeeNumber,
        );
      }
      logAudit(
        { employeeNumber: actorEmployeeNumber },
        `Submit Leave Request - ${leave_description} (${dates.length} day(s))`,
        "leave_request",
        null,
        emp,
        {
          operation: "create",
          changes: dates.map((d) => ({
            field: "date",
            label: leave_description,
            date: String(d).slice(0, 10),
            old: null,
            new: "Pending",
          })),
        },
      );
    } catch (logErr) {
      console.error("[leave_request] submit log:", logErr.message);
    }

    emitLeaveChange("leaveRequestChanged");
    res.json({ message: "Leave requests created successfully", count: dates.length, notices });
  } catch (err) {
    if (err instanceof leaveRules.LeaveRequestRuleError) {
      return sendLeaveError(res, err, "Failed to create leave requests");
    }
    console.error("Error creating leave requests:", err);
    logAudit({ employeeNumber: actorEmployeeNumber }, "Submit Leave Request Failed", "leave_request", null, emp);
    if (!res.headersSent) res.status(500).json({ error: "Failed to create leave requests" });
  }
});

// ============================================================
// PUT /leave_request/bulk-update
//
// Applies the same transition to each id through transitionLeaveRequest (one transaction
// per row). HR bulk approve (status 2) requires hr_approval_rate and/or deduction_hours_each.
// Any row failure is reported with its reason; successful rows stay committed.
// ============================================================
// The HR credit review is where the President's paper signature is recorded: submitting it approves the request and applies the deduction.
const HR_RECORDED_FINAL = {
  mode: 'president_signed_on_paper',
  reason: "The President's final approval was signed on paper; HR recorded it by submitting the credit review.",
};

router.put("/leave_request/bulk-update", requireAdmin, async (req, res) => {
  const { ids, status, hr_approval_rate, deduction_hours_each, charge_to, decision_context } = req.body || {};
  const actorEmployeeNumber = getActorEmployeeNumber(req);
  if (!Array.isArray(ids) || !ids.length) {
    return res.status(400).json({ error: "ids must be a non-empty array" });
  }
  const newStatus = Number(status);
  if (![0, 1, 2, 3, 4].includes(newStatus)) {
    return res.status(400).json({ error: "Invalid status value" });
  }
  if (newStatus === 2) {
    const rate = parseFloat(hr_approval_rate);
    const hoursEach = parseFloat(deduction_hours_each);
    if (!(Number.isFinite(rate) && rate > 0) && !(Number.isFinite(hoursEach) && hoursEach > 0)) {
      return res.status(400).json({
        error: "Bulk HR approval requires hr_approval_rate and/or deduction_hours_each in the request body.",
      });
    }
  }

  const results = [];
  for (const rawId of ids) {
    const requestId = parseInt(rawId, 10);
    if (!Number.isFinite(requestId)) {
      results.push({ id: rawId, ok: false, error: "Invalid id" });
      continue;
    }
    try {
      if (newStatus === 2) req.leaveHrFallback = { requestId, ...HR_RECORDED_FINAL };
      const result = await transitionLeaveRequest({
        req,
        requestId,
        newStatus,
        actorEmployeeNumber,
        isAdmin: true,
        deductionInput: {
          deduction_hours: deduction_hours_each,
          rate_decimal: hr_approval_rate,
          charge_to,
          decision_context,
        },
      });
      await runLeaveTransitionSideEffects({ result, actorEmployeeNumber, mode: "bulk", decision_context });
      results.push({ id: requestId, ok: true });
    } catch (e) {
      if ((Number(e?.status) || 500) >= 500) console.error("[bulk-update]", requestId, e?.message);
      results.push({ id: requestId, ok: false, error: e?.message || "Update failed", code: e?.code || null });
    }
  }

  emitLeaveChange("leaveRequestChanged");
  emitLeaveChange("leaveAssignmentChanged");

  const failed = results.filter((r) => !r.ok);
  const updated = results.length - failed.length;
  if (!failed.length) {
    return res.json({ message: newStatus === 2 ? "HR credit reviews submitted. Leave approved and credits deducted." : "Bulk update successful", updated, newStatus });
  }
  return res.status(409).json({
    error: `${updated} of ${results.length} request(s) updated. Failed: ${failed
      .map((f) => `#${f.id} (${f.error})`)
      .join("; ")}`,
    updated,
    failed,
    newStatus,
  });
});

// ============================================================
// PUT /leave_request/:id
//
// Single status change through transitionLeaveRequest. Admins may apply any allowed
// transition; employees may only cancel their own request before HR approval.
// ============================================================
router.put("/leave_request/:id", async (req, res) => {
  const requestId = parseInt(req.params.id, 10);
  if (!Number.isFinite(requestId)) {
    return res.status(400).json({ error: "Invalid leave request id" });
  }
  const newStatus = parseInt(req.body?.status, 10);
  const { deduction_hours, rate_decimal, charge_to, decision_context } = req.body || {};
  const actorEmployeeNumber = getActorEmployeeNumber(req);

  try {
    if (newStatus === 2 && isAdminRole(req.user?.role)) req.leaveHrFallback = { requestId, ...HR_RECORDED_FINAL };
    const result = await transitionLeaveRequest({
      req,
      requestId,
      newStatus,
      actorEmployeeNumber,
      isAdmin: isAdminRole(req.user?.role),
      deductionInput: { deduction_hours, rate_decimal, charge_to, decision_context },
    });
    await runLeaveTransitionSideEffects({ result, actorEmployeeNumber, mode: "single", decision_context });

    emitLeaveChange("leaveRequestChanged");
    if (result.kind !== "status") emitLeaveChange("leaveAssignmentChanged");
    res.json({
      id: requestId,
      employeeNumber: result.employeeNumber,
      leave_code: result.leave_code,
      leave_date: result.leave_date,
      status: newStatus,
      message: newStatus === 2 && isAdminRole(req.user?.role) ? "HR credit review submitted. Leave approved and credits deducted." : "Status updated successfully",
    });
  } catch (e) {
    logAudit(
      { employeeNumber: actorEmployeeNumber },
      "Update Leave Request Failed",
      "leave_request",
      requestId,
      null,
    );
    sendLeaveError(res, e, "Failed to update leave request");
  }
});

// ─── Leave credit usage ledger (transaction history + reconcile) ─────────────
router.get("/leave_credit_usage", requireAdmin, (req, res) => {
  const { employeeNumber, leave_code, leave_assignment_id } = req.query;
  let sql = `
    SELECT lcu.*
    FROM leave_credit_usage lcu
    WHERE 1 = 1
  `;
  const params = [];
  if (employeeNumber) {
    sql += ` AND lcu.employee_number = ?`;
    params.push(String(employeeNumber));
  }
  if (leave_code) {
    sql += ` AND TRIM(lcu.leave_code) = TRIM(?)`;
    params.push(String(leave_code));
  }
  if (leave_assignment_id) {
    sql += ` AND lcu.leave_assignment_id = ?`;
    params.push(parseInt(leave_assignment_id, 10));
  }
  sql += ` ORDER BY lcu.created_at DESC, lcu.id DESC LIMIT 1000`;
  db.query(sql, params, (err, rows) => {
    if (err) {
      console.error("[leave_credit_usage]", err.message);
      return res.status(500).json({ error: "Failed to fetch leave credit usage" });
    }
    res.json(rows || []);
  });
});

/** Sum leave hours posted for attendance tardiness (ledger: TARDINESS_DEDUCTION or legacy LEAVE_EARNING rows). */
router.get("/leave_credit_usage/tardiness_posted", requireAdmin, (req, res) => {
  const { employeeNumber, period_year, period_month, leave_code } = req.query;
  if (!employeeNumber || period_year == null || period_month == null) {
    return res.status(400).json({
      error: "employeeNumber, period_year, and period_month are required",
    });
  }
  const emp = String(employeeNumber).trim();
  const py = parseInt(period_year, 10);
  const pm = parseInt(period_month, 10);
  if (!emp || !Number.isFinite(py) || !Number.isFinite(pm)) {
    return res.status(400).json({ error: "Invalid employeeNumber or period" });
  }
  const lcRaw = leave_code != null ? String(leave_code).trim() : "";

  const tardinessWhere = `
    lcu.employee_number = ?
      AND lcu.voided_at IS NULL
      AND lcu.hours_delta < 0
      AND lcu.period_year = ?
      AND lcu.period_month = ?
      AND (
        lcu.source_type = 'TARDINESS_DEDUCTION'
        OR (lcu.source_type = 'LEAVE_EARNING' AND UPPER(IFNULL(le.entry_type, '')) = 'TARDINESS_DEDUCTION')
      )
  `;
  const paramsBase = [emp, py, pm];
  let sqlSum = `
    SELECT COALESCE(SUM(-lcu.hours_delta), 0) AS posted_hours
    FROM leave_credit_usage lcu
    LEFT JOIN leave_earnings le ON le.id = lcu.source_id AND lcu.source_type = 'LEAVE_EARNING'
    WHERE ${tardinessWhere}
  `;
  const paramsSum = [...paramsBase];
  if (lcRaw) {
    sqlSum += ` AND TRIM(lcu.leave_code) = TRIM(?)`;
    paramsSum.push(lcRaw);
  }
  db.query(sqlSum, paramsSum, (err, sRows) => {
    if (err) {
      console.error("[leave_credit_usage/tardiness_posted]", err.message);
      return res.status(500).json({ error: "Failed to sum tardiness deductions" });
    }
    const posted_hours =
      sRows && sRows[0] != null ? Number(sRows[0].posted_hours) || 0 : 0;

    let sqlLast = `
      SELECT lcu.leave_code
      FROM leave_credit_usage lcu
      LEFT JOIN leave_earnings le ON le.id = lcu.source_id AND lcu.source_type = 'LEAVE_EARNING'
      WHERE ${tardinessWhere}
    `;
    const paramsLast = [...paramsBase];
    if (lcRaw) {
      sqlLast += ` AND TRIM(lcu.leave_code) = TRIM(?)`;
      paramsLast.push(lcRaw);
    }
    sqlLast += ` ORDER BY lcu.id DESC LIMIT 1`;
    db.query(sqlLast, paramsLast, (e2, lRows) => {
      if (e2) {
        console.error("[leave_credit_usage/tardiness_posted:last]", e2.message);
        return res.json({ posted_hours, last_leave_code: null });
      }
      const last_leave_code =
        lRows && lRows[0] && lRows[0].leave_code != null
          ? String(lRows[0].leave_code).trim()
          : null;
      res.json({ posted_hours, last_leave_code });
    });
  });
});

router.post("/leave_credit_usage/reconcile", requireAdmin, async (req, res) => {
  const applyFix = req.body?.fix === true;
  const conn = await getPromiseConnection();
  try {
    const [assignments] = await conn.execute(
      `SELECT id, used_hours, total_hours, remaining_hours FROM leave_assignment`,
    );
    const mismatches = [];
    for (const r of assignments) {
      const { activeLines, usedFromLedger } = await fetchLedgerSumForAssignment(
        conn,
        r.id,
      );
      if (activeLines === 0) continue;
      const stored = parseDbHours(r.used_hours);
      if (Math.abs(stored - usedFromLedger) > 0.02) {
        mismatches.push({
          leave_assignment_id: r.id,
          stored_used_hours: stored,
          ledger_used_hours: usedFromLedger,
          diff: Number((stored - usedFromLedger).toFixed(4)),
        });
        if (applyFix) {
          await refreshLeaveAssignmentCacheFromLedger(conn, r.id);
        }
      }
    }
    res.json({
      checked: assignments.length,
      mismatchCount: mismatches.length,
      mismatches,
      fixed: applyFix,
    });
  } catch (e) {
    console.error("[leave_credit_usage/reconcile]", e.message);
    res.status(500).json({ error: e.message || "reconcile failed" });
  } finally {
    conn.release();
  }
});

// DELETE leave request — only for requests that never moved credits. An HR-approved
// request (or one with ledger history) must be cancelled instead so the deduction is
// reversed and the history is kept.
router.delete("/leave_request/:id", requireAdmin, (req, res) => {
  const actorEmpNum = getActorEmployeeNumber(req);
  // Fetch first so we have employee info for logging
  db.query(
    `SELECT lr.employeeNumber, lr.leave_code, lr.leave_date, lr.status, lt.leave_description,
            (SELECT COUNT(*) FROM leave_credit_usage lcu
              WHERE lcu.source_type = 'LEAVE_REQUEST' AND lcu.source_id = lr.id) AS ledger_lines
     FROM leave_request lr LEFT JOIN leave_table lt ON lr.leave_code = lt.leave_code WHERE lr.id = ?`,
    [req.params.id],
    (fetchErr, rows) => {
      if (fetchErr) return res.status(500).json({ error: "Failed to load leave request" });
      const targetRecord = rows && rows[0] ? rows[0] : null;
      if (!targetRecord) return res.status(404).json({ error: "Leave request not found" });
      if (Number(targetRecord.status) === 2 || Number(targetRecord.ledger_lines) > 0) {
        return res.status(409).json({
          error: "This request has deducted leave credits. Cancel it instead so the credits are restored and the history is kept.",
          code: "HAS_LEDGER_HISTORY",
        });
      }
      db.query("DELETE FROM leave_request WHERE id = ?", [req.params.id], async (err) => {
        if (err) {
          if (targetRecord) logAudit({ employeeNumber: actorEmpNum }, 'Delete Leave Request Failed', 'leave_request', req.params.id, targetRecord.employeeNumber);
          return res.status(500).json({ error: "Failed to delete leave request" });
        }
        if (targetRecord) {
          logAudit({ employeeNumber: actorEmpNum }, 'Delete Leave Request', 'leave_request', req.params.id, targetRecord.employeeNumber,
            auditDiff('delete', {
              leave_type: targetRecord.leave_description || targetRecord.leave_code,
              leave_date: targetRecord.leave_date,
              status: LEAVE_STATUS_LABELS[targetRecord.status] ?? String(targetRecord.status),
            }, null));
          try {
            const [empName, actorName] = await Promise.all([
              getEmployeeFullName(String(targetRecord.employeeNumber)),
              getEmployeeFullName(actorEmpNum),
            ]);
            const leaveDesc = targetRecord.leave_description || targetRecord.leave_code;
            const actorDisplay = formatUserDisplayName(actorEmpNum, actorName);
            const empDisplay = formatUserDisplayName(String(targetRecord.employeeNumber), empName);
            await insertTransactionLog(String(targetRecord.employeeNumber), `${actorDisplay} deleted leave request for ${leaveDesc} of ${empDisplay}`, actorEmpNum);
          } catch (e) { console.error('[leave] Delete request log error:', e.message); }
        }
        emitLeaveChange("leaveRequestChanged");
        res.json({ message: "Leave request deleted successfully" });
      });
    },
  );
});


module.exports = router;




// Explicit HR fallback; session identity and locked request are rechecked in the transaction.
router.post('/workflow/:id/hr-final-approve',async(req,res)=>{try{
 const requestId=Number(req.params.id);
 if(!Number.isSafeInteger(requestId)||requestId<1)return res.status(400).json({error:'Invalid request id.'});
 if(!isAdminRole(req.user?.role))return res.status(403).json({error:'HR approval access required.'});
 const {reason,deduction_hours,rate_decimal,charge_to,decision_context}=req.body||{};
 req.leaveHrFallback={requestId,reason};
 const actorEmployeeNumber=String(req.user.employeeNumber);
 const result=await transitionLeaveRequest({req,requestId,newStatus:2,actorEmployeeNumber,isAdmin:true,deductionInput:{deduction_hours,rate_decimal,charge_to,decision_context}});
 await runLeaveTransitionSideEffects({result,actorEmployeeNumber,mode:'single'});
 emitLeaveChange('leaveRequestChanged');emitLeaveChange('leaveAssignmentChanged');
 res.json({id:requestId,status:2,message:'HR final approval recorded; manager unavailable.'});
 }catch(e){sendLeaveError(res,e,'HR final approval could not be completed.');}});
// HR stands in for an unavailable manager: records the reason and moves the request to HR credit review. No balance change.
router.post('/workflow/:id/manager-override',async(req,res)=>{try{
 const requestId=Number(req.params.id);
 if(!Number.isSafeInteger(requestId)||requestId<1)return res.status(400).json({error:'Invalid request id.'});
 if(!isAdminRole(req.user?.role))return res.status(403).json({error:'HR approval access required.'});
 const actorEmployeeNumber=String(req.user.employeeNumber);
 const reason=String(req.body?.reason||'');
 const result=await leaveWorkflow.hrManagerOverride(actorEmployeeNumber,requestId,reason);
 try{logAudit({employeeNumber:actorEmployeeNumber},'Manager override - leave pre-approval','leave_request',requestId,null,{reason:reason.trim(),note:'HR overrode the manager pre-approval; no credits changed.'});}catch(_e){}
 emitLeaveChange('leaveRequestChanged');
 res.json({id:requestId,status:1,message:'Manager step overridden by HR. Submit the HR credit review next.'});
 }catch(e){sendLeaveError(res,e,'Manager override could not be completed.');}});
router.get('/workflow/context',async(req,res)=>{try{res.set('Cache-Control','no-store');res.json(await leaveWorkflow.context(String(req.user.employeeNumber)));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Leave workflow unavailable.'});}});
router.get('/workflow/president-queue',async(req,res)=>{try{res.set('Cache-Control','no-store');res.json(await leaveWorkflow.queue(String(req.user.employeeNumber)));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Leave review queue unavailable.'});}});
router.post('/workflow/:id/final-approve',async(req,res)=>{try{
 const requestId=Number(req.params.id);if(!Number.isSafeInteger(requestId)||requestId<1||!req.body||Object.keys(req.body).some(k=>k!=='version')||!Number.isInteger(req.body.version))return res.status(400).json({error:'Send the current HR review version only.'});
 if(!await leaveWorkflow.president(String(req.user.employeeNumber)))return res.status(403).json({error:'President approval access required.'});
 req.leavePresidentDecision={requestId,version:req.body.version};
 const actorEmployeeNumber=String(req.user.employeeNumber),result=await transitionLeaveRequest({req,requestId,newStatus:2,actorEmployeeNumber,isAdmin:true});await runLeaveTransitionSideEffects({result,actorEmployeeNumber,mode:'single'});emitLeaveChange('leaveRequestChanged');emitLeaveChange('leaveAssignmentChanged');res.json({id:requestId,status:2,message:'President final approval recorded.'});
 }catch(e){sendLeaveError(res,e,'Final approval could not be completed. Refresh before retrying.');}});
router.get('/workflow/forms',async(req,res)=>{try{res.set('Cache-Control','no-store');res.json(await leaveWorkflow.forms(String(req.user.employeeNumber),req.user.role));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Leave forms unavailable.'});}});
router.get('/workflow/form/:id',async(req,res)=>{try{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.sendStatus(400);res.set('Cache-Control','no-store');res.json(await leaveWorkflow.form(String(req.user.employeeNumber),req.user.role,id));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'Leave form unavailable.'});}});

router.get('/workflow/form/:id/pdf',async(req,res)=>{try{const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<1)return res.sendStatus(400);if(Object.keys(req.query).length)return res.status(400).json({error:'Request identity comes from your session.'});const data=await leaveWorkflow.form(String(req.user.employeeNumber),req.user.role,id);const pdf=await require('../services/leaveFormPdf').renderLeavePdf(data);logAudit(req.user,'Downloaded approved leave form','leave_request',id,data.employeeNumber,{source:'Shared web/mobile leave form'});res.set({'Content-Type':'application/pdf','Content-Disposition':`inline; filename="Leave-Application-${id}.pdf"`,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).send(pdf);}catch(e){res.status(e.status||503).json({error:e.status?e.message:'The leave form could not be generated.'});}});
