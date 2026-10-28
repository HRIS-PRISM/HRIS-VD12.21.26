import API_BASE_URL from '../../apiConfig';
import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Popover,
  TextField,
  Tooltip,
  Typography,
  alpha,
} from '@mui/material';
import { AccessTime, CalendarMonthOutlined, EditCalendar, EventRepeat } from '@mui/icons-material';

// Sched. override (Attendance Modification → FILL column).
// Replaces the Official Time of ONE date without touching the
// employee's weekly schedule — e.g. a webinar day that ends at 4:00 PM instead of 6:00 PM,
// so no undertime is charged. Backend: /attendance/api/official-time-overrides.

const T = {
  accent: '#6d2323',
  accentFaint: 'rgba(109,35,35,0.06)',
  title: '#3d1414',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  warnBg: '#FFF4E0',
  warnInk: '#8A5300',
  font: "'Poppins', sans-serif",
};

const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
const errMsg = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

const CLOCK_RE = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i;

/** "07:00:00 AM" → "07:00" for <input type="time">. */
const toInputTime = (value) => {
  const m = String(value ?? '').trim().match(CLOCK_RE);
  if (!m) return '';
  let hh = Number(m[1]);
  const mer = (m[3] || '').toUpperCase();
  if (mer === 'PM' && hh < 12) hh += 12;
  if (mer === 'AM' && hh === 12) hh = 0;
  return `${String(hh).padStart(2, '0')}:${m[2]}`;
};

/** "16:00" → "04:00:00 PM" (the format officialtime stores). */
const fromInputTime = (value) => {
  const m = String(value ?? '').match(/^(\d{2}):(\d{2})$/);
  if (!m) return '';
  const hh = Number(m[1]);
  const mer = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(h12).padStart(2, '0')}:${m[2]}:00 ${mer}`;
};

/** "07:00:00 AM" → "7:00 AM". */
const shortClock = (value) => {
  const m = String(value ?? '').trim().match(CLOCK_RE);
  if (!m) return '—';
  return `${Number(m[1])}:${m[2]}${m[3] ? ` ${m[3].toUpperCase()}` : ''}`;
};

const fmtDate = (ymd) => {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd || '—';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
};

const isBlankClock = (v) => !v || /^00:00(:00)?(\s*(AM|PM))?$/i.test(String(v).trim());

/** "16:00" → "04:00 PM" for the time field. */
const displayTime = (hhmm) => {
  const m = String(hhmm ?? '').match(/^(\d{2}):(\d{2})$/);
  if (!m) return '';
  const hh = Number(m[1]);
  return `${String(hh % 12 === 0 ? 12 : hh % 12).padStart(2, '0')}:${m[2]} ${hh >= 12 ? 'PM' : 'AM'}`;
};

/**
 * What a user may type: "7:00pm", "7pm", "700 pm", "07:00 AM", "19:00", "7".
 * Without AM/PM, hours 1–11 reuse `fallbackMer` (the field's current AM/PM). → "HH:mm" or null.
 */
const parseTypedTime = (text, fallbackMer = 'AM') => {
  const m = String(text ?? '').trim().match(/^(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?(?:m\.?)?$/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2] ?? 0);
  if (mm > 59) return null;
  const mer = m[3] ? (m[3].toLowerCase() === 'p' ? 'PM' : 'AM') : null;
  if (mer) {
    if (hh < 1 || hh > 12) return null;
    hh = (hh % 12) + (mer === 'PM' ? 12 : 0);
  } else if (hh >= 1 && hh <= 11) {
    hh += fallbackMer === 'PM' ? 12 : 0;
  } else if (hh > 23) {
    return null;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

const QUARTER_CHIPS = Array.from({ length: 48 }, (_, i) => {
  const h12 = Math.floor(i / 4) + 1;
  return { h12, mm: (i % 4) * 15, label: `${String(h12).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}` };
});

/**
 * Typeable time field (any exact time) with a popup of 15-minute shortcuts.
 * value / onChange use "HH:mm" (24h); '' = empty.
 */
function ClockTimeField({ value, onChange, disabled, sx }) {
  const [text, setText] = useState(displayTime(value));
  const [anchor, setAnchor] = useState(null);
  const [mer, setMer] = useState('AM');

  useEffect(() => { setText(displayTime(value)); }, [value]);

  const currentMer = value ? (Number(value.slice(0, 2)) >= 12 ? 'PM' : 'AM') : mer;

  const commit = () => {
    const raw = text.trim();
    if (!raw) { onChange(''); return; }
    const parsed = parseTypedTime(raw, currentMer);
    if (parsed) { onChange(parsed); setText(displayTime(parsed)); } else { setText(displayTime(value)); }
  };

  const openPopup = (e) => { setMer(currentMer); setAnchor(e.currentTarget.closest('.MuiInputBase-root') || e.currentTarget); };

  const to24 = (h12, mm, m) => `${String((h12 % 12) + (m === 'PM' ? 12 : 0)).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  const switchMer = (next) => {
    setMer(next);
    if (value) {
      const hh = Number(value.slice(0, 2));
      onChange(`${String((hh % 12) + (next === 'PM' ? 12 : 0)).padStart(2, '0')}:${value.slice(3, 5)}`);
    }
  };

  const [vh, vm] = value ? [Number(value.slice(0, 2)), Number(value.slice(3, 5))] : [null, null];

  return (
    <>
      <TextField
        size="small"
        fullWidth
        value={text}
        placeholder="hh:mm AM"
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
        sx={sx}
        InputProps={{
          endAdornment: (
            <InputAdornment position="end">
              <IconButton size="small" edge="end" onClick={openPopup} disabled={disabled} aria-label="Pick a time" sx={{ color: T.accent }}>
                <AccessTime sx={{ fontSize: 18 }} />
              </IconButton>
            </InputAdornment>
          ),
        }}
      />
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { mt: 0.75, p: 1.5, width: 332, maxWidth: '92vw', borderRadius: '16px', boxShadow: '0 12px 40px rgba(0,0,0,0.22)', bgcolor: '#fff' } } }}
      >
        <Box sx={{ display: 'flex', p: '3px', mb: 1.25, bgcolor: alpha(T.accent, 0.1), borderRadius: '10px' }}>
          {['AM', 'PM'].map((m) => (
            <Box
              key={m}
              component="button"
              type="button"
              onClick={() => switchMer(m)}
              sx={{
                flex: 1, py: 0.9, border: 'none', borderRadius: '8px', cursor: 'pointer',
                fontFamily: T.font, fontSize: '0.8rem', fontWeight: 700,
                bgcolor: currentMer === m ? '#7b2630' : 'transparent',
                color: currentMer === m ? '#fff' : T.accent,
                transition: 'background-color 0.15s',
              }}
            >
              {m}
            </Box>
          ))}
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 0.75 }}>
          {QUARTER_CHIPS.map(({ h12, mm, label }) => {
            const selected = vh != null && (vh % 12 || 12) === h12 && vm === mm && (vh >= 12 ? 'PM' : 'AM') === currentMer;
            return (
              <Box
                key={label}
                component="button"
                type="button"
                onClick={() => { onChange(to24(h12, mm, currentMer)); setAnchor(null); }}
                sx={{
                  py: 0.85, px: 0, border: `1px solid ${selected ? '#7b2630' : alpha(T.accent, 0.15)}`, borderRadius: '8px',
                  bgcolor: selected ? '#7b2630' : '#fff', color: selected ? '#fff' : T.text, cursor: 'pointer',
                  fontFamily: T.font, fontSize: '0.74rem', fontWeight: selected ? 700 : 600,
                  '&:hover': { bgcolor: selected ? '#7b2630' : T.accentFaint, borderColor: T.accent },
                }}
              >
                {label}
              </Box>
            );
          })}
        </Box>
      </Popover>
    </>
  );
}

