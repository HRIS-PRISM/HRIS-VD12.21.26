/**
 * System-wide audit capture.
 *
 * 1. Every audit entry records where it came from (IP address + device) — see sourceFor().
 * 2. auditTrailMiddleware writes an entry for every request that changes data
 *    (POST / PUT / PATCH / DELETE) or is refused (403) when the route itself did not
 *    write one — so no action anywhere in the system goes unlogged.
 *
 * Secrets (passwords, codes, tokens) are never stored: see redactPayload().
 */
const jwt = require('jsonwebtoken');
const { JWT_SECRET, VERIFY_OPTIONS } = require('../config/jwt');
const { AsyncLocalStorage } = require('async_hooks');

const FRESH_MS = 10 * 60 * 1000;
/** How long after a response the route may still write its own audit entry. */
const SETTLE_MS = 3000;

/**
 * Per-request state: { audited, ip, userAgent }. Query callbacks keep this context
 * (see db.js), so a route's own logAudit marks exactly the request that made it.
 */
const requestStore = new AsyncLocalStorage();

/** actor → { ip, userAgent, at } of their latest request (fallback for work outside a request). */
const sourceByActor = new Map();

const clientIp = (req) => {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const raw = fwd || req.socket?.remoteAddress || req.connection?.remoteAddress || '';
  return raw.replace(/^::ffff:/, '') || null;
};

/** Employee number of the caller: verified token, else the employee number a login form sent. */
const actorFromRequest = (req) => {
  if (req.user?.employeeNumber) return String(req.user.employeeNumber);
  const token = String(req.headers.authorization || '').split(' ')[1];
  if (token && token !== 'null' && token !== 'undefined') {
    try {
      const decoded = jwt.verify(token, JWT_SECRET, VERIFY_OPTIONS);
      if (decoded?.employeeNumber) return String(decoded.employeeNumber);
    } catch {
      /* expired / invalid — not attributed */
    }
  }
  const fromBody = req.body?.employeeNumber;
  return fromBody ? String(fromBody).trim() : null;
};

/** { ip, user_agent } of the request writing this entry (else the actor's latest request). */
const sourceFor = (actor) => {
  const store = requestStore.getStore();
  if (store && (store.ip || store.userAgent)) return { ip: store.ip, user_agent: store.userAgent };
  const s = actor ? sourceByActor.get(String(actor)) : null;
  if (!s || Date.now() - s.at > FRESH_MS) return null;
  return { ip: s.ip, user_agent: s.userAgent };
};

/**
 * Page a panel was opened from, sent by the client as X-Audit-Source
 * (e.g. "Daily Time Record (Overall)" for the Official Time panel inside it).
 * Plain text only, kept short; null outside a request or when not sent.
 */
const currentAuditSource = () => requestStore.getStore()?.auditSource || null;

const cleanAuditSource = (raw) => {
  const s = String(raw || '').replace(/[^\w\s().&/-]/g, '').trim().slice(0, 80);
  return s || null;
};

/** Called by logAudit for every entry it writes: this request needs no generic entry. */
const noteAudited = () => {
  const store = requestStore.getStore();
  if (store) store.audited = true;
};

// ── Payload redaction ────────────────────────────────────────────────────────
// Secrets only — not every "…_code" field (leave_code, department_code are plain data)
const SECRET_KEY_RE =
  /password|passwd|secret|token|^code$|(verification|reset|auth|otp|2fa|mfa|security|access)_?code$|otp|hash|^pin$|captcha|verification|challenge/i;
const MAX_FIELDS = 40;
const MAX_VALUE = 200;

const shortValue = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (Array.isArray(v)) return `${v.length} item(s)`;
  if (typeof v === 'object') return `${Object.keys(v).length} field(s)`;
  const s = String(v);
  if (/^data:[^;]+;base64,/.test(s)) return '(file data)';
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
};

/** Submitted fields as audit "changes" — secrets blanked, long values cut, nested values summarized. */
const redactPayload = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return Array.isArray(body) ? [{ field: 'items', label: 'Items', old: null, new: `${body.length} item(s)`, submitted: true }] : [];
  }
  return Object.keys(body)
    .slice(0, MAX_FIELDS)
    .map((field) => ({
      field,
      label: String(field)
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      old: null,
      new: SECRET_KEY_RE.test(field) ? (body[field] ? '•••••• (hidden)' : null) : shortValue(body[field]),
      submitted: true,
    }))
    .filter((c) => c.new !== null);
};

