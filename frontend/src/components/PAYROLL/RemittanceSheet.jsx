import React, { useMemo } from 'react';
import { Box } from '@mui/material';
import {
  APPENDIX33_SHEETS,
  excelWidthPx,
  HeadTip,
  OverflowTip,
  toNum,
} from './appendix33Sheet';

// Remittance records drawn in the Appendix 33 DEDS layout (same headings, groups
// and column order as the printed sheet), limited to the deductions the
// remittance table owns. Everything Appendix 33 computes or takes from other
// modules (WTAX, Personal Life Ins., PhilHealth) is left out, and so are
// remittance fields the sheet has no column for (NBC 594, Increment, SSS, Pag-IBIG).

const XL = {
  font: "'Times New Roman', Times, serif",
  line: '#000',
  stripLine: '#c6c6c6',
  inputFill: '#dce6f2',
};
const ROW_H = 36;

/** Remittance fields that have a column on the Appendix 33 DEDS sheet. */
const OWNED = new Set([
  'gsisArrears', 'gsisSalaryLoan', 'gsisPolicyLoan', 'gfal', 'cpl', 'mpl', 'mplLite',
  'emergencyLoan', 'rel', 'gsl', 'gbk', 'gsisOthers',
  'pagibigFundCont', 'pagibig2', 'multiPurpLoan', 'pagibigCalLoan', 'pagibigOthers',
  'landbankSalaryLoan', 'earistCreditCoop', 'feu', 'mtslaSalaryLoan', 'liquidatingCash',
]);

/** Group heading → key of the total column that sums it. */
const GROUP_TOTAL = {
  GSIS: 'totalGsisDeds',
  'PAG-IBIG': 'totalPagibigDeds',
  'OTHER DEDUCTIONS': 'totalOtherDeds',
};

