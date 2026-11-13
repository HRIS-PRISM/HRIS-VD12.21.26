/**
 * Repairs Deduct-screen salary deductions whose saved hours do not match the real time.
 *
 * The real time comes from, in order:
 *   1. the clock time written in the row's own remark, e.g. "1.212d (9h 42m)" (the part charged to salary)
 *   2. the saved DTR summary (lateTotalTime / absentTime), only when one active row holds the whole
 *      amount and its days agree with that DTR time
 * Anything else (duplicates, splits with no clock time, days that disagree) is listed as REVIEW and left alone.
 * The fixed row stores the real hours and the Working Hours Conversion decimal.
 *
 * Usage (from backend/):
 *   node scripts/repair_salary_deduction_hours.js                     # dry run
 *   node scripts/repair_salary_deduction_hours.js --employee=20131145 --year=2026 --month=9
 *   node scripts/repair_salary_deduction_hours.js --apply             # write
 *
 * Periods already in Payroll Processed / Released are never changed.
 */
const db = require("../db");
const { getPayrollStage } = require("../utils/payrollStage");
const { fetchDeductionDayHoursMap } = require("../services/hoursPerDayService");
const { getWorkingHoursRates } = require("../routes/workingHoursRoutes");
const { hoursToConverterDecimal } = require("../utils/workingHoursConvert");

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, "").split("=");
  return [k, v ?? true];
}));
const APPLY = Boolean(args.apply);
const TOLERANCE_H = 0.02;

const pad = (n) => String(n).padStart(2, "0");
const clockHours = (v) => {
  const m = String(v || "").match(/^(\d+):(\d{2})/);
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
};
const remarkHours = (text) => {
  const m = String(text || "").match(/charged to salary: [\d.]+d \((\d+)h (\d+)m\)/);
  return m ? Number(m[1]) + Number(m[2]) / 60 : null;
};

async function main() {
  const p = db.promise();
  const where = [
    "voided_at IS NULL",
    "entry_type IN ('ATTENDANCE_SALARY_DEDUCTION', 'TARDINESS_SALARY_DEDUCTION')",
    "leave_code IN ('ABSENCE', 'TARDINESS')",
    "shortfall_days > 0",
  ];
  const params = [];
  if (args.employee) { where.push("TRIM(employee_number) = ?"); params.push(String(args.employee).trim()); }
  if (args.year) { where.push("period_year = ?"); params.push(parseInt(args.year, 10)); }
  if (args.month) { where.push("period_month = ?"); params.push(parseInt(args.month, 10)); }
  const [rows] = await p.query(
    `SELECT id, employee_number, period_year, period_month, leave_code, shortfall_days, shortfall_hours, remarks
       FROM leave_salary_shortfall WHERE ${where.join(" AND ")} ORDER BY employee_number, period_year, period_month, id`,
    params,
  );
  const rulers = await fetchDeductionDayHoursMap(rows.map((r) => r.employee_number));
  const rates = await getWorkingHoursRates();
  const groupKey = (r) => `${String(r.employee_number).trim()}|${r.period_year}|${r.period_month}|${r.leave_code}`;
  const groupSize = new Map();
  rows.forEach((r) => groupSize.set(groupKey(r), (groupSize.get(groupKey(r)) || 0) + 1));

  const tally = { fix: 0, skip: 0, review: 0, ok: 0 };
  for (const r of rows) {
    const emp = String(r.employee_number).trim();
    const ruler = rulers.get(emp) || 8;
    const days = Number(r.shortfall_days);
    const saved = Number(r.shortfall_hours);
    const start = `${r.period_year}-${pad(r.period_month)}-01`;
    const end = `${r.period_year}-${pad(r.period_month)}-${pad(new Date(r.period_year, r.period_month, 0).getDate())}`;
    const label = `#${r.id} emp ${emp} ${r.period_year}-${pad(r.period_month)} ${r.leave_code}: ${days.toFixed(3)} d / ${saved} h`;

    let real = remarkHours(r.remarks);
    if (real == null) {
      if (groupSize.get(groupKey(r)) > 1 || /split|\(part/i.test(String(r.remarks))) {
        if (Math.abs(saved - days * ruler) > TOLERANCE_H && Math.abs(saved - days * 8) > TOLERANCE_H) { tally.review++; console.log(`REVIEW  ${label}  (several rows or a split, no clock time in the remark)`); }
        else tally.ok++;
        continue;
      }
      const [dtr] = await p.query(
        "SELECT lateTotalTime, absentTime FROM overall_attendance_record WHERE TRIM(personID) = ? AND startDate = ? AND endDate = ? ORDER BY id DESC LIMIT 1",
        [emp, start, end],
      );
      const dtrHours = dtr[0] ? clockHours(r.leave_code === "TARDINESS" ? dtr[0].lateTotalTime : dtr[0].absentTime) : null;
      if (dtrHours == null) { tally.review++; console.log(`REVIEW  ${label}  (no saved DTR summary)`); continue; }
      if (Math.abs(days * ruler - dtrHours) > TOLERANCE_H && Math.abs(days * 8 - dtrHours) > TOLERANCE_H) {
        if (Math.abs(saved - dtrHours) > TOLERANCE_H) { tally.review++; console.log(`REVIEW  ${label}  (DTR says ${dtrHours.toFixed(3)} h; days do not agree)`); }
        else tally.ok++;
        continue;
      }
      real = dtrHours;
    }
    if (Math.abs(saved - real) <= TOLERANCE_H) { tally.ok++; continue; }

    const hrs = Number(real.toFixed(4));
    const dec = hoursToConverterDecimal(hrs, ruler === 6 ? rates.hours6 : rates.hours8, rates.minutes);
    const line = `${label} -> ${dec.toFixed(3)} d / ${hrs} h`;
    const stage = await getPayrollStage(emp, start, end);
    if (stage.processed) { tally.skip++; console.log(`SKIP  ${line}  (payroll already ${stage.released ? "released" : "processed"})`); continue; }
    tally.fix++;
    console.log(`${APPLY ? "FIX" : "WOULD FIX"}  ${line}`);
    if (!APPLY) continue;
    const conn = await p.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("UPDATE leave_salary_shortfall SET shortfall_hours = ?, shortfall_days = ?, negative_balance_days = ? WHERE id = ?", [hrs, dec, -dec, r.id]);
      await conn.query("UPDATE attendance_result SET original_hours = ?, unpaid_hours = ? WHERE source_key = ? AND TRIM(employee_number) = ?", [hrs, hrs, `MANUAL_LSS:${r.id}`, emp]);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      console.error(`  failed: ${e.message}`);
    } finally {
      conn.release();
    }
  }
  console.log(`\n${APPLY ? "Done" : "Dry run"}: ${tally.fix} ${APPLY ? "fixed" : "would be fixed"}, ${tally.skip} skipped (payroll processed), ${tally.review} need review, ${tally.ok} already correct.${APPLY ? "" : " Re-run with --apply to write."}`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => process.exit());
