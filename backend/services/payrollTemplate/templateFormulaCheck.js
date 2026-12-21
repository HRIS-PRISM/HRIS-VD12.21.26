/**
 * Compares the saved payroll formulas with the formulas in the active Appendix 33
 * workbook, and lists template columns the system cannot fill.
 *
 * Read-only: it only reports. Each proposed formula is saved by a person through the
 * normal payroll formula routes.
 */

const fs = require('fs');
const XLSX = require('xlsx');
const M = require('./appendix33Map');
const { buildAppendix33Preview } = require('./previewAppendix33');
const { evaluateFormula } = require('../PayrollCalculator');
const { getActiveTemplate, getActiveTemplatePath } = require('./templateStore');

const NOT_STORED = Symbol('not stored');
const INLINE = Symbol('inline');
const IGNORE = Symbol('ignore');

// Template heading -> payroll field. "group/label" wins over "label" for repeated headings.
const COLUMN_FIELDS = {
  'wtax:WTAX': 'withholdingTax',
  'wtax:LWOP (CALENDAR DAYS)': 'lwopRatePerDay',
  'wtax:DAY/S': NOT_STORED,
  'wtax:RATE': INLINE,
  'wtax:HOUR/S': 'h',
  'wtax:MINUTE/S': 'm',
  'wtax:TOTAL': 'abs',
  "pay:DIFF'L": 'nbcDiffl597',
  'pay:STEP INCREMENT': 'increment',
  'pay:GROSS AMOUNT EARNED': 'grossSalary',
  'pay:ABS.': 'abs',
  'pay:NET SALARY AFTER ABS.': 'netSalary',
  'pay:WTAX': 'withholdingTax',
  'pay:TOTAL GSIS': 'totalGsisDeds',
  'pay:TOTAL PAG-IBIG': 'totalPagibigDeds',
  'pay:PHILHEALTH': 'PhilHealthContribution',
  'pay:TOTAL OTHER': 'totalOtherDeds',
  'pay:TOTAL DEDUCTIONS': 'totalDeductions',
  'pay:NET AMOUNT DUE': 'netAmountDue',
  'pay:1ST PAY': 'pay1st',
  'pay:2ND PAY': 'pay2nd',
  'pay:NO.': IGNORE,
  'pay:RT. INS.': 'rtIns',
  'pay:EC': 'ec',
  'pay:PAG-IBIG': 'pagibigFundCont',
  'deds:WTAX': 'withholdingTax',
  'deds:PERSONAL LIFE INS.': 'personalLifeRetIns',
  'deds:GSIS ARREARS': 'gsisArrears',
  'deds:SAL. LOAN': 'gsisSalaryLoan',
  'deds:POLICY LOAN': 'gsisPolicyLoan',
  'deds:GFAL': 'gfal',
  'deds:CPL': 'cpl',
  'deds:GSIS/MPL': 'mpl',
  'deds:MPL LITE': 'mplLite',
  'deds:EMERGENCY LOAN (ELA)': 'emergencyLoan',
  'deds:HOUSING LOAN': 'rel',
  'deds:GSL': 'gsl',
  'deds:GBK': 'gbk',
  'deds:GSIS/OTHERS': 'gsisOthers',
  'deds:TOTAL GSIS DEDS.': 'totalGsisDeds',
  'deds:PAG-IBIG CONTRI': 'pagibigFundCont',
  'deds:PAG-IBIG 2': 'pagibig2',
  'deds:PAG-IBIG/MPL': 'multiPurpLoan',
  'deds:CAL. LOAN': 'pagibigCalLoan',
  'deds:PAG-IBIG/OTHERS': 'pagibigOthers',
  'deds:TOTAL PAG-IBIG DEDS.': 'totalPagibigDeds',
  'deds:PHILHEALTH': 'PhilHealthContribution',
  'deds:LANDBANK SAL. LOAN': 'landbankSalaryLoan',
  'deds:EARIST CREDIT COOP': 'earistCreditCoop',
  'deds:FEU': 'feu',
  'deds:MTSLA SAL. LOAN': 'mtslaSalaryLoan',
  'deds:TOTAL OTHER DEDS.': 'totalOtherDeds',
  'deds:TOTAL DEDUCTIONS': 'totalDeductions',
};
const IDENTITY_LABELS = new Set(['SERIAL NO.', 'NAME', 'POSITION', 'EMPLOYEE NO.']);

