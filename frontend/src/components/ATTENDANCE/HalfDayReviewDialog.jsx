import React, { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  Box,
  Typography,
  TextField,
  IconButton,
  alpha,
} from '@mui/material';
import {
  Close as CloseIcon,
  InfoOutlined as InfoOutlinedIcon,
  KeyboardReturn as KeyboardReturnIcon,
} from '@mui/icons-material';
import {
  HALF_DAY_STATUS,
  DEDUCTION_SOURCE,
  computeSuggestedTardinessFromPunches,
  computeTardinessFromMaxAndRendered,
  getRowMaxRenderedTotal,
  getOfficialScheduleDisplay,
  getSuggestedHalfDayRenderedTotal,
  parseHrDurationToHhMmSs,
} from '../../utils/halfDayReview';
import AttendanceDateTile from './AttendanceDateTile';

/* ── tiny helpers ─────────────────────────────────────────────────── */
const MONO = "'JetBrains Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', monospace";
const INK = '#1f1a2e';
const MUTED = '#6b6b78';
const FAINT = '#a3a3b0';
const LINE = 'rgba(0,0,0,0.08)';

const isEmpty = (v) => String(v ?? '').trim() === '';

const toSec = (t) => {
  if (!t || t === '00:00:00') return 0;
  const p = String(t).split(':').map(Number);
  return (p[0] || 0) * 3600 + (p[1] || 0) * 60 + (p[2] || 0);
};

const fromSec = (total) => {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const normDuration = (v) => (String(v ?? '').trim() ? parseHrDurationToHhMmSs(String(v).trim()) : null);

/* ── date helpers ─────────────────────────────────────────────────── */
const parseDate = (dateStr) => {
  if (!dateStr) return null;
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/* ── punch display helper ─────────────────────────────────────────── */
const punchVal = (v) => {
  if (!v || String(v).trim() === '' || String(v).trim() === '—' || String(v).includes('00:00:00 AM') || String(v).includes('00:00:00 PM')) return null;
  return String(v).trim();
};

/* ── colours per mode ─────────────────────────────────────────────── */
const PALETTES = {
  approve: {
    accent: '#6a3fd0',
    accentDark: '#5230b0',
    faint: 'rgba(106,63,208,0.06)',
    soft: 'rgba(106,63,208,0.10)',
    border: 'rgba(106,63,208,0.22)',
    headerBg: '#f5f1fe',
    ink: '#2b1a5c',
  },
  reject: {
    accent: '#6d2323',
    accentDark: '#5a1d1d',
    faint: 'rgba(109,35,35,0.05)',
    soft: 'rgba(109,35,35,0.09)',
    border: 'rgba(109,35,35,0.20)',
    headerBg: '#fbf4f4',
    ink: '#3d1414',
  },
};

/* ── pieces ───────────────────────────────────────────────────────── */
const SectionTitle = ({ children, tag, right }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: INK }}>{children}</Typography>
    {tag && (
      <Box sx={{
        px: 0.75, py: 0.15, borderRadius: '4px', border: `1px solid ${LINE}`,
        fontSize: '0.56rem', fontWeight: 700, letterSpacing: '.08em', color: MUTED, fontFamily: MONO,
      }}>
        {tag}
      </Box>
    )}
    {right && <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.75 }}>{right}</Box>}
  </Box>
);

const MissingPill = () => (
  <Box component="span" sx={{
    display: 'inline-block', px: 0.9, py: 0.2, borderRadius: '5px',
    bgcolor: 'rgba(211,47,47,0.08)', color: '#c62828', fontSize: '0.66rem', fontWeight: 700,
  }}>
    Missing
  </Box>
);

