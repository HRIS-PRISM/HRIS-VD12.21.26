import { useState, useEffect } from 'react';
import {
  Autocomplete, Box, Typography, TextField, Button, CircularProgress,
  IconButton, Tooltip, MenuItem, Menu, Popover, InputAdornment, Card, Fade, Snackbar, Alert,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import {
  Add as AddIcon, Close as CloseIcon,
  Search as SearchIcon,
} from '@mui/icons-material';
import axios from 'axios';
import API_BASE_URL from '../../apiConfig';
import usePayrollRealtimeRefresh from '../../hooks/usePayrollRealtimeRefresh';
import LoadingOverlay from '../LoadingOverlay';
import SuccessfulOverlay from '../SuccessfulOverlay';
import { CALCULATION_ORDER, evaluateFormula, formatCurrency } from '../../utils/payrollCalculator';
import {
  FIELDS, STEP_OPTIONS, fieldLabel, parseExpression, parseSteps, parseTypedNumber,
  serializeSteps, tokenLabel, tokensToText, validateSteps,
} from '../../utils/payrollFormulaText';
import PayrollTemplateCheck from './PayrollTemplateCheck';
import PayrollTemplateView from './PayrollTemplateView';
import Appendix33LayoutDialog from './Appendix33LayoutDialog';
import { usePayrollConfig } from '../../hooks/usePayrollFormulas';

const T = {
  accent:      '#6d2323',
  accentDark:  '#5a1d1d',
  accentFaint: 'rgba(109,35,35,0.06)',
  border:      'rgba(109,35,35,0.16)',
  text:        '#1a1a1a',
  muted:       '#6b6b6b',
  divider:     'rgba(0,0,0,0.08)',
  warnBg:      '#fff8e1',
  warnBorder:  'rgba(255,160,0,0.4)',
  warnText:    '#b45309',
  danger:      '#c62828',
  fill:        '#f5f1f1',
  sidebar:     '#f9f5f5',
  selected:    '#efe1e1',
  chipBg:      '#fdf0d5',
  chipText:    '#8a4b08',
};

const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: '0.5px solid rgba(0,0,0,0.09)',
  overflow: 'hidden',
  background: '#ffffff',
});

const PlainButton = styled(Button)({
  borderRadius: 10,
  textTransform: 'none',
  fontWeight: 600,
  fontSize: '0.85rem',
});

const Input = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 10,
    fontSize: '0.9rem',
    backgroundColor: T.fill,
    '& fieldset': { borderColor: 'transparent' },
    '&:hover fieldset': { borderColor: T.border },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
  },
  '& .MuiInputLabel-root.Mui-focused': { color: T.accent },
});

const primaryButtonSx = {
  bgcolor: T.accent,
  color: '#fff',
  '&:hover': { bgcolor: T.accentDark },
  '&:disabled': { bgcolor: '#ddd', color: '#999' },
};
const linkButtonSx = { color: T.accent, '&:hover': { bgcolor: T.accentFaint } };

const FIELD_OPTIONS = FIELDS.map((f) => ({ type: 'field', value: f.value, category: f.category }));

const STEP_LABELS = {
  add: 'Add', subtract: 'Subtract', multiply: 'Multiply by', divide: 'Divide by',
  roundDown: 'Round down', roundUp: 'Round up', round: 'Round off',
  noMoreThan: 'No more than', noLessThan: 'No less than',
};

const ADD_LABELS = {
  add: 'Add an amount (+)', subtract: 'Subtract an amount (−)',
  multiply: 'Multiply by (×)', divide: 'Divide by (÷)',
  roundDown: 'Round down', roundUp: 'Round up', round: 'Round off',
  noMoreThan: 'Set a maximum (no more than)', noLessThan: 'Set a minimum (no less than)',
};

const CHIP_PREFIX = { start: '', add: '+ ', subtract: '− ', multiply: '× ', divide: '÷ ' };

