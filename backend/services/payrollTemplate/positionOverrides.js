/**
 * Runtime overrides for Appendix 33 cell positions and department routing.
 *
 * Defaults live in appendix33Map.js. Anything saved from the Payroll Processed
 * settings dialog is stored here as JSON so HR can change columns without a deploy.
 */

const fs = require('fs');
const path = require('path');
const M = require('./appendix33Map');

const FILE = path.join(__dirname, 'positionOverrides.json');
const COL_RE = /^[A-Z]{1,3}$/;

const FIELD_META = {
  wtax: [
    { key: 'name', label: 'Employee name' },
    { key: 'position', label: 'Position' },
    { key: 'employeeNumber', label: 'Employee number' },
    { key: 'withholdingTax', label: 'Withholding tax' },
    { key: 'lwopDays', label: 'LWOP / absence days' },
    { key: 'lwopHours', label: 'Late / absence hours' },
    { key: 'lwopMinutes', label: 'Late / absence minutes' },
  ],
  pay: [
    { key: 'rateNbc594', label: 'NBC 597 / rate (column F of gross)' },
    { key: 'nbcDiffl597', label: "Differential" },
    { key: 'increment', label: 'Step increment' },
  ],
  deds: [
    { key: 'gsisArrears', label: 'GSIS arrears' },
    { key: 'gsisSalaryLoan', label: 'GSIS salary loan' },
    { key: 'gsisPolicyLoan', label: 'GSIS policy loan' },
    { key: 'gfal', label: 'GFAL' },
    { key: 'cpl', label: 'CPL' },
    { key: 'mpl', label: 'MPL' },
    { key: 'mplLite', label: 'MPL Lite' },
    { key: 'emergencyLoan', label: 'Emergency loan (ELA)' },
    { key: 'gsisHousingLoan', label: 'GSIS housing loan (REL)' },
    { key: 'gsl', label: 'GSL (solar loan)' },
    { key: 'gbk', label: 'GBK (bicycle loan)' },
    { key: 'gsisOthers', label: 'Other GSIS' },
    { key: 'pagibigFundCont', label: 'Pag-IBIG contribution' },
    { key: 'pagibig2', label: 'Pag-IBIG 2' },
    { key: 'pagibigMpl', label: 'Pag-IBIG MPL' },
    { key: 'pagibigCalLoan', label: 'Pag-IBIG calamity loan' },
    { key: 'pagibigOthers', label: 'Other Pag-IBIG' },
    { key: 'landbankSalaryLoan', label: 'Landbank salary loan' },
    { key: 'earistCreditCoop', label: 'EARIST credit coop' },
    { key: 'feu', label: 'FEU' },
    { key: 'mtslaSalaryLoan', label: 'MTSLA salary loan' },
    { key: 'otherDeds', label: 'Other deductions / unliq. CA' },
  ],
};

function loadOverrides() {
  try {
    if (!fs.existsSync(FILE)) return {};
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (err) {
    console.error('Appendix 33: could not read positionOverrides.json', err);
    return {};
  }
}

function normalizeCol(value, field) {
  if (value === null || value === undefined || value === '') {
    throw new Error(`${field} needs a column letter (A, B, AA, …)`);
  }
  const col = String(value).trim().toUpperCase();
  if (!COL_RE.test(col)) throw new Error(`${field} has an invalid column "${value}"`);
  return col;
}

function normalizeColMap(incoming, defaults, sheetLabel) {
  const out = { ...defaults };
  if (!incoming || typeof incoming !== 'object') return out;
  for (const key of Object.keys(defaults)) {
    if (incoming[key] === undefined) continue;
    out[key] = normalizeCol(incoming[key], `${sheetLabel}.${key}`);
  }
  return out;
}

function normalizeFirstRow(value, fallback, label) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 500) {
    throw new Error(`${label} must be a row number between 1 and 500`);
  }
  return n;
}

