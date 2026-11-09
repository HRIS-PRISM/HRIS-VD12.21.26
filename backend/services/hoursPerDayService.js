/**
 * Single source of truth for converting leave days <-> hours.
 *
 * Length of one workday for an employee on a date, in this order:
 *   1. The officialtime schedule covering that date: (Time OUT - Time IN) minus the break,
 *      rateSource "schedule". Honorarium / service-credit / overtime windows are not part of it.
 *   2. 8 hours, rateSource "default", with a warning saying why no schedule was used.
 *
 * Ledger rows are stored in hours, so changing the day length never rewrites them; it only
 * changes how hours are shown as days. leave_table.leave_hours is an ENTITLEMENT (e.g. ML 840)
 * and must never be used as a per-day rate.
 */

const db = require("../db");

const DEFAULT_HOURS_PER_DAY = 8;
const MAX_HOURS_PER_DAY = 12;
/** No break recorded: spans over this many minutes (8 h) are assumed to include a 1-hour lunch. */
const ASSUMED_LUNCH_THRESHOLD_MIN = 8 * 60;
const ASSUMED_LUNCH_MIN = 60;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const query = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });

const r4 = (x) => Math.round(x * 10000) / 10000;

/** "08:00:00 AM" / "8:00 AM" / "13:30" -> minutes since midnight, or null when unset/invalid. */
const parseClockMinutes = (val) => {
  if (val == null) return null;
  const s = String(val).trim();
  if (!s || s === "—") return null;
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const ap = (m[4] || "").toUpperCase();
  if (mm < 0 || mm > 59) return null;
  if (ap) {
    if (hh < 1 || hh > 12) return null;
    if (hh === 12) hh = 0;
    if (ap === "PM") hh += 12;
  } else if (hh > 23) return null;
  const minutes = hh * 60 + mm;
  return minutes === 0 ? null : minutes; // 00:00 means "not set" in officialtime
};

/**
 * Hours in one officialtime weekday row.
 * @returns {{ hours: number, warning: string|null } | null} null when the row has no usable work span.
 */
const dayHoursFromRow = (row) => {
  const tin = parseClockMinutes(row?.officialTimeIN);
  const tout = parseClockMinutes(row?.officialTimeOUT);
  if (tin == null || tout == null || tout <= tin) return null;
  let span = tout - tin;
  const bin = parseClockMinutes(row?.officialBreaktimeIN);
  const bout = parseClockMinutes(row?.officialBreaktimeOUT);
  let warning = null;
  if (bin != null && bout != null && bout > bin && bin >= tin && bout <= tout) {
    span -= bout - bin;
  } else {
    const bt = parseInt(String(row?.breaktime ?? "").trim(), 10);
    if (Number.isFinite(bt) && bt > 0 && bt < span) span -= bt;
    else if (span > ASSUMED_LUNCH_THRESHOLD_MIN) {
      // A continuous 8:00-5:00 style entry with the break fields left blank: government offices take a
      // 1-hour noon break, so a span over 8 hours is read as span minus that break. Flagged for HR.
      span -= ASSUMED_LUNCH_MIN;
      warning = "Officialtime has no break recorded; a 1-hour lunch break was assumed.";
    } else warning = "Officialtime has no break recorded; the whole Time IN to Time OUT span counts as work.";
  }
  const hours = r4(span / 60);
  return hours > 0 && hours <= MAX_HOURS_PER_DAY ? { hours, warning } : null;
};

const isoDay = (d) => String(d || "").slice(0, 10);

/**
 * Pick the day length from officialtime rows for a date. Only a schedule version whose
 * startDate..endDate covers the date is used (no silent fallback to other versions).
 * Weekday row first; on a day with no row, the most common length of that version.
 */
