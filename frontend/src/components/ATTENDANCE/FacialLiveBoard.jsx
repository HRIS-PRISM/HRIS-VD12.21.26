import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Box,
  Typography,
  Button,
  IconButton,
  InputAdornment,
  TextField,
  Select,
  Popover,
  MenuItem,
  Tabs,
  Tab,
  Dialog,
  DialogTitle,
  DialogContent,
  Grow,
  alpha,
} from '@mui/material';
import { keyframes } from '@mui/material/styles';
import {
  SearchOutlined,
  FilterAltOff,
  EmojiEvents,
  TaskAlt,
  Schedule,
  PersonOff,
  EventBusy,
  Download,
  Sensors,
  Groups,
  Login,
  Logout,
  Business,
  Close,
  BarChart as BarChartIcon,
  Apartment,
  TableChart as TableChartIcon,
  History,
  KeyboardArrowDown,
  ChevronLeft,
  ChevronRight,
  CalendarMonthOutlined,
  AccessTime,
  SwapVert,
  FaceOutlined,
  Check as CheckIcon,
} from '@mui/icons-material';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  PieChart,
  Pie,
  Tooltip as RechartTooltip,
} from 'recharts';
import {
  downloadStyledExcel,
  excelTimestamp,
  excelExporterName,
} from '../../utils/styledExcelExport';
import { logDownloadAudit } from '../../utils/auditOutput';
import { getUserInfo } from '../../utils/auth';
import DepartmentAutocomplete from '../shared/DepartmentAutocomplete';

export const T = {
  accent: '#6d2323',
  accentMid: '#8b4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  divider: 'rgba(0,0,0,0.08)',
  green: '#2e7d32',
  red: '#c62828',
  orange: '#e65100',
  blue: '#1565c0',
  brown: '#795548',
  grey: '#cfcfcf',
  gold: '#b8860b',
};
// Same layered "floating" shadow as the HomeAdmin dashboard cards
const POPPINS = '"Poppins", sans-serif';
const CARD_SHADOW = ['0 1px 2px rgba(15,23,42,0.04)', '0 4px 12px rgba(15,23,42,0.06)', '0 14px 28px rgba(15,23,42,0.07)'].join(', ');

// Own text style so the label never inherits the bar's dimmed fill or highlight outline
const renderBarLabel = ({ x, y, width, value }) => (!value ? null : (
  <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={T.text} fillOpacity={1} stroke="none" style={{ fontFamily: POPPINS }}>
    {value}
  </text>
));

/** Friendly empty state for chart panels */
const ChartEmpty = ({ icon, title, text, height = 250 }) => (
  <Box sx={{ height, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 0.75, px: 3, textAlign: 'center' }}>
    <Box sx={{ width: 46, height: 46, borderRadius: '50%', bgcolor: alpha(T.accent, 0.07), color: T.accentMid, display: 'flex', alignItems: 'center', justifyContent: 'center', mb: 0.5 }}>
      {React.cloneElement(icon, { sx: { fontSize: 22 } })}
    </Box>
    <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: T.text }}>{title}</Typography>
    <Typography sx={{ fontSize: '0.72rem', color: T.faint, maxWidth: 240, lineHeight: 1.5 }}>{text}</Typography>
  </Box>
);

/** Shared chart tooltip card */
const ChartTip = ({ color, title, value, note }) => (
  <Box sx={{ px: 1.5, py: 1, borderRadius: '10px', bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, boxShadow: '0 8px 24px rgba(15,23,42,0.14)', fontFamily: POPPINS, minWidth: 130 }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.25 }}>
      <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color || T.accent }} />
      <Typography sx={{ fontSize: '0.72rem', fontWeight: 800, color: T.text }}>{title}</Typography>
    </Box>
    <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text }}>{value}</Typography>
    {note && <Typography sx={{ fontSize: '0.64rem', color: T.muted }}>{note}</Typography>}
  </Box>
);

const rise = keyframes`
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
`;

export const CUTOFF_MIN = 8 * 60; // 8:00 AM
// A Time In this far before the official time-in is flagged "For Review" (Off-Schedule Time-In)
const EARLY_CONFLICT_MIN = 120;

// AttendanceState → punch type (same mapping as the device attendance list)
const PUNCH_TYPES = [
  { state: 1, field: 'timeIn', label: 'Time In', tone: 'green', icon: Login, pick: 'min' },
  { state: 2, field: 'breakOut', label: 'Break Out', tone: 'orange', icon: Logout, pick: 'min' },
  { state: 3, field: 'breakIn', label: 'Break In', tone: 'orange', icon: Login, pick: 'min' },
  { state: 4, field: 'timeOut', label: 'Time Out', tone: 'red', icon: Logout, pick: 'max' },
  { state: 5, field: 'specialTimeIn', label: 'Special Time In', tone: 'blue', icon: Login, pick: 'min' },
  { state: 6, field: 'specialTimeOut', label: 'Special Time Out', tone: 'blue', icon: Logout, pick: 'max' },
];
const TYPE_BY_STATE = Object.fromEntries(PUNCH_TYPES.map((t) => [t.state, t]));
const TONE = {
  green: { fg: T.green, bg: '#e8f5e9' },
  red: { fg: T.red, bg: '#ffebee' },
  orange: { fg: T.orange, bg: '#fff3e0' },
  blue: { fg: T.blue, bg: '#e3f2fd' },
};

/** "08:15:23 AM" -> seconds since midnight (null when unparseable). */
const toSecs = (value) => {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (/pm/i.test(m[4])) h += 12;
  return h * 3600 + Number(m[2]) * 60 + Number(m[3] || 0);
};
const clock = (value) => String(value || '').replace(/^0/, '');
export const clockMin = (secs) => {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
/** 89 -> "1hr & 29mins", 120 -> "2hrs", 36 -> "36mins" */
export const minsLabel = (total) => {
  const mins = Math.max(0, Math.round(total));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hPart = h ? `${h}hr${h > 1 ? 's' : ''}` : '';
  const mPart = m || !h ? `${m}min${m === 1 ? '' : 's'}` : '';
  return [hPart, mPart].filter(Boolean).join(' & ');
};
const durationLabel = (secs) => {
  const mins = Math.floor(secs / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return [h && `${h} hr${h > 1 ? 's' : ''}`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
};
// "LASTNAME, FirstName, Middle" -> first + last initial; other formats -> first two words
const initials = (name) => {
  const text = String(name || '?');
  if (text.includes(',')) {
    const [last, first] = text.split(',').map((x) => x.trim());
    return `${(first || '?')[0]}${(last || '')[0] || ''}`.toUpperCase();
  }
  return text
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
};
const inputTimeToSecs = (v) => {
  const m = String(v || '').match(/^(\d{2}):(\d{2})$/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null;
};

const STATUS_META = [
  { key: 'onTime', label: 'On time', color: T.green },
  { key: 'late', label: 'Late', color: T.red },
  { key: 'onBreak', label: 'On break', color: T.orange },
  { key: 'special', label: 'Special / official', color: T.blue },
  { key: 'timedOut', label: 'Timed out', color: T.brown },
  { key: 'notIn', label: 'Not yet in', color: T.grey },
];

const DeptChip = ({ code }) =>
  code ? (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        px: 1,
        py: 0.15,
        borderRadius: 6,
        bgcolor: '#f1f1f1',
        border: '1px solid rgba(0,0,0,0.1)',
        color: '#444',
        fontSize: '0.68rem',
        fontWeight: 700,
        whiteSpace: 'nowrap',
      }}
    >
      <Business sx={{ fontSize: 11 }} />
      {code}
    </Box>
  ) : (
    <Typography component="span" sx={{ fontSize: '0.76rem', color: T.faint, fontStyle: 'italic' }}>
      Unassigned
    </Typography>
  );

const PunchPill = ({ type }) => {
  const tone = TONE[type.tone];
  const Icon = type.icon;
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        px: 1,
        py: 0.2,
        borderRadius: 6,
        fontSize: '0.68rem',
        fontWeight: 700,
        color: tone.fg,
        bgcolor: tone.bg,
        whiteSpace: 'nowrap',
      }}
    >
      <Icon sx={{ fontSize: 12 }} />
      {type.label}
    </Box>
  );
};

export const KpiTile = ({ icon, label, value, total, sub, accent, valueColor, progress }) => (
  <Box sx={{ flex: '1 1 0', minWidth: 150, px: 1.5, py: 1.1, borderRadius: '14px', border: `1px solid ${alpha(T.accent, 0.12)}`, boxShadow: CARD_SHADOW, bgcolor: '#fff' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.4 }}>
      <Box sx={{ width: 18, height: 18, borderRadius: '5px', bgcolor: alpha(accent, 0.1), color: accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {React.cloneElement(icon, { sx: { fontSize: 12 } })}
      </Box>
      <Typography sx={{ fontSize: '0.58rem', fontWeight: 800, letterSpacing: 0.7, color: T.muted, textTransform: 'uppercase' }}>{label}</Typography>
    </Box>
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75 }}>
      <Typography sx={{ fontSize: '1.15rem', fontWeight: 800, color: valueColor || T.text, lineHeight: 1.2 }}>{value}</Typography>
      {total != null && <Typography sx={{ fontSize: '0.7rem', color: T.muted, fontWeight: 600 }}>/ {total}</Typography>}
    </Box>
    <Typography noWrap sx={{ fontSize: '0.62rem', color: T.faint, mt: 0.1 }}>{sub}</Typography>
    {progress != null && (
      <Box sx={{ mt: 0.75, height: 2, borderRadius: 2, bgcolor: alpha(accent, 0.14) }}>
        <Box sx={{ height: '100%', width: `${Math.min(100, Math.max(0, progress))}%`, bgcolor: accent, borderRadius: 2 }} />
      </Box>
    )}
  </Box>
);