/** FILL column button — opens the override dialog for this day. */
export const ScheduleOverrideButton = ({ onClick }) => (
  <Tooltip title="Use a different Official Time for this day only (e.g. a webinar that ends early)" placement="top">
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        width: '100%', height: 32, boxSizing: 'border-box', px: 1,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
        borderRadius: '8px', border: `1px dashed ${alpha(T.accent, 0.45)}`,
        bgcolor: alpha(T.accent, 0.04), color: T.accent, cursor: 'pointer',
        fontFamily: T.font, fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap',
        transition: 'background-color 0.15s, border-color 0.15s',
        '&:hover': { bgcolor: alpha(T.accent, 0.1), borderColor: T.accent },
      }}
    >
      <EditCalendar sx={{ fontSize: 14 }} />
      Sched. override
    </Box>
  </Tooltip>
);

/** FILL column chip for a day that already has an override — click to edit / remove. */
export const ScheduleOverrideChip = ({ record, onClick }) => {
  const ov = record?.officialTimeOverride;
  if (!ov) return null;
  const usual = `${shortClock(ov.originalOfficialTimeIN)} – ${shortClock(ov.originalOfficialTimeOUT)}`;
  return (
    <Tooltip
      title={`Official Time changed for this day only (usual ${usual}${ov.reason ? ` · ${ov.reason}` : ''}). Click to edit or remove.`}
      placement="top"
    >
      <Box
        component="button"
        type="button"
        onClick={onClick}
        sx={{
          width: '100%', minHeight: 32, boxSizing: 'border-box', px: 1, py: 0.25,
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
          borderRadius: '8px', border: `1px solid ${alpha(T.accent, 0.45)}`,
          bgcolor: alpha(T.accent, 0.08), color: T.accent, cursor: 'pointer',
          fontFamily: T.font, fontSize: '0.72rem', fontWeight: 700, lineHeight: 1.2,
          '&:hover': { bgcolor: alpha(T.accent, 0.14), borderColor: T.accent },
        }}
      >
        <EventRepeat sx={{ fontSize: 14, flexShrink: 0 }} />
        <span>{shortClock(record.officialTimeIN)} – {shortClock(record.officialTimeOUT)}</span>
      </Box>
    </Tooltip>
  );
};