/** Official vs device punch, one row each — mirrors the table so HR sees exactly what was detected. */
const AttendanceGrid = ({ official, punches, C }) => {
  const cols = ['Time IN', 'Break IN', 'Break OUT', 'Time OUT'];
  const cellSx = { px: 1.25, py: 1, fontFamily: MONO, fontSize: '0.74rem', whiteSpace: 'nowrap' };
  return (
    <Box sx={{ border: `1px solid ${LINE}`, borderRadius: '10px', overflowX: 'auto' }}>
      <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 460 }}>
        <thead>
          <tr>
            <Box component="th" sx={{ ...cellSx, width: 120 }} />
            {cols.map((c) => (
              <Box component="th" key={c} sx={{
                ...cellSx, textAlign: 'left', fontFamily: 'inherit', fontSize: '0.6rem',
                fontWeight: 700, letterSpacing: '.07em', textTransform: 'uppercase', color: FAINT,
              }}>
                {c}
              </Box>
            ))}
          </tr>
        </thead>
        <tbody>
          <Box component="tr" sx={{ borderTop: `1px solid ${LINE}` }}>
            <Box component="td" sx={{ ...cellSx, fontFamily: 'inherit' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Box sx={{ width: 7, height: 7, borderRadius: '2px', bgcolor: alpha(C.accent, 0.25) }} />
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: INK }}>Official</Typography>
              </Box>
            </Box>
            {official.map((v, i) => (
              <Box component="td" key={cols[i]} sx={{ ...cellSx, color: v ? INK : FAINT }}>{v || '—'}</Box>
            ))}
          </Box>
          <Box component="tr" sx={{ borderTop: `1px solid ${LINE}`, bgcolor: C.faint }}>
            <Box component="td" sx={{ ...cellSx, fontFamily: 'inherit' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: C.accent }} />
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: C.accent }}>Device punch</Typography>
              </Box>
            </Box>
            {punches.map((p, i) => (
              <Box component="td" key={cols[i]} sx={{ ...cellSx, fontWeight: 700, color: p.value ? INK : FAINT }}>
                {p.value || (p.required ? <MissingPill /> : '—')}
              </Box>
            ))}
          </Box>
        </tbody>
      </Box>
    </Box>
  );
};

const FieldLabel = ({ children, required }) => (
  <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: INK, mb: 0.6 }}>
    {children}
    {required && <Box component="span" sx={{ color: '#d32f2f', ml: 0.3 }}>*</Box>}
  </Typography>
);

const inputSx = (C) => ({
  '& .MuiOutlinedInput-root': {
    borderRadius: '9px', bgcolor: '#fff', height: 44,
    '& fieldset': { borderColor: 'rgba(0,0,0,0.14)' },
    '&:hover fieldset': { borderColor: C.border },
    '&.Mui-focused fieldset': { borderColor: C.accent, borderWidth: '1.5px' },
  },
});

/** Duration input + suggestion card; clicking the chip fills the input. */
const SuggestionField = ({ label, required, value, onChange, suggestion, suggestionHint, onApply, C }) => (
  <Box>
    <FieldLabel required={required}>{label}</FieldLabel>
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1.35fr' }, gap: 1 }}>
      <TextField
        size="small"
        fullWidth
        value={value}
        onChange={onChange}
        placeholder="HH:MM:SS"
        inputProps={{ style: { fontFamily: MONO, fontSize: '0.86rem', letterSpacing: '.04em' } }}
        sx={inputSx(C)}
      />
      <Box sx={{
        display: 'flex', alignItems: 'center', gap: 1, pl: 1.25, pr: 0.5, minHeight: 44,
        borderRadius: '9px', bgcolor: C.soft,
      }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: C.ink, lineHeight: 1.25 }}>Suggestion:</Typography>
          <Typography sx={{ fontSize: '0.6rem', color: MUTED, lineHeight: 1.3 }}>{suggestionHint}</Typography>
        </Box>
        <Box
          component="button"
          type="button"
          onClick={onApply}
          sx={{
            display: 'inline-flex', alignItems: 'center', gap: 0.6, flexShrink: 0,
            height: 34, px: 1.25, border: 'none', borderRadius: '7px',
            bgcolor: C.accent, color: '#fff', cursor: 'pointer',
            fontFamily: MONO, fontSize: '0.78rem', fontWeight: 700,
            boxShadow: `0 2px 6px ${alpha(C.accent, 0.3)}`,
            transition: 'background-color 0.15s',
            '&:hover': { bgcolor: C.accentDark },
          }}
        >
          {suggestion}
          <KeyboardReturnIcon sx={{ fontSize: 13 }} />
        </Box>
      </Box>
    </Box>
  </Box>
);

