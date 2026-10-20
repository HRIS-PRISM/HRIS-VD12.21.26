import { auditOutputKind } from './auditSentence';

/**
 * Shared row filtering / action grouping for the Audit Trail and Admin Action Trail pages.
 */

/** Home dashboard chart APIs — not real module visits; hide from audit trail. */
const DASHBOARD_BACKGROUND_VIEW_TABLES = new Set([
  'dashboard_stats',
  'attendance_overview',
  'department_distribution',
  'leave_stats',
  'recent_activities',
  'payroll_summary',
  'monthly_attendance',
  'employee_growth',
  'employee_stats',
]);

export const shouldShowAuditLogEntry = (log) => {
  const table = String(log?.table_name || '').toLowerCase();
  if (table === 'leave_transaction') return false;
  const action = String(log?.action || '').toLowerCase();
  if (action === 'view' && DASHBOARD_BACKGROUND_VIEW_TABLES.has(table)) {
    return false;
  }
  // Payroll JO loading time in / out (a read sent as POST) — older entries
  // were captured as "Created Attendance › Attendance Records"
  if (table === 'attendance › attendance records' && action.startsWith('created')) {
    return false;
  }
  // Autocomplete typing against users API — not a real module action
  if (table === 'users' && action.includes('search')) {
    return false;
  }
  // Calendar data fetches (holidays / leaves / suspensions) — not user actions
  if (
    (table === 'holidays' || table === 'suspensions' || table === 'leaves') &&
    action === 'view'
  ) {
    return false;
  }
  // Legacy attendance module fetch without button details (new entries carry a button)
  if (
    table.includes('attendance module') &&
    action.includes('viewed attendance records')
  ) {
    const details = log?.details_json;
    let parsed = null;
    if (details) {
      try {
        parsed = typeof details === 'object' ? details : JSON.parse(details);
      } catch {
        parsed = null;
      }
    }
    if (!parsed?.button) return false;
  }
  // Background overall row lookup (Non-Teaching / DTR persist) — not Summary search
  if (
    (table === 'attendance summary' || table.includes('attendance_summary')) &&
    action.includes('search overall attendance record')
  ) {
    const details = log?.details_json;
    if (!details) return false;
    try {
      const parsed =
        typeof details === 'object' ? details : JSON.parse(details);
      if (!parsed?.button) return false;
    } catch {
      return false;
    }
  }
  // Legacy per-day device auto-save rows (replaced by one audit per fetch)
  if (
    table === 'attendance device' &&
    (action.includes('auto-saved') || action.includes('auto-updated'))
  ) {
    const details = log?.details_json;
    if (!details) return false;
    try {
      const parsed =
        typeof details === 'object' ? details : JSON.parse(details);
      if (!parsed?.button) return false;
    } catch {
      return false;
    }
  }
  // Legacy Official Time API audits (replaced by button audits from Official Time UI)
  if (table.includes('official time') || table.includes('official_time')) {
    const details = log?.details_json;
    let parsed = null;
    if (details) {
      try {
        parsed = typeof details === 'object' ? details : JSON.parse(details);
      } catch {
        parsed = null;
      }
    }
    if (!parsed?.button) {
      if (
        action === 'view' ||
        action.includes('add official') ||
        action.includes('edit official')
      ) {
        return false;
      }
    }
  }
  // Incidental official-time GET while typing in DTR / other modules (not Official Time UI)
  if (
    (table.includes('official time') || table.includes('official_time')) &&
    action === 'view'
  ) {
    const details = log?.details_json;
    let parsed = null;
    if (details) {
      try {
        parsed = typeof details === 'object' ? details : JSON.parse(details);
      } catch {
        parsed = null;
      }
    }
    if (parsed?.source === 'view-db') return false;
    const targetEmp = String(
      parsed?.employeeID ||
        log?.targetEmployeeNumber ||
        '',
    ).trim();
    if (targetEmp.length > 0 && targetEmp.length < 6) return false;
  }
  // Legacy Attendance State search (replaced by Fetch Records button audit)
  if (table.includes('attendance state') && action.includes('searched attendance record state')) {
    const details = log?.details_json;
    let parsed = null;
    if (details) {
      try {
        parsed = typeof details === 'object' ? details : JSON.parse(details);
      } catch {
        parsed = null;
      }
    }
    if (!parsed?.button) return false;
  }
  // Legacy per-row Attendance Modification saves (replaced by one save audit)
  if (table.includes('attendance modification')) {
    const details = log?.details_json;
    let parsed = null;
    if (details) {
      try {
        parsed = typeof details === 'object' ? details : JSON.parse(details);
      } catch {
        parsed = null;
      }
    }
    if (!parsed?.button) return false;
  }
  return true;
};

export const ACTION_MAP = {
  // Security events first so "Failed login: …" is not read as another action
  'ACCESS DENIED': ['ACCESS DENIED'],
  // Confidential password dialogs, passed or failed
  AUTHORIZATION: ['CONFIDENTIAL PASSWORD'],
  'LOGIN / LOGOUT': ['LOGIN', 'LOGGED IN', 'LOGGED OUT', 'VERIFICATION CODE'],
  DELETED: ['DELETE', 'REMOVE', 'DESTROY'],
  REVERSED: ['RESTORE', 'REVERS'],
  DEDUCTED: ['DEDUCT', 'TARDINESS'],
  'ASSIGNED LEAVE': ['ASSIGN'],
  TEVL: ['TEVL'],
  'VL BALANCE': ['VL BALANCE'],
  UPDATE: ['UPDATE', 'EDIT', 'MODIFY', 'CHANGE', 'TURNED ON', 'TURNED OFF'],
  // After UPDATE so "Updated DTR print status" stays an update
  PRINTED: ['PRINT'],
  DOWNLOADED: ['DOWNLOAD', 'EXPORT'],
  VIEW: ['VIEW', 'OPEN', 'READ'],
  CREATE: ['ADD', 'INSERT', 'CREATE', 'REGISTER'],
  APPROVED: ['APPROVE'],
  APPLIED: ['APPLIED'],
  REJECTED: ['REJECT'],
  SUBMITTED: ['SUBMIT', 'SAVED'],
};

export const normalizeAction = (action) => {
  if (typeof action !== 'string') return null;
  const normalized = action.trim().toUpperCase();
  if (!normalized) return null;

  for (const [mainAction, keywords] of Object.entries(ACTION_MAP)) {
    if (keywords.some((keyword) => normalized.includes(keyword))) {
      return mainAction;
    }
  }

  return null;
};

/** Action group for the filter — prints / downloads stored as a VIEW count as PRINTED / DOWNLOADED. */
export const auditActionGroup = (log) => {
  const kind = auditOutputKind(log);
  if (kind === 'print') return 'PRINTED';
  if (kind === 'download') return 'DOWNLOADED';
  return normalizeAction(log?.action);
};
