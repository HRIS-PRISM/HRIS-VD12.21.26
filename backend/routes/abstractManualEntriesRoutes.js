const express = require("express");
const router = express.Router();
const db = require("../db");
const { authenticateToken } = require("../middleware/auth");

const q = (sql, params = []) =>
  new Promise((resolve, reject) => db.query(sql, params, (e, r) => (e ? reject(e) : resolve(r))));

// Manually staged "no deduction" employees (Add to Abstract). Never deleted: removing sets status = 'removed'.
db.query(
  `CREATE TABLE IF NOT EXISTS abstract_manual_entries (
    id INT AUTO_INCREMENT PRIMARY KEY,
    employee_number VARCHAR(64) NOT NULL,
    period_year INT NOT NULL,
    period_month TINYINT NOT NULL,
    row_json LONGTEXT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'staged',
    created_by VARCHAR(64) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_emp_period (employee_number, period_year, period_month),
    INDEX idx_period (period_year, period_month)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Employees manually staged in the Abstract (no deduction). status: staged | removed'`,
  (err) => {
    if (err) console.error("Failed to ensure abstract_manual_entries table exists:", err.message);
  },
);

// One row per employee per month of the Abstract, with the salary deduction as days / hours / minutes
// (the DD / HH / MM columns of the Abstract). Rows are never deleted; every change is logged in
// abstract_deduction_audit. Separate from the abstract_snapshot* (finalize / sign) tables.
db.query(
  `CREATE TABLE IF NOT EXISTS abstract_deduction (
    id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Row number',
    employee_number VARCHAR(64) NOT NULL COMMENT 'Employee number',
    employee_name VARCHAR(255) NULL COMMENT 'Employee name as shown on the Abstract (Surname, First M.)',
    period_year INT NOT NULL COMMENT 'Abstract year, e.g. 2026',
    period_month TINYINT NOT NULL COMMENT 'Abstract month, 1-12',
    period_start DATE NOT NULL COMMENT 'First day of the Abstract month',
    period_end DATE NOT NULL COMMENT 'Last day of the Abstract month',
    entry_type VARCHAR(24) NOT NULL DEFAULT 'ATTENDANCE' COMMENT 'ATTENDANCE = from attendance results (absence, late, leave w/o pay); MANUAL_NO_DEDUCTION = added by hand, nothing to deduct',
    deduction_days INT NOT NULL DEFAULT 0 COMMENT 'DD column: whole days deducted from salary',
    deduction_hours INT NOT NULL DEFAULT 0 COMMENT 'HH column: hours deducted on top of the days',
    deduction_minutes INT NOT NULL DEFAULT 0 COMMENT 'MM column: minutes deducted on top of the hours',
    total_deduction_hours DECIMAL(10,4) NOT NULL DEFAULT 0 COMMENT 'Same deduction as one number of hours (days x day length + hours + minutes/60)',
    day_length_hours DECIMAL(4,1) NULL COMMENT 'Hours in one working day for this employee (6 or 8, from Employment Category)',
    deduction_types VARCHAR(255) NULL COMMENT 'What caused it, e.g. Absent, Tardiness, Half day',
    remarks TEXT NULL COMMENT 'Remarks shown on the Abstract',
    is_voided TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = every attendance entry behind this row was voided, so nothing is deducted (0/0/0 here means voided, not "no deductions")',
    status VARCHAR(12) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING = saved, not sent to payroll; FORWARDED = sent to payroll; VOIDED = dropped off the Abstract (voided / attendance changed), last deduction kept; REMOVED = manual row taken off by a user',
    created_by VARCHAR(64) NULL COMMENT 'Employee number of the user who first saved it (or last changed its deduction while pending)',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'When it was first saved (or its deduction last changed while pending)',
    forwarded_by VARCHAR(64) NULL COMMENT 'Employee number of the user who sent it to payroll',
    forwarded_at DATETIME NULL COMMENT 'When it was sent to payroll',
    voided_at DATETIME NULL COMMENT 'When it was marked VOIDED or REMOVED',
    voided_by VARCHAR(64) NULL COMMENT 'Employee number of the user whose action marked it VOIDED or REMOVED',
    row_key VARCHAR(191) NOT NULL COMMENT 'Technical key of the Abstract row (do not edit)',
    row_details_json LONGTEXT NULL COMMENT 'Only for FORWARDED rows: full copy of the Abstract row (incl. the attendance entries behind it) as it was when sent to payroll. Empty otherwise (do not edit)',
    UNIQUE KEY uq_row_key (row_key),
    INDEX idx_period_status (period_year, period_month, status),
    INDEX idx_employee (employee_number)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Abstract: salary deduction (days/hours/minutes) per employee per month. Never deleted; changes are logged in abstract_deduction_audit'`,
  async (err) => {
    if (err) return console.error("Failed to ensure abstract_deduction table exists:", err.message);
    try {
      // Tables created by earlier versions: add the columns this version needs and refresh comments.
      const has = async (col) => (await q("SHOW COLUMNS FROM abstract_deduction LIKE ?", [col])).length > 0;
      if (!(await has("is_voided"))) {
        await q(`ALTER TABLE abstract_deduction ADD COLUMN is_voided TINYINT(1) NOT NULL DEFAULT 0
          COMMENT '1 = every attendance entry behind this row was voided, so nothing is deducted (0/0/0 here means voided, not "no deductions")' AFTER remarks`);
      }
      if (!(await has("voided_at"))) {
        await q("ALTER TABLE abstract_deduction ADD COLUMN voided_at DATETIME NULL COMMENT 'When it was marked VOIDED or REMOVED' AFTER forwarded_at");
      }
      if (!(await has("voided_by"))) {
        await q("ALTER TABLE abstract_deduction ADD COLUMN voided_by VARCHAR(64) NULL COMMENT 'Employee number of the user whose action marked it VOIDED or REMOVED' AFTER voided_at");
      }
      await q(`ALTER TABLE abstract_deduction
        MODIFY COLUMN status VARCHAR(12) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING = saved, not sent to payroll; FORWARDED = sent to payroll; VOIDED = dropped off the Abstract (voided / attendance changed), last deduction kept; REMOVED = manual row taken off by a user',
        MODIFY COLUMN created_by VARCHAR(64) NULL COMMENT 'Employee number of the user who first saved it (or last changed its deduction while pending)',
        MODIFY COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'When it was first saved (or its deduction last changed while pending)'`);
      await q("UPDATE abstract_deduction SET row_details_json = NULL WHERE status <> 'FORWARDED' AND row_details_json IS NOT NULL");
    } catch (e) {
      console.error("abstract_deduction upgrade failed:", e.message);
    }
  },
);

