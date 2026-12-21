import API_BASE_URL from '../../apiConfig';
import React, { useEffect, useState, useRef } from 'react';
import axios from 'axios';
import { createPortal } from 'react-dom';
import { ATTENDANCE_COMPACT_PAGE_SX } from '../ATTENDANCE/attendanceFilterLayout';
import useProfileData from '../../hooks/useProfileData';
import useProfileSections from '../../hooks/useProfileSections';
import useProfileMutations from '../../hooks/useProfileMutations';
import { getUserInfo, getAuthHeaders } from '../../utils/auth';
import { useSocket } from '../../contexts/SocketContext';
import LoadingOverlay from '../LoadingOverlay';
import SuccessfulOverlay from '../SuccessfulOverlay';
import {
  Avatar, Typography, Box, Grid, Button, Modal, TextField,
  Chip, IconButton, Tooltip, alpha, Backdrop, InputAdornment,
  FormControl, Select, MenuItem as MuiMenuItem, LinearProgress,
  Snackbar,
  Alert,
} from '@mui/material';
import PersonIcon            from '@mui/icons-material/Person';
import ContentCopyIcon       from '@mui/icons-material/ContentCopy';
import FavoriteBorderIcon    from '@mui/icons-material/FavoriteBorder';
import SmartphoneIcon         from '@mui/icons-material/Smartphone';
import LocationOnIcon         from '@mui/icons-material/LocationOn';
import GroupsOutlinedIcon     from '@mui/icons-material/GroupsOutlined';
import PersonOutlineIcon      from '@mui/icons-material/PersonOutline';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import CloseIcon             from '@mui/icons-material/Close';
import BadgeIcon             from '@mui/icons-material/Badge';
import HomeIcon              from '@mui/icons-material/Home';
import CallIcon              from '@mui/icons-material/Call';
import GroupIcon             from '@mui/icons-material/Group';
import SchoolIcon            from '@mui/icons-material/School';
import EditIcon              from '@mui/icons-material/Edit';
import SaveIcon              from '@mui/icons-material/Save';
import DeleteIcon            from '@mui/icons-material/Delete';
import EmailIcon             from '@mui/icons-material/Email';
import WorkIcon              from '@mui/icons-material/Work';
import CloudUploadIcon       from '@mui/icons-material/CloudUpload';
import RefreshIcon           from '@mui/icons-material/Refresh';
import DownloadIcon          from '@mui/icons-material/Download';
import ShareIcon             from '@mui/icons-material/Share';
import ChildCareIcon         from '@mui/icons-material/ChildCare';
import AddIcon               from '@mui/icons-material/Add';
import FactCheckIcon         from '@mui/icons-material/FactCheck';
import PercentIcon           from '@mui/icons-material/Percent';
import PsychologyIcon        from '@mui/icons-material/Psychology';
import BookIcon              from '@mui/icons-material/Book';
import InfoIcon              from '@mui/icons-material/Info';
import ConstructionIcon      from '@mui/icons-material/Construction';
import ArrowBackIosIcon      from '@mui/icons-material/ArrowBackIos';
import ArrowForwardIosIcon   from '@mui/icons-material/ArrowForwardIos';
import CameraAltIcon         from '@mui/icons-material/CameraAlt';
import VolunteerActivismIcon from '@mui/icons-material/VolunteerActivism';
import AccountCircleIcon     from '@mui/icons-material/AccountCircle';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import PhotoSizeSelectActualIcon from '@mui/icons-material/PhotoSizeSelectActual';
import CropOriginalIcon      from '@mui/icons-material/CropOriginal';
import SchoolRoundedIcon     from '@mui/icons-material/SchoolRounded';
import VerifiedUserIcon      from '@mui/icons-material/VerifiedUser';
import FingerprintIcon       from '@mui/icons-material/Fingerprint';
import AssignmentIndIcon     from '@mui/icons-material/AssignmentInd';
import LockIcon              from '@mui/icons-material/Lock';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import BadgeOutlinedIcon        from '@mui/icons-material/BadgeOutlined';
import EditOutlinedIcon         from '@mui/icons-material/EditOutlined';
import HeightIcon               from '@mui/icons-material/Height';
import MonitorWeightOutlinedIcon from '@mui/icons-material/MonitorWeightOutlined';
import WaterDropOutlinedIcon    from '@mui/icons-material/WaterDropOutlined';

