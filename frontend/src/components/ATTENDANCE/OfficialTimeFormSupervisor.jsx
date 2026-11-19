// ─────────────────────────────────────────────────────────────────────────────
// OfficialTimeFormSupervisor — Search-First Layout
// Layout: Left panel (search + control) | Right panel (schedule detail/create)
// Employee autocomplete mirrors DailyTimeRecordSupervisor.jsx pattern:
// department-scoped list loaded once via /api/supervisor-dtr/employees/me,
// filtered client-side — NOT a generic all-employee search.
// ─────────────────────────────────────────────────────────────────────────────
//
// [FIX] This revision restores four useMemo derivations (scheduleBlocks,
// scheduleBlockRows, activeBlockData, activeBlockRecords) that were
// accidentally dropped when the "Past Periods / changed employees" feature
// was merged in — the main Single Employee panel depends on them and the
// component would previously throw ReferenceError on render. Also removes
// a dangling `historyView` / `handleExitHistoryView` branch that was never
// backed by state, and widens the Single Employee grid to 3 columns so the
// new "Past Periods" side panel doesn't wrap onto a new row.
// ─────────────────────────────────────────────────────────────────────────────

import { pushAuditSource } from "../../utils/axiosSetup";
import API_BASE_URL from "../../apiConfig";
import UploadDiscrepancyDialog from "./UploadDiscrepancyDialog";
import { collectUploadDiscrepancies } from "../../utils/officialTimeUploadDiscrepancies";
import {
  logOfficialTimeSearch,
} from "../../utils/moduleEmployeeSearchAudit";
import { normalizeRole } from "../../utils/pageAccessUtils";
import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
} from "react";
import axios from "axios";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import SaveIcon from "@mui/icons-material/Save";
import SearchIcon from "@mui/icons-material/Search";
import PeopleIcon from "@mui/icons-material/People";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CancelIcon from "@mui/icons-material/Cancel";
import { useCRUDButtonStyles } from "../../hooks/useCRUDButtonStyles";

import {
  Typography,
  TextField,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Box,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Card,
  Grid,
  InputAdornment,
  Avatar,
  Tooltip,
  Chip,
  Fade,
  Alert,
  styled,
  Divider,
  Checkbox,
  Radio,
  Autocomplete,
  Select,
  MenuItem,
  Popover,
  List,
  ListItem,
  LinearProgress,
} from "@mui/material";
import { TablePagination } from "@mui/material";
import { alpha } from "@mui/material/styles";
import {
  Close,
  Schedule,
  UploadFile,
  Person,
  AccessTime,
  CheckCircle,
  WarningAmber,
  Visibility,
  PeopleAlt,
  EventAvailable,
  EventBusy,
  Add,
  InfoOutlined,
  Delete,
  ClearAll,
  Edit,
  ArrowBack,
  ArrowForward,
  CalendarToday,
  ExpandMore,
  ExpandLess,
  Circle,
} from "@mui/icons-material";

import LoadingOverlay from "../LoadingOverlay";
import SuccessfulOverlay from "../SuccessfulOverlay";
import { useSystemSettings } from "../../hooks/useSystemSettings";
import usePageAccess from "../../hooks/usePageAccess";
import useAttendanceRealtimeRefresh from "../../hooks/useAttendanceRealtimeRefresh";
import AccessDenied from "../AccessDenied";
import CircularProgress from "@mui/material/CircularProgress";
import { sortEmployeesByLastName } from "../../utils/sortEmployeesByLastName";
import { JOB_ORDER_ALL, matchesCategoryId, hasJobOrderCategory, isJobOrderLabel } from "../../utils/jobOrderCategoryFilter";
import DepartmentAutocomplete from '../shared/DepartmentAutocomplete';

// ─────────────────────────────────────────────────────────────────────────────
// THEME TOKENS
// ─────────────────────────────────────────────────────────────────────────────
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

// #H: fallback color when an employment type has no colorHex assigned
const DEFAULT_CATEGORY_COLOR = "#757575";

// ─────────────────────────────────────────────────────────────────────────────
// SHIMMER
// ─────────────────────────────────────────────────────────────────────────────
const shimmerKf = `
@keyframes shimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes blink {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.55; }
}`;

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

const OfficialTimeWireframe = () => (
  <>
    <style>{shimmerKf}</style>
    <Box
      sx={{
        py: { xs: 2, md: 4 },
        mt: { xs: 0, md: -5 },
        width: "100vw",
        maxWidth: "100%",
        position: "relative",
        left: "63%",
        transform: "translateX(-61%)",
        px: { xs: 2, sm: 3, md: 6 },
      }}
    >
      {/* Header */}
      <Box
        sx={{
          mb: 3,
          borderRadius: 3,
          overflow: "hidden",
          border: `1px solid rgba(0,0,0,0.09)`,
          animation: "blink 2s ease-in-out infinite",
        }}
      >
        <Box
          sx={{
            p: 3.5,
            background: "linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)",
            display: "flex",
            alignItems: "center",
            gap: 2.5,
          }}
        >
          <Box
            sx={{
              width: 52,
              height: 52,
              borderRadius: "50%",
              bgcolor: "rgba(109,35,35,0.12)",
            }}
          />
          <Box sx={{ flex: 1 }}>
            <Bone w={220} h={18} sx={{ mb: 1 }} />
            <Bone w={360} h={11} />
          </Box>
        </Box>
      </Box>

      <Grid container spacing={2}>
        <Grid item xs={12} lg={4}>
          <Box
            sx={{
              borderRadius: 3,
              border: "1px solid rgba(0,0,0,0.09)",
              bgcolor: "#fff",
              minHeight: { xs: 400, lg: "calc(100vh - 280px)" },
              animation: "blink 2s ease-in-out 0.1s infinite",
            }}
          >
            <Box sx={{ p: 3.5, display: "flex", flexDirection: "column", gap: 2.5 }}>
              {[100, 160, 120, 140, 110].map((w, i) => (
                <Box key={i}>
                  <Bone w={w} h={10} sx={{ mb: 1 }} />
                  <Box sx={{ height: 40, borderRadius: 2, border: `1px solid rgba(0,0,0,0.09)`, bgcolor: "#fafafa" }} />
                </Box>
              ))}
            </Box>
          </Box>
        </Grid>
        <Grid item xs={12} lg={8}>
          <Box
            sx={{
              borderRadius: 3,
              border: "1px solid rgba(0,0,0,0.09)",
              bgcolor: "#fff",
              minHeight: { xs: 400, lg: "calc(100vh - 280px)" },
              animation: "blink 2s ease-in-out 0.2s infinite",
            }}
          >
            <Box sx={{ p: 3.5, display: "flex", flexDirection: "column", gap: 2.5 }}>
              {[140, 180, 150, 160, 130].map((w, i) => (
                <Box key={i}>
                  <Bone w={w} h={10} sx={{ mb: 1 }} />
                  <Box sx={{ height: 40, borderRadius: 2, border: `1px solid rgba(0,0,0,0.09)`, bgcolor: "#fafafa" }} />
                </Box>
              ))}
            </Box>
          </Box>
        </Grid>
      </Grid>
    </Box>
  </>
);

// ─────────────────────────────────────────────────────────────────────────────
// STYLED COMPONENTS
// ─────────────────────────────────────────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: "0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)",
  border: "0.5px solid rgba(0,0,0,0.09)",
  overflow: "hidden",
  background: "#fff",
  transition: "none",
});

const PanelHeader = ({ icon: Icon, title, rightContent }) => (
  <Box
    sx={{
      px: 2.5,
      py: 1.5,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      borderBottom: `1px solid ${T.divider}`,
      bgcolor: T.accentFaint,
    }}
  >
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
      {Icon && <Icon sx={{ fontSize: 15, color: T.accent }} />}
      <Typography sx={{ fontSize: "0.8rem", fontWeight: 700, color: T.accent }}>
        {title}
      </Typography>
    </Box>
    {rightContent}
  </Box>
);

const ModernTextField = styled(TextField)(() => ({
  "& .MuiOutlinedInput-root": {
    borderRadius: 8,
    backgroundColor: "#fff",
    transition: "border-color 0.18s",
    "&:hover fieldset": { borderColor: T.accent },
    "&.Mui-focused fieldset": { borderColor: T.accent },
  },
  "& label.Mui-focused": { color: T.accent },
  "& .MuiInputLabel-root": { fontWeight: 500 },
}));

const PremiumTableContainer = styled(TableContainer)(() => ({
  borderRadius: 10,
  overflow: "auto",
  boxShadow: "none",
  border: `1px solid ${T.accentBorder}`,
  maxHeight: "500px",
  "&::-webkit-scrollbar": { width: "6px", height: "6px" },
  "&::-webkit-scrollbar-track": { background: T.accentFaint, borderRadius: "4px" },
  "&::-webkit-scrollbar-thumb": {
    background: alpha(T.accent, 0.4),
    borderRadius: "4px",
    "&:hover": { background: alpha(T.accent, 0.6) },
  },
}));

// ─────────────────────────────────────────────────────────────────────────────
// STATUS BADGE
// ─────────────────────────────────────────────────────────────────────────────
const StatusBadge = ({ active }) => (
  <Box
    component="span"
    sx={{
      display: "inline-flex",
      alignItems: "center",
      gap: 0.5,
      px: 1,
      py: 0.3,
      borderRadius: "9px",
      fontSize: "0.72rem",
      fontWeight: 600,
      border: "0.5px solid",
      ...(active
        ? { bgcolor: "rgba(46,125,50,0.08)", color: "#2e7d32", borderColor: "rgba(46,125,50,0.3)" }
        : { bgcolor: "rgba(237,108,2,0.08)", color: "#b45309", borderColor: "rgba(237,108,2,0.3)" }),
    }}
  >
    {active && (
      <Box component="span" sx={{ width: 5, height: 5, borderRadius: "50%", bgcolor: "#2e7d32", display: "inline-block" }} />
    )}
    {active ? "Active" : "Inactive"}
  </Box>
);

// ─────────────────────────────────────────────────────────────────────────────
// [NEW #H] EMPLOYMENT CATEGORY COLOR CHIP — mirrors the colored chip/dot
// treatment used in EmploymentCategoryManagement.jsx's DynamicCategorySelect,
// so the "Employment Category" column in the All Users table shows the same
// color as the Manage Types / Assign Categories tabs there.
// ─────────────────────────────────────────────────────────────────────────────
const EmploymentCategoryChip = ({ label, colorHex }) => {
  if (!label) {
    return <Typography sx={{ fontSize: "0.88rem", color: T.faint }}>—</Typography>;
  }
  const color = colorHex || DEFAULT_CATEGORY_COLOR;
  return (
    <Chip
      icon={
        <Circle
          sx={{
            fontSize: "8px !important",
            color: `${color} !important`,
          }}
        />
      }
      label={label}
      size="small"
      sx={{
        height: 22,
        fontSize: "0.72rem",
        fontWeight: 700,
        color,
        bgcolor: alpha(color, 0.1),
        border: `1px solid ${alpha(color, 0.28)}`,
        borderRadius: "6px",
        "& .MuiChip-icon": { ml: 0.9 },
        "& .MuiChip-label": { px: 0.9 },
      }}
    />
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// SCHEDULE TAB BAR
// ─────────────────────────────────────────────────────────────────────────────
const SCHEDULE_TABS = [
  { key: "workDays", label: "Work Days" },
  { key: "honorarium", label: "Honorarium" },
  { key: "serviceCredits", label: "Service Credits" },
  { key: "overtime", label: "Overtime" },
];

const ScheduleTabBar = ({ activeTab, setTab }) => (
  <Box
    sx={{
      display: "flex",
      border: `1px solid ${T.accentBorder}`,
      borderRadius: 1,
      overflow: "hidden",
      flex: 1,
      minWidth: 280,
    }}
  >
    {SCHEDULE_TABS.map(({ key, label }, i, arr) => (
      <Button
        key={key}
        onClick={() => setTab(key)}
        disableElevation
        fullWidth
        sx={{
          borderRadius: 0,
          textTransform: "none",
          fontWeight: activeTab === key ? 700 : 400,
          fontSize: "0.82rem",
          py: 0.9,
          bgcolor: activeTab === key ? T.accent : "#fff",
          color: activeTab === key ? "#fff" : "#444",
          borderRight: i < arr.length - 1 ? `1px solid ${T.accentBorder}` : "none",
          "&:hover": { bgcolor: activeTab === key ? T.accentDark : T.accentFaint },
        }}
      >
        {label}
      </Button>
    ))}
  </Box>
);

// ─────────────────────────────────────────────────────────────────────────────
// EMPLOYEE AUTOCOMPLETE
// [CHANGE K] Department-scoped, mirrors DailyTimeRecordSupervisor.jsx: the
// full employee list for the supervisor's assigned department(s) is fetched
// ONCE by the parent (via /api/supervisor-dtr/employees/me) and passed in as
// `options`. This component no longer performs its own debounced/paged
// axios search against a generic, unscoped employee-search endpoint — it
// only filters the already department-scoped `options` list client-side by
// name or employee number.
// ─────────────────────────────────────────────────────────────────────────────
const EmployeeSearchField = ({
  onSelect,
  selectedEmployee,
  onClear,
  disabled = false,
  options = [],
  optionsLoading = false,
}) => {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const handler = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (!selectedEmployee) setQuery("");
    else setQuery(selectedEmployee.name || "");
  }, [selectedEmployee]);

  // [CHANGE K] Client-side filter over the department-scoped options list —
  // no network call per keystroke, since the list is already fully loaded
  // and already restricted to the supervisor's department(s).
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (emp) =>
        (emp.name || "").toLowerCase().includes(q) ||
        String(emp.employeeNumber || "").toLowerCase().includes(q),
    );
  }, [options, query]);

  const handleInputChange = (e) => {
    const val = e.target.value;
    setQuery(val);
    setOpen(true);
    if (selectedEmployee) onClear();
  };

  const handleFocus = () => {
    setOpen(true);
  };

  const handleSelect = (emp) => {
    setQuery(emp.name || "");
    setOpen(false);
    onSelect(emp);
  };

  const handleClear = () => {
    setQuery("");
    onClear();
    setOpen(false);
    inputRef.current?.focus();
  };

  return (
    <Box sx={{ position: "relative", width: "100%" }} ref={dropdownRef}>
      <ModernTextField
        inputRef={inputRef}
        fullWidth
        size="small"
        placeholder="Type name or employee number…"
        value={query}
        onChange={handleInputChange}
        onFocus={handleFocus}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        disabled={disabled}
        autoComplete="off"
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <Person sx={{ color: T.accentMid, fontSize: 18 }} />
            </InputAdornment>
          ),
          endAdornment: (
            <InputAdornment position="end">
              {optionsLoading ? (
                <CircularProgress size={14} sx={{ color: T.accent }} />
              ) : selectedEmployee ? (
                <IconButton size="small" onClick={handleClear} sx={{ p: 0.25 }}>
                  <Close sx={{ fontSize: 14, color: T.faint }} />
                </IconButton>
              ) : (
                <IconButton
                  size="small"
                  onClick={() => setOpen((o) => !o)}
                  sx={{ p: 0.25 }}
                >
                  {open ? <ExpandLess sx={{ fontSize: 16, color: T.faint }} /> : <ExpandMore sx={{ fontSize: 16, color: T.faint }} />}
                </IconButton>
              )}
            </InputAdornment>
          ),
        }}
        sx={{
          "& .MuiOutlinedInput-root": {
            borderColor: selectedEmployee ? T.accent : undefined,
            "& fieldset": selectedEmployee ? { borderColor: T.accent, borderWidth: 1.5 } : {},
          },
        }}
      />

      {open && (
        <Paper
          elevation={6}
          sx={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            zIndex: 1400,
            maxHeight: 260,
            overflow: "auto",
            mt: 0.5,
            borderRadius: "10px",
            border: `1px solid ${T.accentBorder}`,
            "&::-webkit-scrollbar": { width: "5px" },
            "&::-webkit-scrollbar-thumb": { background: "#d0b8b8", borderRadius: "4px" },
          }}
        >
          {optionsLoading ? (
            <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1, py: 2.5 }}>
              <CircularProgress size={16} sx={{ color: T.accent }} />
              <Typography sx={{ fontSize: "0.8rem", color: T.muted }}>Loading your department's employees…</Typography>
            </Box>
          ) : results.length > 0 ? (
            <List dense disablePadding>
              {results.map((emp) => (
                <ListItem
                  key={emp.employeeNumber}
                  button
                  onClick={() => handleSelect(emp)}
                  sx={{
                    py: 1,
                    px: 1.5,
                    borderBottom: `1px solid ${T.divider}`,
                    "&:hover": { bgcolor: T.accentFaint },
                    "&:last-child": { borderBottom: "none" },
                  }}
                >
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                    <Avatar sx={{ width: 30, height: 30, fontSize: "0.72rem", bgcolor: alpha(T.accent, 0.15), color: T.accent, fontWeight: 700 }}>
                      {emp.name?.charAt(0)?.toUpperCase() || "?"}
                    </Avatar>
                    <Box>
                      <Typography sx={{ fontSize: "0.83rem", fontWeight: 700, color: T.text, lineHeight: 1.2 }}>
                        {emp.name}
                      </Typography>
                      <Typography sx={{ fontSize: "0.72rem", color: T.muted }}>
                        #{emp.employeeNumber}{emp.department ? ` · ${emp.department}` : ""}
                      </Typography>
                    </Box>
                  </Box>
                </ListItem>
              ))}
            </List>
          ) : (
            <Box sx={{ py: 2.5, textAlign: "center" }}>
              <Typography sx={{ fontSize: "0.8rem", color: T.faint, fontStyle: "italic" }}>
                {query.length > 0
                  ? `No results for "${query}" in your department(s)`
                  : "No employees found in your assigned department(s)."}
              </Typography>
            </Box>
          )}
        </Paper>
      )}
    </Box>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// DEPARTMENT EMPLOYEE CHECKLIST
// Replaces the autocomplete EmployeeSearchField for Step 1. Shows the full
// department-scoped employee list (already loaded via /api/supervisor-dtr/
// employees/me) as a checkable list. Since the right-hand panel can only
// display ONE employee's schedule at a time, checking a row behaves like a
// single-select — checking a new employee unchecks the previous one and
// immediately loads their schedule.
// ─────────────────────────────────────────────────────────────────────────────
const AVATAR_COLORS = ["#c0392b", "#d35400", "#8e44ad", "#2980b9", "#16a085", "#c2185b", "#6d4c41"];
const avatarColorFor = (str = "") => {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
};
const initialsFor = (name = "") => {
  // Expects "LASTNAME, Firstname" (matches fetchDeptEmployees' name format)
  const [last = "", first = ""] = name.split(",").map((p) => p.trim());
  const a = last.charAt(0) || "?";
  const b = first.charAt(0) || "";
  return (a + b).toUpperCase() || "?";
};

const DepartmentEmployeeChecklist = ({
  options = [],
  optionsLoading = false,
  selectedEmployee,
  onSelect,
  onClear,
  disabled = false,
}) => {
  const allChecked = !!selectedEmployee;

  const handleSelectAllToggle = (e) => {
    if (e.target.checked) {
      if (options.length > 0) onSelect(options[0]);
    } else {
      onClear();
    }
  };

  return (
    <Box sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: "10px", overflow: "hidden", bgcolor: "#fff" }}>
      <Box sx={{ px: 1.75, py: 1, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint }}>
        <Typography sx={{ fontSize: "0.68rem", fontWeight: 800, color: T.accent, textTransform: "uppercase", letterSpacing: "0.06em" }}>
          Department Employees {options.length > 0 && `(${options.length})`}
        </Typography>
      </Box>
{/* 
      <Box sx={{ px: 1.75, py: 0.9, borderBottom: `1px solid ${T.divider}` }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, cursor: disabled ? "default" : "pointer" }}>
          <Checkbox
            size="small"
            checked={allChecked}
            disabled={disabled || options.length === 0}
            onChange={handleSelectAllToggle}
            sx={{ p: 0.4, color: T.accentBorder, "&.Mui-checked": { color: T.accent } }}
          />
          <Typography sx={{ fontSize: "0.8rem", fontWeight: 600, color: T.text }}>Select all</Typography>
        </Box>
      </Box> */}

      <Box sx={{ maxHeight: 340, overflowY: "auto", "&::-webkit-scrollbar": { width: "5px" }, "&::-webkit-scrollbar-thumb": { background: "#d0b8b8", borderRadius: "4px" } }}>
        {optionsLoading ? (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1, py: 3 }}>
            <CircularProgress size={16} sx={{ color: T.accent }} />
            <Typography sx={{ fontSize: "0.8rem", color: T.muted }}>Loading your department's employees…</Typography>
          </Box>
        ) : options.length === 0 ? (
          <Typography sx={{ py: 3, textAlign: "center", fontSize: "0.8rem", color: T.faint, fontStyle: "italic" }}>
            No employees found in your assigned department(s).
          </Typography>
        ) : (
          <List dense disablePadding>
            {options.map((emp) => {
              const isChecked = String(selectedEmployee?.employeeNumber) === String(emp.employeeNumber);
              return (
                <ListItem
                  key={emp.employeeNumber}
                  button
                  disabled={disabled}
                  onClick={() => (isChecked ? onClear() : onSelect(emp))}
                  sx={{
                    py: 0.9, px: 1.5,
                    borderBottom: `1px solid ${T.divider}`,
                    bgcolor: isChecked ? T.accentFaint : "transparent",
                    "&:hover": { bgcolor: T.accentFaint },
                    "&:last-child": { borderBottom: "none" },
                  }}
                >
                  <Radio
                    size="small"
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => onSelect(emp)}
                    sx={{ p: 0.4, mr: 1, color: T.accentBorder, "&.Mui-checked": { color: T.accent } }}
                  />
                  <Avatar sx={{ width: 30, height: 30, fontSize: "0.68rem", bgcolor: avatarColorFor(emp.name || String(emp.employeeNumber)), color: "#fff", fontWeight: 700, mr: 1.25 }}>
                    {initialsFor(emp.name)}
                  </Avatar>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "0.83rem", fontWeight: 700, color: T.text, lineHeight: 1.2 }} noWrap>
                      {emp.name}
                    </Typography>
                    <Typography sx={{ fontSize: "0.72rem", color: T.muted }} noWrap>
                      #{emp.employeeNumber}{emp.department ? ` · ${emp.department}` : ""}
                    </Typography>
                  </Box>
                </ListItem>
              );
            })}
          </List>
        )}
      </Box>
    </Box>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// ACADEMIC YEAR AUTOCOMPLETE
// ─────────────────────────────────────────────────────────────────────────────
const generateAcademicYearOptions = () => {
  const y = new Date().getFullYear();
  return Array.from({ length: 11 }, (_, i) => `${y - 5 + i} - ${y - 5 + i + 1}`);
};
const ACADEMIC_YEAR_OPTIONS = generateAcademicYearOptions();

const autoFormatAcademicYear = (raw) => {
  if (!raw) return raw;
  const t = raw.trim();
  if (/^\d{4}\s*-\s*\d{4}$/.test(t)) return t.replace(/\s*-\s*/, " - ");
  if (/^\d{4}$/.test(t)) { const y = parseInt(t, 10); return `${y} - ${y + 1}`; }
  return raw;
};

