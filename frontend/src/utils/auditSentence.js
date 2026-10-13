import {
  formatDashboardModuleName,
  getDashboardActionVerb,
  getDashboardAuditChanges,
  getDashboardAuditOperation,
} from './dashboardAuditFormat';

/**
 * Audit row helpers shared by Audit Logs and Admin Action Trail.
 *
 * buildAuditDescription(log) → what was done + labelled details (Description column)
 *   { text: 'Updated attendance records', meta: [{ label: 'Period', value: 'October 2026' }] }
 * extractAuditChanges(log) → the before/after values (Changes column)
 *   [{ date: 'Oct 1, 2026', field: 'Time IN', before: '6:58 AM', after: '6:40 AM' }]
 */

const parseDetails = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
};

/** '06:58:00 AM' / '06:58 AM' / '18:40:00' → '6:58 AM' / '6:40 PM' */
const fmtTime = (h, m, ampm) => {
  let hour = parseInt(h, 10);
  let suffix = ampm ? ampm.toUpperCase() : null;
  if (!suffix) {
    suffix = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12 || 12;
  }
  return `${hour}:${m} ${suffix}`;
};

/** '2026-10-01' → 'Oct 1, 2026' */
const fmtDate = (y, m, d) =>
  new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

/** Prettify every ISO date and clock time inside free text. */
export const prettifyAuditText = (text) =>
  String(text ?? '')
    .replace(/\b(\d{4})-(\d{2})-(\d{2})(?:T[\d:.]+Z?)?\b/g, (_, y, m, d) =>
      fmtDate(y, m, d),
    )
    .replace(
      /\b(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(AM|PM))?\b/gi,
      (_, h, m, ap) => fmtTime(h, m, ap),
    );

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const PUNCH_STATE_LABELS = {
  0: 'Uncategorized',
  1: 'Time IN',
  2: 'Breaktime OUT',
  3: 'Breaktime IN',
  4: 'Time OUT',
  5: 'Special Time IN',
  6: 'Special Time OUT',
};
const punchStateLabel = (s) => PUNCH_STATE_LABELS[String(s).trim()] ?? `State ${s}`;

const FIELD_LABELS = {
  timein: 'Time IN',
  timeout: 'Time OUT',
  breaktimein: 'Breaktime IN',
  breaktimeout: 'Breaktime OUT',
};

const isEmptyValue = (v) =>
  v == null || ['', '—', '-', 'empty', 'null'].includes(String(v).trim().toLowerCase());

const makeChange = (date, rawLabel, before, after) => ({
  date: date ? prettifyAuditText(date) : null,
  field:
    FIELD_LABELS[String(rawLabel).trim().toLowerCase()] || String(rawLabel).trim(),
  before: isEmptyValue(before) ? null : prettifyAuditText(String(before).trim()),
  after: isEmptyValue(after) ? null : prettifyAuditText(String(after).trim()),
});

const TIME_FIELD_RE = /^(Time IN|Time OUT|Breaktime IN|Breaktime OUT)\s+(.+?)\s*→\s*(.+)$/i;

/**
 * Attendance Modification save summary:
 *   '2026-10-01: Time IN 06:58 AM → 06:40 AM, Time OUT — → 05:00 PM · 2026-10-02: …'
 */
const parseModificationSummary = (summary) =>
  String(summary || '')
    .split(/\s+·\s+/)
    .filter(Boolean)
    .flatMap((day) => {
      const m = day.match(/^(\d{4}-\d{2}-\d{2}):\s*(.+)$/);
      if (!m) return [];
      return m[2]
        .split(/,\s*(?=(?:Time|Breaktime) )/i)
        .map((part) => part.trim().match(TIME_FIELD_RE))
        .filter(Boolean)
        .map(([, label, b, a]) => makeChange(m[1], label, b, a));
    });

/** '2026-10-01 07:00:00 AM: state 1 → 4' */
const parseStateSummary = (summary) => {
  const m = String(summary || '').match(/^(.*?):\s*state\s+(.+?)\s*→\s*(.+)$/i);
  if (!m) return [];
  const [date, ...timeParts] = m[1].trim().split(/\s+/);
  const time = timeParts.join(' ');
  return [
    makeChange(
      date,
      time ? `Punch at ${prettifyAuditText(time)}` : 'Punch status',
      punchStateLabel(m[2]),
      punchStateLabel(m[3]),
    ),
  ];
};

