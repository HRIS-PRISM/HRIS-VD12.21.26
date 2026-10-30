import React from 'react';
import earistLogo from '../../assets/earistlogo.PNG';
import {
  resolveDtrLateUndertimeDisplay,
  isDtrDateScheduledByOfficialTime,
  isDtrHalfDayLateUndertimePending,
  dailyLateIncludesBreakDeduction,
} from '../../utils/dtrLateUndertimeFromOverall';
import {
  parseClockToMinuteSec,
  computeMissingBreakMinuteSec,
} from '../../utils/attendanceDurationHhMm';
import { personnelScopeFromEmployment } from '../../utils/earningsEmpCatRules';
import { findLeadingReasonPreset } from '../../utils/attendanceReasonPresets';
import {
  HALF_DAY_STATUS,
  MODULE_TYPES,
  getRowHalfDayUiStatus,
  hasHrHalfDayConfirmation,
  getDtrHalfDayIndicator,
  getDtrAbsentIndicator,
  isDtrAbsentRow,
  resolveDtrRowIndicator,
  resolveDtrRowTint,
} from '../../utils/halfDayReview';
import {
  DTR_PRINTABLE_WIDTH_MM,
  DTR_PRINTABLE_HEIGHT_MM,
  DTR_SHEET_WIDTH_MM,
  DTR_CUT_GAP_MM,
  DTR_NON_WORKING_DAY_LABEL,
  DTR_ABSENT_LABEL,
  isDtrNonWorkingDayRow,
  isDtrIndicatorEnabled,
  visibleDtrDateIndicator,
  formatDtrLeaveLabel,
  findApprovedLeaveForDate,
  isDtrCalendarBannerRow,
  hasDtrPunches,
  toPhCalendarYmd,
  recordMatchesDay,
  formatTime as defaultFormatTime,
  formatMonth,
  formatStartDate,
  formatEndDate,
  formatSuspensionEffectiveTime,
  getDtrWeekdayName,
} from '../../utils/dtrFormatHelpers';
import { calendarAppliesToBranch } from '../../constants/branches';

/** Fallback work day when the employee has no usable official time. */
const DTR_DEFAULT_MINUTES_PER_DAY = 8 * 60;

/** Height the total row adds; the footer gives the same back so the sheet never grows. */
const DTR_TOTAL_ROW_PX = 16;

/** "H:MM" cell value → minutes (blank / unparseable = 0). */
const dtrDurationToMinutes = (value) => {
  const m = String(value || '').match(/^(\d{1,3}):(\d{2})$/);
  return m ? parseInt(m[1], 10) * 60 + parseInt(m[2], 10) : 0;
};

/** "HH:MM:SS" / "H:MM" → seconds (blank / unparseable = 0). */
const dtrHmsToSeconds = (value) => {
  const m = String(value || '').match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/);
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0)) : 0;
};

const dtrSecondsToHms = (secs) =>
  [Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');

/**
 * Bring a saved day's U-time in line with the "Break 1:00" setting (Non-Teaching).
 * The saved hash says whether the missing-break charge is already in it, so the
 * official break is only added or taken out when the two disagree.
 */
const alignComputedWithBreakDeduction = (computed, record, dayOfficial, include) => {
  if (!computed || !record) return computed;
  if (dailyLateIncludesBreakDeduction(computed) === include) return computed;
  const breakSec = computeMissingBreakMinuteSec({
    ...record,
    officialBreaktimeIN:
      record.officialBreaktimeIN || dayOfficial?.officialBreaktimeIN,
    officialBreaktimeOUT:
      record.officialBreaktimeOUT || dayOfficial?.officialBreaktimeOUT,
  });
  if (!breakSec) return computed;
  const utSec = dtrHmsToSeconds(computed.undertimeTotal);
  return {
    ...computed,
    undertimeTotal: dtrSecondsToHms(
      include ? utSec + breakSec : Math.max(0, utSec - breakSec),
    ),
  };
};

/** Total minutes → "12:45" (hours may exceed 24). */
const formatDtrTotalHhMm = (totalMinutes) => {
  const total = Math.max(0, totalMinutes || 0);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** Total minutes → "1 day, 4 hrs, 45 mins" using the employee's work-day length. */
const formatDtrTotalAsDays = (totalMinutes, minutesPerDay) => {
  if (!totalMinutes || totalMinutes <= 0) return '0 mins';
  const perDay = minutesPerDay > 0 ? minutesPerDay : DTR_DEFAULT_MINUTES_PER_DAY;
  const days = Math.floor(totalMinutes / perDay);
  const rest = totalMinutes % perDay;
  const hours = Math.floor(rest / 60);
  const minutes = rest % 60;
  const part = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return [
    days ? part(days, 'day', 'days') : '',
    hours ? part(hours, 'hr', 'hrs') : '',
    minutes ? part(minutes, 'min', 'mins') : '',
  ]
    .filter(Boolean)
    .join(', ');
};

const emptyOfficialTime = (v) => {
  if (v == null) return true;
  const s = String(v).trim();
  return (
    !s ||
    s === '00:00:00 AM' ||
    s === '00:00:00 PM' ||
    s.toLowerCase() === 'null' ||
    s.toLowerCase() === 'undefined'
  );
};

/**
 * Work minutes of one official-time day: time in → time out, minus the
 * break (breaktime in → breaktime out) when it sits inside the day.
 */
const officialDayWorkMinutes = (dayRow) => {
  if (
    !dayRow ||
    emptyOfficialTime(dayRow.officialTimeIN) ||
    emptyOfficialTime(dayRow.officialTimeOUT)
  ) {
    return 0;
  }
  const start = parseClockToMinuteSec(dayRow.officialTimeIN);
  const end = parseClockToMinuteSec(dayRow.officialTimeOUT);
  if (start == null || end == null || end <= start) return 0;
  let secs = end - start;
  if (
    !emptyOfficialTime(dayRow.officialBreaktimeIN) &&
    !emptyOfficialTime(dayRow.officialBreaktimeOUT)
  ) {
    const bIn = parseClockToMinuteSec(dayRow.officialBreaktimeIN);
    const bOut = parseClockToMinuteSec(dayRow.officialBreaktimeOUT);
    if (bIn != null && bOut != null && bOut > bIn && bIn >= start && bOut <= end) {
      secs -= bOut - bIn;
    }
  }
  return Math.round(secs / 60);
};

/**
 * One work day for this employee, from their official time. Uses the most
 * common scheduled day length (longest on a tie); 8 hours when none is set.
 */
const resolveOfficialMinutesPerDay = (officialTimesByDay) => {
  const counts = new Map();
  Object.values(officialTimesByDay || {}).forEach((row) => {
    const mins = officialDayWorkMinutes(row);
    if (mins > 0) counts.set(mins, (counts.get(mins) || 0) + 1);
  });
  let best = 0;
  let bestCount = 0;
  counts.forEach((count, mins) => {
    if (count > bestCount || (count === bestCount && mins > best)) {
      best = mins;
      bestCount = count;
    }
  });
  return best || DTR_DEFAULT_MINUTES_PER_DAY;
};

/** Whether honorarium / service-credit / overtime official times cover a day row. */
const isSpecialOfficialScheduled = (dayRow, type) => {
  if (!dayRow) return false;
  if (type === 'honorarium') {
    return (
      !emptyOfficialTime(dayRow.officialHonorariumTimeIN) &&
      !emptyOfficialTime(dayRow.officialHonorariumTimeOUT)
    );
  }
  if (type === 'service-credit') {
    return (
      !emptyOfficialTime(dayRow.officialServiceCreditTimeIN) &&
      !emptyOfficialTime(dayRow.officialServiceCreditTimeOUT)
    );
  }
  if (type === 'overtime') {
    return (
      !emptyOfficialTime(dayRow.officialOverTimeIN) &&
      !emptyOfficialTime(dayRow.officialOverTimeOUT)
    );
  }
  return false;
};

const REGULAR_WEEKDAY_KEYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
];

const REGULAR_DAY_ABBREV = {
  Monday: 'M',
  Tuesday: 'T',
  Wednesday: 'W',
  Thursday: 'Th',
  Friday: 'F',
};

export const DTR_LABELS = {
  regularDaysCaption: 'Regular Days:',
  saturdaysCaption: 'Saturdays:',
  lateHeader: 'Late',
  undertimeHeader: 'U-time',
  lateSubHeader: 'Hrs | Mins',
  undertimeSubHeader: 'Hrs | Mins',
};

const formatOfficialClock = (timeString, formatTimeFn) => {
  const s = formatTimeFn(timeString || '');
  if (!s) return '';
  const m = s.match(/^(\d{1,2}):(\d{2})\s*([AP]M)$/i);
  if (m) {
    const h = String(parseInt(m[1], 10)).padStart(2, '0');
    return `${h}:${m[2]} ${m[3].toUpperCase()}`;
  }
  return s;
};

const buildOfficialTwoSegment = (sched, formatTimeFn, showBreaktime = true) => {
  if (!sched) return '';
  const tIn = formatOfficialClock(sched.officialTimeIN, formatTimeFn);
  const brOut = formatOfficialClock(sched.officialBreaktimeOUT, formatTimeFn);
  const brIn = formatOfficialClock(sched.officialBreaktimeIN, formatTimeFn);
  const tOut = formatOfficialClock(sched.officialTimeOUT, formatTimeFn);
  if (showBreaktime && tIn && brOut && brIn && tOut)
    return `${tIn} to ${brOut} : ${brIn} to ${tOut}`;
  if (tIn && tOut) return `${tIn} to ${tOut}`;
  return '';
};

const formatRegularDayRangeLabel = (startDay, endDay) => {
  const a = REGULAR_DAY_ABBREV[startDay];
  const b = REGULAR_DAY_ABBREV[endDay];
  if (!a || !b) return '';
  if (startDay === endDay) return a;
  return `${a} - ${b}`;
};

const buildRegularDaysOfficialLines = (
  officialTimes,
  formatTimeFn,
  showBreaktime = true,
) => {
  const lines = [];
  let runStart = -1;
  let runEnd = -1;
  let runSeg = '';

  const flush = () => {
    if (runStart < 0) return;
    const sDay = REGULAR_WEEKDAY_KEYS[runStart];
    const eDay = REGULAR_WEEKDAY_KEYS[runEnd];
    const label = formatRegularDayRangeLabel(sDay, eDay);
    if (label && runSeg) lines.push(`${label} ${runSeg}`);
    runStart = -1;
  };

  for (let i = 0; i < REGULAR_WEEKDAY_KEYS.length; i += 1) {
    const day = REGULAR_WEEKDAY_KEYS[i];
    const seg = buildOfficialTwoSegment(
      officialTimes[day],
      formatTimeFn,
      showBreaktime,
    );
    if (!seg) {
      flush();
      continue;
    }
    if (runStart < 0) {
      runStart = i;
      runEnd = i;
      runSeg = seg;
    } else if (seg === runSeg && runEnd === i - 1) {
      runEnd = i;
    } else {
      flush();
      runStart = i;
      runEnd = i;
      runSeg = seg;
    }
  }
  flush();
  return lines;
};

// Totals exactly 100% so the fixed layout gives the Late / U-time columns a
// predictable width instead of leaving the browser to redistribute leftovers.
const buildDtrColgroup = (wideDayCol = false) => (
  <colgroup>
    {/* Days — widen when a partial-suspension label (e.g. SUSP 3:00 PM) is shown */}
    <col style={{ width: wideDayCol ? '14%' : '8%' }} />
    <col style={{ width: wideDayCol ? '14.5%' : '15.5%' }} />
    <col style={{ width: wideDayCol ? '14.5%' : '15.5%' }} />
    <col style={{ width: wideDayCol ? '14.5%' : '15.5%' }} />
    <col style={{ width: wideDayCol ? '14.5%' : '15.5%' }} />
    <col style={{ width: wideDayCol ? '14%' : '15%' }} />
    <col style={{ width: wideDayCol ? '14%' : '15%' }} />
  </colgroup>
);

// Padding is deliberately tight: a 31-day month plus header and footer must fit
// the printable height at 1:1, otherwise the print fit-scaler shrinks the whole
// DTR and leaves unused margins on the sides. The table stretches these rows
// back out to fill the page for shorter months.
const DEFAULT_CELL_STYLE = {
  border: '1px solid black',
  textAlign: 'center',
  padding: '2px',
  fontFamily: 'Arial,serif',
  fontSize: '10px',
  height: '16px',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  boxSizing: 'border-box',
  letterSpacing: '-0.3px',
};

const DAY_CELL_STACK_STYLE = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '1px',
  lineHeight: 1.15,
  width: '100%',
  minWidth: 0,
};

