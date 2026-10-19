import API_BASE_URL from "../apiConfig";
import { isStillShowing } from "../utils/carouselVisibility";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import axios from "axios";
import {
Button,
TextField,
Box,
Typography,
Alert,
Card,
Fade,
CircularProgress,
Tooltip,
IconButton,
styled,
alpha,
InputAdornment,
Snackbar,
Menu,
MenuItem,
Select,
FormControl,
Switch,
Checkbox,
Collapse,
LinearProgress,
Popover,
Dialog,
Tabs,
Tab,
} from "@mui/material";
import {
Add as AddIcon,
Search as SearchIcon,
Close as CloseIcon,
Image as ImageIcon,
Refresh,
CheckCircle,
Info,
Event as EventIcon,
Block as BlockIcon,
AdminPanelSettings as HrIcon,
AccessTime as FlexiIcon,
Announcement as AnnouncementIcon,
CalendarToday,
ChevronLeft,
ChevronRight,
EditOutlined,
DeleteOutline,
Notes as NotesIcon,
ExpandMore,
LightbulbOutlined,
Title as TitleIcon,
} from "@mui/icons-material";
import usePageAccess from "../hooks/usePageAccess";
import AccessDenied from "./AccessDenied";
import { BRANCHES, branchLabel } from "../constants/branches";
import { formatSuspensionEffectiveTime } from "../utils/dtrFormatHelpers";
import CwsScopeCheckboxes from "./shared/CwsScopeCheckboxes";
import RichTextEditor, { RichTextView } from "./shared/RichTextEditor";
import { richTextToPlain } from "../utils/richText";
import { EVENT_TYPE_COLORS } from "../constants/eventTypeColors";
import {
  CWS_DEFAULT_HOLIDAY_SCOPE,
  serializeCwsScope,
  parseCwsScope,
  cwsScopeLabel,
} from "../utils/compressedWeekAdjustment";
import {
  MonthGrid,
  MiniCalendar,
  parseYmd,
  toYmd,
  todayYmd,
  diffDays,
  ymd,
} from "./AnnouncementCalendar";

// ─── Theme tokens ───────────────────────────────────────────────────────────
const T = {
accent: "#6d2323",
accentDark: "#5a1d1d",
accentMid: "#8B4545",
accentFaint: "rgba(109,35,35,0.06)",
accentBorder: "rgba(109,35,35,0.14)",
accentHover: "rgba(109,35,35,0.10)",
rowOdd: "rgba(109,35,35,0.025)",
rowHover: "rgba(109,35,35,0.055)",
text: "#1a1a1a",
muted: "#6b6b6b",
faint: "#a0a0a0",
surface: "#ffffff",
divider: "rgba(0,0,0,0.08)",
};

// ─── Shimmer keyframes ──────────────────────────────────────────────────────
const shimmerKf = `
@keyframes shimmer {
0%   { background-position: -800px 0; }
100% { background-position:  800px 0; }
}
@keyframes blink {
0%, 100% { opacity: 1; }
50%       { opacity: 0.55; }
}`;

// ─── Shimmer bone ───────────────────────────────────────────────────────────
const Bone = ({ w = "100%", h = 14, r = 6, sx = {} }) => (
<Box
  sx={{
    width: w,
    height: h,
    borderRadius: r,
    background:
      "linear-gradient(90deg,rgba(109,35,35,0.07) 25%,rgba(109,35,35,0.14) 50%,rgba(109,35,35,0.07) 75%)",
    backgroundSize: "800px 100%",
    animation: "shimmer 1.6s infinite linear",
    flexShrink: 0,
    ...sx,
  }}
/>
);

// Same page frame as the live page (full-bleed, centered under the app bar).
const pageFrameSx = {
  py: { xs: 1, md: 2 },
  mt: { xs: 0, md: -2 },
  mb: { xs: 1, md: 2 },
  width: "100vw",
  maxWidth: "100%",
  position: "relative",
  left: "63%",
  transform: "translateX(-61%)",
  px: { xs: 2, sm: 3, md: 6 },
};
const BODY_HEIGHT = { xs: "auto", lg: "calc(100vh - 250px)" };
const SIDEBAR_W = 236;
const SCHEDULE_W = 300;

// ─── Wireframe skeleton ─────────────────────────────────────────────────────
const AnnouncementWireframe = () => (
<>
  <style>{shimmerKf}</style>
  <Box sx={pageFrameSx}>
    <Box
      sx={{
        mb: 2,
        borderRadius: 3,
        overflow: "hidden",
        border: `1px solid ${T.accentBorder}`,
        animation: "blink 2s ease-in-out infinite",
      }}
    >
      <Box
        sx={{
          px: 4,
          py: 3,
          background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)",
          display: "flex",
          alignItems: "center",
          gap: 2.5,
        }}
      >
        <Box sx={{ width: 32, height: 32, borderRadius: "50%", bgcolor: "rgba(109,35,35,0.12)" }} />
        <Box>
          <Bone w={240} h={18} sx={{ mb: 1 }} />
          <Bone w={340} h={11} />
        </Box>
      </Box>
    </Box>
    <Box sx={{ display: "flex", gap: 2, height: { xs: 600, md: "calc(100vh - 250px)" } }}>
      <Box
        sx={{
          width: SIDEBAR_W,
          flexShrink: 0,
          display: { xs: "none", lg: "flex" },
          flexDirection: "column",
          gap: 2,
          p: 2,
          borderRadius: 3,
          border: `1px solid ${T.accentBorder}`,
          bgcolor: "#fff",
          animation: "blink 2s ease-in-out infinite",
        }}
      >
        <Bone w={130} h={40} r={20} />
        <Bone h={170} r={10} />
        {[0, 1, 2].map((i) => (
          <Bone key={i} w={160} h={14} />
        ))}
      </Box>
      <Box
        sx={{
          flex: 1,
          borderRadius: 3,
          border: `1px solid ${T.accentBorder}`,
          bgcolor: "#fff",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          animation: "blink 2s ease-in-out 0.1s infinite",
        }}
      >
        <Box sx={{ px: 2, py: 1.5, display: "flex", gap: 1.5, borderBottom: `1px solid ${T.divider}` }}>
          <Bone w={64} h={30} r={16} />
          <Bone w={160} h={24} />
        </Box>
        <Box sx={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gridAutoRows: "1fr" }}>
          {Array.from({ length: 35 }).map((_, i) => (
            <Box key={i} sx={{ borderRight: `1px solid ${T.divider}`, borderBottom: `1px solid ${T.divider}`, p: 1 }}>
              <Bone w={18} h={10} sx={{ mx: "auto", mb: 1 }} />
              {i % 4 === 1 && <Bone h={14} r={4} />}
            </Box>
          ))}
        </Box>
      </Box>
      <Box
        sx={{
          width: SCHEDULE_W,
          flexShrink: 0,
          display: { xs: "none", lg: "flex" },
          flexDirection: "column",
          gap: 1.25,
          p: 2,
          borderRadius: 3,
          border: `1px solid ${T.accentBorder}`,
          bgcolor: "#fff",
          animation: "blink 2s ease-in-out 0.2s infinite",
        }}
      >
        <Bone w={90} h={16} sx={{ mb: 1 }} />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Box key={i} sx={{ display: "flex", gap: 1 }}>
            <Bone w={30} h={30} r={15} />
            <Bone h={38} r={8} />
          </Box>
        ))}
      </Box>
    </Box>
  </Box>
</>
);

// ─── Auth helpers ───────────────────────────────────────────────────────────
const getAuthHeaders = () => {
const token = localStorage.getItem("token");
return { headers: { Authorization: `Bearer ${token}` } };
};

// ─── System Settings Hook ───────────────────────────────────────────────────
const useSystemSettings = () => {
const [settings, setSettings] = useState({
  primaryColor: "#894444",
  secondaryColor: "#6d2323",
  accentColor: "#FEF9E1",
  textColor: "#FFFFFF",
  textPrimaryColor: "#6D2323",
  textSecondaryColor: "#FEF9E1",
  hoverColor: "#6D2323",
  backgroundColor: "#FFFFFF",
});
useEffect(() => {
  const stored = localStorage.getItem("systemSettings");
  if (stored) {
    try {
      const p = JSON.parse(stored);
      if (p && typeof p === "object") setSettings(p);
    } catch (e) {
      console.error(e);
    }
  }
  const fetchSettings = async () => {
    try {
      const url = API_BASE_URL.includes("/api")
        ? `${API_BASE_URL}/system-settings`
        : `${API_BASE_URL}/api/system-settings`;
      const r = await axios.get(url, getAuthHeaders());
      if (r.data && typeof r.data === "object") {
        setSettings(r.data);
        localStorage.setItem("systemSettings", JSON.stringify(r.data));
      }
    } catch (e) {
      console.error(e);
    }
  };
  fetchSettings();
}, []);
return settings;
};

// ─── Styled components ──────────────────────────────────────────────────────
const SectionCard = styled(Card)({
borderRadius: 12,
boxShadow: "0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)",
border: "0.5px solid rgba(0,0,0,0.09)",
overflow: "hidden",
background: "#fff",
});

const FieldInput = styled(TextField)({
"& .MuiOutlinedInput-root": {
  borderRadius: 8,
  fontSize: "0.875rem",
  backgroundColor: "#fff",
  "& fieldset": { borderColor: T.accentBorder },
  "&:hover fieldset": { borderColor: T.accent },
  "&.Mui-focused fieldset": { borderColor: T.accent, borderWidth: 1.5 },
},
"& .MuiInputLabel-root.Mui-focused": { color: T.accent },
});

/** Big borderless "Add title" input, Google-Calendar style. */
const TitleInput = styled(TextField)({
"& .MuiInput-root": { fontSize: "1.2rem", fontWeight: 600, color: T.text },
"& .MuiInput-underline:before": { borderBottomColor: T.divider },
"& .MuiInput-underline:hover:not(.Mui-disabled):before": { borderBottomColor: T.accentBorder },
"& .MuiInput-underline:after": { borderBottomColor: T.accent },
});

const scrollbarSx = {
"&::-webkit-scrollbar": { width: 4 },
"&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 },
"&::-webkit-scrollbar-track": { bgcolor: "transparent" },
};

const selectSx = {
borderRadius: "8px",
fontSize: "0.82rem",
bgcolor: "#fff",
"& .MuiOutlinedInput-notchedOutline": { borderColor: T.accentBorder },
"&:hover .MuiOutlinedInput-notchedOutline": { borderColor: T.accent },
"&.Mui-focused .MuiOutlinedInput-notchedOutline": {
  borderColor: T.accent,
  borderWidth: "1.5px",
},
};

