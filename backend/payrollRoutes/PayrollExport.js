const fs = require('fs');
const path = require('path');
const db = require('../db');
const express = require('express');
const multer = require('multer');
const router = express.Router();
const { authenticateToken, requireAdmin, requireTechnical, logAudit } = require('../middleware/auth');
const { auditDiff } = require('../utils/auditChanges');
const { buildRun } = require('../services/payrollTemplate/buildRun');
const {
  fillAppendix33,
  blankAppendix33,
  Appendix33CapacityError,
  Appendix33MappingError,
  MONTH_NAMES,
} = require('../services/payrollTemplate/fillAppendix33');
const {
  describeLayout,
  saveOverrides,
  resetOverrides,
  FIELD_META,
} = require('../services/payrollTemplate/positionOverrides');
const {
  listTemplates,
  getActiveTemplate,
  addTemplate,
  setActive,
  setInactive,
  removeTemplate,
  readTemplateBuffer,
} = require('../services/payrollTemplate/templateStore');
const {
  getResolved,
  resolveScopeTemplate,
  resolveCustomTabScope,
  addCustomTab,
  removeCustomTab,
  CUSTOM_TAB_MAX,
} = require('../services/payrollTemplate/positionOverrides');
const { XlsmPackage } = require('../services/payrollTemplate/xlsmPatcher');
const M = require('../services/payrollTemplate/appendix33Map');
const { buildAppendix33Preview } = require('../services/payrollTemplate/previewAppendix33');
const { applyCellEdits, EditError } = require('../services/payrollTemplate/applyEdits');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const XLSM_MIME = 'application/vnd.ms-excel.sheet.macroEnabled.12';

const PAYROLL_SELECT = `
  SELECT
    pp.*,
    NULLIF(bd.budgetCode, '') AS budgetDepartment,
    NULLIF(bd.budgetType, '') AS budgetType,
    etc.typeName AS employmentTypeName,
    etc.id AS employmentTypeId
  FROM payroll_processed pp
  LEFT JOIN (
    SELECT ec1.employeeNumber, ec1.employmentCategory
    FROM employment_category ec1
    INNER JOIN (
      SELECT employeeNumber, MAX(id) AS max_id
      FROM employment_category
      GROUP BY employeeNumber
    ) latest ON latest.max_id = ec1.id
  ) ec ON CAST(ec.employeeNumber AS CHAR) = CAST(pp.employeeNumber AS CHAR)
  LEFT JOIN employment_type_config etc
    ON etc.id = ec.employmentCategory
  LEFT JOIN (
    SELECT da1.employeeNumber, da1.budgetCode, da1.budgetType
    FROM department_assignment da1
    INNER JOIN (
      SELECT employeeNumber, MAX(id) AS max_id
      FROM department_assignment
      GROUP BY employeeNumber
    ) da_latest ON da_latest.max_id = da1.id
  ) bd ON CAST(bd.employeeNumber AS CHAR) = CAST(pp.employeeNumber AS CHAR)
`;

/**
 * A Budget Department (payroll charge) is optional. An employee without one is still
 * exported, routed by their real department / employment category (see buildRun's
 * resolveRowScope). Those employees are only counted and listed so the download can
 * warn about them — the warning never blocks the export.
 */
const hasBudgetTarget = (row) => String(row?.budgetDepartment ?? '').trim() !== '';

