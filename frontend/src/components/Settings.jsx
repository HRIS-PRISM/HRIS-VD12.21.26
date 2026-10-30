import API_BASE_URL from "../apiConfig";
import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import { useNavigate, useLocation } from "react-router-dom";
import { getUserInfo, recordServerLogout } from "../utils/auth";
import {
  Alert, TextField, Button, Box, Typography, InputAdornment, IconButton, Rating,
  Checkbox, FormControlLabel, Switch, Accordion, AccordionSummary, AccordionDetails,
  Chip, Grid, Dialog, DialogContent, DialogActions, Select, MenuItem, FormControl,
  alpha, Avatar, Card, CardContent, Tooltip, Fade, Divider, Backdrop, InputBase, Autocomplete, Portal, Popover, Snackbar, CircularProgress, Grow, Tabs, Tab,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import {
  LockOutlined, Visibility, VisibilityOff, ArrowBack, VerifiedUserOutlined,
  LockResetOutlined, CheckCircleOutline, MarkEmailReadOutlined,
  Email as EmailIcon, Settings as SettingsIcon, VpnKey, Shield,
  QuestionAnswer, Business, Policy, ContactSupport, Close,
  People as PeopleIcon, Add, Edit, Delete, Save, Cancel,
  CheckCircle, ExpandMore, AttachFile, Check, Search, Send, RadioButtonUnchecked,
  BorderColor, ForumOutlined, Bolt, AutoAwesome, Payments, AccessTime, CalendarMonth, BarChart,
  PrivacyTip, Devices, History, Notifications, ChevronLeft, ChevronRight,
} from "@mui/icons-material";
import {
  School as IcSchool, Work as IcWork, Badge as IcBadge, Description as IcDescription, Groups as IcGroups,
  Security as IcSecurity, VerifiedUser as IcVerifiedUser, Speed as IcSpeed, Insights as IcInsights, Receipt as IcReceipt,
  Event as IcEvent, Forum as IcForum, SupportAgent as IcSupportAgent, Star as IcStar, Favorite as IcFavorite,
  Public as IcPublic, Assignment as IcAssignment, Savings as IcSavings, TrendingUp as IcTrendingUp, Apartment as IcApartment,
  FactCheck as IcFactCheck, Fingerprint as IcFingerprint, Lightbulb as IcLightbulb, RocketLaunch as IcRocketLaunch,
  Gavel as IcGavel, Timer as IcTimer,
} from "@mui/icons-material";
import { useSystemSettings } from "../contexts/SystemSettingsContext";
import { looksLikeHtml } from "../utils/richText";
import RichTextEditor, { RichTextView } from "./shared/RichTextEditor";
import { toEditorHtml } from "../utils/richText";
import useSupportCounts, { notifySupportCountsChanged, useStaffTicketUpdates } from "../hooks/useSupportCounts";
import { useSocket } from "../contexts/SocketContext";

/* ─────────────────────────────────────────────────────────────────────────────
   DESIGN TOKENS  (mirrors LeaveRequest)
───────────────────────────────────────────────────────────────────────────── */
const T = {
  accent:       "#6d2323",
  accentDark:   "#5a1d1d",
  accentMid:    "#8B4545",
  accentFaint:  "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  accentHover:  "rgba(109,35,35,0.10)",
  headerGrad:   "linear-gradient(180deg,#6d2323 0%,#7e2c2c 100%)",
  rowEven:      "#ffffff",
  rowOdd:       "rgba(109,35,35,0.025)",
  rowHover:     "rgba(109,35,35,0.055)",
  text:         "#1a1a1a",
  muted:        "#6b6b6b",
  faint:        "#a0a0a0",
  surface:      "#ffffff",
  divider:      "rgba(0,0,0,0.08)",
};

const PAGE_BG   = "#f8f4f4";
const BD        = T.accentBorder;
const TXT       = T.text;
const MUTED     = T.muted;
const SUBTLE    = "rgba(109,35,35,0.03)";
const SIDEBAR_W = 280;

/* ─────────────────────────────────────────────────────────────────────────────
   GLOBAL CSS
───────────────────────────────────────────────────────────────────────────── */
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes shimmer {
    0%   { background-position: -800px 0; }
    100% { background-position:  800px 0; }
  }
  @keyframes blink {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0.55; }
  }
  @keyframes logout-fade {
    0%,100% { opacity: 1; }
    50%      { opacity: 0.4; }
  }
  * { font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; }
`;

/* ─────────────────────────────────────────────────────────────────────────────
   STYLED PRIMITIVES  (mirrors LeaveRequest)
───────────────────────────────────────────────────────────────────────────── */
const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: "0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)",
  border: `0.5px solid ${T.accentBorder}`,
  overflow: "hidden",
  background: T.surface,
});

const FieldInput = styled(TextField)({
  "& .MuiOutlinedInput-root": {
    borderRadius: 8,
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
  fontSize: "0.875rem",
  letterSpacing: "0.01em",
  transition: "all 0.18s ease",
  "&:hover": { transform: "translateY(-1px)" },
  "&:active": { transform: "translateY(0)" },
});

/* ─────────────────────────────────────────────────────────────────────────────
   SKELETON / WIREFRAME
───────────────────────────────────────────────────────────────────────────── */
const Bone = ({ w = "100%", h = 14, r = 6, sx = {} }) => (
  <Box sx={{
    width: w, height: h, borderRadius: r, flexShrink: 0,
    background: `linear-gradient(90deg,rgba(109,35,35,0.07) 25%,rgba(109,35,35,0.14) 50%,rgba(109,35,35,0.07) 75%)`,
    backgroundSize: "800px 100%",
    animation: "shimmer 1.6s infinite linear",
    ...sx,
  }} />
);

const SettingsWireframe = () => (
  <Box sx={{ minHeight: "100vh" }}>
    <style>{GLOBAL_CSS}</style>
    {/* Sidebar ghost */}
    <Box sx={{
      width: SIDEBAR_W, bgcolor: "#fff", borderLeft: `1px solid ${BD}`,
      position: "fixed", right: 0, top: 0, height: "100vh", zIndex: 1200,
      display: "flex", flexDirection: "column",
    }}>
      <Box sx={{ px: 3, py: 2.5, borderBottom: `1px solid ${BD}`, display: "flex", alignItems: "center", gap: 2, flexShrink: 0, animation: "blink 2s ease-in-out infinite" }}>
        <Box sx={{ width: 32, height: 32, borderRadius: 1, bgcolor: alpha(T.accent, 0.12), flexShrink: 0 }} />
        <Box sx={{ flex: 1 }}><Bone w="50%" h={11} r={4} sx={{ mb: 0.5 }} /><Bone w="35%" h={8} r={3} /></Box>
      </Box>
      {[52, 44, 66, null, 40, 28, 36, 55].map((w, i) =>
        w === null ? (
          <Box key={i} sx={{ px: 3, pb: 0.5, pt: 1 }}><Bone w="38%" h={7} r={3} /></Box>
        ) : (
          <Box key={i} sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 3, py: 1.25, animation: `blink 2s ease-in-out ${i * 0.06}s infinite`, borderRadius: "0 6px 6px 0", mr: 1, ...(i === 0 ? { bgcolor: alpha(T.accent, 0.06) } : {}) }}>
            <Box sx={{ width: 14, height: 14, borderRadius: "50%", bgcolor: alpha(T.accent, i === 0 ? 0.12 : 0.05), flexShrink: 0 }} />
            <Bone w={`${w}%`} h={10} r={3} />
          </Box>
        )
      )}
    </Box>

    {/* Main ghost */}
    <Box sx={{ width: "100vw", maxWidth: "100%", position: "relative", left: "63%", transform: "translateX(-61%)", boxSizing: "border-box", pl: { xs: 2, sm: 3, md: 6 }, pr: `${SIDEBAR_W + 16}px`, py: { xs: 2, md: 4 } }}>
      <Box sx={{ mb: 3, borderRadius: 3, overflow: "hidden", border: `1px solid ${BD}`, animation: "blink 2s ease-in-out infinite" }}>
        <Box sx={{ p: 3.5, background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)", display: "flex", alignItems: "center", gap: 2.5 }}>
          <Box sx={{ width: 52, height: 52, borderRadius: "50%", bgcolor: alpha(T.accent, 0.12), flexShrink: 0 }} />
          <Box><Bone w={220} h={18} sx={{ mb: 1 }} /><Bone w={360} h={11} /></Box>
        </Box>
      </Box>
      <Box sx={{ borderRadius: 3, border: `1px solid ${BD}`, bgcolor: "#fff", overflow: "hidden", animation: "blink 2s ease-in-out 0.14s infinite" }}>
        <Box sx={{ px: 3.5, py: 2.5, borderBottom: `1px solid ${BD}`, bgcolor: T.accentFaint, display: "flex", alignItems: "center", gap: 1.5 }}>
          <Box sx={{ width: 28, height: 28, borderRadius: "50%", bgcolor: alpha(T.accent, 0.12) }} />
          <Bone w={180} h={13} />
        </Box>
        <Box sx={{ p: 3.5, display: "flex", flexDirection: "column", gap: 2.5 }}>
          {[100, 160, 120].map((w, i) => (
            <Box key={i}><Bone w={w} h={10} sx={{ mb: 1 }} /><Box sx={{ height: 40, borderRadius: 2, border: `1px solid ${BD}`, bgcolor: "#fafafa" }} /></Box>
          ))}
          <Box sx={{ width: 180, height: 40, borderRadius: 2, bgcolor: alpha(T.accent, 0.12) }} />
        </Box>
      </Box>
    </Box>
  </Box>
);

/* ─────────────────────────────────────────────────────────────────────────────
   SHARED ATOMS
───────────────────────────────────────────────────────────────────────────── */
const selectSx = {
  borderRadius: "8px", fontSize: "0.875rem", bgcolor: "#fff",
  "& .MuiOutlinedInput-notchedOutline": { borderColor: T.accentBorder },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: T.accent },
  "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: T.accent, borderWidth: "1.5px" },
};

const Btn = ({ children, danger, outline, sm, fullWidth, startIcon, ...p }) => (
  <AccentButton
    disableElevation
    fullWidth={fullWidth}
    variant={outline ? "outlined" : "contained"}
    size={sm ? "small" : "medium"}
    startIcon={startIcon}
    sx={{
      fontSize: sm ? "0.78rem" : "0.85rem",
      py: sm ? 0.5 : 0.75,
      px: sm ? 1.5 : 2.25,
      boxShadow: "none",
      ...(outline
        ? { borderColor: T.accentBorder, color: T.muted, "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent, color: T.accent } }
        : danger
          ? { bgcolor: "#c62828", color: "#fff", "&:hover": { bgcolor: "#b71c1c" }, "&:disabled": { bgcolor: "#f1f5f9", color: "#94a3b8" } }
          : { bgcolor: T.accent, color: "#fff", boxShadow: `0 2px 10px ${alpha(T.accent, 0.32)}`, "&:hover": { bgcolor: T.accentDark, boxShadow: `0 4px 16px ${alpha(T.accent, 0.38)}` }, "&:disabled": { bgcolor: "#d0d0d0 !important", color: "#888 !important", boxShadow: "none !important", transform: "none !important" } }),
    }}
    {...p}
  >
    {children}
  </AccentButton>
);

/* Panel header (gradient bar matching LeaveRequest modal headers) */
const PanelHeader = ({ icon: Icon, title, subtitle, action }) => (
  <Box sx={{
    px: 3.5, py: 2.5, background: T.headerGrad,
    display: "flex", alignItems: "center", justifyContent: "space-between",
    position: "relative", overflow: "hidden", flexShrink: 0,
  }}>
    <Box sx={{ position: "absolute", top: -50, right: -30, width: 180, height: 180, borderRadius: "50%", bgcolor: "rgba(255,255,255,0.04)" }} />
    <Box sx={{ display: "flex", alignItems: "center", gap: 2, position: "relative", zIndex: 1 }}>
      <Box sx={{ width: 40, height: 40, borderRadius: 2, bgcolor: "rgba(255,255,255,0.15)", border: "1px solid rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Icon sx={{ fontSize: 18, color: "#fff" }} />
      </Box>
      <Box>
        <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.95rem", lineHeight: 1.2, mb: 0.25 }}>{title}</Typography>
        {subtitle && <Typography sx={{ fontSize: "0.72rem", color: "rgba(255,255,255,0.68)" }}>{subtitle}</Typography>}
      </Box>
    </Box>
    {action && <Box sx={{ position: "relative", zIndex: 1 }}>{action}</Box>}
  </Box>
);

const InfoBox = ({ children }) => (
  <Box sx={{
    display: "flex", mb: 3, px: 2.5, py: 2,
    bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`,
    borderLeft: `3px solid ${alpha(T.accent, 0.5)}`,
    borderRadius: 1.5,
  }}>
    <Typography sx={{ fontSize: "0.84rem", color: MUTED, lineHeight: 1.7 }}>{children}</Typography>
  </Box>
);

const FL = ({ children, req }) => (
  <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: T.accent, mb: 0.75, display: "block" }}>
    {children}{req && <Box component="span" sx={{ color: "#c62828", ml: 0.25 }}>*</Box>}
  </Typography>
);

const Tag = ({ label, color }) => {
  const ok = color === "#16a34a";
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", px: "9px", py: "3px", bgcolor: ok ? "rgba(22,163,74,0.1)" : "#eee", borderRadius: "4px" }}>
      <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, color: ok ? "#15803d" : "#6b7280", letterSpacing: "0.04em", textTransform: "uppercase" }}>{label}</Typography>
    </Box>
  );
};

const STATUS_LABELS = { new: "New", on_process: "Processing", read: "Read", replied: "Replied", resolved: "Resolved" };
const STATUS_OPTIONS = [
  { value: "new", label: "New" }, { value: "read", label: "Read" },
  { value: "replied", label: "Replied" }, { value: "on_process", label: "Processing" },
  { value: "resolved", label: "Resolved" },
];

const StatusBadge = ({ status }) => {
  const map = {
    new: ["#92400e", "#fef9c3", "#eab308"], on_process: ["#7c2d12", "#fff7ed", "#f97316"],
    read: ["#1e40af", "#eff6ff", "#3b82f6"], replied: ["#166534", "#f0fdf4", "#22c55e"],
    resolved: ["#374151", "#f9fafb", "#6b7280"],
  };
  const [tc, bg] = map[status] || map.resolved;
  return (
    <Box sx={{ px: 1.25, py: 0.2, bgcolor: bg, borderRadius: "4px", display: "inline-flex", alignItems: "center" }}>
      <Typography sx={{ fontSize: "0.62rem", fontWeight: 600, color: tc, letterSpacing: "0.04em", textTransform: "uppercase" }}>
        {STATUS_LABELS[status] || status}
      </Typography>
    </Box>
  );
};

// Thread text may mark names as **Name**; show those in bold
const renderBoldText = (text) => String(text ?? "").split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

const DlgHeader = ({ icon: Icon, title, onClose }) => (
  <Box sx={{
    display: "flex", alignItems: "center", justifyContent: "space-between",
    px: 3.5, py: 2.5, background: T.headerGrad,
    position: "relative", overflow: "hidden",
  }}>
    <Box sx={{ position: "absolute", top: -50, right: -30, width: 180, height: 180, borderRadius: "50%", bgcolor: "rgba(255,255,255,0.04)" }} />
    <Box sx={{ display: "flex", alignItems: "center", gap: 2, position: "relative", zIndex: 1 }}>
      <Box sx={{ width: 36, height: 36, borderRadius: 2, bgcolor: "rgba(255,255,255,0.15)", border: "1px solid rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Icon sx={{ fontSize: 16, color: "#fff" }} />
      </Box>
      <Typography sx={{ fontWeight: 700, fontSize: "0.93rem", color: "#fff" }}>{title}</Typography>
    </Box>
    <IconButton onClick={onClose} sx={{ color: "rgba(255,255,255,0.75)", p: 0.5, position: "relative", zIndex: 1, "&:hover": { color: "#fff", bgcolor: "rgba(255,255,255,0.12)" } }}>
      <Close sx={{ fontSize: 16 }} />
    </IconButton>
  </Box>
);

/* Page banner (floating-facts hero) */
const Banner = ({ icon: Icon, eyebrow, title, subtitle, badge, bareBadge }) => (
  <Box sx={{
    position: "relative", overflow: "hidden", borderRadius: "14px",
    background: "linear-gradient(135deg,#5a1d1d 0%,#7e2c2c 55%,#a04848 100%)", color: "#fff",
    px: "28px", pt: "20px", pb: "40px", display: "flex", gap: "20px", alignItems: "center",
    flexWrap: { xs: "wrap", lg: "nowrap" }, boxShadow: "0 4px 24px rgba(109,35,35,0.25)",
    "&::before": { content: '""', position: "absolute", top: -90, right: -60, width: 320, height: 320, borderRadius: "50%", bgcolor: "rgba(255,255,255,0.07)" },
    "&::after": { content: '""', position: "absolute", bottom: -120, left: "35%", width: 300, height: 300, borderRadius: "50%", bgcolor: "rgba(255,255,255,0.05)" },
  }}>
    <Box sx={{ position: "relative", zIndex: 1, width: 54, height: 54, borderRadius: "50%", bgcolor: "#fff", display: "grid", placeItems: "center", flexShrink: 0, boxShadow: "0 0 0 5px rgba(255,255,255,0.18)" }}>
      <Icon sx={{ fontSize: 26, color: T.accent }} />
    </Box>
    <Box sx={{ position: "relative", zIndex: 1, flex: 1, minWidth: 0 }}>
      <Typography sx={{ fontSize: "0.656rem", fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", opacity: 0.8, mb: "6px" }}>{eyebrow}</Typography>
      <Typography component="h1" sx={{ fontSize: "1.4rem", fontWeight: 800, lineHeight: 1.15, letterSpacing: "-0.01em" }}>{title}</Typography>
      <Typography sx={{ fontSize: "0.8rem", opacity: 0.85, mt: 0.5, maxWidth: 640, lineHeight: 1.5 }}>{subtitle}</Typography>
    </Box>
    {badge && bareBadge && <Box sx={{ position: "relative", zIndex: 1, flexShrink: 0 }}>{badge}</Box>}
    {badge && !bareBadge && (
      <Box sx={{ position: "relative", zIndex: 1, bgcolor: "rgba(255,255,255,0.16)", border: "1px solid rgba(255,255,255,0.3)", px: "14px", py: "5px", borderRadius: "20px" }}>
        <Typography sx={{ fontSize: "0.75rem", fontWeight: 700 }}>{badge}</Typography>
      </Box>
    )}
  </Box>
);

/* Floating fact cards overlapping the banner */
/* About page blocks that admins can edit (stored as JSON in about_us.sections). These are only the starting values. */
const ABOUT_DEFAULTS = {
  subtitle: "One secure platform for employee records, payroll, attendance and leave.",
  mission: {
    text: "To provide an efficient, secure, and user-friendly platform for managing employee information, payroll, attendance, and other HR-related processes.",
  },
  // each pillar is a line of the large mission headline AND a row beside it; color tints its headline line
  pillars: [
    { title: "Efficient", description: "Less paperwork and faster approvals.", color: "" },
    { title: "Secure", description: "Protected records with role-based access.", color: "" },
    { title: "User-friendly", description: "Simple enough for every employee to use.", color: "#f3c9c9" },
  ],
  features: [
    { title: "Employee Profile Management", description: "Personal data sheets, records and files in one place.", tags: ["Personal Data Sheet", "Records", "Files"] },
    { title: "Payroll Processing", description: "Accurate payslips with a clear, auditable history.", tags: ["Payslips", "History"] },
    { title: "Attendance Tracking", description: "Daily time records and official time forms.", tags: ["DTR", "Official Time"] },
    { title: "Leave Management", description: "File, approve and track leave requests and credits.", tags: ["Requests", "Credits"] },
    { title: "Reports and Analytics", description: "Summaries that help departments plan and decide.", tags: ["Summaries", "Analytics"] },
  ],
};
const HEX6 = /^#[0-9a-f]{6}$/i;
const normalizeSections = (raw) => {
  // saves from before the merge kept the headline separately: carry each line's colour onto the pillar with the same title
  const oldLines = Array.isArray(raw?.mission?.lines) ? raw.mission.lines : [];
  const bare = (t) => String(t || "").trim().replace(/[.!?]+$/, "").toLowerCase();
  const legacyColor = (title) => {
    const l = oldLines.find((x) => bare(x.text) === bare(title));
    return l ? (HEX6.test(l.color || "") ? l.color : l.highlight ? "#f3c9c9" : "") : "";
  };
  return {
    subtitle: typeof raw?.subtitle === "string" ? raw.subtitle : ABOUT_DEFAULTS.subtitle,
    mission: { text: typeof raw?.mission?.text === "string" ? raw.mission.text : ABOUT_DEFAULTS.mission.text },
    pillars: (Array.isArray(raw?.pillars) ? raw.pillars : ABOUT_DEFAULTS.pillars).map((x, i) => ({
      title: x.title || "",
      description: x.description || "",
      color: HEX6.test(x.color || "") ? x.color : legacyColor(x.title),
      icon: ABOUT_ICONS[x.icon] ? x.icon : PILLAR_DEFAULT_ICONS[i % PILLAR_DEFAULT_ICONS.length],
    })),
    features: (Array.isArray(raw?.features) ? raw.features : ABOUT_DEFAULTS.features).map((f, i) => ({
      ...f,
      icon: ABOUT_ICONS[f.icon] ? f.icon : FEATURE_DEFAULT_ICONS[i % FEATURE_DEFAULT_ICONS.length],
    })),
  };
};
const toFormSections = (raw) => {
  const sec = normalizeSections(raw);
  return {
    ...sec,
    features: sec.features.map((f) => ({ title: f.title || "", description: f.description || "", icon: f.icon, tags: Array.isArray(f.tags) ? f.tags : [] })),
  };
};
const fromFormSections = (form) => ({
  subtitle: form.subtitle,
  mission: { text: form.mission.text },
  pillars: form.pillars.map((x) => ({ title: x.title, description: x.description, color: x.color || "", icon: x.icon })),
  features: form.features.map((f) => ({ title: f.title, description: f.description, icon: f.icon, tags: f.tags || [] })),
});
/* Icons an admin can pick for pillars and feature cards (the key is what gets saved) */
const ABOUT_ICONS = {
  people: PeopleIcon, groups: IcGroups, badge: IcBadge, building: IcApartment, work: IcWork, school: IcSchool,
  payments: Payments, receipt: IcReceipt, savings: IcSavings, trend: IcTrendingUp, chart: BarChart, insights: IcInsights,
  time: AccessTime, timer: IcTimer, calendar: CalendarMonth, event: IcEvent, task: IcAssignment, checklist: IcFactCheck,
  document: IcDescription, policy: Policy, gavel: IcGavel, globe: IcPublic,
  bolt: Bolt, speed: IcSpeed, magic: AutoAwesome, idea: IcLightbulb, rocket: IcRocketLaunch, star: IcStar, heart: IcFavorite,
  lock: LockOutlined, shield: Shield, security: IcSecurity, verified: IcVerifiedUser, fingerprint: IcFingerprint,
  chat: QuestionAnswer, forum: IcForum, support: IcSupportAgent,
};
const PILLAR_DEFAULT_ICONS = ["bolt", "lock", "magic", "shield", "policy", "chat"];
const FEATURE_DEFAULT_ICONS = ["people", "payments", "time", "calendar", "chart", "policy", "chat", "shield"];

/* Detail cards under a banner: the original plain card and small-caps label; the value goes through Typography so it is Poppins */
const Facts = ({ items }) => !items.length ? null : (
  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: `repeat(${items.length}, minmax(0, 1fr))` }, gap: "14px", px: 3, mt: "-24px", mb: 0, position: "relative", zIndex: 2 }}>
    {items.map((f) => (
      <Box key={f.label} sx={{ bgcolor: "#fff", border: `1px solid ${BD}`, borderRadius: "12px", px: "18px", py: "12px", boxShadow: "0 6px 20px rgba(109,35,35,0.1)", minWidth: 0 }}>
        <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: alpha(T.accent, 0.55), mb: "3px" }}>{f.label}</Typography>
        <Typography component="div" title={typeof f.value === "string" ? f.value : undefined} sx={{ fontSize: f.mono ? "0.76rem" : "0.84rem", fontWeight: 600, color: "#2b2b2b", lineHeight: 1.5, fontFamily: f.mono ? "'JetBrains Mono', monospace" : "inherit", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{f.value}</Typography>
      </Box>
    ))}
  </Box>
);

/* Section heading with trailing rule */
const AbHeading = ({ children }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: "14px", mt: "20px", mb: "12px", "&::after": { content: '""', flex: 1, height: "1px", bgcolor: BD } }}>
    <Typography sx={{ fontSize: "0.69rem", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: T.accent, whiteSpace: "nowrap" }}>{children}</Typography>
  </Box>
);

const CardLabel = ({ icon: Icon, children }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: "7px", mb: "14px" }}>
    {Icon && <Icon sx={{ fontSize: 13, color: "inherit" }} />}
    <Typography sx={{ fontSize: "0.69rem", letterSpacing: "0.09em", textTransform: "uppercase", fontWeight: 700, color: "inherit" }}>{children}</Typography>
  </Box>
);

const TipList = ({ items }) => (
  <Box component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
    {items.map((t) => (
      <Box component="li" key={t} sx={{ display: "flex", gap: "10px", fontSize: "0.78rem", color: MUTED, lineHeight: 1.6, mb: "11px", "&:last-child": { mb: 0 } }}>
        <Check sx={{ fontSize: 15, color: T.accent, mt: "2px", flexShrink: 0 }} />
        <span>{t}</span>
      </Box>
    ))}
  </Box>
);

const Ring = ({ pct }) => {
  const r = 36, c = 2 * Math.PI * r;
  return (
    <Box sx={{ position: "relative", width: 84, height: 84, flexShrink: 0 }}>
      <svg width="84" height="84" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="42" cy="42" r={r} fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="6" />
        <circle cx="42" cy="42" r={r} fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} />
      </svg>
      <Box sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontSize: "1.06rem", fontWeight: 700, color: "#fff" }}>{pct}%</Box>
    </Box>
  );
};

const Av = ({ name, sup }) => {
  const ini = String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <Box sx={{ width: 32, height: 32, borderRadius: "50%", display: "grid", placeItems: "center", flexShrink: 0, fontSize: "0.69rem", fontWeight: 800, bgcolor: sup ? T.accent : "#fdf5f5", color: sup ? "#fff" : T.accent, border: `1px solid ${sup ? T.accent : BD}` }}>{ini}</Box>
  );
};

const SearchBox = ({ value, onChange, placeholder }) => (
  <FieldInput fullWidth size="small" value={value} onChange={onChange} placeholder={placeholder}
    InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 16, color: MUTED }} /></InputAdornment> }} />
);

const FilterChip = ({ active, label, count, onClick }) => (
  <Box onClick={onClick} sx={{
    px: "13px", py: "5px", borderRadius: "20px", cursor: "pointer", fontSize: "0.75rem", fontWeight: 500, transition: "all .15s",
    border: `1px solid ${active ? T.accent : BD}`, bgcolor: active ? T.accent : "#fff", color: active ? "#fff" : MUTED,
    "&:hover": active ? {} : { borderColor: T.accent, color: T.accent },
  }}>
    {label}{count !== undefined && <Box component="em" sx={{ fontStyle: "normal", opacity: 0.7, ml: "5px", fontSize: "0.69rem" }}>{count}</Box>}
  </Box>
);