/**
 * Dialog. `target` = { record } | null. The parent patches its rows from the callbacks:
 *   onSaved(overrides[])  — rows returned by the server for the saved dates
 *   onRemoved(record)     — the override on record.date was deleted
 */
/**
 * Starting times for the dialog, "HH:mm". A day that already has an override shows that override;
 * otherwise the times actually recorded for the day (Time In / Time Out, and the break when both
 * are recorded), falling back to the official schedule where nothing was recorded.
 */
const prefillTimes = (record) => {
  const clock = (v) => (isBlankClock(v) ? '' : toInputTime(v));
  const official = {
    timeIN: clock(record.officialTimeIN),
    timeOUT: clock(record.officialTimeOUT),
    breakIN: clock(record.officialBreaktimeIN),
    breakOUT: clock(record.officialBreaktimeOUT),
  };
  if (record.officialTimeOverride) return { ...official, fromPunches: false };
  const punch = {
    timeIN: clock(record.timeIN),
    timeOUT: clock(record.timeOUT),
    breakIN: clock(record.breaktimeIN),
    breakOUT: clock(record.breaktimeOUT),
  };
  if (!punch.timeIN || !punch.timeOUT) return { ...official, fromPunches: false };
  const hasBreak = punch.breakIN && punch.breakOUT;
  return {
    timeIN: punch.timeIN,
    timeOUT: punch.timeOUT,
    breakIN: hasBreak ? punch.breakIN : official.breakIN,
    breakOUT: hasBreak ? punch.breakOUT : official.breakOUT,
    fromPunches: true,
  };
};

