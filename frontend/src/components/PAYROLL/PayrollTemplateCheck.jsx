import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Dialog, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { usePayrollConfig } from '../../hooks/usePayrollFormulas';
import { fieldLabel, parseExpression, tokensToText } from '../../utils/payrollFormulaText';

const ACCENT = '#6d2323';
const MUTED = '#6b6b6b';
const DIVIDER = 'rgba(0,0,0,0.08)';

export const STATUS = {
  missing: { label: 'Missing', color: '#c62828', bg: '#fdecea', order: 0 },
  differs: { label: 'Different', color: '#b45309', bg: '#fff8e1', order: 1 },
  rounding: { label: 'Rounding only', color: '#2f75b5', bg: '#ddebf7', order: 2 },
  matches: { label: 'Matches', color: '#217346', bg: '#e2f0d9', order: 3 },
};

const plainText = (expression) => {
  if (!expression) return null;
  const tokens = parseExpression(expression);
  return tokens ? tokensToText(tokens) : 'Special formula, set up by technical staff';
};

const explanation = (item) => {
  if (item.status === 'missing') return 'The template computes this, but no formula is saved yet.';
  if (item.status === 'rounding') return 'The result can differ by centavos because the template rounds to 2 decimals.';
  if (item.extraFields.length > 0) {
    const names = item.extraFields.map(fieldLabel).join(', ');
    return `The system also includes ${names}, which the template has no column for. It is not updated automatically because that would drop those amounts. Use Edit if they should be removed.`;
  }
  return 'The saved formula gives a different result from the template.';
};

export const confirmTemplateFormula = (item) => {
  const verb = item.status === 'missing' ? 'Add' : 'Update';
  return window.confirm(`${verb} ${fieldLabel(item.key)} using the template formula? Payroll will use it from now on.`);
};

export const ResultRow = ({ item, busy, onApply }) => {
  const status = STATUS[item.status];
  const current = plainText(item.currentExpression);
  const template = plainText(item.proposedExpression);
  return (
    <Box sx={{ py: 1.5, borderBottom: `1px solid ${DIVIDER}` }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.92rem', color: ACCENT, mr: 'auto' }}>
          {fieldLabel(item.key)}
        </Typography>
        <Chip size="small" label={status.label} sx={{ bgcolor: status.bg, color: status.color, fontWeight: 700 }} />
        {item.canApply && (
          <Button
            size="small"
            variant="contained"
            disabled={busy}
            onClick={() => onApply(item)}
            sx={{ textTransform: 'none', borderRadius: 2, bgcolor: ACCENT, '&:hover': { bgcolor: '#5a1d1d' } }}
          >
            {item.status === 'missing' ? 'Add' : 'Update'}
          </Button>
        )}
      </Box>
      <Typography sx={{ fontSize: '0.82rem', mt: 0.5 }}>{explanation(item)}</Typography>
      {current && (
        <Typography sx={{ fontSize: '0.8rem', color: MUTED, mt: 0.5 }}>Now: {current}</Typography>
      )}
      <Typography sx={{ fontSize: '0.8rem', color: MUTED, mt: 0.25 }}>Template: {template}</Typography>
    </Box>
  );
};

const NameList = ({ title, note, names }) =>
  names.length === 0 ? null : (
    <Box sx={{ py: 1.5, borderBottom: `1px solid ${DIVIDER}` }}>
      <Typography sx={{ fontWeight: 700, fontSize: '0.92rem', color: ACCENT }}>{title}</Typography>
      <Typography sx={{ fontSize: '0.82rem', mt: 0.5 }}>{note}</Typography>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
        {names.map((name) => <Chip key={name} size="small" variant="outlined" label={name} />)}
      </Box>
    </Box>
  );

/** Lists what the saved formulas are missing compared with the active template. */
const PayrollTemplateCheck = ({ open, onClose, onApplied }) => {
  const { loadTemplateCheck, applyTemplateFormula } = usePayrollConfig();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setReport(await loadTemplateCheck());
    } catch (e) {
      setError(e.response?.data?.details || e.response?.data?.error || 'Could not check the template.');
    }
  }, [loadTemplateCheck]);

  useEffect(() => {
    if (open) {
      setReport(null);
      load();
    }
  }, [open, load]);

  const apply = async (item) => {
    if (!confirmTemplateFormula(item)) return;
    setBusy(true);
    setError('');
    try {
      await applyTemplateFormula(item);
      await load();
      onApplied();
    } catch (e) {
      setError(e.response?.data?.details || e.response?.data?.error || 'Could not save the formula.');
    } finally {
      setBusy(false);
    }
  };

  const results = [...(report?.results ?? [])].sort((a, b) => STATUS[a.status].order - STATUS[b.status].order);
  const needsReview = results.filter((r) => r.status !== 'matches');
  const matching = results.filter((r) => r.status === 'matches');

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      maxWidth="md"
      fullWidth
      PaperProps={{ sx: { borderRadius: 3, maxHeight: '85vh', display: 'flex', flexDirection: 'column' } }}
    >
      <Box sx={{ px: 3, py: 2, borderBottom: `1px solid ${DIVIDER}`, display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, color: ACCENT, fontSize: '1.05rem' }}>Check against template</Typography>
          {report && (
            <Typography sx={{ fontSize: '0.8rem', color: MUTED }}>Compared with {report.templateName}</Typography>
          )}
        </Box>
        <IconButton aria-label="Close" onClick={onClose} disabled={busy} size="small">
          <CloseIcon sx={{ fontSize: 20 }} />
        </IconButton>
      </Box>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 3, pb: 2 }}>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
        {!report && !error && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress sx={{ color: ACCENT }} size={28} />
          </Box>
        )}
        {report && (
          <>
            {needsReview.length === 0 && (
              <Alert severity="success" sx={{ mt: 2 }}>Every formula matches the template.</Alert>
            )}
            {needsReview.map((item) => (
              <ResultRow key={item.key} item={item} busy={busy} onApply={apply} />
            ))}
            <NameList
              title="In the template, but not in the system's data"
              note="These need a new payroll field before a formula can use them. They count as zero for now."
              names={report.notStored}
            />
            <NameList
              title="Template columns the system does not recognize"
              note="These columns are new to the system and need to be set up before they can be filled in."
              names={report.unknownColumns}
            />
            {matching.length > 0 && (
              <Box sx={{ py: 1.5 }}>
                <Typography sx={{ fontWeight: 700, fontSize: '0.92rem', color: '#217346' }}>
                  Matches the template
                </Typography>
                <Typography sx={{ fontSize: '0.82rem', mt: 0.5 }}>
                  {matching.map((r) => fieldLabel(r.key)).join(', ')}
                </Typography>
              </Box>
            )}
          </>
        )}
      </Box>
    </Dialog>
  );
};

export default PayrollTemplateCheck;
