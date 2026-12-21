import API_BASE_URL from '../../apiConfig';
import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  memo,
} from 'react';
import { useNavigate } from 'react-router-dom';
import useAttendanceRealtimeRefresh from '../../hooks/useAttendanceRealtimeRefresh';
import useAttendanceWorkflow from '../../hooks/useAttendanceWorkflow';
import AttendanceWorkflowNav from './AttendanceWorkflowNav';
import { navigateAttendanceWorkflow } from '../../utils/attendanceWorkflow';
import { ATTENDANCE_REASON_GROUPS, applyReasonPreset, findLeadingReasonPreset } from '../../utils/attendanceReasonPresets';
import axios from 'axios';
import {
  Box,
  Typography,
  Alert,
  Collapse,
  Chip,
  CircularProgress,
  Fade,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Autocomplete,
  Snackbar,
  alpha,
  styled,
  Card,
  Fab,
  Zoom,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  FormControlLabel,
  Checkbox,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Paper,
  List,
  ListItemButton,
  Avatar,
  InputAdornment,
  IconButton,
  Grid,
  Tooltip,
  Button,
} from '@mui/material';
import {
  AccessTime,
  CalendarToday,
  ArrowBackIos,
  Clear,
  Refresh,
  Edit,
  FilterList,
  CheckCircle,
  CompareArrows,
  AdminPanelSettings,
  VerifiedUser,
  Person,
  KeyboardArrowUp,
  EventNote,
  Add,
  Close,
  ExpandMore,
  ExpandLess,
  Notes as NotesIcon,
  EditCalendar as EditCalendarIcon,
  EventAvailable,
  History,
  Restore,
  InfoOutlined,
  Male as MaleIcon,
  Female as FemaleIcon,
  Undo,
} from '@mui/icons-material';
import { DeptBadge, EmpCatBadge } from '../LEAVE/EARNINGS/RecordsList';
import { useSystemSettings } from '../../hooks/useSystemSettings';
import usePageAccess from '../../hooks/usePageAccess';
import AccessDenied from '../AccessDenied';
import {
  AttendanceFilterHeader,
  AttendanceFilterSectionLabel,
  AttendanceFilterDateControls,
  AttendanceFilterSummaryBox,
  AttendanceFilterDateInput,
  AttendanceEmployeeSearchSection,
  filterPanelScrollSx,
  filterSidebarCardSx,
  attendanceMainPanelHeightSx,
  ATTENDANCE_COMPACT_PAGE_SX,
  MONTHS_SHORT,
  useAttendanceCompactPage,
} from './attendanceFilterLayout';
import AttendanceEmployeeSearchField from './AttendanceEmployeeSearchField';
import DateCell from './AttendanceDateTile';
import AttendanceLeaveFill, { FillLeaveButton, LeaveFillChip, leaveFillOf, parseLeaveFill } from './AttendanceLeaveFill';
import AttendanceScheduleOverride, { ScheduleOverrideButton, ScheduleOverrideChip } from './AttendanceScheduleOverride';
import LoadingOverlay from '../LoadingOverlay';
import {
  buildAuditPeriodLabel,
  logAttendanceModificationSave,
  logAttendanceModificationView,
} from '../../utils/moduleEmployeeSearchAudit';

// ─── Poppins font import ───────────────────────────────────────────────────
const poppinsImport = `@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800;900&display=swap');`;

// ─── Theme tokens ──────────────────────────────────────────────────────────
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  accentHover: 'rgba(109,35,35,0.055)',
  rowOdd: 'rgba(109,35,35,0.025)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  divider: 'rgba(0,0,0,0.08)',
  weekend: 'rgba(109,35,35,0.045)',
  noRecord: 'rgba(245,158,11,0.06)',
  noRecordBorder: 'rgba(245,158,11,0.25)',
  font: "'Poppins', sans-serif",
  autoFilled: 'rgba(109,35,35,0.07)',
  autoFilledBorder: 'rgba(109,35,35,0.35)',
  panelBg: '#f8f0f0',
  tile: '#f3e4e4',
  title: '#3d1414',
};

/** Grid templates — minmax(0,…) prevents column bleed/overlap.
 *  DATE (tile) | STATUS | TIME IN | BREAK IN | BREAK OUT | TIME OUT | FILL | REMARKS */
const RECORDS_ROW_GRID =
  '52px minmax(92px, 0.8fr) repeat(4, minmax(114px, 1fr)) minmax(132px, 0.95fr) minmax(130px, 1fr)';
const FULL_MONTH_ROW_GRID = `24px ${RECORDS_ROW_GRID}`;
const MOD_TABLE_MIN_WIDTH = 1040;

const rowHasOfficialSchedule = (record) =>
  !!(
    record?.officialTimeIN ||
    record?.officialTimeOUT ||
    record?.officialBreaktimeIN ||
    record?.officialBreaktimeOUT
  );

const canFullMonthAutoFill = (record, autoFilledRows) =>
  !!record?.date && !autoFilledRows.has(record.date) && !parseLeaveFill(record.leave_fill);

/** Shown in EDIT REMARKS after force-sync from Device module */
const DEVICE_RESTORE_REMARK_PREFIX = 'Returned data from the device';
const DEVICE_RESTORE_REMARK_LEGACY_PREFIX = 'Returned to default';
const DEVICE_RESTORE_REMARK =
  'Returned data from the device · Device data restored';

/** Shown in EDIT REMARKS after punch status update in Attendance State */
const STATE_CORRECTION_REMARK_PREFIX = 'Updated in Attendance State';

const isDeviceRestoreRemark = (text) => {
  const trimmed = String(text || '').trim();
  return trimmed.startsWith(DEVICE_RESTORE_REMARK_PREFIX)
    || trimmed.startsWith(DEVICE_RESTORE_REMARK_LEGACY_PREFIX);
};

const isStateCorrectedRemark = (text) =>
  String(text || '').trim().startsWith(STATE_CORRECTION_REMARK_PREFIX)
  || String(text || '').trim().startsWith('Corrected in Attendance State');

const parseStateCorrectedRemark = (text) => {
  const full = String(text || '').trim();
  const updatedMatch = full.match(/punch status updated:\s*(.+)$/i);
  if (updatedMatch) {
    return { summary: updatedMatch[1].trim(), full };
  }
  const legacyMatch = full.match(/(?:Updated|Corrected) in Attendance State\s*[·•]\s*(.+)$/i);
  if (legacyMatch) {
    return { summary: legacyMatch[1].trim(), full };
  }
  return { summary: 'Status updated', full };
};

/** Remark pills in the REMARKS column: tinted fill, no border. */
const REMARK_VARIANT_STYLES = {
  autofill: { color: T.accentMid, bg: alpha(T.accent, 0.08), ink: T.text },
  edit: { color: '#2e7d32', bg: alpha('#2e7d32', 0.13), ink: '#1b5e20' },
  state: { color: T.accentMid, bg: alpha(T.accent, 0.1), ink: T.text },
  restore: { color: '#1976d2', bg: 'rgba(33,150,243,0.1)', ink: '#0d47a1' },
};

/**
 * Click to expand/collapse remark detail inline.
 * `inline`: one-row pill with the full text; only when it overflows does it get a chevron,
 * and it then expands in place (wraps) instead of repeating the text in a second box.
 */
const CollapsibleRemarkDetail = ({ text, summary, variant = 'edit', inline = false }) => {
  const [open, setOpen] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const textRef = useRef(null);
  const full = String(text || '').trim();

  useEffect(() => {
    const el = textRef.current;
    if (!inline || !el || open) return undefined;
    const measure = () => setOverflowing(el.scrollWidth > el.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [inline, open, full]);

  if (!full) return null;

  const style = REMARK_VARIANT_STYLES[variant] || REMARK_VARIANT_STYLES.edit;
  const preview = inline ? full : summary || (full.length > 32 ? `${full.slice(0, 32)}…` : full);
  const clickable = !inline || overflowing || open;
  const expandedInPlace = inline && open;

  return (
    <Box sx={{ minWidth: 0, maxWidth: '100%' }}>
      <Tooltip title={open || (inline && !overflowing) ? '' : full} placement="top" enterDelay={400}>
        <Box
          onClick={clickable ? () => setOpen((p) => !p) : undefined}
          sx={{
            display: 'flex',
            alignItems: expandedInPlace ? 'flex-start' : 'center',
            gap: 0.5,
            pl: 1.25,
            pr: 0.6,
            py: expandedInPlace ? 0.6 : 0,
            minHeight: 26,
            height: expandedInPlace ? 'auto' : 26,
            borderRadius: expandedInPlace ? '10px' : '999px',
            bgcolor: style.bg,
            cursor: clickable ? 'pointer' : 'default',
            width: '100%',
            minWidth: 0,
            boxSizing: 'border-box',
            transition: 'background-color 0.15s',
            '&:hover': clickable ? { bgcolor: alpha(style.color, 0.16) } : {},
          }}
        >
          <Typography
            ref={textRef}
            sx={{
              fontSize: '0.64rem',
              fontWeight: 600,
              color: style.ink || T.text,
              fontFamily: T.font,
              lineHeight: expandedInPlace ? 1.5 : 1.2,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: expandedInPlace ? 'normal' : 'nowrap',
              wordBreak: expandedInPlace ? 'break-word' : 'normal',
              flex: 1,
              minWidth: 0,
            }}
          >
            {preview}
          </Typography>
          {clickable && (open
            ? <ExpandLess sx={{ fontSize: 15, color: style.color, flexShrink: 0 }} />
            : <ExpandMore sx={{ fontSize: 15, color: style.color, flexShrink: 0 }} />)}
        </Box>
      </Tooltip>
      <Collapse in={open && !inline} timeout="auto" unmountOnExit>
        <Box
          sx={{
            mt: 0.5,
            px: 1.25,
            py: 0.6,
            borderRadius: '10px',
            bgcolor: style.bg,
          }}
        >
          <Typography
            sx={{
              fontSize: '0.64rem',
              color: style.ink || T.text,
              fontFamily: T.font,
              lineHeight: 1.5,
              wordBreak: 'break-word',
            }}
          >
            {full}
          </Typography>
        </Box>
      </Collapse>
    </Box>
  );
};

/** Rounded status pill with a colour dot (STATUS column and toolbar counts). */
// eslint-disable-next-line no-unused-vars -- icon/border kept in the signature for existing callers
const RowStatusPill = ({ icon, label, color, bg, border }) => {
  const text = String(label).toLowerCase();
  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.6,
        pl: 0.9,
        pr: 1.1,
        py: 0.4,
        borderRadius: '999px',
        bgcolor: bg,
        width: 'fit-content',
        maxWidth: '100%',
      }}
    >
      <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />
      <Typography
        sx={{
          fontSize: '0.62rem',
          fontWeight: 700,
          color,
          fontFamily: T.font,
          lineHeight: 1.25,
        }}
      >
        {text.charAt(0).toUpperCase() + text.slice(1)}
      </Typography>
    </Box>
  );
};

/** All row status chips shown under EMP # / STATUS */
const RecordStatusChips = ({
  isAutoFilled = false,
  isManual = false,
  rowDirty = false,
  rowSavedMod = false,
  isStateCorrected = false,
  isRestoredToDefault = false,
  showModifiedFromRemarks = false,
  showAutofillFromDb = false,
  isOnLeave = false,
  compact = false,
}) => (
  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.35, ...(compact ? {} : { mt: 0.35 }) }}>
    {isOnLeave && (
      <RowStatusPill icon={EventAvailable} label="ON LEAVE" color="#2e7d32" bg="rgba(46,125,50,0.13)" />
    )}
    {isAutoFilled && (
      <RowStatusPill icon={EventAvailable} label="FILLED" color={T.accent} bg={alpha(T.accent, 0.1)} />
    )}
    {isManual && (
      <RowStatusPill icon={Edit} label="MANUAL ADD" color="#6a1b9a" bg={alpha('#7b1fa2', 0.12)} />
    )}
    {rowDirty && !isAutoFilled && (
      <RowStatusPill icon={Edit} label="UNSAVED" color="#e65100" bg={alpha('#e65100', 0.12)} />
    )}
    {isStateCorrected && (
      <RowStatusPill icon={AdminPanelSettings} label="UPDATED FROM STATE" color="#5f5f5f" bg="rgba(0,0,0,0.07)" />
    )}
    {isRestoredToDefault && (
      <RowStatusPill icon={Restore} label="RESTORED DEVICE DATA" color="#1976d2" bg="rgba(33,150,243,0.12)" />
    )}
    {rowSavedMod && !isAutoFilled && (
      <RowStatusPill icon={CheckCircle} label="MODIFIED" color="#2e7d32" bg={alpha('#2e7d32', 0.13)} />
    )}
    {showModifiedFromRemarks && (
      <RowStatusPill icon={CheckCircle} label="MODIFIED" color="#2e7d32" bg={alpha('#2e7d32', 0.13)} />
    )}
    {showAutofillFromDb && !isAutoFilled && (
      <RowStatusPill icon={EventAvailable} label="FILLED" color={T.accent} bg={alpha(T.accent, 0.1)} />
    )}
  </Box>
);
const shimmerKf = `
${poppinsImport}
* { font-family: 'Poppins', sans-serif !important; }
@keyframes shimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes blink {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.55; }
}
@keyframes autoFillPulse {
  0%   { box-shadow: 0 0 0 0 rgba(109,35,35,0.35); }
  70%  { box-shadow: 0 0 0 8px rgba(109,35,35,0); }
  100% { box-shadow: 0 0 0 0 rgba(109,35,35,0); }
}`;

const Bone = ({ w = '100%', h = 14, r = 6, sx = {} }) => (
  <Box
    sx={{
      width: w,
      height: h,
      borderRadius: r,
      background:
        'linear-gradient(90deg,rgba(109,35,35,0.07) 25%,rgba(109,35,35,0.14) 50%,rgba(109,35,35,0.07) 75%)',
      backgroundSize: '800px 100%',
      animation: 'shimmer 1.6s infinite linear',
      flexShrink: 0,
      ...sx,
    }}
  />
);

const AttendanceSearchWireframe = () => (
  <>
    <style>{shimmerKf}</style>
    <Box
      sx={{
        py: { xs: 1, md: 2 },
        mt: { xs: 0, md: -2 },
        mb: { xs: 1, md: 2 },
        width: '100vw',
        maxWidth: '100%',
        position: 'relative',
        left: '63%',
        transform: 'translateX(-61%)',
        px: { xs: 2, sm: 3, md: 6 },
      }}
    >
      <Box
        sx={{
          mb: 2,
          borderRadius: '12px',
          overflow: 'hidden',
          border: '0.5px solid rgba(0,0,0,0.09)',
          animation: 'blink 2s ease-in-out infinite',
        }}
      >
        <Box
          sx={{
            px: 4,
            py: 3,
            background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)',
            display: 'flex',
            alignItems: 'center',
            gap: 2.5,
          }}
        >
          <Box sx={{ width: 30, height: 30, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.12)' }} />
          <Box>
            <Bone w={280} h={18} sx={{ mb: 1 }} />
            <Bone w={380} h={11} />
          </Box>
        </Box>
      </Box>
      <Grid container spacing={2}>
        {[3, 9].map((lg, idx) => (
          <Grid item xs={12} lg={lg} key={idx}>
            <Box
              sx={{
                borderRadius: '12px',
                border: '0.5px solid rgba(0,0,0,0.09)',
                bgcolor: '#fff',
                overflow: 'hidden',
                animation: `blink 2s ease-in-out ${idx * 0.1}s infinite`,
                height: 'calc(100vh - 280px)',
              }}
            >
              <Box
                sx={{
                  px: 2.5, py: 1.25, bgcolor: T.accentFaint,
                  borderBottom: `1px solid ${T.divider}`,
                  display: 'flex', alignItems: 'center', gap: 1.25, minHeight: 42,
                }}
              >
                <Box sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.2)' }} />
                <Bone w={lg === 3 ? 140 : 220} h={12} />
              </Box>
              {lg === 3 ? (
                <Box sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
                  {[1, 2, 3].map((i) => (
                    <Box key={i}>
                      <Bone w={120} h={10} sx={{ mb: 1 }} />
                      <Box sx={{ height: 38, borderRadius: '8px', bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }} />
                    </Box>
                  ))}
                </Box>
              ) : (
                <Box sx={{ p: 0, display: 'flex', flexDirection: 'column', gap: 0 }}>
                  <Box sx={{ px: 2.5, py: 1.8, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint }}>
                    <Bone w={160} h={11} />
                  </Box>
                  <Box sx={{ px: 2.5, py: 1.25, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accent, display: 'grid', gridTemplateColumns: '1fr 0.8fr 0.6fr 1.2fr 1.2fr 1.2fr 1.2fr 1.1fr 1.1fr', gap: 1.5 }}>
                    {[100, 70, 55, 90, 90, 90, 90, 75, 75].map((w, i) => (
                      <Box key={i} sx={{ height: 9, width: w, borderRadius: 3, bgcolor: 'rgba(255,255,255,0.22)' }} />
                    ))}
                  </Box>
                  {[...Array(7)].map((_, i) => (
                    <Box key={i} sx={{ px: 2.5, py: 1.5, display: 'grid', gridTemplateColumns: '1fr 0.8fr 0.6fr 1.2fr 1.2fr 1.2fr 1.2fr 1.1fr 1.1fr', gap: 1.5, alignItems: 'center', borderBottom: '1px solid rgba(0,0,0,0.05)', bgcolor: i % 2 === 0 ? '#fff' : T.rowOdd }}>
                      <Bone w={90} h={12} />
                      <Bone w={70} h={12} />
                      <Bone w={55} h={12} />
                      {[0, 1, 2, 3].map((ci) => (
                        <Box key={ci} sx={{ height: 36, borderRadius: '6px', border: `1px solid ${T.accentBorder}`, bgcolor: T.accentFaint }} />
                      ))}
                      <Box sx={{ height: 22, borderRadius: '5px', bgcolor: T.accentFaint }} />
                      <Box sx={{ height: 22, borderRadius: '5px', bgcolor: 'rgba(46,125,50,0.06)' }} />
                    </Box>
                  ))}
                </Box>
              )}
            </Box>
          </Grid>
        ))}
      </Grid>
    </Box>
  </>
);

// ─── Styled primitives ─────────────────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: '0.5px solid rgba(0,0,0,0.09)',
  overflow: 'hidden',
  background: '#fff',
  fontFamily: "'Poppins', sans-serif",
});

