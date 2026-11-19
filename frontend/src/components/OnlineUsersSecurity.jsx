import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
  Box,
  Typography,
  Chip,
  CircularProgress,
  Alert,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Snackbar,
} from '@mui/material';
import { LockOpen as LockOpenIcon, GppGood as ShieldOkIcon } from '@mui/icons-material';
import API_BASE_URL from '../apiConfig';
import { useSocket } from '../contexts/SocketContext';
import { T, SectionCard, mono, headCellSx, cellSx, roleStyle, fmtDateTime, alpha } from './onlineUsersShared';

const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

/** "Failed login: wrong password" -> a short label + color. */
const eventKind = (action) => {
  const a = String(action || '').toLowerCase();
  if (a.startsWith('suspicious')) return { label: 'Suspicious', bg: '#fde4e1', color: '#b42318' };
  if (a.startsWith('account locked')) return { label: 'Locked', bg: '#fde4e1', color: '#b42318' };
  if (a.includes('temporarily locked')) return { label: 'Blocked', bg: '#fdecc8', color: '#a15c07' };
  return { label: 'Failed', bg: '#fdecc8', color: '#a15c07' };
};

const untilText = (value) => {
  const ms = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 'expired';
  const min = Math.ceil(ms / 60000);
  return min < 60 ? `${min} min left` : `${Math.floor(min / 60)}h ${min % 60}m left`;
};

const SectionTitle = ({ title, hint, count }) => (
  <Box sx={{ px: 2.5, pt: 2, pb: 1.25, display: 'flex', alignItems: 'baseline', gap: 1.25 }}>
    <Typography sx={{ fontWeight: 800, fontSize: '0.9rem', color: T.accent }}>{title}</Typography>
    {count != null && (
      <Chip size="small" label={count} sx={{ height: 20, fontWeight: 700, fontSize: '0.7rem', bgcolor: '#f7e1e1', color: T.accent }} />
    )}
    <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>{hint}</Typography>
  </Box>
);

