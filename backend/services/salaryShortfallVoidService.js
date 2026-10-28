const db = require("../db");
const { logAudit } = require("../middleware/auth");
const leaveRules = require("./leaveRequestRules");

/**
 * Voiding salary deductions (leave_salary_shortfall) — used by the Abstract's Void rollback.
 *
 * A salary deduction is never deleted: the row is marked voided (when, by whom, why), the
 * attendance result that carried it to payroll is removed, and the void is written to the audit
 * log (and so the admin action trail) and to the employee's transaction history.
 *
 * Which rows belong to a rollback of balance X in year Y:
 *   · rows charged to that balance (leave_code = X), and
 *   · generic salary charges (leave_code ABSENCE / TARDINESS / SALARY …, i.e. not tied to any credit),
 *     because they were charged to salary only when the credits did not cover the attendance —
 *     and that attendance is what the rollback hands back.
 * Rows charged to a different balance, and zero "No Deduction" audit lines, are left alone.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad2 = (n) => String(n).padStart(2, "0");
const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

class SalaryVoidError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const q = async (sql, params = []) => (await db.promise().query(sql, params))[0];

/** Codes that belong to a real credit balance (leave types, SC, CTO). */
const creditCodes = async () => {
  const rows = await q("SELECT leave_code FROM leave_table");
  return new Set([...rows.map((r) => String(r.leave_code || "").trim().toUpperCase()), "SC", "CTO"]);
};

/** Active salary deductions of the employee in the year that a rollback of `types` takes back. */
const findActive = async (employeeNumber, year, types) => {
  const emp = String(employeeNumber || "").trim();
  const wanted = new Set((types || []).map((t) => String(t).trim().toUpperCase()));
  const codes = await creditCodes();
  const rows = await q(
    `SELECT * FROM leave_salary_shortfall
      WHERE TRIM(CAST(employee_number AS CHAR)) = TRIM(?)
        AND period_year = ?
        AND voided_at IS NULL
        AND shortfall_days > 0
        AND TRIM(IFNULL(entry_type, '')) <> 'No Deduction'
      ORDER BY period_month, id`,
    [emp, parseInt(year, 10)],
  );
  return rows.filter((r) => {
    const code = String(r.leave_code || "").trim().toUpperCase();
    return wanted.has(code) || !codes.has(code);
  });
};

const lockedMonthsOf = async (employeeNumber, rows) =>
  leaveRules.findPayrollLockedMonths(
    employeeNumber,
    rows.map((r) => `${r.period_year}-${pad2(r.period_month)}-01`),
  );

/** What a rollback would void on the salary side, for the warning shown before it runs. */
const previewForRollback = async (employeeNumber, year, types) => {
  const rows = await findActive(employeeNumber, year, types);
  const lockedMonths = await lockedMonthsOf(employeeNumber, rows);
  return {
    salaryDeductions: rows.map((r) => ({
      id: r.id,
      month: r.period_month,
      monthName: MONTHS[r.period_month - 1] || String(r.period_month),
      days: toNum(r.shortfall_days),
      hours: toNum(r.shortfall_hours),
      leave_code: r.leave_code,
      entry_type: r.entry_type,
      kind: kindLabel(r),
    })),
    lockedMonths,
  };
};

/** "Tardiness" / "Absence" / "Half-day" / the credit code */
function kindLabel(r) {
  const text = `${r.leave_code || ""} ${r.entry_type || ""}`.toUpperCase();
  if (text.includes("TARDINESS")) return "Tardiness";
  if (text.includes("ABSENCE") || text.includes("ABSENT")) return "Absence";
  if (text.includes("HALF")) return "Half-day";
  return String(r.leave_code || "Salary deduction");
}

