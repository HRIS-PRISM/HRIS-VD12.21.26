import API_BASE_URL from "../../apiConfig";
import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Box,
  Typography,
  CircularProgress,
  Alert,
  Button,
  Avatar,
  Chip,
  Card,
  Fade,
  Grid,
  FormControl,
  Tooltip,
  IconButton,
  Backdrop,
  Snackbar,
  Modal,
  styled,
  alpha,
  Divider,
  Select,
  MenuItem,
  TextField,
  CardContent,
} from "@mui/material";
import {
  EventNote,
  FilterList as FilterIcon,
  EventAvailable as ReorderIcon,
  Person as PersonIcon,
  CalendarMonth as CalendarIcon,
  Refresh,
  AccessTime,
  WorkHistory as SCIcon,
  CheckCircle,
  Block,
  Cancel as CancelIcon,
  Schedule as ScheduleIcon,
  Add as AddIcon,
  WarningAmber as WarningIcon,
  AccountBalanceWallet as WalletIcon,
  HistoryToggleOff,
  Close,
  KeyboardArrowUp,
  Delete as DeleteIcon,
  ErrorOutline as ErrorOutlineIcon,
  HelpOutline as HelpOutlineIcon,
  Lock as LockIcon,
  TableRows as TableRowsIcon,
  Label as TagIcon,
  Send as SendIcon,
  ChevronRight as ChevronRightIcon,
  ManageSearch as ManageSearchIcon,
  FilterAlt as FilterAltIcon,
  NavigateBefore,
  NavigateNext,
  Work as WorkIcon,
  BeachAccess as BeachIcon,
  Favorite as HeartIcon,
  CardGiftcard as GiftIcon,
  PregnantWoman as MaternityIcon,
  ListAlt as ListAltIcon,
  MenuBook as LedgerIcon,
  Search as SearchIcon,
  FamilyRestroom as AdoptionIcon,
  MedicalServices as RehabIcon,
  School as StudyIcon,
  SelfImprovement as WellnessIcon,
  EscalatorWarning as SoloParentIcon,
} from "@mui/icons-material";
import axios from "axios";
import { getAuthHeaders } from "../../utils/auth";
import { useSocket } from "../../contexts/SocketContext";
import { jwtDecode } from "jwt-decode";

import usePageAccess from "../../hooks/usePageAccess";
import AccessDenied from "../AccessDenied";
import SuccessfulOverlay from "../SuccessfulOverlay";
import LeaveDatePicker from "./LeaveDatePicker";
import { useSystemSettings } from "../../hooks/useSystemSettings";
import { getLeaveTypeStatsActive } from "./leaveAssignmentBalanceUtils";
import { isLeaveAllowedForGender, getLeaveGenderRestriction } from "./leaveGenderUtils";
import { filingNotices, categoryLeaveNote } from "./leaveFilingRules";

// ─── Theme tokens ──────────────────────────────────────────────────────────────
const T = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  accentMid: "#8B4545",
  accentFaint: "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  accentHover: "rgba(109,35,35,0.10)",
  headerGrad: "linear-gradient(180deg,#6d2323 0%,#7e2c2c 100%)",
  rowEven: "#ffffff",
  rowOdd: "rgba(109,35,35,0.025)",
  rowHover: "rgba(109,35,35,0.055)",
  text: "#1a1a1a",
  muted: "#6b6b6b",
  faint: "#a0a0a0",
  surface: "#ffffff",
  divider: "rgba(0,0,0,0.08)",
};

// ─── Balance card icon + color palette (matches per-leave-type accent, not the app accent) ─
const BALANCE_STYLES = [
  { match: (c, d) => /^vl$|vac/i.test(c) || /vacation/i.test(d), icon: BeachIcon, color: "#2E7D32", bg: "#E8F5E9" },
  { match: (c, d) => /^sl$|sick/i.test(c) || /sick/i.test(d), icon: HeartIcon, color: "#C62828", bg: "#FFEBEE" },
  { match: (c, d) => /mat/i.test(c) || /maternity/i.test(d), icon: MaternityIcon, color: "#6B5CA5", bg: "#EFEBF7" },
  { match: (c, d) => /adopt/i.test(c) || /adoption/i.test(d), icon: AdoptionIcon, color: "#8D6E63", bg: "#EFEBE9" },
  { match: (c, d) => /rehab/i.test(c) || /rehabilitation/i.test(d), icon: RehabIcon, color: "#00838F", bg: "#E0F7FA" },
  { match: (c, d) => /solo/i.test(c) || /solo parent/i.test(d), icon: SoloParentIcon, color: "#1565C0", bg: "#E3F2FD" },
  { match: (c, d) => /calam|emerg|special/i.test(c) || /calamity|emergency|special leave/i.test(d), icon: WarningIcon, color: "#EF6C00", bg: "#FFF3E0" },
  { match: (c, d) => /mand|force/i.test(c) || /mandatory|forced/i.test(d), icon: WorkIcon, color: "#5D4037", bg: "#D7CCC8" },
  { match: (c, d) => /stud/i.test(c) || /study/i.test(d), icon: StudyIcon, color: "#4527A0", bg: "#EDE7F6" },
  { match: (c, d) => /wellness/i.test(c) || /wellness/i.test(d), icon: WellnessIcon, color: "#00695C", bg: "#E0F2F1" },
  { match: (c, d) => /priv/i.test(c) || /privilege/i.test(d), icon: GiftIcon, color: "#AD1457", bg: "#FCE4EC" },
  { match: (c) => /^sc$/i.test(c), icon: SCIcon, color: "#0277BD", bg: "#E1F5FE" },
  { match: (c) => /^cto$/i.test(c), icon: HistoryToggleOff, color: "#455A64", bg: "#ECEFF1" },
];
const getBalanceStyle = (code, desc) => {
  const c = String(code || "").trim();
  const d = String(desc || "").trim();
  const found = BALANCE_STYLES.find((s) => s.match(c, d));
  return found || { icon: TagIcon, color: T.accent, bg: T.accentFaint };
};

const TX_LOGS_PER_PAGE = 5;

const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// "As of" month for one leave type: the later of its active period's own month and the
// latest approved earning credited to it, e.g. "March 2026". A year-only period with no
// credited month shows just the year.
// `current` is true when that month is this calendar month (green); otherwise it is behind (orange).
const balanceAsOfLabel = (period) => {
  if (!period) return { label: "", current: false };
  const year = parseInt(period.period_year, 10);
  const m = parseInt(String(period.period_semester ?? period.period_month ?? "").replace(/\D/g, ""), 10);
  const own = Number.isFinite(year) && m >= 1 && m <= 12 ? year * 100 + m : 0;
  const earned = Number(period.last_earned_period) || 0;
  const best = Math.max(own, earned);
  if (!best) return { label: Number.isFinite(year) ? String(year) : "", current: false };
  const now = new Date();
  return {
    label: `${MONTH_LONG[(best % 100) - 1]} ${Math.floor(best / 100)}`,
    current: best >= now.getFullYear() * 100 + now.getMonth() + 1,
  };
};

const AS_OF_GREEN = "#2E7D32";
const AS_OF_ORANGE = "#EF6C00";

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// ─── Styled primitives ─────────────────────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 16,
  boxShadow: "0 1px 3px rgba(109,35,35,0.06)",
  border: "1px solid rgba(109,35,35,0.32)",
  overflow: "hidden",
  background: T.surface,
});

const FieldInput = styled(TextField)({
  "& .MuiOutlinedInput-root": {
    borderRadius: 10,
    fontSize: "0.875rem",
    backgroundColor: "#fff",
    "& fieldset": { borderColor: T.accentBorder },
    "&:hover fieldset": { borderColor: T.accent },
    "&.Mui-focused fieldset": { borderColor: T.accent, borderWidth: 1.5 },
    "& .MuiInputBase-input.Mui-disabled": { WebkitTextFillColor: T.text },
  },
  "& .MuiInputLabel-root.Mui-focused": { color: T.accent },
});

const AccentButton = styled(Button)({
  borderRadius: 8,
  textTransform: "none",
  fontWeight: 600,
  fontSize: "0.85rem",
  letterSpacing: "0.01em",
  transition: "all 0.18s ease",
  "&:hover": { transform: "translateY(-1px)" },
  "&:active": { transform: "translateY(0)" },
});

const ModernSelect = styled(Select)({
  borderRadius: 8,
  fontSize: "0.875rem",
  backgroundColor: "#fff",
  "& .MuiOutlinedInput-notchedOutline": { borderColor: T.accentBorder },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: T.accent },
  "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
    borderColor: T.accent,
    borderWidth: "1.5px",
  },
});

// ─── Section label (matches LeaveRequest's form-section pattern) ──────────────
const FormSectionLabel = ({ icon: Icon, children }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, mb: 1.5 }}>
    <Icon sx={{ fontSize: 12, color: alpha(T.accent, 0.45) }} />
    <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.09em", textTransform: "uppercase", color: alpha(T.accent, 0.45) }}>
      {children}
    </Typography>
  </Box>
);

// ─── Shimmer ───────────────────────────────────────────────────────────────────
const shimmerKf = `
@keyframes lruShimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes lruBlink {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.55; }
}`;

const Bone = ({ w = "100%", h = 14, r = 6, sx = {} }) => (
  <Box
    sx={{
      width: w,
      height: h,
      borderRadius: r,
      background: `linear-gradient(90deg, rgba(109,35,35,0.07) 25%, rgba(109,35,35,0.14) 50%, rgba(109,35,35,0.07) 75%)`,
      backgroundSize: "800px 100%",
      animation: "lruShimmer 1.6s infinite linear",
      flexShrink: 0,
      ...sx,
    }}
  />
);

