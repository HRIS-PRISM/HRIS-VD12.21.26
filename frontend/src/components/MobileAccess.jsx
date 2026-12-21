import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Autocomplete, Box, Button, Card, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { Add, Apartment, DeleteOutline, CompareArrows, History, PeopleAlt, PhoneAndroid, PowerSettingsNew, Search, Tune } from '@mui/icons-material';
import API_BASE_URL from '../apiConfig';
import { getAuthHeaders } from '../utils/auth';
import earistBg from '../assets/EaristBG.PNG';
import { T, controlsSx, dialogProps } from './LEAVE/soStyles';

const url = `${API_BASE_URL}/api/mobile-access`;
const switchSx = { '& .Mui-checked': { color: T.accent }, '& .Mui-checked + .MuiSwitch-track': { bgcolor: T.accent } };
const shadow = '0 1px 2px rgba(15,23,42,0.04), 0 4px 12px rgba(15,23,42,0.06), 0 14px 28px rgba(15,23,42,0.07)';
const cardSx = { borderRadius: '16px', border: 0, boxShadow: shadow, overflow: 'hidden', bgcolor: '#fff' };
const headCellSx = { fontSize: '0.64rem', fontWeight: 700, color: T.muted, textTransform: 'uppercase', letterSpacing: '0.06em', bgcolor: '#fbf7f7', py: 1 };
const cellSx = { fontSize: '0.75rem', color: T.text, py: 0.6, borderColor: T.divider };

function Panel({ icon: Icon, title, right, children, sx }) {
  return <Card elevation={0} sx={{ ...cardSx, ...sx }}>
    <Box sx={{ px: 1.75, py: 1.1, minHeight: 44, display: 'flex', alignItems: 'center', gap: 1, borderBottom: `1px solid ${T.divider}` }}>
      <Box sx={{ width: 26, height: 26, borderRadius: '8px', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon sx={{ fontSize: 14, color: T.accent }}/></Box>
      <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text }}>{title}</Typography>
      {right && <><Box sx={{ flex: 1 }}/>{right}</>}
    </Box>
    {children}
  </Card>;
}

function Row({ title, note, checked, disabled, onChange, extra }) {
  return <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1.75, py: 0.9, borderBottom: `1px solid ${T.divider}`, '&:last-of-type': { borderBottom: 0 }, '&:hover': { bgcolor: 'rgba(109,35,35,0.035)' } }}>
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.77rem', fontWeight: 600, color: disabled ? T.muted : T.text }}>{title}</Typography>
      {note && <Typography sx={{ fontSize: '0.66rem', color: T.muted }}>{note}</Typography>}
    </Box>
    {extra}
    <Switch size="small" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} inputProps={{ 'aria-label': title }} sx={switchSx}/>
  </Box>;
}

