// Payslip template — one HTML builder shared by Payslip (employee view) and
// PayslipDistribution (admin), so the on-screen preview is the same markup that
// html2canvas captures for the PDF / e-mail. Regular and Job Order slips share the
// header, Net Pay bar and footer; only the body differs (JO figures: jobOrderPayslip.jsx).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box, Typography, Dialog, IconButton, Tooltip } from '@mui/material';
import Close from '@mui/icons-material/Close';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { isJobOrderPayslip, getJobOrderFigures, renderedDays } from './jobOrderPayslip';
import latin400 from '@fontsource/poppins/files/poppins-latin-400-normal.woff2';
import latin500 from '@fontsource/poppins/files/poppins-latin-500-normal.woff2';
import latin600 from '@fontsource/poppins/files/poppins-latin-600-normal.woff2';
import latin700 from '@fontsource/poppins/files/poppins-latin-700-normal.woff2';
import latin800 from '@fontsource/poppins/files/poppins-latin-800-normal.woff2';
import ext400 from '@fontsource/poppins/files/poppins-latin-ext-400-normal.woff2';
import ext500 from '@fontsource/poppins/files/poppins-latin-ext-500-normal.woff2';
import ext600 from '@fontsource/poppins/files/poppins-latin-ext-600-normal.woff2';
import ext700 from '@fontsource/poppins/files/poppins-latin-ext-700-normal.woff2';
import ext800 from '@fontsource/poppins/files/poppins-latin-ext-800-normal.woff2';

// The app only loads Poppins 400, so the slip's bold weights would fall back to faux/thin
// text (and html2canvas can capture before a font arrives). The slip registers its own
// weights under a separate family name — the rest of the app is unaffected — and the PDF
// waits for them. latin-ext carries the ₱ sign.
// They are declared as @font-face rules in a <style> element, not via the FontFace API:
// html2canvas lays the slip out in a cloned document, which copies <style> elements but not
// FontFace objects — the clone would measure text in a fallback font and the capture would
// draw it in Poppins, pushing right-aligned amounts out of their boxes.
const SLIP_FONT = 'Payslip Poppins';
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const FONT_FILES = { 400: [latin400, ext400], 500: [latin500, ext500], 600: [latin600, ext600], 700: [latin700, ext700], 800: [latin800, ext800] };

let fontsReady;
const loadPayslipFonts = () => {
  if (!fontsReady) {
    const face = (weight, url, range) =>
      `@font-face{font-family:'${SLIP_FONT}';font-style:normal;font-weight:${weight};font-display:block;src:url(${url}) format('woff2');unicode-range:${range};}`;
    const style = document.createElement('style');
    style.setAttribute('data-payslip-fonts', '');
    style.textContent = Object.entries(FONT_FILES)
      .flatMap(([weight, [latin, ext]]) => [face(weight, latin, LATIN), face(weight, ext, LATIN_EXT)])
      .join('\n');
    document.head.appendChild(style);
    // 'A₱' pulls in both the latin and the latin-ext (peso sign) file of each weight.
    fontsReady = Promise.all(Object.keys(FONT_FILES).map((weight) =>
      document.fonts.load(`${weight} 16px '${SLIP_FONT}'`, 'A₱').catch(() => null)));
  }
  return fontsReady;
};
if (typeof document !== 'undefined' && document.fonts) loadPayslipFonts();

// The PDF page is the printable area of A4 landscape (A4 minus a 0.25in printer margin per
// side), not the full sheet. Print dialogs that default to "Fit to printable area" (e.g. Edge,
// which ignores the PDF's PrintScaling) then print it at 100% instead of shrinking a full-bleed
// A4 page to ~94%; "Actual size" centres it on the sheet. One slip per third of the page.
const PAGE_W_IN = 11.69 - 0.5, PAGE_H_IN = 8.27 - 0.5;
const SLIP_W_IN = 3.5, SLIP_H_IN = 7.6;
export const SLIP_WIDTH = 600;
export const SLIP_HEIGHT = Math.round((SLIP_WIDTH * SLIP_H_IN) / SLIP_W_IN);

