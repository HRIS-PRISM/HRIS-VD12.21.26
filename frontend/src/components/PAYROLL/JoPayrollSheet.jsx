import React, { useRef, useState } from 'react';
import { Box, Button, Checkbox, Tooltip, alpha } from '@mui/material';
import { RestartAlt, ChevronLeft as ChevronLeftIcon, ChevronRight as ChevronRightIcon } from '@mui/icons-material';
import { HeadTip, OverflowTip, excelWidthPx, toNum } from './appendix33Sheet';

// Job Order payroll drawn the way Payroll Processing draws Appendix 33: an Excel
// worksheet with merged headings, frozen Serial No. / Name, accounting-format
// numbers, a totals row and tabs underneath. The workbook has no Job Order block,
// so each page supplies its own columns and the tabs are the employees' departments.
//
// Column fields:
//   label   heading text
//   key     unique column id
//   value   (row) => cell value
//   type    'money' (default) | 'int' | 'text'
//   width   column width in Excel characters
//   strong  bold cell
//   input   shaded like the template's input cells
//   noTotal left out of the totals row
// A `group` entry is a merged heading over its `cols`.

const TAB_ORDER_KEY = 'payroll.jo.tabOrder';
const NO_DEPARTMENT = 'No Department';

const XL = {
  font: "'Times New Roman', Times, serif",
  uiFont: "'Poppins', sans-serif",
  line: '#000',
  strip: '#f2f2f2',
  stripLine: '#c6c6c6',
  stripText: '#595959',
  green: '#217346',
  inputFill: '#dce6f2',
};
// Page palette (same maroon as the payroll pages).
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  accentHover: 'rgba(109,35,35,0.10)',
  muted: '#6b6b6b',
  font: "'Poppins', sans-serif",
};
const CHECK_W = 44;
const STATUS_W = 124;
const ACTIONS_W = 124;
const ROW_H = 40;
const HEAD_H = [26, 42];
const TAB_COLORS = [
  '#4472c4', '#ed7d31', '#70ad47', '#ffc000', '#5b9bd5',
  '#a5a5a5', '#264478', '#9e480e', '#43682b', '#997300', '#7030a0', '#c00000',
];
const IDENTITY = [
  { label: 'Serial No.', key: 'serial', width: 8 },
  { label: 'Name', key: 'name', width: 28 },
  { label: 'Position', key: 'position', width: 18 },
  { label: 'Employee No.', key: 'employeeNumber', width: 12 },
];

const departmentOf = (row) => String(row.department || '').trim() || NO_DEPARTMENT;
const tabKeyOf = (row) => `dept:${departmentOf(row)}`;

/** The tab actually showing: a tab whose rows were filtered away falls back to All. */
export const resolveJoSheetTab = (rows, tab) =>
  tab === 'SUMMARY' || rows.some((row) => tabKeyOf(row) === tab) ? tab : 'ALL';

/** Rows behind a tab, so the page can paginate what the sheet shows. */
export const joSheetRows = (rows, tab) => {
  const active = resolveJoSheetTab(rows, tab);
  return active === 'ALL' || active === 'SUMMARY'
    ? rows
    : rows.filter((row) => tabKeyOf(row) === active);
};

const columnsOf = (items) => items.flatMap((item) => (item.group ? item.cols : [item]));

/** "SURNAME, FIRST, M." — the way Payroll Processing prints names on the sheet. */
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
  return raw.toUpperCase();
};

/** Excel accounting format: zero shows "-", negatives in brackets. */
const formatAccounting = (value) => {
  const n = toNum(value);
  if (Math.abs(n) < 0.005) return '-';
  const s = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `(${s})` : s;
};

