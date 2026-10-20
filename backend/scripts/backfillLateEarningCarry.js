/**
 * One-time: carry already-approved late leave earnings into the later periods that missed them.
 *
 * An earning counts as "late" when the next period's opening balance (carried_forward_hours)
 * equals the earning month's remaining balance WITHOUT that earning, i.e. the next period
 * opened before the earning was approved. Earnings that were already in the opening balance
 * are left alone.
 *
 * Run from backend/:
 *   node scripts/backfillLateEarningCarry.js            (dry run: lists what would change)
 *   node scripts/backfillLateEarningCarry.js --apply    (writes)
 */
const db = require("../db");
const { getPromiseConnection } = require("../services/leaveCreditUsageService");
const { applyLateEarningCarry } = require("../services/lateEarningCarry");
const { sortPeriodsAsc, latestPeriodsByKey, isPeriodVoided, isAfterPeriod, toNum } = require("../utils/leaveAssignmentBalanceUtils");

const APPLY = process.argv.includes("--apply");
const EPS = 0.01;

const query = (sql, params = []) =>
  new Promise((ok, no) => db.query(sql, params, (e, r) => (e ? no(e) : ok(r))));

(async () => {
  await query(
    `ALTER TABLE leave_earnings ADD COLUMN late_carry TEXT NULL COMMENT 'Late earning: later leave_assignment ids it was carried into (JSON)'`,
  ).catch((e) => {
    if (e.code !== "ER_DUP_FIELDNAME") throw e;
  });

  const earnings = await query(
    `SELECT * FROM leave_earnings
      WHERE earn_status = 'approved' AND COALESCE(is_applied, 0) = 1 AND earned_hours > 0
        AND voided_at IS NULL AND COALESCE(voided, 0) = 0 AND late_carry IS NULL
      ORDER BY id`,
  );

  const candidates = [];
  for (const e of earnings) {
    const periods = sortPeriodsAsc(
      latestPeriodsByKey(
        await query(`SELECT * FROM leave_assignment WHERE employeeNumber = ? AND TRIM(leave_code) = TRIM(?)`, [
          e.employee_number,
          e.leave_code,
        ]),
      ),
    ).filter((p) => !isPeriodVoided(p));
    const own = periods.find(
      (p) => Number(p.period_year) === Number(e.period_year) && parseInt(p.period_semester, 10) === parseInt(e.period_month, 10),
    );
    const next = periods.find((p) => isAfterPeriod(p, e.period_year, e.period_month));
    if (!own || !next || Number(next.commuted) === 1) continue;
    const x = toNum(e.earned_hours);
    const ownRem = toNum(own.remaining_hours);
    const nextOpen = toNum(next.carried_forward_hours);
    // Next period opened from the remaining balance before this earning was added.
    if (Math.abs(nextOpen - (ownRem - x)) < EPS) {
      candidates.push({ e, own, next, x, ownRem, nextOpen });
    }
  }

  if (!candidates.length) {
    console.log("No late earnings to carry.");
    process.exit(0);
  }
  for (const c of candidates) {
    console.log(
      `${APPLY ? "Carrying" : "Would carry"} earning #${c.e.id} ${c.e.employee_number} ${c.e.leave_code} ` +
        `${c.e.period_year}-${String(c.e.period_month).padStart(2, "0")} +${c.x}h ` +
        `(period #${c.own.id} remaining ${c.ownRem}h; next period #${c.next.id} opened at ${c.nextOpen}h)`,
    );
  }
  if (!APPLY) {
    console.log("\nDry run. Re-run with --apply to write.");
    process.exit(0);
  }

  for (const c of candidates) {
    const conn = await getPromiseConnection();
    try {
      await conn.beginTransaction();
      const ids = await applyLateEarningCarry(conn, c.e);
      await conn.commit();
      console.log(`  earning #${c.e.id} → periods ${ids.join(", ")}`);
    } catch (err) {
      await conn.rollback();
      console.error(`  earning #${c.e.id} failed:`, err.message);
    } finally {
      conn.release();
    }
  }
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
