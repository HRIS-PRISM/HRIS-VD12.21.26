/**
 * Compressed-week adjustment (4-day / 10-hour schedules).
 *
 * When a holiday or suspension that an admin flagged for this employee's
 * attendance module (holiday.cws_scope / suspensions.cws_scope) falls on a
 * Mon–Fri weekday the employee is NOT scheduled to work, the employee only
 * renders 8 hours on their scheduled days of that same Mon–Sun week.
 *
 *   Monday holiday · Tue–Fri schedule 7:00 AM–6:00 PM (1h break)
 *     → Tue–Fri official end becomes 5:00 PM (8h rendered).
 *   Monday holiday · Mon–Thu schedule → unchanged (Monday is the paid day).
 *
 * Applied by shortening officialTimeOUT on the attendance rows BEFORE the
 * module late/undertime formulas run — the same approach as the
 * partial-day suspension clamp — so DTR and modules tally. The new end is
 * derived from each employee's own official time IN + break for that day,
 * and never extends the original end.
 *
 * Independent of partial-day holidays/suspensions (those clamp to a fixed
 * clock time on the event day itself).
 */
import axios from 'axios';
import { calendarAppliesToBranch } from '../constants/branches';
import { parseClockToMinuteSec } from './attendanceDurationHhMm';

export const CWS_RENDERED_HOURS = 8;

/** Tick-box options. Labels match the Employment Category names. */
export const CWS_SCOPE_OPTIONS = [
  { key: 'NON_TEACHING', label: 'Non-Academic' },
  { key: 'DESIGNATED_40HRS', label: 'Academic | 40 Hours' },
  { key: 'FACULTY_30HRS', label: 'Academic | 30 Hours' },
];

// Opt-in: most holidays / suspensions keep everyone's usual schedule, so
// nothing is ticked until an admin chooses a category.
export const CWS_DEFAULT_HOLIDAY_SCOPE = [];

const VALID_KEYS = new Set(CWS_SCOPE_OPTIONS.map((o) => o.key));

/** "NON_TEACHING,DESIGNATED_40HRS" | array → array of valid module keys. */
export const parseCwsScope = (value) => {
  const list = Array.isArray(value)
    ? value
    : String(value ?? '').split(',');
  return list
    .map((v) => String(v).trim().toUpperCase())
    .filter((v) => VALID_KEYS.has(v));
};

/** Array → "A,B" for FormData; '' when nothing is ticked. */
export const serializeCwsScope = (list) => parseCwsScope(list).join(',');

/** Short label for tables/chips, e.g. "Non-Academic, Academic | 40 Hours". */
export const cwsScopeLabel = (value) =>
  parseCwsScope(value)
    .map((k) => CWS_SCOPE_OPTIONS.find((o) => o.key === k)?.label || k)
    .join(', ');

// ─── Date helpers (calendar YYYY-MM-DD, no timezone shifts) ─────────────────

const WEEKDAY_NAMES = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
];

const ymdToUtc = (ymd) => {
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d));
};

const utcToYmd = (dt) => dt.toISOString().slice(0, 10);

const weekdayIndex = (ymd) => ymdToUtc(ymd)?.getUTCDay() ?? null;