const termsText = (terms) =>
  terms
    .map((t) => `${t.op ? `${t.op === '/' ? '÷' : '×'} ` : ''}${t.value ? tokenLabel(t.value) : '…'}`)
    .join(' ');

// The short text shown on a piece of the formula.
const chipText = (step) => {
  if (step.op in CHIP_PREFIX) return `${CHIP_PREFIX[step.op]}${termsText(step.terms)}`;
  return step.terms.length ? `${STEP_LABELS[step.op]} ${termsText(step.terms)}` : STEP_LABELS[step.op];
};

const TERM_OPTIONS = [
  { value: '*', label: 'Multiply by' },
  { value: '/', label: 'Divide by' },
];

// The picker also reports its own label as text when it loses focus, so text
// matching the current value or an item's name has to resolve back to that item.
const resolveTypedValue = (text, current) => {
  if (current && tokenLabel(current) === text) return current;
  const name = text.trim().toLowerCase();
  return FIELD_OPTIONS.find((o) => tokenLabel(o).toLowerCase() === name) || parseTypedNumber(text);
};

let nextStepId = 1;
const withId = (step) => {
  nextStepId += 1;
  return { ...step, id: nextStepId };
};
const emptyTerm = (op = null) => ({ op, value: null });

const PayrollFormulas = () => {
  const [formulas,      setFormulas]      = useState([]);
  const [loading,       setLoading]       = useState(false);
  const [searchTerm,    setSearchTerm]    = useState('');
  const [successOpen,   setSuccessOpen]   = useState(false);
  const [successAction, setSuccessAction] = useState('create');

  const [creating,      setCreating]      = useState(false);
  const [editing,       setEditing]       = useState(null);
  const [resultKey,     setResultKey]     = useState('');
  const [note,          setNote]          = useState('');
  // null means the formula cannot be written as steps, so it is kept as code.
  const [steps,         setSteps]         = useState(null);
  const [codeText,      setCodeText]      = useState('');
  const [showCode,      setShowCode]      = useState(false);
  const [sampleValues,  setSampleValues]  = useState({});
  const [showCheck,     setShowCheck]     = useState(false);
  const [showTemplate,  setShowTemplate]  = useState(false);
  const [showSettings,  setShowSettings]  = useState(false);
  const [notice,        setNotice]        = useState(null);
  const [editor,        setEditor]        = useState(null);
  const [addAnchor,     setAddAnchor]     = useState(null);
  const { canManageTemplates } = usePayrollConfig();

  const getAuthHeaders = () => ({
    headers: {
      Authorization: `Bearer ${localStorage.getItem('token')}`,
      'Content-Type': 'application/json',
    },
  });

  useEffect(() => { fetchFormulas(); }, []);

  const fetchFormulas = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE_URL}/api/payroll-formulas`, getAuthHeaders());
      setFormulas(res.data);
      return res.data;
    } catch (e) {
      console.error(e);
      return null;
    } finally {
      setLoading(false);
    }
  };

  usePayrollRealtimeRefresh(() => { fetchFormulas(); });

  const openEditor = (formula) => {
    const parsed = formula ? parseSteps(formula.formula_expression) : null;
    setEditing(formula ? { ...formula, parsedSteps: parsed } : null);
    setCreating(!formula);
    setResultKey(formula ? formula.formula_key : '');
    setNote(formula?.description || '');
    if (formula) {
      setSteps(parsed ? parsed.map(withId) : null);
      setCodeText(formula.formula_expression);
    } else {
      setSteps([withId({ op: 'start', terms: [emptyTerm()] })]);
      setCodeText('');
    }
    setShowCode(false);
    setEditor(null);
    setSampleValues({});
  };

  const hasSelection = creating || !!editing;

  // Show the first formula as soon as the list loads, and again after a delete.
  useEffect(() => {
    if (!hasSelection && formulas.length > 0) openEditor(formulas[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formulas, hasSelection]);

  const isCode = steps === null;
  const problem = isCode ? null : validateSteps(steps);
  const expression = isCode ? codeText.trim() : (problem ? '' : serializeSteps(steps));
  const originalExpression = !editing
    ? ''
    : editing.parsedSteps ? serializeSteps(editing.parsedSteps) : editing.formula_expression.trim();
  const formulaChanged = expression !== originalExpression;
  const noteChanged = !!editing && note !== (editing.description || '');
  const dirty = editing ? formulaChanged || noteChanged : creating && (!!expression || !!note);

  const canSave =
    !loading && !!resultKey && !!expression && !problem &&
    (!editing || formulaChanged || noteChanged);

  const selectFormula = (formula) => {
    if (formula === editing || (formula?.id && formula.id === editing?.id)) return;
    if (dirty && !window.confirm('Discard your unsaved changes?')) return;
    openEditor(formula);
  };

  const handleSave = async () => {
    if (editing && formulaChanged &&
        !window.confirm(`Save this change to ${fieldLabel(resultKey)}? Payroll will use it from now on.`)) {
      return;
    }
    try {
      setLoading(true);
      if (editing) {
        // The formula is only sent when it changed, so saving a new note
        // leaves the stored formula untouched.
        await axios.put(
          `${API_BASE_URL}/api/payroll-formulas/${resultKey}`,
          { ...(formulaChanged && { formula_expression: expression }), description: note },
          getAuthHeaders(),
        );
      } else {
        await axios.post(
          `${API_BASE_URL}/api/payroll-formulas`,
          { formula_key: resultKey, formula_expression: expression, description: note },
          getAuthHeaders(),
        );
      }
      const fresh = await fetchFormulas();
      const saved = fresh?.find((f) => f.formula_key === resultKey);
      if (saved) openEditor(saved);
      setSuccessAction(editing ? 'edit' : 'create');
      setSuccessOpen(true);
    } catch (e) {
      alert(e.response?.data?.details || e.response?.data?.error || 'Error saving formula');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Delete the formula for ${fieldLabel(resultKey)}?`)) return;
    try {
      setLoading(true);
      await axios.delete(`${API_BASE_URL}/api/payroll-formulas/${resultKey}`, getAuthHeaders());
      setEditing(null);
      setCreating(false);
      await fetchFormulas();
      setSuccessAction('delete');
      setSuccessOpen(true);
    } catch {
      alert('Error deleting formula');
    } finally {
      setLoading(false);
    }
  };

  const handleUndo = () => openEditor(editing);

  const updateStep = (index, change) =>
    setSteps((p) => p.map((step, i) => (i === index ? { ...step, ...change } : step)));

  const updateTerm = (stepIndex, termIndex, change) =>
    updateStep(stepIndex, {
      terms: steps[stepIndex].terms.map((term, i) => (i === termIndex ? { ...term, ...change } : term)),
    });

  const changeStepOp = (index, op) => {
    const { noValue } = STEP_OPTIONS.find((o) => o.value === op);
    const { terms } = steps[index];
    if (noValue) updateStep(index, { op, terms: [] });
    else updateStep(index, { op, terms: terms.length > 0 ? terms : [emptyTerm()] });
  };

  const addStepWith = (op) => {
    const { noValue } = STEP_OPTIONS.find((o) => o.value === op);
    const index = steps.length;
    setSteps((p) => [...p, withId({ op, terms: noValue ? [] : [emptyTerm()] })]);
    if (!noValue) setEditor({ index, anchor: addAnchor });
    setAddAnchor(null);
  };
  const removeStep = (index) => setSteps((p) => p.filter((_, i) => i !== index));
  const addTerm = (index) => updateStep(index, { terms: [...steps[index].terms, emptyTerm('*')] });
  const removeTerm = (stepIndex, termIndex) =>
    updateStep(stepIndex, { terms: steps[stepIndex].terms.filter((_, i) => i !== termIndex) });

  const renderValuePicker = (stepIndex, termIndex, value) => (
    <Autocomplete
      freeSolo autoSelect selectOnFocus handleHomeEndKeys
      size="small"
      sx={{ flex: '1 1 220px', minWidth: 170 }}
      options={FIELD_OPTIONS}
      groupBy={(option) => option.category}
      getOptionLabel={(option) => (typeof option === 'string' ? option : tokenLabel(option))}
      isOptionEqualToValue={(option, v) => option.value === v.value}
      value={value}
      onChange={(_, picked) => {
        const token = typeof picked === 'string' ? resolveTypedValue(picked, value) : picked;
        updateTerm(stepIndex, termIndex, { value: token });
      }}
      renderInput={(params) => <Input {...params} placeholder="Choose, or type 500 or 9%" />}
    />
  );

  const usedFields = isCode ? [] : [...new Set(
    steps.flatMap((s) => s.terms).filter((t) => t.value?.type === 'field').map((t) => t.value.value),
  )];
  const allSamplesFilled =
    usedFields.length > 0 && usedFields.every((f) => (sampleValues[f] ?? '') !== '');
  const sampleResult = !problem && expression && allSamplesFilled
    ? evaluateFormula(expression, sampleValues)
    : null;

  const stepTotals = isCode ? [] : steps.map((_, i) => {
    if (!allSamplesFilled) return null;
    const part = steps.slice(0, i + 1);
    if (validateSteps(part)) return null;
    const value = evaluateFormula(serializeSteps(part), sampleValues);
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  });

  const availableResults = CALCULATION_ORDER.filter(
    (key) => !formulas.some((f) => f.formula_key === key),
  );

  const describe = (expr) => {
    const tokens = parseExpression(expr);
    return tokens ? tokensToText(tokens) : null;
  };

  const filteredFormulas = formulas.filter((f) =>
    [fieldLabel(f.formula_key), f.description, describe(f.formula_expression)]
      .join(' ')
      .toLowerCase()
      .includes(searchTerm.toLowerCase()),
  );

  const preview = !isCode && expression ? describe(expression) : null;
  const resultName = resultKey ? fieldLabel(resultKey) : 'Result';
  const editStep = editor && steps ? steps[editor.index] : null;
  const title = editing ? fieldLabel(editing.formula_key) : resultKey ? fieldLabel(resultKey) : 'New formula';

  const startNew = () => {
    if (creating) return;
    if (dirty && !window.confirm('Discard your unsaved changes?')) return;
    openEditor(null);
  };

  return (
    <Fade in timeout={400}>
      <Box sx={{ py: { xs: 1, md: 2 }, mt: { xs: 0, md: -2 }, mb: { xs: 1, md: 2 }, width: '100%' }}>
        <SectionCard sx={{ height: 'calc(100vh - 150px)', minHeight: 520, display: 'flex', flexDirection: 'column' }}>
          {/* Header */}
          <Box sx={{ px: { xs: 2, md: 3.5 }, py: 2, borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, flexShrink: 0 }}>
            <Box sx={{ mr: 'auto' }}>
              <Typography sx={{ fontSize: '1.3rem', fontWeight: 800, color: T.accent, lineHeight: 1.25 }}>
                Payroll Formulas
              </Typography>
              <Typography sx={{ fontSize: '0.85rem', color: T.muted }}>
                How each payroll amount is computed.
              </Typography>
            </Box>
            {canManageTemplates && (
              <PlainButton onClick={() => setShowSettings(true)} sx={linkButtonSx}>Template settings</PlainButton>
            )}
            <PlainButton onClick={() => setShowTemplate(true)} sx={linkButtonSx}>View template</PlainButton>
            <PlainButton onClick={() => setShowCheck(true)} sx={linkButtonSx}>Check against template</PlainButton>
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: { xs: 'column', md: 'row' } }}>
            {/* Sidebar */}
            <Box sx={{
              width: { xs: '100%', md: 290 }, flexShrink: 0, bgcolor: T.sidebar,
              borderRight: { md: `1px solid ${T.divider}` }, borderBottom: { xs: `1px solid ${T.divider}`, md: 'none' },
              display: 'flex', flexDirection: 'column', maxHeight: { xs: 260, md: 'none' },
            }}>
              <Box sx={{ p: 2, pb: 1 }}>
                <Input
                  fullWidth size="small" placeholder="Search formulas"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon sx={{ fontSize: 18, color: T.muted }} />
                      </InputAdornment>
                    ),
                  }}
                />
              </Box>

              <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 1.5, py: 1 }}>
                {loading && formulas.length === 0 ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                    <CircularProgress sx={{ color: T.accent }} size={24} />
                  </Box>
                ) : filteredFormulas.length === 0 ? (
                  <Typography sx={{ py: 4, textAlign: 'center', fontSize: '0.85rem', color: T.muted }}>
                    {searchTerm ? 'No formulas match your search.' : 'No formulas yet.'}
                  </Typography>
                ) : filteredFormulas.map((formula) => {
                  const text = describe(formula.formula_expression);
                  const active = !creating && editing?.formula_key === formula.formula_key;
                  return (
                    <Box
                      key={formula.id}
                      role="button" tabIndex={0}
                      onClick={() => selectFormula(formula)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectFormula(formula); } }}
                      sx={{
                        px: 1.5, py: 1.25, mb: 0.5, borderRadius: 2.5, cursor: 'pointer',
                        bgcolor: active ? T.selected : 'transparent',
                        '&:hover': { bgcolor: active ? T.selected : T.accentFaint },
                      }}
                    >
                      <Typography sx={{ fontWeight: 700, fontSize: '0.92rem', color: T.accent }}>
                        {fieldLabel(formula.formula_key)}
                      </Typography>
                      <Typography sx={{ fontSize: '0.84rem', color: text ? T.muted : T.warnText, mt: 0.25 }}>
                        {text ? `= ${text}` : 'Special formula, set up by technical staff'}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>

              <Box sx={{ p: 2, flexShrink: 0 }}>
                <PlainButton
                  fullWidth variant="contained" startIcon={<AddIcon />}
                  onClick={startNew}
                  disabled={availableResults.length === 0}
                  sx={{ ...primaryButtonSx, py: 1.4, fontSize: '0.92rem' }}
                >
                  New formula
                </PlainButton>
              </Box>
            </Box>

            {/* Editor */}
            <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              {!hasSelection ? (
                <Typography sx={{ py: 8, textAlign: 'center', fontSize: '0.9rem', color: T.muted }}>
                  Choose a formula on the left, or add a new one.
                </Typography>
              ) : (
                <>
                  <Box sx={{
                    flex: 1, minHeight: 0, overflowY: 'auto', px: { xs: 2, md: 3.5 }, py: 3,
                    display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, gap: 3,
                  }}>
                    {/* Left column */}
                    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
                          <Typography sx={{ fontSize: '1.7rem', fontWeight: 800, color: T.text, lineHeight: 1.2 }}>
                            {title}
                          </Typography>
                          {editing && dirty && (
                            <Box sx={{ px: 1.5, py: 0.4, borderRadius: 99, bgcolor: T.chipBg, color: T.chipText, fontSize: '0.78rem', fontWeight: 600 }}>
                              Unsaved changes
                            </Box>
                          )}
                        </Box>
                      </Box>

                      {creating && (
                        <Input
                          select fullWidth size="small" label="Which amount do you want to compute?"
                          value={resultKey}
                          onChange={(e) => setResultKey(e.target.value)}
                        >
                          {availableResults.map((key) => (
                            <MenuItem key={key} value={key}>{fieldLabel(key)}</MenuItem>
                          ))}
                        </Input>
                      )}

                      {isCode ? (
                        <Box>
                          <Box sx={{ p: 2, borderRadius: 2, bgcolor: T.warnBg, border: `1px solid ${T.warnBorder}` }}>
                            <Typography sx={{ fontSize: '0.875rem', color: T.warnText, fontWeight: 600 }}>
                              This formula has special rules, so it cannot be edited as simple steps. Please ask technical staff if it needs to change.
                            </Typography>
                          </Box>
                          <PlainButton size="small" onClick={() => setShowCode((p) => !p)} sx={{ mt: 1, color: T.muted }}>
                            {showCode ? 'Hide code' : 'Show code (technical staff only)'}
                          </PlainButton>
                          {showCode && (
                            <Input
                              fullWidth multiline minRows={5} maxRows={12}
                              value={codeText}
                              onChange={(e) => setCodeText(e.target.value)}
                              sx={{ mt: 1, '& .MuiOutlinedInput-root': { fontFamily: 'monospace', fontSize: '0.8rem' } }}
                            />
                          )}
                        </Box>
                      ) : (
                        <>
                          <Box sx={{ p: { xs: 2, md: 2.5 }, borderRadius: 3, border: `1px solid ${T.border}`, bgcolor: '#fff' }}>
                            <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: 0.6 }}>
                              The formula
                            </Typography>

                            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mt: 1.5 }}>
                              <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, color: T.accent, mr: 0.5 }}>
                                {resultName} =
                              </Typography>

                              {steps.map((step, index) => {
                                const incomplete = step.terms.some((t) => !t.value);
                                const open = editor?.index === index;
                                return (
                                  <Box
                                    key={step.id} component="button" type="button"
                                    onClick={(e) => setEditor({ index, anchor: e.currentTarget })}
                                    sx={{
                                      font: 'inherit', fontSize: '0.95rem', fontWeight: 600, cursor: 'pointer',
                                      px: 1.75, py: 0.9, borderRadius: 99, color: incomplete ? T.warnText : T.text,
                                      bgcolor: open ? T.selected : T.fill,
                                      border: `1.5px ${incomplete ? 'dashed' : 'solid'} ${open ? T.accent : incomplete ? T.warnBorder : 'transparent'}`,
                                      '&:hover': { borderColor: T.accent },
                                    }}
                                  >
                                    {chipText(step)}
                                  </Box>
                                );
                              })}

                              <Box
                                component="button" type="button"
                                onClick={(e) => setAddAnchor(e.currentTarget)}
                                sx={{
                                  font: 'inherit', fontSize: '0.95rem', fontWeight: 700, cursor: 'pointer',
                                  display: 'inline-flex', alignItems: 'center', gap: 0.5,
                                  px: 1.75, py: 0.9, borderRadius: 99, bgcolor: 'transparent', color: T.accent,
                                  border: `1.5px dashed ${T.border}`,
                                  '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent },
                                }}
                              >
                                <AddIcon sx={{ fontSize: 18 }} /> Add
                              </Box>
                            </Box>

                            <Typography sx={{ mt: 1.5, fontSize: '0.85rem', color: T.muted }}>
                              Click any piece to change or remove it. Click Add to add another piece.
                            </Typography>
                            {preview && (
                              <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: T.muted }}>
                                Reads as: <b>{resultName} = {preview}</b>
                              </Typography>
                            )}
                          </Box>

                          {!preview && problem && (
                            <Typography sx={{ fontSize: '0.85rem', color: T.warnText, fontWeight: 600 }}>{problem}</Typography>
                          )}
                        </>
                      )}

                      <Box sx={{ mt: 'auto', pt: 2 }}>
                        <Typography sx={{ fontSize: '0.85rem', color: T.muted, mb: 0.75 }}>Note (optional)</Typography>
                        <Input
                          fullWidth size="small"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                        />
                      </Box>
                    </Box>

                    {/* Sample panel */}
                    {!isCode && (
                      <Box sx={{
                        width: { xs: '100%', lg: 330 }, flexShrink: 0, p: 3, borderRadius: 4, bgcolor: T.fill,
                        display: 'flex', flexDirection: 'column', minHeight: 280,
                      }}>
                        <Typography sx={{ fontSize: '1.05rem', fontWeight: 700, color: T.text }}>
                          Test it with example numbers
                        </Typography>
                        <Typography sx={{ fontSize: '0.88rem', color: T.muted, mt: 0.5, mb: 2 }}>
                          Type an example number for each amount. The total after every step then shows on the left.
                        </Typography>

                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                          {usedFields.length === 0 && (
                            <Typography sx={{ fontSize: '0.85rem', color: T.muted }}>
                              Pick an amount in a step to try it here.
                            </Typography>
                          )}
                          {usedFields.map((field) => (
                            <Box key={field} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
                              <Typography sx={{ fontSize: '0.92rem', color: T.text }}>{fieldLabel(field)}</Typography>
                              <Input
                                size="small"
                                value={sampleValues[field] ?? ''}
                                onChange={(e) => {
                                  const { value } = e.target;
                                  if (/^\d*\.?\d*$/.test(value)) setSampleValues((p) => ({ ...p, [field]: value }));
                                }}
                                inputProps={{ inputMode: 'decimal', style: { textAlign: 'right' }, 'aria-label': fieldLabel(field) }}
                                sx={{ width: 150, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
                              />
                            </Box>
                          ))}
                        </Box>

                        <Box sx={{ mt: 'auto', pt: 3, borderTop: `1px solid ${T.divider}` }}>
                          <Typography sx={{ fontSize: '0.88rem', color: T.muted }}>Result</Typography>
                          {sampleResult === null ? (
                            <Typography sx={{ mt: 0.5, fontSize: '0.88rem', color: T.muted }}>
                              Fill in every amount to see the result.
                            </Typography>
                          ) : (
                            <Typography sx={{ fontSize: '2.1rem', fontWeight: 800, color: T.accent, lineHeight: 1.2 }}>
                              {formatCurrency(sampleResult)}
                            </Typography>
                          )}
                        </Box>
                      </Box>
                    )}
                  </Box>

                  {/* Footer */}
                  <Box sx={{ mx: { xs: 2, md: 3.5 }, py: 1.5, borderTop: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.25, flexShrink: 0 }}>
                    {editing && (
                      <PlainButton onClick={handleDelete} disabled={loading} sx={{ color: T.danger, fontSize: '0.92rem' }}>
                        Delete formula
                      </PlainButton>
                    )}
                    <Box sx={{ flex: 1 }} />
                    <PlainButton
                      onClick={handleUndo}
                      disabled={loading || !editing || !dirty}
                      sx={{ bgcolor: T.fill, color: T.muted, px: 2.5, '&:hover': { bgcolor: T.selected } }}
                    >
                      Undo changes
                    </PlainButton>
                    <PlainButton variant="contained" onClick={handleSave} disabled={!canSave} sx={{ ...primaryButtonSx, px: 4 }}>
                      Save
                    </PlainButton>
                  </Box>
                </>
              )}
            </Box>
          </Box>
        </SectionCard>

        <PayrollTemplateCheck open={showCheck} onClose={() => setShowCheck(false)} onApplied={fetchFormulas} />
        <PayrollTemplateView open={showTemplate} onClose={() => setShowTemplate(false)} onApplied={fetchFormulas} />
        {canManageTemplates && (
          <Appendix33LayoutDialog
            open={showSettings}
            onClose={() => setShowSettings(false)}
            onBusy={setLoading}
            onMessage={(message, severity = 'info') => setNotice({ message, severity })}
          />
        )}
        <Snackbar open={Boolean(notice)} autoHideDuration={5000} onClose={() => setNotice(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
          <Alert onClose={() => setNotice(null)} severity={notice?.severity || 'info'}>{notice?.message}</Alert>
        </Snackbar>

        <Menu anchorEl={addAnchor} open={Boolean(addAnchor)} onClose={() => setAddAnchor(null)}>
          {STEP_OPTIONS.map((o) => (
            <MenuItem key={o.value} onClick={() => addStepWith(o.value)}>{ADD_LABELS[o.value]}</MenuItem>
          ))}
        </Menu>

        <Popover
          open={Boolean(editStep)}
          anchorEl={editor?.anchor}
          onClose={() => setEditor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          PaperProps={{ sx: { p: 2.5, width: { xs: '92vw', sm: 460 }, borderRadius: 3 } }}
        >
          {editStep && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: T.text }}>
                {editStep.op === 'start' ? 'Start with' : 'What should this piece do?'}
              </Typography>

              {editStep.op !== 'start' && (
                <Input
                  select fullWidth size="small"
                  value={editStep.op}
                  onChange={(e) => changeStepOp(editor.index, e.target.value)}
                >
                  {STEP_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{ADD_LABELS[o.value]}</MenuItem>)}
                </Input>
              )}

              {editStep.terms.length === 0 ? (
                <Typography sx={{ fontSize: '0.88rem', color: T.muted }}>
                  This works on the total so far. There is nothing else to pick.
                </Typography>
              ) : (
                <>
                  {editStep.terms.map((term, termIndex) => (
                    <Box key={termIndex} sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                      {term.op && (
                        <Input
                          select size="small" sx={{ width: 150 }}
                          value={term.op}
                          onChange={(e) => updateTerm(editor.index, termIndex, { op: e.target.value })}
                        >
                          {TERM_OPTIONS.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
                        </Input>
                      )}
                      {renderValuePicker(editor.index, termIndex, term.value)}
                      {term.op && (
                        <Tooltip title="Remove this part" arrow>
                          <IconButton aria-label="Remove this part" size="small" onClick={() => removeTerm(editor.index, termIndex)}>
                            <CloseIcon sx={{ fontSize: 16 }} />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Box>
                  ))}
                  <Typography sx={{ fontSize: '0.82rem', color: T.muted }}>
                    Choose an amount from the list, or type a number such as 500 or 9%.
                  </Typography>
                  <Box>
                    <PlainButton size="small" onClick={() => addTerm(editor.index)} sx={{ ...linkButtonSx, fontSize: '0.82rem', py: 0, ml: -0.5 }}>
                      + Multiply or divide by another amount
                    </PlainButton>
                  </Box>
                </>
              )}

              {stepTotals[editor.index] !== null && stepTotals[editor.index] !== undefined && (
                <Typography sx={{ fontSize: '0.88rem', color: T.muted }}>
                  With your example numbers, the total after this piece is{' '}
                  <b style={{ color: T.accent }}>{formatCurrency(stepTotals[editor.index])}</b>
                </Typography>
              )}

              <Box sx={{ display: 'flex', alignItems: 'center', mt: 0.5 }}>
                {editStep.op !== 'start' && (
                  <PlainButton onClick={() => { removeStep(editor.index); setEditor(null); }} sx={{ color: T.danger }}>
                    Remove this piece
                  </PlainButton>
                )}
                <Box sx={{ flex: 1 }} />
                <PlainButton variant="contained" onClick={() => setEditor(null)} sx={{ ...primaryButtonSx, px: 3 }}>
                  Done
                </PlainButton>
              </Box>
            </Box>
          )}
        </Popover>

        <LoadingOverlay open={loading} message="Processing…" />
        <SuccessfulOverlay
          open={successOpen}
          action={successAction}
          onClose={() => setSuccessOpen(false)}
        />
      </Box>
    </Fade>
  );
};

export default PayrollFormulas;