const compactSelectSx = {
...selectSx,
fontSize: "0.76rem",
"& .MuiSelect-select": { py: "5px !important", fontSize: "0.76rem" },
};

const FormSectionLabel = ({ icon: Icon, children }) => (
<Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.75 }}>
  <Icon sx={{ fontSize: 10, color: alpha(T.accent, 0.45) }} />
  <Typography
    sx={{
      fontSize: "0.62rem",
      fontWeight: 700,
      letterSpacing: "0.09em",
      textTransform: "uppercase",
      color: alpha(T.accent, 0.45),
    }}
  >
    {children}
  </Typography>
</Box>
);

// ─── Time / date helpers ────────────────────────────────────────────────────
const toTimeInput = (val) => {
if (!val) return "";
return String(val).slice(0, 5);
};

/** "13:00:00" → "1pm", "13:30" → "1:30pm" (calendar bar prefix). */
const shortTime = (t) => {
  if (!t) return "";
  const [h, m] = String(t).split(":").map(Number);
  if (Number.isNaN(h)) return "";
  const ap = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, "0")}${ap}` : `${h12}${ap}`;
};

const fmtDay = (s, opts) => parseYmd(s)?.toLocaleDateString("en-US", opts) || "";

/** Short range for lists and toasts: "Oct 9, 2026" / "Oct 9 – 11, 2026". */
const fmtRange = (start, end) => {
  if (!start) return "—";
  if (!end || end === start) return fmtDay(start, { month: "short", day: "numeric", year: "numeric" });
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  if (sameMonth) return `${fmtDay(start, { month: "short", day: "numeric" })} – ${parseYmd(end).getDate()}, ${start.slice(0, 4)}`;
  if (sameYear) return `${fmtDay(start, { month: "short", day: "numeric" })} – ${fmtDay(end, { month: "short", day: "numeric", year: "numeric" })}`;
  return `${fmtDay(start, { month: "short", day: "numeric", year: "numeric" })} – ${fmtDay(end, { month: "short", day: "numeric", year: "numeric" })}`;
};

/** Long range for the event card: "Friday, October 9" / "October 9 – 11, 2026". */
const fmtLongRange = (start, end) => {
  if (!start) return "—";
  if (!end || end === start) return fmtDay(start, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  return `${fmtDay(start, { weekday: "short", month: "long", day: "numeric" })} – ${fmtDay(end, { weekday: "short", month: "long", day: "numeric", year: "numeric" })}`;
};

const firstOfMonth = (s) => {
  const d = parseYmd(s);
  return ymd(new Date(d.getFullYear(), d.getMonth(), 1));
};

// ─── Flexi Schedule Section ─────────────────────────────────────────────────
const FlexiScheduleSection = ({ values, onChange }) => (
<Box
  sx={{
    mt: 1,
    p: 2,
    borderRadius: 2,
    border: `1.5px dashed ${alpha(T.accent, 0.3)}`,
    bgcolor: T.accentFaint,
  }}
>
  <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1.5 }}>
    <FlexiIcon sx={{ fontSize: 16, color: T.accent }} />
    <Typography
      sx={{ fontSize: "0.78rem", fontWeight: 700, color: T.accent }}
    >
      Flexible Schedule Settings
    </Typography>
  </Box>
  <Box sx={{ display: "flex", gap: 2 }}>
    <FieldInput
      fullWidth
      size="small"
      label="Grace Period (hours)"
      type="number"
      inputProps={{ min: 0.5, max: 8, step: 0.5 }}
      value={values.flexi_hours ?? 2}
      onChange={(e) => onChange("flexi_hours", e.target.value)}
    />
    <FieldInput
      fullWidth
      size="small"
      label="Override Cut-off Time (optional)"
      type="time"
      value={toTimeInput(values.flexi_custom_time)}
      onChange={(e) => onChange("flexi_custom_time", e.target.value)}
      InputLabelProps={{ shrink: true }}
    />
  </Box>
  <Typography
    sx={{
      fontSize: "0.68rem",
      color: alpha(T.accent, 0.65),
      mt: 1,
      display: "block",
      lineHeight: 1.5,
    }}
  >
    Example: Official time 7:00 AM + 2 hrs grace → employees must clock in by{" "}
    <strong>9:00 AM</strong> with no deduction.
  </Typography>
</Box>
);

// ─── Detail chips ───────────────────────────────────────────────────────────
// Neutral chips for plain facts (scope, branch, partial time); colored chips
// only for flags that change behavior (8-hr week, HR Only, Flexi).
const DetailChip = ({ label, color, icon, title }) => (
  <Tooltip title={title || ""} disableHoverListener={!title} arrow>
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.4,
        px: 0.9,
        py: 0.2,
        borderRadius: "6px",
        fontFamily: (t) => t.typography.fontFamily,
        fontSize: "0.66rem",
        fontWeight: 600,
        whiteSpace: "nowrap",
        color: color || T.muted,
        bgcolor: color ? alpha(color, 0.1) : "rgba(0,0,0,0.045)",
      }}
    >
      {icon}
      {label}
    </Box>
  </Tooltip>
);

const isTruthyFlag = (v) => v === true || v === 1 || v === "1";

const FlagBadges = ({ item }) => {
  const chips = [];
  if (item.isSuspension) {
    chips.push(
      <DetailChip
        key="scope"
        label={
          item.personnel_scope === "academic"
            ? "Academic"
            : item.personnel_scope === "non_teaching"
              ? "Non-Teaching"
              : "All personnel"
        }
      />,
    );
    chips.push(
      <DetailChip
        key="kind"
        label={
          item.suspension_type === "partial_day"
            ? `From ${formatSuspensionEffectiveTime(item.effective_time) || "—"}`
            : "Whole day"
        }
      />,
    );
  }
  if (item.isHoliday && item.holiday_type === "partial_day" && item.effective_time) {
    chips.push(
      <DetailChip
        key="hol-kind"
        label={`From ${formatSuspensionEffectiveTime(item.effective_time)}`}
      />,
    );
  }
  if (item.isSuspension || item.isHoliday) {
    chips.push(<DetailChip key="branch" label={branchLabel(item.branch)} />);
    if (parseCwsScope(item.cws_scope).length) {
      chips.push(
        <DetailChip
          key="cws"
          label="8-hr week"
          color="#b45309"
          title={`Compressed week: ${cwsScopeLabel(item.cws_scope)}`}
        />,
      );
    }
  }
  if (isTruthyFlag(item.hr_only)) {
    chips.push(
      <DetailChip
        key="hr"
        label="HR Only"
        color="#1565c0"
        icon={<HrIcon sx={{ fontSize: 10 }} />}
        title="Visible to HR staff only"
      />,
    );
  }
  if (isTruthyFlag(item.is_flexi)) {
    chips.push(
      <DetailChip
        key="flexi"
        label={
          item.flexi_custom_time
            ? `Flexi ≤ ${toTimeInput(item.flexi_custom_time)}`
            : `Flexi +${item.flexi_hours ?? 2}h`
        }
        color="#2e7d32"
        icon={<FlexiIcon sx={{ fontSize: 10 }} />}
        title="Grace period for Non-Teaching"
      />,
    );
  }
  if (!chips.length) {
    return <Typography sx={{ fontSize: "0.72rem", color: T.faint }}>—</Typography>;
  }
  return <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>{chips}</Box>;
};

// ─── Type config ────────────────────────────────────────────────────────────
const TYPE_CONFIG = {
  announcement: { label: "Announcement", plural: "Announcements", color: EVENT_TYPE_COLORS.announcement, Icon: AnnouncementIcon },
  suspension: { label: "Suspension", plural: "Suspensions", color: EVENT_TYPE_COLORS.suspension, Icon: BlockIcon },
  holiday: { label: "Holiday", plural: "Holidays", color: EVENT_TYPE_COLORS.holiday, Icon: EventIcon },
};
const TYPE_KEYS = ["announcement", "suspension", "holiday"];

const ENDPOINT = {
  announcement: `${API_BASE_URL}/api/announcements`,
  suspension: `${API_BASE_URL}/api/suspensions`,
  holiday: `${API_BASE_URL}/holiday`,
};

// ─── Records ────────────────────────────────────────────────────────────────
/** Dates from the three APIs → one shape with local "YYYY-MM-DD" start/end. */
const withRange = (row) => {
  const start = toYmd(row.date_start || row.date);
  let end = toYmd(row.date_end || row.date) || start;
  if (end < start) end = start;
  return { start, end };
};

const normalizeRecords = (anns, hols, susps) => [
  ...hols.map((h) => ({
    id: `holiday-${h.id}`,
    _rawId: h.id,
    type: "holiday",
    isHoliday: true,
    title: h.title || h.description || "",
    about: h.about || "",
    ...withRange(h),
    image: h.image || null,
    status: h.status || "Active",
    branch: h.branch ?? null,
    cws_scope: h.cws_scope ?? null,
    holiday_type: h.holiday_type || "whole_day",
    effective_time: h.effective_time || null,
  })),
  ...susps.map((s) => ({
    id: `suspension-${s.id}`,
    _rawId: s.id,
    type: "suspension",
    isSuspension: true,
    title: s.title || "",
    about: s.about || "",
    reason: s.reason || "",
    ...withRange(s),
    image: s.image || null,
    personnel_scope: s.personnel_scope || "all",
    suspension_type: s.suspension_type || "whole_day",
    effective_time: s.effective_time || null,
    branch: s.branch ?? null,
    cws_scope: s.cws_scope ?? null,
  })),
  ...anns.map((a) => ({
    id: `announcement-${a.id}`,
    _rawId: a.id,
    type: "announcement",
    title: a.title || "",
    about: a.about || "",
    ...withRange(a),
    image: a.image || null,
    hr_only: a.hr_only,
    is_flexi: a.is_flexi,
    flexi_hours: a.flexi_hours,
    flexi_custom_time: a.flexi_custom_time,
  })),
];

const isEnded = (item) => {
  if (item.type === "holiday" && (item.status || "").toLowerCase() === "inactive") return true;
  // "Active" = still on the slideshows (end date + 7 days).
  return !isStillShowing(item.end);
};

const isPartial = (item) =>
  (item.type === "suspension" && item.suspension_type === "partial_day") ||
  (item.type === "holiday" && item.holiday_type === "partial_day");

// ─── Form model (one shape for all three types) ─────────────────────────────
const emptyForm = {
  title: "",
  about: "",
  date_start: "",
  date_end: "",
  image: null,
  // announcement
  hr_only: false,
  is_flexi: false,
  flexi_hours: 2,
  flexi_custom_time: "",
  // suspension
  reason: "",
  personnel_scope: "all",
  suspension_type: "whole_day",
  // suspension + holiday
  branch: "all",
  // Compressed week is opt-in (holiday default comes from CWS_DEFAULT_HOLIDAY_SCOPE).
  cws_scope: [],
  effective_time: "",
  // holiday
  status: "Active",
  holiday_type: "whole_day",
};

const newForm = (type, overrides = {}) => ({
  ...emptyForm,
  cws_scope: type === "holiday" ? [...CWS_DEFAULT_HOLIDAY_SCOPE] : [],
  ...overrides,
});

const itemToForm = (item) => ({
  ...emptyForm,
  title: item.title || "",
  about: item.about || "",
  date_start: item.start,
  date_end: item.end,
  image: item.image || null,
  hr_only: isTruthyFlag(item.hr_only),
  is_flexi: isTruthyFlag(item.is_flexi),
  flexi_hours: item.flexi_hours ?? 2,
  flexi_custom_time: toTimeInput(item.flexi_custom_time),
  reason: item.reason || "",
  personnel_scope: item.personnel_scope || "all",
  suspension_type: item.suspension_type || "whole_day",
  branch: item.branch === null || item.branch === undefined ? "all" : String(item.branch),
  cws_scope: parseCwsScope(item.cws_scope),
  effective_time: toTimeInput(item.effective_time),
  status: item.status || "Active",
  holiday_type: item.holiday_type || "whole_day",
});

const validateForm = (type, src) => {
  if (!src.title?.trim()) return "Please add a title.";
  if (!src.date_start || !src.date_end) return "Please pick the start and end dates.";
  if (src.date_end < src.date_start) return "End date can't be before the start date.";
  if (type === "announcement" && !richTextToPlain(src.about).trim()) return "Please add a description for the announcement.";
  if (type === "suspension" && src.suspension_type === "partial_day" && !src.effective_time)
    return "Effective time is required for a partial-day suspension.";
  if (type === "holiday" && src.holiday_type === "partial_day" && !src.effective_time)
    return "Effective time is required for a partial-day holiday.";
  return null;
};

const branchValue = (b) => (b === "all" || b === "" || b == null ? "all" : String(b));

const formDataFor = (type, src) => {
  const fd = new FormData();
  fd.append("title", src.title.trim());
  fd.append("about", src.about || "");
  fd.append("date_start", src.date_start);
  fd.append("date_end", src.date_end);
  if (type === "announcement") {
    fd.append("hr_only", src.hr_only ? "true" : "false");
    fd.append("is_flexi", src.is_flexi ? "true" : "false");
    if (src.is_flexi) {
      fd.append("flexi_hours", src.flexi_hours ?? 2);
      if (src.flexi_custom_time) fd.append("flexi_custom_time", src.flexi_custom_time);
    }
  } else {
    fd.append("branch", branchValue(src.branch));
    fd.append("cws_scope", serializeCwsScope(src.cws_scope));
  }
  if (type === "suspension") {
    fd.append("reason", src.reason || "");
    fd.append("personnel_scope", src.personnel_scope || "all");
    fd.append("suspension_type", src.suspension_type || "whole_day");
    fd.append("effective_time", src.suspension_type === "partial_day" ? src.effective_time || "" : "");
  }
  if (type === "holiday") {
    fd.append("status", src.status || "Active");
    fd.append("holiday_type", src.holiday_type || "whole_day");
    fd.append("effective_time", src.holiday_type === "partial_day" ? src.effective_time || "" : "");
  }
  if (src.image instanceof File) fd.append("image", src.image);
  return fd;
};

/** POST when rawId is empty, otherwise PUT. */
const saveRecord = (type, src, rawId) =>
  axios({
    method: rawId ? "put" : "post",
    url: rawId ? `${ENDPOINT[type]}/${rawId}` : ENDPOINT[type],
    data: formDataFor(type, src),
    headers: { "Content-Type": "multipart/form-data", ...getAuthHeaders().headers },
  });

const getImageUrl = (image) => {
  if (!image) return "";
  if (image instanceof File) return URL.createObjectURL(image);
  if (typeof image === "string") {
    if (image.startsWith("http")) return image;
    if (image.startsWith("/uploads")) return `${API_BASE_URL}${image}`;
  }
  return image;
};

// ─── Small pieces ───────────────────────────────────────────────────────────

/** Row with a leading icon column, like the Google Calendar event card. */
const IconRow = ({ icon, children, sx }) => (
  <Box sx={{ display: "flex", gap: 1.75, alignItems: "flex-start", ...sx }}>
    <Box sx={{ width: 20, display: "flex", justifyContent: "center", pt: 0.25, flexShrink: 0, color: T.muted }}>
      {icon}
    </Box>
    <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
  </Box>
);

const StatusPill = ({ ended }) => (
  <Box
    component="span"
    sx={{
      display: "inline-flex",
      alignItems: "center",
      gap: 0.6,
      width: "fit-content",
      px: 1,
      py: 0.3,
      borderRadius: 999,
      // Also used inside popovers (rendered in <body>), which don't inherit the app font.
      fontFamily: (t) => t.typography.fontFamily,
      fontSize: "0.7rem",
      fontWeight: 700,
      color: ended ? "#757575" : "#2e7d32",
      bgcolor: ended ? "rgba(0,0,0,0.05)" : alpha("#4caf50", 0.12),
    }}
  >
    <Box
      component="span"
      sx={{
        width: 6,
        height: 6,
        borderRadius: "50%",
        bgcolor: ended ? "#bdbdbd" : "#4caf50",
        boxShadow: ended ? "none" : `0 0 0 3px ${alpha("#4caf50", 0.2)}`,
      }}
    />
    {ended ? "Ended" : "Active"}
  </Box>
);

const popoverPaperSx = {
  borderRadius: "14px",
  boxShadow: "0 24px 38px 3px rgba(0,0,0,0.14), 0 9px 46px 8px rgba(0,0,0,0.12), 0 11px 15px -7px rgba(0,0,0,0.2)",
};

/** "All day" / "From 1:00 PM" / "Oct 9 – 11, 2026" for the schedule list. */
const scheduleWhen = (item) => {
  if (item.start !== item.end) return fmtRange(item.start, item.end);
  if (isPartial(item) && item.effective_time) return `From ${formatSuspensionEffectiveTime(item.effective_time)}`;
  return "All day";
};

// ─── Main Component ─────────────────────────────────────────────────────────
const AnnouncementForm = () => {
useSystemSettings();
const { hasAccess, loading: accessLoading } = usePageAccess("announcement");

// ── Data state ────────────────────────────────────────────────────────────
const [records, setRecords] = useState([]);
const [loading, setLoading] = useState(false);
const [saving, setSaving] = useState(false);
const [pageLoading, setPageLoading] = useState(true);

// ── Calendar state ────────────────────────────────────────────────────────
const [anchor, setAnchor] = useState(() => firstOfMonth(todayYmd()));
const [pickedDay, setPickedDay] = useState(todayYmd());
const [visibleTypes, setVisibleTypes] = useState({ announcement: true, suspension: true, holiday: true });
const [searchQuery, setSearchQuery] = useState("");
const [listMode, setListMode] = useState("month"); // month | active | all

// ── Popovers ─────────────────────────────────────────────────────────────
const [detail, setDetail] = useState(null); // { id, x, y }
const [confirmDelete, setConfirmDelete] = useState(false);
const [moreDay, setMoreDay] = useState(null); // { date, x, y }
const [editor, setEditor] = useState(null); // { mode, type, rawId, id, originalImage, x, y }
const [form, setForm] = useState(emptyForm);
const [createMenu, setCreateMenu] = useState(null); // { start, end, x, y } while picking a type
const createBtnRef = useRef(null);

const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "error" });
const showSnackbar = (msg, sev = "error") => setSnackbar({ open: true, message: msg, severity: sev });

useEffect(() => {
  if (!accessLoading) setPageLoading(false);
}, [accessLoading]);

// ── Fetch ─────────────────────────────────────────────────────────────────
const fetchAll = useCallback(async () => {
  setLoading(true);
  try {
    const [annRes, holRes, suspRes] = await Promise.all([
      axios.get(ENDPOINT.announcement, getAuthHeaders()),
      axios.get(ENDPOINT.holiday, getAuthHeaders()),
      axios.get(ENDPOINT.suspension, getAuthHeaders()),
    ]);
    const arr = (r) => (Array.isArray(r.data) ? r.data : []);
    setRecords(normalizeRecords(arr(annRes), arr(holRes), arr(suspRes)));
  } catch (err) {
    console.error("Failed to fetch announcements / holidays / suspensions:", err);
  } finally {
    setLoading(false);
  }
}, []);

useEffect(() => {
  fetchAll();
}, [fetchAll]);

// ── Derived lists ─────────────────────────────────────────────────────────
const today = todayYmd();
const monthEnd = useMemo(() => {
  const d = parseYmd(anchor);
  return ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}, [anchor]);

const typeCounts = useMemo(() => {
  const c = { announcement: 0, suspension: 0, holiday: 0 };
  records.forEach((r) => (c[r.type] += 1));
  return c;
}, [records]);

const matchesSearch = useCallback(
  (i) => {
    const q = searchQuery.trim().toLowerCase();
    return !q || (i.title || "").toLowerCase().includes(q) || richTextToPlain(i.about).toLowerCase().includes(q);
  },
  [searchQuery],
);

const visibleRecords = useMemo(
  () => records.filter((i) => visibleTypes[i.type] && matchesSearch(i) && i.start),
  [records, visibleTypes, matchesSearch],
);

const scheduleItems = useMemo(() => {
  let f = visibleRecords;
  if (listMode === "month") f = f.filter((i) => i.start <= monthEnd && i.end >= anchor);
  else if (listMode === "active") f = f.filter((i) => !isEnded(i));
  const sorted = [...f].sort(
    (a, b) => a.start.localeCompare(b.start) || (a.title || "").localeCompare(b.title || ""),
  );
  // "All" reads newest first; month / active read like an agenda.
  return listMode === "all" ? sorted.reverse() : sorted;
}, [visibleRecords, listMode, anchor, monthEnd]);

const toEvent = (item) => {
  const conf = TYPE_CONFIG[item.type];
  return {
    id: item.id,
    start: item.start,
    end: item.end,
    title: item.title,
    color: conf.color,
    Icon: conf.Icon,
    timeLabel: isPartial(item) ? shortTime(item.effective_time) : "",
    faded: item.end < today,
    outlined: item.type === "holiday" && (item.status || "").toLowerCase() === "inactive",
    item,
  };
};

// While creating, the draft shows on the calendar and follows the form's dates.
const draftRange =
  editor?.mode === "create" && form.date_start
    ? { start: form.date_start, end: form.date_end && form.date_end >= form.date_start ? form.date_end : form.date_start }
    : null;

const calendarEvents = useMemo(() => {
  const evs = visibleRecords.map(toEvent);
  if (draftRange) {
    const conf = TYPE_CONFIG[editor.type];
    evs.push({
      id: "__draft",
      ...draftRange,
      title: form.title || "(No title)",
      color: conf.color,
      Icon: conf.Icon,
      draft: true,
    });
  }
  return evs;
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [visibleRecords, draftRange?.start, draftRange?.end, editor?.type, form.title, today]);

const activeCount = records.filter((i) => !isEnded(i)).length;

// Sidebar: per-type counts for the visible month, items on today, and what comes next.
const monthCounts = useMemo(() => {
  const c = { announcement: 0, suspension: 0, holiday: 0 };
  records.forEach((r) => {
    if (r.start && r.start <= monthEnd && r.end >= anchor) c[r.type] += 1;
  });
  return c;
}, [records, anchor, monthEnd]);
const todayItems = visibleRecords.filter((i) => i.start <= today && i.end >= today);
const nextUp = visibleRecords
  .filter((i) => i.start > today)
  .sort((a, b) => a.start.localeCompare(b.start))[0];
const detailItem = detail ? records.find((r) => r.id === detail.id) : null;

// ── Navigation ────────────────────────────────────────────────────────────
const shiftMonth = (n) => {
  const d = parseYmd(anchor);
  setAnchor(ymd(new Date(d.getFullYear(), d.getMonth() + n, 1)));
};
const goToday = () => {
  setAnchor(firstOfMonth(today));
  setPickedDay(today);
};
const goTo = (date) => {
  setAnchor(firstOfMonth(date));
  setPickedDay(date);
};

const anyOverlayOpen = !!(detail || moreDay || editor || createMenu);
useEffect(() => {
  const onKey = (e) => {
    if (anyOverlayOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === "t" || e.key === "T") goToday();
    else if (e.key === "ArrowLeft" || e.key === "p") shiftMonth(-1);
    else if (e.key === "ArrowRight" || e.key === "n") shiftMonth(1);
    else if (e.key === "c" || e.key === "C") openCreateMenu(pickedDay, pickedDay, menuPointBelow(createBtnRef.current));
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
});

// ── Create / edit ─────────────────────────────────────────────────────────
/** Step 1: pick Announcement / Suspension / Holiday from a dropdown. */
const openCreateMenu = (start, end, point) => {
  setDetail(null);
  setMoreDay(null);
  setCreateMenu({ start, end, ...point });
};

/** Step 2: open the form for that type in a centered modal. */
const chooseCreateType = (type) => {
  const { start, end } = createMenu;
  setCreateMenu(null);
  setEditor({ mode: "create", type });
  setForm(newForm(type, { date_start: start, date_end: end }));
};

const menuPointBelow = (el) => {
  const r = el?.getBoundingClientRect();
  return r ? { x: r.left, y: r.bottom + 6 } : { x: window.innerWidth / 2, y: window.innerHeight / 3 };
};

const openEdit = (item) => {
  setDetail(null);
  setMoreDay(null);
  setEditor({
    mode: "edit",
    type: item.type,
    rawId: item._rawId,
    id: item.id,
    originalImage: item.image,
  });
  setForm(itemToForm(item));
};

const saveEditor = async () => {
  const { type, rawId, mode } = editor;
  const err = validateForm(type, form);
  if (err) {
    showSnackbar(err);
    return;
  }
  setSaving(true);
  try {
    await saveRecord(type, form, rawId);
    setEditor(null);
    showSnackbar(`${TYPE_CONFIG[type].label} ${mode === "edit" ? "updated" : "added"}`, "success");
    fetchAll();
  } catch (e) {
    showSnackbar(`Failed to ${mode === "edit" ? "update" : "add"} ${TYPE_CONFIG[type].label.toLowerCase()}.`);
  } finally {
    setSaving(false);
  }
};

// ── Drag-to-move / resize on the calendar (optimistic) ────────────────────
const handleEventChange = async (ev, start, end) => {
  const item = ev.item;
  if (!item) return;
  const moved = end !== item.end && start !== item.start;
  setRecords((rs) => rs.map((r) => (r.id === item.id ? { ...r, start, end } : r)));
  try {
    await saveRecord(item.type, { ...itemToForm(item), date_start: start, date_end: end }, item._rawId);
    showSnackbar(`${moved ? "Moved" : "Changed"} “${item.title}” to ${fmtRange(start, end)}`, "success");
  } catch (e) {
    setRecords((rs) => rs.map((r) => (r.id === item.id ? item : r)));
    showSnackbar(`Couldn't update “${item.title}”.`);
  }
};