const AcademicYearAutocomplete = ({ value, onChange, onBlur, sx, size = "small", label = "Academic Year", placeholder = "e.g. 2025 - 2026" }) => (
  <Autocomplete
    freeSolo
    disableClearable
    filterOptions={(options) => options}  //← show all options always, no filtering
    options={ACADEMIC_YEAR_OPTIONS}
    value={value || ""}
    inputValue={value || ""}
    onInputChange={(_, v, reason) => {
      if (reason === "input") onChange(v ?? "");  //* ← only update on actual user typing
    }}
    onChange={(_, v) => {
      if (typeof v === "string") onChange(v);
    }}
    popupIcon={<CalendarToday sx={{ fontSize: 16 }} />}
    renderInput={(params) => (
      <TextField
        {...params}
        size={size}
        label={label}
        placeholder={placeholder}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.target.blur(); // ← commit on Enter the same way Tab/click-away does
          }
          params.inputProps?.onKeyDown?.(e); // preserve MUI's own Enter handling (highlighted option selection)
        }}
        sx={{
          bgcolor: "#fff",
          "& .MuiOutlinedInput-root": {
            borderRadius: "8px",
            "&:hover fieldset": { borderColor: T.accent },
            "&.Mui-focused fieldset": { borderColor: T.accent },
          },
          "& label.Mui-focused": { color: T.accent },
          ...sx,
        }}
      />
    )}
    renderOption={(props, option) => (
      <Box component="li" {...props} sx={{ fontSize: "0.875rem", fontWeight: 500, py: "6px !important", px: "14px !important", "&.Mui-focused,&:hover": { bgcolor: `${T.accentFaint} !important`, color: T.accent } }}>
        <CalendarToday sx={{ fontSize: 14, mr: 1, opacity: 0.5 }} />
        {option}
      </Box>
    )}
    PaperComponent={({ children, ...p }) => (
      <Paper {...p} elevation={4} sx={{ borderRadius: "10px", border: `1px solid ${T.accentBorder}`, overflow: "hidden", mt: 0.5 }}>
        {children}
      </Paper>
    )}
  />
);
// ─────────────────────────────────────────────────────────────────────────────
// TIME PICKER FIELD
// ─────────────────────────────────────────────────────────────────────────────
const TimePickerField = ({ value, onChange, label, size = "small", disabled = false, accentColor = T.accent }) => {
  const parseVal = (v) => {
    if (!v || !String(v).trim()) return { hh: "", mm: "", ss: "", ampm: "AM" };
    const m = String(v).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
    if (!m) return { hh: "", mm: "", ss: "", ampm: "AM" };
    return { hh: m[1].padStart(2, "0"), mm: m[2], ss: m[3] || "00", ampm: (m[4] || "AM").toUpperCase() };
  };
  const init = parseVal(value);
  const [hh, setHh] = useState(init.hh);
  const [mm, setMm] = useState(init.mm);
  const [ss, setSs] = useState(init.ss);
  const [ampm, setAmpm] = useState(init.ampm);
  const [focused, setFocused] = useState(false);
  const [anchorEl, setAnchorEl] = useState(null);
  const lastEmittedRef = useRef(value);
  const hhRef = useRef(null);
  const mmRef = useRef(null);
  const ssRef = useRef(null);

  useEffect(() => {
    if (value !== lastEmittedRef.current) {
      const { hh: h, mm: m, ss: s, ampm: a } = parseVal(value);
      setHh(h); setMm(m); setSs(s); setAmpm(a);
      lastEmittedRef.current = value;
    }
  }, [value]);

  const emit = useCallback((h, m, s, a) => {
    const empty = !h && !m && !s;
    const out = empty ? "" : `${(h || "00").padStart(2, "0")}:${(m || "00").padStart(2, "0")}:${(s || "00").padStart(2, "0")} ${a}`;
    lastEmittedRef.current = out;
    onChange(out);
  }, [onChange]);

  const segStyle = {
    width: 24, textAlign: "center", border: "none", outline: "none",
    background: "transparent", fontSize: "0.82rem", fontFamily: "monospace",
    fontWeight: 600, color: disabled ? "#aaa" : T.text, padding: 0,
    cursor: disabled ? "not-allowed" : "text",
  };
  const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
  const MINUTES = ["00", "15", "30", "45"];
  const isEmpty = !hh && !mm && !ss;

  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.4, width: "100%" }}>
      <Box
        onClick={() => !disabled && hhRef.current?.focus()}
        sx={{
          flex: 1, display: "flex", alignItems: "center", minWidth: 0,
          px: 1, py: 0.65,
          border: `1px solid ${focused ? accentColor : "rgba(0,0,0,0.23)"}`,
          borderRadius: "4px",
          boxShadow: focused ? `0 0 0 1px ${accentColor}` : "none",
          transition: "border-color 0.15s, box-shadow 0.15s",
          bgcolor: disabled ? "#f5f5f5" : "#fff",
          cursor: disabled ? "not-allowed" : "text",
          position: "relative",
        }}
      >
        {label && (
          <Box component="span" sx={{ position: "absolute", top: -8, left: 7, px: 0.4, bgcolor: disabled ? "#f5f5f5" : "#fff", fontSize: "0.62rem", color: focused ? accentColor : "rgba(0,0,0,0.55)", lineHeight: 1, pointerEvents: "none", transition: "color 0.15s", whiteSpace: "nowrap" }}>
            {label}
          </Box>
        )}
        <input
          ref={hhRef} type="text" inputMode="numeric" maxLength={2} placeholder="HH" value={hh} disabled={disabled}
          onChange={(e) => { const r = e.target.value.replace(/\D/g, "").slice(0, 2); setHh(r); emit(r, mm, ss, ampm); if (r.length === 2) { mmRef.current?.focus(); mmRef.current?.select(); } }}
          onBlur={(e) => { setFocused(false); const v = e.target.value.replace(/\D/g, ""); const p = v ? v.padStart(2, "0") : ""; setHh(p); emit(p, mm, ss, ampm); }}
          onFocus={(e) => { setFocused(true); e.target.select(); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" && e.target.selectionStart === e.target.value.length) { e.preventDefault(); mmRef.current?.focus(); mmRef.current?.select(); }
            if (e.key === ":") { e.preventDefault(); mmRef.current?.focus(); mmRef.current?.select(); }
          }}
          style={segStyle}
        />
        <span style={{ fontSize: "0.82rem", fontFamily: "monospace", color: "#bbb", lineHeight: 1, margin: "0 1px", userSelect: "none" }}>:</span>
        <input
          ref={mmRef} type="text" inputMode="numeric" maxLength={2} placeholder="MM" value={mm} disabled={disabled}
          onChange={(e) => { const r = e.target.value.replace(/\D/g, "").slice(0, 2); setMm(r); emit(hh, r, ss, ampm); if (r.length === 2) { ssRef.current?.focus(); ssRef.current?.select(); } }}
          onBlur={(e) => { setFocused(false); const v = e.target.value.replace(/\D/g, ""); const p = v ? v.padStart(2, "0") : ""; setMm(p); emit(hh, p, ss, ampm); }}
          onFocus={(e) => { setFocused(true); e.target.select(); }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !mm) { e.preventDefault(); hhRef.current?.focus(); hhRef.current?.select(); }
            if (e.key === "ArrowLeft" && e.target.selectionStart === 0) { e.preventDefault(); hhRef.current?.focus(); hhRef.current?.select(); }
            if (e.key === "ArrowRight" && e.target.selectionStart === e.target.value.length) { e.preventDefault(); ssRef.current?.focus(); ssRef.current?.select(); }
            if (e.key === ":") { e.preventDefault(); ssRef.current?.focus(); ssRef.current?.select(); }
          }}
          style={segStyle}
        />
        <span style={{ display: "none", fontSize: "0.82rem", fontFamily: "monospace", color: "#bbb", lineHeight: 1, margin: "0 1px", userSelect: "none" }}>:</span>
        <input
          ref={ssRef} type="text" inputMode="numeric" maxLength={2} placeholder="SS" value={ss} disabled={disabled}
          onChange={(e) => { const r = e.target.value.replace(/\D/g, "").slice(0, 2); setSs(r); emit(hh, mm, r, ampm); }}
          onBlur={(e) => { setFocused(false); const v = e.target.value.replace(/\D/g, ""); const p = v ? v.padStart(2, "0") : ""; setSs(p); emit(hh, mm, p, ampm); }}
          onFocus={(e) => { setFocused(true); e.target.select(); }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !ss) { e.preventDefault(); mmRef.current?.focus(); mmRef.current?.select(); }
            if (e.key === "ArrowLeft" && e.target.selectionStart === 0) { e.preventDefault(); mmRef.current?.focus(); mmRef.current?.select(); }
          }}
          style={{ ...segStyle, display: "none" }}
        />
      </Box>

      <Select
        size={size}
        value={ampm}
        onChange={(e) => { setAmpm(e.target.value); emit(hh, mm, ss, e.target.value); }}
        disabled={disabled}
        renderValue={(v) => v}
        sx={{
          fontSize: "0.78rem", fontWeight: 700, minWidth: 58, width: 58,
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: accentColor },
          color: ampm === "AM" ? "#1565c0" : accentColor,
          "& .MuiSelect-select": { px: 1, py: 0.85, pr: "24px !important" },
          "& .MuiSelect-icon": { right: 2, fontSize: "1rem" },
        }}
      >
        <MenuItem value="AM" sx={{ fontSize: "0.82rem", fontWeight: 700, color: "#1565c0" }}>AM</MenuItem>
        <MenuItem value="PM" sx={{ fontSize: "0.82rem", fontWeight: 700, color: T.accent }}>PM</MenuItem>
      </Select>

      <Tooltip title="Quick pick">
        <span>
          <IconButton
            size="small" disabled={disabled}
            onClick={(e) => setAnchorEl(e.currentTarget)}
            sx={{ color: alpha(accentColor, 0.7), p: 0.5, "&:hover": { color: accentColor, bgcolor: alpha(accentColor, 0.08) } }}
          >
            <AccessTime fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>

      {!isEmpty && (
        <Tooltip title="Clear">
          <IconButton
            size="small" disabled={disabled}
            onClick={() => { setHh(""); setMm(""); setSs(""); setAmpm("AM"); lastEmittedRef.current = ""; onChange(""); }}
            sx={{ color: alpha("#000", 0.35), p: 0.5, "&:hover": { color: "#c62828", bgcolor: alpha("#c62828", 0.08) } }}
          >
            <Close fontSize="small" />
          </IconButton>
        </Tooltip>
      )}

      <Popover
        open={Boolean(anchorEl)} anchorEl={anchorEl} onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        PaperProps={{
          sx: {
            borderRadius: 2, boxShadow: "0 8px 32px rgba(0,0,0,0.22)",
            border: `1px solid ${alpha(accentColor, 0.18)}`,
            p: 0, width: 300, maxHeight: 340, overflow: "hidden",
            display: "flex", flexDirection: "column",
          },
        }}
      >
        <Box sx={{ bgcolor: accentColor, px: 2, py: 1, flexShrink: 0 }}>
          <Typography sx={{ color: "#fff", fontWeight: 700, fontSize: "0.78rem", letterSpacing: "0.5px", textTransform: "uppercase" }}>
            Quick Pick
          </Typography>
        </Box>
        <Box sx={{ overflowY: "auto", flex: 1 }}>
          {["AM", "PM"].map((ap) => (
            <Box key={ap}>
              <Box sx={{ px: 2, py: 0.6, bgcolor: ap === "AM" ? "#e3f0fb" : "#f7f0f0", position: "sticky", top: 0, zIndex: 1 }}>
                <Typography sx={{ fontSize: "0.7rem", fontWeight: 800, color: ap === "AM" ? "#1565c0" : accentColor, letterSpacing: "0.6px" }}>
                  {ap}
                </Typography>
              </Box>
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: "3px", px: 1.25, py: 0.75 }}>
                {HOURS.map((h) =>
                  MINUTES.map((min) => (
                    <Button
                      key={`${h}${min}${ap}`} size="small"
                      onClick={() => { setHh(h); setMm(min); setSs("00"); setAmpm(ap); emit(h, min, "00", ap); setAnchorEl(null); }}
                      sx={{
                        minWidth: 0, height: 26, fontSize: "0.68rem", fontWeight: 600,
                        fontFamily: "monospace", px: 0, borderRadius: 1, textTransform: "none",
                        bgcolor: alpha(ap === "AM" ? "#1565c0" : accentColor, 0.06),
                        color: ap === "AM" ? "#1565c0" : accentColor,
                        border: `1px solid ${alpha(ap === "AM" ? "#1565c0" : accentColor, 0.18)}`,
                        "&:hover": { bgcolor: alpha(ap === "AM" ? "#1565c0" : accentColor, 0.18), transform: "scale(1.05)" },
                        transition: "all 0.1s ease",
                      }}
                    >
                      {h}:{min}
                    </Button>
                  )),
                )}
              </Box>
            </Box>
          ))}
        </Box>
        <Box sx={{ px: 2, py: 0.75, borderTop: `1px solid ${alpha(accentColor, 0.12)}`, display: "flex", justifyContent: "flex-end", flexShrink: 0, bgcolor: "#fafafa" }}>
          <Button size="small" onClick={() => setAnchorEl(null)} sx={{ fontSize: "0.72rem", color: "#555", textTransform: "none", minWidth: 0, px: 1.5 }}>
            Close
          </Button>
        </Box>
      </Popover>
    </Box>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// UTILITY FUNCTIONS
// ─────────────────────────────────────────────────────────────────────────────
const getAuthHeaders = () => ({
  headers: {
    Authorization: `Bearer ${localStorage.getItem("token")}`,
    "Content-Type": "application/json",
  },
});

// [CHANGE L] Mirrors DailyTimeRecordSupervisor.jsx's getUserRole — reads the
// role claim straight from the JWT so the tech-admin bypass in hasPermission
// below doesn't depend on any async page-access call.
const getUserRole = () => {
  try {
    const token = localStorage.getItem("token");
    if (!token) return null;
    return JSON.parse(atob(token.split(".")[1])).role || null;
  } catch {
    return null;
  }
};

const countUniqueSchedules = (rows) => {
  const keys = new Set();
  for (const r of rows || []) {
    const s = normalizeDateStr(r?.startDate);
    const e = normalizeDateStr(r?.endDate);
    if (s && e) keys.add(`${s}|${e}`);
  }
  return keys.size;
};

const officialTimeGetConfig = (skipAudit = false) => ({
  ...getAuthHeaders(),
  ...(skipAudit ? { params: { skipAudit: "1" } } : {}),
});

const formatDateOnly = (val) => {
  if (!val) return "—";
  const s = String(val).split("T")[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const formatDateLong = (val) => {
  if (!val) return "";
  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  const s = String(val).split("T")[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split("-").map(Number);
    return `${months[m - 1]} ${String(d).padStart(2, "0")}, ${y}`;
  }
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return `${months[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}, ${d.getFullYear()}`;
};

const formatWriteAccessCountdown = (endAt, nowMs = Date.now()) => {
  if (!endAt) return null;
  const end = new Date(endAt);
  if (Number.isNaN(end.getTime())) return null;
  const remaining = end.getTime() - nowMs;
  const dayMs = 24 * 60 * 60 * 1000;
  if (remaining <= 0) {
    return { expired: true, urgent: true, label: "Write access ended", remainingMs: remaining, days: 0, hours: 0, minutes: 0 };
  }
  const d = Math.floor(remaining / dayMs);
  const h = Math.floor((remaining % dayMs) / (60 * 60 * 1000));
  const m = Math.floor((remaining % (60 * 60 * 1000)) / 60000);
  const label = d > 0 ? `${d}d ${h}h remaining` : h > 0 ? `${h}h ${m}m remaining` : `${m}m remaining`;
  return { expired: false, urgent: remaining <= 7 * dayMs, label, remainingMs: remaining, days: d, hours: h, minutes: m };
};

const formatPeriodBoundary = (val) => {
  if (!val) return "";
  const raw = String(val);
  const hasTimeComponent =
    /T\d{1,2}:\d{2}/.test(raw) ||
    /\b\d{1,2}:\d{2}(?::\d{2})?\s*(AM|PM)\b/i.test(raw);
  if (hasTimeComponent) return formatDateTimeLong(val) || formatDateLong(val) || formatDateOnly(val);
  return formatDateLong(val) || formatDateOnly(val);
};

// Period shown on a Past Periods row; falls back to when the assignment was made/ended
const pastPeriodText = (p) => {
  const start = formatDateTimeLong(p.startDate);
  const end = formatDateTimeLong(p.endDate);
  if (start || end) return `${start || "No start date"} – ${end || "No end date"}`;
  const from = formatDateTimeLong(p.assignedAt);
  const to = formatDateTimeLong(p.endedAt);
  if (!from && !to) return "No period set";
  return `${from || "—"} – ${to || "Present"}`;
};

const formatDateTimeLong = (val) => {
  if (!val) return "";
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${months[d.getMonth()]} ${String(d.getDate()).padStart(2, "0")}, ${d.getFullYear()} ${String(hours).padStart(2, "0")}:${minutes} ${ampm}`;
};

const CoverageRing = ({ value, size = 86, stroke = 8 }) => {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (pct / 100) * c;
  const tone = pct >= 90 ? "#2e7d32" : pct >= 50 ? T.accent : "#c17f24";
  return (
    <Box sx={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(109,35,35,0.10)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth={stroke}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: "stroke-dashoffset 0.6s ease" }}
        />
      </svg>
      <Box sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center" }}>
        <Box sx={{ textAlign: "center" }}>
          <Typography sx={{ fontWeight: 900, fontSize: "1.12rem", color: T.accent, lineHeight: 1, letterSpacing: "-0.03em" }}>
            {pct}%
          </Typography>
          <Typography sx={{ fontSize: "0.56rem", fontWeight: 800, color: T.muted, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            set
          </Typography>
        </Box>
      </Box>
    </Box>
  );
};

const StatTile = ({ label, value, hint, icon: Icon, tone }) => (
  <Box
    sx={{
      flex: 1,
      minWidth: 0,
      px: 1.6,
      py: 1.35,
      borderRadius: 2.5,
      bgcolor: tone.bg,
      border: `1px solid ${tone.border}`,
    }}
  >
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.7, mb: 0.55 }}>
      <Icon sx={{ fontSize: 15, color: tone.fg }} />
      <Typography sx={{ fontSize: "0.6rem", fontWeight: 800, color: tone.fg, letterSpacing: "0.07em", textTransform: "uppercase" }}>
        {label}
      </Typography>
    </Box>
    <Typography sx={{ fontSize: "1.5rem", fontWeight: 900, color: T.text, lineHeight: 1, letterSpacing: "-0.04em", fontVariantNumeric: "tabular-nums" }}>
      {value}
    </Typography>
    {hint && (
      <Typography sx={{ mt: 0.4, fontSize: "0.66rem", fontWeight: 600, color: T.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {hint}
      </Typography>
    )}
  </Box>
);

const TimeUnit = ({ value, unit, alert }) => (
  <Box sx={{ textAlign: "center" }}>
    <Box
      sx={{
        minWidth: 46,
        px: 0.75,
        py: 0.65,
        borderRadius: 1.5,
        bgcolor: alert ? "rgba(180,83,9,0.10)" : "rgba(255,255,255,0.72)",
        border: `1px solid ${alert ? "rgba(180,83,9,0.22)" : "rgba(255,255,255,0.55)"}`,
      }}
    >
      <Typography sx={{ fontSize: "1.1rem", fontWeight: 900, color: alert ? "#b45309" : T.accent, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
        {String(value ?? 0).padStart(2, "0")}
      </Typography>
    </Box>
    <Typography sx={{ mt: 0.35, fontSize: "0.56rem", fontWeight: 800, color: T.muted, letterSpacing: "0.08em", textTransform: "uppercase" }}>
      {unit}
    </Typography>
  </Box>
);

const SupervisorAssignmentStats = ({
  coverage,
  writeAccess,
  supervisorStatus,
  nowTick,
}) => {
  const pct = coverage.total > 0 ? Math.round((coverage.withSchedule / coverage.total) * 100) : 0;
  const startAt = supervisorStatus?.startAt || supervisorStatus?.start;
  const endAt = supervisorStatus?.endAt || supervisorStatus?.end;
  const windowPct = (() => {
    const start = new Date(startAt).getTime();
    const end = new Date(endAt).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    return Math.min(100, Math.max(0, ((nowTick - start) / (end - start)) * 100));
  })();
  const expired = Boolean(writeAccess?.expired);
  const urgent = Boolean(writeAccess?.urgent && !expired);
  const accessTone = expired
    ? { fg: T.accent, bg: "linear-gradient(180deg, #fdf5f5 0%, #f8ecec 100%)", border: T.accentBorder, label: "View only" }
    : urgent
      ? { fg: "#b45309", bg: "linear-gradient(180deg, #fffaf0 0%, #fff4e0 100%)", border: "rgba(180,83,9,0.22)", label: "Write access ending" }
      : { fg: "#1b5e20", bg: "linear-gradient(180deg, #f4faf4 0%, #e8f5e9 100%)", border: "rgba(46,125,50,0.18)", label: "Write access active" };

  return (
    <Box
      sx={{
        px: { xs: 2, md: 3.5 },
        py: { xs: 1.75, md: 2 },
        bgcolor: "#fff",
        borderTop: `1px solid ${T.divider}`,
        display: "grid",
        gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", xl: "minmax(220px, 260px) minmax(0, 1fr) minmax(260px, 320px)" },
        gridTemplateAreas: {
          xs: `"cover" "stats" "access"`,
          md: `"cover access" "stats stats"`,
          xl: `"cover stats access"`,
        },
        gap: { xs: 1.5, md: 2 },
        alignItems: "stretch",
      }}
    >
      <Box sx={{ gridArea: "cover", display: "flex", alignItems: "center", gap: 1.6, minWidth: 0 }}>
        <CoverageRing value={pct} />
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: "0.78rem", fontWeight: 900, color: T.accent, lineHeight: 1.2 }}>
            Official Time coverage
          </Typography>
          <Typography sx={{ fontSize: "0.7rem", fontWeight: 600, color: T.muted, mt: 0.4, lineHeight: 1.35 }}>
            {coverage.total > 0
              ? `${coverage.withSchedule} of ${coverage.total} employees have a default schedule`
              : "Coverage will appear once department staff load"}
          </Typography>
        </Box>
      </Box>

      <Box sx={{ gridArea: "stats", display: "flex", gap: 1, minWidth: 0 }}>
        <StatTile
          label="Staff"
          value={coverage.total}
          hint="In your departments"
          icon={PeopleAlt}
          tone={{ fg: T.accent, bg: T.accentFaint, border: T.accentBorder }}
        />
        <StatTile
          label="Scheduled"
          value={coverage.withSchedule}
          hint="Has Official Time"
          icon={EventAvailable}
          tone={{ fg: "#1b5e20", bg: "rgba(46,125,50,0.06)", border: "rgba(46,125,50,0.18)" }}
        />
        <StatTile
          label="Missing"
          value={coverage.missing}
          hint={coverage.missing ? "Need a schedule" : "All set"}
          icon={EventBusy}
          tone={
            coverage.missing
              ? { fg: "#b45309", bg: "#fff8ed", border: "rgba(180,83,9,0.22)" }
              : { fg: "#1b5e20", bg: "rgba(46,125,50,0.06)", border: "rgba(46,125,50,0.18)" }
          }
        />
      </Box>

      <Box
        sx={{
          gridArea: "access",
          px: 1.7,
          py: 1.4,
          borderRadius: 2.5,
          background: accessTone.bg,
          border: `1px solid ${accessTone.border}`,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 1,
          minWidth: 0,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.6, minWidth: 0 }}>
          {expired
            ? <Visibility sx={{ fontSize: 16, color: accessTone.fg }} />
            : <AccessTime sx={{ fontSize: 16, color: accessTone.fg }} />}
          <Typography sx={{ fontSize: "0.6rem", fontWeight: 800, color: accessTone.fg, letterSpacing: "0.06em", textTransform: "uppercase", whiteSpace: "nowrap" }}>
            {accessTone.label}
          </Typography>
        </Box>

        {expired ? (
          <Typography sx={{ fontSize: "0.82rem", fontWeight: 800, color: T.accent, lineHeight: 1.3 }}>
            Ended {formatPeriodBoundary(endAt) || "—"}
          </Typography>
        ) : writeAccess ? (
          <Box sx={{ display: "flex", alignItems: "flex-start", gap: 0.8 }}>
            <TimeUnit value={writeAccess.days} unit="days" alert={urgent} />
            <TimeUnit value={writeAccess.hours} unit="hrs" alert={urgent} />
            <TimeUnit value={writeAccess.minutes} unit="min" alert={urgent} />
          </Box>
        ) : (
          <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, color: T.muted }}>No assignment window</Typography>
        )}

        {windowPct != null && (
          <Box>
            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1, mb: 0.4 }}>
              <Typography sx={{ fontSize: "0.56rem", fontWeight: 700, color: T.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {formatPeriodBoundary(startAt) || "Start"}
              </Typography>
              <Typography sx={{ fontSize: "0.56rem", fontWeight: 700, color: T.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {formatPeriodBoundary(endAt) || "End"}
              </Typography>
            </Box>
            <LinearProgress
              variant="determinate"
              value={expired ? 100 : windowPct}
              sx={{
                height: 7,
                borderRadius: 99,
                bgcolor: "rgba(0,0,0,0.08)",
                "& .MuiLinearProgress-bar": {
                  borderRadius: 99,
                  bgcolor: expired ? T.accent : urgent ? "#d97706" : "#2e7d32",
                },
              }}
            />
          </Box>
        )}
      </Box>
    </Box>
  );
};

const formatScheduleDisplayText = (academicYear) => {
  if (!academicYear) return "—";
  const str = String(academicYear).trim();
  const yearsMatch = str.match(/(\d{4})\s*-\s*(\d{4})/);
  const semesterMatch =
    str.match(/(1st|2nd|Summer|Vacation|Christmas|Midyear|Enrollment)\s+\w+/i) ||
    str.match(/(1st|2nd|Summer|Vacation|Christmas|Midyear|Enrollment)/i);
  if (yearsMatch) {
    const years = `${yearsMatch[1]} - ${yearsMatch[2]}`;
    const semester = semesterMatch ? semesterMatch[0].trim() : "";
    return semester ? `${semester} S.Y ${years}` : `S.Y ${years}`;
  }
  return str;
};

const normalizeDateStr = (val) => {
  if (!val) return "";
  const s = String(val).split("T")[0];
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
};

const parseTimeToMinutes = (str) => {
  if (!str) return null;
  const m = String(str).trim().match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?\s*(AM|PM)$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3].toUpperCase();
  if (ap === "PM" && h !== 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
};

const formatMinutesToTime = (m) => {
  if (m == null || m < 0 || m >= 24 * 60) return "";
  const h = Math.floor(m / 60);
  const min = m % 60;
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 || 12;
  return `${h12}:${String(min).padStart(2, "0")} ${ap}`;
};

const checkTimeOverlaps = (rows) => {
  if (!rows?.length) return { valid: true };
  for (const row of rows) {
    const segs = [];
    const r = row || {};
    const push = (inKey, outKey, label) => {
      const s = parseTimeToMinutes(r[inKey]);
      const e = parseTimeToMinutes(r[outKey]);
      if (s != null && e != null && s < e && !(s === 0 && e === 12 * 60)) segs.push({ start: s, end: e, label });
    };
    const tIn = parseTimeToMinutes(r.officialTimeIN);
    const tOut = parseTimeToMinutes(r.officialTimeOUT);
    const bIn = parseTimeToMinutes(r.officialBreaktimeIN);
    const bOut = parseTimeToMinutes(r.officialBreaktimeOUT);
    if (tIn != null && tOut != null && tIn < tOut) {
      if (bIn != null && bOut != null && bIn > tIn && bOut < tOut && bIn < bOut) {
        if (tIn < bIn) segs.push({ start: tIn, end: bIn, label: "Work Days" });
        if (bOut < tOut) segs.push({ start: bOut, end: tOut, label: "Work Days" });
      } else segs.push({ start: tIn, end: tOut, label: "Work Days" });
    }
    push("officialHonorariumTimeIN", "officialHonorariumTimeOUT", "Honorarium");
    push("officialServiceCreditTimeIN", "officialServiceCreditTimeOUT", "Service Credits");
    push("officialOverTimeIN", "officialOverTimeOUT", "Overtime");
    for (let a = 0; a < segs.length; a++)
      for (let b = a + 1; b < segs.length; b++)
        if (segs[a].start < segs[b].end && segs[b].start < segs[a].end)
          return { valid: false, day: r.day, segmentA: segs[a], segmentB: segs[b] };
  }
  return { valid: true };
};

const deepClone = (o) => JSON.parse(JSON.stringify(o));
const computeChecksum = (data) => {
  const s = JSON.stringify(data);
  let h = 5381;
  for (let i = 0; i < s.length; i++) { h = ((h << 5) + h) ^ s.charCodeAt(i); h = h >>> 0; }
  return h;
};

const DAYS_ORDER = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];

// ─────────────────────────────────────────────────────────────────────────────
// [CHANGE A] makeDefaultRow — weekends default to blank for all time fields
// ─────────────────────────────────────────────────────────────────────────────
const makeDefaultRow = (employeeID, day) => {
  const isWeekend = day === "Saturday" || day === "Sunday";
  return {
    employeeID,
    day,
    officialTimeIN:              isWeekend ? "" : "08:00:00 AM",
    officialBreaktimeIN:         isWeekend ? "" : "00:00:00 AM",
    officialBreaktimeOUT:        isWeekend ? "" : "00:00:00 PM",
    officialTimeOUT:             isWeekend ? "" : "05:00:00 PM",
    officialHonorariumTimeIN:    isWeekend ? "" : "00:00:00 AM",
    officialHonorariumTimeOUT:   isWeekend ? "" : "00:00:00 PM",
    officialServiceCreditTimeIN: isWeekend ? "" : "00:00:00 AM",
    officialServiceCreditTimeOUT:isWeekend ? "" : "00:00:00 AM",
    officialOverTimeIN:          isWeekend ? "" : "00:00:00 AM",
    officialOverTimeOUT:         isWeekend ? "" : "00:00:00 PM",
    breaktime: "",
  };
};

const TIME_FIELDS = {
  workDays: [
    { key: "officialTimeIN", label: "Time In" },
    { key: "officialBreaktimeIN", label: "Break In" },
    { key: "officialBreaktimeOUT", label: "Break Out" },
    { key: "officialTimeOUT", label: "Time Out" },
  ],
  honorarium: [
    { key: "officialHonorariumTimeIN", label: "Honorarium In" },
    { key: "officialHonorariumTimeOUT", label: "Honorarium Out" },
  ],
  serviceCredits: [
    { key: "officialServiceCreditTimeIN", label: "SC In" },
    { key: "officialServiceCreditTimeOUT", label: "SC Out" },
  ],
  overtime: [
    { key: "officialOverTimeIN", label: "OT In" },
    { key: "officialOverTimeOUT", label: "OT Out" },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// ACTION BUTTON — reusable labeled pill button for row actions
// ─────────────────────────────────────────────────────────────────────────────
const ActionBtn = ({ onClick, disabled, icon: Icon, label, variant = "default", tooltip }) => {
  const styles = {
    default: { color: disabled ? T.faint : T.faint, borderColor: T.divider, bgcolor: "transparent", hoverBg: "rgba(0,0,0,0.05)" },
    clear:   { color: "#a32d2d", borderColor: "rgba(198,40,40,0.3)", bgcolor: "rgba(198,40,40,0.04)", hoverBg: "rgba(198,40,40,0.10)" },
    copy:    { color: T.accent, borderColor: alpha(T.accent, 0.32), bgcolor: T.accentFaint, hoverBg: alpha(T.accent, 0.12) },
    apply:   { color: "#185fa5", borderColor: "rgba(21,101,192,0.32)", bgcolor: "rgba(21,101,192,0.05)", hoverBg: "rgba(21,101,192,0.12)" },
    // [CHANGE B] new variant for Fill Break
    break:   { color: "#6a1f8a", borderColor: "rgba(106,31,138,0.32)", bgcolor: "rgba(106,31,138,0.05)", hoverBg: "rgba(106,31,138,0.13)" },
  };
  const s = styles[variant] || styles.default;

  const btn = (
    <Button
      size="small"
      onClick={onClick}
      disabled={disabled}
      startIcon={<Icon sx={{ fontSize: "13px !important" }} />}
      sx={{
        fontSize: "0.66rem", fontWeight: 600, textTransform: "none",
        px: 0.9, py: 0.35, borderRadius: "6px",
        border: `0.5px solid ${disabled ? T.divider : s.borderColor}`,
        color: disabled ? T.faint : s.color,
        bgcolor: disabled ? "transparent" : s.bgcolor,
        minWidth: 0, lineHeight: 1.4, whiteSpace: "nowrap", gap: 0.4,
        "& .MuiButton-startIcon": { mr: 0.4 },
        "&:hover": { bgcolor: disabled ? "transparent" : s.hoverBg, borderColor: disabled ? T.divider : s.borderColor },
        "&.Mui-disabled": { opacity: 0.38, color: T.faint, borderColor: T.divider, bgcolor: "transparent" },
        transition: "background 0.12s, border-color 0.12s",
      }}
    >
      {label}
    </Button>
  );

  return tooltip && !disabled ? (
    <Tooltip title={tooltip} placement="top" arrow><span>{btn}</span></Tooltip>
  ) : btn;
};

// ─────────────────────────────────────────────────────────────────────────────
// SCHEDULE TIME ROWS
// [CHANGE B] Added fillBreak helper + "Fill break" ActionBtn on Work Days tab
// ─────────────────────────────────────────────────────────────────────────────
const ScheduleTimeRows = ({ records, onChangeRecord, scheduleView, readOnly = false, changedCells = null }) => {
  const fields = TIME_FIELDS[scheduleView] || TIME_FIELDS.workDays;

  const rowHasValues = (record) =>
    fields.some((f) => record[f.key] && record[f.key] !== "");

  const rowMatchesAbove = (index) => {
    if (index === 0) return false;
    const above = records[index - 1];
    const current = records[index];
    return fields.every((f) => (above[f.key] || "") === (current[f.key] || ""));
  };

  const clearRow = (index) => {
    fields.forEach((f) => onChangeRecord(index, f.key, ""));
  };

  const copyFromAbove = (index) => {
    const above = records[index - 1];
    fields.forEach((f) => onChangeRecord(index, f.key, above[f.key] || ""));
  };

  const applyToAllBelow = (fromIndex) => {
    const source = records[fromIndex];
    for (let i = fromIndex + 1; i < records.length; i++) {
      fields.forEach((f) => onChangeRecord(i, f.key, source[f.key] || ""));
    }
  };

  // [CHANGE B] Fill Break In + Break Out with defaults if they are empty
  const isNoTimeValue = (v) =>
    !v || v === "" || /^00:00:00\s*(AM|PM)$/i.test(String(v).trim());

  const fillBreak = (index) => {
    const row = records[index];
    const breakInVal  = isNoTimeValue(row.officialBreaktimeIN)  ? "12:00:00 PM" : row.officialBreaktimeIN;
    const breakOutVal = isNoTimeValue(row.officialBreaktimeOUT) ? "01:00:00 PM" : row.officialBreaktimeOUT;
    onChangeRecord(index, "officialBreaktimeIN",  breakInVal);
    onChangeRecord(index, "officialBreaktimeOUT", breakOutVal);
  };

  // [CHANGE B] Button appears whenever BOTH break fields have no real time set —
  // either truly empty (weekends), OR still at the "00:00:00 AM/PM" placeholder
  // default used on weekdays. Either way, the user hasn't set a real break yet.
  const breakIsEmpty = (index) => {
    const row = records[index];
    return isNoTimeValue(row.officialBreaktimeIN) && isNoTimeValue(row.officialBreaktimeOUT);
  };

  return (
    <>
      <TableHead>
  <TableRow sx={{ bgcolor: T.accent }}>
    <TableCell
      sx={{
        color: "#fff", fontWeight: 700, fontSize: "0.75rem", py: 1.25,
        width: 100, position: "sticky", top: 0, zIndex: 1, bgcolor: T.accent,
      }}
    >
      Day
    </TableCell>

    {fields.map((f) => (
      <TableCell
        key={f.key}
        sx={{
          color: "#fff", fontWeight: 700, fontSize: "0.75rem", py: 1.25,
          minWidth: readOnly ? 130 : 170, position: "sticky", top: 0, zIndex: 1, bgcolor: T.accent,
        }}
      >
        {f.label}
      </TableCell>
    ))}

    {!readOnly && (
      <TableCell
        sx={{
          color: "#fff", fontWeight: 700, fontSize: "0.75rem", py: 1.25,
          width: 220, position: "sticky", top: 0, zIndex: 1, bgcolor: T.accent,
        }}
      >
        Actions
      </TableCell>
    )}
  </TableRow>
</TableHead>

<TableBody>
  {records.map((record, index) => {
    const hasValues        = rowHasValues(record);
    const aboveHasValues   = index > 0 && rowHasValues(records[index - 1]);
    const matchesAbove     = !readOnly && rowMatchesAbove(index);
    const canCopyFromAbove = !readOnly && index > 0 && aboveHasValues && !matchesAbove;
    const isLastRow        = index === records.length - 1;
    const showFillBreak    = !readOnly && scheduleView === "workDays" && breakIsEmpty(index);

    return (
      <TableRow
        key={record.day || index}
        sx={{ "&:nth-of-type(even)": { bgcolor: T.rowOdd }, "&:hover": { bgcolor: T.rowHover } }}
      >
        <TableCell sx={{ fontWeight: 700, color: T.text, fontSize: "0.82rem", py: 0.75, verticalAlign: "middle" }}>
          {record.day}
        </TableCell>

        {fields.map((f) => {
          const isChanged = changedCells?.has(`${record.day}|${f.key}`);
          return (
            <TableCell
              key={f.key}
              sx={{
                py: 0.6,
                minWidth: readOnly ? 130 : 170,
                verticalAlign: "middle",
                bgcolor: isChanged ? "rgba(237,108,2,0.10)" : undefined,
                borderLeft: isChanged ? "2px solid #ed6c02" : undefined,
              }}
            >
              {readOnly ? (
                <Typography
                  sx={{
                    color: T.text,
                    fontSize: "0.82rem",
                    fontFamily: "monospace",
                    fontWeight: isChanged ? 700 : 400,
                  }}
                >
                  {record[f.key] || "—"}
                </Typography>
              ) : (
                <TimePickerField
                  value={record[f.key] || ""}
                  onChange={(val) => onChangeRecord(index, f.key, val)}
                  accentColor={T.accent}
                />
              )}
            </TableCell>
          );
        })}

        {!readOnly && (
          <TableCell sx={{ py: 0.6, verticalAlign: "middle" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.6, flexWrap: "nowrap" }}>
              <ActionBtn
                onClick={() => clearRow(index)}
                disabled={!hasValues}
                icon={ClearAll}
                label="Clear row"
                variant="clear"
                tooltip={`Clear all ${scheduleView} times for ${record.day}`}
              />
              {showFillBreak && (
                <ActionBtn
                  onClick={() => fillBreak(index)}
                  icon={AccessTime}
                  label="Fill break"
                  variant="break"
                  tooltip={`Auto-fill Break In (12:00 PM) & Break Out (1:00 PM) for ${record.day}`}
                />
              )}
              {canCopyFromAbove && (
                <ActionBtn
                  onClick={() => copyFromAbove(index)}
                  icon={ArrowBack}
                  label="Copy above"
                  variant="copy"
                  tooltip={`Copy ${records[index - 1].day}'s times to ${record.day}`}
                />
              )}
              {hasValues && !isLastRow && (
                <ActionBtn
                  onClick={() => applyToAllBelow(index)}
                  icon={ArrowForward}
                  label="Apply to all"
                  variant="apply"
                  tooltip={`Apply ${record.day}'s times to all days below`}
                />
              )}
            </Box>
          </TableCell>
        )}
      </TableRow>
    );
  })}