/**
 * Value meaning "allowed to download, work the tab set out yourself".
 *
 * An entry in these maps is the allow-list: a department or employment category
 * that is absent cannot be exported at all. AUTO lets the admin allow a scope
 * without knowing or caring which tabs back it — the export reuses a matching
 * tab set when the template has one and generates a new one when it does not.
 */
const AUTO = 'auto';

function normalizeTemplateValue(value, subject) {
  const raw = value == null ? '' : String(value).trim();
  if (!raw) return '';
  if (raw.toLowerCase() === AUTO) return AUTO;
  if (!M.DEPARTMENT_KEYS.includes(raw)) {
    throw new Error(`${subject} is mapped to unknown sheet "${raw}"`);
  }
  return raw;
}

function normalizeDeptMap(incoming) {
  const out = { ...M.DB_DEPT_TO_TEMPLATE };
  if (!incoming || typeof incoming !== 'object') return out;
  for (const [code, key] of Object.entries(incoming)) {
    const deptCode = String(code).trim();
    if (!deptCode) continue;
    const templateKey = normalizeTemplateValue(key, deptCode);
    if (!templateKey) {
      delete out[deptCode];
      continue;
    }
    out[deptCode] = templateKey;
  }
  return out;
}

/** employment_type_config.typeName -> template key */
function normalizeEmpTypeMap(incoming) {
  const out = { ...(M.DB_EMP_TYPE_TO_TEMPLATE || {}) };
  if (!incoming || typeof incoming !== 'object') return out;
  for (const [typeName, key] of Object.entries(incoming)) {
    const name = String(typeName).trim();
    if (!name) continue;
    const templateKey = normalizeTemplateValue(key, `Employment category "${name}"`);
    if (!templateKey) {
      delete out[name];
      continue;
    }
    out[name] = templateKey;
  }
  return out;
}

/**
 * Optional heading shown on a block's sheets (e.g. "New Employees (Teaching)").
 * Keyed by department code / employment type name. Blank entries are dropped, which
 * means "use the default title".
 */
function normalizeTitleMap(incoming) {
  const out = {};
  if (!incoming || typeof incoming !== 'object') return out;
  for (const [name, title] of Object.entries(incoming)) {
    const key = String(name).trim();
    const value = title == null ? '' : String(title).replace(/\s+/g, ' ').trim();
    if (!key || !value) continue;
    if (value.length > 120) throw new Error(`Title for "${key}" is too long (max 120 characters)`);
    out[key] = value;
  }
  return out;
}

/**
 * Custom tabs: extra Appendix 33 blocks HR adds by name (e.g. "New-NonTeach"). Each one
 * is exported as three sheets "<name>-WTAX", "<name>-PAY", "<name>-DEDS". Employees
 * land on one through their budget target (budgetType "custom_tab").
 */
const CUSTOM_TAB_MAX = 25; // "<name>-WTAX" must fit Excel's 31-character tab limit
const CUSTOM_TAB_RE = /^[A-Za-z0-9][A-Za-z0-9 ._()-]*$/;

function normalizeCustomTabs(incoming) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(incoming) ? incoming : []) {
    const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > CUSTOM_TAB_MAX || !CUSTOM_TAB_RE.test(name)) continue;
    const key = M.sanitizeDepartmentKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** Throws a readable Error when `name` cannot become a new custom tab. */