function parseExportPeriod(source = {}) {
  const month = Number(source.month);
  const year = Number(source.year);
  const department = String(source.department || '').trim();
  const employmentType = String(source.employmentType || '').trim();
  const customTab = String(source.customTab || '').trim();
  const includeAll = (!department || department.toLowerCase() === 'all')
    && !employmentType && !customTab;

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { error: 'A month between 1 and 12 is required' };
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { error: 'A four digit year is required' };
  }
  if ([department, employmentType, customTab].filter(Boolean).length > 1) {
    return { error: 'Choose either a department, an employment category or a custom tab, not several' };
  }

  const maps = getResolved();
  const allowedDepartments = Object.keys(maps.departments || {});
  const allowedEmploymentTypes = Object.keys(maps.employmentTypes || {});
  const customTabNames = (maps.customTabs || []).map((n) => String(n).toUpperCase());

  if (includeAll && !allowedDepartments.length && !allowedEmploymentTypes.length && !customTabNames.length) {
    return {
      error: 'No departments or employment categories are enabled for Appendix 33 download. '
        + 'Configure them under Appendix 33 layout first.',
    };
  }

  const periodPrefix = `${year}-${String(month).padStart(2, '0')}`;
  const periodName = `${MONTH_NAMES[month - 1]} ${year}`;
  const params = [periodPrefix];
  let where = 'LEFT(pp.startDate, 7) = ?';

  // Only an enabled budget target overrides the employee's real department. The
  // target is either a department code or an employment category name, and the two
  // axes are kept apart: a row charged to an enabled department becomes that
  // department, while a row charged to an enabled employment category becomes a
  // marker no department filter can match — it belongs to that category's block.
  // Older records may contain a target that was later disabled; those rows fall
  // back to their real department instead of disappearing from a scoped export.
  const budgetKindSql = "COALESCE(bd.budgetType, 'department')";
  const isCategoryTargetSql = `${budgetKindSql} = 'employment_category'`;
  const effectiveDepartmentCases = [];
  const effectiveDepartmentParams = [];
  // An employee charged to a custom tab belongs to that tab only, not to the
  // department they really work in.
  const isCustomTabSql = "COALESCE(bd.budgetType, '') = 'custom_tab'";
  const customTabMatchSql = customTabNames.length
    ? `(${isCustomTabSql} AND UPPER(bd.budgetCode) IN (${customTabNames.map(() => '?').join(',')}))`
    : '';
  if (customTabNames.length) {
    effectiveDepartmentCases.push(`WHEN ${customTabMatchSql} THEN CONCAT('@tab:', bd.budgetCode)`);
    effectiveDepartmentParams.push(...customTabNames);
  }
  if (allowedEmploymentTypes.length) {
    // A category target is stored as the module's label "Group | Type", so it
    // matches the layout either whole or by the type name after the last " | ".
    const empMarks = allowedEmploymentTypes.map(() => '?').join(',');
    effectiveDepartmentCases.push(
      `WHEN ${isCategoryTargetSql} AND (bd.budgetCode IN (${empMarks}) `
        + `OR SUBSTRING_INDEX(bd.budgetCode, ' | ', -1) IN (${empMarks})) `
        + "THEN CONCAT('@emp:', bd.budgetCode)",
    );
    effectiveDepartmentParams.push(...allowedEmploymentTypes, ...allowedEmploymentTypes);
  }
  if (allowedDepartments.length) {
    effectiveDepartmentCases.push(
      `WHEN NOT (${isCategoryTargetSql}) AND bd.budgetCode IN (${allowedDepartments.map(() => '?').join(',')}) `
        + 'THEN bd.budgetCode',
    );
    effectiveDepartmentParams.push(...allowedDepartments);
  }
  const effectiveDepartmentSql = effectiveDepartmentCases.length
    ? `CASE ${effectiveDepartmentCases.join(' ')} ELSE pp.department END`
    : 'pp.department';

  if (department && department.toLowerCase() !== 'all') {
    where += ` AND ${effectiveDepartmentSql} = ?`;
    params.push(...effectiveDepartmentParams, department);
  } else if (customTab) {
    where += ` AND ${isCustomTabSql} AND UPPER(bd.budgetCode) = ?`;
    params.push(customTab.toUpperCase());
  } else if (employmentType) {
    // The category's own employees, plus anyone whose pay is charged to it
    // (stored as "Group | Type", so match the whole label or its type name).
    where += ` AND ((etc.typeName = ? AND NOT (${isCustomTabSql})) OR (${isCategoryTargetSql} AND `
      + `(bd.budgetCode = ? OR SUBSTRING_INDEX(bd.budgetCode, ' | ', -1) = ?)))`;
    params.push(employmentType, employmentType, employmentType);
  } else if (includeAll) {
    // Only employees under an enabled department, employment category, or charge target.
    const parts = [];
    if (allowedDepartments.length) {
      parts.push(`${effectiveDepartmentSql} IN (${allowedDepartments.map(() => '?').join(',')})`);
      params.push(...effectiveDepartmentParams, ...allowedDepartments);
    }
    if (allowedEmploymentTypes.length) {
      const marks = allowedEmploymentTypes.map(() => '?').join(',');
      parts.push(
        `(etc.typeName IN (${marks}) OR (${isCategoryTargetSql} AND `
          + `(bd.budgetCode IN (${marks}) OR SUBSTRING_INDEX(bd.budgetCode, ' | ', -1) IN (${marks}))))`,
      );
      params.push(...allowedEmploymentTypes, ...allowedEmploymentTypes, ...allowedEmploymentTypes);
    }
    if (customTabNames.length) {
      parts.push(customTabMatchSql);
      params.push(...customTabNames);
    }
    where += ` AND (${parts.join(' OR ')})`;
  }

  return {
    month,
    year,
    department: department && department.toLowerCase() !== 'all' ? department : '',
    employmentType,
    customTab,
    includeAll,
    periodPrefix,
    periodName,
    params,
    where,
  };
}

function emptyFilterMessage(parsed) {
  if (parsed.customTab) {
    return `No finalized payroll found for ${parsed.periodName} in the "${parsed.customTab}" tab. `
      + 'Add employees to the tab first.';
  }
  if (parsed.employmentType) {
    return `No finalized payroll found for ${parsed.periodName} in employment category "${parsed.employmentType}"`;
  }
  if (parsed.department) {
    return `No finalized payroll found for ${parsed.periodName} in department ${parsed.department}`;
  }
  return `No finalized payroll found for ${parsed.periodName}`;
}

/**
 * Departments / employment categories must be mapped in Appendix 33 settings
 * before they can be downloaded. Unmapped scopes are refused.
 */