// ── Delete ────────────────────────────────────────────────────────────────
const deleteItem = async (item) => {
  setDetail(null);
  setEditor(null);
  setConfirmDelete(false);
  setRecords((rs) => rs.filter((r) => r.id !== item.id));
  try {
    await axios.delete(`${ENDPOINT[item.type]}/${item._rawId}`, getAuthHeaders());
    showSnackbar(`${TYPE_CONFIG[item.type].label} deleted`, "success");
  } catch (e) {
    showSnackbar(`Failed to delete ${TYPE_CONFIG[item.type].label.toLowerCase()}.`);
    fetchAll();
  }
};

const openDetail = (item, point) => {
  setConfirmDelete(false);
  setDetail({ id: item.id, x: point.x, y: point.y, side: point.side || "right" });
};

// ── Editor form fields ────────────────────────────────────────────────────
const renderFormFields = () => {
  const type = editor.type;
  const isAnn = type === "announcement";
  const isSusp = type === "suspension";
  const isHol = type === "holiday";
  const src = form;
  const setSrc = setForm;
  const set = (field) => (e) => setSrc((p) => ({ ...p, [field]: e.target.value }));
  const onImage = (e) => {
    const file = e.target.files?.[0];
    if (file) setSrc((p) => ({ ...p, image: file }));
  };
  const col = { flex: 1, minWidth: 0 };
  const row = { display: "flex", gap: 1 };

  const typeKey = isSusp ? "suspension_type" : "holiday_type";
  const partial = src[typeKey] === "partial_day";

  const appliesField = (
    <Box sx={col}>
      <FormSectionLabel icon={Info}>Applies To</FormSectionLabel>
      <FormControl fullWidth size="small">
        <Select value={src.personnel_scope || "all"} onChange={set("personnel_scope")} sx={compactSelectSx}>
          <MenuItem value="all" sx={{ fontSize: "0.82rem" }}>All Personnel</MenuItem>
          <MenuItem value="academic" sx={{ fontSize: "0.82rem" }}>Academic</MenuItem>
          <MenuItem value="non_teaching" sx={{ fontSize: "0.82rem" }}>Non-Teaching</MenuItem>
        </Select>
      </FormControl>
    </Box>
  );
  const branchField = (
    <Box sx={col}>
      <FormSectionLabel icon={Info}>Branch / Campus</FormSectionLabel>
      <FormControl fullWidth size="small">
        <Select value={src.branch ?? "all"} onChange={set("branch")} sx={compactSelectSx}>
          {BRANCHES.map((br) => (
            <MenuItem
              key={br.code === null ? "all" : String(br.code)}
              value={br.code === null ? "all" : String(br.code)}
              sx={{ fontSize: "0.82rem" }}
            >
              {br.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </Box>
  );
  const typeField = (
    <Box sx={col}>
      <FormSectionLabel icon={Info}>{isSusp ? "Suspension Type" : "Holiday Type"}</FormSectionLabel>
      <FormControl fullWidth size="small">
        <Select
          value={src[typeKey] || "whole_day"}
          onChange={(e) =>
            setSrc((p) => ({
              ...p,
              [typeKey]: e.target.value,
              // whole_day never carries an effective_time
              effective_time: e.target.value === "whole_day" ? "" : p.effective_time,
            }))
          }
          sx={compactSelectSx}
        >
          <MenuItem value="whole_day" sx={{ fontSize: "0.82rem" }}>Whole Day</MenuItem>
          <MenuItem value="partial_day" sx={{ fontSize: "0.82rem" }}>Partial Day</MenuItem>
        </Select>
      </FormControl>
    </Box>
  );
  const effectiveField = (
    <Box sx={col}>
      <FormSectionLabel icon={Info}>Effective From</FormSectionLabel>
      <FieldInput
        fullWidth
        size="small"
        type="time"
        value={src.effective_time || ""}
        onChange={set("effective_time")}
        InputLabelProps={{ shrink: true }}
      />
    </Box>
  );
  const statusField = (
    <Box sx={col}>
      <FormSectionLabel icon={Info}>Status</FormSectionLabel>
      <FormControl fullWidth size="small">
        <Select value={src.status} onChange={set("status")} sx={compactSelectSx}>
          <MenuItem value="Active" sx={{ fontSize: "0.82rem" }}>Active</MenuItem>
          <MenuItem value="Inactive" sx={{ fontSize: "0.82rem" }}>Inactive</MenuItem>
        </Select>
      </FormControl>
    </Box>
  );

  const flagCard = (field, color, title, caption) => (
    <Box
      onClick={() => setSrc((p) => ({ ...p, [field]: !p[field] }))}
      sx={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        gap: 0.3,
        px: 1,
        py: 0.85,
        borderRadius: 2,
        border: `1.5px solid ${src[field] ? color : T.accentBorder}`,
        bgcolor: src[field] ? alpha(color, 0.07) : "transparent",
        cursor: "pointer",
        transition: "all 0.15s",
        "&:hover": { bgcolor: src[field] ? alpha(color, 0.1) : T.accentFaint },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: src[field] ? color : T.text, lineHeight: 1.2 }}>
          {title}
        </Typography>
        <Switch
          size="small"
          checked={!!src[field]}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setSrc((p) => ({ ...p, [field]: e.target.checked }))}
          sx={{
            p: 0,
            ml: 0.5,
            "& .MuiSwitch-switchBase.Mui-checked": { color },
            "& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track": { bgcolor: color },
          }}
        />
      </Box>
      <Typography sx={{ fontSize: "0.62rem", color: T.muted, lineHeight: 1.3 }}>{caption}</Typography>
    </Box>
  );

  const newFile = src.image instanceof File;

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.75 }}>
      {/* Dates */}
      <IconRow icon={<CalendarToday sx={{ fontSize: 18 }} />}>
        <Box sx={{ display: "flex", gap: 1 }}>
          <FieldInput
            fullWidth
            size="small"
            label="Start"
            type="date"
            value={src.date_start}
            onChange={set("date_start")}
            InputLabelProps={{ shrink: true }}
          />
          <FieldInput
            fullWidth
            size="small"
            label="End"
            type="date"
            value={src.date_end}
            onChange={set("date_end")}
            InputLabelProps={{ shrink: true }}
          />
        </Box>
      </IconRow>

      {/* Reason (suspension only) */}
      {isSusp && (
        <IconRow icon={<BlockIcon sx={{ fontSize: 18 }} />}>
          <FieldInput
            fullWidth
            size="small"
            label="Reason / Type"
            value={src.reason}
            onChange={set("reason")}
            placeholder="e.g. Typhoon Signal No. 2"
          />
        </IconRow>
      )}

      {/* Description */}
      <IconRow icon={<NotesIcon sx={{ fontSize: 18 }} />}>
        <RichTextEditor
          value={src.about}
          onChange={(html) => setSrc((p) => ({ ...p, about: html }))}
          placeholder={isAnn ? "Add description (required)" : "Add description"}
          accent={T.accent}
        />
      </IconRow>

      {/* Suspension / holiday options */}
      {(isSusp || isHol) && (
        <IconRow icon={<Info sx={{ fontSize: 18 }} />}>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
            {isSusp ? (
              <>
                <Box sx={row}>{appliesField}{branchField}</Box>
                <Box sx={row}>
                  {typeField}
                  {partial && effectiveField}
                </Box>
              </>
            ) : (
              <>
                <Box sx={row}>{branchField}{typeField}</Box>
                <Box sx={row}>
                  {partial && effectiveField}
                  {statusField}
                </Box>
              </>
            )}
            <Box>
              <FormSectionLabel icon={Info}>
                Compressed Week (8 hours){" "}
                <Box component="span" sx={{ textTransform: "none", fontWeight: 500, letterSpacing: 0 }}>
                  (optional)
                </Box>
              </FormSectionLabel>
              <CwsScopeCheckboxes
                value={src.cws_scope}
                onChange={(next) => setSrc((p) => ({ ...p, cws_scope: next }))}
                dateStart={src.date_start}
                dateEnd={src.date_end}
                accent={T.accent}
              />
            </Box>
          </Box>
        </IconRow>
      )}

      {/* Visibility flags (announcement only) */}
      {isAnn && (
        <IconRow icon={<HrIcon sx={{ fontSize: 18 }} />}>
          <Box sx={{ display: "flex", gap: 0.75 }}>
            {flagCard("hr_only", "#1565c0", "HR Only", "HR staff visibility")}
            {flagCard("is_flexi", "#2e7d32", "Flexi Schedule", "Grace period applies")}
          </Box>
          <Collapse in={!!src.is_flexi} timeout={300}>
            <FlexiScheduleSection values={src} onChange={(field, val) => setSrc((p) => ({ ...p, [field]: val }))} />
          </Collapse>
        </IconRow>
      )}

      {/* Image — dashed "add" bar, or thumbnail + actions */}
      <IconRow icon={<ImageIcon sx={{ fontSize: 18 }} />}>
        {src.image ? (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              p: 0.5,
              pr: 0.75,
              borderRadius: "8px",
              border: `1px solid ${T.accentBorder}`,
            }}
          >
            <Box
              component="img"
              src={getImageUrl(src.image)}
              alt="preview"
              sx={{ width: 44, height: 30, objectFit: "cover", borderRadius: "5px", flexShrink: 0 }}
            />
            <Typography
              sx={{
                flex: 1,
                minWidth: 0,
                fontSize: "0.72rem",
                color: T.text,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {newFile ? src.image.name : "Image attached"}
            </Typography>
            <Button
              component="label"
              size="small"
              sx={{ minWidth: 0, px: 0.75, py: 0, textTransform: "none", fontSize: "0.7rem", fontWeight: 700, color: T.accent }}
            >
              Change
              <input type="file" hidden accept="image/*" onChange={onImage} />
            </Button>
            {/* Saved images can only be replaced; a new pick can be undone. */}
            {newFile && (
              <IconButton
                size="small"
                aria-label="Remove image"
                onClick={() => setSrc((p) => ({ ...p, image: editor.originalImage || null }))}
                sx={{ p: 0.25 }}
              >
                <CloseIcon sx={{ fontSize: 14, color: T.muted }} />
              </IconButton>
            )}
          </Box>
        ) : (
          <Box
            component="label"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file && file.type.startsWith("image/")) setSrc((p) => ({ ...p, image: file }));
            }}
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 0.75,
              py: 0.85,
              borderRadius: "8px",
              border: `1px dashed ${alpha(T.accent, 0.3)}`,
              color: T.accent,
              cursor: "pointer",
              transition: "all 0.15s",
              "&:hover": { borderColor: T.accent, bgcolor: T.accentFaint },
            }}
          >
            <ImageIcon sx={{ fontSize: 15 }} />
            <Typography sx={{ fontSize: "0.74rem", fontWeight: 600 }}>Add image</Typography>
            <Typography sx={{ fontSize: "0.68rem", color: T.faint }}>(optional)</Typography>
            <input type="file" hidden accept="image/*" onChange={onImage} />
          </Box>
        )}
      </IconRow>
    </Box>
  );
};

