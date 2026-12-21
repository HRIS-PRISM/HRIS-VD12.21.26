import React from 'react';
import { Box, Checkbox, Chip, alpha } from '@mui/material';
import {
  toNum,
  APPENDIX33_SHEETS,
  appendixColumns,
  excelWidthPx,
  sheetDefFor,
  OverflowTip,
  HeadTip,
} from './appendix33Sheet';
import { netAmountDueOf } from '../../utils/payrollCalculator';

// Read-only Appendix 33 sheet (FULL VIEW / WTAX / PAY / DEDUCTIONS) for the
// Payroll Released page. Same headings, merges, input fills and accounting
// number format as the sheets on Payroll Processing / Processed, minus editing.

const XL = {
  font: "'Times New Roman', Times, serif",
  line: '#000',
  strip: '#f2f2f2',
  stripLine: '#c6c6c6',
  stripText: '#595959',
  green: '#217346',
  inputFill: { WTAX: '#93cddd', PAY: '#dce6f2', DEDS: '#dce6f2' },
};
const XL_CHECK_W = 44;
const XL_STATUS_W = 124;
const XL_ROW_H = 40;

export const RELEASED_SHEET_VIEWS = [
  { label: 'FULL VIEW', key: 'FULL_VIEW' },
  { label: 'WTAX', key: 'WTAX' },
  { label: 'PAY', key: 'PAY' },
  { label: 'DEDUCTIONS', key: 'DEDUCTIONS' },
];

const isInputCol = (col) => col.input ?? (!col.f && !col.constant);

/** Excel accounting format _(* #,##0.00_): zero shows "-", negatives in brackets. */
const formatAccounting = (value) => {
  const n = toNum(value);
  if (Math.abs(n) < 0.005) return '-';
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `(${s})` : s;
};

/** Gross ÷ calendar days of the pay period, as on Payroll Processed. */
const lwopRateOf = (row) => {
  const formulaRate = toNum(row.lwopRatePerDay);
  if (formulaRate > 0) return formulaRate;
  const start = row.startDate ? new Date(row.startDate) : null;
  const end = row.endDate ? new Date(row.endDate) : null;
  const validStart = start && !Number.isNaN(start.getTime());
  const validEnd = end && !Number.isNaN(end.getTime());
  let days = 30;
  if (validStart && validEnd) {
    const s = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    const e = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    const [from, to] = s <= e ? [s, e] : [e, s];
    days = Math.floor((to - from) / 86400000) + 1;
  } else {
    const d = validStart ? start : validEnd ? end : null;
    if (d) days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  }
  return days > 0 ? toNum(row.grossSalary) / days : 0;
};

const formatEmployeeName = (name) => {
  const raw = String(name || '').trim();
  if (!raw) return '';
  if (raw.includes(',')) {
    const [surname = '', rest = ''] = raw.split(',');
    const parts = rest.trim().split(/\s+/).filter(Boolean);
    const firstName = parts[0] || '';
    const middleInitial = parts[1] ? `${parts[1].charAt(0)}.` : '';
    return `${surname.trim()}, ${firstName}${middleInitial ? `, ${middleInitial}` : ''}`.toUpperCase();
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].toUpperCase();
  const surname = parts[parts.length - 1];
  const firstName = parts[0];
  const middleInitial = parts.length > 2 ? `${parts[1].charAt(0)}.` : '';
  return `${surname}, ${firstName}${middleInitial ? `, ${middleInitial}` : ''}`.toUpperCase();
};

const stick = (top, left, right, z) => ({
  position: 'sticky',
  ...(top != null ? { top } : {}),
  ...(left != null ? { left } : {}),
  ...(right != null ? { right } : {}),
  zIndex: z,
});