// Append-only log of every change to abstract_deduction. Nothing in the API edits or deletes these rows.
db.query(
  `CREATE TABLE IF NOT EXISTS abstract_deduction_audit (
    id INT AUTO_INCREMENT PRIMARY KEY COMMENT 'Entry number',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'When it happened',
    actor VARCHAR(64) NULL COMMENT 'Employee number of the user whose action caused it',
    action VARCHAR(12) NOT NULL COMMENT 'CREATED = first saved; UPDATED = deduction changed; FORWARDED = sent to payroll; REVERTED = back to pending (month left payroll); VOIDED = dropped off the Abstract; REVIVED = came back after VOIDED/REMOVED; REMOVED = manual row taken off',
    employee_number VARCHAR(64) NOT NULL COMMENT 'Employee number',
    employee_name VARCHAR(255) NULL COMMENT 'Employee name',
    period_year INT NOT NULL COMMENT 'Abstract year',
    period_month TINYINT NOT NULL COMMENT 'Abstract month, 1-12',
    old_status VARCHAR(12) NULL COMMENT 'Status before (empty when first created)',
    new_status VARCHAR(12) NULL COMMENT 'Status after',
    old_days INT NULL COMMENT 'DD before',
    old_hours INT NULL COMMENT 'HH before',
    old_minutes INT NULL COMMENT 'MM before',
    new_days INT NULL COMMENT 'DD after',
    new_hours INT NULL COMMENT 'HH after',
    new_minutes INT NULL COMMENT 'MM after',
    notes VARCHAR(500) NULL COMMENT 'Why it happened',
    row_key VARCHAR(191) NOT NULL COMMENT 'Technical key of the Abstract row, matches abstract_deduction.row_key',
    row_details_json LONGTEXT NULL COMMENT 'Copy of the forwarded row, kept when a revert would otherwise erase it (do not edit)',
    INDEX idx_audit_employee_period (employee_number, period_year, period_month),
    INDEX idx_audit_row (row_key),
    INDEX idx_audit_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='Audit trail of the Abstract deductions: who changed what and when (append-only)'`,
  (err) => {
    if (err) console.error("Failed to ensure abstract_deduction_audit table exists:", err.message);
  },
);