// ── Left sidebar ──────────────────────────────────────────────────────────
const renderSidebar = () => (
  <SectionCard
    sx={{
      width: { xs: "100%", lg: SIDEBAR_W },
      flexShrink: 0,
      height: BODY_HEIGHT,
      // Padding inside the height, so the bottom lines up with the calendar.
      boxSizing: "border-box",
      display: "flex",
      flexDirection: "column",
      // Only the middle section scrolls (below), so nothing gets cut off.
      overflow: { xs: "visible", lg: "hidden" },
      p: 2,
      gap: 2,
    }}
  >
    <Button
      ref={createBtnRef}
      onClick={(e) => openCreateMenu(pickedDay, pickedDay, menuPointBelow(e.currentTarget))}
      aria-haspopup="menu"
      startIcon={<AddIcon sx={{ fontSize: "20px !important" }} />}
      endIcon={<ExpandMore sx={{ fontSize: "18px !important", opacity: 0.85 }} />}
      sx={{
        // Full sidebar width, same edges and corners as the Today card below.
        width: "100%",
        flexShrink: 0,
        justifyContent: "flex-start",
        px: 2,
        py: 1.1,
        borderRadius: "14px",
        "& .MuiButton-endIcon": { ml: "auto" },
        textTransform: "none",
        fontSize: "0.88rem",
        fontWeight: 700,
        color: "#fff",
        bgcolor: T.accent,
        boxShadow: `0 4px 12px -4px ${alpha(T.accent, 0.6)}`,
        "&:hover": { bgcolor: T.accentDark, boxShadow: `0 6px 16px -6px ${alpha(T.accent, 0.7)}` },
      }}
    >
      Create
    </Button>

    <MiniCalendar
      anchor={anchor}
      selected={pickedDay}
      events={calendarEvents.filter((e) => !e.draft)}
      accent={T.accent}
      onSelect={goTo}
    />

    {/* Middle: filters + days off. Takes the leftover height and scrolls if it runs out. */}
    <Box
      sx={{
        flex: { lg: "1 1 auto" },
        minHeight: 0,
        overflowY: { lg: "auto" },
        display: "flex",
        flexDirection: "column",
        gap: 2,
        mx: -0.5,
        px: 0.5,
        ...scrollbarSx,
      }}
    >
    <Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mb: 0.75, pl: 0.5 }}>
        <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, color: "#3c4043" }}>Calendars</Typography>
        <Tooltip
          arrow
          title="These are filters. Unchecking a type hides it from the calendar, the Schedule list and the Today card. Nothing is deleted."
        >
          <Info sx={{ fontSize: 13, color: T.faint, cursor: "help" }} />
        </Tooltip>
      </Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 0.6,
          mb: 1,
          px: 1,
          py: 0.5,
          borderRadius: "8px",
          bgcolor: alpha(T.accent, 0.035),
        }}
      >
        <LightbulbOutlined sx={{ fontSize: 13, color: T.accent, flexShrink: 0 }} />
        <Typography sx={{ fontSize: "0.66rem", color: T.muted, lineHeight: 1.4 }}>
          Tip: uncheck a type to hide it from view.
        </Typography>
      </Box>
      <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
        {TYPE_KEYS.map((key) => {
          const { plural, color, Icon } = TYPE_CONFIG[key];
          const on = visibleTypes[key];
          return (
            <Box
              key={key}
              component="label"
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1,
                pl: 0.25,
                pr: 1,
                py: 0.25,
                borderRadius: "10px",
                border: `1px solid ${on ? alpha(color, 0.22) : T.divider}`,
                borderLeft: `4px solid ${on ? color : "rgba(0,0,0,0.12)"}`,
                bgcolor: on ? alpha(color, 0.05) : "#fff",
                cursor: "pointer",
                transition: "all 0.15s",
                "&:hover": { bgcolor: alpha(color, on ? 0.09 : 0.04) },
              }}
            >
              <Checkbox
                size="small"
                checked={on}
                onChange={() => setVisibleTypes((p) => ({ ...p, [key]: !p[key] }))}
                inputProps={{ "aria-label": `Show ${plural}` }}
                sx={{ p: 0.75, color: alpha(color, 0.55), "&.Mui-checked": { color } }}
              />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: "0.8rem", fontWeight: 600, color: on ? T.text : T.muted, lineHeight: 1.25 }}>
                  {plural}
                </Typography>
                <Typography sx={{ fontSize: "0.66rem", color: T.faint, lineHeight: 1.3 }}>
                  {monthCounts[key]} this month · {typeCounts[key]} total
                </Typography>
              </Box>
              <Icon sx={{ fontSize: 18, flexShrink: 0, color: on ? color : T.faint, transition: "color 0.15s" }} />
            </Box>
          );
        })}
      </Box>
    </Box>
    </Box>

    {/* Today — pinned to the bottom of the sidebar */}
    <Box
      sx={{
        mt: "auto",
        position: "relative",
        overflow: "hidden",
        flexShrink: 0,
        borderRadius: "14px",
        p: 1.5,
        color: "#fff",
        background: `linear-gradient(145deg, ${T.accentMid} 0%, ${T.accent} 55%, ${T.accentDark} 100%)`,
        boxShadow: `0 10px 24px -12px ${alpha(T.accent, 0.8)}`,
      }}
    >
      <Box
        sx={{
          position: "absolute",
          top: -36,
          right: -28,
          width: 110,
          height: 110,
          borderRadius: "50%",
          bgcolor: "rgba(255,255,255,0.08)",
        }}
      />
      <Box
        sx={{
          position: "absolute",
          bottom: -44,
          left: -20,
          width: 100,
          height: 100,
          borderRadius: "50%",
          bgcolor: "rgba(255,255,255,0.05)",
        }}
      />

      <Box sx={{ position: "relative", display: "flex", alignItems: "flex-end", gap: 1.25, mb: 1 }}>
        <Typography sx={{ fontSize: "1.8rem", fontWeight: 800, lineHeight: 1 }}>{parseYmd(today).getDate()}</Typography>
        <Box sx={{ pb: 0.25 }}>
          <Typography sx={{ fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", opacity: 0.75 }}>
            Today
          </Typography>
          <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, lineHeight: 1.2 }}>
            {fmtDay(today, { weekday: "long" })}, {fmtDay(today, { month: "short", year: "numeric" })}
          </Typography>
        </Box>
      </Box>

      <Box sx={{ position: "relative", display: "flex", flexDirection: "column", gap: 0.5 }}>
        {todayItems.length === 0 ? (
          <Typography sx={{ fontSize: "0.74rem", opacity: 0.8 }}>Nothing scheduled today</Typography>
        ) : (
          todayItems.slice(0, 3).map((item) => {
            const { color, Icon } = TYPE_CONFIG[item.type];
            return (
              <Box
                key={item.id}
                onClick={(e) => openDetail(item, { x: e.clientX, y: e.clientY })}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.75,
                  px: 0.75,
                  py: 0.5,
                  borderRadius: "8px",
                  bgcolor: "rgba(255,255,255,0.12)",
                  cursor: "pointer",
                  transition: "background-color 0.15s",
                  "&:hover": { bgcolor: "rgba(255,255,255,0.2)" },
                }}
              >
                <Box
                  sx={{
                    width: 20,
                    height: 20,
                    borderRadius: "6px",
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    bgcolor: "#fff",
                  }}
                >
                  <Icon sx={{ fontSize: 12, color }} />
                </Box>
                <Typography noWrap sx={{ fontSize: "0.75rem", fontWeight: 600 }}>
                  {item.title || "(No title)"}
                </Typography>
              </Box>
            );
          })
        )}
        {todayItems.length > 3 && (
          <Typography sx={{ fontSize: "0.68rem", opacity: 0.8, pl: 0.5 }}>+{todayItems.length - 3} more</Typography>
        )}
      </Box>

      {nextUp && (
        <Box
          onClick={(e) => {
            goTo(nextUp.start);
            openDetail(nextUp, { x: e.clientX, y: e.clientY });
          }}
          sx={{
            position: "relative",
            mt: 1,
            pt: 0.9,
            borderTop: "1px solid rgba(255,255,255,0.18)",
            cursor: "pointer",
            "&:hover .next-title": { textDecoration: "underline" },
          }}
        >
          <Typography sx={{ fontSize: "0.6rem", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", opacity: 0.7 }}>
            Next up
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.25 }}>
            <Typography className="next-title" noWrap sx={{ flex: 1, minWidth: 0, fontSize: "0.78rem", fontWeight: 700 }}>
              {nextUp.title || "(No title)"}
            </Typography>
            <Box
              component="span"
              sx={{
                flexShrink: 0,
                px: 0.85,
                py: 0.15,
                borderRadius: 999,
                fontSize: "0.64rem",
                fontWeight: 700,
                bgcolor: "rgba(255,255,255,0.18)",
              }}
            >
              {(() => {
                const n = diffDays(today, nextUp.start);
                return n === 1 ? "Tomorrow" : `in ${n} days`;
              })()}
            </Box>
          </Box>
          <Typography sx={{ fontSize: "0.66rem", opacity: 0.75, mt: 0.15 }}>
            {TYPE_CONFIG[nextUp.type].label} · {fmtRange(nextUp.start, nextUp.end)}
          </Typography>
        </Box>
      )}
    </Box>
  </SectionCard>
);

