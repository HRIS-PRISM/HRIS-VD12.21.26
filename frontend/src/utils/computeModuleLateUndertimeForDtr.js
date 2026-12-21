/**
 * Compute daily late/undertime using the same formulas as the three attendance
 * modules, then persist to overall_attendance_record (daily-late-undertime only).
 * Used by DailyTimeRecordOverall so DTR Late/Undertime columns update without
 * a full "Save to summary".
 */
import axios from 'axios';
import API_BASE_URL from '../apiConfig';
import {
  MODULE_TYPES,
  buildReviewByDate,
  parseHalfDayReviewJson,
  migrateLegacyHalfDayReview,
  getApprovedHalfDayDatesSet,
  buildHalfDayReviewArray,
} from './halfDayReview';
import {
  buildDailyLateUndertimeRows,
  persistDailyLateUndertimeFromModule,
  fetchDailyLateUndertime,
  rowsToByDateMap,
  isDailyLateByDateStale,
  storedLateMatchesCurrentPunches,
} from './dtrLateUndertimeFromOverall';
import {
  computeArrivalLateMinuteSec,
  computeEarlyLeaveUndertimeMinuteSec,
  computeMissingBreakDeductionMinuteSec,
} from './attendanceDurationHhMm';
import {
  fetchAttendanceCalendarMaps,
  fetchEmployeeBranch,
  pickWholeDayHoliday,
  clampRowsForPartialHoliday,
  pickApplicableSuspension,
} from '../components/ATTENDANCE/attendanceLeaveIntegration';
import { resolveAttendanceModuleFromEmployment } from './earningsEmpCatRules';
import { formatOfficialAttendanceSeconds } from './officialAttendanceFromDailyRows';
import {
  fetchCompressedWeekContext,
  applyCompressedWeekEndTimes,
} from './compressedWeekAdjustment';

const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  };
};

const ZERO = '00:00:00';

const dateOnly = (val) => (val ? String(val).split('T')[0] : '');

/**
 * Suspension/holiday overrides for DTR late/undertime — additive only.
 * Does NOT touch attendancerecord, overall_attendance_record raw storage,
 * or the per-module tardiness formulas themselves.
*/
const fetchHolidaySuspensionMapsForRange = async (startDate, endDate) => {
  const [holRes, suspRes] = await Promise.all([
    axios.get(`${API_BASE_URL}/attendance/api/holiday`, {
      params: { startDate, endDate },
      ...getAuthHeaders(),
    }),
    axios.get(`${API_BASE_URL}/attendance/api/suspensions`, {
      params: { startDate, endDate },
      ...getAuthHeaders(),
    }),
  ]);
  return {
    holidayByDate: holRes.data?.byDate || {},
    suspensionByDate: suspRes.data?.byDate || {},
  };
};

/** module type already encodes the employee's classification 1:1 */
const scopeForModuleType = (mod) =>
  mod === MODULE_TYPES.NON_TEACHING ? 'non_teaching' : 'academic';

const suspensionAppliesToScope = (susp, employeeScope) => {
  if (!susp) return false;
  const scope = susp.personnel_scope || 'all';
  return scope === 'all' || scope === employeeScope;
};

/**
 * Partial-day suspension: shorten the official end time BEFORE the module
 * formula runs, so existing late/undertime math handles it unchanged.
 * Example: official 8:00–5:00, suspension effective 3:00 PM →
 * officialTimeOUT becomes 15:00:00 for that day only.
*/
const clampPartialSuspensionEndTimes = (
  rows,
  suspensionByDate,
  employeeScope,
  employeeBranch,
) =>
  (rows || []).map((row) => {
    const d = dateOnly(row.date);
    const susp = pickApplicableSuspension(
      suspensionByDate,
      d,
      (s) => suspensionAppliesToScope(s, employeeScope),
      employeeBranch,
    );
    if (!susp) return row;
    if ((susp.suspension_type || 'whole_day') !== 'partial_day') return row;
    if (!susp.effective_time) return row;
    return { ...row, officialTimeOUT: susp.effective_time };
  });