const actorOf = (req) => (req.user?.employeeNumber ? String(req.user.employeeNumber) : null);
const num = (v) => parseInt(v, 10) || 0;

/** Incoming rows from the screen → plain records. */
function toRecords(list, status) {
  const out = [];
  for (const r of list) {
    const key = String(r?.key || "").trim();
    const emp = String(r?.employeeNumber || "").trim();
    const y = parseInt(r?.periodYear, 10);
    const mo = parseInt(r?.periodMonth, 10);
    if (!key || !emp || !Number.isFinite(y) || !Number.isFinite(mo) || mo < 1 || mo > 12) continue;
    const mm = String(mo).padStart(2, "0");
    out.push({
      key, emp, y, mo,
      name: r.name ? String(r.name).slice(0, 255) : null,
      start: `${y}-${mm}-01`,
      end: `${y}-${mm}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`,
      entryType: r.isManual ? "MANUAL_NO_DEDUCTION" : "ATTENDANCE",
      days: num(r.dd), hours: num(r.hh), minutes: num(r.mm),
      unpaid: Number(r.unpaidHours) || 0,
      dayLen: Number(r.deductionDayHours) || null,
      types: r.sourceTypes ? String(r.sourceTypes).slice(0, 255) : null,
      remarks: r.remarks ? String(r.remarks) : null,
      voided: r.isVoided ? 1 : 0,
      json: status === "FORWARDED" && r.rowJson ? String(r.rowJson) : null,
    });
  }
  return out;
}

const INSERT_COLS = `(employee_number, employee_name, period_year, period_month, period_start, period_end, entry_type,
       deduction_days, deduction_hours, deduction_minutes, total_deduction_hours, day_length_hours,
       deduction_types, remarks, is_voided, status, created_by, forwarded_by, row_key, row_details_json)`;
const insertValues = (r, status, actor) => [
  r.emp, r.name, r.y, r.mo, r.start, r.end, r.entryType,
  r.days, r.hours, r.minutes, r.unpaid, r.dayLen,
  r.types, r.remarks, r.voided, status, actor, status === "FORWARDED" ? actor : null, r.key, r.json,
];

const AUDIT_COLS = `(actor, action, employee_number, employee_name, period_year, period_month, old_status, new_status,
       old_days, old_hours, old_minutes, new_days, new_hours, new_minutes, notes, row_key, row_details_json)`;
/** One audit entry. `oldRow` is an abstract_deduction row (or null), `rec` the new deduction (or null). */
const auditEntry = (action, actor, who, oldRow, newStatus, rec, notes, json = null) => [
  actor, action, who.emp, who.name, who.y, who.mo,
  oldRow ? oldRow.status : null, newStatus,
  oldRow ? oldRow.deduction_days : null, oldRow ? oldRow.deduction_hours : null, oldRow ? oldRow.deduction_minutes : null,
  rec ? rec.days : null, rec ? rec.hours : null, rec ? rec.minutes : null,
  notes ? String(notes).slice(0, 500) : null, who.key, json,
];
const whoOfRow = (row) => ({
  emp: row.employee_number, name: row.employee_name, y: row.period_year, mo: row.period_month, key: row.row_key,
});
const writeAudit = (entries) =>
  entries.length ? q(`INSERT INTO abstract_deduction_audit ${AUDIT_COLS} VALUES ?`, [entries]) : Promise.resolve();

const sameDeduction = (ex, r) =>
  ex.deduction_days === r.days && ex.deduction_hours === r.hours && ex.deduction_minutes === r.minutes &&
  !!ex.is_voided === !!r.voided && ex.entry_type === r.entryType && Math.abs(Number(ex.total_deduction_hours) - r.unpaid) < 0.0001;
