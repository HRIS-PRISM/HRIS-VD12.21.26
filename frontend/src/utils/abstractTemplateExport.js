import { zipStore, downloadBlob } from './styledExcelExport.js';

const MONTH_FULL = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];

const decoder = new TextDecoder('utf-8');
const encoder = new TextEncoder();

const colLetter = (index) => {
  let n = index;
  let letters = '';
  while (n > 0) {
    const mod = (n - 1) % 26;
    letters = String.fromCharCode(65 + mod) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
};

const xmlEscape = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r\n/g, '&#10;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#10;');

const u16 = (view, offset) => view.getUint16(offset, true);
const u32 = (view, offset) => view.getUint32(offset, true);

const inflateRaw = async (bytes) => {
  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(
      new DecompressionStream('deflate-raw'),
    );
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  throw new Error('Cannot inflate Excel template in this browser');
};

const unzip = async (buffer) => {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const start = Math.max(0, bytes.length - 22 - 65535);
  for (let i = bytes.length - 22; i >= start; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Invalid Excel template');
  const entries = u16(view, eocd + 10);
  let offset = u32(view, eocd + 16);
  const files = new Map();
  for (let i = 0; i < entries; i += 1) {
    if (u32(view, offset) !== 0x02014b50) throw new Error('Corrupt Excel template');
    const method = u16(view, offset + 10);
    const compSize = u32(view, offset + 20);
    const nameLen = u16(view, offset + 28);
    const extraLen = u16(view, offset + 30);
    const commentLen = u16(view, offset + 32);
    const localOff = u32(view, offset + 42);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen)).replace(/\\/g, '/');
    const localNameLen = u16(view, localOff + 26);
    const localExtraLen = u16(view, localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = compressed.slice();
    else if (method === 8) data = await inflateRaw(compressed);
    else throw new Error(`Unsupported Excel compression ${method}`);
    if (!name.endsWith('/')) files.set(name, data);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return files;
};

const parseSharedStrings = (xml) => {
  const items = [];
  const re = /<si>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = re.exec(xml))) {
    items.push(
      [...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
        .map((part) =>
          part[1]
            .replace(/&#10;/g, '\n')
            .replace(/&quot;/g, '"')
            .replace(/&gt;/g, '>')
            .replace(/&lt;/g, '<')
            .replace(/&amp;/g, '&'),
        )
        .join(''),
    );
  }
  return items;
};

const appendSharedString = (sstXml, text) => {
  const index = (sstXml.match(/<si>/g) || []).length;
  const si = `<si><t xml:space="preserve">${xmlEscape(text)}</t></si>`;
  const nextCount = index + 1;
  const xml = sstXml
    .replace(/uniqueCount="\d+"/, `uniqueCount="${nextCount}"`)
    .replace(/count="\d+"/, `count="${nextCount}"`)
    .replace(/<\/sst>/, `${si}</sst>`);
  return { xml, index };
};

const cellRef = (col, row) => `${colLetter(col)}${row}`;

const eachCell = (sheetXml, fn) => {
  const re = /<c r="([A-Z]+)(\d+)"([^>]*?)(\/>|>)/g;
  let match;
  while ((match = re.exec(sheetXml))) {
    const col = match[1];
    const row = Number(match[2]);
    const attrs = match[3] || '';
    let inner = '';
    if (match[4] !== '/>') {
      const end = sheetXml.indexOf('</c>', match.index);
      if (end < 0) break;
      inner = sheetXml.slice(match.index + match[0].length, end);
      re.lastIndex = end + 4;
    }
    fn({ col, row, attrs, inner, index: match.index, tag: match[0] });
  }
};

const listSheetCells = (sheetXml, strings) => {
  const cells = [];
  eachCell(sheetXml, ({ col, row, attrs, inner }) => {
    const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
    let text = '';
    let number = null;
    if (/t="s"/.test(attrs) && v != null) text = strings[Number(v)] ?? '';
    else if (v != null && v !== '' && !Number.isNaN(Number(v))) number = Number(v);
    else if (inner.includes('<t')) {
      text = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((part) => part[1]).join('');
    }
    cells.push({ col, row, text, number });
  });
  return cells;
};

const setCellValue = (sheetXml, row, col, kind, value, sst) => {
  const ref = cellRef(col, row);
  let found = null;
  eachCell(sheetXml, (cell) => {
    if (cell.col + cell.row === ref) found = cell;
  });
  const style = found?.attrs?.match(/s="(\d+)"/)?.[1];
  const styleAttr = style ? ` s="${style}"` : '';
  let cellXml;
  if (kind === 'empty') cellXml = `<c r="${ref}"${styleAttr}/>`;
  else if (kind === 'number') cellXml = `<c r="${ref}"${styleAttr}><v>${Number(value) || 0}</v></c>`;
  else {
    const next = appendSharedString(sst.xml, value ?? '');
    sst.xml = next.xml;
    cellXml = `<c r="${ref}"${styleAttr} t="s"><v>${next.index}</v></c>`;
  }
  if (found) {
    const close = found.index + found.tag.length;
    const to = found.tag.endsWith('/>') ? close : sheetXml.indexOf('</c>', close) + 4;
    return `${sheetXml.slice(0, found.index)}${cellXml}${sheetXml.slice(to)}`;
  }
  const rowRe = new RegExp(`(<row r="${row}"[^>]*>)([\\s\\S]*?)(</row>)`);
  if (!rowRe.test(sheetXml)) return sheetXml;
  return sheetXml.replace(rowRe, (_, open, inner, close) => `${open}${inner}${cellXml}${close}`);
};

const subjectFromText = (text) => {
  const value = String(text || '').toUpperCase();
  if (value.includes('CITY PAID')) return 'CITY PAID';
  if (value.includes('GENERAL ADMINISTRATION')) return 'GENERAL ADMINISTRATION';
  if (value.includes('NEWLY PROMOTED') || value.includes('NEW PROMOTED')) return 'NEWLY PROMOTED';
  return '';
};

const parseWorkbookSheets = (workbookXml, relsXml) => {
  const rels = {};
  for (const match of relsXml.matchAll(/<Relationship Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
    const target = match[2].replace(/\\/g, '/');
    rels[match[1]] = target.startsWith('xl/') ? target : `xl/${target.replace(/^\.\//, '')}`;
  }
  const sheets = [];
  for (const match of workbookXml.matchAll(/<sheet [^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
    sheets.push({ name: match[1], path: rels[match[2]] });
  }
  return sheets;
};

const MONTH_ALIAS = {
  JANUARY: 'JANUARY', JAN: 'JANUARY',
  FEBRUARY: 'FEBRUARY', FEB: 'FEBRUARY',
  MARCH: 'MARCH', MAR: 'MARCH',
  APRIL: 'APRIL', APR: 'APRIL',
  MAY: 'MAY',
  JUNE: 'JUNE', JUN: 'JUNE',
  JULY: 'JULY', JUL: 'JULY',
  AUGUST: 'AUGUST', AUG: 'AUGUST',
  SEPTEMBER: 'SEPTEMBER', SEP: 'SEPTEMBER', SEPT: 'SEPTEMBER',
  OCTOBER: 'OCTOBER', OCT: 'OCTOBER',
  NOVEMBER: 'NOVEMBER', NOV: 'NOVEMBER',
  DECEMBER: 'DECEMBER', DEC: 'DECEMBER',
};

const adminKey = (name) => {
  const match = String(name || '')
    .trim()
    .toUpperCase()
    .match(/^ADMIN\s+([A-Z]+)\s+(\d{4})$/);
  if (!match) return '';
  const month = MONTH_ALIAS[match[1]];
  return month ? `${month} ${match[2]}` : '';
};

const colIndex = (letters) => {
  let n = 0;
  for (const ch of String(letters || '')) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n;
};

const MONTH_TITLE = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const periodMeta = (year, month) => {
  const m = Math.min(Math.max(Number(month) || 1, 1), 12);
  const y = Number(year) || new Date().getFullYear();
  const last = new Date(y, m, 0).getDate();
  const upper = MONTH_FULL[m - 1];
  const title = MONTH_TITLE[m - 1];
  return {
    letterDate: new Date().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }),
    salaryRange: `${upper} 1-${last}, ${y}`,
    absenceRange: `${title} 1-${last}, ${y}`,
  };
};

const rewritePeriodLabels = (sheetXml, sst, period) => {
  if (!period) return sheetXml;
  const strings = parseSharedStrings(sst.xml);
  const cells = listSheetCells(sheetXml, strings);
  let xml = sheetXml;
  const monthDate = new RegExp(
    `^(January|February|March|April|May|June|July|August|September|October|November|December)\\s+\\d{1,2},\\s+\\d{4}$`,
    'i',
  );
  cells.forEach((cell) => {
    const text = String(cell.text || '').trim();
    if (!text) return;
    const col = colIndex(cell.col);
    if (/REGULAR SALARY/i.test(text)) {
      xml = setCellValue(xml, cell.row, col, 'text', `REGULAR SALARY- ${period.salaryRange}`, sst);
    } else if (/PERA/i.test(text)) {
      xml = setCellValue(xml, cell.row, col, 'text', `PERA & ADDCOM - ${period.salaryRange}`, sst);
    } else if (/Without Pay for/i.test(text)) {
      xml = setCellValue(
        xml,
        cell.row,
        col,
        'text',
        `Without Pay for the month of ${period.absenceRange}, as shown in their Log sheets with the request that the same`,
        sst,
      );
    } else if (monthDate.test(text)) {
      xml = setCellValue(xml, cell.row, col, 'text', period.letterDate, sst);
    }
  });
  // The letter date is usually stored as an Excel date serial in column D, a few rows above the addressee.
  const addresseeRows = cells.filter((cell) => /Dr\.?\s*GIOVANNI/i.test(cell.text || '')).map((cell) => cell.row);
  cells.forEach((cell) => {
    if (cell.col !== 'D' || cell.number == null || cell.number < 20000 || cell.number > 80000) return;
    if (!addresseeRows.some((row) => row > cell.row && row - cell.row <= 6)) return;
    xml = setCellValue(xml, cell.row, colIndex(cell.col), 'text', period.letterDate, sst);
  });
  return xml;
};
const rankDepartment = (name) => {
  const value = String(name || '').toUpperCase();
  if (value === 'GENERAL ADMINISTRATION') return 0;
  if (value === 'CITY PAID') return 1;
  return 2;
};

const writeSlot = (xml, sst, slot, nextRow, emp) => {
  let next = xml;
  if (!emp) {
    next = setCellValue(next, slot.row, 2, 'empty', '', sst);
    next = setCellValue(next, slot.row, 3, 'empty', '', sst);
    next = setCellValue(next, slot.row, 4, 'empty', '', sst);
    next = setCellValue(next, slot.row, 5, 'empty', '', sst);
    next = setCellValue(next, slot.row, 6, 'empty', '', sst);
    next = setCellValue(next, slot.row, 7, 'empty', '', sst);
    for (let row = slot.row + 1; row < nextRow; row += 1) {
      next = setCellValue(next, row, 2, 'empty', '', sst);
      next = setCellValue(next, row, 3, 'empty', '', sst);
      next = setCellValue(next, row, 4, 'empty', '', sst);
    }
    return next;
  }
  const dateLines = String(emp.dates || '')
    .split(/\n/)
    .filter((line, i) => line || i === 0);
  next = setCellValue(next, slot.row, 2, 'text', emp.name || '', sst);
  next = setCellValue(next, slot.row, 3, 'text', dateLines[0] || '', sst);
  const timeLines = String(emp.officialTime || '').split(/\n/).filter(Boolean);
  next = setCellValue(next, slot.row, 4, 'text', timeLines[0] || '', sst);
  next = setCellValue(next, slot.row, 5, 'number', emp.dd ?? 0, sst);
  next = setCellValue(next, slot.row, 6, 'number', emp.hh ?? 0, sst);
  next = setCellValue(next, slot.row, 7, 'number', emp.mm ?? 0, sst);
  for (let extra = 1, row = slot.row + 1; extra < dateLines.length && row < nextRow; extra += 1, row += 1) {
    next = setCellValue(next, row, 3, 'text', dateLines[extra], sst);
  }
  for (let extra = 1, row = slot.row + 1; extra < timeLines.length && row < nextRow; extra += 1, row += 1) {
    next = setCellValue(next, row, 4, 'text', timeLines[extra], sst);
  }
  return next;
};

const collectPages = (sheetXml, sst) => {
  const strings = parseSharedStrings(sst.xml);
  const cells = listSheetCells(sheetXml, strings);
  const byRow = new Map();
  cells.forEach((cell) => {
    if (!byRow.has(cell.row)) byRow.set(cell.row, {});
    byRow.get(cell.row)[cell.col] = cell;
  });
  const rows = [...byRow.keys()].sort((a, b) => a - b);
  let subject = 'GENERAL ADMINISTRATION';
  let subjectCell = null;
  const slots = [];
  let seenNames = false;
  rows.forEach((row) => {
    const cols = byRow.get(row);
    const rowText = Object.values(cols).map((cell) => cell.text || '').join(' ');
    if (/Dr\.?\s*GIOVANNI/i.test(rowText)) {
      seenNames = false;
      subject = String(cols.D?.text || '').trim().toUpperCase() || subjectFromText(rowText) || subject;
      subjectCell = { row, col: 4 };
    }
    if (String(cols.B?.text || '').toUpperCase() === 'NAMES') seenNames = true;
    const no = cols.A?.number;
    if (
      seenNames &&
      Number.isInteger(no) &&
      no >= 1 &&
      no <= 40 &&
      String(cols.B?.text || '').toUpperCase() !== 'NAMES'
    ) {
      slots.push({ row, no, subject, subjectCell });
    }
  });

  const pages = [];
  slots.forEach((slot, index) => {
    const prev = slots[index - 1];
    if (!prev || prev.subject !== slot.subject || slot.no <= prev.no) {
      pages.push({
        subject: slot.subject,
        subjectCell: slot.subjectCell,
        slots: [slot],
      });
    } else {
      pages[pages.length - 1].slots.push(slot);
    }
  });
  return { slots, pages };
};

const rewritePreparedBy = (sheetXml, sst, preparedBy) => {
  const name = String(preparedBy?.name || '').trim();
  if (!name) return sheetXml;
  const title = String(preparedBy?.title || 'In-Charge, Attendance Section').trim()
    || 'In-Charge, Attendance Section';
  const strings = parseSharedStrings(sst.xml);
  const cells = listSheetCells(sheetXml, strings);
  const starts = cells
    .filter((cell) => /^prepared by:?$/i.test(String(cell.text || '').trim()))
    .map((cell) => cell.row);
  let xml = sheetXml;
  starts.forEach((start) => {
    const nearby = cells.filter((cell) =>
      cell.row > start &&
      cell.row <= start + 8 &&
      colIndex(cell.col) === 2 &&
      String(cell.text || '').trim() &&
      !/^page\s+\d+/i.test(String(cell.text || '').trim()),
    );
    const nameCell = nearby[0];
    const titleCell = nearby.find((cell) => /in-charge/i.test(cell.text)) || nearby[1];
    if (nameCell) xml = setCellValue(xml, nameCell.row, colIndex(nameCell.col), 'text', name.toUpperCase(), sst);
    if (titleCell) xml = setCellValue(xml, titleCell.row, colIndex(titleCell.col), 'text', title, sst);
  });
  return xml;
};

/** Rows under each "note:" label (column C) up to "Prepared by:" get the given note lines, or are cleared. */
const rewriteNotes = (sheetXml, sst, notes) => {
  const lines = String(notes || '').split(/\n/).map((line) => line.trim()).filter(Boolean);
  const strings = parseSharedStrings(sst.xml);
  const cells = listSheetCells(sheetXml, strings);
  const prepared = cells
    .filter((cell) => /^prepared by:?$/i.test(String(cell.text || '').trim()))
    .map((cell) => cell.row)
    .sort((a, b) => a - b);
  let xml = sheetXml;
  cells
    .filter((cell) => /^note:?$/i.test(String(cell.text || '').trim()))
    .forEach((note) => {
      const end = prepared.find((row) => row > note.row) || note.row + 2;
      const room = Math.max(1, end - note.row);
      const fitted = lines.length > room ? [...lines.slice(0, room - 1), lines.slice(room - 1).join('; ')] : lines;
      for (let k = 0; k < room; k += 1) {
        xml = fitted[k]
          ? setCellValue(xml, note.row + k, 3, 'text', fitted[k], sst)
          : setCellValue(xml, note.row + k, 3, 'empty', '', sst);
      }
    });
  return xml;
};

const squash = (value) => String(value || '').replace(/\s+/g, ' ').trim();

/** Replaces fixed template wording (addressee, paragraph, signatory) on every page: [[templateText, newText], …]. */
const rewriteTexts = (sheetXml, sst, replacements = []) => {
  const pairs = (replacements || [])
    .map(([from, to]) => [squash(from), String(to ?? '')])
    .filter(([from, to]) => from && squash(to) && squash(to) !== from);
  if (!pairs.length) return sheetXml;
  const cells = listSheetCells(sheetXml, parseSharedStrings(sst.xml));
  let xml = sheetXml;
  cells.forEach((cell) => {
    const hit = pairs.find(([from]) => squash(cell.text) === from);
    if (hit) xml = setCellValue(xml, cell.row, colIndex(cell.col), 'text', hit[1], sst);
  });
  return xml;
};

/** Hides sheet rows [from, to) — empty rows the layout leaves out. */
const hideRows = (sheetXml, from, to) => {
  let xml = sheetXml;
  for (let row = from; row < to; row += 1) {
    xml = xml.replace(new RegExp(`<row r="${row}"([^>]*?)(/?)>`), (match, attrs, selfClose) =>
      (/\shidden=/.test(attrs) ? match : `<row r="${row}"${attrs} hidden="1"${selfClose}>`));
  }
  return xml;
};

/** Row after a slot's own block: the next slot on the same page, else the slot's one spare row. */
const slotEndRow = (pages, slot) => {
  const page = pages.find((item) => item.slots.includes(slot));
  const index = page ? page.slots.indexOf(slot) : -1;
  if (index >= 0 && index < page.slots.length - 1) return page.slots[index + 1].row;
  return slot.row + 2;
};

/**
 * Where each employee lands in the template: one department per letter page (its sub-category is the
 * page header), names in alphabetical order, an employee with several date lines taking the rows of
 * the following slots. Employees beyond the template's slots are returned in `overflow`.
 * The Excel writer and the on-screen abstract both use this, so they always match.
 */
export const planAbstractPages = (structure, employees = [], numbering = {}) => {
  // Numbering: 'continuous' runs on across pages of a department, 'perPage' restarts on every page.
  const numberMode = numbering?.mode === 'perPage' ? 'perPage' : 'continuous';
  const firstNo = Math.max(0, Math.floor(Number(numbering?.start ?? 1)) || 0);
  const numberBlanks = numbering?.numberBlanks !== false;
  const { slots = [], pages = [] } = structure || {};
  const byDept = new Map();
  employees.forEach((emp) => {
    const dept = String(emp.department || emp.subject || 'GENERAL ADMINISTRATION').trim().toUpperCase()
      || 'GENERAL ADMINISTRATION';
    if (!byDept.has(dept)) byDept.set(dept, []);
    byDept.get(dept).push(emp);
  });
  byDept.forEach((list) => {
    list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
  });
  const deptOrder = [...byDept.keys()].sort((a, b) => {
    const rank = rankDepartment(a) - rankDepartment(b);
    return rank !== 0 ? rank : a.localeCompare(b);
  });

  let deptIdx = 0;
  let queue = [...(byDept.get(deptOrder[0]) || [])];
  let currentDept = deptOrder[0] || '';
  const planned = [];
  // Numbering runs on across pages of the same department and starts again at 1 for the next one.
  let seq = 0;
  let seqDept = null;

  pages.forEach((page) => {
    if (!queue.length && deptIdx < deptOrder.length - 1) {
      deptIdx += 1;
      currentDept = deptOrder[deptIdx];
      queue = [...(byDept.get(currentDept) || [])];
    }
    const placing = queue.length > 0;
    const entries = [];
    planned.push({ page, subject: placing ? currentDept : '', entries });
    // An employee with several date lines uses the rows below their own, taking over
    // the following slots when the single spare row is not enough.
    const pageSlots = page.slots;
    const endRowOf = (index) => {
      if (index >= pageSlots.length - 1) return pageSlots[index].row + 1;
      const globalIndex = slots.findIndex((item) => item.row === pageSlots[index].row);
      return slots[globalIndex + 1]?.row || pageSlots[index].row + 1;
    };
    if (placing && (numberMode === 'perPage' || seqDept !== currentDept)) {
      seq = firstNo - 1;
      seqDept = currentDept;
    }
    for (let i = 0; i < pageSlots.length; ) {
      const emp = queue.shift() || null;
      const slot = pageSlots[i];
      if (!emp) {
        // Blank rows on a used page carry on the count; unused pages keep the template's numbers.
        let no = slot.no;
        if (placing) no = numberBlanks ? (seq += 1) : '';
        entries.push({ slot, endRow: endRowOf(i), span: 1, emp: null, skipped: [], no });
        i += 1;
        continue;
      }
      let lines = String(emp.dates || '').split(/\n/).filter((line, n) => line || n === 0);
      // Each official-time group ("Mon 9:00-8:00; Tue-Thu 8:00-7:00") goes on its own line under the first.
      let timeLines = String(emp.officialTime || '').split(/\s*[;\n]\s*/).filter(Boolean);
      const needed = Math.max(lines.length, timeLines.length);
      let span = 1;
      while (i + span - 1 < pageSlots.length - 1 && endRowOf(i + span - 1) - slot.row < needed) span += 1;
      const endRow = endRowOf(i + span - 1);
      const available = endRow - slot.row;
      if (lines.length > available) {
        lines = [...lines.slice(0, available - 1), lines.slice(available - 1).join('; ')];
      }
      if (timeLines.length > available) {
        timeLines = [...timeLines.slice(0, available - 1), timeLines.slice(available - 1).join('; ')];
      }
      seq += 1;
      entries.push({
        slot,
        endRow,
        span,
        seq,
        skipped: pageSlots.slice(i + 1, i + span),
        emp: { ...emp, dates: lines.join('\n'), officialTime: timeLines.join('\n') },
      });
      i += span;
    }
    // Empty rows: keep every template row (blankRows unset), or only the first N after the names.
    const limit = numbering?.blankRows;
    if (placing && limit != null && limit !== '' && Number.isFinite(Number(limit))) {
      let shown = 0;
      entries.forEach((entry) => {
        if (entry.emp) return;
        if (shown < Number(limit)) shown += 1;
        else entry.hidden = true;
      });
    }
  });
  // "nothing follows" belongs only on the last page of each department's letter.
  planned.forEach((item, i) => {
    item.lastOfSubject = Boolean(item.subject) && planned[i + 1]?.subject !== item.subject;
  });
  const overflow = [...queue, ...deptOrder.slice(deptIdx + 1).flatMap((dept) => byDept.get(dept) || [])];
  return { pages: planned, overflow };
};

/** Rows one letter page takes (page 2's addressee row minus page 1's). */
const pageRowsOf = (pages) => {
  if (pages.length > 1 && pages[0]?.subjectCell && pages[1]?.subjectCell) {
    return pages[1].subjectCell.row - pages[0].subjectCell.row;
  }
  const last = pages[0]?.slots?.[pages[0].slots.length - 1]?.row || 40;
  return last + 14;
};

/**
 * The template's page 1 repeated `count` times (rows shifted by one page each time). The template's
 * own later pages hold only 4, 2, 3, 3 and 1 names, so every page is built from page 1 (9 names).
 */
export const expandAbstractStructure = (structure, count, slotsPerPage = null) => {
  const first = structure?.pages?.[0];
  if (!first) return { slots: [], pages: [] };
  // Screen / PDF only: a different number of name slots per page than the template, same row spacing.
  let baseSlots = first.slots;
  const wanted = Math.floor(Number(slotsPerPage) || 0);
  if (wanted > 0 && baseSlots.length && wanted !== baseSlots.length) {
    const step = baseSlots.length > 1 ? baseSlots[1].row - baseSlots[0].row : 2;
    baseSlots = Array.from({ length: wanted }, (_, j) => ({ ...baseSlots[0], row: baseSlots[0].row + j * step, no: j + 1 }));
  }
  const lastRow = baseSlots.length ? baseSlots[baseSlots.length - 1].row : 0;
  const height = Math.max(structure.pageRows || pageRowsOf(structure.pages), lastRow + 14);
  const pages = [];
  for (let k = 0; k < Math.max(1, count); k += 1) {
    const subjectCell = first.subjectCell ? { ...first.subjectCell, row: first.subjectCell.row + k * height } : null;
    const pageSlots = baseSlots.map((slot) => ({ ...slot, row: slot.row + k * height, subjectCell }));
    pages.push({ subject: first.subject, subjectCell, slots: pageSlots });
  }
  return { slots: pages.flatMap((page) => page.slots), pages };
};

/**
 * Plans every employee onto as many page-1 copies as they need (nobody is left out), dropping the
 * unused pages at the end. Used by the screen, the PDF and the Excel alike.
 */
export const planAbstractLayout = (structure, employees = [], numbering = {}, slotsPerPage = null) => {
  const depts = new Set(employees.map((emp) => String(emp.department || emp.subject || '').trim().toUpperCase()));
  const plan = planAbstractPages(expandAbstractStructure(structure, employees.length + depts.size + 1, slotsPerPage), employees, numbering);
  let last = plan.pages.length - 1;
  while (last > 0 && !plan.pages[last].subject) last -= 1;
  return { ...plan, pages: plan.pages.slice(0, last + 1) };
};

/**
 * Sheet XML holding `count` copies of the template's page 1: cell rows and merges repeated, the
 * template's per-page Word letterhead objects dropped (a letterhead picture is added per page
 * instead), a page break after each page, and the given column widths (Excel units, A–G).
 */
const buildRepeatedSheet = (masterXml, height, count, colWidths = null) => {
  const dataMatch = masterXml.match(/<sheetData>([\s\S]*?)<\/sheetData>/);
  const rowsXml = dataMatch ? dataMatch[1] : '';
  const rows = [...rowsXml.matchAll(/<row r="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g)]
    .filter((m) => Number(m[1]) <= height)
    .map((m) => m[0]);
  const shift = (xml, d) =>
    xml
      .replace(/<row r="(\d+)"/g, (_, r) => `<row r="${Number(r) + d}"`)
      .replace(/ r="([A-Z]+)(\d+)"/g, (_, c, r) => ` r="${c}${Number(r) + d}"`);
  let data = '';
  for (let k = 0; k < count; k += 1) data += rows.map((row) => shift(row, k * height)).join('');

  const merges = [...masterXml.matchAll(/<mergeCell ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"\/>/g)]
    .filter((m) => Number(m[4]) <= height)
    .map((m) => [m[1], Number(m[2]), m[3], Number(m[4])]);
  const mergeTags = [];
  for (let k = 0; k < count; k += 1) {
    merges.forEach(([c1, r1, c2, r2]) => mergeTags.push(`<mergeCell ref="${c1}${r1 + k * height}:${c2}${r2 + k * height}"/>`));
  }
  const breaks = [];
  for (let k = 1; k < count; k += 1) breaks.push(`<brk id="${k * height}" max="16383" man="1"/>`);

  let xml = masterXml.replace(/<sheetData>[\s\S]*?<\/sheetData>/, `<sheetData>${data}</sheetData>`);
  xml = xml.replace(/<mergeCells[^>]*>[\s\S]*?<\/mergeCells>/, mergeTags.length ? `<mergeCells count="${mergeTags.length}">${mergeTags.join('')}</mergeCells>` : '');
  xml = xml.replace(/<dimension ref="[^"]*"\/>/, `<dimension ref="A1:L${count * height}"/>`);
  xml = xml.replace(/<sheetView([^>]*?)\s+topLeftCell="[^"]*"/, '<sheetView$1');
  xml = xml.replace(/<legacyDrawing[^>]*\/>/g, '').replace(/<oleObjects>[\s\S]*?<\/oleObjects>/g, '');
  xml = xml.replace(/<controls>[\s\S]*?<\/controls>/g, '').replace(/<rowBreaks[\s\S]*?<\/rowBreaks>/g, '');
  xml = xml.replace(/<drawing r:id="[^"]*"\/>/, '<drawing r:id="rId1"/>');
  if (breaks.length) {
    const tag = `<rowBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.join('')}</rowBreaks>`;
    xml = /<headerFooter[^>]*\/>/.test(xml)
      ? xml.replace(/(<headerFooter[^>]*\/>)/, `$1${tag}`)
      : xml.replace(/(<headerFooter[\s\S]*?<\/headerFooter>)/, `$1${tag}`);
  }
  if (Array.isArray(colWidths)) {
    colWidths.slice(0, 7).forEach((width, i) => {
      const w = Number(width);
      if (!(w > 0)) return;
      const n = i + 1;
      xml = xml.replace(new RegExp(`<col min="${n}" max="${n}" width="[\\d.]+"`), `<col min="${n}" max="${n}" width="${w.toFixed(4)}"`);
    });
  }
  return xml;
};

/** Header text goes in rows 3–8 of each page (row 2 is merged in the template, row 9 is the date). */
const HEADER_FIRST_ROW = 3;
const HEADER_ROWS = 6;
const PX_PER_PT = 96 / 72;

const fitHeaderLines = (lines) => {
  const list = (lines || []).filter((line) => line && String(line.text || '').trim());
  if (list.length <= HEADER_ROWS) return list;
  return [...list.slice(0, HEADER_ROWS - 1), { ...list[HEADER_ROWS - 1], text: list.slice(HEADER_ROWS - 1).map((l) => l.text).join(' ') }];
};

const headerRowPt = (line) => Math.max(12, Math.round((Number(line.sizePt) || 11) * 1.3 * 4) / 4);

/** Adds one font + centred cell style per header line to styles.xml; returns the style indexes. */
const addHeaderLineStyles = (files, lines) => {
  let xml = decoder.decode(files.get('xl/styles.xml'));
  // Count the real entries: the template's count attributes are not always right (cellXfs says 421, has 431).
  const section = (name) => {
    const open = xml.indexOf(`<${name}`);
    if (open < 0) return '';
    const start = xml.indexOf('>', open) + 1;
    return xml.slice(start, xml.indexOf(`</${name}>`, start));
  };
  const fontsCount = (section('fonts').match(/<font[\s>/]/g) || []).length;
  const xfsCount = (section('cellXfs').match(/<xf[\s>/]/g) || []).length;
  if (!fontsCount || !xfsCount) return lines.map(() => null);
  const fonts = [];
  const xfs = [];
  lines.forEach((line, i) => {
    const hex = String(line.color || '').replace('#', '');
    const color = /^[0-9a-f]{6}$/i.test(hex) ? `FF${hex.toUpperCase()}` : 'FF000000';
    const size = Math.max(6, Math.round((Number(line.sizePt) || 11) * 2) / 2);
    fonts.push(`<font>${line.bold ? '<b/>' : ''}${line.italic ? '<i/>' : ''}<sz val="${size}"/><color rgb="${color}"/><name val="${xmlEscape(line.font || 'Times New Roman')}"/></font>`);
    xfs.push(`<xf numFmtId="0" fontId="${fontsCount + i}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`);
  });
  xml = xml
    .replace(/<fonts count="\d+"/, `<fonts count="${fontsCount + fonts.length}"`)
    .replace('</fonts>', `${fonts.join('')}</fonts>`)
    .replace(/<cellXfs count="\d+"/, `<cellXfs count="${xfsCount + xfs.length}"`)
    .replace('</cellXfs>', `${xfs.join('')}</cellXfs>`);
  files.set('xl/styles.xml', encoder.encode(xml));
  return lines.map((_, i) => xfsCount + i);
};

/** Puts (or replaces) a whole <row> in sheetData, keeping rows in order. */
const upsertRow = (sheetXml, rowNum, rowXml) => {
  const existing = new RegExp(`<row r="${rowNum}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`);
  if (existing.test(sheetXml)) return sheetXml.replace(existing, rowXml);
  let insertAt = -1;
  for (const m of sheetXml.matchAll(/<row r="(\d+)"/g)) {
    if (Number(m[1]) > rowNum) { insertAt = m.index; break; }
  }
  if (insertAt < 0) return sheetXml.replace('</sheetData>', `${rowXml}</sheetData>`);
  return `${sheetXml.slice(0, insertAt)}${rowXml}${sheetXml.slice(insertAt)}`;
};

/** Header lines as merged A:G text cells on every page. */
const applyHeaderLines = (sheetXml, sst, lines, styles, height, count) => {
  let xml = sheetXml;
  const merges = [];
  for (let k = 0; k < count; k += 1) {
    lines.forEach((line, i) => {
      const row = HEADER_FIRST_ROW + i + k * height;
      const next = appendSharedString(sst.xml, line.text);
      sst.xml = next.xml;
      const style = styles[i] != null ? ` s="${styles[i]}"` : '';
      xml = upsertRow(
        xml,
        row,
        `<row r="${row}" spans="1:7" ht="${headerRowPt(line)}" customHeight="1"><c r="A${row}"${style} t="s"><v>${next.index}</v></c></row>`,
      );
      merges.push(`<mergeCell ref="A${row}:G${row}"/>`);
    });
  }
  if (!merges.length) return xml;
  if (/<mergeCells count="\d+">/.test(xml)) {
    const current = Number(xml.match(/<mergeCells count="(\d+)">/)[1]);
    return xml
      .replace(/<mergeCells count="\d+">/, `<mergeCells count="${current + merges.length}">`)
      .replace('</mergeCells>', `${merges.join('')}</mergeCells>`);
  }
  return xml.replace('</sheetData>', `</sheetData><mergeCells count="${merges.length}">${merges.join('')}</mergeCells>`);
};

/**
 * Drawing with each header logo as its own picture on every page. Logo positions come from the
 * screen (left edge relative to the header's centre, top relative to the first text line).
 */
const headerDrawingXml = (height, count, logos, lines, colWidthsAG, linesTopPx) => {
  const EMU = 9525;
  const colsPx = (colWidthsAG || []).map((w) => Math.round(Number(w) * 7 + 5));
  const centre = colsPx.reduce((a, b) => a + b, 0) / 2;
  // Row heights (px) from row 2 down: row 2 default, then the header line rows, then defaults.
  const rowPx = (i) => {
    if (i === 0) return 20;
    const line = lines[i - 1];
    return line ? Math.round(headerRowPt(line) * PX_PER_PT) : 20;
  };
  const place = (x, y) => {
    let left = Math.max(0, x);
    let col = 0;
    while (col < colsPx.length - 1 && left >= colsPx[col]) { left -= colsPx[col]; col += 1; }
    let top = Math.max(0, y);
    let r = 0;
    while (r < 30 && top >= rowPx(r)) { top -= rowPx(r); r += 1; }
    return { col, colOff: Math.round(left * EMU), row: r, rowOff: Math.round(top * EMU) };
  };
  const anchors = [];
  let id = 2;
  for (let k = 0; k < count; k += 1) {
    logos.forEach((logo, i) => {
      // On screen the first text line starts `linesTopPx` below the header top; in Excel it is row 3 (20px below row 2).
      const at = place(centre + (Number(logo.dxPx) || 0), 20 - (Number(linesTopPx) || 0) + (Number(logo.dyPx) || 0));
      const cx = Math.round((Number(logo.wPx) || 80) * EMU);
      const cy = Math.round((Number(logo.hPx) || 80) * EMU);
      anchors.push(
        `<xdr:oneCellAnchor><xdr:from><xdr:col>${at.col}</xdr:col><xdr:colOff>${at.colOff}</xdr:colOff><xdr:row>${1 + at.row + k * height}</xdr:row><xdr:rowOff>${at.rowOff}</xdr:rowOff></xdr:from>` +
        `<xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Header logo ${i + 1} (page ${k + 1})"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>` +
        `<xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
        `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`,
      );
      id += 1;
    });
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors.join('')}</xdr:wsDr>`;
};

/** "page 1" on every page → page 1, 2, 3 … in order. */
const numberPageLabels = (sheetXml, sst) => {
  const cells = listSheetCells(sheetXml, parseSharedStrings(sst.xml))
    .filter((cell) => /^page\s+\d+$/i.test(String(cell.text || '').trim()))
    .sort((a, b) => a.row - b.row);
  let xml = sheetXml;
  cells.forEach((cell, i) => {
    xml = setCellValue(xml, cell.row, colIndex(cell.col), 'text', `page ${i + 1}`, sst);
  });
  return xml;
};

/**
 * The preparer's mark beside each "page N" (column G, e.g. "gel444"): the typed one, or blank.
 * The template's own mark belongs to whoever made the template, so it is never kept.
 */
const rewriteFooterCode = (sheetXml, sst, code) => {
  const value = String(code || '').trim();
  const cells = listSheetCells(sheetXml, parseSharedStrings(sst.xml))
    .filter((cell) => /^page\s+\d+$/i.test(String(cell.text || '').trim()));
  let xml = sheetXml;
  cells.forEach((cell) => {
    xml = value ? setCellValue(xml, cell.row, 7, 'text', value, sst) : setCellValue(xml, cell.row, 7, 'empty', '', sst);
  });
  return xml;
};

const fillAdminSheet = (sheetXml, sst, employees = [], period = null, preparedBy = null, notes = '', texts = [], numbering = {}) => {
  const { slots, pages } = collectPages(sheetXml, sst);
  let xml = rewritePeriodLabels(sheetXml, sst, period);
  xml = rewritePreparedBy(xml, sst, preparedBy);
  xml = rewriteFooterCode(xml, sst, preparedBy?.code);
  xml = rewriteNotes(xml, sst, notes);
  xml = rewriteTexts(xml, sst, texts);

  slots.forEach((slot) => {
    xml = writeSlot(xml, sst, slot, slotEndRow(pages, slot), null);
  });
  pages.forEach((page) => {
    if (page.subjectCell) {
      xml = setCellValue(xml, page.subjectCell.row, page.subjectCell.col, 'empty', '', sst);
    }
  });

  if (!employees.length || !pages.length) return xml;

  const plan = planAbstractPages({ slots, pages }, employees, numbering);
  plan.pages.forEach(({ page, subject, entries }) => {
    if (page.subjectCell && subject) {
      xml = setCellValue(xml, page.subjectCell.row, page.subjectCell.col, 'text', subject, sst);
    }
    entries.forEach((entry) => {
      if (!entry.emp) {
        xml = writeSlot(xml, sst, entry.slot, entry.endRow, null);
        if (entry.hidden) {
          xml = hideRows(xml, entry.slot.row, entry.endRow);
          return;
        }
        if (subject) {
          xml = entry.no === ''
            ? setCellValue(xml, entry.slot.row, 1, 'empty', '', sst)
            : setCellValue(xml, entry.slot.row, 1, 'number', entry.no, sst);
        }
        return;
      }
      xml = setCellValue(xml, entry.slot.row, 1, 'number', entry.seq, sst);
      entry.skipped.forEach((skipped) => {
        xml = setCellValue(xml, skipped.row, 1, 'empty', '', sst);
      });
      xml = writeSlot(xml, sst, entry.slot, entry.endRow, entry.emp);
    });
  });
  // Clear "nothing follows" on pages that continue on the next page.
  const nothingFollows = listSheetCells(xml, parseSharedStrings(sst.xml))
    .filter((cell) => /^nothing\s+follows$/i.test(String(cell.text || '').trim()));
  plan.pages.forEach(({ page, subject, lastOfSubject }) => {
    if (!subject || lastOfSubject || !page.slots.length) return;
    const lastSlotRow = page.slots[page.slots.length - 1].row;
    nothingFollows
      .filter((cell) => cell.row > lastSlotRow && cell.row <= lastSlotRow + 6)
      .forEach((cell) => { xml = setCellValue(xml, cell.row, colIndex(cell.col), 'empty', '', sst); });
  });
  return xml;
};

const templateUrl = () => {
  const base =
    typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL
      ? import.meta.env.BASE_URL
      : '/';
  return `${base}templates/non-teaching-abstract.xlsx`;
};

const loadTemplateBytes = async () => {
  if (typeof fetch === 'function') {
    const res = await fetch(templateUrl());
    if (res.ok) return new Uint8Array(await res.arrayBuffer());
  }
  throw new Error('Abstract template is missing');
};

const adminSheetName = (year, month) =>
  `ADMIN ${MONTH_FULL[Math.min(Math.max(Number(month) || 1, 1), 12) - 1]} ${Number(year) || ''}`.slice(0, 31);

const worksheetPath = (index) => `xl/worksheets/sheet${index}.xml`;
const worksheetRelsPath = (index) => `xl/worksheets/_rels/sheet${index}.xml.rels`;

const findMasterSheet = (files) => {
  const workbookXml = decoder.decode(files.get('xl/workbook.xml'));
  const relsXml = decoder.decode(files.get('xl/_rels/workbook.xml.rels'));
  const sheets = parseWorkbookSheets(workbookXml, relsXml);
  const master = sheets.find((sheet) => adminKey(sheet.name) && files.get(sheet.path)) || sheets[0];
  if (!master?.path || !files.get(master.path)) throw new Error('Abstract template has no ADMIN sheet');
  return { workbookXml, relsXml, master, masterXml: decoder.decode(files.get(master.path)) };
};

const rebuildAdminWorkbook = (files, sst, months, preparedBy = null, notes = '', texts = [], numbering = {}, colWidths = null, header = null) => {
  const { workbookXml, relsXml, masterXml } = findMasterSheet(files);

  for (const name of [...files.keys()]) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name)) files.delete(name);
    if (/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(name)) files.delete(name);
  }

  // Each month: as many copies of page 1 as its employees need, then filled in.
  const masterPages = collectPages(masterXml, sst).pages;
  const height = pageRowsOf(masterPages);
  const structure = { pages: masterPages, pageRows: height };
  const filled = months.map((month) => {
    const employees = month.employees || [];
    const count = Math.max(1, planAbstractLayout(structure, employees, numbering).pages.length);
    let xml = buildRepeatedSheet(masterXml, height, count, colWidths);
    // A date typed in the layout ("November 05, 2026") replaces today's date.
    const period = { ...periodMeta(month.year, month.month), ...(month.letterDate ? { letterDate: month.letterDate } : {}) };
    xml = fillAdminSheet(xml, sst, employees, period, preparedBy, notes, texts, numbering);
    xml = numberPageLabels(xml, sst);
    return { name: adminSheetName(month.year, month.month), xml, count };
  });

  // Header: text lines become real cells (own font, size, bold / italic, colour), and each logo
  // its own picture, on every page. `header` comes from the on-screen layout; null = no header.
  const widthsAG = Array.isArray(colWidths) && colWidths.length >= 7
    ? colWidths.slice(0, 7)
    : [1, 2, 3, 4, 5, 6, 7].map((n) => Number((masterXml.match(new RegExp(`<col min="${n}" max="${n}" width="([\\d.]+)"`)) || [])[1]) || 9);
  const lines = header ? fitHeaderLines(header.lines || []) : [];
  const lineStyles = lines.length ? addHeaderLineStyles(files, lines) : [];
  const logos = header ? (header.logos || []).filter((logo) => logo && logo.bytes) : [];
  logos.forEach((logo, i) => files.set(`xl/media/abstractHeaderLogo${i + 1}.png`, logo.bytes));

  const drawingOverrides = [];
  filled.forEach((sheet, index) => {
    const n = index + 1;
    let xml = lines.length ? applyHeaderLines(sheet.xml, sst, lines, lineStyles, height, sheet.count) : sheet.xml;
    if (logos.length) {
      const drawingName = `xl/drawings/abstractHeader${n}.xml`;
      files.set(drawingName, encoder.encode(headerDrawingXml(height, sheet.count, logos, lines, widthsAG, header?.linesTopPx || 0)));
      files.set(
        `xl/drawings/_rels/abstractHeader${n}.xml.rels`,
        encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          logos.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/abstractHeaderLogo${i + 1}.png"/>`).join('') +
          `</Relationships>`,
        ),
      );
      files.set(
        worksheetRelsPath(n),
        encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/abstractHeader${n}.xml"/></Relationships>`,
        ),
      );
      drawingOverrides.push(`<Override PartName="/${drawingName}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    } else {
      xml = xml.replace(/<drawing r:id="[^"]*"\/>/, '');
    }
    files.set(worksheetPath(n), encoder.encode(xml));
  });
  if (drawingOverrides.length) {
    let types = decoder.decode(files.get('[Content_Types].xml'));
    types = types.replace('</Types>', `${drawingOverrides.join('')}</Types>`);
    files.set('[Content_Types].xml', encoder.encode(types));
  }

  const sheetTags = filled
    .map((sheet, index) => `<sheet name="${xmlEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
    .join('');
  let nextWorkbook = workbookXml.replace(/<sheets>[\s\S]*?<\/sheets>/, `<sheets>${sheetTags}</sheets>`);
  nextWorkbook = nextWorkbook.replace(/activeTab="\d+"/, 'activeTab="0"');
  files.set('xl/workbook.xml', encoder.encode(nextWorkbook));

  const otherRels = [];
  for (const match of relsXml.matchAll(/<Relationship Id="([^"]+)" Type="([^"]+)" Target="([^"]+)"/g)) {
    if (match[2].includes('/worksheet')) continue;
    otherRels.push({ type: match[2], target: match[3] });
  }
  const relParts = [
    ...filled.map((_, index) =>
      `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    ),
    ...otherRels.map((rel, index) =>
      `<Relationship Id="rId${filled.length + 1 + index}" Type="${rel.type}" Target="${rel.target}"/>`,
    ),
  ];
  files.set(
    'xl/_rels/workbook.xml.rels',
    encoder.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relParts.join('')}</Relationships>`,
    ),
  );

  let contentTypes = decoder.decode(files.get('[Content_Types].xml'));
  contentTypes = contentTypes.replace(/<Override PartName="\/xl\/worksheets\/sheet\d+\.xml"[^>]*\/>/g, '');
  const sheetOverrides = filled
    .map((_, index) =>
      `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');
  contentTypes = contentTypes.replace('</Types>', `${sheetOverrides}</Types>`);
  files.set('[Content_Types].xml', encoder.encode(contentTypes));

  const appPath = 'docProps/app.xml';
  if (files.has(appPath)) {
    let app = decoder.decode(files.get(appPath));
    app = app.replace(/<vt:i4>\d+<\/vt:i4>/, `<vt:i4>${filled.length}</vt:i4>`);
    const titles = filled.map((sheet) => `<vt:lpstr>${xmlEscape(sheet.name)}</vt:lpstr>`).join('');
    app = app.replace(
      /<TitlesOfParts>[\s\S]*?<\/TitlesOfParts>/,
      `<TitlesOfParts><vt:vector size="${filled.length}" baseType="lpstr">${titles}</vt:vector></TitlesOfParts>`,
    );
    files.set(appPath, encoder.encode(app));
  }
};

/**
 * The template's letter page, read once: employee slots per page plus the fixed wording
 * (addressee, request paragraph, signatory, page label) that the on-screen abstract shows.
 */
let structurePromise = null;
export const loadAbstractTemplateStructure = () => {
  if (!structurePromise) {
    structurePromise = (async () => {
      const files = await unzip(await loadTemplateBytes());
      const sst = { xml: decoder.decode(files.get('xl/sharedStrings.xml')) };
      const { masterXml } = findMasterSheet(files);
      const { slots, pages } = collectPages(masterXml, sst);
      const cells = listSheetCells(masterXml, parseSharedStrings(sst.xml));
      const text = (cell) => String(cell?.text || '').replace(/\s+/g, ' ').trim();
      const at = (row, col) => cells.find((cell) => cell.row === row && cell.col === col);
      const top = pages[0]?.subjectCell?.row || 0;
      const nextTop = pages[1]?.subjectCell?.row || Infinity;
      const firstPage = cells.filter((cell) => cell.row >= top && cell.row < nextTop);
      const preparedRow = firstPage.find((cell) => /^prepared by:?$/i.test(text(cell)))?.row || 0;
      const pageCell = firstPage.find((cell) => cell.row > preparedRow && /^page\s+\d+/i.test(text(cell)));
      const pageRow = pageCell?.row || preparedRow + 8;
      return {
        slots,
        pages,
        pageRows: pageRowsOf(pages),
        addressee: [0, 1, 2].map((d) => text(at(top + d, 'A'))).filter(Boolean),
        intro: text(firstPage.find((cell) => /Respectfully submitted/i.test(cell.text || ''))),
        closing: text(firstPage.find((cell) => /be deducted from/i.test(cell.text || ''))),
        signer: firstPage
          .filter((cell) => cell.col === 'D' && cell.row > preparedRow && cell.row < pageRow && text(cell))
          .sort((a, b) => a.row - b.row)
          .map(text),
        pageLabel: text(pageCell) || 'page 1',
        code: text(pageCell ? at(pageCell.row, 'G') : null),
      };
    })().catch((err) => {
      structurePromise = null;
      throw err;
    });
  }
  return structurePromise;
};

export { periodMeta as abstractPeriodMeta };

export const downloadAbstractFormExcel = async ({ filename, months = [], templateBytes, preparedBy, notes = '', texts = [], numbering = {}, colWidths = null, header = null } = {}) => {
  const files = await unzip(templateBytes || await loadTemplateBytes());
  const sst = { xml: decoder.decode(files.get('xl/sharedStrings.xml')) };
  const monthSheets = (months || []).filter((month) => month && month.year && month.month);
  if (!monthSheets.length) throw new Error('No months to export');
  rebuildAdminWorkbook(files, sst, monthSheets, preparedBy, notes, texts, numbering, colWidths, header);
  files.set('xl/sharedStrings.xml', encoder.encode(sst.xml));

  const bytes = zipStore([...files.entries()].map(([name, data]) => ({ name, data })));
  const outName = String(filename || 'Non Teaching ABSTRACT.xlsx').toLowerCase().endsWith('.xlsx')
    ? filename
    : `${filename || 'Non Teaching ABSTRACT'}.xlsx`;
  if (typeof window === 'undefined') return { filename: outName, bytes };
  downloadBlob(bytes, outName, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  return { filename: outName, bytes };
};