// ── Generic entry naming ────────────────────────────────────────────────────
// Audit actions are only VIEW / CREATE / UPDATE / DELETE (reads sent as POST are skipped above)
const METHOD_VERB = { POST: 'Created', PUT: 'Updated', PATCH: 'Updated', DELETE: 'Deleted' };

const humanize = (seg) =>
  String(seg)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\bapi\b/gi, '')
    .replace(/\bRoutes?\b/g, '')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** '/api/announcements/12' → { resource: 'Announcements', recordId: 12, employeeNumber: null } */
const describePath = (path) => {
  const segs = String(path || '').split('?')[0].split('/').filter(Boolean);
  let recordId = null;
  let employeeNumber = null;
  const words = [];
  segs.forEach((s) => {
    if (/^\d{6,}$/.test(s) || /^\d{2,}-\d+$/.test(s)) employeeNumber = employeeNumber || s;
    else if (/^\d+$/.test(s)) recordId = recordId ?? Number(s);
    else if (/^[0-9a-f-]{20,}$/i.test(s)) recordId = recordId ?? null;
    else if (!/^api$/i.test(s)) words.push(humanize(s));
  });
  const resource = words.filter(Boolean).join(' › ') || 'System';
  return { resource: resource.slice(0, 120), recordId, employeeNumber };
};

const targetFromBody = (body) => {
  if (!body || typeof body !== 'object') return null;
  const v =
    body.employeeNumber ?? body.employee_number ?? body.employeeID ?? body.personID ??
    body.agencyEmployeeNum ?? body.targetEmployeeNumber ?? null;
  return v == null || v === '' ? null : String(v);
};

/** Endpoints that are themselves audit writers, auth steps logged explicitly, or pure UI state. */
const SKIP_PATH_RE = [
  /module-search-audit/i,
  /module-employee-search-audit/i,
  /own-record-audit/i,
  /^\/(login|send-2fa-code|verify-2fa-code|complete-2fa-login|logout)$/i,
  /\/api\/notifications\/[^/]+\/read(-all)?$/i,
  /attendance-computation-view-state/i,
  // Abstract deduction auto-save / forward / revert: run in the background whenever the Abstract opens or
  // payroll changes. Real changes are written to abstract_deduction_audit (who, old → new, why).
  // Add to Abstract / Remove from Abstract (user clicks) are still captured here.
  /^\/api\/abstract-manual-entries\/records\/(sync|forward|revert)$/i,
  // Late/undertime save: the route logs each save that changed something (with
  // computation type and totals); the modules re-save on every load otherwise
  /^\/attendance\/api\/overall_attendance_record\/daily-late-undertime$/i,
  /^\/socket\.io/i,
  // Direct chat is private between the two people: never captured, not even as metadata of what was sent
  /^\/api\/chat\//i,
];

/**
 * Lookups that only read data but are sent as POST (date ranges in the body).
 * They change nothing, so they must not read as "Submitted …"; the pages log
 * what the user actually did (viewed / printed / downloaded) themselves.
 * POST only — e.g. PUT /attendance/api/view-attendance is a real edit.
 */
