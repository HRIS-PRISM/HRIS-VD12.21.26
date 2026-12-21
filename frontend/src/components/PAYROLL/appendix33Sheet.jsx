import React, { useEffect, useRef, useState } from 'react';
import { Tooltip } from '@mui/material';

// Shared by Payroll Processing and Payroll Processed: both draw the payroll as
// the printed EARIST Appendix 33 workbook from these definitions.

/** localStorage key for the custom order of the sheet tabs (shared by both pages). */
export const SHEET_TAB_ORDER_KEY = 'payroll.appendix33.tabOrder';

// ─── Appendix 33 layout ───────────────────────────────────────────────────────
// One definition of the printed EARIST Appendix 33 sheets (WTAX / PAY / DEDS):
// same headings, groups and column order as the Excel template
// (backend/templates/EARIST_Appendix33.xlsm). The on-screen sheet views and the
// Edit dialog are both drawn from it, so what HR sees here is what prints.
//
// Column fields:
//   label  heading text as printed on the sheet
//   field  payroll row key the cell shows / edits (omit for derived cells)
//   get    (row, ctx) => number for derived cells, ctx = { rate, serial }
//   int    whole number, not money
//   locked never editable here (set elsewhere in the system)
// A `group` entry is a merged heading over its `cols`; anything else spans both
// header rows, exactly like the template.
export const toNum = (v) => {
  const n = Number.parseFloat(String(v ?? 0).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// Sheet geometry mirrors the template (see backend/services/payrollTemplate/appendix33Map.js):
//   headerRow  first of the three header rows
//   firstRow   first employee row
//   groupRows  how many header rows a merged group heading spans (the rest hold its sub-headings)
//   widths     template column widths, in Excel characters, from column B onwards
// Column `f` is the template formula for that cell on Excel row r, shown in the formula bar.
export const APPENDIX33_SHEETS = {
  WTAX: {
    sheet: 'WTAX',
    title: 'Withholding Tax / Late & Absences',
    headerRow: 4,
    firstRow: 8,
    groupRows: 2,
    widths: [8, 31, 21, 14, 12, 14, 9, 12, 9, 12, 9, 12, 12],
    items: [
      { label: 'WTAX', field: 'withholdingTax' },
      {
        label: 'LWOP (Calendar Days)',
        key: 'lwopRate',
        get: (row, ctx) => ctx.rate,
        hint: 'Daily rate: gross ÷ calendar days of the month',
        noTotal: true,
        f: (r) => `=PAY!I${r + 13}/31`,
      },
      {
        group: 'LATE/ABSENCES',
        cols: [
          { label: 'Day/s', key: 'lwopDaysCount', get: () => 0, int: true, hint: 'The system records absences as hours and minutes' },
          { label: 'Rate', key: 'dayRate', get: () => 0, f: (r) => `=ROUND(G${r}*H${r},2)` },
          { label: 'Hour/s', field: 'h', int: true },
          { label: 'Rate', key: 'hourRate', get: (row, ctx) => (ctx.rate / 8) * toNum(row.h), f: (r) => `=ROUND(G${r}/8*J${r},2)` },
          { label: 'Minute/s', field: 'm', int: true },
          { label: 'Rate', key: 'minuteRate', get: (row, ctx) => (ctx.rate / 8 / 60) * toNum(row.m), f: (r) => `=ROUND(G${r}/8/60*L${r},2)` },
          { label: 'Total', field: 'abs', strong: true, f: (r) => `=I${r}+K${r}+M${r}` },
        ],
      },
    ],
  },
  PAY: {
    sheet: 'PAY',
    title: 'Payroll',
    headerRow: 17,
    firstRow: 21,
    groupRows: 1,
    widths: [6, 24, 12, 9, 13, 8, 9, 13, 11, 13, 11, 11, 10, 10, 11, 15, 13, 12, 12, 4, 14, 10, 11, 10],
    items: [
      {
        group: 'COMPENSATIONS',
        cols: [
          { label: 'NBC 597 (2nd Tranche)', field: 'rateNbc594', locked: true, hint: 'Comes from the salary grade' },
          { label: "Diff'l", field: 'nbcDiffl597' },
          { label: 'Step Increment', field: 'increment' },
          { label: 'Gross Amount Earned', field: 'grossSalary', strong: true, f: (r) => `=SUM(F${r}:H${r})` },
          { label: 'ABS.', field: 'abs', f: (r) => `=WTAX!N${r - 13}` },
          {
            label: 'Net Salary after Abs.',
            key: 'salaryAfterAbs',
            get: (row) => toNum(row.grossSalary) - toNum(row.abs),
            strong: true,
            f: (r) => `=ROUND(I${r}-J${r},2)`,
          },
        ],
      },
      {
        group: 'D E D U C T I O N S',
        cols: [
          { label: 'WTAX', field: 'withholdingTax', f: (r) => `=WTAX!F${r - 13}` },
          { label: 'TOTAL GSIS', field: 'totalGsisDeds', f: (r) => `=DEDS!T${r - 1}` },
          { label: 'TOTAL PAG-IBIG', field: 'totalPagibigDeds', f: (r) => `=DEDS!Z${r - 1}` },
          { label: 'PHILHEALTH', field: 'PhilHealthContribution', f: (r) => `=DEDS!AA${r - 1}` },
          { label: 'TOTAL OTHER', field: 'totalOtherDeds', f: (r) => `=DEDS!AG${r - 1}` },
          { label: 'Total Deductions', field: 'totalDeductions', strong: true, f: (r) => `=ROUND(SUM(L${r}:P${r}),2)` },
        ],
      },
      { label: 'Net Amount Due', field: 'netAmountDue', locked: true, strong: true, f: (r) => `=K${r}-Q${r}` },
      { label: '1ST PAY', field: 'pay1st', f: (r) => `=ROUND(R${r}/2,0)` },
      { label: '2ND PAY', field: 'pay2nd', f: (r) => `=R${r}-S${r}` },
      { label: 'No.', key: 'serialNo', get: (row, ctx) => ctx.serial, int: true, noTotal: true, f: (r) => `=B${r}` },
      {
        group: 'GOVERNMENT SHARE',
        cols: [
          { label: 'RT. INS.', field: 'rtIns', f: (r) => `=ROUND(I${r}*0.12,2)` },
          { label: 'EC', field: 'ec', constant: true },
          { label: 'PHILHEALTH', field: 'PhilHealthContribution', f: (r) => `=MIN((I${r}*0.05)-DEDS!AA${r - 1},2500)` },
          { label: 'PAG-IBIG', field: 'pagibigFundCont', constant: true },
        ],
      },
    ],
  },
  DEDUCTIONS: {
    sheet: 'DEDS',
    title: 'Deductions Summary',
    headerRow: 16,
    firstRow: 20,
    groupRows: 1,
    widths: [6, 24, 12, 9, 10, 11, 10, 10, 10, 10, 10, 12, 10, 11, 10, 10, 10, 10, 11, 11, 10, 10, 9, 9, 11, 11, 13, 10, 11, 9, 11, 11, 13],
    items: [
      { label: 'WTAX', field: 'withholdingTax', f: (r) => `=PAY!L${r + 1}` },
      {
        group: 'GSIS',
        cols: [
          { label: 'PERSONAL LIFE INS.', field: 'personalLifeRetIns', f: (r) => `=ROUND(PAY!I${r + 1}*0.09,2)` },
          { label: 'GSIS ARREARS', field: 'gsisArrears' },
          { label: 'SAL. LOAN', field: 'gsisSalaryLoan' },
          { label: 'POLICY LOAN', field: 'gsisPolicyLoan' },
          { label: 'GFAL', field: 'gfal', hint: 'GSIS Financial Assistance Loan' },
          { label: 'CPL', field: 'cpl', hint: 'Computer Loan' },
          { label: 'MPL', field: 'mpl', hint: 'GSIS Multi-Purpose Loan' },
          { label: 'MPL LITE', field: 'mplLite', hint: 'GSIS Multi-Purpose Loan Lite' },
          { label: 'EMERGENCY LOAN (ELA)', field: 'emergencyLoan' },
          { label: 'HOUSING LOAN', field: 'rel' },
          { label: 'GSL', field: 'gsl', hint: 'GSIS Solar Loan' },
          { label: 'GBK', field: 'gbk', hint: 'GSIS Bicycle Loan' },
          { label: 'OTHERS', field: 'gsisOthers' },
          { label: 'TOTAL GSIS DEDS.', field: 'totalGsisDeds', strong: true, f: (r) => `=SUM(G${r}:S${r})` },
        ],
      },
      {
        group: 'PAG-IBIG',
        cols: [
          { label: 'PAG-IBIG CONTRI', field: 'pagibigFundCont' },
          { label: 'PAG-IBIG 2', field: 'pagibig2' },
          { label: 'MPL', field: 'multiPurpLoan' },
          { label: 'CAL. LOAN', field: 'pagibigCalLoan', hint: 'Pag-IBIG Calamity Loan' },
          { label: 'OTHERS', field: 'pagibigOthers' },
          { label: 'TOTAL PAG-IBIG DEDS.', field: 'totalPagibigDeds', strong: true, f: (r) => `=SUM(U${r}:Y${r})` },
        ],
      },
      {
        label: 'PHILHEALTH',
        field: 'PhilHealthContribution',
        f: (r) => `=MIN(ROUNDDOWN(PAY!I${r + 1}*0.05/2,2),2500)`,
      },
      {
        group: 'OTHER DEDUCTIONS',
        cols: [
          { label: 'LANDBANK SAL. LOAN', field: 'landbankSalaryLoan' },
          { label: 'EARIST CREDIT COOP', field: 'earistCreditCoop' },
          { label: 'FEU', field: 'feu' },
          { label: 'MTSLA SAL. LOAN', field: 'mtslaSalaryLoan' },
          { label: 'OTHERS (DISALLOWANCE/UNLIQ. CA/ETC.)', field: 'liquidatingCash' },
          { label: 'TOTAL OTHER DEDS.', field: 'totalOtherDeds', strong: true, f: (r) => `=SUM(AB${r}:AF${r})` },
        ],
      },
      {
        label: 'TOTAL DEDUCTIONS',
        field: 'totalDeductions',
        strong: true,
        f: (r) => `=SUM(F${r},T${r},Z${r},AA${r},AG${r})`,
      },
    ],
  },
};

/** Flat list of a sheet's data columns, in printed order. */
export const appendixColumns = (sheetDef) =>
  sheetDef.items.flatMap((item) => (item.group ? item.cols : [item]));

/** Excel column letter for a 0-based index (0 → A, 26 → AA). */
export const excelColLetter = (index) => {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

/** Template column width (Excel characters) to screen pixels, as Excel does at 100% zoom. */
export const excelWidthPx = (chars) => Math.round(chars * 9.5 + 10);

// ── FULL VIEW: every Appendix 33 column on one sheet ──────────────────────────
// Laid out like the PAY sheet, with ABS. opened up into the WTAX late/absence
// columns and the deduction totals opened up into the DEDS breakdown. Each
// column keeps its template source, so the formula bar shows e.g. =DEDS!I20.
const fromSheet = (viewKey, col, extra = {}) => {
  const def = APPENDIX33_SHEETS[viewKey];
  const i = appendixColumns(def).indexOf(col);
  const letter = excelColLetter(5 + i); // data columns start at F
  return {
    ...col,
    ...extra,
    w: def.widths[4 + i],
    srcSheet: viewKey,
    origin: col,
    input: !col.f && !col.constant,
    f: (r, serial) => `=${def.sheet}!${letter}${def.firstRow + serial - 1}`,
  };
};
const sheetCol = (viewKey, label, nth = 0) =>
  appendixColumns(APPENDIX33_SHEETS[viewKey]).filter((c) => c.label === label)[nth];
const sheetGroup = (viewKey, group) =>
  APPENDIX33_SHEETS[viewKey].items
    .find((item) => item.group === group)
    .cols.map((c) => fromSheet(viewKey, c));

export const FULL_SHEET = (() => {
  const items = [
    {
      group: 'COMPENSATIONS',
      cols: ['NBC 597 (2nd Tranche)', "Diff'l", 'Step Increment', 'Gross Amount Earned'].map((l) =>
        fromSheet('PAY', sheetCol('PAY', l)),
      ),
    },
    {
      group: 'LATE/ABSENCES',
      cols: [
        fromSheet('WTAX', sheetCol('WTAX', 'LWOP (Calendar Days)'), { label: 'LWOP Rate / Day' }),
        fromSheet('WTAX', sheetCol('WTAX', 'Day/s')),
        fromSheet('WTAX', sheetCol('WTAX', 'Rate', 0)),
        fromSheet('WTAX', sheetCol('WTAX', 'Hour/s')),
        fromSheet('WTAX', sheetCol('WTAX', 'Rate', 1)),
        fromSheet('WTAX', sheetCol('WTAX', 'Minute/s')),
        fromSheet('WTAX', sheetCol('WTAX', 'Rate', 2)),
        fromSheet('PAY', sheetCol('PAY', 'ABS.')),
      ],
    },
    fromSheet('PAY', sheetCol('PAY', 'Net Salary after Abs.')),
    fromSheet('DEDUCTIONS', sheetCol('DEDUCTIONS', 'WTAX')),
    { group: 'GSIS', cols: sheetGroup('DEDUCTIONS', 'GSIS') },
    { group: 'PAG-IBIG', cols: sheetGroup('DEDUCTIONS', 'PAG-IBIG') },
    fromSheet('DEDUCTIONS', sheetCol('DEDUCTIONS', 'PHILHEALTH')),
    { group: 'OTHER DEDUCTIONS', cols: sheetGroup('DEDUCTIONS', 'OTHER DEDUCTIONS') },
    fromSheet('DEDUCTIONS', sheetCol('DEDUCTIONS', 'TOTAL DEDUCTIONS')),
    fromSheet('PAY', sheetCol('PAY', 'Net Amount Due')),
    fromSheet('PAY', sheetCol('PAY', '1ST PAY')),
    fromSheet('PAY', sheetCol('PAY', '2ND PAY')),
    { group: 'GOVERNMENT SHARE', cols: sheetGroup('PAY', 'GOVERNMENT SHARE') },
  ];
  const def = {
    sheet: 'FULL',
    title: 'Full View',
    headerRow: 17,
    firstRow: 21,
    groupRows: 1,
    selectable: true,
    items,
  };
  def.widths = [6, 24, 12, 9, ...appendixColumns(def).map((c) => c.w ?? 10)];
  return def;
})();

/** Sheet definition behind a payroll view key. */
export const sheetDefFor = (viewKey) =>
  viewKey === 'FULL_VIEW' ? FULL_SHEET : APPENDIX33_SHEETS[viewKey];

/**
 * Cell text that ends in "…" when it does not fit; hovering then shows the
 * whole text in a tooltip. Text that fits shows no tooltip.
 */
export const OverflowTip = ({ text }) => {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const value = String(text ?? '');
  return (
    <Tooltip
      title={value.toUpperCase()}
      open={open}
      arrow
      placement="top"
      slotProps={{
        tooltip: {
          sx: {
            fontFamily: "'Times New Roman', Times, serif",
            fontSize: '12pt',
            fontWeight: 400,
            bgcolor: '#1f2937',
            px: 1.25,
            py: 0.75,
          },
        },
        arrow: { sx: { color: '#1f2937' } },
      }}
    >
      <span
        ref={ref}
        onMouseEnter={() => {
          const el = ref.current;
          if (el && el.scrollWidth > el.clientWidth) setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        style={{
          display: 'block',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {value}
      </span>
    </Tooltip>
  );
};

/** Column heading that shows its full text in a tooltip when the cell clips it. */
export const HeadTip = ({ text, hint }) => {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const value = String(text ?? '');
  const title = hint ? (
    <span>
      {value}
      <span style={{ display: 'block', fontWeight: 400, fontSize: '11pt' }}>{hint}</span>
    </span>
  ) : (
    value
  );
  const isClipped = () => {
    const el = ref.current;
    if (!el) return false;
    const cell = el.parentElement;
    return (
      el.scrollWidth > el.clientWidth ||
      el.scrollHeight > el.clientHeight ||
      (cell && (cell.scrollWidth > cell.clientWidth || cell.scrollHeight > cell.clientHeight))
    );
  };
  return (
    <Tooltip
      title={title}
      open={open}
      arrow
      placement="top"
      slotProps={{
        tooltip: {
          sx: {
            fontFamily: "'Times New Roman', Times, serif",
            fontSize: '12pt',
            fontWeight: 700,
            bgcolor: '#1f2937',
            px: 1.25,
            py: 0.75,
          },
        },
        arrow: { sx: { color: '#1f2937' } },
      }}
    >
      <span
        ref={ref}
        onMouseEnter={() => (hint || isClipped()) && setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        style={{ display: 'block', overflow: 'hidden', cursor: hint ? 'help' : undefined }}
      >
        {value}
      </span>
    </Tooltip>
  );
};

/** Sheet cell input: shows the formatted amount until clicked, then the raw value, like Excel. */
export const SheetEditInput = ({ name, value, display, align, label, numeric, onChange }) => {
  const ref = useRef(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (focused) ref.current?.select();
  }, [focused]);
  return (
    <input
      ref={ref}
      className="xl-input"
      name={name}
      value={(focused ? value : display) ?? ''}
      onChange={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      inputMode={numeric ? 'decimal' : undefined}
      autoComplete="off"
      aria-label={`${label} (new value)`}
      style={{ textAlign: align }}
    />
  );
};