</TableBody>
    </>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// TAMPER WARNING BANNER
// ─────────────────────────────────────────────────────────────────────────────
const TamperWarningBanner = ({ onRestore }) => (
  <Box
    sx={{
      position: "fixed", top: 0, left: 0, right: 0, zIndex: 9999,
      bgcolor: "#7a0000", color: "#fff", px: 3, py: 1.5,
      display: "flex", alignItems: "center", justifyContent: "space-between",
      boxShadow: "0 4px 20px rgba(0,0,0,0.4)", borderBottom: "3px solid #ff4444",
    }}
  >
    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
      <WarningAmber sx={{ color: "#ffd180", fontSize: 22 }} />
      <Box>
        <Typography sx={{ fontWeight: 800, fontSize: "0.92rem", lineHeight: 1.2 }}>⚠ Data Tampering Detected</Typography>
        <Typography sx={{ fontSize: "0.78rem", opacity: 0.85, mt: 0.25 }}>Schedule data was modified outside the application.</Typography>
      </Box>
    </Box>
    <Button
      variant="outlined" size="small" onClick={onRestore}
      sx={{ borderColor: "#ffd180", color: "#ffd180", fontWeight: 700, textTransform: "none", fontSize: "0.8rem", flexShrink: 0, ml: 2, "&:hover": { bgcolor: "rgba(255,209,128,0.15)", borderColor: "#ffd180" } }}
    >
      Restore from Server
    </Button>
  </Box>
);

const UploadRestrictionNotice = ({ message }) => (
  <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, p: 1.5, mb: 1.5, bgcolor: "#fff5f5", border: "1px solid #ffcdd2", borderRadius: "10px" }}>
    <WarningAmber sx={{ color: "#c62828", fontSize: 18, mt: "1px", flexShrink: 0 }} />
    <Typography sx={{ fontSize: "0.78rem", color: "#7a0000", lineHeight: 1.55 }}>{message}</Typography>
  </Box>
);

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
const OfficialTimeFormSupervisor = ({
  embedded = false,
  initialContext = null,
  onClose,
} = {}) => {
  const { settings } = useSystemSettings();
  const { hasAccess, loading: accessLoading } = usePageAccess("official-time-supervisor");
  // Entries the backend writes for this page's requests name it as their source
  useEffect(() => pushAuditSource("Official Time (Supervisor)"), []);
  // [CHANGE L] Role read directly from the JWT, same as DailyTimeRecordSupervisor,
  // so the tech-admin bypass doesn't depend on any async call.
  const userRole = getUserRole();

  const showSingleView = true;
  const showAllUsers = false;

  const seedEmp = initialContext?.employee || null;
  const seedEmpNum = String(initialContext?.employeeNumber || seedEmp?.employeeNumber || "").trim();
  const [selectedEmployee, setSelectedEmployee] = useState(() =>
    seedEmpNum
      ? {
          employeeNumber: seedEmpNum,
          name: String(seedEmp?.name || seedEmp?.fullName || "").trim(),
          department: seedEmp?.department || "",
        }
      : null,
  );
  const [employeeID, setEmployeeID] = useState(seedEmpNum);
  const [records, setRecords] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [found, setFound] = useState(false);
  const [file, setFile] = useState(null);

  const [draftAcademicYear, setDraftAcademicYear] = useState("");
  const [draftSemester, setDraftSemester] = useState("");
  const [draftStartDate, setDraftStartDate] = useState("");
  const [draftEndDate, setDraftEndDate] = useState("");
  const draftStatus = "active";

  const [activeScheduleKey, setActiveScheduleKey] = useState(null);
  const [scheduleView, setScheduleView] = useState("workDays");

  const [showViewScheduleModal, setShowViewScheduleModal] = useState(false);
  const [pastPeriods, setPastPeriods] = useState([]);
    const [pastPeriodsLoading, setPastPeriodsLoading] = useState(false);

  const [showChangedEmployeesModal, setShowChangedEmployeesModal] = useState(false);
  const [selectedPastPeriod, setSelectedPastPeriod] = useState(null);
  const [changedEmployees, setChangedEmployees] = useState([]);
  const [changedEmployeesLoading, setChangedEmployeesLoading] = useState(false);

    // Merged dialog: left = changed-employee list, right = that employee's changed
  // schedule for the selected past period. Both panes live inside ONE dialog now.
  const [selectedChangedEmployee, setSelectedChangedEmployee] = useState(null);
  const [changedEmployeeDetail, setChangedEmployeeDetail] = useState(null); // { records, changedCells } — from the audit "changes" endpoint
  const [changedEmployeeDetailLoading, setChangedEmployeeDetailLoading] = useState(false);
  const [pastPeriodScheduleView, setPastPeriodScheduleView] = useState("workDays");
  // Full official-time record set for the selected changed employee, so the
  // right pane can show the SAME "Existing schedules" block-selector as the
  // main view — just read-only. changedCells only lights up when the block
  // being viewed is the one the audit endpoint actually flagged changes on.
  const [changedEmployeeAllRecords, setChangedEmployeeAllRecords] = useState([]);
  const [changedEmployeeActiveBlockKey, setChangedEmployeeActiveBlockKey] = useState(null);
  const [viewScheduleInfo, setViewScheduleInfo] = useState(null);
  const [viewScheduleRecords, setViewScheduleRecords] = useState([]);
  const [viewScheduleView, setViewScheduleView] = useState("workDays");
  const [isEditingViewSchedule, setIsEditingViewSchedule] = useState(false);
  const [editViewRecords, setEditViewRecords] = useState([]);
  const [editViewScheduleView, setEditViewScheduleView] = useState("workDays");
  const [editViewSaving, setEditViewSaving] = useState(false);
  const [editViewEndDate, setEditViewEndDate] = useState("");

  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [modalRecords, setModalRecords] = useState([]);
  const [modalScheduleView, setModalScheduleView] = useState("workDays");
  const [checkingOverlap, setCheckingOverlap] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [showWarningModal, setShowWarningModal] = useState(false);
  // { items, proceed } while the upload discrepancy warning is open
  const [discrepancyPrompt, setDiscrepancyPrompt] = useState(null);
  /** Confirm & Upload: list discrepancies first, upload only if the user continues. */
  const confirmWithDiscrepancyCheck = (result, proceed) => {
    const items = collectUploadDiscrepancies(result);
    if (!items.length) return proceed();
    setDiscrepancyPrompt({ items, proceed });
  };
  const [warningMessage, setWarningMessage] = useState("");
  const [warningOverlap, setWarningOverlap] = useState(null);

  const [allUsers, setAllUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [allUsersPage, setAllUsersPage] = useState(0);
  const [allUsersRowsPerPage, setAllUsersRowsPerPage] = useState(10);
  const [selectedUsers, setSelectedUsers] = useState(new Set());
  const [showBulkBlocksModal, setShowBulkBlocksModal] = useState(false);
  const [showBulkConfirmModal, setShowBulkConfirmModal] = useState(false);
  const [bulkScheduleBlocks, setBulkScheduleBlocks] = useState([]);
  const [bulkTargetEmployees, setBulkTargetEmployees] = useState([]);
  const [isBulkSchedule, setIsBulkSchedule] = useState(false);

  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewRecords, setPreviewRecords] = useState([]);
  const [previewViewScheduleView, setPreviewViewScheduleView] = useState("workDays");
  const [showAnalyzeModal, setShowAnalyzeModal] = useState(false);
  const [analyzeResult, setAnalyzeResult] = useState(null);
  const [analyzeEmployeeNames, setAnalyzeEmployeeNames] = useState({});
  const [analyzing, setAnalyzing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [uploadAcknowledgeChecked, setUploadAcknowledgeChecked] = useState(false);

  // ── Department-scoped upload ──
  const [deptFile, setDeptFile] = useState(null);
  const [deptUploadDepartment, setDeptUploadDepartment] = useState("");
  const [deptAnalyzing, setDeptAnalyzing] = useState(false);
  const [deptConfirming, setDeptConfirming] = useState(false);
  const [deptAnalyzeResult, setDeptAnalyzeResult] = useState(null);
  const [showDeptAnalyzeModal, setShowDeptAnalyzeModal] = useState(false);
  const [deptUploadAcknowledgeChecked, setDeptUploadAcknowledgeChecked] = useState(false);
  const [deptAnalyzeEmployeeNames, setDeptAnalyzeEmployeeNames] = useState({});

  // ── Employment-Category-scoped upload ──
  // Mirrors the Department-scoped upload state/handlers exactly, but scopes
  // the upload to a single employment_type_config.id instead of a department.
  const [catFile, setCatFile] = useState(null);
  const [catUploadCategory, setCatUploadCategory] = useState("");
  const [catAnalyzing, setCatAnalyzing] = useState(false);
  const [catConfirming, setCatConfirming] = useState(false);
  const [catAnalyzeResult, setCatAnalyzeResult] = useState(null);
  const [showCatAnalyzeModal, setShowCatAnalyzeModal] = useState(false);
  const [catUploadAcknowledgeChecked, setCatUploadAcknowledgeChecked] = useState(false);
  const [catAnalyzeEmployeeNames, setCatAnalyzeEmployeeNames] = useState({});

  const [supervisorDeptCtx, setSupervisorDeptCtx] = useState(null);

  const fetchSupervisorDeptContext = useCallback(async () => {
    const empty = { isSupervisor: false, departments: [] };
    const endpoints = [
      `${API_BASE_URL}/api/supervisor-dtr/context/me`,
      `${API_BASE_URL}/api/supervisor-leave/context/me`,
    ];
    let data = empty;
    for (const url of endpoints) {
      try {
        const r = await axios.get(url, getAuthHeaders());
        data = r.data || empty;
        if (data.isSupervisor || data.departments?.length > 0) break;
      } catch {
        /* try next endpoint */
      }
    }
    setSupervisorDeptCtx(data);
  }, []);

  useEffect(() => { fetchSupervisorDeptContext(); }, [fetchSupervisorDeptContext]);

  // ── Restored: active-employee schedule block derivations (used by the
  // main Single Employee panel — these were accidentally dropped when the
  // "Past Periods" changed-employee feature was merged in). ──
  const scheduleBlocks = useMemo(() => {
    const byKey = new Map();
    for (const r of records) {
      const key = `${normalizeDateStr(r.startDate)}|${normalizeDateStr(r.endDate)}`;
      if (!byKey.has(key)) byKey.set(key, { academicYear: r.academicYear, startDate: r.startDate, endDate: r.endDate, status: r.status, key });
    }
    return Array.from(byKey.values())
      .filter((v) => normalizeDateStr(v.startDate) || normalizeDateStr(v.endDate))
      .sort((a, b) => (String(b.status).toLowerCase() === "active" ? 1 : 0) - (String(a.status).toLowerCase() === "active" ? 1 : 0));
  }, [records]);

  const scheduleBlockRows = useMemo(() => {
    const rows = [];
    for (let i = 0; i < scheduleBlocks.length; i += 2) rows.push(scheduleBlocks.slice(i, i + 2));
    return rows;
  }, [scheduleBlocks]);

  const activeBlockData = useMemo(() => {
    if (!activeScheduleKey) return scheduleBlocks[0] || null;
    return scheduleBlocks.find((b) => b.key === activeScheduleKey) || scheduleBlocks[0] || null;
  }, [activeScheduleKey, scheduleBlocks]);

  const activeBlockRecords = useMemo(() => {
    if (!activeBlockData) return [];
    const normStart = normalizeDateStr(activeBlockData.startDate);
    const normEnd = normalizeDateStr(activeBlockData.endDate);
    return [...records.filter((r) => normalizeDateStr(r.startDate) === normStart && normalizeDateStr(r.endDate) === normEnd)]
      .sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day));
  }, [activeBlockData, records]);

  // [CHANGE K] Department-scoped employee list for the Single Employee search
  // box — mirrors DailyTimeRecordSupervisor.jsx's loadEmployeesDtr employee
  // fetch: pulls from /api/supervisor-dtr/employees/me, which is already
  // restricted server-side to the logged-in supervisor's department(s) via
  // supervisor_assignment → department_assignment. Loaded once; the search
  // field filters this list client-side rather than hitting a generic,
  // unscoped employee-search endpoint per keystroke.
  const [deptEmployees, setDeptEmployees] = useState([]);
  const [deptEmployeesLoading, setDeptEmployeesLoading] = useState(false);
  // Names for upload previews (see resolveUploadNames). Filled as soon as the list
  // arrives; the pending load is kept so an early upload can wait for it.
  const deptNameByIdRef = useRef(new Map());
  const deptEmployeesLoadRef = useRef(null);

  const fetchDeptEmployees = useCallback(() => {
    const load = (async () => {
      setDeptEmployeesLoading(true);
      try {
        const [r, own] = await Promise.all([
          axios.get(`${API_BASE_URL}/api/supervisor-dtr/employees/me`, getAuthHeaders()),
          axios.get(`${API_BASE_URL}/officialtime/supervisor-self`, getAuthHeaders()).catch(() => ({data:[]})),
        ]);
        const entries = new Map();
        for (const emp of [...(r.data || []), ...(own.data || [])]) entries.set(String(emp.personID).trim(), emp);
        const list = [...entries.values()].map((emp) => {
          const name =
            emp.firstName || emp.lastName
              ? `${emp.lastName || ""}${emp.lastName && emp.firstName ? ", " : ""}${emp.firstName || ""}${emp.middleName ? ` ${emp.middleName}` : ""}`.trim()
              : emp.devicePersonName || String(emp.personID);
          return {
            employeeNumber: emp.personID,
            name: emp.isSelf ? `${name} (You)` : name,
            department: emp.departmentCode || "",
          };
        });
        setDeptEmployees(list);
        deptNameByIdRef.current = new Map(list.map((e) => [String(e.employeeNumber), e.name]));
      } catch {
        setDeptEmployees([]);
      } finally {
        setDeptEmployeesLoading(false);
      }
    })();
    deptEmployeesLoadRef.current = load;
    return load;
  }, []);

  useEffect(() => { fetchDeptEmployees(); }, [fetchDeptEmployees]);

  /**
   * Names for the rows of an upload preview that had no Name column. A supervisor
   * can only upload for their own departments (the validate step refuses anyone
   * else), so the department list covers them; the generic employee search is
   * admin-only and refused supervisors ("Access denied" in the audit trail).
   * Admins skip the department scope, so anyone not in the list is looked up
   * one by one through the admin-allowed single-employee endpoint.
   */
  const isAdminUser = ["superadmin", "technical", "administrator"].includes(normalizeRole(userRole));
  const isAdminUserRef = useRef(isAdminUser);
  isAdminUserRef.current = isAdminUser;
  const resolveUploadNames = useCallback(async (ids) => {
    if (deptEmployeesLoadRef.current) await deptEmployeesLoadRef.current;
    const namesMap = {};
    const missing = [];
    ids.forEach((id) => {
      const name = deptNameByIdRef.current.get(id);
      if (name) namesMap[id] = name;
      else missing.push(id);
    });
    await Promise.all(
      missing.map(async (id) => {
        if (!isAdminUserRef.current) {
          namesMap[id] = "—";
          return;
        }
        try {
          const r = await axios.get(`${API_BASE_URL}/Remittance/employees/${encodeURIComponent(id)}`, getAuthHeaders());
          namesMap[id] = String(r.data?.name || "").trim() || "—";
        } catch {
          namesMap[id] = "—";
        }
      }),
    );
    return namesMap;
  }, []);

  // ── Department Table options (source of truth for the Department dropdowns) ──
  // [CHANGE E] Fetched from GET /officialtime/departments, which reads
  // directly from department_table (joined with department_assignment).
  const [departmentTableList, setDepartmentTableList] = useState([]);

  const fetchDepartmentTableOptions = useCallback(async () => {
    try {
      const r = await axios.get(`${API_BASE_URL}/officialtime/departments`, getAuthHeaders());
      setDepartmentTableList(Array.isArray(r.data) ? r.data : []);
    } catch {
      setDepartmentTableList([]);
    }
  }, []);

  useEffect(() => {
    fetchDepartmentTableOptions();
  }, [fetchDepartmentTableOptions]);

  // ── Employment Category options (source of truth for the Employment
  // Category dropdowns) — fetched from GET /officialtime/employment-categories,
  // which reads directly from employment_type_config (isActive = 1). This is
  // an INDEPENDENT axis from Department: e.g. Department = "College of
  // Engineering", Employment Category = "Non-Teaching | General Administration".
  // [CHANGE H] Each item now also carries colorHex (from employment_type_config)
  // so the dropdowns/table can render the same color used in
  // EmploymentCategoryManagement.jsx.
  const [employmentCategoryList, setEmploymentCategoryList] = useState([]);

  const fetchEmploymentCategoryOptions = useCallback(async () => {
    try {
      const r = await axios.get(`${API_BASE_URL}/officialtime/employment-categories`, getAuthHeaders());
      setEmploymentCategoryList(Array.isArray(r.data) ? r.data : []);
    } catch {
      setEmploymentCategoryList([]);
    }
  }, []);

  useEffect(() => {
    fetchEmploymentCategoryOptions();
  }, [fetchEmploymentCategoryOptions]);

  // [CHANGE H] Quick id → colorHex lookup, used wherever we only have an id
  // (e.g. the currently-selected upload category) and need its color.
  const employmentCategoryColorById = useMemo(() => {
    const map = new Map();
    employmentCategoryList.forEach((c) => map.set(String(c.id), c.colorHex || DEFAULT_CATEGORY_COLOR));
    return map;
  }, [employmentCategoryList]);

  // ── All Users filters ──
  const [filterDepartment, setFilterDepartment] = useState("");
  const [filterEmploymentCategory, setFilterEmploymentCategory] = useState(""); // [NEW]
  const [filterStatus, setFilterStatus] = useState("");
  const [filterAcademicYear, setFilterAcademicYear] = useState("");
  const [filterStartDate, setFilterStartDate] = useState("");
  const [filterEndDate, setFilterEndDate] = useState("");

  const [successOpen, setSuccessOpen] = useState(false);
  const [successAction, setSuccessAction] = useState("");
  const [lastSaved, setLastSaved] = useState(null);
  const [tamperDetected, setTamperDetected] = useState(false);
  const [supervisorStatus, setSupervisorStatus] = useState(null);
  // [CHANGE L] Loading flag for the live supervisor_assignment-window check,
  // gated together with accessLoading before rendering the page at all —
  // mirrors DTR's `ctxLoading`.
  const [supervisorStatusLoading, setSupervisorStatusLoading] = useState(true);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const serverRecordsRef = useRef([]);
  const checksumRef = useRef(null);
  const tamperCheckIntervalRef = useRef(null);

  // ── Helpers ──
  const showToast = useCallback((msg) => {
    setSuccessAction(msg);
    setSuccessOpen(true);
    setTimeout(() => setSuccessOpen(false), 3000);
  }, []);

  const buildDefaultRecords = useCallback(
    (empId) => DAYS_ORDER.map((day) => makeDefaultRow(empId, day)),
    [],
  );

  const stampServerRecords = useCallback((data) => {
    const clean = deepClone(data);
    serverRecordsRef.current = clean;
    checksumRef.current = computeChecksum(clean);
    setTamperDetected(false);
  }, []);

  // ── All Users — fetchAllUsers ──
  // [FIX D] Declared here (before handleAnalyzeFile/handleConfirmUpload/
  // handleConfirmDeptUpload/handleConfirmCatUpload) so it is initialized
  // before those callbacks' dependency arrays close over it.
  const fetchAllUsers = useCallback(async () => {
    setLoadingUsers(true);
    try {
      const r = await axios.get(`${API_BASE_URL}/officialtime/users-status`, getAuthHeaders());
      setAllUsers(r.data || []);
      setAllUsersPage(0);
    } catch {
      showToast("Error fetching users.");
    } finally {
      setLoadingUsers(false);
    }
  }, [showToast]);

  const fetchPastPeriods = useCallback(async () => {
  setPastPeriodsLoading(true);
  try {
    const res = await axios.get(`${API_BASE_URL}/officialtime/past-periods`, getAuthHeaders());
    setPastPeriods(res.data || []);
  } catch (err) {
    console.error("Error fetching past periods:", err);
    setPastPeriods([]);
  } finally {
    setPastPeriodsLoading(false);
  }
}, []);

useEffect(() => {
  if (showSingleView) fetchPastPeriods();
}, [showSingleView, fetchPastPeriods]);

// Fetches one employee's changed records for a given past period and updates
// the RIGHT pane of the merged dialog — selecting an employee no longer
// closes the dialog or navigates away, it just swaps the right pane.
const fetchEmployeeChangeDetail = useCallback(async (period, emp) => {
  setSelectedChangedEmployee(emp);
  setChangedEmployeeDetailLoading(true);
  setChangedEmployeeDetail(null);
  setChangedEmployeeAllRecords([]);
  setChangedEmployeeActiveBlockKey(null);
  try {
    const changesRes = await axios.get(
      `${API_BASE_URL}/officialtime/past-periods/${period.id}/employees/${emp.employeeNumber}/changes`,
      getAuthHeaders(),
    );
    const changedCells = new Set(
      (changesRes.data.changedFields || []).map((c) => `${c.day}|${c.field}`),
    );
    const changedRecords = changesRes.data.records || [];
    setChangedEmployeeDetail({ records: changedRecords, changedCells });
    // The past-period modal must render the assignment-specific snapshot,
    // not the employee's current live official-time rows.
    setChangedEmployeeAllRecords(changedRecords);
    // Default the block selector to whichever block the audit endpoint
    // actually flagged, so the highlight is visible immediately.
    const matchKey = changedRecords.length
      ? `${normalizeDateStr(changedRecords[0].startDate)}|${normalizeDateStr(changedRecords[0].endDate)}`
      : null;
    setChangedEmployeeActiveBlockKey(matchKey);
  } catch (err) {
    console.error("Error fetching employee change data:", err);
    showToast("Error loading this employee's changed records.");
    setChangedEmployeeDetail({ records: [], changedCells: new Set() });
  } finally {
    setChangedEmployeeDetailLoading(false);
  }
}, [showToast]);

