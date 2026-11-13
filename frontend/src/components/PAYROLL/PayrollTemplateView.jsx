import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Box, CircularProgress, Dialog, IconButton, MenuItem, Select, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { usePayrollConfig } from '../../hooks/usePayrollFormulas';
import { SheetView, maxDigitWidth } from './Appendix33PreviewDialog';
import { ResultRow, STATUS, confirmTemplateFormula } from './PayrollTemplateCheck';

const ACCENT = '#6d2323';
const MUTED = '#6b6b6b';
const DIVIDER = 'rgba(0,0,0,0.08)';
const ZOOMS = [50, 60, 75, 90, 100, 125];
const SHEET_ORDER = ['wtax', 'pay', 'deds'];

const NO_DATA = { label: 'No data in the system', color: '#616161', bg: '#eeeeee' };
const UNKNOWN = { label: 'Not recognized', color: '#6a1b9a', bg: '#f3e5f5' };
const SELECTED_LINE = '#217346';
const LEGEND = [STATUS.missing, STATUS.differs, STATUS.rounding, NO_DATA, UNKNOWN];

/** The legend entry for a column, or null when there is nothing to flag. */
const flagFor = (column, resultsByKey) => {
  if (column.kind === 'notStored') return NO_DATA;
  if (column.kind === 'unknown') return UNKNOWN;
  if (!column.computesResult) return null;
  const status = resultsByKey[column.field]?.status;
  return status && status !== 'matches' ? STATUS[status] : null;
};

const ColumnPanel = ({ column, result, busy, onApply }) => {
  if (!column) {
    return (
      <Typography sx={{ fontSize: '0.84rem', color: MUTED, p: 2 }}>
        Click a column in the template to see its formula and what the system does with it.
      </Typography>
    );
  }
  return (
    <Box sx={{ p: 2 }}>
      <Typography sx={{ fontSize: '0.72rem', color: MUTED }}>Column {column.col}</Typography>
      <Typography sx={{ fontWeight: 700, fontSize: '0.95rem', color: ACCENT }}>{column.label}</Typography>
      <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: MUTED, mt: 1.5 }}>Excel formula</Typography>
      <Typography sx={{ fontSize: '0.82rem', fontFamily: 'Consolas, monospace', wordBreak: 'break-word' }}>
        {column.formula || 'None. This cell is filled in or fixed.'}
      </Typography>
      {result && <ResultRow item={result} busy={busy} onApply={onApply} />}
      {!result && column.kind === 'notStored' && (
        <Typography sx={{ fontSize: '0.84rem', mt: 1.5 }}>
          The system has no field for this yet, so it counts as zero. It needs a new payroll field.
        </Typography>
      )}
      {!result && column.kind === 'unknown' && (
        <Typography sx={{ fontSize: '0.84rem', mt: 1.5 }}>
          The system does not recognize this column yet, so it is not filled in. It needs to be set up as a new payroll item.
        </Typography>
      )}
      {!result && column.kind === 'field' && (
        <Typography sx={{ fontSize: '0.84rem', mt: 1.5 }}>
          The system fills this column from its payroll data. No formula needs configuring here.
        </Typography>
      )}
    </Box>
  );
};

