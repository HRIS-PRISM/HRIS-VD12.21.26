import API_BASE_URL from '../../apiConfig';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import axios from 'axios';
import { logAttendanceModuleAction } from '../../utils/moduleEmployeeSearchAudit';
import { parseOfficialTimeToSeconds, formatOfficialAttendanceSeconds } from '../../utils/officialAttendanceFromDailyRows';
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Card,
  Avatar,
  IconButton,
  Fade,
  alpha,
  Chip,
  styled,
  CircularProgress,
  Select,
  MenuItem,
  ListSubheader,
  Dialog,
  Drawer,
  Checkbox,
  Tooltip,
  Collapse,
  TextField,
  InputAdornment,
  Grid,
  Button,
  Tabs,
  Tab,
  Pagination,
} from '@mui/material';
import {
  Summarize,
  SummarizeOutlined,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Save as SaveIcon,
  Cancel as CancelIcon,
  Close as CloseIcon,
  CheckCircle as CheckCircleIcon,
  Check as CheckIcon,
  Warning as WarningIcon,
  Error as ErrorIcon,
  Info as InfoIcon,
  Person,
  CalendarToday,
  Refresh,
  ViewColumn,
  Assignment,
  Groups as GroupsIcon,
  ChevronRight as ChevronRightIcon,
  Search,
  Business as BusinessIcon,
  CategoryOutlined as CategoryIcon,
  KeyboardArrowDown,
} from '@mui/icons-material';
import { useNavigate, useLocation } from 'react-router-dom';
import useAttendanceWorkflow from '../../hooks/useAttendanceWorkflow';
import AttendanceWorkflowNav from './AttendanceWorkflowNav';
import AttendanceEmployeeSearchField from './AttendanceEmployeeSearchField';
import AttendanceDateTile from './AttendanceDateTile';
import { OVERALL_TIME_FIELD_KEYS } from './overallAttendanceMerge';

/**
 * True for rows written by "Save to Summary" (they carry the totals, even "00:00:00").
 * Rows created only by a module search's daily late/undertime upsert have all totals NULL.
 */
const isSavedSummaryRow = (row) =>
  OVERALL_TIME_FIELD_KEYS.some((key) => row?.[key] != null && String(row[key]).trim() !== '');
import {
  ATTENDANCE_COMPACT_PAGE_SX,
  AttendanceFilterHeader,
  AttendanceFilterSectionLabel,
  AttendanceFilterYearQuickRow,
  AttendanceFilterMonthHeader,
  AttendanceFilterMonthGrid,
  AttendanceFilterSummaryBox,
  AttendanceFilterToggleRow,
  applyQuickDateRange,
  filterCompactSelectSx,
  filterSidebarCardSx,
  filterPanelScrollSx,
  attendanceMainPanelHeightSx,
} from './attendanceFilterLayout';
import {
  classifyRecordsForPayroll,
  employmentCategoryLabel as payrollCategoryLabel,
  isJobOrderEmploymentCategory,
  recordEmployeeNumber,
} from '../../utils/regularPayrollFromAttendance';
import { useSystemSettings } from '../../hooks/useSystemSettings';
import {
  useCRUDButtonStyles,
  useCRUDButtonStylesOutlined,
} from '../../hooks/useCRUDButtonStyles';
import usePageAccess from '../../hooks/usePageAccess';
import useAttendanceRealtimeRefresh from '../../hooks/useAttendanceRealtimeRefresh';
import AccessDenied from '../AccessDenied';
import LoadingOverlay from '../LoadingOverlay';
import SuccessfulOverlay from '../SuccessfulOverlay';
import AttendanceRosterSidebar, { pad2, rosterDisplayName } from './AttendanceRosterSidebar';
import { resolveAttendanceModuleFromEmployment } from '../../utils/earningsEmpCatRules';
import DepartmentAutocomplete from '../shared/DepartmentAutocomplete';

// ─── Theme tokens ─────────────────────────────────────────────────────────────
// Base values match the other Attendance modules (AttendanceState, AttendanceDevice,
// AttendanceModification, attendanceFilterLayout's FILTER_T).
const T = {
  accent:       '#6d2323',
  accentDark:   '#5a1d1d',
  accentMid:    '#8B4545',
  accentFaint:  'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  accentHover:  'rgba(109,35,35,0.10)',
  rowOdd:       'rgba(109,35,35,0.025)',
  rowHover:     'rgba(109,35,35,0.055)',
  text:         '#1a1a1a',
  muted:        '#6b6b6b',
  faint:        '#a0a0a0',
  surface:      '#ffffff',
  page:         '#faf7f5',
  divider:      'rgba(0,0,0,0.08)',
  tardiness:    { bg: 'rgba(230,81,0,0.08)',   color: '#e65100', border: 'rgba(230,81,0,0.28)'   },
  rendered:     { bg: 'rgba(21,128,61,0.08)',  color: '#166534', border: 'rgba(21,128,61,0.35)'  },
  absent:       { bg: 'rgba(183,28,28,0.08)',  color: '#b71c1c', border: 'rgba(183,28,28,0.28)'  },
  halfDay:      { bg: 'rgba(106,27,154,0.08)', color: '#6a1b9a', border: 'rgba(106,27,154,0.28)' },
  holiday:      { bg: 'rgba(245,124,0,0.09)',  color: '#f57c00', border: 'rgba(245,124,0,0.28)'   },
  leave:        { bg: 'rgba(46,125,50,0.09)',  color: '#2e7d32', border: 'rgba(46,125,50,0.28)'   },
  suspended:    { bg: 'rgba(211,47,47,0.09)',  color: '#d32f2f', border: 'rgba(211,47,47,0.28)'   },
};

// Card radius / shadow / border / header gradient shared with the other Attendance modules.
const R = { card: '12px', panel: '10px', control: '8px', pill: 999 };
const SHADOW_CARD = '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)';
const SHADOW_CARD_HOVER = '0 2px 8px rgba(109,35,35,0.08), 0 14px 36px -8px rgba(0,0,0,0.10)';
const SHADOW_DIALOG = '0 24px 64px -16px rgba(40,10,10,0.32), 0 4px 12px rgba(0,0,0,0.06)';
const HAIRLINE = '0.5px solid rgba(0,0,0,0.09)';
const NAME_COL_W = 280;
const ACTIONS_COL_W = 170;
const PERIOD_COL_W = 150;
const DATE_LIST_KEYS = new Set(['_absentTotalDays', '_halfTotalDays']);
const PANEL_HEADER_BG = 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)';

const compactFieldSx = {
  '& .MuiOutlinedInput-root': {
    borderRadius: '8px', fontSize: '0.78rem', bgcolor: '#fff',
    transition: 'border-color 0.18s ease, box-shadow 0.18s ease',
    '& fieldset': { borderColor: T.accentBorder, transition: 'border-color 0.18s ease' },
    '&:hover fieldset': { borderColor: 'rgba(109,35,35,0.28)' },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: '1.5px', boxShadow: '0 0 0 3px rgba(109,35,35,0.10)' },
  },
  '& .MuiOutlinedInput-input': { py: '7px', px: 1.25 },
};

const containedBtnSx = {
  textTransform: 'none', fontWeight: 600, fontSize: '0.78rem', borderRadius: '8px',
  bgcolor: T.accent, color: '#fff',
  px: 1.75, py: 0.55,
  background: `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`,
  boxShadow: `0 1px 2px rgba(109,35,35,0.20), 0 6px 14px -4px ${alpha(T.accent, 0.42)}`,
  transition: 'box-shadow 0.18s ease, background 0.18s ease',
  '&:hover': {
    bgcolor: T.accentDark,
    background: `linear-gradient(180deg, ${T.accentDark} 0%, #4a1717 100%)`,
    boxShadow: `0 2px 4px rgba(109,35,35,0.24), 0 10px 22px -4px ${alpha(T.accent, 0.55)}`,
  },
  '&.Mui-disabled': { bgcolor: alpha(T.accent, 0.35), color: '#fff', background: alpha(T.accent, 0.35) },
};
const MONTH_FULL = ['January','February','March','April','May','June','July','August','September','October','November','December'];

const pageCss = `
@keyframes shimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes blink {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.55; }
}
.oa-btn:focus-visible {
  outline: 2px solid ${T.accent};
  outline-offset: 2px;
}
.oa-input:focus {
  border-color: ${T.accent} !important;
  box-shadow: 0 0 0 3px rgba(109,35,35,0.12);
}
@media (prefers-reduced-motion: reduce) {
  .oa-anim { animation: none !important; }
}`;

const getInitials = (name) => {
  const parts = String(name || '')
    .replace(/[^A-Za-z\s,.-]/g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (parts.length === 0) return '#';
  return (parts[0][0] + (parts.length > 1 ? parts[1][0] : '')).toUpperCase();
};

const hasValue = (v) => v != null && String(v).trim() !== '';

// Total Tardiness = Late + Absent + Half-day shortfall. Late is the editable part (Earnings reads it).
const tardinessFromParts = (r) => {
  const sec = (v) => parseOfficialTimeToSeconds(v) ?? 0;
  return formatOfficialAttendanceSeconds(sec(r?.lateTotalTime) + sec(r?.absentTime) + sec(r?.halfDayShortfallTime));
};
const hasNonZeroTime = (v) => hasValue(v) && /[1-9]/.test(String(v));

const monthRange = (year, monthIndex) => ({
  start: new Date(Date.UTC(year, monthIndex, 1)).toISOString().substring(0, 10),
  end:   new Date(Date.UTC(year, monthIndex + 1, 0)).toISOString().substring(0, 10),
});

const MODULE_LABELS = {
  DESIGNATED_40HRS: 'Faculty · 40 hrs (Designated)',
  FACULTY_30HRS:    'Faculty · 30 hrs',
  NON_TEACHING:     'Non-Teaching / Job Order',
};
const UNCLASSIFIED_LABEL = 'Other / Unclassified';
const MODULE_ORDER = ['DESIGNATED_40HRS', 'FACULTY_30HRS', 'NON_TEACHING'];

const CAT_TOKEN = {
  module:   (k) => `M:${k}`,
  unclass:  'U',
  category: (label) => `C:${label}`,
};

const moduleLabel = (key) => (key && MODULE_LABELS[key]) || UNCLASSIFIED_LABEL;

const Bone = ({ w = '100%', h = 14, r = 6, sx = {} }) => (
  <Box className="oa-anim" sx={{
    width: w, height: h, borderRadius: r,
    background: 'linear-gradient(90deg,rgba(109,35,35,0.06) 25%,rgba(109,35,35,0.12) 50%,rgba(109,35,35,0.06) 75%)',
    backgroundSize: '800px 100%',
    animation: 'shimmer 1.6s infinite linear',
    flexShrink: 0, ...sx,
  }} />
);

const OverallAttendanceWireframe = () => (
  <>
    <style>{pageCss}</style>
    <Box sx={ATTENDANCE_COMPACT_PAGE_SX}>
      <Box className="oa-anim" sx={{ borderRadius: R.card, overflow: 'hidden', border: HAIRLINE, bgcolor: '#fff', boxShadow: SHADOW_CARD, mb: 2, animation: 'blink 2s ease-in-out infinite' }}>
        <Box sx={{ px: 4, py: 3, background: PANEL_HEADER_BG, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <Box sx={{ width: 32, height: 32, borderRadius: R.panel, bgcolor: T.accentFaint }} />
            <Box><Bone w={230} h={18} sx={{ mb: 1 }} /><Bone w={300} h={10} /></Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 1.25 }}><Bone w={120} h={32} r={6} /><Bone w={36} h={36} r={18} /></Box>
        </Box>
      </Box>
      <Grid container spacing={2}>
        <Grid item xs={12} lg={3}>
          <Box className="oa-anim" sx={{ borderRadius: R.card, overflow: 'hidden', border: HAIRLINE, bgcolor: '#fff', boxShadow: SHADOW_CARD, height: { xs: 480, lg: 'calc(100vh - 280px)' }, animation: 'blink 2s ease-in-out 0.1s infinite' }}>
            <Box sx={{ px: 2, py: 1, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.divider}` }}><Bone w={110} h={10} /></Box>
            <Box sx={{ px: 2, py: 1.25 }}>
              <Box sx={{ display: 'flex', gap: '6px', mb: 1.25 }}>
                <Box sx={{ flex: 1, height: 28, borderRadius: '6px', border: `1px solid ${T.accentBorder}` }} />
                <Box sx={{ flex: 1, height: 28, borderRadius: '6px', border: `1px solid ${T.accentBorder}` }} />
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', mb: 1.5 }}>
                {Array.from({ length: 12 }).map((_, i) => (
                  <Box key={i} sx={{ height: 26, borderRadius: '5px', border: `1px solid ${T.accentBorder}` }} />
                ))}
              </Box>
              {[0, 1, 2, 3].map((i) => (
                <Box key={i} sx={{ mb: 1.25 }}>
                  <Bone w={80} h={8} sx={{ mb: 0.75 }} />
                  <Box sx={{ height: 30, borderRadius: '6px', border: `1px solid ${T.accentBorder}` }} />
                </Box>
              ))}
              <Box sx={{ height: 30, borderRadius: '6px', bgcolor: T.accent, opacity: 0.85 }} />
            </Box>
          </Box>
        </Grid>
        <Grid item xs={12} lg={9}>
          <Box className="oa-anim" sx={{ borderRadius: R.card, overflow: 'hidden', border: HAIRLINE, bgcolor: '#fff', boxShadow: SHADOW_CARD, height: { xs: 480, lg: 'calc(100vh - 280px)' }, animation: 'blink 2s ease-in-out 0.2s infinite' }}>
            <Box sx={{ px: 3, py: 2, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.divider}`, display: 'flex', justifyContent: 'space-between' }}>
              <Bone w={170} h={14} /><Bone w={260} h={28} r={6} />
            </Box>
            <Box sx={{ px: 2.5, py: 1.4, bgcolor: T.accent, display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr 1fr', gap: 2 }}>
              {[0, 1, 2, 3, 4].map((i) => <Box key={i} sx={{ height: 8, width: 70, borderRadius: 4, bgcolor: alpha('#fff', 0.35) }} />)}
            </Box>
            {[...Array(6)].map((_, i) => (
              <Box key={i} sx={{ px: 2.5, py: 2, display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr 1fr', gap: 2, alignItems: 'center', borderTop: '1px solid rgba(0,0,0,0.05)' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                  <Box sx={{ width: 30, height: 30, borderRadius: '50%', bgcolor: T.accentFaint }} /><Bone w={120} h={12} />
                </Box>
                <Bone w={70} h={22} r={11} /><Bone w={70} h={12} /><Bone w={70} h={12} /><Bone w={70} h={22} r={8} />
              </Box>
            ))}
          </Box>
        </Grid>
      </Grid>
    </Box>
  </>
);

const SectionCard = styled(Card)(() => ({
  borderRadius: R.card,
  boxShadow: SHADOW_CARD,
  border: HAIRLINE,
  overflow: 'hidden',
  background: '#fff',
  transition: 'box-shadow 0.22s ease, transform 0.22s ease',
}));

// ─── Days Absent / Half Days cell ─────────────────────────────────────────────
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parseDateList = (raw) =>
  [...new Set(String(raw || '').split(/[,;]/).map((s) => s.trim().slice(0, 10)))]
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s))
    .sort();

/** "89:00" / "89:00:00" → "89h", "4:30:00" → "4h 30m". */
const formatHoursShort = (raw) => {
  const m = String(raw || '').trim().match(/^(\d+):(\d{1,2})(?::\d{1,2})?$/);
  if (!m) return String(raw || '').trim();
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!h && !min) return '0h';
  return min ? `${h}h ${min}m` : `${h}h`;
};

const fullDateLabel = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
};

/** Sorted YYYY-MM-DD list → [{ key, label: 'January 2026', dates: [{ ymd }] }]. */
const groupDatesByMonth = (dates) => {
  const groups = [];
  dates.forEach((ymd) => {
    const [y, m] = ymd.split('-').map(Number);
    const key = `${y}-${m}`;
    let g = groups[groups.length - 1];
    if (!g || g.key !== key) { g = { key, label: `${MONTH_FULL[m - 1]} ${y}`, dates: [] }; groups.push(g); }
    g.dates.push({ ymd });
  });
  return groups;
};

