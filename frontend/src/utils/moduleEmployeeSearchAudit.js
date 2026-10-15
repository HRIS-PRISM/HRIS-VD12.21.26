import axios from 'axios';
import API_BASE_URL from '../apiConfig';

/** Stored as table_name; AuditLogs formats to ATTENDANCE_MODULE_(…). */
export const ATTENDANCE_AUDIT_MODULES = {
  NON_TEACHING: 'Attendance Module (Non-Teaching)',
  FACULTY_DESIGNATED: 'Attendance Module (Faculty Designated)',
  FACULTY_30HRS: 'Attendance Module (Faculty 30 hrs)',
  MODIFICATION: 'Attendance Modification',
  STATE: 'Attendance State',
  DTR_OVERALL: 'Daily Time Record (Overall)',
  DTR_SUPERVISOR: 'Daily Time Record (Supervisor)',
  OFFICIAL_TIME: 'Official Time',
};

const HALF_DAY_COMPUTATION_LABELS = {
  NON_TEACHING: 'Non-Teaching',
  DESIGNATED_40HRS: 'Faculty Designated',
  FACULTY_30HRS: 'Faculty 30hrs',
};

export function buildAuditPeriodLabel({
  selectedMonth,
  monthNames,
  selectedYear,
  startDate,
  endDate,
}) {
  if (
    selectedMonth != null &&
    Array.isArray(monthNames) &&
    monthNames[selectedMonth]
  ) {
    return `${monthNames[selectedMonth]} ${selectedYear ?? ''}`.trim();
  }
  if (startDate && endDate) return `${startDate} – ${endDate}`;
  return null;
}

export function employeeDisplayName(emp) {
  if (!emp) return '';
  const full = String(emp.fullName || '').trim();
  if (full) return full;
  return `${emp.firstName || ''} ${emp.lastName || ''}`.replace(/\s+/g, ' ').trim();
}

/**
 * Log employee picker selection in a specific HRIS module (not on every keystroke).
 */
export function logModuleEmployeeSearch({
  module,
  action = 'Select employee',
  targetEmployeeNumber,
  targetName,
  searchQuery,
  periodLabel,
}) {
  if (!module || !targetEmployeeNumber) return;

  const token = localStorage.getItem('token');
  if (!token) return;

  axios
    .post(
      `${API_BASE_URL}/users/module-employee-search-audit`,
      {
        module,
        action,
        targetEmployeeNumber: String(targetEmployeeNumber),
        targetName: targetName || null,
        searchQuery: searchQuery || null,
        periodLabel: periodLabel || null,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      },
    )
    .catch(() => {});
}

/** One audit when attendance module Search Records finishes (tardiness / month grid). */
export function logAttendanceModuleAction({
  module,
  auditButton,
  targetEmployeeNumber,
  targetEmployeeName,
  periodStart,
  periodEnd,
  monthLabel,
  searchQuery,
  daysCalculated,
  totalLate,
  halfDayDate,
  halfDayStatus,
  computationModuleType,
  renderedTotal,
  tardinessTotal,
  halfDayNote,
  deductionSource,
  targetUsername,
  auditEvent,
  recordsCount,
  rowsChanged,
  changesSummary,
  saveRemarks,
  viewType,
  fillRemarks,
  auditSource,
  dtrOptions,
}) {
  if (!module || !auditButton || !targetEmployeeNumber) return;

  const token = localStorage.getItem('token');
  if (!token) return;

  axios
    .post(
      `${API_BASE_URL}/attendance/api/module-search-audit`,
      {
        module,
        auditButton,
        targetEmployeeNumber: String(targetEmployeeNumber),
        targetEmployeeName: targetEmployeeName || null,
        targetUsername: targetUsername || null,
        periodStart: periodStart || null,
        periodEnd: periodEnd || null,
        monthLabel: monthLabel || null,
        searchQuery: searchQuery || null,
        daysCalculated: daysCalculated ?? null,
        totalLate: totalLate ?? null,
        halfDayDate: halfDayDate || null,
        halfDayStatus: halfDayStatus || null,
        computationModuleType: computationModuleType || null,
        renderedTotal: renderedTotal || null,
        tardinessTotal: tardinessTotal || null,
        halfDayNote: halfDayNote || null,
        deductionSource: deductionSource || null,
        auditEvent: auditEvent || null,
        recordsCount: recordsCount ?? null,
        rowsChanged: rowsChanged ?? null,
        changesSummary: changesSummary || null,
        saveRemarks: saveRemarks || null,
        viewType: viewType || null,
        fillRemarks: fillRemarks || null,
        auditSource: auditSource || null,
        dtrOptions: dtrOptions || null,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      },
    )
    .catch(() => {});
}