const pickScheduleHours = (rows, onDate) => {
  const date = isoDay(onDate);
  if (!date) return null;
  const covering = (rows || []).filter((r) => {
    const s = isoDay(r.startDate);
    const e = isoDay(r.endDate);
    // Older (inactive) versions still describe the past; the newest row wins below.
    return s && e && s <= date && date <= e;
  });
  if (!covering.length) return null;
  const parsed = covering
    .map((r) => ({ id: r.id, day: String(r.day || "").trim().toLowerCase(), res: dayHoursFromRow(r) }))
    .filter((x) => x.res)
    .sort((a, b) => (a.id || 0) - (b.id || 0));
  if (!parsed.length) return null;

  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const exact = [...parsed].reverse().find((x) => x.day === weekday);
  if (exact) return { hoursPerDay: exact.res.hours, warning: exact.res.warning, exactDay: true };

  const counts = new Map();
  parsed.forEach((x) => counts.set(x.res.hours, (counts.get(x.res.hours) || 0) + 1));
  const typical = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
  return { hoursPerDay: typical, warning: null, exactDay: false };
};

const todayIso = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/**
 * @param {string} employeeNumber
 * @param {string|Date} [onDate] YYYY-MM-DD; defaults to today
 * @returns {Promise<{ hoursPerDay: number, rateSource: "schedule"|"default", warning: string|null }>}
 */
const resolveHoursPerDay = async (employeeNumber, onDate = null) => {
  const emp = String(employeeNumber || "").trim();
  const date = isoDay(onDate instanceof Date ? onDate.toISOString() : onDate) || todayIso();
  if (!emp) {
    return { hoursPerDay: DEFAULT_HOURS_PER_DAY, rateSource: "default", warning: "No employee given; using 8 hours." };
  }

  try {
    const rows = await query(
      `SELECT id, day, startDate, endDate, status, officialTimeIN, officialBreaktimeIN,
              officialBreaktimeOUT, officialTimeOUT, breaktime
         FROM officialtime
        WHERE TRIM(employeeID) = ?`,
      [emp],
    );
    const sched = pickScheduleHours(rows, date);
    if (sched) return { hoursPerDay: sched.hoursPerDay, rateSource: "schedule", warning: sched.warning };

    return {
      hoursPerDay: DEFAULT_HOURS_PER_DAY,
      rateSource: "default",
      warning: rows.length
        ? "No officialtime schedule covers this date or its times are incomplete; using 8 hours. Fix the employee's official time to correct this."
        : "No officialtime schedule on file; using 8 hours. Set the employee's official time to correct this.",
    };
  } catch (e) {
    console.error("[hoursPerDay] resolve failed, using 8h:", e.message);
    return { hoursPerDay: DEFAULT_HOURS_PER_DAY, rateSource: "default", warning: "Day length lookup failed; using 8 hours." };
  }
};

/**
 * Two kinds of leave balance, set per leave type in Leave Table (leave_table.balance_type):
 *  - "hour": an hour-based balance. A day is the employee's official-time length (VL, SL, FL ...),
 *    so a 6-hour schedule uses 6 hours per day filed.
 *  - "day": a day-based balance. 1 day filed is always 1 day deducted, counted as 8 ledger hours
 *    (Wellness, Birthday ...); CSC MC 41 s.1998 counts leave in working days.
 * CTO and SC are time ledgers, not leave_table rows, so they are always hour-based.
 * DEFAULT_HOUR_CODES is only the fallback before the balance_type column exists or for a code
 * that is not in leave_table.
 */
const DEFAULT_HOUR_CODES = ["VL", "SL", "FL", "CTO", "SC"];
const ALWAYS_HOUR_CODES = ["CTO", "SC"];
const FIXED_DAY_HOURS = DEFAULT_HOURS_PER_DAY;
const BALANCE_TYPES = ["hour", "day"];
const BALANCE_TYPE_CACHE_MS = 30 * 1000;

const normCode = (code) => String(code || "").trim().toUpperCase();
/** Accepts the earlier draft values ("schedule" / "fixed") too. */
const normBalanceType = (v) => {
  const x = String(v || "").trim().toLowerCase();
  if (x === "schedule") return "hour";
  if (x === "fixed") return "day";
  return BALANCE_TYPES.includes(x) ? x : null;
};
const defaultBalanceType = (code) => (DEFAULT_HOUR_CODES.includes(normCode(code)) ? "hour" : "day");

let balanceTypeCache = { at: 0, map: null, hasColumn: false };
const invalidateBalanceTypeCache = () => {
  balanceTypeCache = { at: 0, map: null, hasColumn: false };
};

