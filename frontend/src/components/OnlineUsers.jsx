import React, { useState, useEffect, useCallback, useMemo } from 'react';
import axios from 'axios';
import {
  Box,
  Typography,
  Card,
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
  TextField,
  InputAdornment,
  Collapse,
  alpha,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import {
  Refresh as RefreshIcon,
  Search as SearchIcon,
  People as PeopleIcon,
  Devices as DevicesIcon,
  KeyboardArrowDown,
  KeyboardArrowUp,
  Circle as CircleIcon,
  Security,
} from '@mui/icons-material';
import API_BASE_URL from '../apiConfig';
import { useSocket } from '../contexts/SocketContext';

/* ── Design tokens (same as Admin Action Trail / Audit Logs) ── */
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  rowOdd: 'rgba(109,35,35,0.025)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  online: '#2e7d32',
};

const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
  @keyframes onlinePulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  html { overflow-y: scroll; scrollbar-gutter: stable; }
`;

const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: `0.5px solid ${T.accentBorder}`,
  overflow: 'hidden',
  background: T.surface,
});

const FieldInput = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 8,
    fontSize: '0.875rem',
    backgroundColor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
  },
});

const headCellSx = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '0.6rem',
  fontWeight: 700,
  color: '#fff',
  textTransform: 'uppercase',
  letterSpacing: '0.1em',
  borderBottom: 'none',
  bgcolor: T.accent,
  py: 0.75,
  px: 1.5,
  whiteSpace: 'nowrap',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

const subHeadCellSx = {
  ...headCellSx,
  bgcolor: T.accentFaint,
  color: T.accent,
  position: 'static',
};

const cellSx = { px: 1.5, py: 1.1, verticalAlign: 'middle', fontSize: '0.82rem', color: T.text };
const monoSx = { fontFamily: "'JetBrains Mono', monospace", fontSize: '0.76rem' };

const roleLabel = (role) => {
  const r = String(role || '').toLowerCase();
  if (r === 'superadmin') return 'Superadmin';
  if (r === 'technical') return 'Technical';
  if (r === 'administrator' || r === 'admin') return 'Administrator';
  if (r === 'staff') return 'Staff';
  return role || '—';
};

/** "Chrome on Windows" style summary from a user-agent string. */
const describeDevice = (ua) => {
  const s = String(ua || '');
  if (!s || s === 'unknown') return 'Unknown device';
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera/.test(s)
      ? 'Opera'
      : /Firefox\//.test(s)
        ? 'Firefox'
        : /Chrome\//.test(s)
          ? 'Chrome'
          : /Safari\//.test(s)
            ? 'Safari'
            : 'Browser';
  const os = /Windows/.test(s)
    ? 'Windows'
    : /Android/.test(s)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(s)
        ? 'iOS'
        : /Mac OS/.test(s)
          ? 'macOS'
          : /Linux/.test(s)
            ? 'Linux'
            : 'Unknown OS';
  const mobile = /Mobile|Android|iPhone/.test(s) ? ' (mobile)' : '';
  return `${browser} on ${os}${mobile}`;
};

const ago = (ms, now) => {
  const sec = Math.max(0, Math.round((now - ms) / 1000));
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m ago`;
};

const fmtTime = (ms) =>
  new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const StatPill = ({ icon, value, label }) => (
  <Box
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: 1,
      px: 2,
      py: 0.7,
      borderRadius: 6,
      bgcolor: alpha(T.accent, 0.09),
      border: `1px solid ${alpha(T.accent, 0.18)}`,
    }}
  >
    {icon}
    <Typography sx={{ fontSize: '0.78rem', color: T.accent, fontWeight: 700 }}>
      {value} {label}
    </Typography>
  </Box>
);