const DAY_LABEL_STYLE = {
  fontSize: '10px',
  lineHeight: 1.15,
};

const PARTIAL_SUSP_LABEL_STYLE = {
  fontSize: '6px',
  fontWeight: 700,
  color: '#b71c1c',
  lineHeight: 1.15,
  letterSpacing: '0',
  whiteSpace: 'nowrap',
};

const dtrRawEmpty = (v) =>
  v == null || (typeof v === 'string' && v.trim() === '');

const dtrWmSpanStyle = {
  fontSize: '8.5px',
  fontWeight: 700,
  fontFamily: 'Arial, "Times New Roman", serif',
  color: 'rgba(0,0,0,0.48)',
  letterSpacing: '0.05em',
  whiteSpace: 'nowrap',
  userSelect: 'none',
  lineHeight: 1,
  WebkitPrintColorAdjust: 'exact',
  printColorAdjust: 'exact',
};

const scopeForModuleType = (mod) => {
  if (mod === MODULE_TYPES.NON_TEACHING) return 'non_teaching';
  if (
    mod === MODULE_TYPES.FACULTY_30HRS ||
    mod === MODULE_TYPES.DESIGNATED_40HRS
  ) {
    return 'academic';
  }
  return null;
};

const scopeForEmploymentCategory = (cat) =>
  personnelScopeFromEmployment(
    cat != null && typeof cat === 'object' ? cat : null,
  );

const suspensionAppliesToScope = (susp, employeeScope) => {
  if (!susp) return false;
  const scope = susp.personnel_scope || 'all';
  if (scope === 'all') return true;
  if (!employeeScope) return false;
  return scope === employeeScope;
};

/** Prefer exact-scope match over "all", then newer id. */
const pickSuspensionForEmployee = (list, employeeScope) => {
  const matches = (list || []).filter((s) =>
    suspensionAppliesToScope(s, employeeScope),
  );
  if (!matches.length) return null;
  matches.sort((a, b) => {
    const aExact =
      employeeScope && (a.personnel_scope || 'all') === employeeScope ? 1 : 0;
    const bExact =
      employeeScope && (b.personnel_scope || 'all') === employeeScope ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;
    return (Number(b.id) || 0) - (Number(a.id) || 0);
  });
  return matches[0];
};

const expectedYmdForDay = (
  dayPadded,
  startDate,
  selectedYear,
  selectedMonth,
) => {
  if (startDate && /^\d{4}-\d{2}/.test(String(startDate))) {
    const [y, m] = String(startDate).split('-');
    if (y && m) return `${y}-${m}-${dayPadded}`;
  }
  if (selectedMonth != null && Number.isFinite(selectedYear)) {
    return `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${dayPadded}`;
  }
  return null;
};

/**
 * Reusable Daily Time Record layout — single source of truth for screen preview
 * and print/PDF output. Pass employee and attendance data as props; no hardcoded
 * records inside the template.
 */