export default function AttendanceScheduleOverride({ target, onClose, onSaved, onRemoved }) {
  const record = target?.record || null;
  const existing = record?.officialTimeOverride || null;

  const [timeIN, setTimeIN] = useState('');
  const [timeOUT, setTimeOUT] = useState('');
  const [breakIN, setBreakIN] = useState('');
  const [breakOUT, setBreakOUT] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!record) return;
    const pre = prefillTimes(record);
    setTimeIN(pre.timeIN);
    setTimeOUT(pre.timeOUT);
    setBreakIN(pre.breakIN);
    setBreakOUT(pre.breakOUT);
    setReason(record.officialTimeOverride?.reason || '');
    setBusy(false);
    setError('');
  }, [record]);

  const usual = useMemo(() => {
    if (!record) return '';
    const src = existing
      ? { i: existing.originalOfficialTimeIN, o: existing.originalOfficialTimeOUT }
      : { i: record.officialTimeIN, o: record.officialTimeOUT };
    return isBlankClock(src.i) && isBlankClock(src.o) ? 'none' : `${shortClock(src.i)} – ${shortClock(src.o)}`;
  }, [record, existing]);

  if (!record) return null;

  const save = async () => {
    if (!timeIN || !timeOUT) { setError('Set both Time In and Time Out.'); return; }
    if (!!breakIN !== !!breakOUT) { setError('Set both Break In and Break Out, or leave both blank.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await axios.post(
        `${API_BASE_URL}/attendance/api/official-time-overrides`,
        {
          personID: record.personID,
          dates: [String(record.date || '').slice(0, 10)],
          officialTimeIN: fromInputTime(timeIN),
          officialTimeOUT: fromInputTime(timeOUT),
          officialBreaktimeIN: fromInputTime(breakIN),
          officialBreaktimeOUT: fromInputTime(breakOUT),
          reason: reason.trim(),
        },
        authHeaders(),
      );
      onSaved?.(data?.overrides || []);
      onClose?.();
    } catch (e) {
      setError(errMsg(e, 'Could not save the schedule override.'));
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true); setError('');
    try {
      await axios.delete(`${API_BASE_URL}/attendance/api/official-time-overrides/${existing.id}`, authHeaders());
      onRemoved?.(record);
      onClose?.();
    } catch (e) {
      setError(errMsg(e, 'Could not remove the schedule override.'));
      setBusy(false);
    }
  };

  const inputSx = {
    '& .MuiOutlinedInput-root': {
      borderRadius: '10px',
      bgcolor: '#fff',
      fontFamily: T.font,
      fontSize: '0.88rem',
      color: T.text,
      '& fieldset': { borderColor: alpha(T.accent, 0.25) },
      '&:hover fieldset': { borderColor: alpha(T.accent, 0.5) },
      '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1 },
    },
    '& .MuiOutlinedInput-input': { py: '10px' },
  };

  const field = (label, hint, input) => (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography sx={{ fontFamily: T.font, fontSize: '0.74rem', fontWeight: 700, color: T.title, mb: 0.6 }}>
        {label}
        {hint && <Box component="span" sx={{ fontWeight: 400, color: T.muted }}> ({hint})</Box>}
      </Typography>
      {input}
    </Box>
  );

  const timeField = (label, hint, value, setValue) =>
    field(label, hint, <ClockTimeField value={value} onChange={setValue} disabled={busy} sx={inputSx} />);

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      maxWidth="xs"
      fullWidth
      PaperProps={{ sx: { borderRadius: '18px', overflow: 'hidden', boxShadow: '0 24px 60px rgba(0,0,0,0.3)' } }}
    >
      <DialogTitle
        sx={{
          px: 3, py: 2.25,
          background: 'linear-gradient(135deg, #8B2E35 0%, #6d2323 60%, #5a1d1d 100%)',
          color: '#fff', fontFamily: T.font, fontWeight: 800, fontSize: '1.05rem',
        }}
      >
        {existing ? 'Edit Official Time Override' : 'Override Official Time'}
      </DialogTitle>

      <DialogContent sx={{ px: 3, pt: '20px !important', pb: 2.5, bgcolor: '#fff' }}>
        <Typography sx={{ fontFamily: T.font, fontSize: '0.8rem', color: T.muted, lineHeight: 1.55, mb: 2 }}>
          Applies to this day only — the weekly Official Time is not changed. Late and
          undertime for this day are computed from the times you set here.
        </Typography>

        <Box
          sx={{
            display: 'flex', alignItems: 'center', gap: 1, mb: 2.25, px: 1.5, py: 1.1,
            bgcolor: T.warnBg, color: T.warnInk, border: `1px solid ${alpha(T.warnInk, 0.18)}`,
            borderRadius: '12px', fontFamily: T.font, fontSize: '0.78rem', fontWeight: 700,
          }}
        >
          <CalendarMonthOutlined sx={{ fontSize: 16, flexShrink: 0 }} />
          <span>{fmtDate(record.date)} · usual schedule: {usual}</span>
        </Box>

        <Box sx={{ display: 'flex', gap: 1.75, mb: 2 }}>
          {timeField('Time In', null, timeIN, setTimeIN)}
          {timeField('Time Out', null, timeOUT, setTimeOUT)}
        </Box>
        {prefillTimes(record).fromPunches && (
          <Typography sx={{ fontFamily: T.font, fontSize: '0.72rem', color: T.muted, mt: -1, mb: 1.5 }}>
            Filled from this day&apos;s recorded times — change them if the official time should differ.
          </Typography>
        )}

        <Box sx={{ display: 'flex', gap: 1.75, mb: 2 }}>
          {timeField('Break In', 'optional', breakIN, setBreakIN)}
          {timeField('Break Out', 'optional', breakOUT, setBreakOUT)}
        </Box>

        {field('Reason', null, (
          <TextField
            size="small"
            fullWidth
            placeholder="e.g. Webinar"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            inputProps={{ maxLength: 255 }}
            disabled={busy}
            sx={inputSx}
          />
        ))}

        {error && <Alert severity="error" sx={{ mt: 2, borderRadius: '10px', fontFamily: T.font }}>{error}</Alert>}
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 2, gap: 1, bgcolor: '#fbf6f6', borderTop: `1px solid ${alpha(T.accent, 0.08)}` }}>
        {existing && (
          <Button onClick={remove} disabled={busy} color="error" sx={{ mr: 'auto', fontFamily: T.font, textTransform: 'none', fontWeight: 700 }}>
            Remove override
          </Button>
        )}
        <Button onClick={onClose} disabled={busy} sx={{ fontFamily: T.font, textTransform: 'none', color: T.muted, fontWeight: 700, px: 2.5 }}>
          Cancel
        </Button>
        <Button
          onClick={save}
          disabled={busy}
          variant="contained"
          disableElevation
          sx={{
            fontFamily: T.font, textTransform: 'none', fontWeight: 700, px: 3.5, py: 1,
            borderRadius: '10px', bgcolor: '#7b2630', boxShadow: '0 4px 12px rgba(109,35,35,0.35)',
            '&:hover': { bgcolor: '#5a1d1d' },
          }}
        >
          {busy ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Save'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
