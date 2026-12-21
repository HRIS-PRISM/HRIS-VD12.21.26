import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
  Box,
  Typography,
  Chip,
  CircularProgress,
  Alert,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  InputAdornment,
  TextField,
  Tooltip,
} from '@mui/material';
import { Search as SearchIcon, History as HistoryIcon } from '@mui/icons-material';
import API_BASE_URL from '../apiConfig';
import {
  T,
  SectionCard,
  SearchInput,
  mono,
  headCellSx,
  cellSx,
  roleStyle,
  describeDevice,
  fmtDateTime,
  Pager,
  FilterPill,
  alpha,
} from './onlineUsersShared';

const STATUSES = [
  { key: '', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'signed_out', label: 'Signed out' },
  { key: 'expired', label: 'Timed out' },
];

const STATUS_CHIP = {
  active: { label: 'Active', bg: '#dff3e3', color: '#1e7a35' },
  signed_out: { label: 'Signed out', bg: '#eef2f6', color: '#475569' },
  expired: { label: 'Timed out', bg: '#fdecc8', color: '#a15c07' },
};

const dateFieldSx = {
  '& .MuiOutlinedInput-root': {
    height: 38,
    borderRadius: 1.5,
    fontSize: '0.8rem',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accentMid },
    '&.Mui-focused fieldset': { borderColor: T.accent },
  },
};

/** How long a session lasted, e.g. "2h 14m". */
const duration = (from, to) => {
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.round(ms / 60000);
  if (min < 1) return '< 1 min';
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)}h ${min % 60}m`;
};

export default function OnlineUsersHistory() {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);

  useEffect(() => {
    setPage(0);
  }, [debounced, status, dateFrom, dateTo, rowsPerPage]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API_BASE_URL}/online-users/history`, {
        headers: { Authorization: `Bearer ${token}` },
        params: { page, pageSize: rowsPerPage, search: debounced, status, dateFrom, dateTo },
      });
      setRows(res.data.rows || []);
      setTotal(res.data.total || 0);
      setError('');
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to load login history');
    } finally {
      setLoading(false);
    }
  }, [page, rowsPerPage, debounced, status, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  const pageCount = Math.max(1, Math.ceil(total / rowsPerPage));
  const safePage = Math.min(page, pageCount - 1);

  return (
    <SectionCard sx={{ width: '100%', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ px: 2.5, py: 2, display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', flexShrink: 0 }}>
        <SearchInput
          size="small"
          placeholder="Search name, employee no. or IP"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: '1 1 260px', maxWidth: 360, '& .MuiOutlinedInput-root': { height: 40 } }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ fontSize: 18, color: T.accentMid }} />
              </InputAdornment>
            ),
          }}
        />
        {STATUSES.map((s) => (
          <FilterPill key={s.key || 'all'} active={status === s.key} label={s.label} onClick={() => setStatus(s.key)} />
        ))}
        <Box sx={{ flex: 1 }} />
        <TextField
          size="small"
          type="date"
          label="From"
          InputLabelProps={{ shrink: true }}
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          sx={dateFieldSx}
        />
        <TextField
          size="small"
          type="date"
          label="To"
          InputLabelProps={{ shrink: true }}
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          sx={dateFieldSx}
        />
      </Box>

      {error && (
        <Alert severity="error" sx={{ mx: 2.5, mb: 1.5, borderRadius: 2 }}>
          {error}
        </Alert>
      )}

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Table stickyHeader size="small" sx={{ width: '100%', minWidth: 900 }}>
          <TableHead>
            <TableRow>
              {['User', 'Role', 'Device', 'IP address', 'Signed in', 'Ended', 'Status'].map((h) => (
                <TableCell key={h} sx={headCellSx}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {loading && rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} align="center" sx={{ py: 8, borderBottom: 'none' }}>
                  <CircularProgress size={28} sx={{ color: T.accent }} />
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} align="center" sx={{ py: 8, borderBottom: 'none' }}>
                  <HistoryIcon sx={{ fontSize: 40, color: alpha(T.accent, 0.25), mb: 1 }} />
                  <Typography sx={{ fontWeight: 600, color: T.accent, fontSize: '0.9rem' }}>No sign-ins found</Typography>
                  <Typography sx={{ color: T.muted, fontSize: '0.78rem', mt: 0.5 }}>Try a different search or date range</Typography>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => {
                const rs = roleStyle(r.role);
                const sc = STATUS_CHIP[r.status] || STATUS_CHIP.signed_out;
                const dur = r.status !== 'active' ? duration(r.signedInAt, r.endedAt) : '';
                return (
                  <TableRow
                    key={r.id}
                    sx={{
                      '&:hover': { bgcolor: T.rowHover },
                      '& > td': { borderBottom: `1px solid ${alpha(T.accent, 0.06)}` },
                    }}
                  >
                    <TableCell sx={cellSx}>
                      <Typography sx={{ fontWeight: 700, fontSize: '0.84rem', lineHeight: 1.25 }}>{r.fullName || '—'}</Typography>
                      <Typography sx={{ ...mono, color: T.muted, fontSize: '0.68rem' }}>{r.employeeNumber}</Typography>
                    </TableCell>
                    <TableCell sx={cellSx}>
                      {r.role ? (
                        <Chip
                          size="small"
                          label={rs.label}
                          sx={{ height: 24, fontWeight: 700, fontSize: '0.7rem', borderRadius: 1.5, bgcolor: rs.bg, color: rs.color, border: `1px solid ${rs.border}` }}
                        />
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell sx={cellSx}>
                      <Tooltip title={r.userAgent || ''}>
                        <span>{describeDevice(r.userAgent)}</span>
                      </Tooltip>
                    </TableCell>
                    <TableCell sx={{ ...cellSx, ...mono, fontSize: '0.76rem' }}>{r.ip || '—'}</TableCell>
                    <TableCell sx={{ ...cellSx, color: T.muted, fontSize: '0.78rem' }}>{fmtDateTime(r.signedInAt)}</TableCell>
                    <TableCell sx={{ ...cellSx, color: T.muted, fontSize: '0.78rem' }}>
                      {r.status === 'active' ? '—' : fmtDateTime(r.endedAt)}
                      {dur && <Typography component="span" sx={{ display: 'block', fontSize: '0.68rem', color: T.faint }}>{dur}</Typography>}
                    </TableCell>
                    <TableCell sx={cellSx}>
                      <Chip size="small" label={sc.label} sx={{ height: 22, fontWeight: 600, fontSize: '0.7rem', bgcolor: sc.bg, color: sc.color }} />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </Box>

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
        <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.text }}>
          Showing {total === 0 ? 0 : safePage * rowsPerPage + 1}–{Math.min((safePage + 1) * rowsPerPage, total)} of {total}{' '}
          {total === 1 ? 'sign-in' : 'sign-ins'}
        </Typography>
        <Pager page={safePage} pageCount={pageCount} rowsPerPage={rowsPerPage} onPage={setPage} onRowsPerPage={setRowsPerPage} />
      </Box>
    </SectionCard>
  );
}
