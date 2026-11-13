/**
 * Turns payroll_processed rows into an Appendix33Run.
 *
 * This is the only place that knows both the database column names and the export
 * contract. The filler downstream of it never sees a payroll_processed row.
 */

const { normaliseEmployee } = require('./contract');
const { periodLabels } = require('./fillAppendix33');
const M = require('./appendix33Map');
const { getResolved, resolveScopeTemplate, resolveCustomTabScope } = require('./positionOverrides');

/**
 * Resolves which Appendix 33 block a payroll row belongs to.
 * An allowed department code wins (so CCJE with tabs-automatic stays CCJE even when
 * the employee is Temporary). Employment category is used only when the department
 * is not on the allow-list (GEN.AD / TEMPO people in an unmapped office).
 *
 * @param {Object} row
 * @param {{departments: Object, employmentTypes: Object}} maps
 * @returns {{key:string, blueprintKey:string|null}|null}
 */
function resolveDepartmentScope(code, maps) {
  const normalized = code == null ? '' : String(code).trim();
  if (!normalized) return null;

  const directKey = normalized;
  const matchingKey = directKey && maps.departments?.[directKey] != null
    ? directKey
    : Object.keys(maps.departments || {}).find(
      (key) => String(key).trim().toUpperCase() === normalized.toUpperCase(),
    );
  if (!matchingKey) return null;

  return resolveScopeTemplate(maps.departments[matchingKey], matchingKey);
}

/**
 * The same lookup for the other axis: a payroll charge target that names an
 * employment category enabled in the layout. The target is stored either as the
 * Employment Category module's label ("Group | Type") or as the bare type name,
 * while the layout map is keyed by type name.
 *
 * @param {string} value
 * @param {{departments: Object, employmentTypes: Object}} maps
 * @returns {{key:string, blueprintKey:string|null}|null}
 */
function resolveEmploymentTypeScope(value, maps) {
  const normalized = value == null ? '' : String(value).trim();
  if (!normalized) return null;

  const candidates = [normalized.toUpperCase()];
  const sep = normalized.indexOf('|');
  if (sep > -1) candidates.push(normalized.slice(sep + 1).trim().toUpperCase());

  const matchingKey = Object.keys(maps.employmentTypes || {}).find(
    (key) => candidates.includes(String(key).trim().toUpperCase()),
  );
  if (!matchingKey) return null;

  return resolveScopeTemplate(maps.employmentTypes[matchingKey], matchingKey);
}

function resolveRowScope(row, maps) {
  // A valid budget target is the payroll charge and takes precedence over the
  // employee's real department. The target is either a department code or an
  // employment category name — department_assignment.budgetType says which — so
  // it is resolved on its own axis. If a previously saved target is no longer
  // enabled, ignore it and fall back to the real department rather than routing
  // the employee through an unrelated block.
  const budget = row.budgetDepartment == null ? '' : String(row.budgetDepartment).trim();
  const budgetKind = String(row.budgetType || '').trim().toLowerCase();
  const budgetIsCategory = budgetKind === 'employment_category';
  let budgetScope;
  if (budgetKind === 'custom_tab') {
    // A tab added by name in Payroll (e.g. "New-NonTeach"): its own block of sheets.
    budgetScope = resolveCustomTabScope(budget, maps);
  } else {
    budgetScope = budgetIsCategory
      ? resolveEmploymentTypeScope(budget, maps)
      : resolveDepartmentScope(budget, maps);
  }
  if (budgetScope) return budgetScope;

  const realCode = row.department == null ? '' : String(row.department).trim();
  const departmentScope = resolveDepartmentScope(realCode, maps);
  if (departmentScope) return departmentScope;

  return resolveEmploymentTypeScope(row.employmentTypeName, maps);
}

/** @returns {string|null} template key only, kept for callers that do not need the blueprint */
function resolveTemplateKey(row, maps) {
  return resolveRowScope(row, maps)?.key || null;
}

/**
 * Groups rows by template department and normalises each into an Appendix33Employee.
 *
 * Rows whose department / employment category is not on the allow-list are collected
 * into `unmapped` rather than dropped, so the caller can refuse the export and say
 * whose pay would have gone missing. Allowed scopes with no tab set of their own come
 * back in `blueprints`, telling the filler which block to copy for them. Employees are
 * sorted by name to match how the sheets have always been ordered by hand.
 *
 * @param {Object[]} rows payroll_processed rows (may include employmentTypeName)
 * @param {{month:number|string, year:number|string, payrollNoSeed?:string, quincena?:string,
 *          forceScope?:{key:string, blueprintKey:string|null}}} period
 *        `forceScope` puts every row in one block. A scoped download has already
 *        filtered the query to that department / category, so per-row routing would
 *        only scatter those employees into blocks the download will not show.
 * @returns {{run: import('./contract').Appendix33Run, unmapped: Object[], counts: Object, blueprints: Object.<string,string>}}
 */
function buildRun(rows, period) {
  const month = Number(period.month);
  const year = Number(period.year);
  const { periodLabel, periodShort, daysInPeriod } = periodLabels(month, year);

  const departments = {};
  for (const key of M.DEPARTMENT_KEYS) departments[key] = [];

  /** generated key -> blueprint key it should be copied from */
  const blueprints = {};
  const unmappedCounts = new Map();
  const maps = getResolved();
  const forceScope = period.forceScope || null;

  for (const row of rows) {
    const scope = forceScope || resolveRowScope(row, maps);
    if (!scope) {
      const typeName = row.employmentTypeName == null ? '' : String(row.employmentTypeName).trim();
      const code = row.department == null ? '' : String(row.department).trim();
      const label = typeName
        ? `emp:${typeName}`
        : (code || '(no department)');
      unmappedCounts.set(label, (unmappedCounts.get(label) || 0) + 1);
      continue;
    }

    if (!departments[scope.key]) departments[scope.key] = [];
    if (scope.blueprintKey) blueprints[scope.key] = scope.blueprintKey;

    const mapped = {};
    for (const [dbField, contractField] of Object.entries(M.DB_FIELD_TO_CONTRACT)) {
      mapped[contractField] = row[dbField];
    }
    for (const field of M.UNSOURCED_CONTRACT_FIELDS) mapped[field] = 0;

    departments[scope.key].push(normaliseEmployee(mapped));
  }

  const counts = {};
  for (const key of Object.keys(departments)) {
    departments[key].sort((a, b) => a.name.localeCompare(b.name, 'en'));
    counts[key] = departments[key].length;
  }

  return {
    run: {
      periodLabel,
      periodShort,
      monthCode: String(month).padStart(2, '0'),
      payrollNoSeed: period.payrollNoSeed || '',
      quincena: period.quincena || '',
      daysInPeriod,
      departments,
    },
    unmapped: [...unmappedCounts.entries()].map(([department, count]) => ({ department, count })),
    counts,
    blueprints,
    // custom tab name -> the template key its sheets were generated under
    customScopes: Object.fromEntries(
      (maps.customTabs || []).map((name) => [name, resolveCustomTabScope(name, maps)?.key]).filter(([, key]) => key),
    ),
  };
}

module.exports = { buildRun, resolveTemplateKey, resolveRowScope };