function assertExportScopeAllowed(parsed) {
  const maps = getResolved();
  if (parsed.customTab && !resolveCustomTabScope(parsed.customTab, maps)) {
    return { error: `The custom tab "${parsed.customTab}" does not exist.` };
  }
  if (parsed.department) {
    if (!maps.departments?.[parsed.department]) {
      return {
        error: `Department ${parsed.department} is not enabled for Appendix 33 download. `
          + 'Map it under Appendix 33 layout → Departments first.',
      };
    }
  }
  if (parsed.employmentType) {
    if (!maps.employmentTypes?.[parsed.employmentType]) {
      return {
        error: `Employment category "${parsed.employmentType}" is not enabled for Appendix 33 download. `
          + 'Map it under Appendix 33 layout → Employment categories first.',
      };
    }
  }
  return null;
}

/**
 * GET /PayrollExportRoute/export-appendix33/scopes
 * Departments and employment categories enabled for download (mapped in settings).
 */
router.get('/export-appendix33/scopes', authenticateToken, requireAdmin, (req, res) => {
  const maps = getResolved();
  const deptCodes = Object.keys(maps.departments || {}).sort();
  const empNames = Object.keys(maps.employmentTypes || {}).sort((a, b) => a.localeCompare(b));

  db.query('SELECT code, description FROM department_table ORDER BY code', (err, deptRows) => {
    if (err) {
      console.error('Appendix 33 scopes: department_table query failed', err);
      return res.status(500).json({ error: 'Could not read departments' });
    }

    const deptMeta = new Map((deptRows || []).map((d) => [d.code, d.description || d.code]));
    const departments = deptCodes.map((code) => {
      const scope = resolveScopeTemplate(maps.departments[code], code);
      return {
        code,
        description: deptMeta.get(code) || code,
        templateKey: scope?.key || '',
        generated: Boolean(scope?.blueprintKey),
      };
    });

    db.query(
      `SELECT id, parentGroup, typeName, isActive
       FROM employment_type_config
       ORDER BY sortOrder ASC, parentGroup ASC, typeName ASC`,
      (empErr, empRows) => {
        if (empErr) {
          console.error('Appendix 33 scopes: employment_type_config query failed', empErr);
          return res.status(500).json({ error: 'Could not read employment categories' });
        }

        // Categories are mapped by typeName alone, so one entry can cover the same
        // subcategory in several groups (e.g. "Tempo" under Academic 30 and
        // Academic 40). Keep every group so the menu says who is included.
        const empMeta = new Map();
        (empRows || []).forEach((row) => {
          const groups = empMeta.get(row.typeName) || [];
          const group = row.parentGroup || '';
          if (group && !groups.includes(group)) groups.push(group);
          empMeta.set(row.typeName, groups);
        });

        const employmentTypes = empNames.map((typeName) => {
          const scope = resolveScopeTemplate(maps.employmentTypes[typeName], typeName);
          const groups = empMeta.get(typeName) || [];
          return {
            typeName,
            parentGroup: groups.join(' + '),
            parentGroups: groups,
            templateKey: scope?.key || '',
            generated: Boolean(scope?.blueprintKey),
          };
        });

        res.json({
          departments,
          employmentTypes,
          customTabs: (maps.customTabs || []).map((name) => ({ name })),
          customTabMaxLength: CUSTOM_TAB_MAX,
        });
      },
    );
  });
});

/**
 * Which blocks a download is for. `scopes` is a list in the same form the download
 * dialog uses: "dept:CEN", "emp:Temporary", "tab:New-NonTeach" (an array, or JSON in a
 * query string). Without it the older single department / employmentType / customTab
 * fields still work, and none of them means every enabled block.
 */
function parseScopeSelections(source = {}) {
  let raw = source.scopes;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { error: 'The selected tabs could not be read.' };
    }
  }
  if (Array.isArray(raw) && raw.length) {
    if (raw.length > 100) return { error: 'Too many tabs selected at once.' };
    const out = [];
    const seen = new Set();
    for (const item of raw) {
      const text = String(item ?? '');
      const sep = text.indexOf(':');
      const kind = sep > -1 ? text.slice(0, sep) : '';
      const value = sep > -1 ? text.slice(sep + 1).trim() : '';
      if (!value || !['dept', 'emp', 'tab'].includes(kind)) return { error: '"' + text + '" is not a valid tab.' };
      if (seen.has(text)) continue;
      seen.add(text);
      out.push(kind === 'dept' ? { department: value } : kind === 'emp' ? { employmentType: value } : { customTab: value });
    }
    return { selections: out };
  }
  const legacy = {
    department: source.department,
    employmentType: source.employmentType,
    customTab: source.customTab,
  };
  const hasAny = [legacy.department, legacy.employmentType, legacy.customTab]
    .some((v) => String(v ?? '').trim() !== '');
  return { selections: hasAny ? [legacy] : [] };
}

/** The sheet block a parsed single scope is written onto, or null when it has none. */
function scopeForParsed(parsed, maps) {
  if (parsed.customTab) return resolveCustomTabScope(parsed.customTab, maps);
  if (parsed.employmentType) {
    return resolveScopeTemplate(maps.employmentTypes?.[parsed.employmentType], parsed.employmentType);
  }
  return resolveScopeTemplate(maps.departments?.[parsed.department], parsed.department);
}