/** The active Appendix 33 template, with the columns that need attention highlighted. */
const PayrollTemplateView = ({ open, onClose, onApplied }) => {
  const { loadTemplateView, loadTemplateCheck, applyTemplateFormula } = usePayrollConfig();
  const [view, setView] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheetKey, setSheetKey] = useState('pay');
  const [selectedIndex, setSelectedIndex] = useState(null);
  const [zoom, setZoom] = useState(75);

  useEffect(() => {
    if (!open) return;
    setView(null);
    setError('');
    setSheetKey('pay');
    setSelectedIndex(null);
    loadTemplateView()
      .then(setView)
      .catch((e) => setError(e.response?.data?.details || e.response?.data?.error || 'Could not load the template.'));
  }, [open, loadTemplateView]);

  const mdw = useMemo(
    () => (view?.preview ? maxDigitWidth(view.preview.defaultFont || { font: 'Calibri', size: 11 }) : 7),
    [view?.preview],
  );

  const info = view?.sheets?.[sheetKey];
  const sheet = view?.preview?.sheets.find((s) => s.name === info?.name);
  const resultsByKey = Object.fromEntries((view?.results ?? []).map((r) => [r.key, r]));
  const columns = info?.columns ?? [];
  const selected = columns.find((c) => c.index === selectedIndex) ?? null;
  const selectedResult = selected?.field ? resultsByKey[selected.field] : undefined;

  const marks = columns.flatMap((column) => {
    const flag = flagFor(column, resultsByKey);
    const isSelected = column.index === selectedIndex;
    if (!flag && !isSelected) return [];
    return [{
      key: column.col,
      c: column.index,
      r1: info.headRow,
      r2: info.firstRow,
      fill: flag ? `${flag.bg}aa` : 'transparent',
      line: isSelected ? SELECTED_LINE : flag.color,
      strong: isSelected,
    }];
  });

  const apply = async (item) => {
    if (!confirmTemplateFormula(item)) return;
    setBusy(true);
    setError('');
    try {
      await applyTemplateFormula(item);
      const report = await loadTemplateCheck();
      setView((previous) => ({ ...previous, ...report }));
      onApplied();
    } catch (e) {
      setError(e.response?.data?.details || e.response?.data?.error || 'Could not save the formula.');
    } finally {
      setBusy(false);
    }
  };

  const changeSheet = (key) => {
    setSheetKey(key);
    setSelectedIndex(null);
  };

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      maxWidth={false}
      PaperProps={{ sx: { width: '96vw', height: '94vh', maxHeight: '94vh', m: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 2 } }}
    >
      <Box sx={{ px: 2, py: 1.25, borderBottom: `1px solid ${DIVIDER}`, display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, color: ACCENT, fontSize: '1.05rem' }}>Template</Typography>
          {view && <Typography sx={{ fontSize: '0.78rem', color: MUTED }} noWrap>{view.templateName}</Typography>}
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25, justifyContent: 'flex-end' }}>
          {LEGEND.map((flag) => (
            <Box key={flag.label} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Box sx={{ width: 12, height: 12, borderRadius: '2px', bgcolor: flag.bg, border: `1.5px solid ${flag.color}` }} />
              <Typography sx={{ fontSize: '0.74rem' }}>{flag.label}</Typography>
            </Box>
          ))}
        </Box>
        <IconButton aria-label="Close" onClick={onClose} disabled={busy} size="small">
          <CloseIcon sx={{ fontSize: 20 }} />
        </IconButton>
      </Box>

      {error && <Alert severity="error" sx={{ borderRadius: 0 }}>{error}</Alert>}

      {!view && !error && (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <CircularProgress sx={{ color: ACCENT }} size={28} />
        </Box>
      )}

      {view && (
        <>
          <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex' }}>
              {sheet && (
                <SheetView
                  key={sheet.name}
                  sheet={sheet}
                  images={view.preview.images || {}}
                  zoom={zoom}
                  mdw={mdw}
                  marks={marks}
                  onCellClick={({ c }) => setSelectedIndex(c)}
                />
              )}
            </Box>
            <Box sx={{ width: 340, flexShrink: 0, borderLeft: `1px solid ${DIVIDER}`, overflowY: 'auto' }}>
              <ColumnPanel column={selected} result={selectedResult} busy={busy} onApply={apply} />
            </Box>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', borderTop: `1px solid ${DIVIDER}`, bgcolor: '#f3f3f3', minHeight: 36 }}>
            <Box sx={{ flex: 1, display: 'flex' }}>
              {SHEET_ORDER.filter((key) => view.sheets[key]).map((key) => (
                <Box
                  key={key}
                  component="button"
                  type="button"
                  onClick={() => changeSheet(key)}
                  sx={{
                    border: 0,
                    borderRight: '1px solid #d4d4d4',
                    bgcolor: key === sheetKey ? '#fff' : 'transparent',
                    color: key === sheetKey ? ACCENT : '#333',
                    fontWeight: key === sheetKey ? 700 : 400,
                    fontSize: 13,
                    px: 2.5,
                    py: 0.75,
                    cursor: 'pointer',
                  }}
                >
                  {key.toUpperCase()}
                </Box>
              ))}
            </Box>
            <Select
              size="small"
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              variant="standard"
              disableUnderline
              inputProps={{ 'aria-label': 'Zoom' }}
              sx={{ fontSize: 13, minWidth: 64, mr: 1 }}
            >
              {ZOOMS.map((z) => <MenuItem key={z} value={z} sx={{ fontSize: 13 }}>{z}%</MenuItem>)}
            </Select>
          </Box>
        </>
      )}
    </Dialog>
  );
};

export default PayrollTemplateView;