const sheetSx = {
  border: `1px solid ${XL.stripLine}`,
  bgcolor: '#fff',
  '& table, & table *': { fontFamily: `${XL.font} !important`, textTransform: 'uppercase' },
  '& table': { borderCollapse: 'separate', borderSpacing: 0, tableLayout: 'fixed', fontSize: '12pt', color: '#000' },
  '& td': { p: 0, boxSizing: 'border-box', overflow: 'hidden' },
  '& .MuiChip-root': { height: 24 },
  '& .MuiChip-label': { fontSize: '10pt !important' },
  '& .xl-head': {
    borderRight: `1px solid ${XL.line}`,
    borderBottom: `1px solid ${XL.line}`,
    bgcolor: '#fff',
    fontWeight: 700,
    fontSize: '12pt',
    lineHeight: 1.15,
    textAlign: 'center',
    verticalAlign: 'middle',
    px: '3px',
    whiteSpace: 'normal',
  },
  '& .xl-head.top': { borderTop: `1px solid ${XL.line}` },
  '& .xl-cell': {
    borderRight: `1px solid ${XL.line}`,
    borderBottom: `1px solid ${XL.line}`,
    bgcolor: '#fff',
    px: '6px',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
    verticalAlign: 'middle',
  },
  '& .xl-check': {
    borderRight: `1px solid ${XL.line}`,
    borderLeft: `1px solid ${XL.line}`,
    borderBottom: `1px solid ${XL.line}`,
    bgcolor: '#fff',
    textAlign: 'center',
    verticalAlign: 'middle',
  },
  '& .xl-check.top': { borderTop: `1px solid ${XL.line}` },
  '& .xl-num': { textAlign: 'right' },
  '& .xl-int': { textAlign: 'center' },
  '& .xl-bold': { fontWeight: 700 },
  '& .xl-gap td': { border: 0, bgcolor: '#fff' },
  '& .xl-total .xl-cell': {
    borderTop: `1px solid ${XL.line}`,
    borderBottom: `3px double ${XL.line}`,
    fontWeight: 700,
  },
  '& .xl-total .xl-check': { borderTop: `1px solid ${XL.line}` },
  '& .xl-side': { bgcolor: '#fafafa', borderLeft: `2px solid ${XL.stripLine}` },
};

const checkboxSx = {
  p: 0,
  color: '#8a8a8a',
  '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: XL.green },
  '& svg': { fontSize: 20 },
};

/**
 * @param viewKey      FULL_VIEW | WTAX | PAY | DEDUCTIONS
 * @param rows         every filtered released row (totals use all of them)
 * @param page,rowsPerPage  current page of rows to draw
 * @param selectedRows array of selected row ids
 * @param onSelectionChange (ids) => void
 */