export default function OnlineUsersSecurity({ onCounts }) {
  const { socket } = useSocket();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/online-users/security`, authHeaders());
      setData(res.data);
      setError('');
      if (onCounts) onCounts(res.data.locked.length);
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to load security events');
    } finally {
      setLoading(false);
    }
  }, [onCounts]);

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  // Sign-in attempts happen without a socket, so also refresh when presence changes
  useEffect(() => {
    if (!socket) return undefined;
    socket.on('presence:changed', load);
    return () => socket.off('presence:changed', load);
  }, [socket, load]);

  const unlock = async (u) => {
    setBusy(u.employeeNumber);
    try {
      await axios.post(`${API_BASE_URL}/online-users/unlock`, { employeeNumber: u.employeeNumber }, authHeaders());
      setToast({ type: 'success', message: `${u.fullName || u.employeeNumber} was unlocked.` });
      load();
    } catch (e) {
      setToast({ type: 'error', message: e.response?.data?.error || 'Could not unlock the account.' });
    } finally {
      setBusy('');
    }
  };

  if (loading) {
    return (
      <SectionCard sx={{ width: '100%', py: 8, textAlign: 'center' }}>
        <CircularProgress size={28} sx={{ color: T.accent }} />
      </SectionCard>
    );
  }

  const locked = data?.locked || [];
  const recent = data?.recent || [];

  return (
    <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 1.75 }}>
      {error && (
        <Alert severity="error" sx={{ borderRadius: 2 }}>
          {error}
        </Alert>
      )}

      <SectionCard sx={{ width: '100%', flexShrink: 0 }}>
        <SectionTitle title="Locked accounts" count={locked.length} hint="Accounts that cannot sign in right now" />
        {locked.length === 0 ? (
          <Box sx={{ px: 2.5, pb: 2.5, display: 'flex', alignItems: 'center', gap: 1 }}>
            <ShieldOkIcon sx={{ fontSize: 20, color: T.online }} />
            <Typography sx={{ fontSize: '0.82rem', color: T.muted }}>No locked accounts.</Typography>
          </Box>
        ) : (
          <Table size="small" sx={{ width: '100%', minWidth: 700 }}>
            <TableHead>
              <TableRow>
                {['Account', 'Role', 'Lock', 'Status', ''].map((h, i) => (
                  <TableCell key={i} sx={{ ...headCellSx, position: 'static' }}>
                    {h}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {locked.map((u) => {
                const rs = roleStyle(u.role);
                const hard = Number(u.adminLocked) === 1;
                return (
                  <TableRow key={u.employeeNumber} sx={{ '& > td': { borderBottom: `1px solid ${alpha(T.accent, 0.06)}` } }}>
                    <TableCell sx={cellSx}>
                      <Typography sx={{ fontWeight: 700, fontSize: '0.84rem', lineHeight: 1.25 }}>{u.fullName || '—'}</Typography>
                      <Typography sx={{ ...mono, color: T.muted, fontSize: '0.68rem' }}>{u.employeeNumber}</Typography>
                    </TableCell>
                    <TableCell sx={cellSx}>
                      <Chip
                        size="small"
                        label={rs.label}
                        sx={{ height: 24, fontWeight: 700, fontSize: '0.7rem', borderRadius: 1.5, bgcolor: rs.bg, color: rs.color, border: `1px solid ${rs.border}` }}
                      />
                    </TableCell>
                    <TableCell sx={{ ...cellSx, fontSize: '0.78rem', color: T.muted }}>
                      {hard ? 'Locked until password reset' : `Lock ${u.lockoutLevel || 1} of 3`}
                    </TableCell>
                    <TableCell sx={cellSx}>
                      <Chip
                        size="small"
                        label={hard ? 'Needs password reset' : untilText(u.lockedUntil)}
                        sx={{ height: 22, fontWeight: 600, fontSize: '0.7rem', bgcolor: hard ? '#fde4e1' : '#fdecc8', color: hard ? '#b42318' : '#a15c07' }}
                      />
                    </TableCell>
                    <TableCell sx={cellSx} align="right">
                      {hard ? (
                        <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>Use Reset Password</Typography>
                      ) : (
                        <Button
                          size="small"
                          disabled={busy === u.employeeNumber}
                          startIcon={<LockOpenIcon sx={{ fontSize: 15 }} />}
                          onClick={() => unlock(u)}
                          sx={{
                            textTransform: 'none',
                            fontWeight: 700,
                            fontSize: '0.76rem',
                            borderRadius: 1.5,
                            color: T.accent,
                            border: `1px solid ${T.accentBorder}`,
                            '&:hover': { bgcolor: T.accentFaint },
                          }}
                        >
                          Unlock
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </SectionCard>

      <SectionCard sx={{ width: '100%', flexShrink: 0 }}>
        <SectionTitle
          title="Recent failed sign-ins"
          count={recent.length}
          hint={`Last 7 days · ${data?.failedLast24h ?? 0} in the last 24 hours`}
        />
        {recent.length === 0 ? (
          <Box sx={{ px: 2.5, pb: 2.5, display: 'flex', alignItems: 'center', gap: 1 }}>
            <ShieldOkIcon sx={{ fontSize: 20, color: T.online }} />
            <Typography sx={{ fontSize: '0.82rem', color: T.muted }}>No failed sign-ins in the last 7 days.</Typography>
          </Box>
        ) : (
          <Table size="small" sx={{ width: '100%', minWidth: 800 }}>
            <TableHead>
              <TableRow>
                {['When', 'Account', 'Event', 'IP address'].map((h) => (
                  <TableCell key={h} sx={{ ...headCellSx, position: 'static' }}>
                    {h}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {recent.map((r) => {
                const k = eventKind(r.action);
                return (
                  <TableRow key={r.id} sx={{ '&:hover': { bgcolor: T.rowHover }, '& > td': { borderBottom: `1px solid ${alpha(T.accent, 0.06)}` } }}>
                    <TableCell sx={{ ...cellSx, fontSize: '0.78rem', color: T.muted, whiteSpace: 'nowrap' }}>{fmtDateTime(r.timestamp)}</TableCell>
                    <TableCell sx={cellSx}>
                      <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', lineHeight: 1.25 }}>
                        {r.fullName || (r.employeeNumber && r.employeeNumber !== 'unknown' ? r.employeeNumber : 'Unknown account')}
                      </Typography>
                      {r.fullName && <Typography sx={{ ...mono, color: T.muted, fontSize: '0.68rem' }}>{r.employeeNumber}</Typography>}
                    </TableCell>
                    <TableCell sx={cellSx}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Chip size="small" label={k.label} sx={{ height: 20, fontWeight: 700, fontSize: '0.66rem', bgcolor: k.bg, color: k.color }} />
                        <Typography sx={{ fontSize: '0.78rem' }}>{r.action}</Typography>
                      </Box>
                    </TableCell>
                    <TableCell sx={{ ...cellSx, ...mono, fontSize: '0.76rem' }}>{r.ip || '—'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </SectionCard>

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
