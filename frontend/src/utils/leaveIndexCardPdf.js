import { jsPDF } from 'jspdf';

/**
 * "Index card" (ledger) of one employee's credits for one leave type. It reproduces the
 * Period Transaction Record of the Leave Balance dialog, line for line:
 *   # · Date · Event · Current Balance · Deducted · Post-Deduction · Earned Balance · Remaining Balance · Status
 * with days and hours shown together in every amount cell.
 *
 * Input is what GET /leaveRoute/leave_assignment/period-history returns per period
 * (ledger_lines_active / ledger_lines_voided, amounts in hours). The lines already carry their
 * own running balances, so nothing is recomputed here.
 */

const HOURS_PER_DAY = 8;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MAROON = [109, 35, 35];
const GREEN = [46, 125, 50];
const RED = [198, 40, 40];

const n = (v) => {
  const x = parseFloat(v);
  return Number.isFinite(x) ? x : 0;
};
const has = (v) => v != null && Number.isFinite(parseFloat(v));

export const fmtCardDate = (dt) => {
  const d = dt ? new Date(dt) : null;
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
};

const periodTitle = (year, sem) => {
  const m = parseInt(sem, 10);
  return m >= 1 && m <= 12 ? `${year} ${MONTHS[m - 1]}` : `${year}`;
};

/** { from, to (exclusive), label } for the chosen scope; null bounds mean "no limit". */
export const resolveCardRange = ({ scope, year, month }) => {
  if (scope === 'month') return { scope, year, month, from: new Date(year, month - 1, 1), to: new Date(year, month, 1), label: `${MONTHS[month - 1]} ${year}` };
  if (scope === 'year') return { scope, year, month, from: new Date(year, 0, 1), to: new Date(year + 1, 0, 1), label: `Year ${year}` };
  return { scope: 'all', from: null, to: null, label: 'All transactions' };
};

const inRange = (dt, { from, to }) => {
  if (!from && !to) return true;
  const d = dt ? new Date(dt) : null;
  if (!d || Number.isNaN(d.getTime())) return false;
  return (!from || d >= from) && (!to || d < to);
};
const beforeRange = (dt, { from }) => {
  const d = dt ? new Date(dt) : null;
  return !!from && !!d && !Number.isNaN(d.getTime()) && d < from;
};

/** One ledger line → one table row, with the same cell logic as the on-screen record. */
const toRow = (line, { voided }) => {
  const isEarning = line.line_type === 'earning';
  const row = { date: voided && line.voided_at ? line.voided_at : line.created_at, current: null, deducted: null, post: null, earned: null, remaining: null };
  let kind = 'deduct';
  if (isEarning) {
    kind = 'earn';
    row.post = has(line.post_deduction) ? n(line.post_deduction) : null;
    row.earned = n(line.earnings_delta);
    row.remaining = has(line.remaining_balance) ? n(line.remaining_balance) : null;
  } else {
    row.current = has(line.current_balance) ? n(line.current_balance) : null;
    row.deducted = n(line.deducted_delta) > 0 ? -n(line.deducted_delta) : (has(line.deducted) ? n(line.deducted) : null);
    row.post = has(line.post_deduction) ? n(line.post_deduction) : null;
    row.remaining = has(line.remaining_balance) ? n(line.remaining_balance) : null;
    if (line.entry_kind === 'period_open') kind = 'assign';
    else if (line.entry_kind === 'restore') kind = 'restore';
  }
  const status = voided ? 'Voided'
    : line.reversed ? (line.status_label || 'Voided')
    : line.status_label === 'Restored' ? 'Restored'
    : line.is_active ? 'Active'
    : isEarning ? (line.earn_status || 'approved')
    : 'Recorded';
  return {
    ...row,
    kind,
    event: line.event_label || line.entry_kind || 'Entry',
    note: line.event_detail || '',
    status,
    // for the totals
    deductedDelta: n(line.deducted_delta),
    restoreDelta: n(line.restore_delta),
    earnedDelta: isEarning ? n(line.earnings_delta) : 0,
    openAmount: line.entry_kind === 'period_open' ? n(line.current_balance) : 0,
  };
};

/**
 * @param histories [{ period_year, period_semester, ledger_lines_active, ledger_lines_voided }]
 * @returns blocks [{ title, rows, voidedRows, assigned, deducted, earned, remaining }]
 */
