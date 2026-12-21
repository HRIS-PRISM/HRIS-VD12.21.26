/**
 * Builds an on-screen preview of a filled Appendix 33 workbook.
 *
 * The export writes inputs and leaves every total as a formula with no cached result
 * (Excel recalculates on open), so a plain spreadsheet reader would show the computed
 * cells empty. This module reads the same .xlsm the user is about to download,
 * evaluates its formulas (including the template's PesosInWords2Caps macro), and
 * returns each visible sheet as a grid the browser can draw like Excel: column widths,
 * row heights, merges, fonts, fills, borders, number formats, gridlines and pictures.
 *
 * Read-only: the workbook buffer is never modified.
 */

const XLSX = require('xlsx');
const { XlsmPackage } = require('./xlsmPatcher');

const SSF = XLSX.SSF;
const BUILTIN_FORMATS = SSF.get_table();

/** Rows / columns drawn at most per sheet (a safety cap, far above the templates). */
const MAX_ROWS = 1200;
const MAX_COLS = 80;

// ─── small XML helpers ────────────────────────────────────────────────────────

function attr(tag, name) {
  const m = new RegExp(`\\s${name.replace(/[.:]/g, '\\$&')}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
}

function unescapeXml(s) {
  return String(s)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

/** Text of an <si> / <is> element: plain <t> or the runs of rich text joined. */
function richText(xml) {
  let out = '';
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)) {
    if (m[1] !== undefined) out += unescapeXml(m[1]);
  }
  // Phonetic runs (<rPh>) are not displayed.
  return out;
}

function colToIndex(letters) {
  let n = 0;
  const up = letters.toUpperCase();
  for (let i = 0; i < up.length; i++) n = n * 26 + (up.charCodeAt(i) - 64);
  return n;
}

function indexToCol(index) {
  let n = index;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function parseCellRef(ref) {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref);
  return m ? { c: colToIndex(m[1]), r: Number(m[2]) } : null;
}

function parseAreaRef(ref) {
  const [a, b] = String(ref).replace(/\$/g, '').split(':');
  const p = parseCellRef(a);
  const q = parseCellRef(b || a);
  if (!p || !q) return null;
  return {
    r1: Math.min(p.r, q.r), c1: Math.min(p.c, q.c),
    r2: Math.max(p.r, q.r), c2: Math.max(p.c, q.c),
  };
}

// ─── colours ──────────────────────────────────────────────────────────────────

/** Excel's legacy indexed palette (indexed="n"). */
const INDEXED = [
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080',
  '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF',
  '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696',
  '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333',
];

function readTheme(pkg) {
  // theme="n" maps lt1, dk1, lt2, dk2, accent1..6, hlink, folHlink (lt/dk swapped
  // against the order they are written in the theme part).
  const fallback = ['FFFFFF', '000000', 'EEECE1', '1F497D', '4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646', '0000FF', '800080'];
  let xml;
  try {
    xml = pkg.text('xl/theme/theme1.xml');
  } catch {
    return fallback;
  }
  const scheme = /<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/.exec(xml);
  if (!scheme) return fallback;
  const pick = (name) => {
    const m = new RegExp(`<a:${name}>([\\s\\S]*?)</a:${name}>`).exec(scheme[0]);
    if (!m) return null;
    const srgb = /<a:srgbClr\s+val="([0-9A-Fa-f]{6})"/.exec(m[1]);
    if (srgb) return srgb[1].toUpperCase();
    const sys = /<a:sysClr\b[^>]*lastClr="([0-9A-Fa-f]{6})"/.exec(m[1]);
    return sys ? sys[1].toUpperCase() : null;
  };
  const order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  return order.map((name, i) => pick(name) || fallback[i]);
}

function applyTint(hex, tint) {
  if (!tint) return hex;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  const hue = (p, q, t) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  let rr;
  let gg;
  let bb;
  if (s === 0) {
    rr = l; gg = l; bb = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    rr = hue(p, q, h + 1 / 3);
    gg = hue(p, q, h);
    bb = hue(p, q, h - 1 / 3);
  }
  const to = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return (to(rr) + to(gg) + to(bb)).toUpperCase();
}

/** CSS colour (#RRGGBB) of a <color …/> / <fgColor …/> tag, or null for automatic. */
function resolveColor(tag, theme) {
  if (!tag) return null;
  if (attr(tag, 'auto') === '1') return null;
  const tint = Number(attr(tag, 'tint') || 0);
  const rgb = attr(tag, 'rgb');
  if (rgb) return `#${applyTint(rgb.slice(-6).toUpperCase(), tint)}`;
  const th = attr(tag, 'theme');
  if (th !== null && theme[Number(th)]) return `#${applyTint(theme[Number(th)], tint)}`;
  const idx = attr(tag, 'indexed');
  if (idx !== null) {
    const n = Number(idx);
    if (n === 64 || n === 65) return null; // system foreground / background
    if (INDEXED[n]) return `#${applyTint(INDEXED[n], tint)}`;
  }
  return null;
}

// ─── styles.xml ───────────────────────────────────────────────────────────────

function readStyles(pkg, theme) {
  const xml = pkg.text('xl/styles.xml');
  const section = (name) => {
    const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
    return m ? m[1] : '';
  };

  const numFmts = {};
  for (const m of section('numFmts').matchAll(/<numFmt\b[^>]*\/?>/g)) {
    numFmts[Number(attr(m[0], 'numFmtId'))] = unescapeXml(attr(m[0], 'formatCode') || 'General');
  }

  const fonts = [];
  for (const m of section('fonts').matchAll(/<font\b[^>]*?(?:\/>|>([\s\S]*?)<\/font>)/g)) {
    const body = m[1] || '';
    const has = (tag) => {
      const t = new RegExp(`<${tag}(\\s[^>]*)?\\/?>`).exec(body);
      if (!t) return false;
      const v = attr(t[0], 'val');
      return v === null || (v !== '0' && v !== 'false' && v !== 'none');
    };
    const u = /<u(\s[^>]*)?\/?>/.exec(body);
    const color = /<color\b[^>]*\/?>/.exec(body);
    fonts.push({
      name: attr((/<name\b[^>]*\/?>/.exec(body) || [''])[0], 'val') || 'Calibri',
      size: Number(attr((/<sz\b[^>]*\/?>/.exec(body) || [''])[0], 'val') || 11),
      b: has('b'),
      i: has('i'),
      strike: has('strike'),
      u: u ? (attr(u[0], 'val') || 'single') : null,
      color: color ? resolveColor(color[0], theme) : null,
    });
  }

  const fills = [];
  for (const m of section('fills').matchAll(/<fill\b[^>]*?(?:\/>|>([\s\S]*?)<\/fill>)/g)) {
    const body = m[1] || '';
    const pattern = /<patternFill\b[^>]*?(?:\/>|>([\s\S]*?)<\/patternFill>)/.exec(body);
    if (pattern) {
      const type = attr(pattern[0], 'patternType');
      if (!type || type === 'none') { fills.push(null); continue; }
      const fg = /<fgColor\b[^>]*\/?>/.exec(pattern[1] || '');
      const bg = /<bgColor\b[^>]*\/?>/.exec(pattern[1] || '');
      if (type === 'solid') {
        fills.push(resolveColor(fg && fg[0], theme) || '#000000');
      } else if (type === 'gray125' || type === 'gray0625') {
        fills.push(null);
      } else {
        fills.push(resolveColor(fg && fg[0], theme) || resolveColor(bg && bg[0], theme));
      }
      continue;
    }
    const grad = /<stop\b[^>]*>\s*<color\b[^>]*\/?>/.exec(body);
    fills.push(grad ? resolveColor(/<color\b[^>]*\/?>/.exec(grad[0])[0], theme) : null);
  }

  const borders = [];
  for (const m of section('borders').matchAll(/<border\b[^>]*?(?:\/>|>([\s\S]*?)<\/border>)/g)) {
    const body = m[1] || '';
    const side = (name) => {
      const s = new RegExp(`<${name}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)</${name}>)`).exec(body);
      if (!s) return null;
      const style = attr(` ${s[1]}`, 'style');
      if (!style || style === 'none') return null;
      const color = /<color\b[^>]*\/?>/.exec(s[2] || '');
      return { style, color: (color && resolveColor(color[0], theme)) || '#000000' };
    };
    const b = {};
    const l = side('left') || side('start');
    const r = side('right') || side('end');
    const t = side('top');
    const btm = side('bottom');
    if (l) b.l = l;
    if (r) b.r = r;
    if (t) b.t = t;
    if (btm) b.b = btm;
    borders.push(Object.keys(b).length ? b : null);
  }

  const xfs = [];
  for (const m of section('cellXfs').matchAll(/<xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g)) {
    const tag = ` ${m[1]}`;
    const align = /<alignment\b[^>]*\/?>/.exec(m[2] || '');
    const a = align ? align[0] : '';
    const numFmtId = Number(attr(tag, 'numFmtId') || 0);
    xfs.push({
      fmt: numFmts[numFmtId] || BUILTIN_FORMATS[numFmtId] || 'General',
      font: Number(attr(tag, 'fontId') || 0),
      fill: Number(attr(tag, 'fillId') || 0),
      border: Number(attr(tag, 'borderId') || 0),
      ha: attr(a, 'horizontal') || 'general',
      va: attr(a, 'vertical') || 'bottom',
      wrap: attr(a, 'wrapText') === '1' || attr(a, 'wrapText') === 'true',
      shrink: attr(a, 'shrinkToFit') === '1',
      indent: Number(attr(a, 'indent') || 0),
      rot: Number(attr(a, 'textRotation') || 0),
    });
  }
  if (!xfs.length) xfs.push({ fmt: 'General', font: 0, fill: 0, border: 0, ha: 'general', va: 'bottom', wrap: false, indent: 0, rot: 0 });

  return { xfs, fonts, fills, borders };
}

// ─── formula engine ───────────────────────────────────────────────────────────

const ERR = (code) => ({ error: code });
const isErr = (v) => v !== null && typeof v === 'object' && 'error' in v;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const TEENS = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const PLACES = ['', '', ' Thousand', ' Million', ' Billion', '', '', '', '', ''];

/** VBA Val(): leading number of a string, 0 when there is none. */
function vbaVal(s) {
  const m = /^\s*[+-]?\d*\.?\d*/.exec(String(s));
  const n = m ? Number(m[0]) : 0;
  return Number.isFinite(n) ? n : 0;
}

function hundredsInWords(value) {
  let num = value;
  let result = '';
  if (num > 99) {
    result += `${ONES[Math.floor(num / 100)]} Hundred `;
    num %= 100;
  }
  if (num > 19) {
    result += `${TENS[Math.floor(num / 10)]} `;
    num %= 10;
  } else if (num > 9) {
    result += `${TEENS[num - 10]} `;
    num = 0;
  }
  if (num > 0) result += `${ONES[num]} `;
  return result.trim();
}

/**
 * Port of the template's VBA PesosInWords2Caps (Module1), same wording and the same
 * truncation of centavos (Left(…, 2), not rounding).
 */
function pesosInWords(value) {
  const n = Number(value) || 0;
  let text = String(Number(n.toPrecision(15)));
  let cents = '00';
  const dot = text.indexOf('.');
  if (dot > -1) {
    cents = `${text.slice(dot + 1)}00`.slice(0, 2);
    text = text.slice(0, dot);
  }
  let words = '';
  let count = 1;
  while (text !== '') {
    const group = Math.trunc(vbaVal(text.slice(-3)));
    if (group !== 0) {
      words = `${hundredsInWords(group).trim()}${PLACES[count] || ''}${words === '' ? '' : ' '}${words}`;
    }
    text = text.length > 3 ? text.slice(0, -3) : '';
    count += 1;
  }
  if (words === '') words = 'Zero';
  return `${words.trim()} PESOS AND ${cents}/100 ONLY`.toUpperCase();
}

/** Excel "General" text for a number (what & and TEXT(…,"General") produce). */
function generalText(n) {
  if (!Number.isFinite(n)) return '#NUM!';
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return String(Number(n.toPrecision(15)));
}

function roundHalfAway(x, digits) {
  const p = 10 ** digits;
  const v = Number((Math.abs(x) * p).toPrecision(15));
  return (Math.sign(x) * Math.round(v)) / p;
}

function excelNow() {
  const d = new Date();
  return (d.getTime() - d.getTimezoneOffset() * 60000) / 86400000 + 25569;
}

/** Tokenises an A1-style formula. */
function tokenize(src) {
  const tokens = [];
  let i = 0;
  const s = src;
  const sheetPrefix = /^(?:'((?:[^']|'')+)'|([A-Za-z_À-￿][\w.À-￿]*))!/;
  const rangeRe = /^\$?([A-Za-z]{1,3})\$?(\d+):\$?([A-Za-z]{1,3})\$?(\d+)/;
  const colRangeRe = /^\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![\w(])/;
  const rowRangeRe = /^\$?(\d+):\$?(\d+)(?![\w(])/;
  const cellRe = /^\$?([A-Za-z]{1,3})\$?(\d+)(?![\w(!])/;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '"') {
      let j = i + 1;
      let out = '';
      while (j < s.length) {
        if (s[j] === '"') {
          if (s[j + 1] === '"') { out += '"'; j += 2; continue; }
          break;
        }
        out += s[j++];
      }
      tokens.push({ t: 'str', v: out });
      i = j + 1;
      continue;
    }
    if (ch === '#') {
      const m = /^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA)/.exec(s.slice(i));
      if (m) { tokens.push({ t: 'err', v: m[0] }); i += m[0].length; continue; }
    }
    const rest = s.slice(i);
    // Reference, optionally sheet-qualified.
    let sheet = null;
    let body = rest;
    const sp = sheetPrefix.exec(rest);
    if (sp) {
      sheet = sp[1] !== undefined ? sp[1].replace(/''/g, "'") : sp[2];
      body = rest.slice(sp[0].length);
    }
    let m = rangeRe.exec(body);
    if (m) {
      tokens.push({ t: 'range', sheet, c1: colToIndex(m[1]), r1: Number(m[2]), c2: colToIndex(m[3]), r2: Number(m[4]) });
      i += (sp ? sp[0].length : 0) + m[0].length;
      continue;
    }
    m = colRangeRe.exec(body);
    if (m) {
      tokens.push({ t: 'range', sheet, c1: colToIndex(m[1]), r1: 1, c2: colToIndex(m[2]), r2: null });
      i += (sp ? sp[0].length : 0) + m[0].length;
      continue;
    }
    m = rowRangeRe.exec(body);
    if (m && sp) {
      tokens.push({ t: 'range', sheet, c1: 1, r1: Number(m[1]), c2: null, r2: Number(m[2]) });
      i += sp[0].length + m[0].length;
      continue;
    }
    m = cellRe.exec(body);
    if (m) {
      tokens.push({ t: 'ref', sheet, c: colToIndex(m[1]), r: Number(m[2]) });
      i += (sp ? sp[0].length : 0) + m[0].length;
      continue;
    }
    if (sp) {
      // Sheet-qualified name we cannot resolve.
      tokens.push({ t: 'err', v: '#REF!' });
      i += sp[0].length + (/^[\w.$]*/.exec(body) || [''])[0].length;
      continue;
    }
    m = /^(\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/.exec(rest);
    if (m) { tokens.push({ t: 'num', v: Number(m[0]) }); i += m[0].length; continue; }
    m = /^([A-Za-z_][\w.]*)\s*\(/.exec(rest);
    if (m) {
      tokens.push({ t: 'fn', v: m[1].toUpperCase().replace(/^_XLFN\.|^_XLWS\./, '') });
      i += m[0].length;
      continue;
    }
    m = /^[A-Za-z_\\][\w.]*/.exec(rest);
    if (m) {
      const up = m[0].toUpperCase();
      if (up === 'TRUE' || up === 'FALSE') tokens.push({ t: 'bool', v: up === 'TRUE' });
      else tokens.push({ t: 'name', v: m[0] });
      i += m[0].length;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>') { tokens.push({ t: 'op', v: two }); i += 2; continue; }
    if ('+-*/^&=<>%(),:@{};'.includes(ch)) {
      if (ch !== '@') tokens.push({ t: ch === '(' || ch === ')' || ch === ',' ? ch : 'op', v: ch });
      i++;
      continue;
    }
    throw new Error(`Unexpected "${ch}" in formula`);
  }
  return tokens;
}

/** Recursive-descent parser with Excel operator precedence. */
function parseFormula(src) {
  const tokens = tokenize(src);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const isOp = (v) => peek() && peek().t === 'op' && peek().v === v;

  const primary = () => {
    const tok = next();
    if (!tok) throw new Error('Unexpected end of formula');
    switch (tok.t) {
      case 'num': return { k: 'num', v: tok.v };
      case 'str': return { k: 'str', v: tok.v };
      case 'bool': return { k: 'bool', v: tok.v };
      case 'err': return { k: 'err', v: tok.v };
      case 'ref': return { k: 'ref', sheet: tok.sheet, c: tok.c, r: tok.r };
      case 'range': return { k: 'range', sheet: tok.sheet, c1: tok.c1, r1: tok.r1, c2: tok.c2, r2: tok.r2 };
      case 'name': return { k: 'err', v: '#NAME?' };
      case '(': {
        const e = expr();
        if (!peek() || peek().t !== ')') throw new Error('Missing )');
        next();
        return e;
      }
      case 'fn': {
        const args = [];
        if (peek() && peek().t === ')') { next(); return { k: 'fn', name: tok.v, args }; }
        for (;;) {
          if (peek() && (peek().t === ',' || peek().t === ')')) args.push({ k: 'missing' });
          else args.push(expr());
          const sep = next();
          if (!sep) throw new Error('Missing ) after arguments');
          if (sep.t === ')') break;
          if (sep.t !== ',') throw new Error('Expected , in arguments');
        }
        return { k: 'fn', name: tok.v, args };
      }
      case 'op':
        if (tok.v === '-' || tok.v === '+') return { k: 'un', op: tok.v, a: unary() };
        throw new Error(`Unexpected ${tok.v}`);
      default:
        throw new Error(`Unexpected token ${tok.t}`);
    }
  };
  const postfix = () => {
    let e = primary();
    while (isOp('%')) { next(); e = { k: 'pct', a: e }; }
    return e;
  };
  const unary = () => {
    if (isOp('-') || isOp('+')) {
      const op = next().v;
      return { k: 'un', op, a: unary() };
    }
    return postfix();
  };
  const power = () => {
    let e = unary();
    while (isOp('^')) { next(); e = { k: 'bin', op: '^', a: e, b: unary() }; }
    return e;
  };
  const mul = () => {
    let e = power();
    while (isOp('*') || isOp('/')) { const op = next().v; e = { k: 'bin', op, a: e, b: power() }; }
    return e;
  };
  const add = () => {
    let e = mul();
    while (isOp('+') || isOp('-')) { const op = next().v; e = { k: 'bin', op, a: e, b: mul() }; }
    return e;
  };
  const concat = () => {
    let e = add();
    while (isOp('&')) { next(); e = { k: 'bin', op: '&', a: e, b: add() }; }
    return e;
  };
  const compare = () => {
    let e = concat();
    while (peek() && peek().t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) {
      const op = next().v;
      e = { k: 'bin', op, a: e, b: concat() };
    }
    return e;
  };
  function expr() { return compare(); }

  const ast = expr();
  if (pos < tokens.length) throw new Error('Unexpected trailing tokens');
  return ast;
}

class Workbook {
  constructor(pkg) {
    this.pkg = pkg;
    this.sheets = new Map();
    this.memo = new Map();
    this.active = new Set();
    this.ast = new Map();
    this.now = excelNow();
    this.strings = [];
    try {
      const xml = pkg.text('xl/sharedStrings.xml');
      for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) this.strings.push(m[1] ? richText(m[1]) : '');
    } catch {
      // no shared strings part
    }
  }

  sheet(name) {
    if (this.sheets.has(name)) return this.sheets.get(name);
    let sheet = null;
    try {
      sheet = this.pkg.sheet(name);
      try { sheet.normalizeFormulas(); } catch { /* keep raw formulas */ }
      sheet.maxRow = sheet.rows.length ? sheet.rows[sheet.rows.length - 1].num : 0;
    } catch {
      sheet = null;
    }
    this.sheets.set(name, sheet);
    return sheet;
  }

  rawCell(sheetName, r, c) {
    const sheet = this.sheet(sheetName);
    if (!sheet) return null;
    const row = sheet.row(r);
    return row ? row.cell(c) : null;
  }

  /** Literal (non-formula) value of a stored cell. */
  literal(cell) {
    const t = attr(cell.attrs, 't');
    if (t === 'inlineStr') {
      const is = /<is>([\s\S]*?)<\/is>/.exec(cell.inner);
      return is ? richText(is[1]) : '';
    }
    const v = /<v>([\s\S]*?)<\/v>/.exec(cell.inner);
    if (!v) return null;
    const raw = unescapeXml(v[1]);
    if (t === 's') return this.strings[Number(raw)] ?? '';
    if (t === 'str') return raw;
    if (t === 'b') return raw === '1';
    if (t === 'e') return ERR(raw);
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }

  value(sheetName, r, c) {
    const key = `${sheetName}\u0000${r}\u0000${c}`;
    if (this.memo.has(key)) return this.memo.get(key);
    const cell = this.rawCell(sheetName, r, c);
    if (!cell) return null;
    const formula = cell.formula;
    if (formula === null || formula === '') {
      const lit = this.literal(cell);
      this.memo.set(key, lit);
      return lit;
    }
    if (this.active.has(key)) return 0; // circular reference: Excel shows 0
    this.active.add(key);
    let result;
    try {
      let ast = this.ast.get(formula);
      if (!ast) {
        ast = parseFormula(formula);
        this.ast.set(formula, ast);
      }
      result = this.scalar(this.evaluate(ast, sheetName), sheetName);
    } catch {
      result = ERR('#NAME?');
    }
    this.active.delete(key);
    if (result === null) result = 0; // a formula pointing at a blank shows 0
    this.memo.set(key, result);
    return result;
  }

  /** Every stored cell of a range (blank cells are not visited). */
  *cellsIn(range) {
    const sheet = this.sheet(range.sheet);
    if (!sheet) return;
    const r2 = range.r2 === null ? sheet.maxRow : range.r2;
    const c2 = range.c2 === null ? 16384 : range.c2;
    for (const row of sheet.rows) {
      if (row.num < range.r1) continue;
      if (row.num > r2) break;
      for (const cell of row.cells) {
        if (cell.col < range.c1 || cell.col > c2) continue;
        yield { r: row.num, c: cell.col, v: this.value(range.sheet, row.num, cell.col) };
      }
    }
  }

  scalar(v, sheetName) {
    if (v && v.k === 'rangeval') {
      // Implicit intersection is rare here; use the top-left cell.
      return this.value(v.sheet, v.r1, v.c1);
    }
    return v === undefined ? null : v;
  }

  evaluate(node, sheetName) {
    switch (node.k) {
      case 'num': case 'str': case 'bool': return node.v;
      case 'err': return ERR(node.v);
      case 'missing': return null;
      case 'ref': return this.value(node.sheet || sheetName, node.r, node.c);
      case 'range':
        return { k: 'rangeval', sheet: node.sheet || sheetName, r1: node.r1, c1: node.c1, r2: node.r2, c2: node.c2 };
      case 'pct': {
        const a = toNumber(this.scalar(this.evaluate(node.a, sheetName)));
        return isErr(a) ? a : a / 100;
      }
      case 'un': {
        const a = toNumber(this.scalar(this.evaluate(node.a, sheetName)));
        if (isErr(a)) return a;
        return node.op === '-' ? -a : a;
      }
      case 'bin': return this.binary(node, sheetName);
      case 'fn': return this.call(node, sheetName);
      default: return ERR('#VALUE!');
    }
  }

  binary(node, sheetName) {
    const a = this.scalar(this.evaluate(node.a, sheetName));
    const b = this.scalar(this.evaluate(node.b, sheetName));
    if (isErr(a)) return a;
    if (isErr(b)) return b;
    const { op } = node;
    if (op === '&') return toText(a) + toText(b);
    if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
      const cmp = compareValues(a, b);
      switch (op) {
        case '=': return cmp === 0;
        case '<>': return cmp !== 0;
        case '<': return cmp < 0;
        case '>': return cmp > 0;
        case '<=': return cmp <= 0;
        default: return cmp >= 0;
      }
    }
    const x = toNumber(a);
    const y = toNumber(b);
    if (isErr(x)) return x;
    if (isErr(y)) return y;
    switch (op) {
      case '+': return x + y;
      case '-': return x - y;
      case '*': return x * y;
      case '/': return y === 0 ? ERR('#DIV/0!') : x / y;
      case '^': return x ** y;
      default: return ERR('#VALUE!');
    }
  }

  /** Numbers from function arguments, the way SUM / MIN / MAX collect them. */
  numbersOf(args, sheetName) {
    const out = [];
    for (const arg of args) {
      const v = this.evaluate(arg, sheetName);
      if (v && v.k === 'rangeval') {
        for (const cell of this.cellsIn(v)) {
          if (isErr(cell.v)) return cell.v;
          if (typeof cell.v === 'number') out.push(cell.v);
        }
        continue;
      }
      if (arg.k === 'ref') {
        // A direct cell reference counts numbers only, like a range.
        if (isErr(v)) return v;
        if (typeof v === 'number') out.push(v);
        continue;
      }
      if (v === null) continue;
      const n = toNumber(v);
      if (isErr(n)) return n;
      out.push(n);
    }
    return out;
  }

  call(node, sheetName) {
    const { name, args } = node;
    const arg = (i) => (args[i] ? this.scalar(this.evaluate(args[i], sheetName)) : null);
    const num = (i) => toNumber(arg(i));
    const text = (i) => {
      const v = arg(i);
      return isErr(v) ? v : toText(v);
    };
    const firstErr = (...vals) => vals.find(isErr);

    switch (name) {
      case 'SUM': {
        const ns = this.numbersOf(args, sheetName);
        return isErr(ns) ? ns : ns.reduce((acc, n) => acc + n, 0);
      }
      case 'MIN': case 'MAX': {
        const ns = this.numbersOf(args, sheetName);
        if (isErr(ns)) return ns;
        if (!ns.length) return 0;
        return name === 'MIN' ? Math.min(...ns) : Math.max(...ns);
      }
      case 'AVERAGE': {
        const ns = this.numbersOf(args, sheetName);
        if (isErr(ns)) return ns;
        return ns.length ? ns.reduce((a, n) => a + n, 0) / ns.length : ERR('#DIV/0!');
      }
      case 'COUNT': {
        const ns = this.numbersOf(args, sheetName);
        return isErr(ns) ? 0 : ns.length;
      }
      case 'COUNTA': {
        let n = 0;
        for (const a of args) {
          const v = this.evaluate(a, sheetName);
          if (v && v.k === 'rangeval') {
            for (const cell of this.cellsIn(v)) if (cell.v !== null && cell.v !== '') n++;
          } else if (v !== null) n++;
        }
        return n;
      }
      case 'ROUND': case 'ROUNDUP': case 'ROUNDDOWN': {
        const x = num(0);
        const d = args.length > 1 ? num(1) : 0;
        const e = firstErr(x, d);
        if (e) return e;
        const digits = Math.trunc(d);
        if (name === 'ROUND') return roundHalfAway(x, digits);
        const p = 10 ** digits;
        const scaled = Number((Math.abs(x) * p).toPrecision(15));
        const r = name === 'ROUNDUP' ? Math.ceil(scaled) : Math.floor(scaled);
        return (Math.sign(x) * r) / p;
      }
      case 'INT': { const x = num(0); return isErr(x) ? x : Math.floor(x); }
      case 'ABS': { const x = num(0); return isErr(x) ? x : Math.abs(x); }
      case 'MOD': {
        const x = num(0); const y = num(1);
        const e = firstErr(x, y);
        if (e) return e;
        if (y === 0) return ERR('#DIV/0!');
        return x - y * Math.floor(x / y);
      }
      case 'IF': {
        const c = arg(0);
        if (isErr(c)) return c;
        const truthy = toBool(c);
        if (isErr(truthy)) return truthy;
        if (truthy) return args.length > 1 ? arg(1) : true;
        return args.length > 2 ? arg(2) : false;
      }
      case 'IFERROR': {
        const v = arg(0);
        return isErr(v) ? arg(1) : v;
      }
      case 'ISBLANK': return arg(0) === null;
      case 'ISERROR': return isErr(arg(0));
      case 'AND': case 'OR': {
        const vals = args.map((_, i) => toBool(arg(i)));
        const e = vals.find(isErr);
        if (e) return e;
        return name === 'AND' ? vals.every(Boolean) : vals.some(Boolean);
      }
      case 'NOT': { const b = toBool(arg(0)); return isErr(b) ? b : !b; }
      case 'LEFT': case 'RIGHT': {
        const s = text(0);
        const n = args.length > 1 ? num(1) : 1;
        const e = firstErr(s, n);
        if (e) return e;
        const k = Math.max(0, Math.trunc(n));
        return name === 'LEFT' ? s.slice(0, k) : (k === 0 ? '' : s.slice(-k));
      }
      case 'MID': {
        const s = text(0); const start = num(1); const n = num(2);
        const e = firstErr(s, start, n);
        if (e) return e;
        return s.substr(Math.max(0, Math.trunc(start) - 1), Math.max(0, Math.trunc(n)));
      }
      case 'LEN': { const s = text(0); return isErr(s) ? s : s.length; }
      case 'UPPER': { const s = text(0); return isErr(s) ? s : s.toUpperCase(); }
      case 'LOWER': { const s = text(0); return isErr(s) ? s : s.toLowerCase(); }
      case 'TRIM': { const s = text(0); return isErr(s) ? s : s.trim().replace(/ {2,}/g, ' '); }
      case 'CONCATENATE': case 'CONCAT': {
        let out = '';
        for (let i = 0; i < args.length; i++) {
          const s = text(i);
          if (isErr(s)) return s;
          out += s;
        }
        return out;
      }
      case 'TEXT': {
        const v = arg(0);
        const f = text(1);
        const e = firstErr(v, f);
        if (e) return e;
        try {
          const n = typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v;
          return SSF.format(f, n === null ? 0 : n);
        } catch {
          return ERR('#VALUE!');
        }
      }
      case 'VALUE': { const n = toNumber(arg(0)); return n; }
      case 'NOW': return this.now;
      case 'TODAY': return Math.floor(this.now);
      case 'DATE': {
        const y = num(0); const m = num(1); const d = num(2);
        const e = firstErr(y, m, d);
        if (e) return e;
        const ms = Date.UTC(Math.trunc(y), Math.trunc(m) - 1, Math.trunc(d));
        return ms / 86400000 + 25569;
      }
      case 'YEAR': case 'MONTH': case 'DAY': {
        const x = num(0);
        if (isErr(x)) return x;
        const parts = SSF.parse_date_code(x);
        if (!parts) return ERR('#VALUE!');
        return name === 'YEAR' ? parts.y : name === 'MONTH' ? parts.m : parts.d;
      }
      case 'VLOOKUP': case 'HLOOKUP': {
        const needle = arg(0);
        if (isErr(needle)) return needle;
        const table = this.evaluate(args[1], sheetName);
        const idx = num(2);
        if (isErr(idx)) return idx;
        const approx = args.length < 4 || args[3].k === 'missing' ? true : toBool(arg(3));
        if (!table || table.k !== 'rangeval') return ERR('#N/A');
        return name === 'VLOOKUP'
          ? this.vlookup(needle, table, Math.trunc(idx), approx === true)
          : ERR('#NAME?');
      }
      case 'PESOSINWORDS2CAPS': case 'PESOSINWORDS': {
        const v = arg(0);
        if (isErr(v)) return ERR('#VALUE!');
        return pesosInWords(toNumber(v));
      }
      default:
        return ERR('#NAME?');
    }
  }

  vlookup(needle, table, col, approx) {
    const sheet = this.sheet(table.sheet);
    if (!sheet) return ERR('#REF!');
    const width = (table.c2 === null ? 16384 : table.c2) - table.c1 + 1;
    if (col < 1) return ERR('#VALUE!');
    if (col > width) return ERR('#REF!');
    const r2 = table.r2 === null ? sheet.maxRow : table.r2;
    let lastMatch = null;
    for (const row of sheet.rows) {
      if (row.num < table.r1) continue;
      if (row.num > r2) break;
      if (!row.cell(table.c1)) continue;
      const v = this.value(table.sheet, row.num, table.c1);
      if (v === null || isErr(v)) continue;
      const cmp = compareValues(v, needle);
      if (!approx) {
        if (cmp === 0) return this.value(table.sheet, row.num, table.c1 + col - 1);
      } else if (typeof v === typeof needle) {
        if (cmp <= 0) lastMatch = row.num;
        else break;
      }
    }
    if (approx && lastMatch !== null) return this.value(table.sheet, lastMatch, table.c1 + col - 1);
    return ERR('#N/A');
  }
}