export default function MobileAccess() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState(null);

  const load = () => axios.get(url, getAuthHeaders())
    .then((res) => { setData(res.data); setError(''); })
    .catch((e) => setError(e.response?.data?.error || 'Mobile configuration could not be loaded.'));
  useEffect(() => { load(); }, []);

  const confirm = async () => {
    setSaving(true);
    try {
      const res = await axios({ method: pending.method || 'put', url: `${url}${pending.path}`, data: pending.body, ...getAuthHeaders() });
      setData(res.data);
      setError('');
    } catch (e) {
      setError(e.response?.data?.error || 'The change was not saved. Try again.');
      await load();
    }
    setSaving(false);
    setPending(null);
  };

  const flip = (key, label, enabled) => setPending({ text: `Turn ${enabled ? 'on' : 'off'}: ${label}?`, path: '/switch', body: { key, enabled } });
  const person = (p, enabled) => setPending({
    text: enabled === null ? `Make ${p.name || p.employeeNumber} follow the office switch again?` : `Turn ${enabled ? 'on' : 'off'} mobile access for ${p.name || p.employeeNumber}?`,
    path: `/people/${encodeURIComponent(p.employeeNumber)}`, body: { enabled },
  });

  const addOffice = async () => {
    setSaving(true);
    try {
      const res = await axios.post(`${url}/offices`, { code: picked.code }, getAuthHeaders());
      setData(res.data);
      setError('');
    } catch (e) {
      setError(e.response?.data?.error || 'The office was not added. Try again.');
    }
    setSaving(false);
    setAdding(false);
  };

  const switches = data?.switches;
  const needle = search.trim().toLowerCase();
  const shown = (data?.people || []).filter((p) => `${p.name} ${p.employeeNumber} ${p.offices.join(' ')}`.toLowerCase().includes(needle));

  const allowedCount = data ? data.people.filter((p) => p.access).length : 0;

  // Same full-width wrapper as the admin home page.
  return <Box sx={{ ...controlsSx, '&, & *:not(.MuiSvgIcon-root)': { fontFamily: "'Poppins', sans-serif !important" }, width: '100vw', maxWidth: '100%', position: 'relative', left: '55%', transform: 'translateX(-53.5%)', pb: 3 }}>
    <style>{"@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700;800&display=swap');"}</style>

    <Card elevation={0} sx={{ ...cardSx, borderRadius: '12px', mb: 2 }}>
      <Box sx={{ px: 4, py: 3, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', position: 'relative', overflow: 'hidden', background: 'linear-gradient(105deg, #6d2323 0%, #8f3034 48%, #b34a4f 100%)', borderTop: `2.5px solid ${T.accent}` }}>
        <Box component="img" src={earistBg} alt="" aria-hidden sx={{ position: 'absolute', right: { xs: -16, md: 0 }, top: '140%', transform: 'translateY(-50%)', height: '320%', width: { xs: '55%', md: '38%' }, objectFit: 'cover', objectPosition: 'center right', opacity: 0.75, pointerEvents: 'none', maskImage: 'linear-gradient(to left, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 55%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to left, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.45) 55%, transparent 100%)' }}/>
        <Box sx={{ width: 40, height: 40, borderRadius: '10px', background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.30)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1 }}><PhoneAndroid sx={{ fontSize: 22, color: '#fff3cf' }}/></Box>
        <Box sx={{ zIndex: 1 }}>
          <Typography sx={{ fontSize: '1.1rem', color: '#fff', lineHeight: 1.2, fontWeight: 800, textTransform: 'uppercase' }}>Mobile Configuration</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.85)' }}>Mobile app pilot · Technical team only</Typography>
        </Box>
        {data && <Box sx={{ ml: 'auto', display: 'flex', gap: 1, zIndex: 1 }}>
          {[['App', switches.master ? 'On' : 'Off'], ['With access', `${allowedCount} of ${data.people.length}`]].map(([label, value]) => <Box key={label} sx={{ px: 1.75, py: 0.6, borderRadius: '10px', background: 'rgba(255,255,255,0.16)', border: '1px solid rgba(255,255,255,0.30)', textAlign: 'center', minWidth: 90 }}>
            <Typography sx={{ fontSize: '0.95rem', fontWeight: 800, color: '#fff', lineHeight: 1.3 }}>{value}</Typography>
            <Typography sx={{ fontSize: '0.6rem', color: 'rgba(255,255,255,0.8)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</Typography>
          </Box>)}
        </Box>}
      </Box>
    </Card>

    {error && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" onClick={load}>Reload</Button>}>{error}</Alert>}
    {!data && !error && <Typography sx={{ fontSize: '0.8rem', color: T.muted }}>Loading...</Typography>}
    {data && <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '340px minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Panel icon={PowerSettingsNew} title="Master switch">
          <Row title="Mobile app" note={switches.master ? 'On for the people allowed.' : 'Off. Nobody can use the mobile app.'} checked={switches.master} onChange={(v) => flip('master', 'the whole mobile app', v)}/>
        </Panel>
        <Panel icon={Apartment} title="Offices" right={<IconButton size="small" aria-label="Add office or department" title="Add office or department" onClick={() => { setPicked(null); setAdding(true); }} sx={{ color: T.accent, bgcolor: T.accentFaint }}><Add sx={{ fontSize: 16 }}/></IconButton>}>
          {data.offices.map((code) => <Row key={code} title={`${code} office`} note={`${data.people.filter((p) => p.offices.includes(code)).length} assigned employees`} checked={switches[`office:${code}`]} onChange={(v) => flip(`office:${code}`, `the ${code} office`, v)} extra={!data.fixedOffices.includes(code) && <IconButton size="small" aria-label={`Remove ${code} office`} title="Remove from list" onClick={() => setPending({ text: `Remove the ${code} office? Its employees lose mobile access.`, method: 'delete', path: `/offices/${encodeURIComponent(code)}` })}><DeleteOutline sx={{ fontSize: 16 }}/></IconButton>}/>)}
        </Panel>
        <Panel icon={Tune} title="Features">
          {data.features.map((f) => <Row key={f.key} title={f.label} checked={switches[`feature:${f.key}`]} onChange={(v) => flip(`feature:${f.key}`, f.label, v)}/>)}
        </Panel>
        <Panel icon={CompareArrows} title="Attendance source">
          <Row title="Merge phone and device punches" note="Not available yet. Needs separate test storage; until then, phone punches are saved to official attendance." checked={false} disabled onChange={() => {}}/>
        </Panel>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <Panel icon={PeopleAlt} title="Individual access" right={<TextField size="small" placeholder="Name, employee number, department" value={search} onChange={(e) => setSearch(e.target.value)} inputProps={{ 'aria-label': 'Search employees' }} InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 16 }}/></InputAdornment> }} sx={{ width: { xs: 180, sm: 300 }, '& .MuiInputBase-input': { fontSize: '0.74rem', py: 0.6 } }}/>}>
          {!switches.master && <Typography sx={{ px: 1.75, py: 0.8, fontSize: '0.68rem', color: T.accent, bgcolor: T.accentFaint }}>The master switch is off, so no one has access. Personal switches are kept and apply once it is on.</Typography>}
          <TableContainer sx={{ maxHeight: 440 }}>
            <Table size="small" stickyHeader>
              <TableHead><TableRow>{['Employee no.', 'Name', 'Office', 'Set by', 'Allowed', 'Access now'].map((h) => <TableCell key={h} sx={headCellSx}>{h}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {shown.map((p) => {
                  const allowed = p.own ?? p.offices.some((code) => switches[`office:${code}`]);
                  return <TableRow key={p.employeeNumber} hover>
                    <TableCell sx={cellSx}>{p.employeeNumber}</TableCell>
                    <TableCell sx={{ ...cellSx, fontWeight: 600 }}>{p.name || '—'}</TableCell>
                    <TableCell sx={cellSx}>{p.offices.join(', ')}</TableCell>
                    <TableCell sx={cellSx}>{p.own === null ? 'Office' : <>Personal <Button size="small" variant="text" onClick={() => person(p, null)} sx={{ fontSize: '0.68rem', minWidth: 0 }}>Reset</Button></>}</TableCell>
                    <TableCell sx={cellSx}><Switch size="small" checked={allowed} onChange={(e) => person(p, e.target.checked)} inputProps={{ 'aria-label': `Mobile access for ${p.name || p.employeeNumber}` }} sx={switchSx}/></TableCell>
                    <TableCell sx={cellSx}><Chip size="small" label={p.access ? 'Yes' : 'No'} sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700, bgcolor: p.access ? 'rgba(46,125,50,0.12)' : 'rgba(0,0,0,0.06)', color: p.access ? '#2E7D32' : T.muted }}/></TableCell>
                  </TableRow>;
                })}
                {!shown.length && <TableRow><TableCell colSpan={6} align="center" sx={{ ...cellSx, py: 3, color: T.muted }}>No employee of a listed office matches.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </TableContainer>
        </Panel>
        <Panel icon={History} title="Change history">
          <Box sx={{ maxHeight: 220, overflowY: 'auto' }}>
            {data.history.map((h) => <Box key={h.id} sx={{ px: 1.75, py: 0.8, display: 'flex', justifyContent: 'space-between', gap: 2, borderBottom: `1px solid ${T.divider}` }}>
              <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: T.text }}>{h.text}</Typography>
              <Typography sx={{ fontSize: '0.66rem', color: T.muted, textAlign: 'right' }}>{h.actorName || h.actor} · {new Date(h.at).toLocaleString()}</Typography>
            </Box>)}
            {!data.history.length && <Typography sx={{ px: 1.75, py: 2, fontSize: '0.75rem', color: T.muted }}>No changes yet.</Typography>}
          </Box>
        </Panel>
      </Box>
    </Box>}
    <Dialog open={adding} onClose={() => !saving && setAdding(false)} PaperProps={dialogProps} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Add office or department</DialogTitle>
      <DialogContent>
        <Autocomplete sx={{ mt: 1 }} options={data?.departments || []} value={picked} onChange={(e, value) => setPicked(value)}
          getOptionLabel={(d) => `${d.code} — ${d.description}`} isOptionEqualToValue={(a, b) => a.code === b.code}
          renderInput={(params) => <TextField {...params} size="small" label="Search office or department"/>}/>
        <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 1.5 }}>It is added switched off. Turn on its switch to give its employees access.</Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setAdding(false)} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={addOffice} disabled={!picked || saving}>Add</Button>
      </DialogActions>
    </Dialog>
    <Dialog open={!!pending} onClose={() => !saving && setPending(null)} PaperProps={dialogProps}>
      <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Confirm change</DialogTitle>
      <DialogContent><Typography>{pending?.text}</Typography></DialogContent>
      <DialogActions>
        <Button onClick={() => setPending(null)} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={confirm} disabled={saving}>Confirm</Button>
      </DialogActions>
    </Dialog>
  </Box>;
}