// Lines, tints and grey text are dark enough to survive a printer's "Black and White" mode
// (which converts the colours to grey) — lighter values print as near-white and vanish.
const C = {
  maroon: '#6d2323',
  maroonDeep: '#561b1b',
  gold: '#e6c682',
  goldText: '#f0cf86',
  tint: '#f5eaea',
  line: '#d6c0c0',
  rowLine: '#e3d2d2',
  ink: '#1a1a1a',
  muted: '#6e6262',
  faint: '#a39494',
};
const F = `font-family:'${SLIP_FONT}',Poppins,sans-serif;`;

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Deduction cells keep the stored precision; totals and quincenas always show centavos.
const money = (v) => { const n = parseFloat(v); return !isNaN(n) && n !== 0 ? `&#8369;${n.toLocaleString('en-US')}` : ''; };
const money2 = (v) => { const n = parseFloat(v); return !isNaN(n) && n !== 0 ? `&#8369;${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''; };

export const formatSlipPeriod = (emp) => {
  if (!emp?.startDate || !emp?.endDate) return '';
  const s = new Date(emp.startDate), e = new Date(emp.endDate);
  return `${s.toLocaleString('en-US', { month: 'long' }).toUpperCase()} ${s.getDate()}–${e.getDate()}, ${e.getFullYear()}`;
};

// "SURNAME, FIRSTNAME JR. MIDDLE" — the middle name is shown as registered (full name or
// initial; a bare initial gets its period). Falls back to the stored "Last, First Middle" name.
export const formatSlipName = (emp) => {
  const last = (emp?.personLastName || '').trim();
  const first = (emp?.personFirstName || '').trim();
  if (!last && !first) return (emp?.name || '').toUpperCase();
  const ext = (emp?.personNameExtension || '').trim();
  const rawMiddle = (emp?.personMiddleName || '').trim();
  const middle = rawMiddle.replace(/\./g, '').length === 1 ? `${rawMiddle.replace(/\./g, '')}.` : rawMiddle;
  const given = [first, ext, middle].filter(Boolean).join(' ');
  return [last, given].filter(Boolean).join(', ').toUpperCase();
};

// "SAN JOSE, DHANI IGNACIO - FEBRUARY 1-28, 2026 PAYSLIP.pdf" — for downloads and e-mail attachments.
export const payslipFileName = (emp) => {
  const period = formatSlipPeriod(emp).replace(/–/g, '-');
  const base = [formatSlipName(emp) || 'EMPLOYEE', period].filter(Boolean).join(' - ');
  return `${base} PAYSLIP.pdf`.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '');
};

// Deduction groups, each listed in its approved order (read left to right, two per row).
// The groups are stacked full width so every deduction fits on one line at a readable print
// size. GSIS loans stay in the GSIS group. GSIS Housing Loan is the payroll's REL; LBP Loan
// is landbankSalaryLoan.
const DEDUCTION_GROUPS = [
  ['Government &amp; Tax', [
    ['Withholding Tax', 'withholdingTax'], ['PhilHealth', 'PhilHealthContribution'], ['Pag-IBIG', 'pagibigFundCont'],
    ['SSS', 'sss'], ['ECC', 'ecc'], ['To Be Refunded', 'toBeRefunded'], ['FEU', 'feu'], ['Pag-IBIG MPL', 'multiPurpLoan'],
    ['Pag-IBIG Calamity Loan', 'pagibigCalLoan'], ['Pag-IBIG Others', 'pagibigOthers'],
  ]],
  ['GSIS Loans', [
    ['GSIS Salary Loan', 'gsisSalaryLoan'], ['GSIS Policy Loan', 'gsisPolicyLoan'], ['GSIS Housing Loan', 'rel'],
    ['GSIS Arrears', 'gsisArrears'], ['GFAL', 'gfal'], ['CPL', 'cpl'], ['MPL', 'mpl'], ['MPL Lite', 'mplLite'],
    ['Emergency Loan', 'emergencyLoan'], ['EAL', 'eal'], ['GSL (Solar)', 'gsl'], ['GBK (Bicycle)', 'gbk'],
    ['GSIS Others', 'gsisOthers'],
  ]],
  ['Other Deductions', [
    ['Life & Retirement', 'personalLifeRetIns'], ['PhilHealth Diff', 'philhealthDiff'], ['Pag-IBIG 2', 'pagibig2'],
    ['LBP Loan', 'landbankSalaryLoan'], ['MTSLAI', 'mtslai'], ['ESLAI', 'eslai'], ['ABS', 'abs'], ['ELA', 'ela'],
    ['EARIST Coop', 'earistCreditCoop'], ['Liquidating Cash', 'liquidatingCash'],
    ['MTSLA Salary Loan', 'mtslaSalaryLoan'],
  ]],
];

const deductionValue = (emp, key) => (key === 'abs' ? (money(emp.abs) || 'Deducted from VL') : money(emp[key]));

const sectionTitle = (t) =>
  `<div style="display:flex;align-items:center;gap:10px;margin-bottom:11px;"><span style="font-size:12px;font-weight:800;letter-spacing:0.16em;text-transform:uppercase;color:${C.maroonDeep};white-space:nowrap;${F}">${t}</span><span style="flex:1;height:1px;background:${C.line};"></span></div>`;

const tinyLabel = (t, color = C.muted) =>
  `<div style="font-size:10.5px;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:${color};${F}">${t}</div>`;

const netPayBar = (amount) =>
  `<div style="display:flex;align-items:center;justify-content:space-between;background:${C.maroon};padding:14px 26px;">
    <span style="font-size:14px;font-weight:800;letter-spacing:0.3em;color:${C.goldText};${F}">NET PAY</span>
    <span style="font-size:34px;font-weight:800;color:#fff;line-height:1.1;${F}">${money2(amount) || '&mdash;'}</span>
  </div>`;

const valueSpan = (val, { size = 11.5, color = C.maroon } = {}) =>
  `<span style="font-size:${size}px;font-weight:800;text-align:right;white-space:nowrap;color:${val ? color : C.faint};${F}">${val || '&mdash;'}</span>`;

// The slip has a fixed height (it fills its third of the page), so sections are flex
// items: `grow` sections share the spare height (their rows get taller) and spacers keep
// some air between the rest.
const section = (html, grow = 0) => `<div style="flex:${grow} 1 auto;display:flex;flex-direction:column;">${html}</div>`;
const spacer = '<div style="flex:1 1 0;min-height:12px;"></div>';
const box = (html, grow = false) => `<div style="border:1px solid ${C.line};border-radius:8px;overflow:hidden;${grow ? 'flex:1;display:flex;flex-direction:column;' : ''}">${html}</div>`;
const rowLine = (i, count) => (i < count - 1 ? `border-bottom:1px solid ${C.rowLine};` : '');

// ─── Shared body pieces ────────────────────────────────────────────────────────
const employeeInfo = (emp, extra = '') => section(`${sectionTitle('Employee Information')}
    <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:16px;">
      <div style="min-width:0;">${tinyLabel('Name')}<div style="font-size:22px;font-weight:800;color:${C.ink};line-height:1.25;${F}">${escapeHtml(formatSlipName(emp)) || '&mdash;'}</div></div>
      <div style="text-align:right;flex-shrink:0;">${tinyLabel('Employee No.')}<div style="font-size:22px;font-weight:800;line-height:1.25;letter-spacing:0.04em;color:${C.maroon};${F}">${emp.employeeNumber ? escapeHtml(emp.employeeNumber) : '&mdash;'}</div></div>
    </div>${extra}`);

// [first label, first amount] | Total Deductions, then the Net Pay bar.
const summaryBox = (firstLabel, firstAmount, totalDeductions, net) => section(box(`
      <div style="display:grid;grid-template-columns:1fr 1fr;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:13px 26px 13px 16px;border-right:1px solid ${C.line};">${tinyLabel(firstLabel)}<span style="font-size:18px;font-weight:800;color:${C.ink};${F}">${money2(firstAmount) || '&mdash;'}</span></div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:13px 26px 13px 16px;">${tinyLabel('Total Deductions')}<span style="font-size:18px;font-weight:800;color:${C.maroon};${F}">${money2(totalDeductions) || '&mdash;'}</span></div>
      </div>
      ${netPayBar(net)}`));

// ─── Regular body ──────────────────────────────────────────────────────────────
const regularBody = (emp) => {
  const net = (parseFloat(emp.netSalary) || 0) - (parseFloat(emp.totalDeductions) || 0);

  const cell = ([label, key], i) => {
    const val = deductionValue(emp, key);
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 14px;${i % 2 === 0 ? `border-right:1px solid ${C.line};` : ''}"><span style="font-size:14px;line-height:1.25;white-space:nowrap;font-weight:${val ? 600 : 500};color:${val ? C.ink : C.muted};${F}">${label}</span>${valueSpan(val, { size: 15 })}</div>`;
  };
  const group = ([title, items], gi) => {
    const pairs = [];
    for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2));
    return `<div style="padding:8px 14px;background:${C.tint};${gi > 0 ? `border-top:1px solid ${C.line};` : ''}border-bottom:1px solid ${C.line};font-size:11.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${C.maroon};${F}">${title}</div>
      ${pairs.map((pair, ri) => `<div style="flex:1;display:grid;grid-template-columns:1fr 1fr;${rowLine(ri, pairs.length)}">${pair.map(cell).join('')}</div>`).join('')}`;
  };
  const deductions = section(`${sectionTitle('Deductions Breakdown')}${box(DEDUCTION_GROUPS.map(group).join(''), true)}`, 4);

  const payment = section(`${sectionTitle('Payment Breakdown')}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">${[['1st Quincena', emp.pay1st], ['2nd Quincena', emp.pay2nd]].map(([lbl, val]) => `<div style="background:${C.tint};border-radius:6px;padding:11px 16px;">${tinyLabel(lbl, C.maroon)}<div style="font-size:18px;font-weight:800;color:${C.ink};margin-top:2px;${F}">${money2(val) || '&mdash;'}</div></div>`).join('')}</div>`);

  return [employeeInfo(emp), deductions, summaryBox('Net Salary', emp.netSalary, emp.totalDeductions, net), payment].join(spacer);
};