/** Audit half-day approve/reject with module and computation type. */
export function logAttendanceHalfDayReview({
  module,
  entry,
  computationModuleType,
  targetEmployeeNumber,
  targetUsername,
  periodStart,
  periodEnd,
}) {
  if (!module || !entry || !targetEmployeeNumber || !computationModuleType) return;

  const status = String(entry.status || '').toLowerCase();
  // Approving / rejecting changes the half day's status → an UPDATE
  // (the description says "Approved the half day on …" / "Rejected …").
  if (status !== 'approved' && status !== 'rejected') return;
  const auditButton = 'Updated half-day status';

  const isApproved = status === 'approved';
  const tardiness = isApproved
    ? null
    : entry.hrTardinessTotal ?? entry.hrTardinessRegular ?? null;
  const deductionSource =
    entry.deductionSource ||
    (isApproved ? 'earnings' : status === 'rejected' ? 'attendance' : null);

  const username = String(targetUsername || '').trim();

  logAttendanceModuleAction({
    module,
    auditButton,
    targetEmployeeNumber,
    targetEmployeeName: username || null,
    targetUsername: username || null,
    periodStart,
    periodEnd,
    auditEvent: 'half_day_review',
    halfDayDate: entry.date ? String(entry.date).slice(0, 10) : null,
    halfDayStatus: status || null,
    computationModuleType,
    renderedTotal: entry.renderedTotal ?? null,
    tardinessTotal: tardiness,
    halfDayNote: entry.note?.trim() || null,
    deductionSource,
  });
}

export function halfDayComputationLabel(computationModuleType) {
  return (
    HALF_DAY_COMPUTATION_LABELS[computationModuleType] ||
    computationModuleType ||
    ''
  );
}

/** After employee + period load in Attendance Modification. */
export function logAttendanceModificationView({
  targetEmployeeNumber,
  targetUsername,
  periodStart,
  periodEnd,
  monthLabel,
  recordsCount,
  viewType = 'records',
  auditSource,
}) {
  logAttendanceModuleAction({
    module: ATTENDANCE_AUDIT_MODULES.MODIFICATION,
    auditSource: auditSource || null,
    auditButton:
      viewType === 'full_month' ? 'Viewed full-month attendance records' : 'Viewed attendance records',
    targetEmployeeNumber,
    targetUsername: targetUsername || null,
    targetEmployeeName: targetUsername || null,
    periodStart,
    periodEnd,
    monthLabel,
    auditEvent: 'modification_view',
    recordsCount: recordsCount ?? 0,
    viewType,
  });
}

/** After saving attendance edits in Attendance Modification. */
export function logAttendanceModificationSave({
  targetEmployeeNumber,
  targetUsername,
  periodStart,
  periodEnd,
  monthLabel,
  rowsChanged,
  changesSummary,
  saveRemarks,
  fillRemarks,
  viewType = 'records',
  auditSource,
}) {
  logAttendanceModuleAction({
    module: ATTENDANCE_AUDIT_MODULES.MODIFICATION,
    auditButton: 'Updated attendance records',
    fillRemarks: fillRemarks || null,
    auditSource: auditSource || null,
    targetEmployeeNumber,
    targetUsername: targetUsername || null,
    targetEmployeeName: targetUsername || null,
    periodStart,
    periodEnd,
    monthLabel,
    auditEvent: 'modification_save',
    rowsChanged: rowsChanged ?? 0,
    changesSummary: changesSummary || null,
    saveRemarks: saveRemarks || null,
    viewType,
  });
}

/**
 * Attendance State: an employee's punches were viewed — on screen (Search),
 * printed (print dialog opened) or downloaded as Excel. viewType: 'screen' | 'print' | 'excel'.
 */
export function logAttendanceStateView({
  targetEmployeeNumber,
  targetUsername,
  periodStart,
  periodEnd,
  monthLabel,
  recordsCount,
  viewType = 'screen',
}) {
  logAttendanceModuleAction({
    module: ATTENDANCE_AUDIT_MODULES.STATE,
    auditButton:
      { print: 'Printed punch records', excel: 'Downloaded punch records' }[viewType] ||
      'Viewed punch records',
    viewType,
    targetEmployeeNumber,
    targetUsername: targetUsername || null,
    targetEmployeeName: targetUsername || null,
    periodStart,
    periodEnd,
    monthLabel,
    auditEvent: 'state_view',
    recordsCount: recordsCount ?? 0,
  });
}