/** { hasColumn, map: Map<CODE, "hour"|"day"> }, cached briefly; falls back to the default list on any error. */
const loadBalanceTypeMap = async () => {
  if (balanceTypeCache.map && Date.now() - balanceTypeCache.at < BALANCE_TYPE_CACHE_MS) return balanceTypeCache;
  try {
    const cols = await query(
      `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'leave_table' AND COLUMN_NAME = 'balance_type'`,
    );
    let hasColumn = Number(cols?.[0]?.n) > 0;
    if (!hasColumn) {
      // Same as migrations/add_leave_table_balance_type.sql, so nobody has to run it by hand.
      try {
        await query(
          "ALTER TABLE leave_table ADD COLUMN balance_type VARCHAR(8) NOT NULL DEFAULT 'day' COMMENT 'hour = official-time day; day = 8-hour day'",
        );
        await query("UPDATE leave_table SET balance_type = 'hour' WHERE UPPER(TRIM(leave_code)) IN ('VL', 'SL', 'FL')");
        hasColumn = true;
        console.log("[hoursPerDay] added leave_table.balance_type");
      } catch (e) {
        console.error("[hoursPerDay] could not add leave_table.balance_type:", e.message);
      }
    }
    const map = new Map();
    if (hasColumn) {
      const rows = await query("SELECT leave_code, balance_type FROM leave_table");
      rows.forEach((r) => {
        const v = normBalanceType(r.balance_type);
        if (v) map.set(normCode(r.leave_code), v);
      });
    }
    balanceTypeCache = { at: Date.now(), map, hasColumn };
  } catch (e) {
    console.error("[hoursPerDay] balance_type lookup failed, using default list:", e.message);
    balanceTypeCache = { at: Date.now(), map: new Map(), hasColumn: false };
  }
  return balanceTypeCache;
};

/** "hour" | "day" for a code. Pass a map from loadBalanceTypeMap() to stay synchronous. */
const balanceTypeFor = (code, map = null) => {
  const c = normCode(code);
  if (!c || ALWAYS_HOUR_CODES.includes(c)) return "hour";
  return map?.get(c) || defaultBalanceType(c);
};
const usesScheduleHours = (code, map = null) => balanceTypeFor(code, map) === "hour";

/**
 * Day length for deducting/restoring a given leave balance.
 * @returns {Promise<{ hoursPerDay: number, rateSource: string, warning: string|null, fixedDay: boolean, scheduleHoursPerDay: number|null }>}
 *   rateSource "fixed_day" for fixed grants; scheduleHoursPerDay is the official-time length that was NOT applied.
 */
const resolveLeaveDayHours = async (employeeNumber, onDate = null, leaveCode = null) => {
  const [sched, { map }] = await Promise.all([resolveHoursPerDay(employeeNumber, onDate), loadBalanceTypeMap()]);
  if (usesScheduleHours(leaveCode, map)) return { ...sched, fixedDay: false, scheduleHoursPerDay: null };
  return {
    hoursPerDay: FIXED_DAY_HOURS,
    rateSource: "fixed_day",
    warning: null,
    fixedDay: true,
    scheduleHoursPerDay: sched.hoursPerDay,
  };
};

/** Audit/transaction wording for the basis of a deduction. */
const describeDayBasis = (code, dayInfo) => {
  const c = String(code || "").trim().toUpperCase();
  if (dayInfo?.fixedDay) {
    const s = Number(dayInfo.scheduleHoursPerDay);
    return `Day-based balance (${c}): 1 day = ${FIXED_DAY_HOURS} ledger hours${Number.isFinite(s) && s !== FIXED_DAY_HOURS ? `; the ${s}-hour official-time day was not applied` : ""}`;
  }
  return dayInfo?.rateSource === "schedule"
    ? `Hour-based balance (${c}): official time, ${dayInfo.hoursPerDay}-hour day`
    : `Hour-based balance (${c}): default ${dayInfo?.hoursPerDay ?? FIXED_DAY_HOURS}-hour day (no official time on file)`;
};

const hoursToDays = (hours, hoursPerDay) => r4((Number(hours) || 0) / (Number(hoursPerDay) > 0 ? Number(hoursPerDay) : DEFAULT_HOURS_PER_DAY));
const daysToHours = (days, hoursPerDay) => r4((Number(days) || 0) * (Number(hoursPerDay) > 0 ? Number(hoursPerDay) : DEFAULT_HOURS_PER_DAY));