function toNumber(v) {
  if (isErr(v)) return v;
  if (v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const s = String(v).trim().replace(/,/g, '');
  if (s !== '' && Number.isFinite(Number(s))) return Number(s);
  return ERR('#VALUE!');
}

function toText(v) {
  if (v === null) return '';
  if (typeof v === 'number') return generalText(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

function toBool(v) {
  if (isErr(v)) return v;
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const up = String(v).toUpperCase();
  if (up === 'TRUE') return true;
  if (up === 'FALSE') return false;
  return ERR('#VALUE!');
}

/** Excel ordering: numbers < text < booleans; blank equals 0, "" and FALSE. */
function compareValues(a, b) {
  const rank = (v) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  let x = a;
  let y = b;
  if (x === null) x = typeof y === 'string' ? '' : typeof y === 'boolean' ? false : 0;
  if (y === null) y = typeof x === 'string' ? '' : typeof x === 'boolean' ? false : 0;
  if (rank(x) !== rank(y)) return rank(x) - rank(y);
  if (typeof x === 'string') {
    const p = x.toLowerCase();
    const q = y.toLowerCase();
    return p < q ? -1 : p > q ? 1 : 0;
  }
  if (typeof x === 'number') return Math.abs(x - y) < 1e-12 ? 0 : x < y ? -1 : 1;
  return x === y ? 0 : x ? 1 : -1;
}

// ─── display text ─────────────────────────────────────────────────────────────

function displayText(value, fmt) {
  if (value === null || value === undefined) return { text: '', kind: 'blank' };
  if (isErr(value)) return { text: value.error, kind: 'e' };
  if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE', kind: 'b' };
  if (typeof value === 'number') {
    let text;
    try {
      text = SSF.format(fmt || 'General', value);
    } catch {
      text = generalText(value);
    }
    return { text, kind: 'n' };
  }
  let text = String(value);
  if (fmt && fmt.includes('@') && fmt !== '@') {
    try { text = SSF.format(fmt, text); } catch { /* keep raw */ }
  }
  return { text, kind: 's' };
}

// ─── sheet layout ─────────────────────────────────────────────────────────────

function readSheetMeta(xml) {
  const cols = [];
  for (const m of xml.matchAll(/<col\b[^>]*\/?>/g)) {
    cols.push({
      min: Number(attr(m[0], 'min')),
      max: Number(attr(m[0], 'max')),
      width: attr(m[0], 'width') !== null ? Number(attr(m[0], 'width')) : null,
      hidden: attr(m[0], 'hidden') === '1' || attr(m[0], 'hidden') === 'true',
      style: attr(m[0], 'style') !== null ? Number(attr(m[0], 'style')) : null,
    });
  }
  const fmtPr = (/<sheetFormatPr\b[^>]*\/?>/.exec(xml) || [''])[0];
  const view = (/<sheetView\b[^>]*>/.exec(xml) || [''])[0];
  const pane = (/<pane\b[^>]*\/?>/.exec(xml) || [''])[0];
  const merges = [];
  for (const m of xml.matchAll(/<mergeCell\b[^>]*ref="([^"]+)"/g)) {
    const a = parseAreaRef(m[1]);
    if (a) merges.push(a);
  }
  const tab = /<tabColor\b[^>]*\/?>/.exec(xml);
  return {
    cols,
    defaultColWidth: attr(fmtPr, 'defaultColWidth') !== null ? Number(attr(fmtPr, 'defaultColWidth')) : null,
    baseColWidth: attr(fmtPr, 'baseColWidth') !== null ? Number(attr(fmtPr, 'baseColWidth')) : 8,
    defaultRowHeight: Number(attr(fmtPr, 'defaultRowHeight') || 15),
    showGridLines: attr(view, 'showGridLines') !== '0' && attr(view, 'showGridLines') !== 'false',
    zoom: Number(attr(view, 'zoomScale') || 100),
    frozen: pane && attr(pane, 'state') && attr(pane, 'state').startsWith('frozen')
      ? { x: Number(attr(pane, 'xSplit') || 0), y: Number(attr(pane, 'ySplit') || 0) }
      : null,
    merges,
    tab,
  };
}

/** Pictures anchored on a sheet (the EARIST logo etc.), as data URLs. */
function readPictures(pkg, sheetPath, images) {
  const relsPath = sheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
  const pictures = [];
  let rels;
  try { rels = pkg.text(relsPath); } catch { return pictures; }
  const dir = sheetPath.slice(0, sheetPath.lastIndexOf('/') + 1);
  const resolve = (base, target) => {
    if (target.startsWith('/')) return target.slice(1);
    const parts = (base + target).split('/');
    const out = [];
    for (const p of parts) {
      if (p === '..') out.pop();
      else if (p !== '.') out.push(p);
    }
    return out.join('/');
  };
  for (const rel of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    if (!/\/drawing$/.test(attr(rel[0], 'Type') || '')) continue;
    const drawingPath = resolve(dir, attr(rel[0], 'Target'));
    let drawing;
    try { drawing = pkg.text(drawingPath); } catch { continue; }
    const dDir = drawingPath.slice(0, drawingPath.lastIndexOf('/') + 1);
    const dRelsPath = drawingPath.replace(/([^/]+)$/, '_rels/$1.rels');
    const targets = {};
    try {
      for (const r of pkg.text(dRelsPath).matchAll(/<Relationship\b[^>]*>/g)) {
        targets[attr(r[0], 'Id')] = resolve(dDir, attr(r[0], 'Target'));
      }
    } catch { /* no rels */ }
    for (const a of drawing.matchAll(/<xdr:(twoCellAnchor|oneCellAnchor)\b[\s\S]*?<\/xdr:\1>/g)) {
      const body = a[0];
      const embed = /<a:blip\b[^>]*r:embed="([^"]+)"/.exec(body);
      if (!embed || !targets[embed[1]]) continue;
      const mediaPath = targets[embed[1]];
      const anchor = (tag) => {
        const m = new RegExp(`<xdr:${tag}>([\\s\\S]*?)</xdr:${tag}>`).exec(body);
        if (!m) return null;
        const v = (n) => Number((new RegExp(`<xdr:${n}>(-?\\d+)</xdr:${n}>`).exec(m[1]) || [0, 0])[1]);
        return { c: v('col') + 1, cOff: v('colOff') / 9525, r: v('row') + 1, rOff: v('rowOff') / 9525 };
      };
      const from = anchor('from');
      if (!from) continue;
      const to = anchor('to');
      const ext = /<xdr:ext\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(body) || /<a:ext\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(body);
      if (!images[mediaPath]) {
        const bytes = pkg.entries[mediaPath];
        if (!bytes) continue;
        const ext2 = mediaPath.split('.').pop().toLowerCase();
        const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', emf: null, wmf: null }[ext2];
        if (!mime) continue;
        images[mediaPath] = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
      }
      pictures.push({
        src: mediaPath,
        from,
        to: a[1] === 'twoCellAnchor' ? to : null,
        w: ext ? Number(ext[1]) / 9525 : null,
        h: ext ? Number(ext[2]) / 9525 : null,
        round: /<a:prstGeom\b[^>]*prst="(ellipse|flowChartConnector)"/.test(body) || undefined,
      });
    }
  }
  return pictures;
}

