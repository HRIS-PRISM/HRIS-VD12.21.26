// Run: node --test backend/tests   (pure functions only; no database needed)
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseClockMinutes,
  dayHoursFromRow,
  pickScheduleHours,
  hoursToDays,
  daysToHours,
  usesScheduleHours,
  balanceTypeFor,
  normBalanceType,
  describeDayBasis,
  FIXED_DAY_HOURS,
  deductionDayHoursForClassification: ruler,
} = require("../services/hoursPerDayService");

const row = (over = {}) => ({
  id: 1,
  day: "Monday",
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  officialTimeIN: "08:00:00 AM",
  officialBreaktimeIN: "12:00:00 PM",
  officialBreaktimeOUT: "01:00:00 PM",
  officialTimeOUT: "05:00:00 PM",
  breaktime: null,
  ...over,
});

test("parses AM/PM and 24h clocks; 00:00 and blanks mean unset", () => {
  assert.equal(parseClockMinutes("08:00:00 AM"), 480);
  assert.equal(parseClockMinutes("1:30 PM"), 13 * 60 + 30);
  assert.equal(parseClockMinutes("13:30"), 13 * 60 + 30);
  assert.equal(parseClockMinutes("00:00:00"), null);
  assert.equal(parseClockMinutes(""), null);
  assert.equal(parseClockMinutes(null), null);
  assert.equal(parseClockMinutes("garbage"), null);
});

test("Test A: 8:00-5:00 with a 12-1 break is an 8 hour day", () => {
  assert.equal(dayHoursFromRow(row()).hours, 8);
});

test("Test B: 7:00-6:00 compressed day with 1h break is 10 hours", () => {
  const r = row({ officialTimeIN: "07:00:00 AM", officialBreaktimeIN: "12:00:00 PM", officialBreaktimeOUT: "01:00:00 PM", officialTimeOUT: "06:00:00 PM" });
  assert.equal(dayHoursFromRow(r).hours, 10);
});

test("6 hour faculty day", () => {
  const r = row({ officialTimeIN: "08:00:00 AM", officialBreaktimeIN: null, officialBreaktimeOUT: null, officialTimeOUT: "02:00:00 PM", breaktime: "0" });
  const res = dayHoursFromRow(r);
  assert.equal(res.hours, 6);
  assert.ok(res.warning, "no break should warn");
});

test("8:00-5:00 with the break left blank is read as 8 hours (1-hour lunch assumed, with a warning)", () => {
  const r = row({ officialBreaktimeIN: "00:00:00 AM", officialBreaktimeOUT: "00:00:00 PM", breaktime: "" });
  const res = dayHoursFromRow(r);
  assert.equal(res.hours, 8);
  assert.match(res.warning, /lunch/i);
});

test("an 8-hour continuous span with no break stays 8 hours", () => {
  const r = row({ officialTimeOUT: "04:00:00 PM", officialBreaktimeIN: null, officialBreaktimeOUT: null });
  assert.equal(dayHoursFromRow(r).hours, 8);
});

test("break minutes column is used when break in/out are blank", () => {
  const r = row({ officialBreaktimeIN: null, officialBreaktimeOUT: null, breaktime: "60" });
  const res = dayHoursFromRow(r);
  assert.equal(res.hours, 8);
  assert.equal(res.warning, null);
});

test("missing or inverted times give no schedule", () => {
  assert.equal(dayHoursFromRow(row({ officialTimeIN: "00:00:00" })), null);
  assert.equal(dayHoursFromRow(row({ officialTimeOUT: "07:00:00 AM" })), null);
});

test("only the schedule version covering the date is used", () => {
  const rows = [row({ id: 1, startDate: "2026-01-01", endDate: "2026-06-30" })];
  assert.equal(pickScheduleHours(rows, "2026-03-02").hoursPerDay, 8); // Monday, covered
  assert.equal(pickScheduleHours(rows, "2026-09-07"), null); // not covered: no silent fallback
});

test("Test G: schedule change gives each date its own day length", () => {
  const rows = [
    row({ id: 1, startDate: "2026-01-01", endDate: "2026-06-30" }),
    row({ id: 2, startDate: "2026-07-01", endDate: "2026-12-31", officialTimeIN: "07:00:00 AM", officialTimeOUT: "06:00:00 PM" }),
  ];
  assert.equal(pickScheduleHours(rows, "2026-06-29").hoursPerDay, 8);
  assert.equal(pickScheduleHours(rows, "2026-07-06").hoursPerDay, 10);
});