// ─── Job Order body ────────────────────────────────────────────────────────────
// JO slips show only what the JO payroll computes — no remittance/loan breakdown — in the
// same pieces as the regular slip. It has about half the content, so it is only as tall as
// that content (no fixed slip height) — sections keep a fixed gap, no stretched empty space.
const jobOrderBody = (emp) => {
  const jo = getJobOrderFigures(emp);
  const gap = '<div style="flex-shrink:0;height:22px;"></div>';

  const days = `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;padding:11px 16px;background:${C.tint};border-radius:6px;">${tinyLabel('Rendered Days', C.maroon)}<span style="font-size:18px;font-weight:800;color:${C.ink};${F}">${renderedDays(emp.rh) || '&mdash;'}</span></div>`;

  const dedRows = [
    ['Late / Undertime', money2(jo.lateUndertime)],
    ['SSS', money2(jo.sss)],
    ['Pag-IBIG', money2(jo.pagibig)],
    ['PhilHealth', money2(jo.philhealth)],
  ];
  const deductions = section(`${sectionTitle('Deductions Breakdown')}${box(dedRows.map(([lbl, val], i) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 26px 11px 16px;${rowLine(i, dedRows.length)}"><span style="font-size:15px;font-weight:${val ? 600 : 500};color:${val ? C.ink : C.muted};${F}">${lbl}</span>${valueSpan(val, { size: 16 })}</div>`).join(''))}`);

  return [employeeInfo(emp, days), deductions, summaryBox('Gross Amount', jo.gross, jo.totalDeductions, jo.net)].join(gap);
};

// ─── Full slip ─────────────────────────────────────────────────────────────────
// opts: { institutionLogo, hrisLogo, institutionName, institutionAddress, certifierName, certifierPosition }
export const buildPayslipHTML = (emp, opts = {}) => {
  const { institutionLogo, hrisLogo, institutionName, institutionAddress, certifierName, certifierPosition } = opts;
  const isJO = isJobOrderPayslip(emp);
  const title = isJO ? 'JOB ORDER PAYSLIP' : 'PAYSLIP';

  const logoImg = (src) => (src
    ? `<img src="${src}" crossorigin="anonymous" style="width:68px;height:68px;border-radius:50%;object-fit:cover;border:2px solid ${C.gold};flex-shrink:0;background:#fff;"/>`
    : `<div style="width:68px;height:68px;border-radius:50%;border:2px solid ${C.gold};background:rgba(255,255,255,0.12);flex-shrink:0;"></div>`);

  const header = `<div style="position:relative;overflow:hidden;flex-shrink:0;background:${C.maroon};padding:22px 26px 14px;">
    <div style="position:absolute;top:-80px;right:-70px;width:230px;height:230px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.10);"></div>
    <div style="position:absolute;top:-40px;right:-30px;width:150px;height:150px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.08);"></div>
    <div style="position:relative;display:flex;align-items:center;gap:14px;">${logoImg(institutionLogo)}<div style="flex:1;min-width:0;text-align:center;">
      <div style="font-size:11.5px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:${C.goldText};${F}">Republic of the Philippines</div>
      <div style="font-size:17px;font-weight:800;line-height:1.2;text-transform:uppercase;color:#fff;margin-top:2px;${F}">${escapeHtml(institutionName)}</div>
      <div style="font-size:12px;color:rgba(255,255,255,0.75);margin-top:3px;${F}">${escapeHtml(institutionAddress)}</div>
    </div>${logoImg(hrisLogo)}</div>
    <div style="position:relative;height:1px;background:rgba(255,255,255,0.18);margin:14px 0 11px;"></div>
    <div style="position:relative;display:flex;align-items:center;justify-content:space-between;">
      <span style="font-size:15px;font-weight:800;letter-spacing:0.32em;color:#fff;${F}">${title}</span>
      <span style="background:${C.gold};color:${C.maroonDeep};font-size:12px;font-weight:800;letter-spacing:0.12em;padding:6px 18px;border-radius:999px;${F}">${formatSlipPeriod(emp) || '&mdash;'}</span>
    </div>
  </div>`;

  const footer = `<div style="padding-top:14px;border-top:1.5px dashed ${C.line};text-align:center;">
      <div style="font-size:11px;font-weight:700;letter-spacing:0.2em;text-transform:uppercase;color:${C.maroon};${F}">Certified Correct</div>
      <div style="width:300px;margin:36px auto 0;border-top:1.5px solid ${C.ink};"></div>
      <div style="font-size:15.5px;font-weight:800;text-transform:uppercase;color:${C.ink};margin-top:6px;${F}">${escapeHtml(certifierName)}</div>
      <div style="font-size:12px;color:${C.maroon};${F}">${escapeHtml(certifierPosition)}</div>
    </div>`;

  // Watermark is centred by flex layout (not transform) so html2canvas places it correctly.
  const watermark = hrisLogo
    ? `<div style="position:absolute;top:0;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;pointer-events:none;"><img src="${hrisLogo}" crossorigin="anonymous" style="width:85%;opacity:0.06;"/></div>`
    : '';

  return `<div style="width:${SLIP_WIDTH}px;${isJO ? '' : `min-height:${SLIP_HEIGHT}px;`}box-sizing:border-box;display:flex;flex-direction:column;background:#fff;${F}">${header}<div style="position:relative;flex:1;display:flex;flex-direction:column;padding:24px 24px 26px;">${watermark}<div style="position:relative;flex:1;display:flex;flex-direction:column;">${isJO ? jobOrderBody(emp) : regularBody(emp)}${isJO ? '<div style="height:30px;"></div>' : spacer}${footer}</div></div></div>`;
};

// ─── On-screen preview ─────────────────────────────────────────────────────────
const PREVIEW_ZOOM = 0.58; // largest preview scale
const MIN_PREVIEW_ZOOM = 0.3; // below this the panel just scrolls
const PREVIEW_CHROME = 72; // panel padding + month badge above each slip

const scrollParentOf = (el) => {
  for (let p = el?.parentElement; p && p !== document.body; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'auto' || overflowY === 'scroll') return p;
  }
  return null;
};

// A slip is tall (it fills a third of the page), so the preview shrinks to the visible
// panel height — the whole slip, down to the signatory, stays in view at any browser zoom.
const useFitZoom = (ref) => {
  const [zoom, setZoom] = useState(PREVIEW_ZOOM);
  useLayoutEffect(() => {
    const host = scrollParentOf(ref.current);
    if (!host) return undefined;
    const fit = () => {
      const z = (host.clientHeight - PREVIEW_CHROME) / SLIP_HEIGHT;
      setZoom(Math.max(MIN_PREVIEW_ZOOM, Math.min(PREVIEW_ZOOM, z)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    return () => ro.disconnect();
  }, [ref]);
  return zoom;
};

const PayslipPreview = ({ emp, opts, zoom, onClick }) => (
  <Tooltip title="Click to enlarge" placement="top" arrow>
    <Box
      onClick={onClick}
      sx={{
        zoom, width: SLIP_WIDTH, borderRadius: '12px', overflow: 'hidden', cursor: 'zoom-in',
        boxShadow: '0 6px 24px rgba(109,35,35,0.12)', transition: 'box-shadow 0.18s ease',
        '&:hover': { boxShadow: '0 10px 32px rgba(109,35,35,0.28)' },
      }}
      dangerouslySetInnerHTML={{ __html: buildPayslipHTML(emp, opts) }}
    />
  </Tooltip>
);

// Full-size view of one slip — the overview shrinks slips to fit, this is for reading them.
const EnlargedPayslip = ({ emp, opts, onClose }) => {
  const zoom = Math.min(1, (window.innerWidth - 32) / SLIP_WIDTH);
  return (
    <Dialog open={!!emp} onClose={onClose} scroll="body" maxWidth={false}
      PaperProps={{ sx: { bgcolor: 'transparent', boxShadow: 'none', m: 2, overflow: 'visible', position: 'relative' } }}>
      {emp && (
        <>
          <IconButton onClick={onClose} size="small" aria-label="Close"
            sx={{ position: 'absolute', top: 8, right: 8, zIndex: 1, bgcolor: 'rgba(255,255,255,0.18)', color: '#fff', '&:hover': { bgcolor: 'rgba(255,255,255,0.3)' } }}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
          <Box sx={{ zoom, width: SLIP_WIDTH, borderRadius: '12px', overflow: 'hidden' }}
            dangerouslySetInnerHTML={{ __html: buildPayslipHTML(emp, opts) }} />
        </>
      )}
    </Dialog>
  );
};

const PayslipNoData = ({ label, zoom }) => (
  <Box sx={{ width: SLIP_WIDTH * zoom, minHeight: SLIP_HEIGHT * zoom, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 0.5 }}>
    <Box sx={{ width: 24, height: 2, borderRadius: 1, bgcolor: C.gold, mb: 0.5 }} />
    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: C.maroon }}>No Data</Typography>
    <Typography sx={{ fontSize: '0.65rem', color: C.muted }}>for {label}</Typography>
  </Box>
);

// Selected month + the 2 prior months side by side, as they appear on the PDF page.
// slots: [{ label, payroll }] — selected month first.
export const ThreeMonthPayslipDisplay = ({ slots, slipOpts }) => {
  const ref = useRef(null);
  const zoom = useFitZoom(ref);
  const [enlarged, setEnlarged] = useState(null);
  return (
    <Box ref={ref} sx={{ bgcolor: '#faf7f7', p: 2, minHeight: '100%', display: 'flex', flexDirection: 'row', gap: 2.5, alignItems: 'flex-start', justifyContent: 'center', minWidth: 'max-content', width: '100%' }}>
      {slots.map((slot, idx) => (
        <React.Fragment key={idx}>
          {/* Dashed cut / fold line between slips, as on the printed page */}
          {idx > 0 && <Box aria-hidden sx={{ alignSelf: 'stretch', flexShrink: 0, borderLeft: '1.5px dashed rgba(109,35,35,0.3)' }} />}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, flexShrink: 0 }}>
            <Box sx={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75,
              px: 1.5, py: 0.5, borderRadius: '6px',
              bgcolor: idx === 0 ? C.maroon : 'rgba(109,35,35,0.12)',
              border: `1px solid ${idx === 0 ? C.maroon : 'rgba(109,35,35,0.14)'}`,
              alignSelf: 'stretch',
            }}>
              <Typography sx={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.06em', color: idx === 0 ? '#fff' : C.maroon, textTransform: 'uppercase' }}>
                {idx === 0 ? '● ' : ''}{slot.label}
                {idx === 0 ? ' (Selected)' : idx === 1 ? ' — 1 month prior' : ' — 2 months prior'}
              </Typography>
            </Box>
            {slot.payroll
              ? <PayslipPreview emp={slot.payroll} opts={slipOpts} zoom={zoom} onClick={() => setEnlarged(slot.payroll)} />
              : <PayslipNoData label={slot.label} zoom={zoom} />}
          </Box>
        </React.Fragment>
      ))}
      <EnlargedPayslip emp={enlarged} opts={slipOpts} onClose={() => setEnlarged(null)} />
    </Box>
  );
};

// ─── 3-up landscape PDF ────────────────────────────────────────────────────────
const waitForImages = (root) =>
  Promise.all([...root.querySelectorAll('img')].map((img) => (img.complete
    ? Promise.resolve()
    : new Promise((r) => { img.onload = r; img.onerror = r; setTimeout(r, 8000); }))));

// records: [{ label, payroll }] — selected month first, then the 2 prior months.
export const generatePayslipPDF = async (records, opts) => {
  const hosts = records.map(({ payroll }) => {
    if (!payroll) return null;
    const div = document.createElement('div');
    div.style.cssText = `position:absolute;left:-10000px;top:0;width:${SLIP_WIDTH}px;background:#fff;`;
    div.innerHTML = buildPayslipHTML(payroll, opts);
    document.body.appendChild(div);
    return div;
  });
  let canvases;
  try {
    await Promise.all([loadPayslipFonts(), ...hosts.filter(Boolean).map(waitForImages)]);
    canvases = await Promise.all(hosts.map((h) => (h
      ? html2canvas(h.firstElementChild, { scale: 2.5, useCORS: true, allowTaint: true, logging: false, backgroundColor: '#ffffff', imageTimeout: 15000 })
      : null)));
  } finally {
    hosts.forEach((h) => h && h.remove());
  }

  // Three equal columns separated by dashed cut / fold lines; each slip is centred in its column.
  const pdf = new jsPDF({ orientation: 'l', unit: 'in', format: [PAGE_W_IN, PAGE_H_IN] });
  pdf.viewerPreferences({ PrintScaling: 'None' }); // print dialogs default to Actual size (100%)
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
  const colW = pw / 3;
  const y0 = (ph - SLIP_H_IN) / 2;

  pdf.setDrawColor(185, 172, 172);
  pdf.setLineWidth(0.01);
  pdf.setLineDashPattern([0.08, 0.06], 0);
  [1, 2].forEach((n) => pdf.line(colW * n, 0.04, colW * n, ph - 0.04));
  pdf.setLineDashPattern([], 0);

  canvases.forEach((c, i) => {
    const x = colW * i + (colW - SLIP_W_IN) / 2;
    if (c) {
      // Slips render at SLIP_HEIGHT; if content ever runs longer, shrink it to fit the slot.
      let w = SLIP_W_IN, h = (SLIP_W_IN * c.height) / c.width;
      if (h > SLIP_H_IN) { w = (w * SLIP_H_IN) / h; h = SLIP_H_IN; }
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', x + (SLIP_W_IN - w) / 2, y0, w, h);
      return;
    }
    const cx = colW * i + colW / 2, cy = ph / 2;
    pdf.setDrawColor(230, 198, 130);
    pdf.setLineWidth(0.015);
    pdf.line(cx - 0.12, cy - 0.17, cx + 0.12, cy - 0.17);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(109, 35, 35);
    pdf.text('No Data', cx, cy, { align: 'center' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(5.5);
    pdf.setTextColor(140, 128, 128);
    pdf.text(`for ${records[i].label}`, cx, cy + 0.12, { align: 'center' });
  });
  return pdf;
};