/** "2026-01-01" → "Jan 1, 2026"; anything else is shown as-is. */
const shortDateLabel = (raw) => {
  const s = String(raw || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return String(raw || '').trim();
  const [y, m, d] = s.split('-').map(Number);
  return `${MONTH_ABBR[m - 1]} ${d}, ${y}`;
};

/** Count pill + hours on top; "View details" underneath slides the date list open on click. */
const DayListCell = ({ days, time, dates, pill }) => {
  const [open, setOpen] = useState(false);
  const list = parseDateList(dates);
  const count = Number(days);
  const n = Number.isFinite(count) && count > 0 ? count : list.length;
  if (!n && !list.length) return <Box component="span" sx={{ color: T.faint, fontWeight: 500 }}>—</Box>;
  const hours = time != null && String(time).trim() !== '' ? formatHoursShort(time) : '';

  return (
    <Box sx={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 0.4, maxWidth: 230 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Box component="span" sx={{
          px: 1, py: 0.25, borderRadius: '6px',
          bgcolor: pill.bg, color: pill.color, border: `1px solid ${pill.border}`,
          fontSize: '0.74rem', fontWeight: 800, whiteSpace: 'nowrap',
        }}>
          {n} {n === 1 ? 'day' : 'days'}
        </Box>
        {hours && (
          <Typography component="span" sx={{ fontSize: '0.72rem', fontWeight: 700, color: T.muted, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {hours}
          </Typography>
        )}
      </Box>
      {list.length > 0 && (
        <Box
          component="button"
          type="button"
          aria-expanded={open}
          onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
          sx={{
            display: 'inline-flex', alignItems: 'center', gap: 0.15,
            border: 0, bgcolor: open ? T.accentFaint : 'transparent', fontFamily: 'inherit',
            fontSize: '0.68rem', fontWeight: 700, color: open ? T.accent : T.muted,
            cursor: 'pointer', borderRadius: '4px', px: 0.5, py: 0.1,
            '&:hover, &:focus-visible': { color: T.accent, bgcolor: T.accentFaint, outline: 'none' },
          }}
        >
          {open ? 'Hide details' : 'View details'}
          <KeyboardArrowDown sx={{ fontSize: 14, transition: 'transform 0.2s ease', transform: open ? 'rotate(180deg)' : 'none' }} />
        </Box>
      )}
      {list.length > 0 && (
        <Collapse in={open} timeout={220} unmountOnExit sx={{ alignSelf: 'stretch' }}>
          <Box sx={{ mt: 0.5, p: 0.75, borderRadius: '10px', bgcolor: pill.bg, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {groupDatesByMonth(list).map(({ key, label, dates: monthDates }) => (
              <Box key={key}>
                <Typography sx={{
                  fontSize: '0.58rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase',
                  color: pill.color, opacity: 0.75, mb: 0.5, textAlign: 'left', pl: 0.25,
                }}>
                  {label}
                </Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 38px)', gap: '4px', justifyContent: 'start' }}>
                  {monthDates.map(({ ymd }) => (
                    <AttendanceDateTile key={ymd} date={ymd} compact title={fullDateLabel(ymd)} />
                  ))}
                </Box>
              </Box>
            ))}
          </Box>
        </Collapse>
      )}
    </Box>
  );
};

const RowBtn = ({ icon, label, onClick, color, hoverBg, disabled = false }) => (
  <button
    className="oa-btn"
    onClick={onClick}
    disabled={disabled}
    style={{
      background: 'transparent',
      border: `1px solid ${color}33`,
      borderRadius: '8px',
      padding: '7px 13px',
      cursor: disabled ? 'default' : 'pointer',
      color,
      display: 'flex', alignItems: 'center', gap: '5px',
      fontSize: '0.76rem', fontWeight: 600,
      fontFamily: 'inherit',
      transition: 'background-color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease',
      whiteSpace: 'nowrap',
      opacity: disabled ? 0.5 : 1,
    }}
    onMouseEnter={e => { if (!disabled) { e.currentTarget.style.backgroundColor = hoverBg; e.currentTarget.style.borderColor = color; e.currentTarget.style.boxShadow = `0 2px 8px ${color}1a`; }}}
    onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.borderColor = `${color}33`; e.currentTarget.style.boxShadow = 'none'; }}
  >
    {icon}{label}
  </button>
);

const IconAction = ({ icon, label, onClick, color, hoverBg }) => (
  <button
    className="oa-btn"
    aria-label={label}
    onClick={onClick}
    style={{
      height: 30, padding: '0 11px', borderRadius: '8px',
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
      background: 'transparent', color,
      border: `1px solid ${color}33`,
      cursor: 'pointer', fontFamily: 'inherit',
      fontSize: '0.73rem', fontWeight: 600, whiteSpace: 'nowrap',
      transition: 'background-color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease',
    }}
    onMouseEnter={e => { e.currentTarget.style.backgroundColor = hoverBg; e.currentTarget.style.borderColor = color; e.currentTarget.style.boxShadow = `0 2px 8px ${color}1a`; }}
    onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.borderColor = `${color}33`; e.currentTarget.style.boxShadow = 'none'; }}
  >
    {icon}{label}
  </button>
);

const PrimaryBtn = ({ icon, label, onClick, disabled = false }) => (
  <button
    className="oa-btn"
    onClick={onClick}
    disabled={disabled}
    style={{
      background: `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`,
      color: '#fff',
      border: 'none',
      borderRadius: '8px',
      padding: '10px 22px',
      fontWeight: 700,
      fontSize: '0.8rem',
      fontFamily: 'inherit',
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.55 : 1,
      boxShadow: disabled ? 'none' : `0 1px 2px rgba(109,35,35,0.20), 0 6px 16px -6px ${alpha(T.accent, 0.55)}`,
      transition: 'box-shadow 0.18s ease, transform 0.18s ease, background 0.18s ease',
      whiteSpace: 'nowrap',
    }}
    onMouseEnter={e => { if (!disabled) { e.currentTarget.style.background = `linear-gradient(180deg, ${T.accentDark} 0%, #4a1717 100%)`; e.currentTarget.style.boxShadow = `0 2px 4px rgba(109,35,35,0.24), 0 10px 22px -6px ${alpha(T.accent, 0.65)}`; } }}
    onMouseLeave={e => { e.currentTarget.style.background = `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`; e.currentTarget.style.boxShadow = disabled ? 'none' : `0 1px 2px rgba(109,35,35,0.20), 0 6px 16px -6px ${alpha(T.accent, 0.55)}`; }}
  >
    {icon}{label}
  </button>
);

const CategoryCount = ({ count }) => (
  <Box
    component="span"
    sx={{
      flexShrink: 0,
      minWidth: 22,
      textAlign: 'center',
      px: 0.7,
      py: 0.15,
      borderRadius: 999,
      fontSize: '0.68rem',
      fontWeight: 800,
      fontVariantNumeric: 'tabular-nums',
      color: T.accent,
      bgcolor: T.accentFaint,
      border: `1px solid ${T.accentBorder}`,
    }}
  >
    {count}
  </Box>
);

const DialogHeader = ({ icon, accentColor, title, chipLabel, onClose }) => (
  <Box sx={{
    position: 'relative',
    px: 3, py: 2.5,
    bgcolor: '#fff',
    borderBottom: `1px solid ${T.divider}`,
    borderLeft: `5px solid ${accentColor}`,
  }}>
    <IconButton
      size="small"
      onClick={onClose}
      aria-label="Close dialog"
      sx={{ position: 'absolute', top: 14, right: 14, color: T.muted, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}
    >
      <CloseIcon fontSize="small" />
    </IconButton>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, pr: 4 }}>
      <Avatar variant="rounded" sx={{ bgcolor: T.accentFaint, width: 46, height: 46, borderRadius: R.panel, border: `1px solid ${T.accentBorder}` }}>
        {icon}
      </Avatar>
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.3, flexWrap: 'wrap' }}>
          <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: T.text, lineHeight: 1.25, letterSpacing: '-0.01em' }}>{title}</Typography>
          <Chip label={chipLabel} size="small" sx={{ bgcolor: alpha(accentColor, 0.10), color: accentColor, fontWeight: 700, fontSize: '0.66rem', height: 20, borderRadius: '6px' }} />
        </Box>
        <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontWeight: 500 }}>
          {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
        </Typography>
      </Box>
    </Box>
  </Box>
);

const dialogPaperSx = { borderRadius: '16px', overflow: 'hidden', border: HAIRLINE, bgcolor: '#fff', boxShadow: SHADOW_DIALOG };

const StyledModal = ({ open, onClose, title, message, type = 'info', onConfirm, showCancel = false, confirmLabel }) => {
  const typeConfig = {
    success: { icon: <CheckCircleIcon sx={{ fontSize: 26, color: '#2e7d32' }} />, avatarBg: 'rgba(46,125,50,0.12)', label: 'Success', labelColor: '#2e7d32' },
    warning: { icon: <WarningIcon sx={{ fontSize: 26, color: '#92400e' }} />,      avatarBg: 'rgba(146,64,14,0.12)',  label: 'Warning', labelColor: '#92400e' },
    error:   { icon: <ErrorIcon sx={{ fontSize: 26, color: '#991b1b' }} />,        avatarBg: 'rgba(153,27,27,0.12)', label: 'Error',   labelColor: '#991b1b' },
    info:    { icon: <InfoIcon sx={{ fontSize: 26, color: T.accent }} />,          avatarBg: T.accentFaint,          label: 'Notice',  labelColor: T.accent },
  };
  const cfg = typeConfig[type] || typeConfig.info;
  const lines = message.split('\n').map(l => l.trim()).filter(Boolean);
  const isListItem = (l) => l.startsWith('•') || l.startsWith('-') || /^\d{5,}/.test(l) || /^Employee\s+\d/.test(l);
  const isNote = (l) => /^(contact|please|this action|note:|important)/i.test(l);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: dialogPaperSx }} BackdropProps={{ sx: { bgcolor: 'rgba(40,10,10,0.42)', backdropFilter: 'blur(2px)' } }}>
      <DialogHeader
        icon={cfg.icon}
        accentColor={cfg.labelColor}
        title={title}
        chipLabel={cfg.label}
        onClose={onClose}
      />
      <Box sx={{ px: 3, py: 2.5, maxHeight: '55vh', overflowY: 'auto' }}>
        {lines.map((line, i) => {
          if (isListItem(line)) {
            const clean = line.replace(/^[•\-]\s*/, '');
            const [empPart, ...rest] = clean.split(':');
            return (
              <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1, px: 1.5, py: 1, borderRadius: R.panel, bgcolor: T.page, border: `1px solid ${T.accentBorder}` }}>
                <Box sx={{ width: 30, height: 30, borderRadius: R.control, flexShrink: 0, bgcolor: alpha(T.accent, 0.1), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Person sx={{ fontSize: 15, color: T.accent, opacity: 0.75 }} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text, lineHeight: 1.25 }}>{empPart?.trim()}</Typography>
                  {rest.length > 0 && <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontWeight: 500, mt: 0.1 }}>{rest.join(':').trim()}</Typography>}
                </Box>
              </Box>
            );
          }
          if (isNote(line)) {
            return (
              <Box key={i} sx={{ mt: 1.5, px: 1.5, py: 1.25, borderRadius: R.panel, bgcolor: T.accentFaint, borderLeft: `4px solid ${alpha(T.accent, 0.5)}`, display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                <InfoIcon sx={{ fontSize: 14, color: T.accent, opacity: 0.65, mt: 0.25, flexShrink: 0 }} />
                <Typography sx={{ fontSize: '0.82rem', color: T.muted, fontWeight: 600, lineHeight: 1.65 }}>{line}</Typography>
              </Box>
            );
          }
          return (
            <Typography key={i} sx={{ fontSize: '0.88rem', color: T.muted, lineHeight: 1.75, fontWeight: 500, mb: i < lines.length - 1 ? 1 : 0 }}>{line}</Typography>
          );
        })}
      </Box>
      <Box sx={{ px: 3, py: 2, display: 'flex', justifyContent: 'flex-end', gap: 1, borderTop: `1px solid ${T.divider}`, bgcolor: T.page }}>
        {showCancel && (
          <RowBtn icon={null} label="Cancel" color={T.muted} hoverBg="rgba(0,0,0,0.05)" onClick={onClose} />
        )}
        <PrimaryBtn label={confirmLabel || (showCancel ? 'Confirm' : 'OK')} onClick={onConfirm || onClose} />
      </Box>
    </Dialog>
  );
};

const PayrollConfirmDialog = ({
  open, onClose, onConfirm, title, subtitle, recordCount, recordLabel, isSubmitting,
  excludedCount = 0,
  excludedNote = '',
  checking = false,
}) => {
  const nothingToSubmit = !checking && recordCount === 0;
  const [checked, setChecked] = useState(false);
  useEffect(() => { if (!open) setChecked(false); }, [open]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: dialogPaperSx }} BackdropProps={{ sx: { bgcolor: 'rgba(40,10,10,0.42)', backdropFilter: 'blur(2px)' } }}>
      <DialogHeader
        icon={<Assignment sx={{ fontSize: 22, color: T.accent }} />}
        accentColor={T.accent}
        title={title}
        chipLabel="Confirmation"
        onClose={onClose}
      />
      <Box sx={{ px: 3, py: 2.5 }}>
        <Typography sx={{ fontSize: '0.88rem', color: T.muted, lineHeight: 1.75, fontWeight: 500, mb: 2 }}>
          {subtitle || 'The following records are pending submission. Verify all entries are accurate before proceeding.'}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, px: 1.75, py: 1.25, borderRadius: R.panel, bgcolor: T.page, border: `1px solid ${T.accentBorder}` }}>
          <Box sx={{ width: 36, height: 36, borderRadius: R.control, flexShrink: 0, bgcolor: alpha(T.accent, 0.1), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Assignment sx={{ fontSize: 18, color: T.accent }} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: T.muted, lineHeight: 1.3 }}>Records for submission</Typography>
            <Typography sx={{ fontSize: '0.95rem', fontWeight: 800, color: T.text, lineHeight: 1.25 }}>
              {checking
                ? 'Checking employment categories…'
                : `${recordCount} ${recordCount === 1 ? 'Record' : 'Records'} — ${recordLabel}`}
            </Typography>
            {!checking && excludedCount > 0 && (
              <Typography sx={{ fontSize: '0.72rem', color: '#9a6700', fontWeight: 600, mt: 0.3 }}>
                {excludedCount} excluded — {excludedNote}
              </Typography>
            )}
          </Box>
        </Box>
        {nothingToSubmit && (
          <Box sx={{ mb: 2, px: 1.75, py: 1.25, borderRadius: R.panel, bgcolor: 'rgba(154,103,0,0.07)', border: '1px solid rgba(154,103,0,0.25)' }}>
            <Typography sx={{ fontSize: '0.78rem', color: '#7a5200', fontWeight: 600, lineHeight: 1.5 }}>
              None of the loaded employees can be submitted here. {excludedNote}
            </Typography>
          </Box>
        )}
        <Box
          onClick={() => setChecked(p => !p)}
          sx={{
            p: 2, borderRadius: R.panel, cursor: 'pointer',
            border: `1.5px solid ${checked ? T.accent : T.accentBorder}`,
            bgcolor: checked ? T.accentFaint : '#fff',
            display: 'flex', alignItems: 'flex-start', gap: 1,
            transition: 'all 0.18s ease',
            '&:hover': { borderColor: checked ? T.accent : 'rgba(109,35,35,0.28)' },
          }}
        >
          <Checkbox
            checked={checked}
            onChange={e => setChecked(e.target.checked)}
            onClick={e => e.stopPropagation()}
            size="small"
            sx={{ color: alpha(T.accent, 0.4), '&.Mui-checked': { color: T.accent }, mt: -0.4, p: 0.4 }}
          />
          <Box>
            <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text, mb: 0.3, lineHeight: 1.3 }}>
              I confirm all records have been reviewed and are accurate.
            </Typography>
            <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontWeight: 500, lineHeight: 1.55 }}>
              This action will submit the records to payroll processing and cannot be undone.
            </Typography>
          </Box>
        </Box>
      </Box>
      <Box sx={{ px: 3, py: 2, display: 'flex', justifyContent: 'flex-end', gap: 1, borderTop: `1px solid ${T.divider}`, bgcolor: T.page }}>
        <RowBtn icon={null} label="Cancel" color={T.muted} hoverBg="rgba(0,0,0,0.05)" onClick={onClose} />
        <button
          className="oa-btn"
          disabled={!checked || isSubmitting || checking || nothingToSubmit}
          onClick={() => { onClose(); onConfirm(); }}
          style={{
            background: !checked || isSubmitting || checking || nothingToSubmit ? alpha(T.accent, 0.3) : `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`,
            color: '#fff', border: 'none', borderRadius: '8px',
            padding: '9px 24px', fontWeight: 700, fontSize: '0.8rem',
            fontFamily: 'inherit',
            cursor: !checked || isSubmitting || checking || nothingToSubmit ? 'not-allowed' : 'pointer',
            transition: 'box-shadow 0.18s ease, background 0.18s ease',
            display: 'flex', alignItems: 'center', gap: '6px',
            boxShadow: !checked || isSubmitting || checking || nothingToSubmit ? 'none' : `0 1px 2px rgba(109,35,35,0.20), 0 6px 16px -6px ${alpha(T.accent, 0.55)}`,
          }}
          onMouseEnter={e => { if (checked && !isSubmitting && !checking && !nothingToSubmit) { e.currentTarget.style.background = `linear-gradient(180deg, ${T.accentDark} 0%, #4a1717 100%)`; e.currentTarget.style.boxShadow = `0 2px 4px rgba(109,35,35,0.24), 0 10px 22px -6px ${alpha(T.accent, 0.65)}`; } }}
          onMouseLeave={e => { if (checked && !isSubmitting && !checking && !nothingToSubmit) { e.currentTarget.style.background = `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`; e.currentTarget.style.boxShadow = `0 1px 2px rgba(109,35,35,0.20), 0 6px 16px -6px ${alpha(T.accent, 0.55)}`; } }}
        >
          {isSubmitting ? <><CircularProgress size={12} sx={{ color: '#fff' }} /> Submitting…</> : 'Submit'}
        </button>
      </Box>
    </Dialog>
  );
};