const Panel = ({ title, icon, hint, children, sx = {} }) => (
  <Box sx={{ borderRadius: '16px', border: `1px solid ${alpha(T.accent, 0.18)}`, boxShadow: CARD_SHADOW, bgcolor: '#fff', overflow: 'hidden', minWidth: 0, ...sx }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2, py: 1.5, borderBottom: `1px solid ${T.divider}`, flexShrink: 0 }}>
      <Box sx={{ width: 24, height: 24, borderRadius: '7px', bgcolor: T.accentFaint, color: T.accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {React.cloneElement(icon, { sx: { fontSize: 14 } })}
      </Box>
      <Typography sx={{ fontSize: '0.85rem', fontWeight: 800, color: T.text }}>{title}</Typography>
      {hint && <Typography sx={{ fontSize: '0.66rem', color: T.faint, ml: 'auto' }}>{hint}</Typography>}
    </Box>
    {children}
  </Box>
);


// Module-level so the picker's option list keeps a stable identity across the board's live refreshes
const UNASSIGNED_OPTION = [{ value: '__none__', label: 'Unassigned' }];

const FIELD_H = 38;
const menuPaperSx = {
  mt: 0.75,
  borderRadius: '14px',
  border: `1px solid ${T.accentBorder}`,
  boxShadow: '0 16px 40px rgba(15,23,42,0.16), 0 2px 8px rgba(15,23,42,0.06)',
  maxHeight: 320,
  '& .MuiList-root': { p: 0.75 },
  '& .MuiMenuItem-root': {
    fontFamily: POPPINS,
    fontSize: '0.8rem',
    fontWeight: 500,
    color: T.text,
    borderRadius: '9px',
    minHeight: 36,
    gap: 1,
    my: '1px',
    '&:hover': { bgcolor: T.accentFaint },
    '&.Mui-selected': { bgcolor: alpha(T.accent, 0.09), color: T.accent, fontWeight: 700 },
    '&.Mui-selected:hover': { bgcolor: alpha(T.accent, 0.13) },
  },
};

/** Pill-style dropdown: leading icon, tinted when a non-default value is chosen, custom menu. */
const FilterSelect = ({ icon: Icon, value, onChange, options, defaultValue = '', grow = false, minWidth = 130, compact = false, plain = false, title }) => {
  const active = !plain && String(value) !== String(defaultValue);
  const h = compact ? 30 : FIELD_H;
  return (
    <Select
      value={value}
      onChange={onChange}
      title={title}
      size="small"
      displayEmpty
      IconComponent={KeyboardArrowDown}
      MenuProps={{ PaperProps: { sx: menuPaperSx }, anchorOrigin: { vertical: 'bottom', horizontal: 'left' }, transformOrigin: { vertical: 'top', horizontal: 'left' } }}
      renderValue={(v) => options.find((o) => String(o.value) === String(v))?.label ?? ''}
      startAdornment={Icon ? <InputAdornment position="start" sx={{ mr: 0.75 }}><Icon sx={{ fontSize: compact ? 14 : 16, color: active ? T.accent : T.muted }} /></InputAdornment> : undefined}
      sx={{
        height: h,
        minWidth,
        flex: grow ? '1 1 170px' : '0 0 auto',
        borderRadius: '10px',
        bgcolor: active ? alpha(T.accent, 0.06) : '#fff',
        fontFamily: POPPINS,
        fontSize: compact ? '0.76rem' : '0.8rem',
        fontWeight: active ? 700 : 500,
        color: active ? T.accent : T.text,
        transition: 'all .18s',
        '& .MuiSelect-select': { py: 0, pl: Icon ? 0 : '14px', pr: '30px !important', display: 'flex', alignItems: 'center', height: `${h}px !important`, minHeight: 0, lineHeight: 1 },
        '& .MuiOutlinedInput-notchedOutline': { borderColor: active ? alpha(T.accent, 0.5) : T.accentBorder, borderWidth: 1 },
        '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: T.accent },
        '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: T.accent, borderWidth: 1.5 },
        '&.Mui-focused': { boxShadow: `0 0 0 3px ${alpha(T.accent, 0.1)}` },
        '& .MuiSelect-icon': { color: active ? T.accent : T.muted, fontSize: 20, right: 7, transition: 'transform .2s' },
        '& .MuiSelect-iconOpen': { transform: 'rotate(180deg)' },
        '& .MuiInputAdornment-root': { ml: 1.5 },
      }}
    >
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          <Box component="span" sx={{ flex: 1 }}>{o.label}</Box>
          {String(o.value) === String(value) && <CheckIcon sx={{ fontSize: 15 }} />}
        </MenuItem>
      ))}
    </Select>
  );
};

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Month picker: year header with arrows + a 3 x 4 month grid. "" means Today. */
const MonthPicker = ({ value, onChange, options }) => {
  const [anchor, setAnchor] = useState(null);
  const avail = useMemo(() => new Set(options.map((o) => o.value)), [options]);
  const years = useMemo(() => [...new Set(options.map((o) => o.value.slice(0, 4)))].sort(), [options]);
  const [year, setYear] = useState(null);
  const currentYear = year || (value ? value.slice(0, 4) : years[years.length - 1]);
  const idx = years.indexOf(currentYear);
  const active = Boolean(value);
  const label = value ? options.find((o) => o.value === value)?.label || value : 'Today';
  const currentMonth = options[0]?.value; // newest option is the current month

  const pick = (v) => {
    onChange(v);
    setAnchor(null);
  };

  return (
    <>
      <Box
        component="button"
        type="button"
        title="Month"
        onClick={(e) => {
          setYear(null);
          setAnchor(e.currentTarget);
        }}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          height: FIELD_H,
          minWidth: 150,
          pl: 1.5,
          pr: 1,
          borderRadius: '10px',
          cursor: 'pointer',
          fontFamily: POPPINS,
          fontSize: '0.8rem',
          fontWeight: active ? 700 : 500,
          color: active ? T.accent : T.text,
          bgcolor: active ? alpha(T.accent, 0.06) : '#fff',
          border: `1px solid ${anchor ? T.accent : active ? alpha(T.accent, 0.5) : T.accentBorder}`,
          boxShadow: anchor ? `0 0 0 3px ${alpha(T.accent, 0.1)}` : 'none',
          transition: 'all .18s',
          '&:hover': { borderColor: T.accent },
        }}
      >
        <CalendarMonthOutlined sx={{ fontSize: 16, color: active ? T.accent : T.muted }} />
        <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>{label}</Box>
        <KeyboardArrowDown sx={{ fontSize: 20, color: active ? T.accent : T.muted, transform: anchor ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
      </Box>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { mt: 0.75, width: 236, p: 1.5, borderRadius: '16px', border: `1px solid ${T.accentBorder}`, boxShadow: '0 16px 40px rgba(15,23,42,0.16), 0 2px 8px rgba(15,23,42,0.06)', '&, & *': { fontFamily: POPPINS } } } }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2.5, mb: 1.25 }}>
          <IconButton size="small" disabled={idx <= 0} onClick={() => setYear(years[idx - 1])} sx={{ color: T.accent, '&:disabled': { color: T.faint } }}>
            <ChevronLeft sx={{ fontSize: 20 }} />
          </IconButton>
          <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: T.text }}>{currentYear}</Typography>
          <IconButton size="small" disabled={idx < 0 || idx >= years.length - 1} onClick={() => setYear(years[idx + 1])} sx={{ color: T.accent, '&:disabled': { color: T.faint } }}>
            <ChevronRight sx={{ fontSize: 20 }} />
          </IconButton>
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0.75 }}>
          {MONTH_SHORT.map((name, i) => {
            const v = `${currentYear}-${String(i + 1).padStart(2, '0')}`;
            const enabled = avail.has(v);
            const selected = value === v;
            const isNow = v === currentMonth;
            return (
              <Box
                key={v}
                component="button"
                type="button"
                disabled={!enabled}
                onClick={() => pick(v)}
                sx={{
                  position: 'relative',
                  height: 38,
                  borderRadius: '10px',
                  border: `1px solid ${selected ? T.accent : enabled ? T.accentBorder : 'transparent'}`,
                  bgcolor: selected ? T.accent : enabled ? 'rgba(109,35,35,0.04)' : 'transparent',
                  color: selected ? '#fff' : enabled ? T.text : '#c9c9c9',
                  fontFamily: POPPINS,
                  fontSize: '0.8rem',
                  fontWeight: selected ? 700 : 600,
                  cursor: enabled ? 'pointer' : 'default',
                  transition: 'all .15s',
                  '&:hover': enabled && !selected ? { bgcolor: alpha(T.accent, 0.1), borderColor: T.accent } : {},
                }}
              >
                {name}
                {isNow && !selected && <Box component="span" sx={{ position: 'absolute', bottom: 4, left: '50%', transform: 'translateX(-50%)', width: 4, height: 4, borderRadius: '50%', bgcolor: T.accent }} />}
              </Box>
            );
          })}
        </Box>
        <Box
          component="button"
          type="button"
          onClick={() => pick('')}
          sx={{
            mt: 1.25,
            width: '100%',
            height: 34,
            borderRadius: '10px',
            cursor: 'pointer',
            fontFamily: POPPINS,
            fontSize: '0.78rem',
            fontWeight: 700,
            border: `1px solid ${T.accentBorder}`,
            bgcolor: !value ? alpha(T.accent, 0.08) : '#fff',
            color: T.accent,
            '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent },
          }}
        >
          Today
        </Box>
      </Popover>
    </>
  );
};

const pad2 = (n) => String(n).padStart(2, '0');
/** "HH:mm" (24h) -> { h: 1-12, m, ap } or null */
const parseHM = (v) => {
  const m = String(v || '').match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;
  const h24 = Number(m[1]);
  return { h: h24 % 12 || 12, m: Number(m[2]), ap: h24 < 12 ? 'AM' : 'PM' };
};
const buildHM = ({ h, m, ap }) => `${pad2((h % 12) + (ap === 'PM' ? 12 : 0))}:${pad2(m)}`;
const fmtHM = (v) => {
  const p = parseHM(v);
  return p ? `${p.h}:${pad2(p.m)} ${p.ap}` : '';
};

const chipSx = (selected) => ({
  height: 32,
  borderRadius: '9px',
  border: `1px solid ${selected ? T.accent : T.accentBorder}`,
  bgcolor: selected ? T.accent : '#fff',
  color: selected ? '#fff' : T.text,
  fontFamily: POPPINS,
  fontSize: '0.78rem',
  fontWeight: selected ? 700 : 600,
  cursor: 'pointer',
  transition: 'all .15s',
  '&:hover': selected ? {} : { bgcolor: T.accentFaint, borderColor: T.accent },
});

// Every 15 minutes from 5:00 AM to 8:00 PM, as "HH:mm"
const TIME_SLOTS = [];
for (let mins = 5 * 60; mins <= 20 * 60; mins += 15) TIME_SLOTS.push(`${pad2(Math.floor(mins / 60))}:${pad2(mins % 60)}`);

/**
 * Free-typed time -> "HH:mm" (24h), or null when unreadable.
 * Accepts "8:07 AM", "8:07", "807pm", "1:30 pm", "13:45", "8am".
 * With no AM/PM: 13+ is 24-hour, 7-11 is AM, 12 and 1-6 are PM.
 */
const parseTyped = (text) => {
  const t = String(text || '').trim().toLowerCase().replace(/\./g, '');
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])?m?$/) || t.match(/^(\d{1,2})(\d{2})\s*([ap])?m?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] != null ? Number(m[2]) : 0;
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === 'p' ? 12 : 0);
  } else if (h > 23) {
    return null;
  } else if (h <= 12) {
    if (h === 12 || h <= 6) h = (h % 12) + 12;
  }
  return `${pad2(h)}:${pad2(min)}`;
};

