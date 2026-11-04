import API_BASE_URL from '../../apiConfig';
import { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  Alert,
  Box,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  ListSubheader,
  Menu,
  MenuItem,
  Select,
  TextField,
  Tooltip,
  Typography,
  alpha,
} from '@mui/material';
import {
  BeachAccess,
  Block,
  Close,
  CheckCircle,
  VisibilityOutlined,
  ExpandMore,
  History,
  Restore,
  InfoOutlined,
  WarningAmber,
} from '@mui/icons-material';

// Fill Leave (Attendance Modification → FILL REMARKS).
// Fill: pick a leave type (with balances) → confirm the deduction → the day is filed as
// HR-approved leave and the balance is deducted (backend: /leave_request/attendance-fill).
// View: shows the fill and lets HR void it (credits + previous DTR data restored) while
// the month is not yet in payroll.

const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  divider: 'rgba(0,0,0,0.08)',
  sub: '#f5f5f7',
  line: 'rgba(0,0,0,0.1)',
  warnBg: '#FFF4E0',
  warnInk: '#8A5300',
  bad: '#C62828',
  good: '#1F7A6A',
  leave: '#2e7d32', // same green as "On Leave" in the DTR
  font: "'Poppins', sans-serif",
  // Attendance Modification panel tones
  panelBg: '#f8f0f0',
  tile: '#f3e4e4',
  title: '#3d1414',
  cardLine: 'rgba(0,0,0,0.07)',
};

const CODE_TONES = { VL: '#1F5FA8', SL: '#B23A3A', SPL: '#7B4FA0', FL: '#B26A00', CTO: '#1F7A6A', SC: '#5A6B1F' };
const toneOf = (code) => CODE_TONES[String(code || '').toUpperCase()] || T.accent;

const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
const errMsg = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

// Same roles as the Leave Requests override: they may fill without the manager step and past a holiday (reason required).
const isPrivilegedRole = () => {
  try {
    const payload = JSON.parse(atob(localStorage.getItem('token').split('.')[1]));
    return ['admin', 'administrator', 'superadmin', 'technical'].includes(String(payload.role || payload.userRole || '').toLowerCase());
  } catch {
    return false;
  }
};