/** Throws 409 before anything is changed if payroll already used one of the months. */
const assertNotLocked = async (employeeNumber, year, types) => {
  const rows = await findActive(employeeNumber, year, types);
  const locked = await lockedMonthsOf(employeeNumber, rows);
  if (locked.length) {
    throw new SalaryVoidError(
      409,
      "PAYROLL_LOCKED",
      `Cannot void: ${locked.join(", ")} is already in Payroll Processing, with a salary deduction in it. Remove it there first.`,
    );
  }
};

const nameOf = async (employeeNumber) => {
  const emp = String(employeeNumber || "").trim();
  if (!emp) return "";
  const rows = await q(
    `SELECT CONCAT_WS(' ', firstName, NULLIF(middleName, ''), lastName, NULLIF(nameExtension, '')) AS n
       FROM person_table WHERE TRIM(CAST(agencyEmployeeNum AS CHAR)) = TRIM(?) LIMIT 1`,
    [emp],
  ).catch(() => []);
  const n = rows[0]?.n ? String(rows[0].n).replace(/\s+/g, " ").trim() : "";
  return n ? `${n} (${emp})` : `#${emp}`;
};

/**
 * Void the salary deductions a rollback takes back. Returns the rows voided (empty if none).
 * Throws SalaryVoidError (409 payroll lock) before changing anything.
 */
const voidForYear = async ({ employeeNumber, year, types, reason, actor }) => {
  const emp = String(employeeNumber || "").trim();
  const why = String(reason || "").trim().slice(0, 500) || "Year rollback";
  const rows = await findActive(emp, year, types);
  return voidRows(emp, rows, why, actor);
};