const READ_ONLY_POST_RE = [
  /^\/api\/me\/clock\/records$/i,
  /^\/api\/me\/clock\/liveness-test\/(challenge|sequence|video)$/i,
  /^\/api\/me\/clock\/face-match-test$/i,
  // Diagnostic GPS evaluation writes no attendance or stored location payload.
  /^\/api\/me\/clock\/location-check$/i,
  // Password check before a protected action — a correct entry is not an action;
  // the route itself logs wrong-password attempts
  /^\/api\/confidential-password\/verify$/i,
  /^\/attendance\/api\/attendance(-raw-batch)?$/i,
  // Time in / time out for a period (Payroll JO loads these when it opens)
  /^\/attendance\/api\/attendance-records$/i,
  /^\/attendance\/api\/view-attendance(-full|-all-users|-all-users-paged)?$/i,
  // Reads device punches; when it also syncs them into attendance records the
  // route logs that write itself ("Synced device punches …"), so a plain reload
  // must not show up as "Created Attendance › All Attendance".
  /^\/attendance\/api\/all-attendance$/i,
  // Attendance Device "All Users": counts / lists are reads; the summary route
  // logs the Load click and bulk-auto-save logs only the days it actually wrote.
  /^\/attendance\/api\/device-attendance-(summary|list)$/i,
  /^\/attendance\/api\/device-modification-summary$/i,
  // Facial Recognition Device: live/monthly punch list, re-fetched on open, on every
  // auto-refresh and on each device push — a view, not a creation
  /^\/attendance\/api\/facial-live$/i,
  /^\/attendance\/api\/bulk-auto-save$/i,
  // "View in DTR Module" only counts records; the route logs "Viewed DTR" itself
  /^\/attendance\/api\/(bulk-)?send-to-dtr$/i,
  // Official-time schedules for a list of employees (DTR pages load these in
  // the background with skipAudit). Reads only; the route logs its own "View"
  // when a person asked for it.
  /^\/officialtimetable\/batch$/i,
  // DTR Overall background reads: computed late/undertime per employee (also
  // loaded before printing) and which DTRs were already printed
  /^\/attendance\/api\/overall_attendance_record\/daily-late-undertime\/batch$/i,
  /^\/attendance\/api\/dtr-print-status$/i,
  // Builds the Appendix 33 payroll file; the page logs "Downloaded Appendix 33 Payroll"
  /^\/PayrollExportRoute\/export-appendix33$/i,
  // Earnings Management lookups when an employee is opened: deduction suggestions,
  // already-applied half days and the deduction context. Reads only — the apply
  // routes (halfday-deduction-apply, leave_request …) write and log themselves.
  /^\/leaveRoute\/leave_request\/(deduction-suggestion|halfday-deduction-suggestion|halfday-deduction-applied-dates|hr-deduction-context)$/i,
];

/**
 * @param {(user, action, table, recordId, target, details) => void} logAudit
 */
const createAuditTrailMiddleware = (logAudit) => (req, res, next) => {
  const started = Date.now();
  const path = String(req.originalUrl || req.url || '').split('?')[0];
  const method = String(req.method || '').toUpperCase();

  const earlyActor = actorFromRequest(req);
  const store = {
    audited: false,
    ip: clientIp(req),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 300) || null,
    auditSource: cleanAuditSource(req.headers['x-audit-source']),
  };
  if (earlyActor) {
    sourceByActor.set(earlyActor, { ip: store.ip, userAgent: store.userAgent, at: started });
  }

  // Keep the error message a failed request answered with
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    res.locals.auditResponseBody = body;
    return originalJson(body);
  };

  res.on('finish', () => {
    const changesData = METHOD_VERB[method] !== undefined;
    const denied = res.statusCode === 403;
    if (!changesData && !denied) return;
    if (SKIP_PATH_RE.some((re) => re.test(path))) return;
    if (method === 'POST' && !denied && READ_ONLY_POST_RE.some((re) => re.test(path))) return;

    setTimeout(() => {
      try {
        const actor = (req.user?.employeeNumber && String(req.user.employeeNumber)) || earlyActor;
        if (!actor) return; // anonymous / expired session — nothing to attribute
        if (store.audited) return; // the route wrote its own, more detailed entry

        const { resource, recordId, employeeNumber } = describePath(path);
        const status = res.statusCode;
        const outcome = denied ? 'denied' : status >= 400 ? 'failed' : 'success';
        const body = res.locals.auditResponseBody;
        const errorMessage =
          status >= 400 && body && typeof body === 'object'
            ? String(body.error || body.message || '').slice(0, 300) || null
            : null;
        const verb = denied ? 'Access denied:' : METHOD_VERB[method];

        // Written in this request's own context so the entry carries its IP / device
        requestStore.run({ ...store, audited: true }, () => logAudit(
          req.user || { employeeNumber: actor },
          `${verb} ${resource}`,
          resource,
          recordId,
          employeeNumber || targetFromBody(req.body),
          {
            generic: true,
            operation: method === 'DELETE' ? 'delete' : method === 'POST' ? 'create' : 'update',
            endpoint: `${method} ${path}`,
            status,
            outcome,
            error_message: errorMessage,
            file: req.file?.originalname || null,
            files: Array.isArray(req.files) ? req.files.map((f) => f.originalname) : undefined,
            changes: method === 'DELETE' || denied || /^\/api\/me\/clock\/attendance\/(challenge|video)$/i.test(path) ? [] : redactPayload(req.body),
          },
        ));
      } catch (e) {
        console.error('[audit] request capture:', e.message);
      }
    }, SETTLE_MS);
  });

  requestStore.run(store, next);
};

module.exports = {
  createAuditTrailMiddleware,
  sourceFor,
  currentAuditSource,
  noteAudited,
  clientIp,
  redactPayload,
};
