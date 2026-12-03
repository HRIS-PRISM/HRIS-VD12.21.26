import API_BASE_URL from '../../apiConfig';
import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useDeferredValue,
  useRef,
} from 'react';
import axios from 'axios';
import { getAuthHeaders } from '../../utils/auth';
import { compareEmployeesByLastName, sortEmployeesByLastName } from '../../utils/sortEmployeesByLastName';
import {
  decimalToLeaveDeductionHours,
  leaveDeductionHoursToDecimal,
} from '../../utils/workingHoursConvert';
import { useSocket } from '../../contexts/SocketContext';
import {
  Typography,
  TextField,
  Button,
  Box,
  Grid,
  Chip,
  Modal,
  IconButton,
  Select,
  MenuItem,
  FormControl,
  Fade,
  Divider,
  CircularProgress,
  Tooltip,
  InputAdornment,
  ToggleButton,
  ToggleButtonGroup,
  Alert,
  Checkbox,
  Slide,
  Paper,
  Card,
  Autocomplete,
  Avatar,
  Tabs,
  Tab,
} from '@mui/material';
import { alpha, styled } from '@mui/material/styles';
import {
  Add as AddIcon,
  Close,
  EventNote,
  Search as SearchIcon,
  EventAvailable as ReorderIcon,
  Refresh,
  Person as PersonIcon,
  CalendarMonth,
  CheckCircle,
  Cancel as CancelIcon,
  AccessTime,
  Block,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Save as SaveIcon,
  SwapHoriz as SwapHorizIcon,
  InfoOutlined as InfoOutlinedIcon,
  Business as BusinessIcon,
  CheckBox as CheckBoxIcon,
  CheckBoxOutlineBlank as CheckBoxOutlineBlankIcon,
  DoneAll as DoneAllIcon,
  ThumbDown as ThumbDownIcon,
  HistoryToggleOff,
  Schedule as ScheduleIcon,
  Refresh as RefreshIcon,
  TableChart as TableChartIcon,
  Warning as WarningIcon,
  ErrorOutline as ErrorOutlineIcon,
  HelpOutline as HelpOutlineIcon,
  Lock as LockIcon,
  Work as WorkIcon,
  FilterAlt as FilterAltIcon,
  ManageSearch as ManageSearchIcon,
  OpenInFull as OpenInFullIcon,
  FullscreenExit as FullscreenExitIcon,
  NavigateBefore,
  NavigateNext,
  ArrowForward as ArrowForwardIcon,
  Male as MaleIcon,
  Female as FemaleIcon,
  FormatListBulleted as FormatListBulletedIcon,
  Reorder as LinesIcon,
  GridView as GridViewIcon,
} from '@mui/icons-material';
import { DeptBadge, EmpCatBadge } from './EARNINGS/RecordsList';

import SuccessfulOverlay from '../SuccessfulOverlay';
import LoadingOverlay from '../LoadingOverlay';
import LeaveDatePickerModal from './LeaveDatePicker';
import { filingNotices } from './leaveFilingRules';
import usePageAccess from '../../hooks/usePageAccess';
import AccessDenied from '../AccessDenied';
import { EmploymentCategoryHrPanel } from '../EmploymentCategoryHrPanel';
// ── FIX: import from the corrected utility (getLeaveTypeStatsActive now returns
//         remaining_hours as the balance, not total_hours) ────────────────────
import { getLeaveTypeStatsActive } from './leaveAssignmentBalanceUtils';
import { getLeaveTypeStatsActive as _getStats } from './leaveAssignmentBalanceUtils'; // alias for ViewModal

// ─── Theme tokens ──────────────────────────────────────────────────────────────
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  accentHover: 'rgba(109,35,35,0.10)',
  headerGrad: 'linear-gradient(180deg,#6d2323 0%,#7e2c2c 100%)',
  rowEven: '#ffffff',
  rowOdd: 'rgba(109,35,35,0.025)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  divider: 'rgba(0,0,0,0.08)',
};

const TX_LOGS_PER_PAGE = 5;

// ─── Styled primitives ─────────────────────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 16,
  boxShadow: '0 1px 3px rgba(109,35,35,0.06)',
  border: '1px solid rgba(109,35,35,0.32)',
  overflow: 'hidden',
  background: T.surface,
});

const FieldInput = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 10,
    fontSize: '0.875rem',
    backgroundColor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
    '& .MuiInputBase-input.Mui-disabled': { WebkitTextFillColor: T.text },
  },
  '& .MuiInputLabel-root.Mui-focused': { color: T.accent },
});

const AccentButton = styled(Button)({
  borderRadius: 8,
  textTransform: 'none',
  fontWeight: 600,
  fontSize: '0.875rem',
  letterSpacing: '0.01em',
  transition: 'all 0.18s ease',
  '&:hover': { transform: 'translateY(-1px)' },
  '&:active': { transform: 'translateY(0)' },
});

// ─── Shimmer ───────────────────────────────────────────────────────────────────
const shimmerKf = `
@keyframes shimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes blink {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.55; }
}`;

const Bone = ({ w = '100%', h = 14, r = 6, sx = {} }) => (
  <Box
    sx={{
      height: h,
      borderRadius: r,
      background: `linear-gradient(90deg, rgba(109,35,35,0.07) 25%, rgba(109,35,35,0.14) 50%, rgba(109,35,35,0.07) 75%)`,
      backgroundSize: '800px 100%',
      animation: 'shimmer 1.6s infinite linear',
      flexShrink: 0,
      ...sx,
    }}
  />
);

// ─── Wireframe ─────────────────────────────────────────────────────────────────
const Wireframe = () => (
  <>
    <style>{shimmerKf}</style>
    <Box
      sx={{
        py: { xs: 2, md: 4 },
        mt: { xs: 0, md: -5 },
        width: '100vw',
        maxWidth: '100%',
        position: 'relative',
        left: '63%',
        transform: 'translateX(-61%)',
        px: { xs: 2, sm: 3, md: 6 },
      }}
    >
      <Box sx={{ mb: 3, borderRadius: 3, overflow: 'hidden', border: `1px solid ${T.accentBorder}`, animation: 'blink 2s ease-in-out infinite' }}>
        <Box sx={{ p: 3.5, background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2.5, position: 'relative', overflow: 'hidden' }}>
          <Box sx={{ position: 'absolute', top: -50, right: -50, width: 180, height: 180, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.06)' }} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Box sx={{ width: 52, height: 52, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.12)', flexShrink: 0 }} />
            <Box sx={{ flex: 1 }}><Bone w={220} h={18} sx={{ mb: 1 }} /><Bone w={360} h={11} /></Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}><Bone w={160} h={32} r={8} /><Box sx={{ width: 32, height: 32, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.1)' }} /></Box>
        </Box>
      </Box>
      <Grid container spacing={3}>
        <Grid item xs={12} lg={4}>
          <Box sx={{ borderRadius: 3, border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', overflow: 'hidden', animation: 'blink 2s ease-in-out 0s infinite', height: 'calc(100vh - 280px)' }}>
            <Box sx={{ px: 3.5, py: 2.5, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ width: 28, height: 28, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.12)' }} /><Bone w={180} h={13} />
            </Box>
            <Box sx={{ p: 3.5, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
              {[100, 160, 120, 140, 110].map((w, i) => (
                <Box key={i}><Bone w={w} h={10} sx={{ mb: 1 }} /><Box sx={{ height: 40, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: '#fafafa' }} /></Box>
              ))}
            </Box>
          </Box>
        </Grid>
        <Grid item xs={12} lg={8}>
          <Box sx={{ borderRadius: 3, border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', overflow: 'hidden', animation: 'blink 2s ease-in-out 0.1s infinite', height: 'calc(100vh - 280px)' }}>
            <Box sx={{ px: 3.5, py: 2.5, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ width: 28, height: 28, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.12)' }} /><Bone w={240} h={13} />
            </Box>
            <Box sx={{ p: 3.5, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
              {[200, 160, 180, 140, 150, 170].map((w, i) => (
                <Box key={i}><Bone w={w} h={10} sx={{ mb: 1 }} /><Box sx={{ height: 40, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: '#fafafa' }} /></Box>
              ))}
            </Box>
          </Box>
        </Grid>
      </Grid>
    </Box>
  </>
);

// ─── Status config ─────────────────────────────────────────────────────────────
const statusOptions = [
  { value: '0', label: 'Pending Review',                  short: 'Pending',     color: '#F57C00', bg: '#FFF3E0', icon: AccessTime  },
  { value: '1', label: 'Immediate Supervisor Approved',   short: 'Supervisor',  color: '#1565C0', bg: '#E3F2FD', icon: CheckCircle },
  { value: '2', label: 'Submit HR credit review',                     short: 'HR credit review', color: '#2E7D32', bg: '#E8F5E9', icon: CheckCircle },
  { value: '3', label: 'Denied',                          short: 'Denied',      color: '#C62828', bg: '#FFEBEE', icon: Block       },
];

const allStatusOptions = [
  { value: '0', label: 'Pending Review',                  short: 'Pending',     color: '#F57C00', bg: '#FFF3E0', icon: AccessTime  },
  { value: '1', label: 'Immediate Supervisor Approved',   short: 'Supervisor',  color: '#1565C0', bg: '#E3F2FD', icon: CheckCircle },
  { value: '2', label: 'President Approved',                     short: 'President Approved', color: '#2E7D32', bg: '#E8F5E9', icon: CheckCircle },
  { value: '3', label: 'Denied',                          short: 'Denied',      color: '#C62828', bg: '#FFEBEE', icon: Block       },
  { value: '4', label: 'Cancelled',                       short: 'Cancelled',   color: '#757575', bg: '#F5F5F5', icon: CancelIcon  },
];

/** Supervisor approved and an HR credit review is already saved (older flow); the request itself is not finalized yet. */
const HR_REVIEWED_OPT = { value: '1', label: 'HR Credit Review Saved', short: 'HR Reviewed', color: '#00796B', bg: '#E0F2F1', icon: CheckCircle };

const selectSx = {
  borderRadius: '10px',
  fontSize: '0.875rem',
  bgcolor: '#fff',
  '& .MuiOutlinedInput-notchedOutline': { borderColor: T.accentBorder },
  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: T.accent },
  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: T.accent, borderWidth: '1.5px' },
};

// ─── Status pill ───────────────────────────────────────────────────────────────
const StatusPill = ({ status, hrReviewed = false }) => {
  const base = allStatusOptions.find((o) => o.value === String(status)) || allStatusOptions[0];
  const opt = hrReviewed && String(status) === '1' ? HR_REVIEWED_OPT : base;
  const Icon = opt.icon;
  return (
    <Chip
      size="small"
      icon={<Icon style={{ fontSize: 11, color: opt.color }} />}
      label={opt.short}
      sx={{
        height: 22, fontSize: '0.7rem', fontWeight: 600,
        bgcolor: opt.bg, color: opt.color,
        border: `1px solid ${alpha(opt.color, 0.45)}`, borderRadius: '6px',
        '& .MuiChip-icon': { ml: '5px' },
      }}
    />
  );
};

// ─── Confirm Modal ─────────────────────────────────────────────────────────────
const ConfirmModal = ({
  open, onClose, onConfirm, title, message,
  confirmLabel = 'Confirm',
  confirmColor = T.accent, confirmHoverColor = T.accentDark, // eslint-disable-line no-unused-vars
  icon: Icon = HelpOutlineIcon, iconColor = T.accent, iconBg = T.accentFaint, // eslint-disable-line no-unused-vars
  loading = false,
}) => (
  <Modal open={open} onClose={onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, zIndex: 1400 }}>
    <Fade in={open}>
      <Box sx={{ ...modalPaperSx, maxWidth: 440 }}>
        <ModalHeader icon={Icon} title={title} tone={iconColor} onClose={loading ? undefined : onClose} />
        <Box sx={{ p: 2, bgcolor: LR.panelBg }}>
          <Box sx={{ px: 2, py: 1.5, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${LR.cardLine}`, borderLeft: `3px solid ${iconColor}` }}>
            <Typography sx={{ fontSize: '0.82rem', color: T.text, lineHeight: 1.65, whiteSpace: 'pre-line' }}>{message}</Typography>
          </Box>
        </Box>
        <ModalFooter>
          <ModalGhostBtn onClick={onClose} disabled={loading}>Cancel</ModalGhostBtn>
          <ModalPrimaryBtn onClick={onConfirm} disabled={loading} color={confirmColor}
            icon={loading ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : null}>
            {loading ? 'Processing…' : confirmLabel}
          </ModalPrimaryBtn>
        </ModalFooter>
      </Box>
    </Fade>
  </Modal>
);

// ─── Error Modal ───────────────────────────────────────────────────────────────
const ErrorModal = ({ open, onClose, title, message, icon: Icon = ErrorOutlineIcon, iconColor = '#C62828', iconBg = '#FFEBEE' }) => ( // eslint-disable-line no-unused-vars
  <Modal open={open} onClose={onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, zIndex: 1500 }}>
    <Fade in={open}>
      <Box sx={{ ...modalPaperSx, maxWidth: 440 }}>
        <ModalHeader icon={Icon} title={title} tone={iconColor} onClose={onClose} />
        <Box sx={{ p: 2, bgcolor: LR.panelBg }}>
          <Box sx={{ px: 2, py: 1.5, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${LR.cardLine}`, borderLeft: `3px solid ${iconColor}` }}>
            <Typography sx={{ fontSize: '0.82rem', color: T.text, lineHeight: 1.65, whiteSpace: 'pre-line' }}>{message}</Typography>
          </Box>
        </Box>
        <ModalFooter>
          <ModalPrimaryBtn onClick={onClose} color={iconColor}>Understood</ModalPrimaryBtn>
        </ModalFooter>
      </Box>
    </Fade>
  </Modal>
);

// ─── Section label ─────────────────────────────────────────────────────────────
const FormSectionLabel = ({ icon: Icon, children }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1.5 }}>
    <Icon sx={{ fontSize: 12, color: '#8c8c8c' }} />
    <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase', color: '#8c8c8c' }}>
      {children}
    </Typography>
  </Box>
);

const txLogDate = (log) => {
  const raw = log?.created_at || log?.createdAt || log?.timestamp;
  if (!raw) return null;
  const d = new Date(String(raw).replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
};
const toYmd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Transaction-history chips group the detailed log kinds
const TX_GROUPS = [
  { value: 'all',      label: 'All' },
  { value: 'filed',    label: 'Filed',    kinds: ['submitted', 'pending'] },
  { value: 'approved', label: 'Approved', kinds: ['supervisor_approved', 'hr_approved', 'approved'] },
  { value: 'denied',   label: 'Denied',   kinds: ['denied'] },
  { value: 'edited',   label: 'Edited',   kinds: ['updated'] },
  { value: 'other',    label: 'Other',    kinds: ['cancelled', 'deleted', 'voided', 'reversal', 'created', 'activity'] },
];
const txGroupOf = (kind) => TX_GROUPS.find((g) => g.kinds?.includes(kind))?.value || 'other';

const getLogTimeLabel = (log) => {
  const loggedAt = log.created_at || log.createdAt || log.timestamp;
  if (!loggedAt) return null;
  const d = new Date(loggedAt);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} • ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
};

const normalizeLeaveCategory = (leaveType = {}) => {
  const text = `${leaveType.leave_description || leaveType.leave_code || ''}`.toLowerCase();
  if (text.includes('sick')) return 'Sick Leave';
  if (text.includes('vacation') || text.includes('annual')) return 'Vacation Leave';
  if (text.includes('emergency')) return 'Emergency Leave';
  if (text.includes('maternity')) return 'Maternity Leave';
  if (text.includes('paternity')) return 'Paternity Leave';
  if (text.includes('bereavement')) return 'Bereavement Leave';
  return leaveType.leave_description || leaveType.leave_code || 'Other Leave Types';
};

const getLogLeaveType = (log, leaveTypes = []) => {
  const message = `${log?.message || ''}`.toLowerCase();
  if (!message) return null;
  const bracket = String(log?.message || '').match(/\[([A-Za-z0-9_]+)\]/);
  if (bracket && bracket[1]) {
    const code = String(bracket[1]).trim().toLowerCase();
    const hit = leaveTypes.find((lt) => String(lt.leave_code || '').trim().toLowerCase() === code);
    if (hit) return hit;
  }
  const sorted = [...leaveTypes].sort((a, b) => {
    const aLen = `${a.leave_description || a.leave_code || ''}`.length;
    const bLen = `${b.leave_description || b.leave_code || ''}`.length;
    return bLen - aLen;
  });
  return sorted.find((leaveType) => {
    const description = `${leaveType.leave_description || ''}`.toLowerCase();
    const code = `${leaveType.leave_code || ''}`.toLowerCase();
    if (description && message.includes(description)) return true;
    if (code) {
      const re = new RegExp(`(^|[^a-z0-9])${code}([^a-z0-9]|$)`, 'i');
      if (re.test(message)) return true;
    }
    return false;
  }) || null;
};

const getLogLeaveCategory = (log, leaveTypes = []) => normalizeLeaveCategory(getLogLeaveType(log, leaveTypes) || {});

// ─── Leave Balance Card ────────────────────────────────────────────────────────
const LeaveBalanceCard = ({ balance, isActive }) => {
  const isSC  = balance.code === 'SC';
  const isCTO = balance.code === 'CTO';
  const cardBg     = isSC ? 'rgba(21,101,192,0.06)'  : isCTO ? 'rgba(27,94,32,0.06)'  : isActive ? T.accentFaint : '#fff';
  const cardBorder = isSC ? `1px solid rgba(21,101,192,0.28)` : isCTO ? `1px solid rgba(27,94,32,0.28)` : isActive ? `1px solid rgba(109,35,35,0.25)` : `1px solid ${T.accentBorder}`;
  const codeColor    = isSC ? '#1565C0' : isCTO ? '#1B5E20' : T.accent;
  const balanceColor = isSC ? '#1565C0' : isCTO ? '#1B5E20' : T.accent;
  const daysNum = Number(balance.totalDays);
  const daysStr = (Number.isFinite(daysNum) ? daysNum : 0).toFixed(3);
  return (
    <Box sx={{ border: cardBorder, borderRadius: 1.25, px: 0.9, py: 0.55, bgcolor: cardBg, minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.65rem', fontWeight: 800, color: codeColor, lineHeight: 1.15, letterSpacing: '0.03em' }}>
        {balance.code}
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 0.75, mt: 0.2 }}>
        <Typography sx={{ fontSize: '0.68rem', fontWeight: 500, color: T.text, minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {balance.description}
        </Typography>
        <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, color: balanceColor, flexShrink: 0, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
          {daysStr}d
        </Typography>
      </Box>
    </Box>
  );
};

const buildRemainingByEmpCode = (assignments, usageRows) => {
  const byEmp = {};
  (assignments || []).forEach((a) => {
    const emp = String(a.employeeNumber ?? '');
    const code = String(a.leave_code ?? '').trim();
    if (!emp || !code) return;
    if (!byEmp[emp]) byEmp[emp] = {};
    if (!byEmp[emp][code]) byEmp[emp][code] = [];
    byEmp[emp][code].push(a);
  });
  const map = {};
  Object.keys(byEmp).forEach((emp) => {
    map[emp] = {};
    Object.keys(byEmp[emp]).forEach((code) => {
      map[emp][code] = getLeaveTypeStatsActive(byEmp[emp][code], usageRows).remainingHours;
    });
  });
  return map;
};

const getRequestBalanceDisplay = (req, remainingMap) => {
  if (!req) return null;
  if (String(req.status) === '2') {
    const afterH = parseFloat(req.deduction_balance_after_hours);
    const code = req.deduction_charge_to || req.leave_code || '';
    if (Number.isFinite(afterH)) {
      return { kind: 'after', code, hours: afterH, label: 'After', value: `${afterH.toFixed(3)} hrs` };
    }
    return null;
  }
  const emp = String(req.employeeNumber ?? '');
  const code = String(req.leave_code ?? '').trim();
  const rem = remainingMap?.[emp]?.[code];
  if (Number.isFinite(rem)) {
    return { kind: 'remaining', code, hours: rem, label: 'Remaining', value: `${rem.toFixed(3)} hrs` };
  }
  return null;
};

const RequestBalanceBadge = ({ display, compact = false }) => {
  if (!display) return null;
  const isAfter = display.kind === 'after';
  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        px: compact ? 0.75 : 1,
        py: compact ? 0.25 : 0.4,
        borderRadius: 1,
        bgcolor: isAfter ? alpha('#2E7D32', 0.08) : T.accentFaint,
        border: `0.5px solid ${isAfter ? alpha('#2E7D32', 0.25) : T.accentBorder}`,
        maxWidth: '100%',
      }}
    >
      {display.code && (
        <Typography sx={{ fontSize: compact ? '0.62rem' : '0.65rem', fontWeight: 800, color: T.accent, flexShrink: 0 }}>
          {display.code}
        </Typography>
      )}
      <Typography
        sx={{
          fontSize: compact ? '0.65rem' : '0.7rem',
          fontWeight: 700,
          color: isAfter ? '#2E7D32' : T.text,
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        }}
      >
        {display.label}: {display.value}
      </Typography>
    </Box>
  );
};

const ChargeCodeBadge = ({ code, sx = {} }) => (
  <Box
    sx={{
      display: 'inline-flex',
      alignItems: 'center',
      px: 0.85,
      py: 0.2,
      borderRadius: 1,
      bgcolor: 'rgba(109,35,35,0.07)',
      border: '0.5px solid rgba(109,35,35,0.15)',
      ...sx,
    }}
  >
    <Typography sx={{ fontSize: '0.68rem', fontWeight: 800, color: T.accent, lineHeight: 1.2 }}>{code}</Typography>
  </Box>
);

// Leave credits are counted in 8-hour days (same rule as the balance displays below).
const hoursToDays = (h) => Number(h) / 8;

const HrDeductionAppliedCard = ({ request, leaveTypes, chargeTypeDesc }) => {
  const appliedHours = parseFloat(request.deduction_applied_hours);
  const appliedRate = parseFloat(request.hr_approval_rate);
  const chargeToCode = request.deduction_charge_to || null;
  const balBeforeH = parseFloat(request.deduction_balance_before_hours);
  const balAfterH = parseFloat(request.deduction_balance_after_hours);
  const balanceCode = chargeToCode || request.leave_code || '—';

  const tsRaw = request.updated_at || request.updatedAt || request.created_at || request.createdAt;
  const tsLabel = tsRaw
    ? new Date(tsRaw).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <Box sx={{ borderRadius: '10px', border: '1px solid rgba(0,0,0,0.07)', overflow: 'hidden', bgcolor: '#fff' }}>
      <Box
        sx={{
          px: 1.5,
          py: 1,
          bgcolor: 'rgba(0,0,0,0.03)',
          borderBottom: '0.5px solid rgba(0,0,0,0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.5,
              px: 1,
              py: 0.25,
              borderRadius: 20,
              bgcolor: alpha('#2E7D32', 0.1),
              border: '0.5px solid rgba(46,125,50,0.3)',
            }}
          >
            <CheckCircle sx={{ fontSize: 11, color: '#1b5e20' }} />
            <Typography sx={{ fontSize: '0.65rem', fontWeight: 700, color: '#1b5e20', lineHeight: 1 }}>HR approved</Typography>
          </Box>
          {chargeToCode && <ChargeCodeBadge code={chargeToCode} />}
        </Box>
        {tsLabel && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <ScheduleIcon sx={{ fontSize: 12, color: '#999' }} />
            <Typography sx={{ fontSize: '0.65rem', color: '#999' }}>{tsLabel}</Typography>
          </Box>
        )}
      </Box>

      <Box sx={{ px: 1.5, py: 1.25, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
          <Typography sx={{ fontSize: '0.72rem', color: '#777' }}>Charged to</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
            {chargeToCode && <ChargeCodeBadge code={chargeToCode} />}
            <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.text }}>{chargeTypeDesc || balanceCode}</Typography>
          </Box>
        </Box>

        <Divider sx={{ borderColor: 'rgba(0,0,0,0.06)' }} />

        <Grid container spacing={1}>
          {Number.isFinite(appliedHours) && appliedHours > 0 && (
            <Grid item xs={6}>
              <Box sx={{ p: 1.25, borderRadius: 1.75, bgcolor: 'rgba(109,35,35,0.04)', border: `0.5px solid ${T.accentBorder}` }}>
                <Typography sx={{ fontSize: '0.65rem', color: alpha(T.accent, 0.55), textTransform: 'uppercase', letterSpacing: '0.06em', mb: 0.25 }}>
                  Days deducted
                </Typography>
                <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: T.accent, fontVariantNumeric: 'tabular-nums' }}>
                  {hoursToDays(appliedHours).toFixed(3)}
                  <Box component="span" sx={{ fontSize: '0.65rem', fontWeight: 600, color: alpha(T.accent, 0.45), ml: 0.25 }}>d</Box>
                </Typography>
                <Typography sx={{ fontSize: '0.65rem', color: alpha(T.accent, 0.5), fontVariantNumeric: 'tabular-nums' }}>
                  {appliedHours.toFixed(3)} hrs
                </Typography>
              </Box>
            </Grid>
          )}
          {Number.isFinite(appliedRate) && appliedRate > 0 && (
            <Grid item xs={6}>
              <Box sx={{ p: 1.25, borderRadius: 1.75, bgcolor: 'rgba(109,35,35,0.04)', border: `0.5px solid ${T.accentBorder}` }}>
                <Typography sx={{ fontSize: '0.65rem', color: alpha(T.accent, 0.55), textTransform: 'uppercase', letterSpacing: '0.06em', mb: 0.25 }}>
                  Day rate applied
                </Typography>
                <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: T.accent, fontVariantNumeric: 'tabular-nums' }}>
                  {appliedRate.toFixed(3)}
                  <Box component="span" sx={{ fontSize: '0.65rem', fontWeight: 600, color: alpha(T.accent, 0.45), ml: 0.25 }}>d</Box>
                </Typography>
              </Box>
            </Grid>
          )}
        </Grid>

        {(Number.isFinite(balBeforeH) || Number.isFinite(balAfterH)) && (
          <>
            <Divider sx={{ borderColor: 'rgba(0,0,0,0.06)' }} />
            <Box>
              <Typography sx={{ fontSize: '0.65rem', color: '#888', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', mb: 0.75 }}>
                Balance on {balanceCode}
              </Typography>
              <Box sx={{ display: 'flex', alignItems: 'stretch', border: '0.5px solid rgba(0,0,0,0.09)', borderRadius: 2, overflow: 'hidden' }}>
                <Box sx={{ flex: 1, py: 1, px: 1.25, textAlign: 'center', bgcolor: 'rgba(0,0,0,0.02)', borderRight: '0.5px solid rgba(0,0,0,0.08)' }}>
                  <Typography sx={{ fontSize: '0.65rem', color: '#999', mb: 0.35 }}>Before</Typography>
                  <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: '#555', fontVariantNumeric: 'tabular-nums' }}>
                    {Number.isFinite(balBeforeH) ? `${hoursToDays(balBeforeH).toFixed(3)} d` : '—'}
                  </Typography>
                  {Number.isFinite(balBeforeH) && (
                    <Typography sx={{ fontSize: '0.62rem', color: '#999', fontVariantNumeric: 'tabular-nums' }}>
                      {balBeforeH.toFixed(3)} hrs
                    </Typography>
                  )}
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', px: 0.75, color: '#bbb', bgcolor: 'rgba(0,0,0,0.01)' }}>
                  <ArrowForwardIcon sx={{ fontSize: 14 }} />
                </Box>
                <Box sx={{ flex: 1, py: 1, px: 1.25, textAlign: 'center', bgcolor: alpha('#2E7D32', 0.04) }}>
                  <Typography sx={{ fontSize: '0.65rem', color: '#999', mb: 0.35 }}>After</Typography>
                  <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: '#2E7D32', fontVariantNumeric: 'tabular-nums' }}>
                    {Number.isFinite(balAfterH) ? `${hoursToDays(balAfterH).toFixed(3)} d` : '—'}
                  </Typography>
                  {Number.isFinite(balAfterH) && (
                    <Typography sx={{ fontSize: '0.62rem', color: alpha('#2E7D32', 0.7), fontVariantNumeric: 'tabular-nums' }}>
                      {balAfterH.toFixed(3)} hrs
                    </Typography>
                  )}
                </Box>
              </Box>
            </Box>
          </>
        )}

        <Divider sx={{ borderColor: 'rgba(0,0,0,0.06)' }} />

        <Typography sx={{ fontSize: '0.65rem', color: '#aaa', lineHeight: 1.5 }}>
          Ledger lines stored in{' '}
          <Box component="span" sx={{ fontFamily: 'monospace', fontSize: '0.65rem', bgcolor: 'rgba(0,0,0,0.05)', px: 0.5, borderRadius: 0.5, color: T.accent }}>
            leave_credit_usage
          </Box>
          {' '}· assignment totals updated on{' '}
          <Box component="span" sx={{ fontFamily: 'monospace', fontSize: '0.65rem', bgcolor: 'rgba(0,0,0,0.05)', px: 0.5, borderRadius: 0.5, color: T.accent }}>
            leave_assignment
          </Box>
        </Typography>
      </Box>
    </Box>
  );
};