const days = (hours) => (Number(hours) || 0) / 8;
const fmtDays = (hours) => `${days(hours).toFixed(3)} d`;
const fmtTime = (v) => {
  const s = String(v || '').trim();
  if (!s) return '—';
  const m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}${m[3] ? ` ${m[3].toUpperCase()}` : ''}` : s;
};
const fmtDate = (ymd) => {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd || '—';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
const fmtDateTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

export const parseLeaveFill = (raw) => {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
};

/**
 * The fill on an attendance row, or null. `leave_fill` only stores the leave request id,
 * who filled it and the pre-fill times; the leave type and charge come from the view's
 * leave_fill_* columns (joined from that leave request).
 */
export const leaveFillOf = (record) => {
  const fill = parseLeaveFill(record?.leave_fill);
  if (!fill) return null;
  return {
    ...fill,
    leave_code: record.leave_fill_code || '',
    leave_description: record.leave_fill_description || record.leave_fill_code || 'Leave',
    charge_to: record.leave_fill_charge_to || record.leave_fill_code || '',
  };
};

const TIME_FIELDS = [
  ['timeIN', 'Time in'],
  ['breaktimeIN', 'Break in'],
  ['breaktimeOUT', 'Break out'],
  ['timeOUT', 'Time out'],
];

// ─── Small building blocks ─────────────────────────────────────────────────
const CodeTag = ({ code }) => (
  <Typography component="span" sx={{ display: 'inline-block', fontSize: '0.66rem', fontWeight: 800, color: toneOf(code), bgcolor: alpha(toneOf(code), 0.1), borderRadius: 1, px: 0.7, py: 0.05, mr: 0.75, lineHeight: 1.5, fontFamily: T.font, flexShrink: 0 }}>
    {code}
  </Typography>
);

const SectionTitle = ({ children, right }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.9 }}>
    <Typography sx={{ fontSize: '0.82rem', fontWeight: 800, color: T.title, fontFamily: T.font }}>{children}</Typography>
    {right}
  </Box>
);

const InfoCell = ({ label, children, wide = false }) => (
  <Box sx={{ gridColumn: wide ? '1 / -1' : 'auto', bgcolor: '#fff', border: `1px solid ${T.cardLine}`, borderRadius: '10px', px: 1.5, py: 1, minWidth: 0 }}>
    <Typography sx={{ fontSize: '0.66rem', fontWeight: 600, color: T.muted, mb: 0.2, fontFamily: T.font }}>{label}</Typography>
    <Typography component="div" sx={{ fontSize: '0.84rem', fontWeight: 600, color: T.text, fontFamily: T.font, display: 'flex', alignItems: 'center', minWidth: 0 }}>
      {children}
    </Typography>
  </Box>
);

/** White card with a numbered header — one card per job (read-only details vs. the inputs). */
const StepCard = ({ step, title, right, children }) => (
  <Box sx={{ bgcolor: '#fff', border: `1px solid ${T.cardLine}`, borderRadius: '12px', overflow: 'hidden', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, borderBottom: `1px solid ${T.divider}` }}>
      <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: T.accent, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.66rem', fontWeight: 800, fontFamily: T.font, flexShrink: 0 }}>
        {step}
      </Box>
      <Typography sx={{ fontSize: '0.86rem', fontWeight: 800, color: T.title, fontFamily: T.font, flex: 1, minWidth: 0 }}>{title}</Typography>
      {right}
    </Box>
    <Box sx={{ px: 2, py: 1.5, flex: 1, display: 'flex', flexDirection: 'column' }}>{children}</Box>
  </Box>
);

/** Label → value row in the read-only details list. */
const DefRow = ({ label, children }) => (
  <Box sx={{ display: 'grid', gridTemplateColumns: '118px minmax(0, 1fr)', gap: 1, alignItems: 'center', py: 0.7, borderBottom: `1px dashed ${T.divider}`, '&:last-of-type': { borderBottom: 'none' } }}>
    <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontFamily: T.font }}>{label}</Typography>
    <Typography component="div" sx={{ fontSize: '0.8rem', fontWeight: 600, color: T.text, fontFamily: T.font, display: 'flex', alignItems: 'center', minWidth: 0 }}>
      {children}
    </Typography>
  </Box>
);

/** Small caps label above a group inside a StepCard. */
const SubLabel = ({ children, right }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.75 }}>
    <Typography sx={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.muted, fontFamily: T.font }}>{children}</Typography>
    {right}
  </Box>
);


/** One "Charge to" option: code tag + leave name + remaining balance (dropdown value and menu items). */
const BalanceOptionRow = ({ balance }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', minWidth: 0 }}>
    <CodeTag code={balance.code} />
    <Typography noWrap sx={{ fontSize: '0.82rem', fontWeight: 600, color: T.text, fontFamily: T.font, minWidth: 0 }}>{balance.description}</Typography>
    <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: balance.remaining_hours > 0 ? toneOf(balance.code) : T.faint, ml: 'auto', pl: 1.5, fontFamily: T.font, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
      {fmtDays(balance.remaining_hours)} <Box component="span" sx={{ color: T.muted, fontWeight: 500 }}>left</Box>
    </Typography>
  </Box>
);

const Chip = ({ children, color = T.good }) => (
  <Typography component="span" sx={{ fontSize: '0.62rem', fontWeight: 700, color, bgcolor: alpha(color, 0.1), borderRadius: 5, px: 0.9, py: 0.15, fontFamily: T.font }}>
    {children}
  </Typography>
);

// Modal shell — same vibe as Attendance Modification: white header with a pink icon tile, pink body, white cards.
const paperSx = {
  borderRadius: '16px',
  overflow: 'hidden',
  border: '1px solid rgba(0,0,0,0.08)',
  boxShadow: '0 24px 64px -16px rgba(40,10,10,0.32), 0 4px 12px rgba(0,0,0,0.06)',
  fontFamily: T.font,
};

const DialogHeader = ({ icon: Icon, title, subtitle, onClose }) => (
  <DialogTitle sx={{ p: 0 }}>
    <Box sx={{ px: 3, py: 2, bgcolor: '#fff', borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <Box sx={{ width: 42, height: 42, borderRadius: '12px', bgcolor: T.tile, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon sx={{ fontSize: 21, color: T.accent }} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontSize: '1.02rem', fontWeight: 800, color: T.title, lineHeight: 1.25, fontFamily: T.font }}>{title}</Typography>
        <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.accentMid, mt: 0.2, fontFamily: T.font }}>{subtitle}</Typography>
      </Box>
      {onClose && (
        <IconButton onClick={onClose} aria-label="Close" sx={{ width: 34, height: 34, borderRadius: '10px', color: T.muted, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}>
          <Close sx={{ fontSize: 19 }} />
        </IconButton>
      )}
    </Box>
  </DialogTitle>
);

const btnBaseSx = {
  minHeight: 38, px: 2.25, borderRadius: '10px', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75,
  fontSize: '0.8rem', fontWeight: 700, fontFamily: T.font, whiteSpace: 'nowrap',
  transition: 'background-color 0.15s, border-color 0.15s, box-shadow 0.15s',
  '&:disabled': { bgcolor: '#f1f1f1', color: '#a6a6a6', borderColor: '#e0e0e0', boxShadow: 'none', cursor: 'not-allowed' },
};

/** Solid burgundy (or red for destructive) — same as the page's contained buttons. */
const PrimaryBtn = ({ children, onClick, disabled, danger = false, icon }) => {
  const c = danger ? T.bad : T.accent;
  const dark = danger ? '#8e1c1c' : T.accentDark;
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      disabled={disabled}
      sx={{
        ...btnBaseSx, flex: 1, bgcolor: c, color: '#fff', border: `1.5px solid ${c}`,
        boxShadow: `0 2px 6px ${alpha(c, 0.32)}`,
        '&:hover:not(:disabled)': { bgcolor: dark, borderColor: dark, boxShadow: `0 3px 10px ${alpha(c, 0.38)}` },
      }}
    >
      {icon}
      {children}
    </Box>
  );
};

/** Outlined Cancel / Close (burgundy), or outlined red for a destructive first step. */
const GhostBtn = ({ children, onClick, disabled, danger = false, icon = null, sx = {} }) => {
  const c = danger ? T.bad : T.accent;
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      disabled={disabled}
      sx={{
        ...btnBaseSx, bgcolor: '#fff', color: c, border: `1.5px solid ${alpha(c, 0.55)}`,
        boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
        '&:hover:not(:disabled)': { bgcolor: alpha(c, 0.06), borderColor: c },
        ...sx,
      }}
    >
      {icon}
      {children}
    </Box>
  );
};

const fieldSx = {
  '& .MuiOutlinedInput-root': {
    borderRadius: 2, fontSize: '0.85rem', bgcolor: '#fff', fontFamily: T.font,
    '& fieldset': { borderColor: T.line },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
  },
};

// ─── Row pieces ────────────────────────────────────────────────────────────
/** Outlined button under "Fill Schd." — opens the leave type dropdown. */
export const FillLeaveButton = ({ onClick }) => (
  <Tooltip title="File this day as HR-approved leave and deduct a leave balance" placement="top">
    <Box
      component="button"
      type="button"
      onClick={(e) => onClick(e.currentTarget)}
      sx={{
        width: '100%', height: 32, boxSizing: 'border-box', pl: 1.25, pr: 0.75,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.4,
        borderRadius: '8px', border: `1px solid ${alpha(T.accent, 0.45)}`,
        bgcolor: '#fff', color: T.accent, cursor: 'pointer',
        fontFamily: T.font, fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap',
        transition: 'background-color 0.15s, border-color 0.15s',
        '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent },
      }}
    >
      Fill Leave
      <ExpandMore sx={{ fontSize: 17 }} />
    </Box>
  </Tooltip>
);

/** FILL column button for a leave-filled day — opens the leave details (view / void). */
export const LeaveFillChip = ({ fill, onClick }) => (
  <Tooltip title="Click to view details or void this leave" placement="top">
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        width: '100%', minHeight: 32, boxSizing: 'border-box', pl: 0.6, pr: 0.5,
        display: 'flex', alignItems: 'center', gap: 0.6, minWidth: 0,
        borderRadius: '8px', cursor: 'pointer', fontFamily: T.font, textAlign: 'left',
        border: `1px solid ${alpha(T.leave, 0.4)}`,
        borderBottom: `2px solid ${alpha(T.leave, 0.6)}`,
        bgcolor: alpha(T.leave, 0.1),
        boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
        transition: 'background-color 0.12s, box-shadow 0.12s, transform 0.08s',
        '&:hover': { bgcolor: alpha(T.leave, 0.17), boxShadow: `0 2px 6px ${alpha(T.leave, 0.22)}` },
        '&:active': { transform: 'translateY(1px)', boxShadow: 'none' },
      }}
    >
      <Box component="span" sx={{ px: 0.6, borderRadius: '5px', bgcolor: T.leave, color: '#fff', fontSize: '0.6rem', fontWeight: 800, lineHeight: 1.7, flexShrink: 0 }}>
        {fill.charge_to && fill.charge_to !== fill.leave_code ? `${fill.leave_code}→${fill.charge_to}` : fill.leave_code}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, py: 0.3 }}>
        <Typography noWrap sx={{ fontSize: '0.72rem', fontWeight: 700, color: T.leave, fontFamily: T.font, lineHeight: 1.2 }}>
          {fill.leave_description || fill.leave_code}
        </Typography>
        <Typography noWrap sx={{ fontSize: '0.58rem', fontWeight: 500, color: alpha(T.leave, 0.75), fontFamily: T.font, lineHeight: 1.2 }}>
          Click to view details
        </Typography>
      </Box>
      <VisibilityOutlined sx={{ fontSize: 16, color: T.leave, flexShrink: 0 }} />
    </Box>
  </Tooltip>
);

// ─── Leave type dropdown ───────────────────────────────────────────────────
const blockReason = (ctx, canOverride = false) => {
  if (!ctx) return null;
  if (ctx.noLeaveBenefits) return 'Job Order / Contract of Service employees have no leave benefits.';
  if (ctx.alreadyFilled) return 'This day is already filled as leave.';
  if (ctx.payrollLockedMonths?.length) return `${ctx.payrollLockedMonths.join(', ')} is already in payroll.`;
  if (ctx.holiday && !canOverride) return `Holiday: ${ctx.holiday.reason}. Leave is not counted on holidays.`;
  if (!ctx.officialTime) return 'No official time on this day.';
  if (ctx.existingRequest) {
    return `A ${ctx.existingRequest.leave_description || ctx.existingRequest.leave_code} request already exists for this day. Handle it in Leave Requests.`;
  }
  return null;
};

const bestChargeFor = (type, ctx, hours) => {
  const codes = type?.allowed_charge_codes || [];
  const enough = codes.find((c) => (ctx.balances?.[c]?.remaining_hours || 0) + 1e-9 >= hours);
  return enough || codes[0] || type?.code;
};

const LeaveTypeMenu = ({ anchorEl, record, onClose, onPick }) => {
  const [ctx, setCtx] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!anchorEl || !record) return undefined;
    let alive = true;
    setCtx(null);
    setError('');
    setLoading(true);
    axios
      .get(`${API_BASE_URL}/leaveRoute/leave_request/attendance-fill/options`, {
        ...authHeaders(),
        params: { employeeNumber: record.personID, date: record.date },
      })
      .then((res) => alive && setCtx(res.data))
      .catch((e) => alive && setError(errMsg(e, 'Could not load leave types.')))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [anchorEl, record]);

  const canOverride = useMemo(isPrivilegedRole, []);
  const blocked = blockReason(ctx, canOverride);
  const types = useMemo(() => {
    if (!ctx) return [];
    const usable = (t) => t.allowed_charge_codes.some((c) => (ctx.balances?.[c]?.remaining_hours || 0) > 0);
    return [...ctx.leaveTypes].sort((a, b) => Number(usable(b)) - Number(usable(a)));
  }, [ctx]);

  return (
    <Menu
      anchorEl={anchorEl}
      open={!!anchorEl}
      onClose={onClose}
      PaperProps={{ sx: { minWidth: 300, maxWidth: 360, maxHeight: 420, borderRadius: '12px', border: '1px solid rgba(0,0,0,0.08)', boxShadow: '0 12px 32px -8px rgba(40,10,10,0.25), 0 2px 6px rgba(0,0,0,0.06)', mt: 0.5 } }}
      MenuListProps={{ dense: true, sx: { py: 0.5 } }}
    >
      <ListSubheader sx={{ lineHeight: 1.4, py: 1.1, mb: 0.5, fontFamily: T.font, fontSize: '0.66rem', fontWeight: 800, color: T.accent, bgcolor: T.panelBg, letterSpacing: '0.08em', borderBottom: `1px solid ${T.divider}` }}>
        FILL LEAVE · {fmtDate(record?.date)}
      </ListSubheader>
      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
          <CircularProgress size={20} sx={{ color: T.accent }} />
        </Box>
      )}
      {!loading && error && (
        <Typography sx={{ px: 2, py: 1, fontSize: '0.76rem', color: T.bad, fontFamily: T.font }}>{error}</Typography>
      )}
      {!loading && blocked && (
        <Box sx={{ mx: 1.5, my: 0.5, px: 1.25, py: 1, borderRadius: 1.5, bgcolor: T.warnBg, display: 'flex', gap: 0.75 }}>
          <Block sx={{ fontSize: 15, color: T.warnInk, mt: 0.1 }} />
          <Typography sx={{ fontSize: '0.74rem', color: T.warnInk, fontFamily: T.font, lineHeight: 1.45 }}>{blocked}</Typography>
        </Box>
      )}
      {!loading && !blocked && ctx?.holiday && canOverride && (
        <Box sx={{ mx: 1.5, my: 0.5, px: 1.25, py: 1, borderRadius: 1.5, bgcolor: T.warnBg, display: 'flex', gap: 0.75 }}>
          <WarningAmber sx={{ fontSize: 15, color: T.warnInk, mt: 0.1 }} />
          <Typography sx={{ fontSize: '0.74rem', color: T.warnInk, fontFamily: T.font, lineHeight: 1.45 }}>
            Holiday: {ctx.holiday.reason}. HR override available — a reason is required.
          </Typography>
        </Box>
      )}
      {!loading && ctx && !ctx.noLeaveBenefits &&
        types.map((t) => {
          const charge = bestChargeFor(t, ctx, Number(t.day_hours) || ctx.hoursPerDay);
          const anyBalance = t.allowed_charge_codes.some((c) => (ctx.balances?.[c]?.remaining_hours || 0) > 0);
          const own = ctx.balances?.[t.code]?.remaining_hours ?? t.remaining_hours;
          return (
            <MenuItem
              key={t.code}
              disabled={!!blocked || !anyBalance}
              onClick={() => onPick(t, ctx)}
              sx={{ py: 0.9, mx: 0.5, borderRadius: '8px', fontFamily: T.font, '&:hover': { bgcolor: T.accentFaint } }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', gap: 1, minWidth: 0 }}>
                <CodeTag code={t.code} />
                <Typography sx={{ fontSize: '0.8rem', fontFamily: T.font, flex: 1, minWidth: 0 }} noWrap>{t.description}</Typography>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: own > 0 ? T.text : T.faint, fontFamily: T.font, fontVariantNumeric: 'tabular-nums' }}>
                    {anyBalance || own > 0 ? fmtDays(own) : 'No balance'}
                  </Typography>
                  {charge !== t.code && anyBalance && (
                    <Typography sx={{ fontSize: '0.62rem', color: T.warnInk, fontFamily: T.font }}>uses {charge}</Typography>
                  )}
                </Box>
              </Box>
            </MenuItem>
          );
        })}
    </Menu>
  );
};

// ─── Confirm & deduct dialog ───────────────────────────────────────────────
const FillLeaveDialog = ({ open, record, leaveType, ctx, onClose, onDone }) => {
  // Fixed-day grants (Wellness etc.) are 8 h a day; VL/SL/FL follow the official time (server decides per type).
  const hoursPerDay = Number(leaveType?.day_hours) || Number(ctx?.hoursPerDay) || 8;
  const [chargeTo, setChargeTo] = useState('');
  const [hoursInput, setHoursInput] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [holidayReason, setHolidayReason] = useState('');
  const [approvalReason, setApprovalReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !leaveType || !ctx) return;
    setChargeTo(bestChargeFor(leaveType, ctx, hoursPerDay));
    setHoursInput(String(hoursPerDay));
    setOverrideReason('');
    setHolidayReason('');
    setApprovalReason('');
    setError('');
    setSubmitting(false);
  }, [open, leaveType, ctx, hoursPerDay]);

  if (!open || !leaveType || !ctx) return null;

  const chargeBalances = leaveType.allowed_charge_codes.map((c) => ctx.balances?.[c] || { code: c, description: c, remaining_hours: 0 });
  const selected = chargeBalances.find((b) => b.code === chargeTo) || chargeBalances[0];
  const hours = parseFloat(hoursInput) || 0;
  const changed = Math.abs(hours - hoursPerDay) > 0.0001;
  const before = selected?.remaining_hours || 0;
  const after = before - hours;
  const insufficient = hours > before + 1e-9;
  const holidayOverride = !!ctx.holiday;
  const canSubmit = !submitting && hours > 0 && !insufficient && approvalReason.trim().length >= 10 && (!holidayOverride || !!holidayReason.trim());
  const ot = ctx.officialTime;
  const week = ctx.officialWeek || { days: [], weeklyHours: 0 };
  const empName = ctx.employeeName || `${record?.firstName || ''} ${record?.lastName || ''}`.trim();

  const submit = async () => {
    setSubmitting(true);
    setError('');
    try {
      const res = await axios.post(
        `${API_BASE_URL}/leaveRoute/leave_request/attendance-fill`,
        {
          employeeNumber: record.personID,
          leave_date: record.date,
          leave_code: leaveType.code,
          charge_to: selected.code,
          deduction_hours: hours,
          rate_decimal: Number((hours / hoursPerDay).toFixed(3)),
          override_reason: changed ? overrideReason.trim() : null,
          approval_override_reason: approvalReason.trim(),
          ...(holidayOverride ? { allow_non_working_days: true, non_working_override_reason: holidayReason.trim() } : {}),
        },
        authHeaders(),
      );
      onDone(res.data);
    } catch (e) {
      setError(errMsg(e, 'Could not fill leave.'));
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} maxWidth="md" fullWidth
      PaperProps={{ sx: paperSx }}>
      <DialogHeader icon={BeachAccess} title={`Fill Leave · ${leaveType.description}`} subtitle={`${fmtDate(record.date)} · filed and approved by HR in one step`} onClose={submitting ? undefined : onClose} />
      <DialogContent sx={{ p: 2, bgcolor: T.panelBg }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5, alignItems: 'stretch' }}>
          {/* ① What is being filed — read-only */}
          <StepCard step={1} title="Request details" right={<Chip>HR approved on confirm</Chip>}>
            <DefRow label="Employee">#{record.personID}{empName ? ` · ${empName}` : ''}</DefRow>
            <DefRow label="Leave type"><CodeTag code={leaveType.code} />{leaveType.description}</DefRow>
            <DefRow label="Leave date">{fmtDate(record.date)}{record.Day ? ` · ${record.Day}` : ''}</DefRow>
            <DefRow label="Duration">1 day</DefRow>
            <DefRow label="Employment type">{ctx.employmentTypeName || '—'}</DefRow>
            <DefRow label="Filed on">{fmtDate(new Date().toISOString().slice(0, 10))}</DefRow>

            <Box sx={{ mt: 'auto', pt: 1.75 }}>
              <SubLabel right={ctx.cscCategoryLabel && <Chip color={T.accent}>{ctx.cscCategoryLabel}</Chip>}>Official time</SubLabel>
              <Box sx={{ bgcolor: T.panelBg, borderRadius: '10px', px: 1.5, py: 1.1 }}>
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
                  <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text, fontFamily: T.font }}>
                    {record.Day || 'This day'}: {ot ? `${fmtTime(ot.timeIN)} – ${fmtTime(ot.timeOUT)}` : '—'}
                  </Typography>
                  <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, color: T.title, fontFamily: T.font, flexShrink: 0 }}>
                    {(Number(ctx.officialDayHours) || 0).toFixed(2)} h
                  </Typography>
                </Box>
                {ot?.breaktimeIN && ot?.breaktimeOUT && (
                  <Typography sx={{ fontSize: '0.7rem', color: T.muted, fontFamily: T.font }}>
                    Break {fmtTime(ot.breaktimeIN)} – {fmtTime(ot.breaktimeOUT)}
                  </Typography>
                )}
                {week.days.length > 0 && (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5, mt: 0.9 }}>
                    {week.days.map((d) => (
                      <Typography key={d.day} component="span" sx={{ fontSize: '0.64rem', fontWeight: d.day === record.Day ? 700 : 500, fontFamily: T.font, color: d.day === record.Day ? '#fff' : T.text, bgcolor: d.day === record.Day ? T.accent : '#fff', border: `1px solid ${d.day === record.Day ? T.accent : T.line}`, borderRadius: '6px', px: 0.6, py: 0.1 }}>
                        {d.day.slice(0, 3)} {d.hours}h
                      </Typography>
                    ))}
                    <Typography sx={{ fontSize: '0.7rem', fontWeight: 800, color: T.title, fontFamily: T.font, ml: 'auto' }}>{week.weeklyHours} h / week</Typography>
                  </Box>
                )}
              </Box>
            </Box>
          </StepCard>

          {/* ② What HR decides — the only inputs */}
          <StepCard step={2} title="Deduction">
            <SubLabel>Charge to</SubLabel>
            <FormControl fullWidth size="small" sx={fieldSx}>
              <Select
                value={selected.code}
                disabled={submitting || chargeBalances.length === 1}
                onChange={(e) => setChargeTo(e.target.value)}
                renderValue={() => <BalanceOptionRow balance={selected} />}
                MenuProps={{ PaperProps: { sx: { borderRadius: '12px', mt: 0.5, maxHeight: 320, boxShadow: '0 12px 32px -8px rgba(40,10,10,0.25), 0 2px 6px rgba(0,0,0,0.06)' } } }}
              >
                {chargeBalances.map((b) => (
                  <MenuItem key={b.code} value={b.code} sx={{ mx: 0.5, borderRadius: '8px', '&.Mui-selected': { bgcolor: T.accentFaint } }}>
                    <BalanceOptionRow balance={b} />
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {chargeBalances.length > 1 && (
              <Typography sx={{ fontSize: '0.66rem', color: T.muted, mt: 0.6, fontFamily: T.font }}>
                CSC: charged to {leaveType.allowed_charge_codes.join(' or ')} only.
              </Typography>
            )}

            <Box sx={{ mt: 2 }}>
              <SubLabel right={changed ? <Chip color={T.warnInk}>Changed</Chip> : <Chip>Default</Chip>}>Hours deducted per day</SubLabel>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, alignItems: 'start' }}>
                <TextField size="small" type="number" label="Hours" value={hoursInput} disabled={submitting}
                  inputProps={{ min: 0.01, step: 0.25 }} onChange={(e) => setHoursInput(e.target.value)}
                  sx={{
                    ...fieldSx,
                    '& input[type=number]': { MozAppearance: 'textfield' },
                    '& input[type=number]::-webkit-outer-spin-button, & input[type=number]::-webkit-inner-spin-button': { WebkitAppearance: 'none', margin: 0 },
                  }}
                  helperText={changed ? (
                    <button type="button" onClick={() => setHoursInput(String(hoursPerDay))}
                      style={{ background: 'none', border: 'none', padding: 0, color: T.accent, fontSize: '0.68rem', fontWeight: 600, cursor: 'pointer', fontFamily: T.font }}>
                      Reset to {hoursPerDay.toFixed(2)} h
                    </button>
                  ) : `Default ${hoursPerDay.toFixed(2)} h`} />
                <Box sx={{ bgcolor: T.panelBg, borderRadius: '10px', px: 1.5, py: 0.6 }}>
                  <Typography sx={{ fontSize: '0.66rem', color: T.muted, fontFamily: T.font }}>Credit per day</Typography>
                  <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: T.title, fontFamily: T.font }}>{fmtDays(hours)}</Typography>
                </Box>
              </Box>
              {changed && (
                <TextField fullWidth size="small" label="Note (optional)" value={overrideReason} disabled={submitting}
                  onChange={(e) => setOverrideReason(e.target.value)} sx={{ ...fieldSx, mt: 1 }} />
              )}
            </Box>

            {insufficient && (
              <Box sx={{ display: 'flex', gap: 1, mt: 1.5, px: 1.5, py: 1.1, borderRadius: '10px', bgcolor: T.warnBg }}>
                <WarningAmber sx={{ fontSize: 16, color: T.warnInk, mt: 0.1 }} />
                <Typography sx={{ fontSize: '0.76rem', color: T.warnInk, fontFamily: T.font, lineHeight: 1.5 }}>
                  Insufficient {selected.code} balance. Needs <strong>{fmtDays(hours)}</strong> but only <strong>{fmtDays(before)}</strong> available.
                </Typography>
              </Box>
            )}

            <Box sx={{ mt: 2 }}>
              <SubLabel>Balance after deduction</SubLabel>
              <Box sx={{ border: `1px solid ${T.cardLine}`, borderRadius: '10px', overflow: 'hidden' }}>
                {[
                  ['Current balance', `(${selected.code})`, fmtDays(before), T.text],
                  ['Deduction', `(${hours.toFixed(2)} hrs × 1 day)`, `−${fmtDays(hours)}`, T.bad],
                ].map(([label, hint, value, color], i) => (
                  <Box key={label} sx={{ display: 'flex', justifyContent: 'space-between', px: 1.5, py: 0.9, borderTop: i ? `1px solid ${T.line}` : 'none' }}>
                    <Typography sx={{ fontSize: '0.78rem', fontFamily: T.font }}>{label} <Box component="span" sx={{ color: T.muted, fontSize: '0.7rem' }}>{hint}</Box></Typography>
                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color, fontFamily: T.font, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
                  </Box>
                ))}
                <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1.5, py: 1, borderTop: `1px solid ${T.line}`, bgcolor: insufficient ? T.warnBg : alpha(T.good, 0.08) }}>
                  <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, fontFamily: T.font }}>Balance after fill</Typography>
                  <Typography sx={{ fontSize: '0.88rem', fontWeight: 800, color: insufficient ? T.bad : T.good, fontFamily: T.font, fontVariantNumeric: 'tabular-nums' }}>{days(after).toFixed(3)} d</Typography>
                </Box>
              </Box>
            </Box>
          </StepCard>
        </Box>

        <Box sx={{ mt: 1.5, p: 1.5, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, borderLeft: `3px solid ${T.accent}` }}>
          <Typography sx={{ fontSize: '0.84rem', fontWeight: 800, color: T.title, fontFamily: T.font, mb: 0.5 }}>Approval override</Typography>
          <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontFamily: T.font, mb: 1.25, lineHeight: 1.5 }}>
            HR approves this leave directly, without the manager / President steps. The reason is recorded.
          </Typography>
          <TextField fullWidth size="small" label="Override reason * (min. 10 characters)" value={approvalReason} disabled={submitting}
            onChange={(e) => setApprovalReason(e.target.value)} sx={fieldSx} />
        </Box>

        {holidayOverride && (
          <Box sx={{ mt: 1.5, p: 1.5, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${alpha(T.warnInk, 0.35)}`, borderLeft: `3px solid ${T.warnInk}` }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
              <WarningAmber sx={{ fontSize: 17, color: T.warnInk }} />
              <Typography sx={{ fontSize: '0.84rem', fontWeight: 800, color: T.warnInk, fontFamily: T.font }}>Holiday override</Typography>
            </Box>
            <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontFamily: T.font, mb: 1.25, lineHeight: 1.5 }}>
              {fmtDate(record.date)} is a holiday ({ctx.holiday.reason}). Leave is normally not counted on holidays; filing it
              here is an HR override and the reason is recorded.
            </Typography>
            <TextField fullWidth size="small" label="Override reason *" value={holidayReason} disabled={submitting}
              onChange={(e) => setHolidayReason(e.target.value)} sx={fieldSx} />
          </Box>
        )}

        {/* Final check — right above the confirm button */}
        <Box sx={{ mt: 1.5, px: 2, py: 1.25, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, borderLeft: `3px solid ${T.accent}`, display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
          <InfoOutlined sx={{ fontSize: 17, color: T.accent, mt: 0.2, flexShrink: 0 }} />
          <Typography sx={{ fontSize: '0.8rem', color: T.text, fontFamily: T.font, lineHeight: 1.6 }}>
            Are you sure? <strong>{fmtDays(hours)}</strong> will be deducted from <strong>{selected.description} ({selected.code})</strong> and
            {' '}{fmtDate(record.date)} will be filled with the official schedule as <strong>HR Approved</strong> leave.
            You can void it later until the month is in payroll.
          </Typography>
        </Box>
        {error && <Alert severity="error" sx={{ mt: 1.5, borderRadius: '10px', fontSize: '0.8rem' }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.75, bgcolor: '#fff', borderTop: `1px solid ${T.divider}`, gap: 1.5 }}>
        <GhostBtn onClick={onClose} disabled={submitting}>Cancel</GhostBtn>
        <PrimaryBtn onClick={submit} disabled={!canSubmit}
          icon={submitting ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <CheckCircle sx={{ fontSize: 15 }} />}>
          Confirm & deduct {fmtDays(hours)}
        </PrimaryBtn>
      </DialogActions>
    </Dialog>
  );
};