const InfoNote = ({ children, C }) => (
  <Box sx={{
    display: 'flex', alignItems: 'flex-start', gap: 1, px: 1.5, py: 1.25,
    borderRadius: '10px', bgcolor: C.soft,
  }}>
    <InfoOutlinedIcon sx={{ fontSize: 17, color: C.accent, mt: 0.1, flexShrink: 0 }} />
    <Typography sx={{ fontSize: '0.76rem', color: C.ink, lineHeight: 1.55 }}>{children}</Typography>
  </Box>
);

/* ════════════════════════════════════════════════════════════════════
   MAIN COMPONENT
   ════════════════════════════════════════════════════════════════════ */
export default function HalfDayReviewDialog({ open, mode, row, moduleType, onClose, onConfirm }) {
  const isApprove = mode === 'approve';
  const C = isApprove ? PALETTES.approve : PALETTES.reject;

  /* derived from row */
  const suggested = row ? computeSuggestedTardinessFromPunches(row, moduleType) : {};
  const maxOfficialTotal = row ? getRowMaxRenderedTotal(row, moduleType) : '00:00:00';
  const officialSchedule = row ? getOfficialScheduleDisplay(row, moduleType) : null;
  const officialHalfSuggestion = row ? getSuggestedHalfDayRenderedTotal(row) : '00:00:00';
  const timeIN = row ? punchVal(row.timeIN) : null;
  const timeOUT = row ? punchVal(row.timeOUT) : null;
  const showMorningField = Boolean(timeIN);
  const showAfternoonField = Boolean(timeOUT);
  const parsedDate = parseDate(row?.date);
  const dayName = parsedDate ? parsedDate.toLocaleDateString('en-US', { weekday: 'long' }) : '';
  const detectedSide =
    timeIN && timeOUT
      ? 'Shortfall vs schedule'
      : timeIN && !timeOUT
        ? 'Time IN only'
        : !timeIN && timeOUT
          ? 'Time OUT only'
          : 'No punches';

  /* state */
  const [renderedMorning, setRenderedMorning] = useState('');
  const [renderedAfternoon, setRenderedAfternoon] = useState('');
  const [renderedTouched, setRenderedTouched] = useState(false);
  const [hrTardinessTotal, setHrTardinessTotal] = useState('');
  const [hrTardinessTouched, setHrTardinessTouched] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!open || !row) return;
    setRenderedMorning('');
    setRenderedAfternoon('');
    setRenderedTouched(false);
    setHrTardinessTotal(suggested.suggestedTardinessRegular || '');
    setHrTardinessTouched(false);
    setNote('');
  }, [open, row, moduleType]);

  /* approve: per-segment fallback when the official half suggestion is unavailable */
  const maxAM = row?.formattedFacultyMaxRenderedTimeAM || '00:00:00';
  const maxPM = row?.formattedFacultyMaxRenderedTimePM || '00:00:00';
  const hasHalfSuggestion = officialHalfSuggestion !== '00:00:00';
  const suggestionHint = hasHalfSuggestion ? 'Click to auto-fill · ½ of AM+PM official' : 'Click to auto-fill · max for this half';

  /* total rendered preview */
  const totalRenderedPreview = useMemo(() => {
    const total = toSec(normDuration(renderedMorning)) + toSec(normDuration(renderedAfternoon));
    return total === 0 ? null : fromSec(total);
  }, [renderedMorning, renderedAfternoon]);

  const maxSec = toSec(maxOfficialTotal);
  const renderedPct = totalRenderedPreview && maxSec > 0
    ? Math.min(100, (toSec(totalRenderedPreview) / maxSec) * 100)
    : 0;

  /* guards */
  const canConfirmApprove =
    renderedTouched &&
    ((showMorningField && !isEmpty(renderedMorning)) ||
      (showAfternoonField && !isEmpty(renderedAfternoon)));
  const canConfirmReject = hrTardinessTouched && !isEmpty(hrTardinessTotal);
  const canConfirm = isApprove ? canConfirmApprove : canConfirmReject;

  /* submit */
  const handleConfirm = () => {
    if (!row) return;
    const date = String(row.date).slice(0, 10);
    if (isApprove) {
      if (!canConfirmApprove) return;
      const normAM = normDuration(renderedMorning);
      const normPM = normDuration(renderedAfternoon);
      const trimmed = fromSec(toSec(normAM) + toSec(normPM));
      onConfirm({
        date,
        status: HALF_DAY_STATUS.APPROVED,
        detectedReason: 'xor_punch',
        note: note.trim(),
        renderedTotal: trimmed,
        renderedRegular: trimmed,
        renderedMorning: normAM,
        renderedAfternoon: normPM,
        deductionSource: DEDUCTION_SOURCE.EARNINGS,
      });
    } else {
      if (!canConfirmReject) return;
      const trimmedTard = hrTardinessTotal.trim();
      onConfirm({
        date,
        status: HALF_DAY_STATUS.REJECTED,
        detectedReason: 'xor_punch',
        note: note.trim(),
        suggestedTardinessMorning: suggested.suggestedTardinessMorning,
        suggestedTardinessAfternoon: suggested.suggestedTardinessAfternoon,
        suggestedTardinessRegular: suggested.suggestedTardinessRegular,
        hrTardinessTotal: trimmedTard,
        hrTardinessRegular: trimmedTard,
        hrTardinessMorning: null,
        hrTardinessAfternoon: null,
        deductionSource: DEDUCTION_SOURCE.ATTENDANCE,
      });
    }
    onClose();
  };

  if (!row) return null;

  const official = officialSchedule?.hasSchedule
    ? [officialSchedule.officialTimeIN, officialSchedule.officialBreaktimeIN, officialSchedule.officialBreaktimeOUT, officialSchedule.officialTimeOUT]
    : [null, null, null, null];
  const punches = [
    { value: timeIN, required: true },
    { value: punchVal(row.breaktimeIN) },
    { value: punchVal(row.breaktimeOUT) },
    { value: timeOUT, required: true },
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        sx: {
          borderRadius: '16px',
          overflow: 'hidden',
          bgcolor: '#fff',
          boxShadow: '0 12px 44px rgba(0,0,0,0.16)',
        },
      }}
    >
      {/* ── HEADER ── */}
      <Box sx={{
        px: 2.5, py: 2.25, bgcolor: C.headerBg, borderBottom: `1px solid ${C.border}`,
        display: 'flex', alignItems: 'center', gap: 1.75,
      }}>
        <AttendanceDateTile date={row.date} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography sx={{ fontSize: '1.05rem', fontWeight: 800, color: INK, lineHeight: 1.25 }}>
              {isApprove ? 'Confirm half day' : 'Not a half day'}
            </Typography>
            <Box sx={{
              display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.3,
              borderRadius: '999px', bgcolor: C.accent,
            }}>
              <Box sx={{ width: 5, height: 5, borderRadius: '50%', bgcolor: alpha('#fff', 0.85) }} />
              <Typography sx={{ fontSize: '0.58rem', fontWeight: 800, color: '#fff', letterSpacing: '.08em' }}>
                {isApprove ? 'APPROVE' : 'DENY'}
              </Typography>
            </Box>
          </Box>
          <Typography sx={{ fontSize: '0.74rem', color: MUTED, fontFamily: MONO, mt: 0.4 }}>
            {String(row.date).slice(0, 10)}{dayName ? ` · ${dayName}` : ''}
          </Typography>
        </Box>
        <IconButton
          size="small"
          onClick={onClose}
          sx={{
            alignSelf: 'flex-start', width: 32, height: 32,
            bgcolor: '#fff', color: MUTED, border: `1px solid ${LINE}`,
            '&:hover': { bgcolor: '#fff', color: INK, borderColor: 'rgba(0,0,0,0.18)' },
          }}
        >
          <CloseIcon sx={{ fontSize: 15 }} />
        </IconButton>
      </Box>

      {/* ── BODY ── */}
      <Box sx={{ px: 2.5, pt: 2.25, pb: 2.5 }}>
        {/* attendance */}
        <SectionTitle
          right={(
            <>
              <Typography sx={{ fontSize: '0.68rem', color: MUTED }}>Detected</Typography>
              <Box sx={{ px: 1, py: 0.3, borderRadius: '999px', bgcolor: C.soft, fontSize: '0.66rem', fontWeight: 700, color: C.accent }}>
                {detectedSide}
              </Box>
            </>
          )}
        >
          Attendance
        </SectionTitle>
        <AttendanceGrid official={official} punches={punches} C={C} />

        <Box sx={{ borderTop: `1px solid ${LINE}`, my: 2.25 }} />

        {isApprove ? (
          <>
            <SectionTitle tag="HR OVERRIDE">Rendered time</SectionTitle>
            <Typography sx={{ fontSize: '0.78rem', color: MUTED, lineHeight: 1.55, mt: -0.5, mb: 1.75 }}>
              Enter rendered hours worked. The deficiency will be deducted in Earnings Management (leave credits).
            </Typography>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
              {showMorningField && (
                <SuggestionField
                  label="AM rendered"
                  value={renderedMorning}
                  onChange={(e) => { setRenderedTouched(true); setRenderedMorning(e.target.value); }}
                  suggestion={hasHalfSuggestion ? officialHalfSuggestion : maxAM}
                  suggestionHint={suggestionHint}
                  onApply={() => { setRenderedTouched(true); setRenderedMorning(hasHalfSuggestion ? officialHalfSuggestion : maxAM); }}
                  C={C}
                />
              )}
              {showAfternoonField && (
                <SuggestionField
                  label="PM rendered"
                  value={renderedAfternoon}
                  onChange={(e) => { setRenderedTouched(true); setRenderedAfternoon(e.target.value); }}
                  suggestion={hasHalfSuggestion ? officialHalfSuggestion : maxPM}
                  suggestionHint={suggestionHint}
                  onApply={() => { setRenderedTouched(true); setRenderedAfternoon(hasHalfSuggestion ? officialHalfSuggestion : maxPM); }}
                  C={C}
                />
              )}

              {/* total rendered summary */}
              <Box sx={{ border: `1px solid ${LINE}`, borderRadius: '10px', px: 1.75, pt: 1.5, pb: 1.25 }}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
                  <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: INK }}>Total rendered</Typography>
                  <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75 }}>
                    <Typography sx={{ fontSize: '1rem', fontWeight: 800, fontFamily: MONO, color: totalRenderedPreview ? INK : FAINT, letterSpacing: '.04em' }}>
                      {totalRenderedPreview || '--:--:--'}
                    </Typography>
                    <Typography sx={{ fontSize: '0.66rem', color: FAINT, fontFamily: MONO }}>of {maxOfficialTotal}</Typography>
                  </Box>
                </Box>
                <Box sx={{ mt: 1.1, height: 5, borderRadius: 3, bgcolor: 'rgba(0,0,0,0.06)', overflow: 'hidden' }}>
                  <Box sx={{ width: `${renderedPct}%`, height: '100%', bgcolor: C.accent, borderRadius: 3, transition: 'width 0.25s' }} />
                </Box>
                <Box sx={{ borderTop: `1px solid ${LINE}`, mt: 1.25, pt: 1, display: 'flex', justifyContent: 'space-between', gap: 1 }}>
                  <Typography sx={{ fontSize: '0.68rem', color: MUTED }}>Deficiency → leave credits</Typography>
                  <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, fontFamily: MONO, color: totalRenderedPreview ? C.accent : FAINT }}>
                    {totalRenderedPreview ? computeTardinessFromMaxAndRendered(maxOfficialTotal, totalRenderedPreview) : '–'}
                  </Typography>
                </Box>
              </Box>

              <InfoNote C={C}>
                <strong>Tardiness will not be included</strong> in Total Tardiness, Late Total, or the DTR late column for this day.
              </InfoNote>
            </Box>
          </>
        ) : (
          <>
            <SectionTitle tag="HR OVERRIDE">Total tardiness</SectionTitle>
            <Typography sx={{ fontSize: '0.78rem', color: MUTED, lineHeight: 1.55, mt: -0.5, mb: 1.75 }}>
              This day will <Box component="strong" sx={{ color: C.accent }}>not</Box> be counted as a half day. Enter total tardiness to add to Late Total.
            </Typography>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
              <SuggestionField
                label="Total tardiness"
                required
                value={hrTardinessTotal}
                onChange={(e) => { setHrTardinessTouched(true); setHrTardinessTotal(e.target.value); }}
                suggestion={suggested.suggestedTardinessRegular || '00:00:00'}
                suggestionHint="Click to auto-fill · computed from punches"
                onApply={() => { setHrTardinessTouched(true); setHrTardinessTotal(suggested.suggestedTardinessRegular || '00:00:00'); }}
                C={C}
              />
              <InfoNote C={C}>
                <strong>No leave credit deduction.</strong> The tardiness above is added to Late Total for this day.
              </InfoNote>
            </Box>
          </>
        )}

        {/* ── note ── */}
        <Box sx={{ mt: 2.25 }}>
          <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: INK, mb: 0.6 }}>
            Note <Box component="span" sx={{ fontWeight: 500, color: FAINT }}>· optional</Box>
          </Typography>
          <TextField
            fullWidth
            multiline
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note for this decision…"
            sx={{
              '& .MuiOutlinedInput-root': {
                borderRadius: '9px', fontSize: '0.82rem', bgcolor: '#fff',
                '& fieldset': { borderColor: 'rgba(0,0,0,0.14)' },
                '&:hover fieldset': { borderColor: C.border },
                '&.Mui-focused fieldset': { borderColor: C.accent, borderWidth: '1.5px' },
              },
            }}
          />
        </Box>
      </Box>

      {/* ── FOOTER ── */}
      <Box sx={{
        px: 2.5, py: 1.75,
        display: 'flex', justifyContent: 'flex-end', gap: 1.25,
        borderTop: `1px solid ${LINE}`,
      }}>
        <Box
          component="button"
          type="button"
          onClick={onClose}
          sx={{
            height: 40, px: 2.5, borderRadius: '9px', bgcolor: '#fff',
            border: '1px solid rgba(0,0,0,0.15)', color: INK,
            fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
            '&:hover': { bgcolor: 'rgba(0,0,0,0.03)' },
          }}
        >
          Cancel
        </Box>
        <Box
          component="button"
          type="button"
          onClick={handleConfirm}
          disabled={!canConfirm}
          sx={{
            height: 40, px: 2.75, borderRadius: '9px', border: 'none',
            bgcolor: canConfirm ? C.accent : alpha(C.accent, 0.12),
            color: canConfirm ? '#fff' : alpha(C.accent, 0.45),
            fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 700,
            cursor: canConfirm ? 'pointer' : 'not-allowed',
            transition: 'background-color 0.15s',
            '&:hover': canConfirm ? { bgcolor: C.accentDark } : {},
          }}
        >
          {isApprove ? 'Confirm half day' : 'Mark as not half day'}
        </Box>
      </Box>
    </Dialog>
  );
}