const Wireframe = () => (
  <>
    <style>{shimmerKf}</style>
    <Box
      sx={{
        py: { xs: 2, md: 4 },
        mt: { xs: 0, md: -5 },
        width: "100vw",
        maxWidth: "100%",
        position: "relative",
        left: "49%",
        transform: "translateX(-48%)",
        px: { xs: 2, sm: 3, md: 6 },
      }}
    >
      <Box
        sx={{
          mb: 2,
          borderRadius: 3,
          overflow: "hidden",
          border: `1px solid ${T.accentBorder}`,
          animation: "lruBlink 2s ease-in-out infinite",
        }}
      >
        <Box
          sx={{
            p: 3.5,
            background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 2.5,
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Box sx={{ width: 44, height: 44, borderRadius: "50%", bgcolor: "rgba(109,35,35,0.12)", flexShrink: 0 }} />
            <Box>
              <Bone w={200} h={16} sx={{ mb: 1 }} />
              <Bone w={280} h={10} />
            </Box>
          </Box>
          <Box sx={{ display: "flex", gap: 1.5 }}>
            <Bone w={140} h={30} r={8} />
            <Box sx={{ width: 32, height: 32, borderRadius: "50%", bgcolor: "rgba(109,35,35,0.1)" }} />
          </Box>
        </Box>
      </Box>
      <Box
        sx={{
          mb: 2,
          borderRadius: 3,
          border: `1px solid ${T.accentBorder}`,
          bgcolor: "#fff",
          overflow: "hidden",
          animation: "lruBlink 2s ease-in-out 0.07s infinite",
        }}
      >
        <Box sx={{ px: 3.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint }}>
          <Bone w={150} h={12} />
        </Box>
        <Box sx={{ p: 3, display: "flex", flexWrap: "wrap", gap: 1.5 }}>
          {[...Array(5)].map((_, i) => (
            <Box key={i} sx={{ width: 160, height: 52, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: "#fafafa" }} />
          ))}
        </Box>
      </Box>
      <Grid container spacing={2}>
        {[0, 1].map((col) => (
          <Grid item xs={12} lg={6} key={col}>
            <Box
              sx={{
                borderRadius: 3,
                border: `1px solid ${T.accentBorder}`,
                bgcolor: "#fff",
                overflow: "hidden",
                animation: `lruBlink 2s ease-in-out ${col * 0.1}s infinite`,
                height: "calc(100vh - 480px)",
              }}
            >
              <Box sx={{ px: 3.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: "flex", alignItems: "center", gap: 1.5 }}>
                <Box sx={{ width: 24, height: 24, borderRadius: "50%", bgcolor: "rgba(109,35,35,0.12)" }} />
                <Bone w={160} h={12} />
              </Box>
              <Box sx={{ p: 3.5, display: "flex", flexDirection: "column", gap: 2.5 }}>
                {[100, 140, 110, 120, 100].map((w, i) => (
                  <Box key={i}>
                    <Bone w={w} h={10} sx={{ mb: 1 }} />
                    <Box sx={{ height: 38, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: "#fafafa" }} />
                  </Box>
                ))}
              </Box>
            </Box>
          </Grid>
        ))}
      </Grid>
    </Box>
  </>
);

// ─── Status config ─────────────────────────────────────────────────────────────
const allStatusOptions = [
  { value: "0", label: "Pending", color: "#F57C00", bg: "#FFF3E0", icon: AccessTime },
  { value: "1", label: "Supervisor Approved", color: "#1565C0", bg: "#E3F2FD", icon: CheckCircle },
  { value: "2", label: "HR Approved", color: "#2E7D32", bg: "#E8F5E9", icon: CheckCircle },
  { value: "3", label: "Denied", color: "#C62828", bg: "#FFEBEE", icon: Block },
  { value: "4", label: "Cancelled", color: "#757575", bg: "#F5F5F5", icon: CancelIcon },
];

const selectSx = {
  borderRadius: "10px",
  fontSize: "0.875rem",
  bgcolor: "#fff",
  "& .MuiOutlinedInput-notchedOutline": { borderColor: T.accentBorder },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: T.accent },
  "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: T.accent, borderWidth: "1.5px" },
};

// ─── Status pill ───────────────────────────────────────────────────────────────
const StatusPill = ({ status }) => {
  const opt = allStatusOptions.find((o) => o.value === String(status)) || allStatusOptions[0];
  const Icon = opt.icon;
  return (
    <Chip
      size="small"
      icon={<Icon style={{ fontSize: 11, color: opt.color }} />}
      label={opt.label}
      sx={{
        height: 22,
        fontSize: "0.72rem",
        fontWeight: 600,
        bgcolor: opt.bg,
        color: opt.color,
        border: `1px solid ${alpha(opt.color, 0.45)}`,
        borderRadius: "6px",
        "& .MuiChip-icon": { ml: "5px" },
      }}
    />
  );
};

// ─── Leave Request Management look (matches LeaveRequest.jsx) ───────────────────
const LR = {
  sub: "#f8f0f0",
  line: "rgba(0,0,0,0.09)",
  panelBg: "#f8f0f0",
  tile: "#f3e4e4",
  title: "#3d1414",
  cardLine: "rgba(0,0,0,0.07)",
  font: "'Poppins', sans-serif",
};

const FilterPill = ({ active, onClick, children, count = null }) => (
  <Box component="button" type="button" onClick={onClick}
    sx={{ height: 32, px: 1.75, borderRadius: 999, cursor: "pointer", fontFamily: "inherit", fontSize: "0.76rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 0.75, whiteSpace: "nowrap",
      bgcolor: active ? T.accent : "#fbf3f3", color: active ? "#fff" : T.text, border: `1px solid ${active ? T.accent : T.accentBorder}`, transition: "all 0.15s",
      "&:hover": { bgcolor: active ? T.accentDark : T.accentHover } }}>
    {children}
    {count !== null && <Box component="span" sx={{ fontSize: "0.7rem", fontWeight: 600, color: active ? "rgba(255,255,255,0.8)" : T.faint }}>{count}</Box>}
  </Box>
);

const PageButtons = ({ page, totalPages, onChange }) => {
  const win = 5;
  const end = Math.min(totalPages, Math.max(1, page - Math.floor(win / 2)) + win - 1);
  const start = Math.max(1, end - win + 1);
  const nums = [];
  for (let n = start; n <= end; n += 1) nums.push(n);
  const navSx = { width: 28, height: 28, borderRadius: "8px", color: T.muted, "&:hover": { bgcolor: T.accentFaint }, "&.Mui-disabled": { color: "#c9c9c9" } };
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
      <IconButton size="small" disabled={page <= 1} onClick={() => onChange(page - 1)} sx={navSx}><NavigateBefore sx={{ fontSize: 18 }} /></IconButton>
      {nums.map((n) => (
        <Box key={n} component="button" type="button" onClick={() => onChange(n)}
          sx={{ minWidth: 28, height: 28, px: 0.5, borderRadius: "8px", cursor: "pointer", fontFamily: "inherit", fontSize: "0.76rem", fontWeight: 700,
            border: `1px solid ${n === page ? T.accent : "transparent"}`, bgcolor: n === page ? T.accent : "transparent", color: n === page ? "#fff" : T.text,
            "&:hover": { bgcolor: n === page ? T.accentDark : T.accentFaint } }}>
          {n}
        </Box>
      ))}
      <IconButton size="small" disabled={page >= totalPages} onClick={() => onChange(page + 1)} sx={navSx}><NavigateNext sx={{ fontSize: 18 }} /></IconButton>
    </Box>
  );
};

const PagerFooter = ({ from, to, total, noun, rowsPerPage, rowOptions, onRowsPerPage, page, totalPages, onPage }) => (
  <Box sx={{ px: 2.5, py: 1.25, borderTop: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5, flexWrap: "wrap", flexShrink: 0 }}>
    <Typography sx={{ fontSize: "0.74rem", color: T.muted }}>
      Showing <Box component="span" sx={{ fontWeight: 700, color: T.accentMid }}>{from}–{to}</Box> of <Box component="span" sx={{ fontWeight: 700, color: T.accentMid }}>{total}</Box> {noun}
    </Typography>
    <Box sx={{ display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Typography sx={{ fontSize: "0.74rem", color: T.muted }}>Rows per page</Typography>
        <Box component="select" value={rowsPerPage} onChange={(e) => onRowsPerPage(Number(e.target.value))}
          sx={{ height: 28, px: 0.75, borderRadius: "8px", border: `1px solid ${T.accentBorder}`, bgcolor: "#fff", fontSize: "0.78rem", fontWeight: 700, fontFamily: "inherit", color: T.text, cursor: "pointer", outline: "none" }}>
          {rowOptions.map((o) => <option key={o} value={o}>{o}</option>)}
        </Box>
      </Box>
      <PageButtons page={page} totalPages={totalPages} onChange={onPage} />
    </Box>
  </Box>
);

// Modal shell shared by every dialog on this page (same as Leave Request Management)
const modalPaperSx = {
  outline: "none", width: "100%", borderRadius: "16px", overflow: "hidden",
  border: "1px solid rgba(0,0,0,0.08)",
  boxShadow: "0 24px 64px -16px rgba(40,10,10,0.32), 0 4px 12px rgba(0,0,0,0.06)",
  bgcolor: T.surface, display: "flex", flexDirection: "column", fontFamily: LR.font,
  "& .MuiTypography-root": { fontFamily: "inherit" },
  "& .MuiButton-root, & .MuiInputBase-root, & .MuiInputLabel-root, & .MuiFormHelperText-root": { fontFamily: "inherit" },
};

const ModalHeader = ({ icon: Icon, title, subtitle, onClose, right = null, tone = null }) => (
  <Box sx={{ px: 3, py: 2, bgcolor: "#fff", borderBottom: `1px solid ${T.divider}`, display: "flex", alignItems: "center", gap: 1.5, flexShrink: 0 }}>
    <Box sx={{ width: 42, height: 42, borderRadius: "12px", bgcolor: tone ? alpha(tone, 0.1) : LR.tile, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <Icon sx={{ fontSize: 21, color: tone || T.accent }} />
    </Box>
    <Box sx={{ minWidth: 0, flex: 1 }}>
      <Typography sx={{ fontSize: "1.02rem", fontWeight: 800, color: LR.title, lineHeight: 1.25 }}>{title}</Typography>
      {subtitle && (
        <Box sx={{ fontSize: "0.74rem", fontWeight: 600, color: T.accentMid, mt: 0.2, display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>{subtitle}</Box>
      )}
    </Box>
    {right}
    {onClose && (
      <IconButton onClick={onClose} aria-label="Close" sx={{ width: 34, height: 34, borderRadius: "10px", color: T.muted, "&:hover": { bgcolor: T.accentFaint, color: T.accent } }}>
        <Close sx={{ fontSize: 19 }} />
      </IconButton>
    )}
  </Box>
);

const modalBtnSx = {
  minHeight: 38, px: 2.25, borderRadius: "10px", cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center", gap: 0.75,
  fontSize: "0.8rem", fontWeight: 700, fontFamily: LR.font, whiteSpace: "nowrap", textTransform: "none",
  transition: "background-color 0.15s, border-color 0.15s, box-shadow 0.15s",
  "&:disabled": { bgcolor: "#f1f1f1", color: "#a6a6a6", borderColor: "#e0e0e0", boxShadow: "none", cursor: "not-allowed" },
};

const ModalPrimaryBtn = ({ children, onClick, disabled, color = T.accent, icon = null, grow = true }) => {
  const dark = color === T.accent ? T.accentDark : alpha(color, 0.85);
  return (
    <Box component="button" type="button" onClick={onClick} disabled={disabled}
      sx={{ ...modalBtnSx, flex: grow ? 1 : "none", bgcolor: color, color: "#fff", border: `1.5px solid ${color}`, boxShadow: `0 2px 6px ${alpha(color, 0.32)}`,
        "&:hover:not(:disabled)": { bgcolor: dark, borderColor: dark, boxShadow: `0 3px 10px ${alpha(color, 0.38)}` } }}>
      {icon}{children}
    </Box>
  );
};

const ModalGhostBtn = ({ children, onClick, disabled, color = T.accent, icon = null }) => (
  <Box component="button" type="button" onClick={onClick} disabled={disabled}
    sx={{ ...modalBtnSx, bgcolor: "#fff", color, border: `1.5px solid ${alpha(color, 0.55)}`, boxShadow: "0 1px 2px rgba(0,0,0,0.08)",
      "&:hover:not(:disabled)": { bgcolor: alpha(color, 0.06), borderColor: color } }}>
    {icon}{children}
  </Box>
);

const ModalFooter = ({ children }) => (
  <Box sx={{ px: 3, py: 1.75, bgcolor: "#fff", borderTop: `1px solid ${T.divider}`, display: "flex", gap: 1.5, flexShrink: 0 }}>{children}</Box>
);

// ─── Generic Confirm Modal ─────────────────────────────────────────────────────
const ConfirmModal = ({
  open, onClose, onConfirm, title, message,
  confirmLabel = "Confirm",
  confirmColor = T.accent, confirmHoverColor = T.accentDark, // eslint-disable-line no-unused-vars
  icon: Icon = HelpOutlineIcon, iconColor = T.accent, iconBg = T.accentFaint, // eslint-disable-line no-unused-vars
  loading = false,
}) => (
  <Modal open={open} onClose={loading ? undefined : onClose} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2, zIndex: 1400 }}>
    <Fade in={open}>
      <Box sx={{ ...modalPaperSx, maxWidth: 440 }}>
        <ModalHeader icon={Icon} title={title} tone={iconColor} onClose={loading ? undefined : onClose} />
        <Box sx={{ p: 2, bgcolor: LR.panelBg }}>
          <Box sx={{ px: 2, py: 1.5, borderRadius: "12px", bgcolor: "#fff", border: `1px solid ${LR.cardLine}`, borderLeft: `3px solid ${iconColor}` }}>
            <Typography sx={{ fontSize: "0.82rem", color: T.text, lineHeight: 1.65, whiteSpace: "pre-line" }}>{message}</Typography>
          </Box>
        </Box>
        <ModalFooter>
          <ModalGhostBtn disabled={loading} onClick={onClose}>Cancel</ModalGhostBtn>
          <ModalPrimaryBtn disabled={loading} onClick={onConfirm} color={confirmColor}
            icon={loading ? <CircularProgress size={14} sx={{ color: "inherit" }} /> : null}>
            {confirmLabel}
          </ModalPrimaryBtn>
        </ModalFooter>
      </Box>
    </Fade>
  </Modal>
);

// ─── Error Modal ─────────────────────────────────────────────────────────────
const ErrorModal = ({
  open, onClose, title, message,
  icon: Icon = ErrorOutlineIcon, iconColor = "#C62828", iconBg = "#FFEBEE", // eslint-disable-line no-unused-vars
}) => (
  <Modal open={open} onClose={onClose} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2, zIndex: 1500 }}>
    <Fade in={open}>
      <Box sx={{ ...modalPaperSx, maxWidth: 440 }}>
        <ModalHeader icon={Icon} title={title} tone={iconColor} onClose={onClose} />
        <Box sx={{ p: 2, bgcolor: LR.panelBg }}>
          <Box sx={{ px: 2, py: 1.5, borderRadius: "12px", bgcolor: "#fff", border: `1px solid ${LR.cardLine}`, borderLeft: `3px solid ${iconColor}` }}>
            <Typography sx={{ fontSize: "0.82rem", color: T.text, lineHeight: 1.65 }}>{message}</Typography>
          </Box>
        </Box>
        <ModalFooter>
          <ModalPrimaryBtn onClick={onClose} color={iconColor}>Understood</ModalPrimaryBtn>
        </ModalFooter>
      </Box>
    </Fade>
  </Modal>
);

// ─── Review Modal ──────────────────────────────────────────────────────────────
const formatDateDisplay = (dateStr) => {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-");
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
  });
};

