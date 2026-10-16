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

const hoursToDays = (hours, hoursPerDay) => r4((Number(hours) || 0) / (Number(hoursPerDay) > 0 ? Number(hoursPerDay) : DEFAULT_HOURS_PER_DAY));
const daysToHours = (days, hoursPerDay) => r4((Number(days) || 0) * (Number(hoursPerDay) > 0 ? Number(hoursPerDay) : DEFAULT_HOURS_PER_DAY));

module.exports = {
  DEFAULT_HOURS_PER_DAY,
  MAX_HOURS_PER_DAY,
  resolveHoursPerDay,
  hoursToDays,
  daysToHours,
  // pure helpers (unit tested)
  parseClockMinutes,
  dayHoursFromRow,
  pickScheduleHours,
};