/** Rounded-rectangle action button: firm border, small shadow, clear hover/press/disabled states. */
const AccentButton = styled(Button)({
  borderRadius: 10,
  minHeight: 34,
  paddingLeft: 14,
  paddingRight: 14,
  textTransform: 'none',
  fontWeight: 700,
  fontSize: '0.76rem',
  letterSpacing: '0.01em',
  fontFamily: "'Poppins', sans-serif",
  boxShadow: 'none',
  whiteSpace: 'nowrap',
  transition: 'background-color 0.15s, border-color 0.15s, box-shadow 0.15s, transform 0.1s',
  '&:active': { transform: 'translateY(1px)' },
});

/** Disabled look shared by every button here: flat gray, so it never reads as a faded live button. */
const btnDisabledSx = { bgcolor: '#f1f1f1', color: '#a6a6a6', borderColor: '#e0e0e0', boxShadow: 'none', opacity: 1 };

const accentOutlinedSx = {
  color: T.accent,
  bgcolor: '#fff',
  border: `1.5px solid ${alpha(T.accent, 0.55)}`,
  boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
  '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, borderWidth: '1.5px', boxShadow: `0 2px 6px ${alpha(T.accent, 0.16)}` },
  '&.Mui-disabled': { ...btnDisabledSx, borderWidth: '1.5px' },
};

const accentContainedSx = {
  bgcolor: T.accent,
  color: '#fff',
  border: `1.5px solid ${T.accent}`,
  boxShadow: `0 2px 6px ${alpha(T.accent, 0.32)}`,
  '&:hover': { bgcolor: T.accentDark, borderColor: T.accentDark, boxShadow: `0 3px 10px ${alpha(T.accent, 0.38)}` },
  '&.Mui-disabled': { ...btnDisabledSx, border: '1.5px solid #e0e0e0' },
};

/** Square burgundy icon button (Refresh), same fill as the contained buttons. */
const iconBtnSx = {
  width: 34,
  height: 34,
  borderRadius: '10px',
  ...accentContainedSx,
};

// ─── Modal shell (same vibe as the records panel: white header, pink body, white cards) ──
const modalPaperSx = {
  borderRadius: '16px',
  overflow: 'hidden',
  border: '1px solid rgba(0,0,0,0.08)',
  boxShadow: '0 24px 64px -16px rgba(40,10,10,0.32), 0 4px 12px rgba(0,0,0,0.06)',
  fontFamily: T.font,
};

/** White card inside the pink modal body. */
const modalCardSx = { bgcolor: '#fff', borderRadius: '12px', border: '1px solid rgba(0,0,0,0.07)' };

const ModalHeader = ({ icon: Icon, title, subtitle, onClose }) => (
  <DialogTitle sx={{ p: 0 }}>
    <Box sx={{ px: 3, py: 2, display: 'flex', alignItems: 'center', gap: 1.5, bgcolor: '#fff', borderBottom: `1px solid ${T.divider}` }}>
      <Box sx={{ width: 42, height: 42, borderRadius: '12px', bgcolor: T.tile, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <Icon sx={{ fontSize: 21, color: T.accent }} />
      </Box>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography sx={{ fontSize: '1.02rem', fontWeight: 800, color: T.title, lineHeight: 1.25, fontFamily: T.font }}>{title}</Typography>
        {subtitle && <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.accentMid, mt: 0.2, fontFamily: T.font }}>{subtitle}</Typography>}
      </Box>
      {onClose && (
        <IconButton onClick={onClose} aria-label="Close" sx={{ width: 34, height: 34, borderRadius: '10px', color: T.muted, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}>
          <Close sx={{ fontSize: 19 }} />
        </IconButton>
      )}
    </Box>
  </DialogTitle>
);

/** Label row above a modal textarea: icon + small caps label + required mark. */
const ModalFieldLabel = ({ icon: Icon, children, active }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
    <Icon sx={{ fontSize: 15, color: active ? T.accent : T.faint }} />
    <Typography sx={{ fontSize: '0.7rem', fontWeight: 800, letterSpacing: '0.06em', color: active ? T.accent : T.muted, fontFamily: T.font, transition: 'color 0.2s' }}>
      {children}
    </Typography>
  </Box>
);

const modalTextareaSx = {
  width: '100%', px: 1.5, py: 1.1, boxSizing: 'border-box', borderRadius: '10px',
  border: '1px solid rgba(0,0,0,0.13)', bgcolor: '#fff', color: T.text,
  fontSize: '0.82rem', fontFamily: T.font, lineHeight: 1.6, resize: 'vertical', outline: 'none',
  transition: 'border-color 0.15s, box-shadow 0.15s',
  '&:hover': { borderColor: T.accentMid },
  '&:focus': { borderColor: T.accent, boxShadow: `0 0 0 3px ${alpha(T.accent, 0.12)}` },
};

/** Applies the same look to the shared Back / Next nav buttons from the outside. */
const workflowNavSx = {
  '& .MuiButton-root': { borderRadius: '10px', minHeight: 34, px: 1.75, fontFamily: T.font, fontWeight: 700, fontSize: '0.76rem', textTransform: 'none' },
  '& .MuiButton-outlined': accentOutlinedSx,
  '& .MuiButton-contained': accentContainedSx,
};

/** Pill switch for Device Records / Full Month — the active option is solid maroon. */
const SegmentedTabs = ({ value, onChange, options }) => (
  <Box role="tablist" sx={{ display: 'inline-flex', p: 0.4, gap: 0.25, borderRadius: '999px', bgcolor: alpha(T.accent, 0.08), flexShrink: 0 }}>
    {options.map(({ value: v, label, count }) => {
      const active = v === value;
      return (
        <Box
          key={v}
          component="button"
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(v)}
          sx={{
            display: 'inline-flex', alignItems: 'center', gap: 0.75, height: 32, px: 1.75,
            border: 'none', borderRadius: '999px', cursor: 'pointer',
            fontFamily: T.font, fontSize: '0.76rem', fontWeight: 700, whiteSpace: 'nowrap',
            bgcolor: active ? T.accent : 'transparent', color: active ? '#fff' : T.accentMid,
            boxShadow: active ? `0 2px 6px ${alpha(T.accent, 0.3)}` : 'none',
            transition: 'background-color 0.18s, color 0.18s',
            '&:hover': { bgcolor: active ? T.accentDark : alpha(T.accent, 0.08) },
          }}
        >
          {label}
          {count != null && (
            <Box component="span" sx={{ px: 0.7, borderRadius: '10px', fontSize: '0.62rem', fontWeight: 800, lineHeight: 1.6, bgcolor: active ? 'rgba(255,255,255,0.22)' : alpha(T.accent, 0.1), color: active ? '#fff' : T.accent }}>
              {count}
            </Box>
          )}
        </Box>
      );
    })}
  </Box>
);

/** "?" icon whose tooltip holds the row-colour legend and the how-to. */
const LegendHelp = ({ items, help }) => (
  <Tooltip
    placement="bottom-end"
    title={(
      <Box sx={{ fontSize: '0.72rem', lineHeight: 1.6, p: 0.5 }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1, rowGap: 0.4, alignItems: 'center', mb: 1 }}>
          {items.map(({ color, label }) => (
            <React.Fragment key={label}>
              <Box sx={{ width: 4, height: 12, borderRadius: '2px', bgcolor: color }} />
              <span>{label}</span>
            </React.Fragment>
          ))}
        </Box>
        {help}
      </Box>
    )}
  >
    <IconButton size="small" aria-label="How to use this table" sx={{ color: T.title, bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, width: 32, height: 32, fontFamily: T.font, fontSize: '0.85rem', fontWeight: 800, '&:hover': { bgcolor: T.accentFaint } }}>
      ?
    </IconButton>
  </Tooltip>
);

/** Centered empty state (same look as AttendanceState). */
const EmptyState = ({ icon: Icon, title, subtitle, action }) => (
  <Box sx={{ py: 10, px: 2, textAlign: 'center', flexGrow: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
    <Box sx={{ width: 72, height: 72, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mb: 2 }}>
      <Icon sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
    </Box>
    <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.muted, mb: 0.5, fontFamily: T.font }}>{title}</Typography>
    <Typography sx={{ fontSize: '0.78rem', color: T.faint, fontFamily: T.font, maxWidth: 380 }}>{subtitle}</Typography>
    {action && <Box sx={{ mt: 2 }}>{action}</Box>}
  </Box>
);

/** Sticky column header: plain muted labels above the row cards. */
const TableHeaderRow = ({ grid, children }) => (
  <Box sx={{ display: 'grid', gridTemplateColumns: grid, px: HEADER_PX, pt: 0.75, pb: 1, bgcolor: T.panelBg, gap: 1.25, minWidth: MOD_TABLE_MIN_WIDTH, position: 'sticky', top: 0, zIndex: 2, alignItems: 'center', boxSizing: 'border-box' }}>
    {children}
  </Box>
);

const HeaderLabel = ({ children }) => (
  <Typography sx={{ color: T.muted, fontSize: '0.58rem', fontWeight: 700, letterSpacing: '0.08em', fontFamily: T.font, whiteSpace: 'nowrap' }}>{children}</Typography>
);

/** Footer card: row summary + unsaved state, Discard / Save. */
const SaveBar = ({ summary, unsaved, onDiscard, onSave, disabled }) => (
  <Box sx={{ mx: 2, mb: 1.5, mt: 1, px: 2, py: 1.1, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.5, flexShrink: 0, flexWrap: 'wrap' }}>
    <Typography sx={{ fontSize: '0.74rem', color: T.title, fontWeight: 800, fontFamily: T.font, fontVariantNumeric: 'tabular-nums' }}>
      {summary}
    </Typography>
    {unsaved > 0 ? (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, px: 1, py: 0.25, borderRadius: '6px', bgcolor: alpha('#e65100', 0.08), border: `1px solid ${alpha('#e65100', 0.25)}` }}>
        <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#e65100' }} />
        <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: '#b54708', fontFamily: T.font }}>
          {unsaved} unsaved {unsaved === 1 ? 'row' : 'rows'}
        </Typography>
      </Box>
    ) : (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <CheckCircle sx={{ fontSize: 13, color: '#2e7d32' }} />
        <Typography sx={{ fontSize: '0.7rem', color: T.muted, fontFamily: T.font }}>All changes saved</Typography>
      </Box>
    )}
    <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
      {unsaved > 0 && (
        <AccentButton variant="outlined" size="small" startIcon={<Undo sx={{ fontSize: '14px !important' }} />} onClick={onDiscard} disabled={disabled} sx={accentOutlinedSx}>
          Discard
        </AccentButton>
      )}
      <AccentButton variant="contained" size="small" onClick={onSave} disabled={disabled || unsaved === 0} sx={{ ...accentContainedSx, px: 2.25 }}>
        Save changes
      </AccentButton>
    </Box>
  </Box>
);

const ModernTextField = styled(TextField)(() => ({
  '& .MuiOutlinedInput-root': {
    borderRadius: 8,
    backgroundColor: '#fff',
    transition: 'border-color 0.18s',
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent },
  },
  '& label.Mui-focused': { color: T.accent },
  '& .MuiInputLabel-root': { fontWeight: 500 },
}));

const scrollbarSx = {
  '&::-webkit-scrollbar': { width: 8, height: 8 },
  '&::-webkit-scrollbar-thumb': { bgcolor: alpha(T.accent, 0.35), borderRadius: 4 },
  '&::-webkit-scrollbar-track': { bgcolor: alpha(T.accent, 0.06) },
  scrollbarWidth: 'thin',
  scrollbarColor: `${alpha(T.accent, 0.35)} ${alpha(T.accent, 0.06)}`,
};

const PanelHeader = ({ icon: Icon, title, right }) => (
  <Box sx={{ px: 2.5, py: 1.25, borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.25, bgcolor: T.accentFaint, minHeight: 42, flexShrink: 0 }}>
    <Icon sx={{ fontSize: 14, color: T.accent }} />
    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.accent, fontFamily: T.font }}>{title}</Typography>
    {right && (<><Box sx={{ flex: 1 }} />{right}</>)}
  </Box>
);

const FormSectionLabel = ({ icon: Icon, children }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1.25 }}>
    <Icon sx={{ fontSize: 12, color: alpha(T.accent, 0.45) }} />
    <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase', color: alpha(T.accent, 0.45), fontFamily: T.font }}>
      {children}
    </Typography>
  </Box>
);


// ─── Auto-colon Time Input (display HH:MM; store HH:MM:00 for API) ─────────
const digitsOnly = (str) => (str || '').replace(/\D/g, '');
const formatTimeDigits = (digits) => {
  const d = digits.slice(0, 4);
  if (d.length <= 2) return d;
  return `${d.slice(0, 2)}:${d.slice(2)}`;
};
/** Strip seconds from displayed time labels (e.g. "06:04:00 AM" → "06:04 AM"). */
const displayTimeNoSeconds = (val) => {
  if (!val || String(val).trim() === '') return val || '';
  return String(val).replace(/(\d{1,2}:\d{2}):\d{2}/, '$1');
};
const parseStoredTime = (val, defaultAmPm = 'AM') => {
  if (!val || String(val).trim() === '') return { digits: '', ampm: defaultAmPm };
  const str = String(val).trim().toUpperCase();
  let ampm = defaultAmPm;
  let timePart = str;
  if (str.endsWith(' PM')) { ampm = 'PM'; timePart = str.slice(0, -3).trim(); }
  else if (str.endsWith(' AM')) { ampm = 'AM'; timePart = str.slice(0, -3).trim(); }
  else if (str.endsWith('PM')) { ampm = 'PM'; timePart = str.slice(0, -2).trim(); }
  else if (str.endsWith('AM')) { ampm = 'AM'; timePart = str.slice(0, -2).trim(); }
  else { const hm = str.match(/^(\d{1,2}):/); if (hm) ampm = parseInt(hm[1], 10) >= 12 ? 'PM' : 'AM'; }
  // Keep HHMM only — ignore seconds from stored HH:MM:SS values
  return { digits: digitsOnly(timePart).slice(0, 4), ampm };
};
const buildStoredTime = (digits, ampm) => {
  if (!digits) return '';
  const formatted = formatTimeDigits(digits);
  // Persist with :00 when HH:MM is complete so backend stays HH:MM:SS
  const withSeconds = digits.length >= 4 ? `${formatted}:00` : formatted;
  return `${withSeconds} ${ampm}`;
};

/** Empty-field AM/PM defaults — TIME IN stays AM; break + time out default to PM. */
const DEFAULT_AMPM_BY_FIELD = {
  timeIN: 'AM',
  breaktimeIN: 'PM',
  breaktimeOUT: 'PM',
  timeOUT: 'PM',
};

const TimeInput = ({ value, onChange, unsaved, savedMod, isNewRow, autoFilled, defaultAmPm = 'AM' }) => {
  const { digits: initDigits, ampm: initAmPm } = parseStoredTime(value, defaultAmPm);
  const [localDigits, setLocalDigits] = useState(initDigits);
  const [ampm, setAmPm] = useState(initAmPm);
  useEffect(() => {
    const { digits, ampm: ap } = parseStoredTime(value, defaultAmPm);
    setLocalDigits(digits);
    setAmPm(ap);
  }, [value, defaultAmPm]);

  const borderColor = unsaved ? '#e65100' : savedMod ? alpha('#2e7d32', 0.55) : autoFilled ? T.accent : isNewRow ? 'rgba(245,158,11,0.45)' : 'rgba(0,0,0,0.13)';
  const bgColor = unsaved ? 'rgba(230,81,0,0.04)' : '#fff';

  const handleKeyDown = (e) => {
    if (e.key === 'Backspace') { e.preventDefault(); const nd = localDigits.slice(0, -1); setLocalDigits(nd); onChange({ target: { value: buildStoredTime(nd, ampm) } }); return; }
    if (e.key === 'Delete') { e.preventDefault(); setLocalDigits(''); onChange({ target: { value: '' } }); return; }
    if (/^\d$/.test(e.key)) { e.preventDefault(); if (localDigits.length >= 4) return; const nd = localDigits + e.key; setLocalDigits(nd); onChange({ target: { value: buildStoredTime(nd, ampm) } }); }
  };
  const toggleAmPm = () => { const n = ampm === 'AM' ? 'PM' : 'AM'; setAmPm(n); onChange({ target: { value: buildStoredTime(localDigits, n) } }); };
  const clearTime = () => {
    if (!localDigits) return;
    setLocalDigits('');
    setAmPm(defaultAmPm);
    onChange({ target: { value: '' } });
  };

  // One rounded control: [ 08:00 | AM | × ]. State shows in the border colour.
  const isAm = ampm === 'AM';
  const empty = !localDigits;
  return (
    <Box
      sx={{
        display: 'flex', alignItems: 'center', width: TIME_INPUT_CLUSTER_PX, height: 32, boxSizing: 'border-box',
        borderRadius: '8px', border: `1.5px solid ${empty && !unsaved ? 'rgba(0,0,0,0.13)' : borderColor}`,
        bgcolor: bgColor, overflow: 'hidden', transition: 'border-color 0.15s, box-shadow 0.15s',
        '&:hover': { borderColor: unsaved ? '#e65100' : T.accentMid },
        '&:focus-within': { borderColor: T.accent, boxShadow: `0 0 0 3px ${alpha(T.accent, 0.12)}`, bgcolor: '#fff' },
      }}
    >
      <input
        type="text" value={formatTimeDigits(localDigits)} onKeyDown={handleKeyDown} onChange={() => {}} placeholder="--:--"
        style={{ width: 54, minWidth: 0, height: '100%', padding: '0 0 0 9px', border: 'none', outline: 'none', background: 'transparent', fontSize: '0.8rem', fontFamily: T.font, fontWeight: 600, color: T.text, fontVariantNumeric: 'tabular-nums', caretColor: T.accent, boxSizing: 'border-box' }}
      />
      <Box
        component="button" type="button" onClick={toggleAmPm} title={`Switch to ${isAm ? 'PM' : 'AM'}`}
        sx={{
          height: 22, px: 0.5, mr: 0.25, border: 'none', borderRadius: '5px', cursor: 'pointer', flexShrink: 0,
          fontSize: '0.56rem', fontWeight: 700, fontFamily: T.font, lineHeight: 1, letterSpacing: '0.04em',
          bgcolor: 'transparent', color: empty ? T.faint : T.muted,
          '&:hover': { bgcolor: T.accentFaint, color: T.accent },
        }}
      >
        {ampm}
      </Box>
      <Box
        component="button" type="button" onClick={clearTime} disabled={empty} title="Clear time" aria-label="Clear time"
        sx={{
          width: 22, height: '100%', p: 0, border: 'none', bgcolor: 'transparent', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: empty ? 'default' : 'pointer', color: empty ? 'transparent' : T.faint,
          '&:hover': { color: empty ? 'transparent' : '#b71c1c' },
        }}
      >
        <Close sx={{ fontSize: 13 }} />
      </Box>
    </Box>
  );
};
const MemoTimeInput = memo(TimeInput);