/**
 * Whole-day holiday (Active only, already filtered server-side) and whole-day
 * suspension: zero late/undertime for the day regardless of punches.
 * Never touches raw attendancerecord / overall_attendance_record.
*/
const applyHolidayAndWholeDaySuspensionOverrides = (
  rows,
  holidayByDate,
  suspensionByDate,
  employeeScope,
  employeeBranch,
) =>
  (rows || []).map((row) => {
    const d = dateOnly(row.date);
    if (!d) return row;
    if (pickWholeDayHoliday(holidayByDate, d, employeeBranch)) {
      return { ...row, lateTotal: ZERO, undertimeTotal: ZERO };
    }
    const susp = pickApplicableSuspension(
      suspensionByDate,
      d,
      (s) => suspensionAppliesToScope(s, employeeScope),
      employeeBranch,
    );
    if (
      susp &&
      (susp.suspension_type || 'whole_day') === 'whole_day'
    ) {
      return { ...row, lateTotal: ZERO, undertimeTotal: ZERO };
    }
    return row;
  });

const dedupeOnePerDate = (rows) => {
  const seen = new Set();
  return (rows || []).filter((row) => {
    const d = dateOnly(row.date);
    if (!d) return true;
    if (seen.has(d)) return false;
    seen.add(d);
    return true;
  });
};

const filterRowsInOwnRange = (rows) =>
  (rows || []).filter((row) => {
    const d = dateOnly(row.date);
    const start = dateOnly(row.startDate);
    const end = dateOnly(row.endDate);
    if (!d) return true;
    if (!start || !end) return true;
    return d >= start && d <= end;
  });

// ─── Non-Teaching (AM + PM segment tardiness → lateTotal) ────────────────────

const calcNonTeachingSegment = (startStr, endStr, officialStartStr, officialEndStr) => {
  const parseTimeToSeconds = (timeStr) => {
    if (!timeStr || timeStr === '—') return null;
    const trimmed = String(timeStr).trim();
    const m = trimmed.match(/^(\d{1,2}):(\d{2}):(\d{2})(?:\s*(AM|PM))?$/i);
    if (!m) return null;
    let hh = Number(m[1]);
    const mm = Number(m[2]);
    const ss = Number(m[3]);
    const mer = (m[4] || '').toUpperCase();
    if ([hh, mm, ss].some(Number.isNaN)) return null;
    if (mer) {
      if (hh === 12) hh = 0;
      if (mer === 'PM') hh += 12;
    }
    return hh * 3600 + mm * 60;
  };
  const formatSeconds = (secs) => {
    const safe = Math.max(0, Number(secs) || 0);
    const h = Math.floor(safe / 3600);
    const m2 = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return [h, m2, s].map((x) => String(x).padStart(2, '0')).join(':');
  };
  const normalizeEnd = (startSec, endSec) => {
    if (startSec == null || endSec == null) return endSec;
    let fixedEnd = endSec;
    while (fixedEnd <= startSec) fixedEnd += 12 * 3600;
    return fixedEnd;
  };
  const startSec = parseTimeToSeconds(startStr);
  const endSecRaw = parseTimeToSeconds(endStr);
  const offStartSec = parseTimeToSeconds(officialStartStr);
  const offEndSecRaw = parseTimeToSeconds(officialEndStr);
  if (offStartSec == null || offEndSecRaw == null) {
    return { tardiness: ZERO };
  }
  const offEndSec = normalizeEnd(offStartSec, offEndSecRaw);
  const endSec = normalizeEnd(startSec ?? offStartSec, endSecRaw);
  const maxRenderedSec = Math.max(0, offEndSec - offStartSec);
  let renderedSec = 0;
  if (startSec != null && endSec != null) {
    renderedSec = Math.max(
      0,
      Math.min(endSec, offEndSec) - Math.max(startSec, offStartSec),
    );
  }
  return { tardiness: formatSeconds(Math.max(0, maxRenderedSec - renderedSec)) };
};

const parseTardinessToSeconds = (t) => {
  if (!t || t === 'NaN:NaN:NaN' || t === '—') return 0;
  const parts = String(t).split(':').map(Number);
  const h = parts[0] || 0;
  const m = parts[1] || 0;
  const s = parts[2] || 0;
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 3600 + m * 60 + (Number.isNaN(s) ? 0 : s);
};

