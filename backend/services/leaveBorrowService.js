/**
 * Borrowed leave credits (VL, SL, SC, CTO).
 *
 * HR chooses to borrow per deduction, up to a per-type cap, when the employee has run out of that
 * credit. The borrowed hours keep the absence paid (attendance_result is FULLY_COVERED, unpaid 0) and
 * are repaid from the employee's later earnings of the SAME type, or converted to leave without pay
 * by HR. A borrowed hour is never written to the credit ledger when borrowed; only repayments are
 * (negative ledger lines), so balances stay a plain function of the ledger.
 *
 * One OPEN borrow per employee and type (leave_borrow.open_flag + unique key).
 */

const db = require("../db");
const { getPromiseConnection, insertCreditUsageLine, refreshLeaveAssignmentCacheFromLedger, voidCreditUsageBySource } = require("./leaveCreditUsageService");
const { getLeaveTypeStatsActive, resolveActiveAssignmentForDeduction } = require("../utils/leaveAssignmentBalanceUtils");
const { getCtoCreditRunningTotals } = require("./ctoCreditRunningTotals");
const { getServiceCreditRunningTotals } = require("./serviceCreditRunningTotals");
const ctoUtils = require("../utils/ctoBalanceUtils");
const scUtils = require("../utils/serviceCreditBalanceUtils");
const leaveRules = require("./leaveRequestRules");
const { resolveHoursPerDay } = require("./hoursPerDayService");

const BORROW_CODES = ["VL", "SL", "SC", "CTO"];
const KINDS = ["ABSENCE", "TARDINESS"]; // half-days are deliberately not borrowable (user decision 2026-10-16)
const EPS = 1e-6;
const MAX_REASON = 500;

class BorrowError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

const r6 = (x) => Math.round((Number(x) || 0) * 1e6) / 1e6;
const pad2 = (n) => String(n).padStart(2, "0");
const upCode = (c) => String(c || "").trim().toUpperCase();
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const monthStart = (y, m) => `${y}-${pad2(m)}-01`;

const poolQuery = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });

const outstandingOf = (b) => r6(Number(b.borrowed_hours) - Number(b.repaid_hours) - Number(b.converted_hours));

/**
 * Run `fn(conn, undo)` in a transaction. Anything pushed to `undo` (external SC/CTO ledger writes
 * that happen outside the transaction) is run in reverse if the transaction fails or cannot commit.
 */
const withTx = async (fn) => {
  const conn = await getPromiseConnection();
  const undo = [];
  try {
    await conn.beginTransaction();
    const out = await fn(conn, undo);
    await conn.commit();
    return out;
  } catch (e) {
    try {
      await conn.rollback();
    } catch (_r) {}
    for (const u of undo.reverse()) {
      try {
        await u();
      } catch (ue) {
        console.error("[leave-borrow] could not undo external ledger write:", ue.message);
      }
    }
    throw e;
  } finally {
    conn.release();
  }
};

/* ───────────────────────── balances & eligibility ───────────────────────── */

const getLeaveRemaining = async (emp, code) => {
  const rows = await poolQuery(
    `SELECT * FROM leave_assignment WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)`,
    [emp, code],
  );
  return getLeaveTypeStatsActive(rows).remainingHours;
};

const getCtoRemaining = (emp) =>
  new Promise((resolve, reject) => {
    getCtoCreditRunningTotals(emp, (err, cur) => (err ? reject(err) : resolve(Number(cur?.remaining) || 0)));
  });

const getScRemaining = async (emp) => {
  const types = (await poolQuery(`SELECT DISTINCT sc_type FROM service_credit WHERE employeeNumber = ?`, [emp]))
    .map((r) => r.sc_type)
    .filter(Boolean);
  let total = 0;
  for (const t of types) {
    total += await new Promise((resolve, reject) => {
      getServiceCreditRunningTotals(emp, t, (err, cur) => (err ? reject(err) : resolve(Number(cur?.remaining) || 0)));
    });
  }
  return total;
};

/** Current balance of one credit type, in hours. */
const getBalanceHours = async (emp, code) => {
  const c = upCode(code);
  if (c === "CTO") return getCtoRemaining(emp);
  if (c === "SC") return getScRemaining(emp);
  return getLeaveRemaining(emp, c);
};