const formatAccounting = (value) => {
  const n = toNum(value);
  if (Math.abs(n) < 0.005) return '-';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/** DEDS groups reduced to the remittance-owned columns; totals are summed here. */
const buildGroups = () =>
  APPENDIX33_SHEETS.DEDUCTIONS.items
    .filter((item) => item.group)
    .map((item) => {
      const inputs = item.cols.filter((c) => OWNED.has(c.field));
      const totalCol = item.cols.find((c) => c.field === GROUP_TOTAL[item.group]);
      return { group: item.group, inputs, totalCol };
    })
    .filter((g) => g.inputs.length);

const sheetSx = {
  border: `1px solid ${XL.stripLine}`,
  bgcolor: '#fff',
  '& table, & table *': { fontFamily: `${XL.font} !important`, textTransform: 'uppercase' },
  '& table': {
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
    fontSize: '12pt',
    color: '#000',
  },
  '& td': { p: 0, boxSizing: 'border-box', overflow: 'hidden' },
  '& .xl-head': {
    borderRight: `1px solid ${XL.line}`,
    borderBottom: `1px solid ${XL.line}`,
    bgcolor: '#fff',
    fontWeight: 700,
    lineHeight: 1.15,
    textAlign: 'center',
    verticalAlign: 'middle',
    px: '3px',
    whiteSpace: 'normal',
    position: 'sticky',
    zIndex: 4,
  },
  '& .xl-head.top': { borderTop: `1px solid ${XL.line}` },
  '& .xl-cell': {
    borderRight: `1px solid ${XL.line}`,
    borderBottom: `1px solid ${XL.line}`,
    bgcolor: '#fff',
    px: '6px',
    whiteSpace: 'nowrap',
    verticalAlign: 'middle',
  },
  '& .xl-first': { borderLeft: `1px solid ${XL.line}` },
  '& .xl-num': { textAlign: 'right' },
  '& .xl-int': { textAlign: 'center' },
  '& .xl-bold': { fontWeight: 700 },
  '& .xl-row': { cursor: 'pointer' },
  '& .xl-row:hover .xl-cell:not(.xl-input)': { bgcolor: '#f5f9ff' },
  '& .xl-gap td': { border: 0, bgcolor: '#fff' },
  '& .xl-total .xl-cell': {
    borderTop: `1px solid ${XL.line}`,
    borderBottom: `3px double ${XL.line}`,
    fontWeight: 700,
  },
};

/**
 * @param rows        remittance records
 * @param getName     (employeeNumber) => display name
 * @param onOpen      (record) => void, called when a row is clicked
 * @param startSerial serial number of the first row (page offset)
 */
const RemittanceSheet = ({ rows, getName, onOpen, startSerial = 0 }) => {
  const groups = useMemo(buildGroups, []);

  const idWidths = [
    Math.max(excelWidthPx(6), 70),
    Math.max(excelWidthPx(24), 260),
    Math.max(excelWidthPx(12), 120),
  ];
  const inputWidth = 120;
  const totalWidth = 130;
  const columnCount = groups.reduce((n, g) => n + g.inputs.length + 1, 0);
  const tableWidth =
    idWidths.reduce((a, b) => a + b, 0) +
    groups.reduce((n, g) => n + g.inputs.length * inputWidth + totalWidth, 0) +
    totalWidth;

  const sumFields = (row, cols) => cols.reduce((acc, c) => acc + toNum(row[c.field]), 0);
  const groupTotal = (row, g) => sumFields(row, g.inputs);
  const grandTotal = (row) => groups.reduce((acc, g) => acc + groupTotal(row, g), 0);

  const H = [32, 56];
  return (
    <Box sx={sheetSx}>
      <Box sx={{ overflow: 'auto', maxHeight: '100%', position: 'relative' }}>
        <table style={{ width: tableWidth, minWidth: '100%' }}>
          <colgroup>
            {idWidths.map((w, i) => (
              <col key={`id${i}`} style={{ width: w }} />
            ))}
            {groups.map((g) => (
              <React.Fragment key={g.group}>
                {g.inputs.map((c) => (
                  <col key={c.field} style={{ width: inputWidth }} />
                ))}
                <col style={{ width: totalWidth }} />
              </React.Fragment>
            ))}
            <col style={{ width: totalWidth }} />
          </colgroup>
          <thead>
            <tr style={{ height: H[0] }}>
              {['Serial No.', 'Name', 'Employee No.'].map((label, i) => (
                <td
                  key={label}
                  rowSpan={2}
                  className={`xl-head top${i === 0 ? ' xl-first' : ''}`}
                  style={{ top: 0, ...(i < 2 ? { left: i === 0 ? 0 : idWidths[0], zIndex: 5 } : {}) }}
                >
                  {label}
                </td>
              ))}
              {groups.map((g) => (
                <td key={g.group} colSpan={g.inputs.length + 1} className="xl-head top" style={{ top: 0 }}>
                  {g.group}
                </td>
              ))}
              <td rowSpan={2} className="xl-head top" style={{ top: 0 }}>
                Total Deductions
              </td>
            </tr>
            <tr style={{ height: H[1] }}>
              {groups.map((g) => (
                <React.Fragment key={g.group}>
                  {g.inputs.map((c) => (
                    <td key={c.field} className="xl-head" style={{ top: H[0], background: XL.inputFill }}>
                      <HeadTip text={c.label} hint={c.hint} />
                    </td>
                  ))}
                  <td className="xl-head" style={{ top: H[0] }}>
                    <HeadTip text={g.totalCol?.label || `TOTAL ${g.group}`} />
                  </td>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.id} className="xl-row" style={{ height: ROW_H }} onClick={() => onOpen?.(row)}>
                <td
                  className="xl-cell xl-int xl-first"
                  style={{ position: 'sticky', left: 0, zIndex: 2 }}
                >
                  {startSerial + i + 1}
                </td>
                <td className="xl-cell" style={{ position: 'sticky', left: idWidths[0], zIndex: 2 }}>
                  <OverflowTip text={getName(row.employeeNumber)} />
                </td>
                <td className="xl-cell xl-int">{row.employeeNumber}</td>
                {groups.map((g) => (
                  <React.Fragment key={g.group}>
                    {g.inputs.map((c) => (
                      <td key={c.field} className="xl-cell xl-num xl-input" style={{ background: XL.inputFill }}>
                        {formatAccounting(row[c.field])}
                      </td>
                    ))}
                    <td className="xl-cell xl-num xl-bold">{formatAccounting(groupTotal(row, g))}</td>
                  </React.Fragment>
                ))}
                <td className="xl-cell xl-num xl-bold">{formatAccounting(grandTotal(row))}</td>
              </tr>
            ))}
            {rows.length > 0 && (
              <>
                <tr className="xl-gap" style={{ height: 12 }}>
                  <td colSpan={3 + columnCount + 1} />
                </tr>
                <tr className="xl-total" style={{ height: ROW_H }}>
                  <td className="xl-cell xl-first" />
                  <td className="xl-cell xl-bold">TOTAL</td>
                  <td className="xl-cell" />
                  {groups.map((g) => (
                    <React.Fragment key={g.group}>
                      {g.inputs.map((c) => (
                        <td key={c.field} className="xl-cell xl-num">
                          {formatAccounting(rows.reduce((a, r) => a + toNum(r[c.field]), 0))}
                        </td>
                      ))}
                      <td className="xl-cell xl-num">
                        {formatAccounting(rows.reduce((a, r) => a + groupTotal(r, g), 0))}
                      </td>
                    </React.Fragment>
                  ))}
                  <td className="xl-cell xl-num">
                    {formatAccounting(rows.reduce((a, r) => a + grandTotal(r), 0))}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </Box>
    </Box>
  );
};

export default RemittanceSheet;
