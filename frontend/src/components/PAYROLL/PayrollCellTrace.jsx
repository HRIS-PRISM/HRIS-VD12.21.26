import React, { useState } from 'react';
import { Box, ButtonBase, IconButton, Paper, Portal, Tooltip, Typography } from '@mui/material';
import { ArrowBack, ChevronRight, Close } from '@mui/icons-material';

const ACCENT = '#6d2323';
const MUTED = '#6b7280';
const BORDER = 'rgba(109,35,35,0.14)';
export const TRACE_CELL_COLOR = { line: '#217346', fill: '#e2f0d9' };
export const TRACE_SOURCE_COLOR = { line: '#2f75b5', fill: '#ddebf7' };

/** Value box in the panel header; typeable like a spreadsheet formula bar when the cell can be edited. */
const TraceValueInput = ({ editor }) => {
  const [draft, setDraft] = useState(null);
  return (
    <input
      value={draft ?? editor.display}
      inputMode="decimal"
      autoComplete="off"
      aria-label="Cell value"
      onFocus={(e) => {
        const n = Number(String(editor.value ?? '').replace(/,/g, ''));
        setDraft(!Number.isFinite(n) || n === 0 ? '' : String(editor.value).replace(/,/g, ''));
        const el = e.currentTarget;
        requestAnimationFrame(() => el.select());
      }}
      onChange={(e) => /^[\d.,]*$/.test(e.target.value) && setDraft(e.target.value)}
      onBlur={() => {
        const d = draft;
        setDraft(null);
        if (d !== null) editor.onCommit(d);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
      style={{
        width: 120,
        textAlign: 'right',
        font: 'inherit',
        fontSize: '1.05rem',
        fontWeight: 700,
        padding: '4px 8px',
        border: '1px solid #217346',
        borderRadius: 6,
        outline: 'none',
      }}
    />
  );
};

const SourceRow = ({ source, currentView, onGoTo }) => {
  const onThisView = source.target?.viewKey === currentView;
  const content = (
    <>
      <Box
        sx={{
          width: 10,
          height: 10,
          flexShrink: 0,
          borderRadius: '2px',
          bgcolor: onThisView ? TRACE_SOURCE_COLOR.fill : 'transparent',
          border: `1.5px solid ${onThisView ? TRACE_SOURCE_COLOR.line : '#bdbdbd'}`,
        }}
      />
      <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.84rem', textAlign: 'left' }}>
        {source.label}
        {source.target && !onThisView && (
          <Box component="span" sx={{ color: MUTED, fontSize: '0.74rem' }}>
            {` · ${source.sheet}`}
          </Box>
        )}
      </Typography>
      <Typography sx={{ fontSize: '0.84rem', fontWeight: 600 }}>{source.valueText}</Typography>
      <ChevronRight sx={{ fontSize: 18, color: source.target ? MUTED : 'transparent' }} />
    </>
  );
  const rowSx = { display: 'flex', alignItems: 'center', gap: 1, width: '100%', px: 1, py: 0.5, borderRadius: 1 };
  if (!source.target) return <Box sx={rowSx}>{content}</Box>;
  return (
    <ButtonBase
      onClick={() => onGoTo(source.target)}
      aria-label={`Show how ${source.label} is computed`}
      sx={{ ...rowSx, '&:hover': { bgcolor: 'rgba(109,35,35,0.06)' } }}
    >
      {content}
    </ButtonBase>
  );
};

/** Floating panel showing how the clicked payroll cell got its amount. */
const PayrollCellTrace = ({ trace, editor, employeeName, currentView, canGoBack, onGoTo, onBack, onClose }) => (
  <Portal>
    <Paper
      elevation={8}
      role="region"
      aria-label="How this amount is computed"
      sx={{
        position: 'fixed',
        right: 24,
        bottom: 60, // clears the app's fixed footer
        zIndex: 1202,
        width: 'min(420px, calc(100vw - 32px))',
        maxHeight: 'min(70vh, calc(100vh - 140px))', // stays between the top bar and footer
        overflowY: 'auto',
        borderRadius: 2,
        border: `1px solid ${BORDER}`,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1.5, py: 1, borderBottom: `1px solid ${BORDER}` }}>
        {canGoBack && (
          <Tooltip title="Back">
            <IconButton size="small" onClick={onBack} aria-label="Back">
              <ArrowBack fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.72rem', color: MUTED }} noWrap>
            {employeeName}
          </Typography>
          <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: ACCENT }}>
            {trace.label}
          </Typography>
        </Box>
        {editor ? (
          <TraceValueInput key={editor.key} editor={{ ...editor, display: trace.valueText }} />
        ) : (
          <Typography sx={{ fontSize: '1.05rem', fontWeight: 700 }}>{trace.valueText}</Typography>
        )}
        <IconButton size="small" onClick={onClose} aria-label="Close">
          <Close fontSize="small" />
        </IconButton>
      </Box>

      <Box sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {trace.note && <Typography sx={{ fontSize: '0.84rem' }}>{trace.note}</Typography>}
        {trace.hint && <Typography sx={{ fontSize: '0.8rem', color: MUTED }}>{trace.hint}</Typography>}
        {trace.description && (
          <Typography sx={{ fontSize: '0.8rem', color: MUTED }}>{trace.description}</Typography>
        )}

        {trace.sources.length > 0 && (
          <Box>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: MUTED, px: 1, mb: 0.25 }}>
              Comes from
            </Typography>
            {trace.sources.map((source) => (
              <SourceRow
                key={`${source.label}-${source.target?.viewKey}-${source.target?.colIdx}`}
                source={source}
                currentView={currentView}
                onGoTo={onGoTo}
              />
            ))}
          </Box>
        )}

        {trace.template?.differs && (
          <Box sx={{ bgcolor: '#fff4e5', border: '1px solid #f5c98a', borderRadius: 1, p: 1 }}>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: '#8a4b00' }}>
              Differs from the Excel template
            </Typography>
            <Typography sx={{ fontSize: '0.8rem', color: '#8a4b00' }}>
              The template computes {trace.template.resultText} using {trace.template.formulaText}.
            </Typography>
          </Box>
        )}
      </Box>
    </Paper>
  </Portal>
);

export default PayrollCellTrace;