const formatSecondsHms = (totalSeconds) => {
  const safe = Math.max(0, Number(totalSeconds) || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
};

export const processNonTeachingLateUndertimeRows = (rawRows) =>
  (rawRows || []).map((row) => {
    // Minute precision (punch seconds dropped) — same as the Non-Teaching
    // module, so a 4:55:30 PM out vs 5:00 PM is 5 mins undertime, not 4.
    const arrivalLateSec = computeArrivalLateMinuteSec(row) ?? 0;
    const earlyLeaveSec = computeEarlyLeaveUndertimeMinuteSec(row) ?? 0;
    // Missing Break IN/OUT → official break length, charged on undertime
    // (same as the Non-Teaching module).
    const missingBreakSec = computeMissingBreakDeductionMinuteSec(row) ?? 0;
    const lateTotal = formatOfficialAttendanceSeconds(arrivalLateSec);
    const undertimeTotal = formatOfficialAttendanceSeconds(
      earlyLeaveSec + missingBreakSec,
    );
    return {
      ...row,
      lateTotal,
      undertimeTotal,
      formattedfinalcalcFacultyAM: lateTotal,
      formattedfinalcalcFacultyPM: undertimeTotal,
    };
  });

// ─── Faculty 30hrs (full-day rendered vs schedule → lateTotal) ───────────────

const faculty30EmptyPunch = (v) => {
  if (v == null) return true;
  const normalized = String(v).trim().replace(/\s+/g, ' ').toLowerCase();
  return (
    !normalized ||
    normalized === '—' ||
    normalized === '-' ||
    normalized === '--' ||
    normalized === 'n/a' ||
    normalized === 'na' ||
    normalized === 'null' ||
    normalized === 'undefined'
  );
};

const truncateMsToMinutes = (ms) => Math.floor(Math.max(0, ms) / 60000) * 60000;
const formatDurationMsNoSeconds = (ms) => {
  if (!Number.isFinite(ms)) return ZERO;
  const truncated = truncateMsToMinutes(ms);
  const totalSeconds = Math.floor(truncated / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
};
const tardinessMsFromLateFloorEarlyCeil = (lateRawMs, earlyRawMs) => {
  const lateMs = truncateMsToMinutes(lateRawMs);
  const earlyMs = earlyRawMs <= 0 ? 0 : Math.ceil(earlyRawMs / 60000) * 60000;
  return lateMs + earlyMs;
};

export const processFaculty30LateUndertimeRows = (rawRows) => {
  const onePerDate = dedupeOnePerDate(filterRowsInOwnRange(rawRows));
  return onePerDate.map((row) => {
    const {
      timeIN,
      timeOUT,
      officialTimeIN,
      officialTimeOUT,
    } = row;

    const startOfficialTimeFaculty = new Date(`01/01/2000 ${officialTimeIN}`);
    const endOfficialTimeFaculty = new Date(`01/01/2000 ${officialTimeOUT}`);
    const diffMsFaculty = endOfficialTimeFaculty - startOfficialTimeFaculty;

    // Faculty 30hrs: only Time IN / Time OUT matter (breaks not required).
    if (faculty30EmptyPunch(timeIN) || faculty30EmptyPunch(timeOUT)) {
      const halfSchedSec =
        faculty30EmptyPunch(timeIN) && faculty30EmptyPunch(timeOUT)
          ? diffMsFaculty
          : Math.floor(diffMsFaculty / 2);
      const tardWhenSinglePunch = formatDurationMsNoSeconds(Math.max(0, halfSchedSec));
      return {
        ...row,
        lateTotal: tardWhenSinglePunch,
        undertimeTotal: ZERO,
      };
    }

    const startDateFaculty = new Date(`01/01/2000 ${timeIN}`);
    const endDateFaculty = new Date(`01/01/2000 ${timeOUT}`);
    const midnightFaculty = new Date(`01/01/2000 00:00:00 AM`);
    const timeinfaculty =
      startDateFaculty > endOfficialTimeFaculty
        ? midnightFaculty
        : startDateFaculty < startOfficialTimeFaculty
          ? startOfficialTimeFaculty
          : startDateFaculty;
    const timeoutfaculty =
      timeinfaculty === midnightFaculty
        ? midnightFaculty
        : endDateFaculty < endOfficialTimeFaculty
          ? endDateFaculty
          : endOfficialTimeFaculty;
    const isMidnightEdge = timeinfaculty.getTime() === midnightFaculty.getTime();
    const lateRawMs = isMidnightEdge
      ? 0
      : Math.max(0, timeinfaculty - startOfficialTimeFaculty);
    const earlyRawMs = isMidnightEdge
      ? 0
      : Math.max(0, endOfficialTimeFaculty - timeoutfaculty);
    // Late = late arrival, U-time = early leave only (no missing-break
    // deduction for 30hrs) — same split as the Faculty 30hrs module.
    return {
      ...row,
      lateTotal: formatDurationMsNoSeconds(
        tardinessMsFromLateFloorEarlyCeil(lateRawMs, 0),
      ),
      undertimeTotal: formatDurationMsNoSeconds(
        tardinessMsFromLateFloorEarlyCeil(0, earlyRawMs),
      ),
    };
  });
};

// ─── Designated 40hrs (late → Late; early leave → U-time; no break rule) ─────

const parseAttendanceTimeOn2000 = (timeStr) => {
  if (!timeStr || typeof timeStr !== 'string') return new Date(NaN);
  const d = new Date(`01/01/2000 ${timeStr}`);
  if (Number.isNaN(d.getTime())) return d;
  d.setSeconds(0, 0);
  return d;
};

const formatDurationMsToHhMmSs = (diffMs) => {
  if (!Number.isFinite(diffMs)) return ZERO;
  return [
    Math.floor(diffMs / 3600000),
    Math.floor((diffMs % 3600000) / 60000),
    Math.floor((diffMs % 60000) / 1000),
  ]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
};

export const processDesignatedLateUndertimeRows = (rawRows) =>
  (rawRows || []).map((row) => {
    const lateTotal = formatOfficialAttendanceSeconds(
      computeArrivalLateMinuteSec(row) ?? 0,
    );
    // Designated does not require break punches — U-time is early leave only.
    const undertimeTotal = formatOfficialAttendanceSeconds(
      computeEarlyLeaveUndertimeMinuteSec(row) ?? 0,
    );
    return {
      ...row,
      lateTotal,
      undertimeTotal,
    };
  });

const MODULE_PROCESSORS = {
  [MODULE_TYPES.NON_TEACHING]: processNonTeachingLateUndertimeRows,
  [MODULE_TYPES.FACULTY_30HRS]: processFaculty30LateUndertimeRows,
  [MODULE_TYPES.DESIGNATED_40HRS]: processDesignatedLateUndertimeRows,
};

export const MODULE_LATE_BUTTONS = [
  {
    key: MODULE_TYPES.NON_TEACHING,
    label: 'Non-Teaching',
    tip: 'Apply Non-Teaching late/undertime computation to this DTR',
  },
  {
    key: MODULE_TYPES.FACULTY_30HRS,
    label: 'Faculty 30hrs',
    tip: 'Apply Faculty 30hrs late/undertime computation to this DTR',
  },
  {
    key: MODULE_TYPES.DESIGNATED_40HRS,
    label: 'Designated',
    tip: 'Apply Designated (40hrs) late/undertime computation to this DTR',
  },
];

/** Map employment category → attendance module late/undertime type. */
export function resolveModuleTypeFromEmploymentCategory(categoryOrMeta) {
  const resolved = resolveAttendanceModuleFromEmployment(categoryOrMeta);
  if (!resolved || !MODULE_PROCESSORS[resolved]) return null;
  return resolved;
}

export function getModuleLateButtonMeta(moduleType) {
  return MODULE_LATE_BUTTONS.find((b) => b.key === moduleType) || null;
}

/**
 * Fetch attendance punches + official time, run the selected module formula,
 * persist daily late/undertime, and return maps for DTR state.
 */
export async function computeAndApplyModuleLateUndertime({
  personID,
  startDate,
  endDate,
  moduleType,
  forceRecompute = false,
}) {
  if (!personID || !startDate || !endDate) {
    throw new Error('Employee and date range are required.');
  }
  const mod =
    typeof moduleType === 'string' && MODULE_PROCESSORS[moduleType]
      ? moduleType
      : MODULE_TYPES.NON_TEACHING;

  // Non-Academic / Non-Teaching: use a saved module row when one exists so the
  // DTR does not overwrite that calculation. If nothing is saved yet, fall
  // through and compute from punches so Late/Undertime can appear on search.
  // Rows saved under an older formula version are recomputed instead.
  if (mod === MODULE_TYPES.NON_TEACHING && !forceRecompute) {
    const stored = await fetchDailyLateUndertime(personID, startDate, endDate);
    if (
      stored &&
      Object.keys(stored.byDate || {}).length > 0 &&
      !isDailyLateByDateStale(stored.byDate)
    ) {
      // Saved values are only reusable while the punches they were computed
      // from are unchanged — a Modification (e.g. a missing Time IN added)
      // must trigger a recompute instead of returning the old Late/Undertime.
      let punchesUnchanged = true;
      try {
        const current = await axios.get(`${API_BASE_URL}/attendance/api/attendance`, {
          params: { personId: personID, startDate, endDate },
          ...getAuthHeaders(),
        });
        punchesUnchanged = storedLateMatchesCurrentPunches(
          stored.byDate,
          Array.isArray(current.data) ? current.data : [],
        );
      } catch {
        punchesUnchanged = true;
      }
      if (punchesUnchanged) return {
        byDate: stored.byDate || {},
        halfDayDates: stored.halfDayDates || '',
        half_day_review: stored.half_day_review ?? null,
        computation_module_type:
          stored.computation_module_type || MODULE_TYPES.NON_TEACHING,
      };
    }
    // No saved row yet — compute below from punches so the DTR can show
    // Late/Undertime for Non-Academic without opening the module first.
  }

  const processRows = MODULE_PROCESSORS[mod];

  const employeeBranch = await fetchEmployeeBranch({
    apiBaseUrl: API_BASE_URL,
    getAuthHeaders,
    employeeNumber: personID,
  });

  const [attendanceRes, maps, stored, cwsContext] = await Promise.all([
    axios.get(`${API_BASE_URL}/attendance/api/attendance`, {
      params: { personId: personID, startDate, endDate },
      ...getAuthHeaders(),
    }),
    fetchAttendanceCalendarMaps({
      apiBaseUrl: API_BASE_URL,
      getAuthHeaders,
      startDate,
      endDate,
      personId: personID,
    }),
    fetchDailyLateUndertime(personID, startDate, endDate),
    fetchCompressedWeekContext({
      apiBaseUrl: API_BASE_URL,
      getAuthHeaders,
      employeeNumber: personID,
      startDate,
      endDate,
    }),
  ]);

  const { holidayByDate, suspensionByDate } =
    await fetchHolidaySuspensionMapsForRange(startDate, endDate);

  const rawRowsFetched = Array.isArray(attendanceRes.data) ? attendanceRes.data : [];
  if (rawRowsFetched.length === 0) {
    throw new Error(
      'No attendance or Official Time rows for this period. Set Official Time / sync device records first.',
    );
  }

  const employeeScope = scopeForModuleType(mod);
  // Compressed week runs after the partial-suspension clamp; both only ever
  // shorten officialTimeOUT, so the earlier end wins.
  const rawRows = applyCompressedWeekEndTimes(
    clampPartialSuspensionEndTimes(
      clampRowsForPartialHoliday(rawRowsFetched, holidayByDate, employeeBranch),
      suspensionByDate,
      employeeScope,
      employeeBranch,
    ),
    cwsContext,
    mod,
    employeeBranch,
  );
  const processedData = applyHolidayAndWholeDaySuspensionOverrides(
    processRows(rawRows),
    holidayByDate,
    suspensionByDate,
    employeeScope,
    employeeBranch,
  );
  const calendarMaps = {
    suspensionByDate: maps.suspensionByDate,
    holidayByDate: maps.holidayByDate,
    leaveByDate: maps.leaveByDate,
    employeeBranch,
  };
  const reviewByDate = migrateLegacyHalfDayReview(
    buildReviewByDate(parseHalfDayReviewJson(stored?.half_day_review)),
    stored?.halfDayDates ?? '',
    processedData,
    mod,
    calendarMaps,
  );
  const approvedSet = getApprovedHalfDayDatesSet(reviewByDate);
  const rows = buildDailyLateUndertimeRows(
    processedData,
    approvedSet,
    reviewByDate,
    mod,
  );

  await persistDailyLateUndertimeFromModule({
    personID,
    startDate,
    endDate,
    moduleType: mod,
    rows,
    halfDayDates: [...approvedSet].join(', '),
    half_day_review: buildHalfDayReviewArray(reviewByDate),
    /** Explicit DTR "Apply" always recalculates from current punches. */
    forceOverwrite: true,
  });

  return {
    byDate: rowsToByDateMap(rows),
    halfDayDates: [...approvedSet].join(', '),
    half_day_review: buildHalfDayReviewArray(reviewByDate),
    computation_module_type: mod,
  };
}
