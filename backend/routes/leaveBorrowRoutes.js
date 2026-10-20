const express = require("express");
const router = express.Router();
const db = require("../db");
const { authenticateToken, requireAdmin, requireSelfOrAdmin, logAudit } = require("../middleware/auth");
const svc = require("../services/leaveBorrowService");
const { resolveHoursPerDay } = require("../services/hoursPerDayService");

router.use(authenticateToken);

const actorOf = (req) => String(req.user?.employeeNumber || req.user?.username || "").trim();

const sendError = (res, e, fallback) => {
  const status = Number(e?.status);
  if (status >= 400 && status < 500) {
    return res.status(status).json({ error: e.message, code: e.code || null, ...(e.outstanding_hours != null ? { outstanding_hours: e.outstanding_hours } : {}), ...(e.cap_hours != null ? { cap_hours: e.cap_hours } : {}), ...(e.balance_hours != null ? { balance_hours: e.balance_hours } : {}) });
  }
  console.error(`[leave-borrow] ${fallback}:`, e?.message || e);
  return res.status(500).json({ error: fallback });
};

const userExists = (emp) =>
  new Promise((resolve) => {
    db.query("SELECT 1 FROM users WHERE TRIM(CAST(employeeNumber AS CHAR)) = ? LIMIT 1", [emp], (err, rows) => resolve(!err && rows.length > 0));
  });

/** GET /api/leave-borrow/config — cap per leave type (HR). */
router.get("/config", requireAdmin, async (_req, res) => {
  try {
    res.json(await svc.getConfig());
  } catch (e) {
    sendError(res, e, "Failed to load borrow settings");
  }
});

/** PUT /api/leave-borrow/config/:code  body { max_hours, is_active } — 0 or inactive disables the type. */
router.put("/config/:code", requireAdmin, async (req, res) => {
  try {
    const r = await svc.setConfig(req.params.code, { maxHours: req.body?.max_hours, isActive: req.body?.is_active }, actorOf(req));
    logAudit(req.user, "Changed borrow limit", "leave_borrow_config", null, null, {
      leave_code: r.leave_code,
      changes: [
        { field: "max_hours", label: "Borrow limit (hours)", old: r.before ? String(r.before.max_hours) : null, new: String(r.after.max_hours) },
        { field: "is_active", label: "Borrowing enabled", old: r.before ? String(!!r.before.is_active) : null, new: String(!!r.after.is_active) },
      ],
    });
    res.json(await svc.getConfig());
  } catch (e) {
    sendError(res, e, "Failed to save borrow settings");
  }
});

/** GET /api/leave-borrow?employeeNumber=&status=OPEN|SETTLED|VOIDED — borrows with repayments and conversions (HR). */
router.get("/", requireAdmin, async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status).toUpperCase() : null;
    if (status && !["OPEN", "SETTLED", "VOIDED"].includes(status)) return res.status(400).json({ error: "status must be OPEN, SETTLED or VOIDED" });
    res.json(await svc.listBorrows({ employeeNumber: req.query.employeeNumber || null, status }));
  } catch (e) {
    sendError(res, e, "Failed to load borrowed credits");
  }
});

/** GET /api/leave-borrow/employee/:employeeNumber — per-type cap, outstanding and whether HR can borrow. */
router.get("/employee/:employeeNumber", requireSelfOrAdmin("employeeNumber"), async (req, res) => {
  try {
    const emp = String(req.params.employeeNumber || "").trim();
    const year = parseInt(req.query.year, 10);
    const month = parseInt(req.query.month, 10);
    const date = Number.isFinite(year) && month >= 1 && month <= 12 ? `${year}-${String(month).padStart(2, "0")}-01` : null;
    const [summary, borrows, day] = await Promise.all([
      svc.getEmployeeSummary(emp),
      svc.listBorrows({ employeeNumber: emp }),
      resolveHoursPerDay(emp, date),
    ]);
    res.json({ employeeNumber: emp, summary, borrows, hours_per_day: day.hoursPerDay, hours_per_day_source: day.rateSource, hours_per_day_warning: day.warning });
  } catch (e) {
    sendError(res, e, "Failed to load borrowed credits");
  }
});

/**
 * POST /api/leave-borrow  (HR)
 * body { employeeNumber, leave_code, hours, period_year, period_month, kind?: "ABSENCE" (default) or "TARDINESS" (half-days are not borrowable), reference_date?, remarks? }
 * Borrows the part of a deduction the employee has no credit for. Post the covered part first.
 */
