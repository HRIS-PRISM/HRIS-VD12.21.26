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

/**
 * Fields holding a length of time ("10:00" = ten hours), not a clock time —
 * their values must not become "10:00 AM". Punch fields (Time IN, Breaktime OUT…)
 * are clock times and still get AM/PM.
 */
const DURATION_FIELD_RE =
  /\b(total|late|undertime|tardiness|rendered|shortfall|absent time|schedule|deduction|covered by leave)\b/i;

/** '10:00:00' / '10:00' → '10:00 hrs' ; dates inside are still prettified. */
const formatDurationValue = (v) =>
  String(v)
    .trim()
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) => fmtDate(y, m, d))
    .replace(/^(\d{1,3}):(\d{2})(?::\d{2})?$/, (_, h, m) => `${Number(h)}:${m} hrs`);

/** Words older entries stored in plain title case ("Gsis Policy Loan", "Pagibig"). */
const FIELD_WORDS = {
  gsis: 'GSIS', sss: 'SSS', pagibig: 'Pag-IBIG', 'pag-ibig': 'Pag-IBIG', philhealth: 'PhilHealth',
  nbc: 'NBC', mpl: 'MPL', cpl: 'CPL', gfal: 'GFAL', feu: 'FEU', gsl: 'GSL', rel: 'REL', gbk: 'GBK',
  ec: 'EC', pds: 'PDS', dtr: 'DTR', id: 'ID', vl: 'VL', sl: 'SL', cto: 'CTO', sc: 'SC',
  tin: 'TIN', earist: 'EARIST', mfa: 'MFA', otp: 'OTP',
};

/** 'Gsis Policy Loan' → 'GSIS policy loan'; labels already written properly are kept. */
const prettyFieldLabel = (label) => {
  const text = String(label ?? '').trim();
  const words = text.split(/\s+/);
  // Every word Title-cased → an older auto-generated label; rewrite it
  if (!words.length || !words.every((w) => /^[A-Z][a-z0-9]*$|^\d+$/.test(w))) return text;
  return words
    .map((w, i) => {
      const known = FIELD_WORDS[w.toLowerCase()];
      if (known) return known;
      return i === 0 ? w : w.toLowerCase();
    })
    .join(' ');
};

/** An update that only turned a blank into 0 (or back) changed no amount. */
const isBlankZeroChange = (c, op) =>
  op === 'update' &&
  !c.submitted &&
  [c.old, c.new].every((v) => v == null || String(v).trim() === '' || Number(v) === 0);

const makeChange = (date, rawLabel, before, after) => {
  const field =
    FIELD_LABELS[String(rawLabel).trim().toLowerCase()] || prettyFieldLabel(rawLabel);
  const fmt = DURATION_FIELD_RE.test(field) ? formatDurationValue : prettifyAuditText;
  return {
    date: date ? prettifyAuditText(date) : null,
    field,
    before: isEmptyValue(before) ? null : fmt(String(before).trim()),
    after: isEmptyValue(after) ? null : fmt(String(after).trim()),
  };
};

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
  return d.changes.filter((c) => !isBlankZeroChange(c, op)).map((c) => {
    // A status move recorded with both sides ("Processed → Pending" on a
    // removal, "Pending → Processed" on a send) keeps them even on a create / delete
    const transition = c.field === 'status' && !isEmptyValue(c.old) && !isEmptyValue(c.new);
    return {
    ...makeChange(
      c.date || null,
      c.label || c.field || 'Field',
      (op === 'create' || c.submitted) && !transition ? null : c.old,
      op === 'delete' && !transition ? null : c.new,
    ),
    // Value as sent with the request; the value it replaced is unknown
    submitted: Boolean(c.submitted),
    };
  });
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

/** ' in the modification panel of Daily Time Record (Overall)' when opened inside another page. */
const fromPanel = (d) =>
  d.audit_source ? ` in the modification panel of ${d.audit_source}` : '';

/** Attendance-module button audits (details_json.button). */
/** Events whose sentence already says when (a date) or reads wrong with "for <period>". */
const PERIOD_IN_TEXT_SKIP = new Set(['half_day_review', 'summary_forward_earnings']);

/**
 * The period an entry was for belongs in the sentence, not only in a detail line:
 *   "Viewed punch records" → "Viewed punch records for FEB 2026"
 */
const withPeriodInSentence = (result, d) => {
  const period = periodLabel(d);
  if (!period || PERIOD_IN_TEXT_SKIP.has(String(d.audit_event || ''))) return result;
  if (result.text.includes(period)) return result;
  // Keep a trailing "— done in …" / "from …" clause after the period
  const m = result.text.match(/^(.*?)((?: in the modification panel of| from) .+)?$/);
  const head = m?.[1] ?? result.text;
  const tail = m?.[2] ?? '';
  return { ...result, text: `${head} for ${period}${tail}` };
};