// ── Toolbar above the calendar ────────────────────────────────────────────
const renderToolbar = () => (
  <Box
    sx={{
      px: 2,
      py: 1.25,
      display: "flex",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 1.5,
      borderBottom: `1px solid ${T.divider}`,
      flexShrink: 0,
    }}
  >
    <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
      <Tooltip title={fmtDay(today, { weekday: "long", month: "long", day: "numeric" })}>
        <Button
          onClick={goToday}
          variant="outlined"
          sx={{
            borderRadius: "18px",
            px: 2,
            py: 0.5,
            textTransform: "none",
            fontWeight: 600,
            fontSize: "0.82rem",
            color: T.text,
            borderColor: "rgba(0,0,0,0.2)",
            "&:hover": { borderColor: "rgba(0,0,0,0.3)", bgcolor: "rgba(0,0,0,0.03)" },
          }}
        >
          Today
        </Button>
      </Tooltip>
      <Tooltip title="Previous month">
        <IconButton size="small" onClick={() => shiftMonth(-1)}>
          <ChevronLeft />
        </IconButton>
      </Tooltip>
      <Tooltip title="Next month">
        <IconButton size="small" onClick={() => shiftMonth(1)}>
          <ChevronRight />
        </IconButton>
      </Tooltip>
      <Typography sx={{ fontSize: "1.3rem", ml: 0.5, lineHeight: 1.2 }}>
        <Box component="span" sx={{ fontWeight: 800, color: T.accent }}>
          {fmtDay(anchor, { month: "long" })}
        </Box>{" "}
        <Box component="span" sx={{ fontWeight: 800, color: T.accent }}>
          {fmtDay(anchor, { year: "numeric" })}
        </Box>
      </Typography>
    </Box>

    <Box sx={{ flex: 1 }} />

    <FieldInput
      size="small"
      placeholder="Search title or description…"
      value={searchQuery}
      onChange={(e) => setSearchQuery(e.target.value)}
      sx={{ width: 240, "& .MuiOutlinedInput-root": { bgcolor: "#fff" } }}
      InputProps={{
        startAdornment: (
          <InputAdornment position="start">
            <SearchIcon sx={{ fontSize: 15, color: T.accent }} />
          </InputAdornment>
        ),
      }}
    />
  </Box>
);

