import React, { useMemo, useState } from 'react';
import axios from 'axios';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  Snackbar,
  TextField,
  Typography,
} from '@mui/material';
import { Add, DeleteOutline, PersonAdd, Search } from '@mui/icons-material';
import API_BASE_URL from '../../apiConfig';

// Custom Appendix 33 tabs: HR adds a tab by name (e.g. "New-NonTeach") and the
// download gets three sheets for it — "New-NonTeach-WTAX", "-PAY" and "-DEDS".
// Employees are put on a tab through their Budget target (Department Assignment),
// so this component both creates the tab and, from the tab itself, adds employees.

export const CUSTOM_TAB_PREFIX = 'tab:';
const NAME_MAX = 25;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 ._()-]*$/;

const authHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' },
});

const nameProblem = (value, existing) => {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return 'Enter a name for the new tab.';
  if (text.length > NAME_MAX) return `At most ${NAME_MAX} characters.`;
  if (!NAME_RE.test(text)) return 'Use letters, numbers, spaces and . _ ( ) - only.';
  if (existing.some((n) => n.toLowerCase() === text.toLowerCase())) return `A tab named "${text}" already exists.`;
  return '';
};

/**
 * @param {{
 *   customTabs: {name:string}[],
 *   activeTabKey: string,
 *   rows: object[],                       payroll rows on screen (employeeNumber, name, department)
 *   tabLabelOfRow: (row:object) => string label of the tab each row currently lands on
 *   onChanged: (info?: {added?: string, removed?: string}) => void  reload tabs + assignments
 *   accent: string,
 * }} props
 */