/**
 * Validates the period and every selected block. One entry per selection (a single
 * "all enabled" entry when nothing is selected): { parsed, scope }.
 */
function prepareExportItems(source) {
  const picked = parseScopeSelections(source);
  if (picked.error) return { status: 400, error: picked.error };
  const list = picked.selections.length ? picked.selections : [{}];
  const maps = getResolved();
  const items = [];
  for (const selection of list) {
    const parsed = parseExportPeriod({ month: source.month, year: source.year, ...selection });
    if (parsed.error) return { status: 400, error: parsed.error };
    const scopeError = assertExportScopeAllowed(parsed);
    if (scopeError) return { status: 403, error: scopeError.error };

    let scope = null;
    if (!parsed.includeAll) {
      scope = scopeForParsed(parsed, maps);
      if (!scope) {
        const label = parsed.customTab || parsed.employmentType || parsed.department;
        return { status: 422, error: '"' + label + '" is not enabled for Appendix 33 download.' };
      }
    }
    items.push({ parsed, scope });
  }
  return { items };
}

/**
 * Payroll rows for each selected block. A row belongs to the first block that selects
 * it, so choosing overlapping blocks (a department and a category it also falls in)
 * never lists the same payroll record twice.
 */
async function loadExportRows(items) {
  const seen = new Set();
  const perItem = [];
  for (const item of items) {
    const [rows] = await db.promise().query(
      PAYROLL_SELECT + ' WHERE ' + item.parsed.where,
      item.parsed.params,
    );
    const fresh = [];
    for (const row of rows) {
      const key = [row.id ?? '', row.employeeNumber, row.startDate, row.endDate].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push(row);
    }
    perItem.push(fresh);
  }
  return perItem;
}

/** Merges the per-selection runs into one run, so every selected block is in the workbook. */
function mergeBuiltRuns(list) {
  if (list.length === 1) return list[0];
  const departments = {};
  for (const built of list) {
    for (const [key, employees] of Object.entries(built.run.departments || {})) {
      (departments[key] = departments[key] || []).push(...employees);
    }
  }
  const counts = {};
  for (const key of Object.keys(departments)) {
    departments[key].sort((a, b) => a.name.localeCompare(b.name, 'en'));
    counts[key] = departments[key].length;
  }
  return {
    run: { ...list[0].run, departments },
    unmapped: list.flatMap((b) => b.unmapped || []),
    counts,
    blueprints: Object.assign({}, ...list.map((b) => b.blueprints || {})),
    customScopes: Object.assign({}, ...list.map((b) => b.customScopes || {})),
  };
}

/**
 * GET /PayrollExportRoute/export-appendix33/availability
 * Query: month, year, scopes? (JSON list such as ["dept:CEN","tab:New-NonTeach"])
 *        or the older department? / employmentType? / customTab?
 */
