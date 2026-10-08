import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Dialog,
  IconButton,
  InputAdornment,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { Close, ContentCopy, OpenInNew, Search, WarningAmber } from '@mui/icons-material';

// Same tokens as the payroll pages
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  headerGrad: 'linear-gradient(135deg, #fdf5f5 0%, #f0dede 100%)',
  rowOdd: 'rgba(109,35,35,0.025)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  divider: 'rgba(0,0,0,0.08)',
  font: "'Poppins', sans-serif",
};

/**
 * Lists the employees behind a "N employees have …" warning so they can be
 * found and fixed one by one, instead of only showing a count.
 *
 * Props:
 *   open, onClose
 *   title, subtitle
 *   rows      [{ ...any }] — one per employee / record
 *   columns   [{ key, label, render?(row) }]
 *   action    optional { label, route } — e.g. jump to Department Assignment
 */
export default function EmployeeIssueListDialog({
  open,
  onClose,
  title,
  subtitle,
  rows = [],
  columns = [],
  action = null,
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => { if (open) { setQuery(''); setCopied(false); } }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q)));
  }, [rows, columns, query]);

  // Tab-separated so it pastes straight into Excel
  const copyList = async () => {
    const text = [
      columns.map((c) => c.label).join('\t'),
      ...filtered.map((r) => columns.map((c) => String(r[c.key] ?? '')).join('\t')),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked — nothing to do */ }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      PaperProps={{ sx: { borderRadius: 3, overflow: 'hidden', border: `2px solid ${T.accentBorder}`, fontFamily: T.font } }}
    >
      <Box sx={{ px: 3, py: 2.25, background: T.headerGrad, display: 'flex', alignItems: 'center', gap: 2, borderBottom: `1px solid ${T.divider}` }}>
        <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <WarningAmber sx={{ fontSize: 19, color: '#d97706' }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 700, color: T.text, fontSize: '0.95rem', lineHeight: 1.25, fontFamily: T.font }}>
            {title}
          </Typography>
          {subtitle && (
            <Typography sx={{ fontSize: '0.74rem', color: T.muted, mt: 0.25, fontFamily: T.font }}>{subtitle}</Typography>
          )}
        </Box>
        <IconButton size="small" onClick={onClose}><Close fontSize="small" /></IconButton>
      </Box>

      <Box sx={{ px: 3, pt: 2, pb: 1.5, display: 'flex', gap: 1.25, alignItems: 'center' }}>
        <TextField
          size="small"
          fullWidth
          placeholder="Search name, employee number, department…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          InputProps={{
            startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 18, color: T.faint }} /></InputAdornment>,
            sx: { fontSize: '0.82rem', fontFamily: T.font, borderRadius: 2 },
          }}
        />
        <Typography sx={{ fontSize: '0.75rem', color: T.muted, whiteSpace: 'nowrap', fontFamily: T.font }}>
          {filtered.length === rows.length ? `${rows.length} total` : `${filtered.length} of ${rows.length}`}
        </Typography>
        <Tooltip title={copied ? 'Copied!' : 'Copy list (pastes into Excel)'}>
          <span>
            <IconButton size="small" onClick={copyList} disabled={!filtered.length} sx={{ color: T.accent }}>
              <ContentCopy sx={{ fontSize: 17 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>

      <TableContainer sx={{ maxHeight: 420, px: 3 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 44, bgcolor: '#fff', color: T.faint, fontSize: '0.72rem', fontWeight: 700 }}>#</TableCell>
              {columns.map((c) => (
                <TableCell key={c.key} sx={{ bgcolor: '#fff', color: T.accent, fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', fontFamily: T.font }}>
                  {c.label}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((r, i) => (
              <TableRow key={`${r.employeeNumber ?? ''}-${i}`} sx={{ bgcolor: i % 2 ? T.rowOdd : '#fff' }}>
                <TableCell sx={{ color: T.faint, fontSize: '0.75rem' }}>{i + 1}</TableCell>
                {columns.map((c) => (
                  <TableCell key={c.key} sx={{ fontSize: '0.8rem', color: T.text, fontFamily: T.font }}>
                    {c.render ? c.render(r) : (r[c.key] || <span style={{ color: T.faint }}>—</span>)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {!filtered.length && (
              <TableRow>
                <TableCell colSpan={columns.length + 1} sx={{ textAlign: 'center', py: 4, color: T.muted, fontSize: '0.82rem' }}>
                  {rows.length ? 'No employees match your search.' : 'No employees to show.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Box sx={{ px: 3, py: 2, display: 'flex', justifyContent: 'flex-end', gap: 1.25, borderTop: `1px solid ${T.divider}`, mt: 1 }}>
        <Button onClick={onClose} sx={{ textTransform: 'none', color: T.muted, fontFamily: T.font }}>Close</Button>
        {action && (
          <Button
            variant="contained"
            endIcon={<OpenInNew sx={{ fontSize: '15px !important' }} />}
            onClick={() => { onClose?.(); navigate(action.route); }}
            sx={{ textTransform: 'none', bgcolor: T.accent, fontFamily: T.font, '&:hover': { bgcolor: T.accentDark } }}
          >
            {action.label}
          </Button>
        )}
      </Box>
    </Dialog>
  );
}
