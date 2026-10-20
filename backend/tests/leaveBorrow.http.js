/**
 * HTTP-level tests for borrowed leave credits: permissions, the approval hook and the void guard.
 * Same safety rule as leaveBorrow.scenarios.js: TEST_DB_NAME must end in "_test".
 *
 *   TEST_DB_NAME=earist_hris_borrow_test node backend/tests/leaveBorrow.http.js
 */
const path = require("path");
const http = require("http");
const TEST_DB = process.env.TEST_DB_NAME || "";
if (!/_test$/.test(TEST_DB)) {
  console.error('Set TEST_DB_NAME to a throwaway database whose name ends in "_test".');
  process.exit(2);
}
process.env.DB_NAME = TEST_DB;
process.env.JWT_SECRET = process.env.JWT_SECRET || "0123456789abcdef0123456789abcdef0123456789";

const backend = path.join(__dirname, "..");
const express = require(path.join(backend, "node_modules/express"));
const jwt = require(path.join(backend, "node_modules/jsonwebtoken"));
const db = require(path.join(backend, "db"));
const { JWT_SECRET, SIGN_OPTIONS } = require(path.join(backend, "config/jwt"));
const { createSession } = require(path.join(backend, "utils/sessions"));
const svc = require(path.join(backend, "services/leaveBorrowService"));

const q = (s, p = []) => new Promise((ok, no) => db.query(s, p, (e, r) => (e ? no(e) : ok(r))));
let pass = 0;
let fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log(`  ok   ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name} ${extra}`);
  }
};
const near = (a, b, t = 1e-4) => Math.abs(Number(a) - Number(b)) <= t;

const YEAR = 2026;
const MONTH = 10;
const STAFF = "20134003"; // non-HR, non-academic
const OTHER = "20131038";

const mint = async (employeeNumber, role) => {
  const token = jwt.sign({ employeeNumber, username: employeeNumber, role }, JWT_SECRET, { ...SIGN_OPTIONS, expiresIn: "1h" });
  await createSession(token, employeeNumber, { headers: {}, ip: "127.0.0.1" }, new Date(Date.now() + 3600 * 1000));
  return token;
};