// ── Right panel: schedule list ────────────────────────────────────────────
const renderSchedulePanel = () => {
  let lastMonth = "";
  let lastDay = "";
  const monthLabel = fmtDay(anchor, { month: "long", year: "numeric" });
  return (
    <SectionCard
      sx={{
        width: { xs: "100%", lg: SCHEDULE_W },
        flexShrink: 0,
        height: { xs: 460, lg: BODY_HEIGHT.lg },
        display: "flex",
        flexDirection: "column",
      }}
    >
      <Box sx={{ px: 2, pt: 1.5, flexShrink: 0 }}>
        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <Typography sx={{ fontSize: "0.95rem", fontWeight: 700, color: T.text }}>Schedule</Typography>
          <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: T.faint }}>
            {scheduleItems.length} {scheduleItems.length === 1 ? "item" : "items"}
          </Typography>
        </Box>
        <Tabs
          value={listMode}
          onChange={(_, v) => setListMode(v)}
          variant="fullWidth"
          sx={{
            minHeight: 36,
            borderBottom: `1px solid ${T.divider}`,
            "& .MuiTab-root": { minHeight: 36, py: 0, textTransform: "none", fontSize: "0.76rem", fontWeight: 600, color: T.muted },
            "& .Mui-selected": { color: `${T.accent} !important` },
            "& .MuiTabs-indicator": { bgcolor: T.accent },
          }}
        >
          <Tab value="month" label={parseYmd(anchor).toLocaleDateString("en-US", { month: "short" })} />
          <Tab value="active" label="Active" />
          <Tab value="all" label="All" />
        </Tabs>
      </Box>

      <Box sx={{ flex: 1, overflowY: "auto", px: 1.5, py: 1, ...scrollbarSx }}>
        {scheduleItems.length === 0 ? (
          <Box sx={{ py: 6, textAlign: "center" }}>
            <Box
              sx={{
                width: 52,
                height: 52,
                mx: "auto",
                mb: 1.25,
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                bgcolor: T.accentFaint,
              }}
            >
              <EventIcon sx={{ fontSize: 24, color: alpha(T.accent, 0.4) }} />
            </Box>
            <Typography sx={{ fontSize: "0.82rem", fontWeight: 700, color: T.muted }}>
              {listMode === "month" ? `Nothing in ${monthLabel}` : "No records found"}
            </Typography>
            <Button
              size="small"
              startIcon={<AddIcon sx={{ fontSize: "16px !important" }} />}
              onClick={(e) => openCreateMenu(pickedDay, pickedDay, menuPointBelow(e.currentTarget))}
              sx={{ mt: 1, textTransform: "none", fontWeight: 600, color: T.accent }}
            >
              Add one
            </Button>
          </Box>
        ) : (
          scheduleItems.map((item) => {
            const conf = TYPE_CONFIG[item.type];
            const ended = isEnded(item);
            const month = item.start.slice(0, 7);
            const showMonth = month !== lastMonth;
            const showDay = showMonth || item.start !== lastDay;
            lastMonth = month;
            lastDay = item.start;
            const d = parseYmd(item.start);
            const isToday = item.start === today;
            return (
              <React.Fragment key={item.id}>
                {showMonth && (
                  <Typography
                    sx={{
                      mt: 1,
                      mb: 0.5,
                      px: 0.5,
                      fontSize: "0.66rem",
                      fontWeight: 800,
                      letterSpacing: "0.08em",
                      textTransform: "uppercase",
                      color: alpha(T.accent, 0.6),
                    }}
                  >
                    {d.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                  </Typography>
                )}
                <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", mb: 0.6 }}>
                  {/* Date column (only on the first item of a day) */}
                  <Box sx={{ width: 38, flexShrink: 0, textAlign: "center", visibility: showDay ? "visible" : "hidden" }}>
                    <Typography sx={{ fontSize: "0.6rem", fontWeight: 700, textTransform: "uppercase", color: isToday ? T.accent : T.muted }}>
                      {d.toLocaleDateString("en-US", { weekday: "short" })}
                    </Typography>
                    <Box
                      sx={{
                        mx: "auto",
                        width: 28,
                        height: 28,
                        borderRadius: "50%",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontSize: "0.95rem",
                        fontWeight: isToday ? 700 : 500,
                        color: isToday ? "#fff" : "#3c4043",
                        bgcolor: isToday ? T.accent : "transparent",
                      }}
                    >
                      {d.getDate()}
                    </Box>
                  </Box>
                  {/* Event card */}
                  <Box
                    onClick={(e) => {
                      if (item.start > monthEnd || item.end < anchor) goTo(item.start);
                      // The panel sits at the screen's right edge — open the card to its left.
                      const r = e.currentTarget.getBoundingClientRect();
                      openDetail(item, { x: r.left - 12, y: r.top + r.height / 2, side: "left" });
                    }}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      display: "flex",
                      gap: 1,
                      alignItems: "center",
                      px: 1.1,
                      py: 0.8,
                      borderRadius: "8px",
                      borderLeft: `3px solid ${conf.color}`,
                      bgcolor: alpha(conf.color, ended ? 0.03 : 0.06),
                      opacity: ended ? 0.65 : 1,
                      cursor: "pointer",
                      transition: "background-color 0.15s, transform 0.15s",
                      "&:hover": { bgcolor: alpha(conf.color, 0.12), transform: "translateX(2px)" },
                    }}
                  >
                    <conf.Icon sx={{ fontSize: 15, color: conf.color, flexShrink: 0 }} />
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography
                        noWrap
                        sx={{
                          fontSize: "0.8rem",
                          fontWeight: 600,
                          color: T.text,
                          textDecoration: item.type === "holiday" && (item.status || "").toLowerCase() === "inactive" ? "line-through" : "none",
                        }}
                      >
                        {item.title || "(No title)"}
                      </Typography>
                      <Typography noWrap sx={{ fontSize: "0.67rem", color: T.muted }}>
                        {scheduleWhen(item)} · {conf.label}
                        {ended ? " · Ended" : ""}
                      </Typography>
                    </Box>
                  </Box>
                </Box>
              </React.Fragment>
            );
          })
        )}
      </Box>
    </SectionCard>
  );
};