/** Who may hold which credit (same categories the Earnings screen uses). */
const eligibleForCode = (categoryCode, code) => {
  const c = upCode(code);
  if (!categoryCode || categoryCode === "jo_cos") return false;
  if (c === "VL" || c === "SL") return categoryCode === "non_academic" || categoryCode === "academic_40";
  if (c === "SC") return categoryCode === "academic_30" || categoryCode === "academic_40";
  if (c === "CTO") return categoryCode === "non_academic";
  return false;
};

/* ───────────────────────────── config ───────────────────────────── */

const getConfig = async () =>
  poolQuery(`SELECT leave_code, max_hours, is_active, updated_by, updated_at FROM leave_borrow_config ORDER BY FIELD(leave_code,'VL','SL','SC','CTO')`);

const setConfig = async (code, { maxHours, isActive }, actor) => {
  const c = upCode(code);
  if (!BORROW_CODES.includes(c)) throw new BorrowError(400, "INVALID_CODE", `Leave type must be one of ${BORROW_CODES.join(", ")}`);
  const max = Number(maxHours);
  if (!Number.isFinite(max) || max < 0 || max > 1000) throw new BorrowError(400, "INVALID_CAP", "max_hours must be between 0 and 1000");
  const active = isActive ? 1 : 0;
  const [before] = await poolQuery(`SELECT max_hours, is_active FROM leave_borrow_config WHERE leave_code = ?`, [c]);
  await poolQuery(
    `INSERT INTO leave_borrow_config (leave_code, max_hours, is_active, updated_by) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE max_hours = VALUES(max_hours), is_active = VALUES(is_active), updated_by = VALUES(updated_by)`,
    [c, max, active, actor],
  );
  return { leave_code: c, before: before || null, after: { max_hours: max, is_active: active } };
};

/* ───────────────────────────── queries ───────────────────────────── */

const getOpenBorrow = async (emp, code, conn = null) => {
  const sql = `SELECT * FROM leave_borrow WHERE employee_number = ? AND leave_code = ? AND status = 'OPEN' LIMIT 1${conn ? " FOR UPDATE" : ""}`;
  if (conn) return (await conn.execute(sql, [emp, code]))[0][0] || null;
  return (await poolQuery(sql, [emp, code]))[0] || null;
};

const withOutstanding = (b) => ({ ...b, outstanding_hours: b.status === "OPEN" ? outstandingOf(b) : 0 });

const listBorrows = async ({ employeeNumber = null, status = null } = {}) => {
  const where = [];
  const params = [];
  if (employeeNumber) {
    where.push("b.employee_number = ?");
    params.push(String(employeeNumber).trim());
  }
  if (status) {
    where.push("b.status = ?");
    params.push(String(status).toUpperCase());
  }
  const rows = await poolQuery(
    `SELECT b.*,
            CONCAT_WS(' ', pt.firstName, pt.middleName, pt.lastName, pt.nameExtension) AS employee_name
       FROM leave_borrow b
       LEFT JOIN person_table pt
         ON TRIM(CAST(pt.agencyEmployeeNum AS CHAR)) COLLATE utf8mb4_general_ci = TRIM(b.employee_number) COLLATE utf8mb4_general_ci
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY b.id DESC`,
    params,
  );
  const ids = rows.map((r) => r.id);
  let repayments = [];
  let conversions = [];
  if (ids.length) {
    repayments = await poolQuery(`SELECT * FROM leave_borrow_repayment WHERE borrow_id IN (?) ORDER BY id`, [ids]);
    conversions = await poolQuery(`SELECT * FROM leave_borrow_conversion WHERE borrow_id IN (?) ORDER BY id`, [ids]);
  }
  return rows.map((r) => ({
    ...withOutstanding(r),
    repayments: repayments.filter((x) => x.borrow_id === r.id),
    conversions: conversions.filter((x) => x.borrow_id === r.id),
  }));
};

/** Per-type borrowing state for one employee (drives the Deduct dialog and the leave views). */
const getEmployeeSummary = async (emp) => {
  const employee = String(emp || "").trim();
  const [config, profile, open] = await Promise.all([
    getConfig(),
    leaveRules.fetchEmployeeProfile(employee),
    poolQuery(`SELECT * FROM leave_borrow WHERE employee_number = ? AND status = 'OPEN'`, [employee]),
  ]);
  const out = [];
  for (const cfg of config) {
    const code = cfg.leave_code;
    const o = open.find((b) => b.leave_code === code);
    const cap = Number(cfg.max_hours) || 0;
    let canBorrow = true;
    let reason = null;
    if (!cfg.is_active || cap <= 0) {
      canBorrow = false;
      reason = "Borrowing is not enabled for this leave type.";
    } else if (!eligibleForCode(profile.categoryCode, code)) {
      canBorrow = false;
      reason = "This employee's category does not hold this credit.";
    } else if (o) {
      canBorrow = false;
      reason = `Unsettled borrowed ${code}: ${outstandingOf(o)} h.`;
    }
    out.push({
      leave_code: code,
      cap_hours: cap,
      is_active: !!cfg.is_active,
      outstanding_hours: o ? outstandingOf(o) : 0,
      borrow_id: o ? o.id : null,
      can_borrow: canBorrow,
      reason,
    });
  }
  return out;
};