// ─── Helper: check if a record has incomplete time fields ──────────────────
const isIncompleteRecord = (record) => {
  const fields = ['timeIN', 'breaktimeIN', 'breaktimeOUT', 'timeOUT'];
  const filled = fields.filter((f) => record[f] && String(record[f]).trim() !== '');
  if (filled.length === 0) return false;
  return filled.length < 4;
};

// ─── Fill Break helpers — used by the new "Fill Break" row action ─────────
const BREAK_IN_DEFAULT = '12:00:00 PM';
const BREAK_OUT_DEFAULT = '01:00:00 PM';
const isNoBreakValue = (v) => !v || String(v).trim() === '';

// TimeInput cluster = HH:MM (62) + AM/PM (30) + clear (22)
const TIME_INPUT_CLUSTER_PX = 62 + 30 + 22;
// Row grid uses gap={1.25} → 10px with default MUI spacing
const ROW_GRID_GAP_PX = 10;
/**
 * Width from start of BRK IN column through BRK OUT's X button:
 * half of the 2-col span + half gap + one time-input cluster.
 */
const FILL_BREAK_WIDTH = `calc(50% + ${ROW_GRID_GAP_PX / 2}px + ${TIME_INPUT_CLUSTER_PX}px)`;

/** Solid maroon row action (Fill Schd.). */
const FillSchedButton = ({ onClick }) => (
  <Tooltip title="Fill all four times from the official schedule (replaces what is there)" placement="top">
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        width: '100%', height: 32, boxSizing: 'border-box', px: 1.25,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        borderRadius: '8px', border: 'none', bgcolor: T.accent, color: '#fff', cursor: 'pointer',
        fontFamily: T.font, fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap',
        boxShadow: `0 1px 4px ${alpha(T.accent, 0.3)}`,
        transition: 'background-color 0.15s',
        '&:hover': { bgcolor: T.accentDark },
      }}
    >
      Fill Schd.
    </Box>
  </Tooltip>
);

/** Spans BREAK IN + BREAK OUT when both break fields are empty */
const FillBreakBtn = ({ onClick }) => (
  <Tooltip title="Fill Break In (12:00 PM) and Break Out (1:00 PM)" placement="top">
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        width: '100%', height: 32, boxSizing: 'border-box', px: 1,
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5,
        borderRadius: '8px', border: `1px dashed ${alpha(T.accent, 0.3)}`,
        bgcolor: alpha(T.accent, 0.05), color: T.accent, cursor: 'pointer',
        fontFamily: T.font, fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap',
        transition: 'background-color 0.15s, border-color 0.15s',
        '&:hover': { bgcolor: alpha(T.accent, 0.1), borderColor: T.accent },
      }}
    >
      <Add sx={{ fontSize: 14 }} />
      Add 12–1 PM break
    </Box>
  </Tooltip>
);

// ─── OrigValueRow — for auto-fill, always show what was there before ───────
const OrigValueRow = ({ origVal, color }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4, mt: 0.2 }}>
    <History sx={{ fontSize: 9, color: color || T.accentMid, flexShrink: 0 }} />
    <Typography sx={{ fontSize: '0.6rem', color: color || T.accentMid, fontFamily: 'monospace', fontStyle: 'italic', whiteSpace: 'nowrap' }}>
      orig: {displayTimeNoSeconds(origVal) || '—'}
    </Typography>
  </Box>
);

// ─── FILL cell — leave chip, or Fill Schd. / Fill Leave buttons ───────────
const FillActionsCell = ({
  showFillButton,
  onAutoFill,
  leaveFill = null,
  showFillLeave = false,
  onFillLeave,
  onViewLeaveFill,
  record = null,
  showScheduleOverride = false,
  onScheduleOverride,
}) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0, maxWidth: '100%' }}>
    {leaveFill && <LeaveFillChip fill={leaveFill} onClick={onViewLeaveFill} />}
    {showFillButton && !leaveFill && <FillSchedButton onClick={onAutoFill} />}
    {showFillLeave && !leaveFill && <FillLeaveButton onClick={onFillLeave} />}
    {!leaveFill && record?.officialTimeOverride && <ScheduleOverrideChip record={record} onClick={onScheduleOverride} />}
    {!leaveFill && !record?.officialTimeOverride && showScheduleOverride && <ScheduleOverrideButton onClick={onScheduleOverride} />}
  </Box>
);

/** Modification remark pill; system notes (state / device restore) get their own summary. */
const EditRemark = ({ savedRemarks, wasModified }) => {
  const text = String(savedRemarks || '').trim();
  if (!text) return null;
  if (isStateCorrectedRemark(text)) {
    const { summary, full } = parseStateCorrectedRemark(text);
    return <CollapsibleRemarkDetail variant="state" summary={summary} text={full} />;
  }
  if (isDeviceRestoreRemark(text)) {
    return <CollapsibleRemarkDetail variant="restore" summary="Returned data from the device" text={text} />;
  }
  if (!wasModified) return null;
  return <CollapsibleRemarkDetail variant="edit" text={text} />;
};

// ─── REMARKS cell — leave void, auto-fill and edit remarks in one column ──
const RemarksCell = ({
  isAutoFilled,
  pendingAutofillRemarks,
  savedAutofillRemarks,
  leaveFill = null,
  leaveVoidReason = null,
  savedRemarks,
  wasModified,
}) => (
  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0, maxWidth: '100%', overflow: 'hidden' }}>
    {!leaveFill && leaveVoidReason && (
      <CollapsibleRemarkDetail variant="state" inline text={`Leave fill voided · ${leaveVoidReason}`} />
    )}
    {isAutoFilled && pendingAutofillRemarks && (
      <CollapsibleRemarkDetail variant="autofill" text={pendingAutofillRemarks} />
    )}
    {!isAutoFilled && savedAutofillRemarks && (
      <CollapsibleRemarkDetail variant="autofill" text={savedAutofillRemarks} />
    )}
    <EditRemark savedRemarks={savedRemarks} wasModified={wasModified} />
  </Box>
);

/** A click on one of the row's controls (Fill Schd., Fill Leave, Add break, leave chip, a time box) — not the bulk-select checkbox. */
const isRowActionTarget = (el) => !!el?.closest?.('button, [role="button"], input:not([type="checkbox"])');

/** Row card shell — white rounded card; maroon outline + pink fill on hover, after a row action is clicked, or while the row has unsaved edits. */
const rowCardSx = ({ editing, isNew = false }) => {
  const active = { borderColor: T.accent, bgcolor: '#fdf6f6', boxShadow: `0 0 0 0.5px ${T.accent}, 0 3px 12px ${alpha(T.accent, 0.1)}` };
  return {
    mx: 2,
    mb: 1,
    boxSizing: 'border-box',
    borderRadius: '12px',
    border: `1px solid ${isNew ? alpha('#f59e0b', 0.3) : 'rgba(0,0,0,0.07)'}`,
    bgcolor: isNew ? '#fffcf5' : '#fff',
    boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
    transition: 'box-shadow 0.15s, border-color 0.15s, background-color 0.15s',
    '&:hover': active,
    ...(editing ? active : {}),
    minWidth: MOD_TABLE_MIN_WIDTH - 32,
  };
};

/** Inner grid of a row card; the header uses the same side padding (+ card margin and border) so columns line up. */
const ROW_CARD_PX = 2;
const HEADER_PX = '33px';

// ─── RecordsRow ────────────────────────────────────────────────────────────
const RecordsRow = memo(function RecordsRow({
  record,
  savedRecord,
  baselineRecord,
  index,
  everModifiedFields,
  onFieldChange,
  autoFilledRows,
  onAutoFill,
  onFillBreak,
  onFillLeave,
  onViewLeaveFill,
  onScheduleOverride,
  active = false,
  onActivate,
}) {
  const rowKey = `${record.personID}-${record.date}`;
  const leaveFill = leaveFillOf(record);
  const isAutoFilled = autoFilledRows.has(rowKey);
  const autoFillMeta = autoFilledRows.get(rowKey);

  const rowDirty = isDirty(record, savedRecord);
  const rowEverModified = EDITABLE_FIELDS.some((f) =>
    everModifiedFields.has(`${record.personID}-${record.date}-${f}`)
  );
  const rowSavedMod = !rowDirty && rowEverModified;
  const isManual = record.manualEntry === 1;
  const hasOfficialTimes = record.officialTimeIN || record.officialTimeOUT || record.officialBreaktimeIN || record.officialBreaktimeOUT;

  const savedRemarks = record.remarks || '';
  const savedAutofillRemarks = record.autofill_remarks || '';
  const pendingAutofillRemarks = autoFillMeta?.remarks || '';
  const isRestoredToDefault = isDeviceRestoreRemark(savedRemarks);
  const isStateCorrected = isStateCorrectedRemark(savedRemarks);

  // Fill Break — only offer it when the row isn't auto-filled and both break
  // fields are currently empty (nothing to overwrite/lose).
  const breakBothEmpty = isNoBreakValue(record.breaktimeIN) && isNoBreakValue(record.breaktimeOUT);
  const showFillBreak = !isAutoFilled && breakBothEmpty;

  return (
    <Box sx={rowCardSx({ editing: rowDirty || active })} onClickCapture={(e) => { if (isRowActionTarget(e.target)) onActivate?.(rowKey); }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: RECORDS_ROW_GRID, px: ROW_CARD_PX, py: 1, gap: 1.25, alignItems: 'center' }}>
        {/* Date */}
        <DateCell date={record.date} day={record.Day} weekend={isWeekend(record.Day)} />
        {/* Status (the employee is shown in the left panel, so not repeated per row) */}
        <Box sx={{ minWidth: 0 }}>
          {!isAutoFilled && !isManual && !rowDirty && !rowSavedMod && !record.remarks && !record.autofill_remarks && !leaveFill && (
            <RowStatusPill icon={AccessTime} label="DEVICE" color={T.muted} bg="rgba(0,0,0,0.06)" />
          )}
          <RecordStatusChips
            compact
            isAutoFilled={isAutoFilled}
            isManual={isManual}
            rowDirty={rowDirty}
            rowSavedMod={rowSavedMod && !isRestoredToDefault && !isStateCorrected}
            isStateCorrected={isStateCorrected}
            isRestoredToDefault={isRestoredToDefault}
            showModifiedFromRemarks={
              !rowDirty && !isAutoFilled && !rowSavedMod && !!record.remarks
              && !isRestoredToDefault && !isStateCorrected
            }
            showAutofillFromDb={!rowDirty && !isAutoFilled && !!record.autofill_remarks}
            isOnLeave={!!leaveFill}
          />
        </Box>

        {/* Time fields */}
        {EDITABLE_FIELDS.map((field) => {
          const unsaved = savedRecord && (record[field] || '') !== (savedRecord[field] || '');
          const savedMod = !unsaved && everModifiedFields.has(`${record.personID}-${record.date}-${field}`);
          const baselineVal = baselineRecord?.[field] || '';
          const currentVal = record[field] || '';
          const origVal = autoFillMeta?.originalValues?.[field];
          // FIX 3: suppress "was:" when row is auto-filled — "orig:" already covers it
          const showWas = !isAutoFilled && baselineVal && baselineVal !== currentVal;
          const isBreakField = field === 'breaktimeIN' || field === 'breaktimeOUT';
          // When both breaks are empty, cover BRK IN + BRK OUT up to the clear (X) edge
          if (showFillBreak && isBreakField) {
            if (field === 'breaktimeIN') return null;
            return (
              <Box
                key="fill-break"
                sx={{
                  // Records grid: date | status | timeIN | brkIN | brkOUT | timeOUT | …
                  gridColumn: '4 / 6',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  minWidth: 0,
                }}
              >
                <Box sx={{ width: FILL_BREAK_WIDTH, maxWidth: '100%' }}>
                  <FillBreakBtn onClick={() => onFillBreak(index)} />
                </Box>
              </Box>
            );
          }
          return (
            <Box key={field}>
              <MemoTimeInput
                value={currentVal}
                onChange={(e) => onFieldChange(index, field, e.target.value)}
                unsaved={unsaved}
                savedMod={savedMod}
                autoFilled={isAutoFilled && rowDirty}
                defaultAmPm={DEFAULT_AMPM_BY_FIELD[field] || 'AM'}
              />
              {showWas && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4, mt: 0.3 }}>
                  <History sx={{ fontSize: 9, color: unsaved ? '#e65100' : T.faint, flexShrink: 0 }} />
                  <Typography sx={{
                    fontSize: '0.6rem',
                    fontFamily: 'monospace',
                    fontStyle: 'italic',
                    whiteSpace: 'nowrap',
                    color: unsaved ? '#e65100' : T.faint,
                    fontWeight: unsaved ? 700 : 400,
                  }}>
                    {`was: ${displayTimeNoSeconds(baselineVal)}`}
                  </Typography>
                </Box>
              )}
              {isAutoFilled && origVal !== undefined && origVal !== currentVal && (
                <OrigValueRow origVal={origVal} color={T.accentMid} />
              )}
            </Box>
          );
        })}

        {/* FILL */}
        <FillActionsCell
          showFillButton={!!hasOfficialTimes && !isAutoFilled}
          onAutoFill={() => onAutoFill(index)}
          leaveFill={leaveFill}
          showFillLeave={!!hasOfficialTimes && !rowDirty}
          onFillLeave={(anchorEl) => onFillLeave(index, anchorEl)}
          onViewLeaveFill={() => onViewLeaveFill(index)}
          record={record}
          showScheduleOverride={!!hasOfficialTimes}
          onScheduleOverride={() => onScheduleOverride(record)}
        />

        {/* REMARKS */}
        <RemarksCell
          isAutoFilled={isAutoFilled}
          pendingAutofillRemarks={pendingAutofillRemarks}
          savedAutofillRemarks={savedAutofillRemarks}
          leaveFill={leaveFill}
          leaveVoidReason={record.leave_fill_void_reason}
          savedRemarks={savedRemarks}
          wasModified={(rowEverModified || rowDirty || !!savedRemarks) && !isStateCorrected}
        />
      </Box>
    </Box>
  );
});

// ─── FullMonthRow ──────────────────────────────────────────────────────────
const FullMonthRow = memo(function FullMonthRow({
  record,
  savedRow,
  baselineRow,
  index,
  fullEverModified,
  onFieldChange,
  autoFilledRows,
  onAutoFill,
  onFillBreak,
  selected = false,
  onToggleSelect,
  canSelectForFill = false,
  onFillLeave,
  onViewLeaveFill,
  onScheduleOverride,
  active = false,
  onActivate,
}) {
  const rowKey = record.date;
  const leaveFill = leaveFillOf(record);
  const isAutoFilled = autoFilledRows.has(rowKey);
  const autoFillMeta = autoFilledRows.get(rowKey);

  const weekend = isWeekend(record.Day);
  const rowDirty = !record.isNew && isDirty(record, savedRow);
  const rowEverModified = !record.isNew && EDITABLE_FIELDS.some((f) =>
    fullEverModified.has(`${record.date}-${f}`)
  );
  const rowSavedMod = !record.isNew && !rowDirty && rowEverModified;
  const hasTyped = record.isNew && hasAnyTime(record);

  const hasOfficialTimes = rowHasOfficialSchedule(record);
  const showAutoFill = hasOfficialTimes && !isAutoFilled;

  const savedRemarks = record.remarks || '';
  const savedAutofillRemarks = record.autofill_remarks || '';
  const pendingAutofillRemarks = autoFillMeta?.remarks || '';
  const isRestoredToDefault = isDeviceRestoreRemark(savedRemarks);
  const isStateCorrected = isStateCorrectedRemark(savedRemarks);

  // Fill Break — only offer it when the row isn't auto-filled and both break
  // fields are currently empty (nothing to overwrite/lose).
  const breakBothEmpty = isNoBreakValue(record.breaktimeIN) && isNoBreakValue(record.breaktimeOUT);
  const showFillBreak = !isAutoFilled && breakBothEmpty;

  return (
    <Box sx={rowCardSx({ editing: rowDirty || hasTyped || active, isNew: record.isNew })} onClickCapture={(e) => { if (isRowActionTarget(e.target)) onActivate?.(rowKey); }}>
      <Box sx={{ display: 'grid', gridTemplateColumns: FULL_MONTH_ROW_GRID, px: ROW_CARD_PX, py: 1, gap: 1.25, alignItems: 'center' }}>
        {/* Select */}
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Tooltip
            title={
              canSelectForFill
                ? 'Select for bulk auto-fill'
                : leaveFill ? 'Filled as leave' : 'Already auto-filled'
            }
            placement="top"
          >
            <span>
              <Checkbox
                size="small"
                checked={selected}
                disabled={!canSelectForFill}
                onChange={() => onToggleSelect?.(record.date)}
                sx={{
                  p: 0,
                  color: T.accentBorder,
                  '&.Mui-checked': { color: T.accent },
                  '&.Mui-disabled': { opacity: 0.35 },
                }}
              />
            </span>
          </Tooltip>
        </Box>
        {/* Date */}
        <DateCell date={record.date} day={record.Day} weekend={weekend} />
        {/* Status */}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.35, alignItems: 'center' }}>
          {record.isNew ? (
            <RowStatusPill icon={InfoOutlined} label="NO REC" color="#92400e" bg={alpha('#f59e0b', 0.16)} />
          ) : (
            <RowStatusPill icon={CheckCircle} label="HAS REC" color="#1b5e20" bg={alpha('#2e7d32', 0.12)} />
          )}
          <RecordStatusChips
            compact
            isAutoFilled={isAutoFilled}
            rowDirty={rowDirty}
            rowSavedMod={rowSavedMod && !isRestoredToDefault && !isStateCorrected}
            isStateCorrected={isStateCorrected}
            isRestoredToDefault={isRestoredToDefault}
            showModifiedFromRemarks={
              !record.isNew && !rowDirty && !isAutoFilled && !rowSavedMod && !!record.remarks
              && !isRestoredToDefault && !isStateCorrected
            }
            showAutofillFromDb={!record.isNew && !rowDirty && !isAutoFilled && !!record.autofill_remarks}
            isOnLeave={!!leaveFill}
          />
        </Box>

        {/* Time fields */}
        {EDITABLE_FIELDS.map((field) => {
          const unsaved = !record.isNew && savedRow && (record[field] || '') !== (savedRow[field] || '');
          const savedMod = !record.isNew && !unsaved && fullEverModified.has(`${record.date}-${field}`);
          const baselineVal = baselineRow?.[field] || '';
          const currentVal = record[field] || '';
          const origVal = autoFillMeta?.originalValues?.[field];
          // FIX 3: suppress "was:" when row is auto-filled — "orig:" already covers it
          const showWas = !record.isNew && !isAutoFilled && baselineVal && baselineVal !== currentVal;
          const isBreakField = field === 'breaktimeIN' || field === 'breaktimeOUT';
          // When both breaks are empty, cover BRK IN + BRK OUT up to the clear (X) edge
          if (showFillBreak && isBreakField) {
            if (field === 'breaktimeIN') return null;
            return (
              <Box
                key="fill-break"
                sx={{
                  // Full-month grid: select | date | status | timeIN | brkIN | brkOUT | timeOUT | …
                  gridColumn: '5 / 7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  minWidth: 0,
                }}
              >
                <Box sx={{ width: FILL_BREAK_WIDTH, maxWidth: '100%' }}>
                  <FillBreakBtn onClick={() => onFillBreak(index)} />
                </Box>
              </Box>
            );
          }
          return (
            <Box key={field}>
              <MemoTimeInput
                value={currentVal}
                onChange={(e) => onFieldChange(index, field, e.target.value)}
                unsaved={unsaved}
                savedMod={savedMod}
                isNewRow={record.isNew}
                autoFilled={isAutoFilled && rowDirty}
                defaultAmPm={DEFAULT_AMPM_BY_FIELD[field] || 'AM'}
              />
              {showWas && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4, mt: 0.3 }}>
                  <History sx={{ fontSize: 9, color: unsaved ? '#e65100' : T.faint, flexShrink: 0 }} />
                  <Typography sx={{
                    fontSize: '0.6rem',
                    fontFamily: 'monospace',
                    fontStyle: 'italic',
                    whiteSpace: 'nowrap',
                    color: unsaved ? '#e65100' : T.faint,
                    fontWeight: unsaved ? 700 : 400,
                  }}>
                    {`was: ${displayTimeNoSeconds(baselineVal)}`}
                  </Typography>
                </Box>
              )}
              {isAutoFilled && origVal !== undefined && origVal !== currentVal && (
                <OrigValueRow origVal={origVal} color={T.accentMid} />
              )}
            </Box>
          );
        })}

        {/* FILL */}
        <FillActionsCell
          showFillButton={!!showAutoFill}
          onAutoFill={() => onAutoFill(index)}
          leaveFill={leaveFill}
          showFillLeave={hasOfficialTimes && !rowDirty && !hasTyped}
          onFillLeave={(anchorEl) => onFillLeave(index, anchorEl)}
          onViewLeaveFill={() => onViewLeaveFill(index)}
          record={record}
          showScheduleOverride={!!hasOfficialTimes}
          onScheduleOverride={() => onScheduleOverride(record)}
        />

        {/* REMARKS */}
        <RemarksCell
          isAutoFilled={isAutoFilled}
          pendingAutofillRemarks={pendingAutofillRemarks}
          savedAutofillRemarks={savedAutofillRemarks}
          leaveFill={leaveFill}
          leaveVoidReason={record.leave_fill_void_reason}
          savedRemarks={savedRemarks}
          wasModified={(rowEverModified || rowDirty || (record.isNew && hasAnyTime(record)) || !!savedRemarks) && !isStateCorrected}
        />
      </Box>
    </Box>
  );
});