router.post("/", requireAdmin, async (req, res) => {
  const b = req.body || {};
  const emp = String(b.employeeNumber || "").trim();
  try {
    if (!emp) return res.status(400).json({ error: "employeeNumber is required", code: "EMPLOYEE_REQUIRED" });
    if (!(await userExists(emp))) return res.status(404).json({ error: "Employee not found" });
    const borrow = await svc.createBorrow({
      employeeNumber: emp,
      leaveCode: b.leave_code,
      hours: b.hours,
      year: b.period_year,
      month: b.period_month,
      kind: b.kind || "ABSENCE",
      referenceDate: b.reference_date || null,
      remarks: b.remarks,
      actor: actorOf(req),
    });
    logAudit(req.user, "Borrowed leave credits", "leave_borrow", borrow.id, emp, {
      leave_code: borrow.leave_code,
      changes: [{ field: "borrowed_hours", label: `Borrowed ${borrow.leave_code} (hours)`, old: null, new: String(borrow.borrowed_hours) }],
      period: `${borrow.period_year}-${String(borrow.period_month).padStart(2, "0")}`,
      cap_hours: borrow.cap_hours,
      remarks: borrow.remarks,
    });
    res.status(201).json(borrow);
  } catch (e) {
    sendError(res, e, "Failed to borrow credits");
  }
});

/** POST /api/leave-borrow/reconcile  body { employeeNumber, leave_code } — repay from earnings already approved (retry). */
router.post("/reconcile", requireAdmin, async (req, res) => {
  try {
    const emp = String(req.body?.employeeNumber || "").trim();
    const out = await svc.reconcileRepayments(emp, req.body?.leave_code, actorOf(req));
    if (out.repayments.length) {
      logAudit(req.user, "Repaid borrowed leave credits", "leave_borrow", out.repayments[0].borrow.id, emp, {
        leave_code: String(req.body?.leave_code || "").toUpperCase(),
        changes: [{ field: "repaid_hours", label: "Repaid (hours)", old: null, new: String(out.repaid_hours) }],
      });
    }
    res.json(out);
  } catch (e) {
    sendError(res, e, "Failed to repay borrowed credits");
  }
});

/** POST /api/leave-borrow/:id/convert-lwp  body { hours, reason, period_year, period_month } (HR). */
router.post("/:id/convert-lwp", requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid borrow id" });
    const now = new Date();
    const out = await svc.convertToLwp({
      borrowId: id,
      hours: req.body?.hours,
      reason: req.body?.reason,
      year: req.body?.period_year ?? now.getFullYear(),
      month: req.body?.period_month ?? now.getMonth() + 1,
      actor: actorOf(req),
    });
    logAudit(req.user, "Converted borrowed credits to leave without pay", "leave_borrow", id, out.borrow.employee_number, {
      leave_code: out.borrow.leave_code,
      changes: [{ field: "converted_hours", label: "Converted to LWP (hours)", old: null, new: String(out.hours) }],
      reason: String(req.body?.reason || "").trim(),
      hours_per_day: out.hours_per_day,
    });
    res.status(201).json(out);
  } catch (e) {
    sendError(res, e, "Failed to convert to leave without pay");
  }
});

/** POST /api/leave-borrow/conversions/:id/void  body { reason } (HR). */
router.post("/conversions/:id/void", requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid conversion id" });
    const out = await svc.voidConversion(id, req.body?.reason, actorOf(req));
    logAudit(req.user, "Voided borrow conversion to leave without pay", "leave_borrow_conversion", id, null, { reason: String(req.body?.reason || "").trim(), hours: out.hours });
    res.json(out);
  } catch (e) {
    sendError(res, e, "Failed to void the conversion");
  }
});

/** POST /api/leave-borrow/repayments/:id/void  body { reason } (HR). */
router.post("/repayments/:id/void", requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid repayment id" });
    const hours = await svc.voidRepayment(id, req.body?.reason, actorOf(req));
    logAudit(req.user, "Voided borrow repayment", "leave_borrow_repayment", id, null, { reason: String(req.body?.reason || "").trim(), hours });
    res.json({ id, voided: true, hours });
  } catch (e) {
    sendError(res, e, "Failed to void the repayment");
  }
});

/** POST /api/leave-borrow/:id/void  body { reason } — cancel a borrow (HR). */
router.post("/:id/void", requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid borrow id" });
    const out = await svc.voidBorrow(id, req.body?.reason, actorOf(req));
    logAudit(req.user, "Voided borrowed leave credits", "leave_borrow", id, out.employee_number, {
      leave_code: out.leave_code,
      changes: [{ field: "status", label: "Status", old: "OPEN/SETTLED", new: "VOIDED" }],
      reason: String(req.body?.reason || "").trim(),
    });
    res.json(out);
  } catch (e) {
    sendError(res, e, "Failed to void the borrow");
  }
});

module.exports = router;