/* ───────────────────────────── borrow ───────────────────────────── */

/**
 * Borrow `hours` of `leaveCode` for an absence or tardiness the employee cannot cover (not half-days).
 * The covered part of the deduction must already be posted (the balance has to be used up).
 */
const createBorrow = async ({ employeeNumber, leaveCode, hours, year, month, kind = "ABSENCE", referenceDate = null, remarks = null, actor }) => {
  const emp = String(employeeNumber || "").trim();
  const code = upCode(leaveCode);
  const h = r6(hours);
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  const entryKind = upCode(kind);
  if (!emp) throw new BorrowError(400, "EMPLOYEE_REQUIRED", "employeeNumber is required");
  if (!BORROW_CODES.includes(code)) throw new BorrowError(400, "INVALID_CODE", `Leave type must be one of ${BORROW_CODES.join(", ")}`);
  if (!Number.isFinite(h) || h <= EPS) throw new BorrowError(400, "INVALID_HOURS", "hours must be greater than 0");
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) throw new BorrowError(400, "INVALID_PERIOD", "Invalid period_year / period_month");
  if (!KINDS.includes(entryKind)) throw new BorrowError(400, "INVALID_KIND", `kind must be one of ${KINDS.join(", ")}`);
  if (referenceDate && !isIso(referenceDate)) throw new BorrowError(400, "INVALID_DATE", "reference_date must be YYYY-MM-DD");
  if (!actor) throw new BorrowError(403, "NO_ACTOR", "Cannot identify the acting user");
  const note = remarks != null ? String(remarks).slice(0, MAX_REASON) : null;

  await leaveRules.assertNotPayrollLocked(emp, [monthStart(y, m)], "borrow credits");

  const profile = await leaveRules.fetchEmployeeProfile(emp);
  if (!eligibleForCode(profile.categoryCode, code)) {
    throw new BorrowError(409, "NOT_ELIGIBLE", `This employee's category does not hold ${code}, so it cannot be borrowed.`);
  }

  const balance = await getBalanceHours(emp, code);
  if (balance > 1e-4) {
    throw new BorrowError(409, "BALANCE_AVAILABLE", `The employee still has ${r6(balance)} h of ${code}. Use the balance first, then borrow the rest.`, { balance_hours: r6(balance) });
  }

  return withTx(async (conn) => {
    const [[cfg]] = await conn.execute(`SELECT max_hours, is_active FROM leave_borrow_config WHERE leave_code = ? FOR UPDATE`, [code]);
    const cap = Number(cfg?.max_hours) || 0;
    if (!cfg || !cfg.is_active || cap <= 0) throw new BorrowError(409, "BORROW_DISABLED", `Borrowing ${code} is not enabled.`);

    const open = await getOpenBorrow(emp, code, conn);
    if (open) {
      throw new BorrowError(409, "BORROW_UNSETTLED", `This employee still owes ${outstandingOf(open)} h of borrowed ${code}. Settle it before borrowing again.`, { outstanding_hours: outstandingOf(open) });
    }
    if (h > cap + EPS) {
      throw new BorrowError(409, "BORROW_CAP_EXCEEDED", `The ${code} borrow limit is ${cap} h; ${h} h requested.`, { cap_hours: cap });
    }

    const [ins] = await conn.execute(
      `INSERT INTO leave_borrow
         (employee_number, leave_code, borrowed_hours, status, open_flag, entry_kind, period_year, period_month,
          reference_date, cap_hours, remarks, created_by)
       VALUES (?, ?, ?, 'OPEN', 1, ?, ?, ?, ?, ?, ?, ?)`,
      [emp, code, h, entryKind, y, m, referenceDate || null, cap, note, actor],
    );
    const id = ins.insertId;
    const sourceKey = `BORROW:${id}`;
    await conn.execute(`UPDATE leave_borrow SET source_key = ? WHERE id = ?`, [sourceKey, id]);

    // The absence stays paid: covered by the borrowed credit, nothing goes to salary.
    await conn.execute(
      `INSERT INTO attendance_result
         (employee_number, result_date, source_type, source_key, original_hours, leave_used, leave_hours_used,
          unpaid_hours, paid_hours, status, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 'FULLY_COVERED', ?)
       ON DUPLICATE KEY UPDATE original_hours = VALUES(original_hours), leave_used = VALUES(leave_used),
         leave_hours_used = VALUES(leave_hours_used), unpaid_hours = 0, status = 'FULLY_COVERED', remarks = VALUES(remarks)`,
      [
        emp,
        referenceDate || monthStart(y, m),
        entryKind === "TARDINESS" ? "TARDINESS" : "ABSENT",
        sourceKey,
        h,
        code,
        h,
        `Borrowed ${h} h ${code} (borrow #${id})${note ? ` · ${note}` : ""}`.slice(0, 4000),
      ],
    );

    const [[row]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ?`, [id]);
    return withOutstanding(row);
  });
};

/* ───────────────────────────── repayment ───────────────────────────── */

const EARNING_TABLE = { LEAVE: "leave_earnings", SC: "sc_earnings", CTO: "cto_earnings" };
const sourceOfCode = (code) => (code === "SC" ? "SC" : code === "CTO" ? "CTO" : "LEAVE");

/** Approved, positive, non-voided earnings of the borrowed type that came in AFTER the borrow. */
const listRepayableEarnings = async (borrow) => {
  const src = sourceOfCode(borrow.leave_code);
  const table = EARNING_TABLE[src];
  const codeFilter = src === "LEAVE" ? "AND TRIM(leave_code) = ?" : "";
  const params = [borrow.employee_number];
  if (src === "LEAVE") params.push(borrow.leave_code);
  params.push(borrow.created_at);
  return poolQuery(
    `SELECT id, earned_hours AS hours, period_year, period_month
       FROM ${table}
      WHERE employee_number = ? ${codeFilter}
        AND earn_status = 'approved' AND UPPER(COALESCE(entry_type, 'EARNED')) = 'EARNED'
        AND earned_hours > 0 AND voided_at IS NULL AND COALESCE(voided, 0) = 0
        AND approved_at >= ?
      ORDER BY approved_at, id`,
    params,
  );
};

/**
 * SC and CTO keep their own append-only ledgers. Their deduction writers live in routes/earningsRoutes.js
 * (the same code the Deduct step uses), which registers them here at load time so repayments are
 * recorded exactly like any other SC/CTO deduction.
 */
let ledgerWriters = {};
const registerLedgerWriters = (writers) => {
  ledgerWriters = writers || {};
};

const repaymentMarker = (repaymentId) => `borrow_repayment:${repaymentId}`;

/**
 * Deduct `hours` from the SC / CTO ledger. The usage row is relabelled `borrow_repayment:<id>` so the
 * period-level "reverse direct deductions" routines (which match cto_direct_deduction:% / cto_earning:%)
 * never touch it; only voidRepayment does.
 * @returns hours actually deducted
 */
const externalDeduct = async (code, { emp, hours, year, month, repaymentId, actor }) => {
  const writer = ledgerWriters[code];
  if (!writer) throw new BorrowError(500, "LEDGER_UNAVAILABLE", `The ${code} ledger writer is not registered.`);
  const marker = repaymentMarker(repaymentId);
  const meta = await writer(
    { employee_number: emp, earned_hours: -hours, period_year: year, period_month: month, sc_type: "non_commutative", entry_type: "DEDUCTION", remarks: marker },
    actor,
  );
  const applied = Number(meta?.applyHrs) || 0;
  const ledgerId = code === "CTO" ? meta?.attendanceCtoCreditLedgerId : meta?.attendanceServiceCreditLedgerId;
  if (applied > EPS && ledgerId) {
    const usageTable = code === "CTO" ? "cto_usage" : "service_credit_usage";
    const fk = code === "CTO" ? "cto_credit_id" : "service_credit_id";
    await poolQuery(`UPDATE ${usageTable} SET remarks = ? WHERE ${fk} = ? AND action = 'offset'`, [marker, ledgerId]);
  }
  return applied;
};

/** Give back what externalDeduct took for one repayment (idempotent: the usage row is removed). */
const externalRestore = async (code, { emp, repaymentId }) => {
  const marker = repaymentMarker(repaymentId);
  let restored = 0;
  if (code === "CTO") {
    const usages = await poolQuery(`SELECT * FROM cto_usage WHERE employeeNumber = ? AND remarks = ?`, [emp, marker]);
    for (const u of usages) {
      const [ledger] = await poolQuery(`SELECT period_year, period_month FROM cto_credit WHERE id = ?`, [u.cto_credit_id]);
      const periodRow = ledger ? await ctoUtils.findLatestCtoPeriodRow(db, emp, ledger.period_year, ledger.period_month) : null;
      restored += await ctoUtils.reverseCtoDeductionUsageAsync(db, u, periodRow);
    }
  } else {
    const usages = await poolQuery(`SELECT * FROM service_credit_usage WHERE employeeNumber = ? AND remarks = ?`, [emp, marker]);
    for (const u of usages) {
      const [ledger] = await poolQuery(`SELECT sc_type, period_year, period_month FROM service_credit WHERE id = ?`, [u.service_credit_id]);
      const periodRow = ledger ? await scUtils.findLatestScPeriodRow(db, emp, ledger.sc_type || "non_commutative", ledger.period_year, ledger.period_month) : null;
      restored += await scUtils.reverseScDeductionUsageAsync(db, u, periodRow);
    }
  }
  return restored;
};

/** Settle the borrow row after repaid/converted changed. */
const refreshBorrowState = async (conn, borrowId) => {
  const [[b]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ? FOR UPDATE`, [borrowId]);
  const owed = outstandingOf(b);
  if (b.status === "OPEN" && owed <= EPS) {
    await conn.execute(`UPDATE leave_borrow SET status = 'SETTLED', open_flag = NULL, settled_at = NOW() WHERE id = ?`, [borrowId]);
  }
};

/** Reopen a SETTLED borrow (a repayment or conversion was voided). Fails if a newer borrow is open. */
const reopenIfNeeded = async (conn, borrowId) => {
  const [[b]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ? FOR UPDATE`, [borrowId]);
  if (b.status === "SETTLED" && outstandingOf(b) > EPS) {
    const other = await getOpenBorrow(b.employee_number, b.leave_code, conn);
    if (other) throw new BorrowError(409, "OPEN_BORROW_EXISTS", `A newer borrowed ${b.leave_code} (#${other.id}) is already open. Settle or void it first.`);
    await conn.execute(`UPDATE leave_borrow SET status = 'OPEN', open_flag = 1, settled_at = NULL WHERE id = ?`, [borrowId]);
  }
};

/** Apply one earning (all or part of it) against an open borrow. Idempotent per earning. */
const applyRepayment = async (borrowId, earning, actor) => {
  const [initial] = await poolQuery(`SELECT * FROM leave_borrow WHERE id = ?`, [borrowId]);
  if (!initial) return null;
  const code = initial.leave_code;
  const src = sourceOfCode(code);

  return withTx(async (conn, undo) => {
    const [[b]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ? FOR UPDATE`, [borrowId]);
    if (!b || b.status !== "OPEN") return null;
    const owed = outstandingOf(b);

    const [[used]] = await conn.execute(
      `SELECT COALESCE(SUM(hours), 0) AS s FROM leave_borrow_repayment WHERE earning_source = ? AND earning_id = ? AND voided_at IS NULL`,
      [src, earning.id],
    );
    const available = r6(Number(earning.hours) - Number(used.s));
    let pay = r6(Math.min(available, owed));
    if (pay <= EPS) return null;

    // SC / CTO ledgers cannot go below zero: repay only what is left in the balance.
    if (src !== "LEAVE") {
      const bal = await getBalanceHours(b.employee_number, code);
      pay = r6(Math.min(pay, Math.max(0, bal)));
      if (pay <= EPS) return null;
    }

    const [ins] = await conn.execute(
      `INSERT INTO leave_borrow_repayment (borrow_id, earning_source, earning_id, hours, created_by) VALUES (?, ?, ?, ?, ?)`,
      [borrowId, src, earning.id, pay, actor],
    );
    const repaymentId = ins.insertId;
    const tag = `Borrow repayment #${repaymentId} (borrow #${borrowId}, ${src} earning #${earning.id})`;
    const py = parseInt(earning.period_year, 10) || b.period_year;
    const pm = parseInt(earning.period_month, 10) || b.period_month;

    if (src === "LEAVE") {
      const asg = await resolveActiveAssignmentForDeduction(db, b.employee_number, code);
      if (!asg) throw new BorrowError(409, "NO_ASSIGNMENT", `No ${code} assignment found to apply the repayment to.`);
      await insertCreditUsageLine(conn, {
        leave_assignment_id: asg.id,
        employee_number: b.employee_number,
        leave_code: code,
        period_year: py,
        period_month: pm,
        hours_delta: -pay,
        source_type: "BORROW_REPAYMENT",
        source_id: repaymentId,
        remarks: tag,
        created_by: actor,
      });
      await refreshLeaveAssignmentCacheFromLedger(conn, asg.id);
    } else {
      const taken = await externalDeduct(code, { emp: b.employee_number, hours: pay, year: py, month: pm, repaymentId, actor });
      undo.push(() => externalRestore(code, { emp: b.employee_number, repaymentId }));
      if (taken + EPS < pay) {
        throw new BorrowError(409, "INSUFFICIENT_CREDITS", `Only ${r6(taken)} h of ${code} could be applied.`);
      }
    }

    await conn.execute(`UPDATE leave_borrow SET repaid_hours = repaid_hours + ? WHERE id = ?`, [pay, borrowId]);
    await refreshBorrowState(conn, borrowId);
    const [[after]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ?`, [borrowId]);
    return { repayment_id: repaymentId, hours: pay, earning_source: src, earning_id: earning.id, borrow: withOutstanding(after) };
  });
};

/**
 * Repay the employee's open borrow of `code` from approved earnings that arrived after it.
 * Safe to call any number of times (after each earning approval, or as a manual retry).
 */
const reconcileRepayments = async (employeeNumber, leaveCode, actor) => {
  const emp = String(employeeNumber || "").trim();
  const code = upCode(leaveCode);
  if (!emp || !BORROW_CODES.includes(code)) return { repaid_hours: 0, repayments: [] };
  const done = [];
  let borrow = await getOpenBorrow(emp, code);
  if (!borrow) return { repaid_hours: 0, repayments: done };
  const earnings = await listRepayableEarnings(borrow);
  for (const e of earnings) {
    const r = await applyRepayment(borrow.id, e, actor || "system");
    if (r) {
      done.push(r);
      if (r.borrow.status !== "OPEN") break;
    }
  }
  return { repaid_hours: r6(done.reduce((s, r) => s + r.hours, 0)), repayments: done };
};

/**
 * Undo repayments made from one earning (called before that earning is voided).
 * Returns the hours given back. Each repayment's credits are restored exactly once.
 */
const voidRepaymentsForEarning = async (earningSource, earningId, reason, actor) => {
  const src = String(earningSource).toUpperCase();
  const reps = await poolQuery(
    `SELECT id FROM leave_borrow_repayment WHERE earning_source = ? AND earning_id = ? AND voided_at IS NULL`,
    [src, earningId],
  );
  let total = 0;
  for (const r of reps) total += await voidRepayment(r.id, reason, actor);
  return r6(total);
};

const voidRepayment = async (repaymentId, reason, actor) => {
  const why = String(reason || "").trim().slice(0, MAX_REASON);
  if (why.length < 5) throw new BorrowError(400, "REASON_REQUIRED", "A reason (at least 5 characters) is required");
  return withTx(async (conn, undo) => {
    const [[rep]] = await conn.execute(`SELECT * FROM leave_borrow_repayment WHERE id = ? FOR UPDATE`, [repaymentId]);
    if (!rep) throw new BorrowError(404, "NOT_FOUND", "Repayment not found");
    if (rep.voided_at) return 0;
    const [[b]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ? FOR UPDATE`, [rep.borrow_id]);
    await leaveRules.assertNotPayrollLocked(b.employee_number, [monthStart(b.period_year, b.period_month)], "reverse a borrow repayment");
    const hours = Number(rep.hours);
    const tag = `Borrow repayment #${rep.id} voided`;

    if (rep.earning_source === "LEAVE") {
      const asgIds = await voidCreditUsageBySource(conn, "BORROW_REPAYMENT", rep.id);
      for (const id of [...new Set(asgIds)]) await refreshLeaveAssignmentCacheFromLedger(conn, id);
    } else {
      const code = b.leave_code;
      const restored = await externalRestore(code, { emp: b.employee_number, repaymentId: rep.id });
      if (restored + EPS < hours) {
        throw new BorrowError(409, "RESTORE_INCOMPLETE", `Only ${r6(restored)} h of ${hours} h could be given back to ${code}.`);
      }
      undo.push(() => externalDeduct(code, { emp: b.employee_number, hours: restored, year: b.period_year, month: b.period_month, repaymentId: rep.id, actor }));
    }

    await conn.execute(`UPDATE leave_borrow_repayment SET voided_at = NOW(), void_reason = ? WHERE id = ?`, [why, rep.id]);
    await conn.execute(`UPDATE leave_borrow SET repaid_hours = GREATEST(0, repaid_hours - ?) WHERE id = ?`, [hours, b.id]);
    await reopenIfNeeded(conn, b.id);
    return hours;
  });
};

/* ───────────────────────── convert to LWP / void ───────────────────────── */

/** Write off part (or all) of an open borrow to leave without pay; payroll picks it up this period. */
const convertToLwp = async ({ borrowId, hours, reason, year, month, actor }) => {
  const why = String(reason || "").trim().slice(0, MAX_REASON);
  const h = r6(hours);
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  if (why.length < 5) throw new BorrowError(400, "REASON_REQUIRED", "A reason (at least 5 characters) is required");
  if (!Number.isFinite(h) || h <= EPS) throw new BorrowError(400, "INVALID_HOURS", "hours must be greater than 0");
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) throw new BorrowError(400, "INVALID_PERIOD", "Invalid period_year / period_month");
  if (!actor) throw new BorrowError(403, "NO_ACTOR", "Cannot identify the acting user");

  const [pre] = await poolQuery(`SELECT employee_number FROM leave_borrow WHERE id = ?`, [borrowId]);
  if (!pre) throw new BorrowError(404, "NOT_FOUND", "Borrow not found");
  await leaveRules.assertNotPayrollLocked(pre.employee_number, [monthStart(y, m)], "convert borrowed credits to leave without pay");
  const { hoursPerDay } = await resolveHoursPerDay(pre.employee_number, monthStart(y, m));

  return withTx(async (conn) => {
    const [[b]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ? FOR UPDATE`, [borrowId]);
    if (b.status !== "OPEN") throw new BorrowError(409, "NOT_OPEN", "Only an open borrow can be converted.");
    const owed = outstandingOf(b);
    if (h > owed + EPS) throw new BorrowError(409, "EXCEEDS_OUTSTANDING", `Only ${owed} h is still owed.`, { outstanding_hours: owed });

    const [conv] = await conn.execute(
      `INSERT INTO leave_borrow_conversion (borrow_id, hours, reason, period_year, period_month, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
      [borrowId, h, why, y, m, actor],
    );
    const convId = conv.insertId;
    const sourceKey = `BORROW_LWP:${convId}`;
    const days = r6(h / hoursPerDay);
    const remarks = `Borrowed ${b.leave_code} converted to leave without pay (borrow #${borrowId}): ${why}`.slice(0, 4000);

    const [lss] = await conn.execute(
      `INSERT INTO leave_salary_shortfall
         (employee_number, period_year, period_month, negative_balance_days, shortfall_days, shortfall_hours,
          leave_code, entry_type, leave_earning_id, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'BORROW_CONVERTED_LWP', NULL, ?)`,
      [b.employee_number, y, m, -days, days, h, b.leave_code, remarks],
    );
    await conn.execute(
      `INSERT INTO attendance_result
         (employee_number, result_date, source_type, source_key, original_hours, leave_used, leave_hours_used,
          unpaid_hours, paid_hours, status, remarks)
       VALUES (?, ?, 'ABSENT', ?, ?, 'NONE', 0, ?, 0, 'UNPAID', ?)`,
      [b.employee_number, monthStart(y, m), sourceKey, h, h, remarks],
    );
    await conn.execute(`UPDATE leave_borrow_conversion SET shortfall_id = ?, source_key = ? WHERE id = ?`, [lss.insertId, sourceKey, convId]);
    await conn.execute(`UPDATE leave_borrow SET converted_hours = converted_hours + ? WHERE id = ?`, [h, borrowId]);
    await refreshBorrowState(conn, borrowId);

    const [[after]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ?`, [borrowId]);
    return { conversion_id: convId, hours: h, days, hours_per_day: hoursPerDay, borrow: withOutstanding(after) };
  });
};

const voidConversion = async (conversionId, reason, actor) => {
  const why = String(reason || "").trim().slice(0, MAX_REASON);
  if (why.length < 5) throw new BorrowError(400, "REASON_REQUIRED", "A reason (at least 5 characters) is required");
  return withTx(async (conn) => {
    const [[c]] = await conn.execute(`SELECT * FROM leave_borrow_conversion WHERE id = ? FOR UPDATE`, [conversionId]);
    if (!c) throw new BorrowError(404, "NOT_FOUND", "Conversion not found");
    if (c.voided_at) throw new BorrowError(409, "ALREADY_VOIDED", "Conversion is already voided");
    const [[b]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ? FOR UPDATE`, [c.borrow_id]);
    await leaveRules.assertNotPayrollLocked(b.employee_number, [monthStart(c.period_year, c.period_month)], "void this conversion");
    if (c.source_key) await conn.execute(`DELETE FROM attendance_result WHERE source_key = ?`, [c.source_key]);
    if (c.shortfall_id) await conn.execute(`DELETE FROM leave_salary_shortfall WHERE id = ?`, [c.shortfall_id]);
    await conn.execute(`UPDATE leave_borrow_conversion SET voided_at = NOW(), void_reason = ? WHERE id = ?`, [why, c.id]);
    await conn.execute(`UPDATE leave_borrow SET converted_hours = GREATEST(0, converted_hours - ?) WHERE id = ?`, [Number(c.hours), b.id]);
    await reopenIfNeeded(conn, b.id);
    return { conversion_id: c.id, hours: Number(c.hours), actor };
  });
};

/** Cancel a borrow entirely (entered by mistake): repayments are given back, the covered line is removed. */
const voidBorrow = async (borrowId, reason, actor) => {
  const why = String(reason || "").trim().slice(0, MAX_REASON);
  if (why.length < 5) throw new BorrowError(400, "REASON_REQUIRED", "A reason (at least 5 characters) is required");
  const [pre] = await poolQuery(`SELECT * FROM leave_borrow WHERE id = ?`, [borrowId]);
  if (!pre) throw new BorrowError(404, "NOT_FOUND", "Borrow not found");
  if (pre.status === "VOIDED") throw new BorrowError(409, "ALREADY_VOIDED", "Borrow is already voided");
  const activeConv = await poolQuery(`SELECT id FROM leave_borrow_conversion WHERE borrow_id = ? AND voided_at IS NULL`, [borrowId]);
  if (activeConv.length) {
    throw new BorrowError(409, "HAS_CONVERSION", "This borrow was partly converted to leave without pay. Void the conversion first.", { conversion_ids: activeConv.map((c) => c.id) });
  }
  await leaveRules.assertNotPayrollLocked(pre.employee_number, [monthStart(pre.period_year, pre.period_month)], "void this borrow");

  const reps = await poolQuery(`SELECT id FROM leave_borrow_repayment WHERE borrow_id = ? AND voided_at IS NULL`, [borrowId]);
  for (const r of reps) await voidRepayment(r.id, `Borrow #${borrowId} voided: ${why}`, actor);

  return withTx(async (conn) => {
    const [[b]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ? FOR UPDATE`, [borrowId]);
    if (b.status === "VOIDED") throw new BorrowError(409, "ALREADY_VOIDED", "Borrow is already voided");
    if (b.source_key) await conn.execute(`DELETE FROM attendance_result WHERE source_key = ?`, [b.source_key]);
    await conn.execute(
      `UPDATE leave_borrow SET status = 'VOIDED', open_flag = NULL, voided_at = NOW(), voided_by = ?, void_reason = ? WHERE id = ?`,
      [actor, why, borrowId],
    );
    const [[after]] = await conn.execute(`SELECT * FROM leave_borrow WHERE id = ?`, [borrowId]);
    return withOutstanding(after);
  });
};

/** Void every open/settled borrow of one type in a year (used by the Leave Assignment year rollback). */
const voidBorrowsForYear = async (employeeNumber, leaveCode, year, reason, actor) => {
  const rows = await poolQuery(
    `SELECT id FROM leave_borrow WHERE employee_number = ? AND leave_code = ? AND period_year = ? AND status <> 'VOIDED'`,
    [String(employeeNumber).trim(), upCode(leaveCode), parseInt(year, 10)],
  );
  const voided = [];
  for (const r of rows) {
    // Conversions would put salary deductions on payroll; they must be voided deliberately first.
    voided.push(await voidBorrow(r.id, reason, actor));
  }
  return voided;
};

module.exports = {
  BorrowError,
  BORROW_CODES,
  registerLedgerWriters,
  getConfig,
  setConfig,
  getBalanceHours,
  getEmployeeSummary,
  listBorrows,
  createBorrow,
  reconcileRepayments,
  voidRepaymentsForEarning,
  voidRepayment,
  convertToLwp,
  voidConversion,
  voidBorrow,
  voidBorrowsForYear,
  // pure helpers (unit tested)
  outstandingOf,
  eligibleForCode,
};