const EDIT_REMARKS_MAX = 1000;
const REMARK_PRESETS = ['DTR correction', 'Approved leave', 'Encoding error', 'Schedule change'];

// Asked on every manual Save — the reason is stored on the record and in the audit log.
const EditRemarksDialog = ({ open, onClose, onConfirm, record, saving = false, mode = 'edit' }) => {
  const isDelete = mode === 'delete';
  const [text, setText] = useState('');
  useEffect(() => { if (open) setText(''); }, [open]);
  const trimmed = text.trim();
  const canSave = Boolean(trimmed) && !saving;
  const close = saving ? undefined : onClose;

  const name = record?._fullName || (record?.personID ? `#${record.personID}` : 'this employee');
  const period = record?.startDate && record?.endDate
    ? `${shortDateLabel(record.startDate)} – ${shortDateLabel(record.endDate)}`
    : '';

  const addPreset = (p) => setText((cur) => {
    const base = cur.trim();
    if (!base) return p;
    if (base.toLowerCase().includes(p.toLowerCase())) return cur;
    return `${base} · ${p}`.slice(0, EDIT_REMARKS_MAX);
  });

  return (
    <Dialog
      open={open}
      onClose={close}
      fullWidth
      PaperProps={{ sx: { ...dialogPaperSx, maxWidth: 460 } }}
      BackdropProps={{ sx: { bgcolor: 'rgba(40,10,10,0.42)', backdropFilter: 'blur(2px)' } }}
    >
      {/* Header */}
      <Box sx={{ px: 2.5, pt: 2.25, pb: 1.75, display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
        <Box sx={{ width: 36, height: 36, borderRadius: R.control, flexShrink: 0, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {isDelete ? <DeleteIcon sx={{ fontSize: 18, color: T.accent }} /> : <EditIcon sx={{ fontSize: 18, color: T.accent }} />}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.98rem', fontWeight: 800, color: T.text, lineHeight: 1.3 }}>
            Add a remark
          </Typography>
          <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontWeight: 500 }}>
            {isDelete ? 'Required before this summary is deleted' : 'Required before saving changes to this summary'}
          </Typography>
        </Box>
        <IconButton size="small" onClick={close} disabled={saving} aria-label="Close" sx={{ mt: -0.5, mr: -0.75, color: T.muted, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}>
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      <Box sx={{ px: 2.5, pb: 2 }}>
        {/* Record being edited */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.5, py: 1.1, mb: 2, borderRadius: R.panel, bgcolor: T.page, border: `1px solid ${T.divider}` }}>
          <Avatar sx={{ width: 30, height: 30, fontSize: '0.68rem', fontWeight: 800, bgcolor: '#fff', color: T.accent, border: `1px solid ${T.accentBorder}` }}>
            {getInitials(name)}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography noWrap sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text, lineHeight: 1.3 }}>{name}</Typography>
            <Typography noWrap sx={{ fontSize: '0.7rem', color: T.muted, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
              {[record?.personID ? `#${record.personID}` : null, period || null].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </Box>

        {/* Quick picks */}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.25 }}>
          {REMARK_PRESETS.map((p) => (
            <Chip
              key={p}
              label={p}
              size="small"
              onClick={() => addPreset(p)}
              disabled={saving}
              sx={{
                height: 24, fontSize: '0.7rem', fontWeight: 600, borderRadius: '7px',
                color: T.accent, bgcolor: '#fff', border: `1px solid ${T.accentBorder}`,
                '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent },
              }}
            />
          ))}
        </Box>

        <TextField
          autoFocus
          fullWidth
          multiline
          minRows={3}
          maxRows={8}
          value={text}
          disabled={saving}
          onChange={(e) => setText(e.target.value.slice(0, EDIT_REMARKS_MAX))}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && canSave) onConfirm(trimmed); }}
          placeholder={isDelete ? 'Why are you deleting this summary?' : 'Why are you changing this summary?'}
          inputProps={{ 'aria-label': 'Remarks' }}
          sx={{
            '& .MuiOutlinedInput-root': {
              borderRadius: R.control, fontSize: '0.84rem', bgcolor: '#fff', alignItems: 'flex-start',
              '& fieldset': { borderColor: T.accentBorder },
              '&:hover fieldset': { borderColor: 'rgba(109,35,35,0.28)' },
              '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: '1.5px', boxShadow: '0 0 0 3px rgba(109,35,35,0.08)' },
            },
          }}
        />
        <Typography sx={{ fontSize: '0.66rem', color: T.faint, textAlign: 'right', mt: 0.5, fontVariantNumeric: 'tabular-nums' }}>
          {text.length}/{EDIT_REMARKS_MAX}
        </Typography>
      </Box>

      <Box sx={{ px: 2.5, py: 1.5, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1, borderTop: `1px solid ${T.divider}`, bgcolor: T.page }}>
        <Button
          size="small"
          onClick={close}
          disabled={saving}
          sx={{ textTransform: 'none', fontWeight: 600, fontSize: '0.78rem', color: T.muted, borderRadius: '8px', px: 1.5, '&:hover': { bgcolor: 'rgba(0,0,0,0.05)' } }}
        >
          Cancel
        </Button>
        <Button
          variant="contained"
          size="small"
          disabled={!canSave}
          onClick={() => onConfirm(trimmed)}
          startIcon={saving ? <CircularProgress size={13} sx={{ color: '#fff' }} /> : isDelete ? <DeleteIcon sx={{ fontSize: '15px !important' }} /> : <SaveIcon sx={{ fontSize: '15px !important' }} />}
          sx={containedBtnSx}
        >
          {isDelete ? (saving ? 'Deleting…' : 'Delete summary') : (saving ? 'Saving…' : 'Save changes')}
        </Button>
      </Box>
    </Dialog>
  );
};

const COLUMN_GROUPS = [
  {
    key: 'core',
    label: 'Core',
    alwaysVisible: true,
    headerBg: T.accentDark,
    columns: [
      { label: 'Employee', key: '_fullName' },
      { label: 'Date',     key: '_period' },
    ],
  },
  {
    key: 'overall',
    label: 'Totals',
    headerBg: '#0f4a26',
    columns: [
      { label: 'Total Rendered',    key: 'overallRenderedOfficialTime',          group: 'overall' },
      { label: 'Total Tardiness',  key: 'overallRenderedOfficialTimeTardiness', group: 'overallTard' },
      { label: 'Total Late',        key: '_lateTotal',                           group: 'tardiness' },
    ],
  },
  {
    key: 'absence',
    label: 'Absences',
    headerBg: '#6a1b9a',
    columns: [
      { label: 'Half Days',      key: '_halfTotalDays',   group: 'halfday' },
      { label: 'Days Absent',    key: '_absentTotalDays', group: 'absent' },
    ],
  },
  {
    key: 'morning',
    label: 'Morning',
    headerBg: '#166534',
    columns: [
      { label: 'Morning Hours',     key: 'totalRenderedTimeMorning',          group: 'rendered' },
      { label: 'Morning Tardiness', key: 'totalRenderedTimeMorningTardiness', group: 'tardiness' },
    ],
  },
  {
    key: 'afternoon',
    label: 'Afternoon',
    headerBg: '#166534',
    columns: [
      { label: 'Afternoon Hours',     key: 'totalRenderedTimeAfternoon',          group: 'rendered' },
      { label: 'Afternoon Tardiness', key: 'totalRenderedTimeAfternoonTardiness', group: 'tardiness' },
    ],
  },
  {
    key: 'honorarium',
    label: 'Honorarium',
    headerBg: '#0369a1',
    columns: [
      { label: 'Honorarium',   key: 'totalRenderedHonorarium',          group: 'rendered' },
      { label: 'Honorarium Tardiness', key: 'totalRenderedHonorariumTardiness', group: 'tardiness' },
    ],
  },
  {
    key: 'serviceCredit',
    label: 'Service Credit',
    headerBg: '#6b21a8',
    columns: [
      { label: 'Service Credit', key: 'totalRenderedServiceCredit',          group: 'rendered' },
      { label: 'Service Credit Tardiness',   key: 'totalRenderedServiceCreditTardiness', group: 'tardiness' },
    ],
  },
  {
    key: 'overtime',
    label: 'Overtime',
    headerBg: '#92400e',
    columns: [
      { label: 'Overtime',     key: 'totalRenderedOvertime',          group: 'rendered' },
      { label: 'Overtime Tardiness', key: 'totalRenderedOvertimeTardiness', group: 'tardiness' },
    ],
  },
  {
    // Always last, right before Actions
    key: 'remarks',
    label: 'Remarks',
    alwaysVisible: true,
    headerBg: T.accentDark,
    columns: [
      { label: 'Remarks', key: '_remarks' },
    ],
  },
];

