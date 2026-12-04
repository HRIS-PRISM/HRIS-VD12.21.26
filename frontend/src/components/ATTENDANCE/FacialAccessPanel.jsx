import React, { useState } from 'react';
import { Alert, Avatar, Box, Button, Card, IconButton, InputAdornment, Switch, TextField, Typography } from '@mui/material';
import { Check, ChevronLeft, ChevronRight, LockOutlined, Search } from '@mui/icons-material';
import axios from 'axios';
import API_BASE_URL from '../../apiConfig';
import { T, cardSx } from '../LEAVE/soStyles';
import useSoConfirm from '../LEAVE/useSoConfirm';

const groups = [
 { key: 'technical', label: 'Technical', note: 'Allowed by default. Switch someone off to remove them.' },
 { key: 'superadmin', label: 'Superadmin', note: 'Allowed by default. Switch someone off to remove them.' },
 { key: 'admin', label: 'Admin', note: 'Off by default. Switch someone on to give access.' },
 { key: 'staff', label: 'Staff', note: 'Off by default. Switch someone on to give access.' },
];
const groupOf = role => role === 'technical' || role === 'superadmin' ? role : role === 'admin' || role === 'administrator' ? 'admin' : 'staff';
const filters = [['all', 'All'], ['allowed', 'Allowed'], ['blocked', 'Not allowed']];
const PAGE_SIZE = 20;
const nameOf = person => [person.firstName, person.lastName].filter(Boolean).join(' ') || String(person.employeeNumber);
const initialsOf = person => `${person.firstName?.[0] || ''}${person.lastName?.[0] || ''}`.toUpperCase() || '?';
const count = value => Number(value).toLocaleString('en-PH');

const switchSx = {
 width: 40, height: 22, p: 0, flexShrink: 0,
 '& .MuiSwitch-switchBase': { p: '3px', '&.Mui-checked': { transform: 'translateX(18px)', color: '#fff', '& + .MuiSwitch-track': { backgroundColor: T.accent, opacity: 1 } }, '&.Mui-disabled + .MuiSwitch-track': { opacity: 0.45 }, '&.Mui-disabled .MuiSwitch-thumb': { color: '#fff' } },
 '& .MuiSwitch-thumb': { width: 16, height: 16, color: '#fff', boxShadow: 'none' },
 '& .MuiSwitch-track': { borderRadius: 11, backgroundColor: '#d5cccc', opacity: 1 },
};
const plainButtonSx = { '&&': { color: `${T.accent} !important`, backgroundColor: '#fff !important', border: `1px solid ${T.divider} !important`, borderRadius: 2, px: 2, fontSize: '0.74rem', fontWeight: 700 }, '&&.Mui-disabled': { opacity: 0.5 } };
const columns = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr) auto', sm: 'minmax(0,1.4fr) minmax(0,1fr) 60px' }, alignItems: 'center', gap: 1.5, px: 1.5 };
const headSx = { fontSize: '0.62rem', fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: T.muted };