/** Monday (YYYY-MM-DD) of the Mon–Sun week containing ymd. */
const mondayOf = (ymd) => {
  const dt = ymdToUtc(ymd);
  if (!dt) return null;
  const offset = (dt.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  dt.setUTCDate(dt.getUTCDate() - offset);
  return utcToYmd(dt);
};

const addDays = (ymd, n) => {
  const dt = ymdToUtc(ymd);
  if (!dt) return null;
  dt.setUTCDate(dt.getUTCDate() + n);
  return utcToYmd(dt);
};

const dateOnly = (val) => (val ? String(val).slice(0, 10) : '');

// ─── Form preview ───────────────────────────────────────────────────────────

const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * "2026-10-05".."2026-10-08" → "October 5 – 8 2026"
 * across months → "August 31 – September 3 2026"
 * across years  → "December 28 2026 – January 1 2027"
 */
const formatLongRange = (a, b) => {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  if (a === b) return `${MONTH_LONG[am - 1]} ${ad} ${ay}`;
  if (ay !== by) return `${MONTH_LONG[am - 1]} ${ad} ${ay} – ${MONTH_LONG[bm - 1]} ${bd} ${by}`;
  if (am !== bm) return `${MONTH_LONG[am - 1]} ${ad} – ${MONTH_LONG[bm - 1]} ${bd} ${ay}`;
  return `${MONTH_LONG[am - 1]} ${ad} – ${bd} ${ay}`;
};

/** Consecutive days collapse into ranges; separate runs are joined with ", ". */
const formatDayList = (days) => {
  const runs = [];
  days.forEach((d) => {
    const last = runs[runs.length - 1];
    if (last && addDays(last[1], 1) === d) last[1] = d;
    else runs.push([d, d]);
  });
  return runs.map(([a, b]) => formatLongRange(a, b)).join(', ');
};

/**
 * Plain-language preview of the compressed week for the standard 4-day
 * schedules (Mon – Thu / Tue – Fri), from a holiday/suspension date range.
 * One entry per Mon–Fri date in the range (max 4).
 *
 *   Fri Oct 9 holiday → { title: 'October 5 – 8 2026',
 *                         rows: [Mon – Thu: 8, Tue – Fri: 10] }
 *   Wed holiday       → { title: 'Wednesday, October 7 2026',
 *                         note: 'Everyone is scheduled — no 8-hr days' }
 *
 * @returns {Array<{ key: string, title: string, rows?: Array<{ schedule: string, hours: number }>, note?: string, changes: boolean }>}
 */
export const describeCwsWeeks = (dateStart, dateEnd) => {
  const start = dateOnly(dateStart);
  const end = dateOnly(dateEnd || dateStart);
  if (!ymdToUtc(start) || !ymdToUtc(end) || end < start) return [];
  const out = [];
  for (let d = start; d <= end && out.length < 4; d = addDays(d, 1)) {
    const wd = weekdayIndex(d);
    if (wd === 0 || wd === 6) continue;
    const monday = mondayOf(d);
    if (wd === 1 || wd === 5) {
      // Mon holiday → Tue – Fri employees are off that day; Fri holiday →
      // Mon – Thu employees. Their workdays that week (minus any date that is
      // itself in this range) become 8-hour days; the other schedule works
      // on the holiday's weekday and keeps 10 hours.
      const first = wd === 1 ? 1 : 0;
      const days = [0, 1, 2, 3]
        .map((i) => addDays(monday, first + i))
        .filter((x) => x < start || x > end);
      if (!days.length) continue;
      const eight = wd === 1 ? 'Tue – Fri' : 'Mon – Thu';
      const ten = wd === 1 ? 'Mon – Thu' : 'Tue – Fri';
      out.push({
        key: d,
        title: formatDayList(days),
        rows: [
          { schedule: eight, hours: 8 },
          { schedule: ten, hours: 10 },
        ],
        changes: true,
      });
    } else {
      out.push({
        key: d,
        title: `${WEEKDAY_NAMES[wd]}, ${formatLongRange(d, d)}`,
        note: 'Everyone is scheduled — no 8-hr days',
        changes: false,
      });
    }
  }
  return out;
};

// ─── Clock helpers ──────────────────────────────────────────────────────────

const DAY_SEC = 24 * 3600;

/** Same "no time" sentinels the attendance modules use. */
const isEmptyClock = (t) => {
  const s = String(t ?? '').trim();
  return !s || s === '—' || s === 'N/A' || /^00:00(:00)?(\s*(AM|PM))?$/i.test(s);
};

/** Seconds since midnight → "hh:mm:ss AM/PM" (format stored in officialtime). */
const formatClock12 = (secs) => {
  const safe = ((Math.round(secs) % DAY_SEC) + DAY_SEC) % DAY_SEC;
  const h24 = Math.floor(safe / 3600);
  const mm = Math.floor((safe % 3600) / 60);
  const ss = safe % 60;
  const mer = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')} ${mer}`;
};

/** Move `t` forward in 12h steps until it is after `start` (12h-clock data). */
const afterStart = (start, t) => {
  let out = t;
  while (out <= start) out += 12 * 3600;
  return out;
};

const isScheduledOfficialRow = (row) =>
  Boolean(row) && !isEmptyClock(row.officialTimeIN) && !isEmptyClock(row.officialTimeOUT);

/**
 * Official end for an 8-hour rendered day: time IN + 8h + that day's
 * official break length. Returns null when the row has no usable schedule.
 */
export const computeCwsOfficialEnd = (row) => {
  if (!isScheduledOfficialRow(row)) return null;
  const inSec = parseClockToMinuteSec(row.officialTimeIN);
  const outRaw = parseClockToMinuteSec(row.officialTimeOUT);
  if (inSec == null || outRaw == null) return null;
  const outSec = afterStart(inSec, outRaw);

  let breakSec = 0;
  if (!isEmptyClock(row.officialBreaktimeIN) && !isEmptyClock(row.officialBreaktimeOUT)) {
    const bIn = parseClockToMinuteSec(row.officialBreaktimeIN);
    const bOutRaw = parseClockToMinuteSec(row.officialBreaktimeOUT);
    if (bIn != null && bOutRaw != null) {
      breakSec = Math.max(0, afterStart(bIn, bOutRaw) - bIn);
    }
  }

  const candidate = inSec + CWS_RENDERED_HOURS * 3600 + breakSec;
  // Never extend the employee's own official end.
  if (candidate >= outSec) return null;
  return formatClock12(candidate);
};

// ─── Context fetch ──────────────────────────────────────────────────────────

const entriesOn = (byDate, d) => {
  const e = byDate?.[d];
  if (!e) return [];
  return Array.isArray(e) ? e.filter(Boolean) : [e];
};

/**
 * Collect flagged holiday/suspension days around [startDate, endDate]
 * (widened to whole Mon–Sun weeks so e.g. an Aug 31 holiday still counts
 * for a September DTR), and whether this employee is scheduled on each.
 *
 * @returns {Promise<{ events: Array<{ date: string, weekStart: string, scope: string[], branch: number|null, kind: 'holiday'|'suspension', title: string, employeeScheduled: boolean }> }>}
 */
export async function fetchCompressedWeekContext({
  apiBaseUrl,
  getAuthHeaders,
  employeeNumber,
  startDate,
  endDate,
}) {
  const empty = { events: [] };
  const emp = String(employeeNumber ?? '').trim();
  const from = mondayOf(startDate);
  const to = addDays(mondayOf(endDate), 6);
  if (!emp || !from || !to) return empty;

  let holidayByDate = {};
  let suspensionByDate = {};
  try {
    const [holRes, suspRes] = await Promise.all([
      axios.get(`${apiBaseUrl}/attendance/api/holiday`, {
        params: { startDate: from, endDate: to },
        ...getAuthHeaders(),
      }),
      axios.get(`${apiBaseUrl}/attendance/api/suspensions`, {
        params: { startDate: from, endDate: to },
        ...getAuthHeaders(),
      }),
    ]);
    holidayByDate = holRes.data?.byDate || {};
    suspensionByDate = suspRes.data?.byDate || {};
  } catch (err) {
    console.warn('Compressed-week lookup failed; no adjustment applied:', err?.message || err);
    return empty;
  }

  const raw = [];
  const collect = (byDate, kind) => {
    Object.keys(byDate || {}).forEach((d) => {
      const wd = weekdayIndex(d);
      // Weekend holidays never fall on a compressed-week workday.
      if (wd == null || wd === 0 || wd === 6) return;
      entriesOn(byDate, d).forEach((entry) => {
        const scope = parseCwsScope(entry.cws_scope);
        if (!scope.length) return;
        raw.push({
          date: d,
          weekStart: mondayOf(d),
          scope,
          branch: entry.branch ?? null,
          kind,
          title: entry.title || '',
        });
      });
    });
  };
  collect(holidayByDate, 'holiday');
  collect(suspensionByDate, 'suspension');
  if (!raw.length) return empty;

  // Employee's official time version per event date (cached per date).
  const scheduleCache = new Map();
  const fetchVersionRows = async (date) => {
    if (scheduleCache.has(date)) return scheduleCache.get(date);
    let rows = [];
    try {
      const res = await axios.get(
        `${apiBaseUrl}/officialtimetable/${encodeURIComponent(emp)}`,
        { params: { date, skipAudit: 1 }, ...getAuthHeaders() },
      );
      rows = Array.isArray(res.data) ? res.data : [];
    } catch {
      rows = [];
    }
    scheduleCache.set(date, rows);
    return rows;
  };

  const isScheduledOn = async (eventDate) => {
    const dayName = WEEKDAY_NAMES[weekdayIndex(eventDate)];
    // Prefer the version active on the event date; if none covers it (e.g.
    // a new version starts the next day), fall back to any weekday of the
    // same week that does have a version.
    const candidates = [eventDate];
    const monday = mondayOf(eventDate);
    for (let i = 0; i < 5; i += 1) {
      const d = addDays(monday, i);
      if (d !== eventDate) candidates.push(d);
    }
    for (const d of candidates) {
      // eslint-disable-next-line no-await-in-loop
      const rows = await fetchVersionRows(d);
      if (rows.length) {
        const dayRow = rows.find(
          (r) => String(r.day || '').trim().toLowerCase() === dayName.toLowerCase(),
        );
        return isScheduledOfficialRow(dayRow);
      }
    }
    // No official time at all → treat as scheduled so nothing is reduced.
    return true;
  };

  const events = [];
  for (const ev of raw) {
    // eslint-disable-next-line no-await-in-loop
    const employeeScheduled = await isScheduledOn(ev.date);
    events.push({ ...ev, employeeScheduled });
  }
  return { events };
}

/**
 * The flagged event (if any) that reduces this date to 8 rendered hours.
 */
export const findCwsEventForDate = (ctx, date, moduleType, employeeBranch) => {
  const d = dateOnly(date);
  if (!d || !ctx?.events?.length || !moduleType) return null;
  const week = mondayOf(d);
  return (
    ctx.events.find(
      (ev) =>
        ev.weekStart === week &&
        ev.date !== d &&
        !ev.employeeScheduled &&
        ev.scope.includes(moduleType) &&
        calendarAppliesToBranch(ev, employeeBranch),
    ) || null
  );
};

/**
 * Shorten officialTimeOUT to "time IN + 8h + break" on qualifying days.
 * Returns row copies; untouched rows are returned as-is. Adjusted rows carry
 * `cwsAdjusted: true` and `cwsOriginalOfficialTimeOUT` for display.
 */
export const applyCompressedWeekEndTimes = (rows, ctx, moduleType, employeeBranch) => {
  if (!ctx?.events?.length) return rows || [];
  return (rows || []).map((row) => {
    const ev = findCwsEventForDate(ctx, row?.date, moduleType, employeeBranch);
    if (!ev) return row;
    const newEnd = computeCwsOfficialEnd(row);
    if (!newEnd) return row;
    return {
      ...row,
      officialTimeOUT: newEnd,
      cwsAdjusted: true,
      cwsOriginalOfficialTimeOUT: row.officialTimeOUT,
      cwsEventTitle: ev.title,
    };
  });
};