export default function CustomTabTools({ customTabs, activeTabKey, rows, tabLabelOfRow, onChanged, accent = '#7a1f1f' }) {
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState({});
  const [removeOpen, setRemoveOpen] = useState(false);
  const [notice, setNotice] = useState(null); // { severity, text }

  const names = customTabs.map((t) => t.name);
  const activeName = activeTabKey && activeTabKey.startsWith(CUSTOM_TAB_PREFIX)
    ? names.find((n) => `${CUSTOM_TAB_PREFIX}${n}` === activeTabKey) || ''
    : '';
  const cleanName = name.replace(/\s+/g, ' ').trim();
  const problem = name ? nameProblem(name, names) : '';

  const addTab = async () => {
    const bad = nameProblem(name, names);
    if (bad) { setError(bad); return; }
    setBusy(true);
    setError('');
    try {
      await axios.post(`${API_BASE_URL}/PayrollExportRoute/export-appendix33/custom-tabs`, { name: cleanName }, authHeaders());
      setAddOpen(false);
      setName('');
      setNotice({ severity: 'success', text: `Tab "${cleanName}" added. Use "Add employees" on it to choose who is on it.` });
      onChanged({ added: cleanName });
    } catch (err) {
      setError(err?.response?.data?.error || 'Could not add the tab.');
    } finally {
      setBusy(false);
    }
  };

  const removeTab = async () => {
    setBusy(true);
    try {
      await axios.delete(
        `${API_BASE_URL}/PayrollExportRoute/export-appendix33/custom-tabs/${encodeURIComponent(activeName)}`,
        authHeaders(),
      );
      setRemoveOpen(false);
      setNotice({ severity: 'success', text: `Tab "${activeName}" removed. Its employees go back to their own department.` });
      onChanged({ removed: activeName });
    } catch (err) {
      setNotice({ severity: 'error', text: err?.response?.data?.error || 'Could not remove the tab.' });
    } finally {
      setBusy(false);
    }
  };

  // One row per employee, however many pay periods are on screen.
  const people = useMemo(() => {
    const seen = new Map();
    (rows || []).forEach((row) => {
      const id = String(row.employeeNumber ?? '').trim();
      if (!id || seen.has(id)) return;
      seen.set(id, { id, name: row.name || id, department: row.department || '', current: tabLabelOfRow ? tabLabelOfRow(row) : '' });
    });
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  }, [rows, tabLabelOfRow]);

  const visible = people.filter((p) => {
    const q = search.trim().toLowerCase();
    return !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || p.department.toLowerCase().includes(q);
  });
  const onThisTab = (p) => p.current === activeName;
  const chosen = Object.keys(picked).filter((id) => picked[id]);

  const savePeople = async () => {
    setBusy(true);
    let failed = 0;
    // A few at a time: each call updates one employee's Department Assignment row.
    for (let i = 0; i < chosen.length; i += 5) {
      const results = await Promise.allSettled(
        chosen.slice(i, i + 5).map((employeeNumber) => axios.post(
          `${API_BASE_URL}/api/department-assignment`,
          { employeeNumber, budgetCode: activeName, budgetType: 'custom_tab' },
          authHeaders(),
        )),
      );
      failed += results.filter((r) => r.status === 'rejected').length;
    }
    setBusy(false);
    setPeopleOpen(false);
    setPicked({});
    setNotice(failed
      ? { severity: 'warning', text: `${chosen.length - failed} added to "${activeName}", ${failed} could not be saved.` }
      : { severity: 'success', text: `${chosen.length} employee${chosen.length === 1 ? '' : 's'} added to "${activeName}".` });
    onChanged();
  };

  const btn = {
    height: 34, px: 1.5, borderRadius: '9px', textTransform: 'none', fontSize: '13px', fontWeight: 700,
    color: accent, borderColor: 'rgba(0,0,0,0.18)', bgcolor: '#fff', whiteSpace: 'nowrap',
  };

  return (
    <>
      <Button variant="outlined" startIcon={<Add />} onClick={() => { setError(''); setName(''); setAddOpen(true); }} sx={btn}>
        Add tab
      </Button>
      {activeName && (
        <>
          <Button variant="outlined" startIcon={<PersonAdd />} onClick={() => { setPicked({}); setSearch(''); setPeopleOpen(true); }} sx={btn}>
            Add employees
          </Button>
          <Button variant="outlined" color="error" startIcon={<DeleteOutline />} onClick={() => setRemoveOpen(true)} sx={{ ...btn, color: undefined }}>
            Remove tab
          </Button>
        </>
      )}

      {/* ── new tab ── */}
      <Dialog open={addOpen} onClose={() => !busy && setAddOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Add a tab</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '0.85rem', color: 'text.secondary', mb: 2 }}>
            The payroll download gets three sheets for this tab, named after it.
          </Typography>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label="Tab name"
            placeholder="e.g. New-NonTeach"
            value={name}
            onChange={(e) => { setName(e.target.value); setError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !problem && cleanName) addTab(); }}
            error={Boolean(problem || error)}
            helperText={problem || error || `${cleanName.length}/${NAME_MAX}`}
            inputProps={{ maxLength: NAME_MAX + 5 }}
          />
          <Box sx={{ mt: 2, p: 1.5, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: '#94a3b8', mb: 0.5 }}>SHEETS IN THE DOWNLOAD</Typography>
            {['WTAX', 'PAY', 'DEDS'].map((k) => (
              <Typography key={k} sx={{ fontSize: '0.85rem', fontFamily: 'monospace', color: cleanName ? 'text.primary' : '#94a3b8' }}>
                {`${cleanName || '<tab name>'}-${k}`}
              </Typography>
            ))}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setAddOpen(false)} disabled={busy} sx={{ textTransform: 'none' }}>Cancel</Button>
          <Button
            variant="contained"
            onClick={addTab}
            disabled={busy || !cleanName || Boolean(problem)}
            sx={{ textTransform: 'none', fontWeight: 700, bgcolor: accent, '&:hover': { bgcolor: accent, opacity: 0.9 } }}
          >
            {busy ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Add tab'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── employees on a custom tab ── */}
      <Dialog open={peopleOpen} onClose={() => !busy && setPeopleOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Add employees to “{activeName}”</DialogTitle>
        <DialogContent dividers>
          <Alert severity="info" sx={{ mb: 1.5, fontSize: '0.8rem' }}>
            This sets each person&apos;s Budget Department to this tab; their real department is kept.
            To take someone off it later, change their Budget Department in Department Assignment.
          </Alert>
          <TextField
            fullWidth
            size="small"
            placeholder="Search name, employee no. or department"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            InputProps={{ startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> }}
            sx={{ mb: 1 }}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
            <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>
              {visible.length} shown · {chosen.length} selected
            </Typography>
            <Button
              size="small"
              sx={{ textTransform: 'none' }}
              onClick={() => setPicked((prev) => {
                const next = { ...prev };
                const all = visible.filter((p) => !onThisTab(p)).every((p) => next[p.id]);
                visible.filter((p) => !onThisTab(p)).forEach((p) => { next[p.id] = !all; });
                return next;
              })}
            >
              Select / clear shown
            </Button>
          </Box>
          <Box sx={{ maxHeight: 360, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 1 }}>
            {visible.length === 0 && (
              <Typography sx={{ p: 2, fontSize: '0.85rem', color: 'text.secondary' }}>
                No employees on this payroll match.
              </Typography>
            )}
            {visible.map((p) => (
              <Box
                key={p.id}
                onClick={() => !onThisTab(p) && setPicked((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.5, borderBottom: '1px solid #f1f5f9',
                  cursor: onThisTab(p) ? 'default' : 'pointer', '&:hover': { bgcolor: onThisTab(p) ? undefined : '#f8fafc' },
                }}
              >
                <Checkbox size="small" checked={onThisTab(p) || Boolean(picked[p.id])} disabled={onThisTab(p)} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: '0.85rem', fontWeight: 600 }} noWrap>{p.name}</Typography>
                  <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }} noWrap>
                    {p.id}{p.department ? ` · ${p.department}` : ''}
                  </Typography>
                </Box>
                {onThisTab(p)
                  ? <Chip size="small" label="Already here" color="success" variant="outlined" />
                  : p.current && <Chip size="small" label={`Now: ${p.current}`} variant="outlined" />}
              </Box>
            ))}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5 }}>
          <Button onClick={() => setPeopleOpen(false)} disabled={busy} sx={{ textTransform: 'none' }}>Cancel</Button>
          <Button
            variant="contained"
            onClick={savePeople}
            disabled={busy || chosen.length === 0}
            sx={{ textTransform: 'none', fontWeight: 700, bgcolor: accent, '&:hover': { bgcolor: accent, opacity: 0.9 } }}
          >
            {busy ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : `Add ${chosen.length || ''} to tab`}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── remove tab ── */}
      <Dialog open={removeOpen} onClose={() => !busy && setRemoveOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>Remove “{activeName}”?</DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: '0.88rem' }}>
            This removes the tab and its three sheets from the download:
          </Typography>
          <Box sx={{ my: 1.5, p: 1.5, borderRadius: 2, bgcolor: '#f8fafc', border: '1px solid #e2e8f0' }}>
            {['WTAX', 'PAY', 'DEDS'].map((k) => (
              <Typography key={k} sx={{ fontSize: '0.85rem', fontFamily: 'monospace', textTransform: 'none' }}>{`${activeName}-${k}`}</Typography>
            ))}
          </Box>
          <Typography sx={{ fontSize: '0.82rem', color: 'text.secondary' }}>
            Employees on this tab go back to their own department in the download. Payroll data is not changed.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRemoveOpen(false)} disabled={busy} sx={{ textTransform: 'none' }}>Cancel</Button>
          <Button variant="contained" color="error" onClick={removeTab} disabled={busy} sx={{ textTransform: 'none', fontWeight: 700 }}>
            {busy ? <CircularProgress size={18} sx={{ color: '#fff' }} /> : 'Remove tab'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={Boolean(notice)} autoHideDuration={4500} onClose={() => setNotice(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {notice ? <Alert severity={notice.severity} variant="filled" onClose={() => setNotice(null)}>{notice.text}</Alert> : undefined}
      </Snackbar>
    </>
  );
}
