/**
 * Applies hand edits made in the Appendix 33 preview to a generated workbook.
 *
 * Each edit is one cell on one sheet. The cell keeps its existing style (number
 * format, borders, fill); only its content changes. Formulas elsewhere in the
 * workbook are left alone and Excel is told to recalculate on open, so totals that
 * depend on an edited cell follow it.
 */

const { XlsmPackage } = require('./xlsmPatcher');

const MAX_EDITS = 2000;
const MAX_TEXT = 500;
const REF_RE = /^[A-Z]{1,3}[1-9]\d{0,5}$/;

class EditError extends Error {}

/** Cell content typed by the user -> the kind of write it needs. */
function classify(raw) {
  const text = String(raw ?? '');
  if (text.trim() === '') return { kind: 'clear' };
  if (text.trim().startsWith('=') && text.trim().length > 1) {
    return { kind: 'formula', value: text.trim().slice(1) };
  }
  const numeric = text.trim().replace(/,/g, '');
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(numeric)) return { kind: 'number', value: Number(numeric) };
  return { kind: 'text', value: text };
}

/** Excel's own rules for a tab name (plus characters that would break the XML). */
function checkSheetName(name, others) {
  const text = String(name ?? '').trim();
  if (!text) throw new EditError('A tab name cannot be blank.');
  if (text.length > 31) throw new EditError(`Tab name "${text}" is longer than 31 characters.`);
  if (/[:\\/?*[\]&<>"]/.test(text)) {
    throw new EditError(`Tab name "${text}" cannot contain : \\ / ? * [ ] & < > or quotes.`);
  }
  if (text.startsWith("'") || text.endsWith("'")) {
    throw new EditError(`Tab name "${text}" cannot start or end with an apostrophe.`);
  }
  if (others.some((other) => other.toLowerCase() === text.toLowerCase())) {
    throw new EditError(`A tab named "${text}" already exists.`);
  }
  return text;
}

/**
 * @param {Buffer} buffer a generated Appendix 33 workbook (.xlsm)
 * @param {{sheet:string, ref:string, value:string}[]} edits
 * @param {{from:string, to:string}[]} [renames] tab renames, applied after the cell
 *        edits (which still use the old names); formulas pointing at a tab follow it
 * @returns {Buffer}
 */
function applyCellEdits(buffer, edits, renames = []) {
  const cellEdits = Array.isArray(edits) ? edits : [];
  const tabRenames = Array.isArray(renames) ? renames : [];
  if (!cellEdits.length && !tabRenames.length) throw new EditError('There are no edits to apply.');
  if (cellEdits.length > MAX_EDITS) throw new EditError(`Too many edits at once (max ${MAX_EDITS}).`);
  if (tabRenames.length > 100) throw new EditError('Too many tab renames at once.');
  edits = cellEdits;

  const pkg = XlsmPackage.load(buffer);
  const known = new Set(pkg.sheetNames());

  // Expand shared formulas first so overwriting one cell cannot break its group.
  for (const name of known) pkg.sheet(name).normalizeFormulas();

  for (const edit of edits) {
    const sheetName = String(edit?.sheet ?? '');
    const ref = String(edit?.ref ?? '').toUpperCase();
    if (!known.has(sheetName)) throw new EditError(`Unknown sheet "${sheetName}".`);
    if (!REF_RE.test(ref)) throw new EditError(`"${edit?.ref}" is not a valid cell reference.`);
    if (String(edit?.value ?? '').length > MAX_TEXT) {
      throw new EditError(`${sheetName}!${ref} is too long (max ${MAX_TEXT} characters).`);
    }

    const sheet = pkg.sheet(sheetName);
    const change = classify(edit.value);
    if (change.kind === 'clear') sheet.clearCell(ref);
    else if (change.kind === 'formula') sheet.setFormula(ref, change.value);
    else if (change.kind === 'number') sheet.setNumber(ref, change.value);
    else sheet.setText(ref, change.value);
  }

  for (const rename of tabRenames) {
    const from = String(rename?.from ?? '');
    if (!pkg.sheetNames().includes(from)) throw new EditError(`Unknown sheet "${from}".`);
    const to = checkSheetName(rename.to, pkg.sheetNames().filter((n) => n !== from));
    pkg.renameSheet(from, to);
  }

  pkg.setFullCalcOnLoad();
  return pkg.toBuffer();
}

module.exports = { applyCellEdits, EditError, classify, checkSheetName };
