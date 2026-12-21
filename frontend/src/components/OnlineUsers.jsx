import React, { useState, useEffect, useCallback, useMemo } from 'react';
import axios from 'axios';
import {
  Box,
  Typography,
  Chip,
  CircularProgress,
  Alert,
  IconButton,
  Tooltip,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  InputAdornment,
  Collapse,
  Button,
  Select,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Snackbar,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Search as SearchIcon,
  People as PeopleIcon,
  Devices as DevicesIcon,
  KeyboardArrowDown,
  KeyboardArrowUp,
  ArrowUpward,
  UnfoldMore,
  UnfoldLess,
  DesktopWindows,
  Language,
  Security,
  Logout as LogoutIcon,
  WarningAmber as WarningIcon,
} from '@mui/icons-material';
import API_BASE_URL from '../apiConfig';
import { useSocket } from '../contexts/SocketContext';
import { getUserInfo } from '../utils/auth';
import OnlineUsersHistory from './OnlineUsersHistory';
import OnlineUsersSecurity from './OnlineUsersSecurity';
import {
  T,
  GLOBAL_CSS,
  SectionCard,
  SearchInput,
  mono,
  headCellSx,
  cellSx,
  roleStyle,
  describeDevice,
  ago,
  fmtTime,
  Pager,
  FilterPill,
  alpha,
} from './onlineUsersShared';

const FILTER_ROLES = [
  { key: 'superadmin', label: 'Superadmin' },
  { key: 'administrator', label: 'Administrator' },
  { key: 'technical', label: 'Technical' },
  { key: 'staff', label: 'Staff' },
];
const roleKey = (role) => {
  const r = String(role || '').toLowerCase();
  return r === 'admin' ? 'administrator' : r;
};

const IDLE_MS = 5 * 60 * 1000;
const isIdle = (s, now) => now - (s.lastActive ?? s.lastSeen) > IDLE_MS;

/** "SA - CLAIRISE DANIELLE GARINGAN" -> "CG" */
const initials = (name) => {
  const words = String(name || '')
    .replace(/^[A-Za-z]{1,4}\s*-\s*/, '')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return `${first}${last}`.toUpperCase();
};

const StatPill = ({ icon, value, label, tone }) => (
  <Box
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: 0.8,
      px: 1.75,
      py: 0.6,
      borderRadius: 6,
      bgcolor: tone === 'warn' ? 'rgba(237,108,2,0.1)' : alpha(T.accent, 0.06),
      border: `1px solid ${tone === 'warn' ? 'rgba(237,108,2,0.35)' : alpha(T.accent, 0.18)}`,
    }}
  >
    {icon}
    <Typography sx={{ fontSize: '0.74rem', color: tone === 'warn' ? '#a15c07' : T.accent, fontWeight: 600 }}>
      {value} {label}
    </Typography>
  </Box>
);

const SortHead = ({ label, col, sort, onSort, sx }) => {
  const active = sort.key === col;
  return (
    <TableCell sx={{ ...headCellSx, cursor: 'pointer', userSelect: 'none', ...sx }} onClick={() => onSort(col)}>
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6 }}>
        {label}
        <ArrowUpward
          sx={{
            fontSize: 12,
            opacity: active ? 1 : 0.5,
            transform: active && sort.dir === 'desc' ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.15s',
          }}
        />
      </Box>
    </TableCell>
  );
};

const logoutBtnSx = {
  width: 30,
  height: 30,
  borderRadius: 1.5,
  color: T.danger,
  border: '1px solid rgba(180,35,24,0.25)',
  bgcolor: '#fff',
  '&:hover': { bgcolor: 'rgba(180,35,24,0.08)' },
};

const COLS = 9;

