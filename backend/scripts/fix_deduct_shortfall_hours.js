/**
 * Repairs salary deductions posted from the Deduct screen before it sent its own hours.
 *
 * Before that fix, POST /api/leave-salary-shortfall turned the Deduct screen's days (8-hour basis)
 * back into hours with the employee's SCHEDULE day length. For a 10-hour schedule, 3.750 d
 * (30 hrs) was stored as 37.5 hrs, so the Abstract and payroll showed more than was deducted.
 *
 * The stored days were always on the old 8-hour basis, so true hours = shortfall_days × 8. This writes
 * those hours (and the matching attendance_result row, source_key MANUAL_LSS:<id>), then re-expresses
 * days on the employee's deduction ruler: 8 hours, or 6 for Academic - 30 Hours.
 * Rows already matching the ruler (days × ruler = hours) are left alone.
 *
 * Usage (from backend/):
 *   node scripts/fix_deduct_shortfall_hours.js                 # dry run: list what would change
 *   node scripts/fix_deduct_shortfall_hours.js --apply         # write the fix
 *   node scripts/fix_deduct_shortfall_hours.js --employee=20132025 [--year=2026 --month=9] [--apply]
 *
 * Periods already in Payroll Processed / Released are listed but never changed.
 */
const db = require("../db");
const { getPayrollStage } = require("../utils/payrollStage");
const { fetchDeductionDayHoursMap } = require("../services/hoursPerDayService");

const OLD_DAY_HOURS = 8;
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const APPLY = Boolean(args.apply);

const pad = (n) => String(n).padStart(2, "0");
const monthBounds = (y, m) => [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`];

async function main() {
  const p = db.promise();
  const where = [
    "lss.voided_at IS NULL",
    "lss.entry_type IN ('ATTENDANCE_SALARY_DEDUCTION', 'TARDINESS_SALARY_DEDUCTION')",
    "lss.leave_code IN ('ABSENCE', 'TARDINESS')",
    "lss.shortfall_days > 0",
  ];
  const params = [];
  if (args.employee) { where.push("TRIM(lss.employee_number) = ?"); params.push(String(args.employee).trim()); }
  if (args.year) { where.push("lss.period_year = ?"); params.push(parseInt(args.year, 10)); }
  if (args.month) { where.push("lss.period_month = ?"); params.push(parseInt(args.month, 10)); }

  const [allRows] = await p.query(
    `SELECT lss.id, lss.employee_number, lss.period_year, lss.period_month, lss.leave_code,
            lss.shortfall_days, lss.shortfall_hours, lss.created_at
       FROM leave_salary_shortfall lss
      WHERE ${where.join(" AND ")}
      ORDER BY lss.employee_number, lss.period_year, lss.period_month, lss.id`,
    params,
  );

  const rulers = await fetchDeductionDayHoursMap(allRows.map((r) => r.employee_number));
  const rulerOf = (r) => rulers.get(String(r.employee_number).trim()) || OLD_DAY_HOURS;
  const rows = allRows.filter((r) => Math.abs(Number(r.shortfall_hours) - Number(r.shortfall_days) * rulerOf(r)) > 0.01);

  if (!rows.length) {
    console.log("Nothing to fix: every Deduct-screen salary deduction already matches the employee's day ruler.");
    return;
  }

  let fixed = 0;
  let skipped = 0;
  let review = 0;
  for (const r of rows) {
    const correct = Number((Number(r.shortfall_days) * OLD_DAY_HOURS).toFixed(6));
    const correctDays = Number((correct / rulerOf(r)).toFixed(6));
    const [start, end] = monthBounds(r.period_year, r.period_month);
    const stage = await getPayrollStage(r.employee_number, start, end);
    const line = `#${r.id} emp ${r.employee_number} ${r.period_year}-${pad(r.period_month)} ${r.leave_code}: `
      + `${Number(r.shortfall_days).toFixed(3)} d / ${Number(r.shortfall_hours)} h → ${correctDays.toFixed(3)} d / ${correct} h (${rulerOf(r)}-hour day)`;

    // Old absences on a 6-hour ruler may be flat days x 8 or real scheduled hours; the row cannot tell which.
    if (rulerOf(r) !== OLD_DAY_HOURS && r.leave_code === "ABSENCE") {
      review++;
      console.log(`REVIEW  ${line}  (absence on a 6-hour day: not changed, check by hand)`);
      continue;
    }
    if (stage.processed) {
      skipped++;
      console.log(`SKIP  ${line}  (payroll already ${stage.released ? "released" : "processed"})`);
      continue;
    }
    console.log(`${APPLY ? "FIX " : "WOULD FIX"}  ${line}`);
    if (!APPLY) continue;

    const conn = await p.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        "UPDATE leave_salary_shortfall SET shortfall_hours = ?, shortfall_days = ?, negative_balance_days = ? WHERE id = ?",
        [correct, correctDays, -correctDays, r.id],
      );
      await conn.query(
        `UPDATE attendance_result
            SET original_hours = ?, unpaid_hours = ?
          WHERE source_key = ? AND TRIM(employee_number) = TRIM(?)`,
        [correct, correct, `MANUAL_LSS:${r.id}`, r.employee_number],
      );
      await conn.commit();
      fixed++;
    } catch (e) {
      await conn.rollback();
      console.error(`  failed: ${e.message}`);
    } finally {
      conn.release();
    }
  }

  console.log(
    APPLY
      ? `\nDone: ${fixed} fixed, ${skipped} skipped (payroll already processed), ${review} need review.`
      : `\nDry run: ${rows.length - skipped - review} would be fixed, ${skipped} skipped, ${review} need review. Re-run with --apply to write.`,
  );
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => process.exit());