/* ─────────────────────────────────────────────────────────────────────────────
   GLOBAL CSS
───────────────────────────────────────────────────────────────────────────── */
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap');
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pulse-ring {
    0%   { box-shadow: 0 0 0 0 rgba(109,35,35,0.4); }
    70%  { box-shadow: 0 0 0 8px rgba(109,35,35,0); }
    100% { box-shadow: 0 0 0 0 rgba(109,35,35,0); }
  }
  @keyframes shimmer {
    0%   { background-position: -900px 0; }
    100% { background-position:  900px 0; }
  }
  @keyframes wfPulse {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0.5; }
  }
  @keyframes sectionIn {
    from { opacity: 0; transform: translateY(10px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  @keyframes bannerSlide {
    from { opacity: 0; transform: translateY(-6px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  * { font-family: 'Poppins', 'Segoe UI', system-ui, sans-serif; box-sizing: border-box; }
  ::-webkit-scrollbar { width: 5px; }
  ::-webkit-scrollbar-track { background: #f0f0f0; }
  ::-webkit-scrollbar-thumb { background: rgba(109,35,35,0.25); border-radius: 4px; }
  ::-webkit-scrollbar-thumb:hover { background: rgba(109,35,35,0.5); }
`;

/* ─────────────────────────────────────────────────────────────────────────────
   DESIGN TOKENS
───────────────────────────────────────────────────────────────────────────── */
const P         = '#6D2323';
const S         = '#8B4545';
const P_DARK    = '#4a1515';
const HERO_A    = P_DARK;
const HERO_B    = '#8B4545';
const TINT      = alpha(P, 0.05);
const SHADOW    = '0 4px 24px rgba(0,0,0,0.06)';
const PAGE_BG   = 'transparent';
const PANEL     = '#ffffff';
const BD        = '#e2e4e8';
const TXT       = '#111827';
const MUTED     = '#6b7280';
const SUBTLE    = '#f7f8fa';
const SIDEBAR_W = 280;

/* ─────────────────────────────────────────────────────────────────────────────
   SKELETON ATOM
───────────────────────────────────────────────────────────────────────────── */
const SK = ({ w = '100%', h = 14, r = 6, sx = {} }) => (
  <Box sx={{
    width: w, height: h, borderRadius: `${r}px`, flexShrink: 0,
    background: 'linear-gradient(90deg,rgba(109,35,35,0.06) 25%,rgba(109,35,35,0.14) 50%,rgba(109,35,35,0.06) 75%)',
    backgroundSize: '900px 100%',
    animation: 'shimmer 1.7s infinite linear',
    ...sx,
  }} />
);

/* ─────────────────────────────────────────────────────────────────────────────
   PROFILE WIREFRAME
───────────────────────────────────────────────────────────────────────────── */
const ProfileWireframe = () => {
  return (
  <Box sx={{ bgcolor: PAGE_BG }}>
    <style>{GLOBAL_CSS}</style>
    <Box sx={{ ...ATTENDANCE_COMPACT_PAGE_SX, boxSizing: 'content-box', animation: 'wfPulse 2.2s ease-in-out infinite' }}>
      {/* hero */}
      <Box sx={{ borderRadius: '18px', px: { xs: 2, md: 3 }, py: 2.25, mb: 2, background: `linear-gradient(120deg, ${HERO_A}, ${P} 55%, ${HERO_B})`, display: 'flex', alignItems: 'center', gap: 3.5, flexWrap: 'wrap' }}>
        <Box sx={{ width: 72, height: 72, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.18)', border: '3px solid rgba(255,255,255,0.4)' }} />
        <Box sx={{ flex: 1, minWidth: 200 }}>
          <Box sx={{ width: 110, height: 9, borderRadius: 3, bgcolor: 'rgba(255,255,255,0.3)', mb: 1.25 }} />
          <Box sx={{ width: '45%', height: 28, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.35)', mb: 1.5 }} />
          <Box sx={{ width: '30%', height: 10, borderRadius: 3, bgcolor: 'rgba(255,255,255,0.25)' }} />
        </Box>
        <Box sx={{ width: 110, height: 38, borderRadius: '10px', bgcolor: 'rgba(255,255,255,0.85)' }} />
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'minmax(0,1fr) 232px' }, gap: 2 }}>
        {/* panel */}
        <Box sx={{ bgcolor: PANEL, border: `1px solid ${BD}`, borderRadius: '16px', boxShadow: SHADOW, px: { xs: 2, md: 3 }, py: 2.5 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 2, borderBottom: `1px solid ${BD}` }}>
            <Box sx={{ width: 40, height: 40, borderRadius: '12px', bgcolor: alpha(P, 0.09) }} />
            <Box sx={{ flex: 1 }}>
              <SK w={200} h={16} r={5} sx={{ mb: 1 }} />
              <SK w={300} h={10} r={4} />
            </Box>
          </Box>
          <Box sx={{ pt: 2.5, display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: '10px' }}>
            {[...Array(8)].map((_, i) => (
              <Box key={i} sx={{ bgcolor: TINT, borderRadius: '12px', px: 1.5, py: 1.15 }}>
                <SK w="40%" h={8} r={3} sx={{ mb: 1 }} />
                <SK w={`${55 + (i % 4) * 10}%`} h={14} r={4} />
              </Box>
            ))}
          </Box>
        </Box>
        {/* side card */}
        <Box sx={{ display: { xs: 'none', md: 'block' }, bgcolor: PANEL, border: `1px solid ${BD}`, borderRadius: '16px', boxShadow: SHADOW, p: '10px' }}>
          <SK w="55%" h={9} r={3} sx={{ m: '6px 10px 14px' }} />
          {[...Array(11)].map((_, i) => (
            <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1, py: '5px', borderRadius: '10px', bgcolor: i === 0 ? alpha(P, 0.12) : 'transparent' }}>
              <Box sx={{ width: 28, height: 28, borderRadius: '8px', bgcolor: i === 0 ? alpha(P, 0.25) : TINT }} />
              <SK w={`${45 + (i % 5) * 8}%`} h={10} r={3} />
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  </Box>
  );
};

/* ─────────────────────────────────────────────────────────────────────────────
   SHARED ATOMS
───────────────────────────────────────────────────────────────────────────── */
const GlassCard = ({ children, sx = {} }) => (
  <Box sx={{
    background: PANEL, borderRadius: 3,
    border: `1px solid ${alpha(P, 0.09)}`,
    boxShadow: '0 4px 24px rgba(0,0,0,0.06)',
    overflow: 'hidden',
    ...sx,
  }}>{children}</Box>
);

const CardBanner = () => (
  <Box sx={{ height: 6, background: `linear-gradient(90deg, ${P} 0%, ${S} 60%, ${alpha(P, 0.4)} 100%)` }} />
);

const SectionHeader = ({ icon: Icon, title, subtitle, action }) => (
  <Box sx={{
    display: 'flex', alignItems: 'center', gap: 1.5, pb: 2,
    borderBottom: `1px solid ${BD}`,
  }}>
    <Box sx={{ width: 40, height: 40, borderRadius: '12px', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: alpha(P, 0.09), color: P }}>
      <Icon sx={{ fontSize: 19 }} />
    </Box>
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography component="h2" sx={{ fontWeight: 600, fontSize: '1.1rem', color: TXT, lineHeight: 1.3 }}>{title}</Typography>
      {subtitle && <Typography sx={{ fontSize: '0.78rem', color: MUTED, mt: 0.1 }}>{subtitle}</Typography>}
    </Box>
    {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
  </Box>
);

/* Empty state used by every list section */
const EmptyState = ({ text }) => (
  <Box sx={{ textAlign: 'center', py: 6, display: 'grid', gap: 1, justifyItems: 'center' }}>
    <Box sx={{ width: 56, height: 56, borderRadius: '18px', display: 'grid', placeItems: 'center', bgcolor: alpha(P, 0.09), color: P }}>
      <InfoIcon sx={{ fontSize: 26 }} />
    </Box>
    <Typography sx={{ fontWeight: 600, fontSize: '1rem', color: TXT, mt: 0.75 }}>{text}</Typography>
    <Typography sx={{ color: MUTED, fontSize: '0.85rem', maxWidth: '44ch' }}>
      Nothing has been recorded in this section yet. Use Edit Profile to add entries.
    </Typography>
  </Box>
);

const Btn = ({ children, danger, outline, sm, fullWidth, ...p }) => (
  <Button disableElevation fullWidth={fullWidth} variant={outline ? 'outlined' : 'contained'}
    sx={{
      borderRadius: 2, textTransform: 'none', fontWeight: 900,
      fontSize: sm ? '0.78rem' : '0.875rem',
      py: sm ? 0.75 : 1.1, px: sm ? 2 : 3,
      boxShadow: outline ? 'none' : `0 4px 12px ${alpha(P, 0.28)}`,
      ...(outline
        ? { borderColor: alpha(P, 0.45), color: P, '&:hover': { borderColor: P, bgcolor: alpha(P, 0.04) } }
        : danger
          ? { bgcolor: '#b91c1c', color: '#fff', '&:hover': { bgcolor: '#991b1b' }, '&:disabled': { bgcolor: '#e5e7eb', color: '#9ca3af', boxShadow: 'none' } }
          : { bgcolor: P, color: '#fff', '&:hover': { bgcolor: P_DARK }, '&:disabled': { bgcolor: '#e5e7eb', color: '#9ca3af', boxShadow: 'none' } }),
    }} {...p}>{children}
  </Button>
);

/* ── Field Label — refined, subtle uppercase style ── */
const FL = ({ children, req }) => (
  <Typography component="label" sx={{
    fontSize: '0.68rem', fontWeight: 700, color: alpha(TXT, 0.5),
    mb: 0.55, display: 'flex', alignItems: 'center', gap: 0.4,
    letterSpacing: '0.06em', textTransform: 'uppercase', lineHeight: 1,
  }}>
    {children}{req && <span style={{ color: '#c0392b', marginLeft: 2, fontSize: '0.62rem' }}>*</span>}
  </Typography>
);

/* ── Shared input chrome
     Surface is white. Inputs use #f4f5f7 so they read as
     recessed/inset — part of the form, not floating cards on top of it. ── */
const INPUT_CHROME = {
  borderRadius: '10px',
  bgcolor: '#fff',
  fontSize: '0.875rem',
  color: TXT,
  transition: 'background-color 0.15s ease, box-shadow 0.15s ease, border-color 0.15s ease',
  '& fieldset': {
    borderColor: BD,
    borderWidth: '1.5px',
    transition: 'border-color 0.15s ease',
  },
  '&:hover': { bgcolor: '#fff' },
  '&:hover fieldset': { borderColor: MUTED },
  '&.Mui-focused': {
    bgcolor: '#ffffff',
    boxShadow: `0 0 0 2px ${alpha(P, 0.18)}, inset 0 1px 3px rgba(0,0,0,0.04)`,
  },
  '&.Mui-focused fieldset': { borderColor: P, borderWidth: '1.5px' },
  '&.Mui-disabled': {
    bgcolor: '#f0f1f3',
    '& fieldset': { borderColor: 'transparent' },
    '& .MuiInputBase-input': {
      color: '#9ca3af',
      WebkitTextFillColor: '#9ca3af',
      cursor: 'not-allowed',
    },
  },
};

const FX = {
  '& .MuiOutlinedInput-root': INPUT_CHROME,
  '& .MuiInputBase-input': { py: '9px', px: '12px', fontWeight: 500 },
};

const MFX = {
  '& .MuiOutlinedInput-root': {
    ...INPUT_CHROME,
    '& .MuiInputBase-inputMultiline': { fontWeight: 500, lineHeight: 1.65 },
  },
};

/* ── Select chrome — matches INPUT_CHROME exactly ── */
const SELECT_SX = {
  borderRadius: '10px',
  bgcolor: '#fff',
  fontSize: '0.875rem',
  fontWeight: 500,
  transition: 'background-color 0.15s ease, box-shadow 0.15s ease',
  '& .MuiOutlinedInput-notchedOutline': { borderColor: BD, borderWidth: '1.5px' },
  '&:hover': { bgcolor: '#fff' },
  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: MUTED },
  '&.Mui-focused': {
    bgcolor: '#ffffff',
    boxShadow: `0 0 0 2px ${alpha(P, 0.18)}, inset 0 1px 3px rgba(0,0,0,0.04)`,
  },
  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: P, borderWidth: '1.5px' },
  '& .MuiSelect-select': { py: '9px', px: '12px' },
};

/* ── Info group — institutional style ── */
/* `span` / `mSpan` place the card on a 12-column InfoGrid (cols); without them the grid auto-fills. */
const InfoGroup = ({ label, value, sub, span, mSpan }) => (
  <Box sx={{
    bgcolor: TINT, borderRadius: '12px', px: 1.5, py: 1.15, minWidth: 0,
    ...(span ? { gridColumn: { xs: 'span 12', sm: `span ${mSpan || span}`, md: `span ${span}` } } : {}),
  }}>
    <Typography sx={{ fontSize: '0.62rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: MUTED, fontWeight: 500, mb: 0.25 }}>{label}</Typography>
    <Typography sx={{ fontSize: '0.86rem', color: value ? TXT : MUTED, fontWeight: value ? 600 : 400, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{value || (value === null || value === undefined || value === '' ? 'None' : value)}</Typography>
    {sub && <Typography sx={{ fontSize: '0.7rem', color: MUTED, mt: 0.1 }}>{sub}</Typography>}
  </Box>
);

const InfoGrid = ({ children, cols, sx = {} }) => (
  <Box sx={{
    display: 'grid', gap: '10px',
    gridTemplateColumns: cols ? 'repeat(12, minmax(0, 1fr))' : 'repeat(auto-fill,minmax(190px,1fr))',
    ...sx,
  }}>{children}</Box>
);

/* Group heading: "NAME ————" */
const Div = ({ label }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, pt: 2.5, pb: 1.25 }}>
    <Typography component="h3" sx={{ fontSize: '0.7rem', fontWeight: 600, color: P, textTransform: 'uppercase', letterSpacing: '0.06em', whiteSpace: 'nowrap' }}>{label}</Typography>
    <Box sx={{ flex: 1, height: '1px', bgcolor: BD }} />
  </Box>
);

const TLWrap = ({ children }) => (
  <Box sx={{ position: 'relative', pl: '22px', '&::before': { content: '""', position: 'absolute', left: 0, top: '8px', bottom: 0, width: '2px', bgcolor: alpha(P, 0.15) } }}>{children}</Box>
);
const TLItem = ({ date, title, sub, tags = [], last }) => (
  <Box sx={{ position: 'relative', pb: last ? 0 : '28px', '&::before': { content: '""', position: 'absolute', left: '-27px', top: '7px', width: '10px', height: '10px', bgcolor: P, border: `2px solid ${PANEL}`, borderRadius: '50%', zIndex: 1, boxShadow: `0 0 0 3px ${alpha(P, 0.15)}` } }}>
    <Typography sx={{ fontSize: '0.68rem', color: P, fontWeight: 700, mb: 0.3 }}>{date}</Typography>
    <Typography sx={{ fontSize: '0.95rem', fontWeight: 800, color: TXT, mb: '2px', lineHeight: 1.4 }}>{title || '—'}</Typography>
    <Typography sx={{ fontSize: '0.82rem', color: MUTED, mb: tags.length ? 1 : 0 }}>{sub || '—'}</Typography>
    {tags.length > 0 && (
      <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
        {tags.map((t, i) => <Box key={i} sx={{ px: 1.25, py: 0.2, bgcolor: alpha(P, 0.07), border: `1px solid ${alpha(P, 0.18)}`, borderRadius: '20px' }}><Typography sx={{ fontSize: '0.62rem', fontWeight: 900, color: P }}>{t}</Typography></Box>)}
      </Box>
    )}
  </Box>
);

const ListCard = ({ children }) => (
  <Box sx={{ border: `1px solid ${alpha(P, 0.12)}`, borderRadius: 2, mb: 1.5, bgcolor: SUBTLE, overflow: 'hidden', transition: 'all 0.2s', '&:hover': { borderColor: P, boxShadow: `0 4px 16px ${alpha(P, 0.1)}`, transform: 'translateY(-1px)' } }}>
    <Box sx={{ height: 3, background: `linear-gradient(90deg, ${P} 0%, ${alpha(P, 0.3)} 100%)` }} />
    <Box sx={{ p: 2.5 }}>{children}</Box>
  </Box>
);

/* ── Government ID cards ── */
const GOV_IDS = [
  { key: 'agencyEmployeeNum', title: 'Agency No.', sub: 'Issued by your agency',               tag: 'AGENCY EMPLOYEE NO.', Icon: BadgeIcon,               grad: `linear-gradient(135deg,${P} 0%,#a85563 100%)` },
  { key: 'gsisNum',           title: 'GSIS',       sub: 'Government Service Insurance System', tag: 'GSIS NO.',            Icon: VerifiedUserIcon,        grad: 'linear-gradient(135deg,#1c3f94 0%,#2f5bc0 100%)' },
  { key: 'sssNum',            title: 'SSS',        sub: 'Social Security System',              tag: 'SSS NO.',             Icon: GroupIcon,               grad: 'linear-gradient(135deg,#0e6b8e 0%,#1f8fb5 100%)' },
  { key: 'philhealthNum',     title: 'PhilHealth', sub: 'Philippine Health Insurance Corp.',   tag: 'PHILHEALTH NO.',      Icon: FavoriteBorderIcon,      grad: 'linear-gradient(135deg,#3f7d12 0%,#5aa31b 100%)' },
  { key: 'pagibigNum',        title: 'Pag-IBIG',   sub: 'Home Development Mutual Fund',        tag: 'PAG-IBIG NO.',        Icon: HomeIcon,                grad: 'linear-gradient(135deg,#b3202a 0%,#d9453a 100%)' },
  { key: 'tinNum',            title: 'TIN',        sub: 'Bureau of Internal Revenue',          tag: 'TIN NO.',             Icon: DescriptionOutlinedIcon, grad: 'linear-gradient(135deg,#0b2a86 0%,#1a46b5 100%)' },
];

const GovIdCard = ({ title, sub, tag, Icon, grad, value, holder, onCopy }) => (
  <Box sx={{
    position: 'relative', overflow: 'hidden', color: '#fff', borderRadius: '14px', p: 2.25, minHeight: 156,
    background: grad, boxShadow: '0 8px 20px rgba(0,0,0,0.16)',
    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
  }}>
    {/* decorative rings */}
    <Box sx={{ position: 'absolute', right: -40, bottom: -70, width: 190, height: 190, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.08)', pointerEvents: 'none' }} />
    <Box sx={{ position: 'absolute', right: 30, bottom: -90, width: 160, height: 160, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.06)', pointerEvents: 'none' }} />

    <Box sx={{ position: 'relative', display: 'flex', alignItems: 'flex-start', gap: 1 }}>
      <Box sx={{ width: 26, height: 26, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: 'rgba(255,255,255,0.18)', border: '1.5px solid rgba(255,255,255,0.55)' }}>
        <Icon sx={{ fontSize: 14 }} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', lineHeight: 1.2 }}>{title}</Typography>
        <Typography sx={{ fontSize: '0.52rem', lineHeight: 1.25, opacity: 0.85 }}>{sub}</Typography>
      </Box>
      <IconButton size="small" aria-label={`Copy ${title} number`} disabled={!value} onClick={() => onCopy(value)}
        sx={{ width: 22, height: 22, p: 0, color: 'rgba(255,255,255,0.85)', '&:hover': { bgcolor: 'rgba(255,255,255,0.18)' }, '&.Mui-disabled': { color: 'rgba(255,255,255,0.35)' } }}>
        <ContentCopyIcon sx={{ fontSize: 12 }} />
      </IconButton>
    </Box>

    <Typography sx={{ position: 'relative', fontWeight: 700, fontSize: '1.15rem', letterSpacing: '0.1em', my: 1.25, opacity: value ? 1 : 0.6, overflowWrap: 'anywhere' }}>
      {value || 'Not provided'}
    </Typography>

    <Box sx={{ position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 1 }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontSize: '0.5rem', letterSpacing: '0.08em', opacity: 0.8 }}>HOLDER</Typography>
        <Typography noWrap sx={{ fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.04em' }}>{holder || '—'}</Typography>
      </Box>
      <Typography sx={{ fontSize: '0.55rem', fontWeight: 700, letterSpacing: '0.06em', opacity: 0.9, textAlign: 'right' }}>{tag}</Typography>
    </Box>
  </Box>
);

/* ── Contact & Address ── */
const CopyBtn = ({ value, label, onCopy }) => (
  <IconButton size="small" aria-label={`Copy ${label}`} disabled={!value} onClick={() => onCopy(value)}
    sx={{ width: 26, height: 26, p: 0, color: MUTED, flexShrink: 0, '&:hover': { color: P, bgcolor: alpha(P, 0.08) }, '&.Mui-disabled': { opacity: 0.35 } }}>
    <ContentCopyIcon sx={{ fontSize: 14 }} />
  </IconButton>
);

const IconTile = ({ Icon }) => (
  <Box sx={{ width: 32, height: 32, borderRadius: '9px', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: '#fff', color: P }}>
    <Icon sx={{ fontSize: 16 }} />
  </Box>
);

/* one cell of the contact bar */
const ContactCell = ({ icon, label, value, onCopy }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, minWidth: 0 }}>
    <IconTile Icon={icon} />
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.58rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: MUTED, fontWeight: 500 }}>{label}</Typography>
      <Typography sx={{ fontSize: '0.88rem', fontWeight: value ? 700 : 400, color: value ? TXT : MUTED, overflowWrap: 'anywhere' }}>{value || 'None'}</Typography>
    </Box>
    <CopyBtn value={value} label={label} onCopy={onCopy} />
  </Box>
);

/* decorative map banner (no external map service is loaded) */
const MapBanner = ({ title }) => (
  <Box sx={{ position: 'relative', height: 140, bgcolor: alpha(P, 0.08), overflow: 'hidden' }}>
    <Box component="svg" viewBox="0 0 300 140" preserveAspectRatio="none" aria-hidden="true" sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
      <rect x="14" y="18" width="40" height="34" rx="5" fill="#fff" opacity="0.55" />
      <rect x="150" y="10" width="30" height="26" rx="4" fill="#fff" opacity="0.5" />
      <rect x="232" y="80" width="50" height="42" rx="5" fill="#fff" opacity="0.5" />
      <rect x="20" y="94" width="34" height="34" rx="4" fill="#fff" opacity="0.5" />
      <path d="M0 106 C60 82 110 120 170 86 S260 68 300 88" stroke="#fff" strokeWidth="5" fill="none" opacity="0.9" />
      <path d="M96 0 C104 52 90 85 110 140" stroke="#fff" strokeWidth="4" fill="none" opacity="0.85" />
      <path d="M200 0 C206 44 196 88 214 140" stroke="#fff" strokeWidth="3" fill="none" opacity="0.8" />
    </Box>
    <Box sx={{ position: 'absolute', top: 10, left: 12, bgcolor: '#fff', color: P, px: 1.25, py: 0.4, borderRadius: '999px', fontSize: '0.58rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', boxShadow: '0 2px 6px rgba(0,0,0,0.08)' }}>{title}</Box>
    <Box sx={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', width: 38, height: 38, borderRadius: '50%', bgcolor: '#fff', display: 'grid', placeItems: 'center', boxShadow: `0 4px 12px ${alpha(P, 0.3)}` }}>
      <LocationOnIcon sx={{ fontSize: 22, color: P }} />
    </Box>
  </Box>
);

const AddressCard = ({ title, fields, onCopy }) => {
  const [open, setOpen] = useState(false);
  const v = (k) => String(fields[k] || '').trim();
  const line1 = [v('house'), v('street')].filter(Boolean).join(' ');
  const line2 = [v('subdivision'), v('barangay') && `Brgy. ${v('barangay')}`].filter(Boolean).join(' · ');
  const line3 = [v('city'), [v('province'), v('zip')].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const full = [line1, v('subdivision'), v('barangay'), line3].filter(Boolean).join(', ');
  const hasAny = Boolean(line1 || line2 || line3);
  const rows = [
    ['House/Block/Lot', 'house'], ['Street', 'street'],
    ['Subdivision/Village', 'subdivision'], ['Barangay', 'barangay'],
    ['City/Municipality', 'city'], ['Province', 'province'],
    ['Zip Code', 'zip'],
  ];
  const outlineBtn = {
    textTransform: 'none', fontSize: '0.72rem', fontWeight: 600, height: 30, px: 1.25, borderRadius: '8px',
    color: TXT, borderColor: BD, '&:hover': { borderColor: P, bgcolor: alpha(P, 0.04) }, '&.Mui-disabled': { opacity: 0.45 },
  };
  return (
    <Box sx={{ bgcolor: '#fff', border: `1px solid ${BD}`, borderRadius: '16px', overflow: 'hidden', minWidth: 0, display: 'flex', flexDirection: 'column', boxShadow: '0 2px 10px rgba(0,0,0,0.04)' }}>
      <MapBanner title={title} />
      <Box sx={{ p: 2, flex: 1 }}>
        {hasAny ? (
          <>
            {line1 && <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: TXT, lineHeight: 1.3 }}>{line1}</Typography>}
            {line2 && <Typography sx={{ fontSize: '0.78rem', color: MUTED, mt: 0.25 }}>{line2}</Typography>}
            {line3 && <Typography sx={{ fontSize: '0.86rem', fontWeight: 600, color: TXT, mt: 0.75 }}>{line3}</Typography>}
          </>
        ) : (
          <Typography sx={{ fontSize: '0.88rem', color: MUTED }}>No address recorded</Typography>
        )}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.5 }}>
          <Button variant="outlined" size="small" disabled={!full} onClick={() => onCopy(full)} startIcon={<ContentCopyIcon sx={{ fontSize: 13 }} />} sx={outlineBtn}>Copy address</Button>
          <Button variant="outlined" size="small" disabled={!full}
            onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(full)}`, '_blank', 'noopener,noreferrer')}
            startIcon={<LocationOnOutlinedIcon sx={{ fontSize: 14 }} />} sx={outlineBtn}>View on map</Button>
        </Box>
        <Box role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen((o) => !o)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((o) => !o); } }}
          sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 1.5, pt: 1.25, borderTop: `1px solid ${BD}`, cursor: 'pointer', color: MUTED, fontSize: '0.72rem', fontWeight: 500, userSelect: 'none', '&:hover': { color: P }, '&:focus-visible': { outline: `2px solid ${P}`, outlineOffset: 2 } }}>
          <KeyboardArrowRightIcon sx={{ fontSize: 15, transition: 'transform 0.15s ease', transform: open ? 'rotate(90deg)' : 'none' }} />
          Address fields
        </Box>
        {open && (
          <Box sx={{ pt: 1.25, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px 16px' }}>
            {rows.map(([label, k]) => (
              <Box key={k} sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.58rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: MUTED, fontWeight: 500 }}>{label}</Typography>
                <Typography sx={{ fontSize: '0.82rem', fontWeight: v(k) ? 600 : 400, color: v(k) ? TXT : MUTED, overflowWrap: 'anywhere' }}>{v(k) || 'None'}</Typography>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  );
};

/* ── Family table ── */
const FamilyRow = ({ label, sub, first, children }) => (
  <Box sx={{
    display: 'grid', gridTemplateColumns: { xs: '104px minmax(0,1fr)', sm: '150px minmax(0,1fr)' },
    borderTop: first ? 'none' : `1px solid ${BD}`,
  }}>
    <Box sx={{ bgcolor: TINT, borderRight: `1px solid ${BD}`, px: 2, py: 2 }}>
      <Typography sx={{ fontSize: '0.62rem', fontWeight: 700, color: P, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{label}</Typography>
      {sub && <Typography sx={{ fontSize: '0.68rem', color: MUTED, mt: 0.25 }}>{sub}</Typography>}
    </Box>
    <Box sx={{ px: 2.5, py: 2, minWidth: 0 }}>{children}</Box>
  </Box>
);

const FamilyName = ({ name }) => (
  <Typography sx={{ fontSize: '0.95rem', fontWeight: name ? 700 : 400, color: name ? TXT : MUTED, overflowWrap: 'anywhere' }}>{name || 'None'}</Typography>
);

const FamilyField = ({ label, value, onCopy }) => (
  <Box sx={{ minWidth: 0 }}>
    <Typography sx={{ fontSize: '0.58rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: MUTED, fontWeight: 500 }}>{label}</Typography>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Typography sx={{ fontSize: '0.84rem', fontWeight: value ? 600 : 400, color: value ? TXT : MUTED, overflowWrap: 'anywhere' }}>{value || 'None'}</Typography>
      {onCopy && value && (
        <IconButton size="small" aria-label={`Copy ${label}`} onClick={() => onCopy(value)}
          sx={{ width: 20, height: 20, p: 0, color: MUTED, '&:hover': { color: P, bgcolor: alpha(P, 0.08) } }}>
          <ContentCopyIcon sx={{ fontSize: 12 }} />
        </IconButton>
      )}
    </Box>
  </Box>
);

/* ── Children: summary chips + one card per child ── */
const parseDate = (v) => {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

/* age in whole years, and days until the next birthday (0 = today) */
const childFacts = (dob) => {
  const b = parseDate(dob);
  if (!b) return { age: null, days: null, next: null };
  const t = new Date();
  const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
  const thisYear = new Date(today.getFullYear(), b.getMonth(), b.getDate());
  const next = thisYear < today ? new Date(today.getFullYear() + 1, b.getMonth(), b.getDate()) : thisYear;
  let age = today.getFullYear() - b.getFullYear();
  if (thisYear > today) age -= 1;
  const days = Math.round((next - today) / 86400000);
  return { age: Math.max(age, 0), days, next };
};

const Chip2 = ({ children }) => (
  <Box sx={{ bgcolor: TINT, borderRadius: '999px', px: 1.5, py: 0.6, fontSize: '0.7rem', color: MUTED, '& b': { color: TXT, fontWeight: 700 } }}>{children}</Box>
);

const ChildCard = ({ index, name, born, age, days }) => {
  const initials = name.split(' ').filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const soon = days !== null && days <= 7;
  return (
    <Box sx={{ bgcolor: '#fff', border: `1px solid ${BD}`, borderRadius: '14px', p: 2, boxShadow: '0 2px 10px rgba(0,0,0,0.04)', minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box sx={{ width: 44, height: 44, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: alpha(P, 0.1), color: P, fontWeight: 700, fontSize: '0.85rem' }}>{initials || '?'}</Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.58rem', fontWeight: 700, color: P, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Child {index}</Typography>
          <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: TXT, lineHeight: 1.25, overflowWrap: 'anywhere' }}>{name || '—'}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: MUTED }}>{born ? `Born ${born}` : 'Birth date not recorded'}</Typography>
        </Box>
        {age !== null && (
          <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
            <Typography sx={{ fontSize: '1.8rem', fontWeight: 700, color: P, lineHeight: 1 }}>{age}</Typography>
            <Typography sx={{ fontSize: '0.58rem', color: MUTED }}>years old</Typography>
          </Box>
        )}
      </Box>
      {days !== null && (
        <Box sx={{ mt: 1.5, pt: 1.25, borderTop: `1px solid ${BD}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography sx={{ fontSize: '0.72rem', color: MUTED }}>Next birthday</Typography>
          {soon ? (
            <Box sx={{ bgcolor: P, color: '#fff', borderRadius: '999px', px: 1.25, py: 0.2, fontSize: '0.68rem', fontWeight: 600 }}>{days === 0 ? 'Today' : `In ${days} day${days === 1 ? '' : 's'}`}</Box>
          ) : (
            <Typography sx={{ fontSize: '0.72rem', color: '#b4570a', fontWeight: 500 }}>In {days} days</Typography>
          )}
        </Box>
      )}
    </Box>
  );
};

const ChildrenView = ({ kids }) => {
  if (!kids || kids.length === 0) return <EmptyState text="No children records" />;
  const rows = kids.map((c, i) => {
    const name = [c.childrenFirstName, c.childrenMiddleName, c.childrenLastName, c.childrenNameExtension].filter(Boolean).join(' ');
    const dob = parseDate(c.dateOfBirth);
    return {
      i: i + 1, name, first: c.childrenFirstName || name.split(' ')[0] || '',
      born: dob ? dob.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '',
      ...childFacts(c.dateOfBirth),
    };
  });
  const ages = rows.map((r) => r.age).filter((a) => a !== null);
  const upcoming = rows.filter((r) => r.days !== null).sort((a, b) => a.days - b.days)[0];
  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pt: 2, pb: 2.25 }}>
        <Chip2><b>{rows.length}</b> {rows.length === 1 ? 'child' : 'children'}</Chip2>
        {ages.length > 0 && <Chip2>{Math.min(...ages) === Math.max(...ages) ? 'Age' : 'Ages'} <b>{Math.min(...ages) === Math.max(...ages) ? Math.min(...ages) : `${Math.min(...ages)}–${Math.max(...ages)}`}</b></Chip2>}
        {upcoming && (
          <Chip2>
            Next birthday <b>{upcoming.first}, {upcoming.next.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</b>{' '}
            ({upcoming.days === 0 ? 'today' : `in ${upcoming.days} day${upcoming.days === 1 ? '' : 's'}`})
          </Chip2>
        )}
      </Box>
      <Box sx={{ display: 'grid', gap: '14px', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2, minmax(0,1fr))' } }}>
        {rows.map((r) => <ChildCard key={r.i} index={r.i} name={r.name} born={r.born} age={r.age} days={r.days} />)}
      </Box>
    </Box>
  );
};