const SHEETS = {
  wtax: { firstRow: M.WTAX_FIRST_ROW, headRows: [4, 5, 6, 7] },
  pay: { firstRow: M.PAY_FIRST_ROW, headRows: [17, 18, 19, 20] },
  deds: { firstRow: M.DEDS_FIRST_ROW, headRows: [16, 17, 18, 19] },
};

// The results to compare and the template sheet that computes each one.
const RESULT_SHEETS = {
  grossSalary: 'pay',
  abs: 'wtax',
  PhilHealthContribution: 'deds',
  personalLifeRetIns: 'deds',
  netSalary: 'pay',
  totalGsisDeds: 'deds',
  totalPagibigDeds: 'deds',
  totalOtherDeds: 'deds',
  totalDeductions: 'deds',
  netAmountDue: 'pay',
  rtIns: 'pay',
};

const CALCULATION_ORDER = [
  'grossSalary', 'lwopRatePerDay', 'abs', 'PhilHealthContribution', 'personalLifeRetIns',
  'netSalary', 'totalGsisDeds', 'totalPagibigDeds', 'totalOtherDeds', 'totalDeductions',
  'netAmountDue', 'pay1stCompute', 'pay2ndCompute', 'pay1st', 'pay2nd', 'rtIns',
];
const INPUT_FIELDS = [
  'rateNbc584', 'rateNbc594', 'nbc594', 'nbcDiffl597', 'increment', 'withholdingTax',
  'gsisSalaryLoan', 'gsisPolicyLoan', 'gfal', 'gsisArrears', 'cpl', 'mpl', 'eal', 'mplLite',
  'emergencyLoan', 'pagibigFundCont', 'pagibig2', 'multiPurpLoan', 'liquidatingCash',
  'landbankSalaryLoan', 'earistCreditCoop', 'feu', 'rel', 'gsl', 'gbk', 'ec',
  'gsisOthers', 'pagibigCalLoan', 'pagibigOthers', 'mtslaSalaryLoan',
];
const KNOWN_FIELDS = new Set([...INPUT_FIELDS, ...CALCULATION_ORDER, 'h', 'm', 's']);

const SAMPLE_RUNS = 40;
const ROUNDING_TOLERANCE = 0.03;
const EXACT_TOLERANCE = 0.000001;

const cleanLabel = (value) => String(value).replace(/\s+/g, ' ').trim().toUpperCase();

/** The heading text over a column, following merged cells: [group?, label]. */
function columnHeadings(ws, col, headRows) {
  const merges = ws['!merges'] || [];
  const c = XLSX.utils.decode_col(col);
  const found = [];
  headRows.forEach((row) => {
    const r = row - 1;
    const merge = merges.find((m) => r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c);
    const address = merge ? XLSX.utils.encode_cell(merge.s) : `${col}${row}`;
    const value = ws[address]?.v;
    if (value === undefined || value === '') return;
    const label = cleanLabel(value);
    if (found[found.length - 1] !== label) found.push(label);
  });
  return found;
}