const OverallAttendance = () => {
  const { settings } = useSystemSettings();
  const saveButtonStyles = useCRUDButtonStyles('save');
  const editButtonStyles = useCRUDButtonStyles('edit');
  const deleteButtonStyles = useCRUDButtonStylesOutlined('delete');
  const fetchInFlightRef = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();

  const [showJOConfirm, setShowJOConfirm] = useState(false);

  const { hasAccess, loading: accessLoading, error: accessError } = usePageAccess('attendance-summary');

  useEffect(() => {
    if (!accessLoading) {
      console.log('AttendanceSummary Access Check:', { hasAccess, accessLoading, accessError, identifier: 'attendance-summary' });
    }
  }, [hasAccess, accessLoading, accessError]);

  const [employeeNumber, setEmployeeNumber] = useState('');
  // Text shown in the employee search box, and the employee picked from it (if any).
  const [employeeFieldText, setEmployeeFieldText] = useState('');
  const [pickedEmployee, setPickedEmployee] = useState(null);
  const [startDate, setStartDate]           = useState('');
  const [endDate, setEndDate]               = useState('');
  const [attendanceData, setAttendanceData] = useState([]);
  const [editRecord, setEditRecord]         = useState(null);
  const [isSubmittingJO, setIsSubmittingJO] = useState(false);
  const [payrollEligibility, setPayrollEligibility] = useState({
    loading: false, jobOrder: [], regular: [], missingCategory: [], categoryByEmployee: new Map(),
  });
  const [loading, setLoading]               = useState(false);
  const [pageLoading, setPageLoading]       = useState(true);
  const [processingOverlay, setProcessingOverlay] = useState(false);
  const [processingMessage, setProcessingMessage] = useState('');
  const [successOverlay, setSuccessOverlay]       = useState(false);
  const [successRedirect, setSuccessRedirect]     = useState('');
  const [successAction, setSuccessAction]         = useState('send');
  const resultsRef = useRef(null);

  const [resultQuery, setResultQuery] = useState('');
  // 'employees' = everyone except Job Order; 'jobOrder' = Job Order only
  const [summaryTab, setSummaryTab] = useState('employees');
  // Record ids checked for payroll; empty = send every loaded record
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState(50);

  const [department, setDepartment] = useState('');

  const [employmentCategory, setEmploymentCategory] = useState('');
  const [employmentCategoryLabel, setEmploymentCategoryLabel] = useState('');

  const [catByEmp, setCatByEmp] = useState({});

  const nowForRoster = new Date();
  const [rosterOpen, setRosterOpen] = useState(false);
  const [rosterYear, setRosterYear] = useState(nowForRoster.getFullYear());
  const [rosterMonth, setRosterMonth] = useState(nowForRoster.getMonth() + 1);
  const [rosterRows, setRosterRows] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState('');
  const [rosterQuery, setRosterQuery] = useState('');
  const [rosterFilter, setRosterFilter] = useState('all');
  const [rosterStatus, setRosterStatus] = useState('Active');
  const [rosterDepartment, setRosterDepartment] = useState('');
  const rosterReqRef = useRef(0);

  const [collapsedGroups, setCollapsedGroups] = useState(
    new Set(['morning', 'afternoon', 'honorarium', 'serviceCredit', 'overtime'])
  );
  const toggleGroup = (key) =>
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const currentYear = new Date().getFullYear();
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [selectedYear, setSelectedYear]   = useState(currentYear);
  const yearOptions = Array.from({ length: 11 }, (_, i) => currentYear - 5 + i);

  const [modal, setModal] = useState({ open: false, title: '', message: '', type: 'info', onConfirm: null, showCancel: false, confirmLabel: '' });
  const showModal = (title, message, type = 'info', onConfirm = null, showCancel = false, confirmLabel = '') =>
    setModal({ open: true, title, message, type, onConfirm, showCancel, confirmLabel });
  const closeModal = () => setModal(p => ({ ...p, open: false }));

  useEffect(() => { if (!accessLoading) setPageLoading(false); }, [accessLoading]);

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } };
  };

  const fetchRoster = useCallback(async () => {
    const reqId = ++rosterReqRef.current;
    setRosterLoading(true);
    setRosterError('');
    const year = rosterYear;
    const month = rosterMonth;
    const monthStart = `${year}-${pad2(month)}-01`;
    const monthEnd = `${year}-${pad2(month)}-${pad2(new Date(year, month, 0).getDate())}`;
    try {
      const [coverageRes, personRes] = await Promise.all([
        axios.get(`${API_BASE_URL}/officialtime/month-coverage`, {
          ...getAuthHeaders(),
          params: { year, month },
        }),
        axios
          .get(`${API_BASE_URL}/personalinfo/person_table`, getAuthHeaders())
          .catch(() => ({ data: [] })),
      ]);
      if (reqId !== rosterReqRef.current) return;

      const employees = Array.isArray(coverageRes.data?.employees)
        ? coverageRes.data.employees
        : [];

      const nameByEmp = {};
      const personList = Array.isArray(personRes.data)
        ? personRes.data
        : personRes.data?.data || [];
      personList.forEach((p) => {
        const num = String(
          p?.agencyEmployeeNum ?? p?.employeeNumber ?? '',
        ).trim();
        if (!num) return;
        const name = rosterDisplayName(p);
        if (name) nameByEmp[num] = name;
      });

      let savedSet = new Set();
      if (employees.length > 0) {
        try {
          const savedRes = await axios.post(
            `${API_BASE_URL}/attendance/api/overall_attendance_record/daily-late-undertime/batch`,
            {
              startDate: monthStart,
              endDate: monthEnd,
              employeeNumbers: employees.map((e) => e.employeeNumber),
            },
            getAuthHeaders(),
          );
          if (reqId !== rosterReqRef.current) return;
          const meta = savedRes.data?.metaByEmployee || {};
          // Only rows saved with "Save to Summary" count — searching a module alone
          // writes a daily late/undertime row with no totals (summarySaved: false).
          savedSet = new Set(
            Object.entries(meta)
              .filter(([, m]) => m?.summarySaved !== false)
              .map(([k]) => String(k).trim()),
          );
        } catch {
          if (reqId !== rosterReqRef.current) return;
        }
      }

      setRosterRows(
        employees.map((e) => {
          const key = String(e.employeeNumber).trim();
          return {
            employeeNumber: e.employeeNumber,
            fullName:
              String(e.fullName || '').trim() ||
              nameByEmp[key] ||
              `#${key}`,
            department: e.department || '',
            status: e.status || 'Default',
            hasOfficialTime: Boolean(e.covered),
            saved: savedSet.has(key),
          };
        }),
      );
    } catch (err) {
      if (reqId !== rosterReqRef.current) return;
      setRosterRows([]);
      setRosterError("Couldn't load the employee list.");
      console.error('Attendance Summary roster fetch failed:', err);
    } finally {
      if (reqId === rosterReqRef.current) setRosterLoading(false);
    }
  }, [rosterYear, rosterMonth]);

  useEffect(() => {
    if (accessLoading || hasAccess !== true) return;
    fetchRoster();
  }, [fetchRoster, accessLoading, hasAccess]);

  useEffect(() => {
    if (accessLoading || hasAccess !== true) return;
    let cancelled = false;
    axios
      .get(`${API_BASE_URL}/EmploymentCategoryRoutes/employment-category`, getAuthHeaders())
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res.data) ? res.data : [];
        const map = {};
        rows.forEach((c) => {
          const num = String(c?.employeeNumber ?? '').trim();
          if (!num) return;
          const label = String(c?.categoryLabel || '').trim();
          map[num] = {
            categoryLabel: label && label !== 'Unassigned' ? label : '',
            isJobOrder: isJobOrderEmploymentCategory(c),
            module: resolveAttendanceModuleFromEmployment({
              parentGroup: c?.parentGroup,
              typeName: c?.typeName,
              label,
              categoryLabel: label,
            }) || null,
          };
        });
        setCatByEmp(map);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('Employment category lookup failed; category filter may be incomplete:', err?.message || err);
      });
    return () => { cancelled = true; };
  }, [accessLoading, hasAccess]);

  const shiftRosterMonth = useCallback((delta) => {
    const next = new Date(rosterYear, rosterMonth - 1 + delta, 1);
    setRosterYear(next.getFullYear());
    setRosterMonth(next.getMonth() + 1);
  }, [rosterYear, rosterMonth]);

  const rosterDepartments = useMemo(
    () => [...new Set(rosterRows.map((r) => r.department).filter(Boolean))].sort(),
    [rosterRows],
  );

  const categoryFor = useCallback(
    (empNum) => catByEmp[String(empNum ?? '').trim()] || null,
    [catByEmp],
  );

  const categoryGroups = useMemo(() => {
    const pool = new Map();
    const add = (num, departmentLabel) => {
      const k = String(num || '').trim();
      if (!k) return;
      if (!pool.has(k)) pool.set(k, String(departmentLabel || ''));
    };
    rosterRows.forEach((r) => add(r.employeeNumber, r.department));
    attendanceData.forEach((r) => add(r.personID || r.employeeNumber, r._department));

    const scoped = department
      ? [...pool.entries()].filter(([, dept]) => dept === department)
      : [...pool.entries()];

    const byModule = new Map();
    scoped.forEach(([num]) => {
      const c = catByEmp[num] || { categoryLabel: '', module: null };
      const modKey = c.module || null;
      if (!byModule.has(modKey)) {
        byModule.set(modKey, { moduleKey: modKey, count: 0, cats: new Map() });
      }
      const g = byModule.get(modKey);
      g.count += 1;
      if (c.categoryLabel) {
        g.cats.set(c.categoryLabel, (g.cats.get(c.categoryLabel) || 0) + 1);
      }
    });

    const ordered = [
      ...MODULE_ORDER.filter((k) => byModule.has(k)),
      ...(byModule.has(null) ? [null] : []),
    ];
    return ordered.map((modKey) => {
      const g = byModule.get(modKey);
      const token = modKey ? CAT_TOKEN.module(modKey) : CAT_TOKEN.unclass;
      return {
        moduleKey: modKey,
        label: moduleLabel(modKey),
        token,
        count: g.count,
        categories: [...g.cats.entries()]
          .map(([label, count]) => ({ label, count, token: CAT_TOKEN.category(label) }))
          .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      };
    });
  }, [catByEmp, rosterRows, attendanceData, department]);

  const matchesEmploymentCategory = useCallback((row) => {
    if (!employmentCategory) return true;
    const c = categoryFor(row.personID || row.employeeNumber);
    const modKey = c?.module || null;
    if (employmentCategory === CAT_TOKEN.unclass) return modKey === null;
    if (employmentCategory.startsWith('M:')) {
      return modKey === employmentCategory.slice(2);
    }
    if (employmentCategory.startsWith('C:')) {
      return c?.categoryLabel === employmentCategory.slice(2);
    }
    return true;
  }, [employmentCategory, categoryFor]);

  const findCategoryLabel = useCallback((token) => {
    if (!token) return '';
    for (const g of categoryGroups) {
      if (g.token === token) return g.label;
      const hit = g.categories.find((c) => c.token === token);
      if (hit) return hit.label;
    }
    return '';
  }, [categoryGroups]);

  const handleCategoryChange = useCallback((token) => {
    setEmploymentCategory(token);
    setEmploymentCategoryLabel(findCategoryLabel(token));
    setResultQuery('');
  }, [findCategoryLabel]);

  useEffect(() => {
    if (!employmentCategory) return;
    if (categoryGroups.length === 0) return;
    if (findCategoryLabel(employmentCategory)) return;
    setEmploymentCategory('');
    setEmploymentCategoryLabel('');
    setResultQuery('');
  }, [categoryGroups, employmentCategory, findCategoryLabel]);

  const scopedRosterRows = useMemo(() => {
    if (rosterStatus === 'Active') return rosterRows.filter((r) => r.status === 'Active');
    const rank = (r) => (r.status === 'Active' ? 0 : r.status === 'Inactive' ? 2 : 1);
    return [...rosterRows].sort((a, b) => rank(a) - rank(b));
  }, [rosterRows, rosterStatus]);

  const visibleRosterRows = useMemo(() => {
    let list = scopedRosterRows;
    if (rosterDepartment) list = list.filter((r) => r.department === rosterDepartment);
    if (rosterFilter === 'done') list = list.filter((r) => r.saved);
    else if (rosterFilter === 'missing') list = list.filter((r) => !r.saved);
    const q = rosterQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          String(r.fullName || '').toLowerCase().includes(q) ||
          String(r.employeeNumber || '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [scopedRosterRows, rosterDepartment, rosterFilter, rosterQuery]);

  const rosterSummary = useMemo(() => ({
    done: scopedRosterRows.filter((r) => r.saved).length,
    total: scopedRosterRows.length,
    activeCount: rosterRows.filter((r) => r.status === 'Active').length,
    allCount: rosterRows.length,
  }), [scopedRosterRows, rosterRows]);

  const selectRosterEmployee = useCallback((row) => {
    const num = String(row.employeeNumber || '').trim();
    if (!num) return;
    const year = rosterYear;
    const month = rosterMonth;
    setEmployeeNumber(num);
    setEmployeeFieldText(num);
    setPickedEmployee(null);
    setStartDate(`${year}-${pad2(month)}-01`);
    setEndDate(`${year}-${pad2(month)}-${pad2(new Date(year, month, 0).getDate())}`);
    setSelectedYear(year);
    setSelectedMonth(month - 1);
    setResultQuery('');
  }, [rosterYear, rosterMonth]);

  useEffect(() => {
    const st = location.state;
    const inWorkflow =
      st?.fromAttendanceWorkflow === true ||
      st?.fromDevice === true ||
      st?.fromEarnings === true;
    if (!inWorkflow) return;

    const en = st?.employeeNumber != null ? String(st.employeeNumber).trim() : '';
    if (!en) return;

    setEmployeeNumber(en);
    setEmployeeFieldText(en);
    setPickedEmployee(null);
    if (st.startDate) setStartDate(String(st.startDate).slice(0, 10));
    if (st.endDate) setEndDate(String(st.endDate).slice(0, 10));
    if (st.selectedYear != null) setSelectedYear(Number(st.selectedYear));
    if (st.selectedMonth != null) {
      const m = Number(st.selectedMonth);
      setSelectedMonth(m >= 1 && m <= 12 ? m - 1 : m);
    }
  }, [location.key]);

  const handleMonthClick = (monthIndex, year = selectedYear) => {
    const start = new Date(Date.UTC(year, monthIndex, 1));
    const end   = new Date(Date.UTC(year, monthIndex + 1, 0));
    setStartDate(start.toISOString().substring(0, 10));
    setEndDate(end.toISOString().substring(0, 10));
    setSelectedMonth(monthIndex);
  };

  const mapSummaryRow = (r) => {
    const aDays  = r?.absentDays;
    const hDays  = r?.halfDays;
    const aTime  = r?.absentTime;
    const hTime  = r?.halfDayShortfallTime;
    const aDates = r?.absentDates;
    const hDates = r?.halfDayDates;

    const absentLine =
      aTime != null && aDays != null ? `${aTime} (${aDays}d)` :
      aTime != null ? String(aTime) :
      aDays != null ? `00:00:00 (${aDays}d)` : null;
    const halfLine =
      hTime != null && hDays != null ? `${hTime}${Number(hDays) > 0 ? ` (${hDays}d)` : ''}` :
      hTime != null ? String(hTime) :
      hDays != null ? `00:00:00${Number(hDays) > 0 ? ` (${hDays}d)` : ''}` : null;

    const absentDisplay =
      absentLine
        ? (aDates != null && String(aDates).trim() !== '' ? `${absentLine} · ${String(aDates).trim()}` : absentLine)
        : null;
    const halfDayStr =
      halfLine
        ? (hDates != null && String(hDates).trim() !== '' ? `${halfLine} · ${String(hDates).trim()}` : halfLine)
        : null;

    let lateTotalResolved;
    if (r?.lateTotalTime != null && String(r.lateTotalTime).trim() !== '') {
      lateTotalResolved = String(r.lateTotalTime).trim();
    } else {
      lateTotalResolved = '';
    }

    const personID = String(r?.personID ?? r?.employeeNumber ?? '').trim();
    const name = rosterDisplayName(r);
    const deptLabel = String(r?.departmentName ?? '').trim() || String(r?.code ?? '').trim();

    return {
      ...r,
      personID,
      employeeNumber: r?.employeeNumber ?? personID,
      _fullName: name || (personID ? `#${personID}` : ''),
      _department: deptLabel,
      _absentTotalDays: absentDisplay ?? null,
      _halfTotalDays:   halfDayStr    ?? null,
      _lateTotal:       lateTotalResolved,
    };
  };

  // `audit: true` only for the Search / Reload buttons — refreshes after a save,
  // delete or live update are not something the user viewed on purpose.
  const fetchAttendanceData = async ({ audit = false } = {}) => {
    if (fetchInFlightRef.current) return;
    if (!startDate || !endDate) return;
    fetchInFlightRef.current = true;
    setLoading(true);
    try {
      const person = String(employeeNumber || '').trim();
      const dept = String(department || '').trim();
      const response = await axios.get(
        person
          ? `${API_BASE_URL}/attendance/api/overall_attendance_record`
          : `${API_BASE_URL}/attendance/api/overall_attendance_record/bulk`,
        {
          params: {
            personID: person || undefined,
            department: !person && dept ? dept : undefined,
            startDate,
            endDate,
          },
          ...getAuthHeaders(),
        },
      );
      if (response.status === 200) {
        const overallRows = response.data.data;

        // Searching a computation module writes a daily late/undertime row (for the
        // DTR) with no totals. Only rows saved with "Save to Summary" belong here.
        const savedRows = (Array.isArray(overallRows) ? overallRows : []).filter(isSavedSummaryRow);
        setAttendanceData(savedRows.map(mapSummaryRow));
        if (audit) {
          logAttendanceModuleAction({
            module: 'Attendance Summary',
            auditButton: 'Viewed attendance summaries',
            auditEvent: 'summary_view',
            targetEmployeeNumber: person || '#all-users',
            targetEmployeeName: person ? null : dept ? `Department: ${dept}` : 'All employees',
            periodStart: startDate,
            periodEnd: endDate,
            recordsCount: savedRows.length,
            changesSummary: !person && dept ? dept : null,
          });
        }
        setTimeout(() => {
          resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 150);
      } else {
        console.error('Error: ', response.status);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
      showModal('Data Retrieval Error', 'Unable to retrieve attendance records. Please try again.', 'error');
    } finally {
      fetchInFlightRef.current = false;
      setLoading(false);
    }
  };

  const fetchAttendanceDataRef = useRef(fetchAttendanceData);
  useEffect(() => { fetchAttendanceDataRef.current = fetchAttendanceData; });

  const handleWorkflowHydrate = useCallback((payload) => {
    const en = String(payload.employeeNumber || '').trim();
    setEmployeeNumber(en);
    setEmployeeFieldText(en);
    setPickedEmployee(null);
    setStartDate(payload.startDate);
    setEndDate(payload.endDate);
    if (payload.selectedYear != null) setSelectedYear(payload.selectedYear);
    if (payload.selectedMonth != null) setSelectedMonth(payload.selectedMonth);
    setTimeout(() => {
      fetchAttendanceDataRef.current?.();
    }, 300);
  }, []);

  const {
    prevStep,
    nextStep,
    goPrevious,
    goNext,
  } = useAttendanceWorkflow('summary', {
    employeeNumber,
    startDate,
    endDate,
    onHydrate: handleWorkflowHydrate,
  });

  useAttendanceRealtimeRefresh(fetchAttendanceData, {
    personId: employeeNumber,
    startDate,
    endDate,
    requireDateRange: true,
    matchMode: 'strict',
    debounceMs: 500,
  });

  const resultDepartments = useMemo(
    () =>
      [
        ...new Set(
          attendanceData
            .map((r) => r._department)
            .filter(Boolean)
            .map((d) => String(d)),
        ),
      ].sort(),
    [attendanceData],
  );

  const isJobOrderRecord = useCallback(
    (r) => Boolean(categoryFor(r.personID || r.employeeNumber)?.isJobOrder),
    [categoryFor],
  );

  const matchedAttendanceData = useMemo(() => {
    const scoped = employmentCategory
      ? attendanceData.filter(matchesEmploymentCategory)
      : attendanceData;
    const q = resultQuery.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(
      (r) =>
        String(r._fullName || '').toLowerCase().includes(q) ||
        String(r.personID || r.employeeNumber || '')
          .toLowerCase()
          .includes(q) ||
        String(r._department || '').toLowerCase().includes(q) ||
        String(categoryFor(r.personID || r.employeeNumber)?.categoryLabel || '')
          .toLowerCase()
          .includes(q),
    );
  }, [attendanceData, resultQuery, employmentCategory, matchesEmploymentCategory, categoryFor]);

  const tabCounts = useMemo(() => {
    const jobOrder = matchedAttendanceData.filter(isJobOrderRecord).length;
    return { jobOrder, employees: matchedAttendanceData.length - jobOrder };
  }, [matchedAttendanceData, isJobOrderRecord]);

  const inSummaryTab = useCallback(
    (r) => (summaryTab === 'jobOrder') === isJobOrderRecord(r),
    [summaryTab, isJobOrderRecord],
  );

  const tabAttendanceData = useMemo(
    () => attendanceData.filter(inSummaryTab),
    [attendanceData, inSummaryTab],
  );

  const filteredAttendanceData = useMemo(
    () => matchedAttendanceData.filter(inSummaryTab),
    [matchedAttendanceData, inSummaryTab],
  );

  // Never leave the user on an empty tab when the other one has rows.
  useEffect(() => {
    const other = summaryTab === 'jobOrder' ? 'employees' : 'jobOrder';
    if (tabCounts[summaryTab] === 0 && tabCounts[other] > 0) setSummaryTab(other);
  }, [tabCounts, summaryTab]);

  const departmentOptions = useMemo(() => {
    const set = new Set();
    rosterDepartments.forEach(d => { if (d) set.add(String(d)); });
    resultDepartments.forEach(d => { if (d) set.add(String(d)); });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rosterDepartments, resultDepartments]);

  const resultStats = useMemo(() => ({
    records: attendanceData.length,
    employees: new Set(
      attendanceData
        .map((r) => String(r.personID || r.employeeNumber || '').trim())
        .filter(Boolean),
    ).size,
    departments: resultDepartments.length,
    late: tabAttendanceData.filter((r) => hasNonZeroTime(r._lateTotal)).length,
    absent: tabAttendanceData.filter((r) => Number(r.absentDays) > 0).length,
    halfDay: tabAttendanceData.filter((r) => Number(r.halfDays) > 0).length,
  }), [attendanceData, tabAttendanceData, resultDepartments]);

  // A new fetch replaces the rows, so old checks no longer apply.
  useEffect(() => { setSelectedIds(new Set()); }, [attendanceData]);

  const toggleSelected = useCallback((id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  // Only one page of rows is rendered at a time.
  const tablePageCount = Math.max(1, Math.ceil(filteredAttendanceData.length / tablePageSize));
  const safeTablePage = Math.min(tablePage, tablePageCount);
  const tablePageStart = (safeTablePage - 1) * tablePageSize;
  const pagedAttendanceData = useMemo(
    () => filteredAttendanceData.slice(tablePageStart, tablePageStart + tablePageSize),
    [filteredAttendanceData, tablePageStart, tablePageSize],
  );
  useEffect(() => {
    setTablePage(1);
  }, [summaryTab, resultQuery, employmentCategory, startDate, endDate, tablePageSize]);

  const visibleSelectedCount = useMemo(
    () => pagedAttendanceData.filter((r) => selectedIds.has(r.id)).length,
    [pagedAttendanceData, selectedIds],
  );

  const toggleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allOn = pagedAttendanceData.length > 0 && pagedAttendanceData.every((r) => next.has(r.id));
      pagedAttendanceData.forEach((r) => (allOn ? next.delete(r.id) : next.add(r.id)));
      return next;
    });
  }, [pagedAttendanceData]);

  // Each tab sends its own records: the checked ones in that tab, or the whole tab.
  const tabSelectedRecords = useMemo(
    () => tabAttendanceData.filter((r) => selectedIds.has(r.id)),
    [tabAttendanceData, selectedIds],
  );
  const payrollRecords = tabSelectedRecords.length ? tabSelectedRecords : tabAttendanceData;
  const isJOTab = summaryTab === 'jobOrder';

  const eligibilityRunRef = useRef(0);
  useEffect(() => {
    const runId = ++eligibilityRunRef.current;
    if (!attendanceData.length) {
      setPayrollEligibility({ loading: false, jobOrder: [], regular: [], missingCategory: [], categoryByEmployee: new Map() });
      return;
    }
    setPayrollEligibility((p) => ({ ...p, loading: true }));
    classifyRecordsForPayroll(attendanceData, getAuthHeaders)
      .then((res) => {
        if (runId === eligibilityRunRef.current) setPayrollEligibility({ loading: false, ...res });
      })
      .catch(() => {
        if (runId === eligibilityRunRef.current) setPayrollEligibility((p) => ({ ...p, loading: false }));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendanceData]);

  // Same split, narrowed to what the active tab would send.
  const selectedEligibility = useMemo(() => {
    const sending = new Set(payrollRecords);
    const keep = (r) => sending.has(r);
    return {
      ...payrollEligibility,
      jobOrder: payrollEligibility.jobOrder.filter(keep),
      regular: payrollEligibility.regular.filter(keep),
      missingCategory: payrollEligibility.missingCategory.filter(keep),
    };
  }, [payrollEligibility, payrollRecords]);

  const describeExcluded = (records, reasonFor) =>
    records.map((r) => `• Employee ${recordEmployeeNumber(r)}: ${reasonFor(r)}`).join('\n');
  const categoryOf = (record, categoryByEmployee) =>
    payrollCategoryLabel(categoryByEmployee.get(recordEmployeeNumber(record)));

  // Save asks for remarks first; the PUT only runs once a reason is given.
  const [remarksOpen, setRemarksOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const requestSaveRecord = () => {
    if (!editRecord || !editRecord.totalRenderedTimeMorning) return;
    setRemarksOpen(true);
  };

  const updateRecord = async (editRemarks) => {
    if (!editRecord || !editRecord.totalRenderedTimeMorning || savingEdit) return;
    setSavingEdit(true);
    try {
      await axios.put(
        `${API_BASE_URL}/attendance/api/overall_attendance_record/${editRecord.id}`,
        { ...editRecord, editRemarks },
        getAuthHeaders(),
      );
      setRemarksOpen(false);
      setEditRecord(null);
      fetchAttendanceData();
      showModal('Update Successful', 'Record updated successfully.', 'success', () => {
        closeModal();
      });
    } catch (error) {
      console.error('Error updating record:', error);
      // Keep the edit open so the changes are not lost.
      setRemarksOpen(false);
      showModal('Update Failed', 'Unable to update record.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  // Summary rows feed the Abstract, so both Edit and Delete warn before acting.
  const recordLabel = (record) => {
    const who = record?._fullName || `Employee ${record?.personID ?? ''}`;
    const period = record?.startDate && record?.endDate
      ? ` (${String(record.startDate).slice(0, 10)} to ${String(record.endDate).slice(0, 10)})`
      : '';
    return `${who}${period}`;
  };

  const requestEditRecord = (record) => {
    showModal(
      'Edit attendance summary?',
      `You are about to edit the attendance summary of ${recordLabel(record)}.\n`
        + 'Important: any change you save here will also be reflected in the Abstract.',
      'warning',
      () => { closeModal(); setEditRecord(record); },
      true,
      'Continue to edit',
    );
  };

  // Delete warns first, then asks for remarks; the remarks go to the audit log with the deleted data.
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingRecord, setDeletingRecord] = useState(false);

  const deleteRecord = (id, personID, record = null) => {
    showModal(
      'Delete attendance summary?',
      `You are about to delete the attendance summary of ${recordLabel(record || { personID })}.\n`
        + 'Important: this will also be reflected in the Abstract, and it cannot be undone.',
      'warning',
      () => { closeModal(); setDeleteTarget({ ...(record || {}), id, personID }); },
      true,
      'Continue to delete',
    );
  };

  const confirmDeleteRecord = async (remarks) => {
    if (!deleteTarget || deletingRecord) return;
    setDeletingRecord(true);
    try {
      await axios.delete(
        `${API_BASE_URL}/attendance/api/overall_attendance_record/${deleteTarget.id}/${deleteTarget.personID}`,
        { ...getAuthHeaders(), data: { remarks } },
      );
      setDeleteTarget(null);
      fetchAttendanceData();
      showModal('Deleted Successfully', 'Record removed from system.', 'success');
    } catch (error) {
      console.error('Delete failed:', error);
      setDeleteTarget(null);
      const status  = error.response?.status;
      const message = error.response?.data?.message || error.response?.data?.error || 'Error';
      if (status === 404)                       showModal('Not Found', 'Record not found or already deleted.', 'error');
      else if (status === 401 || status === 403) showModal('Session Expired', 'Please log in again.', 'error');
      else                                       showModal('Deletion Failed', `${message}`, 'error');
    } finally {
      setDeletingRecord(false);
    }
  };

  const withLateTotal = (r) => ({
    ...r,
    overallRenderedOfficialTimeTardiness:
      r.overallRenderedOfficialTimeTardiness != null &&
      String(r.overallRenderedOfficialTimeTardiness).trim() !== ''
        ? r.overallRenderedOfficialTimeTardiness
        : r._lateTotal != null && String(r._lateTotal).trim() !== ''
          ? r._lateTotal
          : '',
  });

  const [checkingRegular, setCheckingRegular] = useState(false);
  const goToEarningsForRegularPayroll = async () => {
    if (!payrollRecords || payrollRecords.length === 0) {
      showModal('No Data', 'No attendance records available.', 'warning');
      return;
    }
    if (checkingRegular) return;
    setCheckingRegular(true);
    let classified;
    try {
      classified = await classifyRecordsForPayroll(payrollRecords, getAuthHeaders);
    } catch (e) {
      console.error('Employment category check failed:', e);
      showModal('Check Failed', 'Could not verify the employees’ employment categories. Please try again.', 'error');
      setCheckingRegular(false);
      return;
    }
    setCheckingRegular(false);
    const { jobOrder, regular, missingCategory, categoryByEmployee } = classified;

    const excludedText = [
      describeExcluded(jobOrder, (r) => `Job Order (${categoryOf(r, categoryByEmployee)}) — use Job Order Payroll`),
      describeExcluded(missingCategory, () => 'No employment category — set it in Employment Category first'),
    ].filter(Boolean).join('\n');

    const go = (records) => {
      // Audit the hand-off: nothing is saved here (payroll is submitted later in
      // Earnings Management, which logs that itself), so it is a VIEW — the records
      // are opened in Deductions & Earnings Management.
      try {
        const ids = [...new Set(records.map((r) => String(r.personID ?? r.employeeNumber ?? '').trim()).filter(Boolean))];
        const first = records[0] || {};
        const periodStart = String(first.startDate || '').slice(0, 10) || null;
        const periodEnd = String(first.endDate || '').slice(0, 10) || null;
        if (ids.length) {
          logAttendanceModuleAction({
            module: 'Attendance Summary',
            auditButton: 'Viewed attendance summaries in Deductions & Earnings Management',
            auditEvent: 'summary_forward_earnings',
            targetEmployeeNumber: ids.length === 1 ? ids[0] : '#selected',
            targetEmployeeName: ids.length === 1 ? null : `${ids.length} employees`,
            periodStart,
            periodEnd,
            recordsCount: records.length,
            changesSummary: `Employees: ${ids.join(', ')}`,
            saveRemarks:
              jobOrder.length + missingCategory.length > 0
                ? `${jobOrder.length + missingCategory.length} excluded (Job Order or no employment category)`
                : null,
          });
        }
      } catch (e) {
        console.error('Audit log failed', e);
      }
      navigate('/earnings-management', {
        state: {
          fromAttendanceSummaryRegular: true,
          payrollAttendanceRecords: records.map(withLateTotal),
        },
      });
    };

    if (regular.length === 0) {
      showModal(
        'Not Allowed — Regular Payroll',
        `These employees cannot go through Deductions & Earnings Management:\n\n${excludedText}\n\nJob Order employees are paid through Job Order payroll.`,
        'warning',
      );
      return;
    }
    if (jobOrder.length > 0 || missingCategory.length > 0) {
      showModal(
        'Some Employees Excluded',
        `${regular.length} Regular record(s) will continue to Deductions & Earnings Management.\n${jobOrder.length + missingCategory.length} excluded:\n\n${excludedText}\n\nContinue with the Regular records only?`,
        'warning',
        () => { closeModal(); go(regular); },
        true,
      );
      return;
    }
    go(regular);
  };

  const parseHms = (value) => {
    const parts = String(value ?? '').trim().split(':');
    const n = (i) => Math.max(0, parseInt(parts[i], 10) || 0);
    return parts.length && parts[0] !== '' ? { h: n(0), m: n(1), s: n(2) } : { h: 0, m: 0, s: 0 };
  };

  const submitPayrollJO = async () => {
    if (isSubmittingJO) return;
    if (!payrollRecords || payrollRecords.length === 0) {
      showModal('No Data', 'No attendance records available.', 'warning'); return;
    }
    setIsSubmittingJO(true);
    setProcessingOverlay(true);
    setProcessingMessage('Checking employment categories...');
    try {
      const { jobOrder, regular, missingCategory, categoryByEmployee } =
        await classifyRecordsForPayroll(payrollRecords, getAuthHeaders);

      const excludedText = [
        describeExcluded(regular, (r) => `Not a Job Order category (${categoryOf(r, categoryByEmployee)}) — use Deductions & Earnings Management`),
        describeExcluded(missingCategory, () => 'No employment category — set it in Employment Category first'),
      ].filter(Boolean).join('\n');

      if (jobOrder.length === 0) {
        showModal(
          'Submission Blocked — Job Order Payroll',
          `The following employee(s) could not be processed for Job Order Payroll submission:\n\n${excludedText}\n\nOnly employees with a Job Order employment category can be submitted here. Check their category in Employment Category.`,
          'warning',
        );
        return;
      }
      if (regular.length > 0 || missingCategory.length > 0) {
        setProcessingOverlay(false);
        showModal(
          'Confirm Submission',
          `${jobOrder.length} Job Order record(s) will be submitted.\n${regular.length + missingCategory.length} excluded:\n\n${excludedText}\n\nProceed with the Job Order records only?`,
          'warning',
          async () => { closeModal(); await continuePayrollJOSubmission(jobOrder); },
          true,
        );
        return;
      }
      await continuePayrollJOSubmission(jobOrder);
    } catch (error) {
      console.error('Error submitting Payroll JO:', error);
      handlePayrollJOError(error);
    } finally {
      setProcessingOverlay(false); setIsSubmittingJO(false);
    }
  };

  const continuePayrollJOSubmission = async (filteredRecords) => {
    setIsSubmittingJO(true);
    setProcessingOverlay(true);
    setProcessingMessage('Checking for existing payroll entries...');
    try {
      const checks = await Promise.all(filteredRecords.map(async (record) => {
        const empNum = recordEmployeeNumber(record);
        const { startDate, endDate } = record;
        try {
          const res = await axios.get(
            `${API_BASE_URL}/PayrollJORoutes/payroll-jo`,
            { ...getAuthHeaders(), params: { employeeNumber: empNum, startDate, endDate } },
          );
          const hit = Array.isArray(res.data) && res.data.length > 0 ? res.data[0] : null;
          return hit ? { employeeNumber: empNum, startDate, endDate, payrollType: hit.payrollType || 'Payroll' } : null;
        } catch (checkError) {
          if (checkError.response?.status !== 404) console.warn(`Could not check duplicate for ${empNum}:`, checkError);
          return null;
        }
      }));
      const duplicateRecords = checks.filter(Boolean);

      if (duplicateRecords.length > 0) {
        showModal(
          'Duplicate Entries — Job Order Payroll',
          `These employees already have a payroll entry for the period:\n\n${duplicateRecords.map(r => `• Employee ${r.employeeNumber}: ${r.startDate} → ${r.endDate} (existing ${r.payrollType} payroll)`).join('\n')}\n\nRemove or review the existing entry in payroll processing before resubmitting.`,
          'warning',
        );
        return;
      }

      setProcessingMessage('Submitting Job Order payroll...');
      let successCount = 0;
      const failedRecords = [];
      for (const record of filteredRecords) {
        const empNum = recordEmployeeNumber(record);
        try {
          const rendered = parseHms(record.overallRenderedOfficialTime);
          const tardiness = parseHms(withLateTotal(record).overallRenderedOfficialTimeTardiness);
          const payload = {
            employeeNumber: empNum,
            startDate: record.startDate,
            endDate: record.endDate,
            h: tardiness.h, m: tardiness.m, s: tardiness.s,
            rh: rendered.h, rm: rendered.m, rs: rendered.s,
            department: record.code,
            // Audit reads "Sent to Job Order Payroll" instead of a plain add
            source: 'attendance-summary',
          };
          await axios.post(`${API_BASE_URL}/PayrollJORoutes/payroll-jo`, payload, getAuthHeaders());
          successCount++;
        } catch (recordError) {
          console.error(`Failed to submit record for ${empNum}:`, recordError);
          const errorMsg = recordError.response?.data?.error || recordError.response?.data?.message || 'Unknown error';
          failedRecords.push({ employeeNumber: empNum, error: errorMsg });
        }
      }

      if (failedRecords.length > 0) {
        const failedList = failedRecords.map(r => `• Employee ${r.employeeNumber}: ${r.error}`).join('\n');
        if (successCount > 0)
          showModal('Partial Success', `Submitted: ${successCount}\nFailed: ${failedRecords.length}\n\n${failedList}`, 'warning');
        else
          showModal('Submission Failed', `All submissions failed:\n\n${failedList}`, 'error');
      } else {
        setSuccessAction('send'); setSuccessRedirect('/payroll-jo'); setSuccessOverlay(true);
      }
    } catch (error) {
      handlePayrollJOError(error);
    } finally {
      setProcessingOverlay(false);
      setIsSubmittingJO(false);
    }
  };

  const handlePayrollJOError = (error) => {
    let errorMessage = 'Payroll JO submission failed.';
    if (error.response) {
      const status  = error.response.status;
      const message = error.response.data?.message || error.response.data?.error || 'Server error occurred';
      if (status === 409)      errorMessage = `Duplicate entry: ${message}`;
      else if (status === 400) errorMessage = `Invalid data: ${message}`;
      else                     errorMessage = `Error ${status}: ${message}`;
    } else if (error.request) {
      errorMessage = 'Connection failed. Check internet connection.';
    }
    showModal('Submission Error', errorMessage, 'error');
  };

  if (pageLoading || accessLoading) return <OverallAttendanceWireframe />;
  if (!accessLoading && hasAccess !== true)
    return (
      <AccessDenied
        title="Access Denied"
        message="You do not have permission to access Attendance Summary. Contact your administrator to request access."
        returnPath="/admin-home"
        returnButtonText="Return to Home"
      />
    );

  const getCellColor = (group) => {
    if (group === 'rendered')    return '#166534';
    if (group === 'tardiness')   return T.tardiness.color;
    if (group === 'halfday')     return T.halfDay.color;
    if (group === 'absent')      return T.absent.color;
    if (group === 'overall')     return '#166534';
    if (group === 'overallTard') return T.tardiness.color;
    return T.text;
  };

  const getPillStyle = (group) => {
    if (group === 'rendered')    return { bg: T.rendered.bg,   color: T.rendered.color,   border: alpha(T.rendered.color, 0.18) };
    if (group === 'tardiness')   return { bg: T.tardiness.bg,  color: T.tardiness.color,  border: alpha(T.tardiness.color, 0.18) };
    if (group === 'halfday')     return { bg: T.halfDay.bg,    color: T.halfDay.color,    border: alpha(T.halfDay.color, 0.2) };
    if (group === 'absent')      return { bg: T.absent.bg,     color: T.absent.color,     border: alpha(T.absent.color, 0.2) };
    if (group === 'overall')     return { bg: 'rgba(21,128,61,0.13)', color: '#166534', border: 'rgba(21,128,61,0.32)' };
    if (group === 'overallTard') return { bg: 'rgba(230,81,0,0.12)', color: T.tardiness.color, border: 'rgba(230,81,0,0.32)' };
    return null;
  };

  const getColHeaderBg = (group) => {
    if (group === 'rendered')    return '#166534';
    if (group === 'tardiness')   return T.tardiness.color;
    if (group === 'halfday')     return T.halfDay.color;
    if (group === 'absent')      return T.absent.color;
    if (group === 'overall')     return '#0f4a26';
    if (group === 'overallTard') return '#9a3412';
    return T.accentDark;
  };

  const visibleColumns = COLUMN_GROUPS.flatMap((grp) =>
    !grp.alwaysVisible && collapsedGroups.has(grp.key)
      ? []
      : grp.columns.map((c) => ({ ...c, grp })),
  );
  const tableMinWidth = visibleColumns.reduce(
    (sum, c) => sum + (c.key === '_fullName' ? NAME_COL_W : c.key === '_period' ? PERIOD_COL_W : c.key === '_remarks' ? 200 : 110),
    ACTIONS_COL_W,
  );

  const trimmedEmployee = String(employeeNumber || '').trim();
  const canFetch = Boolean(startDate && endDate) && !loading;

  const monthSpan = selectedMonth != null ? monthRange(selectedYear, selectedMonth) : null;
  const isMonthPeriod = Boolean(monthSpan && startDate === monthSpan.start && endDate === monthSpan.end);
  const periodTitle = isMonthPeriod
    ? `${MONTH_FULL[selectedMonth]} ${selectedYear}`
    : (startDate && endDate ? 'Custom range' : 'Select a period');

  return (
    <Fade in timeout={150}>
      <Box>
        <style>{pageCss}</style>

        <Box sx={ATTENDANCE_COMPACT_PAGE_SX}>
          <SectionCard sx={{ mb: 2, overflow: 'hidden' }}>
            <Box
              // Same page header as AttendanceState / AttendanceDevice / AttendanceModification
              sx={{
                px: 4, py: 3,
                background: PANEL_HEADER_BG,
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 2, flexWrap: 'wrap',
                position: 'relative', overflow: 'hidden',
              }}
            >
              <Box sx={{ position: 'absolute', top: -50, right: -50, width: 200, height: 200, borderRadius: '50%', background: 'radial-gradient(circle,rgba(109,35,35,0.10) 0%,transparent 70%)' }} />
              <Box sx={{ position: 'absolute', bottom: -30, left: '30%', width: 150, height: 150, borderRadius: '50%', background: 'radial-gradient(circle,rgba(109,35,35,0.07) 0%,transparent 70%)' }} />
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, position: 'relative', zIndex: 1 }}>
                <SummarizeOutlined sx={{ fontSize: 32, color: T.accent, flexShrink: 0 }} />
                <Box>
                  <Typography sx={{ fontSize: '1.25rem', fontWeight: 900, color: T.accent, lineHeight: 1.2, mb: 0.3 }}>
                    Overall Attendance Report
                  </Typography>
                  <Typography sx={{ fontSize: '0.82rem', color: T.accentMid, fontWeight: 700, opacity: 0.9 }}>
                    Administrative Panel - Review attendance summaries and send them to payroll
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', position: 'relative', zIndex: 1 }}>
                <AttendanceWorkflowNav
                  inline
                  prevStep={prevStep}
                  nextStep={nextStep}
                  onPrevious={goPrevious}
                  onNext={goNext}
                />
                {attendanceData.length > 0 && (
                  <Box sx={{ px: 2.5, py: 0.75, borderRadius: 8, bgcolor: alpha(T.accent, 0.08), border: `1px solid ${alpha(T.accent, 0.18)}` }}>
                    <Typography sx={{ fontSize: '0.8rem', color: T.accent, fontWeight: 700 }}>
                      {attendanceData.length} records
                    </Typography>
                  </Box>
                )}
                <Tooltip title={`Open the list of ${rosterStatus === 'Active' ? 'active employees' : 'all employees'} and see whose summary is already saved for this month`}>
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={<GroupsIcon sx={{ fontSize: '16px !important' }} />}
                    onClick={() => setRosterOpen(true)}
                    sx={{
                      textTransform: 'none', fontWeight: 600, fontSize: '0.78rem', borderRadius: '8px',
                      px: 1.85, py: 0.75,
                      bgcolor: T.accent, color: '#fff',
                      background: `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`,
                      boxShadow: `0 1px 2px rgba(109,35,35,0.20), 0 6px 14px -4px ${alpha(T.accent, 0.40)}`,
                      transition: 'box-shadow 0.18s ease, background 0.18s ease',
                      '&:hover': {
                        bgcolor: T.accentDark,
                        background: `linear-gradient(180deg, ${T.accentDark} 0%, #4a1717 100%)`,
                        boxShadow: `0 2px 4px rgba(109,35,35,0.24), 0 10px 20px -4px ${alpha(T.accent, 0.55)}`,
                      },
                    }}
                  >
                    Employee Checklist
                    {rosterSummary.total > 0 && (
                      <Box component="span" sx={{
                        ml: 1, px: 0.9, py: 0.1, borderRadius: 999,
                        bgcolor: '#fff', color: T.accent,
                        fontSize: '0.68rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums',
                      }}>
                        {rosterSummary.done}/{rosterSummary.total} done
                      </Box>
                    )}
                  </Button>
                </Tooltip>
                <Tooltip title="Reload records">
                  <span>
                    <IconButton
                      onClick={() => fetchAttendanceData({ audit: true })}
                      disabled={!startDate || !endDate || loading}
                      sx={{
                        bgcolor: alpha(T.accent, 0.06), color: T.accent, width: 38, height: 38,
                        border: `1px solid ${T.accentBorder}`,
                        transition: 'background-color 0.18s ease, box-shadow 0.18s ease',
                        '&:hover': { bgcolor: alpha(T.accent, 0.12), boxShadow: '0 2px 8px rgba(109,35,35,0.14)' },
                        '&.Mui-disabled': { bgcolor: alpha(T.accent, 0.04), color: alpha(T.accent, 0.4) },
                      }}
                    >
                      <Refresh sx={{ fontSize: 18 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            </Box>
          </SectionCard>

          <Grid container spacing={2}>

            <Grid item xs={12} lg={3}>
              <SectionCard sx={filterSidebarCardSx}>
                <AttendanceFilterHeader />
                <Box sx={filterPanelScrollSx}>
                  <AttendanceFilterYearQuickRow
                    selectedYear={selectedYear}
                    onYearChange={(e) => { setSelectedYear(parseInt(e.target.value, 10)); setSelectedMonth(null); }}
                    yearOptions={yearOptions}
                    onQuickDate={(v) => applyQuickDateRange(v, setStartDate, setEndDate, setSelectedMonth)}
                  />
                  <AttendanceFilterMonthHeader
                    showClear={selectedMonth !== null && selectedMonth !== undefined}
                    onClear={() => { setSelectedMonth(null); setStartDate(''); setEndDate(''); }}
                  />
                  <AttendanceFilterMonthGrid
                    selectedMonth={selectedMonth}
                    onMonthClick={(idx) => handleMonthClick(idx)}
                  />

                  <AttendanceFilterSectionLabel icon={CalendarToday}>Date range</AttendanceFilterSectionLabel>
                  <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', mb: 1.25 }}>
                    <TextField
                      size="small" type="date" value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      inputProps={{ 'aria-label': 'Start date' }}
                      sx={compactFieldSx}
                    />
                    <TextField
                      size="small" type="date" value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      inputProps={{ 'aria-label': 'End date' }}
                      sx={compactFieldSx}
                    />
                  </Box>

                  {/* Optional — leave blank to include every employee in the period */}
                  <Box sx={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    mt: 1.75, mb: 1, pt: 1.25, borderTop: `1px dashed ${T.accentBorder}`,
                  }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <Typography sx={{ fontSize: '0.68rem', fontWeight: 800, color: T.accent }}>
                        Optional filters
                      </Typography>
                      <Tooltip title="Leave blank to include everyone. Picking an employee ignores department and category.">
                        <InfoIcon sx={{ fontSize: 12, color: alpha(T.accent, 0.45), cursor: 'help' }} />
                      </Tooltip>
                    </Box>
                    {(trimmedEmployee || employeeFieldText || department || employmentCategory) && (
                      <Box
                        onClick={() => {
                          setPickedEmployee(null); setEmployeeFieldText(''); setEmployeeNumber('');
                          setDepartment(''); handleCategoryChange('');
                        }}
                        sx={{ fontSize: '0.62rem', color: T.accent, cursor: 'pointer', fontWeight: 700, '&:hover': { textDecoration: 'underline' } }}
                      >
                        Clear
                      </Box>
                    )}
                  </Box>

                  <AttendanceFilterSectionLabel icon={Person}>Employee</AttendanceFilterSectionLabel>
                  {/* Same employee picker as the other Attendance modules. Typing a
                      number by hand still filters, as the old text box did. */}
                  <Box sx={{ mb: 1.25 }}>
                    <AttendanceEmployeeSearchField
                      value={employeeFieldText}
                      selectedEmployee={pickedEmployee}
                      onSelectEmployee={(emp, num) => {
                        const typed = String(num || '').trim();
                        if (emp) {
                          setPickedEmployee(emp);
                          setEmployeeFieldText(typed);
                          setEmployeeNumber(typed);
                          return;
                        }
                        setPickedEmployee(null);
                        setEmployeeFieldText(num || '');
                        setEmployeeNumber(/^\d[\w-]*$/.test(typed) ? typed : '');
                      }}
                      onClear={() => { setPickedEmployee(null); setEmployeeFieldText(''); setEmployeeNumber(''); }}
                    />
                  </Box>

                  <AttendanceFilterSectionLabel icon={BusinessIcon}>Department</AttendanceFilterSectionLabel>
                  <DepartmentAutocomplete
                    value={department}
                    disabled={Boolean(trimmedEmployee)}
                    onChange={v => { setDepartment(v); setResultQuery(''); }}
                    departments={departmentOptions}
                    allLabel="All departments"
                    fontSize="0.76rem"
                    sx={{ mb: 1.25 }}
                    inputSx={{ ...filterCompactSelectSx, py: '1px !important' }}
                  />

                  <AttendanceFilterSectionLabel icon={CategoryIcon}>Employment category</AttendanceFilterSectionLabel>
                  <Select
                    size="small"
                    fullWidth
                    displayEmpty
                    value={employmentCategory}
                    disabled={Boolean(trimmedEmployee) || categoryGroups.length === 0}
                    onChange={e => handleCategoryChange(e.target.value)}
                    renderValue={(v) => (v ? employmentCategoryLabel || 'Selected category' : 'All employment categories')}
                    MenuListProps={{ dense: true }}
                    sx={{ ...filterCompactSelectSx, mb: 1.25 }}
                  >
                    <MenuItem value="" sx={{ fontSize: '0.78rem', fontWeight: 600 }}>All employment categories</MenuItem>
                    {categoryGroups.map(g => (
                      <React.Fragment key={g.token}>
                        <ListSubheader
                          sx={{
                            bgcolor: 'transparent',
                            lineHeight: '28px',
                            fontSize: '0.6rem',
                            fontWeight: 800,
                            letterSpacing: '0.07em',
                            textTransform: 'uppercase',
                            color: T.muted,
                            borderTop: `1px solid ${T.divider}`,
                            py: 0,
                          }}
                        >
                          {g.label}
                        </ListSubheader>
                        <MenuItem value={g.token} sx={{ fontSize: '0.78rem', fontWeight: 700, minHeight: 32 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', gap: 1 }}>
                            <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.78rem', fontWeight: 700, noWrap: true }}>
                              {g.label}
                            </Typography>
                            <CategoryCount count={g.count} />
                          </Box>
                        </MenuItem>
                        {g.categories.map(c => (
                          <MenuItem key={c.token} value={c.token} sx={{ fontSize: '0.76rem', pl: 3.5, minHeight: 30 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', gap: 1 }}>
                              <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.76rem', noWrap: true }}>
                                {c.label}
                              </Typography>
                              <CategoryCount count={c.count} />
                            </Box>
                          </MenuItem>
                        ))}
                      </React.Fragment>
                    ))}
                  </Select>
                </Box>

                {/* Pinned footer — the fetch applies to the period and any optional filters above */}
                <Box sx={{ px: 2, pt: 1.25, pb: 1.5, borderTop: `1px solid ${T.divider}`, bgcolor: '#fff', flexShrink: 0 }}>
                  <Button
                    variant="contained"
                    fullWidth
                    onClick={() => fetchAttendanceData({ audit: true })}
                    disabled={!canFetch}
                    startIcon={loading
                      ? <CircularProgress size={13} sx={{ color: '#fff' }} />
                      : <Search sx={{ fontSize: '14px !important' }} />}
                    // Same "Fetch Records" button as AttendanceDevice / AttendanceState
                    sx={{
                      borderRadius: '6px',
                      textTransform: 'none',
                      fontWeight: 600,
                      fontSize: '0.74rem',
                      py: 0.6,
                      mb: 0.75,
                      bgcolor: T.accent,
                      color: '#fff',
                      boxShadow: `0 2px 8px ${alpha(T.accent, 0.28)}`,
                      '&:hover': { bgcolor: T.accentDark },
                      '&.Mui-disabled': { bgcolor: alpha(T.accent, 0.35), color: '#fff' },
                    }}
                  >
                    {loading ? 'Loading…' : 'Fetch Records'}
                  </Button>

                  <AttendanceFilterSummaryBox
                    title="Record Summary"
                    primary={
                      loading
                        ? 'Loading records...'
                        : attendanceData.length > 0
                          ? `${resultStats.records} ${resultStats.records === 1 ? 'record' : 'records'} · ${resultStats.employees} ${resultStats.employees === 1 ? 'employee' : 'employees'}`
                          : 'No records loaded'
                    }
                    secondary={
                      startDate && endDate ? `${periodTitle} · ${startDate} → ${endDate}` : 'Select a month, then fetch records.'
                    }
                  />
                </Box>
              </SectionCard>
            </Grid>

            <Grid item xs={12} lg={9}>
              <SectionCard ref={resultsRef} sx={{ ...attendanceMainPanelHeightSx, display: 'flex', flexDirection: 'column', position: 'relative' }}>

                {attendanceData.length > 0 && !loading && (
                  <Box sx={{
                    pl: 2, pr: 3,
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap',
                    borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint, flexShrink: 0,
                  }}>
                  <Tabs
                    value={summaryTab}
                    onChange={(_, v) => setSummaryTab(v)}
                    sx={{
                      minHeight: 44,
                      '& .MuiTabs-indicator': { bgcolor: T.accent, height: 2.5, borderRadius: '2px 2px 0 0' },
                    }}
                  >
                    {[
                      { value: 'employees', label: 'Regular Employees', count: tabCounts.employees },
                      { value: 'jobOrder', label: 'Job Order', count: tabCounts.jobOrder },
                    ].map((t) => (
                      <Tab
                        key={t.value}
                        value={t.value}
                        disabled={t.count === 0}
                        disableRipple
                        label={
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                            {t.label}
                            <CategoryCount count={t.count} />
                          </Box>
                        }
                        sx={{
                          minHeight: 44, py: 0, px: 1.5, minWidth: 0,
                          textTransform: 'none', fontSize: '0.78rem', fontWeight: 700, color: T.muted,
                          '&.Mui-selected': { color: T.accent },
                          '&:hover': { color: T.accent },
                        }}
                      />
                    ))}
                  </Tabs>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.75 }}>
                      <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontWeight: 600 }} noWrap>
                        {filteredAttendanceData.length === tabAttendanceData.length
                          ? `${tabAttendanceData.length} ${tabAttendanceData.length === 1 ? 'record' : 'records'}`
                          : `${filteredAttendanceData.length} of ${tabAttendanceData.length} records`}
                      </Typography>
                      <TextField
                        size="small"
                        placeholder="Search name, number, or department"
                        value={resultQuery}
                        onChange={e => setResultQuery(e.target.value)}
                        sx={{ width: 260, ...compactFieldSx }}
                        InputProps={{
                          startAdornment: (
                            <InputAdornment position="start">
                              <Search sx={{ fontSize: 15, color: T.faint }} />
                            </InputAdornment>
                          ),
                          endAdornment: resultQuery ? (
                            <InputAdornment position="end">
                              <IconButton size="small" onClick={() => setResultQuery('')} aria-label="Clear search" sx={{ p: 0.25, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}>
                                <CloseIcon sx={{ fontSize: 14 }} />
                              </IconButton>
                            </InputAdornment>
                          ) : null,
                        }}
                      />
                    </Box>
                  </Box>
                )}

                {attendanceData.length > 0 && !loading && (
                  <Box sx={{
                    px: 3, py: 1.25,
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap',
                    borderBottom: `1px solid ${T.divider}`, flexShrink: 0,
                  }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mr: 0.5 }}>
                        <ViewColumn sx={{ fontSize: 13, color: alpha(T.accent, 0.55) }} />
                        <Typography sx={{ fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase', color: alpha(T.accent, 0.6) }}>
                          Show columns
                        </Typography>
                      </Box>
                      {COLUMN_GROUPS.filter(g => !g.alwaysVisible).map(grp => {
                        const on = !collapsedGroups.has(grp.key);
                        return (
                          <Box
                            key={grp.key}
                            role="button"
                            aria-pressed={on}
                            onClick={() => toggleGroup(grp.key)}
                            sx={{
                              display: 'flex', alignItems: 'center', gap: 0.4,
                              px: 1.1, py: 0.45, borderRadius: '7px', cursor: 'pointer',
                              border: `1px solid ${on ? T.accent : T.accentBorder}`,
                              bgcolor: on ? T.accent : '#fff',
                              transition: 'all 0.16s ease',
                              boxShadow: on ? `0 2px 6px ${alpha(T.accent, 0.20)}` : 'none',
                              '&:hover': on ? { bgcolor: T.accentDark, boxShadow: `0 3px 10px ${alpha(T.accent, 0.30)}` } : { bgcolor: T.accentFaint, borderColor: T.accent },
                            }}
                          >
                            {on && <CheckIcon sx={{ fontSize: 12, color: '#fff' }} />}
                            <Typography sx={{ fontSize: '0.7rem', fontWeight: on ? 700 : 600, color: on ? '#fff' : T.accent, lineHeight: 1 }}>
                              {grp.label}
                            </Typography>
                          </Box>
                        );
                      })}
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                      {/* Legend — swatches match the cell colors; counts are for the active tab */}
                      {[
                        { label: 'rendered time', tone: T.rendered },
                        { label: 'late', value: resultStats.late, tone: T.tardiness },
                        { label: 'absent', value: resultStats.absent, tone: T.absent },
                        { label: 'half day', value: resultStats.halfDay, tone: T.halfDay },
                      ].map(s => (
                        <Box key={s.label} sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
                          <Box sx={{ width: 10, height: 10, borderRadius: '3px', bgcolor: s.tone.bg, border: `1px solid ${s.tone.border}` }} />
                          <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontWeight: 600 }}>
                            {s.value != null && <Box component="span" sx={{ color: T.text, fontWeight: 800 }}>{s.value} </Box>}
                            {s.label}
                          </Typography>
                        </Box>
                      ))}
                    </Box>
                  </Box>
                )}

                <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden' }}>
                  {loading ? (
                    <Box sx={{ py: 10, textAlign: 'center' }}>
                      <CircularProgress size={36} sx={{ color: T.accent, mb: 2 }} />
                      <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.muted }}>
                        Loading attendance summaries…
                      </Typography>
                    </Box>
                  ) : attendanceData.length === 0 ? (
                    <Box sx={{ py: 10, textAlign: 'center' }}>
                      <Box sx={{ width: 76, height: 76, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2, border: `1px solid ${T.accentBorder}` }}>
                        <Summarize sx={{ fontSize: 32, color: alpha(T.accent, 0.35) }} />
                      </Box>
                      <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: T.text, mb: 0.5 }}>
                        Select a Period
                      </Typography>
                      <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>
                        Choose a month from the left panel, then click Fetch Records.
                      </Typography>
                    </Box>
                  ) : filteredAttendanceData.length === 0 ? (
                    <Box sx={{ py: 10, textAlign: 'center' }}>
                      <Box sx={{ width: 76, height: 76, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2, border: `1px solid ${T.accentBorder}` }}>
                        <InfoIcon sx={{ fontSize: 32, color: alpha(T.accent, 0.35) }} />
                      </Box>
                      <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: T.text, mb: 0.5 }}>
                        No matching records
                      </Typography>
                      <Typography
                        onClick={() => setResultQuery('')}
                        sx={{ fontSize: '0.78rem', color: T.accent, fontWeight: 700, cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
                      >
                        Clear search
                      </Typography>
                    </Box>
                  ) : (
                    <Box sx={{
                      flex: 1, minHeight: 0, overflowX: 'auto', overflowY: 'auto',
                      scrollbarWidth: 'thin',
                      '&::-webkit-scrollbar': { height: 7, width: 7 },
                      '&::-webkit-scrollbar-track': { background: T.accentFaint },
                      '&::-webkit-scrollbar-thumb': { background: alpha(T.accentMid, 0.55), borderRadius: 4, '&:hover': { background: T.accentMid } },
                    }}>
                      <Table sx={{ minWidth: tableMinWidth, borderCollapse: 'separate', borderSpacing: 0 }}>
                        <TableHead>
                          <TableRow>
                            {visibleColumns.map(({ label, key, group, grp }) => {
                              const isNameCol = key === '_fullName';
                              const tone = group ? getColHeaderBg(group) : grp.headerBg;
                              return (
                                <TableCell
                                  key={key}
                                  sx={{
                                    position: 'sticky', top: 0,
                                    ...(isNameCol ? { left: 0, zIndex: 4, boxShadow: '10px 0 14px -10px rgba(0,0,0,0.35)' } : { zIndex: 2 }),
                                    minWidth: isNameCol ? NAME_COL_W : key === '_period' ? PERIOD_COL_W : DATE_LIST_KEYS.has(key) || key === '_remarks' ? 200 : 96,
                                    width: '1%',
                                    textAlign: isNameCol ? 'left' : 'center',
                                    bgcolor: T.accent,
                                    background: `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`,
                                    borderBottom: `2px solid ${tone === T.accentDark ? T.accentDark : tone}`,
                                    px: isNameCol ? 2 : 1.25, py: 1.2,
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: isNameCol ? 'flex-start' : 'center', gap: 0.75 }}>
                                    {isNameCol && (
                                      <Tooltip title={visibleSelectedCount === pagedAttendanceData.length ? 'Unselect this page' : 'Select all on this page'}>
                                        <Checkbox
                                          size="small"
                                          checked={pagedAttendanceData.length > 0 && visibleSelectedCount === pagedAttendanceData.length}
                                          indeterminate={visibleSelectedCount > 0 && visibleSelectedCount < pagedAttendanceData.length}
                                          onChange={toggleSelectAllVisible}
                                          inputProps={{ 'aria-label': 'Select all records on this page' }}
                                          sx={{ p: 0.25, ml: -0.5, color: 'rgba(255,255,255,0.75)', '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: '#fff' } }}
                                        />
                                      </Tooltip>
                                    )}
                                    <Box>
                                      {!grp.alwaysVisible && (
                                        <Typography sx={{ fontSize: '0.54rem', fontWeight: 700, color: '#fff', opacity: 0.75, lineHeight: 1.2, letterSpacing: '0.07em', textTransform: 'uppercase' }}>
                                          {grp.label}
                                        </Typography>
                                      )}
                                      <Typography sx={{ fontSize: '0.62rem', fontWeight: 700, color: '#fff', lineHeight: 1.3, letterSpacing: '0.07em', textTransform: 'uppercase' }}>
                                        {label}
                                      </Typography>
                                    </Box>
                                  </Box>
                                </TableCell>
                              );
                            })}
                            {/* Filler — takes the leftover width so data columns stay compact */}
                            <TableCell aria-hidden sx={{
                              position: 'sticky', top: 0, zIndex: 2, p: 0,
                              bgcolor: T.accent,
                              background: `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`,
                              borderBottom: `2px solid ${T.accentDark}`,
                            }} />
                            <TableCell sx={{
                              position: 'sticky', top: 0, right: 0, zIndex: 4,
                              minWidth: ACTIONS_COL_W, textAlign: 'center',
                              bgcolor: T.accent,
                              background: `linear-gradient(180deg, ${T.accent} 0%, ${T.accentDark} 100%)`,
                              borderBottom: `2px solid ${T.accentDark}`,
                              px: 1.5, py: 1.2,
                              boxShadow: '-10px 0 14px -10px rgba(0,0,0,0.35)',
                            }}>
                              <Typography sx={{ fontSize: '0.62rem', fontWeight: 700, color: '#fff', lineHeight: 1.3, letterSpacing: '0.07em', textTransform: 'uppercase' }}>Actions</Typography>
                            </TableCell>
                          </TableRow>
                        </TableHead>

                        <TableBody>
                          {pagedAttendanceData.map((record, index) => {
                            const isEditing = Boolean(editRecord && editRecord.id === record.id);
                            const isSelected = selectedIds.has(record.id);
                            return (
                              <TableRow
                                key={record.id ?? index}
                                sx={{
                                  transition: 'background-color 0.14s ease',
                                  '&:nth-of-type(odd) td:not(.actions-col):not(.name-col)': { bgcolor: T.rowOdd },
                                  '&:hover td:not(.actions-col):not(.name-col)': { bgcolor: T.rowHover },
                                  '&:hover td.name-col': { bgcolor: '#fbf3f3' },
                                  '&:hover td.actions-col': { bgcolor: '#fbf3f3' },
                                }}
                              >
                                {visibleColumns.map(({ key, group }) => {
                                  const isDateListCol = key === '_absentTotalDays' || key === '_halfTotalDays';
                                  const isNameCol = key === '_fullName';
                                  const isTardinessCol = key === 'overallRenderedOfficialTimeTardiness';
                                  const isLateCol = key === '_lateTotal';
                                  const displayVal = isEditing && isTardinessCol ? tardinessFromParts(editRecord) : record[key];
                                  const filled = hasValue(displayVal);
                                  const canEditCell = isEditing && key !== 'code' && !isTardinessCol && (isLateCol || !String(key).startsWith('_'));
                                  const pill = group ? getPillStyle(group) : null;

                                  const editInput = (field, width = '110px', onValue = null) => (
                                    <input
                                      className="oa-input"
                                      value={editRecord[field] ?? ''}
                                      onChange={e => setEditRecord(onValue ? onValue(editRecord, e.target.value) : { ...editRecord, [field]: e.target.value })}
                                      onClick={e => e.stopPropagation()}
                                      style={{
                                        width, padding: '6px 9px', borderRadius: '7px',
                                        border: `1px solid ${T.accentBorder}`, fontSize: '0.8rem',
                                        fontFamily: 'monospace', outline: 'none',
                                        background: '#fff', color: T.text,
                                        transition: 'border-color 0.18s ease, box-shadow 0.18s ease',
                                      }}
                                    />
                                  );

                                  let content;
                                  if (canEditCell) {
                                    content = isLateCol
                                      ? editInput('lateTotalTime', '110px', (rec, v) => {
                                          const next = { ...rec, lateTotalTime: v, _lateTotal: v };
                                          return { ...next, overallRenderedOfficialTimeTardiness: tardinessFromParts(next) };
                                        })
                                      : editInput(key);
                                  } else if (isNameCol) {
                                    const empNo = String(record.personID ?? '').trim();
                                    const dept = String(record.code ?? '').trim();
                                    const deptFull = String(record.departmentName ?? '').trim();
                                    content = (
                                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                                        <Checkbox
                                          size="small"
                                          checked={isSelected}
                                          onChange={() => toggleSelected(record.id)}
                                          inputProps={{ 'aria-label': `Select ${displayVal || empNo || 'record'}` }}
                                          sx={{ p: 0.25, ml: -0.5, mr: -0.5, color: alpha(T.accent, 0.4), '&.Mui-checked': { color: T.accent } }}
                                        />
                                        <Avatar sx={{
                                          width: 34, height: 34, fontSize: '0.72rem', fontWeight: 800,
                                          bgcolor: T.accentFaint, color: T.accent,
                                          border: `1px solid ${T.accentBorder}`,
                                          boxShadow: 'inset 0 0 0 2px #fff',
                                          flexShrink: 0,
                                        }}>
                                          {getInitials(displayVal)}
                                        </Avatar>
                                        <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.3 }}>
                                          <Typography noWrap sx={{ fontSize: '0.85rem', fontWeight: 700, color: T.text, maxWidth: NAME_COL_W - 106, lineHeight: 1.25 }}>
                                            {filled ? displayVal : '—'}
                                          </Typography>
                                          {isEditing ? editInput('personID', '120px') : (
                                            <Typography noWrap sx={{ fontSize: '0.72rem', fontWeight: 600, color: T.muted, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
                                              {empNo ? `#${empNo}` : '—'}
                                            </Typography>
                                          )}
                                          {dept && (
                                            <Tooltip title={deptFull && deptFull !== dept ? deptFull : ''} placement="top" arrow>
                                              <Box component="span" sx={{
                                                alignSelf: 'flex-start', maxWidth: NAME_COL_W - 106,
                                                px: 0.9, py: 0.1, borderRadius: R.pill,
                                                fontSize: '0.64rem', fontWeight: 700, lineHeight: 1.5,
                                                color: T.accent, bgcolor: T.accentFaint,
                                                border: `1px solid ${T.accentBorder}`,
                                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                              }}>
                                                {dept}
                                              </Box>
                                            </Tooltip>
                                          )}
                                        </Box>
                                      </Box>
                                    );
                                  } else if (key === '_period') {
                                    // From / To stacked so the column stays narrow
                                    const periodLine = (label, value) => (
                                      <Box sx={{ display: 'grid', gridTemplateColumns: '34px auto', alignItems: 'center', columnGap: 0.5 }}>
                                        <Box component="span" sx={{ fontSize: '0.6rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.faint }}>
                                          {label}
                                        </Box>
                                        {value}
                                      </Box>
                                    );
                                    content = isEditing ? (
                                      <Box sx={{ display: 'inline-flex', flexDirection: 'column', gap: 0.5 }}>
                                        {periodLine('From', editInput('startDate'))}
                                        {periodLine('To', editInput('endDate'))}
                                      </Box>
                                    ) : (record.startDate || record.endDate) ? (
                                      <Box sx={{ display: 'inline-flex', flexDirection: 'column', gap: 0.25, fontSize: '0.78rem', fontWeight: 600, color: T.text, whiteSpace: 'nowrap', textAlign: 'left' }}>
                                        {periodLine('From', shortDateLabel(record.startDate) || '—')}
                                        {periodLine('To', shortDateLabel(record.endDate) || '—')}
                                      </Box>
                                    ) : <Box component="span" sx={{ color: T.faint }}>—</Box>;
                                  } else if (key === '_remarks') {
                                    const remark = String(record.edit_remarks ?? '').trim();
                                    const editedMeta = [
                                      record.edited_at ? shortDateLabel(record.edited_at) : null,
                                      record.edited_by ? `#${record.edited_by}` : null,
                                    ].filter(Boolean).join(' · ');
                                    content = remark ? (
                                      <Tooltip
                                        arrow
                                        placement="top"
                                        enterDelay={300}
                                        title={<Box sx={{ maxWidth: 280, whiteSpace: 'pre-wrap' }}>{remark}</Box>}
                                      >
                                        <Box sx={{ textAlign: 'left', cursor: 'default' }}>
                                          <Typography sx={{
                                            fontSize: '0.76rem', fontWeight: 600, color: T.text, lineHeight: 1.35,
                                            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                                            wordBreak: 'break-word',
                                          }}>
                                            {remark}
                                          </Typography>
                                          {editedMeta && (
                                            <Typography noWrap sx={{ fontSize: '0.66rem', color: T.faint, fontWeight: 600, mt: 0.25 }}>
                                              Edited {editedMeta}
                                            </Typography>
                                          )}
                                        </Box>
                                      </Tooltip>
                                    ) : <Box component="span" sx={{ color: T.faint, fontWeight: 500 }}>—</Box>;
                                  } else if (isDateListCol && pill) {
                                    content = key === '_absentTotalDays' ? (
                                      <DayListCell days={record.absentDays} time={record.absentTime} dates={record.absentDates} pill={pill} />
                                    ) : (
                                      <DayListCell days={record.halfDays} time={record.halfDayShortfallTime} dates={record.halfDayDates} pill={pill} />
                                    );
                                  } else if (pill) {
                                    if (!filled) {
                                      content = <Box component="span" sx={{ color: T.faint, fontWeight: 500 }}>—</Box>;
                                    } else {
                                      const inner = (
                                        <Box component="span" sx={{
                                          display: 'inline-block',
                                          px: 1.2, py: 0.4,
                                          borderRadius: isDateListCol ? '9px' : '8px',
                                          bgcolor: pill.bg, color: pill.color,
                                          border: `1px solid ${pill.border}`,
                                          fontFamily: 'monospace', fontWeight: 700, fontSize: '0.78rem',
                                          whiteSpace: isDateListCol ? 'normal' : 'nowrap',
                                          lineHeight: isDateListCol ? 1.35 : 1.4,
                                          cursor: isDateListCol ? 'default' : undefined,
                                        }}>
                                          {displayVal}
                                        </Box>
                                      );
                                      content = isDateListCol ? (
                                        <Tooltip title={String(displayVal)} placement="top" enterDelay={300}>
                                          {inner}
                                        </Tooltip>
                                      ) : inner;
                                    }
                                  } else {
                                    content = filled ? displayVal : <Box component="span" sx={{ color: T.faint, fontWeight: 500 }}>—</Box>;
                                  }

                                  return (
                                    <TableCell
                                      key={key}
                                      className={isNameCol ? 'name-col' : undefined}
                                      sx={{
                                        fontSize: '0.8rem',
                                        fontVariantNumeric: 'tabular-nums',
                                        borderBottom: `1px solid ${T.divider}`,
                                        px: isNameCol ? 2 : 1.25, py: 1.2,
                                        width: '1%',
                                        minWidth: isDateListCol || key === '_remarks' ? 200 : undefined,
                                        textAlign: isNameCol ? 'left' : 'center',
                                        whiteSpace: isDateListCol || key === '_remarks' ? 'normal' : 'nowrap',
                                        maxWidth: isDateListCol ? 300 : key === '_remarks' ? 260 : undefined,
                                        fontWeight: 500,
                                        color: key === 'personID' ? T.muted : getCellColor(group),
                                        bgcolor: isEditing && !isNameCol ? T.accentFaint : undefined,
                                        transition: 'background-color 0.14s ease',
                                        ...(isNameCol ? {
                                          position: 'sticky', left: 0, zIndex: 1,
                                          minWidth: NAME_COL_W,
                                          bgcolor: isEditing || isSelected ? '#fbf3f3' : '#fff',
                                          boxShadow: '10px 0 14px -10px rgba(0,0,0,0.18)',
                                        } : {}),
                                      }}
                                    >
                                      {content}
                                    </TableCell>
                                  );
                                })}

                                <TableCell aria-hidden sx={{ p: 0, borderBottom: `1px solid ${T.divider}` }} />

                                <TableCell
                                  className="actions-col"
                                  sx={{
                                    position: 'sticky',
                                    right: 0,
                                    zIndex: 3,
                                    minWidth: ACTIONS_COL_W,
                                    borderBottom: `1px solid ${T.divider}`,
                                    px: 1.5,
                                    py: 1,
                                    bgcolor: isEditing ? '#fbf3f3' : '#fff',
                                    boxShadow: '-10px 0 14px -10px rgba(0,0,0,0.20)',
                                  }}
                                >
                                  <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center', justifyContent: 'center' }}>
                                    {isEditing ? (
                                      <>
                                        <IconAction
                                          icon={<SaveIcon sx={{ fontSize: 13 }} />}
                                          label="Save"
                                          color="#166534"
                                          hoverBg="rgba(21,128,61,0.08)"
                                          onClick={requestSaveRecord}
                                        />
                                        <IconAction
                                          icon={<CancelIcon sx={{ fontSize: 13 }} />}
                                          label="Cancel"
                                          color={T.muted}
                                          hoverBg="rgba(0,0,0,0.05)"
                                          onClick={() => setEditRecord(null)}
                                        />
                                      </>
                                    ) : (
                                      <>
                                        <IconAction
                                          icon={<EditIcon sx={{ fontSize: 13 }} />}
                                          label="Edit"
                                          color={T.accent}
                                          hoverBg={T.accentFaint}
                                          onClick={() => requestEditRecord(record)}
                                        />
                                        {/* Delete hidden for now — only Edit is offered.
                                        <IconAction
                                          icon={<DeleteIcon sx={{ fontSize: 13 }} />}
                                          label="Delete"
                                          color="#991b1b"
                                          hoverBg="rgba(153,27,27,0.07)"
                                          onClick={() => deleteRecord(record.id, record.personID, record)}
                                        />
                                        */}
                                      </>
                                    )}
                                  </Box>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </Box>
                  )}
                </Box>

                {attendanceData.length > 0 && !loading && (
                  <>
                    <Box sx={{
                      px: 3, py: 1.5,
                      borderTop: `1px solid ${T.divider}`, bgcolor: T.accentFaint, flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap',
                    }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                          <Typography sx={{ fontSize: '0.82rem', fontWeight: 800, color: T.text, lineHeight: 1.3 }}>
                            {tabSelectedRecords.length
                              ? `Send ${tabSelectedRecords.length} selected ${isJOTab ? 'Job Order' : 'Regular'} to payroll`
                              : `Send all ${isJOTab ? 'Job Order' : 'Regular employees'} to payroll`}
                          </Typography>
                          {tabSelectedRecords.length > 0 && (
                            <Box
                              onClick={() => setSelectedIds(new Set())}
                              sx={{ fontSize: '0.68rem', color: T.accent, cursor: 'pointer', fontWeight: 700, '&:hover': { textDecoration: 'underline' } }}
                            >
                              Clear selection
                            </Box>
                          )}
                        </Box>
                        <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontWeight: 600 }}>
                          {selectedEligibility.loading
                            ? 'Checking employment categories…'
                            : isJOTab
                              ? `${selectedEligibility.jobOrder.length} Job Order ${selectedEligibility.jobOrder.length === 1 ? 'record' : 'records'}`
                              : `${selectedEligibility.regular.length} Regular ${selectedEligibility.regular.length === 1 ? 'record' : 'records'}${selectedEligibility.missingCategory.length ? ` · ${selectedEligibility.missingCategory.length} no category (skipped)` : ''}`}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {/* Pager — same controls as AttendanceState, sitting beside the send action */}
                        {filteredAttendanceData.length > 0 && (
                          <>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                                {tablePageStart + 1}–{tablePageStart + pagedAttendanceData.length} of {filteredAttendanceData.length.toLocaleString()}
                              </Typography>
                              <Select
                                size="small"
                                value={tablePageSize}
                                onChange={(e) => setTablePageSize(Number(e.target.value))}
                                inputProps={{ 'aria-label': 'Rows per page' }}
                                sx={{
                                  fontSize: '0.72rem',
                                  bgcolor: '#fff',
                                  borderRadius: '6px',
                                  '& .MuiSelect-select': { py: '3px', pl: 1 },
                                  '& .MuiOutlinedInput-notchedOutline': { borderColor: T.accentBorder },
                                  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: T.accent },
                                }}
                              >
                                {[25, 50, 100].map((n) => (
                                  <MenuItem key={n} value={n} sx={{ fontSize: '0.76rem' }}>{n} / page</MenuItem>
                                ))}
                              </Select>
                              <Pagination
                                count={tablePageCount}
                                page={safeTablePage}
                                onChange={(_, p) => setTablePage(p)}
                                size="small"
                                siblingCount={1}
                                sx={{
                                  '& .MuiPaginationItem-root': { fontSize: '0.74rem', fontWeight: 600, color: T.muted },
                                  '& .MuiPaginationItem-root.Mui-selected': { bgcolor: T.accent, color: '#fff', '&:hover': { bgcolor: T.accentDark } },
                                }}
                              />
                            </Box>
                            <Box sx={{ width: '1px', alignSelf: 'stretch', bgcolor: T.accentBorder }} />
                          </>
                        )}
                        {isJOTab ? (
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: T.muted, whiteSpace: 'nowrap' }}>
                              Send to:
                            </Typography>
                            <Button
                              variant="contained"
                              size="small"
                              onClick={() => setShowJOConfirm(true)}
                              disabled={isSubmittingJO || (!selectedEligibility.loading && selectedEligibility.jobOrder.length === 0)}
                              startIcon={isSubmittingJO ? <CircularProgress size={13} sx={{ color: '#fff' }} /> : null}
                              endIcon={isSubmittingJO ? null : <ChevronRightIcon sx={{ fontSize: '16px !important' }} />}
                              sx={containedBtnSx}
                            >
                              {isSubmittingJO ? 'Submitting…' : 'Job Order Payroll'}
                            </Button>
                          </Box>
                        ) : (
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: T.muted, whiteSpace: 'nowrap' }}>
                              Send to:
                            </Typography>
                            <Tooltip title="Leave deductions and SC/CTO are applied there first, then it goes to payroll.">
                              <span>
                                <Button
                                  variant="contained"
                                  size="small"
                                  onClick={goToEarningsForRegularPayroll}
                                  disabled={checkingRegular || (!selectedEligibility.loading && selectedEligibility.regular.length === 0)}
                                  endIcon={<ChevronRightIcon sx={{ fontSize: '16px !important' }} />}
                                  sx={containedBtnSx}
                                >
                                  {checkingRegular ? 'Checking categories…' : 'Deductions & Earnings Management'}
                                </Button>
                              </span>
                            </Tooltip>
                          </Box>
                        )}
                      </Box>
                    </Box>
                  </>
                )}
              </SectionCard>
            </Grid>
          </Grid>
        </Box>

        <Drawer
          anchor="right"
          open={rosterOpen}
          onClose={() => setRosterOpen(false)}
          sx={{ zIndex: 1200 }}
          PaperProps={{
            sx: {
              top: { xs: 0, sm: '62px' },
              bottom: { xs: 0, sm: '48px' },
              height: { xs: '100%', sm: 'auto' },
              maxHeight: { xs: '100dvh', sm: 'calc(100dvh - 110px)' },
              width: { xs: '100%', sm: 400 },
              borderRadius: { xs: 0, sm: '16px 0 0 16px' },
              bgcolor: T.page,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '-12px 0 36px -8px rgba(0,0,0,0.18)',
            },
          }}
        >
          <Box sx={{
            px: 2.5, py: 2,
            bgcolor: '#fff',
            borderBottom: `1px solid ${T.divider}`,
            borderLeft: `5px solid ${T.accent}`,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5,
          }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ width: 40, height: 40, borderRadius: R.panel, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <GroupsIcon sx={{ fontSize: 22, color: T.accent }} />
              </Box>
              <Box>
                <Typography sx={{ fontSize: '1rem', fontWeight: 800, lineHeight: 1.2, color: T.text, letterSpacing: '-0.005em' }}>Employee Checklist</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: T.muted, fontWeight: 500 }}>
                  See whose summary is saved · click a name to load it
                </Typography>
              </Box>
            </Box>
            <IconButton
              size="small"
              onClick={() => setRosterOpen(false)}
              aria-label="Close employee list"
              sx={{ color: T.muted, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
          <Box sx={{ px: 1.5, pt: 1.5, bgcolor: T.page }}>
            <AttendanceFilterToggleRow
              options={[
                { val: 'Active', label: `Active employees (${rosterSummary.activeCount})` },
                { val: 'all', label: `All (${rosterSummary.allCount})` },
              ]}
              value={rosterStatus}
              onChange={setRosterStatus}
            />
          </Box>
          <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 1.5, pt: 0 }}>
            <AttendanceRosterSidebar
              themeT={T}
              year={rosterYear}
              month={rosterMonth}
              onShiftMonth={shiftRosterMonth}
              rows={visibleRosterRows}
              loading={rosterLoading}
              error={rosterError}
              filter={rosterFilter}
              onFilter={setRosterFilter}
              query={rosterQuery}
              onQuery={setRosterQuery}
              department={rosterDepartment}
              onDepartment={setRosterDepartment}
              departments={rosterDepartments}
              onSelectEmployee={(row) => { selectRosterEmployee(row); setRosterOpen(false); }}
              selectedEmployeeNumber={employeeNumber}
              doneCount={rosterSummary.done}
              totalCount={rosterSummary.total}
            />
          </Box>
        </Drawer>

        <EditRemarksDialog
          open={remarksOpen}
          onClose={() => setRemarksOpen(false)}
          onConfirm={updateRecord}
          record={editRecord}
          saving={savingEdit}
        />

        <EditRemarksDialog
          mode="delete"
          open={Boolean(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          onConfirm={confirmDeleteRecord}
          record={deleteTarget}
          saving={deletingRecord}
        />

        <PayrollConfirmDialog
          open={showJOConfirm}
          onClose={() => setShowJOConfirm(false)}
          onConfirm={submitPayrollJO}
          title="Job Order Payroll Submission"
          subtitle="The following records are pending submission to Job Order Payroll. Verify all entries are accurate before proceeding."
          recordCount={selectedEligibility.jobOrder.length}
          recordLabel="Job Order Payroll"
          isSubmitting={isSubmittingJO}
          checking={selectedEligibility.loading}
          excludedCount={selectedEligibility.regular.length + selectedEligibility.missingCategory.length}
          excludedNote={[
            selectedEligibility.regular.length ? `${selectedEligibility.regular.length} not a Job Order category (use Deductions & Earnings Management)` : '',
            selectedEligibility.missingCategory.length ? `${selectedEligibility.missingCategory.length} with no employment category` : '',
          ].filter(Boolean).join('; ')}
        />

        <StyledModal
          open={modal.open}
          onClose={closeModal}
          title={modal.title}
          message={modal.message}
          type={modal.type}
          onConfirm={modal.onConfirm}
          showCancel={modal.showCancel}
          confirmLabel={modal.confirmLabel}
        />

        <LoadingOverlay open={processingOverlay} message={processingMessage || 'Processing...'} />
        <SuccessfulOverlay
          open={successOverlay}
          action={successAction}
          showOkButton
          onClose={() => { setSuccessOverlay(false); if (successRedirect) navigate(successRedirect); }}
        />
      </Box>
    </Fade>
  );
};


export default OverallAttendance;