export default function DTRTemplate({
  employeeName = '',
  records = [],
  officialTime = {},
  showOfficialTimeOnDtr = false,
  /** Include the official break time in the Regular Days / Saturdays lines. */
  showOfficialBreaktimeOnDtr = true,
  /** Which on-form marks to paint. Omit to keep every indicator on. */
  indicatorVisibility = null,
  /**
   * Show the Late / U-time deduction values. Display only — the computation is
   * unchanged and the columns themselves always stay so the grid never shifts.
   */
  showDeductions = true,
  /**
   * Count the missing-break deduction (official break length charged on
   * U-time when Break IN/OUT is missing). Shared with the Non-Teaching
   * module; saved values are lined up with it, never double-counted.
   */
  includeBreakDeduction = true,
  /**
   * Hours in one work day for the deduction total's day conversion (e.g. 8
   * or 10). Omit to use the employee's official time.
   */
  deductionDayHours = null,
  startDate = '',
  endDate = '',
  selectedYear,
  selectedMonth = null,
  holidays = [],
  suspensions = [],
  approvedLeaves = [],
  /** Filed, not yet HR-approved leave (status 0 / 1). Screen preview only — omit for print / PDF. */
  pendingLeaves = [],
  /** Screen preview only: day-column tags show their full text. Print / PDF omit it (short tags). */
  screenNotes = false,
  computedLateByDate = {},
  suggestedHalfDayDatesSet = new Set(),
  halfDayReviewByDate = {},
  computationModuleType,
  employeeScope = null,
  employmentCategory = null,
  /** When passed (including null), holidays/suspensions are campus-filtered. Omit to show all. */
  employeeBranch,
  formatTime = defaultFormatTime,
  keyPrefix = 'dtr',
  cellStyle = DEFAULT_CELL_STYLE,
  className = 'table-side-by-side',
  /** 'regular' | 'honorarium' | 'service-credit' | 'overtime' */
  dtrType = 'regular',
  /** Inclusive day-of-month bounds. Rows stay 1–31; cell data outside is blank. */
  dataDayFrom,
  dataDayTo,
}) {
  const isSpecialDtr = dtrType !== 'regular';

  const dtrTitle =
    dtrType === 'honorarium'
      ? 'DAILY TIME RECORD - HONORARIUM'
      : dtrType === 'overtime'
        ? 'DAILY TIME RECORD - OVERTIME'
        : 'DAILY TIME RECORD';

  const officialHoursCaption =
    dtrType === 'honorarium'
      ? 'Official hours for honorarium (arrival and departure)'
      : dtrType === 'overtime'
        ? 'Official hours for overtime (arrival and departure)'
        : dtrType === 'service-credit'
          ? 'Official hours for service credits (arrival and departure)'
          : 'Official hours for arrival (regular day) and departure';

  const formattedStartDate = formatStartDate(startDate);
  const formattedEndDate = formatEndDate(endDate);

  const daysInSelectedMonth = (() => {
    if (selectedMonth == null || !Number.isFinite(selectedYear)) return 31;
    return new Date(selectedYear, selectedMonth + 1, 0).getDate();
  })();

  const isDateInRange = (date, s, e) => {
    if (!date) return false;
    const d = toPhCalendarYmd(date);
    if (!d) return false;
    const st = s != null && s !== '' ? toPhCalendarYmd(s) : null;
    const en = e != null && e !== '' ? toPhCalendarYmd(e) : null;
    if (st && en) return d >= st && d <= en;
    if (st) return d >= st;
    if (en) return d <= en;
    return false;
  };

  const resolvedEmployeeScope =
    employeeScope ||
    scopeForModuleType(computationModuleType) ||
    scopeForEmploymentCategory(employmentCategory);

  const matchesCalendarBranch = (entry) =>
    employeeBranch === undefined
      ? true
      : calendarAppliesToBranch(entry, employeeBranch);

  /**
   * Every calendar mark on the date, highest priority first (suspension, leave,
   * holiday). The first one is the row's main indicator; the rest become small tags
   * in the day column so nothing is hidden behind the winner.
   */
  const getDateIndicators = (dateString) => {
    const list = [];
    if (!dateString) return list;
    const date = toPhCalendarYmd(dateString);
    if (!date) return list;
    // Suspension before leave so a work-suspension day stays visible after
    // approved leave loads (same order as the hub DTR).
    const matchingSuspensions = suspensions.filter(
      (s) =>
        isDateInRange(date, s.date_start || s.date, s.date_end || s.date) &&
        matchesCalendarBranch(s),
    );
    const susp = pickSuspensionForEmployee(
      matchingSuspensions,
      resolvedEmployeeScope,
    );
    if (susp) {
      const suspensionType = susp.suspension_type || 'whole_day';
      const isPartial = suspensionType === 'partial_day' && susp.effective_time;
      list.push({
        type: 'suspension',
        suspensionType,
        effectiveTime: susp.effective_time || null,
        label: isPartial
          ? `SUSPENSION FROM ${formatSuspensionEffectiveTime(susp.effective_time)}`
          : 'SUSPENSION',
        shortLabel: isPartial
          ? `SUSP ${formatSuspensionEffectiveTime(susp.effective_time)}`
          : 'SUSP',
        bgColor: 'rgba(211,47,47,0.2)',
        textColor: '#000',
        borderColor: '#d32f2f',
      });
    }
    const leaveReq = findApprovedLeaveForDate(date, approvedLeaves);
    if (leaveReq)
      list.push({
        type: 'leave',
        label: formatDtrLeaveLabel(leaveReq),
        shortLabel: String(leaveReq.leave_code || '').trim().toUpperCase() || 'LEAVE',
        bgColor: 'rgba(46,125,50,0.2)',
        textColor: '#000',
        borderColor: '#2e7d32',
      });
    const matchingHolidays = holidays.filter(
      (h) =>
        isDateInRange(date, h.date_start || h.date, h.date_end || h.date) &&
        matchesCalendarBranch(h),
    );
    const isPartialHol = (h) =>
      (h.holiday_type || 'whole_day') === 'partial_day' && h.effective_time;
    // A whole-day holiday wins over a partial one on the same date.
    const hol =
      matchingHolidays.find((h) => !isPartialHol(h)) || matchingHolidays[0];
    if (hol && isPartialHol(hol))
      list.push({
        type: 'holiday',
        holidayType: 'partial_day',
        // Shares the partial-suspension row handling (punches kept, cutoff
        // label in the day column, not excluded from totals).
        suspensionType: 'partial_day',
        effectiveTime: hol.effective_time,
        label: `HOLIDAY FROM ${formatSuspensionEffectiveTime(hol.effective_time)}`,
        shortLabel: `HOL ${formatSuspensionEffectiveTime(hol.effective_time)}`,
        bgColor: 'rgba(237,108,2,0.25)',
        textColor: '#000',
        borderColor: '#ed6c02',
      });
    else if (hol)
      list.push({
        type: 'holiday',
        label: 'HOLIDAY',
        shortLabel: 'HOL',
        bgColor: 'rgba(237,108,2,0.25)',
        textColor: '#000',
        borderColor: '#ed6c02',
      });
    return list;
  };

  const getDateIndicator = (dateString) => getDateIndicators(dateString)[0] || null;

  /** Print keeps tags short so the day column never grows the page. */
  const DTR_PRINT_TAG_MAX = 12;
  const DTR_SCREEN_TAG_MAX = 60;

  const REASON_FILLER_WORDS = new Set([
    'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'for', 'with',
    'was', 'were', 'is', 'are', 'be', 'by', 'from', 'due', 'because', 'forgot',
    'did', 'not', 'no', 'his', 'her', 'their', 'employee', 'please', 'per',
    'as', 'it', 'that', 'this', 'has', 'had', 'have', 'also', 'upon', 'after',
  ]);

  /**
   * Print-size version of a typed reason: the whole reason when it fits,
   * otherwise its most meaningful word (longest non-filler word that fits,
   * uppercased). Falls back to a plain trim when no single word fits.
   */
  const pickReasonKeyword = (reason, maxLen) => {
    if (reason.length <= maxLen) return reason;
    // A picked preset (with extra detail typed after it) prints as the preset.
    const preset = findLeadingReasonPreset(reason);
    if (preset && preset.length <= maxLen) return preset;
    const words = reason
      .split(/[\s,;:()/]+/)
      .map((w) => w.replace(/^[^\w]+|[^\w-]+$/g, ''))
      .filter(Boolean);
    const meaningful = words.filter(
      (w) => !REASON_FILLER_WORDS.has(w.toLowerCase()) && !/^\d+$/.test(w),
    );
    const fitting = meaningful.filter((w) => w.length <= maxLen);
    if (fitting.length) {
      return fitting.reduce((best, w) => (w.length > best.length ? w : best)).toUpperCase();
    }
    const first = meaningful[0] || words[0] || reason;
    return `${first.slice(0, maxLen - 1)}…`.toUpperCase();
  };

  /**
   * Small tags under the day number for everything the main indicator hides:
   * other calendar marks, an HR-reviewed half day, and the Fill Sched reason
   * (e.g. "SO 1234-2026"). Screen shows the full text; print shows a short tag.
   */
  const buildExtraDayTags = (fullDate, primary, record) => {
    const tags = [];
    const max = screenNotes ? DTR_SCREEN_TAG_MAX : DTR_PRINT_TAG_MAX;
    const fit = (text) =>
      text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
    getDateIndicators(fullDate).forEach((ind) => {
      if (primary && ind.type === primary.type) return;
      if (!isDtrIndicatorEnabled(indicatorVisibility, ind.type)) return;
      tags.push({
        key: ind.type,
        text: fit(screenNotes ? ind.label : ind.shortLabel),
        title: ind.label,
        color: ind.borderColor,
      });
    });
    if (primary && isDtrIndicatorEnabled(indicatorVisibility, 'halfDay')) {
      const entry = halfDayReviewByDate?.[fullDate];
      const approved =
        entry?.status === HALF_DAY_STATUS.APPROVED && hasHrHalfDayConfirmation(entry);
      if (approved || entry?.status === HALF_DAY_STATUS.SUGGESTED) {
        tags.push({
          key: 'halfDay',
          text: 'HALF DAY',
          title: approved ? 'Half day — approved' : 'Half day — for review',
          color: '#6a1b9a',
        });
      }
    }
    if (isDtrIndicatorEnabled(indicatorVisibility, 'fillSched')) {
      const fill = String(record?.autofill_remarks ?? '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' · ');
      if (fill) {
        tags.push({ key: 'fillSched', text: fit(fill), title: fill, color: '#1565c0' });
      } else {
        // Times typed in by hand and saved with a reason (no Fill Sched).
        // Screen shows the reason as typed; print shows the reason when it
        // fits, otherwise its most meaningful word. Full text stays in the
        // hover title.
        const reason = String(record?.remarks ?? '').replace(/\s+/g, ' ').trim();
        const isSystemRemark = /^(Returned data from the device|Returned to default|Updated in Attendance State|Corrected in Attendance State)/i.test(reason);
        if (reason && !isSystemRemark) {
          tags.push({
            key: 'manualEdit',
            text: screenNotes ? fit(reason) : pickReasonKeyword(reason, DTR_PRINT_TAG_MAX),
            title: reason,
            color: '#1565c0',
          });
        }
      }
    }
    return tags;
  };

  const needsWideDayCol =
    (() => {
      for (let i = 0; i < daysInSelectedMonth; i++) {
        const day = String(i + 1).padStart(2, '0');
        const ymd = expectedYmdForDay(
          day,
          startDate,
          selectedYear,
          selectedMonth,
        );
        const ind = getDateIndicator(ymd);
        if (
          ind?.suspensionType === 'partial_day' &&
          isDtrIndicatorEnabled(indicatorVisibility, ind.type)
        ) {
          return true;
        }
      }
      return false;
    })();

  const getDtrHeaderData = () => {
    const regularDaysLines = showOfficialTimeOnDtr
      ? buildRegularDaysOfficialLines(
          officialTime,
          formatTime,
          showOfficialBreaktimeOnDtr,
        )
      : [];
    const saturdayOfficialText = showOfficialTimeOnDtr
      ? buildOfficialTwoSegment(
          officialTime.Saturday,
          formatTime,
          showOfficialBreaktimeOnDtr,
        )
      : '';
    const regularBlockMinH =
      showOfficialTimeOnDtr && regularDaysLines.length > 0
        ? 14 + Math.max(0, regularDaysLines.length - 1) * 16
        : 14;
    return {
      regularDaysLines,
      saturdayOfficialText,
      regularBlockMinH,
    };
  };

  const renderHeader = () => {
    const { regularDaysLines, saturdayOfficialText, regularBlockMinH } =
      getDtrHeaderData();
    return (
      <thead style={{ textAlign: 'center' }}>
        <tr>
          <td
            colSpan="7"
            className="dtr-header-top-cell"
            style={{
              position: 'relative',
              padding: '6px 4px 2px 4px',
              textAlign: 'center',
            }}
          >
            {/*
              Text is centered on the full DTR width (same axis as
              "DAILY TIME RECORD"). Logo is absolute on the left so it sits
              beside the institute lines without shifting the text off-center.
            */}
            <img
              src={earistLogo}
              alt="Logo"
              width="48"
              height="48"
              style={{
                position: 'absolute',
                left: '0px',
                top: '20px',
                width: '48px',
                height: '48px',
                display: 'block',
                zIndex: 1,
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                fontWeight: 'bold',
                fontSize: '12px',
                fontFamily: 'Arial,"Times New Roman",serif',
                color: 'black',
                marginBottom: '1px',
                textAlign: 'center',
                lineHeight: 1.2,
              }}
            >
              Republic of the Philippines
            </div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 'bold',
                textAlign: 'center',
                fontFamily: 'Arial,"Times New Roman",serif',
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
              }}
            >
              EULOGIO &quot;AMANG&quot; RODRIGUEZ
            </div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 'bold',
                textAlign: 'center',
                fontFamily: 'Arial,"Times New Roman",serif',
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
              }}
            >
              INSTITUTE OF SCIENCE &amp; TECHNOLOGY
            </div>
            <div
              style={{
                fontSize: '11px',
                fontWeight: 'bold',
                margin: '2px 0 0 0',
                fontFamily: 'Arial,serif',
                textAlign: 'center',
                lineHeight: 1.2,
              }}
            >
              Nagtahan, Sampaloc Manila
            </div>
          </td>
        </tr>
        <tr>
          <td colSpan="7" style={{ textAlign: 'center', padding: '2px 5px' }}>
            <p
              style={{
                fontSize: '8px',
                margin: '0',
                fontFamily: 'Times New Roman,serif',
              }}
            >
              Civil Service Form No. 48
            </p>
          </td>
        </tr>
        <tr>
          <td
            colSpan="7"
            style={{
              textAlign: 'center',
              padding: '2px 5px',
              lineHeight: '1.2',
            }}
          >
            <h4
              style={{
                fontFamily: 'Times New Roman,serif',
                textAlign: 'center',
                margin: '2px 0',
                fontWeight: 'bold',
                fontSize: '16px',
              }}
            >
              {dtrTitle}
            </h4>
            {dtrType === 'service-credit' ? (
              <div
                style={{
                  fontFamily: 'Times New Roman,serif',
                  fontSize: '16px',
                  marginTop: '-2px',
                  fontWeight: 'bold',
                  textAlign: 'center',
                }}
              >
                SERVICE CREDITS
              </div>
            ) : null}
          </td>
        </tr>
        <tr>
          <td
            colSpan="7"
            style={{
              paddingTop: '10px',
              paddingBottom: '5px',
              lineHeight: '1.1',
              verticalAlign: 'top',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                margin: '0 auto',
                fontFamily: 'Arial,serif',
                width: '100%',
                maxWidth: '400px',
                position: 'relative',
              }}
            >
              <div
                style={{
                  fontSize: '15px',
                  fontWeight: 'bold',
                  textTransform: 'uppercase',
                  whiteSpace: 'nowrap',
                  textAlign: 'center',
                  fontFamily: 'Times New Roman',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {employeeName}
              </div>
              <div
                style={{
                  borderBottom: '1px solid black',
                  width: '100%',
                  margin: '2px 0 3px 0',
                }}
              />
              <div
                style={{
                  fontSize: '9px',
                  textAlign: 'center',
                  fontFamily: 'Times New Roman',
                }}
              >
                NAME
              </div>
            </div>
          </td>
        </tr>
        <tr>
          <td
            colSpan="7"
            className="dtr-meta-cell"
            style={{
              padding: '4px 8px 2px 8px',
              lineHeight: '1.2',
              textAlign: 'left',
              fontWeight: 400,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                fontFamily: 'Times New Roman,serif',
                fontSize: '10px',
                fontWeight: 400,
                width: '100%',
              }}
            >
              <span
                style={{
                  marginRight: '6px',
                  flexShrink: 0,
                  fontWeight: 400,
                }}
              >
                Covered Dates:
              </span>
              <span
                style={{
                  flexGrow: 1,
                  minWidth: 0,
                  fontWeight: 400,
                  textAlign: 'left',
                  fontSize: '10px',
                  fontFamily: 'Times New Roman,serif',
                  borderBottom: '1px solid black',
                  paddingBottom: '1px',
                }}
              >
                {formattedStartDate} - {formattedEndDate}
              </span>
            </div>
          </td>
        </tr>
        <tr>
          <td
            colSpan="7"
            className="dtr-meta-cell"
            style={{
              padding: '2px 8px',
              lineHeight: '1.2',
              textAlign: 'left',
              fontWeight: 400,
            }}
          >
            <p
              style={{
                fontSize: '11px',
                margin: '0',
                fontFamily: 'Times New Roman,serif',
                fontWeight: 400,
              }}
            >
              For the month of: {startDate ? formatMonth(startDate) : ''}
            </p>
          </td>
        </tr>
        <tr>
          <td
            colSpan="7"
            style={{
              padding: '8px 8px 2px 8px',
              textAlign: 'left',
              fontSize: '10px',
              fontFamily: 'Arial,serif',
              lineHeight: '1.2',
            }}
          >
            {officialHoursCaption}
          </td>
        </tr>
        <tr>
          <td colSpan="7" style={{ padding: '2px 8px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                minHeight: regularBlockMinH,
                fontFamily: 'Arial,serif',
                fontSize: '10px',
              }}
            >
              <span
                style={{ marginRight: '5px', flexShrink: 0, lineHeight: 1.2 }}
              >
                {DTR_LABELS.regularDaysCaption}
              </span>
              <span
                style={{
                  display: 'inline-block',
                  borderBottom: '1px solid black',
                  flexGrow: 1,
                  minWidth: 0,
                  marginBottom: '2px',
                  paddingLeft: '4px',
                  paddingBottom: '1px',
                  fontSize: regularDaysLines.length > 0 ? '9px' : '10px',
                  lineHeight: 1.35,
                  textAlign: 'left',
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                }}
              >
                {regularDaysLines.map((line, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 ? <br /> : null}
                    {line}
                  </React.Fragment>
                ))}
              </span>
            </div>
          </td>
        </tr>
        {Array.from({ length: 2 }, (_, i) => (
          <tr key={`e2${i}`}>
            <td colSpan="7"></td>
          </tr>
        ))}
        <tr>
          <td colSpan="7" style={{ padding: '2px 8px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-end',
                minHeight:
                  showOfficialTimeOnDtr && saturdayOfficialText ? 26 : 20,
                fontFamily: 'Arial,serif',
                fontSize: '10px',
              }}
            >
              <span
                style={{ marginRight: '5px', flexShrink: 0, lineHeight: 1.2 }}
              >
                {DTR_LABELS.saturdaysCaption}
              </span>
              <span
                style={{
                  display: 'inline-block',
                  borderBottom: '1px solid black',
                  flexGrow: 1,
                  minWidth: 0,
                  marginBottom: '2px',
                  paddingLeft: '4px',
                  paddingBottom: '1px',
                  fontSize: saturdayOfficialText ? '9px' : '10px',
                  lineHeight: 1.25,
                  textAlign: 'left',
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                }}
              >
                {saturdayOfficialText}
              </span>
            </div>
          </td>
        </tr>
        {Array.from({ length: 2 }, (_, i) => (
          <tr key={`e3${i}`}>
            <td colSpan="7"></td>
          </tr>
        ))}
        <tr>
          <th
            rowSpan="2"
            style={{
              border: '1px solid black',
              fontFamily: 'Times New Roman,serif',
              fontSize: '12px',
              fontWeight: 'normal',
            }}
          >
            DAY
          </th>
          <th
            colSpan="2"
            style={{
              border: '1px solid black',
              fontFamily: 'Times New Roman,serif',
              fontSize: '18px',
              fontWeight: 'normal',
            }}
          >
            A.M.
          </th>
          <th
            colSpan="2"
            style={{
              border: '1px solid black',
              fontFamily: 'Times New Roman,serif',
              fontSize: '18px',
              fontWeight: 'normal',
            }}
          >
            P.M.
          </th>
          <th
            style={{
              border: '1px solid black',
              fontFamily: 'Times New Roman,serif',
              fontSize: '12px',
              fontWeight: 'normal',
              whiteSpace: 'nowrap',
            }}
          >
            {DTR_LABELS.lateHeader}
          </th>
          <th
            style={{
              border: '1px solid black',
              fontFamily: 'Times New Roman,serif',
              fontSize: '12px',
              fontWeight: 'normal',
              // Must stay on a single line — the narrow column would otherwise
              // break "U-time" across two rows.
              whiteSpace: 'nowrap',
            }}
          >
            {DTR_LABELS.undertimeHeader}
          </th>
        </tr>
        <tr style={{ textAlign: 'center' }}>
          {[
            'Arrival',
            'Departure',
            'Arrival',
            'Departure',
            DTR_LABELS.lateSubHeader,
            DTR_LABELS.undertimeSubHeader,
          ].map((label, i) => (
            <td
              key={i}
              style={{
                border: '1px solid black',
                fontSize: '9px',
                fontFamily: 'Arial,serif',
                whiteSpace: 'nowrap',
              }}
            >
              {label}
            </td>
          ))}
        </tr>
      </thead>
    );
  };

  /**
   * One AM/PM time cell. `colIndex` is 0–3 across the four time cells and
   * `rowHasPunch` tells whether any of them has a punch.
   */
  const renderDtrAmPmWatermarkCell = (
    rawVal,
    displayText,
    rowTint,
    indicator,
    colKey,
    styleObj,
    colIndex = 0,
    rowHasPunch = false,
  ) => {
    const calendarWm = Boolean(
      indicator?.label &&
        (indicator.type === 'leave' ||
          ((indicator.type === 'holiday' || indicator.type === 'suspension') &&
            indicator.suspensionType !== 'partial_day')),
    );
    const hasPunch = !dtrRawEmpty(rawVal);
    // A full-day leave / holiday / suspension note is one label across the four
    // time cells (drawn from the first, 4 cells wide) — not repeated per cell.
    const showRowWm = calendarWm && colIndex === 0;
    // Other indicators only fill an empty cell.
    const showCellWm = !calendarWm && Boolean(indicator?.label && !hasPunch);
    return (
      <td
        key={colKey}
        style={{
          ...styleObj,
          backgroundColor: rowTint,
          position: 'relative',
          verticalAlign: 'middle',
          overflow: showRowWm ? 'visible' : styleObj?.overflow ?? 'visible',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        {(showRowWm || showCellWm) && (
          <div
            className="dtr-cell-watermark"
            aria-hidden
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              ...(showRowWm ? { width: '400%' } : { right: 0 }),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              // Above the next cells' backgrounds, below every punch time.
              zIndex: showRowWm ? 1 : 0,
              // Keep the note readable under punches without covering them.
              opacity: (showRowWm ? rowHasPunch : hasPunch) ? 0.45 : 1,
            }}
          >
            <span style={dtrWmSpanStyle}>{indicator.label}</span>
          </div>
        )}
        <span
          className="dtr-actual-time"
          style={{
            position: 'relative',
            zIndex: 2,
            visibility: 'visible',
          }}
        >
          {hasPunch ? displayText : ''}
        </span>
      </td>
    );
  };

  const renderDayNumberCell = (
    dayLabel,
    styleObj,
    rowTint,
    partialSuspLabel = null,
    extraTags = [],
  ) => (
    <td
      style={{
        ...styleObj,
        backgroundColor: rowTint,
        position: 'relative',
        // Let the Days column show the full SUSP label; width comes from colgroup.
        ...(partialSuspLabel || extraTags.length
          ? {
              height: 'auto',
              overflow: 'visible',
              whiteSpace: 'nowrap',
              verticalAlign: 'middle',
            }
          : null),
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      <div style={DAY_CELL_STACK_STYLE}>
        <div style={DAY_LABEL_STYLE}>{dayLabel}</div>
        {partialSuspLabel ? (
          <div style={PARTIAL_SUSP_LABEL_STYLE}>{partialSuspLabel}</div>
        ) : null}
        {extraTags.map((tag) => (
          <div
            key={tag.key}
            title={tag.title}
            style={{
              ...PARTIAL_SUSP_LABEL_STYLE,
              color: tag.color,
              maxWidth: '100%',
              ...(screenNotes
                ? { whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center' }
                : { overflow: 'hidden', textOverflow: 'ellipsis' }),
            }}
          >
            {tag.text}
          </div>
        ))}
      </div>
    </td>
  );

  const hasScheduleForUser = Object.values(officialTime || {}).some(
    (sched) =>
      !emptyOfficialTime(sched?.officialTimeIN) &&
      !emptyOfficialTime(sched?.officialTimeOUT),
  );
  const moduleType = computationModuleType || MODULE_TYPES.NON_TEACHING;
  const rangeFrom = Number(dataDayFrom);
  const rangeTo = Number(dataDayTo);
  const hasDataRange = Number.isFinite(rangeFrom) || Number.isFinite(rangeTo);

  /**
   * Screen-only cue for leave that is filed but not HR-approved yet: the day's row is
   * tinted amber with a "PENDING LEAVE" tag. Display only — punches, late/undertime and
   * the absent logic are untouched. Print / PDF never pass `pendingLeaves`.
   */
  const decoratePendingLeaveRows = (rows, styleObj) => {
    if (!Array.isArray(pendingLeaves) || pendingLeaves.length === 0) return rows;
    return rows.map((row, i) => {
      if (!React.isValidElement(row) || row.type !== 'tr') return row;
      const dayNum = i + 1;
      if (
        hasDataRange &&
        ((Number.isFinite(rangeFrom) && dayNum < rangeFrom) ||
          (Number.isFinite(rangeTo) && dayNum > rangeTo))
      ) {
        return row;
      }
      const ymd = expectedYmdForDay(
        String(dayNum).padStart(2, '0'),
        startDate,
        selectedYear,
        selectedMonth,
      );
      const req = findApprovedLeaveForDate(ymd, pendingLeaves);
      if (!req) return row;
      const stage =
        String(req.status) === '1'
          ? 'Supervisor approved, waiting for HR'
          : 'Waiting for approval';
      const code = String(req.leave_code || '').trim().toUpperCase();
      const desc = String(req.leave_description || '').trim();
      // "PENDING LEAVE - SICK LEAVE (SL)"
      const label = `PENDING LEAVE - ${
        desc ? `${desc.toUpperCase()}${code ? ` (${code})` : ''}` : code || 'LEAVE'
      }`;
      const tint = 'rgba(249,168,37,0.30)';
      // Diagonal hatching (////) so pending reads differently from approved / calendar rows.
      const hatch =
        'repeating-linear-gradient(135deg, rgba(249,168,37,0.55) 0, rgba(249,168,37,0.55) 2px, rgba(249,168,37,0.12) 2px, rgba(249,168,37,0.12) 7px)';
      const record = records.find((r) => toPhCalendarYmd(r?.date) === ymd);
      const timeFields = isSpecialDtr
        ? {
            timeIN: record?.specialTimeIN,
            breaktimeIN: null,
            breaktimeOUT: null,
            timeOUT: record?.specialTimeOUT,
          }
        : {
            timeIN: record?.timeIN,
            breaktimeIN: record?.breaktimeIN,
            breaktimeOUT: record?.breaktimeOUT,
            timeOUT: record?.timeOUT,
          };
      // No punches: one banner across the row, same look as ABSENT / HOLIDAY.
      if (!hasDtrPunches(timeFields)) {
        return (
          <tr
            key={row.key}
            className="dtr-day-row dtr-pending-leave"
            title={`Pending leave: ${stage}`}
          >
            <td
              style={{
                ...styleObj,
                backgroundColor: tint,
                backgroundImage: hatch,
                boxShadow: 'inset 4px 0 0 #f9a825',
                position: 'relative',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <div style={{ fontSize: '10px' }}>{dayNum}</div>
            </td>
            <td
              colSpan={6}
              style={{
                ...styleObj,
                backgroundColor: tint,
                backgroundImage: hatch,
                textAlign: 'center',
                verticalAlign: 'middle',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <span style={dtrWmSpanStyle}>{label}</span>
            </td>
          </tr>
        );
      }
      // Rows with punches keep their times clear: just tint and a tooltip naming the pending leave.
      const cells = React.Children.toArray(row.props.children).map((cell, ci) => {
        if (!React.isValidElement(cell) || cell.type !== 'td') return cell;
        const style = {
          ...cell.props.style,
          backgroundColor: tint,
          backgroundImage: hatch,
          ...(ci === 0 ? { boxShadow: 'inset 4px 0 0 #f9a825' } : null),
        };
        return React.cloneElement(cell, { style });
      });
      return React.cloneElement(
        row,
        {
          className: `${row.props.className || ''} dtr-pending-leave no-print-fill`.trim(),
          title: `${label}\n${stage}`,
        },
        cells,
      );
    });
  };

  const renderTableRows = (styleObj, rowKeyPrefix, totals = null) =>
    decoratePendingLeaveRows(
      renderTableRowsBase(styleObj, rowKeyPrefix, totals),
      styleObj,
    );

  // `totals.minutes` collects the late + undertime shown on each day row.
  const renderTableRowsBase = (styleObj, rowKeyPrefix, totals = null) =>
    Array.from({ length: daysInSelectedMonth }, (_, i) => {
      const dayNum = i + 1;
      const day = dayNum.toString().padStart(2, '0');
      const dayLabel = String(dayNum);
      const outsideRange =
        hasDataRange &&
        ((Number.isFinite(rangeFrom) && dayNum < rangeFrom) ||
          (Number.isFinite(rangeTo) && dayNum > rangeTo));
      const expectedYmd = expectedYmdForDay(
        day,
        startDate,
        selectedYear,
        selectedMonth,
      );
      const record = outsideRange
        ? undefined
        : records.find((r) =>
            expectedYmd
              ? toPhCalendarYmd(r?.date) === expectedYmd
              : r?.date && recordMatchesDay(r, day),
          );
      const fullDate = record?.date
        ? toPhCalendarYmd(record.date) || expectedYmd
        : expectedYmd;
      const dateIndicator = outsideRange ? null : getDateIndicator(fullDate);

      // Partial-day suspension OR partial-day holiday ("from 1:00 PM").
      const isPartialSuspensionRow =
        (dateIndicator?.type === 'suspension' ||
          dateIndicator?.type === 'holiday') &&
        dateIndicator?.suspensionType === 'partial_day';

      const isNotScheduledDay = (() => {
        if (isSpecialDtr) {
          const dayName = getDtrWeekdayName(fullDate);
          const dayOfficial = dayName ? officialTime?.[dayName] : null;
          if (isSpecialOfficialScheduled(dayOfficial, dtrType)) return false;
          const anySpecial = Object.values(officialTime || {}).some((row) =>
            isSpecialOfficialScheduled(row, dtrType),
          );
          if (anySpecial) return true;
        }
        return !isDtrDateScheduledByOfficialTime({
          record,
          officialTimesByDay: officialTime,
          fullDate,
        });
      })();
      const hasPeriodRecords =
        !outsideRange &&
        ((Array.isArray(records) && records.length > 0) ||
          Boolean(startDate && endDate));
      // Special DTRs only punch IN/OUT — map into the shared empty-punch helpers.
      const timeFields = isSpecialDtr
        ? {
            timeIN: record?.specialTimeIN,
            breaktimeIN: null,
            breaktimeOUT: null,
            timeOUT: record?.specialTimeOUT,
          }
        : {
            timeIN: record?.timeIN,
            breaktimeIN: record?.breaktimeIN,
            breaktimeOUT: record?.breaktimeOUT,
            timeOUT: record?.timeOUT,
          };
      const dayName = getDtrWeekdayName(fullDate);
      const suppressScheduleBanners = !isSpecialDtr && !hasScheduleForUser;
      const rowForStatus = {
        ...(record || {}),
        date: fullDate || record?.date,
        timeIN: timeFields.timeIN,
        breaktimeIN: timeFields.breaktimeIN,
        breaktimeOUT: timeFields.breaktimeOUT,
        timeOUT: timeFields.timeOUT,
      };
      const rowIsAbsent =
        !isSpecialDtr &&
        !suppressScheduleBanners &&
        !isPartialSuspensionRow &&
        isDtrAbsentRow({
          record: rowForStatus,
          dateIndicator,
          isNotScheduledDay,
          moduleType,
          hasPeriodRecords,
        });
      const halfUi =
        !isSpecialDtr && !dateIndicator && !rowIsAbsent
          ? getRowHalfDayUiStatus(rowForStatus, halfDayReviewByDate, moduleType)
          : null;
      const halfDayIndicator = halfUi ? getDtrHalfDayIndicator(halfUi) : null;
      const absentIndicator = rowIsAbsent ? getDtrAbsentIndicator() : null;
      // Display filter only. Punch times and late/undertime still use the
      // original calendar / absent / half-day facts above.
      const displayDateIndicator = visibleDtrDateIndicator(
        dateIndicator,
        indicatorVisibility,
      );
      const displayAbsent = isDtrIndicatorEnabled(indicatorVisibility, 'absent')
        ? absentIndicator
        : null;
      const displayHalf = (() => {
        if (!halfDayIndicator) return null;
        // "Not half day" was removed from the indicators panel — never paint it.
        if (halfDayIndicator.type === 'halfDayRejected') return null;
        return isDtrIndicatorEnabled(indicatorVisibility, 'halfDay')
          ? halfDayIndicator
          : null;
      })();
      const showPartialSuspension =
        isPartialSuspensionRow &&
        isDtrIndicatorEnabled(indicatorVisibility, dateIndicator.type);
      const indicator = showPartialSuspension
        ? null
        : resolveDtrRowIndicator(displayDateIndicator, {
            absentIndicator: displayAbsent,
            halfDayIndicator: displayHalf,
          });
      let rowTint = resolveDtrRowTint(displayDateIndicator, {
        absentIndicator: displayAbsent,
        halfDayIndicator: displayHalf,
        suggestedHalfDay:
          halfUi === 'suggested' ||
          Boolean(fullDate && suggestedHalfDayDatesSet.has(fullDate)),
      });
      if (showPartialSuspension) {
        rowTint =
          dateIndicator.type === 'holiday'
            ? 'rgba(237,108,2,0.07)'
            : 'rgba(211,47,47,0.06)';
      }
      const isNonWorkingDayRow =
        isDtrIndicatorEnabled(indicatorVisibility, 'nonWorkingDay') &&
        !isPartialSuspensionRow &&
        !suppressScheduleBanners &&
        isDtrNonWorkingDayRow({
          isNotScheduledDay,
          indicator: dateIndicator,
          timeFields,
          hasPeriodRecords,
          fullDate,
          dayName,
        });
      // Unscheduled weekday banners removed from indicators — never show them.
      const unscheduledWeekdayLabel = '';
      const nonWorkingRowTint =
        isNonWorkingDayRow || unscheduledWeekdayLabel
          ? 'rgba(128, 128, 128, 0.06)'
          : rowTint;
      // Marks the main indicator hides (other leave / holiday / suspension, half day,
      // Fill Sched reason) — small tags under the day number.
      const extraTags =
        outsideRange || isSpecialDtr
          ? []
          : buildExtraDayTags(fullDate, dateIndicator, record).slice(
              0,
              screenNotes ? 4 : 2,
            );

      // HOLIDAY / ON LEAVE / SUSPENSION banner only when the day has no punches.
      // If the employee punched that day, keep the time grid and note the mark
      // as a watermark — toggling indicators must never hide punch times.
      if (
        isDtrCalendarBannerRow(displayDateIndicator) &&
        !isPartialSuspensionRow &&
        !hasDtrPunches(timeFields)
      ) {
        return (
          <tr key={`${rowKeyPrefix}-${i}`} className="dtr-day-row">
            {renderDayNumberCell(dayLabel, styleObj, rowTint, null, extraTags)}
            <td
              colSpan={6}
              style={{
                ...styleObj,
                backgroundColor: rowTint,
                textAlign: 'center',
                verticalAlign: 'middle',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <span style={dtrWmSpanStyle}>{displayDateIndicator.label}</span>
            </td>
          </tr>
        );
      }
      if (isNonWorkingDayRow) {
        return (
          <tr key={`${rowKeyPrefix}-${i}`} className="dtr-day-row">
            <td
              style={{
                ...styleObj,
                backgroundColor: nonWorkingRowTint,
                position: 'relative',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <div style={{ fontSize: '10px' }}>{dayLabel}</div>
            </td>
            <td
              colSpan={6}
              style={{
                ...styleObj,
                backgroundColor: nonWorkingRowTint,
                textAlign: 'center',
                verticalAlign: 'middle',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <span style={dtrWmSpanStyle}>{DTR_NON_WORKING_DAY_LABEL}</span>
            </td>
          </tr>
        );
      }
      if (unscheduledWeekdayLabel) {
        return (
          <tr key={`${rowKeyPrefix}-${i}`} className="dtr-day-row">
            <td
              style={{
                ...styleObj,
                backgroundColor: nonWorkingRowTint,
                position: 'relative',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <div style={{ fontSize: '10px' }}>{dayLabel}</div>
            </td>
            <td
              colSpan={6}
              style={{
                ...styleObj,
                backgroundColor: nonWorkingRowTint,
                textAlign: 'center',
                verticalAlign: 'middle',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <span style={dtrWmSpanStyle}>{unscheduledWeekdayLabel}</span>
            </td>
          </tr>
        );
      }
      if (rowIsAbsent && displayAbsent) {
        return (
          <tr key={`${rowKeyPrefix}-${i}`} className="dtr-day-row">
            {renderDayNumberCell(dayLabel, styleObj, rowTint, null, extraTags)}
            <td
              colSpan={6}
              style={{
                ...styleObj,
                backgroundColor: rowTint,
                textAlign: 'center',
                verticalAlign: 'middle',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <span style={dtrWmSpanStyle}>{DTR_ABSENT_LABEL}</span>
            </td>
          </tr>
        );
      }

      // Honorarium / Service Credits / Overtime: specialTimeIN/OUT + hours/minutes.
      if (isSpecialDtr) {
        // These sit in the same Late / U-time columns, so the deductions toggle
        // blanks them as well — the columns themselves always stay.
        const showDeductionValues = showDeductions !== false;
        const hoursVal =
          showDeductionValues &&
          record?.hours != null &&
          record.hours !== ''
            ? String(record.hours)
            : '';
        const minutesVal =
          showDeductionValues &&
          record?.minutes != null &&
          record.minutes !== ''
            ? String(record.minutes)
            : '';
        const cellIndicator = showPartialSuspension ? null : indicator;
        const partialSuspLabel = showPartialSuspension
          ? dateIndicator.label
          : null;
        const rowHasAnyPunch =
          !dtrRawEmpty(record?.specialTimeIN) || !dtrRawEmpty(record?.specialTimeOUT);
        return (
          <tr key={`${rowKeyPrefix}-${i}`} className="dtr-day-row">
            {renderDayNumberCell(dayLabel, styleObj, rowTint, partialSuspLabel)}
            {renderDtrAmPmWatermarkCell(
              record?.specialTimeIN,
              formatTime(record?.specialTimeIN || ''),
              rowTint,
              cellIndicator,
              `${rowKeyPrefix}-${i}-0`,
              styleObj,
              0,
              rowHasAnyPunch,
            )}
            {renderDtrAmPmWatermarkCell(
              null,
              '',
              rowTint,
              cellIndicator,
              `${rowKeyPrefix}-${i}-1`,
              styleObj,
              1,
              rowHasAnyPunch,
            )}
            {renderDtrAmPmWatermarkCell(
              null,
              '',
              rowTint,
              cellIndicator,
              `${rowKeyPrefix}-${i}-2`,
              styleObj,
              2,
              rowHasAnyPunch,
            )}
            {renderDtrAmPmWatermarkCell(
              record?.specialTimeOUT,
              formatTime(record?.specialTimeOUT || ''),
              rowTint,
              cellIndicator,
              `${rowKeyPrefix}-${i}-3`,
              styleObj,
              3,
              rowHasAnyPunch,
            )}
            <td
              style={{
                ...styleObj,
                backgroundColor: rowTint,
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <span>{hoursVal}</span>
            </td>
            <td
              style={{
                ...styleObj,
                backgroundColor: rowTint,
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              <span>{minutesVal}</span>
            </td>
          </tr>
        );
      }

      const cellIndicator = showPartialSuspension ? null : indicator;
      const partialSuspLabel = showPartialSuspension
        ? `${dateIndicator.type === 'holiday' ? 'HOL' : 'SUSP'} ${formatSuspensionEffectiveTime(dateIndicator.effectiveTime)}`
        : null;
      const rowHasAnyPunch = [
        record?.timeIN,
        record?.breaktimeIN,
        record?.breaktimeOUT,
        record?.timeOUT,
      ].some((v) => !dtrRawEmpty(v));
      const savedComputed = outsideRange ? undefined : computedLateByDate[fullDate];
      // Missing-break 1:00 follows the shared setting (Non-Teaching only).
      // HR-reviewed half days keep the reviewed values untouched.
      const reviewStatus = halfDayReviewByDate?.[fullDate]?.status;
      const computed =
        moduleType === MODULE_TYPES.NON_TEACHING &&
        reviewStatus !== HALF_DAY_STATUS.APPROVED &&
        reviewStatus !== HALF_DAY_STATUS.REJECTED
          ? alignComputedWithBreakDeduction(
              savedComputed,
              record,
              officialTime?.[getDtrWeekdayName(fullDate)],
              includeBreakDeduction !== false,
            )
          : savedComputed;
      const isExcludedDay =
        rowIsAbsent ||
        ((dateIndicator?.type === 'holiday' ||
          dateIndicator?.type === 'suspension') &&
          !isPartialSuspensionRow) ||
        dateIndicator?.type === 'leave';
      const hasIncompletePunch = Boolean(
        record &&
        ((dtrRawEmpty(record?.timeIN) && !dtrRawEmpty(record?.timeOUT)) ||
          (!dtrRawEmpty(record?.timeIN) && dtrRawEmpty(record?.timeOUT))),
      );
      const isPendingHalfDay = isDtrHalfDayLateUndertimePending({
        record,
        fullDate,
        reviewByDate: halfDayReviewByDate,
        moduleType,
      });
      const { lateDisplay, undertimeDisplay } = resolveDtrLateUndertimeDisplay({
        computed,
        record,
        isExcludedDay,
        hasIncompletePunch,
        isNotScheduledDay,
        isPendingHalfDay,
      });
      // Hiding deductions blanks the values only. The Late / U-time columns,
      // their headers, and every punch time stay exactly as they print, so the
      // grid never shifts and the anti-tamper restore still has its anchors.
      const showDeductionValues = showDeductions !== false;
      if (totals) {
        totals.minutes +=
          dtrDurationToMinutes(lateDisplay) +
          dtrDurationToMinutes(undertimeDisplay);
      }
      const lateCellValue = showDeductionValues ? lateDisplay : '';
      const undertimeCellValue = showDeductionValues ? undertimeDisplay : '';
      // A full-day leave / holiday / suspension note is written once, in the
      // Late / U-time cells (blank on those days) — not behind every punch.
      const rowNote =
        cellIndicator?.label &&
        (cellIndicator.type === 'leave' ||
          ((cellIndicator.type === 'holiday' || cellIndicator.type === 'suspension') &&
            cellIndicator.suspensionType !== 'partial_day')) &&
        !lateCellValue &&
        !undertimeCellValue
          ? cellIndicator.label
          : null;
      const timeCellIndicator = rowNote ? null : cellIndicator;
      return (
        <tr key={`${rowKeyPrefix}-${i}`} className="dtr-day-row">
          {renderDayNumberCell(dayLabel, styleObj, rowTint, partialSuspLabel, extraTags)}
          {renderDtrAmPmWatermarkCell(
            record?.timeIN,
            formatTime(record?.timeIN || ''),
            rowTint,
            timeCellIndicator,
            `${rowKeyPrefix}-${i}-0`,
            styleObj,
            0,
            rowHasAnyPunch,
          )}
          {renderDtrAmPmWatermarkCell(
            record?.breaktimeIN,
            formatTime(record?.breaktimeIN || ''),
            rowTint,
            timeCellIndicator,
            `${rowKeyPrefix}-${i}-1`,
            styleObj,
            1,
            rowHasAnyPunch,
          )}
          {renderDtrAmPmWatermarkCell(
            record?.breaktimeOUT,
            formatTime(record?.breaktimeOUT || ''),
            rowTint,
            timeCellIndicator,
            `${rowKeyPrefix}-${i}-2`,
            styleObj,
            2,
            rowHasAnyPunch,
          )}
          {renderDtrAmPmWatermarkCell(
            record?.timeOUT,
            formatTime(record?.timeOUT || ''),
            rowTint,
            timeCellIndicator,
            `${rowKeyPrefix}-${i}-3`,
            styleObj,
            3,
            rowHasAnyPunch,
          )}
          {rowNote ? (
            <td
              colSpan={2}
              style={{
                ...styleObj,
                backgroundColor: rowTint,
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            >
              {/* ~17 characters fit at the normal size; longer labels shrink to stay on one line. */}
              <span style={{ ...dtrWmSpanStyle, fontSize: `${Math.min(8.5, (8.5 * 17) / rowNote.length)}px` }}>
                {rowNote}
              </span>
            </td>
          ) : (
            <>
              <td
                style={{
                  ...styleObj,
                  backgroundColor: rowTint,
                  WebkitPrintColorAdjust: 'exact',
                  printColorAdjust: 'exact',
                }}
              >
                <span className="dtr-computed-late">{lateCellValue}</span>
              </td>
              <td
                style={{
                  ...styleObj,
                  backgroundColor: rowTint,
                  WebkitPrintColorAdjust: 'exact',
                  printColorAdjust: 'exact',
                }}
              >
                <span className="dtr-computed-undertime">{undertimeCellValue}</span>
              </td>
            </>
          )}
        </tr>
      );
    });

  // Regular DTR only — special DTRs use the last columns for hours worked.
  const showDeductionTotal = !isSpecialDtr;
  const officialMinutesPerDay =
    deductionDayHours > 0
      ? deductionDayHours * 60
      : resolveOfficialMinutesPerDay(officialTime);

  /**
   * Combined late + undertime for the period, right under the last day:
   * label | total H:MM | day conversion (employee's official work day) under
   * the Late / U-time columns. Blanked (row kept) when deductions are hidden.
   */
  const renderDeductionTotalRow = (styleObj, totalMinutes, rowKey) => {
    if (!showDeductionTotal) return null;
    // Blank (not "0:00" / "0 mins") when there is nothing to deduct.
    const showDeductionValues =
      showDeductions !== false && Number(totalMinutes) > 0;
    const cell = { ...styleObj, fontWeight: 700 };
    return (
      <tr key={rowKey} className="dtr-day-row dtr-total-row">
        <td colSpan={3} style={cell}>
          TOTAL LATE &amp; U-TIME
        </td>
        <td colSpan={2} style={cell}>
          <span className="dtr-computed-total">
            {showDeductionValues ? formatDtrTotalHhMm(totalMinutes) : ''}
          </span>
        </td>
        <td colSpan={2} style={{ ...cell, fontSize: '9px' }}>
          <span className="dtr-computed-total-days">
            {showDeductionValues
              ? formatDtrTotalAsDays(totalMinutes, officialMinutesPerDay)
              : ''}
          </span>
        </td>
      </tr>
    );
  };

  // The total row's height comes out of the footer's blank gaps (16px =
  // 4 + 4 + 8), so a 31-day month still fits the page at 1:1.
  const footerGap = (px, give) =>
    `${showDeductionTotal ? px - give : px}px`;

  const renderTableFooter = () => (
    <tr className="dtr-footer-row">
      <td colSpan="7" style={{ padding: '10px 6px 8px 6px' }}>
        <hr
          style={{ borderTop: '2px solid black', width: '100%', margin: 0 }}
        />
        <p
          style={{
            textAlign: 'justify',
            fontSize: '11px',
            lineHeight: '1.45',
            fontFamily: 'Times New Roman,serif',
            margin: '10px 0 0 0',
          }}
        >
          I CERTIFY on my honor that the above is a true and correct report of
          the hours of work performed, record of which was made daily at the
          time of arrival and at the time of departure from office.
        </p>
        <div
          style={{
            width: '55%',
            marginLeft: 'auto',
            textAlign: 'center',
            marginTop: footerGap(22, 4),
          }}
        >
          <hr style={{ borderTop: '1px solid black', margin: 0 }} />
          <p
            style={{
              fontSize: '11px',
              fontFamily: 'Times New Roman,serif',
              margin: '6px 0 0 0',
            }}
          >
            Signature
          </p>
        </div>
        <div style={{ width: '100%', marginTop: footerGap(18, 4) }}>
          <hr
            style={{ borderTop: '1px solid black', width: '100%', margin: 0 }}
          />
          <hr
            style={{
              borderTop: '1px solid black',
              width: '100%',
              margin: '3px 0 0 0',
            }}
          />
          <p
            style={{
              fontSize: '10px',
              fontFamily: 'Arial, serif',
              margin: '10px 0 0 0',
              textAlign: 'center',
            }}
          >
            Verified as to prescribed office hours.
          </p>
        </div>
        <div
          style={{
            width: '55%',
            marginLeft: 'auto',
            marginTop: footerGap(28, DTR_TOTAL_ROW_PX - 8),
            textAlign: 'center',
          }}
        >
          <hr style={{ borderTop: '1px solid black', margin: 0 }} />
          <p
            style={{
              fontSize: '9px',
              fontFamily: 'Times New Roman,serif',
              margin: '6px 0 0 0',
            }}
          >
            In-Charge
          </p>
          <p
            style={{
              fontSize: '9px',
              fontFamily: 'Arial,serif',
              margin: '2px 0 0 0',
            }}
          >
            (Signature Over Printed Name)
          </p>
        </div>
      </td>
    </tr>
  );

  const pageWidth = `${DTR_PRINTABLE_WIDTH_MM}mm`;
  const pageHeight = `${DTR_PRINTABLE_HEIGHT_MM}mm`;
  const sheetWidth = `${DTR_SHEET_WIDTH_MM}mm`;

  return (
    <div
      className={`dtr-page ${className}`}
      style={{
        display: 'flex',
        alignItems: 'stretch',
        width: pageWidth,
        minWidth: pageWidth,
        height: pageHeight,
        minHeight: pageHeight,
        margin: '0 auto',
        backgroundColor: 'white',
        boxSizing: 'border-box',
      }}
    >
      {[0, 1].flatMap((tableIdx) => {
        const totals = { minutes: 0 };
        const dayRows = renderTableRows(
          cellStyle,
          `${keyPrefix}${tableIdx}`,
          totals,
        );
        const sheet = (
          <div
            key={`sheet-${tableIdx}`}
            className="dtr-sheet"
            style={{
              flex: `0 0 ${sheetWidth}`,
              width: sheetWidth,
              minWidth: sheetWidth,
              height: pageHeight,
              boxSizing: 'border-box',
            }}
          >
            <table
              className="dtr-table"
              style={{
                border: 'none',
                borderCollapse: 'collapse',
                width: '100%',
                height: '100%',
                tableLayout: 'fixed',
              }}
            >
              {buildDtrColgroup(needsWideDayCol)}
              {renderHeader()}
              <tbody className="dtr-body">
                {dayRows}
                {renderDeductionTotalRow(
                  cellStyle,
                  totals.minutes,
                  `${keyPrefix}${tableIdx}-total`,
                )}
              </tbody>
              <tfoot className="dtr-footer">{renderTableFooter()}</tfoot>
            </table>
          </div>
        );
        if (tableIdx === 0) return [sheet];
        return [
          <div
            key="dtr-cut-gap"
            className="dtr-cut-gap"
            aria-hidden="true"
            style={{
              flex: `0 0 ${DTR_CUT_GAP_MM}mm`,
              width: `${DTR_CUT_GAP_MM}mm`,
              minWidth: `${DTR_CUT_GAP_MM}mm`,
              height: pageHeight,
            }}
          />,
          sheet,
        ];
      })}
    </div>
  );
}