const fetchChangedEmployeesForPeriod = useCallback(async (period) => {
  setChangedEmployeesLoading(true);
  setChangedEmployees([]);
  setSelectedChangedEmployee(null);
  setChangedEmployeeDetail(null);
  setChangedEmployeeAllRecords([]);
  setChangedEmployeeActiveBlockKey(null);
  setPastPeriodScheduleView("workDays");
  try {
    const res = await axios.get(
      `${API_BASE_URL}/officialtime/past-periods/${period.id}/changed-employees`,
      getAuthHeaders(),
    );
    const list = res.data || [];
    setChangedEmployees(list);
    // Auto-select the first employee so the right pane isn't empty on open.
    if (list.length > 0) fetchEmployeeChangeDetail(period, list[0]);
  } catch (err) {
    console.error("Error fetching changed employees:", err);
    setChangedEmployees([]);
  } finally {
    setChangedEmployeesLoading(false);
  }
}, [fetchEmployeeChangeDetail]);

const handleOpenPastPeriod = useCallback((period) => {
  setSelectedPastPeriod(period);
  setShowChangedEmployeesModal(true);
  fetchChangedEmployeesForPeriod(period);
}, [fetchChangedEmployeesForPeriod]);

const handleSelectChangedEmployee = useCallback((emp) => {
  if (!selectedPastPeriod) return;
  fetchEmployeeChangeDetail(selectedPastPeriod, emp);
}, [selectedPastPeriod, fetchEmployeeChangeDetail]);



  // ── Tamper check ──
  useEffect(() => {
    if (tamperCheckIntervalRef.current) clearInterval(tamperCheckIntervalRef.current);
    if (!serverRecordsRef.current.length) return;
    tamperCheckIntervalRef.current = setInterval(() => {
      setRecords((current) => {
        if (checksumRef.current && computeChecksum(current) !== checksumRef.current) {
          setTamperDetected(true);
          return deepClone(serverRecordsRef.current);
        }
        return current;
      });
    }, 3000);
    return () => clearInterval(tamperCheckIntervalRef.current);
  }, [hasSearched]);

  const fetchSupervisorStatus = useCallback(async () => {
    setSupervisorStatusLoading(true);
    try {
      const r = await axios.get(`${API_BASE_URL}/officialtime/supervisor-assignment-status`, getAuthHeaders());
      setSupervisorStatus(r.data);
    } catch {
      setSupervisorStatus({ hasAssignment: false, active: false });
    } finally {
      setSupervisorStatusLoading(false);
    }
  }, []);

  useEffect(() => { fetchSupervisorStatus(); }, [fetchSupervisorStatus]);
  useEffect(() => () => { if (tamperCheckIntervalRef.current) clearInterval(tamperCheckIntervalRef.current); }, []);
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!embedded) fetchAllUsers();
  }, [embedded, fetchAllUsers]);

  // ── Employee select ──
  const handleEmployeeSelect = useCallback(async (emp) => {
    setSelectedEmployee(emp);
    setEmployeeID(String(emp.employeeNumber));
    setRecords([]);
    setHasSearched(false);
    setFound(false);
    setActiveScheduleKey(null);
    setDraftAcademicYear("");
    setDraftSemester("");
    setDraftStartDate("");
    setDraftEndDate("");
    setLastSaved(null);
    serverRecordsRef.current = [];
    checksumRef.current = null;
    setTamperDetected(false);

    const id = String(emp.employeeNumber);
    setLoading(true);
    setHasSearched(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/officialtimetable/${id}`, officialTimeGetConfig(true));
      const data = res.data.length > 0 ? res.data : buildDefaultRecords(id);
      stampServerRecords(data);
      setRecords(deepClone(data));
      const hadExisting = res.data.length > 0;
      setFound(hadExisting);
      if (hadExisting) {
        const byKey = new Map();
        for (const r of res.data) {
          const key = `${normalizeDateStr(r.startDate)}|${normalizeDateStr(r.endDate)}`;
          if (!byKey.has(key)) byKey.set(key, { status: r.status, key });
        }
        const sorted = Array.from(byKey.values()).sort((a, b) => (String(b.status).toLowerCase() === "active" ? 1 : 0) - (String(a.status).toLowerCase() === "active" ? 1 : 0));
        if (sorted.length > 0) setActiveScheduleKey(sorted[0].key);
      }
      logOfficialTimeSearch({
        targetEmployeeNumber: id,
        targetName: emp?.name || String(emp.employeeNumber || id),
        scheduleCount: countUniqueSchedules(res.data),
        hadExisting,
        auditSource: "Official Time (Supervisor)",
      });
    } catch (err) {
      console.error("Error fetching records:", err);
      showToast("Error fetching records.");
    } finally {
      setLoading(false);
    }
  }, [buildDefaultRecords, showToast, stampServerRecords]);

  const embeddedSeedRef = useRef("");
  useEffect(() => {
    if (!embedded || accessLoading || hasAccess === false) return;
    const num = String(initialContext?.employeeNumber || "").trim();
    if (!num || embeddedSeedRef.current === num) return;
    embeddedSeedRef.current = num;
    const emp = initialContext?.employee
      ? {
          employeeNumber: num,
          name: String(initialContext.employee.name || initialContext.employee.fullName || "").trim(),
          department: initialContext.employee.department || "",
        }
      : { employeeNumber: num, name: "" };
    handleEmployeeSelect(emp);
  }, [embedded, initialContext, accessLoading, hasAccess, handleEmployeeSelect]);

  const canUploadExcel =
    ["superadmin", "technical", "administrator"].includes(normalizeRole(userRole)) ||
    supervisorStatus?.active === true;

  const uploadRestrictionMessage = useMemo(() => {
    if (["superadmin", "technical", "administrator"].includes(normalizeRole(userRole))) return null;
    if (!supervisorStatus || supervisorStatus.active) return null;
    if (!supervisorStatus.hasAssignment)
      return "You don't have a supervisor assignment on record, so Excel uploads are disabled.";
    if (supervisorStatus.expired)
      return `Your supervisor assignment for department "${supervisorStatus.departmentCode}" expired on ${formatDateLong(supervisorStatus.end) || supervisorStatus.end}. Uploads are disabled until it's renewed.`;
    if (supervisorStatus.notStarted)
      return `Your supervisor assignment for department "${supervisorStatus.departmentCode}" hasn't started yet (starts ${formatDateLong(supervisorStatus.start) || supervisorStatus.start}). Uploads are disabled until then.`;
    return "You are not currently authorized to upload Excel schedules.";
  }, [supervisorStatus, userRole]);

  const handleEmployeeClear = useCallback(() => {
    setSelectedEmployee(null);
    setEmployeeID("");
    setRecords([]);
    setHasSearched(false);
    setFound(false);
    setActiveScheduleKey(null);
    serverRecordsRef.current = [];
    checksumRef.current = null;
    setTamperDetected(false);
  }, []);

  const handleRestoreFromServer = useCallback(async () => {
    if (!employeeID) return;
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/officialtimetable/${employeeID}`, officialTimeGetConfig(true));
      const fresh = res.data.length > 0 ? res.data : buildDefaultRecords(employeeID);
      stampServerRecords(fresh);
      setRecords(deepClone(fresh));
      setFound(res.data.length > 0);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
      setTamperDetected(false);
    }
  }, [employeeID, buildDefaultRecords, stampServerRecords]);

  // ── Create schedule modal ──
  const openCreateScheduleModal = useCallback(async () => {
    if (!employeeID) { showToast("Please select an employee first."); return; }
    if (!draftAcademicYear) { showToast("Please fill Academic Year first."); return; }
    if (!draftStartDate || !draftEndDate) { showToast("Please fill Start Date and End Date first."); return; }
    if (new Date(draftStartDate) > new Date(draftEndDate)) { showToast("Start date must be on or before End date."); return; }

    const draftStart = new Date(draftStartDate).getTime();
    const draftEnd   = new Date(draftEndDate).getTime();
    const hasConflict = scheduleBlocks.some((v) => {
      const s = v.startDate ? new Date(v.startDate).getTime() : 0;
      const e = v.endDate   ? new Date(v.endDate).getTime()   : 0;
      return s < draftEnd && e > draftStart;
    });
    if (hasConflict) { setShowConflictModal(true); return; }

    const sevenRows = DAYS_ORDER.map((day) => {
      const existing = records.find((r) => r.day === day && activeBlockData && normalizeDateStr(r.startDate) === normalizeDateStr(activeBlockData.startDate));
      return existing ? { ...existing, employeeID } : makeDefaultRow(employeeID, day);
    });
    setModalRecords(sevenRows);
    setModalScheduleView("workDays");
    setIsBulkSchedule(false);
    setShowScheduleModal(true);
  }, [employeeID, draftAcademicYear, draftSemester, draftStartDate, draftEndDate, scheduleBlocks, records, activeBlockData, showToast]);

  const handleModalRecordChange = useCallback((index, field, value) => {
    setModalRecords((prev) => { const u = [...prev]; u[index] = { ...u[index], [field]: value }; return u; });
  }, []);

  const handleClearModalTimes = useCallback(() => {
    const fields = (TIME_FIELDS[modalScheduleView] || []).map((f) => f.key);
    setModalRecords((prev) => prev.map((row) => { const u = { ...row }; fields.forEach((f) => { u[f] = ""; }); return u; }));
  }, [modalScheduleView]);

  const handleResetModalToDefault = useCallback(() => {
    setModalRecords(DAYS_ORDER.map((day) => makeDefaultRow(employeeID, day)));
  }, [employeeID]);

  const handleSubmitFromModal = useCallback(async () => {
    if (!employeeID || !draftStartDate || !draftEndDate) { showToast("Employee, start date and end date are required."); return; }
    const sevenRows = DAYS_ORDER.map((day) => { const r = modalRecords.find((x) => x.day === day); return r ? { ...r, day } : makeDefaultRow(employeeID, day); });
    setCheckingOverlap(true);
    await new Promise((r) => setTimeout(r, 300));
    const overlapResult = checkTimeOverlaps(sevenRows);
    setCheckingOverlap(false);
    if (!overlapResult.valid) {
      const a = overlapResult.segmentA, b = overlapResult.segmentB;
      setWarningMessage(`Time overlap on ${overlapResult.day}: ${a.label} (${formatMinutesToTime(a.start)} – ${formatMinutesToTime(a.end)}) overlaps with ${b.label} (${formatMinutesToTime(b.start)} – ${formatMinutesToTime(b.end)}).`);
      setShowWarningModal(true);
      return;
    }
    setSaving(true);
    try {
      const academicYearForBackend = [draftAcademicYear, draftSemester].filter(Boolean).join(" ").trim() || null;
      await axios.post(
        `${API_BASE_URL}/officialtimetable`,
        { employeeID, academicYear: academicYearForBackend, startDate: draftStartDate, endDate: draftEndDate, status: draftStatus || "active", records: sevenRows, saveSupervisorHistory: true },
        { ...getAuthHeaders(), timeout: 30000 },
      );
      setLastSaved(new Date());
      showToast("Official time saved successfully.");
      setShowScheduleModal(false);
      const res = await axios.get(`${API_BASE_URL}/officialtimetable/${employeeID}`, officialTimeGetConfig(true));
      const allRows = res.data || [];
      stampServerRecords(allRows);
      setRecords(deepClone(allRows));
      setFound(allRows.length > 0);
      const newKey = `${normalizeDateStr(draftStartDate)}|${normalizeDateStr(draftEndDate)}`;
      setActiveScheduleKey(newKey);
    } catch (err) {
      const msg = err.code === "ECONNABORTED" ? "Request timed out."
        : err.response?.status === 409 ? err.response?.data?.message || "Date range overlaps an existing schedule."
        : err.response?.data?.error || err.response?.data?.message || err.message || "Error saving records.";
      setWarningMessage(msg);
      setWarningOverlap(err.response?.data?.overlap || null);
      setShowWarningModal(true);
    } finally {
      setSaving(false);
    }
  }, [employeeID, draftAcademicYear, draftSemester, draftStartDate, draftEndDate, draftStatus, modalRecords, showToast, stampServerRecords, selectedEmployee]);

  // ── View/Edit schedule ──
  const handleStartEditViewSchedule = useCallback(() => {
    setEditViewRecords(deepClone(viewScheduleRecords));
    setEditViewScheduleView(viewScheduleView);
    setEditViewEndDate(normalizeDateStr(viewScheduleInfo?.endDate) || "");
    setIsEditingViewSchedule(true);
  }, [viewScheduleRecords, viewScheduleView, viewScheduleInfo]);

  const handleCancelEditViewSchedule = useCallback(() => {
    setIsEditingViewSchedule(false);
    setEditViewRecords([]);
    setEditViewEndDate("");
  }, []);

  const handleSaveEditedSchedule = useCallback(async () => {
    if (!viewScheduleInfo || !employeeID) return;
    const newEndDate = editViewEndDate || normalizeDateStr(viewScheduleInfo.endDate);
    if (newEndDate && normalizeDateStr(viewScheduleInfo.startDate) && newEndDate < normalizeDateStr(viewScheduleInfo.startDate)) {
      showToast("End date cannot be before start date."); return;
    }
    const overlapResult = checkTimeOverlaps(editViewRecords);
    if (!overlapResult.valid) {
      const a = overlapResult.segmentA, b = overlapResult.segmentB;
      setWarningMessage(`Time overlap on ${overlapResult.day}: ${a.label} (${formatMinutesToTime(a.start)} – ${formatMinutesToTime(a.end)}) overlaps with ${b.label}.`);
      setShowWarningModal(true);
      return;
    }
    setEditViewSaving(true);
    try {
      await axios.put(
        `${API_BASE_URL}/officialtimetable/${employeeID}`,
        { startDate: viewScheduleInfo.startDate, endDate: newEndDate || viewScheduleInfo.endDate, origEndDate: normalizeDateStr(viewScheduleInfo.endDate), records: editViewRecords, saveSupervisorHistory: true },
        getAuthHeaders(),
      );
      showToast("Schedule updated successfully.");
      setIsEditingViewSchedule(false);
      setEditViewRecords([]);
      setEditViewEndDate("");
      const res = await axios.get(`${API_BASE_URL}/officialtimetable/${employeeID}`, officialTimeGetConfig(true));
      const allRows = res.data || [];
      stampServerRecords(allRows);
      setRecords(deepClone(allRows));
      setFound(allRows.length > 0);
      const normStart = normalizeDateStr(viewScheduleInfo.startDate);
      const normEnd = normalizeDateStr(newEndDate || viewScheduleInfo.endDate);
      setViewScheduleRecords(allRows.filter((r) => normalizeDateStr(r.startDate) === normStart && normalizeDateStr(r.endDate) === normEnd));
      setViewScheduleInfo((prev) => prev ? { ...prev, endDate: newEndDate || prev.endDate } : prev);
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.error || err.message || "Error updating schedule.";
      setWarningMessage(msg);
      setWarningOverlap(err.response?.data?.overlap || null);
      setShowWarningModal(true);
    } finally {
      setEditViewSaving(false);
    }
  }, [viewScheduleInfo, employeeID, editViewRecords, editViewEndDate, showToast, stampServerRecords, selectedEmployee]);

  // ── Upload ──
  const handleAnalyzeFile = useCallback(async () => {
    if (!file || analyzing || !canUploadExcel) return;
    const formData = new FormData();
    formData.append("file", file);
    setUploadAcknowledgeChecked(false);
    setAnalyzeEmployeeNames({});
    setAnalyzing(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/upload-excel-faculty-official-time/validate`, formData, { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } });
      setAnalyzeResult({ ok: true, ...res.data });
      setShowAnalyzeModal(true);

      // ── [CHANGE I] Names come from the Excel "Name" column when present
      // (backend already echoes it back as schedules[].name, display-only).
      // Only fall back to a system lookup by employeeID for rows where the
      // Excel had no Name / a blank Name — this never affects matching.
      const schedulesData = res.data.schedules || [];
      const idsNeedingLookup = [...new Set(
        schedulesData
          .filter((s) => !s.name || !String(s.name).trim())
          .map((s) => String(s.employeeID)),
      )];
      const namesMap = await resolveUploadNames(idsNeedingLookup);
      setAnalyzeEmployeeNames(namesMap);
    } catch (error) {
      const d = error.response?.data || {};
      setAnalyzeResult({ ok: false, message: d.message || error.message || "Validation failed.", timeErrors: d.timeErrors || [], allErrors: d.allErrors || [], skippedRows: d.skippedRows || [], warnings: d.warnings || [], overlap: d.overlap || null });
      setShowAnalyzeModal(true);
    } finally {
      setAnalyzing(false);
    }
  }, [file, analyzing, canUploadExcel, resolveUploadNames]);

  const handleConfirmUpload = useCallback(async () => {
    if (!file || confirming || !uploadAcknowledgeChecked || !canUploadExcel) return;
    const formData = new FormData();
    formData.append("file", file);
    setConfirming(true);
    
    try {
      const response = await axios.post(`${API_BASE_URL}/upload-excel-faculty-official-time`, formData, { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } });
      setShowAnalyzeModal(false);
      setAnalyzeResult(null);
      setAnalyzeEmployeeNames({});
      setUploadAcknowledgeChecked(false);
      if (response.data.records?.length > 0) {
        setPreviewRecords(response.data.records);
        setPreviewViewScheduleView("workDays");
        setShowPreviewModal(true);
        const uploadedEmpId = String(response.data.records[0]?.employeeID || "").trim();
        if (uploadedEmpId && uploadedEmpId === employeeID) {
          const refreshed = await axios.get(`${API_BASE_URL}/officialtimetable/${uploadedEmpId}`, officialTimeGetConfig(true)).catch(() => null);
          if (refreshed?.data?.length > 0) { stampServerRecords(refreshed.data); setRecords(deepClone(refreshed.data)); setFound(true); }
        }
      }
      showToast(`Upload complete! Inserted: ${response.data.inserted} rows.`);
      setFile(null);
    } catch (error) {
      const d = error.response?.data || {};
      setWarningMessage(d.message || error.message || "Upload failed.");
      setWarningOverlap(d.overlap || null);
      setShowWarningModal(true);
      setShowAnalyzeModal(false);
      setUploadAcknowledgeChecked(false);
    } finally {
      setConfirming(false);
    }
  }, [file, confirming, uploadAcknowledgeChecked, employeeID, showToast, stampServerRecords, canUploadExcel]);

  // ── Department-scoped upload handlers ──
  const handleAnalyzeDeptFile = useCallback(async () => {
    if (!deptFile || !deptUploadDepartment || deptAnalyzing || !canUploadExcel) return;
    const formData = new FormData();
    formData.append("file", deptFile);
    formData.append("department", deptUploadDepartment);
    setDeptUploadAcknowledgeChecked(false);
    setDeptAnalyzeEmployeeNames({});
    setDeptAnalyzing(true);
    try {
      const res = await axios.post(
        `${API_BASE_URL}/upload-excel-faculty-official-time-by-department/validate`,
        formData,
        { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } },
      );
      setDeptAnalyzeResult({ ok: true, ...res.data });
      setShowDeptAnalyzeModal(true);

      // [CHANGE I] Same Excel-Name-first, lookup-fallback pattern as the
      // single-employee upload above. Department scoping/matching itself is
      // untouched — it's still resolved by employeeID against the system.
      const schedulesData = res.data.schedules || [];
      const idsNeedingLookup = [...new Set(
        schedulesData
          .filter((s) => !s.name || !String(s.name).trim())
          .map((s) => String(s.employeeID)),
      )];
      const namesMap = await resolveUploadNames(idsNeedingLookup);
      setDeptAnalyzeEmployeeNames(namesMap);
    } catch (error) {
      const d = error.response?.data || {};
      setDeptAnalyzeResult({
        ok: false,
        message: d.message || error.message || "Validation failed.",
        timeErrors: d.timeErrors || [],
        allErrors: d.allErrors || [],
        skippedRows: d.skippedRows || [],
        warnings: d.warnings || [],
        overlap: d.overlap || null,
      });
      setShowDeptAnalyzeModal(true);
    } finally {
      setDeptAnalyzing(false);
    }
  }, [deptFile, deptUploadDepartment, deptAnalyzing, canUploadExcel, resolveUploadNames]);

  const handleConfirmDeptUpload = useCallback(async () => {
    if (!deptFile || !deptUploadDepartment || deptConfirming || !deptUploadAcknowledgeChecked) return;
    const formData = new FormData();
    formData.append("file", deptFile);
    formData.append("department", deptUploadDepartment);
    setDeptConfirming(true);
    try {
      const response = await axios.post(
        `${API_BASE_URL}/upload-excel-faculty-official-time-by-department`,
        formData,
        { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } },
      );
      setShowDeptAnalyzeModal(false);
      setDeptAnalyzeResult(null);
      setDeptAnalyzeEmployeeNames({});
      setDeptUploadAcknowledgeChecked(false);
      setDeptFile(null);
      showToast(`Upload complete! Inserted: ${response.data.inserted} rows for "${deptUploadDepartment}".`);
      await fetchAllUsers();
    } catch (error) {
      const d = error.response?.data || {};
      setWarningMessage(d.message || error.message || "Upload failed.");
      setWarningOverlap(d.overlap || null);
      setShowWarningModal(true);
      setShowDeptAnalyzeModal(false);
      setDeptUploadAcknowledgeChecked(false);
    } finally {
      setDeptConfirming(false);
    }
  }, [deptFile, deptUploadDepartment, deptConfirming, deptUploadAcknowledgeChecked, showToast, fetchAllUsers]);

  // ── Employment-Category-scoped upload handlers — mirrors the
  // Department-scoped handlers 1:1, posting to the
  // /upload-excel-faculty-official-time-by-category routes with
  // employmentCategory (the employment_type_config.id) instead of department.
  const handleAnalyzeCatFile = useCallback(async () => {
    if (!catFile || !catUploadCategory || catAnalyzing) return;
    const formData = new FormData();
    formData.append("file", catFile);
    formData.append("employmentCategory", catUploadCategory);
    setCatUploadAcknowledgeChecked(false);
    setCatAnalyzeEmployeeNames({});
    setCatAnalyzing(true);
    try {
      const res = await axios.post(
        `${API_BASE_URL}/upload-excel-faculty-official-time-by-category/validate`,
        formData,
        { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } },
      );
      setCatAnalyzeResult({ ok: true, ...res.data });
      setShowCatAnalyzeModal(true);

      // [CHANGE I] Same Excel-Name-first, lookup-fallback pattern as the
      // single-employee upload above. Category scoping/matching itself is
      // untouched — it's still resolved by employeeID against the system.
      const schedulesData = res.data.schedules || [];
      const idsNeedingLookup = [...new Set(
        schedulesData
          .filter((s) => !s.name || !String(s.name).trim())
          .map((s) => String(s.employeeID)),
      )];
      const namesMap = await resolveUploadNames(idsNeedingLookup);
      setCatAnalyzeEmployeeNames(namesMap);
    } catch (error) {
      const d = error.response?.data || {};
      setCatAnalyzeResult({
        ok: false,
        message: d.message || error.message || "Validation failed.",
        timeErrors: d.timeErrors || [],
        allErrors: d.allErrors || [],
        skippedRows: d.skippedRows || [],
        warnings: d.warnings || [],
        overlap: d.overlap || null,
      });
      setShowCatAnalyzeModal(true);
    } finally {
      setCatAnalyzing(false);
    }
  }, [catFile, catUploadCategory, catAnalyzing, resolveUploadNames]);

  const handleConfirmCatUpload = useCallback(async () => {
    if (!catFile || !catUploadCategory || catConfirming || !catUploadAcknowledgeChecked) return;
    const formData = new FormData();
    formData.append("file", catFile);
    formData.append("employmentCategory", catUploadCategory);
    setCatConfirming(true);
    try {
      const response = await axios.post(
        `${API_BASE_URL}/upload-excel-faculty-official-time-by-category`,
        formData,
        { headers: { Authorization: `Bearer ${localStorage.getItem("token") || ""}` } },
      );
      setShowCatAnalyzeModal(false);
      setCatAnalyzeResult(null);
      setCatAnalyzeEmployeeNames({});
      setCatUploadAcknowledgeChecked(false);
      setCatFile(null);
      const catLabel = employmentCategoryList.find((c) => String(c.id) === String(catUploadCategory))?.label || catUploadCategory;
      showToast(`Upload complete! Inserted: ${response.data.inserted} rows for "${catLabel}".`);
      await fetchAllUsers();
    } catch (error) {
      const d = error.response?.data || {};
      setWarningMessage(d.message || error.message || "Upload failed.");
      setWarningOverlap(d.overlap || null);
      setShowWarningModal(true);
      setShowCatAnalyzeModal(false);
      setCatUploadAcknowledgeChecked(false);
    } finally {
      setCatConfirming(false);
    }
  }, [catFile, catUploadCategory, catConfirming, catUploadAcknowledgeChecked, showToast, fetchAllUsers, employmentCategoryList]);

  // ── All Users — fetch on view switch ──
  useEffect(() => { if (showAllUsers) { fetchAllUsers(); setSelectedUsers(new Set()); } }, [showAllUsers, fetchAllUsers]);

  const socketRefresh = useCallback(() => {
    if (showAllUsers) { fetchAllUsers(); return; }
    if (employeeID && hasSearched) { handleRestoreFromServer(); }
  }, [showAllUsers, employeeID, hasSearched, fetchAllUsers, handleRestoreFromServer]);

  useAttendanceRealtimeRefresh(socketRefresh, { personId: employeeID, requireDateRange: false, matchMode: "loose" });

  // ── Derived filter option lists ──
  const academicYearOptions = useMemo(() => {
    const set = new Set(allUsers.map((u) => u.academicYear).filter(Boolean));
    return [...set].sort();
  }, [allUsers]);

  const filteredAllUsers = useMemo(() => {
    let list = allUsers;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (u) =>
          (u.fullName || "").toLowerCase().includes(q) ||
          (u.employeeNumber || "").toLowerCase().includes(q),
      );
    }

    if (filterDepartment) {
      list = list.filter((u) => u.department === filterDepartment);
    }

    // [NEW] Employment Category filter — independent from Department filter above
    if (filterEmploymentCategory) {
      list = list.filter((u) => matchesCategoryId(u.employmentCategoryId, filterEmploymentCategory, employmentCategoryList));
    }

    if (filterStatus) {
      list = list.filter((u) =>
        filterStatus === "active" ? u.hasDefaultOfficialTime : !u.hasDefaultOfficialTime,
      );
    }

    if (filterAcademicYear) {
      list = list.filter((u) => u.academicYear === filterAcademicYear);
    }

    if (filterStartDate) {
      list = list.filter((u) => u.startDate && normalizeDateStr(u.startDate) >= filterStartDate);
    }

    if (filterEndDate) {
      list = list.filter((u) => u.endDate && normalizeDateStr(u.endDate) <= filterEndDate);
    }

    return sortEmployeesByLastName(list, (u) => u.fullName || u);
  }, [
    allUsers,
    searchQuery,
    filterDepartment,
    filterEmploymentCategory,
    filterStatus,
    filterAcademicYear,
    filterStartDate,
    filterEndDate,
  ]);

  const clearAllFilters = useCallback(() => {
    setSearchQuery("");
    setFilterDepartment("");
    setFilterEmploymentCategory(""); // [NEW]
    setFilterStatus("");
    setFilterAcademicYear("");
    setFilterStartDate("");
    setFilterEndDate("");
    setAllUsersPage(0);
  }, []);

  const activeFilterCount = [
    filterDepartment,
    filterEmploymentCategory, // [NEW]
    filterStatus,
    filterAcademicYear,
    filterStartDate,
    filterEndDate,
  ].filter(Boolean).length;

  const paginatedAllUsers = useMemo(
    () => filteredAllUsers.slice(allUsersPage * allUsersRowsPerPage, (allUsersPage + 1) * allUsersRowsPerPage),
    [filteredAllUsers, allUsersPage, allUsersRowsPerPage],
  );

  const openBulkModalForSelected = useCallback(() => {
    if (selectedUsers.size === 0) { showToast("Please select at least one user."); return; }
    setBulkScheduleBlocks([{ id: Date.now(), academicYear: "", semester: "", startDate: "", endDate: "" }]);
    setBulkTargetEmployees(Array.from(selectedUsers));
    setShowBulkBlocksModal(true);
  }, [selectedUsers, showToast]);

  const openBulkModalForAllMissing = useCallback(() => {
    const missing = allUsers.filter((u) => !u.hasDefaultOfficialTime).map((u) => u.employeeNumber);
    if (missing.length === 0) { showToast("All users already have default official time."); return; }
    setBulkScheduleBlocks([{ id: Date.now(), academicYear: "", semester: "", startDate: "", endDate: "" }]);
    setBulkTargetEmployees(missing);
    setShowBulkBlocksModal(true);
  }, [allUsers, showToast]);

  const handleConfirmBulkBlocks = useCallback(() => {
    const block = bulkScheduleBlocks[0];
    if (!block) return;
    if (!block.academicYear || !block.startDate || !block.endDate) { showToast("Please complete all required fields."); return; }
    setIsBulkSchedule(true);
    setDraftAcademicYear(block.academicYear);
    setDraftSemester(block.semester);
    setDraftStartDate(block.startDate);
    setDraftEndDate(block.endDate);
    const empId = String(bulkTargetEmployees[0] || "");
    setEmployeeID(empId);
    setModalRecords(DAYS_ORDER.map((day) => makeDefaultRow(empId, day)));
    setModalScheduleView("workDays");
    setShowBulkBlocksModal(false);
    setShowScheduleModal(true);
  }, [bulkScheduleBlocks, bulkTargetEmployees, showToast]);

  const changedEmployeeScheduleBlocks = useMemo(() => {
    const byKey = new Map();
    for (const r of changedEmployeeAllRecords) {
      const key = `${normalizeDateStr(r.startDate)}|${normalizeDateStr(r.endDate)}`;
      if (!byKey.has(key)) byKey.set(key, { academicYear: r.academicYear, startDate: r.startDate, endDate: r.endDate, status: r.status, key });
    }
    return Array.from(byKey.values())
      .filter((v) => normalizeDateStr(v.startDate) || normalizeDateStr(v.endDate))
      .sort((a, b) => (String(b.status).toLowerCase() === "active" ? 1 : 0) - (String(a.status).toLowerCase() === "active" ? 1 : 0));
  }, [changedEmployeeAllRecords]);

  const changedEmployeeScheduleBlockRows = useMemo(() => {
    const rows = [];
    for (let i = 0; i < changedEmployeeScheduleBlocks.length; i += 2) rows.push(changedEmployeeScheduleBlocks.slice(i, i + 2));
    return rows;
  }, [changedEmployeeScheduleBlocks]);

  const changedEmployeeActiveBlockData = useMemo(() => {
    if (!changedEmployeeActiveBlockKey) return changedEmployeeScheduleBlocks[0] || null;
    return changedEmployeeScheduleBlocks.find((b) => b.key === changedEmployeeActiveBlockKey) || changedEmployeeScheduleBlocks[0] || null;
  }, [changedEmployeeActiveBlockKey, changedEmployeeScheduleBlocks]);

  const changedEmployeeActiveBlockRecords = useMemo(() => {
    if (!changedEmployeeActiveBlockData) return [];
    const normStart = normalizeDateStr(changedEmployeeActiveBlockData.startDate);
    const normEnd = normalizeDateStr(changedEmployeeActiveBlockData.endDate);
    return [...changedEmployeeAllRecords.filter((r) => normalizeDateStr(r.startDate) === normStart && normalizeDateStr(r.endDate) === normEnd)]
      .sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day));
  }, [changedEmployeeActiveBlockData, changedEmployeeAllRecords]);

  // The orange "changed" highlight only makes sense on the block the audit
  // endpoint actually reported on — if the user picks a different past
  // block from the selector, there's no change data for it, so no highlight.
  const changedEmployeeActiveChangedCells = useMemo(() => {
    if (!changedEmployeeDetail || !changedEmployeeActiveBlockData) return new Set();
    const detailKey = changedEmployeeDetail.records.length
      ? `${normalizeDateStr(changedEmployeeDetail.records[0].startDate)}|${normalizeDateStr(changedEmployeeDetail.records[0].endDate)}`
      : null;
    return detailKey && detailKey === changedEmployeeActiveBlockData.key
      ? changedEmployeeDetail.changedCells
      : new Set();
  }, [changedEmployeeDetail, changedEmployeeActiveBlockData]);

  const dialogHeaderSx = {
    bgcolor: T.accent, px: 3, py: 2,
    display: "flex", alignItems: "center", justifyContent: "space-between",
  };
  const dialogCloseBtn = (onClose, disabled) => (
    <IconButton size="small" onClick={onClose} disabled={disabled} sx={{ color: "#fff", ml: 1, flexShrink: 0, "&:hover": { bgcolor: "rgba(255,255,255,0.15)" } }} aria-label="Close">
      <Close fontSize="small" />
    </IconButton>
  );

  // [CHANGE L] Consistent access gating — mirrors DailyTimeRecordSupervisor /
  // SupervisorLeaveRequest: the live supervisor_assignment window is
  // authoritative, page_access is a secondary/cached grant, and technical
  // admins always get through. Both async checks (page access + supervisor
  // status) must resolve before deciding, so a supervisor whose assignment
  // just started (but whose page_access grant hasn't synced yet) isn't
  // bounced, and one whose window just expired isn't let in on a stale grant.
  const normalizedRole = normalizeRole(userRole);
  const isTechAdmin = ["superadmin", "technical", "administrator"].includes(normalizedRole);
  const hasPermission =
    isTechAdmin ||
    supervisorStatus?.active === true ||
    supervisorStatus?.hasAssignment === true ||   // [CHANGE] expired supervisors can still view
    hasAccess === true;

  // New: single source of truth for whether write actions are allowed
  const canEdit = isTechAdmin || supervisorStatus?.active === true;
  const writeAccess = formatWriteAccessCountdown(
    supervisorStatus?.endAt || supervisorStatus?.end,
    nowTick,
  );
  const coverage = {
    total: allUsers.length,
    withSchedule: allUsers.filter((u) => u.hasDefaultOfficialTime).length,
  };
  coverage.missing = Math.max(0, coverage.total - coverage.withSchedule);

  const assignedDepartmentOptions = [
    ...new Set(
      (supervisorDeptCtx?.departments || [])
        .filter((d) => d.active !== false)
        .map((d) => d.description || d.code)
        .filter((v) => String(v || "").trim()),
    ),
  ];
  const departmentOptions =
    assignedDepartmentOptions.length > 0
      ? assignedDepartmentOptions
      : isTechAdmin
        ? departmentTableList
        : [];

  if (accessLoading || supervisorStatusLoading) return <OfficialTimeWireframe />;
  if (!hasPermission)
    return (
      <AccessDenied
        title="Access Denied"
        message="You do not have permission to access Official Time Form. You must be assigned as a supervisor in Supervisor Assignment."
        returnPath="/home"
        returnButtonText="Return to Home"
      />
    );

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <>
      <style>{shimmerKf}</style>
      {tamperDetected && <TamperWarningBanner onRestore={handleRestoreFromServer} />}

      <LoadingOverlay
        open={loading || checkingOverlap || saving || uploading}
        message={checkingOverlap ? "Checking for conflicts…" : uploading ? "Uploading…" : saving ? "Saving…" : "Loading…"}
      />

      <Fade in timeout={embedded ? 0 : 400}>
        <Box
          sx={
            embedded
              ? {
                  height: "100%",
                  width: "100%",
                  maxWidth: "100%",
                  p: 1.75,
                  boxSizing: "border-box",
                  display: "flex",
                  flexDirection: "column",
                  overflow: "hidden",
                  minHeight: 0,
                  bgcolor: "#f7f8fa",
                }
              : {
                  py: { xs: 1, md: 2 },
                  mt: tamperDetected ? "56px" : { xs: 0, md: -2 },
                  mb: { xs: 1, md: 2 },
                  width: "100vw",
                  maxWidth: "100%",
                  position: "relative",
                  left: "55%",
                  transform: "translateX(-53%)",
                  px: { xs: 2, sm: 3, md: 6 },
                  transition: "margin-top 0.2s ease",
                }
          }
        >
          {/* ══ PAGE HEADER ══ */}
          <SectionCard sx={{ mb: embedded ? 1.5 : 2, flexShrink: 0 }}>
            <Box
              sx={{
                px: embedded ? 2.5 : 4,
                py: embedded ? 2 : 2.25,
                background: "linear-gradient(135deg, #fdf5f5 0%, #f0dede 100%)",
                display: "flex", alignItems: "center", justifyContent: "space-between",
                position: "relative", overflow: "hidden", gap: 1.5,
              }}
            >
              <Box sx={{ position: "absolute", top: -50, right: -50, width: 200, height: 200, borderRadius: "50%", background: "radial-gradient(circle,rgba(109,35,35,0.10) 0%,transparent 70%)", pointerEvents: "none" }} />
              <Box sx={{ display: "flex", alignItems: "center", gap: embedded ? 1.5 : 2.5, position: "relative", zIndex: 1, minWidth: 0 }}>
                <Schedule sx={{ fontSize: embedded ? 24 : 30, color: T.accent, flexShrink: 0 }} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontSize: embedded ? "1.05rem" : "1.2rem", fontWeight: 900, color: T.accent, lineHeight: 1.2, mb: 0.25 }}>
                    Official Time Schedule
                  </Typography>