// ─── Leave Request Details: shared look (matches the Review modal) ─────────────
const LR = {
  sub: '#f8f0f0',
  line: 'rgba(0,0,0,0.09)',
  warnBg: '#FFF4E0',
  warnInk: '#8A5300',
  bad: '#C62828',
  good: '#1F7A6A',
  infoBg: '#EDF2FB',
  infoInk: '#24507F',
  // Attendance Modification look: pink panel, white cards, deep-maroon titles
  panelBg: '#f8f0f0',
  tile: '#f3e4e4',
  title: '#3d1414',
  cardLine: 'rgba(0,0,0,0.07)',
  font: "'Poppins', sans-serif",
};
const balanceTone = (code) => {
  const c = String(code || '').toUpperCase();
  if (c === 'VL') return '#1F5FA8';
  if (c === 'SL') return '#B23A3A';
  if (c === 'SPL') return '#7B4FA0';
  if (c === 'FL') return '#B26A00';
  if (c === 'SC') return '#5A6B1F';
  if (c === 'CTO') return '#1F7A6A';
  return T.accent;
};

// Modal shell shared by every dialog on this page (same vibe as Attendance Modification).
const modalPaperSx = {
  outline: 'none',
  width: '100%',
  borderRadius: '16px',
  overflow: 'hidden',
  border: '1px solid rgba(0,0,0,0.08)',
  boxShadow: '0 24px 64px -16px rgba(40,10,10,0.32), 0 4px 12px rgba(0,0,0,0.06)',
  bgcolor: T.surface,
  display: 'flex',
  flexDirection: 'column',
  fontFamily: LR.font,
  '& .MuiTypography-root': { fontFamily: 'inherit' },
  '& .MuiButton-root, & .MuiInputBase-root, & .MuiInputLabel-root, & .MuiFormHelperText-root': { fontFamily: 'inherit' },
};

/** White header with a pink icon tile, maroon title and an optional subtitle / right slot. */
const ModalHeader = ({ icon: Icon, title, subtitle, onClose, right = null, tone = null }) => (
  <Box sx={{ px: 3, py: 2, bgcolor: '#fff', borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.5, flexShrink: 0 }}>
    <Box sx={{ width: 42, height: 42, borderRadius: '12px', bgcolor: tone ? alpha(tone, 0.1) : LR.tile, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Icon sx={{ fontSize: 21, color: tone || T.accent }} />
    </Box>
    <Box sx={{ minWidth: 0, flex: 1 }}>
      <Typography sx={{ fontSize: '1.02rem', fontWeight: 800, color: LR.title, lineHeight: 1.25 }}>{title}</Typography>
      {subtitle && (
        <Box sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.accentMid, mt: 0.2, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>{subtitle}</Box>
      )}
    </Box>
    {right}
    {onClose && (
      <IconButton onClick={onClose} aria-label="Close" sx={{ width: 34, height: 34, borderRadius: '10px', color: T.muted, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}>
        <Close sx={{ fontSize: 19 }} />
      </IconButton>
    )}
  </Box>
);

const modalBtnSx = {
  minHeight: 38, px: 2.25, borderRadius: '10px', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75,
  fontSize: '0.8rem', fontWeight: 700, fontFamily: LR.font, whiteSpace: 'nowrap', textTransform: 'none',
  transition: 'background-color 0.15s, border-color 0.15s, box-shadow 0.15s',
  '&:disabled': { bgcolor: '#f1f1f1', color: '#a6a6a6', borderColor: '#e0e0e0', boxShadow: 'none', cursor: 'not-allowed' },
};

/** Solid maroon (or any `color`) — fills the footer next to a ghost button. */
const ModalPrimaryBtn = ({ children, onClick, disabled, color = T.accent, icon = null, grow = true }) => {
  const dark = color === T.accent ? T.accentDark : alpha(color, 0.85);
  return (
    <Box component="button" type="button" onClick={onClick} disabled={disabled}
      sx={{ ...modalBtnSx, flex: grow ? 1 : 'none', bgcolor: color, color: '#fff', border: `1.5px solid ${color}`, boxShadow: `0 2px 6px ${alpha(color, 0.32)}`,
        '&:hover:not(:disabled)': { bgcolor: dark, borderColor: dark, boxShadow: `0 3px 10px ${alpha(color, 0.38)}` } }}>
      {icon}{children}
    </Box>
  );
};

/** Outlined Cancel / Close. */
const ModalGhostBtn = ({ children, onClick, disabled, color = T.accent, icon = null }) => (
  <Box component="button" type="button" onClick={onClick} disabled={disabled}
    sx={{ ...modalBtnSx, bgcolor: '#fff', color, border: `1.5px solid ${alpha(color, 0.55)}`, boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
      '&:hover:not(:disabled)': { bgcolor: alpha(color, 0.06), borderColor: color } }}>
    {icon}{children}
  </Box>
);

const ModalFooter = ({ children }) => (
  <Box sx={{ px: 3, py: 1.75, bgcolor: '#fff', borderTop: `1px solid ${T.divider}`, display: 'flex', gap: 1.5, flexShrink: 0 }}>{children}</Box>
);

/** Ready-made wording HR can click to fill a required reason. Picking one fills an empty field, or adds to what is typed. */
const FALLBACK_REASON_SUGGESTIONS = [
  'The system is new, and the manager already approved this leave on signed paper; HR is updating the system record to match.',
  'The supervisor’s paper approval is on file; as the system is still new, HR is finalizing it here to reflect that decision.',
  'The department manager is on approved leave and cannot act on this request before the payroll cut-off.',
  'The department manager is out of the office and unreachable, and this request is time-sensitive.',
  'The manager position is currently vacant, so HR is finalizing this request.',
  'The manager did not act on this request within the processing period, so HR is finalizing it to avoid delaying the employee\u2019s record.',
];
const ReasonSuggestions = ({ items, value, onPick, disabled }) => (
  <Box sx={{ mt: 0.75 }}>
    <Typography sx={{ fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.muted, mb: 0.5 }}>
      Suggested wording · click to use
    </Typography>
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {items.map((t) => (
        <Box key={t} component="button" type="button" disabled={disabled}
          onClick={() => onPick(String(value || '').trim() ? `${String(value).trim()} ${t}` : t)}
          sx={{ all: 'unset', boxSizing: 'border-box', cursor: disabled ? 'default' : 'pointer', px: 1.25, py: 0.6, borderRadius: '8px', fontSize: '0.74rem', lineHeight: 1.45, fontFamily: LR.font,
            color: T.text, bgcolor: '#fff', border: `1px solid ${LR.cardLine}`, '&:hover:not(:disabled)': { borderColor: T.accent, bgcolor: T.accentFaint },
            '&:focus-visible': { outline: `2px solid ${T.accent}`, outlineOffset: 1 } }}>
          {t}
        </Box>
      ))}
    </Box>
  </Box>
);

/** White card with a numbered header — one card per job (read-only details vs. the inputs). */
const StepCard = ({ step, title, right = null, children, sx = {} }) => (
  <Box sx={{ bgcolor: '#fff', border: `1px solid ${LR.cardLine}`, borderRadius: '12px', overflow: 'hidden', minWidth: 0, display: 'flex', flexDirection: 'column', ...sx }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25, borderBottom: `1px solid ${T.divider}` }}>
      <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: T.accent, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.66rem', fontWeight: 800, flexShrink: 0 }}>
        {step}
      </Box>
      <Typography sx={{ fontSize: '0.86rem', fontWeight: 800, color: LR.title, flex: 1, minWidth: 0 }}>{title}</Typography>
      {right}
    </Box>
    <Box sx={{ px: 2, py: 1.5, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>{children}</Box>
  </Box>
);

/** Small pill (e.g. "HR approved on confirm", "Default"). */
const MiniChip = ({ children, color = LR.good }) => (
  <Typography component="span" sx={{ fontSize: '0.62rem', fontWeight: 700, color, bgcolor: alpha(color, 0.1), borderRadius: 5, px: 0.9, py: 0.15, whiteSpace: 'nowrap' }}>
    {children}
  </Typography>
);

/** Small caps label above a group inside a StepCard. */
const SectionTitle = ({ children, right = null }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.75 }}>
    <Typography sx={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.muted }}>{children}</Typography>
    {right}
  </Box>
);

/** Label → value row in the read-only details list. */
const InfoCell = ({ label, children, wide = false }) => (
  <Box sx={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '118px minmax(0, 1fr)', gap: 1, alignItems: 'center', py: 0.7, borderBottom: `1px dashed ${T.divider}`, '&:last-of-type': { borderBottom: 'none' } }}>
    <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>{label}</Typography>
    <Typography component="div" sx={{ fontSize: '0.8rem', fontWeight: 600, color: T.text, display: 'flex', alignItems: 'center', minWidth: 0, flexWrap: wide ? 'wrap' : 'nowrap' }}>{children}</Typography>
  </Box>
);
const CodeTag = ({ code, color = T.accent }) => (
  <Typography component="span" sx={{ display: 'inline-block', fontSize: '0.66rem', fontWeight: 800, color, bgcolor: alpha(color, 0.1), borderRadius: 1, px: 0.7, py: 0.05, mr: 0.75, verticalAlign: 'middle', lineHeight: 1.5, flexShrink: 0 }}>
    {code}
  </Typography>
);
/** Balance card (used for the balances this request can be charged to). */
const BalanceHero = ({ balance, missing = false }) => {
  const color = balanceTone(balance.code);
  const days = Number(balance.totalDays);
  return (
    <Box sx={{ bgcolor: LR.panelBg, borderRadius: '10px', borderLeft: `3px solid ${missing ? '#c9c9c9' : color}`, px: 1.5, py: 1.1, minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.7rem', color: T.muted, fontWeight: 600 }} noWrap>
        {balance.description} ({balance.code})
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.6 }}>
        <Typography sx={{ fontSize: '1.4rem', fontWeight: 800, color: missing ? T.faint : color, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' }}>
          {(Number.isFinite(days) ? days : 0).toFixed(3)}
        </Typography>
        <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>days</Typography>
      </Box>
      {missing && <Typography sx={{ fontSize: '0.66rem', color: T.faint }}>No balance assigned</Typography>}
    </Box>
  );
};

const smallBtnSx = { textTransform: 'none', fontSize: '0.72rem', fontWeight: 700, minWidth: 0, px: 1.25, py: 0.3, lineHeight: 1.5, borderRadius: '8px', color: T.accent, bgcolor: '#fff', border: `1px solid ${alpha(T.accent, 0.45)}`, boxShadow: '0 1px 2px rgba(0,0,0,0.08)', '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent }, '&.Mui-disabled': { color: '#a6a6a6', borderColor: '#e0e0e0', bgcolor: '#f1f1f1', boxShadow: 'none' } };

// ─── HR Deduction Panel ────────────────────────────────────────────────────────
// Automatic by default: charge-to, hours per day and the total come from the server
// suggestion (employee's official time + CSC charge rules). "Override" unlocks the fields.
const HrDeductionPanel = ({ modal, setModal, disabled, balances, allowedChargeCodes = null, canSwitch = false }) => {
  const isBulk = modal.mode === 'bulk';
  const hoursPerDay = parseFloat(modal.hoursInput) || 0;
  const duration = Array.isArray(modal.pendingRequest?.leave_date)
    ? modal.pendingRequest.leave_date.length
    : String(modal.pendingRequest?.leave_date || '').split(',').filter((s) => s.trim()).length || 1;
  const totalHours = parseFloat((hoursPerDay * duration).toFixed(3));
  const totalDays  = parseFloat((totalHours / 8).toFixed(3));

  const selectedBalance = balances.find((b) => b.code === modal.chargeTo);
  const chargeCode      = selectedBalance?.code || allowedChargeCodes?.[0] || modal.pendingRequest?.leave_code || '—';
  const currentDays     = selectedBalance ? parseFloat((selectedBalance.totalHours / 8).toFixed(3)) : 0;
  const afterDays       = parseFloat((currentDays - totalDays).toFixed(3));
  const isInsufficient  = Boolean(selectedBalance) && totalHours > (selectedBalance.totalHours || 0) + 1e-9;

  const suggestedChargeCode = String(modal.suggestion?.recommended_charge_to || '').toUpperCase();
  const suggestedRate  = parseFloat(modal.suggestion?.recommended_rate_decimal);
  const suggestedHours = parseFloat(modal.suggestion?.recommended_hours);
  const rateChanged    = Number.isFinite(suggestedRate)  && Number.isFinite(parseFloat(modal.rateDecimal))  && Math.abs(suggestedRate  - parseFloat(modal.rateDecimal))  > 0.0001;
  const hoursChanged   = Number.isFinite(suggestedHours) && Number.isFinite(parseFloat(modal.hoursInput)) && Math.abs(suggestedHours - parseFloat(modal.hoursInput)) > 0.0001;
  const chargeChanged  = Boolean(modal.chargeSwitchOpen) && Boolean(selectedBalance) && Boolean(suggestedChargeCode) && String(modal.chargeTo || '').toUpperCase() !== suggestedChargeCode;
  const isOverride = rateChanged || hoursChanged;
  const needsReason = isOverride || chargeChanged;
  const overrideOpen = Boolean(modal.overrideOpen) || isOverride;

  const suggestedCharge = String(modal.suggestion?.recommended_charge_to || '').toUpperCase();
  const chargeIsAuto = !selectedBalance || String(selectedBalance.code).toUpperCase() === suggestedCharge || balances.length <= 1;
  const scheduleHours = Number(modal.hoursPerDay) || Number(modal.suggestion?.hours_per_day) || 8;

  const resetToSuggestion = () =>
    setModal((p) => ({
      ...p,
      overrideOpen: false,
      overrideReason: '',
      rateDecimal: Number.isFinite(suggestedRate) && suggestedRate > 0 ? String(suggestedRate) : p.rateDecimal,
      hoursInput: Number.isFinite(suggestedHours) && suggestedHours > 0 ? String(suggestedHours) : p.hoursInput,
      chargeTo: p.suggestion?.recommended_charge_to && balances.some((b) => b.code === p.suggestion.recommended_charge_to)
        ? p.suggestion.recommended_charge_to
        : p.chargeTo,
    }));

  const fieldSx = { '& .MuiOutlinedInput-root': { borderRadius: 2, fontSize: '0.875rem', bgcolor: '#fff', '& fieldset': { borderColor: LR.line }, '&:hover fieldset': { borderColor: T.accent }, '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 } } };
  const autoChip = (
    <Typography component="span" sx={{ fontSize: '0.64rem', fontWeight: 700, color: '#1F7A6A', bgcolor: alpha('#1F7A6A', 0.1), borderRadius: 5, px: 0.9, py: 0.15 }}>Auto</Typography>
  );
  const fixedChip = (
    <Typography component="span" sx={{ fontSize: '0.64rem', fontWeight: 700, color: T.muted, bgcolor: alpha(T.muted, 0.1), borderRadius: 5, px: 0.9, py: 0.15 }}>Fixed</Typography>
  );
  const overrideChip = (
    <Typography component="span" sx={{ fontSize: '0.64rem', fontWeight: 700, color: LR.warnInk, bgcolor: LR.warnBg, borderRadius: 5, px: 0.9, py: 0.15 }}>Override</Typography>
  );

  const reasonField = needsReason ? (
    <Box>
      <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.text, mb: 0.5 }}>
        Override reason <Box component="span" sx={{ color: '#c62828' }}>*</Box>
        <Box component="span" sx={{ fontWeight: 400, color: T.muted, ml: 0.5 }}>
          {chargeChanged ? '(required — charged to a different balance than the default)' : '(required — values differ from the computed ones)'}
        </Box>
      </Typography>
      <TextField fullWidth size="small" multiline minRows={2}
        value={modal.overrideReason} disabled={disabled}
        onChange={(e) => setModal((p) => ({ ...p, overrideReason: e.target.value }))}
        placeholder={chargeChanged ? 'State why this balance is being charged.' : 'State why the computed hours are being changed.'}
        sx={fieldSx}
      />
    </Box>
  ) : null;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Charge to */}
      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.6 }}>
          <Typography sx={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.muted }}>Charge to</Typography>
          {!isBulk && balances.length > 0 && selectedBalance && (chargeIsAuto ? (modal.chargeSwitchOpen || balances.length > 1 ? autoChip : fixedChip) : overrideChip)}
          {!isBulk && canSwitch && (
            <Button size="small" disabled={disabled}
              onClick={() => setModal((p) => ({
                ...p,
                chargeSwitchOpen: !p.chargeSwitchOpen,
                // closing the switch goes back to the suggested charge
                chargeTo: p.chargeSwitchOpen ? (p.suggestion?.recommended_charge_to || p.chargeTo) : p.chargeTo,
              }))}
              startIcon={<SwapHorizIcon sx={{ fontSize: '16px !important' }} />}
              sx={{ ...smallBtnSx, ml: 'auto', py: 0.45, px: 1.5, fontSize: '0.74rem', bgcolor: modal.chargeSwitchOpen ? '#fff' : T.accentFaint, borderColor: alpha(T.accent, 0.55), '& .MuiButton-startIcon': { mr: 0.5, ml: 0 } }}>
              {modal.chargeSwitchOpen ? 'Use default balance' : 'Change balance'}
            </Button>
          )}
        </Box>
        {isBulk ? (
          <Box sx={{ bgcolor: LR.sub, borderRadius: '10px', px: 1.5, py: 1.1 }}>
            <Typography sx={{ fontSize: '0.8rem', color: T.text }}>Each request is charged to its own leave type (SL may use VL when SL runs out).</Typography>
          </Box>
        ) : balances.length === 0 ? (
          <Box sx={{ bgcolor: LR.warnBg, borderRadius: '10px', px: 1.5, py: 1.1 }}>
            <Typography sx={{ fontSize: '0.8rem', color: LR.warnInk }}>
              No {allowedChargeCodes?.length ? allowedChargeCodes.join(' / ') : chargeCode} balance to charge. Deny the request, or assign credits first.
            </Typography>
          </Box>
        ) : balances.length === 1 ? (
          <Box sx={{ display: 'flex', alignItems: 'center', bgcolor: LR.sub, borderRadius: '10px', px: 1.5, py: 1.05 }}>
            <CodeTag code={selectedBalance.code} color={balanceTone(selectedBalance.code)} />
            <Typography sx={{ fontSize: '0.86rem', color: T.text, fontWeight: 600 }}>{selectedBalance.description}</Typography>
            <Typography sx={{ fontSize: '0.78rem', color: T.muted, ml: 'auto' }}>{currentDays.toFixed(3)}d available</Typography>
          </Box>
        ) : (
          <FormControl fullWidth size="small">
            <Select
              displayEmpty
              value={selectedBalance?.code || ''}
              disabled={disabled}
              onChange={(e) => setModal((p) => ({ ...p, chargeTo: e.target.value }))}
              sx={{ ...selectSx, borderRadius: '8px' }}
              renderValue={(v) => {
                const b = balances.find((x) => x.code === v);
                if (!b) return <Typography sx={{ fontSize: '0.875rem', color: T.faint }}>Select balance…</Typography>;
                return (
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <CodeTag code={b.code} color={balanceTone(b.code)} />
                    <Typography sx={{ fontSize: '0.875rem', color: T.text }}>{b.description}</Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: T.muted, ml: 'auto' }}>{parseFloat((b.totalHours / 8).toFixed(3))}d</Typography>
                  </Box>
                );
              }}
            >
              {balances.map((b) => (
                <MenuItem key={b.code} value={b.code} sx={{ py: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                    <CodeTag code={b.code} color={balanceTone(b.code)} />
                    <Typography sx={{ fontSize: '0.875rem' }}>{b.description}</Typography>
                    <Typography sx={{ fontSize: '0.78rem', color: T.muted, ml: 'auto' }}>{parseFloat((b.totalHours / 8).toFixed(3))}d available</Typography>
                  </Box>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
        {!isBulk && allowedChargeCodes && balances.length > 0 && (
          <Typography sx={{ fontSize: '0.7rem', color: T.muted, mt: 0.6, lineHeight: 1.45 }}>
            CSC: charged to {allowedChargeCodes.join(' or ')} only
            {allowedChargeCodes.includes('VL') && allowedChargeCodes[0] === 'SL' ? ' (sick leave may use VL when SL runs out — MC 41 s.1998, Sec. 56)' : ''}.
          </Typography>
        )}
        {modal.suggestion?.recommendation_reason && /Sec. 56/.test(modal.suggestion.recommendation_reason) && (
          <Typography sx={{ fontSize: '0.7rem', color: LR.warnInk, mt: 0.4 }}>{modal.suggestion.recommendation_reason}</Typography>
        )}
      </Box>

      {/* Deduction per day — computed automatically */}
      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.6 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Typography sx={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.muted }}>Hours deducted per day</Typography>
            {isOverride ? overrideChip : autoChip}
          </Box>
          {overrideOpen ? (
            <Button size="small" disabled={disabled} onClick={resetToSuggestion}
              startIcon={<RefreshIcon sx={{ fontSize: '15px !important' }} />}
              sx={{ ...smallBtnSx, py: 0.45, px: 1.5, fontSize: '0.74rem', '& .MuiButton-startIcon': { mr: 0.5, ml: 0 } }}>
              Use computed deduction
            </Button>
          ) : (
            <Button size="small" disabled={disabled} onClick={() => setModal((p) => ({ ...p, overrideOpen: true }))}
              startIcon={<EditIcon sx={{ fontSize: '15px !important' }} />}
              sx={{ ...smallBtnSx, py: 0.45, px: 1.5, fontSize: '0.74rem', bgcolor: T.accentFaint, borderColor: alpha(T.accent, 0.55), '& .MuiButton-startIcon': { mr: 0.5, ml: 0 } }}>
              Edit deduction
            </Button>
          )}
        </Box>

        {!overrideOpen ? (
          <Box sx={{ bgcolor: LR.sub, borderRadius: '10px', px: 1.5, py: 1.1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
            <Box>
              <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>{modal.suggestion?.balance_type === 'day' ? 'Balance type' : 'Hours per day'}</Typography>
              <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: T.text }}>{modal.suggestion?.balance_type === 'day' ? 'Day-based' : `${hoursPerDay.toFixed(2)} h`}</Typography>
            </Box>
            <Box>
              <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>Credit per day</Typography>
              <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: T.text }}>{(hoursPerDay / 8).toFixed(3)} d</Typography>
            </Box>
            <Typography sx={{ gridColumn: '1 / -1', fontSize: '0.7rem', color: T.muted, lineHeight: 1.45 }}>
              {modal.suggestion?.day_basis === 'fixed_day'
                ? `Day-based balance: 1 day filed is 1 day deducted (8 ledger hours)${Number(modal.suggestion?.schedule_hours_per_day) && Number(modal.suggestion.schedule_hours_per_day) !== 8 ? `, regardless of the employee's ${modal.suggestion.schedule_hours_per_day} h official day` : ''}.`
                : `From the employee's official time (${scheduleHours} h workday). Leave credits count 8 hours as 1 day, so a ${scheduleHours} h day uses ${(scheduleHours / 8).toFixed(3)} d.`}
            </Typography>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>Day type</Typography>
              <ToggleButtonGroup exclusive size="small" value={modal.whDayType}
                onChange={(_, v) => {
                  if (!v) return;
                  setModal((p) => {
                    const active = v === '6hr' ? p.hours6 : p.hours8;
                    const r = parseFloat(p.rateDecimal);
                    const h = Number.isFinite(r) && r >= 0 ? String(decimalToLeaveDeductionHours(r, active, v)) : p.hoursInput;
                    return { ...p, whDayType: v, hoursInput: h };
                  });
                }}
                sx={{ '& .MuiToggleButton-root': { px: 1.25, py: 0.3, fontSize: '0.7rem', fontWeight: 700, textTransform: 'none' }, '& .Mui-selected': { bgcolor: `${alpha(T.accent, 0.1)} !important`, color: `${T.accent} !important` } }}>
                <ToggleButton value="8hr">8 hr</ToggleButton>
                <ToggleButton value="6hr">6 hr</ToggleButton>
              </ToggleButtonGroup>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
              <Box>
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.text, mb: 0.5 }}>Hours per day</Typography>
                <TextField fullWidth size="small" type="number" inputProps={{ min: 0.01, step: 0.01 }}
                  value={modal.hoursInput} disabled={disabled}
                  onChange={(e) => {
                    const v = e.target.value;
                    const active = modal.whDayType === '6hr' ? modal.hours6 : modal.hours8;
                    const h = parseFloat(v);
                    const r = Number.isFinite(h) && h >= 0 ? String(leaveDeductionHoursToDecimal(h, active, modal.whDayType)) : modal.rateDecimal;
                    setModal((p) => ({ ...p, hoursInput: v, rateDecimal: r }));
                  }}
                  sx={fieldSx}
                />
              </Box>
              <Box>
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.text, mb: 0.5 }}>Decimal per day</Typography>
                <TextField fullWidth size="small" type="number" inputProps={{ min: 0.001, step: 0.001 }}
                  value={modal.rateDecimal} disabled={disabled}
                  onChange={(e) => {
                    const v = e.target.value;
                    const active = modal.whDayType === '6hr' ? modal.hours6 : modal.hours8;
                    const r = parseFloat(v);
                    const h = Number.isFinite(r) && r >= 0 ? String(decimalToLeaveDeductionHours(r, active, modal.whDayType)) : modal.hoursInput;
                    setModal((p) => ({ ...p, rateDecimal: v, hoursInput: h }));
                  }}
                  sx={fieldSx}
                />
              </Box>
            </Box>
            {reasonField}
          </Box>
        )}
      </Box>

      {!overrideOpen && reasonField}

      {!isBulk && isInsufficient && (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, px: 1.5, py: 1.1, borderRadius: '10px', bgcolor: LR.warnBg }}>
          <WarningIcon sx={{ fontSize: 16, color: LR.warnInk, flexShrink: 0, mt: 0.1 }} />
          <Typography sx={{ fontSize: '0.78rem', color: LR.warnInk, lineHeight: 1.55 }}>
            Insufficient {chargeCode} balance. Needs <strong>{totalDays.toFixed(3)}d</strong> but only <strong>{currentDays.toFixed(3)}d</strong> available.
            The server will refuse the approval until there are enough credits.
          </Typography>
        </Box>
      )}

      {!isBulk && !selectedBalance && balances.length > 0 && (
        <Typography sx={{ fontSize: '0.78rem', color: T.muted, lineHeight: 1.55 }}>
          Choose the balance to charge above. The deduction preview appears once you do.
        </Typography>
      )}

      {!isBulk && selectedBalance && (
        <Box>
          <SectionTitle>Balance after deduction</SectionTitle>
          <Box sx={{ border: `1px solid ${LR.cardLine}`, borderRadius: '10px', overflow: 'hidden' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1.75, py: 1.1 }}>
              <Typography sx={{ fontSize: '0.82rem', color: T.text }}>Current balance <Box component="span" sx={{ color: T.muted }}>({chargeCode})</Box></Typography>
              <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: T.text, fontVariantNumeric: 'tabular-nums' }}>{currentDays.toFixed(3)}d</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1.75, py: 1.1, borderTop: `1px solid ${LR.line}` }}>
              <Typography sx={{ fontSize: '0.82rem', color: T.text }}>
                Total deduction
                <Box component="span" sx={{ fontSize: '0.74rem', color: T.muted, ml: 0.75 }}>({hoursPerDay.toFixed(2)} hrs × {duration} day{duration !== 1 ? 's' : ''})</Box>
              </Typography>
              <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: LR.bad, fontVariantNumeric: 'tabular-nums' }}>−{totalDays.toFixed(3)}d</Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1.75, py: 1.2, borderTop: `1px solid ${LR.line}`, bgcolor: isInsufficient ? LR.warnBg : alpha('#1F7A6A', 0.07) }}>
              <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, color: T.text }}>Balance after approval</Typography>
              <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: isInsufficient ? LR.bad : '#1F7A6A', fontVariantNumeric: 'tabular-nums' }}>{afterDays.toFixed(3)}d</Typography>
            </Box>
          </Box>
          <Typography sx={{ fontSize: '0.7rem', color: T.muted, mt: 0.75 }}>
            Preview only. The deduction is applied when the approval is confirmed.
          </Typography>
        </Box>
      )}
    </Box>
  );
};