(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/earnings", require(path.join(backend, "routes/earningsRoutes")));
  app.use("/api/leave-borrow", require(path.join(backend, "routes/leaveBorrowRoutes")));
  const server = http.createServer(app).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, url, token, body) => {
    const res = await fetch(base + url, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try {
      json = await res.json();
    } catch (_e) {}
    return { status: res.status, json };
  };

  const [adminRow] = await q("SELECT employeeNumber, role FROM users WHERE LOWER(role) IN ('admin','administrator','superadmin') LIMIT 1");
  console.log(`Database: ${(await q("SELECT DATABASE() d"))[0].d}; HR user role: ${adminRow.role}`);
  const hr = await mint(String(adminRow.employeeNumber), adminRow.role);
  const staff = await mint(STAFF, "staff");

  // clean slate for the two synthetic employees
  await q("SET FOREIGN_KEY_CHECKS=0");
  for (const emp of [STAFF, OTHER]) {
    for (const [t, w] of [
      ["leave_borrow_repayment", "borrow_id IN (SELECT id FROM leave_borrow WHERE employee_number = ?)"],
      ["leave_borrow_conversion", "borrow_id IN (SELECT id FROM leave_borrow WHERE employee_number = ?)"],
      ["leave_borrow", "employee_number = ?"],
      ["leave_credit_usage", "employee_number = ?"],
      ["leave_assignment", "employeeNumber = ?"],
      ["leave_earnings", "employee_number = ?"],
      ["attendance_result", "employee_number = ?"],
      ["leave_salary_shortfall", "employee_number = ?"],
    ]) await q(`DELETE FROM ${t} WHERE ${w}`, [emp]);
  }
  await q("SET FOREIGN_KEY_CHECKS=1");
  for (const c of ["VL", "SL", "SC", "CTO"]) await svc.setConfig(c, { maxHours: 0, isActive: false }, "TEST").catch(() => svc.setConfig(c, 0, false, "TEST"));
  await q("UPDATE leave_borrow_config SET max_hours = 0, is_active = 0");

  console.log("\nA. Permissions");
  check("no token -> 401", (await call("GET", "/api/leave-borrow/config")).status === 401);
  check("staff cannot read the config -> 403", (await call("GET", "/api/leave-borrow/config", staff)).status === 403);
  check("staff cannot change the config -> 403", (await call("PUT", "/api/leave-borrow/config/VL", staff, { max_hours: 99, is_active: true })).status === 403);
  check("staff cannot borrow for themselves -> 403", (await call("POST", "/api/leave-borrow", staff, { employeeNumber: STAFF, leave_code: "VL", hours: 8, period_year: YEAR, period_month: MONTH })).status === 403);
  check("staff cannot convert / void / reconcile -> 403",
    (await call("POST", "/api/leave-borrow/1/convert-lwp", staff, { hours: 1, reason: "x" })).status === 403 &&
    (await call("POST", "/api/leave-borrow/1/void", staff, { reason: "x" })).status === 403 &&
    (await call("POST", "/api/leave-borrow/reconcile", staff, { employeeNumber: STAFF, leave_code: "VL" })).status === 403);
  check("staff can read their own summary -> 200", (await call("GET", `/api/leave-borrow/employee/${STAFF}`, staff)).status === 200);
  check("staff cannot read another employee's summary -> 403", (await call("GET", `/api/leave-borrow/employee/${OTHER}`, staff)).status === 403);
  check("staff cannot list all borrows -> 403", (await call("GET", "/api/leave-borrow", staff)).status === 403);

  console.log("\nB. HR sets the limit and borrows");
  const put = await call("PUT", "/api/leave-borrow/config/VL", hr, { max_hours: 16, is_active: true });
  check("HR saves VL limit 16 h", put.status === 200 && put.json.find((c) => c.leave_code === "VL" && Number(c.max_hours) === 16 && c.is_active));
  check("negative limit rejected -> 400", (await call("PUT", "/api/leave-borrow/config/VL", hr, { max_hours: -1, is_active: true })).status === 400);
  await q("INSERT INTO leave_assignment (leave_code, employeeNumber, total_hours, remaining_hours, used_hours, carried_forward_hours, allocated_hours, period_year, period_semester, commuted, earning_status) VALUES ('VL', ?, '0','0','0','0','0', ?, ?, 0, 0)", [STAFF, YEAR, String(MONTH)]);
  check("hours <= 0 -> 400", (await call("POST", "/api/leave-borrow", hr, { employeeNumber: STAFF, leave_code: "VL", hours: 0, period_year: YEAR, period_month: MONTH })).status === 400);
  check("unknown employee -> 404", (await call("POST", "/api/leave-borrow", hr, { employeeNumber: "99999999", leave_code: "VL", hours: 4, period_year: YEAR, period_month: MONTH })).status === 404);
  check("above the cap -> 409 BORROW_CAP_EXCEEDED", (await call("POST", "/api/leave-borrow", hr, { employeeNumber: STAFF, leave_code: "VL", hours: 20, period_year: YEAR, period_month: MONTH })).json?.code === "BORROW_CAP_EXCEEDED");
  const bor = await call("POST", "/api/leave-borrow", hr, { employeeNumber: STAFF, leave_code: "VL", hours: 8, period_year: YEAR, period_month: MONTH, kind: "ABSENCE", remarks: "http test" });
  check("HR borrows 8 h -> 201", bor.status === 201 && bor.json.status === "OPEN" && near(bor.json.borrowed_hours, 8) && bor.json.created_by === String(adminRow.employeeNumber), JSON.stringify(bor.json));
  check("actor comes from the token, not the body", bor.json?.created_by === String(adminRow.employeeNumber));
  check("second borrow -> 409 BORROW_UNSETTLED", (await call("POST", "/api/leave-borrow", hr, { employeeNumber: STAFF, leave_code: "VL", hours: 1, period_year: YEAR, period_month: MONTH })).json?.code === "BORROW_UNSETTLED");
  const audit = await q("SELECT COUNT(*) c FROM audit_log WHERE action = 'Borrowed leave credits' AND targetEmployeeNumber = ?", [STAFF]);
  check("borrow is in the audit log", audit[0].c >= 1);

  console.log("\nC. Approving a later earning repays the borrow");
  await new Promise((r) => setTimeout(r, 1100));
  const ins = await q("INSERT INTO leave_earnings (employee_number, leave_code, earned_hours, period_year, period_month, entry_type, earn_status, created_by) VALUES (?, 'VL', 10, ?, ?, 'EARNED', 'pending', 'test')", [STAFF, YEAR, MONTH]);
  const earningId = ins.insertId;
  const appr = await call("PATCH", `/api/earnings/leave/${earningId}/approve`, hr, {});
  check("earning approved -> 200", appr.status === 200, JSON.stringify(appr.json));
  check("response reports the repayment", appr.json?.borrow_repayment && near(appr.json.borrow_repayment.repaid_hours, 8) && appr.json.borrow_repayment.settled === true, JSON.stringify(appr.json?.borrow_repayment));
  check("VL balance is 10 - 8 = 2 h", near(await svc.getBalanceHours(STAFF, "VL"), 2), `(got ${await svc.getBalanceHours(STAFF, "VL")})`);
  const list = await call("GET", `/api/leave-borrow?employeeNumber=${STAFF}`, hr);
  check("HR list shows SETTLED with 1 repayment", list.status === 200 && list.json[0]?.status === "SETTLED" && list.json[0].repayments.length === 1);

  console.log("\nD. Voiding the earning that paid the repayment");
  const noReason = await call("DELETE", `/api/earnings/leave/${earningId}`, hr);
  check("void without a reason -> 400", noReason.status === 400);
  const del = await call("DELETE", `/api/earnings/leave/${earningId}?reason=http%20test%20void`, hr);
  check("void succeeds -> 200", del.status === 200, JSON.stringify(del.json));
  const after = await q("SELECT status, repaid_hours FROM leave_borrow WHERE employee_number = ?", [STAFF]);
  check("borrow reopened and repayment reversed", after[0].status === "OPEN" && near(after[0].repaid_hours, 0), JSON.stringify(after[0]));
  check("no active repayment lines left in the ledger", (await q("SELECT COUNT(*) c FROM leave_credit_usage WHERE employee_number = ? AND source_type = 'BORROW_REPAYMENT' AND voided_at IS NULL", [STAFF]))[0].c === 0);
  check("VL balance back to 0", near(await svc.getBalanceHours(STAFF, "VL"), 0), `(got ${await svc.getBalanceHours(STAFF, "VL")})`);

  console.log("\nE. Convert to leave without pay, then void the borrow");
  const conv = await call("POST", `/api/leave-borrow/${bor.json.id}/convert-lwp`, hr, { hours: 3, reason: "Resigned", period_year: YEAR, period_month: MONTH });
  check("convert 3 h -> 201", conv.status === 201 && near(conv.json.borrow.converted_hours, 3), JSON.stringify(conv.json));
  check("convert without a reason -> 400", (await call("POST", `/api/leave-borrow/${bor.json.id}/convert-lwp`, hr, { hours: 1, reason: "", period_year: YEAR, period_month: MONTH })).status === 400);
  const vb = await call("POST", `/api/leave-borrow/${bor.json.id}/void`, hr, { reason: "cleanup after test" });
  check("void with an active conversion -> 409 HAS_CONVERSION", vb.status === 409 && vb.json.code === "HAS_CONVERSION");
  const vc = await call("POST", `/api/leave-borrow/conversions/${conv.json.conversion_id}/void`, hr, { reason: "cleanup after test" });
  check("void the conversion -> 200", vc.status === 200);
  const vb2 = await call("POST", `/api/leave-borrow/${bor.json.id}/void`, hr, { reason: "cleanup after test" });
  check("then void the borrow -> 200 VOIDED", vb2.status === 200 && vb2.json.status === "VOIDED");

  console.log(`\n${pass} passed, ${fail} failed`);
  server.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("HTTP TEST ERROR:", e);
  process.exit(1);
});
