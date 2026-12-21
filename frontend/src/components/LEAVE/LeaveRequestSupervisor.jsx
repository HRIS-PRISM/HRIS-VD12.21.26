/**
 * SupervisorLeaveApproval.jsx
 * Supervisor-facing dashboard — view and approve/deny leave requests
 * for employees within the supervisor's assigned department(s).
 */

import { pushAuditSource } from '../../utils/axiosSetup';
import API_BASE_URL from '../../apiConfig';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import axios from 'axios';
import {
  Box, Grid, Modal, IconButton, CircularProgress, Card, Typography,
  Fade, Avatar, Tooltip, Button, TextField, Chip, Slide,
  ToggleButton, ToggleButtonGroup, FormControl, Select, MenuItem,
  TablePagination, Checkbox, Alert, Divider, InputAdornment, Tabs, Tab,
} from '@mui/material';
import {
  Close, EventNote, Search as SearchIcon, Refresh,
  Person as PersonIcon, CalendarMonth, CheckCircle,
  Cancel as CancelIcon, AccessTime, Block, Domain as DomainIcon,
  CheckBox as CheckBoxIcon, CheckBoxOutlineBlank as CheckBoxOutlineBlankIcon,
  ViewList as ViewListIcon, ViewModule as ViewModuleIcon,
  DoneAll as DoneAllIcon, ThumbDown as ThumbDownIcon,
  HistoryToggleOff, Schedule as ScheduleIcon,
  SupervisorAccount as SupervisorIcon, Lock as LockIcon,
  Badge as BadgeIcon, Group as GroupIcon, HelpOutline as HelpOutlineIcon,
  ErrorOutline as ErrorOutlineIcon, Warning as WarningIcon,
  NavigateBefore, NavigateNext,
  ManageSearch as ManageSearchIcon, FilterAlt as FilterAltIcon,
  OpenInFull as OpenInFullIcon,
  FormatListBulleted as FormatListBulletedIcon,
} from '@mui/icons-material';
import { styled, alpha } from '@mui/material/styles';
import { useSocket } from '../../contexts/SocketContext';
import AccessDenied from '../AccessDenied';
import LoadingOverlay from '../LoadingOverlay';
import SuccessfulOverlay from '../SuccessfulOverlay';
import usePageAccess from '../../hooks/usePageAccess';
import { normalizeRole } from '../../utils/pageAccessUtils';
import { getUserInfo } from '../../utils/auth';
import { logAttendanceModuleAction } from '../../utils/moduleEmployeeSearchAudit';

const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } };
};

const getSupervisorEmployeeNumber = () => {
  const fromToken = getUserInfo()?.employeeNumber;
  const fromStorage = localStorage.getItem('employeeNumber');
  const resolved = fromToken || fromStorage;
  return resolved ? String(resolved).trim() : null;
};

const getUserRole = () => {
  try {
    const token = localStorage.getItem('token');
    if (!token) return null;
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.role ? String(payload.role) : null;
  } catch { return null; }
};

// ── Theme ──────────────────────────────────────────────────────────────────────
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  accentHover: 'rgba(109,35,35,0.10)',
  headerGrad: 'linear-gradient(180deg,#6d2323 0%,#7e2c2c 100%)',
  rowEven: '#ffffff',
  rowOdd: 'rgba(109,35,35,0.025)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  divider: 'rgba(0,0,0,0.08)',
};

const TX_PER_PAGE = 5;

const allStatusOptions = [
  { value: '0', label: 'Pending Review',               short: 'Pending',     color: '#F57C00', bg: '#FFF3E0', icon: AccessTime  },
  { value: '1', label: 'Supervisor Approved',           short: 'Sup. Approv.', color: '#1565C0', bg: '#E3F2FD', icon: CheckCircle },
  { value: '2', label: 'HR Approved',                  short: 'HR Approved', color: '#2E7D32', bg: '#E8F5E9', icon: CheckCircle },
  { value: '3', label: 'Denied',                       short: 'Denied',      color: '#C62828', bg: '#FFEBEE', icon: Block       },
  { value: '4', label: 'Cancelled',                    short: 'Cancelled',   color: '#757575', bg: '#F5F5F5', icon: CancelIcon  },
];

// ── Shimmer / Wireframe ────────────────────────────────────────────────────────
const shimmerKf = `
@keyframes shimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes blink {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.55; }
}`;

const Bone = ({ w = '100%', h = 14, r = 6, sx = {} }) => (
  <Box
    sx={{
      height: h,
      borderRadius: r,
      background: `linear-gradient(90deg, rgba(109,35,35,0.07) 25%, rgba(109,35,35,0.14) 50%, rgba(109,35,35,0.07) 75%)`,
      backgroundSize: '800px 100%',
      animation: 'shimmer 1.6s infinite linear',
      flexShrink: 0,
      width: w,
      ...sx,
    }}
  />
);