const sameOther = (ex, r) =>
  (ex.employee_name || "") === (r.name || "") && (ex.remarks || "") === (r.remarks || "") &&
  (ex.deduction_types || "") === (r.types || "") && Number(ex.day_length_hours || 0) === Number(r.dayLen || 0);

/**
 * POST /api/abstract-manual-entries/records/sync { year, month, rows:[...], presentKeys:[...] }
 * Saves the period's Abstract rows as PENDING. Nothing is deleted:
 *  - new rows are CREATED; PENDING rows whose deduction changed are UPDATED;
 *  - VOIDED/REMOVED rows that are back on the Abstract are REVIVED;
 *  - pending attendance rows that are no longer on the Abstract at all are marked VOIDED (last deduction kept);
 *  - FORWARDED rows are never touched. `presentKeys` lists every row currently on screen (incl. already sent).
 */
router.post("/records/sync", authenticateToken, async (req, res) => {
  const y = parseInt(req.body?.year, 10);
  const m = parseInt(req.body?.month, 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    return res.status(400).json({ error: "Valid year and month are required" });
  }
  try {
    const actor = actorOf(req);
    const recs = toRecords(Array.isArray(req.body?.rows) ? req.body.rows : [], "PENDING");
    const present = new Set(recs.map((r) => r.key));
    (Array.isArray(req.body?.presentKeys) ? req.body.presentKeys : []).forEach((k) => present.add(String(k)));

    const existing = await q("SELECT * FROM abstract_deduction WHERE period_year = ? AND period_month = ?", [y, m]);
    const byKey = new Map(existing.map((r) => [r.row_key, r]));
    const audits = [];
    const inserts = [];

    for (const r of recs) {
      const ex = byKey.get(r.key);
      if (!ex) { inserts.push(r); continue; }
      if (ex.status === "FORWARDED") continue;
      const revive = ex.status !== "PENDING";
      const deductionSame = sameDeduction(ex, r);
      if (!revive && deductionSame && sameOther(ex, r)) continue;
      const touchSaved = revive || !deductionSame;
      await q(
        `UPDATE abstract_deduction SET employee_name = ?, entry_type = ?, deduction_days = ?, deduction_hours = ?,
           deduction_minutes = ?, total_deduction_hours = ?, day_length_hours = ?, deduction_types = ?, remarks = ?,
           is_voided = ?, status = 'PENDING', voided_at = NULL, voided_by = NULL, row_details_json = NULL
           ${touchSaved ? ", created_by = ?, created_at = NOW()" : ""}
         WHERE id = ?`,
        [r.name, r.entryType, r.days, r.hours, r.minutes, r.unpaid, r.dayLen, r.types, r.remarks, r.voided,
          ...(touchSaved ? [actor] : []), ex.id],
      );
      if (revive) audits.push(auditEntry("REVIVED", actor, r, ex, "PENDING", r, `Back on the Abstract (was ${ex.status})`));
      else if (!deductionSame) audits.push(auditEntry("UPDATED", actor, r, ex, "PENDING", r, "Deduction changed"));
    }

    if (inserts.length) {
      await q(`INSERT INTO abstract_deduction ${INSERT_COLS} VALUES ?`, [inserts.map((r) => insertValues(r, "PENDING", actor))]);
      inserts.forEach((r) => audits.push(auditEntry("CREATED", actor, r, null, "PENDING", r, "Saved from the Abstract")));
    }

    const gone = existing.filter((r) => r.status === "PENDING" && r.entry_type === "ATTENDANCE" && !present.has(r.row_key));
    if (gone.length) {
      await q(
        "UPDATE abstract_deduction SET status = 'VOIDED', voided_at = NOW(), voided_by = ? WHERE id IN (?)",
        [actor, gone.map((r) => r.id)],
      );
      gone.forEach((r) =>
        audits.push(auditEntry("VOIDED", actor, whoOfRow(r), r, "VOIDED", null, "No longer on the Abstract (voided or attendance records changed); last deduction kept")),
      );
    }

    await writeAudit(audits);
    res.json({ success: true, saved: recs.length, changes: audits.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** POST /api/abstract-manual-entries/records/forward { rows:[...] } — marks rows FORWARDED to payroll. */
router.post("/records/forward", authenticateToken, async (req, res) => {
  const recs = toRecords(Array.isArray(req.body?.rows) ? req.body.rows : [], "FORWARDED");
  if (!recs.length) return res.status(400).json({ error: "No valid rows to save" });
  try {
    const actor = actorOf(req);
    const existing = await q("SELECT * FROM abstract_deduction WHERE row_key IN (?)", [recs.map((r) => r.key)]);
    const byKey = new Map(existing.map((r) => [r.row_key, r]));
    await q(
      `INSERT INTO abstract_deduction ${INSERT_COLS} VALUES ?
       ON DUPLICATE KEY UPDATE employee_name = VALUES(employee_name), entry_type = VALUES(entry_type),
         deduction_days = VALUES(deduction_days), deduction_hours = VALUES(deduction_hours),
         deduction_minutes = VALUES(deduction_minutes), total_deduction_hours = VALUES(total_deduction_hours),
         day_length_hours = VALUES(day_length_hours), deduction_types = VALUES(deduction_types),
         remarks = VALUES(remarks), is_voided = VALUES(is_voided), row_details_json = VALUES(row_details_json),
         status = 'FORWARDED', forwarded_by = VALUES(forwarded_by), forwarded_at = NOW(), voided_at = NULL, voided_by = NULL`,
      [recs.map((r) => insertValues(r, "FORWARDED", actor))],
    );
    await writeAudit(
      recs.map((r) => {
        const ex = byKey.get(r.key);
        return auditEntry("FORWARDED", actor, r, ex || null, "FORWARDED", r,
          ex && ex.status === "FORWARDED" ? "Sent to payroll again" : "Sent to payroll");
      }),
    );
    res.json({ success: true, saved: recs.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/**
 * POST /api/abstract-manual-entries/records/revert { keys:[...] }
 * FORWARDED rows whose month is no longer in Payroll Processing go back to PENDING so they can be
 * refreshed (and voided) again. Rows forwarded in the last 10 minutes are left alone: payroll may not
 * have caught up yet. The forwarded copy that this clears is saved in the audit entry first.
 */
router.post("/records/revert", authenticateToken, async (req, res) => {
  const keys = (Array.isArray(req.body?.keys) ? req.body.keys : []).map((k) => String(k)).filter(Boolean);
  if (!keys.length) return res.json({ success: true, reverted: 0 });
  try {
    const actor = actorOf(req);
    const rows = await q(
      `SELECT * FROM abstract_deduction
       WHERE status = 'FORWARDED' AND row_key IN (?) AND forwarded_at < (NOW() - INTERVAL 10 MINUTE)`,
      [keys],
    );
    if (!rows.length) return res.json({ success: true, reverted: 0 });
    await writeAudit(
      rows.map((r) => auditEntry("REVERTED", actor, whoOfRow(r), r, "PENDING",
        { days: r.deduction_days, hours: r.deduction_hours, minutes: r.deduction_minutes },
        "Month is no longer in Payroll Processing", r.row_details_json)),
    );
    await q(
      "UPDATE abstract_deduction SET status = 'PENDING', forwarded_by = NULL, forwarded_at = NULL, row_details_json = NULL WHERE id IN (?)",
      [rows.map((r) => r.id)],
    );
    res.json({ success: true, reverted: rows.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** GET /api/abstract-manual-entries/records?status=pending|forwarded|voided|removed[&year=&month=] */
router.get("/records", authenticateToken, (req, res) => {
  const where = [];
  const params = [];
  const st = String(req.query.status || "").toUpperCase();
  if (["PENDING", "FORWARDED", "VOIDED", "REMOVED"].includes(st)) {
    where.push("status = ?");
    params.push(st);
  }
  const y = parseInt(req.query.year, 10);
  const mo = parseInt(req.query.month, 10);
  if (Number.isFinite(y) && Number.isFinite(mo)) {
    where.push("period_year = ? AND period_month = ?");
    params.push(y, mo);
  }
  db.query(
    `SELECT * FROM abstract_deduction ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY period_year DESC, period_month DESC, employee_name ASC LIMIT 20000`,
    params,
    (err, rows) => (err ? res.status(500).json({ error: err.message }) : res.json({ rows: rows || [] })),
  );
});

/** GET /api/abstract-manual-entries/records/audit?[employeeNumber=&year=&month=&limit=] — read-only audit trail. */
router.get("/records/audit", authenticateToken, (req, res) => {
  const where = [];
  const params = [];
  if (req.query.employeeNumber) {
    where.push("employee_number = ?");
    params.push(String(req.query.employeeNumber).trim());
  }
  const y = parseInt(req.query.year, 10);
  const mo = parseInt(req.query.month, 10);
  if (Number.isFinite(y) && Number.isFinite(mo)) {
    where.push("period_year = ? AND period_month = ?");
    params.push(y, mo);
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 5000);
  db.query(
    `SELECT * FROM abstract_deduction_audit ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ${limit}`,
    params,
    (err, rows) => (err ? res.status(500).json({ error: err.message }) : res.json({ rows: rows || [] })),
  );
});

/** GET /api/abstract-manual-entries[?year=&month=] — staged entries; all periods when no year/month. */
router.get("/", authenticateToken, (req, res) => {
  const hasPeriod = req.query.year != null || req.query.month != null;
  const y = parseInt(req.query.year, 10);
  const m = parseInt(req.query.month, 10);
  if (hasPeriod && (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12)) {
    return res.status(400).json({ error: "Valid year and month (1-12) are required" });
  }
  const sql = `SELECT id, employee_number, period_year, period_month, row_json, created_by, created_at
     FROM abstract_manual_entries WHERE status = 'staged'${hasPeriod ? " AND period_year = ? AND period_month = ?" : ""}`;
  db.query(sql, hasPeriod ? [y, m] : [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    const entries = [];
    for (const r of rows || []) {
      try {
        entries.push({ ...JSON.parse(r.row_json), entryId: r.id, stagedBy: r.created_by });
      } catch {
        /* skip corrupt row */
      }
    }
    res.json({ rows: entries });
  });
});

/** POST /api/abstract-manual-entries { employeeNumber, year, month, row } — idempotent stage (also re-stages a removed one). */
router.post("/", authenticateToken, (req, res) => {
  const { employeeNumber, year, month, row } = req.body || {};
  const emp = String(employeeNumber || "").trim();
  const y = parseInt(year, 10);
  const m = parseInt(month, 10);
  if (!emp || !Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12 || !row || typeof row !== "object") {
    return res.status(400).json({ error: "employeeNumber, year, month and row are required" });
  }
  db.query(
    `INSERT INTO abstract_manual_entries (employee_number, period_year, period_month, row_json, status, created_by)
     VALUES (?, ?, ?, ?, 'staged', ?)
     ON DUPLICATE KEY UPDATE row_json = VALUES(row_json), status = 'staged', created_by = VALUES(created_by)`,
    [emp, y, m, JSON.stringify(row), actorOf(req)],
    (err) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ success: true });
    },
  );
});

/**
 * DELETE /api/abstract-manual-entries?employeeNumber=&year=&month= — take a manual row off the Abstract.
 * Nothing is deleted: the staged entry is marked 'removed' and its pending deduction row becomes REMOVED (audited).
 */
router.delete("/", authenticateToken, async (req, res) => {
  const emp = String(req.query.employeeNumber || "").trim();
  const y = parseInt(req.query.year, 10);
  const m = parseInt(req.query.month, 10);
  if (!emp || !Number.isFinite(y) || !Number.isFinite(m)) {
    return res.status(400).json({ error: "employeeNumber, year and month are required" });
  }
  try {
    const actor = actorOf(req);
    await q(
      "UPDATE abstract_manual_entries SET status = 'removed' WHERE employee_number = ? AND period_year = ? AND period_month = ?",
      [emp, y, m],
    );
    const rows = await q("SELECT * FROM abstract_deduction WHERE row_key = ? AND status = 'PENDING'", [`manual-${emp}-${y}-${m}`]);
    if (rows.length) {
      await q("UPDATE abstract_deduction SET status = 'REMOVED', voided_at = NOW(), voided_by = ? WHERE id = ?", [actor, rows[0].id]);
      await writeAudit([auditEntry("REMOVED", actor, whoOfRow(rows[0]), rows[0], "REMOVED", null, "Manual row removed from the Abstract")]);
    }
    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
