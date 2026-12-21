import {
  APPENDIX33_SHEETS,
  appendixColumns,
  sheetDefFor,
  toNum,
} from '../components/PAYROLL/appendix33Sheet';
import { CALCULATION_ORDER } from './payrollCalculator';
import { fieldLabel, parseExpression, tokenLabel, tokensToText } from './payrollFormulaText';

/**
 * Explains how one payroll sheet cell got its amount. A saved payroll formula is
 * what actually computes a result, so it is explained first. Everything else is
 * explained from the Excel template formula on the sheet definition.
 */

const SHEET_KEYS = { WTAX: 'WTAX', PAY: 'PAY', DEDS: 'DEDUCTIONS' };
const REF = '(?:(WTAX|PAY|DEDS)!)?([A-Z]{1,2})(\\d+)(?::([A-Z]{1,2})\\d+)?';
const EXCEL_WORDS = {
  ROUNDDOWN: 'Round down',
  ROUND: 'Round',
  MIN: 'Lower of',
  SUM: 'Sum',
  '*': ' × ',
  '/': ' ÷ ',
  '+': ' + ',
  '-': ' − ',
  ',': ', ',
};
// Results a formula reads that the sheet shows under a derived column.
const FIELD_COLUMN_ALIASES = { lwopRatePerDay: 'lwopRate', netSalary: 'salaryAfterAbs' };
// Rounded display amounts can add up a few centavos apart without any real difference.
const TEMPLATE_TOLERANCE = 0.05;

const money = (n) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatValue = (col, n) => (col.int ? String(Math.round(n)) : money(n));
const columnKey = (col) => col.field || col.key;