const ReviewModal = ({
  open, onClose, onConfirm, loading = false,
  personID = "", userName = "",
  leaveCode = "", leaveDescription = "",
  selectedDates = [], reason = "",
  remainingDays = 0,
  accent = T.accent, accentDark = T.accentDark,
  warnings = [],
}) => {
  const sorted = [...selectedDates].sort();
  const requestedDays = sorted.length;
  const afterDays = remainingDays - requestedDays;
  const fromDate = sorted[0];
  const toDate = sorted[sorted.length - 1];
  // Picked dates that are not one continuous run (e.g. Nov 17 and Nov 25) are listed below From/To.
  const spanDays = fromDate && toDate
    ? Math.round((new Date(`${toDate}T00:00:00`) - new Date(`${fromDate}T00:00:00`)) / 86400000) + 1
    : 0;
  const showDateList = requestedDays > 1 && spanDays !== requestedDays;

  const initials = (userName || personID || "?")
    .split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

  const faint = alpha(accent, 0.08);
  const border = "1px solid rgba(0,0,0,0.09)";
  const card = { border, borderRadius: 2.5, px: 1.75, py: 1.4, bgcolor: "#fff" };
  const label = { fontSize: "0.72rem", color: T.muted, mb: 0.6 };
  const big = { fontSize: "1.02rem", fontWeight: 700, color: T.text, lineHeight: 1.25 };

  const hasBalance = remainingDays > 0;
  const keptPct = hasBalance ? Math.max(0, Math.min(100, (afterDays / remainingDays) * 100)) : 0;
  const shortfall = afterDays < 0;

  return (
    <Modal
      open={open}
      onClose={loading ? undefined : onClose}
      sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2, zIndex: 1400 }}
    >
      <Fade in={open}>
        <Box sx={{ width: "100%", maxWidth: 440, maxHeight: "92vh", overflowY: "auto", borderRadius: 4, bgcolor: T.surface, boxShadow: "0 24px 64px rgba(0,0,0,0.22)", p: 2.75, display: "flex", flexDirection: "column", gap: 1.75 }}>

          {/* Header */}
          <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
            <Box sx={{ width: 40, height: 40, borderRadius: 2, bgcolor: accent, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <CalendarIcon sx={{ fontSize: 20, color: "#fff" }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, fontSize: "1.05rem", color: T.text, lineHeight: 1.25 }}>
                Review & Submit Leave Request
              </Typography>
              <Typography sx={{ fontSize: "0.78rem", color: T.muted, mt: 0.3 }}>
                Please review your request before submitting
              </Typography>
            </Box>
            <IconButton onClick={loading ? undefined : onClose} size="small" sx={{ color: T.muted, mt: -0.5, mr: -0.75 }}>
              <Close sx={{ fontSize: 18 }} />
            </IconButton>
          </Box>

          {/* Preview banner */}
          <Box sx={{ px: 1.5, py: 1, borderRadius: 1.5, bgcolor: "#fff4dc" }}>
            <Typography sx={{ fontSize: "0.76rem", color: "#8a5a00" }}>
              Preview — confirm the details below before submitting
            </Typography>
          </Box>

          {/* Employee */}
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
            <Box sx={{ width: 40, height: 40, borderRadius: "50%", bgcolor: faint, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Typography sx={{ fontSize: "0.82rem", fontWeight: 700, color: accent }}>{initials}</Typography>
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: "0.92rem", fontWeight: 700, color: T.text }} noWrap>{userName || "—"}</Typography>
              <Typography sx={{ fontSize: "0.76rem", color: T.muted }}>Employee {personID}</Typography>
            </Box>
          </Box>

          {/* Leave type + Duration */}
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1.25 }}>
            <Box sx={card}>
              <Typography sx={label}>Leave type</Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.9, minWidth: 0 }}>
                <Box sx={{ px: 0.75, py: 0.15, borderRadius: 1, bgcolor: faint, flexShrink: 0 }}>
                  <Typography sx={{ fontSize: "0.68rem", fontWeight: 800, color: accent }}>{leaveCode}</Typography>
                </Box>
                <Typography sx={{ ...big, fontSize: "0.95rem" }} noWrap title={leaveDescription}>{leaveDescription}</Typography>
              </Box>
            </Box>
            <Box sx={card}>
              <Typography sx={label}>Duration</Typography>
              <Box sx={{ display: "flex", alignItems: "center", gap: 0.9 }}>
                <Typography sx={{ ...big, fontSize: "0.95rem" }}>{requestedDays} day{requestedDays !== 1 ? "s" : ""}</Typography>
                <Box sx={{ px: 0.9, py: 0.15, borderRadius: 5, bgcolor: "#fdefc8" }}>
                  <Typography sx={{ fontSize: "0.68rem", fontWeight: 600, color: "#8a5a00" }}>Pending</Typography>
                </Box>
              </Box>
            </Box>
          </Box>

          {/* From → To */}
          <Box sx={card}>
            <Box sx={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 1 }}>
              <Box>
                <Typography sx={label}>From</Typography>
                <Typography sx={big}>{formatDateDisplay(fromDate)}</Typography>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", color: accent, pt: 2 }}>
                <Box sx={{ width: 40, height: 1.5, bgcolor: accent }} />
                <ChevronRightIcon sx={{ fontSize: 18, ml: -0.9 }} />
              </Box>
              <Box>
                <Typography sx={label}>To</Typography>
                <Typography sx={big}>{formatDateDisplay(toDate)}</Typography>
              </Box>
            </Box>
            {showDateList && (
              <Box sx={{ mt: 1.25, pt: 1, borderTop: "1px dashed rgba(0,0,0,0.1)", display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                {sorted.map((d) => (
                  <Box key={d} sx={{ px: 0.8, py: 0.2, borderRadius: 1, bgcolor: faint }}>
                    <Typography sx={{ fontSize: "0.68rem", fontWeight: 600, color: accent }}>{formatDateDisplay(d)}</Typography>
                  </Box>
                ))}
              </Box>
            )}
          </Box>

          {/* Balance (reference only — HR decides the final deduction) */}
          <Box sx={card}>
            <Typography sx={label}>Leave balance (reference)</Typography>
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 1, mb: 1.25 }}>
              <Box>
                <Typography sx={{ fontSize: "0.72rem", color: T.muted }}>Remaining</Typography>
                <Typography sx={{ ...big, fontSize: "1.1rem" }}>{remainingDays.toFixed(3)}d</Typography>
              </Box>
              <Box>
                <Typography sx={{ fontSize: "0.72rem", color: T.muted }}>To be deducted</Typography>
                <Typography sx={{ ...big, fontSize: "1.1rem", color: accent }}>−{requestedDays}d</Typography>
              </Box>
              <Box>
                <Typography sx={{ fontSize: "0.72rem", color: T.muted }}>Balance after request</Typography>
                <Typography sx={{ ...big, fontSize: "1.1rem", color: shortfall ? "#c62828" : T.text }}>{afterDays.toFixed(3)}d</Typography>
              </Box>
            </Box>
            <Box sx={{ height: 10, borderRadius: 5, overflow: "hidden", display: "flex", bgcolor: "rgba(0,0,0,0.06)", border: `1px solid ${shortfall ? "#e57373" : accent}` }}>
              <Box sx={{ width: `${keptPct}%`, bgcolor: accent }} />
              <Box
                sx={{
                  flex: 1,
                  background: `repeating-linear-gradient(135deg, ${shortfall ? "#e57373" : accent} 0 3px, #fff 3px 6px)`,
                }}
              />
            </Box>
            {shortfall && (
              <Typography sx={{ fontSize: "0.7rem", color: "#c62828", mt: 0.75 }}>
                This request is {Math.abs(afterDays).toFixed(3)}d more than your balance. HR decides the final charge.
              </Typography>
            )}
          </Box>

          {reason && (
            <Box sx={card}>
              <Typography sx={label}>Reason</Typography>
              <Typography sx={{ fontSize: "0.84rem", color: T.text }}>{reason}</Typography>
            </Box>
          )}

          {/* Schedule / CSC filing warnings */}
          {warnings.map((w) => (
            <Box key={w} sx={{ px: 1.5, py: 1.1, borderRadius: 2, bgcolor: "#fff8e6", border: "1px solid #ffd98a", display: "flex", gap: 1 }}>
              <WarningIcon sx={{ fontSize: 16, color: "#b7791f", mt: 0.1 }} />
              <Typography sx={{ fontSize: "0.76rem", color: "#8a5a00", lineHeight: 1.5 }}>{w}</Typography>
            </Box>
          ))}

          {/* Info notice */}
          <Box sx={{ px: 1.75, py: 1.4, borderRadius: 2, bgcolor: "#edf2fb" }}>
            <Typography sx={{ fontSize: "0.8rem", color: "#3b4a63", lineHeight: 1.6 }}>
              Your request will be sent to your supervisor for approval. You can cancel it anytime while it is still{" "}
              <Box component="span" sx={{ fontWeight: 700, color: T.text }}>pending</Box>.
            </Typography>
          </Box>

          {/* Footer */}
          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 1.25, pt: 0.5 }}>
            <Button
              onClick={loading ? undefined : onClose}
              variant="outlined"
              disabled={loading}
              sx={{ textTransform: "none", fontWeight: 600, fontSize: "0.85rem", borderRadius: 2.5, px: 2.75, py: 1, color: T.text, borderColor: "rgba(0,0,0,0.15)", "&:hover": { borderColor: accent, bgcolor: faint } }}
            >
              Go Back
            </Button>
            <Button
              onClick={onConfirm}
              variant="contained"
              disabled={loading}
              disableElevation
              startIcon={loading ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : null}
              sx={{ textTransform: "none", fontWeight: 700, fontSize: "0.85rem", borderRadius: 2.5, px: 2.75, py: 1, bgcolor: accent, color: "#fff", "&:hover": { bgcolor: accentDark }, "&:disabled": { bgcolor: "#ddd" } }}
            >
              {loading ? "Submitting…" : "Submit Request"}
            </Button>
          </Box>
        </Box>
      </Fade>
    </Modal>
  );
};