/* ── Work experience: summary chips, sort toggle, timeline ── */
/* whole months between two dates, end day included (Jan 10 – Mar 25 ≈ 14 mos) */
const monthsBetween = (a, b) => Math.max(0, Math.round(((b - a) / 86400000 + 1) / 30.4375));

const fmtDuration = (m) => {
  const yrs = Math.floor(m / 12);
  const mos = m % 12;
  const parts = [];
  if (yrs) parts.push(`${yrs} yr${yrs === 1 ? '' : 's'}`);
  if (mos || !yrs) parts.push(`${mos} mo${mos === 1 ? '' : 's'}`);
  return parts.join(' ');
};

const WorkExperienceView = ({ items }) => {
  const [newestFirst, setNewestFirst] = useState(false);
  if (!items || items.length === 0) return <EmptyState text="No work experience records" />;

  const today = new Date();
  const rows = items.map((w, i) => {
    const from = parseDate(w.workDateFrom);
    const to = parseDate(w.workDateTo);
    const end = to || today;
    const months = from ? monthsBetween(from, end) : null;
    return {
      key: w.id || i, from, to, months,
      govt: String(w.isGovtService || '') === 'Yes',
      hasGovt: Boolean(w.isGovtService),
      title: w.workPositionTitle, company: w.workCompany,
      salary: w.workMonthlySalary, status: w.StatusOfAppointment,
    };
  });
  const sorted = [...rows].sort((a, b) => {
    const d = (a.from ? a.from.getTime() : 0) - (b.from ? b.from.getTime() : 0);
    return newestFirst ? -d : d;
  });
  const total = rows.reduce((n, r) => n + (r.months || 0), 0);
  const govt = rows.filter((r) => r.govt).reduce((n, r) => n + (r.months || 0), 0);
  const fd = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, pt: 2, pb: 2.5 }}>
        <Chip2><b>{rows.length}</b> {rows.length === 1 ? 'position' : 'positions'}</Chip2>
        <Chip2>Total experience <b>{fmtDuration(total)}</b></Chip2>
        <Chip2>Government service <b>{fmtDuration(govt)}</b></Chip2>
        <Box sx={{ flex: 1 }} />
        <Box role="group" aria-label="Sort order" sx={{ display: 'inline-flex', bgcolor: TINT, border: `1px solid ${BD}`, borderRadius: '10px', p: '3px', gap: '2px' }}>
          {[['Oldest first', false], ['Newest first', true]].map(([label, val]) => {
            const on = newestFirst === val;
            return (
              <Box key={label} role="button" tabIndex={0} aria-pressed={on} onClick={() => setNewestFirst(val)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setNewestFirst(val); } }}
                sx={{ px: 1.5, py: 0.5, borderRadius: '8px', cursor: 'pointer', fontSize: '0.7rem', fontWeight: on ? 600 : 500, color: on ? TXT : MUTED, bgcolor: on ? '#fff' : 'transparent', boxShadow: on ? '0 1px 3px rgba(0,0,0,0.1)' : 'none', userSelect: 'none', '&:focus-visible': { outline: `2px solid ${P}`, outlineOffset: 1 } }}>
                {label}
              </Box>
            );
          })}
        </Box>
      </Box>

      <Box>
        {sorted.map((r, i) => {
          const last = i === sorted.length - 1;
          const salary = parseFloat(r.salary);
          return (
            <Box key={r.key} sx={{ display: 'grid', gridTemplateColumns: { xs: '86px 20px minmax(0,1fr)', sm: '124px 24px minmax(0,1fr)' }, columnGap: { xs: 1, sm: 1.5 }, pb: last ? 0 : 3.25 }}>
              <Box sx={{ textAlign: 'right', pt: '1px' }}>
                <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: P, lineHeight: 1.35 }}>{r.from ? fd(r.from) : 'N/A'}</Typography>
                <Typography sx={{ fontSize: '0.7rem', color: MUTED, lineHeight: 1.35 }}>– {r.to ? fd(r.to) : 'Present'}</Typography>
                {r.months !== null && <Typography sx={{ fontSize: '0.66rem', color: MUTED, mt: 0.5 }}>{fmtDuration(r.months)}</Typography>}
              </Box>
              <Box sx={{ position: 'relative' }}>
                <Box sx={{ position: 'absolute', left: '50%', top: 4, width: 12, height: 12, ml: '-6px', borderRadius: '50%', bgcolor: P, border: '2px solid #fff', boxShadow: `0 0 0 3px ${alpha(P, 0.16)}`, zIndex: 1 }} />
                {!last && <Box sx={{ position: 'absolute', left: '50%', top: 16, bottom: -4, width: '2px', ml: '-1px', bgcolor: alpha(P, 0.18) }} />}
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: TXT, lineHeight: 1.3 }}>{r.title || '—'}</Typography>
                <Typography sx={{ fontSize: '0.8rem', color: MUTED, mt: 0.25 }}>{r.company || '—'}</Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1.25 }}>
                  {!isNaN(salary) && <Box sx={{ bgcolor: alpha(P, 0.1), color: P, borderRadius: '999px', px: 1.25, py: 0.3, fontSize: '0.68rem', fontWeight: 700 }}>₱{salary.toLocaleString()}/mo</Box>}
                  {r.status && <Box sx={{ border: `1px solid ${BD}`, color: TXT, borderRadius: '999px', px: 1.25, py: 0.3, fontSize: '0.68rem', fontWeight: 500 }}>{r.status}</Box>}
                  {r.hasGovt && (r.govt
                    ? <Box sx={{ border: `1px solid ${P}`, color: P, borderRadius: '999px', px: 1.25, py: 0.3, fontSize: '0.68rem', fontWeight: 500 }}>Government</Box>
                    : <Box sx={{ bgcolor: alpha(TXT, 0.06), color: MUTED, borderRadius: '999px', px: 1.25, py: 0.3, fontSize: '0.68rem', fontWeight: 500 }}>Private</Box>)}
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};

/* ── Eligibility: summary chips + rating-ring cards ── */
const RatingRing = ({ value }) => {
  const n = parseFloat(value);
  const has = !isNaN(n);
  const pct = has ? Math.min(Math.max(n, 0), 100) : 0;
  const C = 2 * Math.PI * 42;
  return (
    <Box sx={{ position: 'relative', width: { xs: 74, sm: 84 }, height: { xs: 74, sm: 84 }, flexShrink: 0 }}>
      <Box component="svg" viewBox="0 0 100 100" sx={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }} aria-hidden="true">
        <circle cx="50" cy="50" r="42" fill="none" stroke={alpha(P, 0.12)} strokeWidth="9" />
        {has && <circle cx="50" cy="50" r="42" fill="none" stroke={P} strokeWidth="9" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} />}
      </Box>
      <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', textAlign: 'center' }}>
        <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: P, lineHeight: 1.1 }}>
          {has ? n : '—'}{has && <Box component="span" sx={{ fontSize: '0.6rem', fontWeight: 600 }}>%</Box>}
        </Typography>
        <Typography sx={{ fontSize: '0.5rem', letterSpacing: '0.08em', color: MUTED, fontWeight: 600 }}>{has ? 'RATING' : 'NO RATING'}</Typography>
      </Box>
    </Box>
  );
};