// ── Popovers ──────────────────────────────────────────────────────────────
const renderDetail = () => {
  const item = detailItem;
  const conf = item ? TYPE_CONFIG[item.type] : null;
  const ended = item ? isEnded(item) : false;
  const timeNote = item && isPartial(item) && item.effective_time
    ? ` · from ${formatSuspensionEffectiveTime(item.effective_time)}`
    : "";
  return (
    <Popover
      open={!!item}
      onClose={() => setDetail(null)}
      anchorReference="anchorPosition"
      anchorPosition={detail ? { top: detail.y, left: detail.x } : undefined}
      transformOrigin={{ vertical: "center", horizontal: detail?.side === "left" ? "right" : "left" }}
      slotProps={{ paper: { sx: { ...popoverPaperSx, width: 440, ml: detail?.side === "left" ? 0 : 1.5 } } }}
    >
      {item && (
        <Box>
          <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 0.25, px: 1, pt: 1 }}>
            <Tooltip title="Edit">
              <IconButton size="small" onClick={() => openEdit(item)}>
                <EditOutlined sx={{ fontSize: 19 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title="Delete">
              <IconButton size="small" onClick={() => setConfirmDelete(true)}>
                <DeleteOutline sx={{ fontSize: 19 }} />
              </IconButton>
            </Tooltip>
            <Tooltip title="Close">
              <IconButton size="small" onClick={() => setDetail(null)}>
                <CloseIcon sx={{ fontSize: 19 }} />
              </IconButton>
            </Tooltip>
          </Box>
          <Box sx={{ px: 2.5, pb: 2.5, display: "flex", flexDirection: "column", gap: 1.5, maxHeight: "70vh", overflowY: "auto", ...scrollbarSx }}>
            <IconRow
              icon={<Box sx={{ width: 14, height: 14, borderRadius: "4px", bgcolor: conf.color, mt: 0.6 }} />}
            >
              <Typography sx={{ fontSize: "1.25rem", fontWeight: 500, color: T.text, lineHeight: 1.35, wordBreak: "break-word" }}>
                {item.title || "(No title)"}
              </Typography>
              <Typography sx={{ fontSize: "0.82rem", color: "#3c4043", mt: 0.25 }}>
                {fmtLongRange(item.start, item.end)}
                {timeNote}
              </Typography>
            </IconRow>
            <IconRow icon={<conf.Icon sx={{ fontSize: 17, color: conf.color }} />}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                <Typography sx={{ fontSize: "0.82rem", color: T.text }}>
                  {conf.label}
                  {item.type === "holiday" && (item.status || "").toLowerCase() === "inactive" ? " (Inactive)" : ""}
                </Typography>
                <StatusPill ended={ended} />
              </Box>
            </IconRow>
            {item.type === "suspension" && item.reason && (
              <IconRow icon={<Info sx={{ fontSize: 17 }} />}>
                <Typography sx={{ fontSize: "0.82rem", color: T.text }}>{item.reason}</Typography>
              </IconRow>
            )}
            {item.about && (
              <IconRow icon={<NotesIcon sx={{ fontSize: 17 }} />}>
                <RichTextView
                  value={item.about}
                  accent={T.accent}
                  sx={{ fontSize: "0.82rem", color: "#3c4043", lineHeight: 1.6, wordBreak: "break-word" }}
                />
              </IconRow>
            )}
            {(item.isSuspension || item.isHoliday || isTruthyFlag(item.hr_only) || isTruthyFlag(item.is_flexi)) && (
              <IconRow icon={<HrIcon sx={{ fontSize: 17 }} />}>
                <FlagBadges item={item} />
              </IconRow>
            )}
            {item.image && (
              <IconRow icon={<ImageIcon sx={{ fontSize: 17 }} />}>
                <Box
                  component="img"
                  src={getImageUrl(item.image)}
                  alt=""
                  sx={{ width: "100%", maxHeight: 180, objectFit: "cover", borderRadius: "8px", border: `1px solid ${T.divider}` }}
                />
              </IconRow>
            )}
          </Box>
          <Collapse in={confirmDelete}>
            <Box
              sx={{
                px: 2.5,
                py: 1.25,
                display: "flex",
                alignItems: "center",
                gap: 1,
                borderTop: `1px solid ${T.divider}`,
                bgcolor: alpha("#c62828", 0.04),
              }}
            >
              <Typography sx={{ flex: 1, fontSize: "0.8rem", fontWeight: 600, color: T.text }}>
                Delete this {conf.label.toLowerCase()}?
              </Typography>
              <Button size="small" onClick={() => setConfirmDelete(false)} sx={{ textTransform: "none", color: T.muted }}>
                Cancel
              </Button>
              <Button
                size="small"
                variant="contained"
                onClick={() => deleteItem(item)}
                sx={{ textTransform: "none", fontWeight: 700, bgcolor: "#c62828", boxShadow: "none", "&:hover": { bgcolor: "#b71c1c" } }}
              >
                Delete
              </Button>
            </Box>
          </Collapse>
        </Box>
      )}
    </Popover>
  );
};

const renderMoreDay = () => {
  const date = moreDay?.date;
  const dayEvents = date
    ? calendarEvents
        .filter((e) => !e.draft && e.start <= date && e.end >= date)
        .sort((a, b) => a.start.localeCompare(b.start) || (a.title || "").localeCompare(b.title || ""))
    : [];
  return (
    <Popover
      open={!!moreDay}
      onClose={() => setMoreDay(null)}
      anchorReference="anchorPosition"
      anchorPosition={moreDay ? { top: moreDay.y, left: moreDay.x } : undefined}
      transformOrigin={{ vertical: "center", horizontal: "center" }}
      slotProps={{ paper: { sx: { ...popoverPaperSx, width: 260 } } }}
    >
      {date && (
        <Box sx={{ p: 1.5, pt: 1 }}>
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <IconButton size="small" onClick={() => setMoreDay(null)} aria-label="Close">
              <CloseIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Box>
          <Box sx={{ textAlign: "center", mb: 1.25, mt: -1 }}>
            <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase", color: T.muted }}>
              {fmtDay(date, { weekday: "short" })}
            </Typography>
            <Typography sx={{ fontSize: "1.6rem", fontWeight: 400, color: "#3c4043", lineHeight: 1.2 }}>
              {parseYmd(date).getDate()}
            </Typography>
          </Box>
          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.4 }}>
            {dayEvents.map((ev) => (
              <Box
                key={ev.id}
                onClick={(e) => {
                  setMoreDay(null);
                  openDetail(ev.item, { x: e.clientX, y: e.clientY });
                }}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 0.5,
                  px: 0.75,
                  py: 0.35,
                  borderRadius: "5px",
                  // Same light tint as the calendar bars.
                  bgcolor: ev.outlined ? "#fff" : alpha(ev.color, 0.13),
                  color: ev.color,
                  border: ev.outlined ? `1px dashed ${alpha(ev.color, 0.6)}` : "none",
                  borderLeft: ev.outlined ? undefined : `3px solid ${ev.color}`,
                  opacity: ev.faded ? 0.6 : 1,
                  cursor: "pointer",
                  "&:hover": { bgcolor: ev.outlined ? alpha(ev.color, 0.06) : alpha(ev.color, 0.22) },
                }}
              >
                <ev.Icon sx={{ fontSize: 12 }} />
                {ev.timeLabel && <Box component="span" sx={{ fontSize: "0.66rem" }}>{ev.timeLabel}</Box>}
                <Typography noWrap sx={{ fontSize: "0.74rem", fontWeight: 600 }}>
                  {ev.title || "(No title)"}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>
      )}
    </Popover>
  );
};