/** One scrollable column of times; "Any" clears that side. */
const TimeColumn = ({ title, value, onPick, minValue }) => {
  const [text, setText] = useState(value ? fmtHM(value) : '');
  const [bad, setBad] = useState(false);
  const listRef = useRef(null);
  // Center the current pick once, when the card opens (never on later clicks or re-renders)
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector('[data-selected="true"]');
    if (list && el) list.scrollTop = Math.max(0, el.offsetTop - list.clientHeight / 2 + 16);
  }, []);
  useEffect(() => {
    setText(value ? fmtHM(value) : '');
    setBad(false);
  }, [value]);

  const commit = () => {
    if (!text.trim()) {
      setBad(false);
      if (value) onPick('');
      return;
    }
    const v = parseTyped(text);
    if (!v || (minValue && v < minValue)) {
      setBad(true);
      return;
    }
    setBad(false);
    setText(fmtHM(v));
    if (v !== value) onPick(v);
  };

  return (
  <Box sx={{ flex: 1, minWidth: 0 }}>
    <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', px: 0.5, mb: 0.75 }}>
      <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, letterSpacing: 0.7, color: T.muted, textTransform: 'uppercase' }}>{title}</Typography>
      <Typography sx={{ fontSize: '0.76rem', fontWeight: 800, color: value ? T.accent : T.faint }}>{value ? fmtHM(value) : 'Any'}</Typography>
    </Box>
    <Box
      component="input"
      value={text}
      placeholder="Type e.g. 8:07 AM"
      onChange={(e) => {
        setText(e.target.value);
        setBad(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          setText(value ? fmtHM(value) : '');
          setBad(false);
        }
      }}
      onBlur={commit}
      aria-label={`${title} time`}
      sx={{
        width: '100%',
        boxSizing: 'border-box',
        height: 34,
        mb: 0.75,
        px: 1.25,
        borderRadius: '10px',
        outline: 'none',
        fontFamily: POPPINS,
        fontSize: '0.78rem',
        fontWeight: 600,
        color: bad ? T.red : T.text,
        bgcolor: bad ? alpha(T.red, 0.05) : '#fff',
        border: `1px solid ${bad ? T.red : T.accentBorder}`,
        transition: 'all .15s',
        '&:hover': { borderColor: bad ? T.red : T.accent },
        '&:focus': { borderColor: bad ? T.red : T.accent, boxShadow: `0 0 0 3px ${alpha(bad ? T.red : T.accent, 0.1)}` },
        '&::placeholder': { color: T.faint, fontWeight: 500 },
      }}
    />
    {bad && (
      <Typography sx={{ fontSize: '0.62rem', color: T.red, fontWeight: 600, mt: -0.4, mb: 0.6, px: 0.5 }}>
        {minValue && parseTyped(text) ? 'Must be after the From time' : 'Try 8:07 AM or 13:45'}
      </Typography>
    )}
    <Box ref={listRef} sx={{ position: 'relative', height: 208, overflowY: 'auto', p: 0.5, borderRadius: '12px', border: `1px solid ${T.accentBorder}`, bgcolor: '#fff' }}>
      {[{ v: '', l: 'Any time' }, ...TIME_SLOTS.map((v) => ({ v, l: fmtHM(v) }))].map((o) => {
        const selected = value === o.v;
        const disabled = Boolean(minValue && o.v && o.v < minValue);
        return (
          <Box
            key={o.v || 'any'}
            component="button"
            type="button"
            disabled={disabled}
            data-selected={selected ? 'true' : undefined}
            onClick={() => onPick(o.v)}
            sx={{
              display: 'block',
              width: '100%',
              height: 32,
              borderRadius: '8px',
              border: 'none',
              textAlign: 'left',
              px: 1.25,
              fontFamily: POPPINS,
              fontSize: '0.78rem',
              fontWeight: selected ? 700 : 500,
              bgcolor: selected ? T.accent : 'transparent',
              color: selected ? '#fff' : disabled ? '#cfcfcf' : o.v ? T.text : T.muted,
              fontStyle: o.v ? 'normal' : 'italic',
              cursor: disabled ? 'default' : 'pointer',
              '&:hover': disabled || selected ? {} : { bgcolor: T.accentFaint },
            }}
          >
            {o.l}
          </Box>
        );
      })}
    </Box>
  </Box>
  );
};

/** Time-range pill; opens a card with quick ranges and two click-to-pick time lists. */
const TimeRange = ({ from, to, onFrom, onTo }) => {
  const [anchor, setAnchor] = useState(null);
  const active = Boolean(from || to);
  const label = from && to ? `${fmtHM(from)} – ${fmtHM(to)}` : from ? `From ${fmtHM(from)}` : to ? `Until ${fmtHM(to)}` : 'Any time';

  // Picking a start later than the end moves the end out of the way
  const pickFrom = (v) => {
    onFrom(v);
    if (v && to && to < v) onTo('');
  };

  return (
    <>
      <Box
        component="button"
        type="button"
        title="Time range"
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          height: FIELD_H,
          minWidth: 170,
          pl: 1.5,
          pr: 1,
          borderRadius: '10px',
          cursor: 'pointer',
          fontFamily: POPPINS,
          fontSize: '0.8rem',
          fontWeight: active ? 700 : 500,
          color: active ? T.accent : T.text,
          bgcolor: active ? alpha(T.accent, 0.06) : '#fff',
          border: `1px solid ${anchor ? T.accent : active ? alpha(T.accent, 0.5) : T.accentBorder}`,
          boxShadow: anchor ? `0 0 0 3px ${alpha(T.accent, 0.1)}` : 'none',
          transition: 'all .18s',
          '&:hover': { borderColor: T.accent },
        }}
      >
        <AccessTime sx={{ fontSize: 16, color: active ? T.accent : T.muted }} />
        <Box component="span" sx={{ flex: 1, textAlign: 'left', whiteSpace: 'nowrap' }}>{label}</Box>
        <KeyboardArrowDown sx={{ fontSize: 20, color: active ? T.accent : T.muted, transform: anchor ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }} />
      </Box>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { mt: 0.75, width: 340, p: 1.75, borderRadius: '16px', border: `1px solid ${T.accentBorder}`, boxShadow: '0 16px 40px rgba(15,23,42,0.16), 0 2px 8px rgba(15,23,42,0.06)', '&, & *': { fontFamily: POPPINS } } } }}
      >
        <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, letterSpacing: 0.7, color: T.muted, textTransform: 'uppercase', mb: 0.75 }}>Time range</Typography>
        <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1.25 }}>
          <TimeColumn title="From" value={from} onPick={pickFrom} />
          <TimeColumn title="To" value={to} onPick={onTo} minValue={from} />
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5 }}>
          <Box
            component="button"
            type="button"
            disabled={!active}
            onClick={() => {
              onFrom('');
              onTo('');
            }}
            sx={{ ...chipSx(false), px: 1.5, height: 34, color: active ? T.red : T.faint, borderColor: active ? alpha(T.red, 0.35) : T.accentBorder, cursor: active ? 'pointer' : 'default', '&:hover': active ? { bgcolor: alpha(T.red, 0.06), borderColor: T.red } : {} }}
          >
            Clear
          </Box>
          <Box component="button" type="button" onClick={() => setAnchor(null)} sx={{ ...chipSx(true), flex: 1, height: 34 }}>
            Done
          </Box>
        </Box>
      </Popover>
    </>
  );
};

const searchSx = {
  flex: '1 1 240px',
  minWidth: 200,
  '& .MuiOutlinedInput-root': {
    height: FIELD_H,
    fontSize: '0.8rem',
    borderRadius: '10px',
    bgcolor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
    '&.Mui-focused': { boxShadow: `0 0 0 3px ${alpha(T.accent, 0.1)}` },
  },
};

const pageBtnSx = {
  width: 26,
  height: 26,
  color: T.accent,
  border: `1px solid ${T.accentBorder}`,
  borderRadius: '6px',
  '&:disabled': { opacity: 0.4, color: T.faint },
};

/** Official time-in ("08:00:00 AM", "08:00", "13:00:00") -> minutes since midnight. */
export const schedMinutes = (v) => {
  const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) {
    h %= 12;
    if (/pm/i.test(m[3])) h += 12;
  }
  const mins = h * 60 + Number(m[2]);
  return mins > 0 ? mins : null;
};

export const normalizeEvents = (raw, departmentMap) =>
  raw
    .map((e) => {
      const type = TYPE_BY_STATE[e.state];
      const secs = toSecs(e.time);
      if (!type || secs == null) return null;
      return {
        ...e,
        key: `${e.employeeNumber}-${e.state}-${e.ms}`,
        secs,
        type,
        department: e.department || departmentMap[String(e.employeeNumber)] || '',
      };
    })
    .filter(Boolean);

/**
 * One summary per employee (per day when byDate). expectedFor(emp) returns the
 * employee's expected time-in in minutes and whether it came from their official time.
 */
export const buildPeople = (events, expectedFor, byDate = false) => {
  const byKey = new Map();
  events.forEach((e) => {
    const k = byDate ? `${e.employeeNumber}|${e.date}` : e.employeeNumber;
    if (!byKey.has(k)) {
      byKey.set(k, { employeeNumber: e.employeeNumber, fullName: e.fullName, department: e.department, date: e.date, punches: {} });
    }
    const p = byKey.get(k);
    const cur = p.punches[e.type.field];
    const better = !cur || (e.type.pick === 'min' ? e.secs < cur.secs : e.secs > cur.secs);
    if (better) p.punches[e.type.field] = e;
  });
  return [...byKey.values()].map((p) => {
    const get = (f) => p.punches[f];
    const all = Object.values(p.punches).map((e) => e.secs);
    const arrival = get('timeIn')?.secs ?? (all.length ? Math.min(...all) : null);
    const { minutes: expectedMin, official } = expectedFor(p.employeeNumber, p.date);
    const isLate = arrival != null && arrival > (expectedMin + 1) * 60;
    let status = 'onTime';
    if (get('timeOut')) status = 'timedOut';
    else if (get('breakIn') && !get('breakOut')) status = 'onBreak';
    else if (get('specialTimeIn') && !get('specialTimeOut')) status = 'special';
    else if (isLate) status = 'late';
    const lateMin = isLate ? Math.floor(arrival / 60) - expectedMin : 0;
    const last = Object.values(p.punches).reduce((b, e) => (!b || e.ms > b.ms ? e : b), null);
    // Off-Schedule Time-In: detected only, the punch itself is never changed or removed
    const timeInSecs = get('timeIn')?.secs ?? null;
    const earlyBySecs = timeInSecs != null ? expectedMin * 60 - timeInSecs : 0;
    const earlyConflict = earlyBySecs > EARLY_CONFLICT_MIN * 60;
    const row = { ...p, arrival, status, isLate, lateMin, last, official, expectedMin, earlyBySecs, earlyConflict };
    PUNCH_TYPES.forEach((t) => {
      row[t.field] = get(t.field)?.time || '';
    });
    row.timeInDevice = get('timeIn')?.deviceName || '';
    return row;
  });
};

/**
 * Facial Recognition Device dashboard. `events` are the raw device detections
 * of the day: { employeeNumber, fullName, department, state, ms, time, deviceName }.
 */