// ─── Helpers ───────────────────────────────────────────────────────────────
const deepClone = (arr) => arr.map((r) => ({ ...r }));
const EDITABLE_FIELDS = ['timeIN', 'breaktimeIN', 'breaktimeOUT', 'timeOUT'];
const FIELD_LABELS = { timeIN: 'Time IN', breaktimeIN: 'Breaktime IN', breaktimeOUT: 'Breaktime OUT', timeOUT: 'Time OUT' };
const getChanges = (current, saved) => {
  if (!saved) return [];
  return EDITABLE_FIELDS.filter((f) => (current[f] || '') !== (saved[f] || '')).map((f) => ({ field: f, label: FIELD_LABELS[f], before: saved[f] || '—', after: current[f] || '—' }));
};
const isDirty = (current, saved) => { if (!saved) return false; return EDITABLE_FIELDS.some((f) => (current[f] || '') !== (saved[f] || '')); };
const buildModificationChangeSummary = (entries) =>
  (entries || [])
    .filter((e) => e.changes?.length)
    .map((e) => {
      const detail = e.changes
        .map((c) => `${c.label} ${c.before} → ${c.after}`)
        .join(', ');
      return `${e.date}: ${detail}`;
    })
    .join(' · ');
const isWeekend = (dayName) => dayName === 'Saturday' || dayName === 'Sunday';
/** '2026-07-01' → 'Jul 1, 2026' */
const fmtRangeDate = (ymd) => {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd || '';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
const hasAnyTime = (record) => EDITABLE_FIELDS.some((f) => record[f] && String(record[f]).trim() !== '');
const getEmployeeIdentifier = (emp) => {
  if (!emp || typeof emp !== 'object') return '';
  const raw = emp.personID ?? emp.PersonID ?? emp.employeeNum ?? emp.employeeNumber ?? emp.agencyEmployeeNum ?? '';
  return String(raw).trim();
};

const toProfileEmployee = (emp) => {
  if (!emp) return null;
  const num = getEmployeeIdentifier(emp);
  return { ...emp, employeeNumber: num };
};

const buildDisplayName = (e) => {
  const last = (e?.lastName || '').trim();
  const first = (e?.firstName || '').trim();
  const mid = (e?.middleName || '').trim();
  if (!last && !first) {
    const raw = String(e?.name || e?.fullName || '').trim();
    if (!raw) {
      const num = getEmployeeIdentifier(e);
      return num ? `#${num}` : '';
    }
    if (raw.includes(',')) return raw;
    return raw;
  }
  return last
    ? `${last.toUpperCase()}, ${[first, mid].filter(Boolean).join(' ')}`
    : [first, mid].filter(Boolean).join(' ');
};

const getEmployeeInitials = (e) => {
  const last = e?.lastName?.[0];
  const first = e?.firstName?.[0];
  if (last || first) {
    return `${last || ''}${first || ''}`.toUpperCase() || '?';
  }
  const nm = String(e?.name || e?.fullName || '').trim();
  if (!nm) return '?';
  const parts = nm.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return nm[0]?.toUpperCase() || '?';
};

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
  avatarSize = 30,
}) => {
  if (!employee) return null;
  const num = getEmployeeIdentifier(employee);
  const initials = getEmployeeInitials(employee);
  const name = buildDisplayName(employee);
  const dc = deptMap[num];
  const ec = empCatMap[num];
  const gender = sexMap[num] || employee.sex || employee.gender;

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
      <Avatar
        sx={{
          width: avatarSize,
          height: avatarSize,
          bgcolor: T.accent,
          fontSize: avatarSize <= 30 ? '0.65rem' : '0.8rem',
          fontWeight: 800,
          fontFamily: T.font,
          borderRadius: '50%',
          flexShrink: 0,
        }}
      >
        {initials}
      </Avatar>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          sx={{
            fontWeight: 800,
            fontSize: avatarSize <= 30 ? '0.78rem' : '0.84rem',
            color: T.title,
            lineHeight: 1.2,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            fontFamily: T.font,
          }}
        >
          {name}
        </Typography>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.45,
            flexWrap: 'wrap',
            mt: 0.25,
          }}
        >
          <Typography
            variant="caption"
            sx={{ color: T.faint, fontSize: '0.65rem', whiteSpace: 'nowrap', fontFamily: T.font }}
          >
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

const EmployeeProfileCard = ({
  employee,
  deptMap = {},
  empCatMap = {},
  sexMap = {},
  loading = false,
}) => {
  if (!employee) return null;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        px: 1.5,
        py: 1.25,
        borderRadius: '12px',
        bgcolor: T.tile,
      }}
    >
      <EmployeeProfileRow
        employee={employee}
        deptMap={deptMap}
        empCatMap={empCatMap}
        sexMap={sexMap}
        avatarSize={40}
      />
      {loading && (
        <CircularProgress size={14} sx={{ color: T.accent, flexShrink: 0 }} />
      )}
    </Box>
  );
};


const REASON_PRESET_OPTIONS = ATTENDANCE_REASON_GROUPS.flatMap(({ group, reasons }) =>
  reasons.map((label) => ({ group, label })),
);

/** Quick-pick reason search box; the textarea stays free-form for extra detail. */
const ReasonPresetPicker = ({ value, onChange }) => {
  const leading = findLeadingReasonPreset(value);
  const selected = REASON_PRESET_OPTIONS.find((o) => o.label === leading) || null;
  return (
    <Autocomplete
      size="small"
      fullWidth
      options={REASON_PRESET_OPTIONS}
      groupBy={(o) => o.group}
      getOptionLabel={(o) => o.label}
      isOptionEqualToValue={(a, b) => a.label === b.label}
      value={selected}
      onChange={(_, opt) => { if (opt) onChange(applyReasonPreset(value, opt.label)); }}
      disableClearable
      autoHighlight
      noOptionsText="No match — type your own reason below"
      slotProps={{ paper: { sx: { fontFamily: T.font } } }}
      ListboxProps={{ sx: { maxHeight: 280, fontFamily: T.font, fontSize: '0.8rem' } }}
      renderGroup={(params) => (
        <li key={params.key}>
          <Box sx={{ position: 'sticky', top: -8, px: 2, py: 0.5, bgcolor: '#fff', zIndex: 1, fontFamily: T.font, fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.faint }}>
            {params.group}
          </Box>
          <ul style={{ padding: 0 }}>{params.children}</ul>
        </li>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder="Search or choose a common reason (optional)…"
          sx={{ '& .MuiInputBase-root': { fontFamily: T.font, fontSize: '0.8rem', bgcolor: '#fff', borderRadius: '8px' } }}
        />
      )}
      sx={{ mb: 1 }}
    />
  );
};

// ─── Remarks Dialog (for auto-fill) ────────────────────────────────────────
const RemarksDialog = ({ open, onClose, onConfirm, date, isNew, bulkCount = 0 }) => {
  const [remarks, setRemarks] = useState('');
  useEffect(() => { if (open) setRemarks(''); }, [open]);
  const canConfirm = remarks.trim().length > 0;
  const isBulk = bulkCount > 1;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth PaperProps={{ sx: modalPaperSx }}>
      <ModalHeader
        icon={EventAvailable}
        title={isBulk ? `Auto-Fill ${bulkCount} Days` : 'Auto-Fill Official Time'}
        subtitle={isBulk
          ? `${bulkCount} selected days — bulk schedule fill`
          : `${date} — ${isNew ? 'Create new record' : 'Override all time fields'}`}
        onClose={onClose}
      />
      <DialogContent sx={{ p: 2, bgcolor: T.panelBg }}>
        <Box sx={{ ...modalCardSx, px: 2, py: 1.5, mb: 1.5, display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
          <InfoOutlined sx={{ fontSize: 17, color: T.accentMid, mt: 0.2, flexShrink: 0 }} />
          <Typography sx={{ fontSize: '0.8rem', color: T.text, fontFamily: T.font, lineHeight: 1.6 }}>
            {isBulk ? (
              <>This will <strong>overwrite all four time fields</strong> on <strong>{bulkCount} selected days</strong>, using each day&apos;s official schedule. One reason will apply to all selected rows (e.g. PVP / leave with pay).</>
            ) : (
              <>This will <strong>overwrite all four time fields</strong> (Time IN, Breaktime IN, Breaktime OUT, Time OUT) using the employee&apos;s official schedule for this date.</>
            )}
          </Typography>
        </Box>
        <Box sx={{ ...modalCardSx, p: 2 }}>
          <ModalFieldLabel icon={NotesIcon} active={!!remarks.trim()}>
            REASON / REMARKS <span style={{ color: '#C62828' }}>*</span>
          </ModalFieldLabel>
          <ReasonPresetPicker value={remarks} onChange={setRemarks} />
          <Box
            component="textarea"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Describe the reason for this fill (e.g. missed punch, system error, schedule override…)"
            rows={3}
            sx={modalTextareaSx}
          />
          {!remarks.trim() && <Typography sx={{ fontSize: '0.68rem', color: '#C62828', mt: 0.5, fontFamily: T.font }}>A reason is required to proceed.</Typography>}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.75, bgcolor: '#fff', borderTop: `1px solid ${T.divider}`, gap: 1.5 }}>
        <AccentButton variant="outlined" onClick={onClose} sx={accentOutlinedSx}>Cancel</AccentButton>
        <AccentButton
          variant="contained"
          fullWidth
          startIcon={<EventAvailable sx={{ fontSize: '16px !important' }} />}
          onClick={() => canConfirm && onConfirm(remarks.trim())}
          disabled={!canConfirm}
          sx={{ ...accentContainedSx, py: 1 }}
        >
          Confirm auto-fill
        </AccentButton>
      </DialogActions>
    </Dialog>
  );
};

// ─── Authorization Dialog ──────────────────────────────────────────────────
const AuthorizationDialog = ({
  open,
  onClose,
  onConfirm,
  records,
  savedRecords,
  isFullMonth = false,
  autoFilledRowKeys = new Map(),
  isFullMonthTab = false,
}) => {
  const [acknowledged, setAcknowledged] = useState(false);
  const [showDiff, setShowDiff] = useState(true);
  const [remarks, setRemarks] = useState('');
  useEffect(() => { if (open) { setAcknowledged(false); setShowDiff(true); setRemarks(''); } }, [open]);

  const changedRows = isFullMonth
    ? (records || [])
        .filter((rec) => {
          if (rec.isNew) return hasAnyTime(rec);
          const saved = (savedRecords || []).find((s) => s.date === rec.date);
          return saved && isDirty(rec, saved);
        })
        .map((rec) => {
          const key = rec.date;
          const isAutoFilled = autoFilledRowKeys.has(key);
          if (rec.isNew) {
            return {
              date: rec.date, day: rec.Day, isInsert: true, _isAutoFilled: isAutoFilled,
              changes: EDITABLE_FIELDS
                .filter((f) => rec[f] && String(rec[f]).trim() !== '')
                .map((f) => ({ label: FIELD_LABELS[f], before: '—', after: rec[f] || '—' })),
            };
          }
          const saved = (savedRecords || []).find((s) => s.date === rec.date);
          return { date: rec.date, day: rec.Day, isInsert: false, _isAutoFilled: isAutoFilled, changes: getChanges(rec, saved) };
        })
        .filter((r) => r.changes.length > 0)
    : (savedRecords || [])
        .map((saved, idx) => {
          const current = records[idx];
          if (!current) return null;
          const key = `${current.personID}-${current.date}`;
          const isAutoFilled = autoFilledRowKeys.has(key);
          const changes = getChanges(current, saved);
          if (changes.length === 0) return null;
          return { date: saved.date, day: saved.Day, isInsert: false, _isAutoFilled: isAutoFilled, changes };
        })
        .filter(Boolean);

  const allAutoFilled = changedRows.length > 0 && changedRows.every((r) => r._isAutoFilled);
  const remarksRequired = !allAutoFilled;
  const canConfirm = acknowledged && changedRows.length > 0 && (!remarksRequired || remarks.trim().length > 0);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: modalPaperSx }}>
      <ModalHeader
        icon={AdminPanelSettings}
        title="Confirm Modification"
        subtitle={isFullMonth ? 'Full month attendance modification (includes new insertions)' : 'Attendance record modification'}
        onClose={onClose}
      />
      <DialogContent sx={{ p: 2, bgcolor: T.panelBg, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ ...modalCardSx, overflow: 'hidden' }}>
          <Box onClick={() => setShowDiff((p) => !p)} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', px: 2, py: 1.25, '&:hover': { bgcolor: T.accentFaint }, transition: 'background-color 0.15s' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ width: 28, height: 28, borderRadius: '8px', bgcolor: T.tile, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CompareArrows sx={{ fontSize: 16, color: T.accent }} />
              </Box>
              <Typography sx={{ fontSize: '0.84rem', fontWeight: 800, color: T.title, fontFamily: T.font }}>Pending Changes Summary</Typography>
              {changedRows.length > 0 && (
                <Box component="span" sx={{ px: 0.8, borderRadius: '10px', bgcolor: T.accent, color: '#fff', fontSize: '0.64rem', fontWeight: 800, lineHeight: 1.6, fontFamily: T.font }}>{changedRows.length}</Box>
              )}
            </Box>
            {showDiff ? <ExpandLess sx={{ fontSize: 20, color: T.accentMid }} /> : <ExpandMore sx={{ fontSize: 20, color: T.accentMid }} />}
          </Box>
          <Collapse in={showDiff}>
            <Box sx={{ maxHeight: 260, overflowY: 'auto', borderTop: `1px solid ${T.divider}`, ...scrollbarSx }}>
              {changedRows.length === 0 ? (
                <Box sx={{ py: 4, textAlign: 'center' }}>
                  <CheckCircle sx={{ color: '#4caf50', fontSize: 36, mb: 1 }} />
                  <Typography sx={{ fontSize: '0.82rem', color: T.muted, fontFamily: T.font }}>No changes detected.</Typography>
                </Box>
              ) : (
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      {['DATE', 'DAY', 'TYPE', 'FIELD', 'BEFORE', 'AFTER'].map((h) => (
                        <TableCell key={h} sx={{ fontWeight: 700, color: T.muted, fontSize: '0.6rem', bgcolor: '#fff', py: 1, letterSpacing: '0.08em', fontFamily: T.font, borderBottom: `1px solid ${T.divider}` }}>{h}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {changedRows.flatMap((row, ri) =>
                      row.changes.map((ch, ci) => (
                        <TableRow key={`${ri}-${ci}`} sx={{ '& td': { borderBottom: `1px solid ${T.divider}` } }}>
                          {ci === 0 && (
                            <>
                              <TableCell rowSpan={row.changes.length} sx={{ fontWeight: 700, color: T.title, verticalAlign: 'top', pt: 1.25, fontSize: '0.78rem', fontFamily: T.font, whiteSpace: 'nowrap' }}>{row.date}</TableCell>
                              <TableCell rowSpan={row.changes.length} sx={{ color: T.muted, verticalAlign: 'top', pt: 1.25, fontSize: '0.76rem', fontFamily: T.font }}>{row.day}</TableCell>
                              <TableCell rowSpan={row.changes.length} sx={{ verticalAlign: 'top', pt: 1.1 }}>
                                <RowStatusPill label={row.isInsert ? 'NEW' : 'EDIT'} color={row.isInsert ? '#b45309' : T.accent} bg={row.isInsert ? alpha('#f59e0b', 0.16) : alpha(T.accent, 0.1)} />
                              </TableCell>
                            </>
                          )}
                          <TableCell sx={{ fontSize: '0.78rem', fontWeight: 600, color: T.text, fontFamily: T.font }}>{ch.label}</TableCell>
                          <TableCell>
                            <Box sx={{ display: 'inline-flex', px: 1, py: 0.3, borderRadius: '999px', bgcolor: alpha('#d32f2f', 0.09) }}>
                              <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: '#b71c1c', fontFamily: T.font, fontVariantNumeric: 'tabular-nums', textDecoration: ch.before !== '—' ? 'line-through' : 'none', textDecorationColor: alpha('#b71c1c', 0.5) }}>{ch.before}</Typography>
                            </Box>
                          </TableCell>
                          <TableCell>
                            <Box sx={{ display: 'inline-flex', px: 1, py: 0.3, borderRadius: '999px', bgcolor: alpha('#2e7d32', 0.1) }}>
                              <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: '#1b5e20', fontFamily: T.font, fontVariantNumeric: 'tabular-nums' }}>{ch.after}</Typography>
                            </Box>
                          </TableCell>
                        </TableRow>
                      )),
                    )}
                  </TableBody>
                </Table>
              )}
            </Box>
          </Collapse>
        </Box>

        {/* ── Remarks ── */}
        <Box sx={{ ...modalCardSx, p: 2 }}>
          <ModalFieldLabel icon={NotesIcon} active={!!remarks.trim()}>
            REMARKS / REASON FOR MODIFICATION{' '}
            {remarksRequired
              ? <span style={{ color: '#C62828' }}>*</span>
              : <span style={{ color: T.faint, fontWeight: 500, letterSpacing: 0 }}>(optional — auto-fill notes already recorded)</span>}
          </ModalFieldLabel>
          <ReasonPresetPicker value={remarks} onChange={setRemarks} />
          <Box
            component="textarea"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder={
              remarksRequired
                ? 'Describe the reason for this attendance adjustment (required)…'
                : 'Add an optional note, or leave blank — each auto-fill already has its own remark…'
            }
            rows={3}
            sx={modalTextareaSx}
          />
          {remarksRequired && !remarks.trim() && (
            <Typography sx={{ fontSize: '0.68rem', color: '#C62828', mt: 0.5, fontFamily: T.font }}>
              A reason is required before saving.
            </Typography>
          )}
          {!remarksRequired && (
            <Typography sx={{ fontSize: '0.68rem', color: T.accentMid, mt: 0.5, fontFamily: T.font }}>
              Each auto-filled row already has its fill remark recorded individually.
            </Typography>
          )}
        </Box>

        {/* ── Acknowledgement ── */}
        <Box sx={{ ...modalCardSx, px: 1.5, py: 0.75, borderColor: acknowledged ? alpha('#2e7d32', 0.4) : 'rgba(0,0,0,0.07)', bgcolor: acknowledged ? '#f6fbf6' : '#fff', transition: 'border-color 0.2s, background-color 0.2s' }}>
          <FormControlLabel
            control={<Checkbox size="small" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} sx={{ color: T.accentMid, '&.Mui-checked': { color: '#2e7d32' } }} />}
            label={<Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: T.text, fontFamily: T.font }}>I confirm these changes are accurate and I authorize them.</Typography>}
          />
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.75, bgcolor: '#fff', borderTop: `1px solid ${T.divider}`, gap: 1.5 }}>
        <AccentButton variant="outlined" onClick={onClose} sx={accentOutlinedSx}>Cancel</AccentButton>
        <AccentButton
          variant="contained"
          fullWidth
          startIcon={<VerifiedUser sx={{ fontSize: '16px !important' }} />}
          onClick={() => onConfirm(remarks.trim())}
          disabled={!canConfirm}
          sx={{ ...accentContainedSx, py: 1 }}
        >
          Confirm &amp; save {changedRows.length > 0 ? `${changedRows.length} ${changedRows.length === 1 ? 'row' : 'rows'}` : 'changes'}
        </AccentButton>
      </DialogActions>
    </Dialog>
  );
};