const sheetSx = {
  border: `1px solid ${XL.stripLine}`,
  bgcolor: '#fff',
  '& table, & table *': {
    fontFamily: `${XL.font} !important`,
    textTransform: 'uppercase',
  },
  // Column headers and the Status column use Poppins; the numbers stay Times.
  '& table .xl-head, & table .xl-head *, & table .xl-side, & table .xl-side *': {
    fontFamily: `${T.font} !important`,
  },
  '& table .xl-head': { fontSize: '9.5pt !important' },
  '& table': {
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
    fontSize: '12pt',
    color: '#000',
  },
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
  '& .xl-first': { borderLeft: `1px solid ${XL.line}` },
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

const stick = (top, left, right, z) => ({
  position: 'sticky',
  ...(top != null ? { top } : {}),
  ...(left != null ? { left } : {}),
  ...(right != null ? { right } : {}),
  zIndex: z,
});

const readTabOrder = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(TAB_ORDER_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

/**
 * @param {{
 *   items: object[],
 *   rows: object[],
 *   departments: {code: string, description?: string}[],
 *   tab: string,
 *   onTabChange: (tab: string) => void,
 *   page: number,
 *   rowsPerPage: number,
 *   selected: Array<string|number>,
 *   setSelected: Function,
 *   isSelectable: (row: object) => boolean,
 *   renderStatus: (row: object) => React.ReactNode,
 *   renderActions: (row: object) => React.ReactNode,
 * }} props
 */
export default function JoPayrollSheet({
  items,
  rows,
  departments,
  tab,
  onTabChange,
  page,
  rowsPerPage,
  selected,
  setSelected,
  isSelectable,
  renderStatus,
  renderActions,
  pager,
}) {
  const [tabOrder, setTabOrder] = useState(readTabOrder);
  const [draggedTab, setDraggedTab] = useState(null);
  const [dragOverTab, setDragOverTab] = useState(null);
  const tabScrollRef = useRef(null);
  const [tabScrollEdge, setTabScrollEdge] = useState({ left: false, right: true });

  const columns = columnsOf(items);
  const activeTab = resolveJoSheetTab(rows, tab);
  const tabRows = joSheetRows(rows, tab);

  const saveTabOrder = (keys) => {
    setTabOrder(keys);
    try {
      if (keys.length) localStorage.setItem(TAB_ORDER_KEY, JSON.stringify(keys));
      else localStorage.removeItem(TAB_ORDER_KEY);
    } catch {
      // Storage blocked: the order still applies until the page is reloaded.
    }
  };

  const departmentTabs = [...new Set(rows.map(departmentOf))]
    .sort((a, b) => a.localeCompare(b))
    .map((code, i) => ({
      key: `dept:${code}`,
      label: code,
      title: String(departments.find((d) => d.code === code)?.description || code).toUpperCase(),
      color: TAB_COLORS[i % TAB_COLORS.length],
    }));

  const renderTabs = () => {
    const defaultTabs = [
      { key: 'SUMMARY', label: 'Summary', title: 'Totals per department', color: XL.green },
      { key: 'ALL', label: 'All', title: 'Every employee on this payroll', color: '#475569' },
      ...departmentTabs,
    ];
    const rank = (t, i) => {
      const saved = tabOrder.indexOf(t.key);
      return saved >= 0 ? saved : tabOrder.length + i;
    };
    const tabs = defaultTabs
      .map((t, i) => ({ t, r: rank(t, i) }))
      .sort((a, b) => a.r - b.r)
      .map(({ t }) => t);
    const moveTab = (fromKey, toKey) => {
      if (!fromKey || fromKey === toKey) return;
      const order = tabs.map((t) => t.key);
      const movingRight = order.indexOf(fromKey) < order.indexOf(toKey);
      const keys = order.filter((k) => k !== fromKey);
      keys.splice(keys.indexOf(toKey) + (movingRight ? 1 : 0), 0, fromKey);
      saveTabOrder(keys);
    };
    const countFor = (key) =>
      key === 'ALL' ? rows.length : rows.filter((row) => tabKeyOf(row) === key).length;

    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 1.25,
          py: 1,
          bgcolor: '#f8fafc',
          borderTop: `1px solid ${XL.stripLine}`,
          fontFamily: XL.uiFont,
        }}
      >
        {/* Excel-style tab scroll buttons */}
        <Box sx={{ display: 'flex', flexShrink: 0, gap: 0.25 }}>
          {[
            ['Scroll tabs left', -1, ChevronLeftIcon, tabScrollEdge.left],
            ['Scroll tabs right', 1, ChevronRightIcon, tabScrollEdge.right],
          ].map(([label, dir, Icon, enabled]) => (
            <Box
              key={label}
              component="button"
              type="button"
              aria-label={label}
              title={label}
              disabled={!enabled}
              onClick={() => tabScrollRef.current?.scrollBy({ left: dir * 240, behavior: 'smooth' })}
              sx={{
                width: 28,
                height: 34,
                border: 'none',
                bgcolor: 'transparent',
                display: 'grid',
                placeItems: 'center',
                color: enabled ? '#1a1a1a' : '#b8b8b8',
                cursor: enabled ? 'pointer' : 'default',
                '&:hover': { color: enabled ? T.accent : '#b8b8b8' },
              }}
            >
              <Icon sx={{ fontSize: 22 }} />
            </Box>
          ))}
        </Box>
        <Box
          ref={tabScrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const left = el.scrollLeft > 2;
            const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
            setTabScrollEdge((p) => (p.left === left && p.right === right ? p : { left, right }));
          }}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.25,
            overflowX: 'auto',
            flex: 1,
            minWidth: 0,
            p: 0.4,
            borderRadius: '10px',
            bgcolor: T.accentFaint,
            border: `1px solid ${T.accentBorder}`,
            '&::-webkit-scrollbar': { height: 5 },
            '&::-webkit-scrollbar-thumb': { background: '#cbd5e1', borderRadius: 3 },
          }}
        >
          {tabs.map((t) => {
            const active = activeTab === t.key;
            const isDropTarget = dragOverTab === t.key && draggedTab && draggedTab !== t.key;
            return (
              <Tooltip key={t.key} title={t.title} arrow placement="top" enterDelay={400}>
                <Box
                  component="button"
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    setDraggedTab(t.key);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', t.key);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverTab !== t.key) setDragOverTab(t.key);
                  }}
                  onDragLeave={() => dragOverTab === t.key && setDragOverTab(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    moveTab(draggedTab || e.dataTransfer.getData('text/plain'), t.key);
                    setDraggedTab(null);
                    setDragOverTab(null);
                  }}
                  onDragEnd={() => {
                    setDraggedTab(null);
                    setDragOverTab(null);
                  }}
                  onClick={() => onTabChange(t.key)}
                  sx={{
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.875,
                    height: 28,
                    px: 1.5,
                    borderRadius: '8px',
                    border: 'none',
                    bgcolor: active ? t.color : 'transparent',
                    color: active ? '#fff' : T.accent,
                    fontFamily: XL.uiFont,
                    fontSize: '0.68rem',
                    letterSpacing: '0.04em',
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                    cursor: draggedTab === t.key ? 'grabbing' : 'pointer',
                    opacity: draggedTab === t.key ? 0.45 : 1,
                    boxShadow: active ? `0 2px 8px ${alpha(t.color, 0.35)}` : 'none',
                    outline: isDropTarget ? `2px dashed ${t.color}` : 'none',
                    outlineOffset: 2,
                    transition: 'background-color .15s, box-shadow .15s, transform .15s',
                    '&:hover': {
                      bgcolor: active ? t.color : alpha(t.color, 0.1),
                    },
                    '&:focus-visible': { outline: `2px solid ${t.color}`, outlineOffset: 2 },
                  }}
                >
                  <Box
                    component="span"
                    sx={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      flexShrink: 0,
                      bgcolor: active ? '#fff' : t.color,
                    }}
                  />
                  {t.label}
                  {t.key !== 'SUMMARY' && (
                    <Box
                      component="span"
                      sx={{
                        minWidth: 20,
                        height: 20,
                        px: 0.75,
                        borderRadius: 10,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        bgcolor: active ? 'rgba(255,255,255,0.22)' : alpha(t.color, 0.12),
                        color: active ? '#fff' : t.color,
                      }}
                    >
                      {countFor(t.key)}
                    </Box>
                  )}
                </Box>
              </Tooltip>
            );
          })}
        </Box>
        <Box
          sx={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 0.25,
            ml: 1,
            p: 0.4,
            borderRadius: '10px',
            bgcolor: T.accentFaint,
            border: `1px solid ${T.accentBorder}`,
            '& .MuiButton-root': {
              height: 28,
              minWidth: 0,
              px: 1.5,
              borderRadius: '8px',
              border: 'none',
              bgcolor: 'transparent',
              fontSize: '0.68rem',
              fontWeight: 800,
              letterSpacing: '0.04em',
              boxShadow: 'none',
              '&:hover': { bgcolor: T.accentHover, border: 'none' },
              '&.Mui-disabled': { bgcolor: 'transparent', border: 'none' },
              '& .MuiButton-startIcon': { mr: 0.5, '& svg': { fontSize: 16 } },
            },
          }}
        >
          <Box component="span" sx={{ fontSize: '0.64rem', color: T.muted, fontFamily: XL.uiFont, px: 1, whiteSpace: 'nowrap' }}>
            Drag tabs to reorder
          </Box>
          <Button
            variant="outlined"
            size="medium"
            startIcon={<RestartAlt />}
            disabled={tabOrder.length === 0}
            onClick={() => saveTabOrder([])}
            sx={{
              height: 34,
              px: 1.5,
              borderRadius: '9px',
              textTransform: 'none',
              fontFamily: XL.uiFont,
              fontSize: '13px',
              fontWeight: 700,
              color: '#6d2323',
              borderColor: 'rgba(109,35,35,0.14)',
              bgcolor: '#fff',
              '&:hover': { borderColor: '#6d2323', bgcolor: 'rgba(109,35,35,0.06)' },
            }}
          >
            Reset order
          </Button>
        </Box>
      </Box>
    );
  };

  // ── SUMMARY: one row per department, totals of every money column ───────────
  const renderSummary = () => {
    const moneyCols = columns.filter((c) => (c.type ?? 'money') === 'money' && !c.noTotal);
    const sumOf = (list, col) => list.reduce((acc, row) => acc + toNum(col.value(row)), 0);
    const blocks = departmentTabs.map((t) => ({
      ...t,
      rows: rows.filter((row) => tabKeyOf(row) === t.key),
    }));
    const widths = [excelWidthPx(6), excelWidthPx(36), excelWidthPx(11), ...moneyCols.map(() => 140)];
    return (
      <Box sx={sheetSx}>
        <Box sx={{ overflow: 'auto', maxHeight: '72vh', position: 'relative' }}>
          <table style={{ width: widths.reduce((a, b) => a + b, 0), minWidth: '100%' }}>
            <colgroup>
              {widths.map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
            </colgroup>
            <tbody>
              <tr style={{ height: HEAD_H[1] }}>
                {['No.', 'Department', 'Employees', ...moneyCols.map((c) => c.label)].map((label, i) => (
                  <td
                    key={`${label}-${i}`}
                    className={`xl-head top${i === 0 ? ' xl-first' : ''}`}
                    style={stick(0, null, null, 4)}
                  >
                    <HeadTip text={label} />
                  </td>
                ))}
              </tr>
              {blocks.map((b, i) => (
                <tr key={b.key} style={{ height: ROW_H }}>
                  <td className="xl-cell xl-int xl-first">{i + 1}</td>
                  <td className="xl-cell">
                    <OverflowTip text={b.title} />
                  </td>
                  <td className="xl-cell xl-int">{b.rows.length}</td>
                  {moneyCols.map((col) => (
                    <td key={col.key} className={`xl-cell xl-num${col.strong ? ' xl-bold' : ''}`}>
                      {formatAccounting(sumOf(b.rows, col))}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="xl-gap" style={{ height: 16 }}>
                <td colSpan={widths.length} />
              </tr>
              <tr className="xl-total" style={{ height: ROW_H }}>
                <td className="xl-cell xl-first" />
                <td className="xl-cell xl-bold">TOTAL</td>
                <td className="xl-cell xl-int">{rows.length}</td>
                {moneyCols.map((col) => (
                  <td key={col.key} className="xl-cell xl-num">
                    {formatAccounting(sumOf(rows, col))}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </Box>
        {renderTabs()}
      </Box>
    );
  };

  if (activeTab === 'SUMMARY') return renderSummary();

  // ── Employee sheet ──────────────────────────────────────────────────────────
  const widths = [
    ...IDENTITY.map((c, i) => {
      const px = excelWidthPx(c.width);
      return i === 0 ? Math.max(px, 86) : px;
    }),
    ...columns.map((col) => {
      const px = excelWidthPx(col.width ?? 12);
      return col.type === 'int' || col.type === 'text' ? px : Math.max(px, 115);
    }),
  ];
  const tableWidth = CHECK_W + widths.reduce((a, b) => a + b, 0) + STATUS_W + ACTIONS_W;
  const frozenLeft = [CHECK_W, CHECK_W + widths[0]];
  const startSerial = page * rowsPerPage;
  const pageRows = tabRows.slice(startSerial, startSerial + rowsPerPage);

  // The header checkbox covers the rows on this page, leaving other pages' picks alone.
  const pageKeys = pageRows.filter(isSelectable).map((row) => row.id);
  const allSelected = pageKeys.length > 0 && pageKeys.every((k) => selected.includes(k));
  const someSelected = !allSelected && pageKeys.some((k) => selected.includes(k));
  const toggleRow = (k) =>
    setSelected((prev) => (prev.includes(k) ? prev.filter((id) => id !== k) : [...prev, k]));
  const togglePage = (checked) =>
    setSelected((prev) =>
      checked ? [...new Set([...prev, ...pageKeys])] : prev.filter((id) => !pageKeys.includes(id)),
    );
  const xlCheckbox = (props) => (
    <Checkbox
      size="small"
      {...props}
      sx={{
        p: 0,
        color: '#8a8a8a',
        '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: XL.green },
        '& svg': { fontSize: 20 },
      }}
    />
  );

  const headCell = ({ key, label, colSpan, rowSpan, rowIdx, colIdx, fill }) => {
    const frozen = colIdx != null && colIdx < 2;
    return (
      <td
        key={key}
        colSpan={colSpan}
        rowSpan={rowSpan}
        className={`xl-head${rowIdx === 0 ? ' top' : ''}`}
        style={{
          ...stick(rowIdx === 0 ? 0 : HEAD_H[0], frozen ? frozenLeft[colIdx] : null, null, frozen ? 5 : 4),
          ...(fill ? { background: XL.inputFill } : {}),
        }}
      >
        <HeadTip text={label} />
      </td>
    );
  };
  const topCells = IDENTITY.map((c, i) =>
    headCell({ key: c.key, label: c.label, rowSpan: 2, rowIdx: 0, colIdx: i }),
  );
  const subCells = [];
  items.forEach((item) => {
    if (item.group) {
      topCells.push(headCell({ key: `g-${item.group}`, label: item.group, colSpan: item.cols.length, rowIdx: 0 }));
      item.cols.forEach((col) =>
        subCells.push(headCell({ key: `s-${col.key}`, label: col.label, rowIdx: 1, fill: col.input })),
      );
    } else {
      topCells.push(headCell({ key: `i-${item.key}`, label: item.label, rowSpan: 2, rowIdx: 0, fill: item.input }));
    }
  });
  const sideHead = (label, right, w) => (
    <td
      key={label}
      rowSpan={2}
      className="xl-head top xl-side"
      style={{ ...stick(0, null, right, 5), width: w, background: XL.strip }}
    >
      {label}
    </td>
  );

  const dataCell = (col, row) => {
    const value = col.value(row);
    if (col.type === 'text') {
      return (
        <td key={col.key} className={`xl-cell${col.strong ? ' xl-bold' : ''}`}>
          <OverflowTip text={value} />
        </td>
      );
    }
    const n = toNum(value);
    const text = col.type === 'int' ? (n !== 0 ? String(Math.round(n)) : '') : formatAccounting(n);
    return (
      <td
        key={col.key}
        className={`xl-cell ${col.type === 'int' ? 'xl-int' : 'xl-num'}${col.strong ? ' xl-bold' : ''}`}
        style={col.input ? { background: XL.inputFill } : undefined}
      >
        {text}
      </td>
    );
  };

  const total = tabRows.length;
  return (
    <Box sx={sheetSx}>
      <Box sx={{ overflow: 'auto', maxHeight: '72vh', position: 'relative' }}>
        <table style={{ width: tableWidth, minWidth: '100%' }}>
          <colgroup>
            <col style={{ width: CHECK_W }} />
            {widths.map((w, i) => (
              <col key={i} style={{ width: w }} />
            ))}
            <col style={{ width: STATUS_W }} />
            <col style={{ width: ACTIONS_W }} />
          </colgroup>
          <tbody>
            <tr style={{ height: HEAD_H[0] }}>
              <td rowSpan={2} className="xl-check top" style={stick(0, 0, null, 6)}>
                {xlCheckbox({
                  checked: allSelected,
                  indeterminate: someSelected,
                  disabled: pageKeys.length === 0,
                  onChange: (e) => togglePage(e.target.checked),
                  inputProps: { 'aria-label': 'Select all rows on this page' },
                })}
              </td>
              {topCells}
              {sideHead('Status', ACTIONS_W, STATUS_W)}
              {sideHead('Actions', 0, ACTIONS_W)}
            </tr>
            <tr style={{ height: HEAD_H[1] }}>{subCells}</tr>
            {pageRows.map((row, index) => {
              const identity = {
                serial: startSerial + index + 1,
                name: formatEmployeeName(row.name),
                position: row.position,
                employeeNumber: row.employeeNumber,
              };
              return (
                <tr key={row.id} style={{ height: ROW_H }}>
                  <td className="xl-check" style={stick(null, 0, null, 3)}>
                    {xlCheckbox({
                      checked: selected.includes(row.id),
                      disabled: !isSelectable(row),
                      onChange: () => toggleRow(row.id),
                      inputProps: { 'aria-label': `Select ${row.name}` },
                    })}
                  </td>
                  {IDENTITY.map((c, i) => (
                    <td
                      key={c.key}
                      className={`xl-cell${i === 0 || c.key === 'employeeNumber' ? ' xl-int' : ''}`}
                      style={i < 2 ? stick(null, frozenLeft[i], null, 2) : undefined}
                    >
                      {c.key === 'name' || c.key === 'position' ? (
                        <OverflowTip text={identity[c.key]} />
                      ) : (
                        identity[c.key]
                      )}
                    </td>
                  ))}
                  {columns.map((col) => dataCell(col, row))}
                  <td
                    className="xl-cell xl-side"
                    style={{ ...stick(null, null, ACTIONS_W, 2), textAlign: 'center', background: '#fafafa' }}
                  >
                    {renderStatus(row)}
                  </td>
                  <td className="xl-cell" style={{ ...stick(null, null, 0, 2), background: '#fafafa' }}>
                    {renderActions(row)}
                  </td>
                </tr>
              );
            })}
            {total > 0 && (
              <>
                <tr className="xl-gap" style={{ height: 16 }}>
                  <td colSpan={widths.length + 3} />
                </tr>
                <tr className="xl-total" style={{ height: ROW_H }}>
                  <td className="xl-check" style={stick(null, 0, null, 3)} />
                  {IDENTITY.map((c, i) => (
                    <td
                      key={c.key}
                      className={`xl-cell${i === 1 ? ' xl-bold' : ''}`}
                      style={i < 2 ? stick(null, frozenLeft[i], null, 2) : undefined}
                    >
                      {i === 1 ? 'TOTAL' : ''}
                    </td>
                  ))}
                  {columns.map((col) => {
                    if (col.type === 'int' || col.type === 'text' || col.noTotal) {
                      return <td key={col.key} className="xl-cell" />;
                    }
                    const sum = tabRows.reduce((acc, row) => acc + toNum(col.value(row)), 0);
                    return (
                      <td key={col.key} className="xl-cell xl-num">
                        {formatAccounting(sum)}
                      </td>
                    );
                  })}
                  <td
                    colSpan={2}
                    className="xl-cell xl-side"
                    style={{
                      ...stick(null, null, 0, 2),
                      background: '#fafafa',
                      textAlign: 'center',
                      fontSize: 13.5,
                      color: XL.stripText,
                    }}
                  >
                    {total} employee{total === 1 ? '' : 's'}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </Box>
      {pager}
      {renderTabs()}
    </Box>
  );
}