// ─── View Modal ────────────────────────────────────────────────────────────────
const ViewModal = ({
  open, onClose, request, employeeNames, leaveTypes,
  onStatusUpdate, statusUpdating,
  hrApproveModal, setHrApproveModal,
  onLoadHrDeductionForView, onResetEmbeddedHrForm, onConfirmHrApprove,
}) => {
  const [localStatus,      setLocalStatus]      = useState('');
  const [balances,         setBalances]         = useState([]);
  const [balancesLoading,  setBalancesLoading]  = useState(false);
  const [scHours,          setScHours]          = useState(0);
  const [ctoHours,         setCtoHours]         = useState(0);

  useEffect(() => {
    // A request opened from the bulk credit review starts on "HR Approved" so the deduction form shows right away.
    if (request) setLocalStatus(request.__hrReview ? '2' : String(request.status));
  }, [request]);

  // ── FIX: fetch usage transactions alongside assignments so getLeaveTypeStatsActive
  //         can compute the correct effective remaining (not just remaining_hours). ──
  useEffect(() => {
    if (!open || !request) return;
    if (String(request.status) === '2') {
      setBalances([]);
      setBalancesLoading(false);
      setScHours(0);
      setCtoHours(0);
      return;
    }
    let alive = true;
    const fetchBalances = async () => {
      setBalancesLoading(true);
      try {
        const [assignRes, scRes, ctoRes, usageRes] = await Promise.allSettled([
          axios.get(`${API_BASE_URL}/leaveRoute/leave_assignment`, getAuthHeaders()),
          axios.get(`${API_BASE_URL}/api/earnings/sc/${request.employeeNumber}/balance`, getAuthHeaders()),
          axios.get(`${API_BASE_URL}/api/earnings/cto/${request.employeeNumber}/balance`, getAuthHeaders()),
          // Fetch usage transactions for accurate effective-remaining computation
          axios.get(
            `${API_BASE_URL}/leaveRoute/leave_credit_usage?employee=${request.employeeNumber}`,
            getAuthHeaders(),
          ),
        ]);
        if (!alive) return;

        // Usage rows (graceful fallback if endpoint not yet available)
        const usageRows =
          usageRes.status === 'fulfilled' && Array.isArray(usageRes.value?.data)
            ? usageRes.value.data
            : [];

        if (assignRes.status === 'fulfilled') {
          const all  = Array.isArray(assignRes.value.data) ? assignRes.value.data : [];
          const mine = all.filter((a) => a.employeeNumber?.toString() === request.employeeNumber?.toString());

          const byCode = {};
          mine.forEach((a) => {
            if (!byCode[a.leave_code]) byCode[a.leave_code] = [];
            byCode[a.leave_code].push(a);
          });

          const map = {};
          Object.keys(byCode).forEach((code) => {
            const desc = leaveTypes.find((lt) => lt.leave_code === code)?.leave_description || code;
            // ── FIX: pass usageRows so commuted assignments show 0 correctly,
            //         and use stats.allocatedHours (not stats.totalHours) for the
            //         originally-assigned amount ──────────────────────────────────
            const stats = getLeaveTypeStatsActive(byCode[code], usageRows);
            map[code] = {
              code,
              description:    desc,
              // totalHours drives the "Current balance" chip — must be the real remaining
              totalHours:     stats.remainingHours,
              // allocatedHours is the originally-assigned amount (reference only)
              allocatedHours: stats.allocatedHours,
            };
          });

          const result = Object.values(map).map((b) => ({
            ...b,
            totalDays:     (b.totalHours     / 8).toFixed(3),
            allocatedDays: (b.allocatedHours / 8).toFixed(3),
          }));
          setBalances(result);
        }

        const scVal  = scRes.status  === 'fulfilled' ? parseFloat(scRes.value?.data?.totalRemaining  || 0) : 0;
        const ctoVal = ctoRes.status === 'fulfilled' ? parseFloat(ctoRes.value?.data?.totalRemaining || 0) : 0;
        if (alive) { setScHours(scVal); setCtoHours(ctoVal); }
      } catch (e) {
        console.error(e);
      } finally {
        if (alive) setBalancesLoading(false);
      }
    };
    fetchBalances();
    return () => { alive = false; };
  }, [open, request?.employeeNumber]); // eslint-disable-line

  const hrEmbedKeyRef = useRef('');

  useEffect(() => {
    if (!open) { hrEmbedKeyRef.current = ''; onResetEmbeddedHrForm(); return; }
    if (!request) return;
    const lockedSt = ['2', '3', '4'].includes(String(request.status));
    if (lockedSt) { hrEmbedKeyRef.current = ''; return; }
    if (String(localStatus) === '2') {
      const key = `${request.id}|${request.leave_code}|${request.leave_date}`;
      if (hrEmbedKeyRef.current !== key) {
        hrEmbedKeyRef.current = key;
        onLoadHrDeductionForView(request).catch(() => {
          setLocalStatus(String(request.status));
          hrEmbedKeyRef.current = '';
        });
      }
    } else if (hrEmbedKeyRef.current) {
      hrEmbedKeyRef.current = '';
      onResetEmbeddedHrForm();
    }
  }, [open, localStatus, request, onLoadHrDeductionForView, onResetEmbeddedHrForm]);

  useEffect(() => {
    if (!open || !request || String(request.status) !== '2') return;
    let alive = true;
    (async () => {
      try {
        const res = await axios.post(
          `${API_BASE_URL}/leaveRoute/leave_request/hr-deduction-context`,
          { employeeNumber: request.employeeNumber, leave_code: request.leave_code },
          getAuthHeaders(),
        );
        if (alive) {
          setHrApproveModal((p) => ({
            ...p,
            employmentTypeName: res.data?.employmentTypeName || '—',
          }));
        }
      } catch {
        /* employment label is optional */
      }
    })();
    return () => { alive = false; };
  }, [open, request?.id, request?.status, request?.employeeNumber, request?.leave_code, setHrApproveModal]);

  if (!request) return null;

  const isLocked           = ['2', '3', '4'].includes(String(request.status));
  const isHrApprovedLocked = String(request.status) === '2';
  const isHrApprovalFlow   = !isLocked && String(localStatus) === '2' && String(request.status) !== '2';
  const statusChanged    = localStatus !== String(request.status);

  const empName   = employeeNames[request.employeeNumber] || '—';
  const leaveType = leaveTypes.find((t) => t.leave_code === request.leave_code);
  const leaveDates = Array.isArray(request.leave_date)
    ? request.leave_date
    : String(request.leave_date || '').split(',').map((s) => s.trim()).filter(Boolean);

  const formatDate = (s) => {
    const [y, m, d] = s.split('-');
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const filedAt    = request.created_at || request.createdAt;
  const filedLabel = filedAt
    ? new Date(filedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'N/A';

  const allBalances = [...balances];
  if (scHours  > 1e-6) allBalances.push({ code: 'SC',  description: 'Service Credits', totalHours: scHours,  allocatedHours: scHours,  totalDays: (scHours  / 8).toFixed(3), allocatedDays: (scHours  / 8).toFixed(3) });
  if (ctoHours > 1e-6) allBalances.push({ code: 'CTO', description: 'Comp. Time Off',  totalHours: ctoHours, allocatedHours: ctoHours, totalDays: (ctoHours / 8).toFixed(3), allocatedDays: (ctoHours / 8).toFixed(3) });

  const hrReviewedSaved = String(request.status) === '1' && Boolean(request.hr_review_saved);
  const currentOpt  = hrReviewedSaved ? HR_REVIEWED_OPT : (allStatusOptions.find((o) => o.value === String(request.status)) || allStatusOptions[0]);
  const CurrentIcon = currentOpt.icon;

  const lockedMessages = {
    '2': { title: 'Finally Approved — Record Locked',  body: 'This request was approved: the President\u2019s signature was recorded by HR through the credit review, and the deduction has been applied.', color: '#2E7D32' },
    '3': { title: 'Denied — Record Locked',        body: 'This request has been denied and is now final.',        color: '#C62828' },
    '4': { title: 'Cancelled — Record Locked',     body: 'This request was cancelled by the employee.',           color: '#757575' },
  };

  // CSC MC 41 s.1998: a request is charged to its own leave type; SL may fall back to VL
  // (Sec. 56). The server sends the allowed codes (30-hour faculty may also use SC).
  const allowedCharge = Array.isArray(hrApproveModal.allowedChargeCodes) ? hrApproveModal.allowedChargeCodes.map((c) => String(c).toUpperCase()) : null;
  const allowedBalances    = allowedCharge ? allBalances.filter((b) => allowedCharge.includes(String(b.code).toUpperCase())) : allBalances;
  // "Switch" lets HR charge any balance the employee has, not only the CSC default(s).
  const canSwitchCharge     = allBalances.length > allowedBalances.length;
  const hrBalancesForPanel  = hrApproveModal.chargeSwitchOpen && canSwitchCharge ? allBalances : allowedBalances;
  const pickedChargeTo     = hrApproveModal.chargeTo || hrApproveModal.suggestion?.recommended_charge_to || '';
  // Only a balance HR can actually pick is selected: the recommended one when it is offered, or the single option.
  // Otherwise nothing is selected and HR chooses (the recommendation may be salary, which cannot be approved).
  const defaultChargeTo    = hrBalancesForPanel.some((b) => b.code === pickedChargeTo) ? pickedChargeTo : hrBalancesForPanel.length === 1 ? hrBalancesForPanel[0].code : '';
  const hrModalWithCharge  = { ...hrApproveModal, chargeTo: defaultChargeTo };

  const appliedHours   = parseFloat(request.deduction_applied_hours);
  const appliedRate    = parseFloat(request.hr_approval_rate);
  const chargeToCode   = request.deduction_charge_to || null;
  const balBeforeH     = parseFloat(request.deduction_balance_before_hours);
  const balAfterH      = parseFloat(request.deduction_balance_after_hours);
  const hasDeductionRecord =
    String(request.status) === '2' &&
    (Number.isFinite(appliedHours) && appliedHours > 0 || chargeToCode);
  const chargeTypeDesc = chargeToCode
    ? (leaveTypes.find((t) => t.leave_code === chargeToCode)?.leave_description || chargeToCode)
    : null;

  // Balances this request can be charged to get the big cards; every other balance is
  // minimized into small cards underneath.
  const relevantCodes = (allowedCharge && allowedCharge.length ? allowedCharge : [String(request.leave_code || '').toUpperCase()]);
  const heroBalances = relevantCodes.map((code) => {
    const hit = allBalances.find((b) => String(b.code).toUpperCase() === code);
    if (hit) return { balance: hit, missing: false };
    const desc = leaveTypes.find((t) => String(t.leave_code).toUpperCase() === code)?.leave_description || code;
    return { balance: { code, description: desc, totalDays: 0, totalHours: 0 }, missing: true };
  });
  const otherBalances = allBalances.filter((b) => !relevantCodes.includes(String(b.code).toUpperCase()));

  // Single approval cannot go through without enough credits (the server returns 409).
  const selectedForConfirm = hrBalancesForPanel.find((b) => b.code === defaultChargeTo);
  const hoursForConfirm = (parseFloat(hrApproveModal.hoursInput) || 0) * (leaveDates.length || 1);
  const confirmBlocked = isHrApprovalFlow && !hrApproveModal.loadingContext &&
    (!selectedForConfirm || hoursForConfirm > (selectedForConfirm.totalHours || 0) + 1e-9);

  const scrollSx = { '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: LR.line, borderRadius: 2 } };

  const confirmDays = (hoursForConfirm / 8);
  const confirmCharge = selectedForConfirm || null;
  const confirmLeaveDate = leaveDates.length ? formatDate(leaveDates[0]) : 'This date';

  return (
    <Modal open={open} onClose={onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Fade in={open}>
        <Box sx={{ ...modalPaperSx, maxWidth: 960, maxHeight: '92vh' }}>
          <ModalHeader
            icon={EventNote}
            title={isHrApprovalFlow ? `HR Approval · ${leaveType?.leave_description || request.leave_code}` : 'Leave Request Details'}
            subtitle={(
              <>
                <span>#{request.employeeNumber} • {empName}</span>
                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.4, px: 1, py: 0.1, borderRadius: 5, bgcolor: alpha(currentOpt.color, 0.12) }}>
                  <CurrentIcon sx={{ fontSize: 11, color: currentOpt.color }} />
                  <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: currentOpt.color }}>{currentOpt.short}</Typography>
                </Box>
              </>
            )}
            onClose={onClose}
          />

          {/* Two-card body */}
          <Box sx={{ flexGrow: 1, overflow: 'auto', minHeight: 0, p: 2, bgcolor: LR.panelBg, ...scrollSx }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5, alignItems: 'stretch' }}>
              {/* ① LEFT: request details, balances, status */}
              <StepCard step={1} title="Request details" right={isHrApprovalFlow ? <MiniChip>HR approved on confirm</MiniChip> : null}>
                {isHrApprovedLocked ? (
                  <Box>
                    <SectionTitle>Status</SectionTitle>
                    <Box sx={{ p: 1.75, borderRadius: '10px', bgcolor: alpha('#2E7D32', 0.07), display: 'flex', alignItems: 'flex-start', gap: 1.25 }}>
                      <LockIcon sx={{ fontSize: 17, color: '#2E7D32', mt: 0.15 }} />
                      <Box>
                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: '#2E7D32' }}>{lockedMessages['2']?.title}</Typography>
                        <Typography sx={{ fontSize: '0.76rem', color: T.muted, lineHeight: 1.55 }}>{lockedMessages['2']?.body}</Typography>
                      </Box>
                    </Box>
                  </Box>
                ) : (
                  <Box>
                    <SectionTitle>Leave balances</SectionTitle>
                    {balancesLoading ? (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1 }}>
                        <CircularProgress size={14} sx={{ color: T.accent }} />
                        <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>Loading balances…</Typography>
                      </Box>
                    ) : (
                      <>
                        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 1 }}>
                          {heroBalances.map(({ balance, missing }) => (
                            <BalanceHero key={balance.code} balance={balance} missing={missing} />
                          ))}
                        </Box>
                        {otherBalances.length > 0 && (
                          <>
                            <Typography sx={{ fontSize: '0.7rem', color: T.muted, mt: 1.4, mb: 0.6 }}>Other balances</Typography>
                            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))', gap: 0.65 }}>
                              {otherBalances.map((b) => (
                                <LeaveBalanceCard key={b.code} balance={b} isActive={false} />
                              ))}
                            </Box>
                          </>
                        )}
                      </>
                    )}
                    <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 1 }}>
                      Balances shown are current remaining. Deduction applied on HR approval.
                    </Typography>
                  </Box>
                )}

                <Box>
                  <SectionTitle>Request info</SectionTitle>
                  <Box sx={{ display: 'grid', gridTemplateColumns: '1fr' }}>
                    {!isHrApprovedLocked && (
                      <InfoCell label="Employee">#{request.employeeNumber} · {empName}</InfoCell>
                    )}
                    <InfoCell label="Leave type">
                      <CodeTag code={request.leave_code} />{leaveType?.leave_description || request.leave_code}
                    </InfoCell>
                    {!isHrApprovedLocked && <InfoCell label="Duration">{leaveDates.length} day{leaveDates.length !== 1 ? 's' : ''}</InfoCell>}
                    <InfoCell label={leaveDates.length === 1 ? 'Leave date' : 'Leave dates'} wide>
                      {leaveDates.length === 1 ? (
                        formatDate(leaveDates[0])
                      ) : (
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.6 }}>
                          {leaveDates.map((d) => (
                            <Box key={d} sx={{ px: 0.9, py: 0.2, borderRadius: 1, bgcolor: alpha(T.accent, 0.08) }}>
                              <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: T.accent }}>{formatDate(d)}</Typography>
                            </Box>
                          ))}
                        </Box>
                      )}
                    </InfoCell>
                    <InfoCell label="Employment type">{hrApproveModal.employmentTypeName || '—'}</InfoCell>
                    {!isHrApprovedLocked && <InfoCell label="Filed on">{filedLabel}</InfoCell>}
                  </Box>
                </Box>

                {isLocked && !isHrApprovedLocked ? (
                  <Box>
                    <SectionTitle>Status</SectionTitle>
                    <Box sx={{ p: 1.75, borderRadius: '10px', bgcolor: alpha(lockedMessages[String(request.status)]?.color || '#757575', 0.07), display: 'flex', alignItems: 'flex-start', gap: 1.25 }}>
                      <LockIcon sx={{ fontSize: 17, color: lockedMessages[String(request.status)]?.color || '#757575', mt: 0.15 }} />
                      <Box>
                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: lockedMessages[String(request.status)]?.color || '#757575' }}>
                          {lockedMessages[String(request.status)]?.title}
                        </Typography>
                        <Typography sx={{ fontSize: '0.76rem', color: T.muted, lineHeight: 1.55 }}>
                          {lockedMessages[String(request.status)]?.body}
                        </Typography>
                      </Box>
                    </Box>
                  </Box>
                ) : !isLocked ? (
                  <Box>
                    <SectionTitle>Status</SectionTitle>
                    <Box sx={{ px: 1.5, py: 1.1, borderRadius: '10px', bgcolor: LR.panelBg, mb: 1.25, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
                      <Typography sx={{ fontSize: '0.76rem', color: T.muted }}>Current status</Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                        <CurrentIcon sx={{ fontSize: 16, color: currentOpt.color, flexShrink: 0 }} />
                        <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: currentOpt.color, textAlign: 'right' }}>{currentOpt.label}</Typography>
                      </Box>
                    </Box>
                    <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.text, mb: 0.6 }}>Update status</Typography>
                    <FormControl fullWidth size="small">
                      <Select value={localStatus} onChange={(e) => setLocalStatus(e.target.value)} sx={{ ...selectSx, borderRadius: '8px' }}
                        MenuProps={{ PaperProps: { sx: { borderRadius: '12px', mt: 0.5, boxShadow: '0 12px 32px -8px rgba(40,10,10,0.25), 0 2px 6px rgba(0,0,0,0.06)' } } }}
                        renderValue={(v) => {
                          const opt = allStatusOptions.find((o) => o.value === v);
                          const Icon = opt?.icon;
                          return (
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              {Icon && <Icon sx={{ fontSize: 15, color: opt.color }} />}
                              <Typography sx={{ fontWeight: 600, color: opt?.color, fontSize: '0.85rem' }}>{opt?.label}</Typography>
                            </Box>
                          );
                        }}>
                        {statusOptions.map((o) => (
                          <MenuItem key={o.value} value={o.value} sx={{ py: 1, mx: 0.5, borderRadius: '8px', '&.Mui-selected': { bgcolor: T.accentFaint } }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: o.color }} />
                              <Typography sx={{ fontSize: '0.85rem' }}>{o.label}</Typography>
                            </Box>
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Box>
                ) : null}
              </StepCard>

              {/* ② RIGHT: applied deduction, approval panel, or empty state */}
              <StepCard step={2} title={isHrApprovedLocked ? 'HR deduction applied' : 'Deduction'}>
                {isHrApprovedLocked ? (
                  <>
                    {hasDeductionRecord ? (
                      <HrDeductionAppliedCard request={request} leaveTypes={leaveTypes} chargeTypeDesc={chargeTypeDesc} />
                    ) : (
                      <Box sx={{ p: 2, borderRadius: '10px', border: `1px dashed ${LR.line}`, bgcolor: LR.panelBg }}>
                        <Typography sx={{ fontSize: '0.78rem', color: T.muted, lineHeight: 1.55 }}>HR approved with no deduction record stored on this request.</Typography>
                      </Box>
                    )}
                    <Typography sx={{ fontSize: '0.74rem', color: T.faint, textAlign: 'center', mt: 'auto' }}>
                      No further actions available. This record is locked.
                    </Typography>
                  </>
                ) : isHrApprovalFlow ? (
                  hrApproveModal.loadingContext ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexGrow: 1, py: 6 }}>
                      <CircularProgress size={28} sx={{ color: T.accent }} />
                    </Box>
                  ) : (
                    <HrDeductionPanel modal={hrModalWithCharge} setModal={setHrApproveModal} disabled={hrApproveModal.loading} balances={hrBalancesForPanel} allowedChargeCodes={allowedCharge} canSwitch={canSwitchCharge} />
                  )
                ) : (
                  <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGrow: 1, textAlign: 'center', gap: 1.5, px: 3, py: 4 }}>
                    <Box sx={{ width: 56, height: 56, borderRadius: '16px', bgcolor: LR.tile, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <LockIcon sx={{ fontSize: 24, color: T.accentMid }} />
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: '0.88rem', fontWeight: 800, color: LR.title, mb: 0.5 }}>No deduction required</Typography>
                      <Typography sx={{ fontSize: '0.78rem', color: T.muted, lineHeight: 1.6 }}>
                        Set the status to{' '}
                        <Box component="span" sx={{ fontWeight: 700, color: '#2E7D32' }}>HR Approved</Box>
                        {' '}on the left to set the leave deduction.
                      </Typography>
                    </Box>
                  </Box>
                )}
              </StepCard>
            </Box>

            {/* Final check — right above the confirm button */}
            {isHrApprovalFlow && !hrApproveModal.loadingContext && (
              <Box sx={{ mt: 1.5, px: 2, py: 1.25, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, borderLeft: `3px solid ${T.accent}`, display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
                <InfoOutlinedIcon sx={{ fontSize: 17, color: T.accent, mt: 0.2, flexShrink: 0 }} />
                {confirmCharge ? (
                  <Typography sx={{ fontSize: '0.78rem', color: T.text, lineHeight: 1.6 }}>
                    Are you sure? <strong>{confirmDays.toFixed(3)} d</strong> will be deducted from{' '}
                    <strong>{`${confirmCharge.description} (${confirmCharge.code})`}</strong>
                    {' '}and <strong>{confirmLeaveDate}</strong> will be approved by HR. Only this request is affected.
                  </Typography>
                ) : (
                  <Typography sx={{ fontSize: '0.78rem', color: T.text, lineHeight: 1.6 }}>
                    Choose which leave balance to deduct from. Nothing is deducted until you select one.
                  </Typography>
                )}
              </Box>
            )}
          </Box>

          {isHrApprovalFlow && String(request.status)==='0' && (
            <Box sx={{ mx: 2, mb: 1.5, px: 2, py: 1.5, borderRadius: '12px', bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, color: T.accent, lineHeight: 1.35 }}>Step 1 · Manager approval is still pending</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: T.text, lineHeight: 1.5, mt: 0.25 }}>
                  The HR credit review opens only after the manager has pre-approved this request. If the manager is unavailable, override the manager step first; nothing is deducted yet and your reason is recorded.
                </Typography>
              </Box>
              <ModalPrimaryBtn grow={false} color={T.accent}
                disabled={hrApproveModal.loadingContext || hrApproveModal.loading}
                onClick={() => onConfirmHrApprove(true)}
                icon={<CheckCircle sx={{ fontSize: 15 }} />}>
                Override manager step
              </ModalPrimaryBtn>
            </Box>
          )}
          {/* Footer */}
          <ModalFooter>
            <ModalGhostBtn onClick={onClose}>{isLocked ? 'Close' : 'Cancel'}</ModalGhostBtn>
            {!isLocked && (
              <ModalPrimaryBtn
                onClick={() => (isHrApprovalFlow ? onConfirmHrApprove(false, '', defaultChargeTo) : onStatusUpdate(request, localStatus))}
                disabled={!statusChanged || statusUpdating || confirmBlocked || (isHrApprovalFlow && (hrApproveModal.loadingContext || hrApproveModal.loading || String(request.status) === '0'))}
                icon={
                  statusUpdating || (isHrApprovalFlow && hrApproveModal.loading)
                    ? <CircularProgress size={14} sx={{ color: 'inherit' }} />
                    : isHrApprovalFlow ? <CheckCircle sx={{ fontSize: 15 }} /> : <SaveIcon sx={{ fontSize: 15 }} />
                }
              >
                {statusUpdating || (isHrApprovalFlow && hrApproveModal.loading)
                  ? 'Saving…'
                  : isHrApprovalFlow ? 'Submit HR credit review' : 'Save Status'}
              </ModalPrimaryBtn>
            )}
          </ModalFooter>
        </Box>
      </Fade>
    </Modal>
  );
};