test("a day with no row uses the most common length of the covering version", () => {
  const rows = [
    row({ id: 1, day: "Monday" }),
    row({ id: 2, day: "Tuesday" }),
    row({ id: 3, day: "Wednesday", officialTimeOUT: "03:00:00 PM" }),
  ];
  const sat = pickScheduleHours(rows, "2026-03-07"); // Saturday
  assert.equal(sat.hoursPerDay, 8);
  assert.equal(sat.exactDay, false);
  assert.equal(pickScheduleHours(rows, "2026-03-04").hoursPerDay, 6); // Wednesday
});

test("Test D/E: 1h30m45s converts both ways without rounding up", () => {
  const hours = 1 + 30 / 60 + 45 / 3600; // 1.5125
  assert.equal(hoursToDays(hours, 8), 0.1891); // 4-decimal precision, truncation of nothing
  assert.equal(hoursToDays(hours, 6), 0.2521);
  assert.equal(daysToHours(1, 10), 10);
  assert.equal(hoursToDays(8, 0), 1); // invalid day length falls back to 8
});

test("Fixed-day grants (Wellness etc.) ignore the schedule; VL/SL/FL/CTO/SC follow it", () => {
  for (const c of ["VL", "sl", "FL", "CTO", "SC", "", null]) assert.equal(usesScheduleHours(c), true, String(c));
  for (const c of ["WL", "Wellness", "BL", "SPL", "ML"]) assert.equal(usesScheduleHours(c), false, c);
  assert.equal(FIXED_DAY_HOURS, 8);
  // 1 Wellness day on a 6 h schedule: 8 ledger h, so 40 h -> 32 h = 4 of 5 days
  assert.equal(hoursToDays(40 - FIXED_DAY_HOURS, FIXED_DAY_HOURS), 4);
});

test("describeDayBasis explains which day length was applied (audit wording)", () => {
  assert.equal(
    describeDayBasis("WL", { fixedDay: true, scheduleHoursPerDay: 6, hoursPerDay: 8 }),
    "Day-based balance (WL): 1 day = 8 ledger hours; the 6-hour official-time day was not applied",
  );
  assert.equal(describeDayBasis("VL", { fixedDay: false, rateSource: "schedule", hoursPerDay: 6 }), "Hour-based balance (VL): official time, 6-hour day");
});

test("Leave Table balance type overrides the defaults; CTO/SC are always hour-based", () => {
  const map = new Map([["WL", "hour"], ["VL", "day"], ["CTO", "day"]]);
  assert.equal(balanceTypeFor("WL", map), "hour"); // HR switched Wellness to hour-based
  assert.equal(balanceTypeFor("vl", map), "day"); // HR made VL day-based
  assert.equal(balanceTypeFor("CTO", map), "hour"); // time ledgers are not configurable
  assert.equal(balanceTypeFor("BL", map), "day"); // not in the table: default
  assert.equal(balanceTypeFor("SL", null), "hour"); // no table yet: default list
  assert.equal(normBalanceType(" Day "), "day");
  assert.equal(normBalanceType("schedule"), "hour"); // earlier draft value
  assert.equal(normBalanceType("weekly"), null);
});

test("deduction ruler: Academic 30 hours is 6, every other classification is 8", () => {
  assert.equal(ruler("Academic - 30 Hours", "Part-Time"), 6);
  assert.equal(ruler("Academic - 40 Hours", "General Administration"), 8);
  assert.equal(ruler("Non-Academic", "Casual"), 8);
  assert.equal(ruler("Academic - 40 Hours", "Batch 30"), 8);
  assert.equal(ruler("Non-Academic", "Batch 30"), 8);
  assert.equal(ruler(null, null), 8);
});

test("deduction ruler: older free-text classifications", () => {
  assert.equal(ruler("Faculty", "30 hrs"), 6);
  assert.equal(ruler("Teaching 30", ""), 6);
  assert.equal(ruler("Faculty", "Designated"), 8);
  assert.equal(ruler("Non Teaching", "30 days contract"), 8);
});