// ─── Main Component ────────────────────────────────────────────────────────────
const LeaveRequestUser = () => {
  const { hasAccess, loading: accessLoading } = usePageAccess("leave-request-user");
  const { socket, connected } = useSocket();
  const refreshRef = useRef(null);
  const fetchTransactionRef = useRef(null);
  const fetchAssignmentsRef = useRef(null);

  const [leaveRequests, setLeaveRequests] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  // { sex, cscCategory, categoryLabel, noLeaveBenefits } from the server (CSC eligibility).
  const [filingProfile, setFilingProfile] = useState(null);
  const [unscheduledDates, setUnscheduledDates] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [newLeaveRequest, setNewLeaveRequest] = useState({ leave_code: "", leave_date: "" });
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [successAction, setSuccessAction] = useState("");
  const [monthFilter, setMonthFilter] = useState("");
  const [reqPerPage, setReqPerPage] = useState(4);
  const [leaveTypeFilter, setLeaveTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [reqSearchTerm, setReqSearchTerm] = useState("");
  const [reqPage, setReqPage] = useState(1);
  const [personID, setPersonID] = useState("");
  const [userName, setUserName] = useState("");
  const [dateModalOpen, setDateModalOpen] = useState(false);
  const [transactionLogsModalOpen, setTransactionLogsModalOpen] = useState(false);
  const [transactionLogs, setTransactionLogs] = useState([]);
  const [transactionLogsLoading, setTransactionLogsLoading] = useState(false);
  const [transactionLogsError, setTransactionLogsError] = useState("");
  const [auditLogPage, setAuditLogPage] = useState(1);
  const [txSearchTerm, setTxSearchTerm] = useState("");
  const [txActionFilter, setTxActionFilter] = useState("all");
  const AUDIT_LOGS_PER_PAGE = TX_LOGS_PER_PAGE;
  const [selectedDates, setSelectedDates] = useState([]);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const initialLoadDone = useRef(false);
  const columnsRef = useRef(null);
  const [panelHeight, setPanelHeight] = useState(null);

  // ── Leave Balances horizontal scroll affordance ────────────────────────────
  const balancesScrollRef = useRef(null);
  const [balancesScroll, setBalancesScroll] = useState({ canLeft: false, canRight: false });

  const [scRemainingHours, setScRemainingHours] = useState(0);
  const [ctoRemainingHours, setCtoRemainingHours] = useState(0);

  const [errorModal, setErrorModal] = useState({
    open: false, title: "", message: "",
    iconColor: "#C62828", iconBg: "#FFEBEE", icon: ErrorOutlineIcon,
  });
  const [confirmModal, setConfirmModal] = useState({
    open: false, title: "", message: "",
    confirmLabel: "Confirm",
    confirmColor: T.accent, confirmHoverColor: T.accentDark,
    icon: HelpOutlineIcon, iconColor: T.accent, iconBg: T.accentFaint,
    loading: false, onConfirm: () => {},
  });

  // ── Leave ledger modal (read-only breakdown of balances) ──────────────────────
  const [ledgerModalOpen, setLedgerModalOpen] = useState(false);

  // ── Review modal state ────────────────────────────────────────────────────────
  const [reviewModal, setReviewModal] = useState({
    open: false,
    remainingDays: 0,
    allocatedDays: 0,
  });

  const showError = (title, message, opts = {}) =>
    setErrorModal({ open: true, title, message, iconColor: "#C62828", iconBg: "#FFEBEE", icon: ErrorOutlineIcon, ...opts });
  const closeError = () => setErrorModal((p) => ({ ...p, open: false }));
  const showConfirm = (opts) =>
    setConfirmModal({
      open: true, title: "", message: "", confirmLabel: "Confirm",
      confirmColor: T.accent, confirmHoverColor: T.accentDark,
      icon: HelpOutlineIcon, iconColor: T.accent, iconBg: T.accentFaint,
      loading: false, onConfirm: () => {}, ...opts,
    });
  const closeConfirm = () => setConfirmModal((p) => ({ ...p, open: false, loading: false }));

  const openReview = () => {
    const balance = groupedBalances.find((b) => b.code === newLeaveRequest.leave_code);
    const remainingDays = balance ? parseFloat(balance.totalDays) : 0;
    const allocatedDays = balance ? parseFloat(balance.allocatedDays) : 0;
    setReviewModal({ open: true, remainingDays, allocatedDays });
  };
  const closeReview = () => setReviewModal((p) => ({ ...p, open: false }));

  const { settings } = useSystemSettings();
  const accentColor = settings.primaryColor || T.accent;

  // Leave types this employee may file: gender-restricted types are hidden once the
  // employee's sex is on file (the server enforces the same rule).
  const fileableLeaveTypes = useMemo(
    () =>
      leaveTypes.filter((t) => {
        if (!getLeaveGenderRestriction(t) || !filingProfile?.sex) return true;
        return isLeaveAllowedForGender(t, filingProfile.sex);
      }),
    [leaveTypes, filingProfile],
  );
  const noLeaveBenefits = Boolean(filingProfile?.noLeaveBenefits);
  const selectedFilingNotices = useMemo(
    () => filingNotices(newLeaveRequest.leave_code, selectedDates),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [newLeaveRequest.leave_code, selectedDates],
  );
  const selectedCategoryNote = categoryLeaveNote(newLeaveRequest.leave_code, filingProfile?.cscCategory);

  const isSickLeave = () => {
    const t = leaveTypes.find((x) => x.leave_code === newLeaveRequest.leave_code);
    if (!t) return false;
    return (
      (t.leave_code || "").toLowerCase().includes("sl") ||
      (t.leave_description || "").toLowerCase().includes("sick")
    );
  };

  const groupedBalances = useMemo(() => {
    const byCode = {};
    assignments.forEach((a) => {
      const code = a.leave_code;
      if (!byCode[code]) byCode[code] = [];
      byCode[code].push(a);
    });

    const result = Object.entries(byCode).map(([code, rows]) => {
      const stats = getLeaveTypeStatsActive(rows);
      const desc =
        leaveTypes.find((lt) => lt.leave_code === code)?.leave_description ||
        rows.find((r) => r.leave_description)?.leave_description ||
        code;
      return {
        code,
        description: desc,
        ...(() => { const a = balanceAsOfLabel(stats.activePeriod); return { asOf: a.label, asOfCurrent: a.current }; })(),
        totalHours: stats.remainingHours,
        allocatedHours: stats.allocatedHours,
        totalDays: (stats.remainingHours / 8).toFixed(3),
        allocatedDays: (stats.allocatedHours / 8).toFixed(3),
      };
    });

    if (scRemainingHours > 1e-6) {
      result.push({
        code: "SC", description: "Service Credit",
        totalHours: scRemainingHours, allocatedHours: scRemainingHours,
        totalDays: (scRemainingHours / 8).toFixed(3),
        allocatedDays: (scRemainingHours / 8).toFixed(3),
      });
    }
    if (ctoRemainingHours > 1e-6) {
      result.push({
        code: "CTO", description: "Comp. Time Off",
        totalHours: ctoRemainingHours, allocatedHours: ctoRemainingHours,
        totalDays: (ctoRemainingHours / 8).toFixed(3),
        allocatedDays: (ctoRemainingHours / 8).toFixed(3),
      });
    }
    return result;
  }, [assignments, leaveTypes, scRemainingHours, ctoRemainingHours]);

  const months = [
    { value: "", label: "All Months" },
    { value: "01", label: "January" }, { value: "02", label: "February" },
    { value: "03", label: "March" }, { value: "04", label: "April" },
    { value: "05", label: "May" }, { value: "06", label: "June" },
    { value: "07", label: "July" }, { value: "08", label: "August" },
    { value: "09", label: "September" }, { value: "10", label: "October" },
    { value: "11", label: "November" }, { value: "12", label: "December" },
  ];

  const statusOptions = [
    { value: "", label: "All Status" },
    { value: "0", label: "Pending" },
    { value: "1", label: "Supervisor Approved" },
    { value: "2", label: "HR Approved" },
    { value: "3", label: "Denied" },
    { value: "4", label: "Cancelled" },
  ];

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      try {
        const decoded = jwtDecode(token);
        setPersonID(decoded.employeeNumber);
        const nameFromToken =
          decoded.fullName ||
          decoded.name ||
          [decoded.firstName, decoded.lastName].filter(Boolean).join(" ") || "";
        if (nameFromToken) setUserName(nameFromToken);
      } catch (e) { console.error(e); }
    }
  }, []);

  useEffect(() => {
    if (!personID || userName) return;
    const fetchName = async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/personalinfo/person_table/${personID}`, getAuthHeaders());
        const name = [res.data.firstName, res.data.lastName].filter(Boolean).join(" ");
        if (name) setUserName(name);
      } catch (e) { console.error("Could not resolve user name", e); }
    };
    fetchName();
  }, [personID, userName]); // eslint-disable-line

  useEffect(() => {
    if (!personID || initialLoadDone.current) return;
    initialLoadDone.current = true;
    const init = async () => {
      await Promise.allSettled([fetchLeaveRequests(), fetchLeaveTypes(), fetchAssignments()]);
      setTimeout(() => setPageLoading(false), 350);
    };
    init();
  }, [personID]); // eslint-disable-line

  useEffect(() => {
    if (!personID) return;
    const fetchCreditBalances = async () => {
      try {
        const headers = getAuthHeaders();
        const [scRes, ctoRes] = await Promise.allSettled([
          axios.get(`${API_BASE_URL}/api/earnings/sc/${personID}/balance`, headers),
          axios.get(`${API_BASE_URL}/api/earnings/cto/${personID}/balance`, headers),
        ]);
        setScRemainingHours(scRes.status === "fulfilled" ? toNum(scRes.value?.data?.totalRemaining) : 0);
        setCtoRemainingHours(ctoRes.status === "fulfilled" ? toNum(ctoRes.value?.data?.totalRemaining) : 0);
      } catch {
        setScRemainingHours(0);
        setCtoRemainingHours(0);
      }
    };
    fetchCreditBalances();
  }, [personID]);

  useEffect(() => { refreshRef.current = fetchLeaveRequests; });
  useEffect(() => { fetchTransactionRef.current = fetchTransactionLogs; });
  useEffect(() => { fetchAssignmentsRef.current = fetchAssignments; });

  useEffect(() => {
    if (!socket || !connected) return;
    const handleReq = () => { refreshRef.current?.(); fetchAssignmentsRef.current?.(); fetchTransactionRef.current?.(); };
    const handleAssign = () => { fetchAssignmentsRef.current?.(); refreshRef.current?.(); fetchTransactionRef.current?.(); };
    socket.on("leaveRequestChanged", handleReq);
    socket.on("leaveAssignmentChanged", handleAssign);
    return () => { socket.off("leaveRequestChanged", handleReq); socket.off("leaveAssignmentChanged", handleAssign); };
  }, [socket, connected]);

  useEffect(() => {
    const handleScroll = () => setShowScrollTop(window.scrollY > 300);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // ── Leave Balances scroll affordance: detect overflow so arrow buttons +
  // fade edges only show up when there's actually more content to see. ──────
  const updateBalancesScroll = () => {
    const el = balancesScrollRef.current;
    if (!el) return;
    setBalancesScroll({
      canLeft: el.scrollLeft > 4,
      canRight: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  };

  useEffect(() => {
    updateBalancesScroll();
    window.addEventListener("resize", updateBalancesScroll);
    return () => window.removeEventListener("resize", updateBalancesScroll);
  }, [groupedBalances.length]); // eslint-disable-line

  const scrollBalances = (dir) => {
    const el = balancesScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.round(el.clientWidth * 0.7), behavior: "smooth" });
  };

  // Measure real remaining space below the two-column section instead of guessing
  // a fixed viewport offset. This reacts to browser zoom (which fires 'resize')
  // and to real content height (header + balances), so it won't drift out of sync
  // like a hardcoded calc(100vh - Npx) does. FOOTER_CLEARANCE is the one number
  // you may need to tune — set it to your app's fixed footer height plus a small
  // breathing-room margin (e.g. 56px footer + 24px margin = 80).
  useEffect(() => {
    const FOOTER_CLEARANCE = 80;
    const MIN_PANEL_HEIGHT = 380;

    const updatePanelHeight = () => {
      if (!columnsRef.current) return;
      if (window.innerWidth < 1200) {
        setPanelHeight(null); // let mobile/tablet layouts size naturally
        return;
      }
      const top = columnsRef.current.getBoundingClientRect().top;
      const available = window.innerHeight - top - FOOTER_CLEARANCE;
      setPanelHeight(Math.max(MIN_PANEL_HEIGHT, Math.round(available)));
    };

    updatePanelHeight();
    window.addEventListener("resize", updatePanelHeight);
    return () => window.removeEventListener("resize", updatePanelHeight);
  }, [pageLoading, groupedBalances.length]);

  const fetchLeaveRequests = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/leaveRoute/leave_request/${personID}`, getAuthHeaders());
      setLeaveRequests(res.data);
    } catch (e) { console.error(e); }
  };
  const fetchLeaveTypes = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/leaveRoute/leave_table`, getAuthHeaders());
      setLeaveTypes(res.data);
    } catch (e) { console.error(e); }
    try {
      const d = new Date();
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const r = await axios.get(`${API_BASE_URL}/leaveRoute/leave_request/calendar/${personID}`, {
        ...getAuthHeaders(),
        params: { start: iso, end: iso },
      });
      setFilingProfile(r.data || null);
    } catch (e) { setFilingProfile(null); }
  };
  const fetchAssignments = async () => {
    if (!personID) return;
    try {
      const res = await axios.get(
        `${API_BASE_URL}/leaveRoute/leave_assignment/employee/${personID}`,
        getAuthHeaders(),
      );
      setAssignments(Array.isArray(res.data) ? res.data : []);
    } catch (e) { console.error(e); }
  };
  const fetchTransactionLogs = async () => {
    if (!personID) return;
    setTransactionLogsLoading(true);
    setTransactionLogsError("");
    try {
      const res = await axios.get(`${API_BASE_URL}/leaveRoute/leave_request/transactions/${personID}`, getAuthHeaders());
      setTransactionLogs(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      console.error(e);
      setTransactionLogsError("Failed to load transaction logs.");
      setTransactionLogs([]);
    } finally {
      setTransactionLogsLoading(false);
    }
  };

  useEffect(() => {
    if (transactionLogsModalOpen) fetchTransactionLogs();
  }, [transactionLogsModalOpen, personID]); // eslint-disable-line

  // ── Validation only — opens review modal ─────────────────────────────────────
  const handleAdd = async () => {
    if (!newLeaveRequest.leave_code) {
      showError("Missing Fields", "Please select a leave type.", { icon: WarningIcon, iconColor: "#F57C00", iconBg: "#FFF3E0" });
      return;
    }
    if (!selectedDates.length) {
      showError("Missing Fields", "Please pick at least one leave date.", { icon: WarningIcon, iconColor: "#F57C00", iconBg: "#FFF3E0" });
      return;
    }
    const unavailableDates = selectedDates.filter((date) =>
      leaveRequests.some((req) => {
        const reqDates = (req.leave_date || "").split(",").map((s) => s.trim());
        return reqDates.includes(date) && String(req.status) === "2";
      })
    );
    if (unavailableDates.length > 0) {
      showError("Unavailable Dates", "One or more selected dates conflict with existing HR-approved leave.");
      return;
    }
    openReview();
  };

  // ── Actual API submission — called by ReviewModal ─────────────────────────────
  const handleSubmitConfirmed = async () => {
    setLoading(true);
    try {
      await axios.post(
        `${API_BASE_URL}/leaveRoute/leave_request`,
        {
          employeeNumber: personID,
          leave_code: newLeaveRequest.leave_code,
          leave_dates: selectedDates,
          reason,
        },
        getAuthHeaders(),
      );
      setSuccessAction("Leave Request Submitted Successfully");
      setSuccessOpen(true);
      setTimeout(() => setSuccessOpen(false), 2000);
      await fetchLeaveRequests();
      await fetchAssignments();
      setNewLeaveRequest({ leave_code: "", leave_date: "" });
      setSelectedDates([]);
      setReason("");
      closeReview();
    } catch (err) {
      closeReview();
      showError("Submission Failed", err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelRequest = async (id) => {
    showConfirm({
      title: "Cancel Leave Request",
      message: "Are you sure you want to cancel this leave request? This action cannot be undone.",
      confirmLabel: "Cancel Request",
      confirmColor: "#C62828", confirmHoverColor: "#B71C1C",
      icon: CancelIcon, iconColor: "#C62828", iconBg: "#FFEBEE",
      onConfirm: async () => {
        setConfirmModal((p) => ({ ...p, loading: true }));
        try {
          const req = leaveRequests.find((r) => r.id === id);
          await axios.put(
            `${API_BASE_URL}/leaveRoute/leave_request/${id}`,
            { employeeNumber: req.employeeNumber, leave_code: req.leave_code, leave_date: req.leave_date, status: 4 },
            getAuthHeaders(),
          );
          setSuccessAction("Request Cancelled Successfully");
          setSuccessOpen(true);
          setTimeout(() => setSuccessOpen(false), 2000);
          await fetchLeaveRequests();
          await fetchAssignments();
        } catch (err) {
          showError("Error", err.response?.data?.error || err.message);
        } finally {
          closeConfirm();
        }
      },
    });
  };

  const filteredLeaveRequests = useMemo(() => {
    const search = reqSearchTerm.toLowerCase().trim();
    return leaveRequests
      .filter((request) => {
        if (monthFilter) {
          const m = String(new Date(request.leave_date).getMonth() + 1).padStart(2, "0");
          if (m !== monthFilter) return false;
        }
        if (leaveTypeFilter && request.leave_code !== leaveTypeFilter) return false;
        if (statusFilter && String(request.status) !== statusFilter) return false;
        if (search) {
          const desc = (leaveTypes.find((t) => t.leave_code === request.leave_code)?.leave_description || "").toLowerCase();
          const code = (request.leave_code || "").toLowerCase();
          if (!desc.includes(search) && !code.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.leave_date) - new Date(a.leave_date));
  }, [leaveRequests, monthFilter, leaveTypeFilter, statusFilter, reqSearchTerm, leaveTypes]);

  const statusCounts = useMemo(() => ({
    all: leaveRequests.length,
    "0": leaveRequests.filter((r) => String(r.status) === "0").length,
    "1": leaveRequests.filter((r) => String(r.status) === "1").length,
    "2": leaveRequests.filter((r) => String(r.status) === "2").length,
    "3": leaveRequests.filter((r) => String(r.status) === "3").length,
    "4": leaveRequests.filter((r) => String(r.status) === "4").length,
  }), [leaveRequests]);

  const clearRequestFilters = () => {
    setMonthFilter("");
    setLeaveTypeFilter("");
    setStatusFilter("");
    setReqSearchTerm("");
  };

  useEffect(() => { setReqPage(1); }, [monthFilter, leaveTypeFilter, statusFilter, reqSearchTerm]);

  const reqTotalPages = Math.max(1, Math.ceil(filteredLeaveRequests.length / reqPerPage));
  useEffect(() => { if (reqPage > reqTotalPages) setReqPage(reqTotalPages); }, [reqPage, reqTotalPages]);
  const paginatedLeaveRequests = filteredLeaveRequests.slice(
    (reqPage - 1) * reqPerPage,
    reqPage * reqPerPage,
  );

  const formatDate = (d) => {
    if (!d) return "N/A";
    const s = Array.isArray(d) ? d[0] : d.split(",")[0].trim();
    const [y, m, day] = s.split("-");
    return new Date(y, m - 1, day).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };

  // Renders a compact range like "Jun 9 – Jun 15, 2026 (5 days)" from a
  // comma-separated leave_date field, falling back gracefully for a single date.
  const formatDateRange = (d) => {
    if (!d) return { range: "N/A", count: 0 };
    const parts = (Array.isArray(d) ? d : d.split(",")).map((s) => s.trim()).filter(Boolean).sort();
    if (parts.length === 0) return { range: "N/A", count: 0 };
    const parseOne = (s) => {
      const [y, m, day] = s.split("-");
      return new Date(y, m - 1, day);
    };
    const first = parseOne(parts[0]);
    const last = parseOne(parts[parts.length - 1]);
    const startLabel = first.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const endLabel = last.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const range = parts.length > 1 ? `${startLabel} – ${endLabel}` : endLabel;
    return { range, count: parts.length };
  };

  const formatDateDisplayLocal = (dateStr) => {
    if (!dateStr) return "";
    const date = new Date(dateStr);
    return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  };

  const getTxKind = (log) => {
    const lower = (log.message || "").toLowerCase();
    if (lower.includes("deleted")) return "deleted";
    if (lower.includes("reversed") || lower.includes("reversal")) return "reversal";
    if (/\bhr\b/.test(lower) && lower.includes("approv")) return "hr_approved";
    if ((lower.includes("supervisor") || lower.includes("immediate")) && lower.includes("approv")) return "supervisor_approved";
    if (lower.includes("approv")) return "approved";
    if (lower.includes("reject") || lower.includes("denied") || lower.includes("deny")) return "denied";
    if (lower.includes("cancel")) return "cancelled";
    if (lower.includes("credit") && (lower.includes("added") || lower.includes("monthly"))) return "credit_added";
    if (lower.includes("balance") && (lower.includes("remaining") || lower.includes("adjusted"))) return "balance_update";
    if (lower.includes("assigned") && (lower.includes("leave") || lower.includes("hrs"))) return "assigned";
    if (lower.includes("submit") || lower.includes("request") || lower.includes("filed")) return "submitted";
    if (lower.includes("pending")) return "pending";
    return "activity";
  };

  const kindMap = {
    submitted: { label: "Submitted", color: T.accent, bg: T.accentFaint, Icon: AddIcon },
    pending: { label: "Pending", color: "#F57C00", bg: "#FFF8E1", Icon: AccessTime },
    supervisor_approved: { label: "Supervisor Approved", color: "#1565C0", bg: "#E3F2FD", Icon: CheckCircle },
    hr_approved: { label: "HR Approved", color: "#2E7D32", bg: "#E8F5E9", Icon: CheckCircle },
    approved: { label: "Approved", color: "#2E7D32", bg: "#E8F5E9", Icon: CheckCircle },
    denied: { label: "Denied", color: "#C62828", bg: "#FFEBEE", Icon: Block },
    cancelled: { label: "Cancelled", color: "#757575", bg: "#F5F5F5", Icon: CancelIcon },
    deleted: { label: "Deleted", color: "#C62828", bg: "#FFEBEE", Icon: DeleteIcon },
    reversal: { label: "VL Reversal", color: "#B71C1C", bg: "#FFEBEE", Icon: Block },
    credit_added: { label: "Credit Added", color: "#2E7D32", bg: "#E8F5E9", Icon: AddIcon },
    balance_update: { label: "Balance Update", color: "#1565C0", bg: "#E3F2FD", Icon: WalletIcon },
    assigned: { label: "Leave Assigned", color: "#1565C0", bg: "#E3F2FD", Icon: AddIcon },
    activity: { label: "Activity", color: "#546E7A", bg: "#ECEFF1", Icon: ScheduleIcon },
  };

  // Employees only see activity on requests they filed. HR/admin bookkeeping
  // (assignments, monthly credits, balance adjustments, payroll deletions, reversals)
  // is hidden from this view.
  const REQUEST_LOG_KINDS = ["submitted", "pending", "supervisor_approved", "hr_approved", "approved", "denied", "cancelled"];
  const visibleTransactionLogs = useMemo(
    () => transactionLogs.filter((log) => {
      const msg = String(log.message || "");
      // Earnings, ledger/balance movements and salary deductions are HR bookkeeping, not filed requests.
      if (/earnings|balance updated|balance unchanged|deducted|restored|assign|credit|salary|payroll|half-day|commutation|borrow|\bcto\b|service credit/i.test(msg)) {
        return /deleted leave request/i.test(msg);
      }
      const kind = getTxKind(log);
      if (kind === "deleted") return /leave request/i.test(log.message || "");
      return REQUEST_LOG_KINDS.includes(kind);
    }).reverse(), // newest first
    [transactionLogs], // eslint-disable-line
  );

  const filteredTransactionLogs = useMemo(() => {
    const search = txSearchTerm.toLowerCase().trim();
    return visibleTransactionLogs.filter((log) => {
      const kind = getTxKind(log);
      if (txActionFilter !== "all" && kind !== txActionFilter) return false;
      if (!search) return true;
      const message = String(log.message || "").toLowerCase();
      const actionLabel = String(kindMap[kind]?.label || "").toLowerCase();
      return message.includes(search) || actionLabel.includes(search);
    });
  }, [visibleTransactionLogs, txSearchTerm, txActionFilter]); // eslint-disable-line

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(Math.max(filteredTransactionLogs.length, 0) / AUDIT_LOGS_PER_PAGE));
    if (auditLogPage > maxPage) setAuditLogPage(maxPage);
  }, [auditLogPage, filteredTransactionLogs.length]); // eslint-disable-line

  useEffect(() => { setAuditLogPage(1); }, [txSearchTerm, txActionFilter]);

  if (accessLoading || pageLoading) return <Wireframe />;
  if (!hasAccess) return <AccessDenied />;

  return (
    <Fade in timeout={400}>
      <Box
        sx={{
          py: { xs: 1, md: 2 },
          mt: { xs: 0, md: -2 },
          mb: { xs: 1, md: 2 },
          width: "100vw",
          maxWidth: "100%",
          position: "relative",
          left: "49%",
          transform: "translateX(-48%)",
          px: { xs: 2, sm: 3, md: 6 },
          fontFamily: LR.font,
          "& .MuiTypography-root, & .MuiButton-root, & .MuiInputBase-root, & .MuiTab-root, & .MuiMenuItem-root": { fontFamily: "inherit" },
        }}
      >
        <Backdrop sx={{ color: "#fff", zIndex: (t) => t.zIndex.drawer + 1 }} open={loading}>
          <Box sx={{ textAlign: "center" }}>
            <CircularProgress color="inherit" size={48} thickness={4} />
            <Typography variant="body2" sx={{ mt: 1.5, color: "#fff" }}>Submitting…</Typography>
          </Box>
        </Backdrop>

        <SuccessfulOverlay open={successOpen} action={successAction} onClose={() => setSuccessOpen(false)} />

        <ErrorModal
          open={errorModal.open} onClose={closeError}
          title={errorModal.title} message={errorModal.message}
          icon={errorModal.icon} iconColor={errorModal.iconColor} iconBg={errorModal.iconBg}
        />
        <ConfirmModal
          open={confirmModal.open} onClose={closeConfirm} onConfirm={confirmModal.onConfirm}
          title={confirmModal.title} message={confirmModal.message}
          confirmLabel={confirmModal.confirmLabel}
          confirmColor={confirmModal.confirmColor} confirmHoverColor={confirmModal.confirmHoverColor}
          icon={confirmModal.icon} iconColor={confirmModal.iconColor} iconBg={confirmModal.iconBg}
          loading={confirmModal.loading}
        />

        {/* ── Review Modal ── */}
        <ReviewModal
          open={reviewModal.open}
          onClose={closeReview}
          onConfirm={handleSubmitConfirmed}
          loading={loading}
          personID={personID}
          userName={userName}
          leaveCode={newLeaveRequest.leave_code}
          leaveDescription={leaveTypes.find((t) => t.leave_code === newLeaveRequest.leave_code)?.leave_description || ""}
          selectedDates={selectedDates}
          reason={reason}
          remainingDays={reviewModal.remainingDays}
          accent={accentColor}
          accentDark={alpha(accentColor, 0.85)}
          warnings={[
            ...(unscheduledDates.length
              ? [`No official time schedule on ${unscheduledDates.map((u) => formatDateDisplay(u.date)).join(", ")}. You can still submit; HR will check these dates.`]
              : []),
            ...selectedFilingNotices,
            ...(selectedCategoryNote ? [selectedCategoryNote] : []),
          ]}
        />

        {/* ── Leave Ledger Modal (read-only view of the balance breakdown) ── */}
        <Modal open={ledgerModalOpen} onClose={() => setLedgerModalOpen(false)} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2, zIndex: 1400 }}>
          <Fade in={ledgerModalOpen}>
            <Box sx={{ ...modalPaperSx, maxWidth: 620 }}>
              <ModalHeader icon={LedgerIcon} title="Leave Ledger" subtitle="Balances are still being finalized" onClose={() => setLedgerModalOpen(false)} />
              <Box sx={{ p: 2.5, display: "grid", gridTemplateColumns: "1fr 1fr", rowGap: 2.5, columnGap: 2, maxHeight: "60vh", overflowY: "auto" }}>
                {groupedBalances.map((b) => {
                  const { icon: Icon, color, bg } = getBalanceStyle(b.code, b.description);
                  const remaining = parseFloat(b.totalDays);

                  return (
                    <Box key={b.code} sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
                      <Box sx={{ width: 40, height: 40, borderRadius: "50%", bgcolor: bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <Icon sx={{ fontSize: 19, color }} />
                      </Box>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: T.text, lineHeight: 1.25 }}>
                          {b.description}
                        </Typography>
                        <Typography sx={{ fontSize: "1.15rem", fontWeight: 800, color: T.text, lineHeight: 1.25 }}>
                          {remaining.toFixed(2)}
                        </Typography>
                        <Typography sx={{ fontSize: "0.68rem", color: T.faint }}>
                          days remaining
                        </Typography>
                        {b.asOf && (
                          <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: b.asOfCurrent ? AS_OF_GREEN : AS_OF_ORANGE }}>
                            as of {b.asOf}
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          </Fade>
        </Modal>

        {/* ── Page Header (matches Leave Request Management) ── */}
        <SectionCard sx={{ mb: 2, overflow: "hidden" }}>
          <Box sx={{ px: 3.5, py: 2.5, background: "linear-gradient(135deg, #fbeeee 0%, #f3e1e1 100%)", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 2 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
              <EventNote sx={{ fontSize: 26, color: T.accent }} />
              <Box>
                <Typography sx={{ fontSize: "1.3rem", fontWeight: 600, color: LR.title, lineHeight: 1.25 }}>Employee Leave Request</Typography>
                <Typography sx={{ fontSize: "0.74rem", color: T.muted, fontWeight: 400 }}>Submit and track your leave requests</Typography>
              </Box>
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
              <Box sx={{ px: 2, py: 0.6, borderRadius: 999, bgcolor: "#e6cfcf", border: `1px solid ${alpha(T.accent, 0.2)}` }}>
                <Typography sx={{ fontSize: "0.76rem", color: T.accentDark, fontWeight: 600 }}>{leaveRequests.length} {leaveRequests.length === 1 ? "record" : "records"}</Typography>
              </Box>
              <AccentButton
                onClick={() => { setTransactionLogsModalOpen(true); setAuditLogPage(1); }}
                variant="outlined"
                startIcon={<HistoryToggleOff sx={{ fontSize: "15px !important" }} />}
                sx={{ fontSize: "0.78rem", height: 34, borderRadius: "10px", bgcolor: "#fff", color: T.accent, borderColor: T.accentBorder, "&:hover": { bgcolor: T.accentFaint, transform: "none" } }}
              >
                Transaction logs
              </AccentButton>
              <Tooltip title="Refresh">
                <IconButton
                  onClick={() => window.location.reload()}
                  sx={{ bgcolor: "#fff", border: `1px solid ${T.accentBorder}`, color: T.accent, width: 34, height: 34, borderRadius: "10px", "&:hover": { bgcolor: T.accentFaint } }}
                >
                  <Refresh sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        </SectionCard>

        {/* ── Three Column ── */}
        <Grid ref={columnsRef} container spacing={2} alignItems="stretch">

          {/* ── LEFT: Leave Balances ── */}
          <Grid item xs={12} lg={3} sx={{ display: "flex" }}>
            <SectionCard sx={{ width: "100%", display: "flex", flexDirection: "column", height: panelHeight ? `${panelHeight}px` : "auto" }}>
              <Box sx={{ px: 2.5, py: 1.75, borderBottom: `1px solid ${T.divider}`, bgcolor: "#f8eeee", display: "flex", alignItems: "center", gap: 1.25, flexShrink: 0 }}>
                <Box sx={{ width: 28, height: 28, borderRadius: "8px", bgcolor: LR.tile, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <WalletIcon sx={{ fontSize: 16, color: T.accent }} />
                </Box>
                <Typography sx={{ fontSize: "0.88rem", fontWeight: 700, color: LR.title }}>Leave balances</Typography>
                <Box sx={{ flex: 1 }} />
                <Typography sx={{ fontSize: "0.68rem", color: T.muted }}>days remaining</Typography>
              </Box>
              <Box sx={{ flexGrow: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                {groupedBalances.length === 0 ? (
                  <Typography sx={{ py: 4, px: 2, color: T.muted, fontSize: "0.82rem", textAlign: "center" }}>
                    No balance information available.
                  </Typography>
                ) : (
                  groupedBalances.map((balance, idx) => {
                    const { icon: Icon, color, bg } = getBalanceStyle(balance.code, balance.description);
                    const remaining = parseFloat(balance.totalDays);
                    return (
                      <Box key={balance.code} sx={{ px: 2.5, py: 1.4, display: "flex", alignItems: "center", gap: 1.5, bgcolor: idx % 2 === 0 ? T.rowEven : T.rowOdd, borderBottom: `1px solid ${T.divider}`, "&:hover": { bgcolor: T.rowHover } }}>
                        <Box sx={{ width: 36, height: 36, borderRadius: "10px", bgcolor: bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          <Icon sx={{ fontSize: 19, color }} />
                        </Box>
                        <Box sx={{ minWidth: 0, flex: 1 }}>
                          <Typography sx={{ fontSize: "0.8rem", fontWeight: 700, color: T.text, lineHeight: 1.3 }} noWrap>{balance.description}</Typography>
                          <Box component="span" sx={{ display: "inline-block", mt: 0.25, px: 0.75, py: 0.1, borderRadius: 1, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, fontSize: "0.62rem", fontWeight: 800, color: T.accent }}>{balance.code}</Box>
                        </Box>
                        <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: 0 }}>
                          <Typography sx={{ fontSize: "1.25rem", fontWeight: 700, color: T.text, lineHeight: 1 }}>{remaining.toFixed(2)}</Typography>
                          {balance.asOf && (
                            <Box component="span" sx={{ mt: 0.5, px: 0.9, py: 0.15, borderRadius: 999, fontSize: "0.66rem", fontWeight: 700, whiteSpace: "nowrap",
                              color: balance.asOfCurrent ? AS_OF_GREEN : AS_OF_ORANGE,
                              bgcolor: alpha(balance.asOfCurrent ? AS_OF_GREEN : AS_OF_ORANGE, 0.1),
                              border: `1px solid ${alpha(balance.asOfCurrent ? AS_OF_GREEN : AS_OF_ORANGE, 0.4)}` }}>
                              as of {balance.asOf}
                            </Box>
                          )}
                        </Box>
                      </Box>
                    );
                  })
                )}
                <Box sx={{ flexGrow: 1 }} />
                <Box sx={{ m: 2, px: 1.75, py: 1.25, borderRadius: "12px", bgcolor: LR.panelBg, border: `1px solid ${LR.cardLine}`, borderLeft: `3px solid ${T.accent}` }}>
                  <Typography sx={{ fontSize: "0.72rem", color: T.muted, lineHeight: 1.55 }}>
                    Your balances are being carefully migrated and finalized, and the figures shown may be refined as each record is confirmed. Thank you for your patience. Balances are for reference; HR decides the final deduction once your request is approved.
                  </Typography>
                </Box>
              </Box>
              {groupedBalances.length > 0 && (
                <Box sx={{ px: 2.5, py: 1.25, bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
                  <Typography sx={{ fontSize: "0.74rem", color: T.muted }}>Total credits</Typography>
                  <Typography sx={{ fontSize: "0.9rem", fontWeight: 800, color: T.accentMid }}>
                    {groupedBalances.reduce((sum, b) => sum + (parseFloat(b.totalDays) || 0), 0).toFixed(2)}
                  </Typography>
                </Box>
              )}
            </SectionCard>
          </Grid>

          {/* ── MIDDLE: Submit Form ── */}
          <Grid item xs={12} lg={4} sx={{ display: "flex" }}>
            <SectionCard sx={{ width: "100%", display: "flex", flexDirection: "column", height: panelHeight ? `${panelHeight}px` : "auto" }}>
              <Box sx={{ px: 2.5, py: 1.75, borderBottom: `1px solid ${T.divider}`, display: "flex", alignItems: "center", gap: 1.25, bgcolor: "#f8eeee", flexShrink: 0 }}>
                <Box sx={{ width: 28, height: 28, borderRadius: "8px", bgcolor: LR.tile, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <SendIcon sx={{ fontSize: 15, color: T.accent, transform: "rotate(-25deg)" }} />
                </Box>
                <Typography sx={{ fontSize: "0.88rem", fontWeight: 700, color: LR.title }}>Submit new leave request</Typography>
                <Box sx={{ flex: 1 }} />
                <Typography sx={{ fontSize: "0.68rem", color: T.muted }}><Box component="span" sx={{ color: "#c62828" }}>*</Box> required</Typography>
              </Box>
              <Box
                sx={{
                  px: 3.5, py: 3, flexGrow: 1, overflowY: "auto",
                  display: "flex", flexDirection: "column", gap: 0,
                  "&::-webkit-scrollbar": { width: 4 },
                  "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 },
                }}
              >
                <Box sx={{ mb: 2 }}>
                  <Typography sx={{ fontSize: "0.8rem", fontWeight: 600, color: T.text, mb: 0.75 }}>
                    Leave Type <Box component="span" sx={{ color: "#c62828" }}>*</Box>
                  </Typography>
                  <FormControl fullWidth size="small">
                    <Select
                      value={newLeaveRequest.leave_code}
                      onChange={(e) => { setNewLeaveRequest((p) => ({ ...p, leave_code: e.target.value })); setSelectedDates([]); }}
                      displayEmpty
                      sx={selectSx}
                      renderValue={(v) =>
                        v ? (
                          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                            <Box sx={{ px: 1, py: 0.2, borderRadius: 1, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                              <Typography sx={{ fontSize: "0.7rem", fontWeight: 800, color: T.accent }}>{v}</Typography>
                            </Box>
                            <Typography sx={{ fontSize: "0.875rem" }}>
                              {leaveTypes.find((t) => t.leave_code === v)?.leave_description || ""}
                            </Typography>
                          </Box>
                        ) : (
                          <Typography sx={{ fontSize: "0.875rem", color: T.faint }}>Select leave type</Typography>
                        )
                      }
                    >
                      <MenuItem value=""><em>Select Leave Type</em></MenuItem>
                      {fileableLeaveTypes.map((type) => {
                        const note = categoryLeaveNote(type.leave_code, filingProfile?.cscCategory);
                        return (
                          <MenuItem key={type.id} value={type.leave_code}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              <Box sx={{ px: 1, py: 0.2, borderRadius: 1, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                                <Typography sx={{ fontSize: "0.7rem", fontWeight: 800, color: T.accent }}>{type.leave_code}</Typography>
                              </Box>
                              <Typography sx={{ fontSize: "0.875rem" }}>{type.leave_description}</Typography>
                              {note && (
                                <Box sx={{ ml: 1, px: 0.75, py: 0.1, borderRadius: 1, bgcolor: "#fff4e5", border: "1px solid #ffd8a8" }}>
                                  <Typography sx={{ fontSize: "0.62rem", fontWeight: 700, color: "#8a5a00" }}>Existing balance only</Typography>
                                </Box>
                              )}
                            </Box>
                          </MenuItem>
                        );
                      })}
                    </Select>
                  </FormControl>
                  {noLeaveBenefits && (
                    <Alert severity="warning" sx={{ mt: 1, py: 0.25, fontSize: "0.74rem" }}>
                      Job Order / Contract of Service workers have no leave benefits (CSC-COA-DBM JC 1 s.2017), so leave requests can't be filed.
                    </Alert>
                  )}
                  {selectedCategoryNote && (
                    <Typography sx={{ fontSize: "0.7rem", color: "#8a5a00", mt: 0.6 }}>{selectedCategoryNote}</Typography>
                  )}
                </Box>

                <Box sx={{ mb: 1 }}>
                  <Typography sx={{ fontSize: "0.8rem", fontWeight: 600, color: T.text, mb: 0.75 }}>
                    Leave Date(s) <Box component="span" sx={{ color: "#c62828" }}>*</Box>
                  </Typography>
                  <AccentButton
                    variant="outlined"
                    onClick={() => setDateModalOpen(true)}
                    fullWidth
                    startIcon={<CalendarIcon sx={{ fontSize: "16px !important", color: T.faint }} />}
                    sx={{
                      height: 42, border: `1px solid ${T.divider}`,
                      color: selectedDates.length ? T.text : T.faint,
                      justifyContent: "flex-start", px: 1.5, fontWeight: 500,
                      bgcolor: "#fff",
                      "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent, color: T.accent, transform: "none" },
                    }}
                  >
                    <Typography sx={{ fontSize: "0.875rem" }}>
                      {selectedDates.length > 0 ? `${selectedDates.length} date(s) selected` : "Select start and end date"}
                    </Typography>
                  </AccentButton>
                  <Typography sx={{ fontSize: "0.72rem", color: T.faint, mt: 0.6 }}>
                    Select both start and end dates of your leave.
                  </Typography>
                  {isSickLeave() && (
                    <Typography sx={{ fontSize: "0.68rem", color: "#1565C0", mt: 0.5, fontStyle: "italic" }}>
                      * Past dates allowed for sick leave
                    </Typography>
                  )}
                  <LeaveDatePicker
                    open={dateModalOpen}
                    onClose={() => { setNewLeaveRequest((p) => ({ ...p, leave_date: selectedDates.join(",") })); setDateModalOpen(false); }}
                    selectedDates={selectedDates}
                    setSelectedDates={setSelectedDates}
                    accentColor={T.accent}
                    accentDark={T.accentDark}
                    primaryColor="#fdf5f5"
                    secondaryColor="#f0dede"
                    allowPastDates={isSickLeave()}
                    leaveType={newLeaveRequest.leave_code}
                    leaveRequests={leaveRequests}
                    maxSelectableDates={null}
                    employeeNumber={personID || null}
                    onUnscheduledChange={setUnscheduledDates}
                  />
                  {unscheduledDates.length > 0 && (
                    <Alert severity="warning" sx={{ mt: 1, py: 0.25, fontSize: "0.74rem" }}>
                      No official time schedule on {unscheduledDates.map((u) => u.date).join(", ")}. You can still submit; HR will check these dates.
                    </Alert>
                  )}
                  {selectedFilingNotices.map((n) => (
                    <Alert key={n} severity="info" sx={{ mt: 1, py: 0.25, fontSize: "0.74rem" }}>{n}</Alert>
                  ))}
                </Box>

                <Box sx={{ mb: 2, mt: 1.75 }}>
                  <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: T.text, mb: 0.75 }}>Selected Dates</Typography>
                  <Box
                    sx={{
                      minHeight: 44, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.75,
                      p: 1.5, border: `1px solid ${T.divider}`, borderRadius: 2, bgcolor: "#fafafa",
                    }}
                  >
                    {selectedDates.length > 0 ? (
                      selectedDates.map((date) => {
                        const isHRApproved = leaveRequests.some(
                          (req) =>
                            (req.leave_date || "").split(",").map((s) => s.trim()).includes(date) &&
                            String(req.status) === "2",
                        );
                        const chip = (
                          <Chip
                            key={date}
                            size="small"
                            label={formatDateDisplayLocal(date)}
                            onDelete={isHRApproved ? undefined : () => setSelectedDates((prev) => prev.filter((d) => d !== date))}
                            sx={{
                              bgcolor: isHRApproved ? alpha("#C62828", 0.1) : alpha("#2E7D32", 0.1),
                              color: isHRApproved ? "#C62828" : "#2E7D32",
                              fontWeight: 600, fontSize: "0.75rem", height: 24,
                              border: `1px solid ${alpha(isHRApproved ? "#C62828" : "#2E7D32", 0.25)}`,
                            }}
                            disabled={isHRApproved}
                          />
                        );
                        return isHRApproved ? (
                          <Tooltip key={date} title="HR-approved leave already exists on this date." arrow>
                            <span>{chip}</span>
                          </Tooltip>
                        ) : chip;
                      })
                    ) : (
                      <Typography sx={{ fontSize: "0.78rem", color: T.faint }}>No dates selected</Typography>
                    )}
                  </Box>
                </Box>

                <Box sx={{ mb: 1 }}>
                  <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: T.text, mb: 0.75 }}>
                    Reason / Purpose <Box component="span" sx={{ color: T.faint, fontWeight: 400 }}>(Optional)</Box>
                  </Typography>
                  <FieldInput
                    value={reason}
                    onChange={(e) => setReason(e.target.value.slice(0, 255))}
                    placeholder="Write reason for leave…"
                    fullWidth
                    multiline
                    minRows={3}
                    inputProps={{ maxLength: 255 }}
                  />
                  <Typography sx={{ fontSize: "0.68rem", color: T.faint, mt: 0.5, textAlign: "right" }}>
                    {reason.length} / 255
                  </Typography>
                </Box>

                <Box sx={{ flexGrow: 1 }} />

                <AccentButton
                  onClick={handleAdd}
                  variant="contained"
                  fullWidth
                  startIcon={<SendIcon sx={{ fontSize: "15px !important" }} />}
                  disabled={loading || noLeaveBenefits}
                  sx={{
                    height: 44, bgcolor: T.accent, color: "#fff", fontWeight: 600, mt: 1,
                    "&:hover": { bgcolor: T.accentDark },
                    "&:disabled": { bgcolor: "#e0e0e0 !important", color: "#9e9e9e !important" },
                  }}
                >
                  Submit Leave Request
                </AccentButton>
              </Box>
            </SectionCard>
          </Grid>

          {/* ── RIGHT: Records ── */}
          <Grid item xs={12} lg={5} sx={{ display: "flex" }}>
            <SectionCard sx={{ width: "100%", display: "flex", flexDirection: "column", height: panelHeight ? `${panelHeight}px` : "auto" }}>
              <Box sx={{ px: 2.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: "#f8eeee", flexShrink: 0 }}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2, flexWrap: "wrap", gap: 1.5 }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
                    <Box sx={{ width: 30, height: 30, borderRadius: "8px", bgcolor: LR.tile, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <TableRowsIcon sx={{ fontSize: 16, color: T.accent }} />
                    </Box>
                    <Typography sx={{ fontSize: "0.95rem", fontWeight: 700, color: LR.title }}>My leave request records</Typography>
                    <Button href="/leave-form" size="small">Approved leave forms</Button>
                  </Box>
                  <AccentButton
                    onClick={clearRequestFilters}
                    variant="outlined"
                    startIcon={<FilterAltIcon sx={{ fontSize: "14px !important" }} />}
                    sx={{ fontSize: "0.74rem", height: 32, borderRadius: "10px", color: T.accent, borderColor: T.accentBorder, bgcolor: "#fff", "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent, transform: "none" } }}
                  >
                    Clear filters
                  </AccentButton>
                </Box>

                <Box sx={{ display: "flex", alignItems: "flex-end", gap: 1, flexWrap: "wrap", mb: 1.5 }}>
                  <FormControl size="small" sx={{ minWidth: 120 }}>
                    <Select value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} displayEmpty sx={{ ...selectSx, fontSize: "0.78rem", fontWeight: 600 }} renderValue={(v) => v ? months.find((m) => m.value === v)?.label : "All months"}>
                      {months.map((m) => <MenuItem key={m.value} value={m.value}>{m.label}</MenuItem>)}
                    </Select>
                  </FormControl>
                  <FormControl size="small" sx={{ minWidth: 130 }}>
                    <Select value={leaveTypeFilter} onChange={(e) => setLeaveTypeFilter(e.target.value)} displayEmpty sx={{ ...selectSx, fontSize: "0.78rem", fontWeight: 600 }} renderValue={(v) => v || "All types"}>
                      <MenuItem value=""><em>All types</em></MenuItem>
                      {leaveTypes.map((t) => <MenuItem key={t.id} value={t.leave_code}>{t.leave_code} — {t.leave_description}</MenuItem>)}
                    </Select>
                  </FormControl>
                  <Box sx={{ flex: 1 }} />
                </Box>

                <FieldInput
                  value={reqSearchTerm}
                  onChange={(e) => setReqSearchTerm(e.target.value)}
                  placeholder="Search requests…"
                  size="small"
                  fullWidth
                  sx={{ mb: 1.5 }}
                  InputProps={{ startAdornment: <SearchIcon sx={{ fontSize: 15, color: T.muted, mr: 1 }} /> }}
                />

                <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
                  {[
                    { label: "All", value: "", count: statusCounts.all, color: T.accent },
                    { label: "Pending", value: "0", count: statusCounts["0"], color: "#E65100" },
                    { label: "Supervisor", value: "1", count: statusCounts["1"], color: "#1565C0" },
                    { label: "HR", value: "2", count: statusCounts["2"], color: "#2E7D32" },
                    { label: "Denied", value: "3", count: statusCounts["3"], color: "#C62828" },
                    { label: "Cancelled", value: "4", count: statusCounts["4"], color: "#757575" },
                  ].map((f) => {
                    const active = statusFilter === f.value;
                    return (
                      <Box key={f.label} component="button" type="button" onClick={() => setStatusFilter(f.value)}
                        sx={{ flex: 1, minWidth: 96, height: 36, display: "flex", alignItems: "center", justifyContent: "center", gap: 0.75, borderRadius: "10px", cursor: "pointer", fontFamily: "inherit", fontSize: "0.76rem", fontWeight: 700,
                          bgcolor: active ? f.color : alpha(f.color, 0.07), color: active ? "#fff" : f.color, border: `1px solid ${active ? f.color : alpha(f.color, 0.4)}`, transition: "all 0.15s", "&:hover": { bgcolor: active ? f.color : alpha(f.color, 0.14) } }}>
                        <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: "currentColor" }} />
                        {f.label}
                        <Box component="span" sx={{ fontSize: "0.66rem", fontWeight: 700, px: 0.9, py: 0.1, borderRadius: 999, bgcolor: active ? "rgba(255,255,255,0.22)" : alpha(f.color, 0.12) }}>{f.count}</Box>
                      </Box>
                    );
                  })}
                </Box>
              </Box>

              <Box sx={{ px: 3.5, py: 1.1, display: "grid", gridTemplateColumns: "84px minmax(0,1.1fr) minmax(0,1fr) 132px 66px", gap: 1, alignItems: "center", bgcolor: "#f8eeee", borderBottom: `1px solid ${T.divider}`, flexShrink: 0 }}>
                {["Leave Type", "Date", "Submitted", "Status", "Action"].map((col) => (
                  <Typography key={col} sx={{ fontSize: "0.64rem", fontWeight: 700, color: "#8c8c8c", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                    {col}
                  </Typography>
                ))}
              </Box>
              <Box sx={{ flexGrow: 1, overflowY: "auto", "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                {filteredLeaveRequests.length === 0 ? (
                  <Box sx={{ py: 10, textAlign: "center" }}>
                    <Box sx={{ width: 64, height: 64, borderRadius: "50%", bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "center", mx: "auto", mb: 2 }}>
                      <EventNote sx={{ fontSize: 28, color: alpha(T.accent, 0.3) }} />
                    </Box>
                    <Typography sx={{ fontSize: "0.88rem", fontWeight: 600, color: T.muted, mb: 0.5 }}>No leave requests found</Typography>
                    <Typography sx={{ fontSize: "0.78rem", color: T.faint }}>
                      {monthFilter || leaveTypeFilter || statusFilter || reqSearchTerm ? "Try adjusting your filters" : "Submit your first request using the form"}
                    </Typography>
                  </Box>
                ) : (
                  paginatedLeaveRequests.map((req, idx) => {
                    const canCancel = String(req.status) === "0";
                    const typeDesc = leaveTypes.find((t) => t.leave_code === req.leave_code)?.leave_description || req.leave_code;
                    const { range, count } = formatDateRange(req.leave_date);
                    return (
                      <Box
                        key={req.id}
                        sx={{
                          px: 3.5, py: 1.6,
                          display: "grid", gridTemplateColumns: "84px minmax(0,1.1fr) minmax(0,1fr) 132px 66px",
                          gap: 1, alignItems: "center",
                          bgcolor: idx % 2 === 0 ? T.rowEven : T.rowOdd,
                          borderBottom: `1px solid ${T.divider}`,
                          "&:last-child": { borderBottom: "none" },
                          "&:hover": { bgcolor: T.rowHover },
                        }}
                      >
                        <Box>
                          <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.25 }}>
                            <Box sx={{ px: 0.75, py: 0.15, borderRadius: 1, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                              <Typography sx={{ fontSize: "0.65rem", fontWeight: 800, color: T.accent }}>{req.leave_code}</Typography>
                            </Box>
                          </Box>
                          <Typography sx={{ fontSize: "0.72rem", color: T.muted }} noWrap>{typeDesc}</Typography>
                        </Box>
                        <Box>
                          <Typography sx={{ fontSize: "0.8rem", color: T.text, fontWeight: 600 }}>{range}</Typography>
                          <Typography sx={{ fontSize: "0.7rem", color: T.faint }}>({count} day{count !== 1 ? "s" : ""})</Typography>
                        </Box>
                        <Box>
                          <Typography sx={{ fontSize: "0.78rem", color: T.text }}>
                            {req.created_at ? new Date(req.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "N/A"}
                          </Typography>
                          <Typography sx={{ fontSize: "0.7rem", color: T.faint }}>
                            {req.created_at ? new Date(req.created_at).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : ""}
                          </Typography>
                        </Box>
                        <StatusPill status={req.status} />
                        <Box>
                          {canCancel ? (
                            <AccentButton
                              size="small" variant="outlined"
                              onClick={() => handleCancelRequest(req.id)}
                              sx={{
                                fontSize: "0.7rem", px: 1, py: 0.35, height: 26, minWidth: 0,
                                borderColor: alpha("#C62828", 0.3), color: "#C62828",
                                "&:hover": { bgcolor: alpha("#C62828", 0.06), borderColor: "#C62828", transform: "none" },
                              }}
                            >
                              Cancel
                            </AccentButton>
                          ) : (
                            <Typography sx={{ fontSize: "0.8rem", color: T.faint }}>—</Typography>
                          )}
                        </Box>
                      </Box>
                    );
                  })
                )}
              </Box>

              {filteredLeaveRequests.length > 0 && (
                <PagerFooter
                  from={(reqPage - 1) * reqPerPage + 1}
                  to={Math.min(reqPage * reqPerPage, filteredLeaveRequests.length)}
                  total={filteredLeaveRequests.length}
                  noun="records"
                  rowsPerPage={reqPerPage}
                  rowOptions={[4, 6, 12, 24]}
                  onRowsPerPage={(n) => { setReqPerPage(n); setReqPage(1); }}
                  page={reqPage}
                  totalPages={reqTotalPages}
                  onPage={setReqPage}
                />
              )}
            </SectionCard>
          </Grid>
        </Grid>

        {/* ── Transaction Logs Modal ── */}
        <Modal
          open={transactionLogsModalOpen}
          onClose={() => setTransactionLogsModalOpen(false)}
          sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2 }}
        >
          <Fade in={transactionLogsModalOpen}>
            <Box sx={{ ...modalPaperSx, maxWidth: 620, maxHeight: "90vh" }}>
              <ModalHeader icon={HistoryToggleOff} title="Transaction Logs"
                subtitle={filteredTransactionLogs.length > 0 ? `${filteredTransactionLogs.length} of ${visibleTransactionLogs.length} recorded action(s)` : "All activity on your leave requests"}
                onClose={() => setTransactionLogsModalOpen(false)} />
              <Box sx={{ px: 3, py: 2, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.divider}`, display: "flex", flexDirection: "column", gap: 1.25 }}>
                <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                  <Box sx={{ position: "relative", flex: 1, minWidth: 200 }}>
                    <ManageSearchIcon sx={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", fontSize: 16, color: T.faint, pointerEvents: "none" }} />
                    <FieldInput
                      value={txSearchTerm}
                      onChange={(e) => setTxSearchTerm(e.target.value)}
                      placeholder="Search activity…"
                      size="small"
                      fullWidth
                      sx={{ "& .MuiOutlinedInput-root": { pl: 1.5 } }}
                    />
                  </Box>
                  <AccentButton
                    onClick={() => setTxSearchTerm("")}
                    variant="outlined"
                    startIcon={<FilterAltIcon sx={{ fontSize: "14px !important" }} />}
                    sx={{ fontSize: "0.74rem", color: T.accent, borderColor: T.accentBorder, bgcolor: "#fff", "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent, transform: "none" } }}
                  >
                    Clear
                  </AccentButton>
                </Box>
                <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
                  {[
                    { label: "All actions", value: "all" },
                    { label: "Submitted", value: "submitted" },
                    { label: "Supervisor", value: "supervisor_approved" },
                    { label: "HR approved", value: "hr_approved" },
                    { label: "Denied", value: "denied" },
                    { label: "Cancelled", value: "cancelled" },
                  ].map((opt) => (
                    <Box
                      key={opt.value}
                      onClick={() => setTxActionFilter(opt.value)}
                      sx={{
                        px: 1.35, py: 0.45, borderRadius: 999, cursor: "pointer", fontSize: "0.72rem", fontWeight: 700,
                        border: `1px solid ${txActionFilter === opt.value ? T.accent : T.accentBorder}`,
                        color: txActionFilter === opt.value ? "#fff" : T.accent,
                        bgcolor: txActionFilter === opt.value ? T.accent : "#fff",
                        transition: "all 0.15s ease",
                        "&:hover": { bgcolor: txActionFilter === opt.value ? T.accentDark : T.accentFaint },
                      }}
                    >
                      {opt.label}
                    </Box>
                  ))}
                </Box>
              </Box>

              <Box sx={{ px: 3, py: 2.5, overflowY: "auto", flexGrow: 1, bgcolor: T.accentFaint, "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                {transactionLogsLoading ? (
                  <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                    {[...Array(AUDIT_LOGS_PER_PAGE)].map((_, i) => (
                      <Box key={i} sx={{ p: 2.5, borderRadius: 2, bgcolor: "#fff", border: `1px solid ${T.accentBorder}` }}>
                        <Bone w={90} h={16} sx={{ mb: 1 }} />
                        <Bone w="80%" h={12} sx={{ mb: 0.75 }} />
                        <Bone w="55%" h={12} />
                      </Box>
                    ))}
                  </Box>
                ) : transactionLogsError ? (
                  <Alert severity="error" sx={{ borderRadius: 2 }}>{transactionLogsError}</Alert>
                ) : filteredTransactionLogs.length === 0 ? (
                  <Box sx={{ py: 10, textAlign: "center" }}>
                    <Box sx={{ width: 72, height: 72, borderRadius: "50%", bgcolor: "rgba(255,255,255,0.8)", display: "flex", alignItems: "center", justifyContent: "center", mx: "auto", mb: 2 }}>
                      <HistoryToggleOff sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
                    </Box>
                    <Typography sx={{ fontSize: "0.9rem", fontWeight: 600, color: T.muted }}>
                      {visibleTransactionLogs.length === 0 ? "No activity yet." : "No logs match your filters."}
                    </Typography>
                    <Typography sx={{ fontSize: "0.78rem", color: T.faint }}>
                      {visibleTransactionLogs.length === 0 ? "Actions on your leave requests will appear here." : "Try a different search or action filter."}
                    </Typography>
                  </Box>
                ) : (
                  (() => {
                    const totalPages = Math.max(1, Math.ceil(filteredTransactionLogs.length / AUDIT_LOGS_PER_PAGE));
                    const paginated = filteredTransactionLogs.slice(
                      (auditLogPage - 1) * AUDIT_LOGS_PER_PAGE,
                      auditLogPage * AUDIT_LOGS_PER_PAGE,
                    );
                    return (
                      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
                        <Box sx={{ bgcolor: "#fff", borderRadius: 2, border: `1px solid ${T.accentBorder}`, overflow: "hidden" }}>
                        {paginated.map((log) => {
                          const kind = getTxKind(log);
                          const { label, color, bg, Icon } = kindMap[kind] || kindMap.activity;
                          const loggedAt = log.created_at || log.createdAt || log.timestamp;
                          const timeLabel = loggedAt
                            ? (() => {
                                const d = new Date(loggedAt);
                                return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} • ${d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
                              })()
                            : null;
                          const raw = (log.message || "").trim();
                          // Redact actor name inside the message for employee-facing view.
                          // Example: "Juan Dela Cruz (20134507) assigned ..." → "20134507 assigned ..."
                          // The employee's own actions read "You ..."; supervisor/HR actions show only the employee number.
                          const redactedRaw = raw.replace(/^([^(]*?)\s*\((\d+)\)\s+/, (m, name, id) =>
                            String(id) === String(personID) && name.trim() && !/^(immediate supervisor|hr officer)\b/i.test(name.trim())
                              ? "You "
                              : `${id} `)
                            .replace(/^You cancelled their\b/, "You cancelled your");
                          // Split a trailing "Reason: ..." so it can be shown on its own line.
                          const reasonMatch = redactedRaw.match(/^([\s\S]*?)\s*\bReason:\s*([\s\S]*)$/i);
                          const mainText = (reasonMatch ? reasonMatch[1] : redactedRaw)
                            // Hide internal request IDs: "(leave request #35)" → "", "leave request #35" → "leave request"
                            .replace(/\s*\((?:leave )?request #\d+\)/gi, "")
                            .replace(/\b(leave request)\s*#\d+/gi, "$1")
                            // "(2 day(s))" → "(2 days)"
                            .replace(/\((\d+(?:\.\d+)?)\s*day\(s\)\)/gi, (m, n) => `(${n} ${Number(n) === 1 ? "day" : "days"})`)
                            // 2026-02-10 → Feb 10, 2026
                            .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => {
                              const dt = new Date(Number(y), Number(mo) - 1, Number(d));
                              return Number.isNaN(dt.getTime())
                                ? m
                                : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                            })
                            .trim();
                          const reasonText = reasonMatch ? reasonMatch[2].trim().replace(/\.$/, "") : "";
                          const sentence =
                            (mainText.charAt(0).toUpperCase() + mainText.slice(1)) +
                            (mainText.endsWith(".") ? "" : ".");

                          return (
                            <Box
                              key={`log-${log.id}`}
                              sx={{
                                display: "flex", gap: 1.5, px: 2, py: 1.5,
                                borderBottom: `1px solid ${T.divider}`,
                                "&:last-of-type": { borderBottom: "none" },
                                "&:hover": { bgcolor: alpha(color, 0.04) },
                              }}
                            >
                              <Box sx={{ width: 28, height: 28, borderRadius: "50%", bgcolor: bg, border: `1px solid ${alpha(color, 0.25)}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, mt: 0.25 }}>
                                <Icon sx={{ fontSize: 14, color }} />
                              </Box>
                              <Box sx={{ minWidth: 0, flex: 1 }}>
                                <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1, flexWrap: "wrap" }}>
                                  <Typography sx={{ fontSize: "0.8rem", fontWeight: 700, color, lineHeight: 1.4 }}>{label}</Typography>
                                  {timeLabel && <Typography sx={{ fontSize: "0.7rem", color: T.faint, whiteSpace: "nowrap" }}>{timeLabel}</Typography>}
                                </Box>
                                <Typography sx={{ fontSize: "0.8rem", color: T.text, lineHeight: 1.5, mt: 0.25, wordBreak: "break-word" }}>{sentence}</Typography>
                                {reasonText && (
                                  <Typography sx={{ fontSize: "0.76rem", color: T.faint, lineHeight: 1.5, mt: 0.5, wordBreak: "break-word" }}>
                                    <Box component="span" sx={{ fontWeight: 700 }}>Reason:</Box> {reasonText}
                                  </Typography>
                                )}
                              </Box>
                            </Box>
                          );
                        })}
                        </Box>

                        {totalPages > 1 && (
                          <Box sx={{ mt: 1, pt: 2, borderTop: `1px solid ${T.divider}`, display: "flex", alignItems: "center", justifyContent: "center", gap: 1, flexWrap: "wrap" }}>
                            <IconButton
                              size="small"
                              disabled={auditLogPage === 1}
                              onClick={() => setAuditLogPage((p) => p - 1)}
                              sx={{ width: 32, height: 32, borderRadius: 1.5, border: `1px solid ${auditLogPage === 1 ? T.divider : T.accentBorder}`, color: auditLogPage === 1 ? T.faint : T.accent }}
                            >
                              <NavigateBefore sx={{ fontSize: 16 }} />
                            </IconButton>
                            <Box sx={{ fontSize: "0.78rem", fontWeight: 700, color: T.accent, px: 1.25, py: 0.45, borderRadius: 1.5, bgcolor: "#fff", border: `1px solid ${T.accentBorder}` }}>
                              Page {auditLogPage} of {totalPages}
                            </Box>
                            <IconButton
                              size="small"
                              disabled={auditLogPage === totalPages}
                              onClick={() => setAuditLogPage((p) => p + 1)}
                              sx={{ width: 32, height: 32, borderRadius: 1.5, border: `1px solid ${auditLogPage === totalPages ? T.divider : T.accentBorder}`, color: auditLogPage === totalPages ? T.faint : T.accent }}
                            >
                              <NavigateNext sx={{ fontSize: 16 }} />
                            </IconButton>
                          </Box>
                        )}
                      </Box>
                    );
                  })()
                )}
              </Box>
            </Box>
          </Fade>
        </Modal>

        {/* Scroll to Top */}
        <Fade in={showScrollTop}>
          <Box
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            sx={{
              position: "fixed", bottom: 24, right: 24, zIndex: 1000,
              width: 40, height: 40, borderRadius: "50%",
              bgcolor: T.accent, color: "#fff",
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer",
              boxShadow: "0 2px 8px rgba(0,0,0,0.18)",
              transition: "all 0.3s ease",
              "&:hover": { bgcolor: T.accentDark, transform: "translateY(-2px)" },
            }}
          >
            <KeyboardArrowUp sx={{ fontSize: 20 }} />
          </Box>
        </Fade>
      </Box>
    </Fade>
  );
};

export default LeaveRequestUser;