function fieldForHeading(sheetKey, group, label) {
  if (sheetKey === 'pay' && group === 'GOVERNMENTSHARE' && label === 'PHILHEALTH') return IGNORE;
  if (sheetKey === 'pay' && /^NBC\b/.test(label)) return 'rateNbc594';
  if (sheetKey === 'deds' && /^OTHERS \(/.test(label)) return 'liquidatingCash';
  return COLUMN_FIELDS[`${sheetKey}:${group}/${label}`] ?? COLUMN_FIELDS[`${sheetKey}:${label}`];
}

function readSheetColumns(ws, sheetKey) {
  const { headRows } = SHEETS[sheetKey];
  const range = XLSX.utils.decode_range(ws['!ref']);
  const columns = {};
  for (let c = 1; c <= range.e.c; c += 1) {
    const col = XLSX.utils.encode_col(c);
    const headings = columnHeadings(ws, col, headRows);
    if (headings.length > 0) {
      const label = headings[headings.length - 1];
      const group = headings.length > 1 ? headings[0].replace(/\s+/g, '') : '';
      const displayLabel = headings.length > 1 ? `${headings[0]}: ${label}` : label;
      columns[col] = { col, sheetKey, label, displayLabel, field: fieldForHeading(sheetKey, group, label) };
    }
  }
  return columns;
}

/** Turns one Excel formula into a payroll formula expression. */
function translateFormula(formula, sheetKey, book) {
  let i = 0;
  const skip = () => { while (formula[i] === ' ') i += 1; };
  const take = (pattern) => {
    skip();
    pattern.lastIndex = i;
    const match = pattern.exec(formula);
    if (match) i = pattern.lastIndex;
    return match;
  };
  const peek = () => { skip(); return formula[i]; };

  const cellExpression = (targetSheet, col) => {
    const column = book.columns[targetSheet][col];
    if (column && typeof column.field === 'string') return `parseFloat(item.${column.field} || 0)`;
    if (column?.field === NOT_STORED) return '0';
    const cell = book.sheets[targetSheet][`${col}${SHEETS[targetSheet].firstRow}`];
    if (cell?.f) return `(${translateFormula(cell.f, targetSheet, book)})`;
    return '0';
  };

  const sheetOf = (name) => {
    if (!name) return sheetKey;
    const key = Object.keys(book.names).find((k) => book.names[k] === name);
    if (!key) throw new Error(`Formula points at an unknown sheet: ${name}`);
    return key;
  };

  const parseRef = () => {
    const match = take(/(?:'([^']+)'!|([A-Za-z0-9_.]+)!)?\$?([A-Z]{1,3})\$?\d+(?::\$?([A-Z]{1,3})\$?\d+)?/y);
    if (!match) throw new Error(`Cannot read formula: ${formula}`);
    const target = sheetOf(match[1] || match[2]);
    const from = XLSX.utils.decode_col(match[3]);
    const to = match[4] ? XLSX.utils.decode_col(match[4]) : from;
    const cells = [];
    for (let c = from; c <= to; c += 1) cells.push(cellExpression(target, XLSX.utils.encode_col(c)));
    return cells;
  };

  let parseSum;

  const parseArgs = () => {
    const args = [];
    do {
      const start = i;
      skip();
      const isRange = /^(?:'[^']+'!|[A-Za-z0-9_.]+!)?\$?[A-Z]{1,3}\$?\d+:/.test(formula.slice(i));
      if (isRange) args.push(...parseRef());
      else { i = start; args.push(parseSum()); }
    } while (take(/,/y));
    if (!take(/\)/y)) throw new Error(`Cannot read formula: ${formula}`);
    return args;
  };

  const callFunction = (name, args) => {
    if (name === 'SUM') return `(${args.join(' + ')})`;
    if (name === 'MIN') return `Math.min(${args.join(', ')})`;
    if (name === 'MAX') return `Math.max(${args.join(', ')})`;
    if (name === 'ROUND' || name === 'ROUNDDOWN') {
      const fn = name === 'ROUND' ? 'Math.round' : 'Math.floor';
      const digits = Number(args[1]);
      if (digits === 0) return `${fn}(${args[0]})`;
      const scale = 10 ** digits;
      return `(${fn}((${args[0]}) * ${scale}) / ${scale})`;
    }
    throw new Error(`Unsupported template function: ${name}`);
  };

  const parsePrimary = () => {
    if (peek() === '(') {
      i += 1;
      const inner = parseSum();
      if (!take(/\)/y)) throw new Error(`Cannot read formula: ${formula}`);
      return `(${inner})`;
    }
    const fn = take(/([A-Z]+)\(/y);
    if (fn) return callFunction(fn[1], parseArgs());
    const number = take(/\d+(?:\.\d+)?(?![A-Z\d])/y);
    if (number) return number[0];
    return parseRef()[0];
  };

  const parseProduct = () => {
    let left = parsePrimary();
    let op = take(/[*/]/y);
    while (op) {
      left = `${left} ${op[0]} ${parsePrimary()}`;
      op = take(/[*/]/y);
    }
    return left;
  };

  parseSum = () => {
    take(/\+/y);
    let left = parseProduct();
    let op = take(/[+-]/y);
    while (op) {
      left = `${left} ${op[0]} ${parseProduct()}`;
      op = take(/[+-]/y);
    }
    return left;
  };

  return parseSum();
}