/**
 * Day length for ABSENCE / TARDINESS / salary-deduction math only (filed leave keeps the schedule rules above).
 * Comes from the employment classification, never from official time: "Academic - 30 Hours" = 6, everyone else = 8.
 */
const DEDUCTION_DAY_HOURS_30HR = 6;
const deductionDayHoursForClassification = (parentGroup, typeName) => {
  const group = String(parentGroup || "").trim().toLowerCase();
  if (group === "academic - 30 hours") return DEDUCTION_DAY_HOURS_30HR;
  if (group === "academic - 40 hours" || group === "non-academic") return DEFAULT_HOURS_PER_DAY;
  // Older free-text classifications.
  const text = `${group} ${String(typeName || "").toLowerCase()}`;
  if (/non[-\s]*(academic|teaching)/.test(text)) return DEFAULT_HOURS_PER_DAY;
  return /\b30\b/.test(text) ? DEDUCTION_DAY_HOURS_30HR : DEFAULT_HOURS_PER_DAY;
};

/** Map<employeeNumber, hours>. Employees without a category are absent from the map (treated as 8). Throws on DB error. */
const fetchDeductionDayHoursMap = async (employeeNumbers) => {
  const emps = [...new Set((employeeNumbers || []).map((e) => String(e || "").trim()).filter(Boolean))];
  const map = new Map();
  if (!emps.length) return map;
  const rows = await query(
    `SELECT TRIM(CAST(u.employeeNumber AS CHAR)) AS emp, etc.parentGroup, etc.typeName
       FROM users u
       LEFT JOIN employment_category ec
         ON CAST(ec.employeeNumber AS CHAR) = CAST(u.employeeNumber AS CHAR)
       LEFT JOIN employment_type_config etc
         ON etc.id = COALESCE(ec.employmentCategory, u.employmentCategory)
      WHERE TRIM(CAST(u.employeeNumber AS CHAR)) IN (?)`,
    [emps],
  );
  rows.forEach((r) => map.set(String(r.emp), deductionDayHoursForClassification(r.parentGroup, r.typeName)));
  return map;
};

/** @returns {Promise<{ hoursPerDay: number, failed: boolean }>} failed: lookup error, 8 was used. */
const resolveDeductionDayHours = async (employeeNumber) => {
  try {
    const map = await fetchDeductionDayHoursMap([employeeNumber]);
    return { hoursPerDay: map.get(String(employeeNumber || "").trim()) || DEFAULT_HOURS_PER_DAY, failed: false };
  } catch (e) {
    console.error("[deductionDayHours] lookup failed, using 8h:", e.message);
    return { hoursPerDay: DEFAULT_HOURS_PER_DAY, failed: true };
  }
};

/** Adds deduction_day_hours to each row with an employee_number; on lookup error rows are returned unchanged. */
const withDeductionDayHours = async (rows) => {
  try {
    const map = await fetchDeductionDayHoursMap((rows || []).map((r) => r.employee_number));
    return (rows || []).map((r) => ({
      ...r,
      deduction_day_hours: map.get(String(r.employee_number || "").trim()) || DEFAULT_HOURS_PER_DAY,
    }));
  } catch (e) {
    console.error("[deductionDayHours] row lookup failed:", e.message);
    return rows;
  }
};

module.exports = {
  deductionDayHoursForClassification,
  fetchDeductionDayHoursMap,
  resolveDeductionDayHours,
  withDeductionDayHours,
  DEFAULT_HOURS_PER_DAY,
  MAX_HOURS_PER_DAY,
  resolveHoursPerDay,
  DEFAULT_HOUR_CODES,
  BALANCE_TYPES,
  FIXED_DAY_HOURS,
  normBalanceType,
  defaultBalanceType,
  loadBalanceTypeMap,
  invalidateBalanceTypeCache,
  balanceTypeFor,
  usesScheduleHours,
  resolveLeaveDayHours,
  describeDayBasis,
  hoursToDays,
  daysToHours,
  // pure helpers (unit tested)
  parseClockMinutes,
  dayHoursFromRow,
  pickScheduleHours,
};
