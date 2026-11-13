/**
 * Fills the EARIST Appendix 33 master workbook from an Appendix33Run.
 *
 * Only per-employee input cells are written. Subtotals, the SUMMARY sheet and the
 * amount-in-words VBA call are left as formulas, so Excel's own arithmetic stays an
 * independent check on what the payroll engine produced.
 */

const fs = require('fs');
const path = require('path');
const { XlsmPackage } = require('./xlsmPatcher');
const { translateFormula } = require('./formulaTranslate');
const M = require('./appendix33Map');
const { getResolved } = require('./positionOverrides');
const { getActiveTemplatePath } = require('./templateStore');

const LAYOUT_PATH = path.join(__dirname, 'layout.json');

function loadLayout() {
  try {
    return JSON.parse(fs.readFileSync(LAYOUT_PATH, 'utf8'));
  } catch {
    return {};
  }
}

/**
 * layout.json records each block's capacity and subtotal rows, so it has to describe
 * the template that is actually in use. Uploading / activating a template rewrites it,
 * but a crash or a manual file swap can leave it describing a different workbook — which
 * would make the export read geometry that does not exist (undefined capacity).
 *
 * When the stored layout disagrees with the active workbook's shape (or is missing a
 * department block the multi shape needs), rebuild it from the active template before
 * continuing, so a stale layout can never break a download.
 */
function loadLayoutForTemplate(templatePath, blueprint) {
  const layout = loadLayout();
  if (!blueprint) return layout;

  const shapeMatches = layout.shape === blueprint.shape;
  const multiComplete = blueprint.shape !== M.TEMPLATE_SHAPE_MULTI
    || M.DEPARTMENT_KEYS.every((key) => layout.departments && layout.departments[key]);

  if (shapeMatches && multiComplete) return layout;

  try {
    // Lazy require avoids a load-time cycle with scripts/inspectAppendix33.
    const { inspectAndWriteLayout } = require('../../scripts/inspectAppendix33');
    const rebuilt = inspectAndWriteLayout(templatePath);
    console.warn(
      `Appendix 33 layout.json described "${layout.shape}" but the active template is `
      + `"${blueprint.shape}"; rebuilt it from ${path.basename(templatePath)}`,
    );
    return rebuilt;
  } catch (err) {
    console.error('Appendix 33 layout self-heal failed:', err.message);
    return layout;
  }
}

const TEMPLATE_PATH = path.join(__dirname, '..', '..', 'templates', 'EARIST_Appendix33.xlsm');

const MONTH_NAMES = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];

/** Thrown when a department has more employees this run than its block can hold. */
class Appendix33CapacityError extends Error {
  constructor(overflows) {
    const detail = overflows
      .map((o) => `${o.department} needs ${o.needed} rows but the template holds ${o.capacity}`)
      .join('; ');
    super(`Payroll template is too small for this run: ${detail}`);
    this.name = 'Appendix33CapacityError';
    this.overflows = overflows;
  }
}