/**
 * After admin corrects a raw punch status in Attendance State.
 * Not used by Attendance State any more — PATCH /attendance-record-state logs the
 * change itself (with the punch time and before → after status); calling this too
 * wrote a second entry for the same change.
 */
export function logAttendanceStateChange({
  targetEmployeeNumber,
  targetUsername,
  periodStart,
  periodEnd,
  monthLabel,
  punchDate,
  punchTime,
  previousState,
  newState,
}) {
  const prev = previousState ?? '?';
  const next = newState ?? '?';
  logAttendanceModuleAction({
    module: ATTENDANCE_AUDIT_MODULES.STATE,
    auditButton: 'Updated punch status',
    targetEmployeeNumber,
    targetUsername: targetUsername || null,
    targetEmployeeName: targetUsername || null,
    periodStart,
    periodEnd,
    monthLabel,
    auditEvent: 'state_status_change',
    changesSummary: `${punchDate || ''} ${punchTime || ''}: state ${prev} → ${next}`.trim(),
  });
}

/** Self-service record pages — keys accepted by POST /attendance/api/own-record-audit. */
export const OWN_RECORD_PAGES = {
  ATTENDANCE_RECORDS: 'attendance-records',
  DTR_REGULAR: 'dtr-regular',
  DTR_HONORARIUM: 'dtr-honorarium',
  DTR_OVERTIME: 'dtr-overtime',
  DTR_SERVICE_CREDITS: 'dtr-service-credits',
};

/**
 * View / print / download on a self-service record page, logged as "Viewed own …",
 * "Printed own …" or "Downloaded own …"; the server adds the caller's role and
 * file format as details.
 * @param {{ page: string, action: 'view'|'print'|'download', personID: string,
 *   periodStart?: string, periodEnd?: string, recordsCount?: number, format?: 'pdf'|'excel' }} entry
 */
export function logOwnRecordAction({ page, action, personID, periodStart, periodEnd, recordsCount, format }) {
  if (!page || !action || !personID) return;

  const token = localStorage.getItem('token');
  if (!token) return;

  axios
    .post(
      `${API_BASE_URL}/attendance/api/own-record-audit`,
      {
        page,
        action,
        personID: String(personID),
        periodStart: periodStart || null,
        periodEnd: periodEnd || null,
        recordsCount: recordsCount ?? null,
        format: format || null,
      },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      },
    )
    .catch(() => {});
}

/** After Search in Daily Time Record (Overall) — single employee. */
export function logDtrOverallSearch({
  targetEmployeeNumber,
  targetUsername,
  periodStart,
  periodEnd,
  monthLabel,
  recordsCount,
  // Daily Time Record (Supervisor) runs the same page
  module = ATTENDANCE_AUDIT_MODULES.DTR_OVERALL,
}) {
  logAttendanceModuleAction({
    module,
    auditButton: 'Viewed DTR',
    targetEmployeeNumber,
    targetUsername: targetUsername || null,
    targetEmployeeName: targetUsername || null,
    periodStart,
    periodEnd,
    monthLabel,
    auditEvent: 'dtr_overall_search',
    // null = not counted (all-employees search) — shown as no count, not "0"
    recordsCount: recordsCount ?? null,
  });
}

/** Official Time — employee search completed (schedule loaded). */
export function logOfficialTimeSearch({
  targetEmployeeNumber,
  targetName,
  scheduleCount,
  hadExisting,
  auditSource,
}) {
  logAttendanceModuleAction({
    module: ATTENDANCE_AUDIT_MODULES.OFFICIAL_TIME,
    auditSource: auditSource || null,
    auditButton: 'Viewed official time',
    targetEmployeeNumber,
    targetUsername: targetName || null,
    targetEmployeeName: targetName || null,
    auditEvent: 'official_time_search',
    recordsCount: scheduleCount ?? 0,
    changesSummary: hadExisting
      ? `${scheduleCount ?? 0} schedule(s) found`
      : 'No saved schedule',
  });
}

// Official Time add / edit / delete are audited by the backend routes themselves,
// with the per-day before → after times (routes/officialtime.js).
