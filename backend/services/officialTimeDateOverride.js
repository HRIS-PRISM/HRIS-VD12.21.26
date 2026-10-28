/**
 * One-day Official Time overrides.
 *
 * An employee's weekly Official Time (officialtime table) stays untouched.
 * A row in official_time_date_override replaces the schedule for that single
 * calendar date only (e.g. a webinar that ends at 4:00 PM instead of 6:00 PM),
 * so late / undertime is computed against the overridden times.
 *
 * Applied to the attendance row endpoints right before they respond, so the
 * attendance modules, the DTR and Attendance Modification all see the same
 * schedule. Any failure falls back to the unmodified rows.
 */
const db = require('../db');

const CLOCK_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i;

/** "7:00 am" → "07:00:00 AM" (the format stored in officialtime); null when invalid. */
function normalizeClock(value) {
  const m = String(value ?? '').trim().match(CLOCK_RE);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = Number(m[3] ?? 0);
  if (hh < 1 || hh > 12 || mm > 59 || ss > 59) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)} ${m[4].toUpperCase()}`;
}

function toYmd(value) {
  if (value == null || value === '') return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
  }
  const m = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

function formatOverrideRow(row) {
  return {
    id: row.id,
    employeeID: String(row.employeeID),
    date: toYmd(row.override_date),
    officialTimeIN: row.officialTimeIN,
    officialTimeOUT: row.officialTimeOUT,
    officialBreaktimeIN: row.officialBreaktimeIN,
    officialBreaktimeOUT: row.officialBreaktimeOUT,
    reason: row.reason || '',
    created_by: row.created_by || null,
    created_at: row.created_at || null,
  };
}

/** Overrides for one employee in [startDate, endDate] → Map<'YYYY-MM-DD', override>. */
function loadOverrideMap(employeeID, startDate, endDate) {
  return new Promise((resolve) => {
    const emp = String(employeeID ?? '').trim();
    const from = toYmd(startDate);
    const to = toYmd(endDate);
    if (!emp || !from || !to) return resolve(new Map());
    db.query(
      `SELECT * FROM official_time_date_override
       WHERE employeeID = ? AND override_date BETWEEN ? AND ?
       ORDER BY override_date`,
      [emp, from, to],
      (err, results) => {
        if (err) {
          // Missing table / DB hiccup must never break attendance loading.
          console.error('official_time_date_override load failed:', err.message || err);
          return resolve(new Map());
        }
        resolve(new Map((results || []).map((r) => [toYmd(r.override_date), formatOverrideRow(r)])));
      },
    );
  });
}

/**
 * Replace the official times on rows whose date has an override. Break times
 * are only replaced when the override sets them. Returns new row objects for
 * overridden days (flagged `officialTimeOverride`); other rows pass through.
 */
function applyOverridesToRows(rows, overrideMap, dateOf = (r) => r?.date) {
  if (!overrideMap || overrideMap.size === 0) return rows;
  return (rows || []).map((row) => {
    const ov = overrideMap.get(toYmd(dateOf(row)));
    if (!ov) return row;
    const hasBreak = ov.officialBreaktimeIN && ov.officialBreaktimeOUT;
    return {
      ...row,
      officialTimeIN: ov.officialTimeIN,
      officialTimeOUT: ov.officialTimeOUT,
      ...(hasBreak
        ? {
            officialBreaktimeIN: ov.officialBreaktimeIN,
            officialBreaktimeOUT: ov.officialBreaktimeOUT,
          }
        : {}),
      officialTimeOverride: {
        id: ov.id,
        reason: ov.reason,
        originalOfficialTimeIN: row.officialTimeIN ?? null,
        originalOfficialTimeOUT: row.officialTimeOUT ?? null,
        originalOfficialBreaktimeIN: row.officialBreaktimeIN ?? null,
        originalOfficialBreaktimeOUT: row.officialBreaktimeOUT ?? null,
      },
    };
  });
}

/** Load + apply in one step; resolves to the original rows on any problem. */
async function withOfficialTimeOverrides(rows, employeeID, startDate, endDate, dateOf) {
  try {
    const map = await loadOverrideMap(employeeID, startDate, endDate);
    return applyOverridesToRows(rows, map, dateOf);
  } catch (err) {
    console.error('applyOverrides failed:', err?.message || err);
    return rows;
  }
}

module.exports = {
  normalizeClock,
  toYmd,
  formatOverrideRow,
  loadOverrideMap,
  applyOverridesToRows,
  withOfficialTimeOverrides,
};