const BRACKET_CHANGE_RE = /([A-Za-z][\w ]*?):\s*\[([^\]]*?)\s*→\s*([^\]]*?)\]/g;

/** Backend per-row actions: 'Updated … | 2026-10-01 | Time IN: [06:58 AM → 06:40 AM], …' */
const parsePipedAction = (action) => {
  const parts = String(action || '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  const date = parts.find((p) => ISO_DATE_RE.test(p)) || null;
  const changes = parts.flatMap((p) =>
    [...p.matchAll(BRACKET_CHANGE_RE)].map(([, label, b, a]) =>
      makeChange(date, label, b, a),
    ),
  );
  // 'Updated punch state 1 → 4 | 2026-10-01'
  const stateMatch = parts[0]?.match(/punch state\s+(\S+)\s*→\s*(\S+)/i);
  if (stateMatch) {
    changes.push(
      makeChange(date, 'Punch status', punchStateLabel(stateMatch[1]), punchStateLabel(stateMatch[2])),
    );
  }
  return { parts, date, changes };
};

/**
 * Any module: details.changes = [{ label, old, new, date? }]
 * (backend utils/auditChanges.auditDiff and the PDS dashboard helper).
 */
const parseDetailChanges = (d) => {
  const op = String(d.operation || '').toLowerCase();
  return d.changes.map((c) => ({
    ...makeChange(
      c.date || null,
      c.label || c.field || 'Field',
      op === 'create' || c.submitted ? null : c.old,
      op === 'delete' ? null : c.new,
    ),
    // Value as sent with the request; the value it replaced is unknown
    submitted: Boolean(c.submitted),
  }));
};

/** Before/after values for the Changes column ([] when the row changed nothing). */
export const extractAuditChanges = (log) => {
  const d = parseDetails(log?.details_json);
  if (d.audit_event === 'modification_save') return parseModificationSummary(d.changes_summary);
  if (d.audit_event === 'state_status_change') return parseStateSummary(d.changes_summary);
  if (Array.isArray(d.changes)) return parseDetailChanges(d);
  if (String(log?.action || '').includes('|')) return parsePipedAction(log.action).changes;
  return [];
};

/** Plain text for exports: 'Oct 1, 2026 · Time IN: 6:58 AM → 6:40 AM' per line. */
export const formatAuditChangesText = (changes) =>
  (changes || [])
    .map(
      (c) =>
        `${c.date ? `${c.date} · ` : ''}${c.field}: ${
          c.submitted ? `${c.after ?? '(empty)'} (submitted)` : `${c.before ?? '(empty)'} → ${c.after ?? '(empty)'}`
        }`,
    )
    .join('\n');

const periodLabel = (d) => {
  if (d.month_label) return d.month_label;
  if (d.period_start && d.period_end) {
    return d.period_start === d.period_end
      ? prettifyAuditText(d.period_start)
      : `${prettifyAuditText(d.period_start)} – ${prettifyAuditText(d.period_end)}`;
  }
  return null;
};

/** Drop empty entries so callers can list optional facts inline. */
const metaList = (...entries) =>
  entries
    .filter(([, value]) => value != null && String(value).trim() !== '')
    .map(([label, value]) => ({ label, value: String(value) }));

/** Attendance-module button audits (details_json.button). */
const describeAttendanceButton = (log, d) => {
  const period = periodLabel(d);

  switch (String(d.audit_event || '')) {
    case 'modification_save':
      return {
        text: 'Updated attendance records',
        meta: metaList(
          ['Period', period],
          ['Days changed', d.rows_changed],
          ['Remarks', d.save_remarks],
        ),
      };
    case 'modification_view':
      return {
        text: d.view_type === 'full_month' ? 'Opened full-month attendance' : 'Opened attendance records',
        meta: metaList(['Period', period], ['Records', d.records_count]),
      };
    case 'state_status_change':
      return { text: 'Updated a punch status', meta: metaList(['Period', period]) };
    case 'state_view':
      return {
        text: 'Opened punch records',
        meta: metaList(['Period', period], ['Records', d.records_count]),
      };
    case 'dtr_overall_search':
      return {
        text: 'Searched the DTR',
        meta: metaList(['Period', period], ['Records', d.records_count]),
      };
    case 'half_day_review':
      return {
        text: d.half_day_status === 'approved' ? 'Approved a half day' : 'Rejected a half day',
        meta: metaList(
          ['Date', d.half_day_date && prettifyAuditText(d.half_day_date)],
          ['Rendered', d.rendered_total],
          ['Tardiness', d.tardiness_total],
          ['Charged to', d.deduction_source],
          ['Note', d.half_day_note],
        ),
      };
    case 'official_time_search':
      return { text: 'Looked up official time', meta: metaList(['Result', d.changes_summary]) };
    case 'official_time_add':
      return { text: 'Added an official time schedule', meta: metaList(['Period', period]) };
    case 'official_time_edit':
      return { text: 'Edited an official time schedule', meta: metaList(['Period', period]) };
    case 'official_time_delete':
      return { text: 'Deleted an inactive official time schedule', meta: metaList(['Period', period]) };
    default:
      break;
  }

  // Search Records / device fetch / other module buttons
  const button = String(d.button || log.action || '').trim();
  return {
    text: button ? `Clicked "${button}"` : 'Used a module button',
    meta: metaList(
      ['Period', period],
      ['Days calculated', d.days_calculated],
      ['Total late', d.total_late],
      ['Records', d.records_count],
      ['Details', d.changes_summary && prettifyAuditText(d.changes_summary)],
    ),
  };
};

const SIMPLE_VERBS = {
  view: 'Viewed',
  search: 'Searched',
  create: 'Created a record in',
  insert: 'Added a record in',
  update: 'Updated a record in',
  delete: 'Deleted a record from',
};

const formatModule = (tableName) =>
  tableName
    ? String(tableName)
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : 'a module';

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** PDS / dashboard edits — same verbs as dashboardAuditFormat, without the names. */
const describeDashboard = (log, d) => {
  const operation = getDashboardAuditOperation(log);
  const module = formatDashboardModuleName(log?.table_name, d.module_label);
  const hasStructured = getDashboardAuditChanges(log).length > 0;
  return {
    text: capitalize(`${getDashboardActionVerb(operation, log?.table_name)} ${module}`),
    meta: metaList([
      'Changes',
      !hasStructured && d.changes_summary
        ? String(d.changes_summary).replace(/\s*->\s*/g, ' → ')
        : null,
    ]),
  };
};

/** 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) … Chrome/130.0 …' → 'Chrome 130 · Windows' */
export const describeUserAgent = (ua) => {
  const s = String(ua || '');
  if (!s) return null;
  const browser =
    (s.match(/Edg\/(\d+)/) && `Edge ${s.match(/Edg\/(\d+)/)[1]}`) ||
    (s.match(/OPR\/(\d+)/) && `Opera ${s.match(/OPR\/(\d+)/)[1]}`) ||
    (s.match(/Firefox\/(\d+)/) && `Firefox ${s.match(/Firefox\/(\d+)/)[1]}`) ||
    (s.match(/Chrome\/(\d+)/) && `Chrome ${s.match(/Chrome\/(\d+)/)[1]}`) ||
    (s.match(/Version\/(\d+).*Safari/) && `Safari ${s.match(/Version\/(\d+).*Safari/)[1]}`) ||
    null;
  const os =
    (/Windows/.test(s) && 'Windows') ||
    (/Android ([\d.]+)/.test(s) && `Android ${s.match(/Android ([\d.]+)/)[1]}`) ||
    (/iPhone|iPad/.test(s) && 'iOS') ||
    (/Mac OS X/.test(s) && 'macOS') ||
    (/Linux/.test(s) && 'Linux') ||
    null;
  return [browser, os].filter(Boolean).join(' · ') || s.slice(0, 60);
};

const OUTCOME_LABELS = { success: 'Success', failed: 'Failed', denied: 'Access denied' };

/**
 * Security facts every entry carries: result, record, endpoint, IP address, device.
 * @returns {{ result: string|null, record: string|null, reference: string|null, endpoint: string|null, ip: string|null, device: string|null }}
 */
export const auditSourceInfo = (log) => {
  const d = parseDetails(log?.details_json);
  const action = String(log?.action || '');
  let result = null;
  if (d.outcome) {
    result = OUTCOME_LABELS[d.outcome] || capitalize(String(d.outcome));
    if (d.outcome !== 'success' && d.status) result += ` (${d.status})`;
    if (d.error_message && !result.toLowerCase().startsWith(String(d.error_message).toLowerCase())) {
      result += ` — ${d.error_message}`;
    }
  } else if (/\bfail(ed|ure)?\b/i.test(action)) {
    result = 'Failed';
  }
  return {
    result,
    record: log?.record_id ? `#${log.record_id}` : null,
    reference: d.record_ref ? prettifyAuditText(d.record_ref) : null,
    endpoint: d.endpoint || null,
    ip: d._source?.ip || null,
    device: describeUserAgent(d._source?.user_agent),
  };
};

/** 'success' | 'failed' | 'denied' — entries without a recorded outcome count as success unless named "failed". */
export const auditOutcome = (log) => {
  const d = parseDetails(log?.details_json);
  if (d.outcome) return String(d.outcome);
  return /\bfail(ed|ure)?\b/i.test(String(log?.action || '')) ? 'failed' : 'success';
};

/** Result / Endpoint / IP / Device as their own export columns. */
export const exportSourceColumns = (log) => {
  const s = auditSourceInfo(log);
  return {
    result: s.result || '—',
    endpoint: s.endpoint || '—',
    ip: s.ip || '—',
    device: s.device || '—',
  };
};

/** Extra facts some entries carry, shown as-is. */
const detailFacts = (d) =>
  metaList(
    ['Records shown', d.records_shown],
    ['Employment type', d.employment_type],
    ['Role', d.generic ? null : d.role],
    ['File', d.file || d.fileName || (Array.isArray(d.files) ? d.files.join(', ') : null)],
  );

/**
 * Description column: a short line of WHAT was done, plus labelled details —
 * the entry's own facts first, then result / record / endpoint / IP / device.
 * Who did it / to whom lives in the Employee + Target columns; before → after in Changes.
 * @returns {{ text: string, meta: { label: string, value: string }[] }}
 */
export const buildAuditDescription = (log) => {
  const d = parseDetails(log?.details_json);
  const base = describeAuditAction(log, d);
  const src = auditSourceInfo(log);
  const seen = new Set(base.meta.map((m) => m.label));
  const extra = [
    ...detailFacts(d),
    ...metaList(
      ['Result', src.result],
      ['Record', src.record],
      ['Reference', src.reference],
      ['Endpoint', src.endpoint],
      ['IP address', src.ip],
      ['Device', src.device],
    ),
  ].filter((m) => !seen.has(m.label));
  return { text: base.text, meta: [...base.meta, ...extra] };
};

const describeAuditAction = (log, d) => {
  const action = String(log?.action || '').trim();
  const hasChanges = Array.isArray(d.changes) && d.changes.length > 0;

  const txMsg = typeof d.transaction_message === 'string' && d.transaction_message.trim();
  // Balance moves carry their numbers in Changes; the long sentence (names, before/after) would repeat them
  if (txMsg && !(hasChanges && action)) return { text: txMsg, meta: [] };
  if (d.module_type === 'dashboard') return describeDashboard(log, d);
  if (d.button) return describeAttendanceButton(log, d);

  const extraMeta = metaList(
    ['Period', periodLabel(d) || d.period],
    ['Academic year', d.academic_year],
    ['Remarks', d.remarks || d.save_remarks],
  );

  // "Updated Attendance Record | 2026-10-01 | Time IN: [… → …] | Remarks: …"
  if (action.includes('|')) {
    const { parts, date } = parsePipedAction(action);
    const [head, ...rest] = parts;
    const text = /punch state\s+\S+\s*→/i.test(head) ? 'Updated a punch status' : capitalize(head);
    const notes = rest
      .filter((p) => p !== date && ![...p.matchAll(BRACKET_CHANGE_RE)].length)
      .map((p) => {
        const m = p.match(/^([A-Za-z][\w ]{0,24}):\s*(.+)$/);
        return m ? [m[1], prettifyAuditText(m[2])] : ['Note', prettifyAuditText(p)];
      });
    return {
      text,
      meta: [...metaList(['Date', date && prettifyAuditText(date)], ...notes), ...extraMeta],
    };
  }

  const simple = SIMPLE_VERBS[action.toLowerCase()];
  return {
    text: simple ? `${simple} ${formatModule(log?.table_name)}` : capitalize(action) || '—',
    meta: extraMeta,
  };
};

/** Target's name — from the person record, or what the entry saved (e.g. a since-deleted user). */
export const auditTargetName = (log) => {
  if (log?.targetName) return log.targetName;
  const d = parseDetails(log?.details_json);
  return d.target_name || d.target_username || null;
};

/** Plain text for exports. */
export const formatAuditDescriptionText = ({ text, meta }) =>
  [text, ...meta.map((m) => `${m.label}: ${m.value}`)].join('\n');