// Who can open Facial Attendance Setup. The server lets only technical and superadmin
// accounts make these changes and records each one in the audit log.
export default function FacialAccessPanel({ access, config, onChanged, base, self }) {
 const [saving, setSaving] = useState(false), [error, setError] = useState('');
 const [role, setRole] = useState('technical'), [search, setSearch] = useState(''), [filter, setFilter] = useState('all'), [page, setPage] = useState(0);
 const [ask, confirmDialog] = useSoConfirm();

 const save = (person, allow) => axios.put(`${base}/access/${encodeURIComponent(person.employeeNumber)}`, { allowed: allow }, config());
 // One request per person, so each change is checked and audited like a single switch.
 const apply = async (people, allow, question) => {
  if (!(await ask({ title: allow ? 'Give access?' : 'Remove access?', message: question, confirmLabel: allow ? 'Give access' : 'Remove access' }))) return;
  setSaving(true); setError('');
  let failed = 0, reason = '';
  for (const person of people) {
   try { await save(person, allow); } catch (e) { failed += 1; reason = e?.response?.data?.error || ''; }
  }
  if (failed) setError(`${failed} of ${people.length} access changes could not be saved. ${reason || 'Please try again.'}`);
  try { await onChanged(); } finally { setSaving(false); }
 };
 const toggle = (person, allow) => apply([person], allow, `${allow ? 'Give' : 'Remove'} ${nameOf(person)}'s access to Facial Attendance Setup?`);
 // Your own account is left out when switching a role off.
 const changeable = (members, allow) => members.filter(p => p.allowed !== allow && (allow || String(p.employeeNumber) !== self));
 const toggleRole = (members, allow, label) => {
  const changing = changeable(members, allow);
  if (changing.length) apply(changing, allow, `${allow ? 'Give' : 'Remove'} Facial Attendance Setup access for ${changing.length} ${label} account(s)?`);
 };

 const roles = groups.map(group => {
  const members = access.people.filter(p => groupOf(p.role) === group.key);
  const allowed = members.filter(p => p.allowed).length;
  return { ...group, members, allowed, allOn: members.length > 0 && allowed === members.length };
 });
 const current = roles.find(group => group.key === role);
 const term = search.trim().toLowerCase();
 // The role switches always cover the whole role, not just what the table is showing.
 const matches = current.members.filter(p => (!term || `${nameOf(p)} ${p.lastName || ''}, ${p.firstName || ''} ${p.employeeNumber}`.toLowerCase().includes(term)) && (filter === 'all' || (filter === 'allowed') === !!p.allowed));
 const lastPage = Math.max(0, Math.ceil(matches.length / PAGE_SIZE) - 1);
 const shownPage = Math.min(page, lastPage);
 const rows = matches.slice(shownPage * PAGE_SIZE, (shownPage + 1) * PAGE_SIZE);
 const allowAll = !current.allOn;
 const roleSwitch = group => <Switch checked={group.allOn} disabled={saving || !changeable(group.members, !group.allOn).length} onChange={e => toggleRole(group.members, e.target.checked, group.label)} inputProps={{ 'aria-label': `Access for every ${group.label} account` }} sx={switchSx}/>;
 const panelSx = { ...cardSx, '&&': { border: '0 !important' }, p: 2 };

 return <Box sx={{ flex: { lg: 1 }, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
  <Card sx={{ ...panelSx, flexShrink: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.25, py: 1.25, mb: 1.5 }}>
   <Typography sx={{ ...headSx, color: T.text }}>Campus-only attendance</Typography>
   <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>Every check-in needs all three:</Typography>
   {['Face match', 'Liveness check', 'Fresh GPS inside assigned campus'].map(label => <Box key={label} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1.25, py: 0.35, borderRadius: 5, bgcolor: '#f8ecee', color: T.accent, fontSize: '0.7rem', fontWeight: 700 }}><Check sx={{ fontSize: 13 }}/>{label}</Box>)}
  </Card>
  {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
  <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: '260px minmax(0,1fr)' }, gridTemplateRows: { lg: 'minmax(0,1fr)' }, gap: 2, flex: { lg: 1 }, minHeight: 0 }}>
   <Card sx={{ ...panelSx, minHeight: 0, overflowY: { lg: 'auto' } }}>
    <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: T.text }}>Who can access this page</Typography>
    <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 0.5, mb: 1.5 }}>People with access can enroll face photos and change campus areas.</Typography>
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, px: 1.5, py: 1, mb: 1.5, borderRadius: 2, bgcolor: '#f8ecee' }}>
     <Typography sx={{ fontSize: '1.5rem', fontWeight: 800, color: T.accent }}>{count(access.people.filter(p => p.allowed).length)}</Typography>
     <Typography sx={{ fontSize: '0.72rem', color: T.text }}>of {count(access.people.length)} people have access</Typography>
    </Box>
    {roles.map(group => {
     const active = group.key === role;
     return <Box key={group.key} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 1, pr: 1.25, borderRadius: 2, border: `1px solid ${active ? T.accent : T.divider}`, bgcolor: active ? '#fdf7f7' : '#fff' }}>
      <Box component="button" type="button" aria-pressed={active} onClick={() => { setRole(group.key); setSearch(''); setFilter('all'); setPage(0); }}
       sx={{ flex: 1, minWidth: 0, display: 'block', textAlign: 'left', border: 0, bgcolor: 'transparent', cursor: 'pointer', fontFamily: 'inherit', px: 1.25, py: 1 }}>
       <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75 }}><Typography component="span" sx={{ fontSize: '0.8rem', fontWeight: 800, color: T.text }}>{group.label}</Typography><Typography component="span" sx={{ fontSize: '0.68rem', color: T.muted }}>{count(group.members.length)}</Typography></Box>
       <Box sx={{ height: 3, my: 0.75, borderRadius: 2, bgcolor: '#eee6e6', overflow: 'hidden' }}><Box sx={{ height: '100%', width: `${group.members.length ? group.allowed / group.members.length * 100 : 0}%`, bgcolor: T.accent }}/></Box>
       <Typography sx={{ fontSize: '0.66rem', color: T.muted }}>{group.allOn ? 'Everyone has access' : group.allowed ? `${count(group.allowed)} of ${count(group.members.length)} have access` : 'No one has access'}</Typography>
      </Box>
      {roleSwitch(group)}
     </Box>;
    })}
    <Box sx={{ display: 'flex', gap: 0.75, mt: 1.5, color: T.muted }}><LockOutlined sx={{ fontSize: 14 }}/><Typography sx={{ fontSize: '0.68rem' }}>Only Technical and Superadmin can change this list.</Typography></Box>
   </Card>

   <Card sx={{ ...panelSx, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 1.5 }}>
     <Box sx={{ flex: 1, minWidth: 220 }}>
      <Typography sx={{ ...headSx, color: T.accent }}>Role</Typography>
      <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, color: T.text }}>{current.label}<Box component="span" sx={{ ml: 0.75, fontSize: '0.74rem', fontWeight: 500, color: T.muted }}>· {count(current.members.length)} {current.members.length === 1 ? 'person' : 'people'}</Box></Typography>
      <Typography sx={{ fontSize: '0.7rem', color: T.muted }}>{current.note}</Typography>
     </Box>
     <Button size="small" onClick={() => toggleRole(current.members, allowAll, current.label)} disabled={saving || !changeable(current.members, allowAll).length} sx={plainButtonSx}>{allowAll ? 'Allow everyone' : 'Remove everyone'}</Button>
    </Box>
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.25 }}>
     <TextField size="small" placeholder="Search name or employee number" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} inputProps={{ 'aria-label': 'Search accounts' }}
      InputProps={{ startAdornment: <InputAdornment position="start"><Search fontSize="small"/></InputAdornment> }} sx={{ flex: 1, minWidth: 200 }}/>
     <Box role="group" aria-label="Filter by access" sx={{ display: 'flex', alignItems: 'center', p: 0.4, gap: 0.25, borderRadius: 2, bgcolor: '#f3efee' }}>
      {filters.map(([key, label]) => <Box component="button" type="button" key={key} aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(0); }}
       sx={{ border: 0, cursor: 'pointer', px: 1.25, py: 0.5, borderRadius: 1.5, fontFamily: 'inherit', fontSize: '0.72rem', fontWeight: 700, bgcolor: filter === key ? '#fff' : 'transparent', color: filter === key ? T.accent : T.muted, boxShadow: filter === key ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' }}>{label}</Box>)}
     </Box>
    </Box>
    <Box sx={{ ...columns, py: 0.75, bgcolor: '#faf7f7', borderRadius: 1.5 }}>
     <Typography sx={headSx}>Person</Typography><Typography sx={{ ...headSx, display: { xs: 'none', sm: 'block' } }}>Department</Typography><Typography sx={{ ...headSx, textAlign: 'right' }}>Access</Typography>
    </Box>
    <Box key={`${role}-${filter}-${shownPage}`} sx={{ flex: { lg: 1 }, minHeight: 0, overflowY: { lg: 'auto' } }}>
    {rows.map(person => {
     const allowed = !!person.allowed;
     const own = String(person.employeeNumber) === self;
     return <Box key={person.employeeNumber} sx={{ ...columns, py: 0.9, borderBottom: `1px solid ${T.divider}` }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
       <Avatar sx={{ width: 30, height: 30, fontSize: '0.66rem', fontWeight: 800, bgcolor: '#f8ecee', color: T.accent }}>{initialsOf(person)}</Avatar>
       <Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.text }}>{nameOf(person)}{own ? ' (you)' : ''}</Typography><Typography noWrap sx={{ fontSize: '0.66rem', color: T.muted }}>{person.employeeNumber}</Typography></Box>
      </Box>
      <Typography noWrap title={person.department || ''} sx={{ display: { xs: 'none', sm: 'block' }, fontSize: '0.72rem', color: T.muted }}>{person.department || '—'}</Typography>
      <Box sx={{ justifySelf: 'end' }}><Switch checked={allowed} disabled={(own && allowed) || saving} onChange={e => toggle(person, e.target.checked)} inputProps={{ 'aria-label': `Access for ${nameOf(person)}` }} sx={switchSx}/></Box>
     </Box>;
    })}
    {!rows.length && <Typography sx={{ py: 3, textAlign: 'center', fontSize: '0.74rem', color: T.muted }}>{current.members.length ? 'No one matches.' : 'No accounts.'}</Typography>}
    </Box>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5 }}>
     <Typography sx={{ flex: 1, fontSize: '0.7rem', color: T.muted }}>Showing {count(rows.length)} of {count(matches.length)}</Typography>
     {[['Previous page', ChevronLeft, -1, shownPage === 0], ['Next page', ChevronRight, 1, shownPage === lastPage]].map(([label, Icon, step, disabled]) =>
      <IconButton key={label} size="small" aria-label={label} disabled={disabled} onClick={() => setPage(shownPage + step)} sx={{ border: `1px solid ${T.divider}`, borderRadius: 1.5 }}><Icon sx={{ fontSize: 17 }}/></IconButton>)}
    </Box>
   </Card>
  </Box>
  {confirmDialog}
 </Box>;
}