<Button component="a" href="/organization-units" size="small">Sub-departments and designations</Button>
                  <Typography sx={{ fontSize: embedded ? "0.72rem" : "0.78rem", color: T.accentMid, fontWeight: 600 }}>
                    {!embedded && supervisorDeptCtx?.departments?.length > 0 && (
                      <>{supervisorDeptCtx.departments.map((d) => d.description || d.code).join(" · ")} · </>
                    )}
                    {embedded
                      ? "Manage schedules without leaving Daily Time Record"
                      : "Search an employee in your department to view and manage their official time schedules"}
                  </Typography>
                </Box>
              </Box>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, position: "relative", zIndex: 1, flexShrink: 0 }}>
                {lastSaved && (
                  <Box sx={{ px: 2, py: 0.6, borderRadius: 5, bgcolor: alpha("#4caf50", 0.12), border: "1px solid rgba(76,175,80,0.25)" }}>
                    <Typography sx={{ fontSize: "0.72rem", color: "#2e7d32", fontWeight: 700 }}>
                      Saved {lastSaved.toLocaleTimeString()}
                    </Typography>
                  </Box>
                )}
                {embedded && typeof onClose === "function" && (
                  <Tooltip title="Close panel">
                    <IconButton
                      onClick={onClose}
                      aria-label="Close official time panel"
                      sx={{
                        color: "#fff",
                        bgcolor: T.accent,
                        width: 34,
                        height: 34,
                        border: `1px solid ${T.accentDark}`,
                        boxShadow: `0 2px 6px ${alpha(T.accent, 0.35)}`,
                        "&:hover": { bgcolor: T.accentDark },
                      }}
                    >
                      <Close sx={{ fontSize: 18 }} />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            </Box>
            {!embedded && !isTechAdmin && supervisorStatus?.hasAssignment && (
              <SupervisorAssignmentStats
                coverage={coverage}
                writeAccess={writeAccess}
                supervisorStatus={supervisorStatus}
                nowTick={nowTick}
              />
            )}
          </SectionCard>

          {/* ══ SINGLE EMPLOYEE VIEW ══ */}
          {showSingleView && (
            <Fade in timeout={embedded ? 0 : 400} key="single-view">
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", lg: "360px 1fr 300px" },
                  gap: 2,
                  alignItems: "stretch",
                  ...(embedded
                    ? { flex: 1, minHeight: 0, overflow: "hidden" }
                    : { minHeight: { lg: "calc(100vh - 295px)" } }),
                }}
              >
                {/* ─── LEFT PANEL ─── */}
                <SectionCard sx={{ position: embedded ? "relative" : { lg: "sticky" }, top: embedded ? undefined : { lg: 16 }, minHeight: embedded ? 0 : { lg: "calc(100vh - 295px)" }, height: "100%", display: "flex", flexDirection: "column", overflow: embedded ? "auto" : undefined }}>
                  {/* Progress stepper: pick an employee, then create or upload */}
                  <Box sx={{ display: "flex", alignItems: "center", px: 2.5, py: 1.75, borderBottom: `1px solid ${T.divider}`, bgcolor: "#fff" }}>
                    {[
                      { n: 1, label: "Select employee", done: !!selectedEmployee, active: !selectedEmployee },
                      { n: 2, label: "Create or upload", done: false, active: !!selectedEmployee },
                    ].map((st, i) => (
                      <React.Fragment key={st.n}>
                        {i > 0 && <Box sx={{ flex: 1, height: 2, mx: 1, borderRadius: 1, bgcolor: selectedEmployee ? T.accent : T.accentBorder, transition: "background-color 0.2s" }} />}
                        <Box sx={{ display: "flex", alignItems: "center", gap: 0.9 }}>
                          <Box sx={{ width: 24, height: 24, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.72rem", fontWeight: 700, transition: "all 0.2s",
                            bgcolor: st.done || st.active ? T.accent : "#fff", color: st.done || st.active ? "#fff" : T.faint, border: `1.5px solid ${st.done || st.active ? T.accent : T.accentBorder}`,
                            boxShadow: st.active ? `0 0 0 3px ${alpha(T.accent, 0.15)}` : "none" }}>
                            {st.done ? <CheckCircleIcon sx={{ fontSize: 16 }} /> : st.n}
                          </Box>
                          <Typography sx={{ fontSize: "0.74rem", fontWeight: st.active || st.done ? 700 : 500, color: st.active || st.done ? T.text : T.faint, whiteSpace: "nowrap" }}>{st.label}</Typography>
                        </Box>
                      </React.Fragment>
                    ))}
                  </Box>
                  <Box sx={{ p: 2.5 }}>
                    <DepartmentEmployeeChecklist
                      onSelect={handleEmployeeSelect}
                      selectedEmployee={selectedEmployee}
                      onClear={handleEmployeeClear}
                      options={deptEmployees}
                      optionsLoading={deptEmployeesLoading}
                    />
                    {selectedEmployee ? (
                      <Box sx={{ mt: 1.5, display: "flex", alignItems: "center", gap: 1.25, px: 1.75, py: 1.25, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                        <Avatar sx={{ width: 32, height: 32, bgcolor: alpha(T.accent, 0.15), color: T.accent, fontSize: "0.78rem", fontWeight: 700, flexShrink: 0 }}>
                          {selectedEmployee.name?.charAt(0)?.toUpperCase() || "?"}
                        </Avatar>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography sx={{ fontSize: "0.85rem", fontWeight: 700, color: T.text, lineHeight: 1.2 }} noWrap>{selectedEmployee.name}</Typography>
                          <Typography sx={{ fontSize: "0.72rem", color: T.muted }}>#{selectedEmployee.employeeNumber}{selectedEmployee.department ? ` · ${selectedEmployee.department}` : ""}</Typography>
                        </Box>
                      </Box>
                    ) : (
                      <Box sx={{ mt: 1.5, display: "flex", alignItems: "center", justifyContent: "center", border: `1.5px dashed ${T.accentBorder}`, borderRadius: 2, py: 1.75, bgcolor: alpha(T.accent, 0.02) }}>
                        <Typography sx={{ fontSize: "0.75rem", color: T.faint, fontStyle: "italic" }}>No employee selected — type to search above</Typography>
                      </Box>
                    )}
                  </Box>

                  <Divider sx={{ borderColor: T.divider }} />
                  <Box sx={{ p: 2.5, display: "flex", flexDirection: "column", gap: 1.25 }}>
                    {canEdit ? (
                      <Button
                        fullWidth variant="contained"
                        onClick={() => setShowCreateModal(true)}
                        disabled={!selectedEmployee}
                        startIcon={<Add sx={{ fontSize: 18 }} />}
                        sx={{ bgcolor: T.accent, color: "#fff", borderRadius: "8px", fontWeight: 600, textTransform: "none", py: 1, boxShadow: `0 2px 10px ${alpha(T.accent, 0.35)}`, "&:hover": { bgcolor: T.accentDark }, "&:disabled": { bgcolor: alpha(T.accent, 0.35), color: "#fff" } }}
                      >
                        Create Schedule
                      </Button>
                    ) : (
                      <UploadRestrictionNotice message="Your supervisor assignment has expired. You can view schedules but can no longer create or edit them." />
                    )}
                    <Button
                      fullWidth variant="outlined"
                      onClick={() => setShowUploadModal(true)}
                      startIcon={<CloudUploadIcon />}
                      sx={{ borderColor: T.accentBorder, color: T.accent, borderRadius: "8px", fontWeight: 600, textTransform: "none", py: 1, "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent } }}
                    >
                      Excel Upload
                    </Button>
                    {!selectedEmployee && (
                      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, px: 1.5, py: 1, borderRadius: "8px", bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                        <InfoOutlined sx={{ fontSize: 16, color: T.accent, mt: "1px", flexShrink: 0 }} />
                        <Typography sx={{ fontSize: "0.74rem", color: T.muted, lineHeight: 1.5 }}>
                          <strong style={{ color: T.accent }}>Tip:</strong> select an employee from the list above first to create a schedule or upload.
                        </Typography>
                      </Box>
                    )}
                  </Box>
                </SectionCard>

                {/* ─── RIGHT PANEL ─── */}
                <SectionCard sx={{ minHeight: { lg: "calc(100vh - 295px)" }, height: "100%", display: "flex", flexDirection: "column" }}>
                  {!selectedEmployee ? (
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: { xs: 400, lg: "calc(100vh - 405px)" }, flex: 1, gap: 2, p: 4, textAlign: "center" }}>
                      <Box sx={{ width: 72, height: 72, borderRadius: "50%", bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <Schedule sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
                      </Box>
                      <Box>
                        <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: T.accent, mb: 0.5 }}>No employee selected</Typography>
                        <Typography sx={{ fontSize: "0.82rem", color: T.faint }}>Search for an employee in your department on the left to view their official time schedule.</Typography>
                      </Box>
                    </Box>
                  ) : loading ? (
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: { xs: 400, lg: "calc(100vh - 405px)" }, flex: 1, gap: 1.5 }}>
                      <CircularProgress size={22} sx={{ color: T.accent }} />
                      <Typography sx={{ fontSize: "0.88rem", color: T.muted }}>Loading schedules…</Typography>
                    </Box>
                  ) : !activeBlockData ? (
                    <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: { xs: 400, lg: "calc(100vh - 405px)" }, flex: 1, gap: 2, p: 4, textAlign: "center" }}>
                      <Box sx={{ width: 72, height: 72, borderRadius: "50%", bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <Schedule sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
                      </Box>
                      <Box>
                        <Typography sx={{ fontSize: "1rem", fontWeight: 700, color: T.accent, mb: 0.5 }}>No schedules yet</Typography>
                        <Typography sx={{ fontSize: "0.82rem", color: T.faint, mb: 1.5 }}>Fill the schedule details on the left and click "Create Schedule".</Typography>
                        <Chip label={selectedEmployee.name} size="small" sx={{ bgcolor: T.accentFaint, color: T.accent, border: `0.5px solid ${T.accentBorder}`, fontWeight: 600 }} />
                      </Box>
                    </Box>
                  ) : (
                    <>
                      <PanelHeader
                        icon={Schedule}
                        title={`${activeBlockData.academicYear || "Schedule"}`}
                        rightContent={
                          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                            <StatusBadge active={String(activeBlockData.status).toLowerCase() === "active"} />
                            {String(activeBlockData.status).toLowerCase() === "active" && canEdit && (
                              <Tooltip title="Edit this schedule">
                                <IconButton
                                  size="small"
                                  onClick={() => {
                                    const normStart = normalizeDateStr(activeBlockData.startDate);
                                    const normEnd = normalizeDateStr(activeBlockData.endDate);
                                    const rows = [...records.filter((r) => normalizeDateStr(r.startDate) === normStart && normalizeDateStr(r.endDate) === normEnd)].sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day));
                                    setViewScheduleInfo({ academicYear: activeBlockData.academicYear, startDate: activeBlockData.startDate, endDate: activeBlockData.endDate, status: activeBlockData.status });
                                    setViewScheduleRecords(rows);
                                    setViewScheduleView("workDays");
                                    setIsEditingViewSchedule(false);
                                    setEditViewRecords([]);
                                    setEditViewEndDate("");
                                    setShowViewScheduleModal(true);
                                  }}
                                  sx={{ width: 26, height: 26, border: `0.5px solid ${T.accentBorder}`, borderRadius: 1.5, color: T.faint, "&:hover": { borderColor: T.accent, color: T.accent, bgcolor: T.accentFaint } }}
                                >
                                  <Edit sx={{ fontSize: 13 }} />
                                </IconButton>
                              </Tooltip>
                            )}
                          </Box>
                        }
                      />

                      <Box sx={{ px: 3, py: 2, flex: 1 }}>
                        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 3, mb: 2.5, p: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, borderRadius: "10px", alignItems: "center" }}>
                          {[
                            { label: "Employee", value: selectedEmployee.name },
                            { label: "Employee No.", value: `#${employeeID}` },
                            { label: "Start Date", value: formatDateLong(activeBlockData.startDate) || formatDateOnly(activeBlockData.startDate) },
                            { label: "End Date", value: formatDateLong(activeBlockData.endDate) || formatDateOnly(activeBlockData.endDate) },
                          ].map(({ label, value }) => (
                            <Box key={label}>
                              <Typography sx={{ fontSize: "0.65rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.04em" }}>{label}</Typography>
                              <Typography sx={{ fontWeight: 600, color: T.text, fontSize: "0.85rem", mt: 0.25 }}>{value}</Typography>
                            </Box>
                          ))}
                          <Box sx={{ ml: "auto", alignSelf: "flex-start" }}>
                            <Box component="span" sx={{ display: "inline-flex", alignItems: "center", fontSize: "0.68rem", fontWeight: 700, bgcolor: alpha(T.accent, 0.1), color: T.accent, border: `0.5px solid ${T.accentBorder}`, borderRadius: "9px", px: 0.9, py: 0.2, whiteSpace: "nowrap" }}>
                              {scheduleBlocks.length} schedule{scheduleBlocks.length === 1 ? "" : "s"}
                            </Box>
                          </Box>
                        </Box>

                        <Box sx={{ mb: 1.75, border: `1px solid ${T.accentBorder}`, borderRadius: 1.5, overflow: "hidden", bgcolor: alpha(T.accent, 0.02) }}>
                          <Box sx={{ px: 1.5, py: 0.75, display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: `1px solid ${T.accentBorder}`, bgcolor: "#fff" }}>
                            <Typography sx={{ fontSize: "0.75rem", color: T.accent, fontWeight: 700, letterSpacing: "0.03em", textTransform: "uppercase" }}>Existing schedules</Typography>
                            <Box component="span" sx={{ fontSize: "0.68rem", fontWeight: 700, bgcolor: alpha("#2e7d32", 0.1), color: "#2e7d32", border: "0.5px solid rgba(46,125,50,0.3)", borderRadius: "9px", px: 1, py: 0.25 }}>
                              {scheduleBlocks.length}
                            </Box>
                          </Box>
                          <Box sx={{ maxHeight: 148, overflowY: "auto", "&::-webkit-scrollbar": { width: "6px" }, "&::-webkit-scrollbar-thumb": { background: "#d0b8b8", borderRadius: "4px" } }}>
                            {scheduleBlockRows.map((row, rowIndex) => (
                              <Box key={`schedule-row-${rowIndex}`} sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, borderBottom: rowIndex < scheduleBlockRows.length - 1 ? `0.5px solid ${T.accentBorder}` : "none" }}>
                                {row.map((v, colIndex) => {
                                  const absoluteIndex = rowIndex * 2 + colIndex;
                                  const isActive = String(v.status || "active").toLowerCase() === "active";
                                  const isSelected = activeScheduleKey === v.key || (!activeScheduleKey && absoluteIndex === 0);
                                  return (
                                    <Box key={v.key} onClick={() => setActiveScheduleKey(v.key)}
                                      sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.25, py: 0.65, borderLeft: isActive ? "3px solid #2e7d32" : "3px solid transparent", borderRight: { md: colIndex === 0 ? `0.5px solid ${T.accentBorder}` : "none" }, cursor: "pointer", bgcolor: isSelected ? alpha(T.accent, 0.06) : "transparent", transition: "all 0.15s", "&:hover": { bgcolor: T.accentFaint } }}
                                    >
                                      <Box sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: isActive ? "#2e7d32" : "#b7b7b7", flexShrink: 0 }} />
                                      <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Typography sx={{ fontSize: "0.76rem", fontWeight: 700, color: T.text, lineHeight: 1.2 }} noWrap>{formatScheduleDisplayText(v.academicYear)}</Typography>
                                        <Typography sx={{ fontSize: "0.68rem", color: T.faint, mt: 0.1 }} noWrap>
                                          {formatPeriodBoundary(v.startDate)} to {formatPeriodBoundary(v.endDate)}
                                        </Typography>
                                      </Box>
                                      <Tooltip title="View in modal">
                                        <IconButton size="small"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const normStart = normalizeDateStr(v.startDate);
                                            const normEnd = normalizeDateStr(v.endDate);
                                            setViewScheduleInfo({ academicYear: v.academicYear, startDate: v.startDate, endDate: v.endDate, status: v.status });
                                            setViewScheduleRecords([...records.filter((r) => normalizeDateStr(r.startDate) === normStart && normalizeDateStr(r.endDate) === normEnd)].sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day)));
                                            setViewScheduleView("workDays");
                                            setIsEditingViewSchedule(false);
                                            setEditViewRecords([]);
                                            setEditViewEndDate("");
                                            setShowViewScheduleModal(true);
                                          }}
                                          sx={{ width: 22, height: 22, border: `0.5px solid ${T.accentBorder}`, borderRadius: 1.25, color: T.faint, "&:hover": { borderColor: T.accent, color: T.accent, bgcolor: T.accentFaint } }}
                                        >
                                          <Visibility sx={{ fontSize: 11.5 }} />
                                        </IconButton>
                                      </Tooltip>
                                    </Box>
                                  );
                                })}
                                {row.length === 1 && <Box sx={{ display: { xs: "none", md: "block" } }} />}
                              </Box>
                            ))}
                          </Box>
                        </Box>

                        <Box sx={{ mb: 2 }}>
                          <ScheduleTabBar activeTab={scheduleView} setTab={setScheduleView} />
                        </Box>

                        <PremiumTableContainer>
                          <Table size="small" stickyHeader>
                            <ScheduleTimeRows
                              records={activeBlockRecords.length > 0 ? activeBlockRecords : DAYS_ORDER.map((day) => makeDefaultRow(employeeID, day))}
                              onChangeRecord={() => {}}
                              scheduleView={scheduleView}
                              readOnly
                            />
                          </Table>
                        </PremiumTableContainer>
                      </Box>

                      <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 1.75, display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 1.5 }}>
                        <Typography sx={{ fontSize: "0.72rem", color: T.faint, flex: 1 }}>Viewing in read-only mode — click Edit to make changes</Typography>
                        {String(activeBlockData.status).toLowerCase() === "active" && canEdit && (
                          <Button
                            variant="outlined" size="small" startIcon={<Edit sx={{ fontSize: 14 }} />}
                            onClick={() => {
                              const normStart = normalizeDateStr(activeBlockData.startDate);
                              const normEnd = normalizeDateStr(activeBlockData.endDate);
                              const rows = [...records.filter((r) => normalizeDateStr(r.startDate) === normStart && normalizeDateStr(r.endDate) === normEnd)].sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day));
                              setViewScheduleInfo({ academicYear: activeBlockData.academicYear, startDate: activeBlockData.startDate, endDate: activeBlockData.endDate, status: activeBlockData.status });
                              setViewScheduleRecords(rows);
                              setViewScheduleView("workDays");
                              setIsEditingViewSchedule(false);
                              setEditViewRecords([]);
                              setEditViewEndDate("");
                              setShowViewScheduleModal(true);
                            }}
                            sx={{ borderColor: T.accentBorder, color: T.accent, textTransform: "none", fontWeight: 600, "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent } }}
                          >
                            Edit Schedule
                          </Button>
                        )}
                      </Box>
                    </>
                  )}
                </SectionCard>

                <SectionCard sx={{ minHeight: { lg: "calc(100vh - 295px)" }, height: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
    <PanelHeader icon={AccessTime} title="Past Periods" rightContent={pastPeriods.length > 0 && <Chip label={pastPeriods.length} size="small" />} />
    <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehaviorY: "contain" }}>
      {pastPeriodsLoading ? (
        <Box sx={{ py: 4, display: "flex", justifyContent: "center" }}><CircularProgress size={18} sx={{ color: T.accent }} /></Box>
      ) : pastPeriods.length === 0 ? (
        <Typography sx={{ px: 2.5, py: 3, fontSize: "0.8rem", color: T.faint, fontStyle: "italic" }}>No past periods found.</Typography>
      ) : (
        <List dense disablePadding>
          {pastPeriods.map((p) => (
            <ListItem key={p.id} button onClick={() => handleOpenPastPeriod(p)}
              sx={{ py: 1.25, px: 2, borderBottom: `1px solid ${T.divider}`, "&:hover": { bgcolor: T.accentFaint } }}>
              <Box sx={{ width: "100%" }}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
                  <Typography sx={{ fontSize: "0.85rem", fontWeight: 700, color: T.text }}>{p.department}</Typography>
                  <Box
                    component="span"
                    sx={{
                      flexShrink: 0,
                      fontSize: "0.65rem", fontWeight: 700,
                      px: 0.9, py: 0.2, borderRadius: "9px",
                      border: "0.5px solid",
                      ...(p.active
                        ? { bgcolor: "rgba(46,125,50,0.08)", color: "#2e7d32", borderColor: "rgba(46,125,50,0.3)" }
                        : { bgcolor: "rgba(237,108,2,0.08)", color: "#b45309", borderColor: "rgba(237,108,2,0.3)" }),
                    }}
                  >
                    {p.active ? "Currently Active" : "Expired"}
                  </Box>
                </Box>
                <Typography sx={{ fontSize: "0.75rem", color: T.muted, mt: 0.25 }}>
                  {pastPeriodText(p)}
                </Typography>
              </Box>
            </ListItem>
          ))}
        </List>
      )}
    </Box>
  </SectionCard>
              </Box>
            </Fade>
          )}

          {/* ══ ALL USERS VIEW ══ */}
          {showAllUsers && (
            <Fade in timeout={400} key="all-users-view">
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: { xs: "1fr", lg: "360px 1fr" },
                  gap: 2,
                  alignItems: "stretch",
                  minHeight: { lg: "calc(100vh - 295px)" },
                }}
              >
                {/* ─── LEFT PANEL ─── */}
                <SectionCard
                  sx={{
                    position: { lg: "sticky" },
                    top: { lg: 16 },
                    minHeight: { lg: "calc(100vh - 295px)" },
                    height: "100%",
                    display: "flex",
                    flexDirection: "column",
                    overflowY: { lg: "auto" },
                  }}
                >
                  <PanelHeader icon={PeopleIcon} title="Bulk actions" />
                  <Box sx={{ p: 2.5, display: "flex", flexDirection: "column", gap: 1.25 }}>
                    <Button
                      fullWidth variant="contained" size="small"
                      onClick={openBulkModalForSelected}
                      disabled={selectedUsers.size === 0}
                      startIcon={<CheckCircleIcon sx={{ fontSize: 16 }} />}
                      sx={{
                        bgcolor: T.accent, color: "#fff", borderRadius: "8px", fontWeight: 600,
                        textTransform: "none", py: 1, boxShadow: `0 2px 10px ${alpha(T.accent, 0.35)}`,
                        "&:hover": { bgcolor: T.accentDark },
                        "&.Mui-disabled": { bgcolor: "#c0a0a0", color: "#fff" },
                      }}
                    >
                      Bulk Create (Selected: {selectedUsers.size})
                    </Button>
                    <Button
                      fullWidth variant="outlined" size="small"
                      onClick={openBulkModalForAllMissing}
                      disabled={allUsers.filter((u) => !u.hasDefaultOfficialTime).length === 0}
                      sx={{
                        borderColor: T.accentBorder, color: T.accent, textTransform: "none",
                        fontWeight: 600, py: 1, borderRadius: "8px",
                        "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent },
                      }}
                    >
                      Bulk Create (All Missing)
                    </Button>
                  </Box>

                  <Divider sx={{ borderColor: T.divider }} />

                  <PanelHeader
                    icon={CloudUploadIcon}
                    title="Excel upload by department"
                    rightContent={<Typography sx={{ fontSize: "0.7rem", color: T.faint, fontStyle: "italic" }}>optional</Typography>}
                  />
                  {uploadRestrictionMessage && <UploadRestrictionNotice message={uploadRestrictionMessage} />}
                  <Box sx={{ p: 2.5 }}>
                    <Typography sx={{ fontSize: "0.71rem", color: T.faint, mb: 1.5 }}>
                      Only rows for employees in the selected department will be processed.
                    </Typography>

                    <DepartmentAutocomplete
                      TextFieldComponent={ModernTextField}
                      label="Target department"
                      placeholder="Select department…"
                      value={deptUploadDepartment}
                      disabled={!canUploadExcel}
                      onChange={setDeptUploadDepartment}
                      departments={departmentOptions}
                      allValue={null}
                      fontSize="0.85rem"
                      sx={{ mb: 1.5 }}
                    />

                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                      <input type="file" accept=".xlsx,.xls" id="dept-upload-button" style={{ display: "none" }} onChange={(e) => setDeptFile(e.target.files[0] || null)} />
                      <label htmlFor="dept-upload-button">
                        <Button
                          variant="outlined" component="span" size="small" startIcon={<CloudUploadIcon />}
                          sx={{ borderColor: T.accentBorder, color: T.accent, textTransform: "none", fontWeight: 600, "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent } }}
                        >
                          Choose file
                        </Button>
                      </label>
                      <Button
                        variant="contained" size="small"
                        onClick={handleAnalyzeDeptFile}
                        disabled={!deptFile || !deptUploadDepartment || deptAnalyzing || deptConfirming || !canUploadExcel}
                        startIcon={deptAnalyzing ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : <SearchIcon />}
                        sx={{ bgcolor: T.accent, color: "#fff", textTransform: "none", fontWeight: 600, "&:hover": { bgcolor: T.accentDark } }}
                      >
                        {deptAnalyzing ? "Validating…" : "Validate"}
                      </Button>
                    </Box>

                    {deptFile && (
                      <Typography
                        variant="body2"
                        sx={{ mt: 1, color: T.muted, bgcolor: T.accentFaint, border: `0.5px solid ${T.accentBorder}`, borderRadius: 1.5, px: 1.25, py: 0.5, fontSize: "0.8rem", display: "inline-block" }}
                      >
                        {deptFile.name}
                      </Typography>
                    )}
                    {deptFile && !deptUploadDepartment && (
                      <Typography sx={{ mt: 1, fontSize: "0.71rem", color: "#b45309" }}>
                        Select a target department before validating — rows for other departments will be skipped.
                      </Typography>
                    )}
                    {/* [CHANGE I] Readability note for the optional Name column */}
                    <Typography sx={{ mt: 1, fontSize: "0.7rem", color: T.faint, fontStyle: "italic" }}>
                      An optional "Name" column is supported for readability only — Department is always resolved from the system by Employee Number, not from the Excel file.
                    </Typography>
                  </Box>

                  <Divider sx={{ borderColor: T.divider }} />

                  {/* Excel upload by Employment Category — mirrors the Department
                      upload panel above, but scopes rows to a single Employment Category
                      (e.g. "Non-Teaching | General Administration") instead of a Department.
                      [CHANGE H] Target dropdown items now show a colorHex dot matching
                      the type's color from EmploymentCategoryManagement.jsx. */}
                  <PanelHeader
                    icon={CloudUploadIcon}
                    title="Excel upload by employment category"
                    rightContent={<Typography sx={{ fontSize: "0.7rem", color: T.faint, fontStyle: "italic" }}>optional</Typography>}
                  />
                  {uploadRestrictionMessage && <UploadRestrictionNotice message={uploadRestrictionMessage} />}
                  <Box sx={{ p: 2.5 }}>
                    <Typography sx={{ fontSize: "0.71rem", color: T.faint, mb: 1.5 }}>
                      Only rows for employees assigned to the selected employment category will be processed.
                    </Typography>

                    <ModernTextField
                      select fullWidth size="small" label="Target employment category"
                      value={catUploadCategory}
                      disabled={!canUploadExcel}
                      onChange={(e) => setCatUploadCategory(e.target.value)}
                      sx={{ mb: 1.5 }}
                      SelectProps={{
                        renderValue: (val) => {
                          if (!val) return <Typography sx={{ color: T.faint, fontSize: "0.875rem" }}>Select employment category…</Typography>;
                          const found = employmentCategoryList.find((c) => String(c.id) === String(val));
                          if (!found) return val;
                          return (
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              <Circle sx={{ fontSize: 8, color: found.colorHex || DEFAULT_CATEGORY_COLOR }} />
                              <Typography sx={{ fontSize: "0.875rem" }}>{found.label}</Typography>
                            </Box>
                          );
                        },
                      }}
                    >
                      <MenuItem value="" disabled>
                        <Typography sx={{ color: T.faint, fontSize: "0.875rem" }}>Select employment category…</Typography>
                      </MenuItem>
                      {employmentCategoryList.map((c) => (
                        <MenuItem key={c.id} value={String(c.id)}>
                          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                            <Circle sx={{ fontSize: 8, color: c.colorHex || DEFAULT_CATEGORY_COLOR }} />
                            <Typography sx={{ fontSize: "0.875rem" }}>{c.label}</Typography>
                          </Box>
                        </MenuItem>
                      ))}
                    </ModernTextField>

                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                      <input type="file" accept=".xlsx,.xls" id="cat-upload-button" style={{ display: "none" }} onChange={(e) => setCatFile(e.target.files[0] || null)} />
                      <label htmlFor="cat-upload-button">
                        <Button
                          variant="outlined" component="span" size="small" startIcon={<CloudUploadIcon />}
                          sx={{ borderColor: T.accentBorder, color: T.accent, textTransform: "none", fontWeight: 600, "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent } }}
                        >
                          Choose file
                        </Button>
                      </label>
                      <Button
                        variant="contained" size="small"
                        onClick={handleAnalyzeCatFile}
                        disabled={!catFile || !catUploadCategory || catAnalyzing || catConfirming || !canUploadExcel}
                        startIcon={catAnalyzing ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : <SearchIcon />}
                        sx={{ bgcolor: T.accent, color: "#fff", textTransform: "none", fontWeight: 600, "&:hover": { bgcolor: T.accentDark } }}
                      >
                        {catAnalyzing ? "Validating…" : "Validate"}
                      </Button>
                    </Box>

                    {catFile && (
                      <Typography
                        variant="body2"
                        sx={{ mt: 1, color: T.muted, bgcolor: T.accentFaint, border: `0.5px solid ${T.accentBorder}`, borderRadius: 1.5, px: 1.25, py: 0.5, fontSize: "0.8rem", display: "inline-block" }}
                      >
                        {catFile.name}
                      </Typography>
                    )}
                    {catFile && !catUploadCategory && (
                      <Typography sx={{ mt: 1, fontSize: "0.71rem", color: "#b45309" }}>
                        Select a target employment category before validating — rows for other categories will be skipped.
                      </Typography>
                    )}
                    {/* [CHANGE I] Readability note for the optional Name column */}
                    <Typography sx={{ mt: 1, fontSize: "0.7rem", color: T.faint, fontStyle: "italic" }}>
                      An optional "Name" column is supported for readability only — Employment Category is always resolved from the system by Employee Number, not from the Excel file.
                    </Typography>
                  </Box>
                </SectionCard>

                {/* ─── RIGHT PANEL — table card, with Search & Filter bar at the top ─── */}
                <SectionCard sx={{ minHeight: { lg: "calc(100vh - 295px)" }, height: "100%", display: "flex", flexDirection: "column" }}>
                  <PanelHeader
                    icon={PeopleIcon}
                    title="All Users — Official Time Status"
                    rightContent={
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                        {activeFilterCount > 0 && (
                          <Button
                            size="small"
                            onClick={clearAllFilters}
                            sx={{ fontSize: "0.68rem", color: T.accent, textTransform: "none", fontWeight: 700, minWidth: 0, p: 0 }}
                          >
                            Clear filters ({activeFilterCount})
                          </Button>
                        )}
                        <Box
                          component="span"
                          sx={{
                            display: "inline-flex", alignItems: "center", fontSize: "0.68rem", fontWeight: 700,
                            bgcolor: alpha(T.accent, 0.1), color: T.accent, border: `0.5px solid ${T.accentBorder}`,
                            borderRadius: "9px", px: 0.9, py: 0.2, whiteSpace: "nowrap",
                          }}
                        >
                          {filteredAllUsers.length} user{filteredAllUsers.length === 1 ? "" : "s"}
                        </Box>
                      </Box>
                    }
                  />

                  {/* ── Search & Filter bar — now lives at the top of the table card ── */}
                  <Box sx={{ px: 2.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: alpha(T.accent, 0.02) }}>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.25, alignItems: "flex-start" }}>
                      <ModernTextField
                        size="small"
                        placeholder="Search by name or employee number…"
                        value={searchQuery}
                        onChange={(e) => { setSearchQuery(e.target.value); setAllUsersPage(0); }}
                        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ color: T.accentMid, fontSize: 18 }} /></InputAdornment> }}
                        sx={{ flex: "2 1 240px", minWidth: 220 }}
                      />

                      <DepartmentAutocomplete
                        TextFieldComponent={ModernTextField}
                        label="Department"
                        value={filterDepartment}
                        onChange={(v) => { setFilterDepartment(v); setAllUsersPage(0); }}
                        departments={departmentOptions}
                        fontSize="0.85rem"
                        fullWidth={false}
                        sx={{ flex: "1 1 170px", minWidth: 160 }}
                      />

                      {/* Employment Category filter — independent axis from Department above.
                          [CHANGE H] color dot added to match module styling. */}
                      <ModernTextField
                        select size="small" label="Employment Category"
                        value={filterEmploymentCategory}
                        onChange={(e) => { setFilterEmploymentCategory(e.target.value); setAllUsersPage(0); }}
                        sx={{ flex: "1 1 200px", minWidth: 190 }}
                        SelectProps={{
                          renderValue: (val) => {
                            if (!val) return <Typography sx={{ fontSize: "0.875rem", color: T.faint }}>All Employment Categories</Typography>;
                            const found = employmentCategoryList.find((c) => String(c.id) === String(val));
                            if (!found) return val;
                            return (
                              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                <Circle sx={{ fontSize: 8, color: found.colorHex || DEFAULT_CATEGORY_COLOR }} />
                                <Typography sx={{ fontSize: "0.875rem" }}>{found.label}</Typography>
                              </Box>
                            );
                          },
                        }}
                      >
                        <MenuItem value="">All Employment Categories</MenuItem>
                        {hasJobOrderCategory(employmentCategoryList.map((c) => c.label)) && (
                          <MenuItem value={JOB_ORDER_ALL} sx={{ fontWeight: 700 }}>{JOB_ORDER_ALL}</MenuItem>
                        )}
                        {employmentCategoryList.filter((c) => !isJobOrderLabel(c.label)).map((c) => (
                          <MenuItem key={c.id} value={String(c.id)}>
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                              <Circle sx={{ fontSize: 8, color: c.colorHex || DEFAULT_CATEGORY_COLOR }} />
                              <Typography sx={{ fontSize: "0.875rem" }}>{c.label}</Typography>
                            </Box>
                          </MenuItem>
                        ))}
                      </ModernTextField>

                      <ModernTextField
                        select size="small" label="Status"
                        value={filterStatus}
                        onChange={(e) => { setFilterStatus(e.target.value); setAllUsersPage(0); }}
                        sx={{ flex: "1 1 150px", minWidth: 140 }}
                      >
                        <MenuItem value="">All Statuses</MenuItem>
                        <MenuItem value="active">Has Schedule</MenuItem>
                        <MenuItem value="inactive">No Schedule</MenuItem>
                      </ModernTextField>

                      <ModernTextField
                        select size="small" label="Academic Year"
                        value={filterAcademicYear}
                        onChange={(e) => { setFilterAcademicYear(e.target.value); setAllUsersPage(0); }}
                        sx={{ flex: "1 1 160px", minWidth: 150 }}
                      >
                        <MenuItem value="">All Academic Years</MenuItem>
                        {academicYearOptions.map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
                      </ModernTextField>

                      <ModernTextField
                        size="small" label="Start date from" type="date"
                        InputLabelProps={{ shrink: true }}
                        value={filterStartDate}
                        onChange={(e) => { setFilterStartDate(e.target.value); setAllUsersPage(0); }}
                        sx={{ flex: "1 1 150px", minWidth: 145 }}
                      />

                      <ModernTextField
                        size="small" label="End date until" type="date"
                        InputLabelProps={{ shrink: true }}
                        value={filterEndDate}
                        onChange={(e) => { setFilterEndDate(e.target.value); setAllUsersPage(0); }}
                        sx={{ flex: "1 1 150px", minWidth: 145 }}
                      />
                    </Box>
                  </Box>

                  <Box sx={{ p: 2.5, flex: 1, display: "flex", flexDirection: "column" }}>
                    {loadingUsers ? (
                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1, gap: 1.5, py: 6 }}>
                        <CircularProgress size={22} sx={{ color: T.accent }} />
                        <Typography sx={{ fontSize: "0.88rem", color: T.muted }}>Loading users…</Typography>
                      </Box>
                    ) : (
                      <>
                        <PremiumTableContainer>
                          <Table stickyHeader>
                            <TableHead>
                              <TableRow sx={{ bgcolor: T.accent }}>
                                <TableCell sx={{ bgcolor: T.accent, py: 1.25 }}>
                                  <Checkbox
                                    checked={paginatedAllUsers.length > 0 && paginatedAllUsers.every((u) => selectedUsers.has(u.employeeNumber))}
                                    indeterminate={paginatedAllUsers.some((u) => selectedUsers.has(u.employeeNumber)) && !paginatedAllUsers.every((u) => selectedUsers.has(u.employeeNumber))}
                                    onChange={(e) => { if (e.target.checked) setSelectedUsers(new Set(paginatedAllUsers.map((u) => u.employeeNumber))); else setSelectedUsers(new Set()); }}
                                    sx={{ color: "rgba(255,255,255,0.7)", "&.Mui-checked": { color: "#fff" }, "&.MuiCheckbox-indeterminate": { color: "#fff" } }}
                                  />
                                </TableCell>
                                {["Employee Number","Name","Department","Employment Category","Academic Year","Status","Start Date","End Date"].map((h) => (
                                  <TableCell key={h} sx={{ color: "#fff", bgcolor: T.accent, fontSize: "0.7rem", letterSpacing: "0.07em", textTransform: "uppercase", fontWeight: 700, py: 1.25 }}>{h}</TableCell>
                                ))}
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {paginatedAllUsers.map((user) => (
                                <TableRow key={user.employeeNumber} sx={{ "&:nth-of-type(even)": { bgcolor: T.rowOdd }, "&:hover": { bgcolor: T.rowHover } }}>
                                  <TableCell>
                                    <Checkbox
                                      checked={selectedUsers.has(user.employeeNumber)}
                                      onChange={() => { setSelectedUsers((prev) => { const n = new Set(prev); if (n.has(user.employeeNumber)) n.delete(user.employeeNumber); else n.add(user.employeeNumber); return n; }); }}
                                      sx={{ color: T.accentBorder, "&.Mui-checked": { color: T.accent } }}
                                      size="small"
                                    />
                                  </TableCell>
                                  <TableCell sx={{ fontSize: "0.88rem" }}>{user.employeeNumber}</TableCell>
                                  <TableCell sx={{ fontSize: "0.88rem" }}>{user.fullName || "N/A"}</TableCell>
                                  <TableCell sx={{ fontSize: "0.88rem" }}>{user.department || "—"}</TableCell>
                                  {/* [CHANGE H] Employment Category column now renders a colored
                                      chip (dot + label) using employmentCategoryColor from the
                                      backend, matching the Manage Types / Assign Categories tabs
                                      in EmploymentCategoryManagement.jsx. */}
                                  <TableCell>
                                    <EmploymentCategoryChip
                                      label={user.employmentCategoryLabel}
                                      colorHex={user.employmentCategoryColor || employmentCategoryColorById.get(String(user.employmentCategoryId))}
                                    />
                                  </TableCell>
                                  <TableCell sx={{ fontSize: "0.88rem" }}>{user.academicYear || "—"}</TableCell>
                                  <TableCell>
                                    {user.hasDefaultOfficialTime ? (
                                      <Chip icon={<CheckCircleIcon sx={{ fontSize: "14px !important" }} />} label="Has Schedule" size="small" sx={{ bgcolor: alpha("#4caf50", 0.1), color: "#2e7d32", border: "1px solid #c8e6c9", fontWeight: 600 }} />
                                    ) : (
                                      <Chip icon={<CancelIcon sx={{ fontSize: "14px !important" }} />} label="No Schedule" size="small" sx={{ bgcolor: alpha("#f44336", 0.1), color: "#c62828", border: "1px solid #ffcdd2", fontWeight: 600 }} />
                                    )}
                                  </TableCell>
                                  <TableCell sx={{ fontSize: "0.88rem" }}>{user.startDate ? formatDateOnly(user.startDate) : "—"}</TableCell>
                                  <TableCell sx={{ fontSize: "0.88rem" }}>{user.endDate ? formatDateOnly(user.endDate) : "—"}</TableCell>
                                </TableRow>
                              ))}
                              {filteredAllUsers.length === 0 && (
                                <TableRow>
                                  <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                                    <Typography sx={{ color: T.accent }}>{searchQuery ? "No users found matching your search." : "No users found."}</Typography>
                                  </TableCell>
                                </TableRow>
                              )}
                            </TableBody>
                          </Table>
                        </PremiumTableContainer>
                        <Box sx={{ borderTop: `1px solid ${T.divider}` }}>
                          <TablePagination
                            component="div"
                            count={filteredAllUsers.length}
                            page={allUsersPage}
                            onPageChange={(_, p) => setAllUsersPage(p)}
                            rowsPerPage={allUsersRowsPerPage}
                            onRowsPerPageChange={(e) => { setAllUsersRowsPerPage(parseInt(e.target.value, 10)); setAllUsersPage(0); }}
                            rowsPerPageOptions={[10, 20, 30, 50]}
                          />
                        </Box>
                      </>
                    )}
                  </Box>
                </SectionCard>
              </Box>
            </Fade>
          )}

          {/* ══════════════ DIALOGS ══════════════ */}

          {/* ── Create / Bulk Schedule ── */}
          <Dialog
            open={showScheduleModal}
            onClose={() => { if (saving) return; setShowScheduleModal(false); setIsBulkSchedule(false); setBulkTargetEmployees([]); }}
            maxWidth={false}
            PaperProps={{ sx: { borderRadius: 2, overflow: "hidden", width: "96vw", maxWidth: "1500px" } }}
          >
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Schedule sx={{ color: "#fff", fontSize: 20 }} />
                <Box>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "1rem", lineHeight: 1.25 }}>
                    {isBulkSchedule ? "Bulk Schedule — Step 2 of 2" : "Create New Schedule"}
                  </Typography>
                  <Typography sx={{ color: "rgba(255,255,255,0.8)", fontSize: "0.78rem", mt: 0.25 }}>
                    {isBulkSchedule ? `Setting time for ${bulkTargetEmployees.length} employee(s)` : selectedEmployee ? `${selectedEmployee.name} (#${employeeID})` : `Employee #${employeeID}`}
                  </Typography>
                </Box>
              </Box>
              {dialogCloseBtn(() => { if (saving) return; setShowScheduleModal(false); setIsBulkSchedule(false); setBulkTargetEmployees([]); }, saving)}
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 0 }}>
              <Box sx={{ bgcolor: "#f7f0f0", border: `1px solid ${T.accentBorder}`, borderRadius: 1.5, p: 2, mb: 2.5 }}>
                <Typography sx={{ fontSize: "0.72rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px", mb: 1.5 }}>
                  Schedule Period (read-only — set before opening)
                </Typography>
                <Grid container spacing={1.5}>
                  {[
                    { label: "Academic Year", value: draftAcademicYear },
                    { label: "Semester", value: draftSemester },
                    { label: "Start Date", value: formatDateLong(draftStartDate) || draftStartDate },
                    { label: "End Date", value: formatDateLong(draftEndDate) || draftEndDate },
                  ].map(({ label, value }) => (
                    <Grid item xs={6} sm={3} key={label}>
                      <Typography sx={{ fontSize: "0.65rem", color: "#999", textTransform: "uppercase", letterSpacing: "0.4px", mb: 0.25 }}>{label}</Typography>
                      <Typography sx={{ fontSize: "0.85rem", fontWeight: 600, color: T.text }}>{value || "—"}</Typography>
                    </Grid>
                  ))}
                </Grid>
              </Box>

              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2, gap: 1, flexWrap: "wrap" }}>
                <ScheduleTabBar activeTab={modalScheduleView} setTab={setModalScheduleView} />
                <Box sx={{ display: "flex", gap: 1, flexShrink: 0 }}>
                  <Button size="small" variant="outlined" onClick={handleClearModalTimes} startIcon={<ClearAll fontSize="small" />}
                    sx={{ borderColor: T.accentBorder, color: T.accent, fontWeight: 600, textTransform: "none", fontSize: "0.78rem", "&:hover": { bgcolor: T.accentFaint } }}
                  >
                    Clear Tab
                  </Button>
                  <Button size="small" variant="outlined" onClick={handleResetModalToDefault}
                    sx={{ borderColor: T.accentBorder, color: "#555", fontWeight: 600, textTransform: "none", fontSize: "0.78rem", "&:hover": { bgcolor: "#f5f5f5" } }}
                  >
                    Reset Default
                  </Button>
                </Box>
              </Box>

              <TableContainer sx={{ border: `1px solid ${T.divider}`, borderRadius: 1.5, overflow: "auto", mb: 3 }}>
                <Table size="small">
                  <ScheduleTimeRows
                    records={modalRecords}
                    onChangeRecord={handleModalRecordChange}
                    scheduleView={modalScheduleView}
                    readOnly={false}
                  />
                </Table>
              </TableContainer>
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 1.5 }}>
              <Button variant="outlined" onClick={() => { if (saving) return; setShowScheduleModal(false); setIsBulkSchedule(false); setBulkTargetEmployees([]); }} disabled={saving}
                sx={{ borderColor: "#ccc", color: "#444", fontWeight: 600, textTransform: "none" }}
              >
                Cancel
              </Button>
              <Button variant="contained" disableElevation onClick={handleSubmitFromModal} disabled={saving}
                startIcon={saving ? <CircularProgress size={15} sx={{ color: "#fff" }} /> : <SaveIcon />}
                sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", minWidth: 140, "&:hover": { bgcolor: T.accentDark }, "&.Mui-disabled": { bgcolor: "#c0a0a0", color: "#fff" } }}
              >
                {saving ? "Saving…" : "Save Schedule"}
              </Button>
            </Box>
          </Dialog>

          {/* ── View/Edit Schedule Modal ── */}
          <Dialog
            open={showViewScheduleModal}
            onClose={() => { setShowViewScheduleModal(false); setIsEditingViewSchedule(false); setEditViewRecords([]); setEditViewEndDate(""); }}
            maxWidth={false}
            PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden", width: "96vw", maxWidth: "1500px" } }}
          >
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
                {isEditingViewSchedule ? <Edit sx={{ color: "#fff", fontSize: 20 }} /> : <Visibility sx={{ color: "#fff", fontSize: 20 }} />}
                <Box>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.975rem", lineHeight: 1.25 }}>
                    {isEditingViewSchedule ? "Edit Official Time Schedule" : "View Official Time Schedule"}
                  </Typography>
                  <Typography sx={{ color: "rgba(255,255,255,0.75)", fontSize: "0.78rem", mt: 0.25 }}>
                    {selectedEmployee ? `${employeeID} — ${selectedEmployee.name}` : `Employee #${employeeID}`}
                  </Typography>
                </Box>
              </Box>
              {dialogCloseBtn(() => { setShowViewScheduleModal(false); setIsEditingViewSchedule(false); setEditViewRecords([]); setEditViewEndDate(""); })}
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 0 }}>
              {viewScheduleInfo && (
                <>
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 3, mb: 2.5, p: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, borderRadius: "12px", alignItems: "flex-end" }}>
                    {[
                      { label: "Academic Year", value: viewScheduleInfo.academicYear || "—" },
                      { label: "Start Date", value: formatDateLong(viewScheduleInfo.startDate) || formatDateOnly(viewScheduleInfo.startDate) },
                    ].map(({ label, value }) => (
                      <Box key={label}>
                        <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px" }}>{label}</Typography>
                        <Typography sx={{ fontWeight: 600, color: T.text, fontSize: "0.88rem", mt: 0.25 }}>{value}</Typography>
                      </Box>
                    ))}
                    <Box>
                      <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px", mb: 0.5 }}>
                        End Date
                        {isEditingViewSchedule && <Box component="span" sx={{ ml: 0.75, fontSize: "0.65rem", color: "#2e7d32", fontWeight: 600, textTransform: "none" }}>(editable)</Box>}
                      </Typography>
                      {isEditingViewSchedule ? (
                        <TextField size="small" type="date" InputLabelProps={{ shrink: true }} value={editViewEndDate} onChange={(e) => setEditViewEndDate(e.target.value)} inputProps={{ min: normalizeDateStr(viewScheduleInfo.startDate) || undefined }}
                          sx={{ bgcolor: "#fff", minWidth: 160, "& .MuiOutlinedInput-root": { fontSize: "0.85rem", borderRadius: "8px", "&.Mui-focused fieldset": { borderColor: T.accent } }, "& .MuiOutlinedInput-notchedOutline": { borderColor: T.accent } }}
                        />
                      ) : (
                        <Typography sx={{ fontWeight: 600, color: T.text, fontSize: "0.88rem" }}>
                          {formatDateLong(viewScheduleInfo.endDate) || formatDateOnly(viewScheduleInfo.endDate)}
                        </Typography>
                      )}
                    </Box>
                    <Box>
                      <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px" }}>Status</Typography>
                      <Box sx={{ mt: 0.5 }}><StatusBadge active={String(viewScheduleInfo.status).toLowerCase() === "active"} /></Box>
                    </Box>
                  </Box>
                  <Box sx={{ mb: 2 }}>
                    <ScheduleTabBar
                      activeTab={isEditingViewSchedule ? editViewScheduleView : viewScheduleView}
                      setTab={isEditingViewSchedule ? setEditViewScheduleView : setViewScheduleView}
                    />
                  </Box>
                  <TableContainer sx={{ border: `1px solid ${T.divider}`, borderRadius: "10px", overflow: "hidden", mb: 3 }}>
                    <Table size="small">
                      {isEditingViewSchedule ? (
                        <ScheduleTimeRows
                          records={[...editViewRecords].sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day))}
                          onChangeRecord={(index, field, value) => {
                            const sorted = [...editViewRecords].sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day));
                            const day = sorted[index]?.day;
                            setEditViewRecords((prev) => prev.map((r) => r.day === day ? { ...r, [field]: value } : r));
                          }}
                          scheduleView={editViewScheduleView}
                          readOnly={false}
                        />
                      ) : (
                        <ScheduleTimeRows
                          records={[...viewScheduleRecords].sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day))}
                          onChangeRecord={() => {}}
                          scheduleView={viewScheduleView}
                          readOnly
                        />
                      )}
                    </Table>
                  </TableContainer>
                </>
              )}
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 1.5 }}>
              {isEditingViewSchedule ? (
                <>
                  <Button variant="outlined" onClick={handleCancelEditViewSchedule} disabled={editViewSaving} sx={{ fontWeight: 700, textTransform: "none", borderColor: "#ccc", color: "#444", "&:hover": { bgcolor: "#f5f5f5" } }}>Cancel</Button>
                  <Button variant="contained" disableElevation startIcon={editViewSaving ? <CircularProgress size={15} sx={{ color: "#fff" }} /> : <SaveIcon />} onClick={handleSaveEditedSchedule} disabled={editViewSaving}
                    sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", minWidth: 130, "&:hover": { bgcolor: T.accentDark } }}
                  >
                    {editViewSaving ? "Saving…" : "Save Changes"}
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outlined" onClick={() => setShowViewScheduleModal(false)} sx={{ fontWeight: 700, textTransform: "none", borderColor: "#ccc", color: "#444", "&:hover": { bgcolor: "#f5f5f5" } }}>Close</Button>
                  {viewScheduleInfo && String(viewScheduleInfo.status).toLowerCase() === "active" && (
                    <Button variant="contained" disableElevation startIcon={<Edit />} onClick={handleStartEditViewSchedule}
                      sx={{ fontWeight: 700, textTransform: "none", bgcolor: T.accent, color: "#fff", "&:hover": { bgcolor: T.accentDark } }}
                    >
                      Edit Schedule
                    </Button>
                  )}
                </>
              )}
            </Box>
          </Dialog>

          {/* ── Date Conflict ── */}
          <Dialog open={showCreateModal} onClose={() => setShowCreateModal(false)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}>
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Add sx={{ color: "#fff", fontSize: 20 }} />
                <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "1rem" }}>Create new schedule</Typography>
              </Box>
              {dialogCloseBtn(() => setShowCreateModal(false))}
            </Box>
            <Box sx={{ bgcolor: "#fff" }}>
                      <Box sx={{ p: 2.5 }}>
                        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5, mb: 1.5 }}>
                          <AcademicYearAutocomplete value={draftAcademicYear} onChange={setDraftAcademicYear} />
                          <Autocomplete
                            freeSolo
                            options={["1st Semester","2nd Semester","Summer","Vacation","Christmas break","Midyear","Enrollment period"]}
                            value={draftSemester || null}
                            onInputChange={(_, v) => setDraftSemester(v ?? "")}
                            onChange={(_, v) => setDraftSemester(typeof v === "string" ? v : "")}
                            renderInput={(params) => (
                              <TextField {...params} size="small" label="Semester" placeholder="e.g. 1st Semester"
                                sx={{ bgcolor: "#fff", "& .MuiOutlinedInput-root": { borderRadius: "8px", "&:hover fieldset": { borderColor: T.accent }, "&.Mui-focused fieldset": { borderColor: T.accent } }, "& label.Mui-focused": { color: T.accent } }}
                              />
                            )}
                          />
                          <ModernTextField fullWidth size="small" label="Status" value="Active" disabled />
                          <ModernTextField fullWidth size="small" label="Start Date" type="date" InputLabelProps={{ shrink: true }} value={draftStartDate} onChange={(e) => setDraftStartDate(e.target.value)} />
                          <ModernTextField fullWidth size="small" label="End Date" type="date" InputLabelProps={{ shrink: true }} value={draftEndDate} onChange={(e) => setDraftEndDate(e.target.value)} />
                        </Box>
                        <Button
                          fullWidth variant="contained"
                          onClick={() => { setShowCreateModal(false); openCreateScheduleModal(); }}
                          disabled={!selectedEmployee || !draftAcademicYear || !draftStartDate || !draftEndDate}
                          startIcon={<Schedule sx={{ fontSize: 16 }} />}
                          sx={{ bgcolor: T.accent, color: "#fff", borderRadius: "8px", fontWeight: 600, textTransform: "none", py: 1, boxShadow: `0 2px 10px ${alpha(T.accent, 0.35)}`, "&:hover": { bgcolor: T.accentDark }, "&.Mui-disabled": { bgcolor: "#c0a0a0", color: "#fff" } }}
                        >
                          Create Schedule
                        </Button>
                      </Box>
            </Box>
          </Dialog>

          <Dialog open={showUploadModal} onClose={() => setShowUploadModal(false)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}>
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <CloudUploadIcon sx={{ color: "#fff", fontSize: 20 }} />
                <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "1rem" }}>Excel upload</Typography>
              </Box>
              {dialogCloseBtn(() => setShowUploadModal(false))}
            </Box>
            <Box sx={{ bgcolor: "#fff" }}>
                  <Box sx={{ p: 2.5 }}>
                    {uploadRestrictionMessage && <UploadRestrictionNotice message={uploadRestrictionMessage} />}
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                      <input type="file" accept=".xlsx,.xls" id="upload-button" style={{ display: "none" }}
                        disabled={!canUploadExcel}
                        onChange={(e) => setFile(e.target.files[0] || null)} />
                      <label htmlFor="upload-button">
                        <Button variant="outlined" component="span" size="small" startIcon={<CloudUploadIcon />}
                          disabled={!canUploadExcel}
                          sx={{ borderColor: T.accentBorder, color: T.accent, textTransform: "none", fontWeight: 600, "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent } }}>
                          Choose file
                        </Button>
                      </label>
                      {file && (
                        <Typography variant="body2" sx={{ color: T.muted, bgcolor: T.accentFaint, border: `0.5px solid ${T.accentBorder}`, borderRadius: 1.5, px: 1.25, py: 0.5, fontSize: "0.8rem" }}>
                          {file.name}
                        </Typography>
                      )}
                      <Button variant="contained" size="small" onClick={() => { setShowUploadModal(false); handleAnalyzeFile(); }}
                        disabled={!file || analyzing || confirming || !canUploadExcel}
                        startIcon={analyzing ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : <SearchIcon />}
                        sx={{ bgcolor: T.accent, color: "#fff", textTransform: "none", fontWeight: 600, "&:hover": { bgcolor: T.accentDark } }}>
                        {analyzing ? "Validating…" : "Validate"}
                      </Button>
                    </Box>
                    {file && !analyzing && (
                      <Typography sx={{ mt: 1, fontSize: "0.71rem", color: T.faint }}>
                        Click <strong>Validate</strong> to preview before uploading.
                      </Typography>
                    )}
                    {/* [CHANGE I] Readability note for the optional Name column */}
                    <Typography sx={{ mt: 1, fontSize: "0.7rem", color: T.faint, fontStyle: "italic" }}>
                      An optional "Name" column is supported for readability only — matching is always done by Employee Number.
                    </Typography>
                  </Box>
            </Box>
          </Dialog>

          <Dialog open={showConflictModal} onClose={() => setShowConflictModal(false)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}>
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <WarningAmber sx={{ color: "#ffd180", fontSize: 20 }} />
                <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "1rem" }}>Schedule Conflict</Typography>
              </Box>
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 2 }}>
              <Typography sx={{ color: T.text, lineHeight: 1.7, fontSize: "0.93rem" }}>A schedule already exists for this employee during the selected date range.</Typography>
              <Box sx={{ mt: 1.5, mb: 2, px: 2, py: 1.25, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, borderRadius: "10px", display: "flex", alignItems: "center", gap: 1 }}>
                <Schedule sx={{ color: T.accent, fontSize: 16 }} />
                <Typography sx={{ fontWeight: 700, color: T.accent, fontSize: "0.9rem" }}>{formatDateLong(draftStartDate) || draftStartDate} — {formatDateLong(draftEndDate) || draftEndDate}</Typography>
              </Box>
              <Typography sx={{ color: "#555", fontSize: "0.88rem", lineHeight: 1.6 }}>Please choose a different date range.</Typography>
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", justifyContent: "flex-end" }}>
              <Button variant="contained" disableElevation onClick={() => setShowConflictModal(false)} sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", "&:hover": { bgcolor: T.accentDark } }}>Got It</Button>
            </Box>
          </Dialog>

                    {/* ── Past Period Changes — MERGED: left = changed-employee list,
               right = that employee's changed schedule, in one dialog.
               Selecting an employee swaps the right pane only; the dialog
               stays open and the main page is untouched. ── */}
          <Dialog
            open={showChangedEmployeesModal}
            onClose={() => {
              setShowChangedEmployeesModal(false);
              setSelectedPastPeriod(null);
              setChangedEmployees([]);
              setSelectedChangedEmployee(null);
              setChangedEmployeeDetail(null);
            }}
            maxWidth="lg"
            fullWidth
            PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden", height: "78vh", maxHeight: 670, display: "flex", flexDirection: "column" } }}
          >
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
                <Schedule sx={{ color: "#fff", fontSize: 20, flexShrink: 0 }} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.975rem" }}>
                    Employees Changed in This Period
                  </Typography>
                  {selectedPastPeriod && (
                    <Typography sx={{ color: "rgba(255,255,255,0.75)", fontSize: "0.78rem", mt: 0.25 }} noWrap>
                      {selectedPastPeriod.department} · {formatPeriodBoundary(selectedPastPeriod.startDate)} – {formatPeriodBoundary(selectedPastPeriod.endDate)}
                    </Typography>
                  )}
                </Box>
              </Box>
              {dialogCloseBtn(() => {
                setShowChangedEmployeesModal(false);
                  setSelectedPastPeriod(null);
                  setChangedEmployees([]);
                  setSelectedChangedEmployee(null);
                  setChangedEmployeeDetail(null);
                  setChangedEmployeeAllRecords([]);
                  setChangedEmployeeActiveBlockKey(null);
              })}
            </Box>

            <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: { xs: "1fr", sm: "260px 1fr" }, bgcolor: "#fff" }}>
              {/* LEFT — changed-employee list */}
              <Box sx={{ borderRight: { sm: `1px solid ${T.divider}` }, borderBottom: { xs: `1px solid ${T.divider}`, sm: "none" }, display: "flex", flexDirection: "column", minHeight: 0, maxHeight: { xs: 220, sm: "none" } }}>
                <Box sx={{ px: 2, py: 1.25, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint, flexShrink: 0 }}>
                  <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Employees {changedEmployees.length > 0 && `(${changedEmployees.length})`}
                  </Typography>
                </Box>
                <Box sx={{ flex: 1, overflowY: "auto" }}>
                  {changedEmployeesLoading ? (
                    <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", py: 4 }}>
                      <CircularProgress size={16} sx={{ color: T.accent }} />
                    </Box>
                  ) : changedEmployees.length === 0 ? (
                    <Typography sx={{ py: 3, px: 2, textAlign: "center", fontSize: "0.8rem", color: T.faint, fontStyle: "italic" }}>
                      No employee record changes found for this period.
                    </Typography>
                  ) : (
                    <List dense disablePadding>
                      {changedEmployees.map((emp) => {
                        const isSelected = String(selectedChangedEmployee?.employeeNumber) === String(emp.employeeNumber);
                        return (
                          <ListItem
                            key={emp.employeeNumber}
                            button
                            selected={isSelected}
                            disabled={changedEmployeeDetailLoading}
                            onClick={() => handleSelectChangedEmployee(emp)}
                            sx={{
                              py: 1, px: 1.5,
                              borderBottom: `1px solid ${T.divider}`,
                              bgcolor: isSelected ? alpha(T.accent, 0.08) : "transparent",
                              "&:hover": { bgcolor: isSelected ? alpha(T.accent, 0.1) : T.accentFaint },
                              borderLeft: isSelected ? `3px solid ${T.accent}` : "3px solid transparent",
                            }}
                          >
                            <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, width: "100%" }}>
                              <Avatar sx={{ width: 28, height: 28, bgcolor: alpha(T.accent, 0.15), color: T.accent, fontSize: "0.72rem", fontWeight: 700, flexShrink: 0 }}>
                                {emp.name?.charAt(0)?.toUpperCase() || "?"}
                              </Avatar>
                              <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Typography sx={{ fontSize: "0.82rem", fontWeight: isSelected ? 700 : 600, color: T.text }} noWrap>{emp.name}</Typography>
                                <Typography sx={{ fontSize: "0.68rem", color: T.muted }}>
                                  #{emp.employeeNumber}{emp.changeCount ? ` · ${emp.changeCount} change${emp.changeCount === 1 ? "" : "s"}` : ""}
                                </Typography>
                              </Box>
                            </Box>
                          </ListItem>
                        );
                      })}
                    </List>
                  )}
                </Box>
              </Box>

                            {/* RIGHT — selected employee's schedules for this past period.
                   Shows the SAME "Existing schedules" block-selector as the
                   main view, entirely read-only (no Edit affordances). The
                   orange changed-cell highlight only appears on the block
                   the audit log actually flagged. */}
              <Box sx={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
                {changedEmployeeDetailLoading ? (
                  <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 1.5 }}>
                    <CircularProgress size={20} sx={{ color: T.accent }} />
                    <Typography sx={{ fontSize: "0.85rem", color: T.muted }}>Loading changes…</Typography>
                  </Box>
                ) : !selectedChangedEmployee || !changedEmployeeDetail ? (
                  <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", p: 3, textAlign: "center" }}>
                    <Typography sx={{ fontSize: "0.82rem", color: T.faint, fontStyle: "italic" }}>
                      Select an employee on the left to view their changed schedule.
                    </Typography>
                  </Box>
                ) : (
                  <>
                    <Box sx={{ px: 2.5, py: 1.5, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint, flexShrink: 0 }}>
                      <Typography sx={{ fontSize: "0.85rem", fontWeight: 700, color: T.text }}>
                        {selectedChangedEmployee.name}
                      </Typography>
                      <Typography sx={{ fontSize: "0.72rem", color: T.muted }}>
                        #{selectedChangedEmployee.employeeNumber}{selectedPastPeriod ? ` · ${selectedPastPeriod.department}` : ""}
                      </Typography>
                    </Box>

                    <Box sx={{ flex: 1, overflow: "hidden", px: 2.5, py: 1.75 }}>
                      {changedEmployeeScheduleBlocks.length === 0 ? (
                        <Typography sx={{ fontSize: "0.8rem", color: T.faint, fontStyle: "italic" }}>
                          No official time schedules found for this employee.
                        </Typography>
                      ) : (
                        <>
                          {/* Existing schedules — read-only block selector */}
                          <Box sx={{ mb: 1.75, border: `1px solid ${T.accentBorder}`, borderRadius: 1.5, overflow: "hidden", bgcolor: alpha(T.accent, 0.02) }}>
                            <Box sx={{ px: 1.5, py: 0.75, display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: `1px solid ${T.accentBorder}`, bgcolor: "#fff" }}>
                              <Typography sx={{ fontSize: "0.72rem", color: T.accent, fontWeight: 700, letterSpacing: "0.03em", textTransform: "uppercase" }}>Existing schedules</Typography>
                              <Box component="span" sx={{ fontSize: "0.65rem", fontWeight: 700, bgcolor: alpha("#2e7d32", 0.1), color: "#2e7d32", border: "0.5px solid rgba(46,125,50,0.3)", borderRadius: "9px", px: 1, py: 0.2 }}>
                                {changedEmployeeScheduleBlocks.length}
                              </Box>
                            </Box>
                            <Box sx={{ maxHeight: 140, overflowY: "auto", "&::-webkit-scrollbar": { width: "6px" }, "&::-webkit-scrollbar-thumb": { background: "#d0b8b8", borderRadius: "4px" } }}>
                              {changedEmployeeScheduleBlockRows.map((row, rowIndex) => (
                                <Box key={`ce-schedule-row-${rowIndex}`} sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, borderBottom: rowIndex < changedEmployeeScheduleBlockRows.length - 1 ? `0.5px solid ${T.accentBorder}` : "none" }}>
                                  {row.map((v, colIndex) => {
                                    const isActive = String(v.status || "active").toLowerCase() === "active";
                                    const isSelected = changedEmployeeActiveBlockData?.key === v.key;
                                    return (
                                      <Box key={v.key} onClick={() => setChangedEmployeeActiveBlockKey(v.key)}
                                        sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.25, py: 0.6, borderLeft: isActive ? "3px solid #2e7d32" : "3px solid transparent", borderRight: { md: colIndex === 0 ? `0.5px solid ${T.accentBorder}` : "none" }, cursor: "pointer", bgcolor: isSelected ? alpha(T.accent, 0.06) : "transparent", transition: "all 0.15s", "&:hover": { bgcolor: T.accentFaint } }}
                                      >
                                        <Box sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: isActive ? "#2e7d32" : "#b7b7b7", flexShrink: 0 }} />
                                        <Box sx={{ flex: 1, minWidth: 0 }}>
                                          <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: T.text, lineHeight: 1.2 }} noWrap>{formatScheduleDisplayText(v.academicYear)}</Typography>
                                          <Typography sx={{ fontSize: "0.66rem", color: T.faint, mt: 0.1 }} noWrap>
                                            {formatPeriodBoundary(v.startDate)} to {formatPeriodBoundary(v.endDate)}
                                          </Typography>
                                        </Box>
                                      </Box>
                                    );
                                  })}
                                  {row.length === 1 && <Box sx={{ display: { xs: "none", md: "block" } }} />}
                                </Box>
                              ))}
                            </Box>
                          </Box>

                          <Box sx={{ mb: 2 }}>
                            <ScheduleTabBar activeTab={pastPeriodScheduleView} setTab={setPastPeriodScheduleView} />
                          </Box>

                          <PremiumTableContainer sx={{ maxHeight: "none" }}>
                            <Table size="small" stickyHeader>
                              <ScheduleTimeRows
                                records={changedEmployeeActiveBlockRecords}
                                onChangeRecord={() => {}}
                                scheduleView={pastPeriodScheduleView}
                                readOnly
                                changedCells={changedEmployeeActiveChangedCells}
                              />
                            </Table>
                          </PremiumTableContainer>
                        </>
                      )}
                    </Box>
                  </>
                )}
              </Box>
            </Box>

            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
              <Button
                variant="outlined"
                onClick={() => {
                  setShowChangedEmployeesModal(false);
                  setSelectedPastPeriod(null);
                  setChangedEmployees([]);
                  setSelectedChangedEmployee(null);
                  setChangedEmployeeDetail(null);
                  setChangedEmployeeAllRecords([]);
                  setChangedEmployeeActiveBlockKey(null);
                }}
                sx={{ borderColor: "#ccc", color: "#444", fontWeight: 600, textTransform: "none" }}
              >
                Close
              </Button>
            </Box>
          </Dialog>

          {/* ── Warning / Error ── */}
          <UploadDiscrepancyDialog
            open={!!discrepancyPrompt}
            items={discrepancyPrompt?.items || []}
            onCancel={() => setDiscrepancyPrompt(null)}
            onContinue={() => { const proceed = discrepancyPrompt?.proceed; setDiscrepancyPrompt(null); proceed?.(); }}
          />

          <Dialog open={showWarningModal} onClose={() => { setShowWarningModal(false); setWarningOverlap(null); }} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}>
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <WarningAmber sx={{ color: "#ffd180", fontSize: 20 }} />
                <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "1rem" }}>{warningOverlap ? "Time Schedule Conflict" : "Cannot Save"}</Typography>
              </Box>
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 2 }}>
              <Typography sx={{ color: T.text, lineHeight: 1.7, fontSize: "0.93rem", whiteSpace: "pre-wrap" }}>{warningMessage}</Typography>
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", justifyContent: "flex-end" }}>
              <Button variant="contained" disableElevation onClick={() => { setShowWarningModal(false); setWarningOverlap(null); }} sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", "&:hover": { bgcolor: T.accentDark } }}>OK, Go Back</Button>
            </Box>
          </Dialog>

          {/* ── Bulk Schedule Blocks (Step 1) ── */}
          <Dialog open={showBulkBlocksModal} onClose={() => setShowBulkBlocksModal(false)} maxWidth={false} PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden", width: 680, maxWidth: 680 } }}>
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <PeopleIcon sx={{ color: "#fff", fontSize: 20 }} />
                <Box>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.975rem", lineHeight: 1.25 }}>Bulk Schedule — Step 1 of 2</Typography>
                  <Typography sx={{ color: "rgba(255,255,255,0.75)", fontSize: "0.78rem", mt: 0.25 }}>Define schedule period for {bulkTargetEmployees.length} employee(s)</Typography>
                </Box>
              </Box>
              {dialogCloseBtn(() => setShowBulkBlocksModal(false))}
            </Box>
            <Box sx={{ px: 3, pt: 2.5, pb: 0, bgcolor: "#fff" }}>
              <Box sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: "10px", overflow: "hidden", mb: 3 }}>
                <Box sx={{ bgcolor: T.accentFaint, px: 2, py: 1.25, borderBottom: `1px solid ${T.accentBorder}` }}>
                  <Typography sx={{ fontSize: "0.80rem", fontWeight: 600, color: T.text }}>Period details</Typography>
                </Box>
                <Box sx={{ p: 2 }}>
                  <Grid container spacing={1.5}>
                    <Grid item xs={6}>
                      <AcademicYearAutocomplete
                        value={bulkScheduleBlocks[0]?.academicYear || ""}
                        onChange={(v) => setBulkScheduleBlocks((prev) => prev.map((b, i) => i === 0 ? { ...b, academicYear: v } : b))}
                      />
                    </Grid>
                    <Grid item xs={6}>
                      <Autocomplete
                        freeSolo
                        options={["1st Semester","2nd Semester","Summer","Vacation","Christmas break","Midyear","Enrollment period"]}
                        value={bulkScheduleBlocks[0]?.semester || ""}
                        onInputChange={(_, v) => setBulkScheduleBlocks((prev) => prev.map((b, i) => i === 0 ? { ...b, semester: v ?? "" } : b))}
                        onChange={(_, v) => setBulkScheduleBlocks((prev) => prev.map((b, i) => i === 0 ? { ...b, semester: typeof v === "string" ? v : "" } : b))}
                        renderInput={(params) => (
                          <TextField {...params} size="small" label="Semester"
                            sx={{ "& .MuiOutlinedInput-root": { borderRadius: "8px", "&:hover fieldset": { borderColor: T.accent }, "&.Mui-focused fieldset": { borderColor: T.accent } }, "& label.Mui-focused": { color: T.accent } }}
                          />
                        )}
                      />
                    </Grid>
                    {[{ label: "Start date", key: "startDate" }, { label: "End date", key: "endDate" }].map(({ label, key }) => (
                      <Grid item xs={6} key={key}>
                        <TextField fullWidth size="small" label={label} type="date" InputLabelProps={{ shrink: true }}
                          value={bulkScheduleBlocks[0]?.[key] || ""}
                          onChange={(e) => setBulkScheduleBlocks((prev) => prev.map((b, i) => i === 0 ? { ...b, [key]: e.target.value } : b))}
                          sx={{ "& .MuiOutlinedInput-root": { borderRadius: "8px", "&:hover fieldset": { borderColor: T.accent }, "&.Mui-focused fieldset": { borderColor: T.accent } }, "& label.Mui-focused": { color: T.accent } }}
                        />
                      </Grid>
                    ))}
                  </Grid>
                </Box>
              </Box>
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", justifyContent: "flex-end", gap: 1.5 }}>
              <Button variant="outlined" onClick={() => setShowBulkBlocksModal(false)} sx={{ borderColor: "#ccc", color: "#444", fontWeight: 600, textTransform: "none" }}>Cancel</Button>
              <Button variant="contained" disableElevation onClick={handleConfirmBulkBlocks}
                disabled={!bulkScheduleBlocks[0]?.academicYear || !bulkScheduleBlocks[0]?.startDate || !bulkScheduleBlocks[0]?.endDate}
                endIcon={<ArrowForward fontSize="small" />}
                sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", minWidth: 200, "&:hover": { bgcolor: T.accentDark }, "&.Mui-disabled": { bgcolor: "#d0b8b8", color: "#fff" } }}
              >
                Next: Set Time Schedule
              </Button>
            </Box>
          </Dialog>

          {/* ── Bulk Confirm ── */}
          <Dialog open={showBulkConfirmModal} onClose={() => setShowBulkConfirmModal(false)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}>
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <WarningAmber sx={{ color: "#ffd180", fontSize: 20 }} />
                <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "1rem" }}>Confirm Bulk Schedule</Typography>
              </Box>
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 3, pb: 2 }}>
              <Typography sx={{ color: T.text, lineHeight: 1.7, fontSize: "0.93rem" }}>
                You are about to create schedules for <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>{bulkTargetEmployees.length} employee(s)</Box>.
              </Typography>
              <Box sx={{ mt: 2, p: 1.5, bgcolor: "#fff9f0", border: "1px solid #f5d89a", borderRadius: "10px" }}>
                <Typography sx={{ color: "#7a5000", fontSize: "0.82rem", lineHeight: 1.55 }}>⚠ Existing active schedules will be set to inactive.</Typography>
              </Box>
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", justifyContent: "flex-end", gap: 1.5 }}>
              <Button variant="outlined" onClick={() => setShowBulkConfirmModal(false)} sx={{ borderColor: "#ccc", color: "#444", fontWeight: 600, textTransform: "none" }}>Cancel</Button>
              <Button variant="contained" disableElevation
                onClick={async () => {
                  setShowBulkConfirmModal(false);
                  const sevenRows = DAYS_ORDER.map((day) => { const r = modalRecords.find((x) => x.day === day); return r ? { ...r, day } : makeDefaultRow(employeeID, day); });
                  setSaving(true);
                  try {
                    const res = await axios.post(`${API_BASE_URL}/officialtime/bulk-schedules`, { employeeIDs: bulkTargetEmployees, blocks: bulkScheduleBlocks, records: sevenRows }, { ...getAuthHeaders(), timeout: 30000 });
                    showToast(`Bulk schedules processed. Inserted for ${Math.round((res.data.totalInserted || 0) / 7)} users.`);
                    await fetchAllUsers();
                  } catch (err) {
                    setWarningMessage(err.response?.data?.message || err.message || "Error saving bulk schedules.");
                    setShowWarningModal(true);
                  } finally {
                    setSaving(false);
                    setShowScheduleModal(false);
                    setIsBulkSchedule(false);
                    setBulkTargetEmployees([]);
                    setBulkScheduleBlocks([]);
                  }
                }}
                sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", minWidth: 120, "&:hover": { bgcolor: T.accentDark } }}
              >
                Yes, Proceed
              </Button>
            </Box>
          </Dialog>

          {/* ── Upload Preview ── */}
          <Dialog open={showPreviewModal} onClose={() => setShowPreviewModal(false)} maxWidth={false} PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden", width: "96vw", maxWidth: "1500px" } }}>
            <Box sx={dialogHeaderSx}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Visibility sx={{ color: "#fff", fontSize: 20 }} />
                <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.975rem" }}>Upload Preview</Typography>
              </Box>
              {dialogCloseBtn(() => setShowPreviewModal(false))}
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 0 }}>
              {previewRecords.length > 0 && (
                <>
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 3, mb: 2.5, p: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, borderRadius: "12px" }}>
                    {[
                      { label: "Academic Year", value: previewRecords[0].academicYear || "—" },
                      { label: "Start Date", value: formatDateLong(previewRecords[0].startDate) || formatDateOnly(previewRecords[0].startDate) },
                      { label: "End Date", value: formatDateLong(previewRecords[0].endDate) || formatDateOnly(previewRecords[0].endDate) },
                    ].map(({ label, value }) => (
                      <Box key={label}>
                        <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px" }}>{label}</Typography>
                        <Typography sx={{ fontWeight: 600, color: T.text, fontSize: "0.88rem", mt: 0.25 }}>{value}</Typography>
                      </Box>
                    ))}
                  </Box>
                  <Box sx={{ mb: 2 }}><ScheduleTabBar activeTab={previewViewScheduleView} setTab={setPreviewViewScheduleView} /></Box>
                  <TableContainer sx={{ border: `1px solid ${T.divider}`, borderRadius: "10px", overflow: "hidden", mb: 3 }}>
                    <Table size="small">
                      <ScheduleTimeRows
                        records={[...previewRecords].sort((a, b) => DAYS_ORDER.indexOf(a.day) - DAYS_ORDER.indexOf(b.day))}
                        onChangeRecord={() => {}}
                        scheduleView={previewViewScheduleView}
                        readOnly
                      />
                    </Table>
                  </TableContainer>
                </>
              )}
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", justifyContent: "flex-end" }}>
              <Button variant="contained" disableElevation onClick={() => setShowPreviewModal(false)} sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", "&:hover": { bgcolor: T.accentDark } }}>Close</Button>
            </Box>
          </Dialog>

          {/* ── Analyze / Validate Modal (single-employee upload) ── */}
          <Dialog
            open={showAnalyzeModal}
            onClose={() => { if (confirming) return; setShowAnalyzeModal(false); setAnalyzeResult(null); setUploadAcknowledgeChecked(false); setAnalyzeEmployeeNames({}); }}
            maxWidth="md" fullWidth
            PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}
          >
            <Box sx={{ ...dialogHeaderSx, bgcolor: analyzeResult?.ok ? T.accent : "#b71c1c" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Box>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.975rem", lineHeight: 1.25 }}>
                    {analyzeResult?.ok ? "Validation Complete — Ready to Upload" : "Validation Failed"}
                  </Typography>
                  <Typography sx={{ color: "rgba(255,255,255,0.72)", fontSize: "0.78rem", mt: 0.25 }}>
                    {analyzeResult?.ok ? "Review details before confirming." : "Fix your file and re-upload."}
                  </Typography>
                </Box>
              </Box>
              {dialogCloseBtn(() => { if (confirming) return; setShowAnalyzeModal(false); setAnalyzeResult(null); setUploadAcknowledgeChecked(false); setAnalyzeEmployeeNames({}); }, confirming)}
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 1, maxHeight: "65vh", overflowY: "auto" }}>
              {analyzeResult?.ok ? (
                <>
                  <Box sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: "10px", overflow: "hidden", mb: 2.5 }}>
                    <Box sx={{ display: "grid", gridTemplateColumns: "0.9fr 1.2fr 1.6fr 1fr 1fr 60px", columnGap: 1.5, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.accentBorder}`, px: 2, py: 1 }}>
                      {["Employee ID","Name","Academic Year","Start Date","End Date","Rows"].map((h) => (
                        <Typography key={h} sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px" }}>{h}</Typography>
                      ))}
                    </Box>
                    {(analyzeResult.schedules || []).map((s, idx) => (
                      <Box key={idx} sx={{ display: "grid", gridTemplateColumns: "0.9fr 1.2fr 1.6fr 1fr 1fr 60px", columnGap: 1.5, px: 2, py: 1.1, bgcolor: idx % 2 === 0 ? "#fff" : T.accentFaint, borderBottom: idx < (analyzeResult.schedules?.length || 0) - 1 ? `0.5px solid ${T.accentBorder}` : "none", alignItems: "center" }}>
                        <Typography sx={{ fontSize: "0.83rem", fontWeight: 600, color: T.text }}>{s.employeeID}</Typography>
                        {/* [CHANGE I] Prefer the Excel "Name" column (display-only, backend-echoed).
                            Fall back to the system lookup by employeeID only when Excel had none. */}
                        <Typography sx={{ fontSize: "0.83rem", fontWeight: 600, color: T.text, display: "flex", alignItems: "center", gap: 0.75 }}>
                          {s.name ? (
                            s.name
                          ) : analyzeEmployeeNames[String(s.employeeID)] === undefined ? (
                            <CircularProgress size={11} sx={{ color: T.accent }} />
                          ) : (
                            analyzeEmployeeNames[String(s.employeeID)] || "—"
                          )}
                        </Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{s.academicYear || "—"}</Typography>
<Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{formatDateLong(s.startDate)}</Typography>
<Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{formatDateLong(s.endDate)}</Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#2e7d32", fontWeight: 700 }}>{s.rows}</Typography>
                      </Box>
                    ))}
                  </Box>
                 <Box
  onClick={() => setUploadAcknowledgeChecked((v) => !v)}
  sx={{
    display: "flex", alignItems: "flex-start", gap: 1, p: 1.5, mb: 2,
    bgcolor: uploadAcknowledgeChecked ? T.accentFaint : "#fff",
    border: `1px solid ${uploadAcknowledgeChecked ? T.accent : T.accentBorder}`,
    borderRadius: "10px", cursor: "pointer",
    transition: "all 0.15s ease",
    "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent },
  }}
>
  <Checkbox
    size="small"
    checked={uploadAcknowledgeChecked}
    onChange={(e) => setUploadAcknowledgeChecked(e.target.checked)}
    onClick={(e) => e.stopPropagation()}
    sx={{ color: T.accent, mt: "-2px" }}
  />
  <Typography sx={{ fontSize: "0.80rem", color: T.accentDark, lineHeight: 1.55, userSelect: "none" }}>
    I confirm that I reviewed this upload. Current active schedules for listed employees will be set to Inactive before new schedules are activated.
  </Typography>
</Box>
                </>
              ) : (
                <>
                  {analyzeResult?.message && (
                    <Box sx={{ p: 1.75, mb: 2.5, bgcolor: "#fff9f0", border: "1px solid #f5d89a", borderRadius: "10px" }}>
                      <Typography sx={{ fontSize: "0.83rem", color: "#7a5000", lineHeight: 1.6 }}>{analyzeResult.message}</Typography>
                    </Box>
                  )}
                  {(analyzeResult?.timeErrors || []).length > 0 && (
                    <Box sx={{ mb: 2 }}>
                      <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: "#c62828", textTransform: "uppercase", letterSpacing: "0.5px", mb: 0.75 }}>
                        Time Format Errors ({analyzeResult.timeErrors.length})
                      </Typography>
                      <Box sx={{ border: "1px solid #ffcdd2", borderRadius: "10px", overflow: "hidden" }}>
                        {analyzeResult.timeErrors.map((e, idx) => (
                          <Box key={idx} sx={{ px: 1.75, py: 0.85, bgcolor: idx % 2 === 0 ? "#fff" : "#fff5f5", borderBottom: idx < analyzeResult.timeErrors.length - 1 ? "0.5px solid #ffcdd2" : "none" }}>
                            <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: "#7a0000" }}>Row {e.row} — {e.employeeID} ({e.day}) — {e.field}</Typography>
                            <Typography sx={{ fontSize: "0.75rem", color: "#c62828", mt: 0.2 }}>{e.reason}</Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                  )}
                </>
              )}
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Button variant="outlined" onClick={() => { setShowAnalyzeModal(false); setAnalyzeResult(null); setUploadAcknowledgeChecked(false); setAnalyzeEmployeeNames({}); }} disabled={confirming}
                sx={{ borderColor: "#ccc", color: "#444", fontWeight: 600, textTransform: "none" }}
              >
                {analyzeResult?.ok ? "Cancel" : "Close"}
              </Button>
              {analyzeResult?.ok && (
                <Button variant="contained" disableElevation onClick={() => confirmWithDiscrepancyCheck(analyzeResult, handleConfirmUpload)} disabled={confirming || !uploadAcknowledgeChecked}
                  startIcon={confirming ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : <CloudUploadIcon />}
                  sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", minWidth: 180, "&:hover": { bgcolor: T.accentDark }, "&.Mui-disabled": { bgcolor: "#c0a0a0", color: "#fff" } }}
                >
                  {confirming ? "Uploading…" : "Confirm & Upload"}
                </Button>
              )}
            </Box>
          </Dialog>

          {/* ── Department Upload Validate/Confirm Modal ── */}
          <Dialog
            open={showDeptAnalyzeModal}
            onClose={() => { if (deptConfirming) return; setShowDeptAnalyzeModal(false); setDeptAnalyzeResult(null); setDeptUploadAcknowledgeChecked(false); setDeptAnalyzeEmployeeNames({}); }}
            maxWidth="md" fullWidth
            PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}
          >
            <Box sx={{ ...dialogHeaderSx, bgcolor: deptAnalyzeResult?.ok ? T.accent : "#b71c1c" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Box>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.975rem", lineHeight: 1.25 }}>
                    {deptAnalyzeResult?.ok ? `Validation Complete — ${deptUploadDepartment}` : "Validation Failed"}
                  </Typography>
                  <Typography sx={{ color: "rgba(255,255,255,0.72)", fontSize: "0.78rem", mt: 0.25 }}>
                    {deptAnalyzeResult?.ok ? "Review details before confirming." : "Fix your file and re-upload."}
                  </Typography>
                </Box>
              </Box>
              {dialogCloseBtn(() => { if (deptConfirming) return; setShowDeptAnalyzeModal(false); setDeptAnalyzeResult(null); setDeptUploadAcknowledgeChecked(false); setDeptAnalyzeEmployeeNames({}); }, deptConfirming)}
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 1, maxHeight: "65vh", overflowY: "auto" }}>
              {deptAnalyzeResult?.ok ? (
                <>
                  <Box sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: "10px", overflow: "hidden", mb: 2.5 }}>
                    <Box sx={{ display: "grid", gridTemplateColumns: "0.9fr 1.2fr 1.6fr 1fr 1fr 60px", columnGap: 1.5, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.accentBorder}`, px: 2, py: 1 }}>
                      {["Employee ID","Name","Academic Year","Start Date","End Date","Rows"].map((h) => (
                        <Typography key={h} sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px" }}>{h}</Typography>
                      ))}
                    </Box>
                    {(deptAnalyzeResult.schedules || []).map((s, idx) => (
                      <Box key={idx} sx={{ display: "grid", gridTemplateColumns: "0.9fr 1.2fr 1.6fr 1fr 1fr 60px", columnGap: 1.5, px: 2, py: 1.1, bgcolor: idx % 2 === 0 ? "#fff" : T.accentFaint, borderBottom: idx < (deptAnalyzeResult.schedules?.length || 0) - 1 ? `0.5px solid ${T.accentBorder}` : "none", alignItems: "center" }}>
                        <Typography sx={{ fontSize: "0.83rem", fontWeight: 600, color: T.text }}>{s.employeeID}</Typography>
                        {/* [CHANGE I] Prefer the Excel "Name" column (display-only, backend-echoed).
                            Fall back to the system lookup by employeeID only when Excel had none. */}
                        <Typography sx={{ fontSize: "0.83rem", fontWeight: 600, color: T.text, display: "flex", alignItems: "center", gap: 0.75 }}>
                          {s.name ? (
                            s.name
                          ) : deptAnalyzeEmployeeNames[String(s.employeeID)] === undefined ? (
                            <CircularProgress size={11} sx={{ color: T.accent }} />
                          ) : (
                            deptAnalyzeEmployeeNames[String(s.employeeID)] || "—"
                          )}
                        </Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{s.academicYear || "—"}</Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{formatDateLong(s.startDate)}</Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{formatDateLong(s.endDate)}</Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#2e7d32", fontWeight: 700 }}>{s.rows}</Typography>
                      </Box>
                    ))}
                  </Box>

                  {(deptAnalyzeResult.warnings || []).length > 0 && (
                    <Box sx={{ mb: 2 }}>
                      <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: "#b45309", textTransform: "uppercase", letterSpacing: "0.5px", mb: 0.75 }}>
                        Warnings ({deptAnalyzeResult.warnings.length})
                      </Typography>
                      <Box sx={{ border: "1px solid #f5d89a", borderRadius: "10px", overflow: "hidden", maxHeight: 160, overflowY: "auto" }}>
                        {deptAnalyzeResult.warnings.map((w, idx) => (
                          <Box key={idx} sx={{ px: 1.75, py: 0.65, bgcolor: idx % 2 === 0 ? "#fff" : "#fff9f0", borderBottom: idx < deptAnalyzeResult.warnings.length - 1 ? "0.5px solid #f5d89a" : "none" }}>
                            <Typography sx={{ fontSize: "0.76rem", color: "#7a5000" }}>{w}</Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                  )}

                  <Box
                    onClick={() => setDeptUploadAcknowledgeChecked((v) => !v)}
                    sx={{
                      display: "flex", alignItems: "flex-start", gap: 1, p: 1.5, mb: 2,
                      bgcolor: deptUploadAcknowledgeChecked ? T.accentFaint : "#fff",
                      border: `1px solid ${deptUploadAcknowledgeChecked ? T.accent : T.accentBorder}`,
                      borderRadius: "10px", cursor: "pointer", transition: "all 0.15s ease",
                      "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent },
                    }}
                  >
                    <Checkbox
                      size="small" checked={deptUploadAcknowledgeChecked}
                      onChange={(e) => setDeptUploadAcknowledgeChecked(e.target.checked)}
                      onClick={(e) => e.stopPropagation()}
                      sx={{ color: T.accent, mt: "-2px" }}
                    />
                    <Typography sx={{ fontSize: "0.80rem", color: T.accentDark, lineHeight: 1.55, userSelect: "none" }}>
                      I confirm this upload is scoped to department "<strong>{deptUploadDepartment}</strong>". Current active schedules for the listed employees will be set to Inactive before new schedules are activated.
                    </Typography>
                  </Box>
                </>
              ) : (
                <>
                  {deptAnalyzeResult?.message && (
                    <Box sx={{ p: 1.75, mb: 2.5, bgcolor: "#fff9f0", border: "1px solid #f5d89a", borderRadius: "10px" }}>
                      <Typography sx={{ fontSize: "0.83rem", color: "#7a5000", lineHeight: 1.6 }}>{deptAnalyzeResult.message}</Typography>
                    </Box>
                  )}
                  {(deptAnalyzeResult?.timeErrors || []).length > 0 && (
                    <Box sx={{ mb: 2 }}>
                      <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: "#c62828", textTransform: "uppercase", letterSpacing: "0.5px", mb: 0.75 }}>
                        Time Format Errors ({deptAnalyzeResult.timeErrors.length})
                      </Typography>
                      <Box sx={{ border: "1px solid #ffcdd2", borderRadius: "10px", overflow: "hidden" }}>
                        {deptAnalyzeResult.timeErrors.map((e, idx) => (
                          <Box key={idx} sx={{ px: 1.75, py: 0.85, bgcolor: idx % 2 === 0 ? "#fff" : "#fff5f5", borderBottom: idx < deptAnalyzeResult.timeErrors.length - 1 ? "0.5px solid #ffcdd2" : "none" }}>
                            <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: "#7a0000" }}>Row {e.row} — {e.employeeID} ({e.day}) — {e.field}</Typography>
                            <Typography sx={{ fontSize: "0.75rem", color: "#c62828", mt: 0.2 }}>{e.reason}</Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                  )}
                </>
              )}
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Button variant="outlined" onClick={() => { setShowDeptAnalyzeModal(false); setDeptAnalyzeResult(null); setDeptUploadAcknowledgeChecked(false); setDeptAnalyzeEmployeeNames({}); }} disabled={deptConfirming}
                sx={{ borderColor: "#ccc", color: "#444", fontWeight: 600, textTransform: "none" }}
              >
                {deptAnalyzeResult?.ok ? "Cancel" : "Close"}
              </Button>
              {deptAnalyzeResult?.ok && (
                <Button variant="contained" disableElevation onClick={() => confirmWithDiscrepancyCheck(deptAnalyzeResult, handleConfirmDeptUpload)} disabled={deptConfirming || !deptUploadAcknowledgeChecked}
                  startIcon={deptConfirming ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : <CloudUploadIcon />}
                  sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", minWidth: 180, "&:hover": { bgcolor: T.accentDark }, "&.Mui-disabled": { bgcolor: "#c0a0a0", color: "#fff" } }}
                >
                  {deptConfirming ? "Uploading…" : "Confirm & Upload"}
                </Button>
              )}
            </Box>
          </Dialog>

          {/* ── Employment Category Upload Validate/Confirm Modal — mirrors the
               Department upload modal above 1:1, scoped to a single employment
               category instead of a department. Employee name/category rows in
               this table don't need a color dot (the picker/filter/table already
               show it); the label alone is sufficient here. ── */}
          <Dialog
            open={showCatAnalyzeModal}
            onClose={() => { if (catConfirming) return; setShowCatAnalyzeModal(false); setCatAnalyzeResult(null); setCatUploadAcknowledgeChecked(false); setCatAnalyzeEmployeeNames({}); }}
            maxWidth="md" fullWidth
            PaperProps={{ sx: { borderRadius: "16px", overflow: "hidden" } }}
          >
            <Box sx={{ ...dialogHeaderSx, bgcolor: catAnalyzeResult?.ok ? T.accent : "#b71c1c" }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                <Box>
                  <Typography sx={{ fontWeight: 700, color: "#fff", fontSize: "0.975rem", lineHeight: 1.25 }}>
                    {catAnalyzeResult?.ok
                      ? `Validation Complete — ${catAnalyzeResult.employmentCategoryLabel || employmentCategoryList.find((c) => String(c.id) === String(catUploadCategory))?.label || "Employment Category"}`
                      : "Validation Failed"}
                  </Typography>
                  <Typography sx={{ color: "rgba(255,255,255,0.72)", fontSize: "0.78rem", mt: 0.25 }}>
                    {catAnalyzeResult?.ok ? "Review details before confirming." : "Fix your file and re-upload."}
                  </Typography>
                </Box>
              </Box>
              {dialogCloseBtn(() => { if (catConfirming) return; setShowCatAnalyzeModal(false); setCatAnalyzeResult(null); setCatUploadAcknowledgeChecked(false); setCatAnalyzeEmployeeNames({}); }, catConfirming)}
            </Box>
            <Box sx={{ bgcolor: "#fff", px: 3, pt: 2.5, pb: 1, maxHeight: "65vh", overflowY: "auto" }}>
              {catAnalyzeResult?.ok ? (
                <>
                  <Box sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: "10px", overflow: "hidden", mb: 2.5 }}>
                    <Box sx={{ display: "grid", gridTemplateColumns: "0.9fr 1.2fr 1.6fr 1fr 1fr 60px", columnGap: 1.5, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.accentBorder}`, px: 2, py: 1 }}>
                      {["Employee ID","Name","Academic Year","Start Date","End Date","Rows"].map((h) => (
                        <Typography key={h} sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, textTransform: "uppercase", letterSpacing: "0.4px" }}>{h}</Typography>
                      ))}
                    </Box>
                    {(catAnalyzeResult.schedules || []).map((s, idx) => (
                      <Box key={idx} sx={{ display: "grid", gridTemplateColumns: "0.9fr 1.2fr 1.6fr 1fr 1fr 60px", columnGap: 1.5, px: 2, py: 1.1, bgcolor: idx % 2 === 0 ? "#fff" : T.accentFaint, borderBottom: idx < (catAnalyzeResult.schedules?.length || 0) - 1 ? `0.5px solid ${T.accentBorder}` : "none", alignItems: "center" }}>
                        <Typography sx={{ fontSize: "0.83rem", fontWeight: 600, color: T.text }}>{s.employeeID}</Typography>
                        {/* [CHANGE I] Prefer the Excel "Name" column (display-only, backend-echoed).
                            Fall back to the system lookup by employeeID only when Excel had none. */}
                        <Typography sx={{ fontSize: "0.83rem", fontWeight: 600, color: T.text, display: "flex", alignItems: "center", gap: 0.75 }}>
                          {s.name ? (
                            s.name
                          ) : catAnalyzeEmployeeNames[String(s.employeeID)] === undefined ? (
                            <CircularProgress size={11} sx={{ color: T.accent }} />
                          ) : (
                            catAnalyzeEmployeeNames[String(s.employeeID)] || "—"
                          )}
                        </Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{s.academicYear || "—"}</Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{formatDateLong(s.startDate)}</Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#333" }}>{formatDateLong(s.endDate)}</Typography>
                        <Typography sx={{ fontSize: "0.83rem", color: "#2e7d32", fontWeight: 700 }}>{s.rows}</Typography>
                      </Box>
                    ))}
                  </Box>

                  {(catAnalyzeResult.warnings || []).length > 0 && (
                    <Box sx={{ mb: 2 }}>
                      <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: "#b45309", textTransform: "uppercase", letterSpacing: "0.5px", mb: 0.75 }}>
                        Warnings ({catAnalyzeResult.warnings.length})
                      </Typography>
                      <Box sx={{ border: "1px solid #f5d89a", borderRadius: "10px", overflow: "hidden", maxHeight: 160, overflowY: "auto" }}>
                        {catAnalyzeResult.warnings.map((w, idx) => (
                          <Box key={idx} sx={{ px: 1.75, py: 0.65, bgcolor: idx % 2 === 0 ? "#fff" : "#fff9f0", borderBottom: idx < catAnalyzeResult.warnings.length - 1 ? "0.5px solid #f5d89a" : "none" }}>
                            <Typography sx={{ fontSize: "0.76rem", color: "#7a5000" }}>{w}</Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                  )}

                  <Box
                    onClick={() => setCatUploadAcknowledgeChecked((v) => !v)}
                    sx={{
                      display: "flex", alignItems: "flex-start", gap: 1, p: 1.5, mb: 2,
                      bgcolor: catUploadAcknowledgeChecked ? T.accentFaint : "#fff",
                      border: `1px solid ${catUploadAcknowledgeChecked ? T.accent : T.accentBorder}`,
                      borderRadius: "10px", cursor: "pointer", transition: "all 0.15s ease",
                      "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent },
                    }}
                  >
                    <Checkbox
                      size="small" checked={catUploadAcknowledgeChecked}
                      onChange={(e) => setCatUploadAcknowledgeChecked(e.target.checked)}
                      onClick={(e) => e.stopPropagation()}
                      sx={{ color: T.accent, mt: "-2px" }}
                    />
                    <Typography sx={{ fontSize: "0.80rem", color: T.accentDark, lineHeight: 1.55, userSelect: "none" }}>
                      I confirm this upload is scoped to employment category "
                      <strong>{catAnalyzeResult.employmentCategoryLabel || employmentCategoryList.find((c) => String(c.id) === String(catUploadCategory))?.label}</strong>
                      ". Current active schedules for the listed employees will be set to Inactive before new schedules are activated.
                    </Typography>
                  </Box>
                </>
              ) : (
                <>
                  {catAnalyzeResult?.message && (
                    <Box sx={{ p: 1.75, mb: 2.5, bgcolor: "#fff9f0", border: "1px solid #f5d89a", borderRadius: "10px" }}>
                      <Typography sx={{ fontSize: "0.83rem", color: "#7a5000", lineHeight: 1.6 }}>{catAnalyzeResult.message}</Typography>
                    </Box>
                  )}
                  {(catAnalyzeResult?.timeErrors || []).length > 0 && (
                    <Box sx={{ mb: 2 }}>
                      <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: "#c62828", textTransform: "uppercase", letterSpacing: "0.5px", mb: 0.75 }}>
                        Time Format Errors ({catAnalyzeResult.timeErrors.length})
                      </Typography>
                      <Box sx={{ border: "1px solid #ffcdd2", borderRadius: "10px", overflow: "hidden" }}>
                        {catAnalyzeResult.timeErrors.map((e, idx) => (
                          <Box key={idx} sx={{ px: 1.75, py: 0.85, bgcolor: idx % 2 === 0 ? "#fff" : "#fff5f5", borderBottom: idx < catAnalyzeResult.timeErrors.length - 1 ? "0.5px solid #ffcdd2" : "none" }}>
                            <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: "#7a0000" }}>Row {e.row} — {e.employeeID} ({e.day}) — {e.field}</Typography>
                            <Typography sx={{ fontSize: "0.75rem", color: "#c62828", mt: 0.2 }}>{e.reason}</Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                  )}
                </>
              )}
            </Box>
            <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fafafa", px: 3, py: 2, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <Button variant="outlined" onClick={() => { setShowCatAnalyzeModal(false); setCatAnalyzeResult(null); setCatUploadAcknowledgeChecked(false); setCatAnalyzeEmployeeNames({}); }} disabled={catConfirming}
                sx={{ borderColor: "#ccc", color: "#444", fontWeight: 600, textTransform: "none" }}
              >
                {catAnalyzeResult?.ok ? "Cancel" : "Close"}
              </Button>
              {catAnalyzeResult?.ok && (
                <Button variant="contained" disableElevation onClick={() => confirmWithDiscrepancyCheck(catAnalyzeResult, handleConfirmCatUpload)} disabled={catConfirming || !catUploadAcknowledgeChecked}
                  startIcon={catConfirming ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : <CloudUploadIcon />}
                  sx={{ bgcolor: T.accent, color: "#fff", fontWeight: 700, textTransform: "none", minWidth: 180, "&:hover": { bgcolor: T.accentDark }, "&.Mui-disabled": { bgcolor: "#c0a0a0", color: "#fff" } }}
                >
                  {catConfirming ? "Uploading…" : "Confirm & Upload"}
                </Button>
              )}
            </Box>
          </Dialog>

          <SuccessfulOverlay open={successOpen} action={successAction} />
        </Box>
      </Fade>
    </>
  );
};

export default OfficialTimeFormSupervisor;
