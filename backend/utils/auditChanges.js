/**
 * Before → after capture for audit_log.details_json, shared by every module.
 *
 *   const before = await fetchAuditRow('department_table', id);
 *   db.query('UPDATE …', …, () => {
 *     logAudit(req.user, 'Update', 'department_table', id, null,
 *       auditDiff('update', before, req.body));
 *   });
 *
 * The frontend Audit Logs / Admin Action Trail "Changes" column reads details.changes.
 */
const db = require('../db');

const MANILA_TZ = 'Asia/Manila';

/** Never compared or stored — bookkeeping columns and secrets. */
const SKIP_FIELDS = new Set([
  'id',
  'created_at',
  'updated_at',
  'createdAt',
  'updatedAt',
  'incValue',
  'profile_picture',
  'profilePicture',
]);
const SECRET_FIELD_RE = /password|passwd|secret|token|^otp|_otp|hash|^pin$|verification_?code/i;

const isSkipped = (field, extraSkip) =>
  SKIP_FIELDS.has(field) || SECRET_FIELD_RE.test(field) || (extraSkip && extraSkip.has(field));

const humanizeField = (key) =>
  String(key || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();

/**
 * One spelling for a date / datetime value, judged by the value's shape only
 * (field names are not trusted: "totalRendered…" contains "to", and 3 must stay 3).
 *   '2026-10-01', '2026-10-01 00:00:00', midnight ISO in Manila  → '2026-10-01'
 *   '2026-10-01T08:00', '2026-10-01 08:00:00', ISO 08:00 Manila  → '2026-10-01 08:00'
 * Returns null when the value is not a date.
 */
const canonicalDateTime = (val) => {
  let d = null;
  if (val instanceof Date) {
    d = val;
  } else {
    const s = String(val ?? '').trim();
    // Wall-clock value without a zone (MySQL DATE / DATETIME, datetime-local inputs)
    const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/);
    if (m) {
      if (!m[2] || (m[2] === '00' && m[3] === '00')) return m[1];
      return `${m[1]} ${m[2]}:${m[3]}`;
    }
    // Zoned instant (JSON-serialized Date, GMT strings) — read it in Manila time
    if (!/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s) && !/GMT|UTC/.test(s)) return null;
    d = new Date(s);
  }
  if (Number.isNaN(d.getTime())) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: MANILA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  return parts.hour === '00' && parts.minute === '00' ? date : `${date} ${parts.hour}:${parts.minute}`;
};

const numericCompareKey = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
};

const normalizeCompareKey = (val, field) => {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && !(val instanceof Date)) {
    try {
      return `json:${JSON.stringify(val)}`;
    } catch {
      return '';
    }
  }
  const text = String(val).trim();
  if (text === '') return '';

  const dt = canonicalDateTime(val);
  if (dt) return `dt:${dt}`;

  const num = numericCompareKey(val);
  if (num !== null && /^-?\d+(\.\d+)?$/.test(text.replace(/,/g, ''))) {
    return `num:${num}`;
  }

  return `str:${text.toLowerCase()}`;
};

const formatValue = (val, field = '') => {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'object' && !(val instanceof Date)) {
    try {
      return JSON.stringify(val);
    } catch {
      return '—';
    }
  }
  const text = String(val).trim();
  if (text === '') return '—';

  const dt = canonicalDateTime(val);
  if (dt) return dt;

  const num = numericCompareKey(val);
  if (num !== null && /^-?\d+(\.\d+)?$/.test(text.replace(/,/g, ''))) {
    return String(num);
  }

  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
};

/** Empty and 0 mean the same amount — a form re-sending a blank as 0 is not a change. */
const isEmptyOrZero = (key) => key === '' || key === 'num:0';

const valuesEqual = (a, b, field = '') => {
  const ka = normalizeCompareKey(a, field);
  const kb = normalizeCompareKey(b, field);
  return ka === kb || (isEmptyOrZero(ka) && isEmptyOrZero(kb));
};

/**
 * Field-level changes between two rows.
 * - create: every non-empty value of `after`
 * - delete: every non-empty value of `before`
 * - update: only fields present in `after` (the submitted payload) whose value differs
 * @param {'create'|'update'|'delete'} operation
 * @param {object|null} before
 * @param {object|null} after
 * @param {{ labels?: Record<string,string>, only?: string[], skip?: string[] }} [opts]
 * @returns {{ field: string, label: string, old: string|null, new: string|null }[]}
 */
const diffRows = (operation, before, after, opts = {}) => {
  const labels = opts.labels || {};
  const only = opts.only ? new Set(opts.only) : null;
  const extraSkip = opts.skip ? new Set(opts.skip) : null;
  const source =
    operation === 'delete' ? before || {} : operation === 'create' ? after || {} : after || {};

  const changes = [];
  Object.keys(source).forEach((field) => {
    if (isSkipped(field, extraSkip)) return;
    if (only && !only.has(field)) return;
    const label = labels[field] || humanizeField(field);
    const oldVal = formatValue(before?.[field], field);
    const newVal = formatValue(after?.[field], field);

    if (operation === 'create') {
      if (newVal !== '—') changes.push({ field, label, old: null, new: newVal });
      return;
    }
    if (operation === 'delete') {
      if (oldVal !== '—') changes.push({ field, label, old: oldVal, new: null });
      return;
    }
    // update — a column the table doesn't have (extra payload keys) is not a change
    if (before && !Object.prototype.hasOwnProperty.call(before, field)) return;
    if (!valuesEqual(before?.[field], after?.[field], field)) {
      changes.push({
        field,
        label,
        old: oldVal === '—' ? null : oldVal,
        new: newVal === '—' ? null : newVal,
      });
    }
  });
  return changes;
};

/**
 * details_json payload for logAudit. Merge `extra` for anything else worth keeping.
 * @returns {{ operation: string, changes: object[] } & object}
 */
const auditDiff = (operation, before, after, opts = {}) => ({
  ...(opts.extra || {}),
  operation,
  changes: diffRows(operation, before, after, opts),
});

/** SELECT * … LIMIT 1 for the "before" snapshot; resolves null on miss or error (never blocks the write). */
const fetchAuditRow = (table, id, idField = 'id') =>
  new Promise((resolve) => {
    if (id === undefined || id === null || id === '') return resolve(null);
    db.query(
      `SELECT * FROM \`${table}\` WHERE \`${idField}\` = ? LIMIT 1`,
      [id],
      (err, rows) => {
        if (err) {
          console.error(`[audit] snapshot ${table}.${idField}=${id}:`, err.message);
          return resolve(null);
        }
        resolve(Array.isArray(rows) && rows.length ? rows[0] : null);
      },
    );
  });

/** Same as fetchAuditRow but for an arbitrary WHERE (e.g. composite keys). */
const fetchAuditRowWhere = (sql, params) =>
  new Promise((resolve) => {
    db.query(sql, params, (err, rows) => {
      if (err) {
        console.error('[audit] snapshot:', err.message);
        return resolve(null);
      }
      resolve(Array.isArray(rows) && rows.length ? rows[0] : null);
    });
  });

module.exports = {
  auditDiff,
  diffRows,
  fetchAuditRow,
  fetchAuditRowWhere,
  formatValue,
  valuesEqual,
  humanizeField,
  canonicalDateTime,
};