/* ─────────────────────────────────────────────────────────────────────────────
   MAIN COMPONENT
───────────────────────────────────────────────────────────────────────────── */
const ADMIN_ROLES = ["superadmin", "administrator", "technical"];
/* Pre-filled concerns for the employee "New Message" form, grouped by the modules staff can open */
const mk = (label, subject, message) => ({ label, subject, message });
const CONCERN_MODULES = [
  { module: "Account & Login", items: [
    mk("Can't log in", "Unable to log in to my account", "Hello, I am unable to log in to my account. The error I see is: [describe the error].\nI last logged in successfully on: [date].\nThank you."),
    mk("Forgot / reset password", "Request to reset my password", "Hello, I forgot my password and need help resetting it. Please assist me in regaining access to my account.\nThank you."),
    mk("Reset email not received", "Password reset email not received", "Hello, I requested a password reset but did not receive the email at [email address]. Please help me regain access.\nThank you."),
    mk("Change email address", "Request to change my email address", "Hello, I would like to change my account email.\nCurrent email: [current email]\nNew email: [new email]\nThank you."),
    mk("Account locked / disabled", "My account is locked or disabled", "Hello, my account appears to be locked or disabled. Message shown: [describe].\nPlease check and restore my access.\nThank you."),
    mk("Cannot open a page / menu", "I cannot see or open a page I need", "Hello, I cannot access [page/menu name]. Message shown: [e.g. Access Denied].\nPlease check my access.\nThank you."),
  ] },
  { module: "Home & Announcements", items: [
    mk("Dashboard shows wrong info", "Incorrect information on my Home page", "Hello, my Home page shows incorrect information.\nWidget: [e.g. time logs, leave balance]\nWhat I see: [describe]\nWhat it should be: [describe]\nThank you."),
    mk("Announcement not showing", "Announcement not showing or not opening", "Hello, I cannot see / open the announcement [title or date].\nWhat happens: [describe]\nThank you."),
    mk("Calendar / event issue", "Concern about the announcement calendar", "Hello, the calendar shows [wrong or missing event] on [date].\nThank you."),
  ] },
  { module: "Profile & Personal Info", items: [
    mk("Wrong personal information", "Correction of my personal information", "Hello, my personal information needs correction.\nField: [e.g. name, birthdate, address]\nCurrent: [current value]\nCorrect: [correct value]\nThank you."),
    mk("Cannot save my information", "Unable to save changes in my profile", "Hello, I cannot save my changes in [section].\nError shown: [describe]\nThank you."),
    mk("Update contact details", "Request to update my contact details", "Hello, please update my contact details.\nContact number: [new number]\nAddress: [new address]\nThank you."),
    mk("Profile photo issue", "Problem with my profile photo", "Hello, I cannot upload / change my profile photo. What happens: [describe].\nThank you."),
    mk("Category / position is wrong", "Incorrect employment category or position", "Hello, my employment category / position is shown as [current] but should be [correct].\nThank you."),
  ] },
  { module: "PDS (Personal Data Sheet)", items: [
    mk("Family / children records", "Concern about the Children / family section of my PDS", "Hello, I have a concern in the Children / family section of my PDS.\nIssue: [e.g. cannot add, edit, or delete a record]\nDetails: [describe]\nThank you."),
    mk("Educational background", "Concern about my educational background (College / Graduate / Vocational)", "Hello, I have a concern in my educational background section.\nLevel: [College / Graduate / Vocational]\nIssue: [e.g. cannot add, wrong entry]\nDetails: [describe]\nThank you."),
    mk("Civil service eligibility", "Concern about my Eligibility record", "Hello, I have a concern about my eligibility record.\nEligibility: [name]\nIssue: [e.g. cannot add, wrong date or rating]\nThank you."),
    mk("Work experience", "Concern about my Work Experience record", "Hello, I have a concern about my work experience entries.\nPosition / agency: [name]\nIssue: [e.g. missing, wrong dates, cannot save]\nThank you."),
    mk("Voluntary work", "Concern about my Voluntary Work record", "Hello, I have a concern about my voluntary work entries.\nIssue: [describe]\nThank you."),
    mk("Learning & development", "Concern about my Learning and Development record", "Hello, I have a concern about my learning and development / trainings.\nTraining: [title]\nIssue: [e.g. missing, wrong hours, cannot save]\nThank you."),
    mk("Other information", "Concern about the Other Information section of my PDS", "Hello, I have a concern in the Other Information section.\nIssue: [describe]\nThank you."),
    mk("PDS print / download", "Unable to view, print or download my PDS", "Hello, I cannot view / print / download my PDS or File 201.\nWhat happens: [describe]\nThank you."),
  ] },
  { module: "My Attendance", items: [
    mk("Missing time in / out", "Missing time in or time out", "Hello, my attendance on [date] is missing a [time in / time out].\nActual time: [time]\nReason: [e.g. forgot to scan, device error]\nThank you."),
    mk("Wrong attendance record", "Incorrect attendance record", "Hello, my attendance on [date] shows [what I see] but it should be [correct time].\nThank you."),
    mk("Marked absent but present", "Marked absent although I was present", "Hello, I am marked absent on [date] but I was present.\nProof / reason: [describe]\nThank you."),
    mk("Late / undertime is wrong", "Incorrect late or undertime computation", "Hello, my late / undertime on [date] looks wrong.\nWhat I see: [minutes]\nWhat it should be: [minutes]\nThank you."),
    mk("Facial / biometric not working", "Facial recognition or biometric not recognizing me", "Hello, the attendance device does not recognize me.\nDevice / location: [name]\nWhat happens: [describe]\nPlease check or re-enroll my face / biometrics.\nThank you."),
    mk("Logs not appearing", "My attendance logs are not appearing", "Hello, my logs for [date] are not appearing in the system even though I scanned.\nThank you."),
  ] },
  { module: "Daily Time Record (DTR)", items: [
    mk("Total hours wrong", "Incorrect total hours in my DTR", "Hello, my DTR for [period] shows [hours] but it should be [hours].\nDates affected: [dates]\nThank you."),
    mk("Missing days in DTR", "Missing days in my DTR", "Hello, my DTR for [period] is missing the following dates: [dates].\nThank you."),
    mk("Cannot download / print DTR", "Unable to download or print my DTR", "Hello, I cannot download / print my DTR for [period].\nWhat happens: [describe]\nThank you."),
    mk("Overtime not reflected", "Overtime not reflected in my DTR", "Hello, my approved overtime on [date] (from [time] to [time]) is not reflected in my DTR.\nThank you."),
    mk("Service credits / honorarium", "Concern about my service credits or honorarium DTR", "Hello, I have a concern about my [service credits / honorarium] DTR for [period].\nIssue: [describe]\nThank you."),
    mk("Faculty DTR / schedule", "Concern about my faculty DTR or teaching schedule", "Hello, my faculty DTR / schedule for [period] has an issue.\nIssue: [e.g. wrong load, missing class hours]\nThank you."),
    mk("Request attendance adjustment", "Request for attendance adjustment", "Hello, I am requesting an adjustment of my attendance on [date].\nCurrent record: [what is shown]\nCorrect record: [correct time]\nReason: [reason]\nThank you."),
  ] },
  { module: "Official Time", items: [
    mk("Official time not set", "My official time is not set", "Hello, my official time / work schedule is not set for [period]. Please set it.\nThank you."),
    mk("Wrong official time", "Incorrect official time or work schedule", "Hello, my official time shows [current schedule] but it should be [correct schedule].\nEffective from: [date]\nThank you."),
    mk("Request schedule change", "Request to change my official time", "Hello, I would like to request a change in my official time.\nNew schedule: [schedule]\nEffective from: [date]\nReason: [reason]\nThank you."),
  ] },
  { module: "Leave", items: [
    mk("Leave still pending", "My leave request is still pending", "Hello, my leave request filed on [date] is still pending.\nLeave type: [type]\nDates: [from – to]\nThank you."),
    mk("Wrong leave balance", "Incorrect leave balance", "Hello, my [leave type] balance shows [current] but it should be [correct].\nThank you."),
    mk("Cannot file leave", "Unable to file a leave request", "Hello, I cannot file my leave request.\nLeave type: [type]\nDates: [from – to]\nError shown: [describe]\nThank you."),
    mk("Cancel / edit my leave", "Request to cancel or edit my leave", "Hello, I would like to [cancel / edit] my leave request.\nLeave type: [type]\nDates: [from – to]\nReason: [reason]\nThank you."),
    mk("Leave rejected – clarify", "Clarification on my rejected leave request", "Hello, my leave request for [dates] was rejected. May I know the reason or how to resubmit it?\nThank you."),
    mk("Leave credits / commutation", "Concern about leave credits or commutation", "Hello, I have a concern about my leave credits / commutation.\nDetails: [describe]\nThank you."),
    mk("Leave not in DTR", "Approved leave not reflected in my DTR", "Hello, my approved leave on [dates] is not reflected in my DTR / attendance.\nThank you."),
  ] },
  { module: "Payslip & Payroll", items: [
    mk("Payslip not available", "My payslip is not available", "Hello, my payslip for [period] is not available.\nThank you."),
    mk("Incorrect payslip amount", "Incorrect amount on my payslip", "Hello, my payslip for [period] shows an incorrect amount.\nItem: [e.g. basic pay, net pay]\nWhat I see: [amount]\nWhat it should be: [amount]\nThank you."),
    mk("Missing earning / allowance", "Missing earning or allowance on my payslip", "Hello, my payslip for [period] is missing [e.g. overtime pay, allowance, honorarium].\nThank you."),
    mk("Deduction question", "Question about a deduction on my payslip", "Hello, I would like to ask about the [deduction name] deduction on my payslip for [period].\nAmount: [amount]\nThank you."),
    mk("Cannot open / download payslip", "Unable to open or download my payslip", "Hello, I cannot open / download my payslip for [period].\nWhat happens: [describe]\nThank you."),
    mk("Salary not received", "Salary not yet received", "Hello, I have not yet received my salary for [period].\nThank you."),
    mk("Wrong salary grade / step", "Incorrect salary grade or step", "Hello, my salary grade / step is shown as [current] but should be [correct].\nThank you."),
  ] },
  { module: "Settings & System", items: [
    mk("Settings not saving", "Unable to save my settings", "Hello, my settings are not saving.\nSetting: [name]\nWhat happens: [describe]\nThank you."),
    mk("Notifications issue", "Concern about my notifications", "Hello, I am [not receiving / receiving wrong] notifications about [topic].\nThank you."),
    mk("Report a bug", "System issue / bug report", "Hello, I encountered a problem in the system.\nPage/feature: [where it happened]\nWhat happened: [describe]\nWhat I expected: [describe]\nThank you."),
    mk("Slow / error page", "System is slow or showing an error", "Hello, the page [page name] is slow / showing an error.\nError message: [message]\nTime it happened: [date/time]\nThank you."),
    mk("Suggestion / feedback", "Suggestion for the system", "Hello, I would like to suggest: [describe your suggestion].\nThank you."),
  ] },
  { module: "Other", items: [mk("Other concern", "", "")] },
];

/* "<name> is typing…" bubble with animated dots */
const TypingBubble = ({ name }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5, flexShrink: 0 }}>
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: "4px", px: 1.75, py: 1.1, borderRadius: "16px 16px 16px 4px", bgcolor: "#fff", border: "1px solid #e2d3d3",
      "@keyframes typingDot": { "0%, 60%, 100%": { opacity: 0.25, transform: "translateY(0)" }, "30%": { opacity: 1, transform: "translateY(-3px)" } } }}>
      {[0, 1, 2].map(i => <Box key={i} sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: "#8a6a6a", animation: "typingDot 1.2s infinite", animationDelay: `${i * 0.18}s` }} />)}
    </Box>
    <Typography sx={{ fontSize: "0.72rem", color: "#8a6a6a", fontStyle: "italic" }}>{name ? `${name} is typing…` : "Typing…"}</Typography>
  </Box>
);

const CONTENT_SECTIONS =["about", "faqs", "policy", "contact", "messages", "logs"];

// scope "account": personal settings (staff also see the read-only Information pages here)
// scope "admin":   Content & Support — the setup side for administrator / superadmin / technical
const Settings = ({ scope = "account" } = {}) => {
  const isAdminScope = scope === "admin";
  const isAdminRole = ADMIN_ROLES.includes(String(getUserInfo()?.role || "").toLowerCase());
  const supportCounts = useSupportCounts(isAdminRole, localStorage.getItem("employeeNumber"));
  const { settings: sys } = useSystemSettings();
  const { socket, connected } = useSocket();
  const navigate   = useNavigate();
  const location   = useLocation();
  const _pendingTicketId       = useRef(null);
  const _pendingFromNotification = useRef(false);

  const [currentStep, setCurrentStep]               = useState(0);
  const [activeSection, setActiveSection]           = useState(scope === "admin" ? "about" : "password");
  const [formData, setFormData]                     = useState({ currentPassword: "", verificationCode: "", newPassword: "", confirmPassword: "" });
  // Password rules set by an admin (Admin Security > Password rules); these are the defaults until they load
  const [pwPolicy, setPwPolicy] = useState({ minLength: 8, upperLower: true, requireNumber: true, requireSymbol: true, blockCommon: true, preventReuse: 5, requireCurrent: true });
  // Re-read the rules when the page opens, when the tab is focused again, and every 20 seconds,
  // so a change made in Admin Security shows up here without a reload.
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch(`${API_BASE_URL}/api/system-settings/confidential_password_policy`, { cache: "no-store" })
        .then(r => (r.ok ? r.json() : null))
        .then(d => {
          if (cancelled || !d?.setting_value) return;
          try { setPwPolicy(prev => ({ ...prev, ...JSON.parse(d.setting_value) })); } catch { /* keep what we have */ }
        })
        .catch(() => {});
    load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("hris-password-policy", load);
    const timer = setInterval(load, 20000);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("hris-password-policy", load);
      clearInterval(timer);
    };
  }, []);
  // Someone holding a generated password lands here straight from login: start on the password tab
  useEffect(() => {
    if (localStorage.getItem("forcePasswordChange") === "1") setActiveSection("password");
  }, []);
  const [showPw, setShowPw]                         = useState({ current: false, new: false, confirm: false });
  const [loading, setLoading]                       = useState(false);
  const [pageLoading, setPageLoading]               = useState(true);
  const [errMsg, setErrMsg]                         = useState("");
  const [userEmail, setUserEmail]                   = useState("");
  const [changeToken, setChangeToken]               = useState("");
  const [passwordConfirmed, setPasswordConfirmed]   = useState(false);
  const [showSuccessModal, setShowSuccessModal]     = useState(false);
  const [showVerifyModal, setShowVerifyModal]       = useState(false);
  const [logoutOpen, setLogoutOpen]                 = useState(false);
  const [newEmail, setNewEmail]                     = useState("");
  const [confirmEmail, setConfirmEmail]             = useState("");
  const [enableMFA, setEnableMFA]                   = useState(true);
  const [faqs, setFaqs]                             = useState([]);
  const [aboutUs, setAboutUs]                       = useState(null);
  const [policies, setPolicies]                     = useState([]);
  const [userRole, setUserRole]                     = useState("");
  const [contactForm, setContactForm]               = useState({ name: "", email: "", subject: "", message: "" });
  const [concernModule, setConcernModule]           = useState("");
  const [concernItem, setConcernItem]               = useState("");
  const [contactSubmissions, setContactSubmissions] = useState([]);
  const [selectedSub, setSelectedSub]               = useState(null);
  const [contactView, setContactView]               = useState("thread");
  const [contactStatusFilter, setContactStatusFilter] = useState(() =>
    ["superadmin", "administrator", "technical"].includes(getUserInfo()?.role) ? "pending" : "all");
  const [adminReply, setAdminReply]                 = useState("");
  const [statusPick, setStatusPick]                 = useState("");
  const [contactPage, setContactPage]               = useState(1);
  const [statusOpen, setStatusOpen]                 = useState(false);
  const [allLogs, setAllLogs]                       = useState([]);
  const [allLogsLoading, setAllLogsLoading]         = useState(false);
  const [logSearch, setLogSearch]                   = useState("");
  const [logAction, setLogAction]                   = useState("");
  const [logStatus, setLogStatus]                   = useState("");
  const [logActor, setLogActor]                     = useState("");
  const [logFrom, setLogFrom]                       = useState("");
  const [logTo, setLogTo]                           = useState("");
  const [logPage, setLogPage]                       = useState(1);
  const [logOpen, setLogOpen]                       = useState(false);
  const [logRows, setLogRows]                       = useState([]);
  const [logLoading, setLogLoading]                 = useState(false);
  const [forwardOpen, setForwardOpen]               = useState(false);
  const [forwardAdmins, setForwardAdmins]           = useState([]);
  const [forwardTo, setForwardTo]                   = useState("");
  const [forwardNote, setForwardNote]               = useState("");
  const [viewport, setViewport]                     = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const [contactMessages, setContactMessages]       = useState([]);
  const [messagesLoading, setMessagesLoading]       = useState(false);
  const [feedbackOpen, setFeedbackOpen]             = useState(false);
  const [feedbackMessages, setFeedbackMessages]     = useState([]);
  const [feedbackLoading, setFeedbackLoading]       = useState(false);
  const [feedbackReply, setFeedbackReply]           = useState("");
  const [feedbackAttachment, setFeedbackAttachment] = useState(null);
  const [feedbackRating, setFeedbackRating]         = useState(0);
  const [feedbackSubmitted, setFeedbackSubmitted]   = useState(false);
  const [faqDialogOpen, setFaqDialogOpen]           = useState(false);
  const [editingFaq, setEditingFaq]                 = useState(null);
  const [faqForm, setFaqForm]                       = useState({ question: "", answer: "", category: "general", display_order: 0, is_active: true });
  const [aboutEditMode, setAboutEditMode]           = useState(false);
  const [aboutPreview, setAboutPreview]               = useState(false); // show the edited page as it will look once saved
  const [previewReady, setPreviewReady]               = useState(false); // preview content is drawn only after the pop-up has finished opening
  const [iconPick, setIconPick]                   = useState(null); // { anchor, list, idx } while the icon chooser is open
  const [aboutModules, setAboutModules]               = useState([]); // [{ name, group }] every module in the system
  const [aboutForm, setAboutForm]                   = useState({ title: "", content: "", version: "", maintained_by: "", data_protection: "", sections: null });
  const [policyDialogOpen, setPolicyDialogOpen]     = useState(false);
  const [editingPolicy, setEditingPolicy]           = useState(null);
  const [policyForm, setPolicyForm]                 = useState({ title: "", content: "", category: "privacy", display_order: 0, is_active: true });
  const [toast, setToast]                           = useState({ open: false, message: "", severity: "success" });
  const [firstName, setFirstName]                   = useState("");
  const [lastName, setLastName]                     = useState("");
  const threadScrollRef = useRef(null);
  const [contactAttachment, setContactAttachment]   = useState(null);
  const [replyAttachment, setReplyAttachment]       = useState(null);
  const [faqSearch, setFaqSearch]                   = useState("");
  const [faqCat, setFaqCat]                         = useState("all");
  const [policySearch, setPolicySearch]             = useState("");
  const [policyCat, setPolicyCat]                   = useState("all");
  const [contactSearch, setContactSearch]           = useState("");
  const [chatConvos, setChatConvos]                 = useState([]);
  const [chatUsers, setChatUsers]                   = useState([]);
  const [chatPeer, setChatPeer]                     = useState(null);
  const [newChatOpen, setNewChatOpen]               = useState(false);
  const [chatSearch, setChatSearch]                 = useState("");
  const [chatMessages, setChatMessages]             = useState([]);
  const [chatText, setChatText]                     = useState("");
  const [chatAttachment, setChatAttachment]         = useState(null);
  const chatScrollRef = useRef(null);

  const employeeNumber = localStorage.getItem("employeeNumber");
  const staffUnread = useStaffTicketUpdates(employeeNumber, !isAdminRole); // replies on the employee's own tickets they have not opened
  const STEPS = [
    { t: "Verify Identity", s: "Confirm it's you" },
    { t: "Enter Code", s: "Check your email" },
    { t: "New Password", s: "Choose a strong one" },
  ];

  /* ── Effects ── */
  useEffect(() => { const i = getUserInfo(); if (i?.role) setUserRole(i.role); }, []);

  useEffect(() => {
    if (pageLoading) return;
    const { section, ticketId } = location.state || {};
    if (!section) return;
    if (!isAdminScope && isAdminRole && CONTENT_SECTIONS.includes(section)) {
      navigate("/admin-content", { replace: true, state: location.state });
      return;
    }
    if (ticketId) _pendingTicketId.current = Number(ticketId);
    if (section === "contact") _pendingFromNotification.current = true;
    if (section === "contact") setContactStatusFilter("all");
    // Consume one-shot navigation state so ticket deep-links don't retrigger.
    navigate(location.pathname, { replace: true, state: null });
    if (section === activeSection) { fetchTickets(); } else { setActiveSection(section); }
  }, [pageLoading, location.key]); // eslint-disable-line

  useEffect(() => {
    const token = localStorage.getItem("token") || sessionStorage.getItem("token");
    if (!token) { setErrMsg("Session expired."); setTimeout(() => (window.location.href = "/"), 2000); return; }
    try { const d = JSON.parse(atob(token.split(".")[1])); setUserEmail(d.email); } catch { setErrMsg("Invalid session."); setTimeout(() => (window.location.href = "/"), 2000); }
    (async () => {
      try {
        const [f, a, pol] = await Promise.all([
          axios.get(`${API_BASE_URL}/api/faqs`).catch(() => ({ data: [] })),
          axios.get(`${API_BASE_URL}/api/about-us`).catch(() => ({ data: null })),
          axios.get(`${API_BASE_URL}/api/policies`).catch(() => ({ data: [] })),
        ]);
        setFaqs(f.data); setAboutUs(a.data); setPolicies(pol.data);
        if (employeeNumber) {
          try {
            const r = await axios.get(`${API_BASE_URL}/api/user-preferences/${employeeNumber}`, { headers: { Authorization: `Bearer ${token}` } });
            setEnableMFA(r.data.enable_mfa === 1 || r.data.enable_mfa === true);
          } catch {}
        }
      } finally { setPageLoading(false); }
    })();
  }, [employeeNumber]);

  /* ── Helpers ── */
  const notify        = (msg, sev = "success") => setToast({ open: true, message: msg, severity: sev });
  const tok           = () => localStorage.getItem("token") || sessionStorage.getItem("token");

  useEffect(() => { if (!aboutEditMode) setAboutPreview(false); }, [aboutEditMode]);
  useEffect(() => { if (!aboutPreview) setPreviewReady(false); }, [aboutPreview]);

  // Feature-card tags are picked from the system's modules (Page Management), not typed
  useEffect(() => {
    if (!aboutEditMode || aboutModules.length) return;
    axios.get(`${API_BASE_URL}/pages`, { headers: { Authorization: `Bearer ${tok()}` } })
      .then((r) => {
        const seen = new Set();
        const list = [];
        (Array.isArray(r.data) ? r.data : []).forEach((pg) => {
          const name = String(pg.page_name || "").trim();
          if (!name || seen.has(name)) return;
          seen.add(name);
          list.push({ name, group: String(pg.page_description || "Other").trim() || "Other" });
        });
        setAboutModules(list.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name)));
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aboutEditMode]);
  const handleChanges = (e) => { const { name, value } = e.target; setFormData(p => ({ ...p, [name]: value })); if (errMsg) setErrMsg(""); };

  const handleUpdateEmail = async () => {
    if (!newEmail || !confirmEmail) { setErrMsg("Fill in both fields."); return; }
    if (newEmail !== confirmEmail)  { setErrMsg("Emails do not match."); return; }
    setLoading(true); setErrMsg("");
    try {
      const res = await axios.post(`${API_BASE_URL}/update-email`, { email: newEmail }, { headers: { Authorization: `Bearer ${tok()}` } });
      if (res.status === 200) { setUserEmail(newEmail); setNewEmail(""); setConfirmEmail(""); notify("Email updated successfully."); }
    } catch { setErrMsg("Connection error. Please try again."); } finally { setLoading(false); }
  };

  const handleToggleMFA = async (e) => {
    const v = e.target.checked; setLoading(true); setErrMsg("");
    try {
      await axios.put(`${API_BASE_URL}/api/user-preferences/${employeeNumber}`, { enable_mfa: v }, { headers: { Authorization: `Bearer ${tok()}` } });
      setEnableMFA(v); notify(`Two-factor authentication ${v ? "enabled" : "disabled"}.`);
    } catch { setErrMsg("Failed to update preference."); setEnableMFA(!v); } finally { setLoading(false); }
  };