const ReleasedAppendixSheet = ({ viewKey, rows, page, rowsPerPage, selectedRows, onSelectionChange }) => {
  const sheetDef = sheetDefFor(viewKey);
  const columns = appendixColumns(sheetDef);
  const fillFor = (col) =>
    XL.inputFill[col.srcSheet ? APPENDIX33_SHEETS[col.srcSheet].sheet : sheetDef.sheet];

  const withDue = React.useMemo(
    () => rows.map((r) => ({ ...r, netAmountDue: netAmountDueOf(r) })),
    [rows],
  );

  const cellValue = (col, row, serial) =>
    col.field ? row[col.field] : col.get(row, { rate: lwopRateOf(row), serial });

  const identity = [
    { label: 'Serial No.', key: 'serial' },
    { label: 'Name', key: 'name' },
    { label: 'Position', key: 'position' },
    { label: 'Employee No.', key: 'employeeNumber' },
  ];
  const widths = [
    ...identity.map((_, i) => {
      const px = excelWidthPx(sheetDef.widths[i]);
      return i === 0 ? Math.max(px, 86) : px;
    }),
    ...columns.map((col, i) => {
      const px = excelWidthPx(sheetDef.widths[4 + i] ?? 10);
      return col.int ? px : Math.max(px, 115);
    }),
  ];
  const tableWidth = XL_CHECK_W + widths.reduce((a, b) => a + b, 0) + XL_STATUS_W;
  const frozenLeft = [XL_CHECK_W, XL_CHECK_W + widths[0]]; // Serial No. and Name stay put
  const headH = sheetDef.groupRows === 2 ? [32, 32, 42] : [32, 44, 80];
  const headTop = [0, headH[0], headH[0] + headH[1]];
  const total = withDue.length;
  const startSerial = page * rowsPerPage;
  const pageRows = withDue.slice(startSerial, startSerial + rowsPerPage);

  const pageIds = pageRows.map((r) => r.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedRows.includes(id));
  const somePageSelected = !allPageSelected && pageIds.some((id) => selectedRows.includes(id));
  const toggleRow = (id) =>
    onSelectionChange(selectedRows.includes(id) ? selectedRows.filter((x) => x !== id) : [...selectedRows, id]);

  const headCell = ({ key, label, hint, colSpan, rowSpan, rowIdx, colIdx, fill }) => {
    const frozen = colIdx != null && colIdx < 2;
    return (
      <td
        key={key}
        colSpan={colSpan}
        rowSpan={rowSpan}
        className={`xl-head${rowIdx === 0 ? ' top' : ''}`}
        style={{
          ...stick(headTop[rowIdx], frozen ? frozenLeft[colIdx] : null, null, frozen ? 5 : 4),
          ...(fill ? { background: fill } : {}),
        }}
      >
        <HeadTip text={label} hint={hint} />
      </td>
    );
  };

  const subRowIdx = sheetDef.groupRows;
  const row0 = [];
  const subCells = [];
  identity.forEach((c, i) => row0.push(headCell({ key: c.key, label: c.label, rowSpan: 3, rowIdx: 0, colIdx: i })));
  let ci = 0;
  sheetDef.items.forEach((item) => {
    if (item.group) {
      row0.push(
        headCell({ key: `g-${item.group}`, label: item.group, colSpan: item.cols.length, rowSpan: sheetDef.groupRows, rowIdx: 0 }),
      );
      item.cols.forEach((col) => {
        subCells.push(
          headCell({
            key: `s-${ci}`,
            label: col.label,
            hint: col.hint,
            rowSpan: 3 - subRowIdx,
            rowIdx: subRowIdx,
            fill: isInputCol(col) && fillFor(col),
          }),
        );
        ci += 1;
      });
    } else {
      row0.push(
        headCell({
          key: `i-${ci}`,
          label: item.label,
          hint: item.hint,
          rowSpan: 3,
          rowIdx: 0,
          fill: isInputCol(item) && fillFor(item),
        }),
      );
      ci += 1;
    }
  });

  const headerRowEls = [0, 1, 2].map((k) => (
    <tr key={`h${k}`} style={{ height: headH[k] }}>
      {k === 0 && (
        <td rowSpan={3} className="xl-check top" style={stick(0, 0, null, 6)}>
          <Checkbox
            size="small"
            checked={allPageSelected}
            indeterminate={somePageSelected}
            disabled={pageIds.length === 0}
            onChange={(e) =>
              onSelectionChange(
                e.target.checked
                  ? [...new Set([...selectedRows, ...pageIds])]
                  : selectedRows.filter((id) => !pageIds.includes(id)),
              )
            }
            inputProps={{ 'aria-label': 'Select all rows on this page' }}
            sx={checkboxSx}
          />
        </td>
      )}
      {k === 0 && row0}
      {k === subRowIdx && subCells}
      {k === 0 && (
        <td
          rowSpan={3}
          className="xl-head top xl-side"
          style={{ ...stick(headTop[0], null, 0, 5), width: XL_STATUS_W, background: XL.strip }}
        >
          Status
        </td>
      )}
    </tr>
  ));

  const dataRowEls = pageRows.map((row, index) => {
    const serial = startSerial + index + 1;
    const identityValues = {
      serial,
      name: formatEmployeeName(row.name),
      position: row.position,
      employeeNumber: row.employeeNumber,
    };
    return (
      <tr key={`${viewKey}-${row.id}`} style={{ height: XL_ROW_H }}>
        <td className="xl-check" style={stick(null, 0, null, 3)}>
          <Checkbox
            size="small"
            checked={selectedRows.includes(row.id)}
            onChange={() => toggleRow(row.id)}
            inputProps={{ 'aria-label': `Select ${row.name}` }}
            sx={checkboxSx}
          />
        </td>
        {identity.map((c, i) => (
          <td
            key={c.key}
            className={`xl-cell${i === 0 || c.key === 'employeeNumber' ? ' xl-int' : ''}`}
            style={i < 2 ? stick(null, frozenLeft[i], null, 2) : undefined}
          >
            {c.key === 'name' || c.key === 'position' ? <OverflowTip text={identityValues[c.key]} /> : identityValues[c.key]}
          </td>
        ))}
        {columns.map((col, idx) => {
          const n = toNum(cellValue(col, row, serial));
          const text = col.int
            ? col.key === 'serialNo' || n !== 0
              ? String(Math.round(n))
              : ''
            : formatAccounting(n);
          return (
            <td
              key={`${col.field || col.key}-${idx}`}
              className={`xl-cell ${col.int ? 'xl-int' : 'xl-num'}${col.strong ? ' xl-bold' : ''}`}
              style={isInputCol(col) ? { background: fillFor(col) } : undefined}
            >
              {text}
            </td>
          );
        })}
        <td className="xl-cell xl-side" style={{ ...stick(null, null, 0, 2), textAlign: 'center', background: '#fafafa' }}>
          <Chip
            label="Released"
            size="small"
            sx={{
              fontWeight: 700,
              bgcolor: alpha('#4caf50', 0.12),
              color: '#2e7d32',
              border: `1px solid ${alpha('#4caf50', 0.3)}`,
            }}
          />
        </td>
      </tr>
    );
  });

  const allCols = 1 + widths.length + 1;
  const totalsEls = total > 0 && [
    <tr key="gap" className="xl-gap" style={{ height: 16 }}>
      <td colSpan={allCols} />
    </tr>,
    <tr key="totals" className="xl-total" style={{ height: XL_ROW_H }}>
      <td className="xl-check" style={stick(null, 0, null, 3)} />
      {identity.map((c, i) => (
        <td
          key={c.key}
          className={`xl-cell${i === 1 ? ' xl-bold' : ''}`}
          style={i < 2 ? stick(null, frozenLeft[i], null, 2) : undefined}
        >
          {i === 1 ? 'TOTAL' : ''}
        </td>
      ))}
      {columns.map((col, idx) => {
        if (col.int || col.noTotal) return <td key={`t-${idx}`} className="xl-cell" />;
        const sum = withDue.reduce((acc, row, i) => acc + toNum(cellValue(col, row, i + 1)), 0);
        return (
          <td key={`t-${idx}`} className="xl-cell xl-num">
            {formatAccounting(sum)}
          </td>
        );
      })}
      <td
        className="xl-cell xl-side"
        style={{ ...stick(null, null, 0, 2), background: '#fafafa', textAlign: 'center', fontSize: 13.5, color: XL.stripText }}
      >
        {total} employee{total === 1 ? '' : 's'}
      </td>
    </tr>,
  ];

  return (
    <Box sx={sheetSx}>
      <Box sx={{ overflow: 'auto', maxHeight: '72vh', position: 'relative' }}>
        <table style={{ width: tableWidth, minWidth: '100%' }}>
          <colgroup>
            <col style={{ width: XL_CHECK_W }} />
            {widths.map((w, i) => (
              <col key={i} style={{ width: w }} />
            ))}
            <col style={{ width: XL_STATUS_W }} />
          </colgroup>
          <tbody>
            {headerRowEls}
            {dataRowEls}
            {totalsEls}
          </tbody>
        </table>
      </Box>
    </Box>
  );
};

export default ReleasedAppendixSheet;