router.get('/export-appendix33/availability', authenticateToken, requireAdmin, async (req, res) => {
  const prepared = prepareExportItems(req.query);
  if (prepared.error) {
    return res.status(prepared.status).json({ error: prepared.error, available: false, count: 0 });
  }

  let rows;
  try {
    rows = (await loadExportRows(prepared.items)).flat();
  } catch (err) {
    console.error('Appendix 33 availability: query failed', err);
    return res.status(500).json({ error: 'Could not check finalized payroll', available: false, count: 0 });
  }

  // Warning only: employees without a Budget Department ARE exported, under their own
  // department / category.
  const byEmployee = new Map();
  rows.filter((r) => !hasBudgetTarget(r)).forEach((r) => {
    const key = String(r.employeeNumber);
    const entry = byEmployee.get(key) || {
      employeeNumber: r.employeeNumber,
      name: r.name || '',
      department: r.department || '',
      employmentType: r.employmentTypeName || '',
      records: 0,
    };
    entry.records += 1;
    byEmployee.set(key, entry);
  });
  const noBudgetEmployees = [...byEmployee.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const first = prepared.items[0].parsed;
  const single = prepared.items.length === 1 ? first : null;

  res.json({
    available: rows.length > 0,
    count: rows.length,
    noBudget: noBudgetEmployees.reduce((n, e) => n + e.records, 0),
    noBudgetEmployees,
    skippedNoBudget: 0,
    skippedEmployees: [],
    month: first.month,
    year: first.year,
    department: single?.department || null,
    employmentType: single?.employmentType || null,
    periodName: first.periodName,
    selectedBlocks: prepared.items.filter((i) => i.scope).length,
  });
});

/**
 * Renames each custom tab's generated sheets to "<name>-WTAX" / "<name>-PAY" /
 * "<name>-DEDS". Every formula pointing at the old names (the SUMMARY rows) follows.
 * @param {Buffer} buffer
 * @param {[string, string][]} tabs [custom tab name, template key] pairs
 */
function renameCustomTabSheets(buffer, tabs) {
  const pkg = XlsmPackage.load(buffer);
  for (const [tabName, key] of tabs) {
    const from = M.sheetNames(key, M.TEMPLATE_SHAPE_MULTI);
    const to = { wtax: `${tabName}-WTAX`, pay: `${tabName}-PAY`, deds: `${tabName}-DEDS` };
    for (const kind of ['wtax', 'pay', 'deds']) {
      const names = pkg.sheetNames();
      if (!names.includes(from[kind]) || names.includes(to[kind])) continue;
      pkg.renameSheet(from[kind], to[kind]);
    }
  }
  pkg.setFullCalcOnLoad();
  return pkg.toBuffer();
}

/**
 * POST /PayrollExportRoute/export-appendix33
 * Body: { month, year, scopes?, payrollNoSeed?, quincena?, trimEmptyRows? }
 *
 * `scopes` lists the blocks to export ("dept:CEN", "emp:Temporary",
 * "tab:New-NonTeach"); leave it out for every enabled department and category.
 * The older single department / employmentType / customTab fields still work.
 */
router.post('/export-appendix33', authenticateToken, requireAdmin, async (req, res) => {
  const prepared = prepareExportItems(req.body || {});
  if (prepared.error) return res.status(prepared.status).json({ error: prepared.error });
  const { items } = prepared;
  const { month, year, periodName } = items[0].parsed;

  let perItem;
  try {
    perItem = await loadExportRows(items);
  } catch (err) {
    console.error('Appendix 33 export: query failed', err);
    return res.status(500).json({ error: 'Could not read finalized payroll' });
  }

  const rows = perItem.flat();
  if (!rows.length) {
    return res.status(404).json({
      error: items.length === 1
        ? emptyFilterMessage(items[0].parsed)
        : 'No finalized payroll found for ' + periodName + ' in the selected tabs.',
    });
  }

  // Employees with no Budget Department are still exported (routed by their real
  // department / category); they are only counted so the UI can warn.
  const noBudget = rows.filter((r) => !hasBudgetTarget(r)).length;

  // Each selection is built on its own: a scoped block puts all of its employees in
  // that block (forceScope), exactly as a single-block download always has.
  let built;
  try {
    built = mergeBuiltRuns(items.map((item, i) => buildRun(perItem[i], {
      month,
      year,
      payrollNoSeed: req.body?.payrollNoSeed,
      quincena: req.body?.quincena,
      forceScope: item.scope,
    })));
  } catch (buildErr) {
    console.error('Appendix 33 export: could not build run', buildErr);
    return res.status(500).json({ error: 'Could not prepare payroll data for export' });
  }

  if (built.unmapped.length) {
    return res.status(422).json({
      error: 'Some employees have no Appendix 33 sheet mapping (department or '
        + 'employment category), so the export was stopped rather than leaving '
        + 'those employees off the payroll.',
      unmapped: built.unmapped,
    });
  }

  const blueprints = { ...(built.blueprints || {}) };
  for (const { scope } of items) {
    if (scope?.blueprintKey) blueprints[scope.key] = scope.blueprintKey;
  }
  const onlyDepartmentKeys = [...new Set(items.filter((i) => i.scope).map((i) => i.scope.key))];
  const onlyDepartmentKey = onlyDepartmentKeys.length === 1 ? onlyDepartmentKeys[0] : null;

  let deptRows;
  try {
    [deptRows] = await db.promise().query('SELECT code, description FROM department_table');
  } catch (titleErr) {
    console.error('Appendix 33 export: department titles query failed', titleErr);
    return res.status(500).json({ error: 'Could not generate the payroll workbook' });
  }

  const departmentTitles = {};
  for (const row of deptRows || []) {
    const code = String(row.code || '').trim();
    if (!code) continue;
    departmentTitles[code] = String(row.description || code).trim().toUpperCase();
  }
  // Titles set in the Appendix 33 layout win over the department description,
  // keyed by the sheet block the department / category is exported onto.
  const configured = getResolved();
  const applyConfiguredTitles = (titleMap, scopeMap) => {
    for (const [name, title] of Object.entries(titleMap || {})) {
      const target = resolveScopeTemplate(scopeMap?.[name], name);
      if (target?.key) departmentTitles[target.key] = title;
    }
  };
  applyConfiguredTitles(configured.departmentTitles, configured.departments);
  applyConfiguredTitles(configured.employmentTypeTitles, configured.employmentTypes);
  // A custom tab's heading is its own name, as typed.
  for (const [tabName, key] of Object.entries(built.customScopes || {})) {
    departmentTitles[key] = tabName;
  }
  // A selected block's heading: configured title, else the department's description,
  // else the template's own name for that block.
  for (const { parsed, scope } of items) {
    if (!scope) continue;
    const { department, employmentType, customTab } = parsed;
    if (customTab) {
      departmentTitles[scope.key] = scope.tabName || customTab;
      continue;
    }
    const customTitle = employmentType
      ? configured.employmentTypeTitles?.[employmentType]
      : configured.departmentTitles?.[department];
    if (customTitle) {
      departmentTitles[scope.key] = customTitle;
    } else if (department && departmentTitles[department]) {
      departmentTitles[scope.key] = departmentTitles[department];
    } else {
      const known = M.DEPARTMENTS.find((d) => d.key === scope.key);
      departmentTitles[scope.key] = known
        ? known.title
        : String(employmentType || department).toUpperCase();
    }
  }
  const onlyDepartmentTitle = onlyDepartmentKey ? departmentTitles[onlyDepartmentKey] || '' : '';

  let buffer;
  try {
    buffer = fillAppendix33(built.run, {
      onlyDepartmentKey,
      onlyDepartmentKeys,
      onlyDepartmentTitle,
      departmentTitles,
      blueprints,
      // Unused employee rows are hidden so the totals follow the last employee.
      trimEmptyRows: req.body?.trimEmptyRows !== false,
    });
  } catch (fillErr) {
    if (fillErr instanceof Appendix33CapacityError) {
      return res.status(422).json({ error: fillErr.message, overflows: fillErr.overflows });
    }
    if (fillErr instanceof Appendix33MappingError) {
      return res.status(422).json({ error: fillErr.message, unmapped: fillErr.unmapped });
    }
    console.error('Appendix 33 export: fill failed', fillErr);
    return res.status(500).json({ error: 'Could not generate the payroll workbook' });
  }

  // Custom tabs get their own tab names: "<name>-WTAX", "<name>-PAY", "<name>-DEDS".
  try {
    const used = Object.entries(built.customScopes || {})
      .filter(([, key]) => (built.counts?.[key] || 0) > 0 || onlyDepartmentKeys.includes(key));
    if (used.length) buffer = renameCustomTabSheets(buffer, used);
  } catch (renameErr) {
    console.error('Appendix 33 export: could not name custom tab sheets', renameErr);
    return res.status(500).json({ error: 'Could not generate the payroll workbook' });
  }

  const labels = items
    .filter((i) => !i.parsed.includeAll)
    .map((i) => i.parsed.customTab || i.parsed.employmentType || i.parsed.department)
    .filter(Boolean)
    .map((label) => String(label).replace(/[^\w.-]+/g, '_'));
  const scopeSuffix = !labels.length ? '' : labels.length <= 3 ? '_' + labels.join('+') : '_' + labels.length + '_tabs';
  const filename = 'EARIST_Payroll_' + MONTH_NAMES[month - 1] + '_' + year + scopeSuffix + '.xlsm';
  const active = getActiveTemplate();

  // Preview: the same workbook, drawn as JSON for the on-screen preview, plus the
  // file itself so the Download button saves exactly what was previewed.
  if (req.body?.preview === true || req.query.preview === '1') {
    let preview = null;
    let previewError = '';
    try {
      preview = buildAppendix33Preview(buffer);
    } catch (previewErr) {
      console.error('Appendix 33 export: preview failed', previewErr);
      previewError = 'The preview could not be drawn, but the workbook is ready to download.';
    }
    return res.json({
      filename,
      mime: XLSM_MIME,
      file: buffer.toString('base64'),
      employees: rows.length,
      noBudget,
      skippedNoBudget: 0,
      template: active ? active.name : '',
      templateId: active ? active.id : '',
      preview,
      previewError,
    });
  }

  res.setHeader('Content-Type', XLSM_MIME);
  res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
  res.setHeader('Content-Length', buffer.length);
  res.setHeader('X-Appendix33-Employees', String(rows.length));
  res.setHeader('X-Appendix33-No-Budget', String(noBudget));
  res.setHeader('X-Appendix33-Skipped-No-Budget', '0');
  if (active) {
    res.setHeader('X-Appendix33-Template', encodeURIComponent(active.name));
    res.setHeader('X-Appendix33-Template-Id', active.id);
  }
  res.send(buffer);
});

/**
 * POST /PayrollExportRoute/export-appendix33/custom-tabs   { name }
 * DELETE /PayrollExportRoute/export-appendix33/custom-tabs/:name
 *
 * Adds / removes a custom tab (an extra WTAX / PAY / DEDS block named by HR). Employees
 * are put on it through their budget target; removing a tab sends them back to their
 * own department at export time and changes nothing in Department Assignment.
 */
router.post('/export-appendix33/custom-tabs', authenticateToken, requireAdmin, (req, res) => {
  try {
    const name = addCustomTab(req.body?.name);
    logAudit(req.user, `Added Appendix 33 custom tab: ${name}`, 'appendix33_layout', null, null);
    res.status(201).json({ name, customTabs: getResolved().customTabs });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not add the tab.' });
  }
});

router.delete('/export-appendix33/custom-tabs/:name', authenticateToken, requireAdmin, (req, res) => {
  try {
    removeCustomTab(req.params.name);
    logAudit(req.user, `Removed Appendix 33 custom tab: ${req.params.name}`, 'appendix33_layout', null, null);
    res.json({ customTabs: getResolved().customTabs });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not remove the tab.' });
  }
});

/**
 * POST /PayrollExportRoute/export-appendix33/edit
 * Body: { file: <base64 .xlsm from the preview>, edits: [{ sheet, ref, value }] }
 *
 * Applies the cell edits made in the preview and returns the updated workbook with
 * a freshly drawn preview, so what is downloaded is exactly what was edited.
 */
router.post('/export-appendix33/edit', authenticateToken, requireAdmin, (req, res) => {
  const { file, edits, renames } = req.body || {};
  if (typeof file !== 'string' || !file) {
    return res.status(400).json({ error: 'The workbook to edit is missing.' });
  }

  let buffer;
  try {
    buffer = applyCellEdits(Buffer.from(file, 'base64'), edits, renames);
  } catch (err) {
    if (err instanceof EditError) return res.status(422).json({ error: err.message });
    console.error('Appendix 33 edit: could not apply edits', err);
    return res.status(500).json({ error: 'Could not apply the edits to the workbook.' });
  }

  let preview = null;
  let previewError = '';
  try {
    preview = buildAppendix33Preview(buffer);
  } catch (previewErr) {
    console.error('Appendix 33 edit: preview failed', previewErr);
    previewError = 'The preview could not be drawn, but the edited workbook is ready to download.';
  }
  res.json({ file: buffer.toString('base64'), mime: XLSM_MIME, preview, previewError });
});

const LAYOUT_TABLE = 'appendix33_layout';
const TEMPLATE_TABLE = 'appendix33_templates';
const COLUMN_SHEETS = { wtax: 'WTAX', pay: 'PAY', deds: 'DEDS' };
const TEMPLATE_LABELS = { name: 'Name', originalName: 'File', status: 'Status', activeTemplate: 'Template in use' };

/** A layout's settings as one flat row, keyed "section.field", with readable labels. */
function flattenLayout(layout) {
  const row = {};
  const labels = {};
  const add = (section, key, label) => {
    row[`${section}.${key}`] = layout[section][key];
    labels[`${section}.${key}`] = label;
  };
  Object.entries(COLUMN_SHEETS).forEach(([section, sheet]) => {
    const names = Object.fromEntries((FIELD_META[section] || []).map((f) => [f.key, f.label]));
    Object.keys(layout[section] || {}).forEach((key) => add(section, key, `${sheet} column: ${names[key] || key}`));
  });
  Object.keys(layout.firstRows || {}).forEach((key) => add('firstRows', key, `First row: ${key.toUpperCase()}`));
  Object.keys(layout.departments || {}).forEach((key) => add('departments', key, `Department: ${key}`));
  Object.keys(layout.employmentTypes || {}).forEach((key) => add('employmentTypes', key, `Employment category: ${key}`));
  Object.keys(layout.departmentTitles || {}).forEach((key) => add('departmentTitles', key, `Title for department: ${key}`));
  Object.keys(layout.employmentTypeTitles || {}).forEach((key) => add('employmentTypeTitles', key, `Title for employment category: ${key}`));
  return { row, labels };
}

/** Records a layout change. Settings added or removed count too, so both sides list every key. */
function auditLayoutChange(req, action, before, after) {
  const a = flattenLayout(before);
  const b = flattenLayout(after);
  const keys = [...new Set([...Object.keys(a.row), ...Object.keys(b.row)])];
  const padded = (row) => Object.fromEntries(keys.map((key) => [key, row[key] ?? null]));
  const details = auditDiff('update', padded(a.row), padded(b.row), { labels: { ...a.labels, ...b.labels } });
  if (details.changes.length > 0) logAudit(req.user, action, LAYOUT_TABLE, null, null, details);
}

const templateRow = (template) => ({
  name: template?.name,
  originalName: template?.originalName,
  status: template?.status,
});

/**
 * GET /PayrollExportRoute/appendix33-layout
 * Current field-to-column map, first rows, department / employment-category routing,
 * and template library. Technical only.
 */
router.get('/appendix33-layout', authenticateToken, requireTechnical, (req, res) => {
  let layoutDoc = {};
  try {
    layoutDoc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'services', 'payrollTemplate', 'layout.json'), 'utf8'));
  } catch {
    layoutDoc = {};
  }

  db.query('SELECT code, description FROM department_table ORDER BY code', (err, rows) => {
    if (err) {
      console.error('Appendix 33 layout: department_table query failed', err);
      return res.status(500).json({ error: 'Could not read departments' });
    }

    db.query(
      `SELECT id, parentGroup, typeName, colorHex, isActive, sortOrder
       FROM employment_type_config
       WHERE isActive = 1
       ORDER BY sortOrder ASC, parentGroup ASC, typeName ASC`,
      (empErr, empRows) => {
        if (empErr) {
          console.error('Appendix 33 layout: employment_type_config query failed', empErr);
          return res.status(500).json({ error: 'Could not read employment categories' });
        }

        const described = describeLayout();
        const library = listTemplates();
        res.json({
          ...described,
          dbDepartments: rows,
          employmentTypeConfigs: empRows || [],
          capacity: layoutDoc.departments || {},
          totalCapacity: layoutDoc.totalCapacity || 0,
          templateShape: layoutDoc.shape || 'multi',
          templates: library.templates,
          activeTemplate: library.active,
        });
      },
    );
  });
});