function assertCustomTabName(name, current) {
  const text = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('Enter a name for the new tab.');
  if (text.length > CUSTOM_TAB_MAX) {
    throw new Error(`The tab name can be at most ${CUSTOM_TAB_MAX} characters (Excel allows 31 for "<name>-WTAX").`);
  }
  if (!CUSTOM_TAB_RE.test(text)) {
    throw new Error('Use letters, numbers, spaces and . _ ( ) - only, starting with a letter or number.');
  }
  const key = M.sanitizeDepartmentKey(text);
  const taken = new Set([
    ...M.DEPARTMENT_KEYS.map((k) => k.toUpperCase()),
    ...Object.keys(current.departments || {}).map((k) => M.sanitizeDepartmentKey(k)),
    ...Object.keys(current.employmentTypes || {}).map((k) => M.sanitizeDepartmentKey(k)),
    ...(current.customTabs || []).map((n) => M.sanitizeDepartmentKey(n)),
  ]);
  if (taken.has(key)) throw new Error(`A tab named "${text}" already exists.`);
  return text;
}

function writeStored(patch) {
  const stored = loadOverrides();
  fs.writeFileSync(FILE, JSON.stringify({ ...stored, ...patch }, null, 2) + '\n');
}

function addCustomTab(name) {
  const current = getResolved();
  const clean = assertCustomTabName(name, current);
  writeStored({ customTabs: [...current.customTabs, clean] });
  return clean;
}

function removeCustomTab(name) {
  const current = getResolved();
  const key = M.sanitizeDepartmentKey(name);
  const keep = current.customTabs.filter((n) => M.sanitizeDepartmentKey(n) !== key);
  if (keep.length === current.customTabs.length) throw new Error('That tab does not exist.');
  writeStored({ customTabs: keep });
}

/** The sheet block for a custom tab name, or null when no such tab exists. */
function resolveCustomTabScope(name, maps = getResolved()) {
  const key = M.sanitizeDepartmentKey(name);
  if (!key) return null;
  const tab = (maps.customTabs || []).find((n) => M.sanitizeDepartmentKey(n) === key);
  if (!tab) return null;
  return { ...resolveScopeTemplate(AUTO, tab), tabName: tab };
}

/**
 * Works out which tab set backs an allowed department / employment category.
 *
 * Explicit mappings win, so an admin can still pin "Job Order" onto the JO block.
 * With AUTO we look for a tab set already named after the scope and, failing that,
 * declare a generated one: the caller copies `blueprintKey`'s three sheets under
 * the new key instead of refusing the export.
 *
 * @param {string} mapValue stored value ('' / AUTO / template key)
 * @param {string} scopeLabel department code or employment category name
 * @returns {{key:string, blueprintKey:string|null}|null} null when not allowed
 */
function resolveScopeTemplate(mapValue, scopeLabel) {
  const value = mapValue == null ? '' : String(mapValue).trim();
  if (!value) return null;
  if (value.toLowerCase() !== AUTO) return { key: value, blueprintKey: null };

  const candidate = M.sanitizeDepartmentKey(scopeLabel);
  if (!candidate) return null;

  const existing = M.DEPARTMENT_KEYS.find((k) => k.toUpperCase() === candidate);
  if (existing) return { key: existing, blueprintKey: null };

  return { key: candidate, blueprintKey: M.DEFAULT_BLUEPRINT_KEY };
}

function ownedFrom(inputCols) {
  return {
    wtax: [...new Set([...M.FORMULA_COLS.wtax, ...Object.values(inputCols.wtax)])],
    pay: [...new Set([...M.FORMULA_COLS.pay, ...Object.values(inputCols.pay)])],
    deds: [...new Set([...M.FORMULA_COLS.deds, ...Object.values(inputCols.deds)])],
  };
}