function UserRow({ user, now }) {
  const [open, setOpen] = useState(false);
  const latest = user.sessions[0];
  const multi = user.sessions.length > 1;
  return (
    <>
      <TableRow
        hover
        onClick={() => setOpen((o) => !o)}
        sx={{
          cursor: 'pointer',
          '&:nth-of-type(4n+1)': { bgcolor: T.rowOdd },
          '&:hover': { bgcolor: T.rowHover },
          transition: 'background-color 0.12s ease',
          '& > td': { borderBottom: open ? 'none' : `1px solid ${alpha(T.accent, 0.06)}` },
        }}
      >
        <TableCell sx={{ ...cellSx, pr: 0 }}>
          <IconButton size="small" sx={{ color: T.accent }}>
            {open ? <KeyboardArrowUp fontSize="small" /> : <KeyboardArrowDown fontSize="small" />}
          </IconButton>
        </TableCell>
        <TableCell sx={cellSx}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <CircleIcon
              sx={{ fontSize: 10, color: T.online, animation: 'onlinePulse 2s ease-in-out infinite' }}
            />
            <Box>
              <Typography sx={{ fontWeight: 700, fontSize: '0.84rem', color: T.text, lineHeight: 1.25 }}>
                {user.fullName || '—'}
              </Typography>
              <Typography sx={{ ...monoSx, color: T.muted, fontSize: '0.7rem' }}>
                {user.employeeNumber}
              </Typography>
            </Box>
          </Box>
        </TableCell>
        <TableCell sx={cellSx}>
          <Chip
            size="small"
            label={roleLabel(user.role)}
            sx={{
              height: 22,
              fontWeight: 700,
              fontSize: '0.7rem',
              bgcolor: T.accentFaint,
              color: T.accent,
              border: `1px solid ${T.accentBorder}`,
            }}
          />
        </TableCell>
        <TableCell sx={{ ...cellSx, ...monoSx }}>{latest?.page || '—'}</TableCell>
        <TableCell sx={{ ...cellSx, ...monoSx }}>{latest?.ip || '—'}</TableCell>
        <TableCell sx={cellSx}>
          <Chip
            size="small"
            label={`${user.sessions.length} ${user.sessions.length === 1 ? 'session' : 'sessions'}`}
            sx={{
              height: 22,
              fontWeight: 700,
              fontSize: '0.7rem',
              bgcolor: multi ? alpha('#ed6c02', 0.12) : alpha(T.online, 0.1),
              color: multi ? '#b45309' : T.online,
              border: `1px solid ${multi ? alpha('#ed6c02', 0.3) : alpha(T.online, 0.25)}`,
            }}
          />
        </TableCell>
        <TableCell sx={{ ...cellSx, color: T.muted }}>{latest ? ago(latest.lastSeen, now) : '—'}</TableCell>
      </TableRow>
      <TableRow>
        <TableCell
          colSpan={7}
          sx={{ p: 0, borderBottom: open ? `1px solid ${alpha(T.accent, 0.06)}` : 'none' }}
        >
          <Collapse in={open} unmountOnExit>
            <Box sx={{ px: 6, py: 1.5, bgcolor: alpha(T.accent, 0.02) }}>
              <Table size="small" sx={{ borderRadius: 1, overflow: 'hidden' }}>
                <TableHead>
                  <TableRow>
                    {['Device / browser', 'IP address', 'Current page', 'Opened', 'Last active'].map((h) => (
                      <TableCell key={h} sx={subHeadCellSx}>
                        {h}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {user.sessions.map((s) => (
                    <TableRow key={s.socketId}>
                      <TableCell sx={cellSx}>
                        <Tooltip title={s.userAgent || ''}>
                          <span>{describeDevice(s.userAgent)}</span>
                        </Tooltip>
                      </TableCell>
                      <TableCell sx={{ ...cellSx, ...monoSx }}>{s.ip}</TableCell>
                      <TableCell sx={{ ...cellSx, ...monoSx }}>{s.page || '—'}</TableCell>
                      <TableCell sx={{ ...cellSx, color: T.muted }}>{fmtTime(s.connectedAt)}</TableCell>
                      <TableCell sx={{ ...cellSx, color: T.muted }}>{ago(s.lastSeen, now)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}

export default function OnlineUsers() {
  const { socket } = useSocket();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API_BASE_URL}/online-users`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setData(res.data);
      setError('');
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

  const users = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = data?.users || [];
    if (!q) return list;
    return list.filter((u) =>
      [u.fullName, u.employeeNumber, u.role, ...u.sessions.flatMap((s) => [s.ip, s.page])]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [data, search]);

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
      <SectionCard sx={{ mb: 1.5, flexShrink: 0, width: '100%' }}>
        <Box
          sx={{
            px: 4,
            py: 1.5,
            background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'relative',
            overflow: 'hidden',
            flexWrap: 'wrap',
            gap: 1.5,
          }}
        >
          <Box
            sx={{
              position: 'absolute',
              top: -50,
              right: -50,
              width: 200,
              height: 200,
              borderRadius: '50%',
              background: 'radial-gradient(circle,rgba(109,35,35,0.1) 0%,transparent 70%)',
            }}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, position: 'relative', zIndex: 1 }}>
            <Security sx={{ fontSize: 28, color: T.accent }} />
            <Box>
              <Typography sx={{ fontSize: '1.1rem', fontWeight: 900, color: T.accent, lineHeight: 1.2, mb: 0.2 }}>
                Online Users
              </Typography>
              <Typography sx={{ fontSize: '0.78rem', color: T.accentMid, fontWeight: 600, opacity: 0.9 }}>
                Everyone signed in right now, and where the system is open · live
              </Typography>
            </Box>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, position: 'relative', zIndex: 1, flexWrap: 'wrap' }}>
            <StatPill
              icon={<PeopleIcon sx={{ fontSize: 16, color: T.accent }} />}
              value={data?.totalUsers ?? '—'}
              label={data?.totalUsers === 1 ? 'user online' : 'users online'}
            />
            <StatPill
              icon={<DevicesIcon sx={{ fontSize: 16, color: T.accent }} />}
              value={data?.totalSessions ?? '—'}
              label={data?.totalSessions === 1 ? 'open session' : 'open sessions'}
            />
            <Tooltip title="Refresh">
              <span>
                <IconButton
                  size="small"
                  onClick={load}
                  disabled={refreshing}
                  sx={{
                    width: 34,
                    height: 34,
                    bgcolor: alpha(T.accent, 0.08),
                    border: `1px solid ${alpha(T.accent, 0.18)}`,
                    borderRadius: 1.5,
                    color: T.accent,
                    '&:hover': { bgcolor: alpha(T.accent, 0.14) },
                  }}
                >
                  {refreshing ? <CircularProgress size={14} sx={{ color: T.accent }} /> : <RefreshIcon sx={{ fontSize: 16 }} />}
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        </Box>
      </SectionCard>

      {error && (
        <Alert severity="error" sx={{ mb: 1.5, borderRadius: 2, flexShrink: 0 }}>
          {error}
        </Alert>
      )}

      {/* Records */}
      <SectionCard sx={{ width: '100%', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Box sx={{ px: 2.5, py: 1.5, flexShrink: 0 }}>
          <FieldInput
            size="small"
            fullWidth
            placeholder="Search name, employee no., role, IP or page"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ fontSize: 18, color: T.accent }} />
                </InputAdornment>
              ),
            }}
          />
        </Box>
        <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          {loading ? (
            <Box sx={{ py: 8, textAlign: 'center' }}>
              <CircularProgress size={28} sx={{ color: T.accent }} />
            </Box>
          ) : (
            <Table stickyHeader size="small" sx={{ width: '100%', minWidth: 900 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ ...headCellSx, width: 48 }} />
                  <TableCell sx={headCellSx}>User</TableCell>
                  <TableCell sx={headCellSx}>Role</TableCell>
                  <TableCell sx={headCellSx}>Current page</TableCell>
                  <TableCell sx={headCellSx}>IP address</TableCell>
                  <TableCell sx={headCellSx}>Sessions</TableCell>
                  <TableCell sx={headCellSx}>Last active</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {users.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ py: 8 }}>
                      <PeopleIcon sx={{ fontSize: 40, color: alpha(T.accent, 0.25), mb: 1 }} />
                      <Typography sx={{ fontWeight: 600, color: T.accent, fontSize: '0.9rem' }}>
                        No users online
                      </Typography>
                      <Typography sx={{ color: T.muted, fontSize: '0.78rem', mt: 0.5 }}>
                        Signed-in users will appear here while the system is open
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  users.map((u) => <UserRow key={u.employeeNumber} user={u} now={now} />)
                )}
              </TableBody>
            </Table>
          )}
        </Box>
      </SectionCard>
    </Box>
  );
}
