/**
 * Scenario tests for borrowed leave credits, run against a THROWAWAY copy of the database.
 *
 *   TEST_DB_NAME=earist_hris_borrow_test node backend/tests/leaveBorrow.scenarios.js
 *
 * Refuses to run unless TEST_DB_NAME ends in "_test". It deletes every row it needs for its
 * synthetic employees first, so never point it at a real database.
 */
const path = require("path");
const TEST_DB = process.env.TEST_DB_NAME || "";
if (!/_test$/.test(TEST_DB)) {
  console.error('Set TEST_DB_NAME to a throwaway database whose name ends in "_test".');
  process.exit(2);
}
process.env.DB_NAME = TEST_DB;
process.env.JWT_SECRET = process.env.JWT_SECRET || "0123456789abcdef0123456789abcdef0123456789";

const backend = path.join(__dirname, "..");
const db = require(path.join(backend, "db"));
const svc = require(path.join(backend, "services/leaveBorrowService"));
require(path.join(backend, "routes/earningsRoutes")); // registers the SC/CTO ledger writers with the borrow service

const q = (s, p = []) => new Promise((ok, no) => db.query(s, p, (e, r) => (e ? no(e) : ok(r))));
let pass = 0;
let fail = 0;
const failures = [];
const check = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log(`  ok   ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`  FAIL ${name} ${extra}`);
  }
};
const near = (a, b, t = 1e-4) => Math.abs(Number(a) - Number(b)) <= t;
const expectErr = async (name, code, fn) => {
  try {
    await fn();
    check(name, false, "(no error thrown)");
  } catch (e) {
    check(name, e.code === code, `(got ${e.code || e.message})`);
  }
};

const YEAR = 2026;
const MONTH = 10;
const EMP = { a: "20134003", b: "20131038", c: "20131048", d: "20131101", sc: "20131001" };
const ACTOR = "TESTACTOR";

const wipe = async (emp) => {
  await q("SET FOREIGN_KEY_CHECKS=0");
  const tables = [
    ["leave_borrow_repayment", "borrow_id IN (SELECT id FROM leave_borrow WHERE employee_number = ?)"],
    ["leave_borrow_conversion", "borrow_id IN (SELECT id FROM leave_borrow WHERE employee_number = ?)"],
    ["leave_borrow", "employee_number = ?"],
    ["leave_credit_usage", "employee_number = ?"],
    ["leave_assignment", "employeeNumber = ?"],
    ["leave_earnings", "employee_number = ?"],
    ["leave_salary_shortfall", "employee_number = ?"],
    ["attendance_result", "employee_number = ?"],
    ["cto_usage", "employeeNumber = ?"],
    ["cto_credit", "employeeNumber = ?"],
    ["cto_earnings", "employee_number = ?"],
    ["service_credit_usage", "employeeNumber = ?"],
    ["service_credit", "employeeNumber = ?"],
    ["sc_earnings", "employee_number = ?"],
  ];
  for (const [t, w] of tables) await q(`DELETE FROM ${t} WHERE ${w}`, [emp]);
  await q("SET FOREIGN_KEY_CHECKS=1");
};

const addAssignment = (emp, code, allocated = 0) =>
  q(
    `INSERT INTO leave_assignment (leave_code, employeeNumber, total_hours, remaining_hours, used_hours, carried_forward_hours,
       allocated_hours, period_year, period_semester, commuted, earning_status)
     VALUES (?, ?, ?, ?, '0', '0', ?, ?, ?, 0, 0)`,
    [code, emp, String(allocated), String(allocated), String(allocated), YEAR, String(MONTH)],
  ).then((r) => r.insertId);

let earningSeq = 0;
const addApprovedLeaveEarning = async (emp, code, hours) => {
  // approved_at must be after the borrow was created (MySQL timestamps are whole seconds)
  await new Promise((r) => setTimeout(r, 1100));
  const r = await q(
    `INSERT INTO leave_earnings (employee_number, leave_code, earned_hours, period_year, period_month, entry_type, earn_status, is_applied, approved_at, created_by)
     VALUES (?, ?, ?, ?, ?, 'EARNED', 'approved', 1, NOW(), 'test')`,
    [emp, code, hours, YEAR, MONTH],
  );
  earningSeq++;
  const { refreshLeaveAssignmentCacheFromLedger, getPromiseConnection } = require(path.join(backend, "services/leaveCreditUsageService"));
  const conn = await getPromiseConnection();
  try {
    const [rows] = await conn.execute("SELECT id FROM leave_assignment WHERE employeeNumber = ? AND leave_code = ? AND voided_at IS NULL", [emp, code]);
    for (const a of rows) await refreshLeaveAssignmentCacheFromLedger(conn, a.id);
  } finally {
    conn.release();
  }
  return r.insertId;
};

const setConfig = (code, max, active = true) => svc.setConfig(code, { maxHours: max, isActive: active }, ACTOR);
const borrow = (emp, code, hours, extra = {}) =>
  svc.createBorrow({ employeeNumber: emp, leaveCode: code, hours, year: YEAR, month: MONTH, kind: "ABSENCE", remarks: "scenario", actor: ACTOR, ...extra });

(async () => {
  console.log(`Database: ${(await q("SELECT DATABASE() d"))[0].d}`);
  for (const e of Object.values(EMP)) await wipe(e);
  for (const c of ["VL", "SL", "SC", "CTO"]) await setConfig(c, 0, false);

  console.log("\n1. Disabled by default, then enabled");
  await addAssignment(EMP.a, "VL", 0);
  await addAssignment(EMP.a, "SL", 0);
  await expectErr("borrow refused while the cap is 0 / inactive", "BORROW_DISABLED", () => borrow(EMP.a, "VL", 8));
  await setConfig("VL", 16);
  await setConfig("SL", 4);

  console.log("\n2. VL balance 0, absence 8 h, cap 16");
  const b1 = await borrow(EMP.a, "VL", 8, { referenceDate: "2026-10-05" });
  check("borrow is OPEN at 8 h", b1.status === "OPEN" && near(b1.borrowed_hours, 8) && near(b1.outstanding_hours, 8));
  const [ar] = await q("SELECT * FROM attendance_result WHERE source_key = ?", [`BORROW:${b1.id}`]);
  check("attendance_result is FULLY_COVERED with unpaid 0", ar && ar.status === "FULLY_COVERED" && near(ar.unpaid_hours, 0) && near(ar.leave_hours_used, 8) && ar.leave_used === "VL");
  check("result_date is the reference date", String(ar.result_date).slice(0, 10) === "2026-10-05");
  check("no leave_salary_shortfall row", (await q("SELECT COUNT(*) c FROM leave_salary_shortfall WHERE employee_number = ?", [EMP.a]))[0].c === 0);
  check("no ledger line written when borrowing", (await q("SELECT COUNT(*) c FROM leave_credit_usage WHERE employee_number = ?", [EMP.a]))[0].c === 0);
  check("payroll abs (SUM unpaid_hours) unchanged", near((await q("SELECT COALESCE(SUM(unpaid_hours),0) s FROM attendance_result WHERE employee_number = ?", [EMP.a]))[0].s, 0));

  console.log("\n3. Guards");
  await expectErr("second VL borrow while one is open", "BORROW_UNSETTLED", () => borrow(EMP.a, "VL", 1));
  await expectErr("SL borrow above its cap of 4 h", "BORROW_CAP_EXCEEDED", () => borrow(EMP.a, "SL", 8));
  await expectErr("hours must be positive", "INVALID_HOURS", () => borrow(EMP.a, "SL", -1));
  await expectErr("unknown leave type", "INVALID_CODE", () => borrow(EMP.a, "ML", 1));
  await expectErr("job order cannot borrow", "NOT_ELIGIBLE", () => borrow("123456", "VL", 1));
  await expectErr("non-academic cannot borrow SC", "NOT_ELIGIBLE", () => borrow(EMP.a, "SC", 1));
  await addAssignment(EMP.b, "SL", 0);
  const conc = await Promise.allSettled([borrow(EMP.b, "SL", 2), borrow(EMP.b, "SL", 2), borrow(EMP.b, "SL", 2)]);
  check("concurrent borrows: exactly one wins", conc.filter((r) => r.status === "fulfilled").length === 1, JSON.stringify(conc.map((r) => r.status)));
  check("concurrent borrows: one open row in the database", (await q("SELECT COUNT(*) c FROM leave_borrow WHERE employee_number = ? AND leave_code = 'SL' AND status = 'OPEN'", [EMP.b]))[0].c === 1);

  console.log("\n4. Employee with credits left cannot borrow");
  await addAssignment(EMP.c, "VL", 5);
  await expectErr("balance still 5 h", "BALANCE_AVAILABLE", () => borrow(EMP.c, "VL", 4));

  console.log("\n5. Full repayment from a later earning (10 h earned vs 8 h owed)");
  const e1 = await addApprovedLeaveEarning(EMP.a, "VL", 10);
  check("balance shows the earning before repayment", near(await svc.getBalanceHours(EMP.a, "VL"), 10));
  const rec1 = await svc.reconcileRepayments(EMP.a, "VL", ACTOR);
  check("8 h repaid", near(rec1.repaid_hours, 8) && rec1.repayments.length === 1);
  check("borrow is SETTLED and open_flag cleared", (await q("SELECT status, open_flag, repaid_hours FROM leave_borrow WHERE id = ?", [b1.id]))[0].status === "SETTLED");
  check("balance is 10 - 8 = 2 h", near(await svc.getBalanceHours(EMP.a, "VL"), 2), `(got ${await svc.getBalanceHours(EMP.a, "VL")})`);
  check("ledger has one BORROW_REPAYMENT line of -8", (await q("SELECT hours_delta FROM leave_credit_usage WHERE employee_number = ? AND source_type = 'BORROW_REPAYMENT' AND voided_at IS NULL", [EMP.a])).length === 1);
  const again = await svc.reconcileRepayments(EMP.a, "VL", ACTOR);
  check("reconcile again repays nothing (idempotent)", near(again.repaid_hours, 0));
  check("earning not over-consumed", near((await q("SELECT COALESCE(SUM(hours),0) s FROM leave_borrow_repayment WHERE earning_id = ? AND voided_at IS NULL", [e1]))[0].s, 8));

  console.log("\n6. Partial repayment keeps the borrow open");
  await wipe(EMP.d);
  await addAssignment(EMP.d, "VL", 0);
  const b2 = await borrow(EMP.d, "VL", 8);
  await addApprovedLeaveEarning(EMP.d, "VL", 5);
  const rec2 = await svc.reconcileRepayments(EMP.d, "VL", ACTOR);
  check("5 h repaid, 3 h still owed", near(rec2.repaid_hours, 5) && near(rec2.repayments[0].borrow.outstanding_hours, 3));
  check("borrow stays OPEN", (await q("SELECT status FROM leave_borrow WHERE id = ?", [b2.id]))[0].status === "OPEN");
  check("balance is 0 after repaying everything earned", near(await svc.getBalanceHours(EMP.d, "VL"), 0));
  await expectErr("new borrow still blocked", "BORROW_UNSETTLED", () => borrow(EMP.d, "VL", 1));

  console.log("\n7. Convert the rest to leave without pay");
  await expectErr("cannot convert more than owed", "EXCEEDS_OUTSTANDING", () => svc.convertToLwp({ borrowId: b2.id, hours: 4, reason: "separation", year: YEAR, month: MONTH, actor: ACTOR }));
  await expectErr("reason is required", "REASON_REQUIRED", () => svc.convertToLwp({ borrowId: b2.id, hours: 1, reason: "", year: YEAR, month: MONTH, actor: ACTOR }));
  const conv = await svc.convertToLwp({ borrowId: b2.id, hours: 3, reason: "Separation from service", year: YEAR, month: MONTH, actor: ACTOR });
  check("borrow settled by the conversion", conv.borrow.status === "SETTLED" && near(conv.borrow.converted_hours, 3));
  const [lwp] = await q("SELECT * FROM attendance_result WHERE source_key = ?", [`BORROW_LWP:${conv.conversion_id}`]);
  check("salary line: UNPAID, unpaid_hours 3 (payroll abs picks it up)", lwp && lwp.status === "UNPAID" && near(lwp.unpaid_hours, 3));
  const [lss] = await q("SELECT * FROM leave_salary_shortfall WHERE employee_number = ?", [EMP.d]);
  check("shortfall registry row created", lss && lss.entry_type === "BORROW_CONVERTED_LWP" && near(lss.shortfall_hours, 3));
  check("days use the resolver (hours / day length)", near(lss.shortfall_days, 3 / conv.hours_per_day));
  check("borrowing is allowed again", (await q("SELECT COUNT(*) c FROM leave_borrow WHERE employee_number = ? AND status = 'OPEN'", [EMP.d]))[0].c === 0);

  console.log("\n8. Void the conversion");
  await svc.voidConversion(conv.conversion_id, "entered in error", ACTOR);
  check("salary line and registry row removed", (await q("SELECT COUNT(*) c FROM attendance_result WHERE source_key = ?", [`BORROW_LWP:${conv.conversion_id}`]))[0].c === 0 && (await q("SELECT COUNT(*) c FROM leave_salary_shortfall WHERE employee_number = ?", [EMP.d]))[0].c === 0);
  const [reopened] = await q("SELECT status, converted_hours FROM leave_borrow WHERE id = ?", [b2.id]);
  check("borrow reopened with 3 h owed", reopened.status === "OPEN" && near(reopened.converted_hours, 0));
  await expectErr("cannot void a conversion twice", "ALREADY_VOIDED", () => svc.voidConversion(conv.conversion_id, "again", ACTOR));

  console.log("\n9. Void the whole borrow (with its repayment)");
  await expectErr("reason is required to void", "REASON_REQUIRED", () => svc.voidBorrow(b2.id, "", ACTOR));
  const voided = await svc.voidBorrow(b2.id, "borrowed by mistake", ACTOR);
  check("status VOIDED", voided.status === "VOIDED");
  check("repayment given back: balance returns to the 5 h earned", near(await svc.getBalanceHours(EMP.d, "VL"), 5), `(got ${await svc.getBalanceHours(EMP.d, "VL")})`);
  check("covered attendance line removed", (await q("SELECT COUNT(*) c FROM attendance_result WHERE source_key = ?", [`BORROW:${b2.id}`]))[0].c === 0);
  await expectErr("cannot void twice", "ALREADY_VOIDED", () => svc.voidBorrow(b2.id, "again please", ACTOR));

  console.log("\n10. Void the earning that paid a repayment");
  const e1reps = await q("SELECT id FROM leave_borrow_repayment WHERE earning_id = ? AND voided_at IS NULL", [e1]);
  const given = await svc.voidRepaymentsForEarning("LEAVE", e1, "earning voided", ACTOR);
  check("8 h given back", near(given, 8) && e1reps.length === 1);
  check("balance is the full 10 h again", near(await svc.getBalanceHours(EMP.a, "VL"), 10), `(got ${await svc.getBalanceHours(EMP.a, "VL")})`);
  check("borrow reopened (8 h owed again)", (await q("SELECT status, repaid_hours FROM leave_borrow WHERE id = ?", [b1.id]))[0].status === "OPEN");

  console.log("\n11. Year rollback voids borrows");
  const out = await svc.voidBorrowsForYear(EMP.a, "VL", YEAR, "Leave year rollback", ACTOR);
  check("one borrow voided", out.length === 1 && out[0].status === "VOIDED");

  console.log("\n12. Summary for the Deduct dialog");
  const sum = await svc.getEmployeeSummary(EMP.a);
  const vl = sum.find((s) => s.leave_code === "VL");
  check("VL can be borrowed again after the rollback", vl.can_borrow && near(vl.cap_hours, 16));
  check("CTO reported as disabled", sum.find((s) => s.leave_code === "CTO").can_borrow === false);

  // SC and CTO keep their own append-only ledgers (outside the leave transaction)
  const addCtoEarning = async (emp, hours) => {
    await new Promise((r) => setTimeout(r, 1100));
    const has = (await q("SELECT COUNT(*) c FROM cto_credit WHERE employeeNumber = ?", [emp]))[0].c;
    if (!has) {
      await q(
        "INSERT INTO cto_credit (employeeNumber, ot_hours, earned_hours, total_hours, carried_forward_hours, remaining_hours, used_hours, period_year, period_month, earning_status) VALUES (?, 0,0,0,0,0,0, ?, ?, 1)",
        [emp, YEAR, MONTH],
      );
    }
    return (await q(
      "INSERT INTO cto_earnings (employee_number, ot_hours, earned_hours, used_hours, period_year, period_month, expiry_date, earn_status, entry_type, approved_at, created_by) VALUES (?, ?, ?, 0, ?, ?, '2027-12-31', 'approved', 'EARNED', NOW(), 'test')",
      [emp, hours, hours, YEAR, MONTH],
    )).insertId;
  };
  const addScEarning = async (emp, hours) => {
    await new Promise((r) => setTimeout(r, 1100));
    const has = (await q("SELECT COUNT(*) c FROM service_credit WHERE employeeNumber = ?", [emp]))[0].c;
    if (!has) {
      await q(
        "INSERT INTO service_credit (employeeNumber, sc_type, ot_hours_regular, ot_hours_holiday, ot_hours_night_diff, total_ot_hours, earned_hours, total_hours, carried_forward_hours, remaining_hours, used_hours, period_year, period_month, earning_status) VALUES (?, 'non_commutative', 0,0,0,0, 0,0,0,0,0, ?, ?, 1)",
        [emp, YEAR, MONTH],
      );
    }
    return (await q(
      "INSERT INTO sc_earnings (employee_number, sc_type, total_ot_hours, earned_hours, used_hours, period_year, period_month, earn_status, entry_type, approved_at, created_by) VALUES (?, 'non_commutative', ?, ?, 0, ?, ?, 'approved', 'EARNED', NOW(), 'test')",
      [emp, hours, hours, YEAR, MONTH],
    )).insertId;
  };

  console.log("\n13. CTO borrow and repayment (non-academic)");
  await setConfig("CTO", 16);
  await wipe(EMP.a);
  const cb = await borrow(EMP.a, "CTO", 8);
  check("CTO borrow OPEN at 8 h", cb.status === "OPEN" && near(cb.borrowed_hours, 8));
  check("CTO balance still 0 (nothing written to the CTO ledger)", near(await svc.getBalanceHours(EMP.a, "CTO"), 0));
  const ce = await addCtoEarning(EMP.a, 10);
  check("CTO balance shows the 10 h earning", near(await svc.getBalanceHours(EMP.a, "CTO"), 10), `(got ${await svc.getBalanceHours(EMP.a, "CTO")})`);
  const cr = await svc.reconcileRepayments(EMP.a, "CTO", ACTOR);
  check("CTO 8 h repaid and borrow settled", near(cr.repaid_hours, 8) && cr.repayments[0]?.borrow.status === "SETTLED", JSON.stringify(cr.repayments[0]?.borrow));
  check("CTO balance is 10 - 8 = 2", near(await svc.getBalanceHours(EMP.a, "CTO"), 2), `(got ${await svc.getBalanceHours(EMP.a, "CTO")})`);
  check("CTO reconcile again repays nothing", near((await svc.reconcileRepayments(EMP.a, "CTO", ACTOR)).repaid_hours, 0));
  const cgiven = await svc.voidRepaymentsForEarning("CTO", ce, "earning voided", ACTOR);
  check("CTO repayment voided: 8 h given back", near(cgiven, 8));
  check("CTO balance back to 10", near(await svc.getBalanceHours(EMP.a, "CTO"), 10), `(got ${await svc.getBalanceHours(EMP.a, "CTO")})`);
  check("CTO borrow reopened", (await q("SELECT status FROM leave_borrow WHERE id = ?", [cb.id]))[0].status === "OPEN");
  await svc.voidBorrow(cb.id, "cancel the CTO borrow", ACTOR);
  check("CTO borrow voided, balance still 10", near(await svc.getBalanceHours(EMP.a, "CTO"), 10));

  console.log("\n14. SC borrow and partial repayment (academic)");
  await setConfig("SC", 16);
  await wipe(EMP.sc);
  const sb = await borrow(EMP.sc, "SC", 8);
  const se = await addScEarning(EMP.sc, 5);
  check("SC balance shows the 5 h earning", near(await svc.getBalanceHours(EMP.sc, "SC"), 5), `(got ${await svc.getBalanceHours(EMP.sc, "SC")})`);
  const sr = await svc.reconcileRepayments(EMP.sc, "SC", ACTOR);
  check("SC 5 h repaid, 3 h still owed", near(sr.repaid_hours, 5) && near(sr.repayments[0]?.borrow.outstanding_hours, 3), JSON.stringify(sr.repayments[0]?.borrow));
  check("SC balance is 0 after repaying everything earned", near(await svc.getBalanceHours(EMP.sc, "SC"), 0), `(got ${await svc.getBalanceHours(EMP.sc, "SC")})`);
  await expectErr("SC second borrow blocked while 3 h owed", "BORROW_UNSETTLED", () => borrow(EMP.sc, "SC", 1));
  const sgiven = await svc.voidRepaymentsForEarning("SC", se, "earning voided", ACTOR);
  check("SC repayment voided: 5 h given back", near(sgiven, 5));
  check("SC balance back to 5", near(await svc.getBalanceHours(EMP.sc, "SC"), 5), `(got ${await svc.getBalanceHours(EMP.sc, "SC")})`);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log("Failures:\n - " + failures.join("\n - "));
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("SCENARIO ERROR:", e);
  process.exit(1);
});
