import React, { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  Box,
  Typography,
  Button,
  IconButton,
  InputAdornment,
  TextField,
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
  Sensors,
  Groups,
  Login,
  Logout,
  Business,
  Close,
  BarChart as BarChartIcon,
  DonutLarge,
  Apartment,
  TableChart as TableChartIcon,
  History,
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
  ReferenceLine,
  Tooltip as RechartTooltip,
} from 'recharts';
import {
  downloadStyledExcel,
  excelTimestamp,
  excelExporterName,
} from '../../utils/styledExcelExport';
import { logDownloadAudit } from '../../utils/auditOutput';
import { getUserInfo } from '../../utils/auth';

const T = {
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

const rise = keyframes`
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
`;

const CUTOFF_MIN = 8 * 60; // 8:00 AM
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
const clockMin = (secs) => {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const durationLabel = (secs) => {
  const mins = Math.floor(secs / 60);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return [h && `${h} hr${h > 1 ? 's' : ''}`, m && `${m} min`].filter(Boolean).join(' ') || '0 min';
};
const initials = (name) =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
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

const KpiTile = ({ icon, label, value, total, sub, accent, valueColor, progress }) => (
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

const nativeSelectSx = {
  height: 36,
  px: 1.25,
  fontFamily: POPPINS,
  fontSize: '0.8rem',
  color: T.text,
  bgcolor: '#fff',
  border: '1px solid rgba(0,0,0,0.2)',
  borderRadius: '6px',
  outline: 'none',
  cursor: 'pointer',
  '&:focus': { borderColor: T.accent },
};
const fieldSx = {
  '& .MuiOutlinedInput-root': {
    fontSize: '0.8rem',
    borderRadius: '6px',
    bgcolor: '#fff',
    '& fieldset': { borderColor: 'rgba(0,0,0,0.2)' },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent },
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
const schedMinutes = (v) => {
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

const normalizeEvents = (raw, departmentMap) =>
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
const buildPeople = (events, expectedFor, byDate = false) => {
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
    const { minutes: expectedMin, official } = expectedFor(p.employeeNumber);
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
    weekday = '',
    loading = false,
    rosterUsers = [],
    departmentMap = {},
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
    () => (month ? buildPeople(monthEvents, () => ({ minutes: CUTOFF_MIN, official: false }), true) : []),
    [month, monthEvents],
  );
  const listEvents = month ? monthEvents : events;
  const listPeople = month ? monthPeople : people;

  const presentSet = useMemo(() => new Set(people.map((p) => p.employeeNumber)), [people]);
  const notIn = useMemo(() => roster.filter((u) => !presentSet.has(u.employeeNumber)), [roster, presentSet]);

  const counts = useMemo(() => {
    const c = { onTime: 0, late: 0, onBreak: 0, special: 0, timedOut: 0 };
    people.forEach((p) => {
      c[p.status] += 1;
    });
    return { ...c, notIn: notIn.length };
  }, [people, notIn]);
  const officialCount = people.filter((p) => p.official).length;
  const onTimeTotal = people.filter((p) => !p.isLate).length;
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
    return buckets.map((b) => ({ ...b, late: b.start >= CUTOFF_MIN }));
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

  const deptOptions = useMemo(
    () => [...new Set([...roster.map((u) => u.department), ...people.map((p) => p.department)].filter(Boolean))].sort(),
    [roster, people],
  );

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

  const activeList = view === 'recent' ? filteredEvents : view === 'summary' ? filteredPeople : filteredNotIn;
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

  const handleExport = () => {
    const stamp = month || dateLabel || new Date().toISOString().slice(0, 10);
    const filename = `Facial-Live-Detections_${stamp}.xlsx`;
    const common = { subtitle: `Facial Recognition Device · ${month || dateLabel || 'Today'}`, filtersLabel };
    downloadStyledExcel({
      filename,
      sheetName: 'Recent Activity',
      title: 'Facial Recognition Device Detections',
      generatedAt: excelTimestamp(),
      exportedBy: excelExporterName(getUserInfo()),
      ...common,
      sheets: [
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
      ],
    });
    logDownloadAudit({
      module: 'Attendance',
      item: 'Facial Recognition Device Detections',
      format: 'Excel',
      fileName: filename,
    });
  };

  useImperativeHandle(ref, () => ({ exportReport: handleExport, canExport: events.length > 0 }));

  const headers = ['Time', 'Employee No.', 'Full Name', 'Department', 'Punch', 'Device', 'Date'];
  // Every tab renders the same columns; Daily Summary shows each employee's latest detection
  const asRow = (item) => {
    if (view === 'recent') return { time: item.time, type: item.type, device: item.deviceName };
    if (view === 'summary') return { time: item.last?.time, type: item.last?.type, device: item.last?.deviceName };
    return { time: '', type: null, device: '' };
  };

  const cellSx = { fontSize: '0.76rem', color: T.text, py: 1.1, px: 2, borderBottom: `1px solid ${T.divider}` };
  const th = { bgcolor: T.accentMid, color: '#fff', fontWeight: 700, fontSize: '0.72rem', py: 1, px: 2, textAlign: 'left', position: 'sticky', top: 0, zIndex: 1, whiteSpace: 'nowrap' };

  const rowBg = (item, idx) => (newKeys && item.key && newKeys.has(item.key) ? '#e8f5e9' : idx % 2 === 0 ? '#fff' : '#fcf8f8');

  const selectBucket = (b) => b && setPanel({ kind: 'bucket', id: b.label });
  const selectStatus = (key) => setPanel({ kind: 'status', id: key });
  const selectDept = (code) => setPanel({ kind: 'dept', id: code });
  const panelDept = (code) => togglePanel({ kind: 'dept', id: code });

  const renderArrivals = (popup) => (
          <Box sx={{ height: popup ? 360 : 250, px: 1, pt: 1, display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ flex: 1, minHeight: 0 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={arrivalBuckets} margin={{ top: 24, right: 14, left: -12, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={T.divider} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: T.muted }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: T.muted }} axisLine={false} tickLine={false} />
                  <RechartTooltip cursor={{ fill: T.accentFaint }} formatter={(v) => [v, 'Arrivals']} />
                  <ReferenceLine x="8:00" stroke={T.red} strokeDasharray="3 3" label={{ value: '8:00 cut-off', position: 'top', fontSize: 10, fontWeight: 700, fill: T.red }} />
                  <Bar dataKey="count" radius={[3, 3, 0, 0]} cursor="pointer" onClick={(d, _i, e) => (popup ? selectBucket : panelBucket)(d?.payload || d, e)} label={{ position: 'top', fontSize: 10, fontWeight: 700, fill: T.text }} animationDuration={600}>
                    {arrivalBuckets.map((b) => (
                      <Cell
                        key={b.label}
                        fill={b.late ? '#e57373' : T.accentMid}
                        fillOpacity={panel?.kind === 'bucket' && panel.id !== b.label ? 0.25 : 1}
                        stroke={panel?.kind === 'bucket' && panel.id === b.label ? T.accent : 'none'}
                        strokeWidth={2}
                        style={{ transition: 'fill-opacity .25s' }}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 1.5, py: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
                <Box sx={{ width: 9, height: 9, borderRadius: '2px', bgcolor: T.accentMid }} />
                <Typography sx={{ fontSize: '0.68rem', color: T.muted }}>On time</Typography>
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
                <Box sx={{ width: 9, height: 9, borderRadius: '2px', bgcolor: '#e57373' }} />
                <Typography sx={{ fontSize: '0.68rem', color: T.muted }}>Late (after 8:00 AM)</Typography>
              </Box>
              <Typography sx={{ fontSize: '0.68rem', color: T.faint, ml: 'auto' }}>30-minute intervals</Typography>
            </Box>
          </Box>
  );

  const renderStatus = (popup) => (
          <Box sx={{ height: popup ? 'auto' : 250, py: popup ? 3 : 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3, px: 2, flexWrap: 'wrap' }}>
            <Box sx={{ position: 'relative', width: popup ? 210 : 150, height: popup ? 210 : 150 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={STATUS_META.map((s) => ({ name: s.label, value: counts[s.key], color: s.color })).filter((d) => d.value > 0)}
                    dataKey="value"
                    innerRadius={popup ? 68 : 48}
                    outerRadius={popup ? 100 : 72}
                    startAngle={90}
                    endAngle={-270}
                    stroke="#fff"
                    strokeWidth={1}
                    cursor="pointer"
                    onClick={(d, _i, e) => {
                      const key = STATUS_META.find((s) => s.label === (d?.name || d?.payload?.name))?.key;
                      if (key) (popup ? selectStatus : panelStatus)(key, e);
                    }}
                  >
                    {STATUS_META.filter((s) => counts[s.key] > 0).map((s) => (
                      <Cell
                        key={s.key}
                        fill={s.color}
                        fillOpacity={panel?.kind === 'status' && panel.id !== s.key ? 0.25 : 1}
                        style={{ transition: 'fill-opacity .25s' }}
                      />
                    ))}
                  </Pie>
                  <RechartTooltip />
                </PieChart>
              </ResponsiveContainer>
              <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <Typography sx={{ fontSize: '1.5rem', fontWeight: 800, color: T.text, lineHeight: 1 }}>{people.length}</Typography>
                <Typography sx={{ fontSize: '0.6rem', color: T.muted }}>of {roster.length} present</Typography>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.9, minWidth: 190 }}>
              {STATUS_META.map((s) => (
                <Box
                  key={s.key}
                  onClick={(e) => (popup ? selectStatus : panelStatus)(s.key, e)}
                  sx={{
                    display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', borderRadius: '6px', px: 0.5, transition: 'all .2s',
                    opacity: panel?.kind === 'status' && panel.id !== s.key ? 0.4 : 1,
                    bgcolor: panel?.kind === 'status' && panel.id === s.key ? alpha(s.color, 0.12) : 'transparent',
                    '&:hover': { bgcolor: T.accentFaint, opacity: 1 },
                  }}
                >
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: s.color }} />
                  <Typography sx={{ fontSize: '0.76rem', color: T.text, flex: 1 }}>{s.label}</Typography>
                  <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: T.text }}>{counts[s.key]}</Typography>
                  <Typography sx={{ fontSize: '0.64rem', color: T.faint, width: 32, textAlign: 'right' }}>
                    {roster.length ? Math.round((counts[s.key] / roster.length) * 100) : 0}%
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>
  );

  const renderCoverage = (popup) => (
          <Box sx={{ height: popup ? '100%' : 250, overflowY: 'auto', p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.1 }}>
            {coverage.map((d) => (
              <Box
                key={d.code}
                onClick={() => (popup ? selectDept : panelDept)(d.code)}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1.25, cursor: 'pointer', borderRadius: '6px', px: 0.5, py: 0.25, transition: 'all .2s',
                  opacity: panel?.kind === 'dept' && panel.id !== d.code ? 0.4 : 1,
                  bgcolor: panel?.kind === 'dept' && panel.id === d.code ? T.accentFaint : 'transparent',
                  boxShadow: panel?.kind === 'dept' && panel.id === d.code ? `inset 3px 0 0 ${T.accent}` : 'none',
                  '&:hover': { bgcolor: T.accentFaint, opacity: 1 },
                }}
              >
                <Typography noWrap sx={{ width: popup ? 96 : 78, fontSize: '0.74rem', fontWeight: 800, color: T.text }}>{d.code}</Typography>
                <Box sx={{ flex: 1, height: 7, borderRadius: 4, bgcolor: alpha(T.accent, 0.1) }}>
                  <Box sx={{ height: '100%', width: `${d.pct}%`, borderRadius: 4, bgcolor: d.pct >= 75 ? T.green : T.accentMid }} />
                </Box>
                <Typography sx={{ width: 34, fontSize: '0.72rem', fontWeight: 800, color: d.pct >= 75 ? T.green : T.accent, textAlign: 'right' }}>{d.pct}%</Typography>
                <Typography sx={{ width: 46, fontSize: '0.7rem', color: T.muted, textAlign: 'right' }}>{d.present}/{d.active}</Typography>
              </Box>
            ))}
            {coverage.length === 0 && <Typography sx={{ fontSize: '0.78rem', color: T.faint, textAlign: 'center', mt: 4 }}>No department data</Typography>}
          </Box>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, '&, & *': { fontFamily: POPPINS } }}>
      {/* KPI row */}
      <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
        <KpiTile icon={<Groups />} label="Present today" accent={T.accent} value={people.length} total={roster.length} sub={`${rate}% attendance rate`} progress={rate} />
        <KpiTile icon={<TaskAlt />} label="On time" accent={T.green} value={onTimeTotal} sub={`${officialCount > 0 ? 'by official time' : 'by 8:00 AM'} · avg arrival ${avgArrival}`} progress={people.length ? (onTimeTotal / people.length) * 100 : 0} />
        <KpiTile icon={<Schedule />} label="Late" accent={T.red} valueColor={T.red} value={lateTotal} sub={`${lateMinutes.toLocaleString()} total minutes late`} progress={people.length ? (lateTotal / people.length) * 100 : 0} />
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
            startIcon={<FilterAltOff sx={{ fontSize: '15px !important' }} />}
            onClick={resetFilters}
            sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.75rem', borderRadius: '8px', whiteSpace: 'nowrap', color: T.accent, borderColor: T.accentBorder, bgcolor: '#fff', '&:hover': { borderColor: T.accent, bgcolor: T.accentFaint } }}
          >
            Reset filters
          </Button>
        </Box>
          </Box>

          <Box sx={{ px: 2, py: 1.5, display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', flexShrink: 0 }}>
            <TextField
              size="small"
              placeholder="Search employee number, name, department…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              sx={{ flex: '1 1 220px', minWidth: 180, ...fieldSx }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchOutlined sx={{ fontSize: 16, color: T.muted }} />
                  </InputAdornment>
                ),
              }}
            />
            <Box component="select" value={month} onChange={(e) => { onMonthChange?.(e.target.value); setPage(1); }} sx={nativeSelectSx} title="Month">
              <option value="">Today</option>
              {monthOptions.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </Box>
            <Box component="select" value={dept} onChange={(e) => { setDept(e.target.value); setPage(1); }} sx={{ ...nativeSelectSx, flex: '1 1 160px', minWidth: 140 }}>
              <option value="">All departments</option>
              <option value="__none__">Unassigned</option>
              {deptOptions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </Box>
            {view === 'recent' && (
              <>
                <Box component="select" value={punch} onChange={(e) => { setPunch(e.target.value); setPage(1); }} sx={nativeSelectSx}>
                  <option value="">All punch types</option>
                  {PUNCH_TYPES.map((t) => (
                    <option key={t.state} value={String(t.state)}>{t.label}</option>
                  ))}
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>Time from</Typography>
                  <TextField size="small" type="time" value={fromTime} onChange={(e) => { setFromTime(e.target.value); setPage(1); }} sx={{ width: 118, ...fieldSx }} />
                  <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>to</Typography>
                  <TextField size="small" type="time" value={toTime} onChange={(e) => { setToTime(e.target.value); setPage(1); }} sx={{ width: 118, ...fieldSx }} />
                </Box>
                <Box component="select" value={sortDir} onChange={(e) => setSortDir(e.target.value)} sx={nativeSelectSx}>
                  <option value="desc">Latest first</option>
                  <option value="asc">Oldest first</option>
                </Box>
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
                              <Box component="span" sx={{ display: 'inline-flex', px: 1, py: 0.2, borderRadius: 6, fontSize: '0.68rem', fontWeight: 700, color: T.muted, bgcolor: '#eeeeee', whiteSpace: 'nowrap' }}>Not yet in</Box>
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
                <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.muted }}>No detections found</Typography>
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
              <Box component="select" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }} sx={{ ...nativeSelectSx, height: 30, fontSize: '0.76rem' }}>
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </Box>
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
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1.4fr 1fr 1fr' } }}>
        <Panel title="Arrivals by time-in" icon={<BarChartIcon />} hint={peak?.count ? `Peak ${peak.label}–${peakEnd} · ${peak.count} arrivals` : ''}>
          {renderArrivals(false)}
        </Panel>

        <Panel title="Status today" icon={<DonutLarge />} hint="of active employees">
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
                            ...(shownPanel.stats.lateMin > 0 ? [{ l: 'Late minutes', v: shownPanel.stats.lateMin.toLocaleString(), c: T.red }] : []),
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
                          </Box>
                          <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                            {absent ? (
                              <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, color: T.muted }}>No detection</Typography>
                            ) : (
                              <>
                                <Typography sx={{ fontSize: '0.78rem', fontWeight: 800, color: p.isLate ? T.red : T.green }}>{p.arrival != null ? clockMin(p.arrival) : '—'}</Typography>
                                <Typography sx={{ fontSize: '0.6rem', fontWeight: 700, color: p.lateMin > 0 ? T.red : T.muted }}>
                                  {p.lateMin > 0 ? `${p.lateMin} min late` : meta?.label}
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
