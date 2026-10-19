// Run: node --test backend/tests/leaveBorrow.validation.test.js   (input validation only; no database needed)
process.env.JWT_SECRET = process.env.JWT_SECRET || "0123456789abcdef0123456789abcdef0123456789";
const test = require("node:test");
const assert = require("node:assert/strict");
const svc = require("../services/leaveBorrowService");

const base = { employeeNumber: "20134003", leaveCode: "VL", hours: 4, year: 2026, month: 10, actor: "TEST" };
const rejects = (overrides, code) =>
  assert.rejects(() => svc.createBorrow({ ...base, ...overrides }), (e) => e.code === code && e.status === 400);

test("half-day borrowing is refused", () => rejects({ kind: "HALF_DAY" }, "INVALID_KIND"));
test("only absence and tardiness are accepted kinds", async () => {
  await rejects({ kind: "OVERTIME" }, "INVALID_KIND");
  await rejects({ kind: "" }, "INVALID_KIND");
});
test("unknown credit type, zero/negative hours and bad period are refused", async () => {
  await rejects({ leaveCode: "ML" }, "INVALID_CODE");
  await rejects({ hours: 0 }, "INVALID_HOURS");
  await rejects({ hours: -2 }, "INVALID_HOURS");
  await rejects({ month: 13 }, "INVALID_PERIOD");
  await rejects({ employeeNumber: "" }, "EMPLOYEE_REQUIRED");
});
test("a missing actor is refused", () =>
  assert.rejects(() => svc.createBorrow({ ...base, actor: "" }), (e) => e.code === "NO_ACTOR" && e.status === 403));
test("outstanding = borrowed - repaid - converted", () => {
  assert.equal(svc.outstandingOf({ borrowed_hours: 8, repaid_hours: 5, converted_hours: 1 }), 2);
});
test("eligibility follows the earning categories", () => {
  assert.equal(svc.eligibleForCode("non_academic", "VL"), true);
  assert.equal(svc.eligibleForCode("non_academic", "CTO"), true);
  assert.equal(svc.eligibleForCode("non_academic", "SC"), false);
  assert.equal(svc.eligibleForCode("academic_30", "SC"), true);
  assert.equal(svc.eligibleForCode("academic_30", "VL"), false);
  assert.equal(svc.eligibleForCode("jo_cos", "VL"), false);
  assert.equal(svc.eligibleForCode(null, "VL"), false);
});