// ─── Main Component ────────────────────────────────────────────────────────
/**
 * @param {{ embedded?: boolean, initialContext?: object|null, onClose?: () => void, onRecordsSaved?: () => void,
 *   auditSource?: string }} props
 * auditSource: the page this panel was opened from (e.g. "Daily Time Record (Overall)"),
 * written into the audit entries of views and saves made here.
 */
const AttendanceSearch = ({
  embedded = false,
  auditSource = null,
  initialContext = null,
  onClose,
  onRecordsSaved,
} = {}) => {
  const { settings } = useSystemSettings();
  const navigate = useNavigate();
  const INITIAL_VISIBLE_ROWS = 60;
  const VISIBLE_ROWS_STEP = 60;

  const today = new Date();
  const formattedToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const { hasAccess, loading: accessLoading } = usePageAccess('search-attendance');

  const seedEmpNum = String(initialContext?.employeeNumber || '').trim();
  const seedStart = initialContext?.startDate || '';
  const seedEnd = initialContext?.endDate || '';

  const [personID, setPersonID] = useState(seedEmpNum);
  const [startDate, setStartDate] = useState(seedStart);
  const [endDate, setEndDate] = useState(seedEnd);
  const [selectedYear, setSelectedYear] = useState(() => {
    if (initialContext?.selectedYear != null) return initialContext.selectedYear;
    if (seedStart) {
      const y = Number(String(seedStart).slice(0, 4));
      return Number.isFinite(y) ? y : new Date().getFullYear();
    }
    return new Date().getFullYear();
  });
  const [selectedMonth, setSelectedMonth] = useState(() => {
    if (initialContext?.selectedMonth != null) return initialContext.selectedMonth;
    if (seedStart) {
      const m = Number(String(seedStart).slice(5, 7)) - 1;
      return Number.isFinite(m) && m >= 0 && m <= 11 ? m : null;
    }
    return null;
  });
  const [selectedEmployee, setSelectedEmployee] = useState(() =>
    initialContext?.employee ? toProfileEmployee(initialContext.employee) : null,
  );
  const [departmentAssignmentsMap, setDepartmentAssignmentsMap] = useState({});
  const [empCatMap, setEmpCatMap] = useState({});
  const [sexMap, setSexMap] = useState({});
  const [quickDatePreset, setQuickDatePreset] = useState('');
  const [activeTab, setActiveTab] = useState('records');
  const [records, setRecords] = useState([]);
  const [savedRecords, setSavedRecords] = useState([]);
  const [everModifiedFields, setEverModifiedFields] = useState(new Set());
  const [modifiedRowKeys, setModifiedRowKeys] = useState(new Set());
  const [fullRecords, setFullRecords] = useState([]);
  const [savedFullRecords, setSavedFullRecords] = useState([]);
  const [fullEverModified, setFullEverModified] = useState(new Set());
  const [fullModifiedRowKeys, setFullModifiedRowKeys] = useState(new Set());

  // ── Keyed baseline Maps — immune to array-index misalignment ──────────────
  const [baselineRecordsMap, setBaselineRecordsMap] = useState(new Map());
  const [baselineFullMap,    setBaselineFullMap]    = useState(new Map());

  const [loadedTabs, setLoadedTabs] = useState(new Set());
  const [recordsVisibleCount, setRecordsVisibleCount] = useState(INITIAL_VISIBLE_ROWS);
  const [fullVisibleCount, setFullVisibleCount] = useState(INITIAL_VISIBLE_ROWS);

  const [autoFilledRecordsRows, setAutoFilledRecordsRows] = useState(new Map());
  const [autoFilledFullRows, setAutoFilledFullRows] = useState(new Map());
  const [selectedFullMonthDates, setSelectedFullMonthDates] = useState(new Set());
  /** Row whose action was last clicked — stays highlighted until saved, discarded or cancelled. */
  const [activeRowKey, setActiveRowKey] = useState(null);
  const [pendingAutoFill, setPendingAutoFill] = useState(null);
  const [remarksDialogOpen, setRemarksDialogOpen] = useState(false);
  const [pendingAutoFillDate, setPendingAutoFillDate] = useState('');
  const [pendingIsNew, setPendingIsNew] = useState(false);
  const [pendingAutoFillBulkCount, setPendingAutoFillBulkCount] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submittedID, setSubmittedID] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });

  const resultsRef = useRef(null);
  const fullResultsRef = useRef(null);
  const recordsControllerRef = useRef(null);
  const fullControllerRef = useRef(null);
  const recordsCacheRef = useRef(new Map());
  const fullCacheRef = useRef(new Map());

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 11 }, (_, i) => currentYear - 5 + i);
  const months = MONTHS_SHORT;

  const visibleRecords = useMemo(() => records.slice(0, recordsVisibleCount), [records, recordsVisibleCount]);
  const visibleFullRecords = useMemo(() => fullRecords.slice(0, fullVisibleCount), [fullRecords, fullVisibleCount]);

  const fillableFullMonthDates = useMemo(
    () => fullRecords.filter((r) => canFullMonthAutoFill(r, autoFilledFullRows)).map((r) => r.date),
    [fullRecords, autoFilledFullRows],
  );

  const selectedFillableCount = useMemo(
    () => fillableFullMonthDates.filter((d) => selectedFullMonthDates.has(d)).length,
    [fillableFullMonthDates, selectedFullMonthDates],
  );

  const allFillableSelected =
    fillableFullMonthDates.length > 0 &&
    fillableFullMonthDates.every((d) => selectedFullMonthDates.has(d));

  const someFillableSelected =
    fillableFullMonthDates.some((d) => selectedFullMonthDates.has(d)) && !allFillableSelected;

  const handleWorkflowHydrate = useCallback((payload) => {
    setPersonID(payload.employeeNumber);
    setStartDate(payload.startDate);
    setEndDate(payload.endDate);
    if (payload.selectedYear != null) setSelectedYear(payload.selectedYear);
    if (payload.selectedMonth != null) setSelectedMonth(payload.selectedMonth);
    setSubmittedID(payload.employeeNumber);
    setHasSearched(true);
  }, []);

  const {
    prevStep,
    nextStep,
    goPrevious,
    goNext,
  } = useAttendanceWorkflow('modification', {
    employeeNumber: personID,
    startDate,
    endDate,
    onHydrate: handleWorkflowHydrate,
    // Embedded in the DTR hub drawer: the host's initialContext is the source of
    // truth. Workflow hydration would restore the employee the host page was
    // opened with, showing the previous employee instead of the searched one.
    hydrate: !embedded,
  });

  useAttendanceCompactPage();

  const handleGoToOverallDTR = () => {
    if (!personID || !startDate || !endDate) {
      setError('Please choose an employee and period first.');
      return;
    }
    const fullName = selectedEmployee
      ? String(selectedEmployee.name || selectedEmployee.fullName || '').trim()
      : '';
    navigateAttendanceWorkflow(navigate, 'dtr', {
      employeeNumber: personID,
      fullName,
      startDate,
      endDate,
    });
  };

  const showSnackbar = (message, severity = 'success') => { setSnackbar({ open: true, message, severity }); };
  const handleCloseSnackbar = () => setSnackbar((p) => ({ ...p, open: false }));

  useEffect(() => { if (!accessLoading) setPageLoading(false); }, [accessLoading]);

  const getAuthHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' } });

  useEffect(() => {
    if (accessLoading || hasAccess === false) return;
    let cancelled = false;
    (async () => {
      try {
        const [assignRes, empCatRes, personsRes] = await Promise.allSettled([
          axios.get(`${API_BASE_URL}/api/department-assignment`, getAuthHeaders()),
          axios.get(
            `${API_BASE_URL}/EmploymentCategoryRoutes/employment-category`,
            getAuthHeaders(),
          ),
          axios.get(`${API_BASE_URL}/personalinfo/person_table`, getAuthHeaders()),
        ]);
        if (cancelled) return;
        if (assignRes.status === 'fulfilled') {
          const map = {};
          (Array.isArray(assignRes.value.data) ? assignRes.value.data : []).forEach(
            (a) => {
              if (!a?.employeeNumber) return;
              map[String(a.employeeNumber)] = a.code || '';
            },
          );
          setDepartmentAssignmentsMap(map);
        }
        if (empCatRes.status === 'fulfilled') {
          const map = {};
          (Array.isArray(empCatRes.value.data) ? empCatRes.value.data : []).forEach(
            (item) => {
              if (!item.employeeNumber) return;
              const label =
                item.parentGroup && item.typeName
                  ? `${item.parentGroup} | ${item.typeName}`
                  : item.categoryLabel || '';
              if (label) {
                map[String(item.employeeNumber)] = {
                  label,
                  colorHex: item.colorHex || '#757575',
                };
              }
            },
          );
          setEmpCatMap(map);
        }
        if (personsRes.status === 'fulfilled') {
          const list = Array.isArray(personsRes.value.data)
            ? personsRes.value.data
            : personsRes.value.data?.data || [];
          const gMap = {};
          list.forEach((p) => {
            const num =
              p.agencyEmployeeNum?.toString() || p.employeeNumber?.toString();
            if (num && p.sex) gMap[num] = p.sex;
          });
          setSexMap(gMap);
        }
      } catch (err) {
        console.error('Error loading employee reference data:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessLoading, hasAccess]);

  useEffect(() => {
    const handleScroll = () => setShowScrollTop(window.scrollY > 300);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const getModificationTargetUsername = useCallback(() => {
    const u = selectedEmployee?.username;
    if (u) return String(u).trim();
    return String(submittedID || personID || '').trim();
  }, [selectedEmployee, submittedID, personID]);

  const getModificationMonthLabel = useCallback(
    () =>
      buildAuditPeriodLabel({
        selectedMonth,
        monthNames: months,
        selectedYear,
        startDate,
        endDate,
      }),
    [selectedMonth, selectedYear, startDate, endDate],
  );

  const auditModificationView = useCallback(
    (recordsCount, viewType = 'records') => {
      const targetId = String(submittedID || personID || '').trim();
      if (!targetId || !startDate || !endDate) return;
      logAttendanceModificationView({
        targetEmployeeNumber: targetId,
        targetUsername: getModificationTargetUsername(),
        periodStart: startDate,
        periodEnd: endDate,
        monthLabel: getModificationMonthLabel(),
        recordsCount,
        viewType,
        auditSource,
      });
    },
    [
      auditSource,
      submittedID,
      personID,
      startDate,
      endDate,
      getModificationTargetUsername,
      getModificationMonthLabel,
    ],
  );

  // ── fetchRecords ──────────────────────────────────────────────────────────
  const fetchRecords = async (
    showLoading = true,
    { force = false, preserveBaseline = false, auditView = false } = {},
  ) => {
    if (!personID || !startDate || !endDate) return;
    const normalizedPersonID = String(personID || '').trim();
    const cacheKey = `${normalizedPersonID}|${startDate}|${endDate}`;
    setSubmittedID(normalizedPersonID);
    setHasSearched(true);
    if (!force && recordsCacheRef.current.has(cacheKey)) {
      const cached = recordsCacheRef.current.get(cacheKey) || [];
      setRecords(cached); setSavedRecords(deepClone(cached));
      if (!preserveBaseline) {
        const bm = new Map();
        (cached || []).forEach((r) => bm.set(`${r.personID}-${r.date}`, { ...r }));
        setBaselineRecordsMap(bm);
      }
      setLoadedTabs((prev) => new Set([...prev, 'records']));
      if (auditView) auditModificationView((cached || []).length, 'records');
      setLoading(false); return;
    }
    if (recordsControllerRef.current) recordsControllerRef.current.abort();
    const controller = new AbortController();
    recordsControllerRef.current = controller;
    if (showLoading) setLoading(true);
    setError(''); setSuccess('');
    try {
      const response = await axios.post(`${API_BASE_URL}/attendance/api/view-attendance`, { personID: normalizedPersonID, startDate, endDate }, { ...getAuthHeaders(), signal: controller.signal });
      const fetched = response.data;
      recordsCacheRef.current.set(cacheKey, fetched);
      if (recordsCacheRef.current.size > 20) { const firstKey = recordsCacheRef.current.keys().next().value; recordsCacheRef.current.delete(firstKey); }
      setRecords(fetched); setSavedRecords(deepClone(fetched));
      if (!preserveBaseline) {
        // ── Fresh load: build keyed baseline Map, reset session state ─────────
        const bm = new Map();
        fetched.forEach((r) => bm.set(`${r.personID}-${r.date}`, { ...r }));
        setBaselineRecordsMap(bm);
        setEverModifiedFields(new Set());
        setModifiedRowKeys(new Set());

        // FIX 1 & 2: Seed autoFilledRecordsRows from DB on fresh load so that
        // rows with autofill_remarks are correctly marked as already auto-filled.
        // This prevents the "Fill Official Schd." button from reappearing after
        // a page reload and eliminates the doubled "was:" hint.
        const autoFilledSeed = new Map();
        fetched.forEach((r) => {
          if (r.autofill_remarks) {
            const key = `${r.personID}-${r.date}`;
            autoFilledSeed.set(key, { remarks: r.autofill_remarks, originalValues: {} });
          }
        });
        setAutoFilledRecordsRows(autoFilledSeed);
      } else {
        // ── Post-save / socket refresh: NEVER reset baseline or auto-fill Map.
        // Only add new entries from DB for rows that have autofill_remarks but
        // aren't already tracked in the in-memory Map (handles page reload case).
        setAutoFilledRecordsRows((prev) => {
          const next = new Map(prev);
          fetched.forEach((rec) => {
            if (rec.autofill_remarks) {
              const key = `${rec.personID}-${rec.date}`;
              if (!next.has(key)) {
                next.set(key, { remarks: rec.autofill_remarks, originalValues: {} });
              }
            }
          });
          return next;
        });
      }
      setLoadedTabs((prev) => new Set([...prev, 'records']));
      if (auditView) auditModificationView(fetched.length, 'records');
      if (fetched.length > 0) requestAnimationFrame(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
      const msg = 'Failed to fetch attendance records. Please try again.';
      setError(msg);
    } finally { if (showLoading && recordsControllerRef.current === controller) setLoading(false); }
  };

  // ── fetchFullRecords ──────────────────────────────────────────────────────
  const fetchFullRecords = async (
    showLoading = true,
    { force = false, preserveBaseline = false, auditView = false } = {},
  ) => {
    if (!personID || !startDate || !endDate) return;
    const normalizedPersonID = String(personID || '').trim();
    const cacheKey = `${normalizedPersonID}|${startDate}|${endDate}`;
    setSubmittedID(normalizedPersonID);
    setHasSearched(true);
    if (!force && fullCacheRef.current.has(cacheKey)) {
      const cached = fullCacheRef.current.get(cacheKey) || [];
      setFullRecords(cached); setSavedFullRecords(deepClone(cached));
      if (!preserveBaseline) {
        const bm = new Map();
        (cached || []).forEach((r) => bm.set(r.date, { ...r }));
        setBaselineFullMap(bm);
      }
      setLoadedTabs((prev) => new Set([...prev, 'fullMonth']));
      if (auditView) auditModificationView((cached || []).length, 'full_month');
      setLoading(false); return;
    }
    if (fullControllerRef.current) fullControllerRef.current.abort();
    const controller = new AbortController();
    fullControllerRef.current = controller;
    if (showLoading) setLoading(true);
    setError(''); setSuccess('');
    try {
      const response = await axios.post(`${API_BASE_URL}/attendance/api/view-attendance-full`, { personID: normalizedPersonID, startDate, endDate }, { ...getAuthHeaders(), signal: controller.signal });
      const fetched = response.data;
      fullCacheRef.current.set(cacheKey, fetched);
      if (fullCacheRef.current.size > 20) { const firstKey = fullCacheRef.current.keys().next().value; fullCacheRef.current.delete(firstKey); }
      setFullRecords(fetched); setSavedFullRecords(deepClone(fetched));
      setSelectedFullMonthDates(new Set());
      if (!preserveBaseline) {
        // ── Fresh load: build keyed baseline Map, reset session state ─────────
        const bm = new Map();
        fetched.forEach((r) => bm.set(r.date, { ...r }));
        setBaselineFullMap(bm);
        setFullModifiedRowKeys(new Set());

        // FIX 1 & 2: Seed autoFilledFullRows from DB on fresh load so that
        // rows with autofill_remarks are correctly marked as already auto-filled.
        // This prevents the "Fill Official Schd." button from reappearing after
        // a page reload and eliminates the doubled "was:" hint.
        const autoFilledSeed = new Map();
        fetched.forEach((r) => {
          if (r.autofill_remarks) {
            autoFilledSeed.set(r.date, { remarks: r.autofill_remarks, originalValues: {} });
          }
        });
        setAutoFilledFullRows(autoFilledSeed);
      } else {
        // ── Post-save / socket refresh: NEVER reset baseline or auto-fill Map.
        setAutoFilledFullRows((prev) => {
          const next = new Map(prev);
          fetched.forEach((rec) => {
            if (rec.autofill_remarks) {
              if (!next.has(rec.date)) {
                next.set(rec.date, { remarks: rec.autofill_remarks, originalValues: {} });
              }
            }
          });
          return next;
        });
      }
      setLoadedTabs((prev) => new Set([...prev, 'fullMonth']));
      if (auditView) auditModificationView(fetched.length, 'full_month');
      if (fetched.length > 0) requestAnimationFrame(() => fullResultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
      const msg = 'Failed to fetch full-month attendance records. Please try again.';
      setError(msg);
    } finally { if (showLoading && fullControllerRef.current === controller) setLoading(false); }
  };

  useEffect(() => {
    if (!personID || !startDate || !endDate) return;
    setRecords([]); setSavedRecords([]); setEverModifiedFields(new Set()); setModifiedRowKeys(new Set());
    setFullRecords([]); setSavedFullRecords([]); setFullEverModified(new Set()); setFullModifiedRowKeys(new Set());
    setBaselineRecordsMap(new Map()); setBaselineFullMap(new Map());
    setLoadedTabs(new Set());
    setRecordsVisibleCount(INITIAL_VISIBLE_ROWS); setFullVisibleCount(INITIAL_VISIBLE_ROWS);
    setAutoFilledRecordsRows(new Map()); setAutoFilledFullRows(new Map()); setActiveRowKey(null);
    setSelectedFullMonthDates(new Set());
    setHasSearched(true); setSubmittedID(String(personID || '').trim());
    const timer = setTimeout(() => {
      if (activeTab === 'records') fetchRecords(true, { force: true, auditView: true });
      else fetchFullRecords(true, { force: true, auditView: true });
    }, 180);
    return () => clearTimeout(timer);
  }, [personID, startDate, endDate]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchRecordsRef = useRef(fetchRecords);
  const fetchFullRecordsRef = useRef(fetchFullRecords);
  const activeTabRef = useRef(activeTab);
  useEffect(() => { fetchRecordsRef.current = fetchRecords; fetchFullRecordsRef.current = fetchFullRecords; activeTabRef.current = activeTab; });

  useAttendanceRealtimeRefresh(
    useCallback(() => {
      if (!personID || !startDate || !endDate) return;
      if (activeTabRef.current === 'records') {
        fetchRecordsRef.current(false, { force: true, preserveBaseline: true });
      } else {
        fetchFullRecordsRef.current(false, { force: true, preserveBaseline: true });
      }
    }, [personID, startDate, endDate]),
    { personId: personID, startDate, endDate, requireDateRange: true, matchMode: 'strict' },
  );

  useEffect(() => { return () => { recordsControllerRef.current?.abort(); fullControllerRef.current?.abort(); }; }, []);

  const handleTabSwitch = (tab) => {
    setActiveTab(tab);
    setActiveRowKey(null);
    if (tab === 'records') setRecordsVisibleCount(INITIAL_VISIBLE_ROWS);
    if (tab === 'fullMonth') setFullVisibleCount(INITIAL_VISIBLE_ROWS);
    if (!personID || !startDate || !endDate) return;
    if (tab === 'records' && !loadedTabs.has('records')) fetchRecords(true);
    if (tab === 'fullMonth' && !loadedTabs.has('fullMonth')) fetchFullRecords(true);
  };

  const handleRefresh = () => {
    if (activeTab === 'records') { setLoadedTabs((prev) => { const s = new Set(prev); s.delete('records'); return s; }); fetchRecords(true, { force: true }); }
    else { setLoadedTabs((prev) => { const s = new Set(prev); s.delete('fullMonth'); return s; }); fetchFullRecords(true, { force: true }); }
  };

  // ── Save: Records-only ───────────────────────────────────────────────────
  const saveAll = async (remarks = '') => {
    setAuthDialogOpen(false);
    try {
      setLoading(true); setError(''); setSuccess('');

      const changedRowKeys = new Set();
      const changeEntries = [];
      records.forEach((rec, i) => {
        if (isDirty(rec, savedRecords[i])) {
          changedRowKeys.add(`${rec.personID}-${rec.date}`);
          changeEntries.push({
            date: rec.date,
            changes: getChanges(rec, savedRecords[i]),
          });
        }
      });
      const changesSummary = buildModificationChangeSummary(changeEntries);

      const modSet = new Set(everModifiedFields);
      records.forEach((rec, i) => {
        EDITABLE_FIELDS.forEach((f) => {
          if ((rec[f] || '') !== (savedRecords[i]?.[f] || '')) {
            modSet.add(`${rec.personID}-${rec.date}-${f}`);
          }
        });
      });

      const recordsWithAutofill = records.map((rec) => {
        const key = `${rec.personID}-${rec.date}`;
        const meta = autoFilledRecordsRows.get(key);
        return {
          ...rec,
          autofill_remarks: meta?.remarks || rec.autofill_remarks || null,
          _rowChanged: changedRowKeys.has(key),
        };
      });

      const response = await axios.put(
        `${API_BASE_URL}/attendance/api/view-attendance`,
        { records: recordsWithAutofill, remarks, changedRowKeys: Array.from(changedRowKeys) },
        getAuthHeaders(),
      );
      const msg = response.data.message || 'Records saved successfully!';
      setSuccess(msg);
      setActiveRowKey(null);

      const newModifiedRowKeys = new Set(modifiedRowKeys);
      changedRowKeys.forEach((k) => newModifiedRowKeys.add(k));

      await fetchRecords(false, { force: true, preserveBaseline: true });

      setEverModifiedFields(modSet);
      setModifiedRowKeys(newModifiedRowKeys);

      if (changeEntries.length > 0) {
        const targetId = String(submittedID || personID || '').trim();
        // Auto-filled rows carry their own reason (typed in the Fill dialog)
        const fillRemarks = recordsWithAutofill
          .filter((rec) => rec._rowChanged && autoFilledRecordsRows.get(`${rec.personID}-${rec.date}`)?.remarks)
          .map((rec) => `${rec.date}: ${autoFilledRecordsRows.get(`${rec.personID}-${rec.date}`).remarks}`);
        logAttendanceModificationSave({
          targetEmployeeNumber: targetId,
          targetUsername: getModificationTargetUsername(),
          periodStart: startDate,
          periodEnd: endDate,
          monthLabel: getModificationMonthLabel(),
          rowsChanged: changeEntries.length,
          changesSummary,
          saveRemarks: remarks || null,
          fillRemarks: fillRemarks.length ? fillRemarks.join(' · ') : null,
          viewType: 'records',
          auditSource,
        });
      }
      if (typeof onRecordsSaved === 'function') onRecordsSaved();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save records. Please try again.';
      setError(msg);
    } finally { setLoading(false); }
  };

  // ── Save: Full-month ─────────────────────────────────────────────────────
  const saveFullMonth = async (remarks = '') => {
    setAuthDialogOpen(false);
    const toSave = fullRecords.filter((rec) => {
      if (rec.isNew) return hasAnyTime(rec);
      const saved = savedFullRecords.find((s) => s.date === rec.date);
      return saved && isDirty(rec, saved);
    });
    if (toSave.length === 0) { showSnackbar('No changes to save.', 'info'); return; }

    const changedDateKeys = new Set(toSave.map((r) => r.date));

    // FIX: changeEntries / changesSummary were previously referenced further
    // below (inside logAttendanceModificationSave) WITHOUT ever being defined
    // in this function's scope. That caused a ReferenceError to be thrown
    // AFTER the PUT request had already succeeded and records had already been
    // refreshed — so the save actually went through, but the thrown error was
    // caught by the catch block below and displayed as "Failed to save
    // records..." even though nothing failed. Building them here (mirroring
    // saveAll) fixes the false failure message.
    const changeEntries = toSave.map((rec) => {
      if (rec.isNew) {
        return {
          date: rec.date,
          changes: EDITABLE_FIELDS
            .filter((f) => rec[f] && String(rec[f]).trim() !== '')
            .map((f) => ({ field: f, label: FIELD_LABELS[f], before: '—', after: rec[f] })),
        };
      }
      const saved = savedFullRecords.find((s) => s.date === rec.date);
      return { date: rec.date, changes: getChanges(rec, saved) };
    });
    const changesSummary = buildModificationChangeSummary(changeEntries);

    const modSet = new Set(fullEverModified);
    toSave.forEach((rec) => {
      EDITABLE_FIELDS.forEach((f) => {
        if (rec[f] && String(rec[f]).trim() !== '') modSet.add(`${rec.date}-${f}`);
      });
    });

    try {
      setLoading(true); setError(''); setSuccess('');
      const toSaveWithAutofill = toSave.map((rec) => {
        const meta = autoFilledFullRows.get(rec.date);
        return { ...rec, autofill_remarks: meta?.remarks || rec.autofill_remarks || null };
      });
      const response = await axios.put(
        `${API_BASE_URL}/attendance/api/view-attendance-full`,
        { records: toSaveWithAutofill, remarks, changedDateKeys: Array.from(changedDateKeys) },
        getAuthHeaders(),
      );
      const msg = response.data.message || 'Records saved successfully!';
      setSuccess(msg);
      setActiveRowKey(null);

      const newFullModifiedRowKeys = new Set(fullModifiedRowKeys);
      changedDateKeys.forEach((k) => newFullModifiedRowKeys.add(k));

      await fetchFullRecords(false, { force: true, preserveBaseline: true });

      setFullEverModified(modSet);
      setFullModifiedRowKeys(newFullModifiedRowKeys);

      const targetId = String(submittedID || personID || '').trim();
      // Auto-filled days carry their own reason (typed in the Fill dialog)
      const fillRemarks = toSave
        .filter((rec) => autoFilledFullRows.get(rec.date)?.remarks)
        .map((rec) => `${rec.date}: ${autoFilledFullRows.get(rec.date).remarks}`);
      logAttendanceModificationSave({
        targetEmployeeNumber: targetId,
        targetUsername: getModificationTargetUsername(),
        periodStart: startDate,
        periodEnd: endDate,
        monthLabel: getModificationMonthLabel(),
        rowsChanged: changeEntries.length,
        changesSummary,
        saveRemarks: remarks || null,
        fillRemarks: fillRemarks.length ? fillRemarks.join(' · ') : null,
        viewType: 'full_month',
        auditSource,
      });
      if (typeof onRecordsSaved === 'function') onRecordsSaved();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save records. Please try again.';
      setError(msg);
    } finally { setLoading(false); }
  };

  const handleInputChange = useCallback((index, field, value) => {
    setRecords((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  }, []);

  const handleFullInputChange = useCallback((index, field, value) => {
    setFullRecords((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  }, []);

  // ── Fill Break — Records tab. Fills Break In (12:00 PM) & Break Out
  // (1:00 PM) in one atomic state update so both fields are guaranteed to be
  // applied together (avoids the "only the last field change sticks" issue
  // that using handleInputChange twice in a row would otherwise cause).
  const handleFillBreakRecords = useCallback((index) => {
    setRecords((prev) => {
      const updated = [...prev];
      const rec = updated[index];
      if (!rec) return prev;
      const breakIn = isNoBreakValue(rec.breaktimeIN) ? BREAK_IN_DEFAULT : rec.breaktimeIN;
      const breakOut = isNoBreakValue(rec.breaktimeOUT) ? BREAK_OUT_DEFAULT : rec.breaktimeOUT;
      updated[index] = { ...rec, breaktimeIN: breakIn, breaktimeOUT: breakOut };
      return updated;
    });
  }, []);

  // ── Fill Break — Full Month tab. Same atomic-update approach as above.
  const handleFillBreakFull = useCallback((index) => {
    setFullRecords((prev) => {
      const updated = [...prev];
      const rec = updated[index];
      if (!rec) return prev;
      const breakIn = isNoBreakValue(rec.breaktimeIN) ? BREAK_IN_DEFAULT : rec.breaktimeIN;
      const breakOut = isNoBreakValue(rec.breaktimeOUT) ? BREAK_OUT_DEFAULT : rec.breaktimeOUT;
      updated[index] = { ...rec, breaktimeIN: breakIn, breaktimeOUT: breakOut };
      return updated;
    });
  }, []);

  const handleAutoFillClickRecords = useCallback((index) => {
    const record = records[index]; if (!record) return;
    setPendingAutoFill({ index, tab: 'records' });
    setPendingAutoFillDate(record.date || '');
    setPendingIsNew(false);
    setPendingAutoFillBulkCount(0);
    setRemarksDialogOpen(true);
  }, [records]);

  const handleAutoFillClickFull = useCallback((index) => {
    const record = fullRecords[index]; if (!record) return;
    setPendingAutoFill({ index, tab: 'fullMonth' });
    setPendingAutoFillDate(record.date || '');
    setPendingIsNew(record.isNew || false);
    setPendingAutoFillBulkCount(0);
    setRemarksDialogOpen(true);
  }, [fullRecords]);

  // ── Fill Leave — dropdown, confirm and view/void live in AttendanceLeaveFill ──
  const [leaveFillTarget, setLeaveFillTarget] = useState(null);

  const handleFillLeaveRecords = useCallback((index, anchorEl) => {
    const record = records[index]; if (!record) return;
    setLeaveFillTarget({ mode: 'menu', anchorEl, record });
  }, [records]);

  const handleFillLeaveFull = useCallback((index, anchorEl) => {
    const record = fullRecords[index]; if (!record) return;
    setLeaveFillTarget({ mode: 'menu', anchorEl, record });
  }, [fullRecords]);

  const handleViewLeaveFillRecords = useCallback((index) => {
    const record = records[index]; if (record) setLeaveFillTarget({ mode: 'view', record });
  }, [records]);

  const handleViewLeaveFillFull = useCallback((index) => {
    const record = fullRecords[index]; if (record) setLeaveFillTarget({ mode: 'view', record });
  }, [fullRecords]);

  // Patch only the affected day in both tabs (and their saved copies) so unsaved edits on
  // other rows survive; cached pages are dropped so the next load comes from the server.
  const patchLeaveFillDay = useCallback((date, patch) => {
    const apply = (rows) => rows.map((r) => (r.date === date ? { ...r, ...patch } : r));
    setRecords(apply); setSavedRecords(apply);
    setFullRecords(apply); setSavedFullRecords(apply);
    recordsCacheRef.current.clear(); fullCacheRef.current.clear();
    // A day the fill created is missing from the Records tab until it reloads.
    setLoadedTabs((prev) => { const s = new Set(prev); s.delete(activeTabRef.current === 'records' ? 'fullMonth' : 'records'); return s; });
  }, []);

  const handleLeaveFilled = useCallback((record, data) => {
    // data.row has the same leave_fill* columns the attendance view endpoints return.
    const row = data?.row || {};
    patchLeaveFillDay(record.date, {
      ...row,
      timeIN: row.timeIN ?? '', breaktimeIN: row.breaktimeIN ?? '', breaktimeOUT: row.breaktimeOUT ?? '', timeOUT: row.timeOUT ?? '',
      isNew: false,
    });
  }, [patchLeaveFillDay]);

  const handleLeaveFillVoided = useCallback((record, data) => {
    // The row is kept (with empty times when the fill created it) and carries the void reason.
    const prev = data?.previous || {};
    patchLeaveFillDay(record.date, {
      timeIN: prev.timeIN ?? '', breaktimeIN: prev.breaktimeIN ?? '', breaktimeOUT: prev.breaktimeOUT ?? '', timeOUT: prev.timeOUT ?? '',
      remarks: prev.remarks ?? null, autofill_remarks: prev.autofill_remarks ?? null,
      leave_fill: null, leave_fill_void_reason: data?.void_reason || null,
    });
  }, [patchLeaveFillDay]);

  // ── Sched. override — one-day Official Time (dialog in AttendanceScheduleOverride) ──
  const [scheduleOverrideTarget, setScheduleOverrideTarget] = useState(null);

  const handleScheduleOverride = useCallback((record) => {
    setScheduleOverrideTarget({ record });
  }, []);

  // Patch the official-time columns of the affected days in both tabs (and their saved
  // copies) so unsaved punch edits on other rows survive. `patchRow(row)` returns the
  // fields to merge, or null to leave the row alone.
  const patchOfficialTimeDays = useCallback((patchRow) => {
    const apply = (rows) => rows.map((r) => {
      const patch = patchRow(r);
      return patch ? { ...r, ...patch } : r;
    });
    setRecords(apply); setSavedRecords(apply);
    setFullRecords(apply); setSavedFullRecords(apply);
    recordsCacheRef.current.clear(); fullCacheRef.current.clear();
    setLoadedTabs((prev) => { const s = new Set(prev); s.delete(activeTabRef.current === 'records' ? 'fullMonth' : 'records'); return s; });
  }, []);

  const handleScheduleOverrideSaved = useCallback((overrides) => {
    const byDate = new Map((overrides || []).map((o) => [String(o.date).slice(0, 10), o]));
    patchOfficialTimeDays((r) => {
      const o = byDate.get(String(r.date || '').slice(0, 10));
      if (!o) return null;
      const orig = r.officialTimeOverride;
      const hasBreak = o.officialBreaktimeIN && o.officialBreaktimeOUT;
      return {
        officialTimeIN: o.officialTimeIN,
        officialTimeOUT: o.officialTimeOUT,
        ...(hasBreak ? { officialBreaktimeIN: o.officialBreaktimeIN, officialBreaktimeOUT: o.officialBreaktimeOUT } : {}),
        officialTimeOverride: {
          id: o.id,
          reason: o.reason,
          originalOfficialTimeIN: orig ? orig.originalOfficialTimeIN : (r.officialTimeIN ?? null),
          originalOfficialTimeOUT: orig ? orig.originalOfficialTimeOUT : (r.officialTimeOUT ?? null),
          originalOfficialBreaktimeIN: orig ? orig.originalOfficialBreaktimeIN : (r.officialBreaktimeIN ?? null),
          originalOfficialBreaktimeOUT: orig ? orig.originalOfficialBreaktimeOUT : (r.officialBreaktimeOUT ?? null),
        },
      };
    });
    showSnackbar('Schedule override saved. Close this panel to refresh the DTR computation.', 'success');
  }, [patchOfficialTimeDays]);

  const handleScheduleOverrideRemoved = useCallback((record) => {
    const day = String(record.date || '').slice(0, 10);
    patchOfficialTimeDays((r) => {
      if (String(r.date || '').slice(0, 10) !== day || !r.officialTimeOverride) return null;
      const o = r.officialTimeOverride;
      return {
        officialTimeIN: o.originalOfficialTimeIN,
        officialTimeOUT: o.originalOfficialTimeOUT,
        officialBreaktimeIN: o.originalOfficialBreaktimeIN,
        officialBreaktimeOUT: o.originalOfficialBreaktimeOUT,
        officialTimeOverride: null,
      };
    });
    showSnackbar('Schedule override removed. Close this panel to refresh the DTR computation.', 'success');
  }, [patchOfficialTimeDays]);

  // ── Unsaved rows (save bar) + Discard ─────────────────────────────────────
  const recordsUnsaved = useMemo(
    () => records.filter((r, i) => isDirty(r, savedRecords[i])).length,
    [records, savedRecords],
  );
  const fullUnsaved = useMemo(
    () => fullRecords.filter((r, i) => (r.isNew ? hasAnyTime(r) : isDirty(r, savedFullRecords[i]))).length,
    [fullRecords, savedFullRecords],
  );

  /** Put the active tab back to its last saved state, including unsaved Fill Schd. rows. */
  const handleDiscardChanges = useCallback(() => {
    const resetFillMap = (prev, dirtyRows, keyOf) => {
      const next = new Map(prev);
      dirtyRows.forEach((saved) => {
        const key = keyOf(saved);
        if (saved?.autofill_remarks) next.set(key, { remarks: saved.autofill_remarks, originalValues: {} });
        else next.delete(key);
      });
      return next;
    };
    if (activeTab === 'records') {
      const dirtySaved = records.map((r, i) => (isDirty(r, savedRecords[i]) ? savedRecords[i] : null)).filter(Boolean);
      setRecords(deepClone(savedRecords));
      setAutoFilledRecordsRows((prev) => resetFillMap(prev, dirtySaved, (s) => `${s.personID}-${s.date}`));
    } else {
      const dirtySaved = fullRecords
        .map((r, i) => ((r.isNew ? hasAnyTime(r) : isDirty(r, savedFullRecords[i])) ? savedFullRecords[i] : null))
        .filter(Boolean);
      setFullRecords(deepClone(savedFullRecords));
      setAutoFilledFullRows((prev) => resetFillMap(prev, dirtySaved, (s) => s.date));
      setSelectedFullMonthDates(new Set());
    }
    setActiveRowKey(null);
  }, [activeTab, records, savedRecords, fullRecords, savedFullRecords]);

  const handleToggleFullMonthSelect = useCallback((date) => {
    setSelectedFullMonthDates((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  }, []);

  const handleSelectAllFillableFullMonth = useCallback(() => {
    setSelectedFullMonthDates((prev) => {
      const allSelected =
        fillableFullMonthDates.length > 0 &&
        fillableFullMonthDates.every((d) => prev.has(d));
      return allSelected ? new Set() : new Set(fillableFullMonthDates);
    });
  }, [fillableFullMonthDates]);

  const handleBulkAutoFillClickFull = useCallback(() => {
    const dates = fillableFullMonthDates.filter((d) => selectedFullMonthDates.has(d));
    if (!dates.length) {
      showSnackbar('Select at least one day.', 'warning');
      return;
    }
    setPendingAutoFill({ tab: 'fullMonth', bulk: true, dates });
    setPendingAutoFillDate(dates.length === 1 ? dates[0] : `${dates[0]} … ${dates[dates.length - 1]}`);
    setPendingIsNew(false);
    setPendingAutoFillBulkCount(dates.length);
    setRemarksDialogOpen(true);
  }, [fillableFullMonthDates, selectedFullMonthDates, showSnackbar]);

  const handleClearSelectedTimesFull = useCallback(() => {
    const dates = [...selectedFullMonthDates];
    if (!dates.length) {
      showSnackbar('Select at least one day to clear.', 'warning');
      return;
    }
    setFullRecords((prev) =>
      prev.map((row) => {
        if (!selectedFullMonthDates.has(row.date)) return row;
        return {
          ...row,
          timeIN: '',
          breaktimeIN: '',
          breaktimeOUT: '',
          timeOUT: '',
        };
      }),
    );
    // Drop auto-fill markers for cleared rows so UI reflects empty times
    setAutoFilledFullRows((prev) => {
      if (!prev?.size) return prev;
      const next = new Map(prev);
      dates.forEach((date) => next.delete(date));
      return next;
    });
    showSnackbar(
      `Cleared Time IN / Break / Time OUT on ${dates.length} selected day${dates.length === 1 ? '' : 's'}.`,
      'info',
    );
  }, [selectedFullMonthDates, showSnackbar]);

  const handleAutoFillConfirm = useCallback((remarks) => {
    setRemarksDialogOpen(false);
    if (!pendingAutoFill) return;
    const { index, tab, bulk, dates } = pendingAutoFill;

    if (tab === 'records') {
      const record = records[index]; if (!record) return;
      const originalValues = {};
      EDITABLE_FIELDS.forEach((f) => { originalValues[f] = record[f] || ''; });
      const updated = [...records];
      const filled = { ...record };
      filled.timeIN       = record.officialTimeIN      || '';
      filled.breaktimeIN  = record.officialBreaktimeIN  || '';
      filled.breaktimeOUT = record.officialBreaktimeOUT || '';
      filled.timeOUT      = record.officialTimeOUT      || '';
      updated[index] = filled;
      setRecords(updated);
      const key = `${record.personID}-${record.date}`;
      setAutoFilledRecordsRows((prev) => new Map([...prev, [key, { remarks, originalValues }]]));
    } else if (bulk && Array.isArray(dates) && dates.length > 0) {
      const updated = [...fullRecords];
      let filledCount = 0;
      const filledDates = [];
      dates.forEach((date) => {
        const rowIndex = updated.findIndex((r) => r.date === date);
        if (rowIndex === -1) return;
        const record = updated[rowIndex];
        const originalValues = {};
        EDITABLE_FIELDS.forEach((f) => { originalValues[f] = record[f] || ''; });
        updated[rowIndex] = {
          ...record,
          timeIN: record.officialTimeIN || '',
          breaktimeIN: record.officialBreaktimeIN || '',
          breaktimeOUT: record.officialBreaktimeOUT || '',
          timeOUT: record.officialTimeOUT || '',
        };
        filledDates.push({ date, originalValues });
        filledCount += 1;
      });
      setFullRecords(updated);
      setAutoFilledFullRows((prev) => {
        const next = new Map(prev);
        filledDates.forEach(({ date, originalValues }) => {
          next.set(date, { remarks, originalValues });
        });
        return next;
      });
      setSelectedFullMonthDates(new Set());
      if (filledCount === 0) showSnackbar('No rows were auto-filled.', 'warning');
    } else {
      const record = fullRecords[index]; if (!record) return;
      const originalValues = {};
      EDITABLE_FIELDS.forEach((f) => { originalValues[f] = record[f] || ''; });
      const updated = [...fullRecords];
      const filled = { ...record };
      filled.timeIN       = record.officialTimeIN      || '';
      filled.breaktimeIN  = record.officialBreaktimeIN  || '';
      filled.breaktimeOUT = record.officialBreaktimeOUT || '';
      filled.timeOUT      = record.officialTimeOUT      || '';
      updated[index] = filled;
      setFullRecords(updated);
      setAutoFilledFullRows((prev) => new Map([...prev, [record.date, { remarks, originalValues }]]));
    }
    setPendingAutoFill(null);
    setPendingAutoFillBulkCount(0);
  }, [pendingAutoFill, records, fullRecords, showSnackbar]);

  const handleMonthClick = (monthIndex) => {
    const start = new Date(Date.UTC(selectedYear, monthIndex, 1));
    const end = new Date(Date.UTC(selectedYear, monthIndex + 1, 0));
    setStartDate(start.toISOString().substring(0, 10));
    setEndDate(end.toISOString().substring(0, 10));
    setSelectedMonth(monthIndex); setQuickDatePreset('');
  };

  const handleQuickDatePresetChange = (value) => {
    setQuickDatePreset(value); if (!value) return;
    const setRange = (start, end) => { setStartDate(start); setEndDate(end); setSelectedMonth(null); };
    switch (value) {
      case 'today': setRange(formattedToday, formattedToday); break;
      case 'yesterday': { const y = new Date(today); y.setDate(y.getDate() - 1); const s = y.toISOString().substring(0, 10); setRange(s, s); break; }
      case 'last7': { const d = new Date(today); d.setDate(d.getDate() - 7); setRange(d.toISOString().substring(0, 10), formattedToday); break; }
      case 'last15': { const d = new Date(today); d.setDate(d.getDate() - 15); setRange(d.toISOString().substring(0, 10), formattedToday); break; }
      case 'last30': { const d = new Date(today); d.setMonth(d.getMonth() - 1); setRange(d.toISOString().substring(0, 10), formattedToday); break; }
      default: break;
    }
  };

  const handleClearFilters = () => {
    setPersonID(''); setSelectedEmployee(null); setStartDate(''); setEndDate('');
    setRecords([]); setSavedRecords([]); setEverModifiedFields(new Set()); setModifiedRowKeys(new Set());
    setFullRecords([]); setSavedFullRecords([]); setFullEverModified(new Set()); setFullModifiedRowKeys(new Set());
    setBaselineRecordsMap(new Map()); setBaselineFullMap(new Map());
    setError(''); setSuccess(''); setSelectedMonth(null); setQuickDatePreset('');
    setLoadedTabs(new Set()); setRecordsVisibleCount(INITIAL_VISIBLE_ROWS); setFullVisibleCount(INITIAL_VISIBLE_ROWS);
    setSubmittedID(''); setHasSearched(false); setLoading(false);
    setAutoFilledRecordsRows(new Map()); setAutoFilledFullRows(new Map()); setActiveRowKey(null);
    setSelectedFullMonthDates(new Set());
    recordsCacheRef.current.clear(); fullCacheRef.current.clear();
    recordsControllerRef.current?.abort(); fullControllerRef.current?.abort();
  };

  const recordsCount = records.length;
  const fullDaysCount = fullRecords.length;
  const missingCount = fullRecords.filter((r) => r.isNew).length;

  const displayEmployee = useMemo(() => {
    if (selectedEmployee) return toProfileEmployee(selectedEmployee);
    const id = String(submittedID || personID || '').trim();
    if (!id) return null;
    return { employeeNumber: id, name: '' };
  }, [selectedEmployee, submittedID, personID]);

  if (pageLoading || accessLoading) return <AttendanceSearchWireframe />;
  if (hasAccess === false)
    return <AccessDenied title="Access Denied" message="You do not have permission to access Attendance Modification. Contact your administrator to request access." returnPath="/admin-home" returnButtonText="Return to Home" />;

  // ─── Left sidebar panel ────────────────────────────────────────────────
  const renderLeftPanel = () => {
    const onCustomDate = (setter) => (e) => { setter(e.target.value); setQuickDatePreset(''); setSelectedMonth(null); };
    return (
      <Box sx={filterPanelScrollSx}>
        <AttendanceEmployeeSearchSection selected={Boolean(selectedEmployee)}>
          <AttendanceEmployeeSearchField
            searchApi="remittance"
            browseOnFocus
            selectedEmployee={selectedEmployee}
            value={personID}
            onSelect={(emp) => {
              const resolvedEmployeeId = getEmployeeIdentifier(emp);
              setSelectedEmployee(toProfileEmployee(emp));
              setPersonID(resolvedEmployeeId);
            }}
            onClear={() => { setSelectedEmployee(null); setPersonID(''); }}
            deptMap={departmentAssignmentsMap}
            empCatMap={empCatMap}
            sexMap={sexMap}
          />
        </AttendanceEmployeeSearchSection>
        {displayEmployee && (
          <Box sx={{ mb: 1.25 }}>
            <EmployeeProfileCard
              employee={displayEmployee}
              deptMap={departmentAssignmentsMap}
              empCatMap={empCatMap}
              sexMap={sexMap}
              loading={loading}
            />
          </Box>
        )}

        <AttendanceFilterDateControls
          selectedYear={selectedYear}
          onYearChange={(e) => {
            setSelectedYear(parseInt(e.target.value));
            setSelectedMonth(null);
          }}
          yearOptions={yearOptions}
          selectedMonth={selectedMonth}
          onMonthClick={handleMonthClick}
          onMonthClear={() => { setSelectedMonth(null); setStartDate(''); setEndDate(''); }}
          onQuickDate={handleQuickDatePresetChange}
          quickValue={quickDatePreset}
          months={months}
        />

        <AttendanceFilterSummaryBox
          title="Summary"
          primary={loading ? 'Loading…' : hasSearched ? `${recordsCount} records` : 'No data loaded'}
          secondary={startDate && endDate ? `${startDate} → ${endDate}` : 'Select a period'}
        />
        {hasSearched && fullDaysCount > 0 && activeTab === 'fullMonth' && (
          <Typography sx={{ fontSize: '0.68rem', fontWeight: 600, color: missingCount > 0 ? '#b45309' : '#2e7d32', mt: 0.75, fontFamily: T.font }}>
            {missingCount > 0 ? `${missingCount} missing days` : 'All days accounted for'}
          </Typography>
        )}
        {hasSearched && (recordsCount > 0 || fullDaysCount > 0) && (
          <Box sx={{ mt: 1.5 }}>
            <AttendanceFilterSectionLabel icon={CalendarToday}>Custom Range</AttendanceFilterSectionLabel>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.58rem', fontWeight: 700, color: alpha(T.accent, 0.55), mb: 0.4, fontFamily: T.font, letterSpacing: '0.06em', textTransform: 'uppercase' }}>From</Typography>
                <AttendanceFilterDateInput value={startDate} onChange={onCustomDate(setStartDate)} />
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.58rem', fontWeight: 700, color: alpha(T.accent, 0.55), mb: 0.4, fontFamily: T.font, letterSpacing: '0.06em', textTransform: 'uppercase' }}>To</Typography>
                <AttendanceFilterDateInput value={endDate} onChange={onCustomDate(setEndDate)} />
              </Box>
            </Box>
          </Box>
        )}
      </Box>
    );
  };

  // ─── Right panel content ───────────────────────────────────────────────
  const renderRightPanel = () => {
    if (!hasSearched || !submittedID || !startDate || !endDate) {
      return (
        <EmptyState
          icon={Person}
          title="Select an Employee & Period"
          subtitle="Choose an employee, then pick a month or date range from the left panel."
        />
      );
    }

    const isRecordsTab = activeTab === 'records';
    const columns = ['DATE', 'STATUS', 'TIME IN', 'BREAK IN', 'BREAK OUT', 'TIME OUT', 'FILL', 'REMARKS'];
    const rangeLabel = `${fmtRangeDate(startDate)} – ${fmtRangeDate(endDate)}`;
    const hasSelection = !isRecordsTab && selectedFullMonthDates.size > 0;
    const loadMoreBtn = (remaining, onClick) => (
      <Box sx={{ px: 2.5, py: 1, display: 'flex', justifyContent: 'center' }}>
        <AccentButton variant="outlined" size="small" onClick={onClick} sx={accentOutlinedSx}>
          Show more ({remaining} remaining)
        </AccentButton>
      </Box>
    );

    const legendHelp = isRecordsTab ? (
      <LegendHelp
        items={[
          { color: T.accent, label: 'Unsaved edits (also on hover)' },
        ]}
        help={(
          <>
            Type the digits of a time and click AM/PM to switch.<br />
            <b>Fill Schd.</b> copies the official schedule into the row.<br />
            <b>Fill Leave</b> files the day as HR-approved leave.<br />
            <b>Fill Break</b> adds a 12:00–1:00 PM break.<br />
            &ldquo;was:&rdquo; shows the value before your edit.
          </>
        )}
      />
    ) : (
      <LegendHelp
        items={[
          { color: '#f59e0b', label: 'No record' },
          { color: T.accent, label: 'Unsaved edits (also on hover)' },
        ]}
        help={(
          <>
            Tick days, then <b>Fill schedule</b> to copy the official time into all of them (e.g. PVP / leave with pay).<br />
            <b>Clear times</b> empties the times on the ticked days.<br />
            Each row also has <b>Fill Schd.</b>, <b>Fill Leave</b> and <b>Fill Break</b>.
          </>
        )}
      />
    );

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden', bgcolor: T.panelBg }}>
        {/* ── Pill switch + DTR shortcut ── */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, pt: 2, flexShrink: 0, minWidth: 0, flexWrap: 'wrap' }}>
          <SegmentedTabs
            value={activeTab}
            onChange={handleTabSwitch}
            options={[
              { value: 'records', label: 'Device Records', count: recordsCount > 0 ? recordsCount : null },
              { value: 'fullMonth', label: 'Full Month', count: fullDaysCount > 0 ? fullDaysCount : null },
            ]}
          />
          {!embedded && (
            <AccentButton
              variant="contained"
              size="small"
              startIcon={<AccessTime sx={{ fontSize: '14px !important' }} />}
              onClick={handleGoToOverallDTR}
              disabled={!personID || !startDate || !endDate}
              sx={{ ...accentContainedSx, ml: 'auto' }}
            >
              Go to DTR Overall
            </AccentButton>
          )}
        </Box>

        {/* ── Title row (or bulk-selection bar on Full Month) ── */}
        <Box sx={{ mx: 2, mt: 1.5, mb: 1, ...(hasSelection ? { px: 1.75, py: 1, borderRadius: '12px', bgcolor: alpha(T.accent, 0.09) } : {}), flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', transition: 'background-color 0.2s' }}>
          {hasSelection ? (
            <>
              <Checkbox
                size="small"
                checked
                indeterminate={!allFillableSelected}
                onChange={() => setSelectedFullMonthDates(new Set())}
                sx={{ p: 0, color: T.accent, '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: T.accent } }}
              />
              <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: T.accent, fontFamily: T.font }}>
                {selectedFullMonthDates.size} {selectedFullMonthDates.size === 1 ? 'day' : 'days'} selected
              </Typography>
              <Box sx={{ ml: 'auto', display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                <AccentButton variant="text" size="small" onClick={() => setSelectedFullMonthDates(new Set())} sx={{ color: T.muted, '&:hover': { bgcolor: T.accentFaint } }}>
                  Deselect
                </AccentButton>
                <AccentButton
                  variant="outlined"
                  size="small"
                  startIcon={<Clear sx={{ fontSize: '14px !important' }} />}
                  onClick={handleClearSelectedTimesFull}
                  sx={{ color: '#b71c1c', borderColor: alpha('#b71c1c', 0.35), bgcolor: '#fff', '&:hover': { bgcolor: alpha('#b71c1c', 0.05), borderColor: '#b71c1c' } }}
                >
                  Clear times
                </AccentButton>
                <AccentButton
                  variant="contained"
                  size="small"
                  startIcon={<EventAvailable sx={{ fontSize: '14px !important' }} />}
                  onClick={handleBulkAutoFillClickFull}
                  disabled={selectedFillableCount === 0}
                  sx={accentContainedSx}
                >
                  Fill schedule ({selectedFillableCount})
                </AccentButton>
              </Box>
            </>
          ) : (
            <>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, color: T.title, fontFamily: T.font, lineHeight: 1.25 }}>
                  {isRecordsTab ? 'Days with device punches' : 'Every day in the period'}
                </Typography>
                <Typography noWrap sx={{ fontSize: '0.72rem', fontWeight: 600, color: T.accentMid, fontFamily: T.font }}>{rangeLabel}</Typography>
              </Box>
              <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1 }}>
                {!isRecordsTab && fullDaysCount > 0 && (
                  <>
                    <RowStatusPill icon={CheckCircle} label={`${fullDaysCount - missingCount} with record`} color="#1b5e20" bg={alpha('#2e7d32', 0.12)} />
                    {missingCount > 0 && (
                      <RowStatusPill icon={InfoOutlined} label={`${missingCount} no record`} color="#92400e" bg={alpha('#f59e0b', 0.16)} />
                    )}
                  </>
                )}
                {legendHelp}
              </Box>
            </>
          )}
        </Box>

        {/* ── Device Records ── */}
        {isRecordsTab && (
          <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
            <Box ref={resultsRef} sx={{ flexGrow: 1, flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', overflowX: 'auto', ...scrollbarSx }}>
              {recordsCount > 0 && (
                <TableHeaderRow grid={RECORDS_ROW_GRID}>
                  {columns.map((col) => <HeaderLabel key={col}>{col}</HeaderLabel>)}
                </TableHeaderRow>
              )}
              {recordsCount === 0 && !loading ? (
                <EmptyState
                  icon={EventNote}
                  title="No device records"
                  subtitle="This employee has no punches in the selected period. Open Full Month to add the missing days."
                  action={(
                    <AccentButton variant="outlined" size="small" startIcon={<EventNote sx={{ fontSize: '14px !important' }} />} onClick={() => handleTabSwitch('fullMonth')} sx={accentOutlinedSx}>
                      Open Full Month
                    </AccentButton>
                  )}
                />
              ) : (
                visibleRecords.map((record, index) => (
                  <RecordsRow
                    key={`${record.personID}-${record.date}-${index}`}
                    record={record}
                    savedRecord={savedRecords[index]}
                    baselineRecord={baselineRecordsMap.get(`${record.personID}-${record.date}`)}
                    index={index}
                    everModifiedFields={everModifiedFields}
                    onFieldChange={handleInputChange}
                    autoFilledRows={autoFilledRecordsRows}
                    onAutoFill={handleAutoFillClickRecords}
                    onFillBreak={handleFillBreakRecords}
                    onFillLeave={handleFillLeaveRecords}
                    onViewLeaveFill={handleViewLeaveFillRecords}
                    onScheduleOverride={handleScheduleOverride}
                    active={activeRowKey === `${record.personID}-${record.date}`}
                    onActivate={setActiveRowKey}
                  />
                ))
              )}
              {records.length > recordsVisibleCount &&
                loadMoreBtn(records.length - recordsVisibleCount, () => setRecordsVisibleCount((p) => Math.min(records.length, p + VISIBLE_ROWS_STEP)))}
            </Box>
            {recordsCount > 0 && (
              <SaveBar
                summary={`${recordsCount} ${recordsCount === 1 ? 'record' : 'records'}`}
                unsaved={recordsUnsaved}
                onDiscard={handleDiscardChanges}
                onSave={() => setAuthDialogOpen(true)}
                disabled={loading}
              />
            )}
          </Box>
        )}

        {/* ── Full Month ── */}
        {!isRecordsTab && (
          <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
            <Box ref={fullResultsRef} sx={{ flexGrow: 1, flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', overflowX: 'auto', ...scrollbarSx }}>
              {fullDaysCount > 0 && (
                <TableHeaderRow grid={FULL_MONTH_ROW_GRID}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Tooltip title="Select all days that can be filled" placement="top">
                      <span>
                        <Checkbox
                          size="small"
                          checked={allFillableSelected}
                          indeterminate={someFillableSelected}
                          disabled={fillableFullMonthDates.length === 0}
                          onChange={handleSelectAllFillableFullMonth}
                          sx={{ p: 0, color: alpha(T.accent, 0.35), '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: T.accent } }}
                        />
                      </span>
                    </Tooltip>
                  </Box>
                  {columns.map((col) => <HeaderLabel key={col}>{col}</HeaderLabel>)}
                </TableHeaderRow>
              )}
              {fullDaysCount === 0 && !loading ? (
                <EmptyState
                  icon={EventNote}
                  title="Full month not loaded yet"
                  subtitle="Load every day of the period, including days without a record."
                  action={(
                    <AccentButton variant="contained" size="small" onClick={() => fetchFullRecords(true, { force: true, auditView: true })} sx={accentContainedSx}>
                      Load full month
                    </AccentButton>
                  )}
                />
              ) : (
                visibleFullRecords.map((record, index) => (
                  <FullMonthRow
                    key={`${record.date}-${index}`}
                    record={record}
                    savedRow={savedFullRecords[index]}
                    baselineRow={baselineFullMap.get(record.date)}
                    index={index}
                    fullEverModified={fullEverModified}
                    onFieldChange={handleFullInputChange}
                    autoFilledRows={autoFilledFullRows}
                    onAutoFill={handleAutoFillClickFull}
                    onFillBreak={handleFillBreakFull}
                    selected={selectedFullMonthDates.has(record.date)}
                    onToggleSelect={handleToggleFullMonthSelect}
                    canSelectForFill={canFullMonthAutoFill(record, autoFilledFullRows)}
                    onFillLeave={handleFillLeaveFull}
                    onViewLeaveFill={handleViewLeaveFillFull}
                    onScheduleOverride={handleScheduleOverride}
                    active={activeRowKey === record.date}
                    onActivate={setActiveRowKey}
                  />
                ))
              )}
              {fullRecords.length > fullVisibleCount &&
                loadMoreBtn(fullRecords.length - fullVisibleCount, () => setFullVisibleCount((p) => Math.min(fullRecords.length, p + VISIBLE_ROWS_STEP)))}
            </Box>

            {fullDaysCount > 0 && (
              <SaveBar
                summary={`${fullDaysCount} ${fullDaysCount === 1 ? 'day' : 'days'}`}
                unsaved={fullUnsaved}
                onDiscard={handleDiscardChanges}
                onSave={() => setAuthDialogOpen(true)}
                disabled={loading}
              />
            )}
          </Box>
        )}
      </Box>
    );
  };

  // ─── Render ────────────────────────────────────────────────────────────
  const root = (
      <Box
        sx={{
          fontFamily: T.font,
          ...(embedded
            ? {
                height: '100%',
                width: '100%',
                minWidth: 0,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                bgcolor: '#f7f8fa',
              }
            : {}),
        }}
      >
        <style>{shimmerKf}</style>

        <RemarksDialog
          open={remarksDialogOpen}
          onClose={() => {
            setRemarksDialogOpen(false);
            setPendingAutoFill(null);
            setPendingAutoFillBulkCount(0);
            setActiveRowKey(null);
          }}
          onConfirm={handleAutoFillConfirm}
          date={pendingAutoFillDate}
          isNew={pendingIsNew}
          bulkCount={pendingAutoFillBulkCount}
        />

        <AttendanceLeaveFill
          target={leaveFillTarget}
          onClose={() => { setLeaveFillTarget(null); setActiveRowKey(null); }}
          onFilled={handleLeaveFilled}
          onVoided={handleLeaveFillVoided}
        />

        <AttendanceScheduleOverride
          target={scheduleOverrideTarget}
          onClose={() => { setScheduleOverrideTarget(null); setActiveRowKey(null); }}
          onSaved={handleScheduleOverrideSaved}
          onRemoved={handleScheduleOverrideRemoved}
        />

        <AuthorizationDialog
          open={authDialogOpen}
          onClose={() => setAuthDialogOpen(false)}
          onConfirm={activeTab === 'records' ? saveAll : saveFullMonth}
          records={activeTab === 'records' ? records : fullRecords}
          savedRecords={activeTab === 'records' ? savedRecords : savedFullRecords}
          isFullMonth={activeTab === 'fullMonth'}
          autoFilledRowKeys={activeTab === 'records' ? autoFilledRecordsRows : autoFilledFullRows}
          isFullMonthTab={activeTab === 'fullMonth'}
        />

        <Snackbar open={snackbar.open} autoHideDuration={4000} onClose={handleCloseSnackbar} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
          <Alert onClose={handleCloseSnackbar} severity={snackbar.severity} variant="filled"
            sx={{ width: '100%', fontWeight: 600, fontFamily: T.font, backgroundColor: snackbar.severity === 'success' ? '#4caf50' : undefined, color: snackbar.severity === 'success' ? '#ffffff' : undefined, '& .MuiAlert-icon': { color: snackbar.severity === 'success' ? '#ffffff' : undefined } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <span>{snackbar.message}</span>
            </Box>
          </Alert>
        </Snackbar>

        <LoadingOverlay open={loading} message={activeTab === 'fullMonth' ? 'Loading full month attendance…' : 'Loading attendance records…'} />

        <Box
          sx={
            embedded
              ? {
                  height: '100%',
                  width: '100%',
                  maxWidth: '100%',
                  p: 1.75,
                  boxSizing: 'border-box',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  minHeight: 0,
                }
              : ATTENDANCE_COMPACT_PAGE_SX
          }
        >
          {/* Page Header */}
          {embedded ? (
            <Box
              sx={{
                flexShrink: 0,
                mb: 1.25,
                px: 1.75,
                py: 1.1,
                borderRadius: '10px',
                border: `1px solid ${T.accentBorder}`,
                background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                minWidth: 0,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                <Edit sx={{ fontSize: 20, color: T.accent, flexShrink: 0 }} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.95rem', fontWeight: 900, color: T.accent, lineHeight: 1.15, fontFamily: T.font }}>
                    Attendance Modification
                  </Typography>
                  <Typography noWrap sx={{ fontSize: '0.68rem', color: T.accentMid, fontWeight: 600, fontFamily: T.font }}>
                    Edit records without leaving DTR
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
                <Tooltip title="Reload from the server">
                  <span>
                    <IconButton
                      onClick={handleRefresh}
                      disabled={!personID || !startDate || !endDate}
                      sx={iconBtnSx}
                    >
                      <Refresh sx={{ fontSize: 18 }} />
                    </IconButton>
                  </span>
                </Tooltip>
                {typeof onClose === 'function' && (
                  <Tooltip title="Close panel">
                    <IconButton
                      onClick={onClose}
                      aria-label="Close modification panel"
                      sx={{
                        color: '#fff',
                        bgcolor: T.accent,
                        width: 34,
                        borderRadius: '10px',
                        height: 34,
                        border: `1px solid ${T.accentDark}`,
                        boxShadow: `0 2px 6px ${alpha(T.accent, 0.35)}`,
                        '&:hover': {
                          bgcolor: T.accentDark,
                          boxShadow: `0 3px 10px ${alpha(T.accent, 0.45)}`,
                        },
                      }}
                    >
                      <Close sx={{ fontSize: 18 }} />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            </Box>
          ) : (
          <SectionCard sx={{ mb: 2, flexShrink: 0 }}>
            <Box
              sx={{
                px: 4,
                py: 3,
                background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                position: 'relative',
                overflow: 'hidden',
                gap: 1.5,
              }}
            >
              <Box sx={{ position: 'absolute', top: -50, right: -50, width: 200, height: 200, borderRadius: '50%', background: 'radial-gradient(circle,rgba(109,35,35,0.10) 0%,transparent 70%)' }} />
              <Box sx={{ position: 'absolute', bottom: -30, left: '30%', width: 150, height: 150, borderRadius: '50%', background: 'radial-gradient(circle,rgba(109,35,35,0.07) 0%,transparent 70%)' }} />
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, position: 'relative', zIndex: 1, minWidth: 0 }}>
                <Edit sx={{ fontSize: 32, color: T.accent, flexShrink: 0 }} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '1.25rem', fontWeight: 900, color: T.accent, lineHeight: 1.2, mb: 0.3, fontFamily: T.font }}>
                    Attendance Modification
                  </Typography>
                  <Typography sx={{ fontSize: '0.82rem', color: T.accentMid, fontWeight: 700, opacity: 0.9, fontFamily: T.font }}>
                    Administrative Panel - Correct times, fill schedules and file leave
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, position: 'relative', zIndex: 1, flexShrink: 0 }}>
                <Box sx={workflowNavSx}>
                <AttendanceWorkflowNav
                  inline
                  prevStep={prevStep}
                  nextStep={nextStep}
                  onPrevious={goPrevious}
                  onNext={goNext}
                />
                </Box>
                <AccentButton
                  variant="contained"
                  size="small"
                  startIcon={<EditCalendarIcon sx={{ fontSize: '14px !important' }} />}
                  onClick={() => navigate('/attendance-adjustment-reports')}
                  sx={accentContainedSx}
                >
                  Adjustment Report
                </AccentButton>
                <Tooltip title="Reload from the server">
                  <span>
                    <IconButton
                      onClick={handleRefresh}
                      disabled={!personID || !startDate || !endDate}
                      sx={iconBtnSx}
                    >
                      <Refresh sx={{ fontSize: 18 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            </Box>
          </SectionCard>
          )}

          <Collapse in={!!error}>
            <Alert severity="error" onClose={() => setError('')} sx={{ mb: 1.5, borderRadius: 2, fontSize: '0.82rem', fontFamily: T.font, flexShrink: 0 }}>{error}</Alert>
          </Collapse>
          <Collapse in={!!success}>
            <Alert severity="success" onClose={() => setSuccess('')} sx={{ mb: 1.5, borderRadius: 2, fontSize: '0.82rem', fontFamily: T.font, flexShrink: 0 }}>{success}</Alert>
          </Collapse>

          {embedded ? (
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                display: 'flex',
                flexDirection: { xs: 'column', md: 'row' },
                gap: 1.5,
                overflow: 'hidden',
              }}
            >
              <SectionCard
                sx={{
                  width: { xs: '100%', md: 300 },
                  flex: { xs: '0 0 auto', md: '0 0 300px' },
                  flexShrink: 0,
                  maxHeight: { xs: 240, md: '100%' },
                  height: { xs: 'auto', md: '100%' },
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                }}
              >
                <AttendanceFilterHeader />
                {renderLeftPanel()}
              </SectionCard>
              <SectionCard
                sx={{
                  flex: '1 1 0%',
                  minWidth: 0,
                  minHeight: 0,
                  height: { xs: 'auto', md: '100%' },
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                }}
              >
                {renderRightPanel()}
              </SectionCard>
            </Box>
          ) : (
            <Grid container spacing={2}>
              <Grid item xs={12} lg={3}>
                <SectionCard sx={filterSidebarCardSx}>
                  <AttendanceFilterHeader />
                  {renderLeftPanel()}
                </SectionCard>
              </Grid>
              <Grid item xs={12} lg={9}>
                <SectionCard sx={{ ...attendanceMainPanelHeightSx, display: 'flex', flexDirection: 'column' }}>
                  {renderRightPanel()}
                </SectionCard>
              </Grid>
            </Grid>
          )}
        </Box>

        {!embedded && (
          <Zoom in={showScrollTop}>
            <Fab size="small" sx={{ position: 'fixed', bottom: 24, right: 45, zIndex: 1000, bgcolor: T.accent, color: '#fff', '&:hover': { bgcolor: T.accentDark }, boxShadow: `0 4px 14px ${alpha(T.accent, 0.35)}` }} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
              <KeyboardArrowUp />
            </Fab>
          </Zoom>
        )}
      </Box>
  );

  if (embedded) return root;

  return (
    <Fade in timeout={400}>
      {root}
    </Fade>
  );
};

export default AttendanceSearch;