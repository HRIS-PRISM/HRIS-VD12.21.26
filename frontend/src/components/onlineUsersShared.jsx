import React from 'react';
import { Box, Button, Card, MenuItem, Select, TextField, Typography, alpha } from '@mui/material';
import { styled } from '@mui/material/styles';
import { KeyboardArrowLeft, KeyboardArrowRight } from '@mui/icons-material';

/* ── Design tokens (same family as Admin Action Trail / Audit Logs) ── */
export const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  rowOpen: 'rgba(109,35,35,0.04)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  online: '#2e7d32',
  danger: '#b42318',
};

export const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
  @keyframes onlinePulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
  html { overflow-y: scroll; scrollbar-gutter: stable; }
`;

export const SectionCard = styled(Card)({
  borderRadius: 14,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: `0.5px solid ${T.accentBorder}`,
  overflow: 'hidden',
  background: T.surface,
});

export const SearchInput = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 999,
    fontSize: '0.84rem',
    backgroundColor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
  },
});

export const mono = { fontFamily: "'JetBrains Mono', monospace" };

export const headCellSx = {
  ...mono,
  fontSize: '0.62rem',
  fontWeight: 700,
  color: '#fff',
  textTransform: 'uppercase',
  letterSpacing: '0.1em',
  borderBottom: 'none',
  bgcolor: T.accentMid,
  py: 1.4,
  px: 1.5,
  whiteSpace: 'nowrap',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

export const cellSx = {
  px: 1.5,
  py: 1.25,
  verticalAlign: 'middle',
  fontSize: '0.82rem',
  color: T.text,
  borderBottom: 'none',
};

const ROLE_STYLES = {
  superadmin: { label: 'Superadmin', bg: T.accentMid, color: '#fff', border: T.accentMid },
  technical: { label: 'Technical', bg: '#f0ede8', color: '#5b5650', border: '#dcd7cf' },
  administrator: { label: 'Administrator', bg: '#f7e1e1', color: T.accent, border: '#e8bcbc' },
  admin: { label: 'Administrator', bg: '#f7e1e1', color: T.accent, border: '#e8bcbc' },
  staff: { label: 'Staff', bg: '#eef2f6', color: '#475569', border: '#d6dee7' },
};
export const roleStyle = (role) =>
  ROLE_STYLES[String(role || '').toLowerCase()] || {
    label: role || '—',
    bg: '#eef2f6',
    color: '#475569',
    border: '#d6dee7',
  };

/** "Chrome on Windows" style summary from a user-agent string. */
export const describeDevice = (ua) => {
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

export const ago = (ms, now) => {
  const sec = Math.max(0, Math.round((now - ms) / 1000));
  if (sec < 60) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ${min % 60}m ago`;
};

export const fmtTime = (value) =>
  new Date(value).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const fmtDateTime = (value) =>
  value
    ? new Date(value).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

export const pageBtnSx = (active) => ({
  minWidth: 34,
  width: 34,
  height: 34,
  p: 0,
  borderRadius: 1.5,
  fontWeight: 700,
  fontSize: '0.8rem',
  color: active ? '#fff' : T.text,
  bgcolor: active ? T.accentMid : '#fff',
  border: `1px solid ${active ? T.accentMid : T.accentBorder}`,
  '&:hover': { bgcolor: active ? T.accent : T.accentFaint },
  '&.Mui-disabled': { color: T.faint, bgcolor: '#faf7f7' },
});

/** Rows-per-page select + numbered page buttons. `page` is zero-based. */
export function Pager({ page, pageCount, rowsPerPage, onPage, onRowsPerPage }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
      <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>Rows per page</Typography>
      <Select
        size="small"
        value={rowsPerPage}
        onChange={(e) => onRowsPerPage(Number(e.target.value))}
        sx={{
          height: 34,
          fontSize: '0.8rem',
          fontWeight: 600,
          borderRadius: 1.5,
          '& fieldset': { borderColor: T.accentBorder },
          '&:hover fieldset': { borderColor: T.accentMid },
          '&.Mui-focused fieldset': { borderColor: T.accent },
        }}
      >
        {[5, 10, 25, 50].map((n) => (
          <MenuItem key={n} value={n}>
            {n}
          </MenuItem>
        ))}
      </Select>
      <Button sx={pageBtnSx(false)} disabled={page === 0} onClick={() => onPage(page - 1)}>
        <KeyboardArrowLeft fontSize="small" />
      </Button>
      {Array.from({ length: pageCount }, (_, i) => i)
        .filter((i) => pageCount <= 7 || i === 0 || i === pageCount - 1 || Math.abs(i - page) <= 1)
        .map((i, idx, arr) => (
          <React.Fragment key={i}>
            {idx > 0 && i - arr[idx - 1] > 1 && <Typography sx={{ color: T.faint, fontSize: '0.8rem' }}>…</Typography>}
            <Button sx={pageBtnSx(i === page)} onClick={() => onPage(i)}>
              {i + 1}
            </Button>
          </React.Fragment>
        ))}
      <Button sx={pageBtnSx(false)} disabled={page >= pageCount - 1} onClick={() => onPage(page + 1)}>
        <KeyboardArrowRight fontSize="small" />
      </Button>
    </Box>
  );
}

/** Pill used for filters (All / role / status). */
export function FilterPill({ active, label, count, onClick }) {
  return (
    <Box
      onClick={onClick}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.9,
        height: 38,
        pl: 2,
        pr: count == null ? 2 : 1,
        borderRadius: 999,
        cursor: 'pointer',
        userSelect: 'none',
        fontSize: '0.8rem',
        fontWeight: 600,
        color: active ? '#fff' : T.text,
        bgcolor: active ? T.accentMid : '#fff',
        border: `1px solid ${active ? T.accentMid : T.accentBorder}`,
        transition: 'all 0.15s ease',
        '&:hover': { borderColor: T.accentMid },
      }}
    >
      {label}
      {count != null && (
        <Box
          sx={{
            minWidth: 22,
            height: 22,
            px: 0.6,
            borderRadius: 999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.72rem',
            fontWeight: 700,
            bgcolor: active ? 'rgba(255,255,255,0.22)' : '#f7e1e1',
            color: active ? '#fff' : T.accent,
          }}
        >
          {count}
        </Box>
      )}
    </Box>
  );
}

export const StatusChipSx = (bg, color) => ({
  height: 22,
  fontWeight: 600,
  fontSize: '0.7rem',
  bgcolor: bg,
  color,
});

export { alpha };