// ─── Transaction Logs Surface ──────────────────────────────────────────────────
const TransactionLogsSurface = ({
  variant, logs, totalCount, filteredTotal, loading, error,
  employeeNames, leaveTypes, auditPage, setAuditPage,
  searchTerm, setSearchTerm, actionFilter, setActionFilter,
  leaveFilter, setLeaveFilter, kindMap, getTxKind, renderTxSentence,
  onClose, onOpenModal, onExpandPanel,
  // 'tab' variant: sits inside the page's tab strip, so no header buttons;
  // headerSlot is the person picker, emptyTitle/emptyText replace the default empty state
  headerSlot, emptyTitle, emptyText,
}) => {
  const isPanel    = variant === 'panel';
  const isTab      = variant === 'tab';
  const showFilters = isPanel || isTab;
  const totalPages = Math.max(1, Math.ceil(Math.max(filteredTotal, 0) / TX_LOGS_PER_PAGE));
  const paginated  = logs.slice((auditPage - 1) * TX_LOGS_PER_PAGE, auditPage * TX_LOGS_PER_PAGE);
  const leaveFilterOptions = ['all', ...new Map(leaveTypes.map((lt) => [normalizeLeaveCategory(lt), normalizeLeaveCategory(lt)])).keys()];

  return (
    <SectionCard sx={isPanel ? { height: 'calc(100vh - 280px)', display: 'flex', flexDirection: 'column' } : isTab ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } : { width: '100%', maxWidth: 620, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
      {!isTab && (
      <Box sx={{ px: 3.5, py: 2.5, background: T.headerGrad, display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative', overflow: 'hidden', flexShrink: 0, gap: 2 }}>
        <Box sx={{ position: 'absolute', top: -50, right: -30, width: 180, height: 180, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.04)' }} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, position: 'relative', zIndex: 1, minWidth: 0 }}>
          <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <HistoryToggleOff sx={{ fontSize: 18, color: '#fff' }} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontWeight: 700, color: '#fff', fontSize: '0.95rem', lineHeight: 1.2, mb: 0.3 }} noWrap>Transaction Logs</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.68)' }}>
              {filteredTotal > 0 ? `${filteredTotal} of ${totalCount} recorded action(s)` : 'All activity on leave requests'}
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', position: 'relative', zIndex: 1, justifyContent: 'flex-end' }}>
          {isPanel ? (
            <AccentButton onClick={onOpenModal} variant="outlined" startIcon={<OpenInFullIcon sx={{ fontSize: '14px !important' }} />}
              sx={{ fontSize: '0.76rem', color: '#fff', borderColor: 'rgba(255,255,255,0.24)', bgcolor: 'rgba(255,255,255,0.08)', '&:hover': { bgcolor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.35)', transform: 'none' } }}>
              Compact modal
            </AccentButton>
          ) : (
            <AccentButton onClick={onExpandPanel} variant="outlined" startIcon={<OpenInFullIcon sx={{ fontSize: '14px !important' }} />}
              sx={{ fontSize: '0.76rem', color: '#fff', borderColor: 'rgba(255,255,255,0.24)', bgcolor: 'rgba(255,255,255,0.08)', '&:hover': { bgcolor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.35)', transform: 'none' } }}>
              Full panel
            </AccentButton>
          )}
          <IconButton onClick={onClose} size="small" sx={{ color: 'rgba(255,255,255,0.75)', position: 'relative', zIndex: 1, '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' } }}>
            {isPanel ? <FullscreenExitIcon sx={{ fontSize: 17 }} /> : <Close sx={{ fontSize: 17 }} />}
          </IconButton>
        </Box>
      </Box>
      )}

      {headerSlot}

      {showFilters && (
        <Box sx={{ px: 3, py: 2, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.divider}`, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Box sx={{ position: 'relative', flex: 1, minWidth: 220 }}>
              <ManageSearchIcon sx={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 16, color: T.faint, pointerEvents: 'none' }} />
              <FieldInput value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Search employee, action, or leave type…" size="small" fullWidth sx={{ '& .MuiOutlinedInput-root': { pl: 1.5 } }} />
            </Box>
            <AccentButton onClick={() => setSearchTerm('')} variant="outlined" startIcon={<FilterAltIcon sx={{ fontSize: '14px !important' }} />}
              sx={{ fontSize: '0.74rem', color: T.accent, borderColor: T.accentBorder, bgcolor: '#fff', '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, transform: 'none' } }}>
              Clear
            </AccentButton>
          </Box>
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
            {[{ label: 'All actions', value: 'all' }, { label: 'Submitted', value: 'submitted' }, { label: 'Supervisor', value: 'supervisor_approved' }, { label: 'HR approved', value: 'hr_approved' }, { label: 'Denied', value: 'denied' }, { label: 'Cancelled', value: 'cancelled' }, { label: 'Deleted', value: 'deleted' }, { label: 'Voided', value: 'voided' }, { label: 'Updated', value: 'updated' }, { label: 'Created / Assigned', value: 'created' }].map((opt) => (
              <Box key={opt.value} onClick={() => setActionFilter(opt.value)}
                sx={{ px: 1.35, py: 0.45, borderRadius: 999, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, border: `1px solid ${actionFilter === opt.value ? T.accent : T.accentBorder}`, color: actionFilter === opt.value ? '#fff' : T.accent, bgcolor: actionFilter === opt.value ? T.accent : '#fff', transition: 'all 0.15s ease', '&:hover': { bgcolor: actionFilter === opt.value ? T.accentDark : T.accentFaint } }}>
                {opt.label}
              </Box>
            ))}
          </Box>
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
            {leaveFilterOptions.map((category, index) => (
              <Box key={`${category}-${index}`} onClick={() => setLeaveFilter(category)}
                sx={{ px: 1.35, py: 0.45, borderRadius: 999, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, border: `1px solid ${leaveFilter === category ? T.accent : T.accentBorder}`, color: leaveFilter === category ? '#fff' : T.accent, bgcolor: leaveFilter === category ? T.accent : '#fff', transition: 'all 0.15s ease', '&:hover': { bgcolor: leaveFilter === category ? T.accentDark : T.accentFaint } }}>
                {category === 'all' ? 'All leave types' : category}
              </Box>
            ))}
          </Box>
        </Box>
      )}

      <Box sx={{ px: 3, py: 2.5, overflowY: 'auto', flexGrow: 1, bgcolor: T.accentFaint, '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: T.accentBorder, borderRadius: 2 } }}>
        {loading ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {[...Array(TX_LOGS_PER_PAGE)].map((_, i) => (
              <Box key={i} sx={{ p: 2.5, borderRadius: 2, bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, animation: 'blink 1.6s ease-in-out infinite', animationDelay: `${i * 0.1}s` }}>
                <Bone w={90} h={16} sx={{ mb: 1 }} /><Bone w="80%" h={12} sx={{ mb: 0.75 }} /><Bone w="55%" h={12} />
              </Box>
            ))}
          </Box>
        ) : error ? (
          <Alert severity="error" sx={{ borderRadius: 2 }}>{error}</Alert>
        ) : filteredTotal === 0 ? (
          <Box sx={{ py: 10, textAlign: 'center' }}>
            <Box sx={{ width: 72, height: 72, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2 }}>
              <HistoryToggleOff sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
            </Box>
            <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.muted }}>{totalCount === 0 ? (emptyTitle || 'No activity yet.') : 'No logs match your filters.'}</Typography>
            <Typography sx={{ fontSize: '0.78rem', color: T.faint }}>{totalCount === 0 ? (emptyText || 'Actions on leave requests will appear here.') : 'Try a different search or leave-type filter.'}</Typography>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {paginated.map((log) => {
              const kind = getTxKind(log);
              const { label, color, bg, Icon } = kindMap[kind] || kindMap.activity;
              const timeLabel   = getLogTimeLabel(log);
              const leaveType   = getLogLeaveType(log, leaveTypes);
              const leaveCategory = getLogLeaveCategory(log, leaveTypes);
              const logEmpNum   = log.employee_id || log.employeeNumber;
              const logEmpName  = logEmpNum ? employeeNames[logEmpNum] : null;
              return (
                <Box key={`log-${log.id}`}
                  sx={{ bgcolor: '#fff', borderRadius: 2, p: 2.5, border: `1px solid ${T.accentBorder}`, borderLeft: `4px solid ${color}`, boxShadow: '0 1px 4px rgba(0,0,0,0.04)', '&:hover': { boxShadow: `0 4px 12px ${alpha(color, 0.12)}` } }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.25, flexWrap: 'wrap', gap: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 1.25, py: 0.35, borderRadius: '6px', bgcolor: bg, border: `1px solid ${alpha(color, 0.2)}` }}>
                        <Icon sx={{ fontSize: 12, color }} /><Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color, lineHeight: 1 }}>{label}</Typography>
                      </Box>
                    </Box>
                    {timeLabel && (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <ScheduleIcon sx={{ fontSize: 11, color: T.faint }} /><Typography sx={{ fontSize: '0.7rem', color: T.faint }}>{timeLabel}</Typography>
                      </Box>
                    )}
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1, gap: 1, flexWrap: 'wrap' }}>
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 1.1, py: 0.32, borderRadius: '6px', bgcolor: alpha(T.accent, 0.05), border: `1px solid ${T.accentBorder}` }}>
                      <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: T.accent, lineHeight: 1 }}>{leaveType?.leave_description || leaveCategory}</Typography>
                    </Box>
                    {logEmpNum && (
                      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 1.5, py: 0.5, bgcolor: alpha('#1565C0', 0.05), borderRadius: 1.5, border: '1px solid rgba(21,101,192,0.15)' }}>
                        <PersonIcon sx={{ fontSize: 14, color: '#1565C0', flexShrink: 0 }} />
                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: '#1565C0', lineHeight: 1 }}>
                          {logEmpNum} {logEmpName && logEmpName !== 'Unknown' && '| '}{logEmpName && logEmpName !== 'Unknown' && logEmpName.toUpperCase()}
                        </Typography>
                      </Box>
                    )}
                  </Box>
                  {renderTxSentence(log)}
                </Box>
              );
            })}
            {totalPages > 1 && (
              <Box sx={{ mt: 1, pt: 2, borderTop: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, flexWrap: 'wrap' }}>
                <IconButton size="small" disabled={auditPage === 1} onClick={() => setAuditPage((p) => p - 1)}
                  sx={{ width: 32, height: 32, borderRadius: 1.5, border: `1px solid ${auditPage === 1 ? T.divider : T.accentBorder}`, color: auditPage === 1 ? T.faint : T.accent }}>
                  <NavigateBefore sx={{ fontSize: 16 }} />
                </IconButton>
                <Box sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.accent, px: 1.25, py: 0.45, borderRadius: 1.5, bgcolor: '#fff', border: `1px solid ${T.accentBorder}` }}>
                  Page {auditPage} of {totalPages}
                </Box>
                <IconButton size="small" disabled={auditPage === totalPages} onClick={() => setAuditPage((p) => p + 1)}
                  sx={{ width: 32, height: 32, borderRadius: 1.5, border: `1px solid ${auditPage === totalPages ? T.divider : T.accentBorder}`, color: auditPage === totalPages ? T.faint : T.accent }}>
                  <NavigateNext sx={{ fontSize: 16 }} />
                </IconButton>
              </Box>
            )}
          </Box>
        )}
      </Box>
    </SectionCard>
  );
};

// ─── Shared list chrome: pager + filter pills ──────────────────────────────────
const PageButtons = ({ page, totalPages, onChange }) => {
  const win = 5;
  const end = Math.min(totalPages, Math.max(1, page - Math.floor(win / 2)) + win - 1);
  const start = Math.max(1, end - win + 1);
  const nums = [];
  for (let n = start; n <= end; n += 1) nums.push(n);
  const navSx = { width: 28, height: 28, borderRadius: '8px', color: T.muted, '&:hover': { bgcolor: T.accentFaint }, '&.Mui-disabled': { color: '#c9c9c9' } };
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <IconButton size="small" disabled={page <= 1} onClick={() => onChange(page - 1)} sx={navSx}><NavigateBefore sx={{ fontSize: 18 }} /></IconButton>
      {nums.map((n) => (
        <Box key={n} component="button" type="button" onClick={() => onChange(n)}
          sx={{ minWidth: 28, height: 28, px: 0.5, borderRadius: '8px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700,
            border: `1px solid ${n === page ? T.accent : 'transparent'}`, bgcolor: n === page ? T.accent : 'transparent', color: n === page ? '#fff' : T.text,
            '&:hover': { bgcolor: n === page ? T.accentDark : T.accentFaint } }}>
          {n}
        </Box>
      ))}
      <IconButton size="small" disabled={page >= totalPages} onClick={() => onChange(page + 1)} sx={navSx}><NavigateNext sx={{ fontSize: 18 }} /></IconButton>
    </Box>
  );
};

const PagerFooter = ({ from, to, total, noun, rowsPerPage, rowOptions, onRowsPerPage, page, totalPages, onPage, note = '' }) => (
  <Box sx={{ px: 2.5, py: 1.25, borderTop: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap', flexShrink: 0 }}>
    <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>
      Showing <Box component="span" sx={{ fontWeight: 700, color: T.accentMid }}>{from}–{to}</Box> of <Box component="span" sx={{ fontWeight: 700, color: T.accentMid }}>{total}</Box> {noun}{note}
    </Typography>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>Rows per page</Typography>
        <Box component="select" value={rowsPerPage} onChange={(e) => onRowsPerPage(Number(e.target.value))}
          sx={{ height: 28, px: 0.75, borderRadius: '8px', border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', fontSize: '0.78rem', fontWeight: 700, fontFamily: 'inherit', color: T.text, cursor: 'pointer', outline: 'none' }}>
          {rowOptions.map((o) => <option key={o} value={o}>{o}</option>)}
        </Box>
      </Box>
      <PageButtons page={page} totalPages={totalPages} onChange={onPage} />
    </Box>
  </Box>
);

const FilterPill = ({ active, onClick, children, count = null }) => (
  <Box component="button" type="button" onClick={onClick}
    sx={{ height: 32, px: 1.75, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap',
      bgcolor: active ? T.accent : '#fbf3f3', color: active ? '#fff' : T.text, border: `1px solid ${active ? T.accent : T.accentBorder}`, transition: 'all 0.15s',
      '&:hover': { bgcolor: active ? T.accentDark : T.accentHover } }}>
    {children}
    {count !== null && <Box component="span" sx={{ fontSize: '0.7rem', fontWeight: 600, color: active ? 'rgba(255,255,255,0.8)' : T.faint }}>{count}</Box>}
  </Box>
);

const FieldLabel = ({ children }) => (
  <Typography sx={{ fontSize: '0.64rem', color: T.muted, mb: 0.25, ml: 0.25, lineHeight: 1.2 }}>{children}</Typography>
);

// ─── Transaction History tab (timeline) ────────────────────────────────────────
const TransactionHistoryTab = ({
  logs, totalCount, counts, loading, error,
  employeeNames, leaveTypes,
  page, setPage, perPage, setPerPage,
  searchTerm, setSearchTerm, actionFilter, setActionFilter,
  leaveFilter, setLeaveFilter, dateFilter, setDateFilter,
  kindMap, getTxKind, renderTxSentence,
  headerSlot, emptyTitle, emptyText,
}) => {
  const total = logs.length;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const paginated = logs.slice((page - 1) * perPage, page * perPage);
  const leaveOptions = ['all', ...new Set(leaveTypes.map((lt) => normalizeLeaveCategory(lt)))];

  // Group the visible page by calendar day (newest first, as the log arrives)
  const groups = [];
  paginated.forEach((log) => {
    const d = txLogDate(log);
    const key = d ? toYmd(d) : 'unknown';
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, date: d, items: [] }; groups.push(g); }
    g.items.push(log);
  });
  const dayHeading = (d) => {
    if (!d) return { lead: 'UNDATED', rest: '' };
    const now = new Date();
    const diff = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    const lead = diff === 0 ? 'TODAY' : diff === 1 ? 'YESTERDAY' : d.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();
    return { lead, rest: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) };
  };
  const clearAll = () => { setSearchTerm(''); setActionFilter('all'); setLeaveFilter('all'); setDateFilter(''); };

  return (
    <SectionCard sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ px: 2.5, py: 2, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.divider}`, display: 'flex', flexDirection: 'column', gap: 1.5, flexShrink: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Box sx={{ width: 30, height: 30, borderRadius: '8px', bgcolor: LR.tile, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <FormatListBulletedIcon sx={{ fontSize: 16, color: T.accent }} />
          </Box>
          <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: LR.title }}>Transaction history</Typography>
        </Box>
        <Typography sx={{ fontSize: '0.74rem', color: T.muted, mt: -0.5 }}>
          Every change to a leave request, newest first. Approved and denied requests are locked after the last step.
        </Typography>

        {headerSlot}

        <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
          {TX_GROUPS.filter((g) => g.value === 'all' || g.value !== 'other' || counts[g.value] > 0).map((g) => (
            <FilterPill key={g.value} active={actionFilter === g.value} onClick={() => setActionFilter(g.value)} count={counts[g.value] ?? 0}>{g.label}</FilterPill>
          ))}
          <Box sx={{ flex: 1 }} />
          <FormControl size="small" sx={{ minWidth: 130 }}>
            <Select value={leaveFilter} onChange={(e) => setLeaveFilter(e.target.value)} displayEmpty sx={{ ...selectSx, fontSize: '0.78rem', fontWeight: 600 }}>
              {leaveOptions.map((c) => <MenuItem key={c} value={c}>{c === 'all' ? 'All types' : c}</MenuItem>)}
            </Select>
          </FormControl>
          <Box>
            <FieldLabel>Transaction date</FieldLabel>
            <FieldInput type="date" size="small" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} sx={{ minWidth: 150, '& input': { fontSize: '0.78rem' } }} />
          </Box>
        </Box>

        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <FieldInput size="small" fullWidth placeholder="Search by name, employee ID or reference no.…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 15, color: T.muted }} /></InputAdornment> }} />
          <Button onClick={clearAll} startIcon={<FilterAltIcon sx={{ fontSize: '14px !important' }} />}
            sx={{ height: 40, px: 2, borderRadius: '10px', textTransform: 'none', fontSize: '0.78rem', fontWeight: 700, color: T.text, bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, flexShrink: 0, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent } }}>
            Clear
          </Button>
        </Box>
      </Box>

      <Box sx={{ px: 2.5, py: 2, overflowY: 'auto', flexGrow: 1, minHeight: 0, '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: T.accentBorder, borderRadius: 2 } }}>
        {loading ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {[...Array(4)].map((_, i) => (
              <Box key={i} sx={{ p: 2, borderRadius: '12px', border: `1px solid ${T.accentBorder}`, animation: 'blink 1.6s ease-in-out infinite', animationDelay: `${i * 0.1}s` }}>
                <Bone w={140} h={14} sx={{ mb: 1 }} /><Bone w="70%" h={11} />
              </Box>
            ))}
          </Box>
        ) : error ? (
          <Alert severity="error" sx={{ borderRadius: 2 }}>{error}</Alert>
        ) : total === 0 ? (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <Box sx={{ width: 56, height: 56, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2 }}>
              <HistoryToggleOff sx={{ fontSize: 26, color: alpha(T.accent, 0.35) }} />
            </Box>
            <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.text, mb: 0.5 }}>{totalCount === 0 ? (emptyTitle || 'No activity yet.') : 'No transactions match your filters'}</Typography>
            <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>{totalCount === 0 ? (emptyText || 'Actions on leave requests will appear here.') : 'Try a different filter or search term.'}</Typography>
          </Box>
        ) : (
          groups.map((g) => {
            const { lead, rest } = dayHeading(g.date);
            return (
              <Box key={g.key} sx={{ mb: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 1.5 }}>
                  <Typography sx={{ fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.08em', color: T.accentMid }}>{lead}</Typography>
                  {rest && <Typography sx={{ fontSize: '0.7rem', color: T.muted }}>{rest} · {g.items.length} {g.items.length === 1 ? 'entry' : 'entries'}</Typography>}
                  <Box sx={{ flex: 1, height: '1px', bgcolor: T.divider }} />
                </Box>
                {g.items.map((log, idx) => {
                  const kind = getTxKind(log);
                  const { label, color, Icon } = kindMap[kind] || kindMap.activity;
                  const d = txLogDate(log);
                  const timeLabel = d ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : null;
                  const leaveType = getLogLeaveType(log, leaveTypes);
                  const empNum = log.employee_id || log.employeeNumber;
                  const empName = empNum ? employeeNames[empNum] : null;
                  const actor = String(log.message || '').match(/^(.+?)\s+\([^)]+\)\s/)?.[1] || null;
                  const actorInitials = actor ? actor.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() : '';
                  const isLast = idx === g.items.length - 1;
                  return (
                    <Box key={`log-${log.id}`} sx={{ display: 'flex', gap: 1.5 }}>
                      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 30, flexShrink: 0 }}>
                        <Box sx={{ width: 30, height: 30, borderRadius: '50%', border: `1px solid ${alpha(color, 0.35)}`, bgcolor: alpha(color, 0.06), color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <Icon sx={{ fontSize: 15 }} />
                        </Box>
                        {!isLast && <Box sx={{ flex: 1, width: '1px', bgcolor: T.accentBorder, my: 0.5 }} />}
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0, mb: isLast ? 0 : 1.5, px: 2, py: 1.5, bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, borderRadius: '12px' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                          <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: T.text }}>{label}</Typography>
                          {timeLabel && <Typography sx={{ fontSize: '0.7rem', color: T.muted, flexShrink: 0 }}>{timeLabel}</Typography>}
                        </Box>
                        {(empNum || leaveType) && (
                          <Typography sx={{ fontSize: '0.74rem', color: T.muted, mt: 0.25, mb: 0.75 }}>
                            {empName && empName !== 'Unknown' && <Box component="span" sx={{ fontWeight: 700, color: T.text }}>{empName}</Box>}
                            {empNum && <> · {empNum}</>}
                            {leaveType && <> · {leaveType.leave_description || leaveType.leave_code}</>}
                          </Typography>
                        )}
                        {renderTxSentence(log)}
                        <Box sx={{ mt: 1, pt: 0.9, borderTop: `1px dashed ${T.divider}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                          {actor ? (
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                              <Avatar sx={{ width: 18, height: 18, fontSize: '0.5rem', fontWeight: 800, bgcolor: T.accentFaint, color: T.accent }}>{actorInitials}</Avatar>
                              <Typography noWrap sx={{ fontSize: '0.68rem', color: T.muted }}>by {actor}</Typography>
                            </Box>
                          ) : <Box />}
                          <Typography sx={{ fontSize: '0.62rem', fontFamily: 'monospace', color: T.muted, bgcolor: 'rgba(0,0,0,0.05)', px: 0.75, py: 0.15, borderRadius: '4px', flexShrink: 0 }}>#{log.id}</Typography>
                        </Box>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            );
          })
        )}
      </Box>

      {total > 0 && !loading && !error && (
        <PagerFooter from={(page - 1) * perPage + 1} to={Math.min(page * perPage, total)} total={total} noun="transactions"
          rowsPerPage={perPage} rowOptions={[5, 8, 16, 32]} onRowsPerPage={(n) => { setPerPage(n); setPage(1); }}
          page={page} totalPages={totalPages} onPage={setPage} />
      )}
    </SectionCard>
  );
};

const buildDisplayName = (e) => {
  const last = (e?.lastName || '').trim();
  const first = (e?.firstName || '').trim();
  const mid = (e?.middleName || '').trim();
  if (!last && !first) {
    const raw = String(e?.fullName || e?._displayName || '').trim();
    if (!raw) return e?.employeeNumber ? `#${e.employeeNumber}` : '';
    if (raw.includes(',')) return raw;
    return raw;
  }
  return last
    ? `${last.toUpperCase()}, ${[first, mid].filter(Boolean).join(' ')}`
    : [first, mid].filter(Boolean).join(' ');
};

const getEmployeeInitials = (e) =>
  `${e?.lastName?.[0] || ''}${e?.firstName?.[0] || ''}`.toUpperCase() ||
  (e?.fullName?.[0] || '?').toUpperCase();

const GenderBadge = ({ gender }) => {
  if (!gender) return null;
  const isMale = String(gender).trim().toLowerCase() === 'male';
  return (
    <Chip
      size="small"
      icon={
        isMale ? (
          <MaleIcon style={{ fontSize: 11, color: '#1565C0' }} />
        ) : (
          <FemaleIcon style={{ fontSize: 11, color: '#c2185b' }} />
        )
      }
      label={gender}
      sx={{
        height: 18,
        fontSize: '0.6rem',
        fontWeight: 800,
        letterSpacing: 0.3,
        bgcolor: isMale ? 'rgba(21,101,192,0.08)' : 'rgba(194,24,91,0.08)',
        color: isMale ? '#1565C0' : '#c2185b',
        border: `1px solid ${isMale ? 'rgba(21,101,192,0.25)' : 'rgba(194,24,91,0.25)'}`,
        borderRadius: '4px',
      }}
    />
  );
};

const EmployeeProfileRow = ({
  employee,
  deptMap = {},
  empCatMap = {},
  sexMap = {},
  avatarSize = 24,
}) => {
  if (!employee) return null;
  const num = String(employee.employeeNumber ?? '').trim();
  const initials = getEmployeeInitials(employee);
  const name = employee._displayName || buildDisplayName(employee);
  const dc = deptMap[num];
  const ec = empCatMap[num];
  const gender = sexMap[num] || employee.sex || employee.gender;

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
      <Avatar
        sx={{
          width: avatarSize,
          height: avatarSize,
          bgcolor: T.accent,
          fontSize: avatarSize <= 24 ? '0.6rem' : '0.8rem',
          fontWeight: 800,
          borderRadius: avatarSize <= 24 ? '4px' : '8px',
          flexShrink: 0,
        }}
      >
        {initials}
      </Avatar>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          variant="body2"
          sx={{
            fontWeight: 700,
            fontSize: avatarSize <= 24 ? '0.8rem' : '0.84rem',
            color: T.text,
            lineHeight: 1.2,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {name}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4, flexWrap: 'wrap', mt: 0.2 }}>
          <Typography variant="caption" sx={{ color: T.faint, fontSize: '0.62rem' }}>
            #{num}
          </Typography>
          {gender && <GenderBadge gender={gender} />}
          {dc && <DeptBadge code={dc} />}
          {ec && <EmpCatBadge label={ec.label} colorHex={ec.colorHex} />}
        </Box>
      </Box>
    </Box>
  );
};

const EmployeeProfileCard = ({ employee, deptMap = {}, empCatMap = {}, sexMap = {} }) => {
  if (!employee) return null;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        px: 1.25,
        py: 1,
        borderRadius: 2,
        border: `1px solid ${T.accentBorder}`,
        bgcolor: '#fafafa',
      }}
    >
      <EmployeeProfileRow
        employee={employee}
        deptMap={deptMap}
        empCatMap={empCatMap}
        sexMap={sexMap}
        avatarSize={44}
      />
    </Box>
  );
};

// ─── Main component ────────────────────────────────────────────────────────────
/** Add-request form: the left column on the page, a centred modal inside the DTR panel. */
const AddFormShell = ({ embedded, open, onClose, children }) => (embedded ? (
  <Modal open={open} onClose={onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
    <Box sx={{ width: '100%', maxWidth: 560, outline: 'none' }}>{children}</Box>
  </Modal>
) : (
  <Grid item xs={12} lg={4}>{children}</Grid>
));

/**
 * @param {{ embedded?: boolean, auditSource?: string|null, initialContext?: object|null,
 *   onClose?: () => void, onChanged?: () => void }} props
 * embedded: rendered inside the DTR hub drawer (records list + approval only, no page chrome).
 * auditSource: the page approvals were made from; stored on the transaction log and audit trail.
 * onChanged: called after a status change / deduction so the host can refresh.
 */
const LeaveRequest = ({ embedded = false, auditSource = null, initialContext = null, onClose, onChanged } = {}) => {
  const { hasAccess, loading: accessLoading } = usePageAccess('leave-request');
  const { socket, connected } = useSocket();
  const refreshRef = useRef(null);

  const [leaveRequests,       setLeaveRequests]       = useState([]);
  const [leaveTypes,          setLeaveTypes]          = useState([]);
  const [employeeNames,       setEmployeeNames]       = useState({});
  const [remainingByEmpCode,  setRemainingByEmpCode]  = useState({});
  const [employeeOptions,  setEmployeeOptions]  = useState([]);
  const [deptMap,          setDeptMap]          = useState({});
  const [empCatMap,        setEmpCatMap]        = useState({});
  const [sexMap,           setSexMap]           = useState({});
  const [newRequest,       setNewRequest]       = useState({ employeeNumber: String(initialContext?.employeeNumber || ''), leave_code: '', leave_date: '', status: '0' });
  const [viewRequest,      setViewRequest]      = useState(null);
  const [statusUpdating,   setStatusUpdating]   = useState(false);
  const [searchTerm,       setSearchTerm]       = useState('');
  // Embedded in the DTR: records are scoped to that employee and DTR period; HR can widen either.
  const ctxEmployee   = String(initialContext?.employeeNumber || '').trim();
  const ctxStart      = String(initialContext?.startDate || '').slice(0, 10);
  const ctxEnd        = String(initialContext?.endDate || '').slice(0, 10);
  const [periodOnly,   setPeriodOnly]   = useState(true);
  const [employeeOnly, setEmployeeOnly] = useState(true);
  const [addOpen,      setAddOpen]      = useState(false);
  const periodScoped   = embedded && Boolean(ctxStart && ctxEnd) && periodOnly;
  const employeeScoped = embedded && Boolean(ctxEmployee) && employeeOnly;
  const periodLabel = useMemo(() => {
    if (!ctxStart) return '';
    const d = new Date(`${ctxStart}T00:00:00`);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [ctxStart]);
  const deferredSearch                          = useDeferredValue(searchTerm);
  const [loading,          setLoading]          = useState(false);
  const [pageLoading,      setPageLoading]      = useState(true);
  const [successOpen,      setSuccessOpen]      = useState(false);
  const [successAction,    setSuccessAction]    = useState('');
  const [dateModalOpen,    setDateModalOpen]    = useState(false);
  const [selectedDates,    setSelectedDates]    = useState([]);
  const [leaveBalance,     setLeaveBalance]     = useState({ loading: false, availableHours: null, error: '' });
  const [page,             setPage]             = useState(0);
  const [rowsPerPage,      setRowsPerPage]      = useState(12);
  const [statusFilter,     setStatusFilter]     = useState('all');
  const [leaveTypeFilter,  setLeaveTypeFilter]  = useState('all');
  const [dateRangeFilter,  setDateRangeFilter]  = useState('all');
  const [dateFiledFilter,  setDateFiledFilter]  = useState('');
  const [viewMode,         setViewMode]         = useState('grid');
  const [selectMode,       setSelectMode]       = useState(false);
  const [selectedRequests, setSelectedRequests] = useState([]);
  const [bulkLoading,      setBulkLoading]      = useState(false);
  const [txModalOpen,      setTxModalOpen]      = useState(false);
  const [txPanelOpen,      setTxPanelOpen]      = useState(false);
  const [txLogs,           setTxLogs]           = useState([]);
  const [txLoading,        setTxLoading]        = useState(false);
  const [txError,          setTxError]          = useState('');
  const [auditPage,        setAuditPage]        = useState(1);
  const [txSearchTerm,     setTxSearchTerm]     = useState('');
  const [txActionFilter,   setTxActionFilter]   = useState('all');
  const [txLeaveFilter,    setTxLeaveFilter]    = useState('all');
  const AUDIT_PER_PAGE = TX_LOGS_PER_PAGE;

  // "Transaction History" tab: every logged change for ONE employee (including deletions)
  const [rightTab,    setRightTab]    = useState('records'); // 'records' | 'history' | 'employee'
  const [ehEmp,     setEhEmp]     = useState('');
  const [ehLogs,    setEhLogs]    = useState([]);
  const [ehLoading, setEhLoading] = useState(false);
  const [ehError,   setEhError]   = useState('');
  const [ehPage,    setEhPage]    = useState(1);
  const [ehSearch,  setEhSearch]  = useState('');
  const [ehAction,  setEhAction]  = useState('all');
  const [ehLeave,   setEhLeave]   = useState('all');
  const [histPage,    setHistPage]    = useState(1);
  const [histSearch,  setHistSearch]  = useState('');
  const [histAction,  setHistAction]  = useState('all');
  const [histLeave,   setHistLeave]   = useState('all');
  const [histDate,    setHistDate]    = useState('');
  const [histPerPage, setHistPerPage] = useState(8);

  const [errorModal,   setErrorModal]   = useState({ open: false, title: '', message: '', iconColor: '#C62828', iconBg: '#FFEBEE', icon: ErrorOutlineIcon });
  const [confirmModal, setConfirmModal] = useState({ open: false, title: '', message: '', confirmLabel: 'Confirm', confirmColor: T.accent, confirmHoverColor: T.accentDark, icon: HelpOutlineIcon, iconColor: T.accent, iconBg: T.accentFaint, loading: false, onConfirm: () => {} });
  const [hrApproveModal, setHrApproveModal] = useState({
    open: false, mode: 'single', loading: false, loadingContext: false,
    whDayType: '8hr', hours8: [], hours6: [], minutes: [], hoursPerDay: 8,
    employmentTypeName: '', rateSource: '', rateDecimal: '1', hoursInput: '8',
    chargeTo: '', suggestion: null, overrideReason: '', pendingRequest: null, pendingBulkIds: [],
  });

  const [hrFallback, setHrFallback] = useState({ open: false, reason: '' });
  // Ids still waiting for their HR credit review when several requests were selected (reviewed one at a time).
  const [hrReviewQueue, setHrReviewQueue] = useState([]);
  const showError    = (title, message, opts = {}) => setErrorModal({ open: true, title, message, iconColor: '#C62828', iconBg: '#FFEBEE', icon: ErrorOutlineIcon, ...opts });
  const closeError   = () => setErrorModal((p) => ({ ...p, open: false }));
  const showConfirm  = (opts) => setConfirmModal({ open: true, title: '', message: '', confirmLabel: 'Confirm', confirmColor: T.accent, confirmHoverColor: T.accentDark, icon: HelpOutlineIcon, iconColor: T.accent, iconBg: T.accentFaint, loading: false, onConfirm: () => {}, ...opts });
  const closeConfirm = () => setConfirmModal((p) => ({ ...p, open: false, loading: false }));

  const closeHrApproveModal = () => {
    setHrApproveModal((p) => ({ ...p, open: false, loading: false, loadingContext: false, whDayType: '8hr', hours8: [], hours6: [], minutes: [], suggestion: null, overrideReason: '', chargeTo: '', chargeSwitchOpen: false, pendingRequest: null, pendingBulkIds: [] }));
  };

  const hrViewLoadSeq = useRef(0);

  const loadHrApproveModalData = useCallback(async (employeeNumber, leave_code, leave_date = null) => {
    const [ratesRes, ctxRes, suggestionRes] = await Promise.all([
      axios.get(`${API_BASE_URL}/api/working-hours/rates`, getAuthHeaders()),
      axios.post(`${API_BASE_URL}/leaveRoute/leave_request/hr-deduction-context`, { employeeNumber, leave_code }, getAuthHeaders()),
      axios.post(`${API_BASE_URL}/leaveRoute/leave_request/deduction-suggestion`, { employeeNumber, leave_code, leave_date, has_leave_form: true, is_half_day_absence: false }, getAuthHeaders()),
    ]);
    const d = ratesRes.data || {};
    const hours8   = Array.isArray(d.hours8)   ? d.hours8   : [];
    const hours6   = Array.isArray(d.hours6)   ? d.hours6   : [];
    const minutes  = Array.isArray(d.minutes)  ? d.minutes  : [];
    const whDayType = '8hr';
    const active    = hours8;
    const suggestedRate  = parseFloat(suggestionRes.data?.recommended_rate_decimal);
    const startDec       = Number.isFinite(suggestedRate) && suggestedRate > 0 ? suggestedRate : 1;
    const suggestedHours = parseFloat(suggestionRes.data?.recommended_hours);
    const hrs = Number.isFinite(suggestedHours) && suggestedHours > 0
      ? suggestedHours
      : decimalToLeaveDeductionHours(startDec, active, whDayType);
    const chargeTo = suggestionRes.data?.recommended_charge_to || leave_code || '';
    return {
      loadingContext: false, hours8, hours6, minutes, whDayType,
      hoursPerDay: Number(ctxRes.data?.hoursPerDay) || 8,
      employmentTypeName: ctxRes.data?.employmentTypeName || '—',
      rateSource: ctxRes.data?.rateSource || 'default',
      rateDecimal: String(startDec), hoursInput: String(hrs),
      chargeTo, suggestion: suggestionRes.data || null, overrideReason: '',
      allowedChargeCodes: Array.isArray(ctxRes.data?.allowed_charge_codes) ? ctxRes.data.allowed_charge_codes : null,
    };
  }, []);

  const resetViewEmbeddedHrForm = useCallback(() => {
    setHrApproveModal((p) => {
      if (p.open && p.mode === 'bulk') return p;
      hrViewLoadSeq.current += 1;
      return { ...p, loadingContext: false, pendingRequest: null, suggestion: null, overrideReason: '', rateDecimal: '1', hoursInput: '8', chargeTo: '', chargeSwitchOpen: false };
    });
  }, []);

  const loadHrDeductionForViewModal = useCallback(async (req) => {
    const n = ++hrViewLoadSeq.current;
    setHrApproveModal((p) => ({ ...p, open: false, mode: 'single', loadingContext: true, chargeSwitchOpen: false, pendingRequest: { ...req }, pendingBulkIds: [] }));
    try {
      const patch = await loadHrApproveModalData(req.employeeNumber, req.leave_code, req.leave_date);
      if (hrViewLoadSeq.current !== n) return;
      setHrApproveModal((p) => ({ ...p, ...patch }));
    } catch (e) {
      if (hrViewLoadSeq.current === n) {
        showError('Context Failed', e.response?.data?.error || e.message);
        setHrApproveModal((p) => ({ ...p, loadingContext: false, pendingRequest: null }));
      }
      throw e;
    }
  }, [loadHrApproveModalData]); // eslint-disable-line

  const userRole = useMemo(() => {
    try {
      const token = localStorage.getItem('token');
      if (!token) return '';
      const payload = JSON.parse(atob(token.split('.')[1]));
      return (payload.role || payload.userRole || '').toLowerCase();
    } catch { return ''; }
  }, []);

  const isPrivilegedRole = ['admin', 'administrator', 'superadmin', 'technical'].includes(userRole);

  useEffect(() => { setPage(0); }, [deferredSearch, statusFilter, leaveTypeFilter, dateRangeFilter, dateFiledFilter]);
  useEffect(() => { const init = async () => { await fetchAll(); setPageLoading(false); }; init(); }, []); // eslint-disable-line
  useEffect(() => { refreshRef.current = fetchAll; });
  useEffect(() => {
    if (!socket || !connected) return;
    const handler = () => refreshRef.current?.();
    socket.on('leaveRequestChanged', handler);
    return () => socket.off('leaveRequestChanged', handler);
  }, [socket, connected]);

  // ── FIX: balance preview in the form now uses getLeaveTypeStatsActive which
  //         correctly returns remaining_hours (via computeEffectiveRemaining).
  //         Usage transactions are fetched for accuracy but fail silently. ────
  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (!newRequest.employeeNumber || !newRequest.leave_code) {
        setLeaveBalance({ loading: false, availableHours: null, error: '' });
        return;
      }
      setLeaveBalance((p) => ({ ...p, loading: true, error: '' }));
      try {
        const [creditsRes, usageRes] = await Promise.allSettled([
          axios.get(`${API_BASE_URL}/leaveRoute/leave_assignment`, getAuthHeaders()),
          axios.get(
            `${API_BASE_URL}/leaveRoute/leave_credit_usage?employee=${newRequest.employeeNumber}&leave_code=${newRequest.leave_code}`,
            getAuthHeaders(),
          ),
        ]);

        const assignment = creditsRes.status === 'fulfilled'
          ? (Array.isArray(creditsRes.value.data) ? creditsRes.value.data : (creditsRes.value.data?.assignments || []))
          : [];

        const usageRows = usageRes.status === 'fulfilled' && Array.isArray(usageRes.value?.data)
          ? usageRes.value.data
          : [];

        const matches = assignment.filter(
          (a) => a.employeeNumber?.toString() === newRequest.employeeNumber?.toString()
               && a.leave_code === newRequest.leave_code,
        );

        // getLeaveTypeStatsActive now correctly returns the effective remaining
        const available = getLeaveTypeStatsActive(matches, usageRows).remainingHours;
        if (!alive) return;
        setLeaveBalance({ loading: false, availableHours: available, error: '' });
      } catch (e) {
        if (!alive) return;
        setLeaveBalance({ loading: false, availableHours: null, error: 'Failed to load leave balance preview.' });
      }
    };
    run();
    return () => { alive = false; };
  }, [newRequest.employeeNumber, newRequest.leave_code]);

  const fetchAll = async () => {
    try {
      const [reqRes, typeRes, assignRes, usageRes] = await Promise.allSettled([
        axios.get(`${API_BASE_URL}/leaveRoute/leave_request`, getAuthHeaders()),
        axios.get(`${API_BASE_URL}/leaveRoute/leave_table`,   getAuthHeaders()),
        axios.get(`${API_BASE_URL}/leaveRoute/leave_assignment`, getAuthHeaders()),
        axios.get(`${API_BASE_URL}/leaveRoute/leave_credit_usage`, getAuthHeaders()),
      ]);
      if (reqRes.status !== 'fulfilled') throw reqRes.reason;
      const requests = Array.isArray(reqRes.value?.data) ? reqRes.value.data : [];
      setLeaveRequests(requests);
      setLeaveTypes(typeRes.status === 'fulfilled' ? typeRes.value.data : []);
      const assignments = assignRes.status === 'fulfilled' && Array.isArray(assignRes.value?.data) ? assignRes.value.data : [];
      const usageRows = usageRes.status === 'fulfilled' && Array.isArray(usageRes.value?.data) ? usageRes.value.data : [];
      setRemainingByEmpCode(buildRemainingByEmpCode(assignments, usageRows));
      const names   = {};
      const empNums = [...new Set(requests.map((r) => r.employeeNumber))];
      await Promise.all(empNums.map(async (emp) => {
        try {
          const res = await axios.get(`${API_BASE_URL}/personalinfo/person_table/${emp}`, getAuthHeaders());
          names[emp] = [res.data.firstName, res.data.lastName].filter(Boolean).join(' ') || 'Unknown';
        } catch { names[emp] = 'Unknown'; }
      }));
      setEmployeeNames(names);
      const token = localStorage.getItem('token');
      if (token) {
        try {
          const [usersRes, personalRes, deptRes, empCatRes] = await Promise.allSettled([
            axios.get(`${API_BASE_URL}/users`, { headers: { Authorization: `Bearer ${token}` } }),
            axios.get(`${API_BASE_URL}/personalinfo/person_table`, { headers: { Authorization: `Bearer ${token}` } }),
            axios.get(`${API_BASE_URL}/api/department-assignment`, { headers: { Authorization: `Bearer ${token}` } }),
            axios.get(`${API_BASE_URL}/EmploymentCategoryRoutes/employment-category`, { headers: { Authorization: `Bearer ${token}` } }),
          ]);
          let usersData = [];
          if (usersRes.status === 'fulfilled') {
            const d = usersRes.value.data;
            if (Array.isArray(d)) usersData = d;
            else if (d?.users) usersData = d.users;
            else if (d?.data)  usersData = d.data;
          }
          const sexMap = {};
          if (personalRes.status === 'fulfilled') {
            const pd = personalRes.value.data;
            const personalList = Array.isArray(pd) ? pd : pd?.data || pd?.personalInfo || [];
            personalList.forEach((p) => {
              const empNum = p.agencyEmployeeNum?.toString() || p.employeeNumber?.toString() || p.employee_number?.toString();
              const sex    = p.sex || p.gender || p.Sex || p.Gender;
              if (empNum && sex) sexMap[empNum] = sex;
            });
          }
          if (deptRes.status === 'fulfilled') {
            const dMap = {};
            (Array.isArray(deptRes.value.data) ? deptRes.value.data : []).forEach((a) => {
              if (!a?.employeeNumber) return;
              dMap[String(a.employeeNumber)] = a.code || '';
            });
            setDeptMap(dMap);
          }
          if (empCatRes.status === 'fulfilled') {
            const cMap = {};
            (Array.isArray(empCatRes.value.data) ? empCatRes.value.data : []).forEach((item) => {
              if (!item.employeeNumber) return;
              const label =
                item.parentGroup && item.typeName
                  ? `${item.parentGroup} | ${item.typeName}`
                  : item.categoryLabel || '';
              if (label) {
                cMap[String(item.employeeNumber)] = {
                  label,
                  colorHex: item.colorHex || '#757575',
                };
              }
            });
            setEmpCatMap(cMap);
          }
          setSexMap({ ...sexMap });
          const options = usersData
            .map((u) => {
              const empNum   = u.employeeNumber?.toString() || u.employee_number?.toString();
              const fullName = u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Unknown';
              const row = {
                employeeNumber: empNum,
                fullName,
                firstName: u.firstName || '',
                lastName: u.lastName || '',
                middleName: u.middleName || '',
                sex: (empNum ? sexMap[empNum] : null) || u.sex || u.gender || null,
              };
              return {
                ...row,
                _displayName: buildDisplayName(row),
                _searchKey: `${buildDisplayName(row)} ${empNum}`.toLowerCase(),
              };
            })
            .sort((a, b) => compareEmployeesByLastName(a, b, (o) => o._displayName || o));
          setEmployeeOptions(options);
        } catch (e) { console.error('Failed to fetch employee list', e); }
      }
    } catch (e) { console.error(e); }
  };

  const isSickLeave = (code) => {
    const t = leaveTypes.find((x) => x.leave_code === code);
    if (!t) return false;
    return (t.leave_code || '').toLowerCase().includes('sl') || (t.leave_description || '').toLowerCase().includes('sick');
  };

  // HR override for non-working days (special schedules): the server refuses them unless a reason is given.
  const [nonWorkingPrompt, setNonWorkingPrompt] = useState({ open: false, message: '', reason: '', payload: null, busy: false });
  const [unscheduledDates, setUnscheduledDates] = useState([]);

  const submitNewRequest = async (payload) => {
    await axios.post(`${API_BASE_URL}/leaveRoute/leave_request`, payload, getAuthHeaders());
    setNewRequest({ employeeNumber: embedded ? ctxEmployee : '', leave_code: '', leave_date: '', status: '0' });
    setSelectedDates([]);
    setAddOpen(false);
    setSuccessAction('adding');
    setSuccessOpen(true);
    setTimeout(() => setSuccessOpen(false), 2000);
    fetchAll();
    onChanged?.();
  };

  const confirmNonWorkingOverride = async () => {
    const reason = String(nonWorkingPrompt.reason || '').trim();
    if (!reason) return;
    setNonWorkingPrompt((p) => ({ ...p, busy: true }));
    try {
      await submitNewRequest({ ...nonWorkingPrompt.payload, allow_non_working_days: true, non_working_override_reason: reason });
      setNonWorkingPrompt({ open: false, message: '', reason: '', payload: null, busy: false });
    } catch (e) {
      setNonWorkingPrompt({ open: false, message: '', reason: '', payload: null, busy: false });
      showError('Submission Failed', e.response?.data?.error || e.message);
    }
  };

  const handleAdd = async () => {
    if (!newRequest.employeeNumber || !newRequest.leave_code || !newRequest.leave_date) {
      showError('Missing Required Fields', 'Please fill in all required fields before submitting.', { icon: WarningIcon, iconColor: '#F57C00', iconBg: '#FFF3E0' });
      return;
    }
    const leaveDates = Array.isArray(newRequest.leave_date) ? newRequest.leave_date : newRequest.leave_date.split(',').filter((d) => d.trim());
    const leaveName  = leaveTypes.find((t) => t.leave_code === newRequest.leave_code)?.leave_description || newRequest.leave_code;
    showConfirm({
      title: 'Confirm Leave Request',
      message: `Submit a leave request for Employee #${newRequest.employeeNumber}?\n\nLeave Type: ${leaveName}\nDuration: ${leaveDates.length} day(s)`,
      confirmLabel: 'Submit Request',
      icon: AddIcon, iconColor: T.accent, iconBg: T.accentFaint,
      onConfirm: async () => {
        setConfirmModal((p) => ({ ...p, loading: true }));
        setLoading(true);
        const payload = { employeeNumber: newRequest.employeeNumber, leave_code: newRequest.leave_code, leave_dates: leaveDates };
        try {
          await submitNewRequest(payload);
        } catch (e) {
          if (e.response?.data?.code === 'NON_WORKING_DAY' && isPrivilegedRole) {
            setNonWorkingPrompt({ open: true, message: e.response.data.error, reason: '', payload, busy: false });
          } else {
            showError('Submission Failed', e.response?.data?.detail || e.response?.data?.error || e.response?.data?.message || e.message);
          }
        } finally { setLoading(false); closeConfirm(); }
      },
    });
  };

  const handleStatusUpdate = async (req, newStatus) => {
    const statusObj = allStatusOptions.find((o) => o.value === String(newStatus));
    showConfirm({
      title: 'Confirm Status Update',
      message: `Update this request to "${statusObj?.label}"?`,
      confirmLabel: 'Update Status',
      confirmColor: statusObj?.color || T.accent, confirmHoverColor: alpha(statusObj?.color || T.accent, 0.8),
      icon: statusObj?.icon || HelpOutlineIcon, iconColor: statusObj?.color || T.accent, iconBg: statusObj?.bg || T.accentFaint,
      onConfirm: async () => {
        setConfirmModal((p) => ({ ...p, loading: true }));
        setStatusUpdating(true);
        try {
          await axios.put(`${API_BASE_URL}/leaveRoute/leave_request/${req.id}`, {
            employeeNumber: req.employeeNumber, leave_code: req.leave_code, leave_date: req.leave_date, status: Number(newStatus),
            ...(auditSource ? { decision_context: { audit_source: auditSource } } : {}),
          }, getAuthHeaders());
          setViewRequest(null);
          setSuccessAction('status'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2000);
          fetchAll(); onChanged?.();
        } catch (e) { showError('Update Failed', e.response?.data?.error || 'Could not update status. Please try again.'); }
        finally { setStatusUpdating(false); closeConfirm(); }
      },
    });
  };

  // fallback === true: HR gives final approval without the manager. The reason is collected in a modal first
  // (first call opens it, its confirm button calls back with the reason). Anything else is a normal approval.
  const confirmHrApprove = async (fallback = false, reasonArg = '', chargeArg = undefined) => {
    // Manager override (fallback === true): HR stands in for the manager's pre-approval. Nothing is deducted here;
    // the request just moves on to the HR credit review below. The reason is collected in a modal first.
    if (fallback === true) {
      const pending = hrApproveModal.pendingRequest;
      if (hrApproveModal.mode === 'bulk' || !pending || String(pending.status) !== '0') { showError('Open one pending request', 'The manager override is available per request awaiting its manager.'); return; }
      if (!reasonArg) { setHrFallback({ open: true, reason: '' }); return; }
      const why = String(reasonArg).trim();
      if (why.length < 10 || why.length > 1000) { showError('Reason required', 'Enter 10–1000 characters explaining manager unavailability.'); return; }
      setHrApproveModal((p) => ({ ...p, loading: true }));
      try {
        await axios.post(`${API_BASE_URL}/leaveRoute/workflow/${pending.id}/manager-override`, { reason: why }, getAuthHeaders());
        setSuccessAction('manager step overridden. Now submit the HR credit review'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2500);
        setViewRequest((v) => (v ? { ...v, status: 1 } : v));
        setHrApproveModal((p) => ({ ...p, pendingRequest: p.pendingRequest ? { ...p.pendingRequest, status: 1 } : p.pendingRequest }));
        fetchAll(); onChanged?.();
      } catch (e) {
        showError('Manager Override Failed', e.response?.data?.error || e.response?.data?.message || e.message);
      } finally { setHrApproveModal((p) => ({ ...p, loading: false })); }
      return;
    }
    // The balance HR picked in the form (chargeArg). Falls back to the stored one (bulk approval has none).
    const chargeSel = chargeArg !== undefined ? chargeArg : hrApproveModal.chargeTo;
    if (hrApproveModal.mode !== 'bulk' && !String(chargeSel || '').trim()) {
      showError('Choose a balance', 'Select which leave balance this deduction will be charged to before approving.');
      return;
    }
    const rateDec  = parseFloat(hrApproveModal.rateDecimal);
    const hoursN   = parseFloat(hrApproveModal.hoursInput);
    if (!(Number.isFinite(rateDec) && rateDec > 0) && !(Number.isFinite(hoursN) && hoursN > 0)) {
      showError('Invalid deduction', 'Enter a positive decimal rate and/or hours to deduct.');
      return;
    }
    const suggestedRate  = parseFloat(hrApproveModal.suggestion?.recommended_rate_decimal);
    const suggestedHours = parseFloat(hrApproveModal.suggestion?.recommended_hours);
    const isOverride =
      (Number.isFinite(suggestedRate)  && Number.isFinite(rateDec) && Math.abs(suggestedRate  - rateDec) > 0.0001) ||
      (Number.isFinite(suggestedHours) && Number.isFinite(hoursN)  && Math.abs(suggestedHours - hoursN)  > 0.0001);
    const suggestedCharge = String(hrApproveModal.suggestion?.recommended_charge_to || '').toUpperCase();
    const chargeOverride  = hrApproveModal.mode !== 'bulk' && Boolean(hrApproveModal.chargeSwitchOpen) &&
      Boolean(suggestedCharge) && String(chargeSel || '').toUpperCase() !== suggestedCharge;
    if ((isOverride || chargeOverride) && !String(hrApproveModal.overrideReason || '').trim()) {
      showError('Override reason required', 'You changed the suggested deduction, so fill in the "Override reason" box on the deduction form first. It is separate from the manager-unavailable reason.');
      return;
    }
    const isBulk = hrApproveModal.mode === 'bulk';
    const decisionContext = {
      decision: isOverride || chargeOverride ? 'overridden' : 'accepted',
      charge_override: chargeOverride,
      override_reason: String(hrApproveModal.overrideReason || '').trim() || null,
      // Bulk rows can be different leave types: each row gets its own suggestion and charge on the server.
      system_recommendation: isBulk ? null : hrApproveModal.suggestion || null,
      charge_to: isBulk ? null : chargeSel || null,
      ...(auditSource ? { audit_source: auditSource } : {}),
    };
    setHrApproveModal((p) => ({ ...p, loading: true }));
    try {
      if (hrApproveModal.mode === 'bulk') {
        await axios.put(`${API_BASE_URL}/leaveRoute/leave_request/bulk-update`, {
          ids: hrApproveModal.pendingBulkIds, status: 2,
          hr_approval_rate: Number.isFinite(rateDec) && rateDec > 0 ? rateDec : undefined,
          deduction_hours_each: Number.isFinite(hoursN) && hoursN > 0 ? hoursN : undefined,
          decision_context: decisionContext,
        }, getAuthHeaders());
        setSuccessAction('credit review submitted'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2000);
        setSelectedRequests([]); setSelectMode(false); fetchAll(); onChanged?.(); closeHrApproveModal();
      } else {
        const base = hrApproveModal.pendingRequest;
        if (!base) { closeHrApproveModal(); return; }
        await axios.put(`${API_BASE_URL}/leaveRoute/leave_request/${base.id}`, {
          employeeNumber: base.employeeNumber, leave_code: base.leave_code, leave_date: base.leave_date, status: 2,
          deduction_hours: Number.isFinite(hoursN) && hoursN > 0 ? hoursN : undefined,
          rate_decimal: Number.isFinite(rateDec) && rateDec > 0 ? rateDec : undefined,
          charge_to: chargeSel || undefined,
          decision_context: decisionContext,
        }, getAuthHeaders());
        setSuccessAction('credit review submitted'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2000);
        fetchAll(); onChanged?.(); closeHrApproveModal();
        // Selected several: move on to the next request in the queue.
        const [nextId, ...rest] = hrReviewQueue;
        const nextRow = nextId !== undefined ? leaveRequests.find((r) => r.id === nextId) : null;
        if (nextRow) { setHrReviewQueue(rest); setViewRequest({ ...nextRow, __hrReview: true }); }
        else { setHrReviewQueue([]); setViewRequest(null); setSelectedRequests([]); setSelectMode(false); }
      }
    } catch (e) {
      const msg = e.response?.data?.error || e.response?.data?.message || e.message;
      // Bulk review can't pick a balance per row, so point HR to the single-request form where "Change balance" exists.
      const hint = hrApproveModal.mode === 'bulk' && /salary deduction/i.test(String(msg))
        ? ' Open each of these requests on its own and use "Change balance" to charge a leave type that has credits, or deny the request.'
        : '';
      showError('HR Credit Review Failed', msg + hint);
    } finally { setHrApproveModal((p) => ({ ...p, loading: false })); }
  };

  // Applies the manager override to each selected request (one call per request, same as the single override).
  const submitBulkManagerOverride = async (ids, reason) => {
    const why = String(reason).trim();
    if (why.length < 10 || why.length > 1000) { showError('Reason required', 'Enter 10–1000 characters explaining manager unavailability.'); return; }
    setBulkLoading(true);
    const failed = [];
    for (const id of ids) {
      try { await axios.post(`${API_BASE_URL}/leaveRoute/workflow/${id}/manager-override`, { reason: why }, getAuthHeaders()); }
      catch (e) { failed.push(`#${id} (${e.response?.data?.error || e.message})`); }
    }
    setBulkLoading(false);
    setSelectedRequests([]); setSelectMode(false); fetchAll(); onChanged?.();
    if (failed.length) showError('Manager Override Incomplete', `${ids.length - failed.length} of ${ids.length} request(s) overridden. Failed: ${failed.join('; ')}`);
    else { setSuccessAction('manager step overridden. Now submit the HR credit review'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2500); }
  };

  const handleBulkStatusUpdate = (newStatus) => {
    if (selectedRequests.length === 0) { showError('No Selection', 'Please select at least one leave request.', { icon: WarningIcon, iconColor: '#F57C00', iconBg: '#FFF3E0' }); return; }
    // Bulk pre-approval is the manager's step; HR can only stand in for it via the manager override (reason required).
    if (String(newStatus) === '1') {
      const rows = selectedRequests.map((id) => leaveRequests.find((r) => r.id === id));
      if (rows.some((r) => !r)) { showError('Bulk Override', 'Could not load selected requests.'); return; }
      const notPending = rows.filter((r) => String(r.status) !== '0');
      if (notPending.length > 0) {
        showError('Manager Override Unavailable', `${notPending.length} of ${rows.length} selected request(s) are no longer awaiting the manager. Select only requests awaiting the manager.`, { icon: WarningIcon, iconColor: '#F57C00', iconBg: '#FFF3E0' });
        return;
      }
      setHrFallback({ open: true, reason: '', bulkIds: rows.map((r) => r.id) });
      return;
    }
    if (String(newStatus) === '2') {
      const selectedRows = selectedRequests.map((id) => leaveRequests.find((r) => r.id === id));
      if (selectedRows.some((r) => !r)) { showError('Bulk Approve', 'Could not load selected requests.'); return; }
      // The HR credit review only applies once the manager has pre-approved (status 1).
      const notReady = selectedRows.filter((r) => String(r.status) !== '1');
      if (notReady.length > 0) {
        const awaitingManager = notReady.filter((r) => String(r.status) === '0').length;
        showError(
          'Not Ready for HR Credit Review',
          `${notReady.length} of ${selectedRows.length} selected request(s) are not manager pre-approved` +
          `${awaitingManager ? ` (${awaitingManager} still awaiting the manager)` : ''}. ` +
          'Select only requests with manager pre-approval, or use the manager override on each pending request first.',
          { icon: WarningIcon, iconColor: '#F57C00', iconBg: '#FFF3E0' },
        );
        return;
      }
      // Each request can be charged to a different balance and may need an override, so they are reviewed one
      // at a time in the normal deduction form (shows the balance to be charged, "Change balance" and the reason).
      setHrReviewQueue(selectedRows.slice(1).map((r) => r.id));
      setViewRequest({ ...selectedRows[0], __hrReview: true });
      return;
    }
    const label = statusOptions.find((o) => o.value === String(newStatus))?.label || 'Unknown';
    showConfirm({
      title: 'Bulk Status Update', message: `Update ${selectedRequests.length} request(s) to "${label}"?`,
      confirmLabel: `Set to ${label.split(' ')[0]}`,
      confirmColor: newStatus === 1 ? '#1565C0' : newStatus === 2 ? '#2E7D32' : '#C62828',
      confirmHoverColor: newStatus === 1 ? '#0D47A1' : newStatus === 2 ? '#1B5E20' : '#B71C1C',
      icon: newStatus === 2 ? DoneAllIcon : newStatus === 3 ? ThumbDownIcon : CheckCircle,
      iconColor: newStatus === 1 ? '#1565C0' : newStatus === 2 ? '#2E7D32' : '#C62828',
      iconBg:    newStatus === 1 ? '#E3F2FD' : newStatus === 2 ? '#E8F5E9' : '#FFEBEE',
      onConfirm: async () => {
        setBulkLoading(true); setConfirmModal((p) => ({ ...p, loading: true }));
        try {
          await axios.put(`${API_BASE_URL}/leaveRoute/leave_request/bulk-update`, {
            ids: selectedRequests, status: newStatus,
            ...(auditSource ? { decision_context: { audit_source: auditSource } } : {}),
          }, getAuthHeaders());
          setSuccessAction('bulk'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2000);
          setSelectedRequests([]); setSelectMode(false); fetchAll(); onChanged?.();
        } catch (e) { showError('Bulk Update Failed', 'Error updating requests: ' + (e.response?.data?.error || e.message)); }
        finally { setBulkLoading(false); closeConfirm(); }
      },
    });
  };

  const isRecordLocked    = (req) => ['2', '3', '4'].includes(String(req?.status));
  const toggleSelectMode  = () => { setSelectMode(!selectMode); setSelectedRequests([]); };
  const handleSelectRequest = (id) => setSelectedRequests((prev) => prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]);
  const handleSelectAll   = () => setSelectedRequests(selectedRequests.length === paged.length ? [] : paged.map((r) => r.id));

  const fetchTxLogs = async () => {
    setTxLoading(true); setTxError('');
    try {
      const res    = await axios.get(`${API_BASE_URL}/leaveRoute/leave_request/transactions`, getAuthHeaders());
      const sorted = (Array.isArray(res.data) ? res.data : []).sort(
        (a, b) => new Date(b.created_at || b.createdAt || b.timestamp) - new Date(a.created_at || a.createdAt || a.timestamp),
      );
      const empNums  = [...new Set(sorted.map((log) => log.employee_id || log.employeeNumber).filter(Boolean))];
      const newNames = { ...employeeNames };
      await Promise.all(empNums.map(async (emp) => {
        if (!newNames[emp]) {
          try {
            const nameRes       = await axios.get(`${API_BASE_URL}/personalinfo/person_table/${emp}`, getAuthHeaders());
            const firstName     = nameRes.data.firstName  || '';
            const middleName    = nameRes.data.middleName || '';
            const lastName      = nameRes.data.lastName   || '';
            const middleInitial = middleName ? middleName.charAt(0) + '.' : '';
            newNames[emp]       = `${lastName}, ${firstName} ${middleInitial}`.replace(/\s+/g, ' ').trim() || 'Unknown';
          } catch { newNames[emp] = 'Unknown'; }
        }
      }));
      setEmployeeNames(newNames);
      setTxLogs(sorted); setAuditPage(1);
    } catch (e) { setTxError('Failed to load transaction logs.'); setTxLogs([]); }
    finally { setTxLoading(false); }
  };

  useEffect(() => { if (txModalOpen || txPanelOpen) fetchTxLogs(); }, [txModalOpen, txPanelOpen]); // eslint-disable-line
  useEffect(() => { setAuditPage(1); }, [txSearchTerm, txActionFilter, txLeaveFilter]);

  useEffect(() => { if (rightTab === 'history') fetchTxLogs(); }, [rightTab]); // eslint-disable-line
  useEffect(() => { setHistPage(1); }, [histSearch, histAction, histLeave, histDate]);
  // One employee's history: GET /leave_request/transactions/:employeeNumber (self or admin only)
  const fetchEmployeeHistory = async (emp) => {
    if (!emp) { setEhLogs([]); setEhError(''); return; }
    setEhLoading(true); setEhError('');
    try {
      const res = await axios.get(`${API_BASE_URL}/leaveRoute/leave_request/transactions/${encodeURIComponent(emp)}`, getAuthHeaders());
      const sorted = (Array.isArray(res.data) ? res.data : []).sort(
        (a, b) => new Date(b.created_at || b.createdAt || b.timestamp) - new Date(a.created_at || a.createdAt || a.timestamp),
      );
      if (!employeeNames[emp]) {
        const opt = employeeOptions.find((o) => String(o.employeeNumber) === String(emp));
        const label = opt ? (opt._displayName || buildDisplayName(opt)) : '';
        if (label) setEmployeeNames((prev) => ({ ...prev, [emp]: label }));
      }
      setEhLogs(sorted); setEhPage(1);
    } catch (e) {
      setEhError(e.response?.data?.error || 'Failed to load transaction history.'); setEhLogs([]);
    } finally { setEhLoading(false); }
  };

  useEffect(() => { if (rightTab === 'employee') fetchEmployeeHistory(ehEmp); }, [rightTab, ehEmp]); // eslint-disable-line
  useEffect(() => { setEhPage(1); }, [ehSearch, ehAction, ehLeave]);

  // DTR panel: only this employee's requests that touch the DTR period (when those scopes are on)
  const scopedRequests = useMemo(() => {
    let data = Array.isArray(leaveRequests) ? leaveRequests : [];
    if (employeeScoped) data = data.filter((r) => String(r.employeeNumber) === ctxEmployee);
    if (periodScoped) {
      data = data.filter((r) => {
        const dates = Array.isArray(r.leave_date) ? r.leave_date : String(r.leave_date || '').split(',');
        return dates.some((d) => { const ymd = String(d).trim().slice(0, 10); return ymd >= ctxStart && ymd <= ctxEnd; });
      });
    }
    return data;
  }, [leaveRequests, employeeScoped, periodScoped, ctxEmployee, ctxStart, ctxEnd]);

  const filtered = useMemo(() => {
    const now = new Date();
    const [ty, tm, td] = [now.getFullYear(), now.getMonth(), now.getDate()];
    const todayTime = new Date(ty, tm, td).getTime();
    const last7Time = new Date(ty, tm, td - 6).getTime();
    let data = scopedRequests;
    if (dateRangeFilter !== 'all') {
      data = data.filter((r) => {
        const raw = Array.isArray(r.leave_date) ? r.leave_date[0] : String(r.leave_date || '').split(',')[0].trim();
        if (!raw) return false;
        const [ly, lm, ld] = raw.split('-').map(Number);
        const lt = new Date(ly, lm - 1, ld).getTime();
        if (dateRangeFilter === 'today'   && lt !== todayTime) return false;
        if (dateRangeFilter === 'last7'   && (lt < last7Time || lt > todayTime)) return false;
        if (dateRangeFilter === 'monthly' && (ly !== ty || lm - 1 !== tm)) return false;
        return true;
      });
    }
    if (dateFiledFilter) {
      // matches any of the request's leave date(s)
      data = data.filter((r) => {
        const dates = Array.isArray(r.leave_date) ? r.leave_date : String(r.leave_date || '').split(',');
        return dates.some((d) => String(d).trim() === dateFiledFilter);
      });
    }
    if (statusFilter    !== 'all') data = data.filter((r) => String(r.status)     === statusFilter);
    if (leaveTypeFilter !== 'all') data = data.filter((r) => r.leave_code         === leaveTypeFilter);
    const s = (deferredSearch || '').toLowerCase().trim();
    if (s) data = data.filter((r) => (employeeNames[r.employeeNumber] || '').toLowerCase().includes(s) || (r.employeeNumber || '').toLowerCase().includes(s));
    return sortEmployeesByLastName(data, (r) => employeeNames[r.employeeNumber] || r);
  }, [scopedRequests, deferredSearch, employeeNames, statusFilter, leaveTypeFilter, dateRangeFilter, dateFiledFilter]);

  const paged  = filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);
  const requestList = scopedRequests;
  const counts = {
    all: requestList.length,
    '0': requestList.filter((r) => String(r.status) === '0').length,
    '1': requestList.filter((r) => String(r.status) === '1').length,
    '2': requestList.filter((r) => String(r.status) === '2').length,
    '3': requestList.filter((r) => String(r.status) === '3').length,
  };

  const getType         = (c) => leaveTypes.find((t) => t.leave_code === c) || { leave_description: c };
  const formatDateRange = (d) => {
    if (!d) return 'N/A';
    const dates = (Array.isArray(d) ? d : d.split(',').map((s) => s.trim())).filter(Boolean);
    if (!dates.length) return 'N/A';
    const fmt    = (s) => { const [y, m, day] = s.trim().split('-'); return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
    if (dates.length === 1) return `on ${fmt(dates[0])}`;
    const sorted = [...dates].sort();
    return `${fmt(sorted[0])} – ${fmt(sorted[sorted.length - 1])}`;
  };

  // "Oct 9" / "Nov 3 – Nov 7" (table column); the year is shown by the date-filed column
  const formatShortDates = (d) => {
    const dates = (Array.isArray(d) ? d : String(d || '').split(',').map((s) => s.trim())).filter(Boolean).sort();
    if (!dates.length) return 'N/A';
    const fmt = (s) => { const [y, m, day] = s.split('-'); return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
    return dates.length === 1 ? fmt(dates[0]) : `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}`;
  };
  const formatFiled = (req) => {
    const raw = req.created_at || req.createdAt || req.dateSubmitted;
    if (!raw) return '—';
    const dt = new Date(String(raw).replace(' ', 'T'));
    return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const resetRecordFilters = () => {
    setSearchTerm(''); setStatusFilter('all'); setLeaveTypeFilter('all'); setDateRangeFilter('all'); setDateFiledFilter(''); setPage(0);
  };

  const leaveDatesForNew = useMemo(() => {
    const raw   = newRequest.leave_date;
    const dates = Array.isArray(raw) ? raw : String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
    return dates.length ? dates : selectedDates;
  }, [newRequest.leave_date, selectedDates]);

  const hoursRequested       = useMemo(() => leaveDatesForNew.length * 8, [leaveDatesForNew.length]);
  const balanceAvailableHours = leaveBalance.availableHours ?? null;
  const noBalance    = balanceAvailableHours !== null && !leaveBalance.loading && newRequest.employeeNumber && newRequest.leave_code && balanceAvailableHours <= 0;
  const isOverBalance = balanceAvailableHours !== null && !leaveBalance.loading && newRequest.employeeNumber && newRequest.leave_code && hoursRequested > 0 && balanceAvailableHours < hoursRequested;
  const canAdd = !loading && newRequest.employeeNumber && newRequest.leave_code && newRequest.leave_date;

  const buildTxSentence  = (log) => { const raw = (log.message || '').trim(); return raw.charAt(0).toUpperCase() + raw.slice(1) + (raw.endsWith('.') ? '' : '.'); };
  const renderTxBalanceHighlight = (sentence) => {
    const marker = 'Balance updated:';
    const idx = sentence.indexOf(marker);
    if (idx === -1) return null;
    return (
      <Box sx={{ mt: 1, px: 1.25, py: 0.85, borderRadius: 1.5, bgcolor: alpha('#2E7D32', 0.06), border: `1px solid ${alpha('#2E7D32', 0.2)}` }}>
        <Typography sx={{ fontSize: '0.75rem', fontWeight: 700, color: '#2E7D32', fontFamily: 'monospace' }}>
          {sentence.slice(idx).replace(/\.$/, '')}
        </Typography>
      </Box>
    );
  };
  const renderTxSentence = (log) => {
    const sentence   = buildTxSentence(log);
    const empNum     = log.employee_id || log.employeeNumber;
    const empName    = empNum ? employeeNames[empNum] : null;
    const candidates = [];
    if (empName && empName !== 'Unknown') candidates.push(empName);
    if (empNum) { candidates.push(`#${empNum}`); candidates.push(empNum); }
    const found = candidates.filter((term) => sentence.includes(term)).sort((a, b) => sentence.indexOf(a) - sentence.indexOf(b));
    if (!found.length) {
      const mainText = sentence.includes('Balance updated:')
        ? sentence.slice(0, sentence.indexOf('Balance updated:')).trim()
        : sentence;
      return (
        <Box>
          <Typography sx={{ fontSize: '0.86rem', fontWeight: 400, color: T.text, lineHeight: 1.6 }}>{mainText}</Typography>
          {renderTxBalanceHighlight(sentence)}
        </Box>
      );
    }
    const segments = [];
    let remaining  = sentence;
    found.forEach((term) => {
      const idx = remaining.indexOf(term);
      if (idx === -1) return;
      if (idx > 0) segments.push({ text: remaining.slice(0, idx), bold: false });
      segments.push({ text: remaining.slice(idx, idx + term.length), bold: true });
      remaining = remaining.slice(idx + term.length);
    });
    if (remaining) segments.push({ text: remaining, bold: false });
    const mainSentence = sentence.includes('Balance updated:')
      ? sentence.slice(0, sentence.indexOf('Balance updated:')).trim()
      : sentence;
    let rem = mainSentence;
    const mainSegments = [];
    found.forEach((term) => {
      const idx = rem.indexOf(term);
      if (idx === -1) return;
      if (idx > 0) mainSegments.push({ text: rem.slice(0, idx), bold: false });
      mainSegments.push({ text: rem.slice(idx, idx + term.length), bold: true });
      rem = rem.slice(idx + term.length);
    });
    if (rem) mainSegments.push({ text: rem, bold: false });
    return (
      <Box>
        <Typography component="p" sx={{ fontSize: '0.86rem', color: T.text, lineHeight: 1.6, m: 0 }}>
          {mainSegments.map((seg, i) => seg.bold ? <Box key={i} component="span" sx={{ fontWeight: 900, color: T.text }}>{seg.text}</Box> : <Box key={i} component="span" sx={{ fontWeight: 400 }}>{seg.text}</Box>)}
        </Typography>
        {renderTxBalanceHighlight(sentence)}
      </Box>
    );
  };

  const getTxKind = (log) => {
    const lower = (log.message || '').toLowerCase();
    if (lower.includes('deleted')) return 'deleted';
    // "<Actor> (<no.>) voided …", "rolled back …", "undo entry …": history kept, balance restored
    if (/\bvoid(ed)?\b|rolled back|undo entry/.test(lower)) return 'voided';
    if (lower.includes('reversed') || lower.includes('reversal')) return 'reversal';
    if (lower.includes('hr') && lower.includes('approv')) return 'hr_approved';
    if ((lower.includes('supervisor') || lower.includes('immediate')) && lower.includes('approv')) return 'supervisor_approved';
    if (lower.includes('approv')) return 'approved';
    if (lower.includes('reject') || lower.includes('denied') || lower.includes('deny')) return 'denied';
    if (lower.includes('cancel')) return 'cancelled';
    if (lower.includes('submit') || lower.includes('request') || lower.includes('filed')) return 'submitted';
    if (lower.includes('pending')) return 'pending';
    // What the actor did is the first word after "<Actor> (<no.>) "
    const action = lower.replace(/^.*?\)\s+/, '');
    if (action.startsWith('updated') || action.startsWith('edited') || action.startsWith('changed')) return 'updated';
    if (/^(assigned|created|transferred)\b/.test(action)) return 'created';
    return 'activity';
  };

  const kindMap = {
    submitted:           { label: 'Submitted',          color: T.accent,  bg: T.accentFaint, Icon: AddIcon      },
    pending:             { label: 'Pending',             color: '#F57C00', bg: '#FFF8E1',     Icon: AccessTime   },
    supervisor_approved: { label: 'Supervisor Approved', color: '#1565C0', bg: '#E3F2FD',     Icon: CheckCircle  },
    hr_approved:         { label: 'President Approved',         color: '#2E7D32', bg: '#E8F5E9',     Icon: CheckCircle  },
    approved:            { label: 'Approved',            color: '#2E7D32', bg: '#E8F5E9',     Icon: CheckCircle  },
    denied:              { label: 'Denied',              color: '#C62828', bg: '#FFEBEE',     Icon: Block        },
    cancelled:           { label: 'Cancelled',           color: '#757575', bg: '#F5F5F5',     Icon: CancelIcon   },
    deleted:             { label: 'Deleted',             color: '#C62828', bg: '#FFEBEE',     Icon: DeleteIcon   },
    voided:              { label: 'Voided',              color: '#8E24AA', bg: '#F3E5F5',     Icon: Block        },
    updated:             { label: 'Updated',             color: '#00838F', bg: '#E0F7FA',     Icon: EditIcon     },
    created:             { label: 'Created / Assigned',  color: '#3949AB', bg: '#E8EAF6',     Icon: AddIcon      },
    reversal:            { label: 'VL Reversal',         color: '#B71C1C', bg: '#FFEBEE',     Icon: Block        },
    activity:            { label: 'Activity',            color: '#546E7A', bg: '#ECEFF1',     Icon: ScheduleIcon },
  };

  // Shared by the all-employees logs and the per-employee history tab
  const applyTxFilters = (logs, searchTerm, actionFilter, leaveFilter, dateFilter = '') => {
    const search = searchTerm.toLowerCase().trim();
    return logs.filter((log) => {
      const kind = getTxKind(log);
      // actionFilter is either a single kind (audit panel) or a history group (filed, approved, …)
      if (actionFilter !== 'all' && kind !== actionFilter && txGroupOf(kind) !== actionFilter) return false;
      if (dateFilter) {
        const d = txLogDate(log);
        if (!d || toYmd(d) !== dateFilter) return false;
      }
      const leaveCategory = getLogLeaveCategory(log, leaveTypes);
      if (leaveFilter !== 'all' && leaveCategory !== leaveFilter) return false;
      if (!search) return true;
      const logEmpNum    = String(log.employee_id || log.employeeNumber || '').toLowerCase();
      const employeeLabel = logEmpNum ? String(employeeNames[logEmpNum] || '').toLowerCase() : '';
      const message      = String(log.message || '').toLowerCase();
      const leaveType    = getLogLeaveType(log, leaveTypes);
      const leaveText    = `${leaveType?.leave_code || ''} ${leaveType?.leave_description || ''}`.toLowerCase();
      const actionLabel  = String(kindMap[kind]?.label || '').toLowerCase();
      return [logEmpNum, employeeLabel, message, leaveText, leaveCategory.toLowerCase(), actionLabel].some((v) => v.includes(search));
    });
  };

  const filteredTxLogs = useMemo(
    () => applyTxFilters(txLogs, txSearchTerm, txActionFilter, txLeaveFilter),
    [txLogs, txSearchTerm, txActionFilter, txLeaveFilter, leaveTypes, employeeNames], // eslint-disable-line
  );
  const filteredHistLogs = useMemo(
    () => applyTxFilters(txLogs, histSearch, histAction, histLeave, histDate),
    [txLogs, histSearch, histAction, histLeave, histDate, leaveTypes, employeeNames], // eslint-disable-line
  );
  // Chip counts follow every filter except the chip row itself
  const histCounts = useMemo(() => {
    const base = applyTxFilters(txLogs, histSearch, 'all', histLeave, histDate);
    const c = { all: base.length, filed: 0, approved: 0, denied: 0, edited: 0, other: 0 };
    base.forEach((log) => { c[txGroupOf(getTxKind(log))] += 1; });
    return c;
  }, [txLogs, histSearch, histLeave, histDate, leaveTypes, employeeNames]); // eslint-disable-line

  const filteredEhLogs = useMemo(
    () => applyTxFilters(ehLogs, ehSearch, ehAction, ehLeave),
    [ehLogs, ehSearch, ehAction, ehLeave, leaveTypes, employeeNames], // eslint-disable-line
  );
  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(Math.max(filteredEhLogs.length, 0) / AUDIT_PER_PAGE));
    if (ehPage > maxPage) setEhPage(maxPage);
  }, [ehPage, filteredEhLogs.length]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(Math.max(filteredTxLogs.length, 0) / AUDIT_PER_PAGE));
    if (auditPage > maxPage) setAuditPage(maxPage);
  }, [auditPage, filteredTxLogs.length]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(Math.max(filteredHistLogs.length, 0) / histPerPage));
    if (histPage > maxPage) setHistPage(maxPage);
  }, [histPage, histPerPage, filteredHistLogs.length]);

  if (accessLoading) return <Wireframe />;
  if (!hasAccess)    return <AccessDenied />;
  if (pageLoading)   return <Wireframe />;

  const selectedEmployeeObj = employeeOptions.find((o) => o.employeeNumber === newRequest.employeeNumber) || null;

  return (
    <Fade in timeout={400}>
      <Box sx={{
        ...(embedded
          ? { py: 1.5, px: { xs: 1.5, sm: 2.5 }, width: '100%', height: '100%', minHeight: 0, overflowY: 'auto', boxSizing: 'border-box', bgcolor: '#f7f8fa' }
          : { py: { xs: 1, md: 2 }, mt: { xs: 0, md: -2 }, mb: { xs: 1, md: 2 }, width: '100vw', maxWidth: '100%', position: 'relative', left: '63%', transform: 'translateX(-61%)', px: { xs: 2, sm: 3, md: 6 } }),
        fontFamily: LR.font, '& .MuiTypography-root, & .MuiButton-root, & .MuiInputBase-root, & .MuiTab-root, & .MuiMenuItem-root': { fontFamily: 'inherit' } }}>
        <LoadingOverlay open={loading} message="Processing leave request…" />
        <SuccessfulOverlay message={successAction==='credit review submitted'?'HR credit review submitted. Leave approved and credits deducted.':undefined} open={successOpen} action={successAction} onClose={() => setSuccessOpen(false)} />
        <ErrorModal   open={errorModal.open}   onClose={closeError}   title={errorModal.title}   message={errorModal.message}   icon={errorModal.icon}     iconColor={errorModal.iconColor}     iconBg={errorModal.iconBg} />
        <ConfirmModal open={confirmModal.open} onClose={closeConfirm} onConfirm={confirmModal.onConfirm} title={confirmModal.title} message={confirmModal.message} confirmLabel={confirmModal.confirmLabel} confirmColor={confirmModal.confirmColor} confirmHoverColor={confirmModal.confirmHoverColor} icon={confirmModal.icon} iconColor={confirmModal.iconColor} iconBg={confirmModal.iconBg} loading={confirmModal.loading} />

        <ViewModal
          open={!!viewRequest} onClose={() => { setViewRequest(null); setHrReviewQueue([]); }}
          request={viewRequest} employeeNames={employeeNames} leaveTypes={leaveTypes}
          onStatusUpdate={handleStatusUpdate} statusUpdating={statusUpdating}
          hrApproveModal={hrApproveModal} setHrApproveModal={setHrApproveModal}
          onLoadHrDeductionForView={loadHrDeductionForViewModal}
          onResetEmbeddedHrForm={resetViewEmbeddedHrForm}
          onConfirmHrApprove={confirmHrApprove}
        />

        {/* Page Header */}
        <SectionCard sx={{ mb: 2, overflow: 'hidden' }}>
          <Box sx={{ px: 3.5, py: 2.5, background: 'linear-gradient(135deg, #fbeeee 0%, #f3e1e1 100%)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <ReorderIcon sx={{ fontSize: 26, color: T.accent }} />
              <Box>
                <Typography sx={{ fontSize: '1.3rem', fontWeight: 600, color: LR.title, lineHeight: 1.25 }}>Leave Request Management</Typography><Button href="/staff-development-orders" size="small">SO President / HR review</Button>
                <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontWeight: 400 }}>Administrative panel · Submit and manage employee leave requests</Typography>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
              <Box sx={{ px: 2, py: 0.6, borderRadius: 999, bgcolor: '#e6cfcf', border: `1px solid ${alpha(T.accent, 0.2)}` }}>
                <Typography sx={{ fontSize: '0.76rem', color: T.accentDark, fontWeight: 600 }}>{leaveRequests.length} {leaveRequests.length === 1 ? 'record' : 'records'}</Typography>
              </Box>
              {embedded && onClose && (
                <IconButton size="small" onClick={onClose} aria-label="Close leave requests" sx={{ color: T.accentDark }}>
                  <Close sx={{ fontSize: 20 }} />
                </IconButton>
              )}
            </Box>
          </Box>
        </SectionCard>

        {embedded && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
            {periodLabel && (
              <FilterPill active={periodOnly} onClick={() => setPeriodOnly((v) => !v)}>
                {periodOnly ? `DTR month: ${periodLabel}` : 'All months'}
              </FilterPill>
            )}
            {ctxEmployee && (
              <FilterPill active={employeeOnly} onClick={() => setEmployeeOnly((v) => !v)}>
                {employeeOnly ? `Employee #${ctxEmployee}` : 'All employees'}
              </FilterPill>
            )}
            <Box sx={{ flex: 1 }} />
            <AccentButton variant="contained" size="small" startIcon={<AddIcon sx={{ fontSize: '16px !important' }} />}
              onClick={() => setAddOpen(true)}
              sx={{ height: 34, bgcolor: T.accent, '&:hover': { bgcolor: T.accentDark } }}>
              File leave request
            </AccentButton>
          </Box>
        )}

        <Grid container spacing={2}>
          {/* LEFT: Add New Request */}
          <AddFormShell embedded={embedded} open={addOpen} onClose={() => setAddOpen(false)}>
            <SectionCard sx={{ height: embedded ? 'min(86dvh, 760px)' : 'calc(100vh - 280px)', display: 'flex', flexDirection: 'column' }}>
              <Box sx={{ px: 2.5, py: 1.75, borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.25, bgcolor: '#f8eeee' }}>
                <Box sx={{ width: 28, height: 28, borderRadius: '8px', bgcolor: LR.tile, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <AddIcon sx={{ fontSize: 16, color: T.accent }} />
                </Box>
                <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: LR.title }}>Add new leave request</Typography>
                <Box sx={{ flex: 1 }} />
                <Typography sx={{ fontSize: '0.68rem', color: T.muted }}><Box component="span" sx={{ color: '#c62828' }}>*</Box> required</Typography>
                {embedded && (
                  <IconButton size="small" onClick={() => setAddOpen(false)} aria-label="Close form" sx={{ ml: 0.5 }}><Close sx={{ fontSize: 18 }} /></IconButton>
                )}
              </Box>
              <Box sx={{ px: 2.5, py: 2.5, flexGrow: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 0, '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                <FormSectionLabel icon={PersonIcon}>Employee</FormSectionLabel>
                <Box sx={{ mb: 2 }}>
                  <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: LR.title, mb: 0.75 }}>
                    Search employee <Box component="span" sx={{ color: '#c62828' }}>*</Box>
                  </Typography>
                  <Autocomplete
                    value={selectedEmployeeObj}
                    onChange={(e, v) => { setNewRequest({ ...newRequest, employeeNumber: v?.employeeNumber || '' }); setSelectedDates([]); }}
                    options={employeeOptions} autoHighlight
                    getOptionLabel={(o) => {
                      if (!o) return '';
                      const label = o._displayName || buildDisplayName(o);
                      return o.employeeNumber ? `${label} (${o.employeeNumber})` : label;
                    }}
                    isOptionEqualToValue={(o, v) => o.employeeNumber === v.employeeNumber}
                    filterOptions={(options, { inputValue }) => { const s = inputValue.toLowerCase().trim(); if (!s) return options.slice(0, 80); return options.filter((o) => (o._searchKey || '').includes(s)).slice(0, 80); }}
                    renderOption={(props, option) => {
                      const { key, ...rest } = props;
                      return (
                        <li key={key} {...rest}>
                          <EmployeeProfileRow
                            employee={option}
                            deptMap={deptMap}
                            empCatMap={empCatMap}
                            sexMap={sexMap}
                          />
                        </li>
                      );
                    }}
                    renderInput={(params) => (
                      <FieldInput {...params} fullWidth size="small" placeholder="Search name or employee ID…"
                        InputProps={{ ...params.InputProps, startAdornment: (<><InputAdornment position="start"><PersonIcon sx={{ fontSize: 15, color: T.muted }} /></InputAdornment>{params.InputProps.startAdornment}</>) }}
                      />
                    )}
                    sx={{ width: '100%' }}
                    noOptionsText="No employees found"
                  />
                </Box>

                {selectedEmployeeObj ? (
                  <Box sx={{ mb: 2.5 }}>
                    <EmployeeProfileCard
                      employee={selectedEmployeeObj}
                      deptMap={deptMap}
                      empCatMap={empCatMap}
                      sexMap={sexMap}
                    />
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1.5px dashed ${T.accentBorder}`, borderRadius: '10px', py: 1.75, mb: 2.5, bgcolor: alpha(T.accent, 0.03) }}>
                    <Typography sx={{ fontSize: '0.75rem', color: T.muted, fontStyle: 'italic' }}>No employee selected yet</Typography>
                  </Box>
                )}

                <Divider sx={{ borderColor: T.divider, mb: 2.5 }} />
                <FormSectionLabel icon={WorkIcon}>Leave Details</FormSectionLabel>

                <Box sx={{ mb: 2 }}>
                  <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: LR.title, mb: 0.75 }}>
                    Leave type <Box component="span" sx={{ color: '#c62828' }}>*</Box>
                  </Typography>
                  <FormControl fullWidth size="small">
                    <Select value={newRequest.leave_code} onChange={(e) => { setNewRequest({ ...newRequest, leave_code: e.target.value }); setSelectedDates([]); }} displayEmpty sx={selectSx}
                      renderValue={(v) => v ? (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Box sx={{ px: 1, py: 0.2, borderRadius: 1, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                            <Typography sx={{ fontSize: '0.72rem', fontWeight: 800, color: T.accent }}>{v}</Typography>
                          </Box>
                          <Typography sx={{ fontSize: '0.875rem' }}>{leaveTypes.find((t) => t.leave_code === v)?.leave_description || ''}</Typography>
                        </Box>
                      ) : <Typography sx={{ fontSize: '0.875rem', color: T.faint }}>Select leave type…</Typography>}>
                      <MenuItem value=""><em>Select Leave Type</em></MenuItem>
                      {leaveTypes.map((t) => (
                        <MenuItem key={t.id} value={t.leave_code}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Box sx={{ px: 1, py: 0.2, borderRadius: 1, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                              <Typography sx={{ fontSize: '0.7rem', fontWeight: 800, color: T.accent }}>{t.leave_code}</Typography>
                            </Box>
                            <Typography sx={{ fontSize: '0.875rem' }}>{t.leave_description}</Typography>
                          </Box>
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </Box>

                <Box sx={{ mb: 2 }}>
                  <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: LR.title, mb: 0.75 }}>
                    Leave date(s) <Box component="span" sx={{ color: '#c62828' }}>*</Box>
                  </Typography>
                  <AccentButton variant="outlined" onClick={() => setDateModalOpen(true)} fullWidth startIcon={<CalendarMonth sx={{ fontSize: '16px !important' }} />}
                    endIcon={<CalendarMonth sx={{ fontSize: '16px !important', color: T.muted }} />}
                    sx={{ height: 40, border: `1px solid ${T.accentBorder}`, borderRadius: '10px', color: selectedDates.length ? T.text : T.muted, px: 1.5, bgcolor: '#fff', fontWeight: 400, justifyContent: 'flex-start', '& .MuiButton-endIcon': { ml: 'auto' }, '&:hover': { bgcolor: '#fff', borderColor: T.accent, transform: 'none' } }}>
                    <Typography sx={{ fontSize: '0.875rem' }}>
                      {selectedDates.length === 0 ? 'mm/dd/yyyy' : selectedDates.length === 1
                        ? (() => { const [y, m, d] = String(selectedDates[0]).split('-'); return `${m}/${d}/${y}`; })()
                        : `${selectedDates.length} dates selected`}
                    </Typography>
                  </AccentButton>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.75 }}>
                    <InfoOutlinedIcon sx={{ fontSize: 12, color: '#1565C0' }} />
                    <Typography sx={{ fontSize: '0.68rem', color: '#1565C0', fontStyle: 'italic' }}>Past dates allowed</Typography>
                  </Box>
                  <LeaveDatePickerModal
                    open={dateModalOpen}
                    onClose={() => { setNewRequest({ ...newRequest, leave_date: selectedDates.join(',') }); setDateModalOpen(false); }}
                    selectedDates={selectedDates} setSelectedDates={setSelectedDates}
                    accentColor={T.accent} accentDark={T.accentDark} primaryColor="#fdf5f5" secondaryColor="#f0dede"
                    allowPastDates={true} adminOverride={isPrivilegedRole}
                    initialMonth={embedded ? ctxStart || null : null}
                    employeeNumber={newRequest.employeeNumber || null} allowNonWorkingDays={isPrivilegedRole}
                    onUnscheduledChange={setUnscheduledDates} />
                  {unscheduledDates.length > 0 && (
                    <Alert severity="warning" sx={{ mt: 1, py: 0.25, fontSize: '0.74rem' }}>
                      No official time schedule on {unscheduledDates.map((u) => u.date).join(', ')}. You can still submit; HR will check these dates.
                    </Alert>
                  )}
                  {filingNotices(newRequest.leave_code, selectedDates).map((n) => (
                    <Alert key={n} severity="info" sx={{ mt: 1, py: 0.25, fontSize: '0.74rem' }}>{n}</Alert>
                  ))}
                </Box>

                {/* Balance preview — now shows real-time remaining via getLeaveTypeStatsActive */}
                {(newRequest.employeeNumber && newRequest.leave_code) && (
                  <Box sx={{ mb: 2 }}>
                    {leaveBalance.loading ? (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <CircularProgress size={14} /><Typography sx={{ fontSize: '0.72rem', color: T.muted }}>Checking leave balance…</Typography>
                      </Box>
                    ) : leaveBalance.error ? (
                      <Alert severity="warning" sx={{ py: 0.5, px: 1, fontSize: '0.75rem' }}>{leaveBalance.error}</Alert>
                    ) : (leaveBalance.availableHours !== null) ? (
                      (noBalance || isOverBalance) ? (
                        <Alert severity="warning" sx={{ py: 0.5, px: 1, fontSize: '0.75rem' }}>
                          {noBalance
                            ? `No leave balance on record (reference: ${(leaveBalance.availableHours / 8).toFixed(3)} day(s)). You may still submit; HR will review.`
                            : `Insufficient balance (reference) — requested ${(hoursRequested / 8).toFixed(3)} day(s), available ${(leaveBalance.availableHours / 8).toFixed(3)} day(s). You may still submit; HR may still approve.`}
                        </Alert>
                      ) : (
                        <Alert severity="success" sx={{ py: 0.5, px: 1, fontSize: '0.75rem' }}>
                          {`Balance OK — ${(leaveBalance.availableHours / 8).toFixed(3)} day(s) remaining`}
                        </Alert>
                      )
                    ) : null}
                  </Box>
                )}

                <Box sx={{ mt: 'auto' }}>
                  <AccentButton onClick={handleAdd} variant="contained" fullWidth startIcon={<AddIcon sx={{ fontSize: '16px !important' }} />} disabled={!canAdd}
                    sx={{ height: 42, borderRadius: '10px', bgcolor: canAdd ? T.accent : '#cfcfcf', color: canAdd ? '#fff' : '#7a7a7a', boxShadow: canAdd ? `0 2px 10px ${alpha(T.accent, 0.32)}` : 'none', '&:hover': { bgcolor: canAdd ? T.accentDark : '#cfcfcf' }, '&:disabled': { bgcolor: '#cfcfcf !important', color: '#7a7a7a !important', boxShadow: 'none !important', transform: 'none !important' } }}>
                    {loading ? 'Submitting…' : 'Add leave request'}
                  </AccentButton>
                </Box>
              </Box>
            </SectionCard>
          </AddFormShell>

          {/* RIGHT: Records */}
          <Grid item xs={12} lg={embedded ? 12 : 8}>
            {txPanelOpen ? (
              <TransactionLogsSurface variant="panel"
                logs={filteredTxLogs} totalCount={txLogs.length} filteredTotal={filteredTxLogs.length}
                loading={txLoading} error={txError}
                employeeNames={employeeNames} leaveTypes={leaveTypes}
                auditPage={auditPage} setAuditPage={setAuditPage}
                searchTerm={txSearchTerm} setSearchTerm={setTxSearchTerm}
                actionFilter={txActionFilter} setActionFilter={setTxActionFilter}
                leaveFilter={txLeaveFilter} setLeaveFilter={setTxLeaveFilter}
                kindMap={kindMap} getTxKind={getTxKind} renderTxSentence={renderTxSentence}
                onClose={() => setTxPanelOpen(false)}
                onOpenModal={() => { setTxPanelOpen(false); setTxModalOpen(true); setAuditPage(1); }}
                onExpandPanel={() => {}}
              />
            ) : (
              <Box sx={{ height: embedded ? 'calc(100dvh - 250px)' : 'calc(100vh - 280px)', minHeight: embedded ? 420 : undefined, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Tabs
                  value={rightTab}
                  onChange={(_, v) => {
                    setRightTab(v);
                    // Open the history of the employee already chosen in the form
                    if (v === 'employee' && !ehEmp && newRequest?.employeeNumber) setEhEmp(newRequest.employeeNumber);
                  }}
                  sx={{
                    minHeight: 38, flexShrink: 0, borderBottom: `1px solid ${T.divider}`,
                    '& .MuiTabs-indicator': { bgcolor: T.accent, height: 2, borderRadius: '2px 2px 0 0' },
                    '& .MuiTab-root': { minHeight: 38, py: 0.5, px: 2, textTransform: 'none', fontWeight: 600, fontSize: '0.8rem', color: T.muted },
                    '& .Mui-selected': { color: `${T.text} !important` },
                  }}
                >
                  <Tab value="records" icon={<FormatListBulletedIcon sx={{ fontSize: 15 }} />} iconPosition="start" label="Leave requests" />
                  <Tab value="history" icon={<AccessTime sx={{ fontSize: 15 }} />} iconPosition="start" label="Transaction history" />
                  <Tab value="employee" icon={<PersonIcon sx={{ fontSize: 15 }} />} iconPosition="start" label="Employee history" />
                </Tabs>
                {rightTab === 'history' ? (
                  <TransactionHistoryTab
                    logs={filteredHistLogs} totalCount={txLogs.length} counts={histCounts}
                    loading={txLoading} error={txError}
                    employeeNames={employeeNames} leaveTypes={leaveTypes}
                    page={histPage} setPage={setHistPage} perPage={histPerPage} setPerPage={setHistPerPage}
                    searchTerm={histSearch} setSearchTerm={setHistSearch}
                    actionFilter={histAction} setActionFilter={setHistAction}
                    leaveFilter={histLeave} setLeaveFilter={setHistLeave}
                    dateFilter={histDate} setDateFilter={setHistDate}
                    kindMap={kindMap} getTxKind={getTxKind} renderTxSentence={renderTxSentence}
                    emptyTitle="No transactions yet"
                    emptyText="Requests, approvals, assignments, voids and deletions will appear here."
                  />
                ) : rightTab === 'employee' ? (
                  <TransactionLogsSurface variant="tab"
                    logs={filteredEhLogs} totalCount={ehLogs.length} filteredTotal={filteredEhLogs.length}
                    loading={ehLoading} error={ehError}
                    employeeNames={employeeNames} leaveTypes={leaveTypes}
                    auditPage={ehPage} setAuditPage={setEhPage}
                    searchTerm={ehSearch} setSearchTerm={setEhSearch}
                    actionFilter={ehAction} setActionFilter={setEhAction}
                    leaveFilter={ehLeave} setLeaveFilter={setEhLeave}
                    kindMap={kindMap} getTxKind={getTxKind} renderTxSentence={renderTxSentence}
                    emptyTitle={ehEmp ? 'No recorded changes for this employee.' : 'Select an employee'}
                    emptyText={ehEmp ? 'Requests, approvals, assignments, voids and deletions will appear here.' : 'Choose a person above to see every change made on their leave.'}
                    headerSlot={(
                      <Box sx={{ px: 3, py: 2, borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
                        <Autocomplete
                          value={employeeOptions.find((o) => String(o.employeeNumber) === String(ehEmp)) || null}
                          onChange={(e, v) => { setEhEmp(v?.employeeNumber || ''); setEhSearch(''); setEhAction('all'); setEhLeave('all'); }}
                          options={employeeOptions} autoHighlight
                          getOptionLabel={(o) => {
                            if (!o) return '';
                            const label = o._displayName || buildDisplayName(o);
                            return o.employeeNumber ? `${label} (${o.employeeNumber})` : label;
                          }}
                          isOptionEqualToValue={(o, v) => o.employeeNumber === v.employeeNumber}
                          filterOptions={(options, { inputValue }) => { const s = inputValue.toLowerCase().trim(); if (!s) return options.slice(0, 80); return options.filter((o) => (o._searchKey || '').includes(s)).slice(0, 80); }}
                          renderOption={(props, option) => {
                            const { key, ...rest } = props;
                            return (
                              <li key={key} {...rest}>
                                <EmployeeProfileRow employee={option} deptMap={deptMap} empCatMap={empCatMap} sexMap={sexMap} />
                              </li>
                            );
                          }}
                          renderInput={(params) => (
                            <FieldInput {...params} fullWidth size="small" placeholder="Search employee name or ID to view their history…"
                              InputProps={{ ...params.InputProps, startAdornment: (<><InputAdornment position="start"><PersonIcon sx={{ fontSize: 15, color: T.muted }} /></InputAdornment>{params.InputProps.startAdornment}</>) }}
                            />
                          )}
                          sx={{ flex: 1 }}
                          noOptionsText="No employees found"
                        />
                        <Tooltip title="Reload this employee's history">
                          <span>
                            <IconButton size="small" onClick={() => fetchEmployeeHistory(ehEmp)} disabled={!ehEmp || ehLoading}
                              sx={{ width: 34, height: 34, borderRadius: 1.5, border: `1px solid ${T.accentBorder}`, color: T.accent }}>
                              <RefreshIcon sx={{ fontSize: 17 }} />
                            </IconButton>
                          </span>
                        </Tooltip>
                      </Box>
                    )}
                  />
                ) : (
              <SectionCard sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                {/* Toolbar */}
                <Box sx={{ px: 2.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: '#f8eeee', flexShrink: 0 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                      <Box sx={{ width: 30, height: 30, borderRadius: '8px', bgcolor: LR.tile, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <FormatListBulletedIcon sx={{ fontSize: 16, color: T.accent }} />
                      </Box>
                      <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: LR.title }}>Leave request records</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      <Tooltip title={selectMode ? 'Exit Selection Mode' : 'Select Multiple'}>
                        <Button onClick={toggleSelectMode} size="small"
                          startIcon={selectMode ? <CheckBoxIcon sx={{ fontSize: '15px !important' }} /> : <CheckBoxOutlineBlankIcon sx={{ fontSize: '15px !important' }} />}
                          sx={{ textTransform: 'none', fontSize: '0.76rem', fontWeight: 700, px: 1.5, height: 34, borderRadius: '10px', bgcolor: selectMode ? T.accent : '#fff', color: selectMode ? '#fff' : T.text, border: `1px solid ${selectMode ? T.accent : T.accentBorder}`, '&:hover': { bgcolor: selectMode ? T.accentDark : T.accentFaint, borderColor: T.accent } }}>
                          {selectMode ? 'Cancel' : 'Select'}
                        </Button>
                      </Tooltip>
                      <ToggleButtonGroup value={viewMode} exclusive onChange={(_, v) => v && setViewMode(v)} size="small"
                        sx={{ bgcolor: '#fff', borderRadius: '10px', '& .MuiToggleButton-root': { px: 1.1, height: 34, border: `1px solid ${T.accentBorder}`, color: T.muted, '&:first-of-type': { borderRadius: '10px 0 0 10px' }, '&:last-of-type': { borderRadius: '0 10px 10px 0' }, '&.Mui-selected': { bgcolor: T.accent, color: '#fff', borderColor: T.accent, '&:hover': { bgcolor: T.accentDark } } } }}>
                        <ToggleButton value="grid"><GridViewIcon sx={{ fontSize: 16 }} /></ToggleButton>
                        <ToggleButton value="list"><LinesIcon sx={{ fontSize: 16 }} /></ToggleButton>
                      </ToggleButtonGroup>
                    </Box>
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
                    {[{ label: 'All', value: 'all' }, { label: 'Today', value: 'today' }, { label: 'Last 7 days', value: 'last7' }, { label: 'This month', value: 'monthly' }].map((range) => (
                      <FilterPill key={range.value} active={dateRangeFilter === range.value} onClick={() => setDateRangeFilter(range.value)}>{range.label}</FilterPill>
                    ))}
                    <Box sx={{ flex: 1 }} />
                    <FormControl size="small" sx={{ minWidth: 130 }}>
                      <Select value={leaveTypeFilter} onChange={(e) => { setLeaveTypeFilter(e.target.value); setPage(0); }} displayEmpty sx={{ ...selectSx, fontSize: '0.78rem', fontWeight: 600 }}>
                        <MenuItem value="all">All types</MenuItem>
                        {leaveTypes.map((t) => <MenuItem key={t.leave_code} value={t.leave_code}>{t.leave_code} — {t.leave_description}</MenuItem>)}
                      </Select>
                    </FormControl>
                    <Box>
                      <FieldLabel>Leave date(s)</FieldLabel>
                      <FieldInput type="date" size="small" value={dateFiledFilter}
                        onChange={(e) => { setDateFiledFilter(e.target.value); setPage(0); }}
                        sx={{ minWidth: 150, '& input': { fontSize: '0.78rem' } }}
                      />
                    </Box>
                  </Box>

                  <FieldInput size="small" placeholder="Search by name or employee ID…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} fullWidth sx={{ mb: 1.5 }}
                    InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 15, color: T.muted }} /></InputAdornment> }}
                  />

                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    {[{ label: 'All', value: 'all', count: counts.all, color: T.accent }, { label: 'Pending', value: '0', count: counts['0'], color: '#E65100' }, { label: 'Supervisor', value: '1', count: counts['1'], color: '#1565C0' }, { label: 'HR', value: '2', count: counts['2'], color: '#2E7D32' }, { label: 'Denied', value: '3', count: counts['3'], color: '#C62828' }].map((f) => {
                      const active = statusFilter === f.value;
                      return (
                        <Box key={f.value} component="button" type="button" onClick={() => { setStatusFilter(f.value); setPage(0); }}
                          sx={{ flex: 1, minWidth: 96, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, borderRadius: '10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700,
                            bgcolor: active ? f.color : alpha(f.color, 0.07), color: active ? '#fff' : f.color, border: `1px solid ${active ? f.color : alpha(f.color, 0.4)}`, transition: 'all 0.15s', '&:hover': { bgcolor: active ? f.color : alpha(f.color, 0.14) } }}>
                          <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'currentColor' }} />
                          {f.label}
                          <Box component="span" sx={{ fontSize: '0.66rem', fontWeight: 700, px: 0.9, py: 0.1, borderRadius: 999, bgcolor: active ? 'rgba(255,255,255,0.22)' : alpha(f.color, 0.12) }}>{f.count}</Box>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>

                {/* Records list */}
                <Box sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', p: viewMode === 'list' && paged.length > 0 ? 0 : 2, '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                  {paged.length === 0 ? (
                    <Box sx={{ py: 8, textAlign: 'center' }}>
                      <Box sx={{ width: 54, height: 54, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2 }}>
                        <EventNote sx={{ fontSize: 26, color: alpha(T.accent, 0.35) }} />
                      </Box>
                      <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.text, mb: 0.5 }}>
                        {embedded && requestList.length === 0
                          ? `No leave requests${periodScoped && periodLabel ? ` in ${periodLabel}` : ''}${employeeScoped ? ` for #${ctxEmployee}` : ''}`
                          : leaveRequests.length === 0 ? 'No leave requests yet' : 'No records match your search'}
                      </Typography>
                      <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>
                        {embedded && requestList.length === 0
                          ? 'You can file one directly from here.'
                          : leaveRequests.length === 0 ? 'Use the form on the left to add a request.' : 'Try a different filter or search term.'}
                      </Typography>
                      {embedded && requestList.length === 0 && (
                        <Button onClick={() => setAddOpen(true)} startIcon={<AddIcon />} sx={{ mt: 2, px: 2.5, height: 36, borderRadius: '10px', textTransform: 'none', fontSize: '0.78rem', fontWeight: 700, color: '#fff', bgcolor: T.accent, '&:hover': { bgcolor: T.accentDark } }}>
                          File leave request
                        </Button>
                      )}
                      {requestList.length > 0 && (
                        <Button onClick={resetRecordFilters} sx={{ mt: 2, px: 2.5, height: 36, borderRadius: '10px', textTransform: 'none', fontSize: '0.78rem', fontWeight: 700, color: '#fff', bgcolor: T.accent, '&:hover': { bgcolor: T.accentDark } }}>
                          Reset filters
                        </Button>
                      )}
                    </Box>
                  ) : viewMode === 'grid' ? (
                    <Grid container spacing={1.5} alignItems="stretch">
                      {paged.map((req) => {
                        const type       = getType(req.leave_code);
                        const locked     = isRecordLocked(req);
                        const isSelected = selectedRequests.includes(req.id);
                        const balanceDisplay = getRequestBalanceDisplay(req, remainingByEmpCode);
                        return (
                          <Grid item xs={12} sm={3} key={req.id} sx={{ display: 'flex' }}>
                            <Box onClick={() => { if (selectMode && !locked) handleSelectRequest(req.id); else setViewRequest({ ...req }); }}
                              sx={{ width: '100%', display: 'flex', flexDirection: 'column', p: 2, borderRadius: 2, cursor: 'pointer', opacity: locked ? 0.62 : 1, bgcolor: isSelected ? T.accentFaint : '#fff', border: isSelected ? `1.5px solid ${T.accent}` : `1px solid ${T.accentBorder}`, position: 'relative', transition: 'all 0.13s', '&:hover': { bgcolor: T.rowHover, borderColor: T.accent } }}>
                              {selectMode && !locked && (<Checkbox checked={isSelected} onChange={() => handleSelectRequest(req.id)} onClick={(e) => e.stopPropagation()} sx={{ position: 'absolute', top: 4, right: 4, p: 0, color: T.accent, '&.Mui-checked': { color: T.accent } }} size="small" />)}
                              {locked && (<Box sx={{ position: 'absolute', top: 6, right: 6 }}><LockIcon sx={{ fontSize: 11, color: T.faint }} /></Box>)}
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}><PersonIcon sx={{ fontSize: 12, color: T.faint }} /><Typography sx={{ fontSize: '0.7rem', color: T.faint }}>{req.employeeNumber}</Typography></Box>
                              <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text, mb: 0.25 }} noWrap>{employeeNames[req.employeeNumber] || 'Loading…'}</Typography>
                              <Typography sx={{ fontSize: '0.75rem', color: T.muted, mb: 0.75, flexGrow: 1 }}>applied for <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>{type.leave_description || req.leave_code}</Box></Typography>
                              {balanceDisplay && (
                                <Box sx={{ mb: 0.75 }}>
                                  <RequestBalanceBadge display={balanceDisplay} compact />
                                </Box>
                              )}
                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}><CalendarMonth sx={{ fontSize: 11, color: T.faint }} /><Typography sx={{ fontSize: '0.7rem', color: T.muted }}>{formatDateRange(req.leave_date)}</Typography></Box>
                                <StatusPill status={req.status} hrReviewed={Boolean(req.hr_review_saved)} />
                              </Box>
                            </Box>
                          </Grid>
                        );
                      })}
                    </Grid>
                  ) : (
                    <>
                      <Box sx={{ px: 2.5, py: 1.1, display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.3fr) minmax(0,1.1fr) minmax(0,1.1fr) 128px', gap: 1.5, alignItems: 'center', bgcolor: '#f8eeee', borderBottom: `1px solid ${T.divider}`, position: 'sticky', top: 0, zIndex: 1 }}>
                        {['Employee', 'Leave type', 'Leave date(s)', 'Date filed', 'Status'].map((col) => (
                          <Typography key={col} sx={{ fontSize: '0.64rem', fontWeight: 700, color: '#8c8c8c', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{col}</Typography>
                        ))}
                      </Box>
                      {paged.map((req) => {
                        const locked     = isRecordLocked(req);
                        const isSelected = selectedRequests.includes(req.id);
                        const dept       = deptMap[String(req.employeeNumber ?? '').trim()];
                        return (
                          <Box key={req.id} onClick={() => { if (selectMode && !locked) handleSelectRequest(req.id); else setViewRequest({ ...req }); }}
                            sx={{ px: 2.5, py: 1.4, display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.3fr) minmax(0,1.1fr) minmax(0,1.1fr) 128px', gap: 1.5, alignItems: 'center', cursor: 'pointer', opacity: locked ? 0.62 : 1, bgcolor: isSelected ? T.accentFaint : '#fff', borderBottom: `1px solid ${T.divider}`, transition: 'background 0.13s ease', '&:hover': { bgcolor: T.rowHover } }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                              {selectMode && !locked && (<Checkbox checked={isSelected} onChange={() => handleSelectRequest(req.id)} onClick={(e) => e.stopPropagation()} sx={{ p: 0, color: T.accent, '&.Mui-checked': { color: T.accent } }} size="small" />)}
                              <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text, lineHeight: 1.3 }} noWrap>{employeeNames[req.employeeNumber] || 'Loading…'}</Typography>
                                <Typography sx={{ fontSize: '0.66rem', color: T.muted, lineHeight: 1.3 }} noWrap>{req.employeeNumber}{dept ? ` · ${dept}` : ''}</Typography>
                              </Box>
                            </Box>
                            <Typography sx={{ fontSize: '0.78rem', color: T.text }} noWrap>{getType(req.leave_code).leave_description || req.leave_code}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', color: T.text }} noWrap>{formatShortDates(req.leave_date)}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', color: T.text }} noWrap>{formatFiled(req)}</Typography>
                            <Box><StatusPill status={req.status} hrReviewed={Boolean(req.hr_review_saved)} /></Box>
                          </Box>
                        );
                      })}
                    </>
                  )}
                </Box>

                {/* Bulk action toolbar */}
                {selectMode && (
                  <Slide direction="up" in={selectMode} mountOnEnter unmountOnExit>
                    <Box sx={{ px: 3, py: 1.75, borderTop: `2px solid ${T.accent}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Checkbox checked={selectedRequests.length === paged.length && paged.length > 0} indeterminate={selectedRequests.length > 0 && selectedRequests.length < paged.length} onChange={handleSelectAll} sx={{ color: T.accent, '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: T.accent } }} size="small" />
                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: T.accent }}>{selectedRequests.length === 0 ? 'Select items' : `${selectedRequests.length} selected`}</Typography>
                      </Box>
                      <Box sx={{ display: 'flex', gap: 1 }}>
                        {[{ label: 'Supervisor', status: 1, color: '#1565C0', hov: '#0D47A1', Icon: CheckCircle }, { label: 'HR Credit Review', status: 2, color: '#2E7D32', hov: '#1B5E20', Icon: DoneAllIcon }, { label: 'Deny', status: 3, color: '#C62828', hov: '#B71C1C', Icon: ThumbDownIcon }].map(({ label, status, color, hov, Icon }) => (
                          <AccentButton key={label} onClick={() => handleBulkStatusUpdate(status)} disabled={selectedRequests.length === 0 || bulkLoading} variant="contained" size="small"
                            startIcon={bulkLoading ? <CircularProgress size={11} /> : <Icon sx={{ fontSize: '13px !important' }} />}
                            sx={{ fontSize: '0.72rem', px: 1.25, height: 28, bgcolor: color, '&:hover': { bgcolor: hov }, '&:disabled': { bgcolor: '#ccc' } }}>
                            {label}
                          </AccentButton>
                        ))}
                      </Box>
                    </Box>
                  </Slide>
                )}

                {filtered.length > 0 && (
                  <PagerFooter from={page * rowsPerPage + 1} to={Math.min((page + 1) * rowsPerPage, filtered.length)} total={filtered.length} noun="records"
                    rowsPerPage={rowsPerPage} rowOptions={[6, 12, 24, 48]} onRowsPerPage={(n) => { setRowsPerPage(n); setPage(0); }}
                    page={page + 1} totalPages={Math.max(1, Math.ceil(filtered.length / rowsPerPage))} onPage={(p) => setPage(p - 1)} />
                )}
              </SectionCard>
                )}
              </Box>
            )}
          </Grid>
        </Grid>

        {/* Transaction Logs Modal */}
        <Modal open={txModalOpen} onClose={() => setTxModalOpen(false)} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
          <Fade in={txModalOpen}>
            <Box sx={{ width: '100%', maxWidth: 620 }}>
              <TransactionLogsSurface variant="modal"
                logs={filteredTxLogs} totalCount={txLogs.length} filteredTotal={filteredTxLogs.length}
                loading={txLoading} error={txError}
                employeeNames={employeeNames} leaveTypes={leaveTypes}
                auditPage={auditPage} setAuditPage={setAuditPage}
                searchTerm={txSearchTerm} setSearchTerm={setTxSearchTerm}
                actionFilter={txActionFilter} setActionFilter={setTxActionFilter}
                leaveFilter={txLeaveFilter} setLeaveFilter={setTxLeaveFilter}
                kindMap={kindMap} getTxKind={getTxKind} renderTxSentence={renderTxSentence}
                onClose={() => setTxModalOpen(false)}
                onOpenModal={() => { setTxPanelOpen(false); setTxModalOpen(true); setAuditPage(1); }}
                onExpandPanel={() => { setTxPanelOpen(true); setTxModalOpen(false); setAuditPage(1); }}
              />
            </Box>
          </Fade>
        </Modal>

        {/* Holiday override prompt */}
        <Modal open={nonWorkingPrompt.open} onClose={nonWorkingPrompt.busy ? undefined : () => setNonWorkingPrompt((p) => ({ ...p, open: false }))} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, zIndex: 1700 }}>
          <Box sx={{ ...modalPaperSx, maxWidth: 460 }}>
            <ModalHeader icon={WarningIcon} tone="#F57C00" title="File on a holiday?" subtitle="HR override · reason required"
              onClose={nonWorkingPrompt.busy ? undefined : () => setNonWorkingPrompt((p) => ({ ...p, open: false }))} />
            <Box sx={{ p: 2, bgcolor: LR.panelBg }}>
              <Box sx={{ px: 2, py: 1.75, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${LR.cardLine}` }}>
                <Alert severity="warning" sx={{ mb: 1.5, fontSize: '0.78rem', borderRadius: '10px' }}>{nonWorkingPrompt.message}</Alert>
                <Typography sx={{ fontSize: '0.74rem', color: T.muted, mb: 1.25, lineHeight: 1.55 }}>
                  Continue only if this employee works on this holiday (special schedule). The reason is saved to the employee's transaction log.
                </Typography>
                <TextField fullWidth size="small" multiline minRows={2} label="Reason (required)" value={nonWorkingPrompt.reason}
                  onChange={(e) => setNonWorkingPrompt((p) => ({ ...p, reason: e.target.value }))} disabled={nonWorkingPrompt.busy}
                  sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, fontSize: '0.85rem', '& fieldset': { borderColor: LR.line }, '&:hover fieldset': { borderColor: T.accent }, '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 } }, '& .MuiInputLabel-root.Mui-focused': { color: T.accent } }} />
              </Box>
            </Box>
            <ModalFooter>
              <ModalGhostBtn disabled={nonWorkingPrompt.busy} onClick={() => setNonWorkingPrompt((p) => ({ ...p, open: false }))}>Cancel</ModalGhostBtn>
              <ModalPrimaryBtn disabled={nonWorkingPrompt.busy || !String(nonWorkingPrompt.reason).trim()} onClick={confirmNonWorkingOverride}
                icon={nonWorkingPrompt.busy ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : null}>
                File with override
              </ModalPrimaryBtn>
            </ModalFooter>
          </Box>
        </Modal>

        {/* HR final approval — manager unavailable */}
        <Modal open={hrFallback.open} onClose={() => setHrFallback((p) => ({ ...p, open: false }))} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, zIndex: 1700 }}>
          <Box sx={{ ...modalPaperSx, maxWidth: 520, maxHeight: '92vh' }}>
            <ModalHeader icon={HelpOutlineIcon} title="Manager override" subtitle="Manager unavailable · reason required"
              onClose={() => setHrFallback((p) => ({ ...p, open: false }))} />
            <Box sx={{ p: 2, bgcolor: LR.panelBg, overflowY: 'auto', minHeight: 0 }}>
              <Box sx={{ px: 2, py: 1.75, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${LR.cardLine}` }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text, mb: 0.5 }}>Why is the manager unavailable?</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: T.muted, mb: 1.25, lineHeight: 1.55 }}>
                  HR will stand in for the manager&rsquo;s pre-approval so this request can move on to the HR credit review. No credits are deducted at this step. This reason and your name are recorded in the audit trail.
                </Typography>
                <TextField fullWidth size="small" multiline minRows={3} autoFocus value={hrFallback.reason}
                  onChange={(e) => setHrFallback((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="State why the manager cannot act on this request."
                  inputProps={{ maxLength: 1000 }}
                  helperText={`${hrFallback.reason.trim().length} / 1000 characters · at least 10`}
                  sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2, fontSize: '0.85rem', bgcolor: '#fff', '& fieldset': { borderColor: LR.line }, '&:hover fieldset': { borderColor: T.accent }, '&.Mui-focused fieldset': { borderColor: T.accent } } }} />
                <ReasonSuggestions items={FALLBACK_REASON_SUGGESTIONS} value={hrFallback.reason} onPick={(text) => setHrFallback((p) => ({ ...p, reason: text }))} />
              </Box>
            </Box>
            <ModalFooter>
              <ModalGhostBtn onClick={() => setHrFallback((p) => ({ ...p, open: false }))}>Cancel</ModalGhostBtn>
              <ModalPrimaryBtn disabled={hrFallback.reason.trim().length < 10 || hrApproveModal.loading || bulkLoading}
                onClick={() => {
                  const r = hrFallback.reason.trim(); const bulkIds = hrFallback.bulkIds;
                  setHrFallback({ open: false, reason: '' });
                  if (bulkIds?.length) submitBulkManagerOverride(bulkIds, r); else confirmHrApprove(true, r);
                }}
                icon={<CheckCircle sx={{ fontSize: 15 }} />}>
                Override manager step
              </ModalPrimaryBtn>
            </ModalFooter>
          </Box>
        </Modal>

        {/* HR Approve bulk modal */}
        <Modal open={hrApproveModal.open} onClose={hrApproveModal.loading ? undefined : closeHrApproveModal} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, zIndex: 1600 }}>
          <Box sx={{ ...modalPaperSx, maxWidth: 480, maxHeight: '92vh' }}>
            <ModalHeader icon={DoneAllIcon} title="HR approval · bulk deduction"
              subtitle={`${hrApproveModal.pendingBulkIds?.length ?? 0} request(s) selected`}
              onClose={hrApproveModal.loading ? undefined : closeHrApproveModal} />
            <Box sx={{ p: 2, bgcolor: LR.panelBg, overflowY: 'auto', minHeight: 0 }}>
              <StepCard step={1} title="Deduction" right={<MiniChip>HR approved on confirm</MiniChip>}>
                {hrApproveModal.loadingContext ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={36} sx={{ color: T.accent }} /></Box>
                ) : (
                  <>
                    <Typography sx={{ fontSize: '0.78rem', color: T.text, lineHeight: 1.6 }}>
                      Approving <strong>{hrApproveModal.pendingBulkIds?.length ?? 0}</strong> request(s). Sample row uses employee #
                      <strong>{leaveRequests.find((r) => r.id === hrApproveModal.pendingBulkIds[0])?.employeeNumber ?? '—'}</strong> for category reference.
                    </Typography>
                    <HrDeductionPanel modal={hrApproveModal} setModal={setHrApproveModal} disabled={hrApproveModal.loading} balances={[]} />
                  </>
                )}
              </StepCard>
            </Box>
            <ModalFooter>
              <ModalGhostBtn disabled={hrApproveModal.loading || hrApproveModal.loadingContext} onClick={closeHrApproveModal}>Cancel</ModalGhostBtn>
              <ModalPrimaryBtn disabled={hrApproveModal.loading || hrApproveModal.loadingContext} onClick={() => confirmHrApprove()}
                icon={hrApproveModal.loading ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <CheckCircle sx={{ fontSize: 15 }} />}>
                Confirm HR approval
              </ModalPrimaryBtn>
            </ModalFooter>
          </Box>
        </Modal>
      </Box>
    </Fade>
  );
};


export default LeaveRequest;