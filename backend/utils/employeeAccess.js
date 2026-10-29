const db = require('../db');
const { isAdminRole, employeeNumbersMatch, enrichUserFromDb } = require('../middleware/auth');
const {
  fetchSupervisorDepartments,
  empMatchSql,
  bindEmpMatchParams,
  scopeMatchSql,
  scopeMatchParams,
} = require('./supervisorPageAccess');

/**
 * Who may touch which employee's records.
 *   - admin roles: everyone
 *   - an employee: their own records
 *   - a supervisor: read-only, for employees in their departments
 *     (same department_assignment rule as the supervisor DTR list, expired
 *      assignments included so the view-only list keeps working)
 * Anything else is refused. Checks fail closed: no target means no access.
 */

async function callerEmployeeNumber(req) {
  let caller = String(req.user?.employeeNumber || '').trim();
  if (!caller && req.user) {
    req.user = await enrichUserFromDb(req.user);
    caller = String(req.user?.employeeNumber || '').trim();
  }
  return caller;
}

/** Department codes the caller supervises (view-only list rules). */
async function supervisedDepartmentCodes(caller) {
  if (!caller) return [];
  const { departments } = await fetchSupervisorDepartments(caller, { includeExpired: true });
  return departments.map((d) => d.code).filter(Boolean);
}

/** Whether every target employee belongs to one of the caller's departments. */
async function supervisorCoversAll(caller, targets) {
  const codes = await supervisedDepartmentCodes(caller);
  if (!codes.length) return false;
  const marks = codes.map(() => '?').join(',');
  for (const target of targets) {
    const [rows] = await db.promise().query(
      `SELECT 1 FROM department_assignment da
        WHERE ${empMatchSql('da.employeeNumber')} AND ${scopeMatchSql('da', marks)} LIMIT 1`,
      [...bindEmpMatchParams(target), ...scopeMatchParams(codes)],
    );
    if (!rows.length) return false;
  }
  return true;
}

const toTargets = (raw) =>
  (Array.isArray(raw) ? raw : [raw])
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

/** Decide access for a list of target employee numbers. */
async function canAccessEmployees(req, rawTargets, { write = false } = {}) {
  if (isAdminRole(req.user?.role)) return true;
  const targets = toTargets(rawTargets);
  if (!targets.length) return false;

  const caller = await callerEmployeeNumber(req);
  if (!caller) return false;
  if (targets.every((t) => employeeNumbersMatch(t, caller))) return true;
  if (write) return false; // supervisors are view-only
  return supervisorCoversAll(caller, targets.filter((t) => !employeeNumbersMatch(t, caller)));
}

/**
 * Route guard. `getTargets(req)` returns the employee number(s) the request
 * is about (params, query, body). Use `write: true` for changes.
 */
function requireEmployeeAccess(getTargets, { write = false } = {}) {
  return (req, res, next) => {
    (async () => {
      if (await canAccessEmployees(req, getTargets(req), { write })) return next();
      return res.status(403).json({ error: 'Access denied' });
    })().catch(next);
  };
}

/**
 * Guard for routes keyed by a row id (PUT/DELETE /thing/:id). The row's owner
 * is read from the table, and — if the body names an owner — that owner must
 * be allowed too, so a row cannot be handed to someone else.
 * `table` and `ownerColumn` are code constants, never request input.
 */
function requireRowOwner(table, { ownerColumn = 'person_id', bodyField = 'person_id', idParam = 'id' } = {}) {
  return (req, res, next) => {
    (async () => {
      if (isAdminRole(req.user?.role)) return next();
      const [rows] = await db.promise().query(`SELECT ${ownerColumn} AS owner FROM ${table} WHERE id = ? LIMIT 1`, [
        req.params[idParam],
      ]);
      if (!rows.length) return res.status(404).json({ error: 'Record not found' });
      const targets = [rows[0].owner];
      if (bodyField && req.body?.[bodyField] !== undefined && req.body[bodyField] !== null && req.body[bodyField] !== '') {
        targets.push(req.body[bodyField]);
      }
      if (await canAccessEmployees(req, targets, { write: true })) return next();
      return res.status(403).json({ error: 'Access denied' });
    })().catch(next);
  };
}

/**
 * Scope for list endpoints. Admins see everything; everyone else sees their
 * own rows, plus their departments' employees when they supervise any.
 * Returns { all: true } or { numbers: [...] }.
 */
async function employeeScope(req) {
  if (isAdminRole(req.user?.role)) return { all: true };
  const caller = await callerEmployeeNumber(req);
  if (!caller) return { numbers: [] };
  const numbers = new Set([caller]);

  const codes = await supervisedDepartmentCodes(caller);
  if (codes.length) {
    const [rows] = await db
      .promise()
      .query(
        `SELECT employeeNumber FROM department_assignment da WHERE ${scopeMatchSql('da', codes.map(() => '?').join(','))}`,
        scopeMatchParams(codes),
      );
    rows.forEach((r) => r.employeeNumber && numbers.add(String(r.employeeNumber).trim()));
  }
  return { numbers: [...numbers] };
}

/**
 * `WHERE`/`AND` fragment limiting `column` to the scope.
 * `column` is a code constant. Returns { sql, params }.
 */
function scopeClause(scope, column, keyword = 'WHERE') {
  if (scope.all) return { sql: '', params: [] };
  if (!scope.numbers.length) return { sql: ` ${keyword} 1 = 0`, params: [] };
  return { sql: ` ${keyword} ${column} IN (?)`, params: [scope.numbers] };
}

const normalizeEmp = (v) => {
  const s = String(v ?? '').trim();
  return /^\d+$/.test(s) ? s.replace(/^0+/, '') || '0' : s;
};

/**
 * Route middleware for existing list endpoints that return an array of rows:
 * non-admins only get the rows whose `field` (e.g. 'person_id') is in their
 * scope. Done on the response, so the route's own query stays untouched.
 * Rows without the field are dropped (fail closed).
 */
function scopeListResponse(field = 'person_id') {
  return (req, res, next) => {
    (async () => {
      const scope = await employeeScope(req);
      if (scope.all) return next();
      const allowed = new Set(scope.numbers.map(normalizeEmp));
      const filter = (body) => (Array.isArray(body) ? body.filter((r) => allowed.has(normalizeEmp(r?.[field]))) : body);
      const json = res.json.bind(res);
      const send = res.send.bind(res);
      res.json = (body) => json(filter(body));
      res.send = (body) => send(filter(body));
      next();
    })().catch(next);
  };
}

module.exports = {
  callerEmployeeNumber,
  canAccessEmployees,
  requireEmployeeAccess,
  requireRowOwner,
  employeeScope,
  scopeClause,
  scopeListResponse,
};