const letterIndex = (letters) =>
  [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The columns an Excel reference points at (data columns start at F). */
const referencedColumns = (ownSheet, sheet, letter, endLetter) => {
  const sheetKey = sheet ? SHEET_KEYS[sheet] : ownSheet;
  const columns = appendixColumns(APPENDIX33_SHEETS[sheetKey]);
  const from = letterIndex(letter) - 5;
  const to = endLetter ? letterIndex(endLetter) - 5 : from;
  const found = [];
  for (let i = from; i <= to; i += 1) {
    if (columns[i]) found.push({ sheetKey, col: columns[i] });
  }
  return found;
};

/** Where a template column appears: on this view when it can, otherwise on its own sheet. */
const locateColumn = (viewKey, sheetKey, col) => {
  if (viewKey === 'FULL_VIEW') {
    const columns = appendixColumns(sheetDefFor(viewKey));
    let colIdx = columns.findIndex((c) => c.origin === col);
    if (colIdx < 0) colIdx = columns.findIndex((c) => columnKey(c) === columnKey(col));
    if (colIdx >= 0) return { viewKey, colIdx };
  }
  return { viewKey: sheetKey, colIdx: appendixColumns(APPENDIX33_SHEETS[sheetKey]).indexOf(col) };
};

/** Where a payroll field appears, preferring the current view. */
const locateField = (viewKey, key) => {
  const wanted = FIELD_COLUMN_ALIASES[key] ?? key;
  const views = [viewKey, 'PAY', 'WTAX', 'DEDUCTIONS'];
  for (const view of views) {
    const columns = appendixColumns(sheetDefFor(view));
    const colIdx = columns.findIndex((c) => columnKey(c) === wanted);
    if (colIdx >= 0) return { target: { viewKey: view, colIdx }, col: columns[colIdx] };
  }
  return null;
};

const sheetName = (target) => sheetDefFor(target.viewKey).sheet;

const uniqueSources = (sources) => {
  const seen = new Set();
  return sources.filter((s) => {
    const id = s.target ? `${s.target.viewKey}:${s.target.colIdx}` : s.label;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

const excelRound = (value, digits) => {
  const p = 10 ** digits;
  return (Math.sign(value) * Math.round(Math.abs(value) * p)) / p;
};
const excelRoundDown = (value, digits) => {
  const p = 10 ** digits;
  return Math.trunc(value * p + Math.sign(value) * 1e-9) / p;
};
const excelSum = (...values) => values.reduce((a, b) => a + b, 0);

/** Runs a template formula. Only sheet-definition text and numbers reach this. */
const evaluateTemplate = (formula, ownSheet, valueOf) => {
  const expression = formula.slice(1).replace(new RegExp(REF, 'g'), (_, sheet, letter, __, end) =>
    referencedColumns(ownSheet, sheet, letter, end)
      .map(({ col }) => `(${valueOf(col)})`)
      .join(','),
  );
  try {
    const run = new Function('SUM', 'ROUND', 'ROUNDDOWN', 'MIN', `return (${expression});`);
    const result = run(excelSum, excelRound, excelRoundDown, Math.min);
    return Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
};

const describeTemplate = (formula, ownSheet, renderRef) =>
  formula
    .slice(1)
    .replace(new RegExp(`${REF}|ROUNDDOWN|ROUND|MIN|SUM|[*/+\\-,]`, 'g'), (match, sheet, letter, _, end) =>
      letter
        ? referencedColumns(ownSheet, sheet, letter, end).map(renderRef).join(', ')
        : EXCEL_WORDS[match],
    );

const buildTemplate = ({ viewKey, col, valueOf }) => {
  const source = col.origin ?? col;
  if (!source.f) return null;
  const ownSheet = col.srcSheet ?? viewKey;
  const def = APPENDIX33_SHEETS[ownSheet];
  const formula = source.f(def.firstRow);

  const refs = [...formula.matchAll(new RegExp(REF, 'g'))].flatMap(([, sheet, letter, , end]) =>
    referencedColumns(ownSheet, sheet, letter, end),
  );
  const sources = refs.map(({ sheetKey, col: refCol }) => ({
    label: refCol.label,
    valueText: formatValue(refCol, valueOf(refCol)),
    target: locateColumn(viewKey, sheetKey, refCol),
  }));
  const result = evaluateTemplate(formula, ownSheet, valueOf);

  return {
    formulaText: describeTemplate(formula, ownSheet, ({ sheetKey, col: refCol }) =>
      sheetKey === ownSheet
        ? refCol.label
        : `${refCol.label} (${APPENDIX33_SHEETS[sheetKey].sheet})`,
    ),
    numbersText: describeTemplate(formula, ownSheet, ({ col: refCol }) =>
      formatValue(refCol, valueOf(refCol)),
    ),
    result,
    sources: uniqueSources(sources).map((s) => ({ ...s, sheet: sheetName(s.target) })),
  };
};

const savedFormulaFor = (formulas, key) =>
  CALCULATION_ORDER.includes(key)
    ? (formulas || []).find((f) => f.formula_key === key && f.is_active)
    : undefined;

const fieldSource = (viewKey, key, row) => {
  const located = locateField(viewKey, key);
  const n = toNum(row[key]);
  return {
    label: located?.col.label ?? fieldLabel(key),
    valueText: located ? formatValue(located.col, n) : money(n),
    target: located?.target ?? null,
    sheet: located ? sheetName(located.target) : null,
  };
};

const explainSavedFormula = ({ viewKey, row, saved }) => {
  const expression = saved.formula_expression;
  const tokens = parseExpression(expression);
  if (!tokens) {
    // Conditions and dates cannot be written as plain math; list what it reads instead.
    const fields = [...expression.matchAll(/item\.(\w+)/g)]
      .map((m) => m[1])
      .filter((key) => !/date/i.test(key));
    return {
      formulaText: null,
      numbersText: null,
      sources: uniqueSources([...new Set(fields)].map((key) => fieldSource(viewKey, key, row))),
    };
  }
  const fields = tokens.filter((t) => t.type === 'field').map((t) => t.value);
  const label = (t) =>
    t.type === 'field' ? fieldSource(viewKey, t.value, row).label : tokenLabel(t);
  const number = (t) =>
    t.type === 'field' ? fieldSource(viewKey, t.value, row).valueText : tokenLabel(t);
  return {
    formulaText: tokensToText(tokens, label),
    numbersText: tokensToText(tokens, number),
    sources: uniqueSources(fields.map((key) => fieldSource(viewKey, key, row))),
  };
};

/**
 * @param {object} args
 * @param {string} args.viewKey FULL_VIEW, WTAX, PAY or DEDUCTIONS
 * @param {object} args.col sheet column that was clicked
 * @param {object} args.row payroll row as shown on the sheet
 * @param {number} args.serial the row's serial number
 * @param {Array} args.formulas saved payroll formulas
 * @param {Function} args.cellValue (col, row, serial) => the cell's shown value
 * @param {string} args.lwopText the row's daily-rate working, e.g. "30,000.00 / JUNE (30 days)"
 */
export function traceCell({ viewKey, col, row, serial, formulas, cellValue, lwopText }) {
  const valueOf = (c) => toNum(cellValue(c, row, serial));
  const value = valueOf(col);
  const base = {
    label: col.label,
    valueText: formatValue(col, value),
    hint: col.hint ?? null,
    description: null,
    formulaText: null,
    numbersText: null,
    note: null,
    sources: [],
    template: null,
  };

  if (col.key === 'serialNo') return { ...base, note: 'Row number on this sheet.' };

  if (col.key === 'lwopRate') {
    return {
      ...base,
      formulaText: 'Gross Amount Earned ÷ calendar days of the payroll month',
      numbersText: lwopText,
      sources: [fieldSource(viewKey, 'grossSalary', row)],
    };
  }

  const template = buildTemplate({ viewKey, col, valueOf });
  const saved = col.field ? savedFormulaFor(formulas, col.field) : undefined;

  if (saved) {
    const explained = explainSavedFormula({ viewKey, row, saved });
    // Show only what the user can see on the sheet. Fields that have no column
    // (e.g. Basic Rate, NBC 594) are hidden, and so is any description that
    // talks about them.
    const visibleSources = explained.sources.filter((s) => s.target);
    const hidSome = visibleSources.length !== explained.sources.length;
    const tokens = parseExpression(saved.formula_expression);
    const onlySum =
      tokens &&
      tokens.every((t) => t.type === 'field' || (t.type === 'symbol' && t.value === '+'));
    return {
      ...base,
      ...explained,
      sources: visibleSources,
      description: onlySum
        ? 'Sum of the columns below.'
        : hidSome
          ? null
          : saved.description || null,
      note: explained.formulaText
        ? null
        : 'This formula uses conditions. Open Payroll Formulas to see all of its rules.',
      template: template && {
        formulaText: template.formulaText,
        result: template.result,
        resultText: template.result == null ? null : formatValue(col, template.result),
        differs: template.result != null && Math.abs(template.result - value) > TEMPLATE_TOLERANCE,
      },
    };
  }

  if (template) {
    return {
      ...base,
      formulaText: template.formulaText,
      numbersText: template.numbersText,
      sources: template.sources,
    };
  }

  let note = 'Entered or imported amount. No formula computes this cell.';
  if (col.constant) note = 'Fixed amount set in the system.';
  else if (col.locked) note = 'Set elsewhere in the system and cannot be edited here.';
  return { ...base, note };
}