function UserRow({ user, now, open, onToggle, isSelf, onForceLogout }) {
  const latest = user.sessions[0];
  const idle = user.sessions.every((x) => isIdle(x, now));
  const lastActiveAt = Math.max(...user.sessions.map((x) => x.lastActive ?? x.lastSeen));
  const multi = user.sessions.length > 1;
  const rs = roleStyle(user.role);
  const alerts = user.alerts || [];
  return (
    <>
      <TableRow
        onClick={onToggle}
        sx={{
          cursor: 'pointer',
          bgcolor: open ? T.rowOpen : 'transparent',
          '&:hover': { bgcolor: T.rowHover },
          transition: 'background-color 0.12s ease',
        }}
      >
        <TableCell sx={{ ...cellSx, pr: 0, width: 48 }}>
          <IconButton size="small" sx={{ color: T.accent }}>
            {open ? <KeyboardArrowUp fontSize="small" /> : <KeyboardArrowDown fontSize="small" />}
          </IconButton>
        </TableCell>
        <TableCell sx={cellSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ position: 'relative', flexShrink: 0 }}>
              <Box
                sx={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  bgcolor: '#f3dcdc',
                  color: T.accent,
                  fontWeight: 700,
                  fontSize: '0.74rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {initials(user.fullName)}
              </Box>
              <Box
                sx={{
                  position: 'absolute',
                  right: -1,
                  bottom: -1,
                  width: 11,
                  height: 11,
                  borderRadius: '50%',
                  bgcolor: idle ? '#f59e0b' : '#22a447',
                  border: '2px solid #fff',
                  animation: idle ? 'none' : 'onlinePulse 2.4s ease-in-out infinite',
                }}
              />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.7 }}>
                <Typography sx={{ fontWeight: 700, fontSize: '0.84rem', color: T.text, lineHeight: 1.25 }}>
                  {user.fullName || '—'}
                </Typography>
                {alerts.length > 0 && (
                  <Tooltip
                    title={
                      <Box>
                        {alerts.map((a) => (
                          <div key={a.type}>{a.message}</div>
                        ))}
                      </Box>
                    }
                  >
                    <WarningIcon sx={{ fontSize: 16, color: '#ed6c02' }} />
                  </Tooltip>
                )}
              </Box>
              <Typography sx={{ ...mono, color: T.muted, fontSize: '0.68rem' }}>{user.employeeNumber}</Typography>
            </Box>
          </Box>
        </TableCell>
        <TableCell sx={{ ...cellSx, fontSize: '0.78rem', maxWidth: 200 }}>
          <Typography noWrap sx={{ fontSize: '0.78rem', color: user.department ? T.text : T.faint }} title={user.department}>
            {user.department || '—'}
          </Typography>
        </TableCell>
        <TableCell sx={cellSx}>
          <Chip
            size="small"
            label={rs.label}
            sx={{
              height: 24,
              fontWeight: 700,
              fontSize: '0.7rem',
              borderRadius: 1.5,
              bgcolor: rs.bg,
              color: rs.color,
              border: `1px solid ${rs.border}`,
            }}
          />
        </TableCell>
        <TableCell sx={cellSx}>
          {latest?.page ? (
            <Box
              component="span"
              sx={{ ...mono, fontSize: '0.72rem', px: 1, py: 0.35, borderRadius: 1, bgcolor: alpha(T.accent, 0.06) }}
            >
              {latest.page}
            </Box>
          ) : (
            '—'
          )}
        </TableCell>
        <TableCell sx={{ ...cellSx, ...mono, fontSize: '0.76rem' }}>{latest?.ip || '—'}</TableCell>
        <TableCell sx={cellSx}>
          <Chip
            size="small"
            label={`${user.sessions.length} ${user.sessions.length === 1 ? 'session' : 'sessions'}`}
            sx={{
              height: 22,
              fontWeight: 600,
              fontSize: '0.7rem',
              bgcolor: multi ? '#fdecc8' : '#dff3e3',
              color: multi ? '#a15c07' : '#1e7a35',
            }}
          />
        </TableCell>
        <TableCell sx={{ ...cellSx, color: T.muted, fontSize: '0.78rem' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
            {ago(lastActiveAt, now)}
            {idle && (
              <Chip
                size="small"
                label="Idle"
                sx={{ height: 18, fontSize: '0.64rem', fontWeight: 700, bgcolor: '#fdecc8', color: '#a15c07' }}
              />
            )}
          </Box>
        </TableCell>
        <TableCell sx={{ ...cellSx, width: 56 }} align="right">
          {!isSelf && (
            <Tooltip title={user.sessions.length > 1 ? 'Sign out all sessions' : 'Sign out this user'}>
              <IconButton
                size="small"
                sx={logoutBtnSx}
                onClick={(e) => {
                  e.stopPropagation();
                  onForceLogout({ type: 'user', user });
                }}
              >
                <LogoutIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}
        </TableCell>
      </TableRow>
      <TableRow sx={{ bgcolor: open ? T.rowOpen : 'transparent' }}>
        <TableCell colSpan={COLS} sx={{ p: 0, borderBottom: `1px solid ${alpha(T.accent, 0.08)}` }}>
          <Collapse in={open} unmountOnExit>
            <Box sx={{ px: 3, pb: 2, pt: 0.5 }}>
              {alerts.map((a) => (
                <Alert key={a.type} severity="warning" icon={<WarningIcon fontSize="small" />} sx={{ mb: 1, borderRadius: 2, py: 0, fontSize: '0.78rem' }}>
                  {a.message}
                </Alert>
              ))}
              <Box sx={{ bgcolor: alpha(T.accent, 0.045), borderRadius: 2.5, p: 1.5 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.25, ml: 0.5 }}>
                  <DesktopWindows sx={{ fontSize: 14, color: T.muted }} />
                  <Typography sx={{ ...mono, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.08em', color: T.muted }}>
                    {user.sessions.length} {user.sessions.length === 1 ? 'SESSION' : 'SESSIONS'} OPEN
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {user.sessions.map((s) => (
                    <Box
                      key={s.socketId}
                      sx={{
                        bgcolor: '#fff',
                        borderRadius: 2,
                        px: 1.5,
                        py: 1.1,
                        display: 'grid',
                        gridTemplateColumns: { xs: '1fr', md: '2.2fr 1.4fr 2fr 1.6fr 1.2fr 40px' },
                        alignItems: 'center',
                        gap: 1.5,
                      }}
                    >
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                        <Box
                          sx={{
                            width: 30,
                            height: 30,
                            borderRadius: 1.5,
                            bgcolor: '#f7e1e1',
                            color: T.accent,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Language sx={{ fontSize: 17 }} />
                        </Box>
                        <Tooltip title={s.userAgent || ''}>
                          <Typography sx={{ fontWeight: 700, fontSize: '0.8rem' }}>{describeDevice(s.userAgent)}</Typography>
                        </Tooltip>
                      </Box>
                      {[
                        ['IP address', s.ip, true],
                        ['Current page', s.page || '—', true],
                        ['Opened', fmtTime(s.connectedAt), false],
                        [
                          'Last active',
                          isIdle(s, now)
                            ? `Idle · ${ago(s.lastActive ?? s.lastSeen, now)}`
                            : ago(s.lastActive ?? s.lastSeen, now),
                          false,
                        ],
                      ].map(([label, val, isMono]) => (
                        <Box key={label}>
                          <Typography
                            sx={{ ...mono, fontSize: '0.58rem', fontWeight: 700, letterSpacing: '0.08em', color: T.muted, textTransform: 'uppercase' }}
                          >
                            {label}
                          </Typography>
                          <Typography sx={{ ...(isMono ? { ...mono, fontSize: '0.74rem' } : { fontSize: '0.78rem' }), color: T.text }}>
                            {val}
                          </Typography>
                        </Box>
                      ))}
                      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                        {!isSelf && (
                          <Tooltip title="Sign out this session">
                            <IconButton size="small" sx={logoutBtnSx} onClick={() => onForceLogout({ type: 'session', user, session: s })}>
                              <LogoutIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                          </Tooltip>
                        )}
                      </Box>
                    </Box>
                  ))}
                </Box>
              </Box>
            </Box>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}

export default function OnlineUsers() {
  const { socket } = useSocket();
  const [tab, setTab] = useState('live'); // live | history | security
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' });
  const [expanded, setExpanded] = useState(() => new Set());
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [now, setNow] = useState(Date.now());
  const [confirm, setConfirm] = useState(null); // { type: 'user'|'session', user, session? }
  const [signingOut, setSigningOut] = useState(false);
  const [toast, setToast] = useState(null);
  const [lockedCount, setLockedCount] = useState(0);
  const myEmployeeNumber = String(getUserInfo()?.employeeNumber || '');

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const token = localStorage.getItem('token');
      const headers = { Authorization: `Bearer ${token}` };
      const res = await axios.get(`${API_BASE_URL}/online-users`, { headers });
      setData(res.data);
      setError('');
      // Badge on the Security tab; a failure here must not break the live list
      axios
        .get(`${API_BASE_URL}/online-users/security`, { headers })
        .then((r) => setLockedCount(r.data.locked.length))
        .catch(() => {});
    } catch (e) {
      setError(e.response?.data?.error || e.response?.data?.message || 'Failed to load online users');
    } finally {
      setLoading(false);
      setRefreshing(false);
      setNow(Date.now());
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Live: server pings when anyone connects / leaves / changes page; slow poll as a fallback
  useEffect(() => {
    const id = setInterval(load, 30000);
    if (socket) socket.on('presence:changed', load);
    return () => {
      clearInterval(id);
      if (socket) socket.off('presence:changed', load);
    };
  }, [socket, load]);

  // Keep "x min ago" and idle status fresh between fetches
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  const doForceLogout = async () => {
    if (!confirm) return;
    setSigningOut(true);
    try {
      const token = localStorage.getItem('token');
      const body =
        confirm.type === 'session'
          ? { socketId: confirm.session.socketId }
          : { employeeNumber: confirm.user.employeeNumber };
      await axios.post(`${API_BASE_URL}/online-users/logout`, body, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setToast({ type: 'success', message: `${confirm.user.fullName || confirm.user.employeeNumber} was signed out.` });
      setConfirm(null);
      load();
    } catch (e) {
      setToast({ type: 'error', message: e.response?.data?.error || 'Could not sign the user out.' });
    } finally {
      setSigningOut(false);
    }
  };

  const allUsers = data?.users || [];

  const roleCounts = useMemo(() => {
    const c = {};
    allUsers.forEach((u) => {
      const k = roleKey(u.role);
      c[k] = (c[k] || 0) + 1;
    });
    return c;
  }, [allUsers]);

  const departments = useMemo(
    () => [...new Set(allUsers.map((u) => u.department).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [allUsers],
  );
  const alertCount = useMemo(() => allUsers.filter((u) => (u.alerts || []).length > 0).length, [allUsers]);

  const filtered = useMemo(() => {
    const qText = search.trim().toLowerCase();
    let list = allUsers;
    if (roleFilter !== 'all') list = list.filter((u) => roleKey(u.role) === roleFilter);
    if (deptFilter !== 'all') list = list.filter((u) => u.department === deptFilter);
    if (onlyAlerts) list = list.filter((u) => (u.alerts || []).length > 0);
    if (qText) {
      list = list.filter((u) =>
        [u.fullName, u.employeeNumber, u.role, u.department, ...u.sessions.flatMap((s) => [s.ip, s.page])]
          .join(' ')
          .toLowerCase()
          .includes(qText),
      );
    }
    const val = {
      name: (u) => String(u.fullName || '').toLowerCase(),
      dept: (u) => String(u.department || '').toLowerCase(),
      role: (u) => roleKey(u.role),
      page: (u) => String(u.sessions[0]?.page || '').toLowerCase(),
      ip: (u) => String(u.sessions[0]?.ip || ''),
      sessions: (u) => u.sessions.length,
    }[sort.key];
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * dir;
    });
  }, [allUsers, search, roleFilter, deptFilter, onlyAlerts, sort]);

  // Back to page 1 whenever the result set changes shape
  useEffect(() => {
    setPage(0);
  }, [search, roleFilter, deptFilter, onlyAlerts, rowsPerPage]);

  // A department that nobody is online in any more must not leave the list empty
  useEffect(() => {
    if (deptFilter !== 'all' && !departments.includes(deptFilter)) setDeptFilter('all');
  }, [departments, deptFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const safePage = Math.min(page, pageCount - 1);
  const paged = filtered.slice(safePage * rowsPerPage, safePage * rowsPerPage + rowsPerPage);
  const filteredSessions = filtered.reduce((n, u) => n + u.sessions.length, 0);

  const onSort = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));

  const toggle = (id) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allOpen = paged.length > 0 && paged.every((u) => expanded.has(u.employeeNumber));
  const toggleAll = () =>
    setExpanded((prev) => {
      const next = new Set(prev);
      paged.forEach((u) => (allOpen ? next.delete(u.employeeNumber) : next.add(u.employeeNumber)));
      return next;
    });

  const TabButton = ({ id, label, count, danger }) => {
    const active = tab === id;
    return (
      <Box
        onClick={() => setTab(id)}
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 1,
          px: 2,
          height: 36,
          borderRadius: 999,
          cursor: 'pointer',
          userSelect: 'none',
          fontSize: '0.8rem',
          fontWeight: 700,
          color: active ? '#fff' : T.accent,
          bgcolor: active ? T.accent : 'transparent',
          '&:hover': { bgcolor: active ? T.accent : T.accentFaint },
          transition: 'all 0.15s ease',
        }}
      >
        {label}
        {count > 0 && (
          <Box
            sx={{
              minWidth: 20,
              height: 20,
              px: 0.6,
              borderRadius: 999,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.68rem',
              fontWeight: 700,
              color: '#fff',
              bgcolor: danger ? T.danger : active ? 'rgba(255,255,255,0.25)' : T.accentMid,
            }}
          >
            {count}
          </Box>
        )}
      </Box>
    );
  };

  return (
    <Box
      sx={{
        // Match the other System Administration pages' width
        py: { xs: 1, md: 2 },
        mt: { xs: 0, md: -2 },
        mb: { xs: 1, md: 2 },
        width: '100vw',
        maxWidth: '100%',
        position: 'relative',
        left: '64%',
        transform: 'translateX(-63%)',
        px: { xs: 2, sm: 2.5, md: 4 },
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        height: { xs: 'auto', md: 'calc(100vh - 130px)' },
        minHeight: { md: 'calc(100vh - 150px)' },
        overflow: { md: 'hidden' },
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <style>{GLOBAL_CSS}</style>

      {/* Hero */}
      <SectionCard sx={{ mb: 1.75, flexShrink: 0, width: '100%' }}>
        <Box
          sx={{
            px: 3,
            py: 1.5,
            background: 'linear-gradient(135deg,#fbeeee 0%,#f3dcdc 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1.5,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Security sx={{ fontSize: 26, color: T.accent }} />
            <Box>
              <Typography sx={{ fontSize: '1rem', fontWeight: 800, color: T.text, lineHeight: 1.2 }}>Online Users</Typography>
              <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontWeight: 500 }}>
                Everyone signed in right now, and where the system is open · live
              </Typography>
            </Box>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <StatPill
              icon={<PeopleIcon sx={{ fontSize: 15, color: T.accent }} />}
              value={data?.totalUsers ?? '—'}
              label={data?.totalUsers === 1 ? 'user online' : 'users online'}
            />
            <StatPill
              icon={<DevicesIcon sx={{ fontSize: 15, color: T.accent }} />}
              value={data?.totalSessions ?? '—'}
              label={data?.totalSessions === 1 ? 'open session' : 'open sessions'}
            />
            {alertCount > 0 && (
              <StatPill
                tone="warn"
                icon={<WarningIcon sx={{ fontSize: 15, color: '#ed6c02' }} />}
                value={alertCount}
                label={alertCount === 1 ? 'alert' : 'alerts'}
              />
            )}
            <Tooltip title="Refresh">
              <span>
                <IconButton
                  size="small"
                  onClick={load}
                  disabled={refreshing}
                  sx={{
                    width: 36,
                    height: 36,
                    bgcolor: '#fff',
                    border: `1px solid ${alpha(T.accent, 0.25)}`,
                    borderRadius: 1.5,
                    color: T.accent,
                    '&:hover': { bgcolor: T.accentFaint },
                  }}
                >
                  {refreshing ? <CircularProgress size={14} sx={{ color: T.accent }} /> : <RefreshIcon sx={{ fontSize: 17 }} />}
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        </Box>
        <Box sx={{ px: 2, py: 0.75, display: 'flex', gap: 0.5, borderTop: `1px solid ${T.accentBorder}`, bgcolor: '#fff' }}>
          <TabButton id="live" label="Online now" count={data?.totalUsers || 0} />
          <TabButton id="history" label="Login history" count={0} />
          <TabButton id="security" label="Security" count={lockedCount} danger />
        </Box>
      </SectionCard>

      {tab === 'history' && <OnlineUsersHistory />}
      {tab === 'security' && <OnlineUsersSecurity onCounts={setLockedCount} />}

      {tab === 'live' && (
        <>
          {error && (
            <Alert severity="error" sx={{ mb: 1.5, borderRadius: 2, flexShrink: 0 }}>
              {error}
            </Alert>
          )}

          <SectionCard sx={{ width: '100%', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {/* Toolbar */}
            <Box sx={{ px: 2.5, py: 2, display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', flexShrink: 0 }}>
              <SearchInput
                size="small"
                placeholder="Search name, employee no., department, IP or page"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                sx={{ flex: '1 1 320px', maxWidth: 440, '& .MuiOutlinedInput-root': { height: 40 } }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon sx={{ fontSize: 18, color: T.accentMid }} />
                    </InputAdornment>
                  ),
                }}
              />
              <FilterPill active={roleFilter === 'all'} label="All" count={allUsers.length} onClick={() => setRoleFilter('all')} />
              {FILTER_ROLES.filter((r) => roleCounts[r.key]).map((r) => (
                <FilterPill
                  key={r.key}
                  active={roleFilter === r.key}
                  label={r.label}
                  count={roleCounts[r.key]}
                  onClick={() => setRoleFilter(r.key)}
                />
              ))}
              {alertCount > 0 && (
                <FilterPill active={onlyAlerts} label="⚠ Alerts" count={alertCount} onClick={() => setOnlyAlerts((v) => !v)} />
              )}
              {departments.length > 0 && (
                <Select
                  size="small"
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  displayEmpty
                  sx={{
                    height: 38,
                    minWidth: 170,
                    maxWidth: 240,
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    borderRadius: 999,
                    '& fieldset': { borderColor: T.accentBorder },
                    '&:hover fieldset': { borderColor: T.accentMid },
                    '&.Mui-focused fieldset': { borderColor: T.accent },
                  }}
                >
                  <MenuItem value="all">All departments</MenuItem>
                  {departments.map((d) => (
                    <MenuItem key={d} value={d} sx={{ fontSize: '0.82rem' }}>
                      {d}
                    </MenuItem>
                  ))}
                </Select>
              )}
              <Box sx={{ flex: 1 }} />
              <Button
                onClick={toggleAll}
                startIcon={allOpen ? <UnfoldLess sx={{ fontSize: 16 }} /> : <UnfoldMore sx={{ fontSize: 16 }} />}
                sx={{
                  height: 38,
                  px: 2,
                  borderRadius: 1.5,
                  textTransform: 'none',
                  fontWeight: 600,
                  fontSize: '0.8rem',
                  color: T.text,
                  bgcolor: '#fff',
                  border: `1px solid ${T.accentBorder}`,
                  '&:hover': { bgcolor: T.accentFaint, borderColor: T.accentMid },
                }}
              >
                {allOpen ? 'Collapse all' : 'Expand all'}
              </Button>
            </Box>

            {/* Table */}
            <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
              {loading ? (
                <Box sx={{ py: 8, textAlign: 'center' }}>
                  <CircularProgress size={28} sx={{ color: T.accent }} />
                </Box>
              ) : (
                <Table stickyHeader size="small" sx={{ width: '100%', minWidth: 1000 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ ...headCellSx, width: 48 }} />
                      <SortHead label="User" col="name" sort={sort} onSort={onSort} />
                      <SortHead label="Department" col="dept" sort={sort} onSort={onSort} />
                      <SortHead label="Role" col="role" sort={sort} onSort={onSort} />
                      <SortHead label="Current page" col="page" sort={sort} onSort={onSort} />
                      <SortHead label="IP address" col="ip" sort={sort} onSort={onSort} />
                      <SortHead label="Sessions" col="sessions" sort={sort} onSort={onSort} />
                      <TableCell sx={headCellSx}>Last active</TableCell>
                      <TableCell sx={{ ...headCellSx, width: 56 }} />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {paged.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={COLS} align="center" sx={{ py: 8, borderBottom: 'none' }}>
                          <PeopleIcon sx={{ fontSize: 40, color: alpha(T.accent, 0.25), mb: 1 }} />
                          <Typography sx={{ fontWeight: 600, color: T.accent, fontSize: '0.9rem' }}>No users online</Typography>
                          <Typography sx={{ color: T.muted, fontSize: '0.78rem', mt: 0.5 }}>
                            Signed-in users will appear here while the system is open
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ) : (
                      paged.map((u) => (
                        <UserRow
                          key={u.employeeNumber}
                          user={u}
                          now={now}
                          open={expanded.has(u.employeeNumber)}
                          onToggle={() => toggle(u.employeeNumber)}
                          isSelf={u.employeeNumber === myEmployeeNumber}
                          onForceLogout={setConfirm}
                        />
                      ))
                    )}
                  </TableBody>
                </Table>
              )}
            </Box>

            {/* Footer */}
            <Box
              sx={{
                px: 2.5,
                py: 1.5,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 1.5,
                borderTop: `1px solid ${alpha(T.accent, 0.08)}`,
              }}
            >
              <Box>
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.text }}>
                  Showing {filtered.length === 0 ? 0 : safePage * rowsPerPage + 1}–
                  {Math.min((safePage + 1) * rowsPerPage, filtered.length)} of {filtered.length}{' '}
                  {filtered.length === 1 ? 'user' : 'users'} · {filteredSessions} {filteredSessions === 1 ? 'session' : 'sessions'}
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.7, mt: 0.2 }}>
                  <Box
                    sx={{
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      bgcolor: '#22a447',
                      animation: 'onlinePulse 2s ease-in-out infinite',
                    }}
                  />
                  <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>
                    {socket ? 'Updating live' : 'Refreshing every 30s'}
                  </Typography>
                </Box>
              </Box>
              <Pager page={safePage} pageCount={pageCount} rowsPerPage={rowsPerPage} onPage={setPage} onRowsPerPage={setRowsPerPage} />
            </Box>
          </SectionCard>
        </>
      )}

      <Dialog open={!!confirm} onClose={() => !signingOut && setConfirm(null)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle sx={{ fontWeight: 800, fontSize: '1rem', color: T.accent }}>
          {confirm?.type === 'session' ? 'Sign out this session?' : 'Sign out this user?'}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '0.86rem', color: T.text }}>
            <b>{confirm?.user?.fullName || confirm?.user?.employeeNumber}</b>
            {confirm?.type === 'session'
              ? ` will be signed out of ${describeDevice(confirm?.session?.userAgent)} (${confirm?.session?.ip}).`
              : confirm?.user?.sessions?.length > 1
                ? ` will be signed out of all ${confirm.user.sessions.length} open sessions.`
                : ' will be signed out right now.'}
          </Typography>
          <Typography sx={{ fontSize: '0.78rem', color: T.muted, mt: 1 }}>
            They return to the login page immediately and any unsaved work on their screen is lost. This is recorded in the audit log.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirm(null)} disabled={signingOut} sx={{ textTransform: 'none', color: T.muted, fontWeight: 600 }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={doForceLogout}
            disabled={signingOut}
            sx={{ textTransform: 'none', fontWeight: 700, bgcolor: T.danger, '&:hover': { bgcolor: '#912018' } }}
          >
            {signingOut ? 'Signing out…' : 'Sign out'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {toast ? (
          <Alert severity={toast.type} variant="filled" onClose={() => setToast(null)} sx={{ borderRadius: 2, fontWeight: 600 }}>
            {toast.message}
          </Alert>
        ) : null}
      </Snackbar>
    </Box>
  );
}