/** Shared by the year rollback and the single-row void: lock check, atomic void, then the logs. */
const voidRows = async (emp, rows, why, actor, ddlIds = []) => {
  if (!rows.length) return [];

  const locked = await lockedMonthsOf(emp, rows);
  if (locked.length) {
    throw new SalaryVoidError(
      409,
      "PAYROLL_LOCKED",
      `Cannot void: ${locked.join(", ")} is already in Payroll Processing, with a salary deduction in it. Remove it there first.`,
    );
  }

  const ids = rows.map((r) => r.id).filter((id) => id != null);
  // Half-day salary rows carry their decision as "(policy ref #n)": void it with the row
  const refs = rows
    .filter((r) => r.entry_type === "HALF_DAY_POLICY_SALARY")
    .map((r) => /policy ref #(\d+)/.exec(String(r.remarks || ""))?.[1])
    .filter(Boolean)
    .map(Number);
  ddlIds = [...new Set([...ddlIds, ...refs])];
  const conn = await db.promise().getConnection();
  try {
    await conn.beginTransaction();
    if (ids.length) {
      await conn.query(
        `UPDATE leave_salary_shortfall SET voided_at = NOW(), voided_by = ?, void_reason = ?
          WHERE id IN (?) AND voided_at IS NULL`,
        [actor ? String(actor) : null, why, ids],
      );
    }
    // Half-day policy decisions: reopen the date for deduction (same as the leave void does)
    if (ddlIds.length) {
      await conn.query(
        `UPDATE deduction_decision_log
            SET decision = 'voided', override_reason = CONCAT_WS(' | ', NULLIF(override_reason, ''), ?)
          WHERE id IN (?) AND decision IN ('accepted','overridden')`,
        [`Voided:${why} (${actor || "system"}, ${new Date().toISOString().slice(0, 10)})`, ddlIds],
      );
    }
    // The attendance result is what carries a salary deduction to payroll
    try {
      await conn.query(`DELETE FROM attendance_result WHERE source_key IN (?)`, [
        [...ids.map((id) => `MANUAL_LSS:${id}`), ...ddlIds.map((id) => `HALF_DAY_DDL:${id}`)],
      ]);
    } catch (e) {
      if (!/attendance_result/.test(String(e.message || ""))) throw e;
    }
    await conn.commit();
  } catch (e) {
    try { await conn.rollback(); } catch { /* connection already gone */ }
    throw e;
  } finally {
    conn.release();
  }

  // Logged after the commit; a logging failure never undoes the void
  try {
    const [actorDisplay, targetDisplay] = await Promise.all([nameOf(actor), nameOf(emp)]);
    for (const r of rows) {
      const days = toNum(r.shortfall_days);
      const hours = toNum(r.shortfall_hours);
      const monthName = `${MONTHS[r.period_month - 1] || r.period_month} ${r.period_year}`;
      const kind = kindLabel(r);
      const msg =
        `${actorDisplay} voided salary deduction (${days.toFixed(3)} days, ${hours.toFixed(3)} hrs) [${kind}] ` +
        `for ${monthName} for ${targetDisplay}. Reason: ${why}`;
      const [tx] = await db.promise().query("INSERT INTO transaction_table (employee_id, message) VALUES (?, ?)", [emp, msg]);
      logAudit(
        { employeeNumber: actor || emp },
        "Voided salary deduction",
        "leave_salary_shortfall",
        r.id || r.ddl_id,
        emp,
        JSON.stringify({
          message: msg,
          transaction_message: msg,
          reason: why,
          leave_salary_shortfall_id: r.id,
          deduction_decision_log_id: r.ddl_id || null,
          shortfall_days: days,
          shortfall_hours: hours,
          leave_code: r.leave_code,
          entry_type: r.entry_type,
          period: `${r.period_year}-${pad2(r.period_month)}`,
          transaction_id: tx.insertId,
          operation: "update",
          changes: [
            { field: "status", label: `Salary deduction · ${kind} · ${monthName}`, old: `${days.toFixed(3)} days charged`, new: "Voided" },
            { field: "reason", label: "Reason", old: null, new: why },
          ],
        }),
      );
    }
  } catch (e) {
    console.error("[salary-void] logging:", e.message);
  }
  return rows;
};

/**
 * Salary deductions that can be voided on their own (from an Abstract row that has no credits to
 * roll back): those recorded through the Salary Shortfall form, i.e. charged to salary with
 * nothing in the credit ledger behind them. Deductions that belong to a credit entry are refused;
 * they go with that credit's rollback.
 */
const MANUAL_ENTRY_TYPES = ["ATTENDANCE_SALARY_DEDUCTION", "TARDINESS_SALARY_DEDUCTION"];

/** "7" / "MANUAL_LSS:7" → shortfall row 7; "HALF_DAY_DDL:5" → half-day policy decision 5. */
const parseTargets = (tokens) => {
  const lss = new Set();
  const ddl = new Set();
  for (const t of tokens || []) {
    const m = /^(?:(MANUAL_LSS|HALF_DAY_DDL):)?(\d+)$/.exec(String(t).trim());
    if (!m) continue;
    const id = parseInt(m[2], 10);
    if (id > 0) (m[1] === "HALF_DAY_DDL" ? ddl : lss).add(id);
  }
  return { lssIds: [...lss], ddlIds: [...ddl] };
};

const loadStandalone = async (employeeNumber, tokens) => {
  const emp = String(employeeNumber || "").trim();
  const { lssIds, ddlIds } = parseTargets(tokens);
  if (!emp || !(lssIds.length + ddlIds.length)) {
    throw new SalaryVoidError(400, "BAD_REQUEST", "employeeNumber and at least one id are required");
  }

  const rows = lssIds.length
    ? await q(
        `SELECT * FROM leave_salary_shortfall
          WHERE id IN (?) AND TRIM(CAST(employee_number AS CHAR)) = TRIM(?) AND voided_at IS NULL`,
        [lssIds, emp],
      )
    : [];
  const keyed = rows.length
    ? await q(`SELECT source_key FROM attendance_result WHERE source_key IN (?)`, [rows.map((r) => `MANUAL_LSS:${r.id}`)]).catch(() => [])
    : [];
  const keys = new Set(keyed.map((k) => k.source_key));
  const notStandalone = rows.filter(
    (r) => !keys.has(`MANUAL_LSS:${r.id}`) && !MANUAL_ENTRY_TYPES.includes(String(r.entry_type || "").trim()),
  );
  if (notStandalone.length) {
    throw new SalaryVoidError(
      409,
      "NOT_STANDALONE",
      "This deduction belongs to a leave, SC or CTO entry. Void it with that balance's rollback instead.",
    );
  }

  // Half-day policy charged to salary: the decision, its shortfall row (linked by "policy ref #id") and its attendance result
  const ddlRows = ddlIds.length
    ? await q(
        `SELECT * FROM deduction_decision_log
          WHERE id IN (?) AND TRIM(employeeNumber) = TRIM(?)
            AND decision_source = 'half_day_policy_manual_apply' AND decision IN ('accepted','overridden')`,
        [ddlIds, emp],
      )
    : [];
  if (ddlIds.length && ddlRows.length !== ddlIds.length) {
    throw new SalaryVoidError(404, "NOT_FOUND", "No active salary deduction found to void (it may already be voided).");
  }
  for (const d of ddlRows) {
    if (!String(d.leave_code || "").toUpperCase().includes("SALARY")) {
      throw new SalaryVoidError(
        409,
        "NOT_STANDALONE",
        "This half-day was charged to a leave credit. Void it with that balance's rollback instead.",
      );
    }
    const linked = await q(
      `SELECT * FROM leave_salary_shortfall
        WHERE TRIM(CAST(employee_number AS CHAR)) = TRIM(?) AND entry_type = 'HALF_DAY_POLICY_SALARY'
          AND voided_at IS NULL AND remarks LIKE ?`,
      [emp, `%(policy ref #${d.id})%`],
    );
    for (const l of linked) if (!rows.some((r) => r.id === l.id)) rows.push({ ...l, ddl_id: d.id });
    if (!linked.length) {
      // The shortfall row was never written: still void the decision, using the policy hours
      const date = d.leave_date ? new Date(d.leave_date) : null;
      let applied = {};
      try { applied = JSON.parse(d.final_applied_json || "{}"); } catch { /* keep {} */ }
      const hours = toNum(applied.applied_hours);
      rows.push({
        id: null,
        ddl_id: d.id,
        period_year: date ? date.getFullYear() : null,
        period_month: date ? date.getMonth() + 1 : null,
        shortfall_hours: hours,
        shortfall_days: toNum(applied.applied_rate_decimal) || hours / 8,
        leave_code: "HALF_DAY",
        entry_type: "HALF_DAY_POLICY_SALARY",
      });
    }
  }

  if (!rows.length) throw new SalaryVoidError(404, "NOT_FOUND", "No active salary deduction found to void (it may already be voided).");
  return { rows, ddlIds: ddlRows.map((d) => d.id) };
};

const describe = (r) => ({
  id: r.id ?? `HALF_DAY_DDL:${r.ddl_id}`,
  month: r.period_month,
  monthName: MONTHS[r.period_month - 1] || String(r.period_month),
  days: toNum(r.shortfall_days),
  hours: toNum(r.shortfall_hours),
  leave_code: r.leave_code,
  entry_type: r.entry_type,
  kind: kindLabel(r),
});

const previewByIds = async (employeeNumber, ids) => {
  const { rows } = await loadStandalone(employeeNumber, ids);
  const lockedMonths = await lockedMonthsOf(employeeNumber, rows.filter((r) => r.period_month));
  return { lockedMonths, salaryDeductions: rows.map(describe) };
};

const voidByIds = async ({ employeeNumber, ids, reason, actor }) => {
  const why = String(reason || "").trim().slice(0, 500);
  if (why.length < 5) {
    throw new SalaryVoidError(400, "REASON_REQUIRED", "A reason is required to void a salary deduction (at least 5 characters).");
  }
  const { rows, ddlIds } = await loadStandalone(employeeNumber, ids);
  return voidRows(String(employeeNumber).trim(), rows, why, actor, ddlIds);
};

module.exports = { SalaryVoidError, previewForRollback, assertNotLocked, voidForYear, findActive, previewByIds, voidByIds };