function getResolved() {
  const stored = loadOverrides();
  const wtax = normalizeColMap(stored.wtax, M.WTAX_INPUT_COLS, 'WTAX');
  const pay = normalizeColMap(stored.pay, M.PAY_INPUT_COLS, 'PAY');
  const deds = normalizeColMap(stored.deds, M.DEDS_INPUT_COLS, 'DEDS');
  const firstRows = {
    wtax: normalizeFirstRow(stored.firstRows?.wtax, M.WTAX_FIRST_ROW, 'WTAX first row'),
    pay: normalizeFirstRow(stored.firstRows?.pay, M.PAY_FIRST_ROW, 'PAY first row'),
    deds: normalizeFirstRow(stored.firstRows?.deds, M.DEDS_FIRST_ROW, 'DEDS first row'),
  };
  return {
    wtax,
    pay,
    deds,
    firstRows,
    departments: normalizeDeptMap(stored.departments),
    employmentTypes: normalizeEmpTypeMap(stored.employmentTypes),
    departmentTitles: normalizeTitleMap(stored.departmentTitles),
    employmentTypeTitles: normalizeTitleMap(stored.employmentTypeTitles),
    customTabs: normalizeCustomTabs(stored.customTabs),
    owned: ownedFrom({ wtax, pay, deds }),
  };
}

function saveOverrides(body) {
  const resolved = {
    wtax: normalizeColMap(body?.wtax, M.WTAX_INPUT_COLS, 'WTAX'),
    pay: normalizeColMap(body?.pay, M.PAY_INPUT_COLS, 'PAY'),
    deds: normalizeColMap(body?.deds, M.DEDS_INPUT_COLS, 'DEDS'),
    firstRows: {
      wtax: normalizeFirstRow(body?.firstRows?.wtax, M.WTAX_FIRST_ROW, 'WTAX first row'),
      pay: normalizeFirstRow(body?.firstRows?.pay, M.PAY_FIRST_ROW, 'PAY first row'),
      deds: normalizeFirstRow(body?.firstRows?.deds, M.DEDS_FIRST_ROW, 'DEDS first row'),
    },
    departments: normalizeDeptMap(body?.departments),
    employmentTypes: normalizeEmpTypeMap(body?.employmentTypes),
    departmentTitles: normalizeTitleMap(body?.departmentTitles),
    employmentTypeTitles: normalizeTitleMap(body?.employmentTypeTitles),
    // The layout dialog does not send custom tabs; keep the ones already stored.
    customTabs: body?.customTabs !== undefined
      ? normalizeCustomTabs(body.customTabs)
      : normalizeCustomTabs(loadOverrides().customTabs),
  };
  fs.writeFileSync(FILE, JSON.stringify(resolved, null, 2) + '\n');
  return getResolved();
}

function resetOverrides() {
  // Custom tabs are not layout positions; resetting positions must not delete them.
  const keep = normalizeCustomTabs(loadOverrides().customTabs);
  if (fs.existsSync(FILE)) fs.unlinkSync(FILE);
  if (keep.length) writeStored({ customTabs: keep });
  return getResolved();
}

function describeLayout() {
  const resolved = getResolved();
  return {
    fields: FIELD_META,
    defaults: {
      wtax: M.WTAX_INPUT_COLS,
      pay: M.PAY_INPUT_COLS,
      deds: M.DEDS_INPUT_COLS,
      firstRows: { wtax: M.WTAX_FIRST_ROW, pay: M.PAY_FIRST_ROW, deds: M.DEDS_FIRST_ROW },
      departments: M.DB_DEPT_TO_TEMPLATE,
      employmentTypes: M.DB_EMP_TYPE_TO_TEMPLATE || {},
    },
    current: {
      wtax: resolved.wtax,
      pay: resolved.pay,
      deds: resolved.deds,
      firstRows: resolved.firstRows,
      departments: resolved.departments,
      employmentTypes: resolved.employmentTypes,
      departmentTitles: resolved.departmentTitles,
      employmentTypeTitles: resolved.employmentTypeTitles,
      customTabs: resolved.customTabs,
    },
    templateDepartments: M.DEPARTMENTS,
  };
}

module.exports = {
  FILE,
  FIELD_META,
  AUTO,
  resolveScopeTemplate,
  resolveCustomTabScope,
  addCustomTab,
  removeCustomTab,
  CUSTOM_TAB_MAX,
  loadOverrides,
  getResolved,
  saveOverrides,
  resetOverrides,
  describeLayout,
};