export const buildIndexCardBlocks = (histories, range, { includeVoided = true } = {}) => {
  const sorted = [...histories].sort((a, b) =>
    n(a.period_year) - n(b.period_year) || n(a.period_semester) - n(b.period_semester));
  const blocks = [];
  sorted.forEach((h) => {
    const active = Array.isArray(h.ledger_lines_active) ? h.ledger_lines_active : [];
    const voidedAll = Array.isArray(h.ledger_lines_voided) ? h.ledger_lines_voided : [];
    // A month / year picks PERIODS (a "2026 February" period holds everything posted for it, whenever
    // it was posted). Only yearly periods are split by the date each line was posted.
    const pm = parseInt(h.period_semester, 10);
    const monthly = pm >= 1 && pm <= 12;
    let lineRange = range;
    let take = true;
    if (range.scope === 'year') { take = n(h.period_year) === range.year; lineRange = { from: null, to: null }; }
    else if (range.scope === 'month' && monthly) { take = n(h.period_year) === range.year && pm === range.month; lineRange = { from: null, to: null }; }
    if (!take) return;
    // "Period opened" has no posting date: it belongs to the period itself
    const dated = (l) => (l.entry_kind === 'period_open' && !l.created_at ? lineRange.from == null : inRange(l.created_at, lineRange));
    const inActive = active.filter(dated);
    const inVoided = includeVoided ? voidedAll.filter(dated) : [];
    if (!inActive.length && !inVoided.length) return;

    const rows = inActive.map((l) => toRow(l, { voided: false }));
    // Range starts after the period opened: begin with the balance that was carried into it
    const prior = active.filter((l) => beforeRange(l.created_at, range));
    const hasOpening = prior.length > 0 && !rows.some((r) => r.kind === 'assign');
    const opening = hasOpening ? n(prior[prior.length - 1].remaining_balance) : null;
    if (hasOpening) {
      rows.unshift({ date: null, kind: 'forward', event: 'Balance brought forward', note: 'Balance before the selected range', current: null, deducted: null, post: null, earned: null, remaining: opening, status: '' , deductedDelta: 0, restoreDelta: 0, earnedDelta: 0, openAmount: 0 });
    }
    const real = rows.filter((r) => r.kind !== 'forward');
    blocks.push({
      title: periodTitle(h.period_year, h.period_semester),
      rows,
      voidedRows: inVoided.map((l) => toRow(l, { voided: true })),
      assigned: real.reduce((s, r) => s + r.openAmount, 0),
      deducted: real.reduce((s, r) => s + r.deductedDelta - r.restoreDelta, 0),
      earned: real.reduce((s, r) => s + r.earnedDelta, 0),
      remaining: rows.length ? rows[rows.length - 1].remaining : opening,
    });
  });
  return blocks;
};