const FacialLiveBoard = forwardRef(function FacialLiveBoard(
  {
    events: rawEvents = [],
    monthEvents: rawMonthEvents = [],
    month = '',
    monthOptions = [],
    onMonthChange,
    officialTimes = {},
    monthOfficialTimes = {},
    weekday = '',
    loading = false,
    rosterUsers = [],
    departmentMap = {},
    departmentList = [],
    newKeys,
    dateLabel = '',
  },
  ref,
) {
  const [view, setView] = useState('recent');
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('');
  const [punch, setPunch] = useState('');
  const [fromTime, setFromTime] = useState('');
  const [toTime, setToTime] = useState('');
  const [sortDir, setSortDir] = useState('desc');
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const [earlyTab, setEarlyTab] = useState('birds');
  // Inline insight panel for the Arrivals / Status charts: { kind: 'status' | 'bucket', id }
  const [panel, setPanel] = useState(null);
  const lastPanelRef = useRef(null);

  const events = useMemo(() => normalizeEvents(rawEvents, departmentMap), [rawEvents, departmentMap]);
  const monthEvents = useMemo(() => normalizeEvents(rawMonthEvents, departmentMap), [rawMonthEvents, departmentMap]);

  const roster = useMemo(() => {
    const active = rosterUsers.filter((u) => u.status === 'Active');
    const list = active.length ? active : rosterUsers;
    const map = new Map();
    list.forEach((u) =>
      map.set(String(u.employeeNumber), {
        employeeNumber: String(u.employeeNumber),
        fullName: u.name || String(u.employeeNumber),
        department: departmentMap[String(u.employeeNumber)] || '',
      }),
    );
    events.forEach((e) => {
      if (!map.has(e.employeeNumber)) map.set(e.employeeNumber, { employeeNumber: e.employeeNumber, fullName: e.fullName, department: e.department });
    });
    return [...map.values()];
  }, [rosterUsers, departmentMap, events]);

  // Expected time-in per employee: their official time for today's weekday, else the 8:00 AM default
  const expectedFor = (emp) => {
    const official = schedMinutes(officialTimes?.[emp]?.[weekday]?.officialTimeIN);
    return official != null ? { minutes: official, official: true } : { minutes: CUTOFF_MIN, official: false };
  };

  // One summary per employee detected today.
  const people = useMemo(
    () => buildPeople(events, expectedFor, false),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, officialTimes, weekday],
  );
  // Month scope: one row per employee per day
  const monthPeople = useMemo(
    () =>
      month
        ? buildPeople(
            monthEvents,
            (emp, date) => {
              // Each day is judged against that weekday's official time-in; 8:00 AM only when none is on record
              const day = date ? new Date(`${date}T12:00:00+08:00`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' }) : '';
              const official = schedMinutes(monthOfficialTimes?.[emp]?.[day]?.officialTimeIN);
              return official != null ? { minutes: official, official: true } : { minutes: CUTOFF_MIN, official: false };
            },
            true,
          )
        : [],
    [month, monthEvents, monthOfficialTimes],
  );
  const listEvents = month ? monthEvents : events;
  const listPeople = month ? monthPeople : people;

  const presentSet = useMemo(() => new Set(people.map((p) => p.employeeNumber)), [people]);
  const notIn = useMemo(() => roster.filter((u) => !presentSet.has(u.employeeNumber)), [roster, presentSet]);

  // Employees whose schedule has loaded but has no official time-in for today's weekday
  const noOfficial = useMemo(
    () => roster.filter((u) => officialTimes?.[u.employeeNumber] !== undefined && schedMinutes(officialTimes[u.employeeNumber]?.[weekday]?.officialTimeIN) == null),
    [roster, officialTimes, weekday],
  );

  // Per-department tally for the department picker ('' = all, '__none__' = unassigned)
  const tallyByDept = (list) => {
    const c = { '': list.length };
    list.forEach((u) => {
      const k = u.department || '__none__';
      c[k] = (c[k] || 0) + 1;
    });
    return c;
  };
  const noOfficialByDept = useMemo(() => tallyByDept(noOfficial), [noOfficial]);
  const notInByDept = useMemo(() => tallyByDept(notIn), [notIn]);

  const counts = useMemo(() => {
    const c = { onTime: 0, late: 0, onBreak: 0, special: 0, timedOut: 0 };
    people.forEach((p) => {
      c[p.status] += 1;
    });
    return { ...c, notIn: notIn.length };
  }, [people, notIn]);
  const officialCount = people.filter((p) => p.official).length;
  const onTimeTotal = people.filter((p) => !p.isLate).length;
  // KPI wording: official time-in per employee; 8:00 AM only for people with no schedule on record
  const noScheduleCount = people.length - officialCount;
  const officialBasis =
    people.length === 0 || noScheduleCount === 0
      ? 'by official time-in'
      : officialCount === 0
        ? 'by 8:00 AM (no schedules found)'
        : `by official time-in · ${noScheduleCount} on 8:00 AM default`;
  const lateTotal = people.length - onTimeTotal;
  const lateMinutes = people.reduce((s, p) => s + p.lateMin, 0);
  const avgArrival = (() => {
    const a = people.map((p) => p.arrival).filter((s) => s != null);
    return a.length ? clockMin(a.reduce((s, v) => s + v, 0) / a.length) : '—';
  })();
  const latest = events.reduce((best, e) => (!best || e.ms > best.ms ? e : best), null);
  const rate = roster.length ? Math.round((people.length / roster.length) * 100) : 0;

  // Conflicting early punches stay visible but don't compete for the ranking
  const earlyBirds = useMemo(
    () =>
      people
        .filter((p) => p.timeIn && !p.earlyConflict)
        .sort((a, b) => toSecs(a.timeIn) - toSecs(b.timeIn))
        .slice(0, 10),
    [people],
  );
  const earlyConflicts = useMemo(
    () =>
      people
        .filter((p) => p.timeIn && p.earlyConflict)
        .sort((a, b) => b.earlyBySecs - a.earlyBySecs),
    [people],
  );

  const arrivalBuckets = useMemo(() => {
    const buckets = [];
    for (let h = 6; h <= 10; h += 1) {
      [0, 30].forEach((m) => buckets.push({ start: h * 60 + m, label: `${h}:${m === 0 ? '00' : '30'}`, count: 0 }));
    }
    buckets.forEach((b) => {
      b.members = [];
    });
    people.forEach((p) => {
      if (p.arrival == null) return;
      const mins = Math.floor(p.arrival / 60);
      const b = [...buckets].reverse().find((x) => x.start <= mins);
      if (b) {
        b.count += 1;
        b.members.push(p);
      }
    });
    return buckets.map((b) => ({
      ...b,
      onTimeCount: b.members.filter((p) => !p.isLate).length,
      lateCount: b.members.filter((p) => p.isLate).length,
    }));
  }, [people]);
  const peak = arrivalBuckets.reduce((a, b) => (b.count > a.count ? b : a), arrivalBuckets[0]);
  const peakEnd = peak ? clockMin((peak.start + 30) * 60).replace(/ [AP]M$/, '') : '';

  const coverage = useMemo(() => {
    const map = new Map();
    const bump = (code, field) => {
      const k = code || 'Unassigned';
      if (!map.has(k)) map.set(k, { code: k, present: 0, active: 0 });
      map.get(k)[field] += 1;
    };
    roster.forEach((u) => bump(u.department, 'active'));
    people.forEach((p) => bump(p.department, 'present'));
    return [...map.values()]
      .map((d) => ({ ...d, active: Math.max(d.active, d.present) }))
      .map((d) => ({ ...d, pct: d.active ? Math.round((d.present / d.active) * 100) : 0 }))
      .sort((a, b) => b.pct - a.pct || b.active - a.active);
  }, [roster, people]);

  // Keep the same array while the department codes are unchanged. The board refreshes live, and a new
  // option list makes the open dropdown jump back to the selected item while scrolling.
  const deptOptionsRef = useRef([]);
  const deptOptions = useMemo(() => {
    const next = [...new Set([...roster.map((u) => u.department), ...people.map((p) => p.department)].filter(Boolean))].sort();
    const prev = deptOptionsRef.current;
    if (prev.length === next.length && prev.every((c, i) => c === next[i])) return prev;
    deptOptionsRef.current = next;
    return next;
  }, [roster, people]);

  const statusLabel = (key) => STATUS_META.find((s) => s.key === key)?.label || key;
  // Arrivals / Status / Department charts open a centered pop-up (chart on the left, names on the right)
  const togglePanel = (next) => {
    if (!next) return;
    if (panel && panel.kind === next.kind && panel.id === next.id) {
      setPanel(null);
      return;
    }
    setPanel(next);
  };
  const panelStatus = (key, e) => togglePanel({ kind: 'status', id: key }, e);
  const panelBucket = (b, e) => b && togglePanel({ kind: 'bucket', id: b.label }, e);

  const panelData = useMemo(() => {
    if (!panel) return null;
    let items;
    let title;
    let color;
    let sub;
    if (panel.kind === 'status') {
      const meta = STATUS_META.find((s) => s.key === panel.id);
      items = panel.id === 'notIn' ? notIn : people.filter((p) => p.status === panel.id);
      title = meta?.label || panel.id;
      color = meta?.color || T.accent;
      sub = 'Status today';
    } else if (panel.kind === 'dept') {
      const match = (d) => (panel.id === 'Unassigned' ? !d : d === panel.id);
      items = [...people.filter((p) => match(p.department)), ...notIn.filter((u) => match(u.department))];
      const cov = coverage.find((c) => c.code === panel.id);
      title = panel.id;
      color = cov && cov.pct >= 75 ? T.green : T.accentMid;
      sub = 'Department coverage';
    } else {
      const b = arrivalBuckets.find((x) => x.label === panel.id);
      items = b?.members || [];
      title = b ? `${clockMin(b.start * 60)} – ${clockMin((b.start + 30) * 60)}` : panel.id;
      color = b?.late ? '#e57373' : T.accentMid;
      sub = 'Arrivals by time-in';
    }
    const sorted = [...items].sort((a, b) => (a.arrival ?? 1e9) - (b.arrival ?? 1e9) || String(a.fullName).localeCompare(String(b.fullName)));
    const arrivals = sorted.map((p) => p.arrival).filter((s) => s != null);
    return {
      kind: panel.kind,
      title,
      sub,
      color,
      items: sorted,
      isAbsent: panel.kind === 'status' && panel.id === 'notIn',
      stats: {
        count: sorted.length,
        present: sorted.filter((p) => p.status != null).length,
        absent: sorted.filter((p) => p.status == null).length,
        pct: panel.kind === 'dept'
          ? (sorted.length ? Math.round((sorted.filter((p) => p.status != null).length / sorted.length) * 100) : 0)
          : roster.length ? Math.round((sorted.length / roster.length) * 100) : 0,
        avg: arrivals.length ? clockMin(arrivals.reduce((s, v) => s + v, 0) / arrivals.length) : '—',
        first: arrivals.length ? clockMin(Math.min(...arrivals)) : '—',
        last: arrivals.length ? clockMin(Math.max(...arrivals)) : '—',
        lateMin: sorted.reduce((s, p) => s + (p.lateMin || 0), 0),
      },
    };
  }, [panel, people, notIn, arrivalBuckets, roster, coverage]);
  if (panelData) lastPanelRef.current = panelData;
  const shownPanel = panelData || lastPanelRef.current;

  const departmentListKey = departmentList.map((d) => `${d.code}|${d.description}`).join(';');
  const deptPickerOptions = useMemo(() => {
    const desc = new Map(departmentList.map((d) => [d.code, d.description]));
    return deptOptions.map((code) => ({ code, description: desc.get(code) || '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deptOptions, departmentListKey]);

  const matchesDept = (code) => !dept || (dept === '__none__' ? !code : code === dept);
  const matchesSearch = (r) => {
    const q = search.trim().toLowerCase();
    return !q || [r.employeeNumber, r.fullName, r.department].filter(Boolean).join(' ').toLowerCase().includes(q);
  };

  const filteredEvents = useMemo(() => {
    const from = inputTimeToSecs(fromTime);
    const to = inputTimeToSecs(toTime);
    const list = listEvents.filter(
      (e) =>
        matchesSearch(e) &&
        matchesDept(e.department) &&
        (!punch || String(e.state) === punch) &&
        (from == null || e.secs >= from) &&
        (to == null || e.secs < to + 60),
    );
    list.sort((a, b) => (sortDir === 'desc' ? b.ms - a.ms : a.ms - b.ms));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listEvents, search, dept, punch, fromTime, toTime, sortDir]);

  const filteredPeople = useMemo(
    () =>
      listPeople
        .filter((p) => matchesSearch(p) && matchesDept(p.department))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(a.fullName).localeCompare(String(b.fullName))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listPeople, search, dept],
  );
  const filteredNotIn = useMemo(
    () =>
      notIn
        .filter((u) => matchesSearch(u) && matchesDept(u.department))
        .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notIn, search, dept],
  );

  const filteredNoOfficial = useMemo(
    () =>
      noOfficial
        .filter((u) => matchesSearch(u) && matchesDept(u.department))
        .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noOfficial, search, dept],
  );

  const activeList = view === 'recent' ? filteredEvents : view === 'summary' ? filteredPeople : view === 'noofficial' ? filteredNoOfficial : filteredNotIn;
  const totalPages = Math.max(1, Math.ceil(activeList.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = activeList.slice((safePage - 1) * pageSize, safePage * pageSize);
  const goTo = (p) => setPage(Math.min(Math.max(1, p), totalPages));
  const resetFilters = () => {
    setSearch('');
    setDept('');
    setPunch('');
    setFromTime('');
    setToTime('');
    setSortDir('desc');
    onMonthChange?.('');
    setPanel(null);
    setPage(1);
  };

  const filtersLabel =
    [
      (month || dateLabel) && `${month ? 'Month' : 'Date'}: ${month || dateLabel}`,
      search && `Search: ${search}`,
      dept && `Department: ${dept === '__none__' ? 'Unassigned' : dept}`,
      punch && `Punch: ${TYPE_BY_STATE[Number(punch)]?.label}`,
      (fromTime || toTime) && `Time: ${fromTime || '…'} to ${toTime || '…'}`,
    ]
      .filter(Boolean)
      .join(' | ') || 'None';

  const TAB_SHEETS = { recent: 'Recent Activity', summary: 'Daily Summary', notin: 'Not Yet In', noofficial: 'No Official Time' };

  // onlyView: export just that tab ('recent' | 'summary' | 'notin' | 'noofficial'); omitted → every tab
  const handleExport = (onlyView) => {
    const only = typeof onlyView === 'string' && TAB_SHEETS[onlyView] ? onlyView : null;
    const stamp = month || dateLabel || new Date().toISOString().slice(0, 10);
    const filename = only
      ? `Facial-Live-${TAB_SHEETS[only].replace(/\s+/g, '-')}_${stamp}.xlsx`
      : `Facial-Live-Detections_${stamp}.xlsx`;
    const common = { subtitle: `Facial Recognition Device · ${month || dateLabel || 'Today'}`, filtersLabel };
    const allSheets = [
        {
          sheetName: 'Recent Activity',
          title: 'Facial Recognition Device Detections',
          ...common,
          columns: [
            { key: 'time', header: 'Time', width: 100, kind: 'mono' },
            { key: 'employeeNumber', header: 'Employee No.', width: 110, kind: 'mono' },
            { key: 'fullName', header: 'Full Name', width: 220 },
            { key: 'department', header: 'Department', width: 110 },
            { key: 'punch', header: 'Punch', width: 140, kind: 'status' },
            { key: 'device', header: 'Device', width: 150 },
            { key: 'date', header: 'Date', width: 100, kind: 'mono' },
          ],
          rows: filteredEvents.map((e) => ({ ...e, punch: e.type.label, device: e.deviceName, date: e.date || dateLabel })),
        },
        {
          sheetName: 'Daily Summary',
          title: 'Facial Recognition Device Daily Summary',
          ...common,
          columns: [
            { key: 'employeeNumber', header: 'Employee No.', width: 110, kind: 'mono' },
            { key: 'fullName', header: 'Full Name', width: 220 },
            { key: 'department', header: 'Department', width: 110 },
            { key: 'date', header: 'Date', width: 100, kind: 'mono' },
            { key: 'timeIn', header: 'Time In', width: 100, kind: 'mono' },
            { key: 'breakOut', header: 'Break Out', width: 100, kind: 'mono' },
            { key: 'breakIn', header: 'Break In', width: 100, kind: 'mono' },
            { key: 'timeOut', header: 'Time Out', width: 100, kind: 'mono' },
            { key: 'specialTimeIn', header: 'Special Time In', width: 120, kind: 'mono' },
            { key: 'specialTimeOut', header: 'Special Time Out', width: 120, kind: 'mono' },
            { key: 'lateMin', header: 'Late (min)', width: 90, kind: 'unpaid' },
          ],
          rows: filteredPeople,
        },
        {
          sheetName: 'Not Yet In',
          title: 'Facial Recognition Device Not Yet In',
          ...common,
          columns: [
            { key: 'employeeNumber', header: 'Employee No.', width: 110, kind: 'mono' },
            { key: 'fullName', header: 'Full Name', width: 220 },
            { key: 'department', header: 'Department', width: 110 },
          ],
          rows: filteredNotIn,
        },
        {
          sheetName: 'No Official Time',
          title: 'Facial Recognition Device - No Official Time',
          ...common,
          columns: [
            { key: 'employeeNumber', header: 'Employee No.', width: 110, kind: 'mono' },
            { key: 'fullName', header: 'Full Name', width: 220 },
            { key: 'department', header: 'Department', width: 110 },
          ],
          rows: filteredNoOfficial,
        },
    ];
    const sheets = only ? allSheets.filter((s) => s.sheetName === TAB_SHEETS[only]) : allSheets;
    downloadStyledExcel({
      filename,
      sheetName: sheets[0].sheetName,
      title: sheets[0].title,
      generatedAt: excelTimestamp(),
      exportedBy: excelExporterName(getUserInfo()),
      ...common,
      sheets,
    });
    logDownloadAudit({
      module: 'Attendance',
      item: only ? `Facial Recognition Device - ${TAB_SHEETS[only]}` : 'Facial Recognition Device Detections',
      format: 'Excel',
      fileName: filename,
    });
  };

  // The page-header button calls exportReport() with no argument → every tab
  useImperativeHandle(ref, () => ({ exportReport: () => handleExport(), canExport: events.length > 0 || roster.length > 0 }));

  const headers = ['Time', 'Employee No.', 'Full Name', 'Department', 'Punch', 'Device', 'Date'];
  // Every tab renders the same columns; Daily Summary shows each employee's latest detection
  const asRow = (item) => {
    if (view === 'recent') return { time: item.time, type: item.type, device: item.deviceName };
    if (view === 'summary') return { time: item.last?.time, type: item.last?.type, device: item.last?.deviceName };
    if (view === 'noofficial') {
      // Show today's latest detection when they were seen; otherwise they are still not in
      const seen = people.find((p) => p.employeeNumber === item.employeeNumber);
      return { time: seen?.last?.time, type: seen?.last?.type, device: seen?.last?.deviceName };
    }
    return { time: '', type: null, device: '' };
  };

  const cellSx = { fontSize: '0.76rem', color: T.text, py: 1.1, px: 2, borderBottom: `1px solid ${T.divider}` };
  const th = { bgcolor: T.accentMid, color: '#fff', fontWeight: 700, fontSize: '0.72rem', py: 1, px: 2, textAlign: 'left', position: 'sticky', top: 0, zIndex: 1, whiteSpace: 'nowrap' };

  const rowBg = (item, idx) => (newKeys && item.key && newKeys.has(item.key) ? '#e8f5e9' : idx % 2 === 0 ? '#fff' : '#fcf8f8');

  const selectBucket = (b) => b && setPanel({ kind: 'bucket', id: b.label });
  const selectStatus = (key) => setPanel({ kind: 'status', id: key });
  const selectDept = (code) => setPanel({ kind: 'dept', id: code });
  const panelDept = (code) => togglePanel({ kind: 'dept', id: code });

  const renderArrivals = (popup) => {
    const none = arrivalBuckets.every((b) => b.count === 0);
    const peakLabel = peak?.count ? peak.label : null;
    const picked = panel?.kind === 'bucket';
    const op = (b) => (picked ? (panel.id === b.label ? 1 : 0.25) : b.label === peakLabel ? 1 : 0.6);
    // Total above each stacked bar
    const totalLabel = ({ x, y, width, index }) => {
      const total = arrivalBuckets[index]?.count;
      return !total ? null : (
        <text x={x + width / 2} y={y - 6} textAnchor="middle" fontSize={11} fontWeight={700} fill={T.text} fillOpacity={1} stroke="none" style={{ fontFamily: POPPINS }}>
          {total}
        </text>
      );
    };
    const onClickBar = (d, _i, e) => (popup ? selectBucket : panelBucket)(d?.payload || d, e);
    return (
      <Box sx={{ height: popup ? 360 : 280, px: 1.5, pt: 1.5, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ flex: 1, minHeight: 0, position: 'relative' }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={arrivalBuckets} margin={{ top: 22, right: 8, left: -22, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke="rgba(15,23,42,0.06)" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: T.muted }} axisLine={false} tickLine={false} tickMargin={8} />
              <YAxis allowDecimals={false} tickCount={4} tick={{ fontSize: 10, fill: T.faint }} axisLine={false} tickLine={false} />
              <RechartTooltip
                cursor={{ fill: alpha(T.accent, 0.05), radius: 6 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const b = payload[0].payload;
                  return (
                    <ChartTip
                      color={T.accentMid}
                      title={`${clockMin(b.start * 60)} – ${clockMin((b.start + 30) * 60)}`}
                      value={`${b.count} ${b.count === 1 ? 'arrival' : 'arrivals'}`}
                      note={`${b.onTimeCount} on time · ${b.lateCount} late`}
                    />
                  );
                }}
              />
              <Bar dataKey="onTimeCount" stackId="arr" maxBarSize={24} cursor="pointer" onClick={onClickBar} animationDuration={700}>
                {arrivalBuckets.map((b) => (
                  <Cell key={b.label} fill={T.accent} fillOpacity={op(b)} style={{ transition: 'fill-opacity .25s' }} />
                ))}
              </Bar>
              <Bar dataKey="lateCount" stackId="arr" radius={[6, 6, 0, 0]} maxBarSize={24} cursor="pointer" onClick={onClickBar} label={totalLabel} animationDuration={700}>
                {arrivalBuckets.map((b) => (
                  <Cell key={b.label} fill="#e0605c" fillOpacity={op(b)} style={{ transition: 'fill-opacity .25s' }} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          {none && (
            <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', pb: 3 }}>
              <Box sx={{ px: 2, py: 0.75, borderRadius: 6, bgcolor: 'rgba(255,255,255,0.9)', border: `1px solid ${T.accentBorder}` }}>
                <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontWeight: 600 }}>No arrivals recorded yet today</Typography>
              </Box>
            </Box>
          )}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 1, py: 1, flexWrap: 'wrap' }}>
          {[{ c: T.accent, l: 'On time' }, { c: '#e0605c', l: 'Late' }].map((k) => (
            <Box key={k.l} sx={{ display: 'flex', alignItems: 'center', gap: 0.7 }}>
              <Box sx={{ width: 9, height: 9, borderRadius: '3px', bgcolor: k.c }} />
              <Typography sx={{ fontSize: '0.68rem', color: T.muted }}>{k.l}</Typography>
            </Box>
          ))}
          <Typography sx={{ fontSize: '0.64rem', color: T.faint, ml: 'auto' }}>Based on each employee's official time-in (8:00 AM only when none is set)</Typography>
        </Box>
      </Box>
    );
  };

  const renderStatus = (popup) => {
    const pickedKey = panel?.kind === 'status' ? panel.id : null;
    const hasPresence = people.length > 0;
    const pick = (key, e) => (popup ? selectStatus : panelStatus)(key, e);
    const RING_NOT_IN = '#e8e1e1';
    const slices = STATUS_META.map((st) => ({ name: st.label, key: st.key, value: counts[st.key], color: st.key === 'notIn' ? RING_NOT_IN : st.color })).filter((d) => d.value > 0);
    const size = popup ? 220 : 140;
    return (
      <Box sx={{ height: 'auto', minHeight: popup ? 0 : 280, py: popup ? 3 : 1.5, px: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: popup ? 2.5 : 1.75, flexWrap: 'wrap' }}>
        <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={slices}
                dataKey="value"
                innerRadius={popup ? 76 : 50}
                outerRadius={popup ? 104 : 68}
                paddingAngle={slices.length > 1 ? 3 : 0}
                cornerRadius={5}
                startAngle={90}
                endAngle={-270}
                stroke="none"
                cursor="pointer"
                animationDuration={700}
                onClick={(d, _i, e) => {
                  const key = STATUS_META.find((st) => st.label === (d?.name || d?.payload?.name))?.key;
                  if (key) pick(key, e);
                }}
              >
                {slices.map((sl) => (
                  <Cell key={sl.key} fill={sl.color} fillOpacity={pickedKey && pickedKey !== sl.key ? 0.28 : 1} style={{ transition: 'fill-opacity .25s' }} />
                ))}
              </Pie>
              <RechartTooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload;
                  return (
                    <ChartTip
                      color={STATUS_META.find((st) => st.key === d.key)?.color}
                      title={d.name}
                      value={`${d.value} ${d.value === 1 ? 'employee' : 'employees'}`}
                      note={`${roster.length ? Math.round((d.value / roster.length) * 100) : 0}% of records`}
                    />
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>
          <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <Typography sx={{ fontSize: popup ? '2.1rem' : '1.5rem', fontWeight: 800, color: T.text, lineHeight: 1 }}>{people.length}</Typography>
            <Typography sx={{ fontSize: '0.62rem', color: T.muted, mt: 0.4 }}>{hasPresence ? `of ${roster.length} present` : 'no detections yet'}</Typography>
          </Box>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(88px, 1fr))', gap: 0.8, minWidth: popup ? 230 : 190 }}>
          {STATUS_META.map((st) => {
            const pct = roster.length ? Math.round((counts[st.key] / roster.length) * 100) : 0;
            const selected = pickedKey === st.key;
            const dot = st.key === 'notIn' ? '#c9bcbc' : st.color;
            return (
              <Box
                key={st.key}
                onClick={(e) => pick(st.key, e)}
                sx={{
                  px: 1.1,
                  py: 0.8,
                  borderRadius: '11px',
                  cursor: 'pointer',
                  border: `1px solid ${selected ? alpha(dot, 0.7) : T.divider}`,
                  bgcolor: selected ? alpha(dot, 0.1) : '#fff',
                  opacity: pickedKey && !selected ? 0.5 : counts[st.key] === 0 ? 0.6 : 1,
                  transition: 'all .2s',
                  '&:hover': { opacity: 1, borderColor: alpha(dot, 0.6), boxShadow: '0 4px 12px rgba(15,23,42,0.08)', transform: 'translateY(-1px)' },
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, mb: 0.2 }}>
                  <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: dot, flexShrink: 0 }} />
                  <Typography noWrap sx={{ fontSize: '0.64rem', color: T.muted, fontWeight: 600 }}>{st.label}</Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.6 }}>
                  <Typography sx={{ fontSize: '1rem', fontWeight: 800, color: T.text, lineHeight: 1.2 }}>{counts[st.key]}</Typography>
                  <Typography sx={{ fontSize: '0.62rem', color: T.faint, fontWeight: 600 }}>{pct}%</Typography>
                </Box>
              </Box>
            );
          })}
        </Box>
      </Box>
    );
  };

  const deptDesc = useMemo(() => new Map(departmentList.map((d) => [d.code, d.description])), [departmentList]);

  const covTone = (pct) =>
    pct >= 75
      ? { fg: T.green, bar: `linear-gradient(90deg, #66bb6a, ${T.green})` }
      : pct >= 40
        ? { fg: '#b45309', bar: 'linear-gradient(90deg, #f5b94a, #e08a1e)' }
        : pct > 0
          ? { fg: T.accent, bar: `linear-gradient(90deg, ${T.accentMid}, ${T.accent})` }
          : { fg: T.faint, bar: T.accentMid };

  const renderCoverage = (popup) => {
    if (coverage.length === 0) {
      return <ChartEmpty icon={<Apartment />} title="No department data" text="Departments will appear here once employees are assigned." height={popup ? 300 : 280} />;
    }
    return (
      <Box sx={{ height: popup ? '100%' : 280, overflowY: 'auto', p: 1, display: 'flex', flexDirection: 'column', gap: 0.35 }}>
        {coverage.map((d) => {
          const tone = covTone(d.pct);
          const selected = panel?.kind === 'dept' && panel.id === d.code;
          const desc = d.code === 'Unassigned' ? 'Not assigned to a department' : deptDesc.get(d.code) || '';
          return (
            <Box
              key={d.code}
              onClick={() => (popup ? selectDept : panelDept)(d.code)}
              sx={{
                px: 1.25,
                py: 1,
                borderRadius: '12px',
                cursor: 'pointer',
                transition: 'all .2s',
                opacity: panel?.kind === 'dept' && !selected ? 0.45 : 1,
                bgcolor: selected ? T.accentFaint : 'transparent',
                boxShadow: selected ? `inset 3px 0 0 ${T.accent}` : 'none',
                '&:hover': { bgcolor: T.accentFaint, opacity: 1 },
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
                <Box sx={{ minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.text, lineHeight: 1.25 }}>{d.code}</Typography>
                  {desc && <Typography noWrap sx={{ fontSize: '0.62rem', color: T.faint, lineHeight: 1.3 }}>{desc}</Typography>}
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography sx={{ fontSize: '0.8rem', fontWeight: 800, color: T.text, lineHeight: 1.25, fontVariantNumeric: 'tabular-nums' }}>
                    {d.present}
                    <Box component="span" sx={{ fontWeight: 500, color: T.faint }}> / {d.active}</Box>
                  </Typography>
                  <Typography sx={{ fontSize: '0.62rem', fontWeight: 700, color: tone.fg, lineHeight: 1.3 }}>{d.pct}%</Typography>
                </Box>
              </Box>
              <Box sx={{ mt: 0.8, height: 5, borderRadius: 3, bgcolor: alpha(T.accent, 0.08), overflow: 'hidden' }}>
                <Box sx={{ height: '100%', width: `${d.pct}%`, borderRadius: 3, background: tone.bar, transition: 'width .6s ease' }} />
              </Box>
            </Box>
          );
        })}
      </Box>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, '&, & *': { fontFamily: POPPINS } }}>
      {/* KPI row */}
      <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
        <KpiTile icon={<Groups />} label="Present today" accent={T.accent} value={people.length} total={roster.length} sub={`${rate}% attendance rate`} progress={rate} />
        <KpiTile icon={<TaskAlt />} label="On time" accent={T.green} value={onTimeTotal} sub={`${officialBasis} · avg arrival ${avgArrival}`} progress={people.length ? (onTimeTotal / people.length) * 100 : 0} />
        <KpiTile icon={<Schedule />} label="Late" accent={T.red} valueColor={T.red} value={lateTotal} sub={`${minsLabel(lateMinutes)} total late`} progress={people.length ? (lateTotal / people.length) * 100 : 0} />
        <KpiTile icon={<PersonOff />} label="Not yet in" accent={T.muted} value={notIn.length} sub="No detection today" progress={roster.length ? (notIn.length / roster.length) * 100 : 0} />
        <KpiTile icon={<Sensors />} label="Latest detection" accent={T.accent} value={latest ? clock(latest.time) : '—'} sub={latest ? `${latest.fullName} · ${latest.type.label}` : 'No detection'} />
      </Box>

      {/* Main row: list + early birds */}
      <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', xl: 'row' }, alignItems: 'stretch', height: { xl: 'max(440px, calc(100vh - 345px))' }, flexShrink: 0 }}>
        <Box sx={{ flex: 1, minWidth: 0, minHeight: { xs: 460, xl: 0 }, display: 'flex', flexDirection: 'column', borderRadius: '16px', border: `1px solid ${alpha(T.accent, 0.3)}`, boxShadow: CARD_SHADOW, bgcolor: '#fff', overflow: 'hidden' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, borderBottom: `1px solid ${T.divider}` }}>
          <Tabs
            value={view}
            onChange={(_, v) => {
              setView(v);
              setPage(1);
            }}
            sx={{
              minHeight: 44,
              px: 2,
              flex: 1,
              minWidth: 0,
              '& .MuiTabs-indicator': { bgcolor: T.accent, height: 2 },
              '& .MuiTab-root': { minHeight: 44, textTransform: 'none', fontSize: '0.82rem', fontWeight: 600, color: T.muted, '&.Mui-selected': { color: T.accent, fontWeight: 700 } },
            }}
          >
            {[
              { v: 'recent', label: 'Recent Activity', n: listEvents.length, icon: <History sx={{ fontSize: 16 }} /> },
              { v: 'summary', label: 'Daily Summary', n: listPeople.length, icon: <TableChartIcon sx={{ fontSize: 16 }} /> },
              { v: 'notin', label: 'Not Yet In', n: notIn.length, icon: <PersonOff sx={{ fontSize: 16 }} /> },
              { v: 'noofficial', label: 'No Official Time', n: noOfficial.length, icon: <EventBusy sx={{ fontSize: 16 }} /> },
            ].map((t) => (
              <Tab
                key={t.v}
                value={t.v}
                iconPosition="start"
                icon={t.icon}
                label={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    {t.label}
                    <Box component="span" sx={{ px: 0.9, borderRadius: 6, fontSize: '0.66rem', fontWeight: 700, bgcolor: T.accentFaint, color: T.muted }}>{t.n}</Box>
                  </Box>
                }
              />
            ))}
          </Tabs>
        <Box sx={{ ml: 'auto', pr: 2, display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
          <Box sx={{ px: 1.25, py: 0.25, borderRadius: 6, bgcolor: alpha(T.accent, 0.08), border: `1px solid ${T.accentBorder}` }}>
            <Typography sx={{ fontSize: '0.7rem', color: T.accent, fontWeight: 700, whiteSpace: 'nowrap' }}>{activeList.length} records</Typography>
          </Box>
          <Button
            size="small"
            variant="outlined"
            startIcon={<Download sx={{ fontSize: '15px !important' }} />}
            onClick={() => handleExport(view)}
            disabled={activeList.length === 0}
            sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.75rem', borderRadius: '8px', whiteSpace: 'nowrap', color: T.accent, borderColor: T.accentBorder, bgcolor: '#fff', '&:hover': { borderColor: T.accent, bgcolor: T.accentFaint } }}
          >
            Export this tab
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<FilterAltOff sx={{ fontSize: '15px !important' }} />}
            onClick={resetFilters}
            sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.75rem', borderRadius: '8px', whiteSpace: 'nowrap', color: T.accent, borderColor: T.accentBorder, bgcolor: '#fff', '&:hover': { borderColor: T.accent, bgcolor: T.accentFaint } }}
          >
            Reset filters
          </Button>
        </Box>
          </Box>

          <Box sx={{ px: 2, py: 1.5, display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', flexShrink: 0, bgcolor: 'rgba(109,35,35,0.025)', borderBottom: `1px solid ${T.divider}` }}>
            <TextField
              size="small"
              placeholder="Search employee number, name, department…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              sx={searchSx}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlined sx={{ fontSize: 17, color: T.muted }} />
                  </InputAdornment>
                ),
              }}
            />
            <MonthPicker
              value={month}
              onChange={(v) => { onMonthChange?.(v); setPage(1); }}
              options={monthOptions.map((m) => ({ value: m.value, label: m.label }))}
            />
            <Box sx={{ flex: '1 1 210px', minWidth: 210 }}>
              <DepartmentAutocomplete
                value={dept}
                onChange={(v) => { setDept(v); setPage(1); }}
                departments={deptPickerOptions}
                allLabel="All departments"
                extraOptions={UNASSIGNED_OPTION}
                counts={view === 'noofficial' ? noOfficialByDept : view === 'notin' ? notInByDept : undefined}
                countLabel={view === 'notin' ? 'not yet in' : 'no official time'}
                placeholder="Search department…"
                fontSize="0.8rem"
                startIcon={<Business sx={{ fontSize: 16, color: dept ? T.accent : T.muted, mr: 0.75 }} />}
                inputSx={{
                  height: FIELD_H,
                  borderRadius: '10px',
                  bgcolor: dept ? alpha(T.accent, 0.06) : '#fff',
                  fontFamily: POPPINS,
                  fontWeight: dept ? 700 : 500,
                  color: dept ? T.accent : T.text,
                  pl: 1.5,
                  transition: 'all .18s',
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: dept ? alpha(T.accent, 0.5) : T.accentBorder },
                  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: T.accent },
                  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: T.accent, borderWidth: 1.5 },
                  '&.Mui-focused': { boxShadow: `0 0 0 3px ${alpha(T.accent, 0.1)}` },
                  '& .MuiAutocomplete-input': { p: '0 !important' },
                }}
              />
            </Box>
            {view === 'recent' && (
              <>
                <FilterSelect
                  icon={FaceOutlined}
                  title="Punch type"
                  value={punch}
                  onChange={(e) => { setPunch(e.target.value); setPage(1); }}
                  options={[{ value: '', label: 'All punch types' }, ...PUNCH_TYPES.map((t) => ({ value: String(t.state), label: t.label }))]}
                  minWidth={170}
                />
                <TimeRange
                  from={fromTime}
                  to={toTime}
                  onFrom={(v) => { setFromTime(v); setPage(1); }}
                  onTo={(v) => { setToTime(v); setPage(1); }}
                />
                <FilterSelect
                  icon={SwapVert}
                  title="Sort"
                  value={sortDir}
                  defaultValue="desc"
                  onChange={(e) => setSortDir(e.target.value)}
                  options={[{ value: 'desc', label: 'Latest first' }, { value: 'asc', label: 'Oldest first' }]}
                  minWidth={150}
                />
              </>
            )}
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            <Box component="table" sx={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, minWidth: 760 }}>
              <thead>
                <tr>
                  {headers.map((h) => (
                    <Box component="th" key={h} sx={th}>{h}</Box>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageItems.map((item, idx) => (
                  <Box
                    component="tr"
                    key={item.key || `${item.employeeNumber}-${idx}`}
                    onClick={view === 'recent' ? () => setDetail(item) : undefined}
                    sx={{ bgcolor: rowBg(item, idx), cursor: view === 'recent' ? 'pointer' : 'default', transition: 'background 0.3s', '&:hover': { bgcolor: 'rgba(109,35,35,0.055)' } }}
                  >
                    {(() => {
                      const r = asRow(item);
                      return (
                        <>
                          <Box component="td" sx={{ ...cellSx, fontWeight: 700 }}>{r.time ? clock(r.time) : '—'}</Box>
                          <Box component="td" sx={{ ...cellSx, color: T.muted }}>#{item.employeeNumber}</Box>
                          <Box component="td" sx={{ ...cellSx, fontWeight: 700 }}>{item.fullName || 'Unknown'}</Box>
                          <Box component="td" sx={cellSx}><DeptChip code={item.department} /></Box>
                          <Box component="td" sx={cellSx}>
                            {r.type ? <PunchPill type={r.type} /> : (
                              <Box component="span" sx={{ display: 'inline-flex', px: 1, py: 0.2, borderRadius: 6, fontSize: '0.68rem', fontWeight: 700, color: T.muted, bgcolor: '#eeeeee', whiteSpace: 'nowrap' }}>{view === 'noofficial' ? 'No official time' : 'Not yet in'}</Box>
                            )}
                          </Box>
                          <Box component="td" sx={{ ...cellSx, color: T.muted }}>{r.device || '—'}</Box>
                          <Box component="td" sx={{ ...cellSx, color: T.muted }}>{item.date || dateLabel}</Box>
                        </>
                      );
                    })()}
                  </Box>
                ))}
              </tbody>
            </Box>
            {!loading && activeList.length === 0 && (
              <Box sx={{ py: 8, textAlign: 'center' }}>
                <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.muted }}>{view === 'noofficial' ? 'Everyone has an official time (or schedules are still loading)' : 'No detections found'}</Typography>
                <Typography sx={{ fontSize: '0.78rem', color: T.faint }}>Clear the filters or wait for new detections.</Typography>
              </Box>
            )}
          </Box>

          <Box sx={{ px: 2, py: 1.25, borderTop: `1px solid ${T.divider}`, bgcolor: 'rgba(109,35,35,0.04)', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography sx={{ fontSize: '0.76rem', color: T.muted }}>
              {activeList.length
                ? `Showing ${(safePage - 1) * pageSize + 1}–${Math.min(activeList.length, safePage * pageSize)} of ${activeList.length}`
                : '0 records'}
            </Typography>
            <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <FilterSelect compact plain value={pageSize} minWidth={78} title="Rows per page" onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} options={[10, 25, 50, 100].map((n) => ({ value: n, label: String(n) }))} />
              {[{ l: '«', fn: () => goTo(1), d: safePage === 1 }, { l: '‹', fn: () => goTo(safePage - 1), d: safePage === 1 }].map(({ l, fn, d }) => (
                <IconButton key={l} size="small" onClick={fn} disabled={d} sx={pageBtnSx}><Typography sx={{ fontSize: '0.8rem', lineHeight: 1 }}>{l}</Typography></IconButton>
              ))}
              <Typography sx={{ fontSize: '0.76rem', fontWeight: 600, color: T.muted, minWidth: 54, textAlign: 'center' }}>{safePage} / {totalPages}</Typography>
              {[{ l: '›', fn: () => goTo(safePage + 1), d: safePage === totalPages }, { l: '»', fn: () => goTo(totalPages), d: safePage === totalPages }].map(({ l, fn, d }) => (
                <IconButton key={l} size="small" onClick={fn} disabled={d} sx={pageBtnSx}><Typography sx={{ fontSize: '0.8rem', lineHeight: 1 }}>{l}</Typography></IconButton>
              ))}
            </Box>
          </Box>
        </Box>

        {/* Early birds */}
        <Panel title="Early Birds · First Time-Ins" icon={<EmojiEvents />} sx={{ flex: { xl: '0 0 340px' }, width: { xs: '100%', xl: 340 }, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <Box sx={{ display: 'flex', borderBottom: `1px solid ${T.divider}`, flexShrink: 0 }}>
            {[
              { key: 'birds', label: 'Early Birds', count: earlyBirds.length, color: T.accent },
              { key: 'review', label: 'For Review', count: earlyConflicts.length, color: T.orange },
            ].map((t) => {
              const active = earlyTab === t.key;
              return (
                <Box
                  key={t.key}
                  onClick={() => setEarlyTab(t.key)}
                  sx={{ flex: 1, py: 0.9, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, cursor: 'pointer', userSelect: 'none', color: active ? t.color : T.muted, borderBottom: `2px solid ${active ? t.color : 'transparent'}`, '&:hover': { bgcolor: T.accentFaint } }}
                >
                  <Typography sx={{ fontSize: '0.75rem', fontWeight: active ? 700 : 500, color: 'inherit', lineHeight: 1 }}>{t.label}</Typography>
                  <Box sx={{ minWidth: 20, px: 0.75, borderRadius: '99px', textAlign: 'center', fontSize: '0.6rem', fontWeight: 700, lineHeight: 1.7, bgcolor: alpha(t.color, active ? 0.14 : 0.07) }}>{t.count}</Box>
                </Box>
              );
            })}
          </Box>
          {earlyTab === 'birds' && earlyBirds.length === 0 ? (
            <Typography sx={{ p: 3, fontSize: '0.78rem', color: T.faint, textAlign: 'center' }}>No time-ins yet</Typography>
          ) : earlyTab === 'review' && earlyConflicts.length === 0 ? (
            <Typography sx={{ p: 3, fontSize: '0.78rem', color: T.faint, textAlign: 'center' }}>No off-schedule time-ins</Typography>
          ) : (
            <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 1.5 }}>
              {earlyTab === 'birds' && (
              <>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, mb: 1, borderRadius: '12px', border: `1px solid ${alpha(T.gold, 0.35)}`, bgcolor: alpha(T.gold, 0.08) }}>
                <Box sx={{ width: 44, height: 44, borderRadius: '50%', bgcolor: alpha(T.gold, 0.22), color: T.gold, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <EmojiEvents sx={{ fontSize: 24 }} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, letterSpacing: 0.6, color: T.gold }}>1ST TIME-IN TODAY</Typography>
                  <Typography noWrap sx={{ fontSize: '0.95rem', fontWeight: 800, color: T.text }}>{earlyBirds[0].fullName}</Typography>
                  <Typography noWrap sx={{ fontSize: '0.7rem', color: T.muted }}>
                    {earlyBirds[0].timeIn}
                    {earlyBirds[0].department ? ` · ${earlyBirds[0].department}` : ''}
                    {earlyBirds[0].timeInDevice ? ` · ${earlyBirds[0].timeInDevice}` : ''}
                  </Typography>
                </Box>
              </Box>
              </>
              )}
              {earlyTab === 'birds' && earlyBirds.slice(1).map((p, i) => {
                const medal = ['#b0b0b0', '#b87333'][i];
                return (
                  <Box key={p.employeeNumber} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 0.75, py: 1.25, borderBottom: i < earlyBirds.length - 2 ? `1px solid ${T.divider}` : 'none' }}>
                    <Box sx={{ width: 22, height: 22, borderRadius: '50%', bgcolor: medal || '#f0f0f0', color: medal ? '#fff' : T.muted, fontSize: '0.68rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 2}</Box>
                    <Box sx={{ width: 32, height: 32, borderRadius: '50%', bgcolor: T.accentFaint, color: T.accent, border: `1px solid ${T.accentBorder}`, fontSize: '0.68rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {initials(p.fullName)}
                    </Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography noWrap sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text }}>{p.fullName}</Typography>
                      <Typography noWrap sx={{ fontSize: '0.68rem', color: T.faint }}>{p.department || 'Unassigned'} · ID {p.employeeNumber}</Typography>
                    </Box>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.green }}>{clockMin(toSecs(p.timeIn))}</Typography>
                  </Box>
                );
              })}

              {earlyTab === 'review' && (
                <Box>
                  <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, letterSpacing: 0.6, color: T.orange, mb: 0.75 }}>
                    OFF-SCHEDULE TIME-IN · NOT RANKED AS EARLY BIRDS
                  </Typography>
                  {earlyConflicts.map((p) => (
                    <Box key={p.employeeNumber} sx={{ p: 1.25, mb: 1, borderRadius: '12px', border: `1px solid ${alpha(T.orange, 0.4)}`, bgcolor: alpha(T.orange, 0.06) }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
                        <Box sx={{ width: 32, height: 32, borderRadius: '50%', bgcolor: alpha(T.orange, 0.15), color: T.orange, fontSize: '0.68rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {initials(p.fullName)}
                        </Box>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography noWrap sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text }}>{p.fullName}</Typography>
                          <Typography noWrap sx={{ fontSize: '0.68rem', color: T.faint }}>
                            {p.department || 'Unassigned'} · ID {p.employeeNumber}
                            {p.timeInDevice ? ` · ${p.timeInDevice}` : ''}
                          </Typography>
                        </Box>
                        <Box component="span" sx={{ px: 1, py: 0.2, borderRadius: 6, fontSize: '0.6rem', fontWeight: 800, color: T.orange, bgcolor: alpha(T.orange, 0.14), whiteSpace: 'nowrap' }}>
                          For Review
                        </Box>
                      </Box>
                      <Box sx={{ display: 'flex', gap: 2 }}>
                        <Box>
                          <Typography sx={{ fontSize: '0.58rem', fontWeight: 700, color: T.muted }}>Official Time In{p.official ? '' : ' (default)'}</Typography>
                          <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text }}>{clockMin(p.expectedMin * 60)}</Typography>
                        </Box>
                        <Box>
                          <Typography sx={{ fontSize: '0.58rem', fontWeight: 700, color: T.muted }}>Biometric Time In</Typography>
                          <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.orange }}>{p.timeIn}</Typography>
                        </Box>
                      </Box>
                      <Typography sx={{ fontSize: '0.66rem', color: T.muted, mt: 0.5 }}>
                        {durationLabel(p.earlyBySecs)} earlier than the official start of duty. Record kept as-is.
                      </Typography>
                    </Box>
                  ))}
                </Box>
              )}
            </Box>
          )}
        </Panel>
      </Box>

      {/* Charts */}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr', xl: '1.4fr 1fr 1fr' } }}>
        <Panel title="Arrivals by time-in" icon={<BarChartIcon />} hint={peak?.count ? `Peak ${peak.label}–${peakEnd} · ${peak.count} arrivals` : ''}>
          {renderArrivals(false)}
        </Panel>

        <Panel title="Status today" icon={<Groups />} hint="click a status to see names">
          {renderStatus(false)}
        </Panel>

        <Panel title="Department coverage" icon={<Apartment />} hint="present / active · click to list names">
          {renderCoverage(false)}
        </Panel>
      </Box>

      {/* Centered pop-up: the exact chart on the left, the names on the right */}
      <Dialog
        open={Boolean(panel)}
        onClose={() => setPanel(null)}
        maxWidth="md"
        fullWidth
        TransitionComponent={Grow}
        transitionDuration={320}
        slotProps={{
          backdrop: { sx: { backdropFilter: 'blur(4px)', bgcolor: 'rgba(40,12,12,0.38)' } },
          paper: {
            sx: {
              borderRadius: '20px',
              overflow: 'hidden',
              height: 'min(640px, calc(100vh - 48px))',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 30px 80px rgba(15,23,42,0.35)',
              '&, & *': { fontFamily: POPPINS },
            },
          },
        }}
      >
        {shownPanel && (
          <>
            <Box sx={{ height: 5, bgcolor: shownPanel.color, flexShrink: 0, transition: 'background-color .3s' }} />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 3, py: 1.75, flexShrink: 0, borderBottom: `1px solid ${T.divider}`, background: `linear-gradient(90deg, ${alpha(shownPanel.color, 0.1)}, transparent 70%)` }}>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, letterSpacing: 0.9, color: T.muted, textTransform: 'uppercase' }}>{shownPanel.sub}</Typography>
                <Typography sx={{ fontSize: '1.2rem', fontWeight: 800, color: T.text, lineHeight: 1.25 }}>{shownPanel.title}</Typography>
              </Box>
              <Box sx={{ px: 1.5, py: 0.4, borderRadius: 6, bgcolor: alpha(shownPanel.color, 0.14), color: shownPanel.color === T.grey ? T.muted : shownPanel.color, fontSize: '0.78rem', fontWeight: 800 }}>
                {shownPanel.stats.count} {shownPanel.stats.count === 1 ? 'employee' : 'employees'}
              </Box>
              <IconButton onClick={() => setPanel(null)} sx={{ border: `1px solid ${T.accentBorder}`, color: T.accent, '&:hover': { bgcolor: T.accentFaint } }}>
                <Close sx={{ fontSize: 18 }} />
              </IconButton>
            </Box>

            <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.1fr 1fr' }, gridTemplateRows: { xs: 'auto minmax(0, 1fr)', md: 'minmax(0, 1fr)' } }}>
              {/* Left: the same graph, click another segment to switch */}
              <Box sx={{ p: 2.5, bgcolor: 'rgba(109,35,35,0.025)', borderRight: { md: `1px solid ${T.divider}` }, display: 'flex', flexDirection: 'column', minWidth: 0, overflowY: 'auto' }}>
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 800, color: T.text, mb: 0.25 }}>
                  {shownPanel.kind === 'bucket' ? 'Arrivals by time-in' : shownPanel.kind === 'dept' ? 'Department coverage' : 'Status today'}
                </Typography>
                <Typography sx={{ fontSize: '0.66rem', color: T.faint, mb: 1.5 }}>Click another {shownPanel.kind === 'bucket' ? 'bar' : shownPanel.kind === 'dept' ? 'department' : 'slice'} to switch the names on the right</Typography>
                <Box sx={{ borderRadius: '14px', bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, flex: shownPanel.kind === 'dept' ? 1 : 'none', minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  {shownPanel.kind === 'bucket' ? renderArrivals(true) : shownPanel.kind === 'dept' ? renderCoverage(true) : renderStatus(true)}
                </Box>
              </Box>

              {/* Right: stats + names */}
              <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 }}>
                <Box sx={{ px: 2.5, pt: 2, pb: 1.25, flexShrink: 0 }}>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0.9 }}>
                    {[
                      ...(shownPanel.kind === 'dept'
                        ? [
                            { l: 'Coverage', v: `${shownPanel.stats.pct}%`, c: shownPanel.color },
                            { l: 'Present', v: shownPanel.stats.present, c: T.green },
                            { l: 'Not yet in', v: shownPanel.stats.absent, c: shownPanel.stats.absent ? T.red : T.muted },
                          ]
                        : [{ l: 'Of records', v: `${shownPanel.stats.pct}%`, c: shownPanel.color === T.grey ? T.muted : shownPanel.color }]),
                      ...(shownPanel.isAbsent
                        ? []
                        : [
                            { l: 'Avg time in', v: shownPanel.stats.avg },
                            ...(shownPanel.kind === 'dept' ? [] : [{ l: 'Earliest', v: shownPanel.stats.first }, { l: 'Latest', v: shownPanel.stats.last }]),
                            ...(shownPanel.stats.lateMin > 0 ? [{ l: 'Total late', v: minsLabel(shownPanel.stats.lateMin), c: T.red }] : []),
                          ]),
                    ].map((s) => (
                      <Box key={s.l} sx={{ px: 1.25, py: 0.6, borderRadius: '10px', bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                        <Typography sx={{ fontSize: '0.54rem', fontWeight: 800, letterSpacing: 0.5, color: T.muted, textTransform: 'uppercase' }}>{s.l}</Typography>
                        <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: s.c || T.text, lineHeight: 1.2 }}>{s.v}</Typography>
                      </Box>
                    ))}
                  </Box>
                  <Box sx={{ mt: 1.25, height: 4, borderRadius: 2, bgcolor: alpha(shownPanel.color, 0.15) }}>
                    <Box sx={{ height: '100%', width: `${shownPanel.stats.pct}%`, borderRadius: 2, bgcolor: shownPanel.color, transition: 'width .5s ease' }} />
                  </Box>
                </Box>
                <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 2, pb: 2, display: 'flex', flexDirection: 'column', gap: 0.9 }}>
                  {shownPanel.items.length === 0 ? (
                    <Typography sx={{ py: 6, textAlign: 'center', fontSize: '0.8rem', color: T.faint }}>No employees in this group right now</Typography>
                  ) : (
                    shownPanel.items.map((p, i) => {
                      const absent = shownPanel.isAbsent || p.status == null;
                      const meta = STATUS_META.find((s) => s.key === (absent ? 'notIn' : p.status));
                      const tone = meta?.color || T.muted;
                      const prevAbsent = i > 0 && (shownPanel.isAbsent || shownPanel.items[i - 1].status == null);
                      const groupHead = shownPanel.kind === 'dept' && (i === 0 || prevAbsent !== absent);
                      return (
                        <React.Fragment key={`${shownPanel.title}-${p.employeeNumber}`}>
                        {groupHead && (
                          <Typography sx={{ fontSize: '0.6rem', fontWeight: 800, letterSpacing: 0.8, textTransform: 'uppercase', color: absent ? T.red : T.green, mt: i === 0 ? 0 : 1, px: 0.5 }}>
                            {absent ? `Not yet in · ${shownPanel.stats.absent}` : `Present · ${shownPanel.stats.present}`}
                          </Typography>
                        )}
                        <Box
                          sx={{
                            display: 'flex', alignItems: 'center', gap: 1.25, p: 1, borderRadius: '12px', border: `1px solid ${T.divider}`, bgcolor: '#fff',
                            borderLeft: `3px solid ${tone}`, transition: 'transform .18s, box-shadow .18s',
                            animation: `${rise} .3s ease both`, animationDelay: `${Math.min(i, 12) * 22}ms`,
                            '&:hover': { transform: 'translateX(2px)', boxShadow: '0 4px 12px rgba(15,23,42,0.1)' },
                          }}
                        >
                          <Box sx={{ width: 34, height: 34, borderRadius: '50%', bgcolor: alpha(tone, 0.14), color: tone === T.grey ? T.muted : tone, fontSize: '0.7rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            {initials(p.fullName)}
                          </Box>
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text }}>{p.fullName || 'Unknown'}</Typography>
                            <Typography noWrap sx={{ fontSize: '0.66rem', color: T.faint }}>{p.department || 'Unassigned'} · ID {p.employeeNumber}</Typography>
                            {!absent && p.expectedMin != null && (
                              <Typography noWrap sx={{ fontSize: '0.64rem', color: T.muted, fontWeight: 600 }}>
                                Official time-in {clockMin(p.expectedMin * 60)}{p.official ? '' : ' (default)'}
                              </Typography>
                            )}
                          </Box>
                          <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                            {absent ? (
                              <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, color: T.muted }}>No detection</Typography>
                            ) : (
                              <>
                                <Typography sx={{ fontSize: '0.78rem', fontWeight: 800, color: p.isLate ? T.red : T.green }}>{p.arrival != null ? clockMin(p.arrival) : '—'}</Typography>
                                <Typography sx={{ fontSize: '0.6rem', fontWeight: 700, color: p.lateMin > 0 ? T.red : T.muted }}>
                                  {p.lateMin > 0 ? `${minsLabel(p.lateMin)} late` : meta?.label}
                                </Typography>
                              </>
                            )}
                          </Box>
                        </Box>
                        </React.Fragment>
                      );
                    })
                  )}
                </Box>
              </Box>
            </Box>
          </>
        )}
      </Dialog>

      <Dialog open={Boolean(detail)} onClose={() => setDetail(null)} maxWidth="xs" fullWidth PaperProps={{ sx: { '&, & *': { fontFamily: POPPINS } } }}>
        {detail && (
          <>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: '0.95rem', fontWeight: 800, color: T.accent }}>
              Detection details
              <IconButton size="small" onClick={() => setDetail(null)} sx={{ ml: 'auto' }}><Close sx={{ fontSize: 18 }} /></IconButton>
            </DialogTitle>
            <DialogContent>
              {[
                ['Employee', detail.fullName],
                ['Employee No.', `#${detail.employeeNumber}`],
                ['Department', detail.department || 'Unassigned'],
                ['Punch', detail.type.label],
                ['Time', clock(detail.time)],
                ['Date', detail.date || dateLabel],
                ['Device', detail.deviceName || '—'],
              ].map(([k, v]) => (
                <Box key={k} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, py: 0.9, borderBottom: `1px solid ${T.divider}` }}>
                  <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>{k}</Typography>
                  <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text, textAlign: 'right' }}>{v}</Typography>
                </Box>
              ))}
            </DialogContent>
          </>
        )}
      </Dialog>
    </Box>
  );
});

export default FacialLiveBoard;