const EligField = ({ label, children, sub, divider }) => (
  <Box sx={{ minWidth: 0, ...(divider ? { pl: { sm: 2 }, borderLeft: { sm: `1px solid ${BD}` } } : {}) }}>
    <Typography sx={{ fontSize: '0.58rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: MUTED, fontWeight: 600, mb: 0.4 }}>{label}</Typography>
    <Typography component="div" sx={{ fontSize: '0.84rem', fontWeight: 600, color: TXT, overflowWrap: 'anywhere' }}>{children}</Typography>
    {sub && <Typography sx={{ fontSize: '0.64rem', color: MUTED, mt: 0.25 }}>{sub}</Typography>}
  </Box>
);

const EligibilityView = ({ items }) => {
  if (!items || items.length === 0) return <EmptyState text="No eligibility records" />;
  const fd = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const ratings = items.map((e) => parseFloat(e.eligibilityRating)).filter((n) => !isNaN(n));
  const highest = ratings.length ? Math.max(...ratings) : null;
  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pt: 2, pb: 2.25 }}>
        <Chip2><b>{items.length}</b> {items.length === 1 ? 'eligibility' : 'eligibilities'}</Chip2>
        {highest !== null && <Chip2>Highest rating <b>{highest}%</b></Chip2>}
      </Box>
      <Box sx={{ display: 'grid', gap: '14px' }}>
        {items.map((e, i) => {
          const exam = parseDate(e.eligibilityDateOfExam);
          const valid = parseDate(e.DateOfValidity);
          const years = exam && valid ? Math.round((valid - exam) / (365.25 * 86400000)) : null;
          return (
            <Box key={e.id || i} sx={{ display: 'grid', gridTemplateColumns: { xs: '104px minmax(0,1fr)', sm: '168px minmax(0,1fr)' }, border: `1px solid ${BD}`, borderRadius: '14px', overflow: 'hidden', bgcolor: '#fff', boxShadow: '0 2px 10px rgba(0,0,0,0.04)' }}>
              <Box sx={{ bgcolor: TINT, borderRight: `1px solid ${BD}`, display: 'grid', placeItems: 'center', p: 2 }}>
                <RatingRing value={e.eligibilityRating} />
              </Box>
              <Box sx={{ px: { xs: 2, sm: 2.5 }, py: 2, minWidth: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                  <Typography sx={{ fontSize: '0.6rem', fontWeight: 700, color: P, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Eligibility {i + 1}</Typography>
                  {e.licenseNumber && (
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, bgcolor: alpha(P, 0.06), border: `1px solid ${alpha(P, 0.2)}`, borderRadius: '999px', px: 1.25, py: 0.35 }}>
                      <VerifiedUserIcon sx={{ fontSize: 12, color: MUTED }} />
                      <Typography sx={{ fontSize: '0.6rem', color: MUTED }}>License No.</Typography>
                      <Typography sx={{ fontSize: '0.64rem', fontWeight: 700, color: TXT, letterSpacing: '0.03em' }}>{e.licenseNumber}</Typography>
                    </Box>
                  )}
                </Box>
                <Typography sx={{ fontSize: '1.02rem', fontWeight: 700, color: TXT, lineHeight: 1.3, mt: 0.75, overflowWrap: 'anywhere' }}>{e.eligibilityName || '—'}</Typography>
                <Box sx={{ mt: 1.5, pt: 1.5, borderTop: `1px solid ${BD}`, display: 'grid', gap: '14px 16px', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(3, minmax(0,1fr))' } }}>
                  <EligField label="Date of Exam">{exam ? fd(exam) : 'None'}</EligField>
                  <EligField label="Place of Exam" divider>{e.eligibilityPlaceOfExam || 'None'}</EligField>
                  <EligField label="Valid Until" divider sub={years !== null && years > 0 ? `${years} yr validity` : null}>{valid ? fd(valid) : 'None'}</EligField>
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};

/* ── Voluntary work: summary chips + list with calendar tiles and hours bars ── */
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* "Jan 15–16, 2024", "Mar 20 – Apr 2, 2024", "Dec 30, 2023 – Jan 2, 2024", or a single day */
const fmtDateRange = (a, b) => {
  if (!a && !b) return 'Date not recorded';
  const one = a || b;
  const f = (d, withYear = true) => `${MONTH_SHORT[d.getMonth()]} ${d.getDate()}${withYear ? `, ${d.getFullYear()}` : ''}`;
  if (!a || !b || a.getTime() === b.getTime()) return f(one);
  if (a.getFullYear() !== b.getFullYear()) return `${f(a)} – ${f(b)}`;
  if (a.getMonth() === b.getMonth()) return `${MONTH_SHORT[a.getMonth()]} ${a.getDate()}–${b.getDate()}, ${a.getFullYear()}`;
  return `${f(a, false)} – ${f(b)}`;
};

/* "Red Cross Philippines, Quezon City Chapter" -> organization + the rest */
const splitOrg = (text) => {
  const t = String(text || '').trim();
  const m = t.match(/^([^,\n|]+)[,\n|]+\s*([\s\S]*)$/);
  return m ? { org: m[1].trim(), rest: m[2].replace(/\s*\n+\s*/g, ', ').trim() } : { org: t, rest: '' };
};

const CalendarTile = ({ date }) => (
  <Box sx={{ width: 46, flexShrink: 0, border: `1px solid ${BD}`, borderRadius: '9px', overflow: 'hidden', textAlign: 'center', bgcolor: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
    <Box sx={{ bgcolor: P, color: '#fff', fontSize: '0.5rem', fontWeight: 700, letterSpacing: '0.08em', py: '2px' }}>{date ? MONTH_SHORT[date.getMonth()].toUpperCase() : '—'}</Box>
    <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: TXT, lineHeight: 1.2, pt: 0.25 }}>{date ? date.getDate() : '—'}</Typography>
    <Typography sx={{ fontSize: '0.5rem', color: MUTED, pb: 0.4 }}>{date ? date.getFullYear() : ''}</Typography>
  </Box>
);

const VoluntaryView = ({ items }) => {
  if (!items || items.length === 0) return <EmptyState text="No voluntary work records" />;
  const rows = items.map((v, i) => {
    const hours = parseFloat(v.numberOfHours);
    return { key: v.id || i, from: parseDate(v.dateFrom), to: parseDate(v.dateTo), hours: isNaN(hours) ? null : hours, title: v.natureOfWork, ...splitOrg(v.nameAndAddress) };
  });
  const total = rows.reduce((n, r) => n + (r.hours || 0), 0);
  const maxHours = Math.max(1, ...rows.map((r) => r.hours || 0));
  const orgs = new Set(rows.map((r) => r.org.toLowerCase()).filter(Boolean)).size;
  const num = (n) => (Number.isInteger(n) ? n : Math.round(n * 100) / 100);
  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pt: 2, pb: 2.25 }}>
        <Chip2><b>{rows.length}</b> {rows.length === 1 ? 'activity' : 'activities'}</Chip2>
        <Chip2>Total volunteer hours <b>{num(total)} hrs</b></Chip2>
        <Chip2><b>{orgs}</b> {orgs === 1 ? 'organization' : 'organizations'}</Chip2>
      </Box>
      <Box sx={{ border: `1px solid ${BD}`, borderRadius: '14px', overflow: 'hidden', bgcolor: '#fff' }}>
        {rows.map((r, i) => (
          <Box key={r.key} sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1.5, sm: 2 }, px: { xs: 1.5, sm: 2 }, py: 1.75, borderTop: i === 0 ? 'none' : `1px solid ${BD}` }}>
            <CalendarTile date={r.from || r.to} />
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: TXT, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{r.title || '—'}</Typography>
              <Typography sx={{ fontSize: '0.76rem', color: MUTED, mt: 0.2, overflowWrap: 'anywhere' }}>
                {r.org && <Box component="span" sx={{ color: P, fontWeight: 600 }}>{r.org}</Box>}
                {r.rest && <> · {r.rest}</>}
              </Typography>
              <Typography sx={{ fontSize: '0.68rem', color: MUTED, mt: 0.4 }}>{fmtDateRange(r.from, r.to)}</Typography>
            </Box>
            <Box sx={{ width: { xs: 78, sm: 150 }, flexShrink: 0 }}>
              <Typography sx={{ textAlign: 'right', fontSize: '1rem', fontWeight: 700, color: TXT, lineHeight: 1.2 }}>
                {r.hours !== null ? num(r.hours) : '—'}{r.hours !== null && <Box component="span" sx={{ fontSize: '0.64rem', fontWeight: 500, color: MUTED }}> hrs</Box>}
              </Typography>
              <Box sx={{ mt: 0.75, height: 4, borderRadius: '999px', bgcolor: alpha(P, 0.1), overflow: 'hidden' }}>
                {r.hours !== null && <Box sx={{ width: `${Math.max((r.hours / maxHours) * 100, 6)}%`, height: '100%', bgcolor: P, borderRadius: '999px' }} />}
              </Box>
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  );
};

/* ── Learning & development: hours-by-type bar + training table ── */
const LD_FALLBACK = ['#6b5b95', '#3d6fa3', '#a0527c', '#5f7f45'];
const ldTypeColor = (type, i) => {
  const t = String(type || '').toLowerCase();
  if (t.includes('manag')) return P;
  if (t.includes('tech')) return '#2f6f6a';
  if (t.includes('supervis')) return '#b8552f';
  if (t.includes('orient') || t.includes('brief')) return '#7d7a4a';
  return LD_FALLBACK[i % LD_FALLBACK.length];
};

const LearningView = ({ items }) => {
  if (!items || items.length === 0) return <EmptyState text="No learning and development records" />;
  const rows = items.map((l, i) => {
    const h = parseFloat(l.numberOfHours);
    return {
      key: l.id || i, title: l.titleOfProgram, by: l.conductedSponsored,
      type: String(l.typeOfLearningDevelopment || '').trim(),
      from: parseDate(l.dateFrom), to: parseDate(l.dateTo), hours: isNaN(h) ? null : h,
    };
  });
  const num = (n) => (Number.isInteger(n) ? n : Math.round(n * 100) / 100);
  const total = rows.reduce((n, r) => n + (r.hours || 0), 0);

  /* hours per type, in order of first appearance */
  const types = [];
  rows.forEach((r) => {
    if (!r.type) return;
    let t = types.find((x) => x.name.toLowerCase() === r.type.toLowerCase());
    if (!t) { t = { name: r.type, hours: 0 }; types.push(t); }
    t.hours += r.hours || 0;
  });
  types.forEach((t, i) => { t.color = ldTypeColor(t.name, i); });
  const colorOf = (type) => (types.find((t) => t.name.toLowerCase() === type.toLowerCase()) || {}).color || MUTED;
  const withHours = types.filter((t) => t.hours > 0);

  const cols = { xs: 'minmax(0,1fr) auto', sm: 'minmax(0,2.4fr) minmax(0,1.3fr) minmax(0,1.4fr) 76px' };
  const areas = { xs: '"t h" "y d"', sm: '"t y d h"' };
  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pt: 2, pb: 2 }}>
        <Chip2><b>{rows.length}</b> {rows.length === 1 ? 'program' : 'programs'}</Chip2>
        <Chip2>Total training hours <b>{num(total)} hrs</b></Chip2>
      </Box>

      {withHours.length > 0 && (
        <Box sx={{ mb: 2.5 }}>
          <Box sx={{ display: 'flex', gap: '2px', height: 8 }}>
            {withHours.map((t, i) => (
              <Box key={t.name} title={`${t.name}: ${num(t.hours)} hrs`} sx={{ flex: t.hours, bgcolor: t.color, borderRadius: i === 0 ? (withHours.length > 1 ? '999px 0 0 999px' : '999px') : i === withHours.length - 1 ? '0 999px 999px 0' : 0 }} />
            ))}
          </Box>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', mt: 1.25 }}>
            {withHours.map((t) => (
              <Box key={t.name} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: '0.7rem', color: MUTED }}>
                <Box sx={{ width: 8, height: 8, borderRadius: '2px', bgcolor: t.color, flexShrink: 0 }} />
                {t.name} <Box component="b" sx={{ color: TXT, fontWeight: 700 }}>{num(t.hours)} hrs</Box>
              </Box>
            ))}
          </Box>
        </Box>
      )}

      <Box sx={{ border: `1px solid ${BD}`, borderRadius: '14px', overflow: 'hidden', bgcolor: '#fff' }}>
        <Box sx={{ display: { xs: 'none', sm: 'grid' }, gridTemplateColumns: cols.sm, columnGap: 2, px: 2.25, py: 1.1, bgcolor: TINT, borderBottom: `1px solid ${BD}` }}>
          {['Training', 'Type', 'Date', 'Hours'].map((c, i) => (
            <Typography key={c} sx={{ fontSize: '0.58rem', fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase', color: MUTED, textAlign: i === 3 ? 'right' : 'left' }}>{c}</Typography>
          ))}
        </Box>
        {rows.map((r, i) => (
          <Box key={r.key} sx={{ display: 'grid', gridTemplateColumns: cols, gridTemplateAreas: areas, columnGap: 2, rowGap: 0.75, alignItems: 'center', px: 2.25, py: 1.5, borderTop: i === 0 ? 'none' : `1px solid ${BD}` }}>
            <Box sx={{ gridArea: 't', minWidth: 0 }}>
              <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: TXT, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{r.title || '—'}</Typography>
              {r.by && <Typography sx={{ fontSize: '0.72rem', color: MUTED, mt: 0.2, overflowWrap: 'anywhere' }}>{r.by}</Typography>}
            </Box>
            <Box sx={{ gridArea: 'y', minWidth: 0 }}>
              {r.type ? (
                <Box component="span" sx={{ display: 'inline-block', bgcolor: alpha(colorOf(r.type), 0.14), color: colorOf(r.type), borderRadius: '999px', px: 1.25, py: 0.3, fontSize: '0.66rem', fontWeight: 700 }}>{r.type}</Box>
              ) : <Typography sx={{ fontSize: '0.78rem', color: MUTED }}>—</Typography>}
            </Box>
            <Typography sx={{ gridArea: 'd', fontSize: '0.78rem', color: TXT }}>{fmtDateRange(r.from, r.to)}</Typography>
            <Typography sx={{ gridArea: 'h', textAlign: 'right', fontSize: '0.92rem', fontWeight: 700, color: TXT, whiteSpace: 'nowrap' }}>
              {r.hours !== null ? num(r.hours) : '—'}{r.hours !== null && <Box component="span" sx={{ fontSize: '0.64rem', fontWeight: 500, color: MUTED }}> hrs</Box>}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
};

/* ── Other information: skills, distinctions, memberships ── */
/* one entry per line (or ';'), across every record */
const splitEntries = (rows, key) =>
  rows.flatMap((r) => String(r[key] || '').split(/\r?\n|;/)).map((t) => t.trim()).filter(Boolean);

/* "Graphic Design (Photoshop, Canva)" / "Graphic Design - Photoshop, Canva" / "Graphic Design: Photoshop" */
const parseSkill = (t) => {
  let m = t.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (m) return { title: m[1].trim(), sub: m[2].trim() };
  m = t.match(/^(.+?)(?:\s[-–—]\s|:\s)(.+)$/);
  if (m) return { title: m[1].trim(), sub: m[2].trim() };
  return { title: t, sub: '' };
};

/* "2022 - Best in Digital Arts" / "Best in Digital Arts (2022)" / "Best in Digital Arts, 2022" */
const parseDistinction = (t) => {
  let m = t.match(/^(\d{4})\s*[-–—:.)]*\s*(.+)$/);
  if (m) return { year: m[1], text: m[2].trim() };
  m = t.match(/^(.+?)\s*\((\d{4})\)\s*$/);
  if (m) return { year: m[2], text: m[1].trim() };
  m = t.match(/^(.+?)\s*[-–—,]\s*(\d{4})\s*$/);
  if (m) return { year: m[2], text: m[1].trim() };
  return { year: '', text: t };
};


const InfoCardShell = ({ icon: Icon, title, count, children }) => (
  <Box sx={{ bgcolor: '#fff', border: `1px solid ${BD}`, borderRadius: '16px', overflow: 'hidden', minWidth: 0, display: 'flex', flexDirection: 'column', boxShadow: '0 2px 10px rgba(0,0,0,0.04)' }}>
    <Box sx={{ height: 3, background: `linear-gradient(90deg, ${P} 0%, ${S} 100%)` }} />
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.25, pt: 1.75, pb: 1.25 }}>
      <Box sx={{ width: 32, height: 32, borderRadius: '10px', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: alpha(P, 0.09), color: P }}>
        <Icon sx={{ fontSize: 16 }} />
      </Box>
      <Typography component="h3" sx={{ flex: 1, fontSize: '0.9rem', fontWeight: 700, color: TXT }}>{title}</Typography>
      {count != null && <Box sx={{ minWidth: 24, height: 22, px: 1, borderRadius: '999px', display: 'grid', placeItems: 'center', bgcolor: alpha(P, 0.09), color: P, fontSize: '0.66rem', fontWeight: 700 }}>{count}</Box>}
    </Box>
    <Box sx={{ flex: 1, px: 2.25, pb: 2, display: 'flex', flexDirection: 'column' }}>{children}</Box>
  </Box>
);

const NoneYet = () => <Typography sx={{ py: 1.5, fontSize: '0.8rem', color: MUTED }}>None recorded</Typography>;

const OtherInfoView = ({ items }) => {
  if (!items || items.length === 0) return <EmptyState text="No other information records" />;
  const skills = splitEntries(items, 'specialSkills').map(parseSkill);
  const distinctions = splitEntries(items, 'nonAcademicDistinctions').map(parseDistinction)
    .sort((x, y) => (Number(y.year) || 0) - (Number(x.year) || 0)); // newest first; entries without a year keep their order at the end
  const members = splitEntries(items, 'membershipInAssociation').map(parseSkill);
  if (!skills.length && !distinctions.length && !members.length) return <EmptyState text="No other information records" />;
  return (
    <Box sx={{ pt: 2.5, display: 'grid', gap: '14px' }}>
      <InfoCardShell icon={EditIcon} title="Special skills & hobbies" count={skills.length}>
        {skills.length ? (
          <Box sx={{ display: 'grid', gap: '12px', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(auto-fill, minmax(max(170px, calc(25% - 12px)), 1fr))' } }}>
            {skills.map((sk, i) => (
              <Box key={i} sx={{ bgcolor: TINT, borderRadius: '12px', px: 1.75, py: 1.4, minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: TXT, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{sk.title}</Typography>
                {sk.sub && <Typography sx={{ fontSize: '0.7rem', color: MUTED, mt: 0.3, overflowWrap: 'anywhere' }}>{sk.sub}</Typography>}
              </Box>
            ))}
          </Box>
        ) : <NoneYet />}
      </InfoCardShell>

      <Box sx={{ display: 'grid', gap: '14px', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2, minmax(0,1fr))' } }}>
        <InfoCardShell icon={VerifiedUserIcon} title="Non-academic distinctions" count={distinctions.length}>
          {distinctions.length ? (
            <Box>
              {distinctions.map((d, i) => (
                <Box key={i} sx={{ display: 'grid', gridTemplateColumns: '44px 18px minmax(0,1fr)', columnGap: 1, alignItems: 'center', py: 0.9 }}>
                  <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: P, textAlign: 'right' }}>{d.year}</Typography>
                  <Box sx={{ position: 'relative', alignSelf: 'stretch', display: 'grid', placeItems: 'center' }}>
                    <Box sx={{ position: 'absolute', left: '50%', ml: '-1px', width: '2px', bgcolor: alpha(P, 0.18), top: i === 0 ? '50%' : 0, bottom: i === distinctions.length - 1 ? '50%' : 0 }} />
                    <Box sx={{ position: 'relative', zIndex: 1, width: 9, height: 9, borderRadius: '50%', bgcolor: P }} />
                  </Box>
                  <Typography sx={{ fontSize: '0.84rem', color: TXT, fontWeight: 500, overflowWrap: 'anywhere' }}>{d.text}</Typography>
                </Box>
              ))}
            </Box>
          ) : <NoneYet />}
        </InfoCardShell>

        <InfoCardShell icon={GroupIcon} title="Membership in association" count={members.length}>
          {members.length ? members.map((m, i) => (
            <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.25, borderTop: i === 0 ? 'none' : `1px solid ${BD}` }}>
              <Box sx={{ width: 34, height: 34, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: alpha(P, 0.09), color: P }}><GroupsOutlinedIcon sx={{ fontSize: 18 }} /></Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.85rem', color: TXT, fontWeight: 500, lineHeight: 1.3, overflowWrap: 'anywhere' }}>{m.title}</Typography>
                {m.sub && <Typography sx={{ fontSize: '0.7rem', color: MUTED, overflowWrap: 'anywhere' }}>{m.sub}</Typography>}
              </Box>
            </Box>
          )) : <NoneYet />}
        </InfoCardShell>
      </Box>
    </Box>
  );
};

/* ── Personal information: labelled sections, each one tinted group of icon cells ── */
const PTile = ({ icon: Icon, label, value, lines, sx }) => (
  <Box sx={{ px: 2, py: 1.5, minWidth: 0, boxShadow: `-1px -1px 0 0 ${alpha(P, 0.12)}`, display: 'flex', alignItems: lines ? 'flex-start' : 'center', gap: 1.5, ...sx }}>
    <Box sx={{ width: 32, height: 32, borderRadius: '9px', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: '#fff', color: P }}>
      <Icon sx={{ fontSize: 16 }} />
    </Box>
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: '0.58rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: MUTED, fontWeight: 500 }}>{label}</Typography>
      <Typography component="div" sx={{ fontSize: '0.88rem', fontWeight: value ? 700 : 400, color: value ? TXT : MUTED, overflowWrap: 'anywhere' }}>{value || 'None'}</Typography>
      {lines && lines.filter(Boolean).map((l) => <Typography key={l} sx={{ fontSize: '0.7rem', color: MUTED, mt: 0.3 }}>{l}</Typography>)}
    </Box>
  </Box>
);

/* 1px gaps over a border-coloured backdrop draw the dividers between cells */
const PGroup = ({ cols, children }) => (
  <Box sx={{ display: 'grid', bgcolor: TINT, borderRadius: '14px', overflow: 'hidden', gridTemplateColumns: cols }}>{children}</Box>
);

const PersonalInfoView = ({ person }) => {
  const v = (k) => String(person?.[k] ?? '').trim();
  const dob = parseDate(person?.birthDate);
  const facts = childFacts(person?.birthDate);
  const dobLines = [
    facts.age !== null ? `${facts.age} years old` : '',
    facts.days === null ? '' : facts.days === 0 ? 'Birthday today' : `Birthday in ${facts.days} day${facts.days === 1 ? '' : 's'}`,
  ];
  const unit = (val, u) => (val ? `${val} ${u}` : '');
  const span = (n) => ({ gridColumn: { xs: 'span 6', sm: `span ${n}` } });
  return (
    <Box>
      <Div label="Name" />
      <PGroup cols={{ xs: 'repeat(2, minmax(0,1fr))', md: 'repeat(4, minmax(0,1fr))' }}>
        <PTile icon={PersonOutlineIcon} label="First Name" value={v('firstName')} />
        <PTile icon={PersonOutlineIcon} label="Middle Name" value={v('middleName')} />
        <PTile icon={GroupsOutlinedIcon} label="Last Name" value={v('lastName')} />
        <PTile icon={EditOutlinedIcon} label="Name Extension" value={v('nameExtension')} />
      </PGroup>

      <Div label="Birth and Identity" />
      <PGroup cols="repeat(6, minmax(0,1fr))">
        <PTile sx={span(2)} icon={CalendarMonthOutlinedIcon} label="Date of Birth" value={dob ? dob.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : ''} lines={dobLines} />
        <PTile sx={span(2)} icon={LocationOnOutlinedIcon} label="Place of Birth" value={v('placeOfBirth')} />
        <PTile sx={span(2)} icon={PersonOutlineIcon} label="Sex" value={v('sex')} />
        <PTile sx={span(3)} icon={FavoriteBorderIcon} label="Civil Status" value={v('civilStatus')} />
        <PTile sx={span(3)} icon={BadgeOutlinedIcon} label="Citizenship" value={v('citizenship')} />
      </PGroup>

      <Div label="Physical Details" />
      <PGroup cols={{ xs: 'repeat(3, minmax(0,1fr))' }}>
        <PTile icon={HeightIcon} label="Height" value={unit(v('heightCm'), 'cm')} />
        <PTile icon={MonitorWeightOutlinedIcon} label="Weight" value={unit(v('weightKg'), 'kg')} />
        <PTile icon={WaterDropOutlinedIcon} label="Blood Type" value={v('bloodType')} />
      </PGroup>
    </Box>
  );
};

const GovIdNotice = () => (
  <Box sx={{
    mb: 3,
    borderRadius: '10px',
    overflow: 'hidden',
    border: `1px solid ${alpha(P, 0.25)}`,
    bgcolor: alpha(P, 0.03),
    boxShadow: `0 1px 4px ${alpha(P, 0.06)}`,
  }}>
    <Box sx={{
      px: 3, py: 2,
      display: 'flex', alignItems: 'flex-start', gap: 2,
      borderLeft: `3px solid ${P}`,
    }}>
      <Box sx={{
        width: 32, height: 32, borderRadius: '8px', flexShrink: 0,
        bgcolor: alpha(P, 0.1),
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <LockIcon sx={{ fontSize: 16, color: P }} />
      </Box>
      <Box>
        <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', color: P, mb: 0.4, lineHeight: 1.3 }}>
          Restricted Field | Administrators Only — Read Only
        </Typography>
        <Typography sx={{ fontSize: '0.78rem', color: MUTED, lineHeight: 1.65 }}>
          Government ID numbers are protected records managed by the system. To request a correction, contact your Administrator.
        </Typography>
      </Box>
    </Box>
  </Box>
);
/* ── Education sub-tabs ── */
const EDU_TABS = ['Elementary & Secondary', 'College', 'Graduate Studies', 'Vocational'];
const EduSubTabs = ({ value, onChange, counts = [] }) => (
  <Box role="tablist" sx={{ display: 'flex', gap: { xs: 2, sm: 3 }, borderBottom: `1px solid ${BD}`, mb: 2.5, overflowX: 'auto', scrollbarWidth: 'none', '&::-webkit-scrollbar': { display: 'none' } }}>
    {EDU_TABS.map((tab, i) => {
      const on = value === i;
      return (
        <Box key={tab} role="tab" tabIndex={0} aria-selected={on} onClick={() => onChange(i)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(i); } }}
          sx={{
            display: 'flex', alignItems: 'center', gap: 0.75, px: 0.5, py: 1.25, mb: '-1px', cursor: 'pointer', whiteSpace: 'nowrap',
            fontSize: '0.8rem', fontWeight: on ? 600 : 500, color: on ? P : MUTED,
            borderBottom: `2px solid ${on ? P : 'transparent'}`, transition: 'color 0.14s ease',
            '&:hover': { color: P }, '&:focus-visible': { outline: `2px solid ${P}`, outlineOffset: 2 },
          }}>
          {tab}
          {counts[i] != null && (
            <Box component="span" sx={{ minWidth: 20, height: 18, px: 0.75, borderRadius: '999px', display: 'grid', placeItems: 'center', fontSize: '0.62rem', fontWeight: 600, bgcolor: on ? alpha(P, 0.12) : alpha(P, 0.06), color: on ? P : MUTED }}>{counts[i]}</Box>
          )}
        </Box>
      );
    })}
  </Box>
);

/* Elementary + Secondary: timeline bar and school table */
const EduLevels = ({ person }) => (
  <EduLevelList levels={[
    { label: 'Elementary', school: person?.elementaryNameOfSchool, degree: person?.elementaryDegree, from: person?.elementaryPeriodFrom, to: person?.elementaryPeriodTo, highest: person?.elementaryHighestAttained, year: person?.elementaryYearGraduated, honors: person?.elementaryScholarshipAcademicHonorsReceived },
    { label: 'Secondary',  school: person?.secondaryNameOfSchool,  degree: person?.secondaryDegree,  from: person?.secondaryPeriodFrom,  to: person?.secondaryPeriodTo,  highest: person?.secondaryHighestAttained,  year: person?.secondaryYearGraduated,  honors: person?.secondaryScholarshipAcademicHonorsReceived },
  ]} />
);

/* levels: [{ label, school, degree, from, to, highest, year, honors }] */
const EduLevelList = ({ levels }) => {
  const yr = (v) => { const m = String(v ?? '').match(/\d{4}/); return m ? Number(m[0]) : null; };
  const spans = levels.map((l) => ({ ...l, a: yr(l.from), b: yr(l.to) })).filter((l) => l.a && l.b && l.b >= l.a);
  const min = spans.length ? Math.min(...spans.map((l) => l.a)) : null;
  const max = spans.length ? Math.max(...spans.map((l) => l.b)) : null;
  const period = (l) => (l.from && l.to ? `${l.from} – ${l.to}` : (l.from || l.to || null));
  return (
    <Box>
      {spans.length > 0 && (
        <Box sx={{ mb: 2.5 }}>
          <Box sx={{ display: 'flex', gap: '2px' }}>
            {spans.map((l, i) => (
              <Box key={l.label} sx={{ flex: Math.max(l.b - l.a, 1), minWidth: 90, px: 1.5, py: 1, color: '#fff', bgcolor: [P, alpha(P, 0.6), alpha(P, 0.4), alpha(P, 0.8)][i % 4], borderRadius: spans.length === 1 ? '8px' : i === 0 ? '8px 0 0 8px' : i === spans.length - 1 ? '0 8px 8px 0' : 0 }}>
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, lineHeight: 1.2 }}>{l.label}</Typography>
                <Typography sx={{ fontSize: '0.66rem', opacity: 0.9 }}>{l.a} – {l.b}</Typography>
              </Box>
            ))}
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
            <Typography sx={{ fontSize: '0.62rem', color: MUTED }}>{min}</Typography>
            <Typography sx={{ fontSize: '0.62rem', color: MUTED }}>{max}</Typography>
          </Box>
        </Box>
      )}
      <Box sx={{ border: `1px solid ${BD}`, borderRadius: '14px', overflow: 'hidden', bgcolor: '#fff' }}>
        {levels.map((l, i) => (
          <FamilyRow key={l.label} label={l.label} first={i === 0}>
            <FamilyName name={l.school} />
            {l.degree && <Typography sx={{ fontSize: '0.8rem', color: MUTED, mt: 0.25 }}>{l.degree}</Typography>}
            <Box sx={{ mt: 1.5, pt: 1.5, borderTop: `1px solid ${BD}`, display: 'grid', gap: '14px 16px', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(3, minmax(0,1fr))' } }}>
              <FamilyField label="Period" value={period(l)} />
              <FamilyField label="Highest Attained" value={l.highest} />
              <FamilyField label="Year Graduated" value={l.year} />
              {l.honors && <FamilyField label="Honors Received" value={l.honors} />}
            </Box>
          </FamilyRow>
        ))}
      </Box>
    </Box>
  );
};

/* ── Percentage input ── */
const PctInput = ({ value, onChange, label }) => {
  const [v, setV] = useState(value || '');
  useEffect(() => setV(value || ''), [value]);
  const onCh = (e) => {
    let val = e.target.value.replace(/[^\d.]/g, '');
    const pts = val.split('.');
    if (pts.length > 2) val = pts[0] + '.' + pts.slice(1).join('');
    if (pts.length === 2 && pts[1].length > 2) val = pts[0] + '.' + pts[1].substring(0, 2);
    if (!isNaN(parseFloat(val)) && parseFloat(val) > 100) val = '100';
    setV(val); onChange(val);
  };
  return <Box><FL>{label}</FL><TextField value={v} onChange={onCh} placeholder="0.00" fullWidth size="small" InputProps={{ endAdornment: <InputAdornment position="end"><PercentIcon sx={{ color: P, fontSize: 16 }} /></InputAdornment> }} sx={FX} /></Box>;
};

/* ── Repeating block ── */
const RepBlock = ({ title, items, onAdd, onRemove, addLabel, children: renderItem }) => (
  <Box>
    {items.map((item, i) => (
      <Box key={i} sx={{ mb: 2, p: 2.5, bgcolor: alpha(P, 0.03), border: `1px solid ${alpha(P, 0.09)}`, borderRadius: 2, overflow: 'hidden' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2, pb: 1.5, borderBottom: `1px solid ${alpha(P, 0.1)}` }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 3, height: 18, bgcolor: P, borderRadius: 2, flexShrink: 0 }} />
            <Typography sx={{ fontSize: '0.67rem', fontWeight: 900, color: P, letterSpacing: '0.1em', textTransform: 'uppercase' }}>{title} #{i + 1}</Typography>
          </Box>
          <IconButton onClick={() => onRemove(i)} size="small" sx={{ color: '#b91c1c', border: `1px solid ${alpha('#b91c1c', 0.25)}`, borderRadius: 1.5, p: 0.5, '&:hover': { bgcolor: alpha('#b91c1c', 0.06) } }}><DeleteIcon sx={{ fontSize: 14 }} /></IconButton>
        </Box>
        <Grid container spacing={2}>{renderItem(item, i)}</Grid>
      </Box>
    ))}
    {items.length === 0 && (
      <Box sx={{ py: 5, textAlign: 'center', border: `1px dashed ${alpha(P, 0.18)}`, borderRadius: 2, bgcolor: alpha(P, 0.01) }}>
        <Typography sx={{ color: MUTED, fontSize: '0.85rem', fontWeight: 600 }}>No {title.toLowerCase()} records found</Typography>
      </Box>
    )}
    <Box sx={{ mt: 2, display: 'flex', justifyContent: 'center' }}>
      <Btn sm startIcon={<AddIcon sx={{ fontSize: 14 }} />} onClick={onAdd}>{addLabel}</Btn>
    </Box>
  </Box>
);

/* ─────────────────────────────────────────────────────────────────────────────
   MAIN PROFILE COMPONENT
───────────────────────────────────────────────────────────────────────────── */
const Profile = () => {
  const { person, profilePicture, loading, refresh: refreshPerson } = useProfileData();
  const { sections, loading: sectionsLoading, refresh: refreshSections } = useProfileSections();
  const { saveProfile, saving } = useProfileMutations();
  const { socket, connected } = useSocket();
  const userInfo       = getUserInfo();
  const employeeNumber = userInfo.employeeNumber || localStorage.getItem('employeeNumber');

  const [activeSection,   setActiveSection]   = useState(0);
  const [editOpen,        setEditOpen]        = useState(false);
  const [formData,        setFormData]        = useState({});
  const [imageZoomOpen,   setImageZoomOpen]   = useState(false);
  const [editImgZoom,     setEditImgZoom]     = useState(false);
  const [eduTab,          setEduTab]          = useState(0);
  const [toast,           setToast]           = useState({ open: false, message: '', severity: 'success' });
  const [overlayMessage,  setOverlayMessage]  = useState('');
  const [successOpen,     setSuccessOpen]     = useState(false);
  const [successAction,   setSuccessAction]   = useState('edit');

  // Floating save bar: fixed to the screen, lined up with the panel column.
  // (Portaled to <body>: the page wrapper is transformed, which would break position: fixed inside it.)
  // Same as the Attendance pages (useAttendanceCompactPage): on large screens the window itself does not
  // scroll, the cards inside do. Below 1200px the page scrolls normally.
  useEffect(() => {
    const mq = window.matchMedia('(min-width:1200px)');
    const prevHtml = document.documentElement.style.overflow;
    const prevBody = document.body.style.overflow;
    const apply = () => {
      const v = mq.matches ? 'hidden' : '';
      document.documentElement.style.overflow = v;
      document.body.style.overflow = v;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => {
      mq.removeEventListener('change', apply);
      document.documentElement.style.overflow = prevHtml;
      document.body.style.overflow = prevBody;
      if (!prevHtml) document.documentElement.style.removeProperty('overflow');
      if (!prevBody) document.body.style.removeProperty('overflow');
    };
  }, []);

  const mainColRef = useRef(null);
  const [barRect, setBarRect] = useState({ left: null, width: null, bottom: 64 });
  useEffect(() => {
    if (!editOpen) return undefined;
    const measure = () => {
      const el = mainColRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      // keep the bar above the app's fixed footer (measured, so a different footer height still works)
      const footer = document.querySelector('footer');
      const bottom = (footer ? footer.getBoundingClientRect().height : 52) + 12;
      setBarRect((prev) => (prev.left === r.left && prev.width === r.width && prev.bottom === bottom ? prev : { left: r.left, width: r.width, bottom }));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && mainColRef.current) ro.observe(mainColRef.current);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      if (ro) ro.disconnect();
    };
  }, [editOpen, activeSection]);

  const [childrenFD,  setChildrenFD]  = useState([]);
  const [collegesFD,  setCollegesFD]  = useState([]);
  const [graduatesFD, setGraduatesFD] = useState([]);
  const [eligFD,      setEligFD]      = useState([]);
  const [ldFD,        setLdFD]        = useState([]);
  const [oiFD,        setOiFD]        = useState([]);
  const [vocFD,       setVocFD]       = useState([]);
  const [weFD,        setWeFD]        = useState([]);
  const [vwFD,        setVwFD]        = useState([]);

  useEffect(() => {
    if (!sectionsLoading) {
      if (sections.children.length      > 0 && !childrenFD.length)  setChildrenFD(sections.children);
      if (sections.colleges.length      > 0 && !collegesFD.length)  setCollegesFD(sections.colleges);
      if (sections.graduates.length     > 0 && !graduatesFD.length) setGraduatesFD(sections.graduates);
      if (sections.eligibilities.length > 0 && !eligFD.length)      setEligFD(sections.eligibilities);
      if (sections.learningDevelopment.length > 0 && !ldFD.length)  setLdFD(sections.learningDevelopment);
      if (sections.otherInformation.length    > 0 && !oiFD.length)  setOiFD(sections.otherInformation);
      if (sections.vocational.length          > 0 && !vocFD.length) setVocFD(sections.vocational);
      if (sections.workExperiences.length     > 0 && !weFD.length)  setWeFD(sections.workExperiences);
    }
  }, [sections, sectionsLoading]);

  useEffect(() => {
    if (!employeeNumber) return;
    axios.get(`${API_BASE_URL}/VoluntaryRoute/voluntary-work`, getAuthHeaders())
      .then(res => setVwFD((res.data || []).filter(r => String(r.person_id) === String(employeeNumber))))
      .catch(err => console.error(err));
  }, [employeeNumber]);

  // ── Realtime refresh (Socket.IO) ─────────────────────────────────────────
  useEffect(() => {
    if (!socket || !connected) return;
    let debounceTimer = null;

    const shouldRefresh = (payload) => {
      const ids = [
        payload?.personID,
        payload?.personId,
        payload?.person_id,
        payload?.employeeNumber,
        payload?.employee_number,
      ]
        .filter((v) => v != null)
        .map((v) => String(v));

      if (!employeeNumber) return false;
      if (ids.length === 0) return true; // if backend didn't include a target, safest is refresh
      return ids.includes(String(employeeNumber));
    };

    const handler = (payload) => {
      if (!shouldRefresh(payload)) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        refreshPerson();
        refreshSections();
      }, 200);
    };

    // Keep aligned with section components' events
    const events = [
      'personalInfoChanged',
      'childrenTableChanged',
      'collegeTableChanged',
      'graduateChanged',
      'eligibilityChanged',
      'learningChanged',
      'otherInformationChanged',
      'vocationalChanged',
      'workExperienceTableChanged',
      'voluntaryWorkChanged',
    ];

    events.forEach((evt) => socket.on(evt, handler));
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      events.forEach((evt) => socket.off(evt, handler));
    };
  }, [socket, connected, employeeNumber, refreshPerson, refreshSections]);

  useEffect(() => {
    if (person && !Object.keys(formData).length) {
      const d = { ...person };
      if (person.birthDate) { const dt = new Date(person.birthDate); if (!isNaN(dt.getTime())) d.birthDate = dt.toISOString().split('T')[0]; }
      setFormData(d);
    }
  }, [person]);

  const { children, colleges, graduates, eligibilities, learningDevelopment: learningDev, otherInformation: otherInfo, vocational, workExperiences } = sections;

  const NAV = [
    { key:0,  label:'Personal Information', icon:PersonOutlineIcon,           title:'Personal Information',   subtitle:'Basic details, physical attributes, and civil status.' },
    { key:1,  label:'Government IDs',   icon:BadgeIcon,          title:'Government Identification', subtitle:'Official government identification numbers.' },
    { key:2,  label:'Contact & Address',icon:CallIcon,              title:'Contact & Address',      subtitle:'Contact details, permanent and residential address.' },
    { key:3,  label:'Family',           icon:GroupIcon,             title:'Family Background',      subtitle:'Spouse, father, and mother information.' },
    { key:4,  label:'Education',        icon:SchoolIcon,            title:'Education History',      subtitle:'Academic records, degrees earned.' },
    { key:5,  label:'Children',         icon:ChildCareIcon,         title:'Children',               subtitle:'Children information and date of birth.' },
    { key:6,  label:'Work Experience',  icon:WorkIcon,              title:'Work Experience',        subtitle:'Professional history and appointments.' },
    { key:7,  label:'Eligibility',      icon:FactCheckIcon,         title:'Eligibility',            subtitle:'Civil service examination results and ratings.' },
    { key:8,  label:'Voluntary Work',   icon:VolunteerActivismIcon, title:'Voluntary Work',         subtitle:'Involvement in civic/NGO/voluntary organizations.' },
    { key:9,  label:'Learning and Development',   icon:BookIcon,         title:'Learning and Development', subtitle:'Seminars | Interventions | Training programs attended.' },
    { key:10, label:'Other Information',       icon:InfoIcon,              title:'Other Information',      subtitle:'Special skills, distinctions, and associations.' },
  ];

  const notify     = (msg, sev = 'success') => setToast({ open: true, message: msg, severity: sev });
  const fmt        = (v) => { if (!v) return ''; const d = new Date(v); return isNaN(d.getTime()) ? v : d.toLocaleDateString('en-PH'); };
  const getAge     = (dob) => { if (!dob) return 'N/A'; const t = new Date(), b = new Date(dob); let a = t.getFullYear() - b.getFullYear(); const m = t.getMonth() - b.getMonth(); if (m < 0 || (m === 0 && t.getDate() < b.getDate())) a--; return a; };
  const fmtR       = (r) => { const n = parseFloat(r); return isNaN(n) ? 'N/A' : `${n}%`; };

  const eduCounts = [
    (person?.elementaryNameOfSchool ? 1 : 0) + (person?.secondaryNameOfSchool ? 1 : 0),
    colleges.length,
    graduates.length,
    vocational.length,
  ];

  const mk = (get, set) => ({
    change: (i, e) => { const u = [...get]; u[i] = { ...u[i], [e.target.name]: e.target.value }; set(u); },
    add:    (blank) => set([...get, { ...blank, person_id: employeeNumber }]),
    remove: (i) => { const u = [...get]; u.splice(i, 1); set(u); },
  });
  const childH  = mk(childrenFD,  setChildrenFD);
  const colH    = mk(collegesFD,  setCollegesFD);
  const gradH   = mk(graduatesFD, setGraduatesFD);
  const eligH   = mk(eligFD,      setEligFD);
  const ldH     = mk(ldFD,        setLdFD);
  const oiH     = mk(oiFD,        setOiFD);
  const vocH    = mk(vocFD,       setVocFD);
  const weH     = mk(weFD,        setWeFD);
  const vwH     = mk(vwFD,        setVwFD);

  const onFD = (e) => setFormData(p => ({ ...p, [e.target.name]: e.target.value }));

  const handleSave = async () => {
    try {
      setOverlayMessage('Saving profile…');
      await saveProfile({ personalInfo: formData, children: childrenFD, colleges: collegesFD, graduates: graduatesFD, eligibilities: eligFD, learningDevelopment: ldFD, otherInformation: oiFD, vocational: vocFD, workExperiences: weFD, voluntaryWork: vwFD });
      setEditOpen(false);
      setSuccessAction('edit');
      setSuccessOpen(true);
      notify('Profile updated successfully!');
      refreshPerson();
      refreshSections();
    } catch (err) { notify(err.message || 'Update failed', 'error'); }
    finally { setOverlayMessage(''); }
  };

  const cancelEdit = () => {
    setEditOpen(false);
    if (person) {
      const d = { ...person };
      if (person.birthDate) { const dt = new Date(person.birthDate); if (!isNaN(dt.getTime())) d.birthDate = dt.toISOString().split('T')[0]; }
      setFormData(d);
    }
    setChildrenFD(sections.children || []);
    setCollegesFD(sections.colleges || []);
    setGraduatesFD(sections.graduates || []);
    setEligFD(sections.eligibilities || []);
    setLdFD(sections.learningDevelopment || []);
    setOiFD(sections.otherInformation || []);
    setVocFD(sections.vocational || []);
    setWeFD(sections.workExperiences || []);
    if (employeeNumber) {
      axios.get(`${API_BASE_URL}/VoluntaryRoute/voluntary-work`, getAuthHeaders())
        .then((res) => setVwFD((res.data || []).filter((r) => String(r.person_id) === String(employeeNumber))))
        .catch((err) => console.error(err));
    }
  };

  const handlePicture = async (e) => {
    const file = e.target.files[0]; if (!file || !employeeNumber) return;
    if (!['image/jpeg','image/jpg','image/png','image/gif'].includes(file.type)) { notify('JPEG, PNG, or GIF only', 'error'); return; }
    if (file.size > 5 * 1024 * 1024) { notify('Max 5MB', 'error'); return; }
    const fd = new FormData(); fd.append('profile', file);
    try {
      setOverlayMessage('Uploading profile picture…');
      const ah = getAuthHeaders({ includeContentType: false });
      await axios.post(`${API_BASE_URL}/upload-profile-picture/${employeeNumber}`, fd, { headers: { ...ah.headers, 'Content-Type': 'multipart/form-data' }, timeout: 30000 });
      refreshPerson();
      setSuccessAction('edit');
      setSuccessOpen(true);
      window.dispatchEvent(new CustomEvent('profilePictureUpdated'));
      notify('Profile picture updated!');
    } catch (err) { notify(err.response?.data?.message || 'Upload failed', 'error'); }
    finally { setOverlayMessage(''); }
  };

  const handleRemovePic = async () => {
    if (!person?.id) return;
    try {
      setOverlayMessage('Removing profile picture…');
      await axios.delete(`${API_BASE_URL}/personalinfo/remove-profile-picture/${person.id}`, getAuthHeaders());
      refreshPerson();
      setSuccessAction('delete');
      setSuccessOpen(true);
      window.dispatchEvent(new CustomEvent('profilePictureUpdated'));
      notify('Picture removed.');
    }
    catch { notify('Failed to remove.', 'error'); }
    finally { setOverlayMessage(''); }
  };

  /* ── Field renderer ── */
  const FF = (field) => {
    if (field.type === 'select') return (
      <Box key={field.name}><FL>{field.label}</FL>
        <FormControl fullWidth size="small" sx={{ mb: 2 }}>
          <Select
            name={field.name}
            value={formData[field.name] || ''}
            onChange={onFD}
            disabled={field.disabled}
            sx={SELECT_SX}
          >
            <MuiMenuItem value=""><em style={{ color: '#9ca3af' }}>— Select —</em></MuiMenuItem>
            {(field.options || []).map(o => <MuiMenuItem key={o} value={o}>{o}</MuiMenuItem>)}
          </Select>
        </FormControl>
      </Box>
    );
    return (
      <Box key={field.name}><FL>{field.label}</FL>
        <TextField
          fullWidth size="small"
          sx={{ ...FX, mb: 2 }}
          name={field.name}
          value={formData[field.name] || ''}
          onChange={onFD}
          disabled={field.disabled}
          type={field.type || 'text'}
          InputLabelProps={field.type === 'date' ? { shrink: true } : {}}
        />
      </Box>
    );
  };

  /* ─────────────────────────────────────────────────────────────────────────
     VIEW CONTENT
  ───────────────────────────────────────────────────────────────────────── */
  const renderView = (idx) => {
    const anim = { animation: 'sectionIn 0.28s ease' };

    switch (idx) {
      case 0: return <Box sx={anim}><PersonalInfoView person={person} /></Box>;

      case 1: return <Box sx={{ ...anim, flex: 1, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ pt: 2.5, flex: 1, gridAutoRows: '1fr', display: 'grid', gap: '14px', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(2,minmax(0,1fr))', lg: 'repeat(3,minmax(0,1fr))' } }}>
          {GOV_IDS.map(({ key, ...g }) => (
            <GovIdCard key={key} {...g} value={person?.[key]} holder={fullName.toUpperCase()} onCopy={copyText} />
          ))}
        </Box>
      </Box>;

      case 2: return <Box sx={anim}>
        <Div label="Contact Information" />
        <Box sx={{
          bgcolor: TINT, borderRadius: '14px', overflow: 'hidden', display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(3, minmax(0,1fr))' },
          '& > *:not(:first-of-type)': { borderTop: { xs: `1px solid ${alpha(P, 0.12)}`, md: 'none' }, borderLeft: { xs: 'none', md: `1px solid ${alpha(P, 0.12)}` } },
        }}>
          <ContactCell icon={SmartphoneIcon} label="Mobile Number" value={person?.mobileNum} onCopy={copyText} />
          <ContactCell icon={CallIcon} label="Telephone" value={person?.telephone} onCopy={copyText} />
          <ContactCell icon={EmailIcon} label="Email Address" value={person?.emailAddress} onCopy={copyText} />
        </Box>
        <Div label="Addresses" />
        <Box sx={{ display: 'grid', gap: '16px', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'repeat(2,minmax(0,1fr))' } }}>
          <AddressCard title="Permanent Address" onCopy={copyText} fields={{
            house: person?.permanent_houseBlockLotNum, street: person?.permanent_streetName,
            subdivision: person?.permanent_subdivisionOrVillage, barangay: person?.permanent_barangay,
            city: person?.permanent_cityOrMunicipality, province: person?.permanent_provinceName, zip: person?.permanent_zipcode,
          }} />
          <AddressCard title="Residential Address" onCopy={copyText} fields={{
            house: person?.residential_houseBlockLotNum, street: person?.residential_streetName,
            subdivision: person?.residential_subdivisionOrVillage, barangay: person?.residential_barangayName,
            city: person?.residential_cityOrMunicipality, province: person?.residential_provinceName, zip: person?.residential_zipcode,
          }} />
        </Box>
      </Box>;

      case 3: {
        const nm = (...parts) => parts.filter(Boolean).join(' ');
        return <Box sx={{ ...anim, pt: 2.5 }}>
          <Box sx={{ border: `1px solid ${BD}`, borderRadius: '14px', overflow: 'hidden', bgcolor: '#fff' }}>
            <FamilyRow label="Spouse" first>
              <FamilyName name={nm(person?.spouseFirstName, person?.spouseMiddleName, person?.spouseLastName, person?.spouseNameExtension)} />
              <Box sx={{ mt: 1.5, pt: 1.5, borderTop: `1px solid ${BD}`, display: 'grid', gap: '14px 16px', gridTemplateColumns: { xs: 'minmax(0,1fr)', sm: 'repeat(3, minmax(0,1fr))' } }}>
                <FamilyField label="Occupation" value={person?.spouseOccupation} />
                <FamilyField label="Employer/Business" value={person?.spouseEmployerBusinessName} />
                <FamilyField label="Business Address" value={person?.spouseBusinessAddress} />
                <FamilyField label="Telephone" value={person?.spouseTelephone} onCopy={copyText} />
              </Box>
            </FamilyRow>
            <FamilyRow label="Father">
              <FamilyName name={nm(person?.fatherFirstName, person?.fatherMiddleName, person?.fatherLastName, person?.fatherNameExtension)} />
            </FamilyRow>
            <FamilyRow label="Mother" sub="Maiden name">
              <FamilyName name={nm(person?.motherMaidenFirstName, person?.motherMaidenMiddleName, person?.motherMaidenLastName)} />
            </FamilyRow>
          </Box>
        </Box>;
      }

      case 4: return <Box sx={anim}>
        <EduSubTabs value={eduTab} onChange={setEduTab} counts={eduCounts} />
        {eduTab === 0 && <EduLevels person={person} />}
        {eduTab === 1 && (colleges.length > 0
          ? <EduLevelList levels={colleges.map((c, i) => ({ label: colleges.length > 1 ? `College ${i + 1}` : 'College', school: c.collegeNameOfSchool, degree: c.collegeDegree, from: c.collegePeriodFrom, to: c.collegePeriodTo, highest: c.collegeHighestAttained, year: c.collegeYearGraduated, honors: c.collegeScholarshipAcademicHonorsReceived }))} />
          : <EmptyState text="No college records" />)}
        {eduTab === 2 && (graduates.length > 0
          ? <EduLevelList levels={graduates.map((g, i) => ({ label: graduates.length > 1 ? `Graduate ${i + 1}` : 'Graduate', school: g.graduateNameOfSchool, degree: g.graduateDegree, from: g.graduatePeriodFrom, to: g.graduatePeriodTo, highest: g.graduateHighestLevel ?? g.graduateHighestAttained, year: g.graduateYearGraduated, honors: g.graduateScholarshipAcademicHonorsReceived }))} />
          : <EmptyState text="No graduate studies records" />)}
        {eduTab === 3 && (vocational.length > 0
          ? <EduLevelList levels={vocational.map((v, i) => ({ label: vocational.length > 1 ? `Vocational ${i + 1}` : 'Vocational', school: v.vocationalNameOfSchool, degree: v.vocationalDegree, from: v.vocationalPeriodFrom, to: v.vocationalPeriodTo, highest: v.vocationalHighestAttained, year: v.vocationalYearGraduated, honors: v.vocationalScholarshipAcademicHonorsReceived }))} />
          : <EmptyState text="No vocational records" />)}
      </Box>;

      case 5: return <Box sx={anim}><ChildrenView kids={children} /></Box>;

      case 6: return <Box sx={anim}><WorkExperienceView items={workExperiences} /></Box>;

      case 7: return <Box sx={anim}><EligibilityView items={eligibilities} /></Box>;

      case 8: return <Box sx={anim}><VoluntaryView items={vwFD} /></Box>;

      case 9: return <Box sx={anim}><LearningView items={learningDev} /></Box>;

      case 10: return <Box sx={anim}><OtherInfoView items={otherInfo} /></Box>;

      default: return null;
    }
  };

  /* ─────────────────────────────────────────────────────────────────────────
     EDIT FORM CONTENT
  ───────────────────────────────────────────────────────────────────────── */
  const renderEdit = () => {
    if (activeSection === 0) {
      const grp = (title, items) => (
        <Box key={title}>
          <Div label={title} />
          <Grid container spacing={2}>
            {items.map(([f, md]) => <Grid item xs={12} sm={6} md={md} key={f.name}>{FF(f)}</Grid>)}
          </Grid>
        </Box>
      );
      return <Box>
        {grp('Name', [[{ label:'First Name', name:'firstName' }, 3], [{ label:'Middle Name', name:'middleName' }, 3], [{ label:'Last Name', name:'lastName' }, 3], [{ label:'Name Extension', name:'nameExtension' }, 3]])}
        {grp('Birth and Identity', [[{ label:'Date of Birth', name:'birthDate', type:'date' }, 4], [{ label:'Place of Birth', name:'placeOfBirth' }, 4], [{ label:'Sex', name:'sex', type:'select', options:['Male','Female'] }, 4], [{ label:'Civil Status', name:'civilStatus', type:'select', options:['Single','Married','Widowed','Separated','Divorced','Annulled'] }, 6], [{ label:'Citizenship', name:'citizenship' }, 6]])}
        {grp('Physical Details', [[{ label:'Height (cm)', name:'heightCm' }, 4], [{ label:'Weight (kg)', name:'weightKg' }, 4], [{ label:'Blood Type', name:'bloodType', type:'select', options:['A+','A-','B+','B-','AB+','AB-','O+','O-'] }, 4]])}
      </Box>;
    }

    /* ── Government IDs — read-only with notice ── */
    if (activeSection === 1) return <Box>
      <GovIdNotice />
      <Grid container spacing={2.5}>
{[
  { label:'GSIS Number',           name:'gsisNum'           },
  { label:'Pag-IBIG Number',       name:'pagibigNum'        },
  { label:'PhilHealth Number',     name:'philhealthNum'     },
  { label:'SSS Number',            name:'sssNum'            },
  { label:'TIN Number',            name:'tinNum'            },
  { label:'Agency Employee Number',name:'agencyEmployeeNum' },
].map(f => (
  <Grid item xs={12} sm={6} key={f.name}>
    <Box><FL>{f.label}</FL>
      <TextField
        fullWidth size="small"
        sx={{ ...FX, mb: 2,
          '& .MuiOutlinedInput-root.Mui-disabled': {
            bgcolor: SUBTLE,
            '& fieldset': { borderColor: BD },
            '& .MuiInputBase-input': {
              color: MUTED,
              WebkitTextFillColor: MUTED,
              cursor: 'not-allowed',
            },
          },
        }}
        name={f.name}
        value={formData[f.name] || ''}
        disabled
        InputProps={{
          endAdornment: (
            <InputAdornment position="end">
              <LockIcon sx={{ fontSize: 13, color: alpha(TXT, 0.18) }} />
            </InputAdornment>
          ),
        }}
      />
    </Box>
  </Grid>
))}
      </Grid>
    </Box>;

    if (activeSection === 2) return <Box>
      <Div label="Contact" />
      <Grid container spacing={2.5} sx={{ mb: 1 }}>
        {[{ label:'Telephone', name:'telephone' }, { label:'Mobile Number', name:'mobileNum' }, { label:'Email Address', name:'emailAddress' }]
          .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
      </Grid>
      <Div label="Permanent Address" />
      <Grid container spacing={2.5} sx={{ mb: 1 }}>
        {[{ label:'House/Block/Lot No.', name:'permanent_houseBlockLotNum' }, { label:'Street', name:'permanent_streetName' }, { label:'Subdivision/Village', name:'permanent_subdivisionOrVillage' }, { label:'Barangay', name:'permanent_barangay' }, { label:'City/Municipality', name:'permanent_cityOrMunicipality' }, { label:'Province', name:'permanent_provinceName' }, { label:'Zip Code', name:'permanent_zipcode' }]
          .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
      </Grid>
      <Div label="Residential Address" />
      <Grid container spacing={2.5}>
        {[{ label:'House/Block/Lot No.', name:'residential_houseBlockLotNum' }, { label:'Street', name:'residential_streetName' }, { label:'Subdivision/Village', name:'residential_subdivisionOrVillage' }, { label:'Barangay', name:'residential_barangayName' }, { label:'City/Municipality', name:'residential_cityOrMunicipality' }, { label:'Province', name:'residential_provinceName' }, { label:'Zip Code', name:'residential_zipcode' }]
          .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
      </Grid>
    </Box>;

    if (activeSection === 3) return <Box>
      <Div label="Spouse" />
      <Grid container spacing={2.5} sx={{ mb: 1 }}>
        {[{ label:'Last Name', name:'spouseLastName' }, { label:'First Name', name:'spouseFirstName' }, { label:'Middle Name', name:'spouseMiddleName' }, { label:'Name Extension', name:'spouseNameExtension' }, { label:'Occupation', name:'spouseOccupation' }, { label:'Employer/Business Name', name:'spouseEmployerBusinessName' }, { label:'Business Address', name:'spouseBusinessAddress' }, { label:'Telephone No.', name:'spouseTelephone' }]
          .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
      </Grid>
      <Div label="Father" />
      <Grid container spacing={2.5} sx={{ mb: 1 }}>
        {[{ label:'Last Name', name:'fatherLastName' }, { label:'First Name', name:'fatherFirstName' }, { label:'Middle Name', name:'fatherMiddleName' }, { label:'Name Extension', name:'fatherNameExtension' }]
          .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
      </Grid>
      <Div label="Mother (Maiden Name)" />
      <Grid container spacing={2.5}>
        {[{ label:'Maiden Last Name', name:'motherMaidenLastName' }, { label:'Maiden First Name', name:'motherMaidenFirstName' }, { label:'Maiden Middle Name', name:'motherMaidenMiddleName' }]
          .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
      </Grid>
    </Box>;

    if (activeSection === 4) return <Box>
      <EduSubTabs value={eduTab} onChange={setEduTab} counts={eduCounts} />
      {eduTab === 0 && <Box>
        <Div label="Elementary" />
        <Grid container spacing={2.5} sx={{ mb: 1 }}>
          {[{ label:'School Name', name:'elementaryNameOfSchool' }, { label:'Degree/Course', name:'elementaryDegree' }, { label:'Period From', name:'elementaryPeriodFrom' }, { label:'Period To', name:'elementaryPeriodTo' }, { label:'Highest Level/Units Earned', name:'elementaryHighestAttained' }, { label:'Year Graduated', name:'elementaryYearGraduated' }, { label:'Honors Received', name:'elementaryScholarshipAcademicHonorsReceived' }]
            .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
        </Grid>
        <Div label="Secondary" />
        <Grid container spacing={2.5}>
          {[{ label:'School Name', name:'secondaryNameOfSchool' }, { label:'Degree/Course', name:'secondaryDegree' }, { label:'Period From', name:'secondaryPeriodFrom' }, { label:'Period To', name:'secondaryPeriodTo' }, { label:'Highest Level/Units Earned', name:'secondaryHighestAttained' }, { label:'Year Graduated', name:'secondaryYearGraduated' }, { label:'Honors Received', name:'secondaryScholarshipAcademicHonorsReceived' }]
            .map(f => <Grid item xs={12} sm={6} key={f.name}>{FF(f)}</Grid>)}
        </Grid>
      </Box>}
      {eduTab === 1 && <RepBlock title="College" items={collegesFD} onAdd={() => colH.add({ collegeNameOfSchool:'', collegeDegree:'', collegePeriodFrom:'', collegePeriodTo:'', collegeHighestAttained:'', collegeYearGraduated:'', collegeScholarshipAcademicHonorsReceived:'' })} onRemove={i => colH.remove(i)} addLabel="Add College">
        {(c, i) => <>
          <Grid item xs={12}><FL>School Name</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="collegeNameOfSchool" value={c.collegeNameOfSchool || ''} onChange={e => colH.change(i, e)} /></Grid>
          <Grid item xs={12}><FL>Degree/Course</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="collegeDegree" value={c.collegeDegree || ''} onChange={e => colH.change(i, e)} /></Grid>
          {[['Period From','collegePeriodFrom'],['Period To','collegePeriodTo'],['Highest Level','collegeHighestAttained'],['Year Graduated','collegeYearGraduated']].map(([l,n]) => <Grid item xs={12} sm={6} key={n}><FL>{l}</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name={n} value={c[n] || ''} onChange={e => colH.change(i, e)} /></Grid>)}
          <Grid item xs={12}><FL>Honors Received</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="collegeScholarshipAcademicHonorsReceived" value={c.collegeScholarshipAcademicHonorsReceived || ''} onChange={e => colH.change(i, e)} /></Grid>
        </>}
      </RepBlock>}
      {eduTab === 2 && <RepBlock title="Graduate Studies" items={graduatesFD} onAdd={() => gradH.add({ graduateNameOfSchool:'', graduateDegree:'', graduatePeriodFrom:'', graduatePeriodTo:'', graduateHighestLevel:'', graduateYearGraduated:'', graduateScholarshipAcademicHonorsReceived:'' })} onRemove={i => gradH.remove(i)} addLabel="Add Graduate Studies">
        {(g, i) => <>
          <Grid item xs={12}><FL>School Name</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="graduateNameOfSchool" value={g.graduateNameOfSchool || ''} onChange={e => gradH.change(i, e)} /></Grid>
          <Grid item xs={12}><FL>Degree/Course</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="graduateDegree" value={g.graduateDegree || ''} onChange={e => gradH.change(i, e)} /></Grid>
          {[['Period From','graduatePeriodFrom'],['Period To','graduatePeriodTo'],['Highest Level','graduateHighestLevel'],['Year Graduated','graduateYearGraduated']].map(([l,n]) => <Grid item xs={12} sm={6} key={n}><FL>{l}</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name={n} value={g[n] || ''} onChange={e => gradH.change(i, e)} /></Grid>)}
          <Grid item xs={12}><FL>Honors Received</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="graduateScholarshipAcademicHonorsReceived" value={g.graduateScholarshipAcademicHonorsReceived || ''} onChange={e => gradH.change(i, e)} /></Grid>
        </>}
      </RepBlock>}
      {eduTab === 3 && <RepBlock title="Vocational" items={vocFD} onAdd={() => vocH.add({ vocationalNameOfSchool:'', vocationalDegree:'', vocationalPeriodFrom:'', vocationalPeriodTo:'', vocationalHighestAttained:'', vocationalYearGraduated:'', vocationalScholarshipAcademicHonorsReceived:'' })} onRemove={i => vocH.remove(i)} addLabel="Add Vocational">
        {(v, i) => <>
          <Grid item xs={12}><FL>School Name</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="vocationalNameOfSchool" value={v.vocationalNameOfSchool || ''} onChange={e => vocH.change(i, e)} /></Grid>
          <Grid item xs={12}><FL>Degree/Course</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="vocationalDegree" value={v.vocationalDegree || ''} onChange={e => vocH.change(i, e)} /></Grid>
          {[['Period From','vocationalPeriodFrom'],['Period To','vocationalPeriodTo'],['Highest Level','vocationalHighestAttained'],['Year Graduated','vocationalYearGraduated']].map(([l,n]) => <Grid item xs={12} sm={6} key={n}><FL>{l}</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name={n} value={v[n] || ''} onChange={e => vocH.change(i, e)} /></Grid>)}
          <Grid item xs={12}><FL>Honors Received</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="vocationalScholarshipAcademicHonorsReceived" value={v.vocationalScholarshipAcademicHonorsReceived || ''} onChange={e => vocH.change(i, e)} /></Grid>
        </>}
      </RepBlock>}
    </Box>;

    if (activeSection === 5) return <RepBlock title="Child" items={childrenFD} onAdd={() => childH.add({ childrenFirstName:'', childrenMiddleName:'', childrenLastName:'', childrenNameExtension:'', dateOfBirth:'' })} onRemove={i => childH.remove(i)} addLabel="Add Child">
      {(c, i) => <>
        {[['First Name','childrenFirstName'],['Middle Name','childrenMiddleName'],['Last Name','childrenLastName'],['Name Extension','childrenNameExtension']].map(([l,n]) => <Grid item xs={12} sm={6} key={n}><FL>{l}</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name={n} value={c[n] || ''} onChange={e => childH.change(i, e)} /></Grid>)}
        <Grid item xs={12} sm={6}><FL>Date of Birth</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="dateOfBirth" type="date" value={c.dateOfBirth || ''} onChange={e => childH.change(i, e)} InputLabelProps={{ shrink: true }} /></Grid>
      </>}
    </RepBlock>;

    if (activeSection === 6) return <RepBlock title="Work Experience" items={weFD} onAdd={() => weH.add({ workDateFrom:'', workDateTo:'', workPositionTitle:'', workCompany:'', workMonthlySalary:'', SalaryJobOrPayGrade:'', StatusOfAppointment:'', isGovtService:'No' })} onRemove={i => weH.remove(i)} addLabel="Add Work Experience">
      {(w, i) => <>
        <Grid item xs={12} sm={6}><FL>Date From</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="workDateFrom" type="date" value={w.workDateFrom || ''} onChange={e => weH.change(i, e)} InputLabelProps={{ shrink: true }} /></Grid>
        <Grid item xs={12} sm={6}><FL>Date To</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="workDateTo" type="date" value={w.workDateTo || ''} onChange={e => weH.change(i, e)} InputLabelProps={{ shrink: true }} /></Grid>
        <Grid item xs={12}><FL>Position Title</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="workPositionTitle" value={w.workPositionTitle || ''} onChange={e => weH.change(i, e)} /></Grid>
        <Grid item xs={12}><FL>Department / Agency / Company</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="workCompany" value={w.workCompany || ''} onChange={e => weH.change(i, e)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Monthly Salary</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="workMonthlySalary" value={w.workMonthlySalary || ''} onChange={e => weH.change(i, e)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Salary/Job/Pay Grade</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="SalaryJobOrPayGrade" value={w.SalaryJobOrPayGrade || ''} onChange={e => weH.change(i, e)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Status of Appointment</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="StatusOfAppointment" value={w.StatusOfAppointment || ''} onChange={e => weH.change(i, e)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Government Service</FL>
          <FormControl fullWidth size="small" sx={{ mb: 1 }}>
            <Select name="isGovtService" value={w.isGovtService || 'No'} onChange={e => weH.change(i, e)} sx={SELECT_SX}>
              <MuiMenuItem value="Yes">Yes</MuiMenuItem><MuiMenuItem value="No">No</MuiMenuItem>
            </Select>
          </FormControl>
        </Grid>
      </>}
    </RepBlock>;

    if (activeSection === 7) return <RepBlock title="Eligibility" items={eligFD} onAdd={() => eligH.add({ eligibilityName:'', eligibilityRating:'', eligibilityDateOfExam:'', eligibilityPlaceOfExam:'', licenseNumber:'', DateOfValidity:'' })} onRemove={i => eligH.remove(i)} addLabel="Add Eligibility">
      {(e, i) => <>
        <Grid item xs={12}><FL>Career Service / Eligibility Name</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="eligibilityName" value={e.eligibilityName || ''} onChange={ev => eligH.change(i, ev)} /></Grid>
        <Grid item xs={12}><PctInput label="Rating (if applicable)" value={e.eligibilityRating || ''} onChange={v => eligH.change(i, { target: { name: 'eligibilityRating', value: v } })} /></Grid>
        <Grid item xs={12} sm={6}><FL>Date of Exam</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="eligibilityDateOfExam" type="date" value={e.eligibilityDateOfExam || ''} onChange={ev => eligH.change(i, ev)} InputLabelProps={{ shrink: true }} /></Grid>
        <Grid item xs={12} sm={6}><FL>Place of Exam</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="eligibilityPlaceOfExam" value={e.eligibilityPlaceOfExam || ''} onChange={ev => eligH.change(i, ev)} /></Grid>
        <Grid item xs={12} sm={6}><FL>License Number</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="licenseNumber" value={e.licenseNumber || ''} onChange={ev => eligH.change(i, ev)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Date of Validity</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="DateOfValidity" type="date" value={e.DateOfValidity || ''} onChange={ev => eligH.change(i, ev)} InputLabelProps={{ shrink: true }} /></Grid>
      </>}
    </RepBlock>;

    if (activeSection === 8) return <RepBlock title="Voluntary Work" items={vwFD} onAdd={() => vwH.add({ nameAndAddress:'', dateFrom:'', dateTo:'', numberOfHours:'', natureOfWork:'' })} onRemove={i => vwH.remove(i)} addLabel="Add Voluntary Work">
      {(vw, i) => <>
        <Grid item xs={12}><FL>Name & Address of Organization</FL><TextField fullWidth sx={{ ...MFX, mb: 1 }} name="nameAndAddress" value={vw.nameAndAddress || ''} onChange={e => vwH.change(i, e)} multiline rows={2} /></Grid>
        <Grid item xs={12} sm={6}><FL>Date From</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="dateFrom" type="date" value={vw.dateFrom || ''} onChange={e => vwH.change(i, e)} InputLabelProps={{ shrink: true }} /></Grid>
        <Grid item xs={12} sm={6}><FL>Date To</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="dateTo" type="date" value={vw.dateTo || ''} onChange={e => vwH.change(i, e)} InputLabelProps={{ shrink: true }} /></Grid>
        <Grid item xs={12} sm={6}><FL>Number of Hours</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="numberOfHours" value={vw.numberOfHours || ''} onChange={e => vwH.change(i, e)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Position / Nature of Work</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="natureOfWork" value={vw.natureOfWork || ''} onChange={e => vwH.change(i, e)} /></Grid>
      </>}
    </RepBlock>;

    if (activeSection === 9) return <RepBlock title="Training Program" items={ldFD} onAdd={() => ldH.add({ titleOfProgram:'', dateFrom:'', dateTo:'', numberOfHours:'', typeOfLearningDevelopment:'', conductedSponsored:'' })} onRemove={i => ldH.remove(i)} addLabel="Add Training Program">
      {(l, i) => <>
        <Grid item xs={12}><FL>Title of Program</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="titleOfProgram" value={l.titleOfProgram || ''} onChange={e => ldH.change(i, e)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Date From</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="dateFrom" type="date" value={l.dateFrom || ''} onChange={e => ldH.change(i, e)} InputLabelProps={{ shrink: true }} /></Grid>
        <Grid item xs={12} sm={6}><FL>Date To</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="dateTo" type="date" value={l.dateTo || ''} onChange={e => ldH.change(i, e)} InputLabelProps={{ shrink: true }} /></Grid>
        <Grid item xs={12} sm={6}><FL>Number of Hours</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="numberOfHours" value={l.numberOfHours || ''} onChange={e => ldH.change(i, e)} /></Grid>
        <Grid item xs={12} sm={6}><FL>Type of L&D</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="typeOfLearningDevelopment" value={l.typeOfLearningDevelopment || ''} onChange={e => ldH.change(i, e)} /></Grid>
        <Grid item xs={12}><FL>Conducted / Sponsored By</FL><TextField fullWidth size="small" sx={{ ...FX, mb: 1 }} name="conductedSponsored" value={l.conductedSponsored || ''} onChange={e => ldH.change(i, e)} /></Grid>
      </>}
    </RepBlock>;

    if (activeSection === 10) return <RepBlock title="Entry" items={oiFD} onAdd={() => oiH.add({ specialSkills:'', nonAcademicDistinctions:'', membershipInAssociation:'' })} onRemove={i => oiH.remove(i)} addLabel="Add Other Information">
      {(info, i) => <>
        <Grid item xs={12}><FL>Special Skills and Hobbies</FL><TextField fullWidth sx={{ ...MFX, mb: 1 }} name="specialSkills" value={info.specialSkills || ''} onChange={e => oiH.change(i, e)} multiline rows={2} /></Grid>
        <Grid item xs={12}><FL>Non-Academic Distinctions / Recognition</FL><TextField fullWidth sx={{ ...MFX, mb: 1 }} name="nonAcademicDistinctions" value={info.nonAcademicDistinctions || ''} onChange={e => oiH.change(i, e)} multiline rows={2} /></Grid>
        <Grid item xs={12}><FL>Membership in Association / Organization</FL><TextField fullWidth sx={{ ...MFX, mb: 1 }} name="membershipInAssociation" value={info.membershipInAssociation || ''} onChange={e => oiH.change(i, e)} multiline rows={2} /></Grid>
      </>}
    </RepBlock>;

    return null;
  };

  /* ─────────────────────────────────────────────────────────────────────────
     LOADING GATE
  ───────────────────────────────────────────────────────────────────────── */
  if (loading || sectionsLoading) return <ProfileWireframe />;

  const currentNav = NAV[activeSection] || NAV[0];
  // FIRST + middle initial + LAST (+ extension), all caps - e.g. "DHANI I. SAN JOSE"
  const middleInitial = String(person?.middleName || '').trim().charAt(0);
  const fullName   = person
    ? [person.firstName, middleInitial && `${middleInitial.toUpperCase()}.`, person.lastName, person.nameExtension]
      .map((part) => String(part || '').trim()).filter(Boolean).join(' ').toUpperCase()
    : 'EMPLOYEE PROFILE';
  const profileSrc = profilePicture ? `${API_BASE_URL}${profilePicture}?t=${Date.now()}` : undefined;

  const copyText = (text) => {
    if (!text) return;
    (navigator.clipboard ? navigator.clipboard.writeText(String(text)) : Promise.reject())
      .then(() => notify('Copied to clipboard.'))
      .catch(() => notify('Copy is not available here.', 'error'));
  };
  const initials = `${(person?.firstName || '')[0] || ''}${(person?.lastName || '')[0] || ''}`.toUpperCase();
  const personalComplete = ['firstName', 'lastName', 'birthDate', 'placeOfBirth', 'sex', 'civilStatus', 'citizenship', 'heightCm', 'weightKg', 'bloodType']
    .every((k) => String(person?.[k] ?? '').trim());
  const sectionPill = editOpen ? (
    <Box sx={{ fontSize: '0.78rem', fontWeight: 600, px: 1.75, py: 0.6, borderRadius: '999px', whiteSpace: 'nowrap', bgcolor: alpha(P, 0.1), color: P }}>Editing</Box>
  ) : activeSection === 0 && (
    <Box sx={{
      fontSize: '0.78rem', fontWeight: 600, px: 1.75, py: 0.6, borderRadius: '999px', whiteSpace: 'nowrap',
      bgcolor: personalComplete ? '#e1f3e8' : '#fbe9e7', color: personalComplete ? '#14703f' : '#b3261e',
    }}>
      {personalComplete ? 'Complete' : 'Incomplete'}
    </Box>
  );
  const heroIconBtn = {
    width: 20, height: 20, p: 0, color: 'rgba(255,255,255,0.75)', borderRadius: '8px',
    '&:hover': { bgcolor: 'rgba(255,255,255,0.16)', color: '#fff' },
  };

  /* ─────────────────────────────────────────────────────────────────────────
     MAIN RENDER
  ───────────────────────────────────────────────────────────────────────── */
  return (
    <Box sx={{ bgcolor: PAGE_BG }}>
      <style>{GLOBAL_CSS}</style>

      <LoadingOverlay
        open={saving || Boolean(overlayMessage)}
        message={overlayMessage || 'Saving profile…'}
      />
      <SuccessfulOverlay
        open={successOpen}
        action={successAction}
        onClose={() => setSuccessOpen(false)}
      />

      <Box sx={{ ...ATTENDANCE_COMPACT_PAGE_SX, boxSizing: 'content-box' }}>

        {/* ══ HERO ═══════════════════════════════════════════════════════════ */}
        <Box component="section" aria-label="Employee summary" sx={{
          position: 'relative', overflow: 'hidden', color: '#fff', borderRadius: '14px',
          px: { xs: 2, md: 2.5 }, py: { xs: 1.5, md: 1.5 },
          background: `linear-gradient(120deg, ${HERO_A}, ${P} 55%, ${HERO_B})`,
          boxShadow: `0 8px 22px ${alpha(P_DARK, 0.26)}`, mb: 1.5,
          display: 'grid', alignItems: 'center',
          gridTemplateColumns: { xs: 'auto minmax(0,1fr)', md: 'auto minmax(0,1fr) auto' },
          gap: { xs: 1.5, md: 2 },
        }}>
          <Box sx={{ position: 'relative' }}>
            <Avatar src={profileSrc} onClick={() => profilePicture && setImageZoomOpen(true)}
              sx={{
                width: { xs: 48, md: 56 }, height: { xs: 48, md: 56 }, fontWeight: 600, fontSize: { xs: 16, md: 20 }, letterSpacing: '0.03em',
                bgcolor: 'rgba(255,255,255,0.14)', color: '#fff', border: '2px solid rgba(255,255,255,0.55)',
                cursor: profilePicture ? 'pointer' : 'default',
              }}>
              {initials || <PersonIcon sx={{ fontSize: 38 }} />}
            </Avatar>
            <input accept="image/*" id="pic-hero" type="file" style={{ display: 'none' }} onChange={handlePicture} />
          </Box>

          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.6rem', fontWeight: 500, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.72)' }}>Employee Profile</Typography>
            <Typography component="h1" sx={{ fontWeight: 700, fontSize: { xs: '1.05rem', md: '1.25rem' }, lineHeight: 1.2, mt: 0 }}>{fullName}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '0 10px', mt: 0.25, alignItems: 'center', fontSize: '0.7rem', color: 'rgba(255,255,255,0.88)' }}>
              {person?.agencyEmployeeNum && (
                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
                  <span>#{person.agencyEmployeeNum}</span>
                  <IconButton size="small" aria-label="Copy employee number" onClick={() => copyText(person.agencyEmployeeNum)} sx={heroIconBtn}><ContentCopyIcon sx={{ fontSize: 11 }} /></IconButton>
                </Box>
              )}
              {person?.emailAddress && (
                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25, minWidth: 0 }}>
                  <span style={{ overflowWrap: 'anywhere' }}>{person.emailAddress}</span>
                  <IconButton size="small" aria-label="Copy email address" onClick={() => copyText(person.emailAddress)} sx={heroIconBtn}><ContentCopyIcon sx={{ fontSize: 11 }} /></IconButton>
                </Box>
              )}
            </Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.75 }}>
              {[person?.civilStatus, person?.bloodType && `Blood Type ${person.bloodType}`, person?.citizenship].filter(Boolean).map((t) => (
                <Box key={t} sx={{ bgcolor: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: '999px', px: 1.1, py: '1px', fontSize: '0.62rem', fontWeight: 500 }}>{t}</Box>
              ))}
            </Box>
          </Box>

          <Box sx={{ gridColumn: { xs: '1 / -1', md: 'auto' }, display: 'flex', alignItems: 'center', gap: 1 }}>
            <Button component="label" htmlFor="pic-hero" size="small" startIcon={<CloudUploadIcon sx={{ fontSize: 14 }} />}
              sx={{ height: 30, px: 1.25, borderRadius: '8px', textTransform: 'none', fontWeight: 600, fontSize: '0.72rem', color: '#fff', border: '1px solid rgba(255,255,255,0.3)', '&:hover': { bgcolor: 'rgba(255,255,255,0.14)' } }}>
              Upload Photo
            </Button>
            {editOpen && profilePicture && (
              <Button size="small" onClick={handleRemovePic} startIcon={<DeleteIcon sx={{ fontSize: 13 }} />}
                sx={{ height: 30, px: 1.25, borderRadius: '8px', textTransform: 'none', fontWeight: 600, fontSize: '0.7rem', color: '#fff', border: '1px solid rgba(255,255,255,0.3)', '&:hover': { bgcolor: 'rgba(255,255,255,0.14)' } }}>
                Remove photo
              </Button>
            )}
            <Tooltip title="Refresh data">
              <IconButton aria-label="Refresh data" onClick={() => { refreshPerson(); refreshSections(); }}
                sx={{ width: 30, height: 30, borderRadius: '8px', color: '#fff', border: '1px solid rgba(255,255,255,0.3)', '&:hover': { bgcolor: 'rgba(255,255,255,0.14)' } }}>
                <RefreshIcon sx={{ fontSize: 15 }} />
              </IconButton>
            </Tooltip>
            <Button disableElevation disabled={editOpen} onClick={() => setEditOpen(true)} startIcon={<EditIcon sx={{ fontSize: 13 }} />}
              sx={{ height: 30, px: 1.5, borderRadius: '8px', textTransform: 'none', fontWeight: 600, fontSize: '0.72rem', bgcolor: '#fff', color: HERO_A, boxShadow: '0 6px 18px rgba(0,0,0,0.18)', flex: { xs: 1, md: 'none' }, '&:hover': { bgcolor: '#f5eaea' }, '&.Mui-disabled': { bgcolor: 'rgba(255,255,255,0.55)', color: P } }}>
              {editOpen ? 'Editing…' : 'Edit Profile'}
            </Button>
          </Box>
        </Box>

        {/* ══ PANEL + SECTION MENU ═══════════════════════════════════════════ */}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0,1fr)', md: 'minmax(0,1fr) 232px' }, gap: { xs: 1.5, md: 2 }, alignItems: 'stretch' }}>
          <Box component="main" ref={mainColRef} sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 290px)' } }}>
            <Box component="section" key={activeSection} sx={{
              flex: 1, minWidth: 0, minHeight: { lg: 0 }, overflow: { lg: 'hidden' }, bgcolor: PANEL, border: `1px solid ${BD}`, borderRadius: '16px', boxShadow: SHADOW,
              px: { xs: 2, md: 3 }, pt: { xs: 2.25, md: 2.5 }, pb: { xs: 2.5, lg: 0 },
              display: 'flex', flexDirection: 'column', animation: 'sectionIn 0.28s ease',
            }}>
              <SectionHeader icon={currentNav.icon} title={currentNav.title} subtitle={currentNav.subtitle} action={sectionPill || null} />
              <Box sx={{
            pt: 0.5, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column',
            overflowY: { lg: 'auto' }, overflowX: 'hidden', pr: { lg: 0.5 }, pb: { xs: editOpen ? 11 : 0, lg: editOpen ? 11 : 3 },
            '&::-webkit-scrollbar': { width: 6 }, '&::-webkit-scrollbar-track': { background: 'transparent' },
            '&::-webkit-scrollbar-thumb': { background: alpha(P, 0.25), borderRadius: 4, '&:hover': { background: alpha(P, 0.45) } },
          }}>{editOpen ? renderEdit() : renderView(activeSection)}</Box>
            </Box>
            {editOpen && createPortal(
              <Box sx={{ position: 'fixed', left: barRect.left ?? 16, width: barRect.width ?? 'calc(100vw - 32px)', bottom: barRect.bottom, zIndex: 1250 }}>
                <Box sx={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px 12px',
                  bgcolor: PANEL, border: `1.5px solid ${P}`, borderRadius: '14px', pl: 2.5, pr: 1.5, py: 1.25,
                  boxShadow: `0 10px 28px ${alpha(P_DARK, 0.24)}`,
                }}>
                  <Box>
                    <Typography sx={{ fontWeight: 600, fontSize: '0.85rem', color: TXT }}>Editing {currentNav.title.toLowerCase()}</Typography>
                    <Typography sx={{ fontSize: '0.72rem', color: MUTED }}>Make your changes, then save. All information added here will show in your PDS.</Typography>
                  </Box>
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    <Btn outline sm onClick={cancelEdit}>Cancel</Btn>
                    <Btn sm onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Btn>
                  </Box>
                </Box>
              </Box>,
              document.body,
            )}
          </Box>

          <Box component="aside" sx={{ minWidth: 0, display: 'flex', order: { xs: -1, md: 0 }, position: { xs: 'sticky', md: 'static' }, top: 0, zIndex: 20 }}>
            <Box sx={{
              display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, bgcolor: PANEL, border: `1px solid ${BD}`, boxShadow: SHADOW,
              borderRadius: { xs: '12px', md: '16px' }, p: { xs: 1, md: '10px' },
            }}>
              <Typography sx={{ display: { xs: 'none', md: 'block' }, fontSize: '0.64rem', fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: MUTED, px: 1, pt: 0.5, pb: 1 }}>Profile Sections</Typography>
              <Box component="ul" aria-label="Profile sections" sx={{
                listStyle: 'none', m: 0, mb: { md: 1.75 }, p: 0, gap: '2px',
                display: { xs: 'flex', md: 'grid' }, overflowX: { xs: 'auto', md: 'visible' }, scrollbarWidth: 'none',
                '&::-webkit-scrollbar': { display: 'none' },
              }}>
                {NAV.map(({ key, label, icon: Icon }) => {
                  const active = activeSection === key;
                  return (
                    <li key={key}>
                      <Box role="button" tabIndex={0} aria-current={active ? 'page' : undefined}
                        onClick={() => setActiveSection(key)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveSection(key); } }}
                        sx={{
                          display: 'flex', alignItems: 'center', gap: 1.25, px: 1, py: '5px', borderRadius: '10px', cursor: 'pointer',
                          color: active ? '#fff' : MUTED, bgcolor: active ? P : 'transparent', fontWeight: active ? 600 : 500, fontSize: '0.78rem',
                          boxShadow: active ? `0 6px 14px ${alpha(P, 0.28)}` : 'none', whiteSpace: { xs: 'nowrap', md: 'normal' },
                          transition: 'background-color 0.14s ease, color 0.14s ease',
                          '&:hover': { bgcolor: active ? P : TINT, color: active ? '#fff' : TXT },
                          '&:focus-visible': { outline: `2px solid ${P}`, outlineOffset: 2 },
                        }}>
                        <Box sx={{ width: 28, height: 28, borderRadius: '8px', flexShrink: 0, display: 'grid', placeItems: 'center', bgcolor: active ? 'rgba(255,255,255,0.18)' : TINT, color: active ? '#fff' : P }}>
                          <Icon sx={{ fontSize: 15 }} />
                        </Box>
                        <span>{label}</span>
                      </Box>
                    </li>
                  );
                })}
              </Box>

              <Box sx={{ display: { xs: 'none', md: 'grid' }, gap: 1.5, mt: 'auto', mx: 1.25, mb: 0.75, pt: 2, borderTop: `1px solid ${BD}` }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
                  <Typography sx={{ fontSize: '0.74rem', color: MUTED, whiteSpace: 'nowrap' }}>
                    Section <Box component="b" sx={{ color: P, fontWeight: 600 }}>{activeSection + 1}</Box> of {NAV.length}
                  </Typography>
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    {[
                      { disabled: activeSection === 0, onClick: () => setActiveSection((s) => s - 1), label: 'Previous section', icon: <ArrowBackIosIcon sx={{ fontSize: 12, ml: 0.5 }} /> },
                      { disabled: activeSection === NAV.length - 1, onClick: () => setActiveSection((s) => s + 1), label: 'Next section', icon: <ArrowForwardIosIcon sx={{ fontSize: 12 }} /> },
                    ].map((b) => (
                      <IconButton key={b.label} size="small" aria-label={b.label} disabled={b.disabled} onClick={b.onClick}
                        sx={{ width: 30, height: 30, borderRadius: '9px', border: `1px solid ${BD}`, color: P, bgcolor: PANEL, '&:hover': { bgcolor: alpha(P, 0.08), borderColor: P }, '&.Mui-disabled': { opacity: 0.35 } }}>
                        {b.icon}
                      </IconButton>
                    ))}
                  </Box>
                </Box>
                <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', gap: '6px' }}>
                  {NAV.map(({ key, label }) => (
                    <li key={key} style={{ flex: 1 }}>
                      <Box role="button" tabIndex={0} title={label} aria-label={`Go to ${label}`} onClick={() => setActiveSection(key)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveSection(key); } }}
                        sx={{ height: 8, borderRadius: '999px', cursor: 'pointer', bgcolor: key === activeSection ? P : BD, '&:hover': { bgcolor: key === activeSection ? P : MUTED } }} />
                    </li>
                  ))}
                </Box>
              </Box>
            </Box>
          </Box>
        </Box>
      </Box>

      {/* ══ IMAGE ZOOM MODALS ═════════════════════════════════════════════ */}
      {[{ open: imageZoomOpen, onClose: () => setImageZoomOpen(false) }, { open: editImgZoom, onClose: () => setEditImgZoom(false) }].map(({ open, onClose }, mi) => (
        <Modal key={mi} open={open} onClose={onClose} closeAfterTransition BackdropComponent={Backdrop} BackdropProps={{ timeout: 500, sx: { bgcolor: 'rgba(0,0,0,0.92)' } }}>
          <Backdrop open={open} onClick={onClose}>
            <Box onClick={e => e.stopPropagation()} sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', maxWidth: '90vw', maxHeight: '90vh', outline: 'none' }}>
              <Box sx={{ position: 'relative' }}>
                <Box component="img" src={profileSrc} alt="Profile" sx={{ maxWidth: '100%', maxHeight: '80vh', borderRadius: 2, boxShadow: '0 25px 60px rgba(0,0,0,0.5)', objectFit: 'contain', display: 'block' }} />
              
              </Box>
            </Box>
          </Backdrop>
        </Modal>
      ))}

      {/* ══ TOAST (standard app toast) ═════════════════════════════════════ */}
      <Snackbar open={toast.open} autoHideDuration={4000} onClose={(e, reason) => { if (reason !== 'clickaway') setToast((p) => ({ ...p, open: false })); }}>
        <Alert severity={toast.severity === 'error' ? 'error' : toast.severity === 'success' ? 'success' : 'info'} variant="filled" onClose={() => setToast((p) => ({ ...p, open: false }))}>
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default Profile;