/** Create dropdown — choose the type first. */
const renderCreateMenu = () => (
  <Menu
    open={!!createMenu}
    onClose={() => setCreateMenu(null)}
    anchorReference="anchorPosition"
    anchorPosition={createMenu ? { top: createMenu.y, left: createMenu.x } : undefined}
    slotProps={{ paper: { sx: { ...popoverPaperSx, borderRadius: "12px", minWidth: 240 } } }}
    MenuListProps={{ sx: { py: 0.75 } }}
  >
    {createMenu && (
      <Typography
        key="when"
        sx={{
          px: 2,
          pt: 0.5,
          pb: 0.75,
          fontSize: "0.66rem",
          fontWeight: 700,
          letterSpacing: "0.06em",
          textTransform: "uppercase",
          color: T.faint,
        }}
      >
        {fmtRange(createMenu.start, createMenu.end)}
      </Typography>
    )}
    {TYPE_KEYS.map((key) => {
      const { label, color, Icon } = TYPE_CONFIG[key];
      return (
        <MenuItem
          key={key}
          onClick={() => chooseCreateType(key)}
          sx={{ gap: 1.5, py: 1, px: 2, "&:hover": { bgcolor: alpha(color, 0.07) } }}
        >
          <Box
            sx={{
              width: 30,
              height: 30,
              borderRadius: "9px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: `linear-gradient(135deg, ${alpha(color, 0.85)}, ${color})`,
              boxShadow: `0 4px 10px -5px ${alpha(color, 0.8)}`,
            }}
          >
            <Icon sx={{ fontSize: 16, color: "#fff" }} />
          </Box>
          <Typography sx={{ fontSize: "0.86rem", fontWeight: 600, color: T.text }}>{label}</Typography>
        </MenuItem>
      );
    })}
  </Menu>
);

/** Create / edit form — centered modal with every field. */
const renderEditor = () => {
  const type = editor?.type || "announcement";
  const conf = TYPE_CONFIG[type];
  const editingItem = editor?.mode === "edit" ? records.find((r) => r.id === editor.id) : null;
  const rangeText =
    form.date_start && form.date_end && form.date_end >= form.date_start
      ? fmtLongRange(form.date_start, form.date_end)
      : "Pick the dates";
  return (
    <Dialog
      open={!!editor}
      onClose={() => !saving && setEditor(null)}
      fullWidth
      maxWidth="sm"
      PaperProps={{
        sx: {
          ...popoverPaperSx,
          m: 2,
          maxHeight: "calc(100vh - 48px)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        },
      }}
    >
      {editor && (
        <>
          {/* Header — tinted with the type color */}
          <Box
            sx={{
              position: "relative",
              px: 2.5,
              pt: 2,
              pb: 1.75,
              display: "flex",
              alignItems: "center",
              gap: 1.5,
              flexShrink: 0,
              overflow: "hidden",
              background: `linear-gradient(135deg, ${alpha(conf.color, 0.16)} 0%, ${alpha(conf.color, 0.04)} 100%)`,
              borderTop: `4px solid ${conf.color}`,
              transition: "background 0.2s",
            }}
          >
            <Box
              sx={{
                position: "absolute",
                top: -40,
                right: -30,
                width: 140,
                height: 140,
                borderRadius: "50%",
                background: `radial-gradient(circle, ${alpha(conf.color, 0.14)} 0%, transparent 70%)`,
              }}
            />
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: "12px",
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                background: `linear-gradient(135deg, ${alpha(conf.color, 0.85)}, ${conf.color})`,
                boxShadow: `0 6px 14px -6px ${alpha(conf.color, 0.8)}`,
                position: "relative",
              }}
            >
              <conf.Icon sx={{ fontSize: 21, color: "#fff" }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0, position: "relative" }}>
              <Typography
                sx={{ fontSize: "0.64rem", fontWeight: 800, letterSpacing: "0.1em", textTransform: "uppercase", color: conf.color }}
              >
                {editor.mode === "edit" ? `Edit ${conf.label}` : `New ${conf.label}`}
              </Typography>
              <Typography noWrap sx={{ fontSize: "0.8rem", fontWeight: 600, color: "#3c4043" }}>
                {rangeText}
              </Typography>
            </Box>
            <IconButton
              size="small"
              onClick={() => setEditor(null)}
              disabled={saving}
              aria-label="Close"
              sx={{ position: "relative", bgcolor: "rgba(255,255,255,0.7)", "&:hover": { bgcolor: "#fff" } }}
            >
              <CloseIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Box>

          {/* Body */}
          <Box sx={{ px: 2.5, pt: 1.75, pb: 2, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2, ...scrollbarSx }}>
            {/* Same icon column as the fields below, so the title lines up with them */}
            <IconRow icon={<TitleIcon sx={{ fontSize: 18 }} />} sx={{ alignItems: "center" }}>
              <TitleInput
                variant="standard"
                autoFocus
                fullWidth
                placeholder="Add title"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveEditor();
                }}
              />
            </IconRow>
            {renderFormFields()}
          </Box>

          {/* Footer */}
          <Box
            sx={{
              px: 2,
              py: 1.25,
              display: "flex",
              alignItems: "center",
              gap: 1,
              borderTop: `1px solid ${T.divider}`,
              bgcolor: "#fcfafa",
              flexShrink: 0,
            }}
          >
            {editingItem && (
              <Button
                onClick={() => deleteItem(editingItem)}
                disabled={saving}
                startIcon={<DeleteOutline sx={{ fontSize: "17px !important" }} />}
                sx={{ textTransform: "none", fontWeight: 600, color: "#c62828" }}
              >
                Delete
              </Button>
            )}
            <Box sx={{ flex: 1 }} />
            <Button onClick={() => setEditor(null)} disabled={saving} sx={{ textTransform: "none", color: T.muted }}>
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={saveEditor}
              disabled={saving}
              startIcon={saving ? <CircularProgress size={12} sx={{ color: "#fff" }} /> : null}
              sx={{
                textTransform: "none",
                fontWeight: 700,
                borderRadius: "18px",
                px: 3,
                bgcolor: conf.color,
                boxShadow: `0 4px 12px -4px ${alpha(conf.color, 0.6)}`,
                "&:hover": { bgcolor: conf.color, filter: "brightness(0.9)" },
              }}
            >
              {saving ? "Saving…" : "Save"}
            </Button>
          </Box>
        </>
      )}
    </Dialog>
  );
};

// ── Guards ────────────────────────────────────────────────────────────────
if (pageLoading || accessLoading) return <AnnouncementWireframe />;
if (hasAccess === false)
  return (
    <AccessDenied
      title="Access Denied"
      message="You do not have permission to access Announcement Management."
      returnPath="/admin-home"
      returnButtonText="Return to Home"
    />
  );

// ─── Render ───────────────────────────────────────────────────────────────
return (
  <Fade in timeout={400}>
    <Box>
      <style>{shimmerKf}</style>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar((p) => ({ ...p, open: false }))}
      >
        <Alert severity={snackbar.severity} variant="filled" sx={{ width: "100%" }}>
          {snackbar.message}
        </Alert>
      </Snackbar>

      <Box sx={pageFrameSx}>
        {/* ── Page Header ── */}
        <SectionCard sx={{ mb: 2, overflow: "hidden" }}>
          <Box
            sx={{
              px: 4,
              py: 2.25,
              background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <Box
              sx={{
                position: "absolute",
                top: -50,
                right: -50,
                width: 200,
                height: 200,
                borderRadius: "50%",
                background: `radial-gradient(circle,${alpha(T.accent, 0.1)} 0%,transparent 70%)`,
              }}
            />
            <Box sx={{ display: "flex", alignItems: "center", gap: 3, position: "relative", zIndex: 1 }}>
              <AnnouncementIcon sx={{ fontSize: 32, color: T.accent }} />
              <Box>
                <Typography sx={{ fontSize: "1.25rem", fontWeight: 900, color: T.accent, lineHeight: 1.2, mb: 0.3 }}>
                  Announcement Management
                </Typography>
                <Typography sx={{ fontSize: "0.82rem", color: T.accentMid, fontWeight: 700, opacity: 0.9 }}>
                  Administrative Panel • Announcements, Suspensions &amp; Holidays
                </Typography>
              </Box>
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, position: "relative", zIndex: 1 }}>
              <Box
                sx={{
                  px: 2,
                  py: 0.6,
                  borderRadius: 5,
                  bgcolor: alpha("#4caf50", 0.12),
                  border: "1px solid rgba(76,175,80,0.25)",
                }}
              >
                <Typography sx={{ fontSize: "0.72rem", color: "#2e7d32", fontWeight: 700, display: "flex", alignItems: "center", gap: 0.5 }}>
                  <CheckCircle sx={{ fontSize: 12 }} /> {activeCount} Active
                </Typography>
              </Box>
              <Box
                sx={{
                  px: 2.5,
                  py: 0.75,
                  borderRadius: 6,
                  bgcolor: alpha(T.accent, 0.1),
                  border: `1px solid ${alpha(T.accent, 0.2)}`,
                }}
              >
                <Typography sx={{ fontSize: "0.8rem", color: T.accent, fontWeight: 700 }}>
                  {records.length} records
                </Typography>
              </Box>
              <Tooltip title="Refresh">
                <IconButton
                  onClick={fetchAll}
                  disabled={loading}
                  sx={{
                    bgcolor: alpha(T.accent, 0.08),
                    color: T.accent,
                    width: 36,
                    height: 36,
                    "&:hover": { bgcolor: alpha(T.accent, 0.15) },
                  }}
                >
                  {loading ? <CircularProgress size={18} sx={{ color: T.accent }} /> : <Refresh sx={{ fontSize: 18 }} />}
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        </SectionCard>

        {/* ── Sidebar · calendar · schedule ── */}
        <Box sx={{ display: "flex", flexDirection: { xs: "column", lg: "row" }, gap: 2 }}>
          {renderSidebar()}

          <SectionCard
            sx={{
              flex: 1,
              minWidth: 0,
              height: { xs: 680, lg: BODY_HEIGHT.lg },
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
          >
            {renderToolbar()}
            <Box sx={{ height: 2, flexShrink: 0 }}>
              {loading && (
                <LinearProgress
                  sx={{ height: 2, bgcolor: alpha(T.accent, 0.1), "& .MuiLinearProgress-bar": { bgcolor: T.accent } }}
                />
              )}
            </Box>
            <Box sx={{ flex: 1, minHeight: 0 }}>
              <MonthGrid
                anchor={anchor}
                events={calendarEvents}
                accent={T.accent}
                selection={createMenu ? { start: createMenu.start, end: createMenu.end } : draftRange}
                onCreateRange={openCreateMenu}
                onEventClick={(ev, point) => openDetail(ev.item, point)}
                onEventChange={handleEventChange}
                onMoreClick={(date, point) => setMoreDay({ date, ...point })}
              />
            </Box>
          </SectionCard>

          {renderSchedulePanel()}
        </Box>
      </Box>

      {renderDetail()}
      {renderMoreDay()}
      {renderCreateMenu()}
      {renderEditor()}
    </Box>
  </Fade>
);
};

export default AnnouncementForm;