const handleRequestCode = async (e) => {
  e.preventDefault();

  if (pwPolicy.requireCurrent !== false && !formData.currentPassword) {
    setErrMsg("Enter your current password.");
    return;
  }

  if (!userEmail || !userEmail.trim()) {
    setErrMsg("No email found in your session. Please log in again.");
    return;
  }

  if (!employeeNumber || !String(employeeNumber).trim()) {
    setErrMsg("No employee number found in your session. Please log in again.");
    return;
  }

  setLoading(true);
  setErrMsg("");

  try {
    const safeEmail = userEmail.trim();
    const safeEmployeeNumber = String(employeeNumber).trim();

    // Skipped when an admin turned off "Ask for current password": the emailed code still proves identity
    if (pwPolicy.requireCurrent !== false) {
      const vr = await fetch(`${API_BASE_URL}/verify-current-password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tok()}`
        },
        body: JSON.stringify({
          email: safeEmail,
          employeeNumber: safeEmployeeNumber,
          currentPassword: formData.currentPassword
        })
      });

      const vd = await vr.json();

      if (!vr.ok) {
        setErrMsg(vd.error || "Incorrect password.");
        return;
      }
    }

    const r = await fetch(`${API_BASE_URL}/send-password-change-code`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tok()}`
      },
      body: JSON.stringify({
        email: safeEmail,
        employeeNumber: safeEmployeeNumber
      })
    });

    const d = await r.json();

    if (r.ok) {
      setCurrentStep(1);
      setShowVerifyModal(true);
    } else {
      setErrMsg(d.error || "Failed to send code.");
    }
  } catch {
    setErrMsg("Connection error.");
  } finally {
    setLoading(false);
  }
};

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    if (!formData.verificationCode) { setErrMsg("Enter the verification code."); return; }
    if (!userEmail || !userEmail.trim()) { setErrMsg("No email found in your session. Please log in again."); return; }
    if (!employeeNumber || !String(employeeNumber).trim()) { setErrMsg("No employee number found in your session. Please log in again."); return; }
    setLoading(true); setErrMsg("");
    try {
      const r = await fetch(`${API_BASE_URL}/verify-password-change-code`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok()}` }, body: JSON.stringify({ email: userEmail.trim(), employeeNumber: String(employeeNumber).trim(), code: formData.verificationCode }) });
      const d = await r.json();
      // changeToken proves the code was verified; the last step only accepts it
      if (r.ok) { setChangeToken(d.changeToken || ""); setCurrentStep(2); } else setErrMsg(d.error || "Invalid or expired code.");
    } catch { setErrMsg("Connection error."); } finally { setLoading(false); }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (formData.newPassword !== formData.confirmPassword) { setErrMsg("Passwords do not match."); return; }
    if (!pwAllOk) { setErrMsg("Your new password does not meet all the rules yet."); return; }
    if (!passwordConfirmed) { setErrMsg("Tick the confirmation checkbox."); return; }
    if (!userEmail || !userEmail.trim()) { setErrMsg("No email found in your session. Please log in again."); return; }
    if (!employeeNumber || !String(employeeNumber).trim()) { setErrMsg("No employee number found in your session. Please log in again."); return; }
    setLoading(true); setErrMsg("");
    try {
      const r = await fetch(`${API_BASE_URL}/complete-password-change`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok()}` }, body: JSON.stringify({ email: userEmail.trim(), employeeNumber: String(employeeNumber).trim(), changeToken, newPassword: formData.newPassword, confirmPassword: formData.confirmPassword }) });
      const d = await r.json();
      if (r.ok) setShowSuccessModal(true); else setErrMsg(d.error || "Failed to change password.");
    } catch { setErrMsg("Connection error."); } finally { setLoading(false); }
  };

  const handleSuccessClose = () => { setShowSuccessModal(false); setLogoutOpen(true); setTimeout(() => { recordServerLogout("manual"); localStorage.clear(); sessionStorage.clear(); window.location.href = "/"; }, 3000); };

  const handleContactSubmit = async () => {
    if (!contactForm.message && !contactAttachment) { setErrMsg("Message or attachment is required."); return; }
    setLoading(true); setErrMsg("");
    try {
      const fd = new FormData();
      fd.append("name", [firstName, lastName].filter(Boolean).join(" ") || userEmail);
      fd.append("email", userEmail);
      fd.append("employee_number", employeeNumber || "");
      fd.append("subject", contactForm.subject || "");
      fd.append("message", contactForm.message);
      if (contactAttachment) fd.append("attachment", contactAttachment);
      const res = await axios.post(`${API_BASE_URL}/api/contact-us`, fd, { headers: { Authorization: `Bearer ${tok()}` } });
      if (res.status === 200 || res.status === 201) {
        notify("Message submitted."); setContactForm(p => ({ ...p, subject: "", message: "" })); setContactAttachment(null);
        await fetchTickets(res.data?.id); setContactView("thread");
      }
    } catch (err) { setErrMsg(err.response?.data?.error || "Connection error."); } finally { setLoading(false); }
  };

  // Latest incoming message per ticket: "fresh" until the viewer opens it (tracked per user in localStorage).
  const seenKey = `supportSeen3:${employeeNumber}`;
  const seenRef = useRef(null); // { key, map }: the map belongs to one seenKey, so a changed key can never reuse a stale one
  const [, setSeenTick] = useState(0);
  const tsOf = (s) => new Date(s.last_message_at || s.created_at || 0).getTime();
  const isIncoming = (s) => String(s.last_sender_emp ?? s.employee_number ?? "") !== String(employeeNumber ?? "");
  const seenMap = () => (seenRef.current && seenRef.current.key === seenKey ? seenRef.current.map : null);
  const isFresh = (s) => isIncoming(s) && tsOf(s) > ((seenMap() || {})[s.id] || 0);
  const ensureSeen = (list) => {
    if (seenMap()) return;
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(seenKey)); } catch {}
    let map;
    map = stored || {}; // nothing opened yet: every reply that hasn't been read stays unread until opened
    seenRef.current = { key: seenKey, map };
  };
  const markSeen = (s) => {
    ensureSeen(contactSubmissions);
    const map = { ...(seenMap() || {}), [s.id]: tsOf(s) };
    seenRef.current = { key: seenKey, map };
    try { localStorage.setItem(seenKey, JSON.stringify(map)); } catch {}
    setSeenTick(t => t + 1);
    notifySupportCountsChanged(); // refresh the sidebar indicator
  };

  const fetchTickets = async (selectId = null) => {
    try {
      const r = await axios.get(`${API_BASE_URL}/api/contact-us`, { headers: { Authorization: `Bearer ${tok()}` } });
      const list = r.data.data || r.data || [];
      ensureSeen(list);
      list.sort((a, b) => {
        const fa = isFresh(a) ? 0 : 1, fb = isFresh(b) ? 0 : 1;
        if (fa !== fb) return fa - fb;
        const ra = a.status === "resolved" ? 1 : 0, rb = b.status === "resolved" ? 1 : 0;
        return ra !== rb ? ra - rb : tsOf(b) - tsOf(a);
      });
      setContactSubmissions(list);
      notifySupportCountsChanged();
      if (selectId) { const match = list.find(s => String(s.id) === String(selectId)); if (match) { setSelectedSub(match); setContactView("thread"); return; } }
      const pendingId = _pendingTicketId.current;
      if (pendingId) {
        _pendingTicketId.current = null; _pendingFromNotification.current = false;
        const match = list.find(s => String(s.id) === String(pendingId));
        if (match) { setSelectedSub(match); setContactView("thread"); return; }
      }
      if (_pendingFromNotification.current) {
        _pendingFromNotification.current = false;
        const mostRecent = [...list].sort((a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0))[0];
        if (mostRecent) { setSelectedSub(mostRecent); setContactView("thread"); return; }
      }
    } catch {}
  };

  const fetchMessages = async (ticketId) => {
    if (!ticketId) { setContactMessages([]); return; }
    setMessagesLoading(true);
    try { const r = await axios.get(`${API_BASE_URL}/api/contact-us/${ticketId}/messages`, { headers: { Authorization: `Bearer ${tok()}` } }); setContactMessages(r.data.data || r.data || []); }
    catch { setContactMessages([]); } finally { setMessagesLoading(false); }
  };

  const handleSendThreadMessage = async () => {
    if (!selectedSub || (!adminReply.trim() && !replyAttachment)) return;
    stopTyping("ticket", "ticketTyping", ticketTypingPayload());
    setLoading(true); setErrMsg("");
    try {
      const fd = new FormData(); fd.append("message", adminReply.trim()); if (replyAttachment) fd.append("attachment", replyAttachment);
      await axios.post(`${API_BASE_URL}/api/contact-us/${selectedSub.id}/messages`, fd, { headers: { Authorization: `Bearer ${tok()}` } });
      setAdminReply(""); setReplyAttachment(null); await fetchTickets(selectedSub.id); await fetchMessages(selectedSub.id);
      // An admin reply moves the ticket to "Replied": follow it there (unless viewing "All")
      if (["superadmin", "administrator", "technical"].includes(userRole)) { setContactStatusFilter("replied"); setContactPage(1); }
    } catch { setErrMsg("Failed to send message."); } finally { setLoading(false); }
  };

  const fetchFeedbackMessages = async (ticketId) => {
    if (!ticketId) { setFeedbackMessages([]); return; }
    setFeedbackLoading(true);
    try { const r = await axios.get(`${API_BASE_URL}/api/contact-us/${ticketId}/feedback`, { headers: { Authorization: `Bearer ${tok()}` } }); const list = r.data.data || r.data || []; setFeedbackMessages(list); if (!isAdmin) setFeedbackSubmitted(list.length > 0); }
    catch { setFeedbackMessages([]); } finally { setFeedbackLoading(false); }
  };

  const handleSendFeedback = async () => {
    if (!selectedSub || (!feedbackReply.trim() && !feedbackAttachment && !feedbackRating)) return;
    setLoading(true); setErrMsg("");
    try {
      const fd = new FormData(); fd.append("message", feedbackReply.trim()); if (feedbackRating) fd.append("rating", String(feedbackRating)); if (feedbackAttachment) fd.append("attachment", feedbackAttachment);
      await axios.post(`${API_BASE_URL}/api/contact-us/${selectedSub.id}/feedback`, fd, { headers: { Authorization: `Bearer ${tok()}` } });
      if (isAdmin) await fetchFeedbackMessages(selectedSub.id);
      setFeedbackReply(""); setFeedbackAttachment(null); setFeedbackRating(0); setFeedbackSubmitted(true); setFeedbackOpen(false);
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed to send feedback."); } finally { setLoading(false); }
  };

  const handleSaveFaq = async () => {
    if (!faqForm.question || !faqForm.answer) { setErrMsg("Question and answer required."); return; }
    setLoading(true); setErrMsg("");
    try {
      if (editingFaq) await axios.put(`${API_BASE_URL}/api/faqs/${editingFaq.id}`, faqForm, { headers: { Authorization: `Bearer ${tok()}` } });
      else await axios.post(`${API_BASE_URL}/api/faqs`, faqForm, { headers: { Authorization: `Bearer ${tok()}` } });
      setFaqDialogOpen(false); const r = await axios.get(`${API_BASE_URL}/api/faqs`); setFaqs(r.data); notify(editingFaq ? "FAQ updated." : "FAQ created.");
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed to save."); } finally { setLoading(false); }
  };

  const handleDeleteFaq = async (id) => {
    if (!window.confirm("Delete this FAQ?")) return;
    setLoading(true);
    try { await axios.delete(`${API_BASE_URL}/api/faqs/${id}`, { headers: { Authorization: `Bearer ${tok()}` } }); const r = await axios.get(`${API_BASE_URL}/api/faqs`); setFaqs(r.data); notify("FAQ deleted."); }
    catch (err) { setErrMsg(err.response?.data?.error || "Failed."); } finally { setLoading(false); }
  };

  const handleSaveAbout = async () => {
    if (!aboutForm.title || !aboutForm.content) { setErrMsg("Title and content required."); return; }
    setLoading(true); setErrMsg("");
    try {
      await axios.put(`${API_BASE_URL}/api/about-us`, { ...aboutForm, sections: aboutForm.sections ? fromFormSections(aboutForm.sections) : undefined }, { headers: { Authorization: `Bearer ${tok()}` } });
      setAboutEditMode(false); const r = await axios.get(`${API_BASE_URL}/api/about-us`); setAboutUs(r.data); notify("About Us updated.");
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed."); } finally { setLoading(false); }
  };

  const fetchUsersData = async (empNum) => {
    try {
      const token = tok(); if (!token || !empNum) return;
      const res = await axios.get(`${API_BASE_URL}/users/${empNum}`, { headers: { Authorization: `Bearer ${token}` } });
      const user = res.data?.user || res.data; setFirstName(user?.firstName || ""); setLastName(user?.lastName || "");
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed."); } finally { setLoading(false); }
  };

  const handleSavePolicy = async () => {
    if (!policyForm.title || !policyForm.content) { setErrMsg("Title and content required."); return; }
    setLoading(true); setErrMsg("");
    try {
      const r = editingPolicy
        ? await axios.put(`${API_BASE_URL}/api/policies/${editingPolicy.id}`, policyForm, { headers: { Authorization: `Bearer ${tok()}` } })
        : await axios.post(`${API_BASE_URL}/api/policies`, policyForm, { headers: { Authorization: `Bearer ${tok()}` } });
      notify(`Policy ${editingPolicy ? "updated" : "created"}. Version: ${r.data.version}`);
      setPolicyDialogOpen(false); const pr = await axios.get(`${API_BASE_URL}/api/policies`); setPolicies(pr.data);
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed."); } finally { setLoading(false); }
  };

  const handleDeletePolicy = async (id) => {
    if (!window.confirm("Delete this policy?")) return;
    setLoading(true);
    try { await axios.delete(`${API_BASE_URL}/api/policies/${id}`, { headers: { Authorization: `Bearer ${tok()}` } }); const r = await axios.get(`${API_BASE_URL}/api/policies`); setPolicies(r.data); notify("Policy deleted."); }
    catch (err) { setErrMsg(err.response?.data?.error || "Failed."); } finally { setLoading(false); }
  };

  const handleUpdateSubStatus = async (id, status, adminNotes = null) => {
    setLoading(true);
    try {
      await axios.put(`${API_BASE_URL}/api/contact-us/${id}`, { status, admin_notes: adminNotes }, { headers: { Authorization: `Bearer ${tok()}` } });
      notify(adminNotes ? "Reply sent." : "Status updated."); fetchTickets(id); fetchMessages(id);
      if (selectedSub) setSelectedSub(p => ({ ...p, status: status || p.status, admin_notes: adminNotes !== null ? adminNotes : p.admin_notes }));
      if (adminNotes) setAdminReply("");
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed."); } finally { setLoading(false); }
  };

  const STATUS_NOTES = {
    on_process: [
      { label: "Under review", hi: "Good day.", text: "We have received your concern and it is now being processed by the support team. We will update you once there is progress." },
      { label: "More details", hi: "Hello.", text: "We are currently reviewing your concern. To proceed, kindly provide additional details or a screenshot of the issue. Thank you." },
      { label: "Forwarded", hi: "Greetings.", text: "Your concern has been forwarded to the responsible unit for appropriate action. We will keep you informed of any developments." },
      { label: "Verifying", hi: "Good day.", text: "We are currently verifying the records related to your concern. Please allow us some time to complete this review." },
      { label: "Awaiting approval", hi: "Hello.", text: "Your concern is pending approval from the concerned office. We will notify you as soon as a decision has been made." },
      { label: "Follow-up", hi: "Hi.", text: "We are following up on your concern with the concerned personnel. Thank you for your patience and understanding." },
    ],
    resolved: [
      { label: "Resolved", hi: "Good day.", text: "We are pleased to inform you that your concern has been resolved. Thank you for reaching out. Should the issue persist, please send us a new message." },
      { label: "Fixed", hi: "Hello.", text: "The issue you reported has been addressed and corrected. Kindly verify on your end and let us know if everything is in order." },
      { label: "Answered", hi: "Greetings.", text: "Your inquiry has been addressed and this ticket is now closed. You may message us again should you need further assistance." },
      { label: "Records updated", hi: "Good day.", text: "Your records have been reviewed and updated accordingly. Please check the system to confirm the changes. Thank you." },
      { label: "Request completed", hi: "Hello.", text: "Your request has been completed. Thank you for your patience. Please do not hesitate to contact us if you need further assistance." },
      { label: "No action needed", hi: "Hi.", text: "After review, no further action is required on your concern at this time. If you have additional questions, please send us a new message." },
    ],
  };
  // Each option opens with its own greeting (Good day / Hello / Greetings / Hi); the dropdown shows the short label only
  const withGreeting = (n) => `${n.hi} ${n.text}`;
  const allNoteTexts = () => Object.values(STATUS_NOTES).flat().map(n => n.text);
  const handlePickStatus = (value) => {
    setStatusPick(value);
    // Pre-fill the first template; never overwrite something the admin typed themselves.
    const isTemplate = (t) => allNoteTexts().some(x => t.endsWith(x));
    setAdminReply(prev => (!prev.trim() || isTemplate(prev)) ? (STATUS_NOTES[value]?.[0] ? withGreeting(STATUS_NOTES[value][0]) : "") : prev);
  };
  const openLog = async () => {
    if (!selectedSub) return;
    setLogRows([]); setLogOpen(true); setLogLoading(true);
    try { const r = await axios.get(`${API_BASE_URL}/api/contact-us/${selectedSub.id}/logs`, { headers: { Authorization: `Bearer ${tok()}` } }); setLogRows(r.data.data || []); }
    catch { setLogRows([]); } finally { setLogLoading(false); }
  };
  const openForward = async () => {
    setForwardTo(""); setForwardNote(""); setForwardOpen(true);
    try { const r = await axios.get(`${API_BASE_URL}/api/contact-us-admins`, { headers: { Authorization: `Bearer ${tok()}` } }); setForwardAdmins(r.data.data || []); }
    catch { setForwardAdmins([]); }
  };
  const handleForward = async () => {
    if (!selectedSub || !forwardTo) return;
    setLoading(true); setErrMsg("");
    try {
      const r = await axios.put(`${API_BASE_URL}/api/contact-us/${selectedSub.id}/forward`, { to_employee_number: forwardTo, note: forwardNote }, { headers: { Authorization: `Bearer ${tok()}` } });
      const id = selectedSub.id;
      setForwardOpen(false); notify(`Ticket forwarded to ${r.data.handled_by_name}.`);
      if (userRole === "superadmin") {
        setSelectedSub(p => (p && p.id === id ? { ...p, handled_by_name: r.data.handled_by_name, handled_by_employee_number: r.data.handled_by_employee_number } : p));
        fetchTickets(id);
      } else { // the ticket now belongs to someone else, so it leaves this admin's view
        setSelectedSub(null); setAdminReply(""); fetchTickets();
      }
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed to forward ticket."); } finally { setLoading(false); }
  };
  const handleApplyStatus = async () => {
    if (!selectedSub || !statusPick) return;
    const target = statusPick;
    await handleUpdateSubStatus(selectedSub.id, target, adminReply.trim() || null);
    setStatusPick(""); setStatusOpen(false);
    // Follow the ticket to the tab it now belongs to 
    setContactStatusFilter(target); setContactPage(1);
  };

  const handlePasteAttachment = (e, setAttachment) => {
    const items = Array.from(e.clipboardData?.items || []); const fileItem = items.find(i => i.kind === "file");
    if (fileItem) { const file = fileItem.getAsFile(); if (file) setAttachment(file); }
  };

  useEffect(() => { fetchUsersData(employeeNumber); }, []);
  useEffect(() => { if (activeSection === "contact") fetchTickets(); }, [activeSection]);
  useEffect(() => { fetchMessages(selectedSub?.id); }, [selectedSub?.id]);
  useEffect(() => { setContactPage(1); }, [contactStatusFilter, contactSearch]);
  useEffect(() => { setLogPage(1); }, [logSearch, logAction, logStatus, logActor, logFrom, logTo]);
  // The employee number can arrive after the list does: load that person's "seen" record once it does
  useEffect(() => { if (contactSubmissions.length) { ensureSeen(contactSubmissions); setSeenTick(t => t + 1); } }, [seenKey]); // eslint-disable-line
  useEffect(() => {
    if (activeSection !== "logs") return;
    setAllLogsLoading(true);
    axios.get(`${API_BASE_URL}/api/contact-us-logs`, { headers: { Authorization: `Bearer ${tok()}` } })
      .then(r => setAllLogs(r.data.data || [])).catch(() => setAllLogs([])).finally(() => setAllLogsLoading(false));
    if (!contactSubmissions.length) fetchTickets();
  }, [activeSection]); // eslint-disable-line
  useEffect(() => {
    if (contactView !== "thread" || !selectedSub) return;
    const cur = contactSubmissions.find(s => s.id === selectedSub.id);
    if (cur && isFresh(cur)) markSeen(cur);
  }, [contactSubmissions, selectedSub?.id, contactView]);

  useEffect(() => {
    if (!socket || !connected) return;
    const onContactThreadChanged = (payload) => {
      if (activeSection !== "contact") return;
      const contactId = payload?.contactId;
      // Refresh the list; only re-select the ticket that is already open, so a new or changed ticket never takes over the conversation on screen
      fetchTickets(contactView === "thread" ? selectedSub?.id : null);
      if (!contactId || contactId === selectedSub?.id) fetchMessages(selectedSub?.id);
    };
    socket.on("contactThreadChanged", onContactThreadChanged);
    return () => socket.off("contactThreadChanged", onContactThreadChanged);
  }, [socket, connected, activeSection, selectedSub?.id, contactView]);

  /* ── Typing indicators (live, not stored) ── */
  const [ticketTyper, setTicketTyper] = useState(null); // { contactId, name }
  const [chatTyper, setChatTyper]     = useState(null); // peer employee number
  const ticketTypingTimer = useRef(null);
  const chatTypingTimer   = useRef(null);
  const lastTypingEmit    = useRef({ ticket: 0, chat: 0 });
  const typingStopTimer   = useRef({ ticket: null, chat: null });

  // Emit "typing" at most every 2s, and "stopped" after 3s of silence
  const emitTyping = (kind, event, payload) => {
    if (!socket || !connected) return;
    const now = Date.now();
    if (now - lastTypingEmit.current[kind] > 2000) { socket.emit(event, { ...payload, typing: true }); lastTypingEmit.current[kind] = now; }
    clearTimeout(typingStopTimer.current[kind]);
    typingStopTimer.current[kind] = setTimeout(() => { socket.emit(event, { ...payload, typing: false }); lastTypingEmit.current[kind] = 0; }, 3000);
  };
  const stopTyping = (kind, event, payload) => {
    clearTimeout(typingStopTimer.current[kind]);
    if (socket && connected && lastTypingEmit.current[kind]) socket.emit(event, { ...payload, typing: false });
    lastTypingEmit.current[kind] = 0;
  };
  const ticketTypingPayload = () => ({ contactId: selectedSub?.id, ownerEmployeeNumber: selectedSub?.employee_number });

  useEffect(() => {
    if (!socket || !connected) return;
    const onTicketTyping = (p) => {
      clearTimeout(ticketTypingTimer.current);
      if (!p?.typing) { setTicketTyper(null); return; }
      setTicketTyper({ contactId: p.contactId, name: p.name });
      ticketTypingTimer.current = setTimeout(() => setTicketTyper(null), 4000);
    };
    const onDirectTyping = (p) => {
      clearTimeout(chatTypingTimer.current);
      if (!p?.typing) { setChatTyper(null); return; }
      setChatTyper(String(p.from));
      chatTypingTimer.current = setTimeout(() => setChatTyper(null), 4000);
    };
    socket.on("ticketTyping", onTicketTyping);
    socket.on("directTyping", onDirectTyping);
    return () => { socket.off("ticketTyping", onTicketTyping); socket.off("directTyping", onDirectTyping); };
  }, [socket, connected]);

  // Clear the indicator when the new message arrives or the open conversation changes
  useEffect(() => { setTicketTyper(null); }, [selectedSub?.id, contactMessages.length]);
  useEffect(() => { setChatTyper(null); }, [chatPeer?.peer, chatMessages.length]);

  useEffect(() => {
    if (!firstName && !lastName && !userEmail) return;
    setContactForm(p => ({ ...p, name: [firstName, lastName].filter(Boolean).join(" ") || p.name, email: userEmail || p.email }));
  }, [firstName, lastName, userEmail]);

  useEffect(() => { setFeedbackMessages([]); setFeedbackReply(""); setFeedbackAttachment(null); setFeedbackRating(0); setFeedbackSubmitted(false); }, [selectedSub?.id]);

  useEffect(() => {
    if (contactView === "compose" || !selectedSub) return;
    setTimeout(() => { if (threadScrollRef.current) threadScrollRef.current.scrollTop = threadScrollRef.current.scrollHeight; }, 100);
  }, [contactMessages, messagesLoading, contactView, selectedSub?.id]);

  /* ── Direct chat (non-staff roles) ── */
  const canChat = !!userRole && userRole !== "staff";
  const chatAuth = () => ({ headers: { Authorization: `Bearer ${tok()}` } });

  const fetchChatConvos = async () => {
    try { const r = await axios.get(`${API_BASE_URL}/api/chat/conversations`, chatAuth()); setChatConvos(r.data.data || []); notifySupportCountsChanged(); } catch {}
  };
  const fetchChatMessages = async (peerId) => {
    if (!peerId) { setChatMessages([]); return; }
    try {
      const r = await axios.get(`${API_BASE_URL}/api/chat/messages/${peerId}`, chatAuth());
      setChatMessages(r.data.data || []);
      fetchChatConvos();
    } catch { setChatMessages([]); }
  };
  const handleSendChat = async () => {
    if (!chatPeer || (!chatText.trim() && !chatAttachment)) return;
    stopTyping("chat", "directTyping", { to: chatPeer.peer });
    try {
      const fd = new FormData(); fd.append("message", chatText.trim()); if (chatAttachment) fd.append("attachment", chatAttachment);
      await axios.post(`${API_BASE_URL}/api/chat/messages/${chatPeer.peer}`, fd, chatAuth());
      setChatText(""); setChatAttachment(null);
      await fetchChatMessages(chatPeer.peer);
    } catch (err) { setErrMsg(err.response?.data?.error || "Failed to send message."); }
  };

  useEffect(() => { if (activeSection === "messages" && canChat) fetchChatConvos(); }, [activeSection, canChat]); // eslint-disable-line
  useEffect(() => { if (activeSection === "messages" && canChat) fetchChatMessages(chatPeer?.peer); }, [chatPeer?.peer]); // eslint-disable-line
  useEffect(() => {
    if (activeSection !== "messages" || !canChat) return;
    axios.get(`${API_BASE_URL}/api/chat/users`, chatAuth()).then(r => setChatUsers(r.data.data || [])).catch(() => setChatUsers([]));
  }, [activeSection, canChat]); // eslint-disable-line
  useEffect(() => {
    if (!socket || !connected || !canChat) return;
    const onDirect = (payload) => {
      fetchChatConvos();
      if (activeSection === "messages" && chatPeer && (payload?.from === chatPeer.peer || payload?.to === chatPeer.peer)) fetchChatMessages(chatPeer.peer);
    };
    socket.on("directMessage", onDirect);
    return () => socket.off("directMessage", onDirect);
  }, [socket, connected, canChat, activeSection, chatPeer?.peer]); // eslint-disable-line
  useEffect(() => { setTimeout(() => { if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight; }, 80); }, [chatMessages, chatPeer?.peer]);

  // An admin viewing a "new" ticket (including one auto-selected on load) counts as having read it.
  const autoReadRef = useRef(new Set());
  useEffect(() => {
    const admin = ["superadmin", "administrator", "technical"].includes(userRole);
    if (!admin || contactView !== "thread" || !selectedSub || (selectedSub.status || "new") !== "new") return;
    if (selectedSub.forward_ack_pending) return; // a forwarded ticket is acknowledged below instead
    if (autoReadRef.current.has(selectedSub.id)) return;
    autoReadRef.current.add(selectedSub.id);
    const id = selectedSub.id;
    axios.put(`${API_BASE_URL}/api/contact-us/${id}`, { status: "read" }, { headers: { Authorization: `Bearer ${tok()}` } })
      .then(() => { setSelectedSub(p => (p && p.id === id ? { ...p, status: "read" } : p)); fetchTickets(id); })
      .catch(() => autoReadRef.current.delete(id));
  }, [selectedSub?.id, selectedSub?.status, selectedSub?.forward_ack_pending, contactView, userRole]);

  // The admin a ticket was forwarded to opens it: the hand-over is shown and the employee is told it was received (status is unchanged)
  const ackRef = useRef(new Set());
  useEffect(() => {
    const admin = ["superadmin", "administrator", "technical"].includes(userRole);
    if (!admin || contactView !== "thread" || !selectedSub?.forward_ack_pending) return;
    if (String(selectedSub.handled_by_employee_number || "") !== String(employeeNumber || "")) return;
    if (ackRef.current.has(selectedSub.id)) return;
    ackRef.current.add(selectedSub.id);
    const id = selectedSub.id;
    axios.post(`${API_BASE_URL}/api/contact-us/${id}/acknowledge`, {}, { headers: { Authorization: `Bearer ${tok()}` } })
      .then(r => {
        if (!r.data?.acknowledged) return;
        setSelectedSub(p => (p && p.id === id ? { ...p, forward_ack_pending: 0 } : p));
        fetchTickets(id); fetchMessages(id);
      })
      .catch(() => ackRef.current.delete(id));
  }, [selectedSub?.id, selectedSub?.forward_ack_pending, contactView, userRole]);

  if (pageLoading) return <SettingsWireframe />;

  const isAdmin = ["superadmin", "administrator", "technical"].includes(userRole);
  // "Needs assistance": unassigned, and nobody has replied, processed or resolved it yet
  const needsHelp = (sub) => (!sub.handled_by_employee_number && ["new", "read"].includes(sub.status || "new")) || !!sub.forward_ack_pending;
  const filteredContactSubmissions = contactStatusFilter === "all" ? contactSubmissions
    : contactStatusFilter === "pending" ? contactSubmissions.filter(needsHelp)
    : contactSubmissions.filter(sub => (sub.status || "new") === contactStatusFilter);

  const displayName  = [firstName, lastName].filter(Boolean).join(" ") || userEmail;
  const displayEmpNo = employeeNumber || "—";
  const displayEmail = userEmail || "—";

  /* ── Derived page data ── */
  const pw = formData.newPassword;
  const PW_COMMON = ["password", "payroll", "admin", "123456", "qwerty", "letmein", "welcome", "hris", "iloveyou", "abc123", "111111"];
  const pwRules = [
    { ok: pw.length >= pwPolicy.minLength, t: `${pwPolicy.minLength}+ characters` },
    pwPolicy.upperLower && { ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw), t: "Upper & lower case" },
    pwPolicy.requireNumber && { ok: /\d/.test(pw), t: "A number" },
    pwPolicy.requireSymbol && { ok: /[^A-Za-z0-9]/.test(pw), t: "A symbol" },
    pwPolicy.blockCommon && { ok: pw.length > 0 && !PW_COMMON.some(c => pw.toLowerCase().includes(c)), t: "Not a common password" },
    // Needs the saved history, so the server checks it when the password is submitted
    pwPolicy.preventReuse > 0 && { ok: null, t: `Not one of your last ${pwPolicy.preventReuse}` },
  ].filter(Boolean);
  const pwChecked = pwRules.filter(r => r.ok !== null);
  const pwAllOk = pwChecked.every(r => r.ok);
  const pwScore = pwChecked.length ? Math.round((pwChecked.filter(r => r.ok).length / pwChecked.length) * 4) : 0;
  const pwColor = ["#e8dede", "#c62828", "#d97706", "#65a30d", "#16a34a"][pwScore];

  const mfaTag = <Tag label={enableMFA ? "Enabled" : "Disabled"} color={enableMFA ? "#16a34a" : "#6b7280"} />;
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";

  const securityChecks = [
    { label: "Email address linked", ok: !!userEmail, action: userEmail ? "Manage" : "Add", go: "email" },
    { label: "Two-factor authentication", ok: enableMFA, action: enableMFA ? "Manage" : "Enable", go: "security" },
  ];
  const securityPct = Math.round((securityChecks.filter(c => c.ok).length / securityChecks.length) * 100);
  const securityLabel = securityPct === 100 ? "Well protected" : securityPct > 0 ? "Needs attention" : "At risk";

  /* Score / snapshot / tips row shared by the three account pages */
  const renderOverview = () => (
    <>
      <AbHeading>Your account security</AbHeading>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1.15fr 1fr 1fr" }, gap: "14px" }}>
        <SectionCard sx={{ p: "20px", background: "linear-gradient(160deg,#5a1d1d,#7e2c2c 60%,#9a4444)", color: "#fff", borderColor: "transparent" }}>
          <Box sx={{ color: "rgba(255,255,255,0.7)" }}><CardLabel icon={Shield}>Security score</CardLabel></Box>
          <Box sx={{ display: "flex", gap: "18px", alignItems: "center", mb: "14px" }}>
            <Ring pct={securityPct} />
            <Box>
              <Typography sx={{ fontSize: "0.94rem", fontWeight: 700 }}>{securityLabel}</Typography>
              <Typography sx={{ fontSize: "0.75rem", color: "rgba(255,255,255,0.78)", mt: "2px" }}>Complete the checklist below to improve.</Typography>
            </Box>
          </Box>
          {securityChecks.map(c => (
            <Box key={c.label} sx={{ display: "flex", alignItems: "center", gap: "10px", px: "12px", py: "9px", borderRadius: "8px", fontSize: "0.78rem", mb: "6px", bgcolor: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.18)" }}>
              <Box sx={{ width: 18, height: 18, borderRadius: "50%", display: "grid", placeItems: "center", flexShrink: 0, bgcolor: c.ok ? "#fff" : "rgba(255,255,255,0.28)", color: c.ok ? T.accent : "#fff" }}>
                <Check sx={{ fontSize: 12 }} />
              </Box>
              {c.label}
              <Box component="a" onClick={() => setActiveSection(c.go)} sx={{ ml: "auto", fontSize: "0.72rem", fontWeight: 600, color: "#fff", textDecoration: "underline", cursor: "pointer" }}>{c.action}</Box>
            </Box>
          ))}
        </SectionCard>

        <SectionCard sx={{ p: "20px" }}>
          <Box sx={{ color: alpha(T.accent, 0.55) }}><CardLabel icon={Business}>Account snapshot</CardLabel></Box>
          {[
            { k: "Name", v: displayName },
            { k: "Employee No.", v: displayEmpNo, mono: true },
            { k: "Email", v: displayEmail, mono: true },
            { k: "2FA", v: mfaTag },
          ].map(r => (
            <Box key={r.k} sx={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", py: "9px", borderBottom: "1px solid rgba(0,0,0,0.06)", fontSize: "0.78rem", "&:last-child": { borderBottom: 0 } }}>
              <Box component="span" sx={{ color: MUTED }}>{r.k}</Box>
              <Box component="b" sx={{ fontWeight: 600, textAlign: "right", wordBreak: "break-all", fontFamily: r.mono ? "'JetBrains Mono', monospace" : undefined, fontSize: r.mono ? "0.72rem" : undefined }}>{r.v}</Box>
            </Box>
          ))}
        </SectionCard>

        <SectionCard sx={{ p: "20px" }}>
          <Box sx={{ color: alpha(T.accent, 0.55) }}><CardLabel icon={VerifiedUserOutlined}>Security tips</CardLabel></Box>
          <TipList items={[
            "Use at least 10 characters mixing letters, numbers and symbols.",
            "Never share your password or one-time code with anyone.",
            "Keep your linked email current so you can always receive codes.",
            "Sign out on shared computers when you're done.",
          ]} />
        </SectionCard>
      </Box>

      <Box sx={{ mt: "14px", display: "flex", alignItems: "center", gap: 2, flexWrap: "wrap", px: "22px", py: 2, background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)", border: `1px solid ${BD}`, borderRadius: "12px" }}>
        <Box>
          <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: T.accent }}>Need a hand with your account?</Typography>
          <Typography sx={{ fontSize: "0.78rem", color: T.accentMid, mt: "2px" }}>Browse common answers or message the support team.</Typography>
        </Box>
        <Box sx={{ ml: "auto", display: "flex", gap: 1.5 }}>
          <Btn outline sm onClick={() => setActiveSection("faqs")}>Browse FAQs</Btn>
          <Btn sm onClick={() => setActiveSection("contact")}>Contact Support</Btn>
        </Box>
      </Box>
    </>
  );

  /* ── Password step forms ── */
  const renderStep = () => {
    switch (currentStep) {
      case 0: return (
        <Box component="form" onSubmit={handleRequestCode}>
          <InfoBox>{userEmail ? <>{pwPolicy.requireCurrent !== false ? "Enter your current password to verify identity. " : "To verify it's you, "}A one-time code will be sent to <strong style={{ color: TXT }}>{userEmail}</strong>.</> : <>No email linked. Configure one under <strong style={{ color: TXT }}>Email Settings</strong> first.</>}</InfoBox>
          {pwPolicy.requireCurrent !== false && (
          <Box sx={{ mb: 2.5 }}>
            <FL req>Current Password</FL>
            <FieldInput fullWidth size="small" type={showPw.current ? "text" : "password"} name="currentPassword" value={formData.currentPassword} onChange={handleChanges}
              InputProps={{ endAdornment: <InputAdornment position="end"><IconButton size="small" onClick={() => setShowPw(p => ({ ...p, current: !p.current }))} sx={{ color: MUTED }}>{showPw.current ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}</IconButton></InputAdornment> }} />
          </Box>
          )}
          <Btn type="submit" disabled={loading || !userEmail} startIcon={<MarkEmailReadOutlined />}>{loading ? "Sending…" : "Send Verification Code"}</Btn>
        </Box>
      );
      case 1: return (
        <Box component="form" onSubmit={handleVerifyCode}>
          <InfoBox>A 6-digit code has been sent to <strong style={{ color: TXT }}>{userEmail}</strong>. Check your inbox.</InfoBox>
          <Box sx={{ mb: 2.5 }}>
            <FL req>Verification Code</FL>
            <FieldInput fullWidth size="small" name="verificationCode" value={formData.verificationCode} onChange={handleChanges}
              inputProps={{ maxLength: 6, style: { textAlign: "center", fontSize: "1.75rem", letterSpacing: "0.6rem", fontWeight: 700, fontFamily: "'JetBrains Mono', monospace", padding: "12px" } }} />
          </Box>
          <Box sx={{ display: "flex", gap: 1.5 }}>
            <Btn outline onClick={() => setCurrentStep(0)} startIcon={<ArrowBack />}>Back</Btn>
            <Btn type="submit" disabled={loading} startIcon={<VerifiedUserOutlined />}>{loading ? "Verifying…" : "Verify Code"}</Btn>
          </Box>
        </Box>
      );
      case 2: return (
        <Box component="form" onSubmit={handleResetPassword}>
          <InfoBox>Set a new password that meets every rule below. Each rule gets a check as you type.</InfoBox>
          {[{ k: "new", name: "newPassword", lbl: "New Password" }, { k: "confirm", name: "confirmPassword", lbl: "Confirm New Password" }].map(({ k, name, lbl }) => (
            <Box key={k} sx={{ mb: 2.5 }}>
              <FL req>{lbl}</FL>
              <FieldInput fullWidth size="small" type={showPw[k] ? "text" : "password"} name={name} value={formData[name]} onChange={handleChanges}
                InputProps={{ endAdornment: <InputAdornment position="end"><IconButton size="small" onClick={() => setShowPw(p => ({ ...p, [k]: !p[k] }))} sx={{ color: MUTED }}>{showPw[k] ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}</IconButton></InputAdornment> }} />
              {k === "new" && (
                <>
                  <Box sx={{ display: "flex", gap: "5px", mt: "10px", mb: "6px" }}>
                    {[0, 1, 2, 3].map(i => <Box key={i} sx={{ flex: 1, height: 5, borderRadius: "3px", transition: "background-color .25s", bgcolor: i < pwScore ? pwColor : "#e8dede" }} />)}
                  </Box>
                  <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 14px", mt: 1 }}>
                    {pwRules.map(r => (
                      <Box key={r.t} sx={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "0.75rem", color: r.ok ? "#16a34a" : MUTED }}>
                        {r.ok ? <CheckCircle sx={{ fontSize: 13 }} /> : <RadioButtonUnchecked sx={{ fontSize: 13 }} />}{r.t}{r.ok === null ? " (checked when you save)" : ""}
                      </Box>
                    ))}
                  </Box>
                </>
              )}
            </Box>
          ))}
          <Box sx={{ mb: 3, display: "flex", alignItems: "flex-start", gap: 1 }}>
            <Checkbox checked={passwordConfirmed} onChange={e => setPasswordConfirmed(e.target.checked)} size="small" sx={{ mt: "-2px", p: 0.25, color: BD, "&.Mui-checked": { color: T.accent } }} />
            <Typography sx={{ fontSize: "0.84rem", color: MUTED, lineHeight: 1.6, cursor: "pointer" }} onClick={() => setPasswordConfirmed(!passwordConfirmed)}>I confirm that I want to change my account password.</Typography>
          </Box>
          <Box sx={{ display: "flex", gap: 1.5 }}>
            <Btn outline onClick={() => setCurrentStep(1)} startIcon={<ArrowBack />}>Back</Btn>
            <Btn type="submit" disabled={!passwordConfirmed || loading || !pwAllOk} startIcon={<LockResetOutlined />}>{loading ? "Updating…" : "Update Password"}</Btn>
          </Box>
        </Box>
      );
      default: return null;
    }
  };

  /* ── Support tickets | Messages tabs (admin scope), shown under the page banner ── */
  const supportTabs = isAdminScope && canChat ? (
    <Box sx={{ display: "flex", gap: 0.5, mt: 2.5, mb: 0.5, borderBottom: `1px solid ${BD}` }}>
      {[{ v: "contact", label: "Support tickets", Icon: ContactSupport, n: supportCounts.tickets }, { v: "messages", label: "Messages", Icon: ForumOutlined, n: supportCounts.messages }, ...(isAdmin ? [{ v: "logs", label: "Ticket Logs", Icon: History, n: 0 }] : [])].map(({ v, label, Icon, n }) => {
        const on = activeSection === v;
        const tab = (
          <Box key={v} onClick={() => setActiveSection(v)} sx={{
            display: "flex", alignItems: "center", gap: 0.9, px: 2, py: 1, cursor: "pointer",
            fontSize: "0.84rem", fontWeight: on ? 700 : 500, color: on ? T.accent : MUTED,
            bgcolor: on ? alpha(T.accent, 0.07) : "transparent",
            border: `1px solid ${on ? alpha(T.accent, 0.22) : "transparent"}`,
            borderBottom: `2px solid ${on ? T.accent : "transparent"}`,
            borderRadius: "8px 8px 0 0", mb: "-1px",
            transition: "all 0.15s ease",
            "&:hover": { color: T.accent, bgcolor: on ? alpha(T.accent, 0.07) : alpha(T.accent, 0.04) },
          }}>
            <Icon sx={{ fontSize: 16 }} />{label}{v === "messages" && <LockOutlined sx={{ fontSize: 13, opacity: 0.7 }} />}
            {n > 0 && (
              <Box component="span" sx={{ minWidth: 18, height: 18, px: 0.6, borderRadius: 9, bgcolor: "#d32f2f", color: "#fff", fontSize: "0.64rem", fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n > 99 ? "99+" : n}</Box>
            )}
          </Box>
        );
        return tab;
      })}
    </Box>
  ) : null;

  /* ── Sidebar NavItem ── */
  const NavItem = ({ section, icon: Icon, label }) => {
    const active = activeSection === section;
    return (
      <Box onClick={() => setActiveSection(section)} sx={{
        display: "flex", alignItems: "center", gap: 1.5,
        px: 3, py: 1.15, cursor: "pointer", mx: 1,
        borderRadius: "0 6px 6px 0",
        bgcolor: active ? alpha(T.accent, 0.07) : "transparent",
        transition: "all 0.12s ease",
        "&:hover": { bgcolor: active ? alpha(T.accent, 0.07) : alpha(T.accent, 0.03) },
      }}>
        <Icon sx={{ fontSize: 15, color: active ? T.accent : MUTED, flexShrink: 0 }} />
        <Typography sx={{ fontSize: "0.84rem", fontWeight: active ? 600 : 400, color: active ? TXT : MUTED, flex: 1 }}>{label}</Typography>
      </Box>
    );
  };

  /* ─────────────────────────────────────────────────────────────
     RENDER
  ───────────────────────────────────────────────────────────── */
  return (
    <Box sx={{ position: "relative", minHeight: ["contact", "messages", "logs"].includes(activeSection) ? 0 : "100vh" }}>
      <style>{GLOBAL_CSS}</style>

      {/* Loading overlay */}
      <Backdrop open={loading} sx={{ zIndex: (t) => t.zIndex.modal, position: "fixed", inset: 0, bgcolor: "rgba(15,23,42,0.45)" }}>
        <Box sx={{ textAlign: "center" }}>
          <Box sx={{ width: 36, height: 36, border: `2px solid ${alpha(T.accent, 0.2)}`, borderTopColor: T.accent, borderRadius: "50%", animation: "spin 0.7s linear infinite", mx: "auto" }} />
          <Typography sx={{ mt: 2, color: "#fff", fontSize: "0.8rem", fontWeight: 500 }}>Processing…</Typography>
        </Box>
      </Backdrop>

      {/* ══ MAIN CONTENT ══ */}
      <Box sx={{
        width: "100vw", maxWidth: "100%",
        position: "relative", left: "67%", transform: "translateX(-68%)",
        boxSizing: "border-box",
        pl: { xs: 2, sm: 3, md: 6 },
        pr: `${SIDEBAR_W - 35}px`,
        pt: ["contact", "messages", "logs"].includes(activeSection) ? 0 : 2, pb: ["contact", "messages", "logs"].includes(activeSection) ? 1 : 10,
      }}>


        {/* ── CHANGE PASSWORD ── */}
        {activeSection === "password" && (
          <>
            <Banner icon={VpnKey} eyebrow="Account · Security" title="Change Password"
              subtitle="Update your password with a three-step identity check. We'll send a one-time code to your email before anything changes." badge="3 steps" />
            <Facts items={[
              { label: "Employee No.", value: displayEmpNo },
              { label: "Two-factor", value: mfaTag },
              { label: "Code is sent to", value: displayEmail, mono: true },
            ]} />
            <AbHeading>Update your password</AbHeading>
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1fr 340px" }, gap: "14px", alignItems: "stretch" }}>
              <SectionCard sx={{ height: "100%" }}>
                <Box sx={{ p: "26px" }}>
                  <Box sx={{ display: "flex", alignItems: "center", mb: "22px" }}>
                    {STEPS.map((st, i) => (
                      <React.Fragment key={i}>
                        <Box sx={{ display: "flex", alignItems: "center", gap: "12px" }}>
                          <Box sx={{
                            width: 36, height: 36, borderRadius: "50%", flexShrink: 0,
                            display: "grid", placeItems: "center",
                            bgcolor: i <= currentStep ? T.accent : "transparent",
                            border: `1.5px solid ${i <= currentStep ? T.accent : BD}`,
                            transition: "all 0.2s ease",
                            ...(i === currentStep ? { boxShadow: `0 0 0 3px ${alpha(T.accent, 0.15)}` } : {}),
                          }}>
                            {i < currentStep
                              ? <Check sx={{ fontSize: 17, color: "#fff" }} />
                              : <Typography sx={{ fontSize: "0.81rem", fontWeight: 700, color: i <= currentStep ? "#fff" : MUTED }}>{i + 1}</Typography>}
                          </Box>
                          <Box sx={{ display: "flex", flexDirection: "column", lineHeight: 1.3 }}>
                            <Typography sx={{ fontSize: "0.78rem", fontWeight: i === currentStep ? 700 : 400, color: i === currentStep ? TXT : MUTED, lineHeight: 1.3 }}>{st.t}</Typography>
                            <Typography sx={{ fontSize: "0.69rem", color: MUTED, lineHeight: 1.3 }}>{st.s}</Typography>
                          </Box>
                        </Box>
                        {i < STEPS.length - 1 && <Box sx={{ flex: 1, height: 1.5, bgcolor: i < currentStep ? T.accent : BD, mx: "14px", transition: "background-color 0.2s ease" }} />}
                      </React.Fragment>
                    ))}
                  </Box>
                  <Box sx={{ border: `1px solid ${BD}`, bgcolor: SUBTLE, p: 3, borderRadius: "10px" }}>
                    {renderStep()}
                  </Box>
                </Box>
              </SectionCard>

              <Box sx={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <SectionCard sx={{ p: "22px" }}>
                  <Box sx={{ color: alpha(T.accent, 0.55) }}><CardLabel>A strong password</CardLabel></Box>
                  <TipList items={[
                    `Use ${pwPolicy.minLength} or more characters.`,
                    "Mix upper and lower case, numbers and symbols.",
                    "Avoid names, birthdays or your employee number.",
                    "Don't reuse a password from another site.",
                  ]} />
                </SectionCard>
                <SectionCard sx={{ p: "22px" }}>
                  <Box sx={{ color: alpha(T.accent, 0.55) }}><CardLabel>After you change it</CardLabel></Box>
                  <Typography sx={{ fontSize: "0.78rem", color: MUTED, lineHeight: 1.7 }}>You'll be signed out and asked to log in again with your new password.</Typography>
                  <Typography sx={{ fontSize: "0.78rem", color: MUTED, lineHeight: 1.7, mt: 1.5 }}><Box component="b" sx={{ color: TXT }}>Didn't ask for this?</Box> Contact support right away.</Typography>
                  <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", mt: 2 }}>
                    <Btn sm onClick={() => setActiveSection("contact")}>Contact Support</Btn>
                    <Btn outline sm onClick={() => setActiveSection("security")}>Review 2FA</Btn>
                  </Box>
                </SectionCard>
              </Box>
            </Box>
            {renderOverview()}
          </>
        )}

        {/* ── EMAIL SETTINGS ── */}
        {activeSection === "email" && (
          <>
            <Banner icon={EmailIcon} eyebrow="Account · Contact details" title="Email Settings"
              subtitle="Manage the email address linked to your account. It receives notifications and two-factor codes." />
            <Facts items={[
              { label: "Linked email", value: displayEmail, mono: true },
              { label: "Used for", value: "Notifications & 2FA codes" },
              { label: "Two-factor", value: mfaTag },
            ]} />
            <AbHeading>{userEmail ? "Update email address" : "Add email address"}</AbHeading>
            <SectionCard>
              <PanelHeader icon={EmailIcon} title={userEmail ? "Update Email Address" : "Add Email Address"} subtitle="Used for notifications and two-factor codes" />
              <Box sx={{ p: "26px" }}>
                <InfoBox>{userEmail ? "Update the email address linked to your account." : "No email is associated. Add one to enable 2FA."}</InfoBox>
                {userEmail && (
                  <Box sx={{ mb: 2.5, px: 2.5, py: 2, bgcolor: SUBTLE, border: `1px solid ${BD}`, borderRadius: "10px", display: "flex", alignItems: "center", gap: 2 }}>
                    <Box sx={{ width: 36, height: 36, borderRadius: "50%", bgcolor: alpha(T.accent, 0.08), display: "grid", placeItems: "center" }}>
                      <EmailIcon sx={{ color: T.accent, fontSize: 18 }} />
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: "0.625rem", color: MUTED, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }}>Current Email</Typography>
                      <Typography sx={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "0.81rem", color: TXT, fontWeight: 600 }}>{userEmail}</Typography>
                    </Box>
                  </Box>
                )}
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: "18px" }}>
                  <Box>
                    <FL req>{userEmail ? "New Email Address" : "Email Address"}</FL>
                    <FieldInput fullWidth size="small" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="name@organisation.ph" />
                  </Box>
                  <Box>
                    <FL req>Confirm Address</FL>
                    <FieldInput fullWidth size="small" value={confirmEmail} onChange={e => setConfirmEmail(e.target.value)} placeholder="Re-enter address" />
                  </Box>
                </Box>
                <Box sx={{ mt: 3 }}>
                  <Btn onClick={handleUpdateEmail} disabled={loading} startIcon={<Save />}>{loading ? "Saving…" : userEmail ? "Update Email" : "Add Email"}</Btn>
                </Box>
              </Box>
            </SectionCard>
            {renderOverview()}
          </>
        )}

        {/* ── SECURITY / 2FA ── */}
        {activeSection === "security" && (
          <>
            <Banner icon={Shield} eyebrow="Account · Security" title="Two-Factor Authentication"
              subtitle="Add an extra layer of protection. A one-time code from your email is required at every sign-in." />
            <Facts items={[
              { label: "Status", value: mfaTag },
              { label: "Code validity", value: "15 minutes" },
              { label: "Delivery", value: "Registered email" },
            ]} />
            <AbHeading>Manage two-factor</AbHeading>
            <SectionCard>
              <PanelHeader icon={Shield} title="Two-Factor Authentication" subtitle="Add an extra layer of security to your account" />
              <Box sx={{ p: "26px" }}>
                <InfoBox>When enabled, a 6-digit one-time code is required at each login.</InfoBox>
                <Box sx={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  px: 3, py: 2.5, mb: "22px", border: `1px solid ${BD}`, borderRadius: "10px",
                  bgcolor: SUBTLE,
                }}>
                  <Box>
                    <Typography sx={{ fontWeight: 700, color: TXT, fontSize: "0.94rem", mb: 0.25 }}>Two-Factor Authentication</Typography>
                    <Typography sx={{ fontSize: "0.81rem", color: MUTED }}>{enableMFA ? "Active — OTP required at each login." : "Inactive — password login only."}</Typography>
                  </Box>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                    {mfaTag}
                    <Switch checked={enableMFA} onChange={handleToggleMFA} disabled={loading}
                      sx={{ "& .MuiSwitch-switchBase.Mui-checked": { color: T.accent }, "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": { bgcolor: T.accent, opacity: 1 } }} />
                  </Box>
                </Box>
                <Box sx={{ border: `1px solid ${BD}`, borderRadius: "10px", overflow: "hidden" }}>
                  <Box sx={{ px: 3, py: 1.5, bgcolor: T.accentFaint, borderBottom: `1px solid ${BD}` }}>
                    <Typography sx={{ fontSize: "0.69rem", fontWeight: 700, color: alpha(T.accent, 0.6), letterSpacing: "0.08em", textTransform: "uppercase" }}>Protocol Overview</Typography>
                  </Box>
                  <Box sx={{ p: 2 }}>
                    {[
                      "After entering your password, a 6-digit code is dispatched to your registered email.",
                      "Enter the code on the verification screen within 15 minutes to complete login.",
                      "Each code is single-use and expires automatically.",
                      "You may toggle 2FA at any time from this panel.",
                    ].map((t, i) => (
                      <Box key={i} sx={{ display: "flex", gap: "14px", p: 1.5, borderRadius: "8px", alignItems: "center", bgcolor: i % 2 === 0 ? SUBTLE : "transparent" }}>
                        <Box sx={{ width: 24, height: 24, borderRadius: "50%", bgcolor: T.accent, display: "grid", placeItems: "center", flexShrink: 0 }}>
                          <Typography sx={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "0.625rem", fontWeight: 700, color: "#fff" }}>0{i + 1}</Typography>
                        </Box>
                        <Typography sx={{ fontSize: "0.81rem", color: MUTED, lineHeight: 1.6 }}>{t}</Typography>
                      </Box>
                    ))}
                  </Box>
                </Box>
              </Box>
            </SectionCard>
            {renderOverview()}
          </>
        )}

        {/* ── ABOUT US ── */}
        {activeSection === "about" && (() => {
          const bars = [38, 62, 40, 70, 42, 85];
          const featureVisual = (i, lg) => {
            if (i === 0) return (
              <Box sx={{ mt: "auto", pt: 2.5 }}>
                <Box sx={{ bgcolor: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.18)", borderRadius: "12px", p: 2 }}>
                  <Box sx={{ display: "flex", mb: 1.5 }}>
                    {["SJ", "MA", "RC", "+"].map((x, k) => (
                      <Box key={x} sx={{ width: 38, height: 38, borderRadius: "50%", border: "2px solid #7e2c2c", bgcolor: "#f3d6d6", color: T.accent, display: "grid", placeItems: "center", fontSize: "0.69rem", fontWeight: 700, ml: k ? "-10px" : 0 }}>{x}</Box>
                    ))}
                  </Box>
                  <Box sx={{ height: 7, borderRadius: "4px", bgcolor: "rgba(255,255,255,0.22)", mb: 1, width: "88%" }} />
                  <Box sx={{ height: 7, borderRadius: "4px", bgcolor: "rgba(255,255,255,0.22)", width: "62%" }} />
                  <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "0.656rem", fontWeight: 600, mt: 1.5, mb: 0.75 }}><span>Profile completeness</span><span>82%</span></Box>
                  <Box sx={{ height: 6, borderRadius: "3px", bgcolor: "rgba(255,255,255,0.2)" }}><Box sx={{ width: "82%", height: "100%", bgcolor: "#fff", borderRadius: "3px" }} /></Box>
                </Box>
              </Box>
            );
            if (i === 1) return (
              <Box sx={{ mt: "auto", pt: 2.5, display: "flex", alignItems: "flex-end", gap: "6px", height: 68 }}>
                {bars.map((h, k) => <Box key={k} sx={{ flex: 1, height: `${h}%`, borderRadius: "4px 4px 0 0", background: "linear-gradient(180deg,#a04848,#6d2323)", opacity: k % 2 === 0 ? 0.5 : 1 }} />)}
              </Box>
            );
            if (i === 2) return (
              <Box sx={{ mt: "auto", pt: 2.5, display: "flex", gap: "6px" }}>
                {["M", "T", "W", "T", "F", "S", "S"].map((d, k) => (
                  <Box key={k} sx={{ flex: 1, height: 28, borderRadius: "8px", display: "grid", placeItems: "center", fontFamily: "'JetBrains Mono', monospace", fontSize: "0.625rem", fontWeight: 600, bgcolor: k < 5 ? T.accent : T.accentFaint, border: `1px solid ${k < 5 ? T.accent : BD}`, color: k < 5 ? "#fff" : MUTED }}>{d}</Box>
                ))}
              </Box>
            );
            if (i === 3) return (
              <Box sx={{ mt: "auto", pt: 2.5 }}>
                {[["Vacation", 70], ["Sick", 45]].map(([l, v]) => (
                  <Box key={l} sx={{ mb: 1.1, "&:last-child": { mb: 0 } }}>
                    <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "0.656rem", fontWeight: 600, color: MUTED, mb: "4px" }}><span>{l}</span><span>{v}%</span></Box>
                    <Box sx={{ height: 6, borderRadius: "3px", bgcolor: "#eadede", overflow: "hidden" }}><Box sx={{ width: `${v}%`, height: "100%", background: "linear-gradient(90deg,#8B4545,#6d2323)" }} /></Box>
                  </Box>
                ))}
              </Box>
            );
            if (i === 4) return (
              <Box sx={{ mt: "auto", pt: 2.5 }}>
                <svg viewBox="0 0 200 48" preserveAspectRatio="none" style={{ width: "100%", height: 48, display: "block" }}>
                  <defs><linearGradient id="spk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6d2323" stopOpacity=".25" /><stop offset="1" stopColor="#6d2323" stopOpacity="0" /></linearGradient></defs>
                  <path d="M0 40 L35 34 L70 38 L105 26 L140 30 L175 16 L200 20 L200 48 L0 48 Z" fill="url(#spk)" />
                  <path d="M0 40 L35 34 L70 38 L105 26 L140 30 L175 16 L200 20" fill="none" stroke="#6d2323" strokeWidth="1.6" />
                </svg>
              </Box>
            );
            return null;
          };
          const tile = (Icon, lg) => (
            <Box sx={{ width: 46, height: 46, borderRadius: "13px", display: "grid", placeItems: "center", flexShrink: 0, background: lg ? "rgba(255,255,255,0.14)" : "linear-gradient(135deg,#fdf5f5,#f0dede)", border: `1px solid ${lg ? "rgba(255,255,255,0.25)" : BD}` }}>
              <Icon sx={{ fontSize: 22, color: lg ? "#fff" : T.accent }} />
            </Box>
          );
          const tagRow = (arr, lg) => (
            <Box sx={{ display: "flex", gap: "6px", flexWrap: "wrap", mt: 1.5 }}>
              {arr.map(t => (
                <Box key={t} sx={{ px: "10px", py: "3px", borderRadius: "20px", fontSize: "0.656rem", fontWeight: 600, bgcolor: lg ? "rgba(255,255,255,0.12)" : T.accentFaint, border: `1px solid ${lg ? "rgba(255,255,255,0.22)" : BD}`, color: lg ? "#fff" : T.accentMid }}>{t}</Box>
              ))}
            </Box>
          );
          const card = (extra = {}) => ({
            position: "relative", bgcolor: "#fff", border: `1px solid ${BD}`, borderRadius: "14px", p: "22px", overflow: "hidden", transition: ".2s", display: "flex", flexDirection: "column",
            "&::before": { content: '""', position: "absolute", left: 0, right: 0, top: 0, height: 3, background: `linear-gradient(90deg,${T.accent},#c07070)`, opacity: 0, transition: ".2s" },
            "&:hover": { transform: "translateY(-4px)", borderColor: alpha(T.accent, 0.4), boxShadow: "0 14px 32px rgba(109,35,35,0.14)" },
            "&:hover::before": { opacity: 1 },
            ...extra,
          });
          const cardHead = (Icon, no, lg) => (
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", mb: 2 }}>
              {tile(Icon, lg)}
              {no && <Typography sx={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "0.69rem", fontWeight: 700, color: lg ? "rgba(255,255,255,0.45)" : alpha(T.accent, 0.35) }}>{no}</Typography>}
            </Box>
          );
          const h4 = (t, lg) => <Typography sx={{ fontSize: lg ? "1.31rem" : "0.97rem", fontWeight: 700, mb: lg ? 1 : "5px", color: lg ? "#fff" : TXT }}>{t}</Typography>;
          const p = (t, lg) => <Typography sx={{ fontSize: lg ? "0.84rem" : "0.78rem", lineHeight: 1.65, color: lg ? "rgba(255,255,255,0.8)" : MUTED }}>{t}</Typography>;
          // The same page renders twice: live data on the screen, and the unsaved form inside the preview pop-up
          const renderPage = (live) => {
            const shown = live
              ? { title: aboutForm.title, version: aboutForm.version, maintained_by: aboutForm.maintained_by, data_protection: aboutForm.data_protection, content: aboutForm.content }
              : aboutUs;
            const sec = normalizeSections(live && aboutForm.sections ? fromFormSections(aboutForm.sections) : aboutUs?.sections);
            const PILLARS = sec.pillars.map((x, i) => ({ icon: ABOUT_ICONS[x.icon], t: x.title, d: x.description, color: x.color }));
            const headlineLines = sec.pillars.filter((x) => String(x.title || "").trim()).map((x) => ({ text: /[.!?]$/.test(x.title.trim()) ? x.title.trim() : `${x.title.trim()}.`, color: x.color }));
            return (
            <>
              <Banner icon={SettingsIcon} eyebrow={sys?.institutionName || ""} title={shown?.title || "Human Resource Information System"}
                subtitle={sec.subtitle}
                bareBadge badge={<Box sx={{ display: "flex", flexDirection: "column", gap: 1.25, alignItems: "flex-end" }}>
                  {shown?.version && <Typography sx={{ fontSize: "0.7rem", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.8 }}>Version {shown.version}</Typography>}
                  {isAdmin && !live && (
                    <Box onClick={() => aboutEditMode ? setAboutEditMode(false) : (setAboutForm({ title: aboutUs?.title || "", content: aboutUs?.content || "", version: aboutUs?.version || "", maintained_by: aboutUs?.maintained_by || "", data_protection: aboutUs?.data_protection || "", sections: toFormSections(aboutUs?.sections) }), setAboutEditMode(true))}
                      sx={{ bgcolor: "#fff", color: T.accent, px: "14px", py: "6px", borderRadius: "8px", fontSize: "0.75rem", fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 0.75, cursor: "pointer", boxShadow: "0 2px 8px rgba(0,0,0,0.15)", "&:hover": { bgcolor: "#fdf5f5" } }}>
                      {aboutEditMode ? <Cancel sx={{ fontSize: 14 }} /> : <Edit sx={{ fontSize: 14 }} />}{aboutEditMode ? "Cancel" : "Edit page"}
                    </Box>
                  )}
                </Box>} />
              <Facts items={[
                { label: "Organization", value: sys?.institutionName },
                { label: "Maintained by", value: shown?.maintained_by },
                { label: "Data protection", value: shown?.data_protection },
              ].filter(f => f.value)} />

              {aboutEditMode && !live ? (
                <>
                  {(() => {
                    const sf = aboutForm.sections;
                    const setForm = (patch) => setAboutForm((p) => ({ ...p, ...patch }));
                    const setSec = (fn) => setAboutForm((p) => ({ ...p, sections: fn(p.sections) }));
                    const setItem = (key, idx, patch) => setSec((sc) => ({ ...sc, [key]: sc[key].map((x, i) => (i === idx ? { ...x, ...patch } : x)) }));
                    const addItem = (key, blank) => setSec((sc) => ({ ...sc, [key]: [...sc[key], blank] }));
                    const delItem = (key, idx) => setSec((sc) => ({ ...sc, [key]: sc[key].filter((_, i) => i !== idx) }));
                    // one card per part of the page, each with a clear header
                    const editCard = (Icon, title, hint, body) => (
                      <SectionCard>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 3, py: 2, borderBottom: `1px solid ${BD}`, bgcolor: T.accentFaint }}>
                          <Box sx={{ width: 34, height: 34, borderRadius: "10px", bgcolor: "#fff", border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}><Icon sx={{ fontSize: 18, color: T.accent }} /></Box>
                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: "0.9rem", fontWeight: 700, color: TXT, lineHeight: 1.25 }}>{title}</Typography>
                            {hint && <Typography sx={{ fontSize: "0.72rem", color: MUTED, mt: "1px" }}>{hint}</Typography>}
                          </Box>
                        </Box>
                        <Box sx={{ p: 3 }}>{body}</Box>
                      </SectionCard>
                    );
                    const num = (n) => (
                      <Box sx={{ width: 26, height: 26, borderRadius: "50%", bgcolor: T.accentFaint, border: `1px solid ${BD}`, color: T.accent, display: "grid", placeItems: "center", fontSize: "0.7rem", fontWeight: 700, flexShrink: 0 }}>{n}</Box>
                    );
                    const removeBtn = (onClick, label) => (
                      <Tooltip title={label}><IconButton size="small" onClick={onClick} sx={{ flexShrink: 0, color: MUTED, "&:hover": { color: "#c62828", bgcolor: "rgba(198,40,40,0.08)" } }}><Delete sx={{ fontSize: 18 }} /></IconButton></Tooltip>
                    );
                    const iconBtn = (key, list, idx) => {
                      const I = ABOUT_ICONS[key] || IcStar;
                      return (
                        <Tooltip title="Choose icon">
                          <IconButton size="small" onClick={(e) => setIconPick({ anchor: e.currentTarget, list, idx })} sx={{ width: 34, height: 34, flexShrink: 0, borderRadius: "8px", border: `1px solid ${BD}`, bgcolor: T.accentFaint, color: T.accent, "&:hover": { bgcolor: T.accentHover, borderColor: T.accent } }}>
                            <I sx={{ fontSize: 18 }} />
                          </IconButton>
                        </Tooltip>
                      );
                    };
                    const addBtn = (label, onClick) => <Box sx={{ mt: 1.5 }}><Btn outline sm startIcon={<Add />} onClick={onClick}>{label}</Btn></Box>;
                    const colLabel = { fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: alpha(T.accent, 0.6) };

                    return (
                      <Box sx={{ display: "flex", flexDirection: "column", gap: 2, pb: "92px" }}>
                        <AbHeading>Banner</AbHeading>
                        {sf && editCard(Edit, "Title and version", "The top of the page: the title, the version and the line under the title.", (
                          <>
                            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 200px" }, gap: 2, mb: 2.5 }}>
                              <Box><FL req>Title / Header</FL><FieldInput fullWidth size="small" value={aboutForm.title} onChange={(e) => setForm({ title: e.target.value })} /></Box>
                              <Box><FL>Version</FL><FieldInput fullWidth size="small" value={aboutForm.version} onChange={(e) => setForm({ version: e.target.value })} placeholder="e.g. 2.1.0" /></Box>
                            </Box>
                            <FL>Subtitle</FL><FieldInput fullWidth size="small" value={sf.subtitle} onChange={(e) => setSec((sc) => ({ ...sc, subtitle: e.target.value }))} />
                          </>
                        ))}

                        {editCard(Policy, "Detail cards", "Three small cards under the banner. Leave a field empty to hide its card. The organization name comes from System Settings.", (
                          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 2 }}>
                            <Box><FL>Maintained by</FL><FieldInput fullWidth size="small" value={aboutForm.maintained_by} onChange={(e) => setForm({ maintained_by: e.target.value })} placeholder="e.g. HR Department" /></Box>
                            <Box><FL>Data protection</FL><FieldInput fullWidth size="small" value={aboutForm.data_protection} onChange={(e) => setForm({ data_protection: e.target.value })} placeholder="e.g. RA 10173 compliant" /></Box>
                          </Box>
                        ))}

                        <AbHeading>About the System</AbHeading>
                        {editCard(IcDescription, "About Us", "The text on the dark tile at the start of the About the System section.", (
                          <>
                            <RichTextEditor value={aboutForm.content} onChange={(html) => setForm({ content: html })} placeholder="Write the About page content" accent={T.accent} headings minHeight={220} maxHeight={420} />
                          </>
                        ))}

                        {sf && editCard(AutoAwesome, "Mission and pillars", "The dark card under the About text. Each pillar title becomes a line of its big headline and a row beside it. The color button tints that headline line.", (
                          <>
                            <Box sx={{ mb: 3 }}><FL>Mission statement</FL><FieldInput fullWidth multiline minRows={3} value={sf.mission.text} onChange={(e) => setSec((sc) => ({ ...sc, mission: { ...sc.mission, text: e.target.value } }))} /></Box>
                            <FL>Pillars</FL>
                            {sf.pillars.length > 0 && (
                              <Box sx={{ display: "grid", gridTemplateColumns: "26px 34px minmax(120px, 0.45fr) 1fr 34px 34px", gap: 1.25, px: 0, mb: 0.75 }}>
                                <span /><Typography sx={colLabel}>Icon</Typography><Typography sx={colLabel}>Title</Typography><Typography sx={colLabel}>Description</Typography><Typography sx={colLabel}>Color</Typography><span />
                              </Box>
                            )}
                            {sf.pillars.map((pl, i) => (
                              <Box key={i} sx={{ display: "grid", gridTemplateColumns: "26px 34px minmax(120px, 0.45fr) 1fr 34px 34px", gap: 1.25, alignItems: "center", mb: 1 }}>
                                {num(i + 1)}
                                {iconBtn(pl.icon, "pillars", i)}
                                <FieldInput fullWidth size="small" value={pl.title} onChange={(e) => setItem("pillars", i, { title: e.target.value })} />
                                <FieldInput fullWidth size="small" value={pl.description} onChange={(e) => setItem("pillars", i, { description: e.target.value })} />
                                <Tooltip title={pl.color ? "Headline color. Click to change, right-click to clear" : "Choose a color for this headline line"}>
                                  <Box component="label" onContextMenu={(e) => { e.preventDefault(); setItem("pillars", i, { color: "" }); }} sx={{ position: "relative", width: 34, height: 34, borderRadius: "8px", border: `1px solid ${BD}`, bgcolor: pl.color || T.accentFaint, display: "grid", placeItems: "center", cursor: "pointer", overflow: "hidden", "&:hover": { borderColor: T.accent } }}>
                                    <BorderColor sx={{ fontSize: 17, color: pl.color ? "#fff" : T.accent, filter: pl.color ? "drop-shadow(0 0 2px rgba(0,0,0,0.55))" : "none" }} />
                                    <input type="color" aria-label={`Headline color for ${pl.title || "pillar " + (i + 1)}`} value={pl.color || "#f3c9c9"} onChange={(e) => setItem("pillars", i, { color: e.target.value })} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", border: 0, padding: 0 }} />
                                  </Box>
                                </Tooltip>
                                {removeBtn(() => delItem("pillars", i), "Remove pillar")}
                              </Box>
                            ))}
                            {addBtn("Add pillar", () => addItem("pillars", { title: "", description: "", color: "", icon: PILLAR_DEFAULT_ICONS[sf.pillars.length % PILLAR_DEFAULT_ICONS.length] }))}
                          </>
                        ))}

                        <AbHeading>What the system does</AbHeading>
                        {sf && editCard(PeopleIcon, "Feature cards", "One card per feature. The first card is the large dark one.", (
                          <>
                            {sf.features.map((f, i) => (
                              <Box key={i} sx={{ border: `1px solid ${BD}`, borderRadius: "12px", p: 2, mb: 1.5, bgcolor: "#fffdfd" }}>
                                <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, mb: 1.5 }}>
                                  {num(i + 1)}
                                  {iconBtn(f.icon, "features", i)}
                                  <FieldInput fullWidth size="small" value={f.title} onChange={(e) => setItem("features", i, { title: e.target.value })} placeholder="Card title" />
                                  {removeBtn(() => delItem("features", i), "Remove card")}
                                </Box>
                                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 1.5 }}>
                                  <Box><FL>Description</FL><FieldInput fullWidth size="small" value={f.description} onChange={(e) => setItem("features", i, { description: e.target.value })} /></Box>
                                  <Box><FL>Modules</FL>
                                    <Autocomplete multiple size="small" disableCloseOnSelect filterSelectedOptions
                                      options={aboutModules.map((m) => m.name)}
                                      groupBy={(name) => aboutModules.find((m) => m.name === name)?.group || "Other"}
                                      value={f.tags || []}
                                      onChange={(e, v) => setItem("features", i, { tags: v })}
                                      noOptionsText="No modules found"
                                      renderTags={(vals, getTagProps) => vals.map((v, k) => <Chip size="small" label={v} {...getTagProps({ index: k })} key={v} sx={{ bgcolor: T.accentFaint, border: `1px solid ${BD}`, color: T.accentMid, fontWeight: 600, fontSize: "0.72rem" }} />)}
                                      renderInput={(params) => <TextField {...params} placeholder={(f.tags || []).length ? "" : "Choose modules"} />}
                                    />
                                  </Box>
                                </Box>
                              </Box>
                            ))}
                            {addBtn("Add card", () => addItem("features", { title: "", description: "", tags: [], icon: FEATURE_DEFAULT_ICONS[sf.features.length % FEATURE_DEFAULT_ICONS.length] }))}
                          </>
                        ))}

                        <Popover open={!!iconPick} anchorEl={iconPick?.anchor} onClose={() => setIconPick(null)} anchorOrigin={{ vertical: "bottom", horizontal: "left" }} transformOrigin={{ vertical: "top", horizontal: "left" }} PaperProps={{ sx: { mt: 0.5, p: 1.25, borderRadius: "12px", border: `1px solid ${BD}`, boxShadow: "0 12px 32px rgba(109,35,35,0.18)" } }}>
                          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(8, 38px)", gap: 0.5 }}>
                            {Object.entries(ABOUT_ICONS).map(([key, I]) => {
                              const current = iconPick && sf && sf[iconPick.list]?.[iconPick.idx]?.icon === key;
                              return (
                                <Tooltip key={key} title={key}>
                                  <IconButton size="small" onClick={() => { setItem(iconPick.list, iconPick.idx, { icon: key }); setIconPick(null); }} sx={{ width: 38, height: 38, borderRadius: "8px", color: current ? "#fff" : T.accent, bgcolor: current ? T.accent : "transparent", "&:hover": { bgcolor: current ? T.accentDark : T.accentFaint } }}>
                                    <I sx={{ fontSize: 20 }} />
                                  </IconButton>
                                </Tooltip>
                              );
                            })}
                          </Box>
                        </Popover>
                      </Box>
                    );
                  })()}
                </>
              ) : (
                <>
                  <AbHeading>About the System</AbHeading>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1.15fr 1fr 1fr" }, gap: "14px", alignItems: "stretch" }}>
                    {shown?.content && (
                      <Box sx={{
                        position: "relative", px: 3.5, py: 3.5, color: "#fff", overflow: "hidden", borderRadius: "16px", background: "linear-gradient(145deg,#4a1818 0%,#6d2323 55%,#8f3c3c 100%)", boxShadow: "0 4px 20px rgba(109,35,35,0.12)",
                        "&::before": { content: '""', position: "absolute", right: -70, bottom: -90, width: 220, height: 220, borderRadius: "50%", border: "30px solid rgba(255,255,255,0.06)" },
                      }}>
                        <Typography sx={{ position: "relative", zIndex: 1, fontSize: "0.656rem", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.7, mb: 1.5 }}>About the system</Typography>
                        <Typography component="div" sx={{
                          position: "relative", zIndex: 1,
                          "& > :last-child": { mb: 0 },
                          "& > * + h2, & > * + h3": { mt: 2.5 },
                          "& h2": { fontSize: "1.45rem", fontWeight: 800, lineHeight: 1.2, letterSpacing: "-0.01em", mt: 0, mb: 1.5 },
                          "& h3": { fontSize: "0.9rem", fontWeight: 800, lineHeight: 1.4, color: "#f3c9c9", mt: 0, mb: 1, pb: 0.75, borderBottom: "1px solid rgba(255,255,255,0.18)" },
                          "& h4": { fontSize: "0.84rem", fontWeight: 700, mt: 2, mb: 0.75 },
                          "& p, & div": { fontSize: "0.84rem", lineHeight: 1.75, opacity: 0.9, m: 0, mb: 1.25 },
                          "& li": { fontSize: "0.84rem", lineHeight: 1.75, opacity: 0.9, mb: 0.4 },
                          "& ul, & ol": { pl: 2.5, mt: 0, mb: 1.5 },
                          "& strong, & b": { fontWeight: 700, opacity: 1 },
                          "& a": { color: "#f3c9c9", textDecoration: "underline" },
                          "& mark": { color: "color-mix(in srgb, var(--hl-fg, #ffffff) 45%, #ffffff)", backgroundColor: "color-mix(in srgb, var(--hl-bg, transparent) 55%, transparent)", fontWeight: "inherit", fontSize: "inherit", borderRadius: "4px" },
                          "& mark:not([data-hl])": { color: "inherit" },
                          "& mark[data-bg]": { px: "3px" },
                        }} dangerouslySetInnerHTML={{ __html: toEditorHtml(shown.content) }} />
                      </Box>
                    )}
                    <Box sx={{ gridColumn: { lg: shown?.content ? "span 2" : "1 / -1" }, display: "grid", gridTemplateColumns: { xs: "1fr", lg: PILLARS.length ? "1.25fr 1fr" : "1fr" }, borderRadius: "16px", overflow: "hidden", border: `1px solid ${BD}`, bgcolor: "#fff", boxShadow: "0 4px 20px rgba(109,35,35,0.08)" }}>
                      <Box sx={{
                        position: "relative", px: 5, py: 4.5, color: "#fff", overflow: "hidden", background: "linear-gradient(145deg,#4a1818 0%,#6d2323 55%,#8f3c3c 100%)",
                        "&::before": { content: '""', position: "absolute", right: -70, bottom: -90, width: 260, height: 260, borderRadius: "50%", border: "34px solid rgba(255,255,255,0.06)" },
                        "&::after": { content: '"“"', position: "absolute", right: 26, top: -14, font: "800 150px/1 Georgia,serif", color: "rgba(255,255,255,0.08)" },
                      }}>
                        <Typography sx={{ position: "relative", zIndex: 1, fontSize: "0.656rem", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.7, mb: 1.5 }}>Why we exist</Typography>
                        <Typography component="h3" sx={{ position: "relative", zIndex: 1, fontSize: "2rem", lineHeight: 1.12, fontWeight: 800, letterSpacing: "-0.02em", mb: 2.25 }}>
                          {headlineLines.map((line, i) => <span key={i} style={{ display: "block", color: line.color || undefined }}>{line.text}</span>)}
                        </Typography>
                        <Typography sx={{ position: "relative", zIndex: 1, fontSize: "0.84rem", lineHeight: 1.75, opacity: 0.88, maxWidth: 440 }}>
                          {sec.mission.text}
                        </Typography>
                      </Box>
                      {PILLARS.length > 0 && <Box sx={{ px: 3.25, py: 1.75, display: "flex", flexDirection: "column", justifyContent: "center" }}>
                        {PILLARS.map((pl, i) => (
                          <Box key={i} sx={{ display: "flex", gap: 2, alignItems: "center", py: 2.25, px: 0.5, borderBottom: i < PILLARS.length - 1 ? `1px solid ${alpha(T.accent, 0.1)}` : 0 }}>
                            <Box sx={{ width: 46, height: 46, borderRadius: "13px", background: "linear-gradient(135deg,#fdf5f5,#f0dede)", border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                              <pl.icon sx={{ fontSize: 21, color: T.accent }} />
                            </Box>
                            <Box>
                              <Typography sx={{ fontSize: "0.9rem", fontWeight: 700, color: T.accent }}>{pl.t}</Typography>
                              <Typography sx={{ fontSize: "0.78rem", color: MUTED, lineHeight: 1.5 }}>{pl.d}</Typography>
                            </Box>
                          </Box>
                        ))}
                      </Box>}
                    </Box>
                  </Box>

                  <AbHeading>What the system does</AbHeading>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", lg: "1.15fr 1fr 1fr" }, gap: "14px", alignItems: "stretch" }}>
                    {sec.features.map((f, i) => {
                      const lg = i === 0 && sec.features.length > 1;
                      const tall = lg && sec.features.length >= 5;
                      return (
                        <Box key={i} sx={card(lg ? { background: "linear-gradient(160deg,#5a1d1d,#7e2c2c 60%,#9a4444)", color: "#fff", borderColor: "transparent", ...(tall ? { gridRow: { lg: "span 2" }, gridColumn: { md: "span 2", lg: "auto" } } : {}) } : {})}>
                          {cardHead(ABOUT_ICONS[f.icon] || IcStar, String(i + 1).padStart(2, "0"), lg)}
                          {h4(f.title, lg)}{p(f.description, lg)}
                          {(f.tags || []).length > 0 && tagRow(f.tags, lg)}
                          {featureVisual(i, lg)}
                        </Box>
                      );
                    })}
                  </Box>

                  <Box sx={{ mt: "26px", display: "flex", alignItems: "center", gap: 2.25, flexWrap: "wrap", px: 3.25, py: 2.5, background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)", border: `1px solid ${BD}`, borderRadius: "12px" }}>
                    <Box>
                      <Typography sx={{ fontSize: "0.94rem", fontWeight: 700, color: T.accent }}>Questions or concerns?</Typography>
                      <Typography sx={{ fontSize: "0.81rem", color: T.accentMid, mt: "3px" }}>For any questions or support, please contact the HR department.</Typography>
                    </Box>
                    <Box sx={{ ml: "auto", display: "flex", gap: 1.5 }}>
                      <Btn outline sm onClick={() => setActiveSection("faqs")}>Browse FAQs</Btn>
                      <Btn sm onClick={() => setActiveSection("contact")}>Contact Support</Btn>
                    </Box>
                  </Box>

                  <Box sx={{ mt: "14px", display: "grid", gridTemplateColumns: { xs: "1fr 1fr", lg: "repeat(4, 1fr)" }, gap: "12px" }}>
                    {[
                      { icon: QuestionAnswer, t: "FAQs", d: "Quick answers on passwords, MFA and accounts.", go: "faqs" },
                      { icon: Policy, t: "Policies & Terms", d: "Data privacy, session and security policies.", go: "policy" },
                      { icon: Shield, t: "Account Security", d: "Review 2FA and your security score.", go: "security" },
                      { icon: PrivacyTip, t: "Privacy Rights", d: "Request a correction (rectification) of your personal data.", go: "contact" },
                    ].map(q => (
                      <Box key={q.t} onClick={() => setActiveSection(q.go)} sx={{ border: `1px solid ${BD}`, borderRadius: "10px", p: 2, cursor: "pointer", bgcolor: "#fff", transition: ".15s", "&:hover": { borderColor: T.accent, boxShadow: "0 4px 16px rgba(109,35,35,0.1)", transform: "translateY(-2px)" } }}>
                        <Box sx={{ width: 34, height: 34, borderRadius: "8px", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mb: 1.25 }}><q.icon sx={{ fontSize: 18, color: T.accent }} /></Box>
                        <Typography sx={{ fontSize: "0.81rem", fontWeight: 700 }}>{q.t}</Typography>
                        <Typography sx={{ fontSize: "0.72rem", color: MUTED, mt: "3px", lineHeight: 1.5 }}>{q.d}</Typography>
                      </Box>
                    ))}
                  </Box>
                </>
              )}

            </>
            );
          };
          return (
            <>
              {renderPage(false)}

              <Dialog
                open={aboutEditMode && aboutPreview}
                onClose={() => setAboutPreview(false)}
                fullWidth maxWidth="lg" scroll="paper"
                TransitionComponent={Grow}
                transitionDuration={260}
                TransitionProps={{ onEntered: () => setPreviewReady(true) }}
                sx={{ "& .MuiDialog-container": { alignItems: "flex-start", pt: "78px", pb: "72px", boxSizing: "border-box" } }}
                PaperProps={{ sx: { m: "0 32px", width: "100%", maxHeight: "100%", borderRadius: "16px", bgcolor: "#fff", overflow: "hidden", boxShadow: "0 24px 64px rgba(0,0,0,0.28)" } }}
              >
                <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 3, py: 1.5, borderBottom: "1px solid #ffe08a", bgcolor: "#fff8e1" }}>
                  <Visibility sx={{ fontSize: 20, color: "#7a5a00" }} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: "0.88rem", fontWeight: 700, color: "#5c4400" }}>Preview</Typography>
                    <Typography sx={{ fontSize: "0.72rem", color: "#7a5a00" }}>This is how the page will look once saved. Nothing has been saved yet.</Typography>
                  </Box>
                  <IconButton size="small" onClick={() => setAboutPreview(false)} aria-label="Close preview" sx={{ color: "#7a5a00" }}><Close sx={{ fontSize: 20 }} /></IconButton>
                </Box>
                <DialogContent sx={{ p: 3, bgcolor: "#faf7f7", minHeight: 240 }}>
                  {previewReady ? renderPage(true) : <Box sx={{ py: 10, display: "grid", placeItems: "center" }}><CircularProgress size={28} sx={{ color: T.accent }} /></Box>}
                </DialogContent>
              </Dialog>

              {/* In a portal: an ancestor with a transform would otherwise anchor "fixed" to the page instead of the screen */}
              {aboutEditMode && (
                <Portal>
                  <Box sx={{ position: "fixed", bottom: 76, right: `calc(${SIDEBAR_W}px + 28px)`, zIndex: 1100, display: "flex", alignItems: "center", gap: 1.25, pl: 2, pr: 1, py: 1, bgcolor: "rgba(255,255,255,0.97)", backdropFilter: "blur(8px)", border: `1px solid ${BD}`, borderRadius: "14px", boxShadow: "0 10px 30px rgba(109,35,35,0.18)" }}>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1.5, mr: 0.25, borderRight: `1px solid ${BD}` }}>
                      <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: T.accent }} />
                      <Typography sx={{ fontSize: "0.75rem", fontWeight: 600, color: TXT, whiteSpace: "nowrap" }}>Editing About the System</Typography>
                    </Box>
                    <Btn outline sm startIcon={<Visibility />} onClick={() => setAboutPreview(true)}>Preview</Btn>
                    <Btn outline sm onClick={() => setAboutEditMode(false)}>Cancel</Btn>
                    <Btn sm onClick={handleSaveAbout} disabled={loading} startIcon={<Save />}>{loading ? "Saving…" : "Save Changes"}</Btn>
                  </Box>
                </Portal>
              )}
            </>
          );
        })()}

        {/* ── MESSAGES (direct chat, non-staff) ── */}
        {activeSection === "messages" && canChat && (() => {
          const unreadTotal = chatConvos.reduce((n, c) => n + (c.unread || 0), 0);
          const openPeer = (peer, name, role, department) => setChatPeer({ peer, name, role, department });
          return (
            <>
              <Banner icon={ForumOutlined} eyebrow="Information · Direct chat" title="Messages"
                subtitle="Chat directly with other administrators and supervisors. Messages arrive in real time." />
              <Facts items={[
                { label: "Conversations", value: chatConvos.length },
                { label: "Unread", value: unreadTotal },
                { label: "People you can message", value: chatUsers.length },
              ]} />
              {supportTabs}
              {/* Same card height as the other tabs: the privacy note lives inside the card */}
              <Box sx={{
                display: "flex", flexDirection: "column", bgcolor: "#fff", border: `1px solid ${BD}`, borderRadius: "8px", overflow: "hidden",
                boxShadow: "0 4px 20px rgba(109,35,35,0.08)", height: { xs: "auto", lg: `max(360px, calc(100vh - 396px))` },
              }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 2, py: 0.9, bgcolor: T.accentFaint, borderBottom: `1px solid ${BD}`, flexShrink: 0 }}>
                <LockOutlined sx={{ fontSize: 15, color: T.accent, flexShrink: 0 }} />
                <Typography sx={{ fontSize: "0.76rem", color: TXT, lineHeight: 1.4 }}>
                  <Box component="span" sx={{ fontWeight: 700 }}>Confidential conversation.</Box> Only you and the person you are messaging can view these messages. They are not recorded in the audit logs and are not accessible to other administrators through this system.
                </Typography>
              </Box>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "350px 1fr" }, gridTemplateRows: { lg: "minmax(0, 1fr)" }, flex: 1, minHeight: 0 }}>
                {/* Left: people + conversations */}
                <Box sx={{ borderRight: { lg: `1px solid ${BD}` }, borderBottom: { xs: `1px solid ${BD}`, lg: 0 }, display: "flex", flexDirection: "column", minHeight: 0, maxHeight: { xs: 360, lg: "none" } }}>
                  <Box sx={{ p: 2, borderBottom: `1px solid ${BD}` }}>
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                      <Typography sx={{ fontSize: "0.9rem", fontWeight: 800, color: TXT }}>Chats</Typography>
                      <Box onClick={() => { setNewChatOpen((o) => !o); setChatSearch(""); }} sx={{
                        display: "inline-flex", alignItems: "center", gap: 0.6, px: 1.5, py: 0.7, borderRadius: "9px", cursor: "pointer",
                        fontSize: "0.78rem", fontWeight: 700, userSelect: "none",
                        bgcolor: newChatOpen ? "#fff" : T.accent, color: newChatOpen ? T.accent : "#fff",
                        border: `1px solid ${T.accent}`, boxShadow: newChatOpen ? "none" : `0 2px 8px ${alpha(T.accent, 0.3)}`,
                        "&:hover": { bgcolor: newChatOpen ? alpha(T.accent, 0.06) : T.accentDark },
                      }}>
                        {newChatOpen ? <Close sx={{ fontSize: 15 }} /> : <Add sx={{ fontSize: 16 }} />}
                        {newChatOpen ? "Cancel" : "New message"}
                      </Box>
                    </Box>
                    {newChatOpen && (
                      <Box sx={{ mt: 1.5 }}>
                        <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: T.accentMid, mb: 0.6, letterSpacing: "0.04em", textTransform: "uppercase" }}>Who do you want to message?</Typography>
                        <FieldInput autoFocus size="small" fullWidth value={chatSearch} onChange={(e) => setChatSearch(e.target.value)}
                          placeholder="Search a name or department…"
                          InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 16, color: MUTED }} /></InputAdornment> }} />
                      </Box>
                    )}
                  </Box>
                  {newChatOpen ? (
                    <Box sx={{ flex: 1, overflowY: "auto", "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                      {(() => {
                        const q = chatSearch.trim().toLowerCase();
                        const list = chatUsers.filter((u) => !q || `${u.name} ${u.department || ""} ${u.employeeNumber}`.toLowerCase().includes(q));
                        if (list.length === 0) {
                          return <Typography sx={{ py: 5, textAlign: "center", color: MUTED, fontSize: "0.81rem" }}>{chatUsers.length === 0 ? "No one available." : "No one matches your search."}</Typography>;
                        }
                        return list.map((u) => (
                          <Box key={u.employeeNumber} onClick={() => { openPeer(u.employeeNumber, u.name, u.role, u.department); setNewChatOpen(false); setChatSearch(""); }}
                            sx={{ display: "flex", gap: 1.25, alignItems: "center", px: 2, py: 1.25, cursor: "pointer", borderBottom: `1px solid ${alpha(T.accent, 0.07)}`, "&:hover": { bgcolor: T.accentFaint } }}>
                            <Av name={u.name} />
                            <Box sx={{ minWidth: 0 }}>
                              <Typography sx={{ fontSize: "0.81rem", fontWeight: 600, color: TXT }} noWrap>{u.name}</Typography>
                              <Typography sx={{ fontSize: "0.69rem", color: MUTED }} noWrap>{u.department || "No department"}</Typography>
                            </Box>
                          </Box>
                        ));
                      })()}
                    </Box>
                  ) : (
                  <Box sx={{ flex: 1, overflowY: "auto", "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                    {[...chatConvos].sort((a, b) => ((b.unread > 0) - (a.unread > 0)) || (new Date(b.lastAt || 0) - new Date(a.lastAt || 0))).map(c => {
                      const active = chatPeer?.peer === c.peer;
                      return (
                        <Box key={c.peer} onClick={() => openPeer(c.peer, c.name, c.role, c.department)} sx={{
                          display: "flex", gap: "12px", px: 2, py: "14px", cursor: "pointer", position: "relative", alignItems: "center",
                          borderBottom: `1px solid ${alpha(T.accent, 0.07)}`, borderLeft: `3px solid ${active ? T.accent : c.unread > 0 ? T.accentBorder : "transparent"}`,
                          background: active ? "linear-gradient(90deg,rgba(109,35,35,0.09),rgba(109,35,35,0.02))" : c.unread > 0 ? "linear-gradient(90deg,rgba(109,35,35,0.07),rgba(109,35,35,0.01))" : "transparent",
                          "&:hover": { bgcolor: active ? undefined : T.accentFaint },
                        }}>
                          <Av name={c.name} sup={active} />
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 1 }}>
                              <Typography sx={{ minWidth: 0, fontSize: "0.81rem", fontWeight: c.unread ? 800 : 600, color: TXT, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</Typography>
                              {c.lastAt && <Typography sx={{ flexShrink: 0, fontFamily: "'JetBrains Mono', monospace", fontSize: "0.625rem", color: T.faint, whiteSpace: "nowrap" }}>{fmtDate(c.lastAt)}</Typography>}
                            </Box>
                            <Typography sx={{ fontSize: "0.656rem", color: c.department ? T.accentMid : T.faint, fontWeight: 600, lineHeight: 1.3, mt: "1px" }}>{c.department || "No department"}</Typography>
                            <Typography sx={{ fontSize: "0.72rem", color: MUTED, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", mt: "2px" }}>
                              {`${c.lastFromMe ? "You: " : ""}${c.lastMessage}`}
                            </Typography>
                          </Box>
                          {c.unread > 0 && <Box sx={{ minWidth: 18, height: 18, px: "5px", borderRadius: "9px", bgcolor: T.accent, color: "#fff", fontSize: "0.625rem", fontWeight: 700, display: "grid", placeItems: "center" }}>{c.unread}</Box>}
                        </Box>
                      );
                    })}
                    {chatConvos.length === 0 && (
                      <Box sx={{ py: 6, textAlign: "center", px: 3 }}>
                        <Box sx={{ width: 56, height: 56, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
                          <ForumOutlined sx={{ fontSize: 26, color: alpha(T.accent, 0.4) }} />
                        </Box>
                        <Typography sx={{ color: MUTED, fontSize: "0.81rem" }}>No chats yet. Click <b>New message</b> above to start one.</Typography>
                      </Box>
                    )}
                  </Box>
                  )}
                </Box>

                {/* Right: thread */}
                <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: { xs: 520, lg: 0 }, bgcolor: "#fbf7f7" }}>
                  {chatPeer ? (
                    <>
                      <Box sx={{ px: 3.5, py: 2, borderBottom: `1px solid ${BD}`, background: "linear-gradient(135deg,#fdf5f5,#f6e9e9)", display: "flex", alignItems: "center", gap: 1.5, flexShrink: 0 }}>
                        <Av name={chatPeer.name} sup />
                        <Box>
                          <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: TXT }}>{chatPeer.name}</Typography>
                          <Typography sx={{ fontSize: "0.72rem", color: MUTED, fontFamily: "'JetBrains Mono', monospace" }}>{chatPeer.department ? `${chatPeer.department} · ` : ""}#{chatPeer.peer}</Typography>
                        </Box>
                      </Box>
                      <Box ref={chatScrollRef} sx={{ flex: 1, overflowY: "auto", px: 3.5, py: 2.75, minHeight: 0, "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                        {chatMessages.length === 0 && <Typography sx={{ textAlign: "center", color: MUTED, fontSize: "0.81rem", py: 6 }}>No messages yet. Say hello!</Typography>}
                        {chatMessages.map(m => {
                          const mine = String(m.sender_employee_number) === String(employeeNumber);
                          return (
                            <Box key={m.id} sx={{ display: "flex", gap: "10px", mb: 2, alignItems: "flex-end", flexDirection: mine ? "row-reverse" : "row" }}>
                              <Av name={mine ? displayName : chatPeer.name} sup={!mine} />
                              <Box sx={{
                                maxWidth: "68%", px: 2, py: 1.5, fontSize: "0.81rem", lineHeight: 1.7, whiteSpace: "pre-wrap", wordBreak: "break-word",
                                bgcolor: mine ? T.accent : "#fff", color: mine ? "#fff" : TXT, border: `1px solid ${mine ? T.accent : BD}`,
                                borderRadius: mine ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                              }}>
                                {m.message}
                                {m.attachment && <Box component="a" href={`${API_BASE_URL}${m.attachment}`} target="_blank" rel="noopener noreferrer" sx={{ display: "block", mt: 0.5, fontSize: "0.75rem", color: mine ? "#fff" : T.accent, fontWeight: 600, textDecoration: "underline" }}>View attachment</Box>}
                                <Box component="small" sx={{ display: "block", fontSize: "0.656rem", opacity: 0.6, mt: "5px" }}>{new Date(m.created_at).toLocaleString()}</Box>
                              </Box>
                            </Box>
                          );
                        })}
                        {chatTyper && String(chatTyper) === String(chatPeer?.peer) && <TypingBubble name={chatPeer?.name} />}
                      </Box>
                      <Box sx={{ px: 2.75, pt: 1.75, pb: 2.25, borderTop: `1px solid ${BD}`, bgcolor: "#fff", flexShrink: 0 }}>
                        <Box sx={{ border: `1px solid ${BD}`, borderRadius: "12px", px: 1.5, py: 1.25, transition: ".15s", "&:focus-within": { borderColor: T.accent, boxShadow: `0 0 0 1px ${T.accent}` } }}>
                          <InputBase multiline minRows={1} maxRows={5} fullWidth value={chatText} onChange={e => { setChatText(e.target.value); if (e.target.value.trim()) emitTyping("chat", "directTyping", { to: chatPeer?.peer }); else stopTyping("chat", "directTyping", { to: chatPeer?.peer }); }} onPaste={e => handlePasteAttachment(e, setChatAttachment)}
                            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSendChat(); } }}
                            placeholder="Type a message… (Enter to send)" sx={{ fontSize: "0.84rem", p: "4px 2px" }} />
                          <Box sx={{ display: "flex", gap: 1.25, alignItems: "center", mt: 0.75 }}>
                            <IconButton component="label" size="small" sx={{ border: `1px solid ${BD}`, borderRadius: 1, color: MUTED, "&:hover": { borderColor: T.accent, color: T.accent } }}>
                              <AttachFile sx={{ fontSize: 16 }} /><input type="file" hidden onChange={e => setChatAttachment(e.target.files?.[0] || null)} />
                            </IconButton>
                            {chatAttachment && <Chip size="small" label={chatAttachment.name} onDelete={() => setChatAttachment(null)} sx={{ maxWidth: 220, bgcolor: SUBTLE, border: `1px solid ${BD}` }} />}
                            <Box sx={{ ml: "auto" }}><Btn sm onClick={handleSendChat} disabled={!chatText.trim() && !chatAttachment} startIcon={<Send />}>Send</Btn></Box>
                          </Box>
                        </Box>
                      </Box>
                    </>
                  ) : (
                    <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}>
                      <Box sx={{ textAlign: "center" }}>
                        <Box sx={{ width: 72, height: 72, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
                          <ForumOutlined sx={{ fontSize: 32, color: alpha(T.accent, 0.4) }} />
                        </Box>
                        <Typography sx={{ color: MUTED, fontSize: "0.84rem", mb: 1.5 }}>Select a chat on the left, or start a new one.</Typography>
                        <Box onClick={() => setNewChatOpen(true)} sx={{ display: "inline-flex", alignItems: "center", gap: 0.6, px: 2, py: 0.9, borderRadius: "9px", cursor: "pointer", fontSize: "0.82rem", fontWeight: 700, bgcolor: T.accent, color: "#fff", boxShadow: `0 2px 8px ${alpha(T.accent, 0.3)}`, "&:hover": { bgcolor: T.accentDark } }}>
                          <Add sx={{ fontSize: 17 }} />New message
                        </Box>
                      </Box>
                    </Box>
                  )}
                </Box>
              </Box>
              </Box>
            </>
          );
        })()}

        {/* ── SECURITY PLACEHOLDERS (not yet backed by data) ── */}
        {["sessions", "activity", "alerts"].includes(activeSection) && (() => {
          const meta = {
            sessions: { icon: Devices, title: "Active Sessions", sub: "See where your account is signed in and sign out other devices." },
            activity: { icon: History, title: "Login Activity", sub: "Review recent sign-ins to your account." },
            alerts:   { icon: Notifications, title: "Alerts & Privacy", sub: "Choose which sign-in and security alerts you receive." },
          }[activeSection];
          return (
            <>
              <Banner icon={meta.icon} eyebrow="Account · Security" title={meta.title} subtitle={meta.sub} badge="Coming soon" />
              <Box sx={{ mt: 3 }}>
                <SectionCard sx={{ py: 8, textAlign: "center" }}>
                  <Box sx={{ width: 64, height: 64, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
                    <meta.icon sx={{ fontSize: 28, color: alpha(T.accent, 0.4) }} />
                  </Box>
                  <Typography sx={{ color: MUTED, fontSize: "0.84rem" }}>This feature isn't available yet.</Typography>
                </SectionCard>
              </Box>
            </>
          );
        })()}

        {/* ── FAQs ── */}
        {activeSection === "faqs" && (() => {
          const cats = [...new Set(faqs.map(f => f.category).filter(Boolean))];
          const q = faqSearch.trim().toLowerCase();
          const shown = faqs.filter(f => (faqCat === "all" || f.category === faqCat) && (!q || `${f.question} ${f.answer}`.toLowerCase().includes(q)));
          return (
            <>
              <Banner icon={QuestionAnswer} eyebrow="Information · Help center" title="Frequently Asked Questions"
                subtitle="Quick answers to common questions about your account, attendance and the HRIS platform." />
              <Facts items={[
                { label: "Questions", value: faqs.length },
                { label: "Categories", value: cats.length },
                { label: "Showing", value: shown.length },
              ]} />
              <AbHeading>Browse questions</AbHeading>
              <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", mb: 1.75, flexWrap: "wrap" }}>
                <Box sx={{ flex: 1, minWidth: 220 }}><SearchBox value={faqSearch} onChange={e => setFaqSearch(e.target.value)} placeholder="Search questions…" /></Box>
                <Typography sx={{ fontSize: "0.75rem", color: MUTED }}>{shown.length} of {faqs.length}</Typography>
                {isAdmin && (
                  <Btn startIcon={<Add />} onClick={() => { setEditingFaq(null); setFaqForm({ question: "", answer: "", category: "general", display_order: 0, is_active: true }); setFaqDialogOpen(true); }}>Add FAQ</Btn>
                )}
              </Box>
              {cats.length > 0 && (
                <Box sx={{ display: "flex", gap: "7px", flexWrap: "wrap", mb: 2 }}>
                  <FilterChip active={faqCat === "all"} label="All" count={faqs.length} onClick={() => setFaqCat("all")} />
                  {cats.map(c => <FilterChip key={c} active={faqCat === c} label={c.charAt(0).toUpperCase() + c.slice(1)} count={faqs.filter(f => f.category === c).length} onClick={() => setFaqCat(c)} />)}
                </Box>
              )}
              {shown.length > 0 ? shown.map((faq) => (
                <Box key={faq.id} sx={{ border: `1px solid ${BD}`, borderRadius: "10px", mb: "9px", overflow: "hidden", transition: "all .15s", bgcolor: "#fff", "&:hover": { borderColor: alpha(T.accent, 0.4), boxShadow: `0 2px 12px ${alpha(T.accent, 0.07)}` } }}>
                  <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent", "&:before": { display: "none" } }}>
                    <AccordionSummary
                      expandIcon={<ExpandMore sx={{ color: T.accent, fontSize: 20 }} />}
                      sx={{ px: "20px", minHeight: 56, bgcolor: "#fff", "& .MuiAccordionSummary-content": { alignItems: "center", my: 1.25, gap: "14px" }, "&.Mui-expanded": { bgcolor: T.accentFaint } }}>
                      <Box sx={{ width: 26, height: 26, borderRadius: "6px", bgcolor: alpha(T.accent, 0.1), border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                        <Typography sx={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "0.625rem", fontWeight: 800, color: T.accent }}>{String(faqs.indexOf(faq) + 1).padStart(2, "0")}</Typography>
                      </Box>
                      <Typography sx={{ fontWeight: 600, color: TXT, fontSize: "0.84rem", flex: 1, lineHeight: 1.4 }}>{faq.question}</Typography>
                      {faq.category && (
                        <Box sx={{ px: "9px", py: "2px", bgcolor: alpha(T.accent, 0.06), border: `1px solid ${BD}`, borderRadius: "4px", flexShrink: 0 }}>
                          <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, color: T.accentMid, letterSpacing: "0.05em", textTransform: "uppercase" }}>{faq.category}</Typography>
                        </Box>
                      )}
                      {isAdmin && (
                        <Box sx={{ display: "flex", gap: 0.25, flexShrink: 0 }}>
                          <IconButton size="small" onClick={e => { e.stopPropagation(); setEditingFaq(faq); setFaqForm({ question: faq.question, answer: faq.answer, category: faq.category || "general", display_order: faq.display_order || 0, is_active: faq.is_active !== false }); setFaqDialogOpen(true); }} sx={{ color: MUTED, p: 0.5, "&:hover": { color: T.accent, bgcolor: T.accentFaint } }}><Edit sx={{ fontSize: 14 }} /></IconButton>
                          <IconButton size="small" onClick={e => { e.stopPropagation(); handleDeleteFaq(faq.id); }} sx={{ color: MUTED, p: 0.5, "&:hover": { color: "#c62828", bgcolor: "rgba(198,40,40,0.05)" } }}><Delete sx={{ fontSize: 14 }} /></IconButton>
                        </Box>
                      )}
                    </AccordionSummary>
                    <AccordionDetails sx={{ py: "18px", pr: "22px", pl: "28px", bgcolor: "#fafafa", borderTop: `1px solid ${BD}`, borderLeft: `3px solid ${alpha(T.accent, 0.4)}` }}>
                      <Typography sx={{ fontSize: "0.84rem", color: MUTED, lineHeight: 1.85 }}>{faq.answer}</Typography>
                    </AccordionDetails>
                  </Accordion>
                </Box>
              )) : (
                <Box sx={{ py: 8, textAlign: "center" }}>
                  <Box sx={{ width: 64, height: 64, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
                    <QuestionAnswer sx={{ fontSize: 28, color: alpha(T.accent, 0.4) }} />
                  </Box>
                  <Typography sx={{ color: MUTED, fontSize: "0.81rem" }}>{faqs.length ? "No questions match your search." : "No FAQs on record."}</Typography>
                </Box>
              )}
            </>
          );
        })()}

        {/* ── POLICIES ── */}
        {activeSection === "policy" && (() => {
          const cats = [...new Set(policies.map(p => p.category).filter(Boolean))];
          const q = policySearch.trim().toLowerCase();
          const shown = policies.filter(p => (policyCat === "all" || p.category === policyCat) && (!q || String(p.title || "").toLowerCase().includes(q)));
          const latest = policies.map(p => p.updated_at).filter(Boolean).sort().pop();
          return (
            <>
              <Banner icon={Policy} eyebrow="Information · Legal" title="Policies & Terms"
                subtitle="The organizational policies and terms that govern your use of the HRIS platform." />
              <Facts items={[
                { label: "Policies", value: policies.length },
                { label: "Categories", value: cats.length },
                { label: "Latest update", value: fmtDate(latest) },
              ]} />
              <AbHeading>Browse policies</AbHeading>
              <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", mb: 1.75, flexWrap: "wrap" }}>
                <Box sx={{ flex: 1, minWidth: 220 }}><SearchBox value={policySearch} onChange={e => setPolicySearch(e.target.value)} placeholder="Search policies…" /></Box>
                <Typography sx={{ fontSize: "0.75rem", color: MUTED }}>{shown.length} of {policies.length}</Typography>
                {isAdmin && (
                  <Btn startIcon={<Add />} onClick={() => { setEditingPolicy(null); setPolicyForm({ title: "", content: "", category: "privacy", display_order: 0, is_active: true }); setPolicyDialogOpen(true); }}>Add Policy</Btn>
                )}
              </Box>
              {cats.length > 0 && (
                <Box sx={{ display: "flex", gap: "7px", flexWrap: "wrap", mb: 2 }}>
                  <FilterChip active={policyCat === "all"} label="All" count={policies.length} onClick={() => setPolicyCat("all")} />
                  {cats.map(c => <FilterChip key={c} active={policyCat === c} label={c.charAt(0).toUpperCase() + c.slice(1)} count={policies.filter(p => p.category === c).length} onClick={() => setPolicyCat(c)} />)}
                </Box>
              )}
              {shown.length > 0 ? shown.map((policy) => (
                <Box key={policy.id} sx={{ border: `1px solid ${BD}`, borderRadius: "10px", mb: "9px", overflow: "hidden", transition: "all .15s", bgcolor: "#fff", "&:hover": { borderColor: alpha(T.accent, 0.4), boxShadow: `0 2px 12px ${alpha(T.accent, 0.07)}` } }}>
                  <Accordion disableGutters elevation={0} sx={{ bgcolor: "transparent", "&:before": { display: "none" } }}>
                    <AccordionSummary
                      expandIcon={<ExpandMore sx={{ color: T.accent, fontSize: 20 }} />}
                      sx={{ px: "20px", minHeight: 60, bgcolor: "#fff", "& .MuiAccordionSummary-content": { alignItems: "center", my: 1.25, gap: "14px" }, "&.Mui-expanded": { bgcolor: T.accentFaint } }}>
                      <Box sx={{ width: 32, height: 32, borderRadius: "8px", bgcolor: alpha(T.accent, 0.08), border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                        <Policy sx={{ fontSize: 16, color: T.accent }} />
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 600, color: TXT, fontSize: "0.84rem", lineHeight: 1.3 }}>{policy.title}</Typography>
                        {policy.updated_at && (
                          <Typography sx={{ fontSize: "0.656rem", color: T.faint, fontFamily: "'JetBrains Mono', monospace", mt: "2px" }}>Updated {fmtDate(policy.updated_at)}</Typography>
                        )}
                      </Box>
                      <Box sx={{ display: "flex", gap: 0.75, alignItems: "center", flexShrink: 0 }}>
                        {policy.category && (
                          <Box sx={{ px: "9px", py: "2px", bgcolor: alpha(T.accent, 0.06), border: `1px solid ${BD}`, borderRadius: "4px" }}>
                            <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, color: T.accentMid, letterSpacing: "0.05em", textTransform: "uppercase" }}>{policy.category}</Typography>
                          </Box>
                        )}
                        {policy.version && (
                          <Box sx={{ px: "9px", py: "2px", bgcolor: "rgba(0,0,0,0.03)", border: "1px solid rgba(0,0,0,0.08)", borderRadius: "4px" }}>
                            <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, color: MUTED, letterSpacing: "0.04em" }}>v{policy.version}</Typography>
                          </Box>
                        )}
                        {isAdmin && (
                          <Box sx={{ display: "flex", gap: 0.25 }}>
                            <IconButton size="small" onClick={e => { e.stopPropagation(); setEditingPolicy(policy); setPolicyForm({ title: policy.title, content: policy.content, category: policy.category || "privacy", display_order: policy.display_order || 0, is_active: policy.is_active !== false }); setPolicyDialogOpen(true); }} sx={{ color: MUTED, p: 0.5, "&:hover": { color: T.accent, bgcolor: T.accentFaint } }}><Edit sx={{ fontSize: 14 }} /></IconButton>
                            <IconButton size="small" onClick={e => { e.stopPropagation(); handleDeletePolicy(policy.id); }} sx={{ color: MUTED, p: 0.5, "&:hover": { color: "#c62828", bgcolor: "rgba(198,40,40,0.05)" } }}><Delete sx={{ fontSize: 14 }} /></IconButton>
                          </Box>
                        )}
                      </Box>
                    </AccordionSummary>
                    <AccordionDetails sx={{ py: "18px", pr: "22px", pl: "28px", bgcolor: "#fafafa", borderTop: `1px solid ${BD}`, borderLeft: `3px solid ${alpha(T.accent, 0.4)}` }}>
                      <Box sx={{
                        fontSize: "0.84rem", color: MUTED, lineHeight: 1.85,
                        "& h2": { fontSize: "0.94rem", fontWeight: 800, color: T.accent, mt: 2.5, mb: 1, borderBottom: `1px solid ${BD}`, pb: 0.4 },
                        "& h3": { fontSize: "0.84rem", fontWeight: 700, color: T.text, mt: 1.75, mb: 0.5 },
                        "& p": { mb: 1.25 },
                        "& ul, & ol": { pl: 3, mb: 1.25 },
                        "& li": { mb: 0.5 },
                        "& strong": { color: T.text, fontWeight: 700 },
                      }} dangerouslySetInnerHTML={{ __html: policy.content }} />
                    </AccordionDetails>
                  </Accordion>
                </Box>
              )) : (
                <Box sx={{ py: 8, textAlign: "center" }}>
                  <Box sx={{ width: 64, height: 64, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
                    <Policy sx={{ fontSize: 28, color: alpha(T.accent, 0.4) }} />
                  </Box>
                  <Typography sx={{ color: MUTED, fontSize: "0.81rem" }}>{policies.length ? "No policies match your search." : "No policies on record."}</Typography>
                </Box>
              )}
            </>
          );
        })()}

        {/* ── CONTACT SUPPORT LOGS ── */}
        {activeSection === "logs" && isAdmin && (() => {
          const q = logSearch.trim().toLowerCase();
          const LOG_ACTIONS = [
            { v: "submitted", label: "Submitted", test: a => /^submitted/i.test(a) },
            { v: "replied", label: "Replies & messages", test: a => /^(replied|sent a message)/i.test(a) },
            { v: "updated", label: "Status updates", test: a => /^updated/i.test(a) },
            { v: "forwarded", label: "Forwarded", test: a => /^forwarded/i.test(a) },
            { v: "feedback", label: "Feedback", test: a => /^sent feedback/i.test(a) },
            { v: "deleted", label: "Deleted", test: a => /^deleted/i.test(a) },
          ];
          const actors = [...new Set(allLogs.map(l => l.actor).filter(Boolean))].sort((a, b) => a.localeCompare(b));
          const fromMs = logFrom ? new Date(`${logFrom}T00:00:00`).getTime() : null;
          const toMs = logTo ? new Date(`${logTo}T23:59:59.999`).getTime() : null;
          const filtersOn = !!(logSearch || logAction || logStatus || logActor || logFrom || logTo);
          const rows = allLogs.filter(l => {
            if (q && !`${l.action} ${l.actor} ${l.subject || ""} ${l.ticket_id || ""}`.toLowerCase().includes(q)) return false;
            if (logAction && !LOG_ACTIONS.find(a => a.v === logAction)?.test(l.action)) return false;
            if (logStatus && !l.changes.some(c => c.label === "Status" && c.new === logStatus)) return false;
            if (logActor && l.actor !== logActor) return false;
            const t = new Date(l.timestamp).getTime();
            if (fromMs !== null && t < fromMs) return false;
            if (toMs !== null && t > toMs) return false;
            return true;
          });
          const filterSx = { fontSize: "0.78rem", fontWeight: 600, height: 36, borderRadius: "8px", "& fieldset": { borderColor: BD } };
          const sel = (value, set, placeholder, options) => (
            <Select size="small" displayEmpty value={value} onChange={e => set(e.target.value)} sx={{ ...filterSx, minWidth: 150 }}
              renderValue={v => <Box component="span" sx={{ color: v ? TXT : MUTED }}>{v ? (options.find(o => o.v === v)?.label || v) : placeholder}</Box>}>
              <MenuItem value="" sx={{ fontSize: "0.8rem", color: MUTED }}>All</MenuItem>
              {options.map(o => <MenuItem key={o.v} value={o.v} sx={{ fontSize: "0.8rem" }}>{o.label}</MenuItem>)}
            </Select>
          );
          const LOG_PAGE = 10; // the list scrolls inside the card
          const pages = Math.max(1, Math.ceil(rows.length / LOG_PAGE));
          const pg = Math.min(logPage, pages);
          const shown = rows.slice((pg - 1) * LOG_PAGE, pg * LOG_PAGE);
          const openTicket = (id) => {
            const t = contactSubmissions.find(s => s.id === id);
            if (!t) return;
            setSelectedSub(t); setAdminReply(""); setStatusPick(""); setContactView("thread"); setActiveSection("contact");
          };
          return (
            <>
              <Banner icon={History} eyebrow="Information · Support" title="Ticket Logs"
                subtitle="A record of actions taken on support tickets: who, when and what changed." />
              <Facts items={[
                { label: "Entries", value: allLogs.length },
                { label: "Tickets involved", value: new Set(allLogs.map(l => l.ticket_id).filter(Boolean)).size },
              ]} />
              {supportTabs}
              <Box sx={{ display: "flex", flexDirection: "column", bgcolor: "#fff", border: `1px solid ${BD}`, borderRadius: "8px", overflow: "hidden", boxShadow: "0 4px 20px rgba(109,35,35,0.08)", height: { xs: "auto", lg: `max(360px, calc(100vh - 396px))` } }}>
                <Box sx={{ p: 2, borderBottom: `1px solid ${BD}`, flexShrink: 0 }}>
                  <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
                    <Box sx={{ flex: "1 1 240px", minWidth: 220, maxWidth: 340, "& .MuiInputBase-root": { height: 36, borderRadius: "8px" } }}><SearchBox value={logSearch} onChange={e => setLogSearch(e.target.value)} placeholder="Search ticket, person or action…" /></Box>
                    {sel(logAction, setLogAction, "Action", LOG_ACTIONS)}
                    {sel(logStatus, setLogStatus, "New status", STATUS_OPTIONS)}
                    {sel(logActor, setLogActor, "Done by", actors.map(a => ({ v: a, label: a })))}
                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                      <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: MUTED }}>From</Typography>
                      <FieldInput size="small" type="date" value={logFrom} onChange={e => setLogFrom(e.target.value)} sx={{ "& .MuiInputBase-root": { height: 36, borderRadius: "8px" } }} inputProps={{ max: logTo || undefined, style: { padding: "0 10px", fontSize: "0.78rem" } }} />
                      <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: MUTED }}>To</Typography>
                      <FieldInput size="small" type="date" value={logTo} onChange={e => setLogTo(e.target.value)} sx={{ "& .MuiInputBase-root": { height: 36, borderRadius: "8px" } }} inputProps={{ min: logFrom || undefined, style: { padding: "0 10px", fontSize: "0.78rem" } }} />
                    </Box>
                    {filtersOn && (
                      <Box component="button" type="button" onClick={() => { setLogSearch(""); setLogAction(""); setLogStatus(""); setLogActor(""); setLogFrom(""); setLogTo(""); }}
                        sx={{ font: "inherit", fontSize: "0.76rem", fontWeight: 700, color: T.accent, bgcolor: "transparent", border: 0, cursor: "pointer", textDecoration: "underline", textUnderlineOffset: "2px", px: 0.5 }}>
                        Clear filters
                      </Box>
                    )}
                  </Box>
                </Box>
                <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                {allLogsLoading ? (
                  <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
                    <Box sx={{ width: 24, height: 24, border: `2px solid ${alpha(T.accent, 0.15)}`, borderTopColor: T.accent, borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />
                  </Box>
                ) : shown.length === 0 ? (
                  <Typography sx={{ py: 6, textAlign: "center", color: MUTED, fontSize: "0.84rem" }}>{allLogs.length ? "No entries match." : "No activity recorded yet."}</Typography>
                ) : shown.map(l => (
                  <Box key={l.id} onClick={() => l.ticket_id && openTicket(l.ticket_id)}
                    sx={{ display: "flex", gap: 2, alignItems: "flex-start", px: 2.5, py: 1.5, borderBottom: `1px solid ${alpha(T.accent, 0.07)}`, cursor: l.ticket_id && contactSubmissions.some(s => s.id === l.ticket_id) ? "pointer" : "default", "&:hover": { bgcolor: T.accentFaint } }}>
                    <Box sx={{ width: 36, height: 36, borderRadius: "10px", flexShrink: 0, background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)", border: `1px solid ${BD}`, display: "grid", placeItems: "center" }}>
                      <History sx={{ fontSize: 18, color: T.accent }} />
                    </Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography sx={{ fontSize: "0.84rem", fontWeight: 600, color: TXT }}>{l.action}</Typography>
                      <Typography sx={{ fontSize: "0.74rem", color: MUTED, mt: "2px" }}>
                        by {l.actor}{l.subject ? ` · ${l.subject}` : ""}
                      </Typography>
                      {l.changes.map((c, i) => (
                        <Typography key={i} sx={{ fontSize: "0.74rem", color: TXT, mt: "3px" }}>
                          {c.label}: <Box component="span" sx={{ color: MUTED }}>{c.old ? (STATUS_LABELS[c.old] || c.old) : "—"}</Box> → <Box component="span" sx={{ fontWeight: 600 }}>{c.new ? (STATUS_LABELS[c.new] || c.new) : "—"}</Box>
                        </Typography>
                      ))}
                    </Box>
                    <Typography sx={{ flexShrink: 0, fontFamily: "'JetBrains Mono', monospace", fontSize: "0.66rem", color: T.faint, whiteSpace: "nowrap" }}>{new Date(l.timestamp).toLocaleString()}</Typography>
                  </Box>
                ))}
                </Box>
                {(
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, px: 2, py: 0.75, borderTop: `1px solid ${BD}`, bgcolor: "#fff", flexShrink: 0 }}>
                    <Typography sx={{ fontSize: "0.72rem", color: MUTED, fontFamily: "'JetBrains Mono', monospace" }}>{rows.length ? `${(pg - 1) * LOG_PAGE + 1}–${Math.min(pg * LOG_PAGE, rows.length)} of ${rows.length}` : "0 of 0"}</Typography>
                    <Box sx={{ display: "flex", gap: 0.75 }}>
                      {[[-1, ChevronLeft, pg <= 1, "Previous page"], [1, ChevronRight, pg >= pages, "Next page"]].map(([d, Ic, off, label]) => (
                        <IconButton key={d} size="small" aria-label={label} title={label} disabled={off} onClick={() => setLogPage(pg + d)}
                          sx={{ border: `1px solid ${BD}`, borderRadius: "8px", color: T.accent, "&:hover": { bgcolor: T.accentFaint }, "&.Mui-disabled": { color: "#c9bcbc" } }}>
                          <Ic sx={{ fontSize: 20 }} />
                        </IconButton>
                      ))}
                    </Box>
                  </Box>
                )}
              </Box>
            </>
          );
        })()}

        {/* ── CONTACT SUPPORT ── */}
        {activeSection === "contact" && (() => {
          const q = contactSearch.trim().toLowerCase();
          // New incoming messages first, resolved (once viewed) last, then latest activity
          const listed = filteredContactSubmissions.filter(s => !q || `${s.name || ""} ${s.subject || ""} ${s.employee_number || ""}`.toLowerCase().includes(q))
            .sort((a, b) => {
              const fa = isFresh(a) ? 0 : 1, fb = isFresh(b) ? 0 : 1;
              if (fa !== fb) return fa - fb;
              const ra = a.status === "resolved" ? 1 : 0, rb = b.status === "resolved" ? 1 : 0;
              return ra !== rb ? ra - rb : tsOf(b) - tsOf(a);
            });
          // A page holds more rows than fit on screen; the list scrolls inside the card
          const PAGE_SIZE = 10;
          const pageCount = Math.max(1, Math.ceil(listed.length / PAGE_SIZE));
          const page = Math.min(contactPage, pageCount);
          const paged = listed.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
          const openCount = contactSubmissions.filter(s => (s.status || "new") !== "resolved").length;
          const TRACK = ["New", "Read", "Replied", "Processing", "Resolved"];
          const trackIdx = (st) => ({ new: 0, read: 1, replied: 2, on_process: 3, resolved: 4 }[st || "new"] ?? 0);
          const TRACK_NOTE = {
            new: "Your message was received and is waiting to be opened by the support team.",
            read: "The support team has opened your message.",
            on_process: "The support team is working on your concern.",
            replied: "The support team replied. Check the conversation below.",
            resolved: "This concern has been resolved.",
          };
          const resolved = selectedSub?.status === "resolved";
          return (
            <>
              <Banner icon={ContactSupport} eyebrow="Information · Support" title="Contact Support"
                subtitle="Message the support team and follow every conversation until it's resolved." />
              <Facts items={[
                { label: "Conversations", value: contactSubmissions.length },
                { label: "Open", value: openCount },
                { label: "Resolved", value: contactSubmissions.length - openCount },
              ]} />
              {supportTabs}

              <Box sx={{
                display: "grid", gridTemplateColumns: { xs: "1fr", lg: "350px 1fr" }, bgcolor: "#fff", border: `1px solid ${BD}`, borderRadius: "8px", overflow: "hidden",
                boxShadow: "0 4px 20px rgba(109,35,35,0.08)", ...({ height: { xs: "auto", lg: `max(360px, calc(100vh - ${isAdminScope && canChat ? 396 : 342}px))` } }),
              }}>
                {/* Left: list */}
                <Box sx={{ borderRight: { lg: `1px solid ${BD}` }, borderBottom: { xs: `1px solid ${BD}`, lg: 0 }, display: "flex", flexDirection: "column", minHeight: 0 }}>
                  <Box sx={{ p: 2, borderBottom: `1px solid ${BD}` }}>
                    <Box sx={{ display: "flex", gap: 1, mb: 1.25 }}>
                      <Box sx={{ flex: 1 }}><SearchBox value={contactSearch} onChange={e => setContactSearch(e.target.value)} placeholder="Search conversations…" /></Box>
                      {!isAdmin && <Btn sm startIcon={<Add />} onClick={() => { setSelectedSub(null); setContactView("compose"); }}>New</Btn>}
                    </Box>
                    <Tabs value={contactStatusFilter} onChange={(_, v) => setContactStatusFilter(v)} variant="scrollable" scrollButtons="auto"
                      sx={{
                        minHeight: 34, width: "100%", ml: 0,
                        "& .MuiTabs-indicator": { bgcolor: T.accent, height: 2 },
                        "& .MuiTab-root": { minHeight: 34, minWidth: 0, px: 1.25, py: 0, textTransform: "none", fontSize: "0.78rem", fontWeight: 600, color: MUTED, "&.Mui-selected": { color: T.accent, fontWeight: 700 } },
                        "& .MuiTab-root:first-of-type": { pl: 0, pr: 1.25 }, // first label starts flush with the search field's left edge
                        "& .MuiTabScrollButton-root": { width: 20 },
                        "& .MuiTabScrollButton-root.Mui-disabled": { display: "none" }, // hidden arrows must not reserve space on the left
                      }}>
                      <Tab value="all" label={`All ${contactSubmissions.length}`} />
                      {isAdmin && <Tab value="pending" label={`Needs help ${contactSubmissions.filter(needsHelp).length}`} />}
                      {STATUS_OPTIONS.filter(o => !(isAdmin && o.value === "read")).map(o => { // admins get "Needs help" instead of a separate Read tab
                        const n = contactSubmissions.filter(s => (s.status || "new") === o.value).length;
                        return n > 0 || contactStatusFilter === o.value ? <Tab key={o.value} value={o.value} label={`${o.label} ${n}`} /> : null;
                      })}
                    </Tabs>
                  </Box>
                  <Box sx={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                    {listed.length > 0 ? paged.map(sub => {
                      const isActive = selectedSub?.id === sub.id && contactView === "thread";
                      const fresh = isFresh(sub);
                      const unread = fresh || (isAdmin && (sub.status || "new") === "new");
                      return (
                        <Box key={sub.id}
                          onClick={() => { setSelectedSub(sub); setAdminReply(""); setStatusPick(""); setStatusOpen(false); setContactView("thread"); if (isAdmin && sub.status === "new") handleUpdateSubStatus(sub.id, "read", null); }}
                          sx={{
                            display: "flex", alignItems: "center", flex: "0 0 auto", gap: "12px", px: 2, py: "10px", cursor: "pointer", position: "relative",
                            borderBottom: `1px solid ${alpha(T.accent, 0.07)}`, borderLeft: `4px solid ${isActive || unread ? T.accent : "transparent"}`,
                            background: isActive ? "linear-gradient(90deg,rgba(109,35,35,0.09),rgba(109,35,35,0.02))" : unread ? "linear-gradient(90deg,rgba(109,35,35,0.14),rgba(109,35,35,0.04))" : "transparent",
                            "&:hover": { bgcolor: isActive ? undefined : T.accentFaint },
                          }}>
                          <Box sx={{ width: 42, height: 42, borderRadius: "12px", background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)", border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                            <ForumOutlined sx={{ fontSize: 20, color: T.accent }} />
                          </Box>
                          <Box sx={{ minWidth: 0, flex: 1 }}>
                            {/* Line 1: sender (left), status (right) */}
                            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                              <Typography sx={{ minWidth: 0, display: "flex", alignItems: "center", gap: 0.75, fontSize: "0.81rem", fontWeight: unread ? 800 : 600, color: TXT, whiteSpace: "nowrap" }}>
                                {unread && <Box component="span" sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: T.accent, flexShrink: 0 }} />}
                                <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>{sub.name || "Unknown"}</Box>
                              </Typography>
                              <Box sx={{ flexShrink: 0 }}><StatusBadge status={sub.status || "new"} /></Box>
                            </Box>
                            {/* Line 2: overview (left), date (right) */}
                            <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 1, mt: "3px" }}>
                              <Typography sx={{ minWidth: 0, fontSize: "0.75rem", color: MUTED, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{sub.subject || "General Inquiry"}</Typography>
                              <Typography sx={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 0.75, fontFamily: "'JetBrains Mono', monospace", fontSize: "0.625rem", color: unread ? T.accent : T.faint, fontWeight: unread ? 700 : 400, whiteSpace: "nowrap" }}>
                                {fresh && <Box component="span" sx={{ px: "6px", py: "1px", borderRadius: "4px", bgcolor: T.accent, color: "#fff", fontFamily: "inherit", fontSize: "0.56rem", fontWeight: 800, letterSpacing: "0.06em" }}>NEW</Box>}
                                {fmtDate(sub.last_message_at || sub.created_at)}
                              </Typography>
                            </Box>
                            {/* Line 3 (admins): who handles it */}
                            {isAdmin && sub.handled_by_name && (
                              <Typography title={`Handled by ${sub.handled_by_display || sub.handled_by_name}`} sx={{ mt: "5px", fontSize: "0.7rem", fontWeight: 700, color: T.accent, lineHeight: 1.35, wordBreak: "break-word" }}>
                                Handled by {sub.handled_by_display || sub.handled_by_name}
                              </Typography>
                            )}
                            {/* Line 4 (admins): who forwarded it here */}
                            {isAdmin && sub.forwarded_by_name && (
                              <Typography title={`Forwarded by ${sub.forwarded_by_display || sub.forwarded_by_name}`} sx={{ mt: "3px", display: "flex", alignItems: "center", gap: 0.5, fontSize: "0.68rem", color: MUTED, lineHeight: 1.35 }}>
                                <Send sx={{ fontSize: 11, flexShrink: 0 }} />
                                <Box component="span">Forwarded by <Box component="span" sx={{ fontWeight: 600, color: TXT }}>{sub.forwarded_by_display || sub.forwarded_by_name}</Box></Box>
                              </Typography>
                            )}
                          </Box>
                        </Box>
                      );
                    }) : (
                      <Box sx={{ py: 6, textAlign: "center" }}>
                        <Box sx={{ width: 56, height: 56, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
                          <ContactSupport sx={{ fontSize: 26, color: alpha(T.accent, 0.4) }} />
                        </Box>
                        <Typography sx={{ color: MUTED, fontSize: "0.81rem" }}>{contactSubmissions.length ? "No conversations match." : "No conversations yet."}</Typography>
                      </Box>
                    )}
                  </Box>
                  {listed.length > PAGE_SIZE && (
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, px: 2, py: 0.75, borderTop: `1px solid ${BD}`, bgcolor: "#fff", flexShrink: 0 }}>
                      <Typography sx={{ fontSize: "0.72rem", color: MUTED, fontFamily: "'JetBrains Mono', monospace" }}>
                        {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, listed.length)} of {listed.length}
                      </Typography>
                      <Box sx={{ display: "flex", gap: 0.75 }}>
                        {[[-1, ChevronLeft, page <= 1, "Previous page"], [1, ChevronRight, page >= pageCount, "Next page"]].map(([d, Ic, off, label]) => (
                          <IconButton key={d} size="small" aria-label={label} title={label} disabled={off} onClick={() => setContactPage(page + d)}
                            sx={{ border: `1px solid ${BD}`, borderRadius: "8px", color: T.accent, "&:hover": { bgcolor: T.accentFaint }, "&.Mui-disabled": { color: "#c9bcbc" } }}>
                            <Ic sx={{ fontSize: 20 }} />
                          </IconButton>
                        ))}
                      </Box>
                    </Box>
                  )}
                </Box>

                {/* Right: thread / composer */}
                <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: { xs: 520, lg: 0 }, bgcolor: "#fbf7f7" }}>
                  {contactView === "compose" && (
                    <>
                      <Box sx={{ px: 3.5, pt: 2.5, pb: 2.25, borderBottom: `1px solid ${BD}`, background: "linear-gradient(135deg,#fdf5f5,#f6e9e9)", flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 2, flexWrap: "wrap" }}>
                        <Box>
                          <Typography sx={{ fontSize: "1.1rem", fontWeight: 700, color: TXT }}>New Message</Typography>
                          <Typography sx={{ fontSize: "0.75rem", color: MUTED, mt: "2px" }}>Tell the support team what you need help with.</Typography>
                        </Box>
                        <Box title="Locked to your account" sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.5, py: 0.75, borderRadius: "8px", bgcolor: "#ececec", color: "#6b6b6b", fontSize: "0.75rem", lineHeight: 1.35, maxWidth: "100%", cursor: "default", userSelect: "none" }}>
                          <LockOutlined sx={{ fontSize: 13, color: "#9a9a9a", flexShrink: 0 }} />
                          <Box sx={{ minWidth: 0 }}>
                            <Box sx={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</Box>
                            <Box sx={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "0.7rem" }}>{displayEmpNo}</Box>
                            <Box sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayEmail}</Box>
                          </Box>
                        </Box>
                      </Box>
                      <Box sx={{ px: 3.5, pt: 2, pb: 1.5, flex: 1, minHeight: 0 }}>
                        <Box sx={{ mb: 1.5 }}>
                          <FL>Quick concern</FL>
                          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 1.5 }}>
                            <Select size="small" displayEmpty fullWidth value={concernModule}
                              onChange={e => { setConcernModule(e.target.value); setConcernItem(""); }}
                              renderValue={v => v || <Box component="span" sx={{ color: MUTED }}>Select a module…</Box>} sx={{ fontSize: "0.84rem" }}>
                              {CONCERN_MODULES.map(m => <MenuItem key={m.module} value={m.module} sx={{ fontSize: "0.84rem" }}>{m.module}</MenuItem>)}
                            </Select>
                            <Select size="small" displayEmpty fullWidth value={concernItem} disabled={!concernModule}
                              onChange={e => {
                                const t = CONCERN_MODULES.find(m => m.module === concernModule)?.items.find(i => i.label === e.target.value);
                                if (!t) return;
                                setConcernItem(t.label);
                                setContactForm(p => ({ ...p, subject: t.subject, message: t.message }));
                              }}
                              renderValue={v => v || <Box component="span" sx={{ color: MUTED }}>{concernModule ? "Select a concern…" : "Choose a module first"}</Box>} sx={{ fontSize: "0.84rem" }}>
                              {(CONCERN_MODULES.find(m => m.module === concernModule)?.items || []).map(t => <MenuItem key={t.label} value={t.label} sx={{ fontSize: "0.84rem" }}>{t.label}</MenuItem>)}
                            </Select>
                          </Box>
                        </Box>
                        <Box sx={{ mb: 1.5 }}><FL>Subject</FL><FieldInput fullWidth size="small" value={contactForm.subject} onChange={e => setContactForm(p => ({ ...p, subject: e.target.value }))} placeholder="Brief description of your concern" /></Box>
                        <Box>
                          <FL req>Message</FL>
                          <RichTextEditor value={contactForm.message} onChange={html => setContactForm(p => ({ ...p, message: html }))} placeholder="Describe your concern in detail…" accent={T.accent} headings minHeight={150} maxHeight={260}
                            toolbarExtra={<>
                              <Tooltip title="Attach a file"><IconButton component="label" size="small" sx={{ color: MUTED, "&:hover": { color: T.accent } }}>
                                <AttachFile sx={{ fontSize: 18 }} /><input type="file" hidden onChange={e => { setContactAttachment(e.target.files?.[0] || null); e.target.value = ""; }} />
                              </IconButton></Tooltip>
                              {contactAttachment && <Chip size="small" label={contactAttachment.name} onDelete={() => setContactAttachment(null)} sx={{ ml: 0.5, maxWidth: 220, bgcolor: SUBTLE, border: `1px solid ${BD}` }} />}
                            </>} />
                        </Box>
                      </Box>
                      <Box sx={{ px: 3.5, py: 1.75, borderTop: `1px solid ${BD}`, bgcolor: "#fff", flexShrink: 0 }}>
                        <Box sx={{ display: "flex", gap: 1, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
                          <Typography sx={{ fontSize: "0.7rem", color: MUTED, lineHeight: 1.5, flex: 1, minWidth: 220 }}>
                            Your message is handled only by authorized administrators and may be forwarded between them to assist you.
                          </Typography>
                          <Box sx={{ display: "flex", gap: 1, flexShrink: 0 }}>
                          <Btn outline onClick={() => setContactView("thread")}>Cancel</Btn>
                          <Btn onClick={handleContactSubmit} disabled={loading || (!contactForm.message.trim() && !contactAttachment)} startIcon={<Send />}>{loading ? "Sending…" : "Send Message"}</Btn>
                          </Box>
                        </Box>
                      </Box>
                    </>
                  )}

                  {contactView === "thread" && selectedSub && (
                    <>
                      <Box sx={{ px: 3.5, pt: 1.5, pb: 1.25, borderBottom: `1px solid ${BD}`, background: "linear-gradient(135deg,#fdf5f5,#f6e9e9)", flexShrink: 0 }}>
                        <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 2 }}>
                          <Box sx={{ minWidth: 0 }}>
                            <Typography sx={{ fontSize: "1.05rem", fontWeight: 700, color: TXT, wordBreak: "break-word" }}>{selectedSub.subject || "General Inquiry"}</Typography>
                            <Typography sx={{ fontSize: "0.72rem", color: MUTED, mt: "2px" }}>
                              <Box component="span" sx={{ fontFamily: "'JetBrains Mono', monospace" }}>#{String(selectedSub.id).padStart(4, "0")}</Box> · {selectedSub.name}{selectedSub.employee_number && <Box component="span" sx={{ fontFamily: "'JetBrains Mono', monospace", ml: 0.75 }}>#{selectedSub.employee_number}</Box>} · {fmtDate(selectedSub.created_at)}
                              {isAdmin && <Box component="span" sx={{ ml: 0.75, fontWeight: 700, color: selectedSub.handled_by_name ? T.accent : MUTED }}>· {selectedSub.handled_by_name ? `Handled by ${selectedSub.handled_by_display || selectedSub.handled_by_name}` : "Unassigned"}</Box>}
                              {isAdmin && selectedSub.forwarded_by_name && <Box component="span" sx={{ ml: 0.75, fontWeight: 700, color: MUTED }}>· Forwarded by {selectedSub.forwarded_by_display || selectedSub.forwarded_by_name}</Box>}
                            </Typography>
                          </Box>
                          <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexShrink: 0 }}>
                            {isAdmin && (
                              <Box component="button" type="button" onClick={openLog}
                                sx={{
                                  display: "inline-flex", alignItems: "center", gap: "5px", px: 1.25, py: 0.2, borderRadius: "4px", cursor: "pointer", font: "inherit",
                                  fontSize: "0.62rem", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "#fff",
                                  bgcolor: T.accent, border: `1px solid ${T.accent}`, transition: "all .15s",
                                  "&:hover": { bgcolor: T.accentDark, borderColor: T.accentDark },
                                }}>
                                <History sx={{ fontSize: 12 }} />Ticket log
                              </Box>
                            )}
                            <Box title={TRACK_NOTE[selectedSub.status || "new"] || ""}><StatusBadge status={selectedSub.status || "new"} /></Box>
                          </Box>
                        </Box>
                        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 1 }}>
                          {TRACK.map((lbl, i) => {
                            const cur = trackIdx(selectedSub.status), on = i <= cur, done = i < cur;
                            return (
                              <React.Fragment key={lbl}>
                                <Box sx={{ display: "flex", alignItems: "center", gap: "5px", fontSize: "0.66rem", fontWeight: on ? 700 : 600, color: on ? T.accent : MUTED, whiteSpace: "nowrap" }}>
                                  <Box sx={{ width: 14, height: 14, borderRadius: "50%", bgcolor: on ? T.accent : "#e2d3d3", color: "#fff", display: "grid", placeItems: "center" }}>
                                    <Check sx={{ fontSize: 10 }} />
                                  </Box>
                                  {lbl}
                                </Box>
                                {i < TRACK.length - 1 && <Box sx={{ flex: 1, height: 2, minWidth: 8, bgcolor: done ? T.accent : "#e2d3d3" }} />}
                              </React.Fragment>
                            );
                          })}
                        </Box>
                      </Box>

                      <Box ref={threadScrollRef} sx={{ flex: 1, overflowY: "auto", px: 3, py: 2, minHeight: 0, display: "flex", flexDirection: "column", "&::-webkit-scrollbar": { width: 4 }, "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 } }}>
                        {messagesLoading ? (
                          <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
                            <Box sx={{ width: 24, height: 24, border: `2px solid ${alpha(T.accent, 0.15)}`, borderTopColor: T.accent, borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />
                          </Box>
                        ) : (
                          [{ id: `orig-${selectedSub.id}`, message: selectedSub.message, sender_name: selectedSub.name, sender_email: selectedSub.email, sender_employee_number: selectedSub.employee_number, created_at: selectedSub.created_at, attachment: selectedSub.attachment }, ...contactMessages]
                            .filter(Boolean)
                            .map(msg => {
                              // Notices written by the system (ticket forwarded…) sit in the middle of the conversation
                              if (msg.sender_role === "system") {
                                return (
                                  <Box key={msg.id} sx={{ display: "flex", justifyContent: "center", mb: 2.5, flexShrink: 0 }}>
                                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.9, maxWidth: "88%", px: 1.75, py: 0.75, borderRadius: "999px", bgcolor: alpha(T.accent, 0.07), border: `1px solid ${alpha(T.accent, 0.18)}` }}>
                                      <History sx={{ fontSize: 14, color: T.accent, flexShrink: 0 }} />
                                      <Typography sx={{ fontSize: "0.74rem", color: TXT, lineHeight: 1.45 }}>
                                        {renderBoldText(msg.message)}
                                        <Box component="span" sx={{ ml: 1, fontSize: "0.64rem", color: MUTED }}>{new Date(msg.created_at).toLocaleString()}</Box>
                                      </Typography>
                                    </Box>
                                  </Box>
                                );
                              }
                              const isMe = (msg.sender_employee_number && String(msg.sender_employee_number) === String(employeeNumber)) || (msg.sender_email && msg.sender_email === userEmail);
                              const who = isMe ? "You" : (msg.sender_name || msg.sender_role || "Support");
                              return (
                                <Box key={msg.id} sx={{ display: "flex", gap: "12px", mb: 2.5, alignItems: "flex-end", flexDirection: isMe ? "row-reverse" : "row", flexShrink: 0 }}>
                                  <Av name={who} sup={!isMe && !!msg.sender_role} />
                                  <Box sx={{
                                    maxWidth: "72%", minWidth: 120, px: 2.25, py: 1.5, fontSize: "0.84rem", lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word",
                                    bgcolor: isMe ? T.accent : "#fff", color: isMe ? "#fff" : TXT, border: `1px solid ${isMe ? T.accent : BD}`,
                                    borderRadius: isMe ? "16px 16px 4px 16px" : "16px 16px 16px 4px",
                                  }}>
                                    {!isMe && <Typography sx={{ fontSize: "0.656rem", fontWeight: 700, color: T.accentMid, mb: 0.25 }}>{who}</Typography>}
                                    {looksLikeHtml(msg.message) ? <RichTextView value={msg.message} accent="inherit" sx={{ fontSize: "inherit", lineHeight: "inherit", color: "inherit" }} /> : renderBoldText(msg.message)}
                                    {msg.attachment && <Box component="a" href={`${API_BASE_URL}${msg.attachment}`} target="_blank" rel="noopener noreferrer" sx={{ display: "block", mt: 0.5, fontSize: "0.75rem", color: isMe ? "#fff" : T.accent, fontWeight: 600, textDecoration: "underline" }}>View attachment</Box>}
                                    <Box component="small" sx={{ display: "block", fontSize: "0.656rem", opacity: 0.6, mt: "6px" }}>{new Date(msg.created_at).toLocaleString()}</Box>
                                  </Box>
                                </Box>
                              );
                            })
                        )}
                        {ticketTyper && String(ticketTyper.contactId) === String(selectedSub.id) && <TypingBubble name={ticketTyper.name} />}
                      </Box>

                      {resolved ? (
                        <Box sx={{ px: 3.25, py: 2.25, borderTop: `1px solid ${BD}`, bgcolor: "#fff", display: "flex", gap: 2, alignItems: "center", flexShrink: 0, flexWrap: "wrap" }}>
                          <CheckCircleOutline sx={{ fontSize: 28, color: "#16a34a" }} />
                          <Box sx={{ flex: 1 }}>
                            <Typography sx={{ fontSize: "0.875rem", fontWeight: 700, color: "#15803d" }}>This ticket is resolved</Typography>
                            <Typography sx={{ fontSize: "0.78rem", color: MUTED, mt: "2px" }}>{isAdmin ? "Review any feedback left by the employee." : "Let us know how we did."}</Typography>
                          </Box>
                          <Btn outline onClick={() => { setFeedbackOpen(true); fetchFeedbackMessages(selectedSub.id); }}>{isAdmin ? "View Feedback" : feedbackSubmitted ? "View Feedback" : "Give Feedback"}</Btn>
                        </Box>
                      ) : (
                        <Box sx={{ px: 2.75, pt: 1.25, pb: 1.5, borderTop: `1px solid ${BD}`, bgcolor: "#fff", flexShrink: 0 }}>
                          <Box sx={{ border: `1px solid ${BD}`, borderRadius: "12px", px: 1.75, py: 1.25, transition: ".15s", "&:focus-within": { borderColor: T.accent, boxShadow: `0 0 0 1px ${T.accent}` } }}>
                            <InputBase multiline minRows={1} maxRows={5} fullWidth value={adminReply} onChange={e => { setAdminReply(e.target.value); if (e.target.value.trim()) emitTyping("ticket", "ticketTyping", ticketTypingPayload()); else stopTyping("ticket", "ticketTyping", ticketTypingPayload()); }} onPaste={e => handlePasteAttachment(e, setReplyAttachment)}
                              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (isAdmin && statusPick) handleApplyStatus(); else handleSendThreadMessage(); } }}
                              placeholder={isAdmin && statusPick ? "Edit the message sent with this status, or clear it to change status only" : "Type your response… (Enter to send)"} sx={{ fontSize: "0.84rem", p: "4px 2px" }} />
                            <Box sx={{ display: "flex", gap: 1.25, alignItems: "center", mt: 0.75, flexWrap: "wrap" }}>
                              <IconButton component="label" size="small" sx={{ border: `1px solid ${BD}`, borderRadius: 1, color: MUTED, "&:hover": { borderColor: T.accent, color: T.accent } }}>
                                <AttachFile sx={{ fontSize: 16 }} /><input type="file" hidden onChange={e => setReplyAttachment(e.target.files?.[0] || null)} />
                              </IconButton>
                              {replyAttachment && <Chip size="small" label={replyAttachment.name} onDelete={() => setReplyAttachment(null)} sx={{ maxWidth: 220, bgcolor: SUBTLE, border: `1px solid ${BD}` }} />}
                              {isAdmin && <Btn outline sm onClick={openForward} startIcon={<Send sx={{ fontSize: "14px !important" }} />}>Forward ticket</Btn>}
                              <Box sx={{ ml: "auto", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 1, minWidth: 0, maxWidth: "100%", width: { xs: "100%", sm: "auto" } }}>
                                {isAdmin && (
                                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, flex: { xs: "1 1 100%", sm: "0 1 auto" } }}>
                                    <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, color: MUTED, flexShrink: 0 }}>Status:</Typography>
                                    <Select size="small" displayEmpty value={statusPick} onChange={e => handlePickStatus(e.target.value)}
                                      renderValue={v => v ? STATUS_LABELS[v] : <Box component="span" sx={{ color: MUTED }}>Select…</Box>}
                                      sx={{ fontSize: "0.78rem", fontWeight: 600, minWidth: 130, height: 34, borderRadius: "8px", flex: { xs: 1, sm: "0 0 auto" }, "& fieldset": { borderColor: BD } }}>
                                      <MenuItem value="" sx={{ fontSize: "0.8rem", color: MUTED }}>None</MenuItem>
                                      <MenuItem value="on_process" sx={{ fontSize: "0.8rem" }}>Processing</MenuItem>
                                      <MenuItem value="resolved" sx={{ fontSize: "0.8rem" }}>Resolved</MenuItem>
                                    </Select>
                                  </Box>
                                )}
                                {isAdmin && statusPick && (
                                  <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, flex: { xs: "1 1 100%", sm: "0 1 auto" } }}>
                                  <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, color: MUTED, flexShrink: 0 }}>Pre-filled message:</Typography>
                                  <Select size="small" displayEmpty value={(STATUS_NOTES[statusPick] || []).find(n => adminReply.endsWith(n.text))?.label || ""}
                                    onChange={e => { const n = (STATUS_NOTES[statusPick] || []).find(x => x.label === e.target.value); if (n) setAdminReply(withGreeting(n)); }}
                                    renderValue={v => <Box component="span" sx={{ color: v ? TXT : MUTED }}>{v || "Custom"}</Box>}
                                    MenuProps={{
                                      anchorOrigin: { vertical: "top", horizontal: "right" },
                                      transformOrigin: { vertical: "bottom", horizontal: "right" },
                                      slotProps: { paper: { sx: { width: 380, maxWidth: "90vw", maxHeight: 300, mt: -0.5 } } },
                                    }}
                                    sx={{ fontSize: "0.78rem", fontWeight: 600, minWidth: 0, flex: { xs: 1, sm: "0 0 170px" }, height: 34, borderRadius: "8px", "& fieldset": { borderColor: BD } }}>
                                    {(STATUS_NOTES[statusPick] || []).map(n => (
                                      <MenuItem key={n.label} value={n.label} sx={{ display: "block", whiteSpace: "normal", py: 0.75 }}>
                                        <Typography sx={{ fontSize: "0.8rem", fontWeight: 700 }}>{n.label}</Typography>
                                        <Typography sx={{ fontSize: "0.7rem", color: MUTED, lineHeight: 1.4 }}>{n.text}</Typography>
                                      </MenuItem>
                                    ))}
                                  </Select>
                                  </Box>
                                )}
                                {isAdmin && statusPick
                                  ? <Btn sm onClick={handleApplyStatus} disabled={loading} startIcon={<Check />}>{loading ? "Updating…" : "Update Status"}</Btn>
                                  : <Btn sm onClick={handleSendThreadMessage} disabled={loading || (!adminReply.trim() && !replyAttachment)} startIcon={<Send />}>{loading ? "Sending…" : "Send Reply"}</Btn>}
                              </Box>
                            </Box>
                          </Box>
                        </Box>
                      )}
                    </>
                  )}

                  {contactView !== "compose" && !selectedSub && (
                    <Box sx={{ flex: 1, display: "grid", placeItems: "center" }}>
                      <Box sx={{ textAlign: "center" }}>
                        <Box sx={{ width: 72, height: 72, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
                          <ContactSupport sx={{ fontSize: 32, color: alpha(T.accent, 0.4) }} />
                        </Box>
                        <Typography sx={{ color: MUTED, fontSize: "0.84rem" }}>Select a conversation to view it</Typography>
                      </Box>
                    </Box>
                  )}
                </Box>
              </Box>
            </>
          );
        })()}
      </Box>
      {/* ══ END MAIN CONTENT ══ */}

      {/* ══ SIDEBAR (UNCHANGED) ══ */}
      <Box sx={{
        width: SIDEBAR_W, bgcolor: "#fff",
        borderLeft: `1px solid ${BD}`,
        display: "flex", flexDirection: "column",
        position: "fixed", right: 0, top: 0, height: "100vh",
        overflowY: "auto", zIndex: 1200,
      }}>
        <Box sx={{ flex: 1, pt: 9 }}>
          {!isAdminScope && <Typography sx={{ fontSize: "0.62rem", fontWeight: 600, color: MUTED, letterSpacing: "0.08em", textTransform: "uppercase", px: 4, pb: 0.5, pt: 0.75 }}>Account</Typography>}

          {(() => {
            const P = sys?.primaryColor || T.accent;
            const NavItem = ({ section, icon: Icon, label }) => {
              const active = activeSection === section || (section === "contact" && ["messages", "logs"].includes(activeSection));
              return (
                <Box onClick={() => setActiveSection(section)} sx={{
                  display: "flex", alignItems: "center", gap: 1.5,
                  px: 3, py: 1.15, cursor: "pointer", mx: 1,
                  borderRadius: "0 6px 6px 0",
                  bgcolor: active ? alpha(P, 0.07) : "transparent",
                  transition: "all 0.12s ease",
                  "&:hover": { bgcolor: active ? alpha(P, 0.07) : alpha(P, 0.03) },
                }}>
                  <Icon sx={{ fontSize: 15, color: active ? P : MUTED, flexShrink: 0 }} />
                  <Typography sx={{ fontSize: "0.84rem", fontWeight: active ? 600 : 400, color: active ? TXT : MUTED, flex: 1 }}>{label}</Typography>
                  {isAdminScope && section === "contact" && supportCounts.total > 0 && (
                    <Box component="span" sx={{ minWidth: 18, height: 18, px: 0.6, borderRadius: 9, bgcolor: "#d32f2f", color: "#fff", fontSize: "0.64rem", fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{supportCounts.total > 99 ? "99+" : supportCounts.total}</Box>
                  )}
                  {!isAdminRole && section === "contact" && staffUnread > 0 && (
                    <Box component="span" sx={{ minWidth: 18, height: 18, px: 0.6, borderRadius: 9, bgcolor: "#d32f2f", color: "#fff", fontSize: "0.64rem", fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{staffUnread > 99 ? "99+" : staffUnread}</Box>
                  )}
                </Box>
              );
            };
            return (
              <>
                {!isAdminScope && (
                  <>
                    <NavItem section="password" icon={VpnKey}        label="Change Password" />
                    <NavItem section="email"    icon={EmailIcon}     label="Email Settings"  />
                    <NavItem section="security" icon={Shield}        label="Two-Factor Auth"  />
                    <Typography sx={{ fontSize: "0.62rem", fontWeight: 600, color: MUTED, letterSpacing: "0.08em", textTransform: "uppercase", px: 4, pb: 0.5, pt: 1.5 }}>Security</Typography>
                    <NavItem section="sessions" icon={Devices}       label="Active Sessions" />
                    <NavItem section="activity" icon={History}       label="Login Activity"  />
                    <NavItem section="alerts"   icon={Notifications} label="Alerts & Privacy" />
                  </>
                )}
                {(isAdminScope || !isAdminRole) && (
                  <>
                    <Typography sx={{ fontSize: "0.62rem", fontWeight: 600, color: MUTED, letterSpacing: "0.08em", textTransform: "uppercase", px: 4, pb: 0.5, pt: isAdminScope ? 0.75 : 1.5 }}>{isAdminScope ? "Content & Support" : "Information"}</Typography>
                    <NavItem section="about"   icon={Business}       label="About Us"        />
                    <NavItem section="faqs"    icon={QuestionAnswer} label="FAQs"             />
                    <NavItem section="policy"  icon={Policy}         label="Policies"         />
                    <NavItem section="contact" icon={ContactSupport} label={isAdminScope && canChat ? "Support & Messages" : "Contact Support"} />
                  </>
                )}
              </>
            );
          })()}
        </Box>

        <Box sx={{ px: 3, py: 2.5, borderTop: `1px solid ${BD}`, flexShrink: 0 }}>
          {userRole !== "staff" && (
            <Box onClick={() => navigate("/users-list")} sx={{
              display: "flex", alignItems: "center", gap: 1.25,
              py: 1, px: 1.5, cursor: "pointer",
              color: MUTED, borderRadius: 1.5,
              transition: "all 0.12s",
              "&:hover": { color: TXT, bgcolor: SUBTLE },
            }}>
              <PeopleIcon sx={{ fontSize: 15 }} />
              <Typography sx={{ fontSize: "0.84rem", fontWeight: 500 }}>User Management</Typography>
            </Box>
          )}
        </Box>
      </Box>

      {/* ══ MODALS ══ */}

      {/* Feedback dialog */}
      <Dialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3, boxShadow: "0 24px 64px rgba(0,0,0,0.22)", overflow: "hidden" } }}>
        <DlgHeader icon={ContactSupport} title="Ticket Feedback" onClose={() => setFeedbackOpen(false)} />
        <DialogContent sx={{ pt: 3, px: 3 }}>
          {isAdmin && (
            <Box sx={{ border: `1px solid ${BD}`, bgcolor: SUBTLE, maxHeight: 320, overflowY: "auto", p: 2.5, mb: 2, borderRadius: 2 }}>
              {feedbackLoading
                ? <Typography sx={{ color: MUTED, textAlign: "center", py: 4 }}>Loading...</Typography>
                : feedbackMessages.length > 0 ? feedbackMessages.map(msg => {
                    const isMe = (msg.sender_employee_number && String(msg.sender_employee_number) === String(employeeNumber)) || (msg.sender_email && msg.sender_email === userEmail);
                    return (
                      <Box key={msg.id} sx={{ display: "flex", justifyContent: isMe ? "flex-end" : "flex-start", mb: 2 }}>
                        <Box sx={{ maxWidth: "75%", px: 2.5, py: 2, bgcolor: isMe ? T.accentFaint : "#fff", border: `1px solid ${isMe ? alpha(T.accent, 0.2) : BD}`, borderRadius: "10px" }}>
                          <Typography sx={{ fontSize: "0.72rem", color: MUTED, fontFamily: "'JetBrains Mono', monospace", mb: 0.5, fontWeight: 600 }}>{isMe ? "You" : (msg.sender_name || "User")}</Typography>
                          <Typography sx={{ fontSize: "0.84rem", color: TXT, lineHeight: 1.7, whiteSpace: "pre-wrap" }}>{msg.message}</Typography>
                          {msg.rating && <Box sx={{ mt: 0.5 }}><Rating value={Number(msg.rating)} readOnly size="small" sx={{ "& .MuiRating-iconFilled": { color: T.accent } }} /></Box>}
                          <Typography sx={{ fontSize: "0.65rem", color: MUTED, fontFamily: "'JetBrains Mono', monospace", mt: 0.75 }}>{new Date(msg.created_at).toLocaleString()}</Typography>
                        </Box>
                      </Box>
                    );
                  })
                : <Typography sx={{ color: MUTED, textAlign: "center", py: 4 }}>No feedback yet.</Typography>}
            </Box>
          )}
          {!isAdmin && !feedbackSubmitted && (
            <>
              <Box sx={{ mb: 2 }}>
                <Typography sx={{ fontWeight: 700, fontSize: "0.78rem", color: T.accent, mb: 0.75 }}>Rating</Typography>
                <Rating value={feedbackRating} onChange={(e, v) => setFeedbackRating(v || 0)} size="large" sx={{ "& .MuiRating-iconFilled": { color: T.accent } }} />
              </Box>
              <Typography sx={{ fontWeight: 700, fontSize: "0.78rem", color: T.accent, mb: 0.75 }}>Comment</Typography>
              <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", mb: 1.5 }}>
                <IconButton component="label" size="small" sx={{ mt: 0.5, border: `1px solid ${BD}`, borderRadius: 1, color: MUTED, "&:hover": { borderColor: T.accent, color: T.accent } }}>
                  <AttachFile sx={{ fontSize: 16 }} /><input type="file" hidden onChange={e => setFeedbackAttachment(e.target.files?.[0] || null)} />
                </IconButton>
                <FieldInput fullWidth multiline rows={3} value={feedbackReply} onChange={e => setFeedbackReply(e.target.value)} onPaste={e => handlePasteAttachment(e, setFeedbackAttachment)} placeholder="Write your feedback..." />
              </Box>
              {feedbackAttachment && <Chip size="small" label={feedbackAttachment.name} onDelete={() => setFeedbackAttachment(null)} sx={{ bgcolor: SUBTLE, border: `1px solid ${BD}` }} />}
            </>
          )}
          {!isAdmin && feedbackSubmitted && (
            <Box sx={{ py: 5, textAlign: "center" }}>
              <Box sx={{ width: 72, height: 72, borderRadius: "50%", bgcolor: "rgba(22,163,74,0.08)", display: "flex", alignItems: "center", justifyContent: "center", mx: "auto", mb: 2 }}>
                <CheckCircleOutline sx={{ fontSize: 36, color: "#16a34a" }} />
              </Box>
              <Typography sx={{ fontWeight: 700, color: TXT }}>Thank you for your feedback!</Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, borderTop: `1px solid ${BD}`, bgcolor: "#f9f9f9" }}>
          <Btn outline onClick={() => setFeedbackOpen(false)}>Close</Btn>
          {!isAdmin && !feedbackSubmitted && <Btn onClick={handleSendFeedback} disabled={loading || (!feedbackReply.trim() && !feedbackAttachment && !feedbackRating)} startIcon={<Save />}>{loading ? "Sending..." : "Send Feedback"}</Btn>}
        </DialogActions>
      </Dialog>

      {/* Verify modal */}
      {showVerifyModal && (
        <Fade in>
          <Box sx={{ position: "fixed", inset: 0, bgcolor: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1400, backdropFilter: "blur(4px)" }}>
            <Box sx={{ bgcolor: "#fff", borderRadius: 3, width: "90%", maxWidth: 420, overflow: "hidden", boxShadow: "0 24px 64px rgba(0,0,0,0.22)" }}>
              <DlgHeader icon={MarkEmailReadOutlined} title="Code Dispatched" onClose={() => setShowVerifyModal(false)} />
              <Box sx={{ p: 3.5 }}>
                <Typography sx={{ fontSize: "0.84rem", color: MUTED, lineHeight: 1.75, mb: 3 }}>A 6-digit code has been sent to <strong style={{ color: TXT }}>{userEmail}</strong>. Enter it to continue.</Typography>
                <Btn fullWidth onClick={() => setShowVerifyModal(false)}>Acknowledge</Btn>
              </Box>
            </Box>
          </Box>
        </Fade>
      )}

      {/* Password changed modal */}
      {showSuccessModal && (
        <Fade in>
          <Box sx={{ position: "fixed", inset: 0, bgcolor: "rgba(15,23,42,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1400, backdropFilter: "blur(4px)" }}>
            <Box sx={{ bgcolor: "#fff", borderRadius: 3, width: "90%", maxWidth: 420, overflow: "hidden", boxShadow: "0 24px 64px rgba(0,0,0,0.22)" }}>
              <Box sx={{ px: 3.5, py: 2.5, background: "linear-gradient(180deg,#16a34a 0%,#15803d 100%)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
                  <Box sx={{ width: 36, height: 36, borderRadius: 2, bgcolor: "rgba(255,255,255,0.15)", border: "1px solid rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <CheckCircleOutline sx={{ fontSize: 17, color: "#fff" }} />
                  </Box>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.93rem" }}>Password Updated</Typography>
                </Box>
              </Box>
              <Box sx={{ p: 3.5 }}>
                <Typography sx={{ fontSize: "0.84rem", color: MUTED, lineHeight: 1.75, mb: 3 }}>Your password has been changed. You will be signed out momentarily for security.</Typography>
                <AccentButton fullWidth variant="contained" startIcon={<LockOutlined />} onClick={handleSuccessClose}
                  sx={{ bgcolor: "#16a34a", color: "#fff", boxShadow: "0 2px 10px rgba(22,163,74,0.32)", "&:hover": { bgcolor: "#15803d" } }}>
                  Continue
                </AccentButton>
              </Box>
            </Box>
          </Box>
        </Fade>
      )}

      {/* FAQ Dialog */}
      <Dialog open={faqDialogOpen} onClose={() => setFaqDialogOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3, boxShadow: "0 24px 64px rgba(0,0,0,0.22)", overflow: "hidden" } }}>
        <DlgHeader icon={QuestionAnswer} title={editingFaq ? "Edit FAQ" : "New FAQ"} onClose={() => setFaqDialogOpen(false)} />
        <DialogContent sx={{ pt: 3, px: 3 }}>
          <Box sx={{ mb: 2.5 }}><FL req>Question</FL><FieldInput fullWidth size="small" value={faqForm.question} onChange={e => setFaqForm(p => ({ ...p, question: e.target.value }))} /></Box>
          <Box sx={{ mb: 2.5 }}><FL req>Answer</FL><FieldInput fullWidth multiline rows={5} value={faqForm.answer} onChange={e => setFaqForm(p => ({ ...p, answer: e.target.value }))} /></Box>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <FL>Category</FL>
              <FormControl fullWidth size="small">
                <Select value={faqForm.category} onChange={e => setFaqForm(p => ({ ...p, category: e.target.value }))} sx={selectSx}>
                  {["general","password","email","account","technical","other"].map(c => <MenuItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</MenuItem>)}
                </Select>
              </FormControl>
            </Grid>
            <Grid item xs={12} sm={6}><FL>Display Order</FL><FieldInput fullWidth size="small" type="number" value={faqForm.display_order} onChange={e => setFaqForm(p => ({ ...p, display_order: e.target.value }))} inputProps={{ min: 0 }} /></Grid>
          </Grid>
          <FormControlLabel sx={{ mt: 1.5 }} control={<Checkbox checked={faqForm.is_active} onChange={e => setFaqForm(p => ({ ...p, is_active: e.target.checked }))} size="small" sx={{ color: BD, "&.Mui-checked": { color: T.accent } }} />} label={<Typography sx={{ fontSize: "0.84rem" }}>Active</Typography>} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, borderTop: `1px solid ${BD}`, bgcolor: "#f9f9f9" }}>
          <Btn outline onClick={() => setFaqDialogOpen(false)}>Cancel</Btn>
          <Btn onClick={handleSaveFaq} disabled={loading} startIcon={<Save />}>{loading ? "Saving…" : "Save FAQ"}</Btn>
        </DialogActions>
      </Dialog>

      {/* Ticket log dialog */}
      <Dialog open={logOpen} onClose={() => setLogOpen(false)} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3, boxShadow: "0 24px 64px rgba(0,0,0,0.22)", overflow: "hidden" } }}>
        <DlgHeader icon={History} title={`Ticket log${selectedSub ? ` · #${String(selectedSub.id).padStart(4, "0")}` : ""}`} onClose={() => setLogOpen(false)} />
        <DialogContent sx={{ p: 0, maxHeight: 460 }}>
          {logLoading ? (
            <Box sx={{ display: "flex", justifyContent: "center", py: 5 }}>
              <Box sx={{ width: 24, height: 24, border: `2px solid ${alpha(T.accent, 0.15)}`, borderTopColor: T.accent, borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />
            </Box>
          ) : logRows.length === 0 ? (
            <Typography sx={{ py: 5, textAlign: "center", color: MUTED, fontSize: "0.84rem" }}>No activity recorded yet.</Typography>
          ) : logRows.map(row => (
            <Box key={row.id} sx={{ px: 3, py: 1.75, borderBottom: `1px solid ${alpha(T.accent, 0.07)}` }}>
              <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, alignItems: "baseline" }}>
                <Typography sx={{ fontSize: "0.84rem", fontWeight: 600, color: TXT }}>{row.action}</Typography>
                <Typography sx={{ flexShrink: 0, fontFamily: "'JetBrains Mono', monospace", fontSize: "0.66rem", color: T.faint }}>{new Date(row.timestamp).toLocaleString()}</Typography>
              </Box>
              <Typography sx={{ fontSize: "0.74rem", color: MUTED, mt: "2px" }}>by {row.actor}</Typography>
              {row.changes.map((c, i) => (
                <Typography key={i} sx={{ fontSize: "0.74rem", color: TXT, mt: "4px" }}>
                  {c.label}: <Box component="span" sx={{ color: MUTED }}>{c.old ? (STATUS_LABELS[c.old] || c.old) : "—"}</Box> → <Box component="span" sx={{ fontWeight: 600 }}>{c.new ? (STATUS_LABELS[c.new] || c.new) : "—"}</Box>
                </Typography>
              ))}
            </Box>
          ))}
        </DialogContent>
      </Dialog>

      {/* Forward ticket dialog */}
      <Dialog open={forwardOpen} onClose={() => setForwardOpen(false)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3, boxShadow: "0 24px 64px rgba(0,0,0,0.22)", overflow: "hidden" } }}>
        <DlgHeader icon={Send} title="Forward ticket" onClose={() => setForwardOpen(false)} />
        <DialogContent sx={{ pt: 3, px: 3 }}>
          <Box sx={{ mb: 2.5 }}>
            <FL req>Forward to</FL>
            <FormControl fullWidth size="small">
              <Select displayEmpty value={forwardTo} onChange={e => setForwardTo(e.target.value)} sx={selectSx}
                renderValue={v => v ? (forwardAdmins.find(a => a.employeeNumber === v)?.name || v) : <Box component="span" sx={{ color: MUTED }}>Select an admin…</Box>}>
                {forwardAdmins.map(a => (
                  <MenuItem key={a.employeeNumber} value={a.employeeNumber}>
                    {a.name}<Box component="span" sx={{ ml: 1, fontSize: "0.7rem", color: MUTED, textTransform: "capitalize" }}>{a.role}</Box>
                  </MenuItem>
                ))}
                {forwardAdmins.length === 0 && <MenuItem disabled>No other admins found</MenuItem>}
              </Select>
            </FormControl>
          </Box>
          <Box>
            <FL>Note (optional)</FL>
            <FieldInput fullWidth multiline rows={3} value={forwardNote} onChange={e => setForwardNote(e.target.value)} placeholder="Add context for the admin receiving this ticket…" />
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, borderTop: `1px solid ${BD}`, bgcolor: "#f9f9f9" }}>
          <Btn outline onClick={() => setForwardOpen(false)}>Cancel</Btn>
          <Btn onClick={handleForward} disabled={loading || !forwardTo} startIcon={<Send />}>{loading ? "Forwarding…" : "Forward"}</Btn>
        </DialogActions>
      </Dialog>

      {/* Policy Dialog */}
      <Dialog open={policyDialogOpen} onClose={() => setPolicyDialogOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3, boxShadow: "0 24px 64px rgba(0,0,0,0.22)", overflow: "hidden" } }}>
        <DlgHeader icon={Policy} title={editingPolicy ? "Edit Policy" : "New Policy"} onClose={() => setPolicyDialogOpen(false)} />
        <DialogContent sx={{ pt: 3, px: 3 }}>
          <Box sx={{ mb: 2.5 }}><FL req>Title</FL><FieldInput fullWidth size="small" value={policyForm.title} onChange={e => setPolicyForm(p => ({ ...p, title: e.target.value }))} /></Box>
          <Box sx={{ mb: 2.5 }}><FL req>Content (HTML — version auto-generated)</FL><FieldInput fullWidth multiline rows={9} value={policyForm.content} onChange={e => setPolicyForm(p => ({ ...p, content: e.target.value }))} /></Box>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6}>
              <FL>Category</FL>
              <FormControl fullWidth size="small">
                <Select value={policyForm.category} onChange={e => setPolicyForm(p => ({ ...p, category: e.target.value }))} sx={selectSx}>
                  {[["privacy","Privacy Policy"],["terms","Terms of Service"],["data","Data Protection"],["security","Security Policy"],["general","General Policy"],["other","Other"]].map(([v,l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
                </Select>
              </FormControl>
            </Grid>
            <Grid item xs={12} sm={6}><FL>Display Order</FL><FieldInput fullWidth size="small" type="number" value={policyForm.display_order} onChange={e => setPolicyForm(p => ({ ...p, display_order: e.target.value }))} inputProps={{ min: 0 }} /></Grid>
          </Grid>
          <FormControlLabel sx={{ mt: 1.5 }} control={<Checkbox checked={policyForm.is_active} onChange={e => setPolicyForm(p => ({ ...p, is_active: e.target.checked }))} size="small" sx={{ color: BD, "&.Mui-checked": { color: T.accent } }} />} label={<Typography sx={{ fontSize: "0.84rem" }}>Active</Typography>} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1, borderTop: `1px solid ${BD}`, bgcolor: "#f9f9f9" }}>
          <Btn outline onClick={() => setPolicyDialogOpen(false)}>Cancel</Btn>
          <Btn onClick={handleSavePolicy} disabled={loading} startIcon={<Save />}>{loading ? "Saving…" : "Save Policy"}</Btn>
        </DialogActions>
      </Dialog>

      {/* Logout overlay */}
      {logoutOpen && (
        <Box sx={{ position: "fixed", inset: 0, bgcolor: "#0f172a", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 3 }}>
          <Box sx={{ width: 56, height: 56, border: "2px solid rgba(255,255,255,0.1)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 1s linear infinite" }} />
          <Typography sx={{ fontSize: "0.78rem", fontWeight: 500, color: "rgba(255,255,255,0.4)", letterSpacing: "0.12em", textTransform: "uppercase", animation: "logout-fade 1.5s ease-in-out infinite" }}>Signing out…</Typography>
        </Box>
      )}

      {/* Errors: bottom-right toast like the other modules */}
      <Snackbar open={!!errMsg} autoHideDuration={6000} anchorOrigin={{ vertical: "bottom", horizontal: "right" }} onClose={(e, reason) => { if (reason !== "clickaway") setErrMsg(""); }}>
        <Alert severity="error" variant="filled" onClose={() => setErrMsg("")} sx={{ width: "100%" }}>{errMsg}</Alert>
      </Snackbar>

      {/* Toast: same Snackbar as the other modules, gone after 4 seconds */}
      <Snackbar open={toast.open} autoHideDuration={4000} onClose={(e, reason) => { if (reason !== "clickaway") setToast((p) => ({ ...p, open: false })); }}>
        <Alert severity={toast.severity === "error" ? "error" : "success"} variant="filled" onClose={() => setToast((p) => ({ ...p, open: false }))} sx={{ width: "100%" }}>
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default Settings;