function buildSheet(book, styles, name, index, theme, printAreas, images) {
  const { pkg } = book;
  const sheetPath = pkg.sheetPaths.get(name);
  const xml = pkg.text(sheetPath);
  const meta = readSheetMeta(xml);
  const sheet = book.sheet(name);
  if (!sheet) return null;

  const styleUsed = new Map();
  const useStyle = (idx) => {
    if (!styleUsed.has(idx)) styleUsed.set(idx, styleUsed.size);
    return styleUsed.get(idx);
  };
  const xfOf = (idx) => styles.xfs[idx] || styles.xfs[0];
  const isVisualStyle = (idx) => {
    const xf = xfOf(idx);
    return Boolean(styles.fills[xf.fill] || styles.borders[xf.border]);
  };

  // Extent: print area ∪ every cell holding a value or a visible border / fill.
  let maxRow = 0;
  let maxCol = 0;
  const area = printAreas[index];
  if (area) { maxRow = area.r2; maxCol = area.c2; }
  for (const row of sheet.rows) {
    for (const cell of row.cells) {
      const hasValue = cell.inner !== '' && /<(v|f|is)\b/.test(cell.inner);
      const s = Number(attr(cell.attrs, 's') || 0);
      if (hasValue || isVisualStyle(s)) {
        if (row.num > maxRow) maxRow = row.num;
        if (cell.col > maxCol) maxCol = cell.col;
      }
    }
  }
  for (const mg of meta.merges) {
    if (mg.r2 > maxRow) maxRow = mg.r2;
    if (mg.c2 > maxCol) maxCol = mg.c2;
  }
  maxRow = Math.min(MAX_ROWS, maxRow + 2);
  maxCol = Math.min(MAX_COLS, maxCol + 1);

  const colDef = (c) => meta.cols.find((x) => c >= x.min && c <= x.max) || null;
  const defaultWidth = meta.defaultColWidth ?? meta.baseColWidth + 0.71;
  const cols = [];
  for (let c = 1; c <= maxCol; c++) {
    const d = colDef(c);
    cols.push({
      w: d && d.width !== null ? d.width : defaultWidth,
      hidden: Boolean(d && d.hidden) || (d && d.width === 0),
    });
  }

  const rows = [];
  for (let r = 1; r <= maxRow; r++) {
    const row = sheet.row(r);
    const ht = row ? attr(row.attrs, 'ht') : null;
    const hidden = row ? attr(row.attrs, 'hidden') === '1' || attr(row.attrs, 'hidden') === 'true' : false;
    rows.push({ h: ht !== null ? Number(ht) : meta.defaultRowHeight, hidden: hidden || (ht !== null && Number(ht) === 0) });
  }

  const cells = [];
  for (let r = 1; r <= maxRow; r++) {
    if (rows[r - 1].hidden) continue;
    const row = sheet.row(r);
    const rowStyle = row && (attr(row.attrs, 'customFormat') === '1')
      ? Number(attr(row.attrs, 's') || 0)
      : null;
    for (let c = 1; c <= maxCol; c++) {
      if (cols[c - 1].hidden) continue;
      const cell = row ? row.cell(c) : null;
      let s;
      if (cell) s = Number(attr(cell.attrs, 's') || 0);
      else if (rowStyle !== null) s = rowStyle;
      else {
        const d = colDef(c);
        s = d && d.style !== null ? d.style : 0;
      }
      const value = cell ? book.value(name, r, c) : null;
      const xf = xfOf(s);
      const { text, kind } = displayText(value, xf.fmt);
      if (text === '' && !isVisualStyle(s)) continue;
      const entry = [r, c, useStyle(s)];
      const isFormula = Boolean(cell && cell.formula);
      if (text !== '' || isFormula) entry.push(text, text === '' ? 'blank' : kind);
      // 6th item: 1 when the cell is calculated, so the editor can warn before replacing it
      if (isFormula) entry.push(1);
      cells.push(entry);
    }
  }

  const styleList = [];
  for (const [idx, compact] of styleUsed) {
    const xf = xfOf(idx);
    const font = styles.fonts[xf.font] || styles.fonts[0] || { name: 'Calibri', size: 11 };
    styleList[compact] = {
      font: font.name,
      size: font.size,
      b: font.b || undefined,
      i: font.i || undefined,
      u: font.u || undefined,
      strike: font.strike || undefined,
      color: font.color || undefined,
      fill: styles.fills[xf.fill] || undefined,
      border: styles.borders[xf.border] || undefined,
      ha: xf.ha,
      va: xf.va,
      wrap: xf.wrap || undefined,
      shrink: xf.shrink || undefined,
      indent: xf.indent || undefined,
      rot: xf.rot || undefined,
      acct: /\*/.test(String(xf.fmt).replace(/"[^"]*"/g, '')) || undefined,
    };
  }

  return {
    name,
    tabColor: meta.tab ? resolveColor(meta.tab[0], theme) : null,
    showGridLines: meta.showGridLines,
    zoom: meta.zoom,
    frozen: meta.frozen,
    cols,
    rows,
    merges: meta.merges.filter((m) => m.r1 <= maxRow && m.c1 <= maxCol),
    cells,
    styles: styleList,
    pictures: images ? readPictures(pkg, sheetPath, images) : [],
  };
}

/**
 * @param {Buffer} buffer filled Appendix 33 workbook (.xlsm)
 * @param {{only?: string[], pictures?: boolean}} [options] `only` draws just these sheets;
 *        `pictures: false` leaves the logos out, for callers that only need values and layout
 * @returns {{sheets: object[], images: Record<string,string>, defaultFont: {name:string,size:number}}}
 */
function buildAppendix33Preview(buffer, { only, pictures = true } = {}) {
  const pkg = XlsmPackage.load(buffer);
  const theme = readTheme(pkg);
  const styles = readStyles(pkg, theme);
  const book = new Workbook(pkg);

  const wbXml = pkg.text('xl/workbook.xml');
  const sheetTags = [...wbXml.matchAll(/<sheet\b[^>]*\/>/g)].map((m) => m[0]);
  const names = sheetTags.map((t) => unescapeXml(attr(t, 'name') || ''));
  const printAreas = {};
  for (const m of wbXml.matchAll(/<definedName\b([^>]*)>([^<]*)<\/definedName>/g)) {
    if (attr(` ${m[1]}`, 'name') !== '_xlnm.Print_Area') continue;
    const local = attr(` ${m[1]}`, 'localSheetId');
    if (local === null) continue;
    const ref = unescapeXml(m[2]).split(',')[0].replace(/^.*!/, '');
    const a = parseAreaRef(ref);
    if (a) printAreas[Number(local)] = a;
  }
  const activeTab = Number(attr((/<workbookView\b[^>]*\/?>/.exec(wbXml) || [''])[0], 'activeTab') || 0);

  const images = {};
  const sheets = [];
  sheetTags.forEach((tag, index) => {
    const state = attr(tag, 'state');
    if (state === 'hidden' || state === 'veryHidden') return;
    const name = names[index];
    if (!pkg.sheetPaths.has(name) || (only && !only.includes(name))) return;
    const built = buildSheet(book, styles, name, index, theme, printAreas, pictures ? images : null);
    if (built) {
      built.active = index === activeTab;
      sheets.push(built);
    }
  });

  const baseFont = styles.fonts[0] || { name: 'Calibri', size: 11 };
  return { sheets, images, defaultFont: { name: baseFont.name, size: baseFont.size } };
}

module.exports = { buildAppendix33Preview, pesosInWords, parseFormula };