/** Removes brackets that wrap the whole expression. */
function stripOuterBrackets(expression) {
  if (!expression.startsWith('(') || !expression.endsWith(')')) return expression;
  let depth = 0;
  for (let i = 0; i < expression.length - 1; i += 1) {
    if (expression[i] === '(') depth += 1;
    if (expression[i] === ')') depth -= 1;
    if (depth === 0) return expression;
  }
  return expression.slice(1, -1);
}

const fieldsIn = (expression) =>
  [...new Set((expression.match(/[A-Za-z_]\w*/g) || []).filter((word) => KNOWN_FIELDS.has(word)))];

/** Small repeatable number generator, so a re-check gives the same answer. */
function sampleGenerator(seed) {
  let state = seed;
  return (max) => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return (state / 4294967296) * max;
  };
}

function runSavedFormulas(activeFormulas, random) {
  const row = { payrollMonthDays: 30, startDate: 0, endDate: 0 };
  INPUT_FIELDS.forEach((field) => { row[field] = Math.round(random(50000) * 100) / 100; });
  row.h = Math.floor(random(9));
  row.m = Math.floor(random(60));
  row.s = 0;
  CALCULATION_ORDER.forEach((key) => {
    if (activeFormulas[key]) row[key] = evaluateFormula(activeFormulas[key].formula_expression, row);
    else if (key === 'netAmountDue') row[key] = (row.netSalary || 0) - (row.totalDeductions || 0);
  });
  return row;
}

function compareResult(key, proposed, activeFormulas) {
  const random = sampleGenerator(20261111);
  let largest = 0;
  for (let run = 0; run < SAMPLE_RUNS; run += 1) {
    const row = runSavedFormulas(activeFormulas, random);
    largest = Math.max(largest, Math.abs(row[key] - evaluateFormula(proposed, row)));
  }
  if (largest <= EXACT_TOLERANCE) return 'matches';
  return largest <= ROUNDING_TOLERANCE ? 'rounding' : 'differs';
}

function checkResult(key, book, savedRows, activeFormulas) {
  const sheetKey = RESULT_SHEETS[key];
  const column = Object.values(book.columns[sheetKey]).find((c) => c.field === key);
  const cell = column && book.sheets[sheetKey][`${column.col}${SHEETS[sheetKey].firstRow}`];
  if (!cell?.f) return null;

  const proposed = stripOuterBrackets(translateFormula(cell.f, sheetKey, book));
  const saved = activeFormulas[key];
  const hasRow = savedRows.some((row) => row.formula_key === key);
  const base = { key, proposedExpression: proposed, currentExpression: saved?.formula_expression ?? null, hasRow };

  if (!saved) return { ...base, status: 'missing', canApply: true, extraFields: [] };

  const status = compareResult(key, proposed, activeFormulas);
  const proposedFields = fieldsIn(proposed);
  const extraFields = status === 'matches'
    ? []
    : fieldsIn(saved.formula_expression).filter((field) => !proposedFields.includes(field));
  return { ...base, status, canApply: status !== 'matches' && extraFields.length === 0, extraFields };
}