const Wireframe = () => (
  <>
    <style>{shimmerKf}</style>
    <Box
      sx={{
        py: { xs: 1, md: 2 },
        mt: { xs: 0, md: -2 },
        mb: { xs: 1, md: 2 },
        width: '100vw',
        maxWidth: '100%',
        position: 'relative',
        left: '63%',
        transform: 'translateX(-61%)',
        px: { xs: 2, sm: 3, md: 6 },
      }}
    >
      {/* Page Header skeleton */}
      <Box sx={{ mb: 2, borderRadius: 2, overflow: 'hidden', border: `1px solid ${T.accentBorder}`, animation: 'blink 2s ease-in-out infinite' }}>
        <Box sx={{ px: 4, py: 3, background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, position: 'relative', overflow: 'hidden' }}>
          <Box sx={{ position: 'absolute', top: -50, right: -50, width: 200, height: 200, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.06)' }} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <Box sx={{ width: 32, height: 32, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.12)', flexShrink: 0 }} />
            <Box sx={{ flex: 1 }}>
              <Bone w={240} h={18} sx={{ mb: 1 }} />
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.3 }}>
                <Bone w={280} h={11} />
                <Box sx={{ width: 80, height: 20, borderRadius: 6, bgcolor: 'rgba(109,35,35,0.08)', border: `1px solid ${T.accentBorder}` }} />
              </Box>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
            <Box sx={{ width: 90, height: 30, borderRadius: 6, bgcolor: 'rgba(245,124,0,0.1)', border: '1px solid rgba(245,124,0,0.25)' }} />
            <Box sx={{ width: 90, height: 30, borderRadius: 6, bgcolor: 'rgba(109,35,35,0.08)', border: `1px solid ${T.accentBorder}` }} />
            <Box sx={{ width: 130, height: 34, borderRadius: 2, bgcolor: 'rgba(109,35,35,0.12)' }} />
            <Box sx={{ width: 36, height: 36, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.1)' }} />
          </Box>
        </Box>
      </Box>

      {/* Department chips skeleton */}
      <Box sx={{ mb: 1.5, display: 'flex', gap: 0.75 }}>
        {[80, 110, 95].map((w, i) => (
          <Box key={i} sx={{ width: w, height: 28, borderRadius: 6, bgcolor: 'rgba(109,35,35,0.06)', border: `1px solid ${T.accentBorder}`, animation: 'blink 2s ease-in-out infinite', animationDelay: `${i * 0.1}s` }} />
        ))}
      </Box>

      <Grid container spacing={2}>
        <Grid item xs={12}>
          {/* Records card skeleton */}
          <Box sx={{ borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', overflow: 'hidden', animation: 'blink 2s ease-in-out 0.05s infinite', height: 'calc(100vh - 322px)', display: 'flex', flexDirection: 'column' }}>
            {/* Toolbar skeleton */}
            <Box sx={{ px: 3.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <Box sx={{ width: 17, height: 17, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.2)' }} />
                  <Bone w={200} h={13} />
                </Box>
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <Box sx={{ width: 80, height: 28, borderRadius: 2, bgcolor: '#fff', border: `1px solid ${T.accentBorder}` }} />
                  <Box sx={{ width: 60, height: 28, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: '#fff' }} />
                </Box>
              </Box>
              {/* Search bar skeleton */}
              <Box sx={{ height: 40, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', mb: 1.5 }} />
              {/* Status filter pills skeleton */}
              <Box sx={{ display: 'flex', gap: 0.75 }}>
                {[80, 90, 95, 100, 85].map((w, i) => (
                  <Box key={i} sx={{ flex: 1, height: 30, borderRadius: 1.5, bgcolor: i === 0 ? 'rgba(109,35,35,0.15)' : 'transparent', border: `1.5px solid ${i === 0 ? T.accent : T.accentBorder}` }} />
                ))}
              </Box>
            </Box>

            {/* Card grid skeleton */}
            <Box sx={{ flexGrow: 1, p: 2, overflowY: 'auto' }}>
              <Grid container spacing={1.5}>
                {[...Array(8)].map((_, i) => (
                  <Grid item xs={12} sm={4} md={3} key={i} sx={{ display: 'flex' }}>
                    <Box sx={{ width: '100%', p: 2, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', display: 'flex', flexDirection: 'column', gap: 0.75, animation: 'blink 2s ease-in-out infinite', animationDelay: `${i * 0.07}s` }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
                        <Box sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.1)' }} />
                        <Bone w={60} h={9} />
                        <Box sx={{ ml: 'auto', width: 50, height: 18, borderRadius: 1, bgcolor: 'rgba(109,35,35,0.06)', border: `0.5px solid ${T.accentBorder}` }} />
                      </Box>
                      <Bone w="75%" h={12} sx={{ mb: 0.25 }} />
                      <Bone w="90%" h={10} sx={{ mb: 0.5 }} />
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Bone w={80} h={9} />
                        <Box sx={{ width: 65, height: 20, borderRadius: '4px', bgcolor: '#FFF3E0', border: '1px solid rgba(245,124,0,0.25)' }} />
                      </Box>
                    </Box>
                  </Grid>
                ))}
              </Grid>
            </Box>
          </Box>
        </Grid>
      </Grid>
    </Box>
  </>
);

// ── Leave Request Management look (matches LeaveRequest.jsx) ───────────────────
const LR = {
  sub: '#f8f0f0',
  line: 'rgba(0,0,0,0.09)',
  panelBg: '#f8f0f0',
  tile: '#f3e4e4',
  title: '#3d1414',
  cardLine: 'rgba(0,0,0,0.07)',
  font: "'Poppins', sans-serif",
};

const SectionCard = styled(Card)({
  borderRadius: 16,
  boxShadow: '0 1px 3px rgba(109,35,35,0.06)',
  border: '1px solid rgba(109,35,35,0.32)',
  overflow: 'hidden',
  background: T.surface,
});

const FieldInput = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 10, fontSize: '0.875rem', backgroundColor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
  },
  '& .MuiInputLabel-root.Mui-focused': { color: T.accent },
});

const AccentButton = styled(Button)({
  borderRadius: 8, textTransform: 'none', fontWeight: 600,
  fontSize: '0.875rem', letterSpacing: '0.01em', transition: 'all 0.18s ease',
  '&:hover': { transform: 'translateY(-1px)' },
  '&:active': { transform: 'translateY(0)' },
});

const selectSx = {
  borderRadius: '10px',
  fontSize: '0.875rem',
  bgcolor: '#fff',
  '& .MuiOutlinedInput-notchedOutline': { borderColor: T.accentBorder },
  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: T.accent },
  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: T.accent, borderWidth: '1.5px' },
};

const scrollbarSx = {
  '&::-webkit-scrollbar': { width: 4 },
  '&::-webkit-scrollbar-thumb': { bgcolor: T.accentBorder, borderRadius: 2 },
  '&::-webkit-scrollbar-track': { bgcolor: 'transparent' },
};

const FilterPill = ({ active, onClick, children, count = null }) => (
  <Box component="button" type="button" onClick={onClick}
    sx={{ height: 32, px: 1.75, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 0.75, whiteSpace: 'nowrap',
      bgcolor: active ? T.accent : '#fbf3f3', color: active ? '#fff' : T.text, border: `1px solid ${active ? T.accent : T.accentBorder}`, transition: 'all 0.15s',
      '&:hover': { bgcolor: active ? T.accentDark : T.accentHover } }}>
    {children}
    {count !== null && <Box component="span" sx={{ fontSize: '0.7rem', fontWeight: 600, color: active ? 'rgba(255,255,255,0.8)' : T.faint }}>{count}</Box>}
  </Box>
);

const FieldLabel = ({ children }) => (
  <Typography sx={{ fontSize: '0.64rem', color: T.muted, mb: 0.25, ml: 0.25, lineHeight: 1.2 }}>{children}</Typography>
);

const PageButtons = ({ page, totalPages, onChange }) => {
  const win = 5;
  const end = Math.min(totalPages, Math.max(1, page - Math.floor(win / 2)) + win - 1);
  const start = Math.max(1, end - win + 1);
  const nums = [];
  for (let n = start; n <= end; n += 1) nums.push(n);
  const navSx = { width: 28, height: 28, borderRadius: '8px', color: T.muted, '&:hover': { bgcolor: T.accentFaint }, '&.Mui-disabled': { color: '#c9c9c9' } };
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <IconButton size="small" disabled={page <= 1} onClick={() => onChange(page - 1)} sx={navSx}><NavigateBefore sx={{ fontSize: 18 }} /></IconButton>
      {nums.map((n) => (
        <Box key={n} component="button" type="button" onClick={() => onChange(n)}
          sx={{ minWidth: 28, height: 28, px: 0.5, borderRadius: '8px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700,
            border: `1px solid ${n === page ? T.accent : 'transparent'}`, bgcolor: n === page ? T.accent : 'transparent', color: n === page ? '#fff' : T.text,
            '&:hover': { bgcolor: n === page ? T.accentDark : T.accentFaint } }}>
          {n}
        </Box>
      ))}
      <IconButton size="small" disabled={page >= totalPages} onClick={() => onChange(page + 1)} sx={navSx}><NavigateNext sx={{ fontSize: 18 }} /></IconButton>
    </Box>
  );
};

const PagerFooter = ({ from, to, total, noun, rowsPerPage, rowOptions, onRowsPerPage, page, totalPages, onPage }) => (
  <Box sx={{ px: 2.5, py: 1.25, borderTop: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap', flexShrink: 0 }}>
    <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>
      Showing <Box component="span" sx={{ fontWeight: 700, color: T.accentMid }}>{from}–{to}</Box> of <Box component="span" sx={{ fontWeight: 700, color: T.accentMid }}>{total}</Box> {noun}
    </Typography>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography sx={{ fontSize: '0.74rem', color: T.muted }}>Rows per page</Typography>
        <Box component="select" value={rowsPerPage} onChange={(e) => onRowsPerPage(Number(e.target.value))}
          sx={{ height: 28, px: 0.75, borderRadius: '8px', border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', fontSize: '0.78rem', fontWeight: 700, fontFamily: 'inherit', color: T.text, cursor: 'pointer', outline: 'none' }}>
          {rowOptions.map((o) => <option key={o} value={o}>{o}</option>)}
        </Box>
      </Box>
      <PageButtons page={page} totalPages={totalPages} onChange={onPage} />
    </Box>
  </Box>
);

// Modal shell shared by every dialog on this page (same as Leave Request Management)
const modalPaperSx = {
  outline: 'none', width: '100%', borderRadius: '16px', overflow: 'hidden',
  border: '1px solid rgba(0,0,0,0.08)',
  boxShadow: '0 24px 64px -16px rgba(40,10,10,0.32), 0 4px 12px rgba(0,0,0,0.06)',
  bgcolor: T.surface, display: 'flex', flexDirection: 'column', fontFamily: LR.font,
  '& .MuiTypography-root': { fontFamily: 'inherit' },
  '& .MuiButton-root, & .MuiInputBase-root, & .MuiInputLabel-root, & .MuiFormHelperText-root': { fontFamily: 'inherit' },
};

const ModalHeader = ({ icon: Icon, title, subtitle, onClose, right = null, tone = null }) => (
  <Box sx={{ px: 3, py: 2, bgcolor: '#fff', borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.5, flexShrink: 0 }}>
    <Box sx={{ width: 42, height: 42, borderRadius: '12px', bgcolor: tone ? alpha(tone, 0.1) : LR.tile, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Icon sx={{ fontSize: 21, color: tone || T.accent }} />
    </Box>
    <Box sx={{ minWidth: 0, flex: 1 }}>
      <Typography sx={{ fontSize: '1.02rem', fontWeight: 800, color: LR.title, lineHeight: 1.25 }}>{title}</Typography>
      {subtitle && (
        <Box sx={{ fontSize: '0.74rem', fontWeight: 600, color: T.accentMid, mt: 0.2, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>{subtitle}</Box>
      )}
    </Box>
    {right}
    {onClose && (
      <IconButton onClick={onClose} aria-label="Close" sx={{ width: 34, height: 34, borderRadius: '10px', color: T.muted, '&:hover': { bgcolor: T.accentFaint, color: T.accent } }}>
        <Close sx={{ fontSize: 19 }} />
      </IconButton>
    )}
  </Box>
);

const modalBtnSx = {
  minHeight: 38, px: 2.25, borderRadius: '10px', cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75,
  fontSize: '0.8rem', fontWeight: 700, fontFamily: LR.font, whiteSpace: 'nowrap', textTransform: 'none',
  transition: 'background-color 0.15s, border-color 0.15s, box-shadow 0.15s',
  '&:disabled': { bgcolor: '#f1f1f1', color: '#a6a6a6', borderColor: '#e0e0e0', boxShadow: 'none', cursor: 'not-allowed' },
};

const ModalPrimaryBtn = ({ children, onClick, disabled, color = T.accent, icon = null, grow = true }) => {
  const dark = color === T.accent ? T.accentDark : alpha(color, 0.85);
  return (
    <Box component="button" type="button" onClick={onClick} disabled={disabled}
      sx={{ ...modalBtnSx, flex: grow ? 1 : 'none', bgcolor: color, color: '#fff', border: `1.5px solid ${color}`, boxShadow: `0 2px 6px ${alpha(color, 0.32)}`,
        '&:hover:not(:disabled)': { bgcolor: dark, borderColor: dark, boxShadow: `0 3px 10px ${alpha(color, 0.38)}` } }}>
      {icon}{children}
    </Box>
  );
};

const ModalGhostBtn = ({ children, onClick, disabled, color = T.accent, icon = null }) => (
  <Box component="button" type="button" onClick={onClick} disabled={disabled}
    sx={{ ...modalBtnSx, bgcolor: '#fff', color, border: `1.5px solid ${alpha(color, 0.55)}`, boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
      '&:hover:not(:disabled)': { bgcolor: alpha(color, 0.06), borderColor: color } }}>
    {icon}{children}
  </Box>
);

const ModalFooter = ({ children }) => (
  <Box sx={{ px: 3, py: 1.75, bgcolor: '#fff', borderTop: `1px solid ${T.divider}`, display: 'flex', gap: 1.5, flexShrink: 0 }}>{children}</Box>
);

// White card used for each block inside a modal body
const InfoCard = ({ label, children }) => (
  <Box sx={{ px: 2, py: 1.5, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${LR.cardLine}` }}>
    <Typography sx={{ fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.muted, mb: 0.6 }}>{label}</Typography>
    {children}
  </Box>
);

const StatusPill = ({ status }) => {
  const opt  = allStatusOptions.find((o) => o.value === String(status)) || allStatusOptions[0];
  const Icon = opt.icon;
  return (
    <Chip size="small" icon={<Icon style={{ fontSize: 11, color: opt.color }} />} label={opt.short}
      sx={{ height: 22, fontSize: '0.7rem', fontWeight: 600, bgcolor: opt.bg, color: opt.color, border: `1px solid ${alpha(opt.color, 0.45)}`, borderRadius: '6px', '& .MuiChip-icon': { ml: '5px' } }} />
  );
};

const RoleBadge = ({ role }) => {
  const label = (role || 'Supervisor').trim() || 'Supervisor';
  const cfg = { Dean: { color: '#6d2323', bg: 'rgba(109,35,35,0.08)' }, 'Department Head': { color: '#1B5E20', bg: 'rgba(27,94,32,0.08)' }, Supervisor: { color: '#1565C0', bg: 'rgba(21,101,192,0.08)' } };
  const c   = cfg[label] || { color: '#5D4037', bg: 'rgba(93,64,55,0.08)' };
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 1.25, py: 0.3, borderRadius: 6, bgcolor: c.bg }}>
      <BadgeIcon sx={{ fontSize: 11, color: c.color }} />
      <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: c.color }}>{label}</Typography>
    </Box>
  );
};

// ── Confirm Modal ──────────────────────────────────────────────────────────────
const ConfirmModal = ({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', confirmColor = T.accent, loading = false, icon: Icon = HelpOutlineIcon }) => (
  <Modal open={open} onClose={loading ? undefined : onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, zIndex: 1400 }}>
    <Fade in={open}>
      <Box sx={{ ...modalPaperSx, maxWidth: 440 }}>
        <ModalHeader icon={Icon} title={title} tone={confirmColor} onClose={loading ? undefined : onClose} />
        <Box sx={{ p: 2, bgcolor: LR.panelBg }}>
          <Box sx={{ px: 2, py: 1.5, borderRadius: '12px', bgcolor: '#fff', border: `1px solid ${LR.cardLine}`, borderLeft: `3px solid ${confirmColor}` }}>
            <Typography sx={{ fontSize: '0.82rem', color: T.text, lineHeight: 1.65, whiteSpace: 'pre-line' }}>{message}</Typography>
          </Box>
        </Box>
        <ModalFooter>
          <ModalGhostBtn disabled={loading} onClick={onClose}>Cancel</ModalGhostBtn>
          <ModalPrimaryBtn disabled={loading} onClick={onConfirm} color={confirmColor}
            icon={loading ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : null}>
            {confirmLabel}
          </ModalPrimaryBtn>
        </ModalFooter>
      </Box>
    </Fade>
  </Modal>
);

// ── Detail Modal ───────────────────────────────────────────────────────────────
const DetailModal = ({ open, onClose, request, supervisorCtx, onAction, actionLoading }) => {
  const [denialReason, setDenialReason] = useState('');
  const [showDenial,   setShowDenial]   = useState(false);

  useEffect(() => { if (!open) { setDenialReason(''); setShowDenial(false); } }, [open]);

  if (!request) return null;

  const isLocked    = ['1', '2', '3', '4'].includes(String(request.status));
  const isPending   = String(request.status) === '0';
  const leaveDates  = Array.isArray(request.leave_date)
    ? request.leave_date
    : String(request.leave_date || '').split(',').map((s) => s.trim()).filter(Boolean);
  const formatDate  = (s) => { const [y, m, d] = s.split('-'); return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const currentOpt  = allStatusOptions.find((o) => o.value === String(request.status)) || allStatusOptions[0];
  const CurrentIcon = currentOpt.icon;

  return (
    <Modal open={open} onClose={onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
      <Fade in={open}>
        <Box sx={{ ...modalPaperSx, maxWidth: 560, maxHeight: '92vh' }}>
          <ModalHeader icon={EventNote} title="Leave Request Details" onClose={onClose}
            subtitle={<><span>#{request.employeeNumber} · {request.employeeName || '—'}</span><StatusPill status={request.status} /></>} />

          {/* Body */}
          <Box sx={{ flexGrow: 1, overflowY: 'auto', p: 2, bgcolor: LR.panelBg, display: 'flex', flexDirection: 'column', gap: 1.5, ...scrollbarSx }}>
            <InfoCard label="Employee">
              <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: T.accent }}>#{request.employeeNumber}</Typography>
              <Typography sx={{ fontSize: '0.8rem', color: T.text }}>{request.employeeName || '—'}</Typography>
            </InfoCard>

            <Grid container spacing={1.5}>
              <Grid item xs={6}>
                <InfoCard label="Leave type">
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <Box sx={{ px: 0.85, py: 0.2, borderRadius: 1, bgcolor: T.accentFaint, border: `0.5px solid ${T.accentBorder}` }}>
                      <Typography sx={{ fontSize: '0.68rem', fontWeight: 800, color: T.accent }}>{request.leave_code}</Typography>
                    </Box>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: T.text }}>{request.leave_description || request.leave_code}</Typography>
                  </Box>
                </InfoCard>
              </Grid>
              <Grid item xs={6}>
                <InfoCard label="Duration">
                  <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: T.text }}>{leaveDates.length} day(s)</Typography>
                </InfoCard>
              </Grid>
            </Grid>

            <InfoCard label="Leave date(s)">
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.6 }}>
                {leaveDates.map((d) => (
                  <Box key={d} sx={{ px: 1, py: 0.35, borderRadius: 1, bgcolor: T.accentFaint, border: `0.5px solid ${T.accentBorder}` }}>
                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: T.accent }}>{formatDate(d)}</Typography>
                  </Box>
                ))}
              </Box>
            </InfoCard>

            <Grid container spacing={1.5}>
              <Grid item xs={6}>
                <InfoCard label="Department">
                  <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: T.text }}>{request.departmentCode || '—'}</Typography>
                  {request.departmentDescription && <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>{request.departmentDescription}</Typography>}
                  {request.designatedOfficeCode && (
                    <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 0.5 }}>
                      Designated office: <Box component="span" sx={{ fontWeight: 600, color: T.text }}>{request.designatedOfficeDescription || request.designatedOfficeCode}</Box>
                    </Typography>
                  )}
                </InfoCard>
              </Grid>
              <Grid item xs={6}>
                <InfoCard label="Filed on">
                  <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: T.text }}>
                    {request.created_at ? new Date(request.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A'}
                  </Typography>
                </InfoCard>
              </Grid>
            </Grid>

            <InfoCard label="Current status">
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                <CurrentIcon sx={{ fontSize: 20, color: currentOpt.color }} />
                <Box>
                  <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: currentOpt.color }}>{currentOpt.label}</Typography>
                  {isLocked && !isPending && (
                    <Typography sx={{ fontSize: '0.72rem', color: T.muted }}>
                      {String(request.status) === '1' ? 'Awaiting final HR approval.' : String(request.status) === '2' ? 'Fully approved by HR.' : 'No further actions available.'}
                    </Typography>
                  )}
                  {request.supervisor_acted_name && (
                    <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 0.25 }}>
                      {String(request.status) === '3' ? 'Denied' : 'Approved'} by{' '}
                      <Box component="span" sx={{ fontWeight: 600, color: T.text }}>{request.supervisor_acted_name}</Box>
                      {request.supervisor_acted_role ? ` (${request.supervisor_acted_role})` : ''}
                      {request.supervisor_acted_at ? ` · ${new Date(request.supervisor_acted_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}
                    </Typography>
                  )}
                </Box>
              </Box>
            </InfoCard>

            {supervisorCtx && (
              <Typography sx={{ fontSize: '0.72rem', color: T.muted, px: 0.5 }}>
                Acting as <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>{supervisorCtx.departments[0]?.role || 'Supervisor'}</Box> for{' '}
                {supervisorCtx.departments.map((d) => d.description || d.code).join(', ')}
              </Typography>
            )}

            {isPending && showDenial && (
              <InfoCard label="Reason for denial (optional)">
                <FieldInput fullWidth multiline minRows={2} size="small"
                  value={denialReason} onChange={(e) => setDenialReason(e.target.value)}
                  placeholder="Provide a reason for denying this request…" />
              </InfoCard>
            )}
          </Box>

          {/* Footer */}
          <ModalFooter>
            {!isPending && <ModalGhostBtn onClick={onClose}>Close</ModalGhostBtn>}
            {isPending && (showDenial ? (
              <>
                <ModalGhostBtn onClick={() => setShowDenial(false)}>Back</ModalGhostBtn>
                <ModalPrimaryBtn color="#C62828" disabled={actionLoading} onClick={() => onAction(request, 3, denialReason)}
                  icon={actionLoading ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <ThumbDownIcon sx={{ fontSize: 15 }} />}>
                  Confirm denial
                </ModalPrimaryBtn>
              </>
            ) : (
              <>
                <ModalGhostBtn onClick={onClose}>Close</ModalGhostBtn>
                <ModalGhostBtn color="#C62828" disabled={actionLoading} onClick={() => setShowDenial(true)} icon={<ThumbDownIcon sx={{ fontSize: 15 }} />}>Deny</ModalGhostBtn>
                <ModalPrimaryBtn color="#1565C0" disabled={actionLoading} onClick={() => onAction(request, 1, '')}
                  icon={actionLoading ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <CheckCircle sx={{ fontSize: 15 }} />}>
                  Approve
                </ModalPrimaryBtn>
              </>
            ))}
          </ModalFooter>
        </Box>
      </Fade>
    </Modal>
  );
};

// ── Transaction Logs Panel ─────────────────────────────────────────────────────
const TxLogsPanel = ({ open, onClose, logs, loading, error, auditPage, setAuditPage, searchTerm, setSearchTerm }) => {
  const total     = logs.length;
  const filtered  = useMemo(() => {
    const s = searchTerm.toLowerCase().trim();
    if (!s) return logs;
    return logs.filter((l) => (l.message || '').toLowerCase().includes(s) || (l.employee_id || '').toString().toLowerCase().includes(s));
  }, [logs, searchTerm]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / TX_PER_PAGE));
  const paginated  = filtered.slice((auditPage - 1) * TX_PER_PAGE, auditPage * TX_PER_PAGE);

  const getKind = (msg = '') => {
    const m = msg.toLowerCase();
    if (m.includes('approved'))   return { label: 'Approved',   color: '#1565C0', bg: '#E3F2FD', Icon: CheckCircle   };
    if (m.includes('denied'))     return { label: 'Denied',     color: '#C62828', bg: '#FFEBEE', Icon: Block          };
    if (m.includes('submitted') || m.includes('request')) return { label: 'Submitted', color: T.accent, bg: T.accentFaint, Icon: EventNote };
    if (m.includes('bulk'))       return { label: 'Bulk Action', color: '#E65100', bg: '#FFF3E0', Icon: DoneAllIcon    };
    return { label: 'Activity', color: '#546E7A', bg: '#ECEFF1', Icon: ScheduleIcon };
  };

  if (!open) return null;

  return (
    <SectionCard sx={{ height: 'calc(100vh - 322px)', display: 'flex', flexDirection: 'column' }}>
      <ModalHeader icon={HistoryToggleOff} title="Department Transaction Logs" subtitle={`${total} recorded action${total !== 1 ? 's' : ''}`} onClose={onClose} />

      <Box sx={{ px: 3, py: 1.5, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint }}>
        <FieldInput value={searchTerm} onChange={(e) => { setSearchTerm(e.target.value); setAuditPage(1); }}
          placeholder="Search logs…" size="small" fullWidth
          InputProps={{ startAdornment: <ManageSearchIcon sx={{ fontSize: 15, color: T.muted, mr: 0.5 }} /> }} />
      </Box>

      <Box sx={{ flexGrow: 1, overflowY: 'auto', p: 2, bgcolor: T.accentFaint, ...scrollbarSx }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={24} sx={{ color: T.accent }} /></Box>
        ) : error ? (
          <Alert severity="error" sx={{ borderRadius: 2 }}>{error}</Alert>
        ) : filtered.length === 0 ? (
          <Box sx={{ py: 8, textAlign: 'center' }}>
            <HistoryToggleOff sx={{ fontSize: 36, color: alpha(T.accent, 0.2), mb: 1 }} />
            <Typography sx={{ fontSize: '0.9rem', color: T.muted }}>{total === 0 ? 'No activity yet.' : 'No matching logs.'}</Typography>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {paginated.map((log) => {
              const { label, color, bg, Icon } = getKind(log.message);
              const ts = log.created_at ? new Date(log.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;
              return (
                <Box key={log.id} sx={{ bgcolor: '#fff', borderRadius: 2, p: 2, border: `1px solid ${T.accentBorder}`, borderLeft: `4px solid ${color}` }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1, flexWrap: 'wrap', gap: 0.75 }}>
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 1.25, py: 0.35, borderRadius: '6px', bgcolor: bg, border: `1px solid ${alpha(color, 0.2)}` }}>
                      <Icon sx={{ fontSize: 12, color }} /><Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color }}>{label}</Typography>
                    </Box>
                    {ts && <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}><ScheduleIcon sx={{ fontSize: 11, color: T.faint }} /><Typography sx={{ fontSize: '0.7rem', color: T.faint }}>{ts}</Typography></Box>}
                  </Box>
                  <Typography sx={{ fontSize: '0.85rem', color: T.text, lineHeight: 1.6 }}>{log.message}</Typography>
                </Box>
              );
            })}
            {totalPages > 1 && (
              <Box sx={{ mt: 1, pt: 2, borderTop: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1 }}>
                <IconButton size="small" disabled={auditPage === 1} onClick={() => setAuditPage((p) => p - 1)}
                  sx={{ width: 32, height: 32, borderRadius: 1.5, border: `1px solid ${auditPage === 1 ? T.divider : T.accentBorder}`, color: auditPage === 1 ? T.faint : T.accent }}>
                  <NavigateBefore sx={{ fontSize: 16 }} />
                </IconButton>
                <Box sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.accent, px: 1.25, py: 0.45, borderRadius: 1.5, bgcolor: '#fff', border: `1px solid ${T.accentBorder}` }}>
                  {auditPage} / {totalPages}
                </Box>
                <IconButton size="small" disabled={auditPage === totalPages} onClick={() => setAuditPage((p) => p + 1)}
                  sx={{ width: 32, height: 32, borderRadius: 1.5, border: `1px solid ${auditPage === totalPages ? T.divider : T.accentBorder}`, color: auditPage === totalPages ? T.faint : T.accent }}>
                  <NavigateNext sx={{ fontSize: 16 }} />
                </IconButton>
              </Box>
            )}
          </Box>
        )}
      </Box>
    </SectionCard>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
const SupervisorLeaveApproval = () => {
  const { hasAccess, loading: accessLoading } = usePageAccess('leave-request-supervisor');
  // Entries the backend writes for this page's requests name it as their source
  useEffect(() => pushAuditSource('Leave Request (Supervisor)'), []);
  const { socket, connected } = useSocket();
  const refreshRef            = useRef(null);

  const supervisorEmpNum = getSupervisorEmployeeNumber();
  const userRole = getUserRole();

  const [supervisorCtx,   setSupervisorCtx]   = useState(null);
  const [ctxLoading,      setCtxLoading]       = useState(true);
  const [requests,        setRequests]         = useState([]);
  const [loading,         setLoading]          = useState(true);
  const [actionLoading,   setActionLoading]    = useState(false);
  const [searchTerm,      setSearchTerm]       = useState('');
  const [statusFilter,    setStatusFilter]     = useState('all');
  const [deptFilter,      setDeptFilter]       = useState('all');
  const [dateRangeFilter, setDateRangeFilter]  = useState('all');
  const [leaveTypeFilter, setLeaveTypeFilter]  = useState('all');
  const [dateFiledFilter, setDateFiledFilter]  = useState('');
  const [viewMode,        setViewMode]         = useState('grid');
  const [viewRequest,     setViewRequest]      = useState(null);
  const [page,            setPage]             = useState(0);
  const [rowsPerPage,     setRowsPerPage]      = useState(12);
  const [selectMode,      setSelectMode]       = useState(false);
  const [selectedIds,     setSelectedIds]      = useState([]);
  const [bulkLoading,     setBulkLoading]      = useState(false);
  const [successOpen,     setSuccessOpen]      = useState(false);
  const [successAction,   setSuccessAction]    = useState('status');
  const [txOpen,          setTxOpen]           = useState(false);
  const [txLogs,          setTxLogs]           = useState([]);
  const [txLoading,       setTxLoading]        = useState(false);
  const [txError,         setTxError]          = useState('');
  const [txSearch,        setTxSearch]         = useState('');
  const [txPage,          setTxPage]           = useState(1);
  const [confirmModal,    setConfirmModal]     = useState({ open: false, title: '', message: '', confirmLabel: 'Confirm', confirmColor: T.accent, loading: false, icon: HelpOutlineIcon, onConfirm: () => {} });

  const showConfirm  = (opts) => setConfirmModal({ open: true, title: '', message: '', confirmLabel: 'Confirm', confirmColor: T.accent, loading: false, icon: HelpOutlineIcon, onConfirm: () => {}, ...opts });
  const closeConfirm = () => setConfirmModal((p) => ({ ...p, open: false, loading: false }));

  const fetchContext = useCallback(async () => {
    setCtxLoading(true);
    try {
      const r = await axios.get(`${API_BASE_URL}/api/supervisor-leave/context/me`, getAuthHeaders());
      const data = r.data || { isSupervisor: false, departments: [] };
      setSupervisorCtx(data);
      return data;
    } catch {
      setSupervisorCtx({ isSupervisor: false, departments: [] });
      return null;
    } finally {
      setCtxLoading(false);
    }
  }, []);

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (deptFilter   !== 'all') params.set('departmentCode', deptFilter);
      const r = await axios.get(`${API_BASE_URL}/api/supervisor-leave/requests/me?${params.toString()}`, getAuthHeaders());
      const list = Array.isArray(r.data) ? r.data : [];
      setRequests(list);
      return list;
    } catch { setRequests([]); return null; } finally { setLoading(false); }
  }, [statusFilter, deptFilter]);

  const fetchTxLogs = useCallback(async () => {
    if (!supervisorEmpNum) return;
    setTxLoading(true); setTxError('');
    try {
      const params = new URLSearchParams();
      // Filter by selected department, or include all assigned departments
      if (deptFilter !== 'all') {
        params.set('departmentCode', deptFilter);
      } else if (supervisorCtx?.departments?.length) {
        // Get all assigned department codes
        const deptCodes = supervisorCtx.departments.map((d) => d.code);
        if (deptCodes.length > 0) params.set('departmentCodes', deptCodes.join(','));
      }
      const r = await axios.get(`${API_BASE_URL}/api/supervisor-leave/transactions/me?${params.toString()}`, getAuthHeaders());
      const logs = Array.isArray(r.data) ? r.data : [];
      setTxLogs(logs);
      logAttendanceModuleAction({
        module: 'Leave Request (Supervisor)',
        auditButton: 'Viewed leave transaction logs',
        targetEmployeeNumber: '#department',
        targetEmployeeName: deptFilter !== 'all' ? deptFilter : 'All assigned departments',
        auditEvent: 'leave_supervisor_transactions_view',
        recordsCount: logs.length,
      });
    } catch { setTxError('Failed to load transaction logs.'); } finally { setTxLoading(false); }
  }, [supervisorEmpNum, supervisorCtx, deptFilter]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const ctx = await fetchContext();
      if (cancelled) return;
      if (ctx?.isSupervisor || ctx?.departments?.length > 0) {
        window.dispatchEvent(new CustomEvent('pageAccessUpdated', {
          detail: { employeeNumber: ctx.supervisorEmployeeNumber || supervisorEmpNum },
        }));
      }
      const list = await fetchRequests();
      // One view entry per open / filter change — socket refreshes are not views
      if (!cancelled && list) {
        logAttendanceModuleAction({
          module: 'Leave Request (Supervisor)',
          auditButton: 'Viewed leave requests',
          targetEmployeeNumber: '#department',
          targetEmployeeName: deptFilter !== 'all' ? deptFilter : 'All assigned departments',
          auditEvent: 'leave_supervisor_view',
          recordsCount: list.length,
          viewType: statusFilter !== 'all' ? `Status: ${statusFilter}` : 'All statuses',
        });
      }
    };
    load();
    return () => { cancelled = true; };
  }, [fetchContext, fetchRequests, supervisorEmpNum, deptFilter]);
  useEffect(() => { refreshRef.current = fetchRequests; });
  useEffect(() => {
    if (!socket || !connected) return;
    const handler = () => refreshRef.current?.();
    socket.on('leaveRequestChanged', handler);
    return () => socket.off('leaveRequestChanged', handler);
  }, [socket, connected]);
  useEffect(() => { if (txOpen) fetchTxLogs(); }, [txOpen, fetchTxLogs]);
  useEffect(() => { setPage(0); }, [searchTerm, statusFilter, deptFilter, dateRangeFilter, leaveTypeFilter, dateFiledFilter]);

  const actingSupervisorEmp =
    supervisorCtx?.supervisorEmployeeNumber || supervisorEmpNum;

  const handleAction = async (req, newStatus, remarks = '') => {
    setActionLoading(true);
    try {
      await axios.put(`${API_BASE_URL}/api/supervisor-leave/action/${req.id}`, {
        newStatus, supervisorEmployeeNumber: actingSupervisorEmp, remarks,
      }, getAuthHeaders());
      setViewRequest(null);
      setSuccessAction('status'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2000);
      fetchRequests();
      if (txOpen) fetchTxLogs();
    } catch (e) {
      alert(e.response?.data?.error || 'Failed to update leave request.');
    } finally { setActionLoading(false); }
  };

  const handleBulkAction = (newStatus) => {
    if (!selectedIds.length) return;
    const label = newStatus === 1 ? 'Supervisor Approve' : 'Deny';
    showConfirm({
      title:        `Bulk ${label}`,
      message:      `Apply "${label}" to ${selectedIds.length} selected request(s)?`,
      confirmLabel: label,
      confirmColor: newStatus === 1 ? '#1565C0' : '#C62828',
      icon:         newStatus === 1 ? DoneAllIcon : ThumbDownIcon,
      onConfirm: async () => {
        setConfirmModal((p) => ({ ...p, loading: true }));
        setBulkLoading(true);
        try {
          await axios.put(`${API_BASE_URL}/api/supervisor-leave/bulk-action`, {
            ids: selectedIds, newStatus, supervisorEmployeeNumber: actingSupervisorEmp,
          }, getAuthHeaders());
          setSuccessAction('bulk'); setSuccessOpen(true); setTimeout(() => setSuccessOpen(false), 2000);
          setSelectedIds([]); setSelectMode(false); fetchRequests();
          if (txOpen) fetchTxLogs();
        } catch (e) { alert(e.response?.data?.error || 'Bulk action failed.'); }
        finally { setBulkLoading(false); closeConfirm(); }
      },
    });
  };

  const leaveDatesOf = (r) => (Array.isArray(r.leave_date) ? r.leave_date : String(r.leave_date || '').split(',')).map((d) => String(d).trim()).filter(Boolean);

  const filtered = useMemo(() => {
    const now = new Date();
    const [ty, tm, td] = [now.getFullYear(), now.getMonth(), now.getDate()];
    const todayTime = new Date(ty, tm, td).getTime();
    const last7Time = new Date(ty, tm, td - 6).getTime();
    const q = searchTerm.toLowerCase().trim();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && String(r.status) !== statusFilter) return false;
      if (leaveTypeFilter !== 'all' && r.leave_code !== leaveTypeFilter) return false;
      if (dateFiledFilter && !leaveDatesOf(r).includes(dateFiledFilter)) return false;
      if (dateRangeFilter !== 'all') {
        const raw = leaveDatesOf(r)[0];
        if (!raw) return false;
        const [ly, lm, ld] = raw.split('-').map(Number);
        const lt = new Date(ly, lm - 1, ld).getTime();
        if (dateRangeFilter === 'today' && lt !== todayTime) return false;
        if (dateRangeFilter === 'last7' && (lt < last7Time || lt > todayTime)) return false;
        if (dateRangeFilter === 'monthly' && (ly !== ty || lm - 1 !== tm)) return false;
      }
      if (!q) return true;
      return (r.employeeName || '').toLowerCase().includes(q) || (r.employeeNumber || '').toString().toLowerCase().includes(q);
    });
  }, [requests, searchTerm, statusFilter, leaveTypeFilter, dateFiledFilter, dateRangeFilter]);

  const counts = useMemo(() => ({
    all: requests.length,
    '0': requests.filter((r) => String(r.status) === '0').length,
    '1': requests.filter((r) => String(r.status) === '1').length,
    '2': requests.filter((r) => String(r.status) === '2').length,
    '3': requests.filter((r) => String(r.status) === '3').length,
  }), [requests]);

  const leaveTypeOptions = useMemo(() => {
    const m = new Map();
    requests.forEach((r) => { if (r.leave_code && !m.has(r.leave_code)) m.set(r.leave_code, r.leave_description || r.leave_code); });
    return [...m.entries()].map(([code, description]) => ({ code, description }));
  }, [requests]);

  const resetRecordFilters = () => {
    setSearchTerm(''); setStatusFilter('all'); setLeaveTypeFilter('all'); setDateRangeFilter('all'); setDateFiledFilter(''); setPage(0);
  };

  const paged      = filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);
  const pendingCnt = requests.filter((r) => String(r.status) === '0').length;
  const isLocked   = (r) => ['1', '2', '3', '4'].includes(String(r.status));

  const handleSelectRequest = (id) => setSelectedIds((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id]);
  const handleSelectAll     = () => setSelectedIds(selectedIds.length === paged.filter((r) => !isLocked(r)).length ? [] : paged.filter((r) => !isLocked(r)).map((r) => r.id));

  const formatDate = (d) => {
    if (!d) return 'N/A';
    const s   = Array.isArray(d) ? d[0] : d.split(',')[0];
    const [y, m, day] = s.trim().split('-');
    return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const formatDateRange = (d) => {
    const dates = (Array.isArray(d) ? d : String(d || '').split(',')).map((x) => String(x).trim()).filter(Boolean).sort();
    if (!dates.length) return 'N/A';
    const fmt = (x) => { const [y, m, day] = x.split('-'); return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
    return dates.length === 1 ? `on ${fmt(dates[0])}` : `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}`;
  };
  const formatShortDates = (d) => {
    const dates = (Array.isArray(d) ? d : String(d || '').split(',')).map((x) => String(x).trim()).filter(Boolean).sort();
    if (!dates.length) return 'N/A';
    const fmt = (x) => { const [y, m, day] = x.split('-'); return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
    return dates.length === 1 ? fmt(dates[0]) : `${fmt(dates[0])} – ${fmt(dates[dates.length - 1])}`;
  };
  const formatFiled = (req) => {
    const raw = req.created_at || req.createdAt || req.dateSubmitted;
    if (!raw) return '—';
    const dt = new Date(String(raw).replace(' ', 'T'));
    return Number.isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const deptOptions = useMemo(() => {
    if (!supervisorCtx?.departments) return [];
    return supervisorCtx.departments;
  }, [supervisorCtx]);

  // Show wireframe while loading initial data
  if (accessLoading || ctxLoading || loading) return <Wireframe />;

  const normalizedRole = normalizeRole(userRole);
  const isTechAdmin = ['superadmin', 'technical', 'administrator'].includes(normalizedRole);
  const isAssignedSupervisor =
    supervisorCtx?.isSupervisor === true ||
    (Array.isArray(supervisorCtx?.departments) && supervisorCtx.departments.length > 0);
  // Match sidebar: page_access is granted only via Supervisor Assignment; context/me re-checks supervisor_assignment by employeeNumber.
  const hasPermission =
    isTechAdmin || isAssignedSupervisor || hasAccess === true;

  if (!hasPermission) {
    return <AccessDenied title="Access Denied" message="You do not have permission to access Supervisor Leave Approval. You must be assigned as a supervisor in Supervisor Assignment. Contact your HR administrator if you believe this is an error." returnPath="/home" returnButtonText="Return to Home" />;
  }

  return (
    <Fade in timeout={400}>
      <Box sx={{ py: { xs: 1, md: 2 }, mt: { xs: 0, md: -2 }, mb: { xs: 1, md: 2 }, width: '100vw', maxWidth: '100%', position: 'relative', left: '63%', transform: 'translateX(-61%)', px: { xs: 2, sm: 3, md: 6 },
        fontFamily: LR.font, '& .MuiTypography-root, & .MuiButton-root, & .MuiInputBase-root, & .MuiTab-root, & .MuiMenuItem-root': { fontFamily: 'inherit' } }}>
        <LoadingOverlay open={actionLoading || bulkLoading} message="Processing…" />
        <SuccessfulOverlay open={successOpen} action={successAction} onClose={() => setSuccessOpen(false)} />
        <ConfirmModal {...confirmModal} onClose={closeConfirm} />

        {/* Page Header */}
        <SectionCard sx={{ mb: 2, overflow: 'hidden' }}>
          <Box sx={{ px: 4, py: 3, background: 'linear-gradient(135deg, #fdf5f5 0%, #f0dede 100%)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, position: 'relative', overflow: 'hidden' }}>
            <Box sx={{ position: 'absolute', top: -40, right: -40, width: 160, height: 160, background: `radial-gradient(circle, ${T.accentFaint} 0%, transparent 70%)` }} />
            <Box sx={{ position: 'absolute', bottom: -25, left: '30%', width: 120, height: 120, background: 'radial-gradient(circle, rgba(109,35,35,0.04) 0%, transparent 70%)' }} />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, position: 'relative', zIndex: 1 }}>
              <Avatar sx={{ bgcolor: T.accentFaint, width: 52, height: 52, boxShadow: '0 4px 14px rgba(109,35,35,0.12)' }}>
                <SupervisorIcon sx={{ fontSize: 26, color: T.accent }} />
              </Avatar>
              <Box>
                <Typography variant="h5" component="h1" sx={{ fontWeight: 700, lineHeight: 1.2, color: T.accent }}>Supervisor Leave Approval</Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mt: 0.25 }}>
                  <Typography variant="body2" sx={{ opacity: 0.75, fontWeight: 400, color: T.muted }}>
                    {supervisorCtx?.departments?.map((d) => d.description || d.code).join(' · ') || 'Loading departments…'}
                  </Typography>
                  {supervisorCtx?.departments?.[0]?.role && <RoleBadge role={supervisorCtx.departments[0].role} />}
                </Box>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, position: 'relative', zIndex: 1 }}>
              {pendingCnt > 0 && (
                <Box sx={{ px: 2, py: 0.6, borderRadius: 999, bgcolor: '#FFF3E0', border: '1px solid rgba(245,124,0,0.3)' }}>
                  <Typography sx={{ fontSize: '0.76rem', color: '#E65100', fontWeight: 600 }}>{pendingCnt} pending</Typography>
                </Box>
              )}
              <Box sx={{ px: 2, py: 0.6, borderRadius: 999, bgcolor: '#e6cfcf', border: `1px solid ${alpha(T.accent, 0.2)}` }}>
                <Typography sx={{ fontSize: '0.76rem', color: T.accentDark, fontWeight: 600 }}>{requests.length} {requests.length === 1 ? 'record' : 'records'}</Typography>
              </Box>
              <Tooltip title="Refresh">
                <IconButton onClick={fetchRequests} sx={{ bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, color: T.accent, width: 34, height: 34, borderRadius: '10px', '&:hover': { bgcolor: T.accentFaint } }}>
                  <Refresh sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        </SectionCard>

        {/* Department filter */}
        {supervisorCtx?.departments?.length > 1 && (
          <Box sx={{ mb: 1.5, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <FilterPill active={deptFilter === 'all'} onClick={() => setDeptFilter('all')}>All departments</FilterPill>
            {deptOptions.map((d) => (
              <FilterPill key={d.code} active={deptFilter === d.code} onClick={() => setDeptFilter(d.code)}>
                <DomainIcon sx={{ fontSize: 13 }} />{d.description || d.code}
              </FilterPill>
            ))}
          </Box>
        )}

        <Tabs
          value={txOpen ? 'history' : 'records'}
          onChange={(_, v) => setTxOpen(v === 'history')}
          sx={{
            minHeight: 38, mb: 1, borderBottom: `1px solid ${T.divider}`,
            '& .MuiTabs-indicator': { bgcolor: T.accent, height: 2, borderRadius: '2px 2px 0 0' },
            '& .MuiTab-root': { minHeight: 38, py: 0.5, px: 2, textTransform: 'none', fontWeight: 600, fontSize: '0.8rem', color: T.muted },
            '& .Mui-selected': { color: `${T.text} !important` },
          }}
        >
          <Tab value="records" icon={<FormatListBulletedIcon sx={{ fontSize: 15 }} />} iconPosition="start" label="Leave requests" />
          <Tab value="history" icon={<HistoryToggleOff sx={{ fontSize: 15 }} />} iconPosition="start" label="Transaction history" />
        </Tabs>

        <Grid container spacing={2}>
          <Grid item xs={12}>
            {txOpen ? (
              <TxLogsPanel open={txOpen} onClose={() => setTxOpen(false)} logs={txLogs} loading={txLoading} error={txError} auditPage={txPage} setAuditPage={setTxPage} searchTerm={txSearch} setSearchTerm={setTxSearch} />
            ) : (
              <SectionCard sx={{ height: 'calc(100vh - 322px)', display: 'flex', flexDirection: 'column' }}>
                {/* Toolbar */}
                <Box sx={{ px: 2.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: '#f8eeee', flexShrink: 0 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                      <Box sx={{ width: 30, height: 30, borderRadius: '8px', bgcolor: LR.tile, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <FormatListBulletedIcon sx={{ fontSize: 16, color: T.accent }} />
                      </Box>
                      <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: LR.title }}>Department leave requests</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      <Tooltip title={selectMode ? 'Exit Selection Mode' : 'Select Multiple'}>
                        <Button onClick={() => { setSelectMode(!selectMode); setSelectedIds([]); }} size="small"
                          startIcon={selectMode ? <CheckBoxIcon sx={{ fontSize: '15px !important' }} /> : <CheckBoxOutlineBlankIcon sx={{ fontSize: '15px !important' }} />}
                          sx={{ textTransform: 'none', fontSize: '0.76rem', fontWeight: 700, px: 1.5, height: 34, borderRadius: '10px', bgcolor: selectMode ? T.accent : '#fff', color: selectMode ? '#fff' : T.text, border: `1px solid ${selectMode ? T.accent : T.accentBorder}`, '&:hover': { bgcolor: selectMode ? T.accentDark : T.accentFaint } }}>
                          {selectMode ? 'Cancel' : 'Select'}
                        </Button>
                      </Tooltip>
                      <ToggleButtonGroup value={viewMode} exclusive onChange={(_, v) => v && setViewMode(v)} size="small"
                        sx={{ bgcolor: '#fff', borderRadius: '10px', '& .MuiToggleButton-root': { px: 1.1, height: 34, border: `1px solid ${T.accentBorder}`, color: T.muted, '&:first-of-type': { borderRadius: '10px 0 0 10px' }, '&:last-of-type': { borderRadius: '0 10px 10px 0' }, '&.Mui-selected': { bgcolor: T.accentFaint, color: T.accent } } }}>
                        <ToggleButton value="grid"><ViewModuleIcon sx={{ fontSize: 16 }} /></ToggleButton>
                        <ToggleButton value="list"><ViewListIcon sx={{ fontSize: 16 }} /></ToggleButton>
                      </ToggleButtonGroup>
                    </Box>
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, flexWrap: 'wrap', mb: 1.5 }}>
                    {[{ label: 'All', value: 'all' }, { label: 'Today', value: 'today' }, { label: 'Last 7 days', value: 'last7' }, { label: 'This month', value: 'monthly' }].map((range) => (
                      <FilterPill key={range.value} active={dateRangeFilter === range.value} onClick={() => setDateRangeFilter(range.value)}>{range.label}</FilterPill>
                    ))}
                    <Box sx={{ flex: 1 }} />
                    <FormControl size="small" sx={{ minWidth: 130 }}>
                      <Select value={leaveTypeFilter} onChange={(e) => { setLeaveTypeFilter(e.target.value); setPage(0); }} displayEmpty sx={{ ...selectSx, fontSize: '0.78rem', fontWeight: 600 }}>
                        <MenuItem value="all">All types</MenuItem>
                        {leaveTypeOptions.map((t) => <MenuItem key={t.code} value={t.code}>{t.code} — {t.description}</MenuItem>)}
                      </Select>
                    </FormControl>
                    <Box>
                      <FieldLabel>Leave date(s)</FieldLabel>
                      <FieldInput type="date" size="small" value={dateFiledFilter}
                        onChange={(e) => { setDateFiledFilter(e.target.value); setPage(0); }}
                        sx={{ minWidth: 150, '& input': { fontSize: '0.78rem' } }} />
                    </Box>
                  </Box>

                  <FieldInput size="small" placeholder="Search by name or employee ID…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} fullWidth sx={{ mb: 1.5 }}
                    InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 15, color: T.muted }} /></InputAdornment> }} />

                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    {[
                      { label: 'All',         value: 'all', count: counts.all, color: T.accent },
                      { label: 'Pending',     value: '0',   count: counts['0'], color: '#E65100' },
                      { label: 'Approved',    value: '1',   count: counts['1'], color: '#1565C0' },
                      { label: 'HR approved', value: '2',   count: counts['2'], color: '#2E7D32' },
                      { label: 'Denied',      value: '3',   count: counts['3'], color: '#C62828' },
                    ].map((f) => {
                      const active = statusFilter === f.value;
                      return (
                        <Box key={f.value} component="button" type="button" onClick={() => { setStatusFilter(f.value); setPage(0); }}
                          sx={{ flex: 1, minWidth: 96, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, borderRadius: '10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700,
                            bgcolor: active ? f.color : alpha(f.color, 0.07), color: active ? '#fff' : f.color, border: `1px solid ${active ? f.color : alpha(f.color, 0.4)}`, transition: 'all 0.15s', '&:hover': { bgcolor: active ? f.color : alpha(f.color, 0.14) } }}>
                          <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'currentColor' }} />
                          {f.label}
                          <Box component="span" sx={{ fontSize: '0.66rem', fontWeight: 700, px: 0.9, py: 0.1, borderRadius: 999, bgcolor: active ? 'rgba(255,255,255,0.22)' : alpha(f.color, 0.12) }}>{f.count}</Box>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>

                {/* Records */}
                <Box sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', p: viewMode === 'list' && paged.length > 0 ? 0 : 2, ...scrollbarSx }}>
                  {paged.length === 0 ? (
                    <Box sx={{ py: 8, textAlign: 'center' }}>
                      <Box sx={{ width: 54, height: 54, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2 }}>
                        <EventNote sx={{ fontSize: 26, color: alpha(T.accent, 0.35) }} />
                      </Box>
                      <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.text, mb: 0.5 }}>
                        {requests.length === 0 ? 'No leave requests in your department(s)' : 'No records match your search'}
                      </Typography>
                      <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>
                        {requests.length === 0 ? 'Check back later.' : 'Try a different filter or search term.'}
                      </Typography>
                      {requests.length > 0 && (
                        <Button onClick={resetRecordFilters} sx={{ mt: 2, px: 2.5, height: 36, borderRadius: '10px', textTransform: 'none', fontSize: '0.78rem', fontWeight: 700, color: '#fff', bgcolor: T.accent, '&:hover': { bgcolor: T.accentDark } }}>
                          Reset filters
                        </Button>
                      )}
                    </Box>
                  ) : viewMode === 'grid' ? (
                    <Grid container spacing={1.5} alignItems="stretch">
                      {paged.map((req) => {
                        const locked     = isLocked(req);
                        const isPending  = String(req.status) === '0';
                        const isSelected = selectedIds.includes(req.id);
                        return (
                          <Grid item xs={12} sm={4} md={3} key={req.id} sx={{ display: 'flex' }}>
                            <Box onClick={() => { if (selectMode && !locked) handleSelectRequest(req.id); else setViewRequest(req); }}
                              sx={{ width: '100%', display: 'flex', flexDirection: 'column', p: 2, borderRadius: 2, cursor: 'pointer', position: 'relative', opacity: locked && !isPending ? 0.62 : 1, bgcolor: isSelected ? T.accentFaint : '#fff',
                                border: isSelected ? `1.5px solid ${T.accent}` : `1px solid ${T.accentBorder}`, transition: 'all 0.15s', '&:hover': { borderColor: T.accent, boxShadow: `0 2px 10px ${alpha(T.accent, 0.1)}` } }}>
                              {selectMode && !locked && (<Checkbox checked={isSelected} onChange={() => handleSelectRequest(req.id)} onClick={(e) => e.stopPropagation()} sx={{ position: 'absolute', top: 4, right: 4, p: 0, color: T.accent, '&.Mui-checked': { color: T.accent } }} size="small" />)}
                              {locked && !isPending && (<Box sx={{ position: 'absolute', top: 6, right: 6 }}><LockIcon sx={{ fontSize: 11, color: T.faint }} /></Box>)}
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
                                <PersonIcon sx={{ fontSize: 12, color: T.faint }} />
                                <Typography sx={{ fontSize: '0.7rem', color: T.faint }}>{req.employeeNumber}</Typography>
                                {req.departmentCode && <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.4, px: 0.75, py: 0.2, borderRadius: 1, bgcolor: T.accentFaint }}><DomainIcon sx={{ fontSize: 10, color: T.accent }} /><Typography sx={{ fontSize: '0.62rem', fontWeight: 700, color: T.accent }}>{req.departmentCode}</Typography></Box>}
                              </Box>
                              <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text, mb: 0.25 }} noWrap>{req.employeeName || '—'}</Typography>
                              <Typography sx={{ fontSize: '0.75rem', color: T.muted, mb: 0.75, flexGrow: 1 }}>applied for <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>{req.leave_description || req.leave_code}</Box></Typography>
                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}><CalendarMonth sx={{ fontSize: 11, color: T.faint }} /><Typography sx={{ fontSize: '0.7rem', color: T.muted }}>{formatDateRange(req.leave_date)}</Typography></Box>
                                <StatusPill status={req.status} />
                              </Box>
                            </Box>
                          </Grid>
                        );
                      })}
                    </Grid>
                  ) : (
                    <>
                      <Box sx={{ px: 2.5, py: 1.1, display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.3fr) minmax(0,1.1fr) minmax(0,1.1fr) 128px', gap: 1.5, alignItems: 'center', bgcolor: '#f8eeee', borderBottom: `1px solid ${T.divider}`, position: 'sticky', top: 0, zIndex: 1 }}>
                        {['Employee', 'Leave type', 'Leave date(s)', 'Date filed', 'Status'].map((col) => (
                          <Typography key={col} sx={{ fontSize: '0.64rem', fontWeight: 700, color: '#8c8c8c', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{col}</Typography>
                        ))}
                      </Box>
                      {paged.map((req, idx) => {
                        const locked     = isLocked(req);
                        const isPending  = String(req.status) === '0';
                        const isSelected = selectedIds.includes(req.id);
                        return (
                          <Box key={req.id} onClick={() => { if (selectMode && !locked) handleSelectRequest(req.id); else setViewRequest(req); }}
                            sx={{ px: 2.5, py: 1.4, display: 'grid', gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.3fr) minmax(0,1.1fr) minmax(0,1.1fr) 128px', gap: 1.5, alignItems: 'center', cursor: 'pointer', opacity: locked && !isPending ? 0.62 : 1,
                              bgcolor: isSelected ? T.accentFaint : idx % 2 === 0 ? '#fff' : T.rowOdd, borderBottom: `1px solid ${T.divider}`, '&:hover': { bgcolor: T.rowHover } }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                              {selectMode && !locked && (<Checkbox checked={isSelected} onChange={() => handleSelectRequest(req.id)} onClick={(e) => e.stopPropagation()} sx={{ p: 0, color: T.accent, '&.Mui-checked': { color: T.accent } }} size="small" />)}
                              <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text, lineHeight: 1.3 }} noWrap>{req.employeeName || '—'}</Typography>
                                <Typography sx={{ fontSize: '0.66rem', color: T.muted, lineHeight: 1.3 }} noWrap>{req.employeeNumber}{req.departmentCode ? ` · ${req.departmentCode}` : ''}{req.designatedOfficeCode ? ` → ${req.designatedOfficeCode}` : ''}</Typography>
                              </Box>
                            </Box>
                            <Typography sx={{ fontSize: '0.78rem', color: T.text }} noWrap>{req.leave_description || req.leave_code}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', color: T.text }} noWrap>{formatShortDates(req.leave_date)}</Typography>
                            <Typography sx={{ fontSize: '0.78rem', color: T.text }} noWrap>{formatFiled(req)}</Typography>
                            <Box>
                              <StatusPill status={req.status} />
                              {req.supervisor_acted_name && (
                                <Typography sx={{ fontSize: '0.62rem', color: T.muted, mt: 0.25, lineHeight: 1.2 }} noWrap title={req.supervisor_acted_role || ''}>
                                  by {req.supervisor_acted_name}
                                </Typography>
                              )}
                            </Box>
                          </Box>
                        );
                      })}
                    </>
                  )}
                </Box>

                {/* Bulk toolbar */}
                {selectMode && (
                  <Slide direction="up" in={selectMode} mountOnEnter unmountOnExit>
                    <Box sx={{ px: 3, py: 1.75, borderTop: `2px solid ${T.accent}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Checkbox checked={selectedIds.length === paged.filter((r) => !isLocked(r)).length && paged.filter((r) => !isLocked(r)).length > 0}
                          indeterminate={selectedIds.length > 0 && selectedIds.length < paged.filter((r) => !isLocked(r)).length}
                          onChange={handleSelectAll}
                          sx={{ color: T.accent, '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: T.accent } }} size="small" />
                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: T.accent }}>
                          {selectedIds.length === 0 ? 'Select pending requests' : `${selectedIds.length} selected`}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', gap: 1 }}>
                        <AccentButton onClick={() => handleBulkAction(1)} disabled={selectedIds.length === 0 || bulkLoading} variant="contained" size="small"
                          startIcon={bulkLoading ? <CircularProgress size={11} /> : <DoneAllIcon sx={{ fontSize: '13px !important' }} />}
                          sx={{ fontSize: '0.72rem', px: 1.25, height: 28, bgcolor: '#1565C0', '&:hover': { bgcolor: '#0D47A1' }, '&:disabled': { bgcolor: '#ccc' } }}>
                          Bulk Approve
                        </AccentButton>
                        <AccentButton onClick={() => handleBulkAction(3)} disabled={selectedIds.length === 0 || bulkLoading} variant="contained" size="small"
                          startIcon={bulkLoading ? <CircularProgress size={11} /> : <ThumbDownIcon sx={{ fontSize: '13px !important' }} />}
                          sx={{ fontSize: '0.72rem', px: 1.25, height: 28, bgcolor: '#C62828', '&:hover': { bgcolor: '#b71c1c' }, '&:disabled': { bgcolor: '#ccc' } }}>
                          Bulk Deny
                        </AccentButton>
                      </Box>
                    </Box>
                  </Slide>
                )}

                {filtered.length > 0 && (
                  <PagerFooter from={page * rowsPerPage + 1} to={Math.min((page + 1) * rowsPerPage, filtered.length)} total={filtered.length} noun="records"
                    rowsPerPage={rowsPerPage} rowOptions={[6, 12, 24, 48]} onRowsPerPage={(n) => { setRowsPerPage(n); setPage(0); }}
                    page={page + 1} totalPages={Math.max(1, Math.ceil(filtered.length / rowsPerPage))} onPage={(p) => setPage(p - 1)} />
                )}
              </SectionCard>
            )}
          </Grid>
        </Grid>

        {/* Detail Modal */}
        <DetailModal
          open={!!viewRequest} onClose={() => setViewRequest(null)}
          request={viewRequest} supervisorCtx={supervisorCtx}
          onAction={handleAction} actionLoading={actionLoading}
        />
      </Box>
    </Fade>
  );
};

export default SupervisorLeaveApproval;