const describeAttendanceButton = (log, d) => {
  const period = periodLabel(d);

  switch (String(d.audit_event || '')) {
    case 'modification_save': {
      // The reason for the change comes first: the save remark, and each
      // auto-filled day's own fill remark ("2026-02-02: Forgot to tap · …").
      const fillRemarks = d.fill_remarks ? prettifyAuditText(d.fill_remarks) : null;
      return {
        text: `Updated attendance records${fromPanel(d)}`,
        meta: metaList(
          ['Remarks', d.save_remarks || (fillRemarks ? null : 'None given')],
          ['Auto-fill remarks', fillRemarks],
          ['Period', period],
          ['Days changed', d.rows_changed],
        ),
      };
    }
    case 'summary_forward_earnings': {
      // Hand-off only — payroll is submitted later in Earnings Management
      const n = Number(d.records_count) || 0;
      return {
        text:
          `Forwarded ${n === 1 ? '1 attendance summary' : `${n} attendance summaries`} to ` +
          'Deductions & Earnings Management (not yet submitted to payroll)',
        meta: metaList(
          ['Period', period],
          ['Employees', String(d.changes_summary || '').replace(/^Employees:\s*/, '') || null],
          ['Excluded', d.save_remarks],
        ),
      };
    }
    case 'modification_view':
      return {
        text: `${d.view_type === 'full_month' ? 'Viewed full-month attendance records' : 'Viewed attendance records'}${fromPanel(d)}`,
        meta: metaList(['Period', period], ['Records', d.records_count]),
      };
    case 'module_view':
      return {
        // Which computation was loaded, from the module it was opened in
        text: `Viewed the ${
          {
            'attendance module (non-teaching)': 'Non-Academic (Non-Teaching)',
            'attendance module (faculty 30 hrs)': 'Academic – Faculty 30 hrs',
            'attendance module (faculty designated)': 'Academic – Faculty Designated (40 hrs)',
          }[String(log?.table_name || '').trim().toLowerCase()] || 'attendance'
        } computation${d.audit_source ? ` from ${d.audit_source}` : ''}`,
        meta: metaList(
          ['Period', period],
          ['Days calculated', d.days_calculated],
          ['Total late / undertime', d.total_late],
          // Employment category points to another computation (see describeComputationMismatch)
          ['Category mismatch', d.changes_summary],
        ),
      };
    case 'dtr_overall_print':
    case 'dtr_overall_download': {
      // records_count = number of employees whose DTR was printed / downloaded
      const many = Number(d.records_count) > 1;
      const verb = d.audit_event === 'dtr_overall_print' ? 'Printed' : 'Downloaded';
      return {
        text: many ? `${verb} the DTRs of ${d.records_count} employees` : `${verb} the DTR`,
        meta: metaList(
          ['Period', period],
          ['Format', d.audit_event === 'dtr_overall_print' ? null : 'PDF'],
          ['Employees', many ? String(d.changes_summary || '').replace(/^Employees:\s*/, '') : null],
          ['DTR options', d.dtr_options],
        ),
      };
    }
    case 'summary_view':
      return {
        text:
          d.target_employeeNumber === '#all-users'
            ? 'Viewed the attendance summaries of all employees'
            : 'Viewed the attendance summary',
        meta: metaList(['Period', period], ['Department', d.changes_summary], ['Records', d.records_count]),
      };
    case 'state_status_change':
      return { text: 'Updated a punch status', meta: metaList(['Period', period]) };
    case 'state_view': {
      const text = {
        print: 'Printed punch records',
        excel: 'Downloaded punch records',
      }[d.view_type] || 'Viewed punch records';
      return {
        text,
        meta: metaList(
          ['Period', period],
          ['Records', d.records_count],
          ['Format', d.view_type === 'excel' ? 'Excel' : null],
        ),
      };
    }
    case 'dtr_overall_search':
      return {
        text: d.target_employeeNumber === '#all-users' ? 'Viewed the DTR of all employees' : 'Viewed the DTR',
        meta: metaList(['Period', period], ['Records', d.records_count], ['Access', 'On screen']),
      };
    case 'half_day_review':
      return {
        text: `${d.half_day_status === 'approved' ? 'Approved' : 'Rejected'} the half day${
          d.half_day_date ? ` on ${prettifyAuditText(String(d.half_day_date).slice(0, 10))}` : ''
        }`,
        meta: metaList(
          ['Date', d.half_day_date && prettifyAuditText(d.half_day_date)],
          ['Rendered', d.rendered_total],
          ['Tardiness', d.tardiness_total],
          ['Charged to', d.deduction_source],
          ['Note', d.half_day_note],
        ),
      };
    case 'own_record_view': {
      // Older entries were all worded "Viewed …"; the access detail says what really happened
      const kind = auditOutputKind(log);
      const action = String(log.action || '').trim() || 'Viewed own record';
      return {
        text: kind ? action.replace(/^Viewed\b/, kind === 'print' ? 'Printed' : 'Downloaded') : action,
        meta: metaList(
          ['Period', period],
          ['Records', d.records_count],
          ['Format', d.file_format],
          ['Access', kind ? null : d.access],
        ),
      };
    }
    case 'official_time_search':
      return {
        text: `Viewed official time${d.audit_source ? ` from ${d.audit_source}` : ''}`,
        meta: metaList(['Result', d.changes_summary]),
      };
    case 'official_time_add':
      return { text: 'Added an official time schedule', meta: metaList(['Period', period]) };
    case 'official_time_edit':
      return { text: 'Edited an official time schedule', meta: metaList(['Period', period]) };
    case 'official_time_delete':
      return { text: 'Deleted an inactive official time schedule', meta: metaList(['Period', period]) };
    default:
      break;
  }

  // Other module entries: the stored label is already the action ("Viewed leave
  // earnings"); withPeriodInSentence adds "for February 2026".
  const button = String(d.button || log.action || '').trim();
  return {
    text: button ? capitalize(button) : 'Used a module button',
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

/** 'Employment Category' → 'employment category'; acronyms (PDS, TIN) keep their case. */
const fieldInSentence = (label) =>
  String(label)
    .trim()
    .split(/\s+/)
    // Acronyms (GSIS) and mixed-case names (Pag-IBIG, PhilHealth) keep their case
    .map((w) => (/^[A-Z0-9]{2,}$/.test(w) || /[A-Z].*[A-Z]/.test(w) ? w : w.toLowerCase()))
    .join(' ');

/**
 * Fields an update changed, for the sentence:
 *   'the role' · 'the role and status' · 'the role, status and branch' · 'the role, status and 3 other fields'
 * null when the entry carries no field-level changes.
 */
const describeChangedFields = (d) => {
  if (!Array.isArray(d.changes) || d.changes.length === 0) return null;
  const names = [
    ...new Set(
      d.changes
        .filter((c) => !isBlankZeroChange(c, String(d.operation || 'update').toLowerCase()))
        .map((c) =>
          FIELD_LABELS[String(c.label || c.field || '').trim().toLowerCase()] ||
          prettyFieldLabel(c.label || c.field))
        .filter((n) => n && String(n).trim())
        .map(fieldInSentence),
    ),
  ];
  if (names.length === 0) return null;
  if (names.length === 1) return `the ${names[0]}`;
  if (names.length <= 3) return `the ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const others = names.length - 2;
  return `the ${names[0]}, ${names[1]} and ${others} other fields`;
};

const formatModule = (tableName) =>
  tableName
    ? String(tableName)
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : 'a module';

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** PDS / dashboard edits — same verbs as dashboardAuditFormat, without the names. */
/** PDS sections as named on the form. */
const PDS_SECTIONS = {
  person_table: 'personal information',
  children_table: 'children',
  college_table: 'college education',
  eligibility_table: 'civil service eligibility',
  graduate_table: 'graduate studies',
  learning_and_development_table: 'learning and development',
  other_information_table: 'other information',
  vocational_table: 'vocational education',
  voluntary_work_table: 'voluntary work',
  work_experience_table: 'work experience',
};

/** Field names as the PDS form words them. */
const PDS_FIELD_WORDS = {
  'last name': 'surname',
  'lastname': 'surname',
};

/**
 * "Updated the surname in personal information" — names only the fields that
 * changed. null when the entry has no field-level changes.
 */
const describePdsChange = (log, d, operation) => {
  const section = PDS_SECTIONS[String(log?.table_name || '').toLowerCase()];
  if (!section) return null;
  if (operation === 'create') return `Added ${section}`;
  if (operation === 'delete') return `Deleted ${section}`;
  if (operation !== 'update') return null;
  const fields = [
    ...new Set(
      (Array.isArray(d.changes) ? d.changes : [])
        .filter((c) => !isBlankZeroChange(c, 'update'))
        .map((c) => {
          const name = fieldInSentence(prettyFieldLabel(c.label || c.field || ''));
          return PDS_FIELD_WORDS[name] || name;
        })
        .filter(Boolean),
    ),
  ];
  if (!fields.length) return null;
  const list =
    fields.length === 1
      ? fields[0]
      : fields.length <= 3
        ? `${fields.slice(0, -1).join(', ')} and ${fields[fields.length - 1]}`
        : `${fields.slice(0, 2).join(', ')} and ${fields.length - 2} other fields`;
  return `Updated the ${list} in ${section}`;
};

const describeDashboard = (log, d) => {
  const operation = getDashboardAuditOperation(log);
  const module = formatDashboardModuleName(log?.table_name, d.module_label);
  const hasStructured = getDashboardAuditChanges(log).length > 0;
  const pdsText = describePdsChange(log, d, operation);
  return {
    text: pdsText || capitalize(`${getDashboardActionVerb(operation, log?.table_name)} ${module}`),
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
  // Done from another page than the module it changed (X-Audit-Source) — e.g. a
  // punch status corrected in Daily Time Record (Overall) instead of Attendance
  // State. Named in the description so it can be traced; skipped when the page
  // is the module itself or the description already says it.
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/[()]/g, '');
  const otherPage =
    d.audit_source &&
    norm(d.audit_source) !== norm(log?.table_name) &&
    !base.text.includes(d.audit_source)
      ? d.audit_source
      : null;
  const text = otherPage ? `${base.text} — done in ${otherPage}` : base.text;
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
  return { text, meta: [...base.meta, ...extra] };
};

/**
 * 'print' / 'download' when the entry is a print or a download (including older
 * entries that were stored as a VIEW with the print / download in their details).
 */
export const auditOutputKind = (log) => {
  const d = parseDetails(log?.details_json);
  if (d.output_kind === 'print' || d.output_kind === 'download') return d.output_kind;
  if (d.audit_event === 'dtr_overall_print') return 'print';
  if (d.audit_event === 'dtr_overall_download') return 'download';
  if (d.audit_event === 'state_view') {
    if (d.view_type === 'print') return 'print';
    if (d.view_type === 'excel') return 'download';
  }
  const access = String(d.access || '').toLowerCase();
  if (access.includes('print')) return 'print';
  if (access.startsWith('downloaded')) return 'download';
  const action = String(log?.action || '').trim().toLowerCase();
  if (/^print(ed)?\b/.test(action)) return 'print';
  if (/^(downloaded|exported)\b/.test(action)) return 'download';
  return null;
};

const describeAuditAction = (log, d) => {
  const action = String(log?.action || '').trim();
  const hasChanges = Array.isArray(d.changes) && d.changes.length > 0;

  if (d.audit_event === 'setting') {
    return { text: `Turned ${d.enabled ? 'on' : 'off'} ${d.setting}`, meta: [] };
  }
  if (d.audit_event === 'output') {
    return {
      text: `${d.output_kind === 'print' ? 'Printed' : 'Downloaded'} ${d.item || formatModule(log?.table_name)}`,
      meta: metaList(
        ['Period', periodLabel(d)],
        ['Records', d.records_count],
        ['Format', d.file_format],
      ),
    };
  }

  const txMsg = typeof d.transaction_message === 'string' && d.transaction_message.trim();
  // Balance moves carry their numbers in Changes; the long sentence (names, before/after) would repeat them
  if (txMsg && !(hasChanges && action)) return { text: txMsg, meta: [] };
  // Routes that word their own entry ("Enabled temporary access to the Daily Time Record page")
  const ownDescription = typeof d.description === 'string' && d.description.trim();
  if (ownDescription) {
    return {
      text: ownDescription,
      meta: metaList(
        // Leave card entries: what was added (+) or deducted (−), and the balance it left
        ['Amount', d.amount_label],
        ['Balance', d.balance_label],
        // The reason given for the change comes first (e.g. Attendance Summary edit remarks)
        ['Remarks', d.remarks || d.save_remarks],
        ['Period', periodLabel(d)],
        ['Records', d.records_count],
        ['Employees', d.employees ?? d.employees_loaded ?? d.employees_checked],
        ['With device records', d.employees_with_records],
        ['Filters', d.filters],
        ['Triggered by', d.triggered_by],
      ),
    };
  }
  if (d.module_type === 'dashboard') return describeDashboard(log, d);
  if (d.button) return withPeriodInSentence(describeAttendanceButton(log, d), d);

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
  const changedFields = action.toLowerCase() === 'update' ? describeChangedFields(d) : null;
  return {
    text: changedFields
      ? `Updated ${changedFields} in ${formatModule(log?.table_name)}`
      : simple
        ? `${simple} ${formatModule(log?.table_name)}`
        : capitalize(action) || '—',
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