/**
 * @param {Array} savedRows every row of payroll_formulas
 * @param {string} [templatePath] defaults to the active template
 */
function checkFormulasAgainstTemplate(savedRows, templatePath = getActiveTemplatePath()) {
  const names = XLSX.readFile(templatePath, { bookSheets: true }).SheetNames;
  const blueprint = M.resolveBlueprintSheets(names);
  if (!blueprint) throw new Error('The active template is not an Appendix 33 workbook');
  const sheetNames = M.sheetNames(M.DEFAULT_BLUEPRINT_KEY, blueprint.shape, blueprint.sheets);

  const workbook = XLSX.readFile(templatePath, { cellFormula: true, sheets: Object.values(sheetNames) });
  const book = { names: sheetNames, sheets: {}, columns: {} };
  Object.entries(sheetNames).forEach(([key, name]) => {
    book.sheets[key] = workbook.Sheets[name];
    book.columns[key] = readSheetColumns(workbook.Sheets[name], key);
  });

  const activeFormulas = Object.fromEntries(
    savedRows.filter((row) => row.is_active).map((row) => [row.formula_key, row]),
  );
  const results = Object.keys(RESULT_SHEETS)
    .map((key) => checkResult(key, book, savedRows, activeFormulas))
    .filter(Boolean);

  const allColumns = Object.values(book.columns).flatMap((columns) => Object.values(columns));
  const notStored = [...new Set(allColumns.filter((c) => c.field === NOT_STORED).map((c) => c.displayLabel))];
  const unknownColumns = [...new Set(
    allColumns
      .filter((c) => c.field === undefined && !IDENTITY_LABELS.has(c.label))
      .map((c) => c.displayLabel),
  )];

  const sheets = Object.fromEntries(
    Object.entries(sheetNames).map(([key, name]) => [key, describeSheet(key, name, book)]),
  );

  return { templateName: getActiveTemplate()?.name ?? 'Appendix 33 template', results, notStored, unknownColumns, sheets };
}

function columnKind(column) {
  if (typeof column.field === 'string') return 'field';
  if (column.field === NOT_STORED) return 'notStored';
  if (column.field === undefined && !IDENTITY_LABELS.has(column.label)) return 'unknown';
  return 'other';
}

/** Each column of a sheet, for drawing and explaining the template on screen. */
function describeSheet(sheetKey, name, book) {
  const { firstRow, headRows } = SHEETS[sheetKey];
  const columns = Object.values(book.columns[sheetKey]).map((column) => {
    const kind = columnKind(column);
    const formula = book.sheets[sheetKey][`${column.col}${firstRow}`]?.f;
    return {
      index: XLSX.utils.decode_col(column.col) + 1,
      col: column.col,
      label: column.displayLabel,
      kind,
      field: kind === 'field' ? column.field : null,
      computesResult: kind === 'field' && RESULT_SHEETS[column.field] === sheetKey,
      formula: formula ? `=${formula}` : null,
    };
  });
  return { name, firstRow, headRow: headRows[0], columns };
}

/** The check plus the template's three sheets, drawn for the screen. */
function buildTemplateView(savedRows) {
  const templatePath = getActiveTemplatePath();
  const report = checkFormulasAgainstTemplate(savedRows, templatePath);
  const only = Object.values(report.sheets).map((sheet) => sheet.name);
  return { ...report, preview: buildAppendix33Preview(fs.readFileSync(templatePath), { only }) };
}

module.exports = { checkFormulasAgainstTemplate, buildTemplateView };