export const generateIndexCardPdf = ({
  employeeName, employeeNumber, employeeCategory, employeeDepartment,
  leaveCode, leaveName, unit, rangeLabel, blocks,
}) => {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 30;
  const CW = W - 2 * M;

  // days is the main figure when unit = days, hours when unit = hours; the other sits under it
  const main = (h) => (unit === 'hours' ? `${n(h).toFixed(3)} h` : `${(n(h) / HOURS_PER_DAY).toFixed(3)} d`);
  const alt = (h) => (unit === 'hours' ? `${(n(h) / HOURS_PER_DAY).toFixed(3)} d` : `${n(h).toFixed(3)} h`);

  // columns: left edge + width
  const widths = [20, 58, 0, 74, 74, 74, 74, 78, 54];
  widths[2] = CW - widths.reduce((s, w) => s + w, 0);
  const x = [];
  widths.reduce((acc, w, i) => { x[i] = acc; return acc + w; }, M);
  const right = (i) => x[i] + widths[i] - 6;
  const heads = [
    ['#', ''], ['Date', ''], ['Event', ''],
    ['Current Balance', 'Balance before this entry'], ['Deducted', 'Absences & undertime'],
    ['Post-Deduction', 'Current - Deducted'], ['Earned Balance', 'Earnings Management'],
    ['Remaining Balance', 'Post-Deduction + Earned'], ['Status', ''],
  ];
  let y = 0;

  const setC = (rgb) => doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  const field = (label, value, fx, fy) => {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5); setC([119, 119, 119]);
    doc.text(label.toUpperCase(), fx, fy);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); setC([26, 26, 26]);
    doc.text(String(value || '—'), fx, fy + 12, { maxWidth: CW / 4 - 10 });
  };

  const pageHeader = () => {
    doc.setFillColor(...MAROON); doc.rect(0, 0, W, 64, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
    doc.text('LEAVE INDEX CARD', M, 30);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
    doc.text(`${leaveCode}${leaveName ? ` - ${leaveName}` : ''}`, M, 47);
    doc.text(`Covering: ${rangeLabel}   ·   Amounts in ${unit === 'hours' ? 'hours' : 'days'}`, W - M, 30, { align: 'right' });
    doc.text(`Generated ${fmtCardDate(new Date())}`, W - M, 47, { align: 'right' });
    y = 76;
    const q = CW / 4;
    field('Employee', employeeName, M, y + 6);
    field('Employee No.', employeeNumber, M + q, y + 6);
    field('Category', employeeCategory, M + 2 * q, y + 6);
    field('Department', employeeDepartment, M + 3 * q, y + 6);
    y += 30;
    doc.setDrawColor(227, 218, 218); doc.line(M, y, W - M, y);
    y += 8;
  };

  const tableHead = () => {
    doc.setFillColor(...MAROON); doc.rect(M, y, CW, 26, 'F');
    heads.forEach(([t, sub], i) => {
      const isNum = i >= 3 && i <= 7;
      const tx = isNum ? right(i) : x[i] + 4;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(255, 255, 255);
      doc.text(t, tx, y + (sub ? 10 : 16), { align: isNum ? 'right' : 'left', maxWidth: widths[i] - 6 });
      if (sub) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(5.5); doc.setTextColor(235, 215, 215);
        doc.text(sub, tx, y + 19, { align: isNum ? 'right' : 'left', maxWidth: widths[i] - 6 });
      }
    });
    y += 26;
  };

  const ensure = (h, redrawHead = true) => {
    if (y + h <= H - 34) return;
    doc.addPage(); pageHeader();
    if (redrawHead) tableHead();
  };

  const amount = (h, i, { rgb = [26, 26, 26], prefix = '', strike = false, rowTop, blankZero = false }) => {
    if (blankZero && h != null && Math.abs(h) < 0.0005) return;
    if (h == null) { doc.setFont('helvetica', 'normal'); doc.setFontSize(9); setC([190, 190, 190]); doc.text('—', right(i), rowTop + 15, { align: 'right' }); return; }
    const col = strike ? [150, 150, 150] : rgb;
    const t = `${prefix}${main(Math.abs(h))}`;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); setC(col);
    doc.text(t, right(i), rowTop + 15, { align: 'right' });
    if (strike) { const w = doc.getTextWidth(t); doc.setDrawColor(150, 150, 150); doc.line(right(i) - w, rowTop + 12.5, right(i), rowTop + 12.5); }
  };

  const drawRow = (r, idx, { voided = false } = {}) => {
    const evW = widths[2] - 8;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5);
    const evLines = doc.splitTextToSize(r.event, evW);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8);
    const noteLines = r.note ? doc.splitTextToSize(r.note, evW) : [];
    const h = Math.max(28, 8 + evLines.length * 10 + noteLines.length * 8 + 4);
    ensure(h);
    const top = y;
    const tint = voided ? [248, 247, 247] : r.kind === 'assign' ? [243, 248, 243] : r.kind === 'earn' ? [246, 250, 246] : null;
    if (tint) { doc.setFillColor(...tint); doc.rect(M, top, CW, h, 'F'); }

    const dim = voided ? [150, 150, 150] : [26, 26, 26];
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); setC(dim);
    doc.text(String(idx), x[0] + 4, top + 11);
    doc.text(r.kind === 'forward' ? '—' : fmtCardDate(r.date), x[1] + 4, top + 11);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); setC(dim);
    doc.text(evLines, x[2] + 4, top + 11);
    if (noteLines.length) {
      doc.setFont('helvetica', 'normal'); doc.setFontSize(6.8); setC([119, 119, 119]);
      doc.text(noteLines, x[2] + 4, top + 11 + evLines.length * 10 - 1);
    }

    amount(r.current, 3, { rowTop: top, strike: voided });
    amount(r.deducted, 4, { blankZero: true, rowTop: top, rgb: RED, prefix: r.deducted != null && r.deducted < 0 ? '-' : '', strike: voided });
    amount(r.post, 5, { rowTop: top, strike: voided });
    amount(r.earned, 6, { blankZero: true, rowTop: top, rgb: GREEN, prefix: r.earned != null && r.earned >= 0 ? '+' : '-', strike: voided });
    amount(r.remaining, 7, { rowTop: top, strike: voided });

    if (r.status) {
      const bad = voided || /void|cancel|denied/i.test(r.status);
      const label = r.status.charAt(0).toUpperCase() + r.status.slice(1);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(6.5);
      const tw = doc.getTextWidth(label) + 10;
      doc.setFillColor(...(bad ? [238, 238, 238] : [232, 241, 232]));
      doc.roundedRect(x[8] + 2, top + 5, tw, 12, 6, 6, 'F');
      setC(bad ? [110, 110, 110] : [30, 77, 32]);
      doc.text(label, x[8] + 7, top + 13.2);
    }
    y += h;
    doc.setDrawColor(227, 218, 218); doc.line(M, y, W - M, y);
  };

  pageHeader();

  if (!blocks.length) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); setC([107, 107, 107]);
    doc.text('No transactions were recorded for this selection.', M, y + 24);
  }

  blocks.forEach((b) => {
    // period summary strip
    ensure(26 + 34 + 56);
    const cells = [
      ['Period', b.title, ''],
      ['Assigned Balance', main(b.assigned), alt(b.assigned)],
      ['Total Deducted', b.deducted > 0.0005 ? main(b.deducted) : '', b.deducted > 0.0005 ? alt(b.deducted) : ''],
      ['Total Earned', Math.abs(b.earned) > 0.0005 ? main(b.earned) : '', Math.abs(b.earned) > 0.0005 ? alt(b.earned) : ''],
      ['Remaining Balance', b.remaining == null ? '—' : main(b.remaining), b.remaining == null ? '' : alt(b.remaining)],
    ];
    const cw = CW / 5;
    doc.setFillColor(243, 248, 243); doc.rect(M, y, CW, 34, 'F');
    cells.forEach(([k, v, sub], i) => {
      const cx = M + i * cw + 8;
      doc.setFont('helvetica', 'bold'); doc.setFontSize(6); setC([119, 119, 119]);
      doc.text(k.toUpperCase(), cx, y + 10);
      doc.setFontSize(10);
      setC(i === 2 && b.deducted ? RED : i >= 3 && (i === 4 || b.earned) ? GREEN : [26, 26, 26]);
      doc.text(v, cx, y + 22);
          });
    y += 34;
    tableHead();
    b.rows.forEach((r, i) => drawRow(r, i + 1));

    // totals
    ensure(26);
    doc.setFillColor(246, 238, 238); doc.rect(M, y, CW, 24, 'F');
    doc.setDrawColor(...MAROON); doc.setLineWidth(1.2); doc.line(M, y, W - M, y); doc.setLineWidth(0.6);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); setC([26, 26, 26]);
    doc.text(`TOTAL (${b.rows.filter((r) => r.kind !== 'forward').length} entries)`, x[0] + 4, y + 15);
    const tot = (h, i, rgb, prefix) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); setC(rgb); doc.text(`${prefix}${main(h)}`, right(i), y + 15, { align: 'right' }); };
    if (b.deducted > 0.0005) tot(b.deducted, 4, RED, '-');
    if (Math.abs(b.earned) > 0.0005) tot(b.earned, 6, GREEN, '+');
    if (b.remaining != null) tot(b.remaining, 7, [26, 26, 26], '');
    y += 32;

    if (b.voidedRows.length) {
      ensure(70);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); setC([107, 107, 107]);
      doc.text(`VOIDED AUDIT TRAIL (${b.voidedRows.length}) - kept for audit, not counted in the balance`, M, y + 8);
      y += 14;
      tableHead();
      b.voidedRows.forEach((r, i) => drawRow(r, i + 1, { voided: true }));
      y += 6;
    }
    y += 12;
  });

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); setC([150, 150, 150]);
    doc.text('Computer-generated from the HRIS leave ledger.', M, H - 16);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 16, { align: 'right' });
  }

  const safe = (s) => String(s || '').replace(/[^\w.-]+/g, '_');
  doc.save(`IndexCard_${safe(employeeNumber)}_${safe(leaveCode)}_${safe(rangeLabel)}.pdf`);
};