/**
 * PUT /PayrollExportRoute/appendix33-layout
 * Body: { wtax, pay, deds, firstRows, departments, employmentTypes }
 */
router.put('/appendix33-layout', authenticateToken, requireTechnical, (req, res) => {
  try {
    const before = getResolved();
    const current = saveOverrides(req.body || {});
    auditLayoutChange(req, 'Updated Appendix 33 layout', before, current);
    res.json({ message: 'Appendix 33 positions saved', current, activeTemplate: listTemplates().active });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Could not save positions' });
  }
});

router.post('/appendix33-layout/reset', authenticateToken, requireTechnical, (req, res) => {
  const before = getResolved();
  const current = resetOverrides();
  auditLayoutChange(req, 'Reset Appendix 33 layout to defaults', before, current);
  res.json({ message: 'Appendix 33 positions restored to defaults', current, activeTemplate: listTemplates().active });
});

router.get('/appendix33-templates', authenticateToken, requireTechnical, (req, res) => {
  res.json(listTemplates());
});

/**
 * GET /PayrollExportRoute/appendix33-template
 * Downloads the template that is currently in use.
 */
router.get('/appendix33-template', authenticateToken, requireTechnical, (req, res) => {
  const active = getActiveTemplate();
  if (!active) return res.status(404).json({ error: 'No template is in use' });
  try {
    const { buffer, downloadName } = readTemplateBuffer(active.id);
    const blank = blankAppendix33(buffer);
    res.setHeader('Content-Type', XLSM_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.send(blank);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.get('/appendix33-templates/:id/download', authenticateToken, requireTechnical, (req, res) => {
  try {
    const { buffer, downloadName } = readTemplateBuffer(req.params.id);
    const blank = blankAppendix33(buffer);
    res.setHeader('Content-Type', XLSM_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.send(blank);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

/**
 * POST /PayrollExportRoute/appendix33-template
 * multipart: file, optional name, optional activate=true
 */
router.post('/appendix33-template', authenticateToken, requireTechnical, upload.single('file'), (req, res) => {
  if (!req.file?.buffer) {
    return res.status(400).json({ error: 'Attach an .xlsm file as "file"' });
  }
  const activate = String(req.body?.activate || '').toLowerCase() === 'true';
  try {
    const existingIds = new Set(listTemplates().templates.map((t) => t.id));
    const library = addTemplate({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      name: req.body?.name,
      uploadedBy: req.user?.employeeNumber || req.user?.username || '',
      activate,
    });
    const added = library.templates.find((t) => !existingIds.has(t.id));
    logAudit(
      req.user,
      `Uploaded Appendix 33 template: ${added?.name || req.file.originalname}`,
      TEMPLATE_TABLE,
      added?.id,
      null,
      auditDiff('create', null, templateRow(added), { labels: TEMPLATE_LABELS }),
    );
    return res.json({
      message: activate
        ? `Uploaded and set as the template in use: ${library.active?.name}`
        : 'Uploaded as Inactive. Activate it to use it on the next export.',
      ...library,
    });
  } catch (err) {
    console.error('Appendix 33 template upload failed', err);
    return res.status(err.statusCode || 400).json({
      error: err.message || 'The new template failed the structure check and was not kept',
      problems: err.problems || [],
    });
  }
});

router.post('/appendix33-templates/:id/activate', authenticateToken, requireTechnical, (req, res) => {
  try {
    const previous = listTemplates().active;
    const library = setActive(req.params.id);
    logAudit(
      req.user,
      `Activated Appendix 33 template: ${library.active?.name}`,
      TEMPLATE_TABLE,
      req.params.id,
      null,
      auditDiff('update', { activeTemplate: previous?.name }, { activeTemplate: library.active?.name }, { labels: TEMPLATE_LABELS }),
    );
    res.json({
      message: `Now in use: ${library.active?.name}`,
      ...library,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message, problems: err.problems || [] });
  }
});

router.post('/appendix33-templates/:id/deactivate', authenticateToken, requireTechnical, (req, res) => {
  try {
    const before = listTemplates().templates.find((t) => t.id === req.params.id);
    const library = setInactive(req.params.id);
    logAudit(
      req.user,
      `Deactivated Appendix 33 template: ${before?.name}`,
      TEMPLATE_TABLE,
      req.params.id,
      null,
      auditDiff('update', { status: before?.status }, { status: 'inactive' }, { labels: TEMPLATE_LABELS }),
    );
    res.json({ message: 'Template set to Inactive', ...library });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/appendix33-templates/:id', authenticateToken, requireTechnical, (req, res) => {
  try {
    const before = listTemplates().templates.find((t) => t.id === req.params.id);
    const library = removeTemplate(req.params.id);
    logAudit(
      req.user,
      `Deleted Appendix 33 template: ${before?.name}`,
      TEMPLATE_TABLE,
      req.params.id,
      null,
      auditDiff('delete', templateRow(before), null, { labels: TEMPLATE_LABELS }),
    );
    res.json({ message: 'Template deleted', ...library });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

module.exports = router;