/** Thrown when payroll rows carry a department code the template has no block for. */
class Appendix33MappingError extends Error {
  constructor(unmapped) {
    const detail = unmapped.map((u) => `${u.department} (${u.count} employees)`).join(', ');
    super(`These departments have no Appendix 33 sheet: ${detail}`);
    this.name = 'Appendix33MappingError';
    this.unmapped = unmapped;
  }
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Zero amounts are written as blank cells rather than 0.
 * A blank sums identically but matches how the workbook has always been filled by
 * hand, so the printed page looks the same as the ones HR produced before.
 */
function writeAmount(sheet, col, row, value, donorRow) {
  const cell = sheet.writable(col + row, col + donorRow);
  const amount = round2(value);
  if (amount === 0) cell.clear();
  else cell.setNumber(amount);
}

function writeText(sheet, col, row, value, donorRow) {
  sheet.writable(col + row, col + donorRow).setText(value == null ? '' : String(value));
}

/**
 * Captures a block's first two employee rows as the formula pattern for the rest.
 *
 * Row 1 of a block and row 2 differ: the serial number is a literal 1 on the first row
 * and =+B21+1 afterwards, and the EC / Pag-IBIG government-share columns are literal
 * constants first and a =W21 chain afterwards. Everything else on row 2 is row 1 with
 * the row numbers shifted, so row 2 shifted by (i-1) reproduces any row i.
 */
function capturePattern(sheet, kind, firstRow, deptKey, shape, dedsVariant) {
  const formulaCols = kind === 'deds'
    ? M.dedsFormulaCols(dedsVariant)
    : M.FORMULA_COLS[kind];
  const cols = [...formulaCols, ...M.CHAINED_CONST_COLS[kind]];
  const fallback = M.firstRowFormulas(deptKey, shape, dedsVariant)[kind] || {};
  const first = {};
  const next = {};
  for (const col of cols) {
    first[col] = sheet.formulaAt(col + firstRow);
    next[col] = sheet.formulaAt(col + (firstRow + 1));
    if (first[col] === null && fallback[col]) first[col] = fallback[col];
    if (next[col] === null && fallback[col]) next[col] = translateFormula(fallback[col], 1, 0);
  }
  return { cols, first, next };
}

/** Restores row i's formulas from the captured pattern. */
function stampRow(sheet, pattern, firstRow, i) {
  for (const col of pattern.cols) {
    if (i === 0) {
      // Row 1 keeps whatever the template holds: either its own formula, or a literal
      // (serial number 1, EC 100, Pag-IBIG 200) that the block is defined by.
      if (pattern.first[col] !== null) sheet.setFormula(col + firstRow, pattern.first[col]);
      continue;
    }
    const source = pattern.next[col];
    if (source === null) continue;
    sheet.setFormula(col + (firstRow + i), translateFormula(source, i - 1, 0));
  }
}

/** Empties every cell the export owns on an unused row, formulas included. */
function clearRow(sheet, kind, firstRow, i, owned) {
  for (const col of [...owned[kind], ...M.CHAINED_CONST_COLS[kind]]) {
    sheet.clearCell(col + (firstRow + i));
  }
}

function dailyRateFormula(paySheet, payRow, daysInPeriod) {
  const days = Number(daysInPeriod);
  const divisor = Number.isInteger(days) && days > 0 ? days : 31;
  return `'${paySheet}'!I${payRow}/${divisor}`;
}

/** Blueprint sheet name -> generated sheet name, for rewriting cross-sheet formulas. */
function sheetRenameMap(fromKey, toKey) {
  const from = M.sheetNames(fromKey);
  const to = M.sheetNames(toKey);
  return { [from.wtax]: to.wtax, [from.pay]: to.pay, [from.deds]: to.deds };
}

function renameSheetRefs(formula, renames) {
  let out = formula;
  const entries = Object.entries(renames).sort((a, b) => b[0].length - a[0].length);
  for (const [from, to] of entries) {
    if (!from || !to || from === to) continue;
    out = out.split(`'${from}'!`).join(`'${to}'!`);
  }
  for (const [from, to] of entries) {
    if (!from || !to || from === to) continue;
    if (/[\s'![\]]/.test(from)) continue;
    const re = new RegExp(`(^|[^A-Za-z0-9_.'])${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}!`, 'g');
    out = out.replace(re, `$1'${to}'!`);
  }
  return out;
}

/**
 * Creates a department's three tabs by copying a blueprint block.
 *
 * This is what lets an admin allow a department the template was never drawn for:
 * the copy carries the blueprint's columns, formulas, styles and merges, and its
 * formulas are repointed at the new trio so the block totals itself.
 */
function generateDepartmentSheets(pkg, key, blueprintKey) {
  const source = M.sheetNames(blueprintKey);
  const target = M.sheetNames(key);
  const renames = sheetRenameMap(blueprintKey, key);
  for (const kind of ['wtax', 'pay', 'deds']) {
    pkg.cloneSheet(source[kind], target[kind], renames);
  }
}

/** Clone the generic WTAX / PAY / DEDS trio into a named department block. */
function generateDepartmentSheetsFromGeneric(pkg, key, source) {
  const target = M.sheetNames(key, M.TEMPLATE_SHAPE_MULTI);
  const renames = { [source.wtax]: target.wtax, [source.pay]: target.pay, [source.deds]: target.deds };
  for (const kind of ['wtax', 'pay', 'deds']) {
    pkg.cloneSheet(source[kind], target[kind], renames);
  }
}

/**
 * The department blocks this run has to touch: the template's own 13, plus one
 * entry per generated department. Generated blocks borrow their blueprint's
 * geometry, because they are a byte-for-byte copy of it.
 */
function describeDepartments(layout, blueprints) {
  const all = M.DEPARTMENTS.map((dept) => ({
    ...dept,
    blueprintKey: null,
    geometry: layout.departments[dept.key],
  }));
  for (const [key, blueprintKey] of Object.entries(blueprints || {})) {
    if (all.some((d) => d.key === key)) continue;
    const geometry = layout.departments[blueprintKey];
    if (!geometry) continue;
    all.push({ key, title: key, summaryRow: null, blueprintKey, geometry });
  }
  return all;
}

function applyDedsLayout(map, pkg, dedsSheetName) {
  const sheet = pkg.sheet(dedsSheetName);
  const variant = M.detectDedsVariant(sheet);
  const deds = M.dedsInputCols(variant);
  const formulaCols = M.dedsFormulaCols(variant);
  map.dedsVariant = variant;
  map.deds = deds;
  map.owned = {
    ...map.owned,
    deds: [...new Set([...formulaCols, ...Object.values(deds)])],
  };
  return map;
}

function fillDepartment(pkg, dept, employees, layout, map, daysInPeriod, shape, blueprintSheets, titles, trimEmptyRows = true) {
  const names = M.sheetNames(dept.key, shape, blueprintSheets);
  const geometry = dept.geometry || layout.departments[dept.key];
  const sheets = {
    wtax: pkg.sheet(names.wtax),
    pay: pkg.sheet(names.pay),
    deds: pkg.sheet(names.deds),
  };
  writeBlockHeadings(sheets, dept.key, titles);
  const firstRow = map.firstRows;
  const dedsVariant = map.dedsVariant || M.detectDedsVariant(sheets.deds);

  const patterns = {
    wtax: capturePattern(sheets.wtax, 'wtax', firstRow.wtax, dept.key, shape, dedsVariant),
    pay: capturePattern(sheets.pay, 'pay', firstRow.pay, dept.key, shape, dedsVariant),
    deds: capturePattern(sheets.deds, 'deds', firstRow.deds, dept.key, shape, dedsVariant),
  };

  for (let i = 0; i < geometry.capacity; i++) {
    const employee = employees[i];

    if (!employee) {
      clearRow(sheets.wtax, 'wtax', firstRow.wtax, i, map.owned);
      clearRow(sheets.pay, 'pay', firstRow.pay, i, map.owned);
      clearRow(sheets.deds, 'deds', firstRow.deds, i, map.owned);
      continue;
    }

    for (const kind of ['wtax', 'pay', 'deds']) {
      stampRow(sheets[kind], patterns[kind], firstRow[kind], i);
    }

    const wtaxRow = firstRow.wtax + i;
    writeText(sheets.wtax, map.wtax.name, wtaxRow, employee.name, firstRow.wtax);
    writeText(sheets.wtax, map.wtax.position, wtaxRow, employee.position, firstRow.wtax);
    writeText(sheets.wtax, map.wtax.employeeNumber, wtaxRow, employee.employeeNumber, firstRow.wtax);
    for (const field of ['withholdingTax', 'lwopDays', 'lwopHours', 'lwopMinutes']) {
      const col = map.wtax[field];
      if (col === M.WTAX_DAILY_RATE_COL) continue;
      writeAmount(sheets.wtax, col, wtaxRow, employee[field], firstRow.wtax);
    }

    const payRow = firstRow.pay + i;
    sheets.wtax.setFormula(
      M.WTAX_DAILY_RATE_COL + wtaxRow,
      dailyRateFormula(names.pay, payRow, daysInPeriod),
      M.WTAX_DAILY_RATE_COL + firstRow.wtax,
    );
    for (const [field, col] of Object.entries(map.pay)) {
      writeAmount(sheets.pay, col, payRow, employee[field], firstRow.pay);
    }

    const dedsRow = firstRow.deds + i;
    for (const [field, col] of Object.entries(map.deds)) {
      writeAmount(sheets.deds, col, dedsRow, employee[field], firstRow.deds);
    }
  }

  // Each block has one spare row inside its SUM range beyond the aligned capacity.
  clearRow(sheets.pay, 'pay', firstRow.pay, geometry.capacity, map.owned);
  clearRow(sheets.deds, 'deds', firstRow.deds, geometry.capacity, map.owned);

  // Cut the empty rows: only the employees' rows, then the totals row, stay visible.
  // The rows are hidden rather than deleted, so every SUM range and the SUMMARY links
  // still point at the same cells and the totals simply cover fewer visible rows.
  if (trimEmptyRows) {
    const used = employees.length;
    sheets.wtax.hideRows(firstRow.wtax + used, firstRow.wtax + geometry.capacity - 1);
    sheets.pay.hideRows(firstRow.pay + used, firstRow.pay + geometry.capacity);
    sheets.deds.hideRows(firstRow.deds + used, firstRow.deds + geometry.capacity);
  }
}

function writePeriodCells(pkg, run, activeDepts, shape, blueprintSheets) {
  for (const dept of activeDepts) {
    const pay = pkg.sheet(M.sheetNames(dept.key, shape, blueprintSheets).pay);
    if (run.periodLabel) pay.setText(M.PERIOD_CELLS.payPeriodLabel, run.periodLabel);
    if (run.monthCode) pay.setText(M.PERIOD_CELLS.payMonthCode, run.monthCode);
  }
    if (run.quincena) {
    const preferred = (shape === M.TEMPLATE_SHAPE_GENERIC || activeDepts.length === 1)
      ? M.sheetNames(activeDepts[0].key, shape, blueprintSheets).pay
      : M.PERIOD_CELLS.quincenaSheet;
    if (pkg.sheetPaths.has(preferred)) {
      pkg.sheet(preferred).setText(M.PERIOD_CELLS.quincenaCell, run.quincena);
    } else {
      for (const dept of activeDepts) {
        pkg.sheet(M.sheetNames(dept.key, shape, blueprintSheets).pay)
          .setText(M.PERIOD_CELLS.quincenaCell, run.quincena);
      }
    }
  }
  const summary = pkg.sheet('SUMMARY');
  if (run.periodShort) summary.setText('B2', run.periodShort);
  if (run.payrollNoSeed) summary.setText('B8', run.payrollNoSeed);
}

/** Amount columns on SUMMARY department rows (serial B and title C stay put). */
const SUMMARY_AMOUNT_COLS = (() => {
  const cols = [];
  const start = 'D'.charCodeAt(0);
  for (let code = start; code <= 'Z'.charCodeAt(0); code += 1) {
    cols.push(String.fromCharCode(code));
  }
  for (const first of ['A']) {
    for (let second = 'A'.charCodeAt(0); second <= 'T'.charCodeAt(0); second += 1) {
      cols.push(first + String.fromCharCode(second));
    }
  }
  return cols;
})();

/** Cell references (optionally sheet-qualified) inside a formula, kept apart from the rest. */
const QUALIFIED_REF = /(?:'[^']+'|[A-Za-z0-9_.]+)!\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?/g;

/**
 * Moves a SUMMARY line's own-row references (SUM(H8:K8), L8+V8) down by dRow while
 * leaving references to other sheets (the block's PAY / DEDS totals) untouched.
 */
function shiftOwnRowRefs(formula, dRow) {
  if (!dRow) return formula;
  let out = '';
  let last = 0;
  for (const m of formula.matchAll(QUALIFIED_REF)) {
    out += translateFormula(formula.slice(last, m.index), dRow, 0) + m[0];
    last = m.index + m[0].length;
  }
  return out + translateFormula(formula.slice(last), dRow, 0);
}

/**
 * Lays out the SUMMARY sheet for the blocks this download lists.
 *
 * SUMMARY has one hand-drawn line per template block. The lines of blocks that are
 * not listed (not selected, or with no employees) are cut: blanked to "-" and hidden,
 * so the totals row follows the last listed block. The total still adds the whole
 * range, so it stays correct. A generated block (a custom tab, a new category) has no
 * line of its own, so it takes over one of the freed rows, rebuilt from its
 * blueprint's line and re-pointed at the generated sheets.
 *
 * @param {string[]} listedKeys block keys to show, in the order given
 * @param {Object.<string,string>} blueprintOf generated block key -> blueprint key
 */
function arrangeSummary(pkg, listedKeys, blueprintOf, titles, trim) {
  const summary = pkg.sheet('SUMMARY');
  const rowOf = Object.fromEntries(M.DEPARTMENTS.map((d) => [d.key, d.summaryRow]));
  const listed = new Set(listedKeys);
  const ownKeys = listedKeys.filter((k) => rowOf[k]);
  const generatedKeys = listedKeys.filter((k) => !rowOf[k] && blueprintOf[k] && rowOf[blueprintOf[k]]);

  // Capture each blueprint line before anything is blanked.
  const captured = {};
  for (const key of generatedKeys) {
    const row = rowOf[blueprintOf[key]];
    captured[key] = {};
    for (const col of SUMMARY_AMOUNT_COLS) captured[key][col] = summary.formulaAt(col + row);
  }

  const free = M.DEPARTMENTS.filter((d) => !listed.has(d.key)).map((d) => d.summaryRow).sort((a, b) => a - b);
  for (const row of free) {
    for (const col of SUMMARY_AMOUNT_COLS) summary.setText(col + row, '-', col + row);
  }

  const used = new Set(ownKeys.map((k) => rowOf[k]));
  const taken = new Set();
  const assigned = {};
  for (const key of generatedKeys) {
    const preferred = rowOf[blueprintOf[key]];
    const row = free.includes(preferred) && !taken.has(preferred)
      ? preferred
      : free.find((r) => !taken.has(r));
    if (!row) continue; // more blocks than SUMMARY lines: this one has no summary line
    taken.add(row);
    assigned[key] = row;
    used.add(row);
    const renames = sheetRenameMap(blueprintOf[key], key);
    const delta = row - rowOf[blueprintOf[key]];
    for (const [col, formula] of Object.entries(captured[key])) {
      if (formula === null) continue;
      summary.setFormula(col + row, shiftOwnRowRefs(renameSheetRefs(formula, renames), delta));
    }
  }

  for (const key of listedKeys) {
    const row = rowOf[key] || assigned[key];
    if (key && row && (titles?.[key] || !rowOf[key])) {
      summary.setText('C' + row, departmentTitle(key, titles));
    }
  }

  const visible = [...used].sort((a, b) => a - b);
  if (trim) {
    for (const row of M.DEPARTMENTS.map((d) => d.summaryRow)) {
      if (!used.has(row)) summary.hideRows(row, row);
    }
  }

  // Payroll numbers run on from line to line (B8 seeds them); keep them in step
  // across the lines that are left, so cutting a line does not leave a gap.
  const seedRow = M.DEPARTMENTS.find((d) => d.key === 'GEN.AD').summaryRow;
  visible.forEach((row, i) => {
    if (i === 0) {
      if (row !== seedRow) summary.setFormula('B' + row, 'B' + seedRow, 'B' + seedRow);
    } else {
      const prev = visible[i - 1];
      summary.setFormula('B' + row, 'LEFT(B' + prev + ',8) & TEXT(RIGHT(B' + prev + ',3) + 1,"000")', 'B' + seedRow);
    }
  });
}

function flattenEmployees(departments) {
  const out = [];
  for (const list of Object.values(departments || {})) {
    if (Array.isArray(list)) out.push(...list);
  }
  return out;
}

/**
 * @param {import('./contract').Appendix33Run} run
 * @param {{templatePath?: string, onlyDepartmentKey?: string|null,
 *          onlyDepartmentTitle?: string, blueprints?: Object.<string,string>}} [options]
 *        `blueprints` maps a department key the template has no tabs for to the block
 *        whose three sheets should be copied for it.
 * @returns {Buffer} the filled .xlsm
 */
function fillAppendix33(run, options = {}) {
  const templatePath = options.templatePath || getActiveTemplatePath();
  // One block, or several chosen together (onlyDepartmentKeys); none means every block.
  const onlyKeys = [...new Set(
    (options.onlyDepartmentKeys && options.onlyDepartmentKeys.length
      ? options.onlyDepartmentKeys
      : [options.onlyDepartmentKey])
      .map((k) => String(k ?? '').trim())
      .filter(Boolean),
  )];
  const onlyDepartmentKey = onlyKeys.length === 1 ? onlyKeys[0] : '';
  const departments = run.departments || {};
  const map = getResolved();
  const pkg = XlsmPackage.load(fs.readFileSync(templatePath));
  const blueprint = M.resolveBlueprintSheets(pkg.sheetNames());
  const layout = loadLayoutForTemplate(templatePath, blueprint);
  const shape = blueprint?.shape
    || (layout.shape === M.TEMPLATE_SHAPE_GENERIC ? M.TEMPLATE_SHAPE_GENERIC : M.TEMPLATE_SHAPE_MULTI);

  if (shape === M.TEMPLATE_SHAPE_GENERIC) {
    const genericSheets = blueprint?.sheets || layout.genericSheets || M.GENERIC_SHEETS;
    applyDedsLayout(map, pkg, genericSheets.deds);
    return fillGenericAppendix33(run, { ...options, onlyDepartmentKeys: onlyKeys }, layout, map, pkg, genericSheets);
  }

  applyDedsLayout(map, pkg, M.sheetNames('GEN.AD').deds);

  const blueprints = {};
  for (const [key, blueprintKey] of Object.entries(options.blueprints || {})) {
    if (layout.departments[blueprintKey]) blueprints[key] = blueprintKey;
  }

  const allDepts = describeDepartments(layout, blueprints);
  const activeDepts = onlyKeys.length
    ? allDepts.filter((dept) => onlyKeys.includes(dept.key))
    : allDepts;

  const missing = onlyKeys.filter((key) => !allDepts.some((dept) => dept.key === key));
  if (missing.length) {
    throw new Appendix33MappingError(missing.map((key) => ({ department: key, count: 0 })));
  }

  const unmapped = Object.keys(departments)
    .filter((key) => !allDepts.some((dept) => dept.key === key))
    .map((key) => ({ department: key, count: departments[key].length }));
  if (unmapped.length) throw new Appendix33MappingError(unmapped);

  const overflows = activeDepts
    .map((dept) => ({
      department: dept.key,
      needed: (departments[dept.key] || []).length,
      capacity: dept.geometry.capacity,
    }))
    .filter((o) => o.needed > o.capacity);
  if (overflows.length) throw new Appendix33CapacityError(overflows);

  // Copy the blueprint trio for every generated department before anything else is
  // parsed or filled, so the new tabs behave like template ones from here on.
  for (const dept of activeDepts) {
    if (dept.blueprintKey) generateDepartmentSheets(pkg, dept.key, dept.blueprintKey);
  }

  // Expand shared formulas and drop every cached result across the whole workbook, so
  // no figure from a previous period can be printed before Excel recalculates.
  for (const name of pkg.sheetNames()) pkg.sheet(name).normalizeFormulas();

  const titles = resolveHeadingTitles(options, onlyDepartmentKey);

  // Always walk every department block: the selected one gets employees, the rest
  // are cleared so hidden sheets never keep leftover template sample rows.
  for (const dept of allDepts) {
    const isActive = activeDepts.some((d) => d.key === dept.key);
    if (!isActive && dept.blueprintKey) continue; // its tabs were never created
    const employees = isActive ? (departments[dept.key] || []) : [];
    fillDepartment(
      pkg, dept, employees, layout, map, run.daysInPeriod, shape, undefined, titles,
      options.trimEmptyRows !== false,
    );
  }
  writePeriodCells(pkg, run, activeDepts, shape);
  blankSignOffNumbers(pkg);

  // SUMMARY lists the selected blocks (or, for a full download, the blocks that have
  // employees). Lines for the others are cut so the totals follow the last block.
  const listedKeys = (onlyKeys.length
    ? activeDepts.map((d) => d.key)
    : allDepts.filter((d) => (departments[d.key] || []).length > 0).map((d) => d.key));
  const blueprintOf = Object.fromEntries(
    allDepts.filter((d) => d.blueprintKey).map((d) => [d.key, d.blueprintKey]),
  );
  arrangeSummary(pkg, listedKeys, blueprintOf, titles, options.trimEmptyRows !== false);

  // A download of chosen blocks shows only those blocks' tabs.
  if (onlyKeys.length) {
    const visibleSheets = ['SUMMARY'];
    for (const key of onlyKeys) {
      const names = M.sheetNames(key, shape);
      visibleSheets.push(names.wtax, names.pay, names.deds);
    }
    pkg.showOnlySheets(visibleSheets);
  }

  pkg.setFullCalcOnLoad();
  fitNumberColumns(pkg);

  return pkg.toBuffer();
}

function findSubtotalRow(sheet, col, firstRow) {
  const needle = `SUM(${col}${firstRow}:`;
  for (let r = firstRow; r <= firstRow + 600; r++) {
    const f = sheet.formulaAt(`${col}${r}`);
    if (f && f.startsWith(needle)) return r;
  }
  throw new Appendix33MappingError([{ department: sheet.name, count: 0 }]);
}

function genericGeometry(pkg, layout, sheets) {
  const stored = layout.departments[M.GENERIC_KEY];
  if (stored) return stored;
  const wtaxSubtotal = findSubtotalRow(pkg.sheet(sheets.wtax), 'F', M.WTAX_FIRST_ROW);
  const paySubtotal = findSubtotalRow(pkg.sheet(sheets.pay), 'F', M.PAY_FIRST_ROW);
  const dedsSubtotal = findSubtotalRow(pkg.sheet(sheets.deds), 'F', M.DEDS_FIRST_ROW);
  return {
    capacity: wtaxSubtotal - M.WTAX_FIRST_ROW,
    wtaxSubtotal,
    paySubtotal,
    dedsSubtotal,
    summaryRow: 8,
  };
}

function departmentTitle(key, titles) {
  if (titles && titles[key]) return titles[key];
  const known = M.DEPARTMENTS.find((d) => d.key === key);
  return known ? known.title : String(key).toUpperCase();
}

function payDedsBanner(key, titles) {
  const title = departmentTitle(key, titles);
  if (key === 'TEMPO' || key === 'CONTRACTUAL') return title;
  return `Regular Employees - ${title}`;
}

function writeBlockHeadings(sheets, key, titles) {
  const name = departmentTitle(key, titles);
  const banner = payDedsBanner(key, titles);
  sheets.wtax.setText(M.TITLE_CELLS.wtax, name, M.TITLE_CELLS.wtax);
  sheets.pay.setText(M.TITLE_CELLS.pay, banner, M.TITLE_CELLS.pay);
  sheets.deds.setText(M.TITLE_CELLS.deds, banner, M.TITLE_CELLS.deds);
}

function resolveHeadingTitles(options, onlyDepartmentKey) {
  const titles = {};
  for (const dept of M.DEPARTMENTS) titles[dept.key] = dept.title;
  Object.assign(titles, options.departmentTitles || {});
  if (onlyDepartmentKey && options.onlyDepartmentTitle) {
    titles[onlyDepartmentKey] = options.onlyDepartmentTitle;
  }
  return titles;
}

function genericBlocksWithData(run) {
  const keys = Object.keys(run.departments || {})
    .filter((key) => key !== M.GENERIC_KEY && (run.departments[key] || []).length > 0);
  const known = M.DEPARTMENT_KEYS.filter((key) => keys.includes(key));
  const extra = keys.filter((key) => !M.DEPARTMENT_KEYS.includes(key)).sort();
  return [...known, ...extra];
}

function genericSummaryRenames(key, source) {
  const target = M.sheetNames(key, M.TEMPLATE_SHAPE_MULTI);
  const fromBlueprint = source
    ? { [source.wtax]: target.wtax, [source.pay]: target.pay, [source.deds]: target.deds }
    : {};
  return {
    WTAX: target.wtax,
    PAY: target.pay,
    DEDS: target.deds,
    ...sheetRenameMap('GEN.AD', key),
    ...fromBlueprint,
  };
}

function findSummaryTotalRow(sheet, startRow) {
  for (let r = startRow + 1; r <= startRow + 80; r++) {
    for (const col of ['D', 'E', 'F', 'G', 'H']) {
      const f = sheet.formulaAt(col + r);
      if (f && /^SUM\([A-Z]+\d+:[A-Z]+\d+\)$/i.test(f.replace(/\s/g, ''))) return r;
    }
  }
  return null;
}

function retargetSummaryTotals(sheet, firstDeptRow, lastDeptRow, totalRow) {
  const row = sheet.row(totalRow);
  if (!row) return;
  for (const cell of row.cells) {
    const f = cell.formula;
    if (!f || !/SUM\(/i.test(f)) continue;
    const next = f.replace(/SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)/gi, (full, c1, r1, c2) => {
      if (Number(r1) === firstDeptRow) return `SUM(${c1}${firstDeptRow}:${c2}${lastDeptRow})`;
      return full;
    });
    if (next !== f) cell.setFormula(next);
  }
}

/**
 * SUMMARY still has Housing then Others with no GSL/GBK columns. After those two
 * were inserted on DEDS, the GSIS-loans subtotal in V would miss them unless we
 * add DEDS Q and R (the new columns) onto that SUM.
 */
function includeWideGsisLoansOnSummaryRow(summary, row, dedsSubtotal) {
  const housing = summary.formulaAt(`T${row}`) || '';
  const others = summary.formulaAt(`U${row}`) || '';
  const loans = summary.formulaAt(`V${row}`) || '';
  if (!housing || !loans) return;
  if (!/!P\d+/i.test(housing)) return;
  // Wide DEDS puts GSIS others at S (GSL/GBK occupy Q/R). Classic others is Q.
  if (!/!S\d+/i.test(others)) return;
  if (/!Q\d+/i.test(loans)) return;
  const sheetRef = (housing.match(/('[^']+'|[A-Za-z0-9_.]+)(!P\d+)/i) || [])[1];
  if (!sheetRef) return;
  const n = Number(dedsSubtotal);
  if (!n) return;
  summary.setFormula(`V${row}`, `${loans}+${sheetRef}!Q${n}+${sheetRef}!R${n}`);
}

/**
 * Writes one SUMMARY department line per cloned block, matching the original
 * 13-row layout: title in C, amount formulas pointing at that block's PAY/DEDS,
 * payroll numbers chained from B8. Unused leftover lines become "-". Extra
 * departments insert rows above the existing SUM total so that total still adds
 * every department.
 */
function expandGenericSummary(pkg, keys, geometry, titles, sourceSheets, trim = true) {
  const summary = pkg.sheet('SUMMARY');
  const firstRow = geometry.summaryRow || 8;
  if (!summary.row(firstRow)) return;

  const needed = keys.length;
  let totalRow = findSummaryTotalRow(summary, firstRow);
  const lastNeeded = firstRow + needed - 1;
  if (totalRow && lastNeeded >= totalRow) {
    const insert = lastNeeded - totalRow + 1;
    summary.shiftRowsFrom(totalRow, insert);
    totalRow += insert;
  }

  // Duplicate the original department line first, then remap each copy so later
  // rows are not cloned from an already-rewritten first row.
  for (let i = 1; i < needed; i++) {
    const row = firstRow + i;
    summary.copyRow(firstRow, row);
    summary.addHorizontalMergesFromRow(firstRow, row);
  }

  for (let i = 0; i < needed; i++) {
    const row = firstRow + i;
    const key = keys[i];
    const renames = genericSummaryRenames(key, sourceSheets);
    const live = summary.row(row);
    if (live) {
      for (const cell of live.cells) {
        const f = cell.formula;
        if (f) cell.setFormula(renameSheetRefs(f, renames));
      }
    }
    includeWideGsisLoansOnSummaryRow(summary, row, geometry.dedsSubtotal);
    summary.setText(`C${row}`, departmentTitle(key, titles), `C${firstRow}`);
    if (i > 0) {
      const prev = firstRow + i - 1;
      summary.setFormula(
        `B${row}`,
        `LEFT(B${prev},8) & TEXT(RIGHT(B${prev},3) + 1,"000")`,
        `B${firstRow}`,
      );
    }
  }

  if (totalRow) {
    for (let row = lastNeeded + 1; row < totalRow; row++) {
      for (const col of SUMMARY_AMOUNT_COLS) {
        summary.setText(`${col}${row}`, '-', `${col}${firstRow}`);
      }
    }
    retargetSummaryTotals(summary, firstRow, lastNeeded, totalRow);
    // Cut the leftover "-" lines so the total follows the last block.
    if (trim && totalRow - 1 > lastNeeded) summary.hideRows(lastNeeded + 1, totalRow - 1);
  }
}

/**
 * One WTAX / PAY / DEDS trio is filled in place for a single department, or
 * cloned into a named trio per department when the download is for all of them.
 */
function fillGenericAppendix33(run, options, layout, map, pkg, blueprintSheets) {
  const sheets = blueprintSheets || M.GENERIC_SHEETS;
  const geometry = genericGeometry(pkg, layout, sheets);
  const onlyDepartmentKey = options.onlyDepartmentKey
    ? String(options.onlyDepartmentKey).trim()
    : (options.onlyDepartmentKeys && options.onlyDepartmentKeys.length === 1 ? options.onlyDepartmentKeys[0] : '');

  // Always clone named tabs (WTAX-CCJE, …) so a department download is not left
  // sitting on the blueprint's GEN.AD / WTAX names.
  return fillGenericAllDepartments(run, options, layout, map, pkg, geometry, sheets, onlyDepartmentKey);
}

function fillGenericAllDepartments(run, options, layout, map, pkg, geometry, sheets, onlyDepartmentKey) {
  let keys = genericBlocksWithData(run);
  const chosen = (options.onlyDepartmentKeys || []).filter(Boolean);
  if (chosen.length > 1) {
    keys = chosen;
  } else if (onlyDepartmentKey) {
    keys = [onlyDepartmentKey];
    if (!(run.departments[onlyDepartmentKey] || []).length) {
      run.departments[onlyDepartmentKey] = flattenEmployees(run.departments);
    }
  }
  if (!keys.length) {
    throw new Appendix33MappingError([{ department: '(none)', count: 0 }]);
  }

  const overflows = keys
    .map((key) => ({
      department: key,
      needed: (run.departments[key] || []).length,
      capacity: geometry.capacity,
    }))
    .filter((o) => o.needed > o.capacity);
  if (overflows.length) throw new Appendix33CapacityError(overflows);

  for (const key of keys) generateDepartmentSheetsFromGeneric(pkg, key, sheets);

  for (const name of pkg.sheetNames()) pkg.sheet(name).normalizeFormulas();

  const activeDepts = keys.map((key) => ({ key, geometry, blueprintKey: null }));
  const titles = resolveHeadingTitles(options, onlyDepartmentKey);
  for (const dept of activeDepts) {
    fillDepartment(
      pkg,
      dept,
      run.departments[dept.key] || [],
      layout,
      map,
      run.daysInPeriod,
      M.TEMPLATE_SHAPE_MULTI,
      undefined,
      titles,
      options.trimEmptyRows !== false,
    );
  }
  writePeriodCells(pkg, run, activeDepts, M.TEMPLATE_SHAPE_MULTI);
  expandGenericSummary(pkg, keys, geometry, titles, sheets, options.trimEmptyRows !== false);
  blankSignOffNumbers(pkg);

  const visible = ['SUMMARY'];
  for (const key of keys) {
    const names = M.sheetNames(key, M.TEMPLATE_SHAPE_MULTI);
    visible.push(names.wtax, names.pay, names.deds);
  }
  pkg.showOnlySheets(visible);
  pkg.setFullCalcOnLoad();
  fitNumberColumns(pkg);
  return pkg.toBuffer();
}

/** "For the period JANUARY 1-31, 2026" and its short form for the SUMMARY sheet. */
function periodLabels(month, year) {
  const lastDay = new Date(Number(year), Number(month), 0).getDate();
  const short = `${MONTH_NAMES[Number(month) - 1]} 1-${lastDay}, ${year}`;
  return {
    periodShort: short,
    periodLabel: `For the period ${short}`,
    daysInPeriod: lastDay,
  };
}

/**
 * Blanks one block (WTAX, PAY, DEDS) without losing any calculation:
 *  - input cells (name, position, amounts the export writes) are emptied;
 *  - every formula is kept but wrapped as IF(<no name on this row>, "", formula), and
 *    the serial numbers and fixed per-row numbers (EC 100, Pag-IBIG 200) get the same
 *    wrap, so an empty row shows nothing and fills itself in once a name is typed;
 *  - the spare row inside the PAY / DEDS SUM range is emptied, as an export does.
 * Subtotal and SUMMARY formulas are untouched.
 */
const SERIAL_COL = 'B';

function blankEmployeeRows(pkg, names, geometry, map) {
  const firstRows = { wtax: M.WTAX_FIRST_ROW, pay: M.PAY_FIRST_ROW, deds: M.DEDS_FIRST_ROW };
  const nameCol = map.wtax.name;
  const inputs = {
    wtax: new Set(Object.values(map.wtax).filter((col) => col !== M.WTAX_DAILY_RATE_COL)),
    pay: new Set(Object.values(map.pay)),
    deds: new Set(Object.values(map.deds)),
  };
  const quotedWtax = `'${names.wtax.replace(/'/g, "''")}'`;

  for (const kind of ['wtax', 'pay', 'deds']) {
    const sheet = pkg.sheet(names[kind]);
    const first = firstRows[kind];
    const rows = kind === 'wtax' ? geometry.capacity : geometry.capacity + 1;
    for (let i = 0; i < rows; i++) {
      const row = sheet.row(first + i);
      if (!row) continue;
      if (i >= geometry.capacity) {
        for (const cell of row.cells) cell.clear();
        continue;
      }
      // Column-absolute, row-relative, so the export can still copy rows 1–2 down.
      const wtaxRow = M.WTAX_FIRST_ROW + i;
      const empty = kind === 'wtax'
        ? `$${nameCol}${wtaxRow}=""`
        : `${quotedWtax}!$${nameCol}${wtaxRow}=""`;
      for (const cell of row.cells) {
        const letter = /^([A-Za-z]+)/.exec(cell.ref)[1];
        if (inputs[kind].has(letter)) { cell.clear(); continue; }
        // Serial numbers are rebuilt, not wrapped: some blocks in the master have a chain
        // that points at the wrong rows (=+#REF!+1, =+B12+1).
        if (letter === SERIAL_COL) {
          const serial = i === 0 ? '1' : `+${SERIAL_COL}${first + i - 1}+1`;
          cell.setFormula(`IF(${empty},"",${serial})`);
          continue;
        }
        const formula = cell.formula;
        if (formula !== null) {
          if (formula && !formula.startsWith(`IF(${empty},""`)) {
            cell.setFormula(`IF(${empty},"",${formula})`);
          }
          continue;
        }
        const literal = /<v>([^<]*)<\/v>/.exec(cell.inner);
        const isNumber = literal && !/\bt="(s|str|inlineStr|e|b)"/.test(cell.attrs)
          && literal[1] !== '' && Number.isFinite(Number(literal[1]));
        if (isNumber) cell.setFormula(`IF(${empty},"",${Number(literal[1])})`);
        else cell.clear();
      }
    }
  }
}

// Advance widths of the template's font (Times New Roman), in em. A column's width is
// counted in digits, and a digit is half an em, so a string's width in columns is
// its total advance divided by 0.5.
const GLYPH_EM = { '.': 0.25, ',': 0.25, ' ': 0.25, '(': 0.333, ')': 0.333, '-': 0.333 };
const DIGIT_EM = 0.5;
// The accounting format's "_(" and "_)" spacers (about 0.67 column each), the cell margins,
// and a little room so Excel's own rounding never tips a number into "####".
const NUMBER_PADDING = 2.5;
const MAX_FITTED_WIDTH = 40;
// Amounts only: digits, separators and brackets. Dates and other formatted numbers
// ("11-Nov-26") are left to the template.
const AMOUNT_TEXT = /^[\d.,()\-\s]+$/;

function numberWidth(text, sizeRatio) {
  let em = 0;
  for (const ch of text) em += /\d/.test(ch) ? DIGIT_EM : GLYPH_EM[ch] ?? 0.6;
  return (em / DIGIT_EM) * sizeRatio + NUMBER_PADDING;
}

/**
 * Widens every column whose numbers would print as "####" in Excel. The workbook is
 * calculated once to see what each cell will show, then only the columns that are too
 * narrow grow, by just enough. Columns that already fit keep the template's width, so
 * the printed layout is unchanged unless an amount needs the room.
 *
 * Never fails an export: a problem here only means the columns keep the template widths.
 */
function fitNumberColumns(pkg) {
  try {
    const { buildAppendix33Preview } = require('./previewAppendix33');
    const preview = buildAppendix33Preview(pkg.toBuffer(), { pictures: false });
    const defaultSize = preview.defaultFont?.size || 12;

    for (const sheet of preview.sheets) {
      // A number in a merged range spreads over several columns, so it says nothing about one.
      const spanning = new Set(sheet.merges.filter((m) => m.c2 > m.c1).map((m) => `${m.r1},${m.c1}`));
      const needed = new Map();
      for (const [row, col, styleIndex, text, kind] of sheet.cells) {
        const style = sheet.styles[styleIndex] || {};
        if (kind !== 'n' || typeof text !== 'string') continue;
        const amount = text.trim();
        if (style.shrink || !AMOUNT_TEXT.test(amount) || spanning.has(`${row},${col}`)) continue;
        const width = Math.min(
          MAX_FITTED_WIDTH,
          Math.ceil(numberWidth(amount, (style.size || defaultSize) / defaultSize) * 2) / 2,
        );
        if (width > (needed.get(col) || 0)) needed.set(col, width);
      }
      pkg.sheet(sheet.name).widenColumns(needed);
    }
  } catch (err) {
    console.error('Appendix 33 export: could not fit number columns', err);
  }
}

const SIGN_OFF_FIRST_LABEL = /^ORS\/BURS No\.\s*:?\s*$/i;
const SIGN_OFF_ROWS = 4; // ORS/BURS No., Date, JEV No., Date

function readSharedStrings(pkg) {
  const xml = pkg.text('xl/sharedStrings.xml') || '';
  return [...xml.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) =>
    [...(m[1] || '').matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join(''));
}

function cellText(cell, strings) {
  if (/\bt="s"/.test(cell.attrs)) {
    const index = /<v>(\d+)<\/v>/.exec(cell.inner);
    return index ? strings[Number(index[1])] || '' : '';
  }
  const inline = /<t\b[^>]*>([^<]*)<\/t>/.exec(cell.inner);
  return inline ? inline[1] : '';
}

/**
 * Empties the ORS/BURS and JEV numbers and dates at the foot of each PAY sheet. Accounting
 * assigns them per payroll, so the sample ones in the master must never be printed. The
 * cells are found by their label, because a template can move them. Tabs that copy these
 * values from another tab keep the link but show nothing while the source is empty.
 */
function blankSignOffNumbers(pkg) {
  const strings = readSharedStrings(pkg);
  for (const name of pkg.sheetNames()) {
    if (!/\bPAY$/.test(name)) continue;
    const sheet = pkg.sheet(name);
    const labelRow = sheet.rows.find((row) => row.cells.some((c) => SIGN_OFF_FIRST_LABEL.test(cellText(c, strings))));
    if (!labelRow) continue;
    const label = labelRow.cells.find((c) => SIGN_OFF_FIRST_LABEL.test(cellText(c, strings)));
    for (let i = 0; i < SIGN_OFF_ROWS; i++) {
      const cell = sheet.row(labelRow.num + i)?.cell(label.col + 1);
      if (!cell) continue;
      const formula = cell.formula;
      if (!formula) cell.clear();
      else if (!formula.startsWith('IF(')) cell.setFormula(`IF(${formula}="","",${formula})`);
    }
  }
}

/**
 * The stored template file with every employee row blank but every calculation kept,
 * so a download is a clean form rather than the sample payroll the workbook shipped
 * with. Geometry is read from this workbook itself, so it works for inactive templates
 * too and never touches layout.json.
 * @param {Buffer} buffer the stored .xlsm
 * @returns {Buffer}
 */
function blankAppendix33(buffer) {
  // Lazy require avoids a load-time cycle with scripts/inspectAppendix33.
  const { buildLayout } = require('../../scripts/inspectAppendix33');
  const pkg = XlsmPackage.load(buffer);
  const map = getResolved();
  const { shape, sheets, departments } = buildLayout(pkg, []);

  // Expand shared formulas first, so each row owns its formula text before it is
  // wrapped. This also drops cached results from the sample data.
  for (const name of pkg.sheetNames()) pkg.sheet(name).normalizeFormulas();

  if (shape === M.TEMPLATE_SHAPE_GENERIC) {
    const names = sheets || M.GENERIC_SHEETS;
    const geometry = departments[M.GENERIC_KEY]
      || genericGeometry(pkg, { departments: {} }, names);
    applyDedsLayout(map, pkg, names.deds);
    blankEmployeeRows(pkg, names, geometry, map);
  } else {
    for (const [key, geometry] of Object.entries(departments)) {
      const names = M.sheetNames(key, M.TEMPLATE_SHAPE_MULTI);
      applyDedsLayout(map, pkg, names.deds);
      blankEmployeeRows(pkg, names, geometry, map);
    }
  }

  blankSignOffNumbers(pkg);
  pkg.setFullCalcOnLoad();
  return pkg.toBuffer();
}

module.exports = {
  fillAppendix33,
  blankAppendix33,
  periodLabels,
  Appendix33CapacityError,
  Appendix33MappingError,
  TEMPLATE_PATH,
  MONTH_NAMES,
};