// ─── View / void dialog ────────────────────────────────────────────────────
const LeaveFillDetailsDialog = ({ open, record, onClose, onVoided }) => {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  // Voiding is a deliberate second step: the reason box only appears after "Void this fill".
  const [confirmVoid, setConfirmVoid] = useState(false);

  useEffect(() => {
    if (!open || !record) return undefined;
    let alive = true;
    setDetail(null);
    setError('');
    setReason('');
    setVoiding(false);
    setConfirmVoid(false);
    setLoading(true);
    axios
      .get(`${API_BASE_URL}/leaveRoute/leave_request/attendance-fill/detail`, {
        ...authHeaders(),
        params: { employeeNumber: record.personID, date: record.date },
      })
      .then((res) => alive && setDetail(res.data))
      .catch((e) => alive && setError(errMsg(e, 'Could not load the leave fill.')))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [open, record]);

  if (!open || !record) return null;
  const fill = detail?.leave_fill || leaveFillOf(record);

  const doVoid = async () => {
    setVoiding(true);
    setError('');
    try {
      const res = await axios.post(
        `${API_BASE_URL}/leaveRoute/leave_request/attendance-fill/void`,
        { employeeNumber: record.personID, leave_date: record.date, reason: reason.trim() },
        authHeaders(),
      );
      onVoided(res.data, fill);
    } catch (e) {
      setError(errMsg(e, 'Could not void the leave fill.'));
      setVoiding(false);
    }
  };

  return (
    <Dialog open={open} onClose={voiding ? undefined : onClose} maxWidth="sm" fullWidth
      PaperProps={{ sx: paperSx }}>
      <DialogHeader icon={BeachAccess} title={fill ? `${fill.leave_description || fill.leave_code} (${fill.leave_code})` : 'Leave fill'}
        subtitle={`${fmtDate(record.date)}${record.Day ? ` · ${record.Day}` : ''} · filled leave`} onClose={voiding ? undefined : onClose} />
      <DialogContent sx={{ px: 3, py: 2.5, bgcolor: T.panelBg }}>
        {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={22} sx={{ color: T.accent }} /></Box>}
        {detail && fill && !loading && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
              <InfoCell label="Charged to"><CodeTag code={fill.charge_to} />{fill.charge_description || fill.charge_to}</InfoCell>
              <InfoCell label="Deducted">{fmtDays(fill.deduction_hours)} <Box component="span" sx={{ color: T.muted, fontWeight: 400, ml: 0.5 }}>({Number(fill.deduction_hours).toFixed(2)} h)</Box></InfoCell>
              <InfoCell label="Balance">{fmtDays(fill.balance_before_hours)} → {fmtDays(fill.balance_after_hours)}</InfoCell>
              <InfoCell label="Leave request">
                #{fill.leave_request_id}
                {detail?.request && <Box component="span" sx={{ ml: 0.75 }}><Chip color={detail.request.status === 2 ? T.good : T.warnInk}>{detail.request.status_label}</Chip></Box>}
              </InfoCell>
              <InfoCell label="Filled by" wide>{fill.filled_by_name || fill.filled_by || '—'} · {fmtDateTime(fill.filled_at)}</InfoCell>
            </Box>

            <Box>
              <SectionTitle>Before the fill</SectionTitle>
              {TIME_FIELDS.some(([f]) => fill.previous?.[f]) ? (
                <Box sx={{ bgcolor: '#fff', border: `1px solid ${T.cardLine}`, borderRadius: '10px', overflow: 'hidden' }}>
                  <Box sx={{ display: 'grid', gridTemplateColumns: '90px repeat(4, 1fr)', bgcolor: T.sub, px: 1.5, py: 0.6 }}>
                    <span />
                    {TIME_FIELDS.map(([, l]) => <Typography key={l} sx={{ fontSize: '0.66rem', color: T.muted, fontWeight: 700, fontFamily: T.font }}>{l}</Typography>)}
                  </Box>
                  {[['Before', fill.previous, T.text], ['Filled', detail?.current || {}, T.leave]].map(([label, src, color]) => (
                    <Box key={label} sx={{ display: 'grid', gridTemplateColumns: '90px repeat(4, 1fr)', px: 1.5, py: 0.7, borderTop: `1px solid ${T.line}`, alignItems: 'center' }}>
                      <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontFamily: T.font, display: 'flex', alignItems: 'center', gap: 0.4 }}>
                        {label === 'Before' && <History sx={{ fontSize: 12 }} />}{label}
                      </Typography>
                      {TIME_FIELDS.map(([f]) => (
                        <Typography key={f} sx={{ fontSize: '0.76rem', fontWeight: 600, color, fontFamily: 'monospace' }}>{fmtTime(src?.[f])}</Typography>
                      ))}
                    </Box>
                  ))}
                </Box>
              ) : (
                <Typography sx={{ fontSize: '0.78rem', color: T.muted, fontFamily: T.font }}>No times were recorded before the fill — voiding clears the filled times.</Typography>
              )}
            </Box>

            {detail && !detail.canVoid && (
              <Alert severity="warning" icon={<Block fontSize="small" />} sx={{ borderRadius: 2, fontSize: '0.78rem' }}>
                {detail.payrollLockedMonths.join(', ')} is already in payroll, so this fill can no longer be voided.
              </Alert>
            )}
            {detail?.canVoid && confirmVoid && (
              <Box sx={{ p: 1.75, borderRadius: '12px', border: `1px solid ${alpha(T.bad, 0.3)}`, borderLeft: `3px solid ${T.bad}`, bgcolor: '#fff' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
                  <WarningAmber sx={{ fontSize: 17, color: T.bad }} />
                  <Typography sx={{ fontSize: '0.84rem', fontWeight: 800, color: T.bad, fontFamily: T.font }}>Void this fill?</Typography>
                </Box>
                <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontFamily: T.font, mb: 1.25, lineHeight: 1.5 }}>
                  This cancels leave request #{fill.leave_request_id}, adds {fmtDays(fill.deduction_hours)} back to {fill.charge_to}{' '}
                  and restores the day&apos;s previous data.
                </Typography>
                <TextField fullWidth size="small" multiline minRows={2} label="Reason *" value={reason} disabled={voiding} autoFocus
                  onChange={(e) => setReason(e.target.value)} sx={fieldSx} />
              </Box>
            )}
          </Box>
        )}
        {error && <Alert severity="error" sx={{ mt: 2, borderRadius: 2, fontSize: '0.8rem' }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.75, bgcolor: '#fff', borderTop: `1px solid ${T.divider}`, gap: 1.5 }}>
        {confirmVoid ? (
          <>
            <GhostBtn onClick={() => { setConfirmVoid(false); setReason(''); }} disabled={voiding}>Back</GhostBtn>
            <PrimaryBtn danger onClick={doVoid} disabled={voiding || !reason.trim()}
              icon={voiding ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <Restore sx={{ fontSize: 15 }} />}>
              Void & restore balance
            </PrimaryBtn>
          </>
        ) : (
          <>
            <GhostBtn onClick={onClose}>Close</GhostBtn>
            {detail?.canVoid && (
              <GhostBtn danger onClick={() => setConfirmVoid(true)} icon={<Block sx={{ fontSize: 15 }} />} sx={{ ml: 'auto !important' }}>
                Void this fill
              </GhostBtn>
            )}
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

/**
 * One controller for the whole table.
 * target: { mode: 'menu', anchorEl, record } | { mode: 'view', record } | null
 * onFilled(record, response) / onVoided(record, response) let the page update that row.
 */
const AttendanceLeaveFill = ({ target, onClose, onFilled, onVoided }) => {
  const [pick, setPick] = useState(null); // { record, leaveType, ctx }

  const closeAll = () => { setPick(null); onClose(); };

  return (
    <>
      <LeaveTypeMenu
        anchorEl={target?.mode === 'menu' && !pick ? target.anchorEl : null}
        record={target?.record}
        onClose={closeAll}
        onPick={(leaveType, ctx) => setPick({ record: target.record, leaveType, ctx })}
      />
      <FillLeaveDialog
        open={!!pick}
        record={pick?.record}
        leaveType={pick?.leaveType}
        ctx={pick?.ctx}
        onClose={closeAll}
        onDone={(data) => { const rec = pick.record; closeAll(); onFilled(rec, data); }}
      />
      <LeaveFillDetailsDialog
        open={target?.mode === 'view'}
        record={target?.mode === 'view' ? target.record : null}
        onClose={closeAll}
        onVoided={(data, fill) => { const rec = target.record; closeAll(); onVoided(rec, data, fill); }}
      />
    </>
  );
};

export default AttendanceLeaveFill;
