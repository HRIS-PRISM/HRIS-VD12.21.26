import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";
import API_BASE_URL from "../../../apiConfig";
import usePayrollPeriodLock from "../../../hooks/usePayrollPeriodLock";
import { PAYROLL_LOCK_TOOLTIP } from "../../../utils/payrollPeriodLock";
import {
  Box,
  Typography,
  Card,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  Chip,
  Button,
  Tooltip,
  Select,
  MenuItem,
  FormControl,
  Avatar,
  Autocomplete,
  TextField,
  Alert,
  Fade,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Collapse,
  Paper,
  Tabs,
  Tab,
  Checkbox,
} from "@mui/material";
import { alpha, styled } from "@mui/material/styles";
import {
  EventNote as LeaveIcon,
  WorkHistory as SCIcon,
  AccessTime as CTOIcon,
  Close,
  Person as PersonIcon,
  Search as SearchIcon,
  Add as AddIcon,
  CheckCircle as CheckIcon,
  Warning as WarnIcon,
  CalendarToday as CalIcon,
  MonetizationOn as EarnIcon,
  Pending as PendingIcon,
  Domain as DeptIcon,
  Work as WorkIcon,
  Today as DayIcon,
  Schedule as HourIcon,
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  History as HistoryIcon,
  Refresh as RefreshIcon,
  CheckCircleOutline as ApproveIcon,
  CancelOutlined as RejectIcon,
  AccessTimeFilled as LateIcon,
  NavigateBefore as PrevIcon,
  NavigateNext as NextIcon,
  PersonOff as AbsentIcon,
  FilterList as FilterIcon,
  Edit as EditIcon,
  Save as SaveIcon,
  DateRange as DateRangeIcon,
  EventAvailable as PresentIcon,
  Calculate as CalculateIcon,
  SwapHoriz as ConvertIcon,
  OpenInNew as OpenInNewIcon,
  RemoveCircleOutline as DeductIcon,
  Block as VoidIcon,
  Remove as RemoveIcon,
} from "@mui/icons-material";

const T = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  accentMid: "#8B4545",
  accentFaint: "rgba(109,35,35,0.05)",
  accentBorder: "rgba(109,35,35,0.12)",
  headerGrad: "linear-gradient(135deg,#6d2323 0%,#7e2c2c 100%)",
  divider: "rgba(0,0,0,0.08)",
  surface: "#ffffff",
  text: "#1a1a1a",
  muted: "#555555",
  faint: "#888888",
  poppins: "'Poppins', sans-serif",
  statusPending: {
    bg: "rgba(0,0,0,0.04)",
    color: "#7a4a00",
    border: "rgba(0,0,0,0.12)",
  },
  statusApproved: {
    bg: "rgba(0,0,0,0.04)",
    color: "#1e4d20",
    border: "rgba(0,0,0,0.12)",
  },
    statusRejected: {
      bg: "rgba(0,0,0,0.04)",
      color: "#6b1a1a",
      border: "rgba(0,0,0,0.12)",
    },
    statusVoided: {
      bg: "rgba(0,0,0,0.04)",
      color: "#5f6368",
      border: "rgba(0,0,0,0.14)",
    },
  };

const MONTHS = [
  { value: "1", label: "January", short: "Jan" },
  { value: "2", label: "February", short: "Feb" },
  { value: "3", label: "March", short: "Mar" },
  { value: "4", label: "April", short: "Apr" },
  { value: "5", label: "May", short: "May" },
  { value: "6", label: "June", short: "Jun" },
  { value: "7", label: "July", short: "Jul" },
  { value: "8", label: "August", short: "Aug" },
  { value: "9", label: "September", short: "Sep" },
  { value: "10", label: "October", short: "Oct" },
  { value: "11", label: "November", short: "Nov" },
  { value: "12", label: "December", short: "Dec" },
];

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50];
const DEFAULT_PAGE_SIZE = 10;

const getCalendarDays = (year, month) => new Date(year, month, 0).getDate();

const EARN_STATUS = {
  pending: { label: "Pending", ...T.statusPending, icon: PendingIcon },
  approved: { label: "Approved", ...T.statusApproved, icon: CheckIcon },
  rejected: { label: "Rejected", ...T.statusRejected, icon: WarnIcon },
  voided: { label: "Voided", ...T.statusVoided, icon: VoidIcon },
  accepted: { label: "Accepted", ...T.statusApproved, icon: CheckIcon },
  posted: { label: "Posted", ...T.statusApproved, icon: CheckIcon },
};

/** Leave / SC / CTO earnings voided via soft-delete — still shown in the list for transparency. */
const isEarningVoided = (record) => {
  if (!record || record._earningsAuditSnapshot) return false;
  if (!["leave", "sc", "cto"].includes(record._earningType)) return false;
  return !!(record.voided_at) || Number(record.voided) === 1;
};

/** Map audit log statuses into Pending / Approved / Rejected / Voided filter buckets. */
const normalizeEarnStatusForFilter = (record) => {
  if (isEarningVoided(record)) return "voided";
  const x = String(record?.earn_status || "pending").toLowerCase();
  if (x === "accepted" || x === "posted") return "approved";
  return x;
};

const STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All", color: "#555" },
  { value: "pending", label: "Pending", color: "#7a4a00" },
  { value: "approved", label: "Approved", color: "#1e4d20" },
  { value: "rejected", label: "Canceled", color: "#6b1a1a" },
  { value: "voided", label: "Voided", color: "#5f6368" },
];

const monthName = (m) =>
  MONTHS.find((x) => x.value === String(m))?.label || `Month ${m}`;
const monthShort = (m) =>
  MONTHS.find((x) => x.value === String(m))?.short || `M${m}`;
const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Real DB id for approve/reject (avoids `Number(null) === 0` → `/leave/0/approve` → 404). */
const earningPositiveId = (record) => {
  const raw = record?.id;
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Pending SC/CTO negative deductions are not approved in this grid — they apply via the Attendance / Deduction receipt (ledger). */
const isPendingScCtoLedgerDeductionRow = (record) => {
  const t = String(record?._earningType || "").toLowerCase();
  if (t !== "sc" && t !== "cto") return false;
  if (String(record?.earn_status || "").toLowerCase() !== "pending") return false;
  if (String(record?.entry_type || "").toUpperCase() !== "DEDUCTION") return false;
  return toNum(record?.earned_hours) < 0;
};

/** Map earnings_audit_log row → synthetic list item (Earnings Records column). */
const mapEalRowToSynthetic = (row, listYear, listMonth, skipHalfDayDecisionIds) => {
  let p = {};
  try {
    p = row.payload ? JSON.parse(row.payload) : {};
  } catch {
    p = {};
  }
  const et = String(row.earning_type || "");
  const act = String(row.action || "");
  const isReceipt =
    act.startsWith("deduction_receipt_confirm") ||
    et === "attendance_deduction_ui" ||
    et === "attendance";
  const isTard =
    et === "leave" &&
    (act.toLowerCase().includes("tardiness") ||
      String(p.entry_type || "").toUpperCase() === "TARDINESS_DEDUCTION" ||
      p.ledger_only === true);
  const isHalf =
    et.startsWith("half_day") || act.toLowerCase().includes("half_day");

  let py = listYear;
  let pm = listMonth;
  if (Number.isFinite(Number(p.period_year))) py = Number(p.period_year);
  if (Number.isFinite(Number(p.period_month))) pm = Number(p.period_month);
  if (p.leave_date) {
    const s = String(p.leave_date).slice(0, 10);
    if (/^\d{4}-\d{2}/.test(s)) {
      py = parseInt(s.slice(0, 4), 10);
      pm = parseInt(s.slice(5, 7), 10);
    }
  }

  if (isHalf && skipHalfDayDecisionIds && skipHalfDayDecisionIds.size) {
    const did = parseInt(row.earning_id, 10);
    if (Number.isFinite(did) && skipHalfDayDecisionIds.has(did)) return null;
  }

  // CTO deduction "confirm" UI row — not shown here (real SC/CTO/leave lines + other audits only).
  if (isReceipt) return null;

  if (isTard) {
    return {
      id: `eal-t-${row.id}`,
      _earningType: "audit_tardiness",
      earn_status: String(row.new_status || "approved").toLowerCase(),
      entry_type: "TARDINESS_AUDIT_LOG",
      period_year: py,
      period_month: pm,
      earned_hours: Number(p.earned_hours) || 0,
      remarks: row.notes || act,
      leave_code: p.leave_code,
      created_at: row.created_at,
      approved_by: row.actor,
      _earningsAuditSnapshot: true,
      _auditRowId: row.id,
    };
  }

  if (isHalf) {
    const hrs = p.deducted_hours != null ? -Number(p.deducted_hours) : 0;
    return {
      id: `eal-h-${row.id}`,
      _earningType: "audit_half_day",
      earn_status: String(row.new_status || "accepted").toLowerCase(),
      entry_type: "HALF_DAY_AUDIT_LOG",
      period_year: py,
      period_month: pm,
      earned_hours: Number.isFinite(hrs) ? hrs : 0,
      remarks: row.notes || act,
      leave_code: p.charge_to || p.leave_code,
      created_at: row.created_at,
      approved_by: row.actor,
      _earningsAuditSnapshot: true,
      _auditRowId: row.id,
    };
  }

  // Skip generic audit_log echoes (e.g. approved/created leave) — real leave/SC/CTO rows already list here.
  return null;
};

const toHours = (val, unit) => (unit === "days" ? val * 8 : val);
const fmtHrs = (h, unit) =>
  unit === "hours"
    ? `${toNum(h).toFixed(3)} hrs`
    : `${(toNum(h) / 8).toFixed(3)} days`;

const parseHHMM = (val) => {
  if (!val) return 0;
  const str = String(val).trim();
  if (str.includes(":")) {
    const parts = str.split(":");
    return (
      Number(parts[0]) +
      Number(parts[1] || 0) / 60 +
      Number(parts[2] || 0) / 3600
    );
  }
  return parseFloat(str) || 0;
};

const hoursToHHMM = (h) => {
  const total = Math.round(h * 3600);
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
};

const hrsToHMS = (h) => {
  const totalSec = Math.round(Math.abs(h) * 3600);
  const hh = Math.floor(totalSec / 3600);
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
};

/** Avoid long timezone text (e.g. GMT+0800, Taipei…) in the UI. */
const formatRecordDate = (val) => {
  if (val == null || val === "") return "";
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const formatRecordTime = (val) => {
  if (val == null || val === "") return "";
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-PH", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const formatApproverDisplay = (employeeNum, lookup) => {
  if (employeeNum == null || employeeNum === "") return "";
  const raw = String(employeeNum).trim();
  if (!raw) return "";
  const name = lookup && lookup[raw];
  return name ? `${name} (${raw})` : raw;
};

const globalCss = `
@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700;800;900&display=swap');
@keyframes emFadeUp { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
@keyframes attPulse { 0%,100%{opacity:1} 50%{opacity:0.6} }
`;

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
      ...sx,
    }}
  />
);

// ─── Conversion defaults ──────────────────────────────────────────────────────
const DEFAULT_HOURS_8 = Array.from({ length: 8 }, (_, i) => ({
  rate_type: "hour",
  day_type: "8hr",
  rate_value: i + 1,
  decimal_equivalent: Number(((i + 1) * 0.125).toFixed(3)),
}));
const DEFAULT_HOURS_6 = Array.from({ length: 8 }, (_, i) => ({
  rate_type: "hour",
  day_type: "6hr",
  rate_value: i + 1,
  decimal_equivalent: Number(((i + 1) * 0.167).toFixed(3)),
}));
const DEFAULT_MINUTES = Array.from({ length: 60 }, (_, i) => ({
  rate_type: "minute",
  day_type: "minute",
  rate_value: i + 1,
  decimal_equivalent: Number(((i + 1) * 0.002).toFixed(3)),
}));
const DEFAULT_LWP_TABLE = Array.from({ length: 30 }, (_, i) => ({
  d: i + 1,
  e: Number(((i + 1) * 0.04167).toFixed(3)),
}));
const DEFAULT_ABS_TABLE = [
  { a: 0.5, e: 1.229 },
  { a: 1.0, e: 1.208 },
  { a: 1.5, e: 1.188 },
  { a: 2.0, e: 1.167 },
  { a: 2.5, e: 1.146 },
  { a: 3.0, e: 1.125 },
  { a: 3.5, e: 1.104 },
  { a: 4.0, e: 1.083 },
  { a: 4.5, e: 1.063 },
  { a: 5.0, e: 1.042 },
  { a: 5.5, e: 1.021 },
  { a: 6.0, e: 1.0 },
  { a: 6.5, e: 0.979 },
  { a: 7.0, e: 0.958 },
  { a: 7.5, e: 0.938 },
  { a: 8.0, e: 0.917 },
  { a: 8.5, e: 0.854 },
  { a: 9.0, e: 0.833 },
  { a: 9.5, e: 0.875 },
  { a: 10.0, e: 0.833 },
  { a: 10.5, e: 0.813 },
  { a: 11.0, e: 0.792 },
  { a: 11.5, e: 0.771 },
  { a: 12.0, e: 0.75 },
  { a: 12.5, e: 0.729 },
  { a: 13.0, e: 0.708 },
  { a: 13.5, e: 0.687 },
  { a: 14.0, e: 0.667 },
  { a: 14.5, e: 0.646 },
  { a: 15.0, e: 0.625 },
  { a: 15.5, e: 0.604 },
  { a: 16.0, e: 0.583 },
  { a: 16.5, e: 0.562 },
  { a: 17.0, e: 0.542 },
  { a: 17.5, e: 0.521 },
  { a: 18.0, e: 0.5 },
  { a: 18.5, e: 0.479 },
  { a: 19.0, e: 0.458 },
  { a: 19.5, e: 0.437 },
  { a: 20.0, e: 0.417 },
  { a: 20.5, e: 0.396 },
  { a: 21.0, e: 0.375 },
  { a: 21.5, e: 0.354 },
  { a: 22.0, e: 0.333 },
  { a: 22.5, e: 0.312 },
  { a: 23.0, e: 0.292 },
  { a: 23.5, e: 0.271 },
  { a: 24.0, e: 0.25 },
  { a: 24.5, e: 0.229 },
  { a: 25.0, e: 0.208 },
  { a: 25.5, e: 0.187 },
  { a: 26.0, e: 0.167 },
  { a: 26.5, e: 0.146 },
  { a: 27.0, e: 0.125 },
  { a: 27.5, e: 0.104 },
  { a: 28.0, e: 0.083 },
  { a: 28.5, e: 0.062 },
  { a: 29.0, e: 0.042 },
  { a: 29.5, e: 0.021 },
];

function sanitizeDecimal(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number(n.toFixed(3));
}

// ─── Styled components ────────────────────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 12,
  overflow: "hidden",
  background: T.surface,
  boxShadow: "0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)",
  border: "0.5px solid rgba(0,0,0,0.09)",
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

const AccentButton = styled(Button)({
  borderRadius: 8,
  textTransform: "none",
  fontWeight: 600,
  fontSize: "0.875rem",
  transition: "all 0.18s ease",
  "&:hover": { transform: "translateY(-1px)" },
  "&:active": { transform: "translateY(0)" },
});

// ─── Status Badge ──────────────────────────────────────────────────────────────
const StatusBadge = ({ status }) => {
  const meta = EARN_STATUS[status] || EARN_STATUS.pending;
  const Icon = meta.icon;
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.4,
        px: 0.9,
        py: 0.2,
        borderRadius: "20px",
        bgcolor: meta.bg,
        border: `1px solid ${meta.border}`,
      }}
    >
      <Icon sx={{ fontSize: 9, color: meta.color }} />
      <Typography
        sx={{
          fontSize: "0.6rem",
          fontWeight: 700,
          color: meta.color,
          fontFamily: T.poppins,
        }}
      >
        {meta.label}
      </Typography>
    </Box>
  );
};

const DeptBadge = ({ code }) =>
  !code ? null : (
    <Chip
      size="small"
      icon={<DeptIcon style={{ fontSize: 10, color: T.muted }} />}
      label={code}
      sx={{
        height: 18,
        fontSize: "0.62rem",
        fontWeight: 700,
        bgcolor: "rgba(0,0,0,0.05)",
        color: "#333",
        border: "1px solid rgba(0,0,0,0.1)",
        "& .MuiChip-label": { px: 0.75 },
      }}
    />
  );

const EmpCatBadge = ({ label, colorHex }) => {
  if (!label) return null;
  const color = colorHex || "#757575";
  return (
    <Chip
      size="small"
      icon={<WorkIcon style={{ fontSize: 10, color }} />}
      label={label}
      sx={{
        height: 18,
        fontSize: "0.62rem",
        fontWeight: 700,
        bgcolor: alpha(color, 0.08),
        color: "#333",
        border: `1px solid ${alpha(color, 0.25)}`,
        maxWidth: 180,
        "& .MuiChip-label": {
          px: 0.75,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        },
      }}
    />
  );
};

// ─── Reject Dialog ─────────────────────────────────────────────────────────────
const RejectDialog = ({ open, onClose, onConfirm, loading }) => {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) setReason("");
  }, [open]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xs"
      fullWidth
      PaperProps={{ sx: { borderRadius: 3 } }}
    >
      <DialogTitle
        sx={{
          fontFamily: T.poppins,
          fontWeight: 700,
          fontSize: "0.95rem",
          color: T.accent,
        }}
      >
        Reject Earning Entry
      </DialogTitle>
      <DialogContent>
        <FieldInput
          fullWidth
          multiline
          rows={3}
          size="small"
          label="Reason (optional)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Insufficient OT documentation…"
        />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button
          onClick={onClose}
          sx={{ textTransform: "none", color: T.muted, fontFamily: T.poppins }}
        >
          Cancel
        </Button>
        <AccentButton
          variant="contained"
          onClick={() => onConfirm(reason)}
          disabled={loading}
          sx={{ bgcolor: "#6b1a1a", "&:hover": { bgcolor: "#4a1010" } }}
        >
          {loading ? (
            <CircularProgress size={14} sx={{ color: "#fff" }} />
          ) : (
            "Reject"
          )}
        </AccentButton>
      </DialogActions>
    </Dialog>
  );
};

// ─── Void Dialog ───────────────────────────────────────────────────────────────
const VOID_TYPE_LABEL = { leave: "Leave", sc: "Service Credit", cto: "CTO" };

/** Two steps: enter the reason, then confirm. The server re-checks payroll and used credits. */
const VoidDialog = ({ open, onClose, onConfirm, loading, record, error }) => {
  const [reason, setReason] = useState("");
  const [step, setStep] = useState("reason"); // "reason" | "confirm"
  useEffect(() => {
    if (open) {
      setReason("");
      setStep("reason");
    }
  }, [open]);
  const kind = VOID_TYPE_LABEL[record?._earningType] || "";
  const code = record?.leave_code || (record?._earningType === "sc" ? "SC" : record?._earningType === "cto" ? "CTO" : "");
  const hrs = toNum(record?.earned_hours);
  const summary = record
    ? `${code ? `${code} · ` : ""}${record.period_year}${record.period_month ? ` · ${monthShort(record.period_month)}` : ""}`
    : "";
  const amount = `${hrs >= 0 ? "+" : "−"}${Math.abs(hrs / 8).toFixed(3)} d`;
  const btnSx = { textTransform: "none", fontFamily: T.poppins, fontWeight: 700, borderRadius: "9px", px: 2 };

  return (
    <Dialog
      open={open}
      onClose={loading ? undefined : onClose}
      maxWidth="xs"
      fullWidth
      PaperProps={{ sx: { borderRadius: 3, overflow: "hidden" } }}
    >
      <DialogTitle
        sx={{ bgcolor: T.accent, color: "#fff", fontFamily: T.poppins, fontWeight: 800, fontSize: "0.95rem", display: "flex", alignItems: "center", gap: 1, py: 1.5 }}
      >
        <VoidIcon sx={{ fontSize: 18 }} />
        {step === "reason" ? `Void ${kind} earning` : "Confirm void"}
      </DialogTitle>

      <DialogContent sx={{ pt: "18px !important" }}>
        {/* The earning being voided */}
        {record && (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, p: 1.25, mb: 1.75, borderRadius: 2, border: "1px solid rgba(0,0,0,0.09)", bgcolor: "rgba(0,0,0,0.02)" }}>
            <Box>
              <Typography sx={{ fontSize: "0.66rem", color: T.muted, fontFamily: T.poppins, textTransform: "uppercase", letterSpacing: "0.05em", fontWeight: 700 }}>
                {hrs >= 0 ? "Earned" : "Deducted"}
              </Typography>
              <Typography sx={{ fontSize: "0.82rem", color: T.text, fontFamily: T.poppins, fontWeight: 700 }}>{summary}</Typography>
            </Box>
            <Typography sx={{ fontSize: "1rem", fontWeight: 800, color: hrs >= 0 ? "#2e7d32" : "#c62828", fontFamily: T.poppins, fontVariantNumeric: "tabular-nums" }}>
              {amount}
            </Typography>
          </Box>
        )}

        {step === "reason" ? (
          <>
            <Typography sx={{ fontSize: "0.78rem", color: T.muted, fontFamily: T.poppins, mb: 1.25, lineHeight: 1.55 }}>
              The record stays visible, struck through, but no longer counts toward the balance. Not allowed once the
              month is in Payroll Processing or the credits are already used.
            </Typography>
            <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: T.text, fontFamily: T.poppins, mb: 0.5 }}>
              Reason <Box component="span" sx={{ color: "#c62828" }}>*</Box>
            </Typography>
            <TextField
              size="small"
              fullWidth
              autoFocus
              multiline
              minRows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this earning being voided?"
              inputProps={{ style: { fontSize: "0.8rem", fontFamily: T.poppins } }}
            />
          </>
        ) : (
          <>
            <Box sx={{ display: "flex", gap: 1, p: 1.25, mb: 1.25, borderRadius: 2, bgcolor: "#fff4e5", border: "1px solid #ffcc80" }}>
              <WarnIcon sx={{ fontSize: 18, color: "#e65100", mt: 0.1 }} />
              <Typography sx={{ fontSize: "0.78rem", color: "#7a3d00", fontFamily: T.poppins, lineHeight: 1.5 }}>
                {hrs >= 0
                  ? `${Math.abs(hrs / 8).toFixed(3)} d will be taken back out of the ${code || kind} balance.`
                  : `${Math.abs(hrs / 8).toFixed(3)} d will be restored to the ${code || kind} balance.`}{" "}
                This cannot be undone.
              </Typography>
            </Box>
            <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: T.muted, fontFamily: T.poppins, mb: 0.25 }}>Reason</Typography>
            <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.poppins, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
              {reason.trim()}
            </Typography>
          </>
        )}

        {error && (
          <Alert severity="error" sx={{ mt: 1.5, py: 0, fontSize: "0.75rem", borderRadius: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2, pt: 1.5, gap: 1, borderTop: "1px solid rgba(0,0,0,0.08)" }}>
        {step === "reason" ? (
          <>
            <Button onClick={onClose} sx={{ ...btnSx, color: T.muted, fontWeight: 600 }}>Cancel</Button>
            <Button
              variant="contained"
              disableElevation
              disabled={!reason.trim()}
              onClick={() => setStep("confirm")}
              sx={{ ...btnSx, bgcolor: T.accent, "&:hover": { bgcolor: "#5a1d1d" } }}
            >
              Continue
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setStep("reason")} disabled={loading} sx={{ ...btnSx, color: T.muted, fontWeight: 600 }}>Back</Button>
            <Button
              variant="contained"
              disableElevation
              disabled={loading}
              onClick={() => onConfirm(reason.trim())}
              startIcon={loading ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : <VoidIcon sx={{ fontSize: 15 }} />}
              sx={{ ...btnSx, bgcolor: "#c62828", "&:hover": { bgcolor: "#a51f1f" } }}
            >
              {loading ? "Voiding…" : "Yes, void earning"}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

// ─── Earning Record Card ───────────────────────────────────────────────────────
// Written for the end user: a plain title, what period it is for, why it exists,
// who approved it, and a step-by-step history — no raw system text.

const LEAVE_NAMES = {
  VL: "Vacation Leave",
  SL: "Sick Leave",
  FL: "Forced Leave",
  SPL: "Special Privilege Leave",
  ML: "Maternity Leave",
  PL: "Paternity Leave",
  SC: "Service Credit",
  CTO: "Compensatory Time Off",
};
const leaveName = (code) => {
  const c = String(code || "").trim().toUpperCase();
  if (!c) return "";
  return LEAVE_NAMES[c] ? `${LEAVE_NAMES[c]} (${c})` : c;
};

/** "2026-02-09" → "Feb 9, 2026" anywhere in a string. */
const prettyDates = (s) =>
  String(s || "").replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) =>
    `${monthShort(Number(m))} ${Number(d)}, ${y}`,
  );
/** "8.000" → "8", "1.250" → "1.25". */
const trimNum = (n) => String(Number(Number(n).toFixed(3)));
const hoursText = (h) => `${trimNum(h)} ${Number(h) === 1 ? "hour" : "hours"}`;

/** Remarks → { tag, parts[] } in plain words. Unknown text is shown as-is, minus internal ids. */
const explainRemarks = (record) => {
  const raw = String(record?.remarks || "").trim();
  let tag = "";
  const parts = [];

  const half = raw.match(/^Half-day policy deduction\s*[—-]\s*([\d.]+)\s*hrs?\s*charged to\s*([A-Za-z]+)(.*?)(?:\s+on\s+(\d{4}-\d{2}-\d{2}))?\s*$/i);
  if (half) {
    const [, hrs, charge, extra, date] = half;
    parts.push(`${hoursText(hrs)}${date ? ` on ${prettyDates(date)}` : ""}`);
    const chargeLabel = /salary/i.test(charge) ? "salary" : leaveName(charge);
    parts.push(`charged to ${chargeLabel}`);
    const note = String(extra || "").replace(/^[\s,;·—-]+/, "").trim();
    if (note) parts.push(note);
    return { tag: "Half day", parts };
  }
  if (/^Half-day salary/i.test(raw)) return { tag: "Half day", parts: ["Charged to salary"] };
  if (/^Half-day leave-covered/i.test(raw)) return { tag: "Half day", parts: ["Covered by a filed leave"] };
  if (/^Auto-deduction:/i.test(raw)) {
    const body = raw.replace(/^Auto-deduction:\s*/i, "").replace(/\s*\(.*?\)/g, "").replace(/\s+for\s+\w+\s+\d{4}\s*$/i, "");
    const text = body.replace(/(\d+\.\d+)d\b/g, (_, n) => `${trimNum(n)} d`);
    return { tag: "Automatic", parts: [text.charAt(0).toUpperCase() + text.slice(1)] };
  }
  const fill = raw.match(/^Leave fill:\s*(.*?)\s*\(([A-Z]+)\)(?:\s*charged to\s*([A-Z]+))?/);
  if (fill) {
    parts.push(`Filed ${fill[1]} (${fill[2]})`);
    if (fill[3]) parts.push(`charged to ${leaveName(fill[3])}`);
    return { tag: "Leave", parts };
  }

  raw
    .split(/\s*;\s*|\s+[•·]\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .forEach((seg) => {
      let m;
      if ((m = seg.match(/^ADJUSTMENT\s*\(missed\s*(.+?)\)$/i))) {
        tag = tag || "Adjustment";
        parts.push(`Late posting for ${m[1]}`);
      } else if ((m = seg.match(/^Auto:\s*not earned\s*\((.*)\)$/i))) {
        tag = tag || "Automatic";
        parts.push(`Not earned — ${m[1]}`);
      } else if ((m = seg.match(/^Auto:\s*(.*)$/i))) {
        tag = tag || "Automatic";
        parts.push(m[1].replace(/\s*=\s*[\d.]+\s*[dh]\s*$/i, ""));
      } else if ((m = seg.match(/^Manual entry:\s*([\d.]+)\s*h/i))) {
        tag = "Manual";
        parts.push("Entered by HR", hoursText(m[1]));
      } else if ((m = seg.match(/^Authority:\s*(.*)$/i))) {
        parts.push(`Authority ${m[1]}`);
      } else if ((m = seg.match(/^Note:\s*(.*)$/i))) {
        parts.push(m[1]);
      } else if ((m = seg.match(/^OVERRIDE to\s*([\d.]+)\s*([dh])\s*[—-]\s*(.*)$/i))) {
        const unitWord = m[2].toLowerCase() === "d" ? (Number(m[1]) === 1 ? "day" : "days") : "hours";
        parts.push(`Amount changed to ${trimNum(m[1])} ${unitWord} — ${m[3]}`);
      } else {
        parts.push(prettyDates(seg.replace(/\s*\(?\b(?:leave_request|policy ref)\s*#\d+\)?/gi, "")));
      }
    });
  return { tag, parts: parts.filter(Boolean) };
};

/** Plain title, e.g. "Vacation Leave (VL) earned". */
const recordTitle = (record, type, earnH) => {
  if (type === "audit_half_day" || record.entry_type === "HALF_DAY_POLICY" || record._halfDayPolicyRecord)
    return "Half-day deduction";
  if (type === "audit_tardiness" || record.entry_type === "TARDINESS_DEDUCTION") return "Tardiness deduction";
  const neg = earnH < 0;
  if (type === "sc") return neg ? "Service Credit deducted" : "Service Credit earned";
  if (type === "cto") return neg ? "Compensatory Time Off used" : "Compensatory Time Off earned";
  const rmk = String(record.remarks || "").toLowerCase();
  if (neg && record.entry_type === "DEDUCTION" && /absence|sc-first|cto override/.test(rmk)) return "Absence deduction";
  const name = leaveName(record.leave_code) || "Leave";
  return `${name} ${neg ? "deducted" : "earned"}`;
};

const personName = (num, lookup) => {
  const raw = String(num ?? "").trim();
  if (!raw) return "";
  return (lookup && lookup[raw]) || `#${raw}`;
};
const whenText = (v) => {
  const d = formatRecordDate(v);
  const t = formatRecordTime(v);
  return d && t ? `${d} · ${t}` : d || t || "";
};

const KIND = {
  earn: { edge: "#2e7d32", iconBg: "rgba(46,125,50,0.10)", iconFg: "#1b6b2a", amount: "#1b6b2a", Icon: AddIcon },
  ded: { edge: "#c62828", iconBg: "rgba(198,40,40,0.08)", iconFg: "#c62828", amount: "#c62828", Icon: RemoveIcon },
  pend: { edge: "#ef9a2f", iconBg: "rgba(245,124,0,0.11)", iconFg: "#8a5200", amount: "#8a5200", Icon: HourIcon },
  void: { edge: "#b0b3b8", iconBg: "rgba(95,99,104,0.09)", iconFg: "#5f6368", amount: T.faint, Icon: VoidIcon },
};
const PILL = {
  approved: { label: "Approved", color: "#1b6b2a", bg: "rgba(46,125,50,0.10)", border: "rgba(46,125,50,0.30)" },
  pending: { label: "Pending", color: "#8a5200", bg: "rgba(245,124,0,0.11)", border: "rgba(245,124,0,0.34)" },
  rejected: { label: "Canceled", color: "#5f6368", bg: "rgba(95,99,104,0.09)", border: "rgba(95,99,104,0.28)" },
  voided: { label: "Voided", color: "#5f6368", bg: "rgba(95,99,104,0.09)", border: "rgba(95,99,104,0.28)" },
};

/** One earnings_audit_log row → a plain sentence for the History timeline. */
const describeAuditRow = (row, lookup, addedText) => {
  const a = `${row.action || ""} ${row.new_status || ""}`.toLowerCase();
  const who = personName(row.actor, lookup);
  const by = who ? ` by ${who}` : "";
  let reason = "";
  try {
    const p = row.payload ? JSON.parse(row.payload) : null;
    reason = String(p?.reason || p?.void_reason || "").trim();
  } catch {
    /* payload is optional */
  }
  if (/void|delete|revers/.test(a)) return { text: `Voided${by}${reason ? ` — ${reason}` : ""}`, tone: "bad" };
  if (/reject|cancel/.test(a)) return { text: `Canceled${by}${reason ? ` — ${reason}` : ""}`, tone: "bad" };
  if (/approv|accept/.test(a)) return { text: `Approved${by}`, tone: "ok" };
  if (/half_day|half-day/.test(a)) return { text: `Half-day deduction applied${by}`, tone: "ok" };
  if (/creat|insert|add|post|earn|pending/.test(a)) return { text: addedText, tone: "" };
  if (/updat|edit/.test(a)) return { text: `Updated${by}`, tone: "" };
  const plain = String(row.action || "Change").replace(/[_-]+/g, " ");
  return { text: `${plain.charAt(0).toUpperCase()}${plain.slice(1)}${by}`, tone: "" };
};

/** Timeline from the record itself, used when the audit log has nothing for it. */
const historyFromRecord = (record, status, voided, lookup, addedText) => {
  const steps = [{ text: addedText, when: whenText(record.created_at) }];
  if (status === "approved" || voided) {
    if (record.approved_by)
      steps.push({ text: `Approved by ${personName(record.approved_by, lookup)}`, when: whenText(record.approved_at), tone: "ok" });
  } else if (status === "rejected") {
    steps.push({
      text: `Canceled${record.approved_by ? ` by ${personName(record.approved_by, lookup)}` : ""}${record.rejected_reason ? ` — ${record.rejected_reason}` : ""}`,
      when: whenText(record.approved_at),
      tone: "bad",
    });
  } else if (status === "pending") {
    steps.push({ text: "Waiting for approval", when: "" });
  }
  if (voided)
    steps.push({
      text: `Voided${record.voided_by ? ` by ${personName(record.voided_by, lookup)}` : ""}${record.void_reason ? ` — ${record.void_reason}` : ""}`,
      when: whenText(record.voided_at),
      tone: "bad",
    });
  return steps;
};

const HistoryTimeline = ({ steps }) => (
  <Box component="ol" sx={{ listStyle: "none", m: 0, mt: 1.25, ml: 0.5, p: 0 }}>
    {steps.map((s, i) => {
      const last = i === steps.length - 1;
      const dot = s.tone === "ok" ? "#2e7d32" : s.tone === "bad" ? "#9aa0a6" : "#d6c9c9";
      return (
        <Box
          component="li"
          key={i}
          sx={{
            position: "relative",
            pl: "18px",
            pb: last ? 0 : "10px",
            fontSize: "0.7rem",
            lineHeight: 1.45,
            color: "#333",
            fontFamily: T.poppins,
            "&::before": { content: '""', position: "absolute", left: 3, top: 5, width: 8, height: 8, borderRadius: "50%", bgcolor: dot },
            "&::after": last ? {} : { content: '""', position: "absolute", left: "6.5px", top: 15, bottom: -5, width: "1px", bgcolor: T.divider },
          }}
        >
          {s.text}
          {s.when && (
            <Box component="small" sx={{ display: "block", color: T.faint, fontSize: "0.63rem", fontWeight: 500 }}>
              {s.when}
            </Box>
          )}
        </Box>
      );
    })}
  </Box>
);

const linkBtnSx = {
  border: 0,
  bgcolor: "transparent",
  fontFamily: T.poppins,
  fontSize: "0.68rem",
  fontWeight: 700,
  color: T.muted,
  cursor: "pointer",
  px: 1,
  py: 0.5,
  borderRadius: "7px",
  "&:hover": { bgcolor: "rgba(109,35,35,0.07)", color: T.accent },
};

const EarningRow = ({
  record,
  unit,
  type,
  onApprove,
  onReject,
  onVoid,
  approverNameLookup = {},
  payrollLocked = false,
}) => {
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState({ loaded: false, loading: false, steps: [] });

  const earnH = toNum(record.earned_hours ?? record.total_hours);
  const status = String(record.earn_status || "pending").toLowerCase();
  const voided = isEarningVoided(record);
  const isSnapshot = record._earningsAuditSnapshot === true;
  const isHalfDayPolicy = record.entry_type === "HALF_DAY_POLICY" || record._halfDayPolicyRecord;
  const stableEarningId = earningPositiveId(record);
  const blockApprove = isPendingScCtoLedgerDeductionRow(record);

  const pillKey = voided
    ? "voided"
    : status === "rejected" || status === "cancelled"
      ? "rejected"
      : status === "pending"
        ? "pending"
        : "approved";
  const kind = pillKey === "voided" || pillKey === "rejected" ? "void" : pillKey === "pending" ? "pend" : earnH < 0 ? "ded" : "earn";
  const k = KIND[kind];
  const pill = PILL[pillKey];

  const title = recordTitle(record, type, earnH);
  const { tag, parts } = explainRemarks(record);
  const forMonth = record.period_month ? `${monthName(record.period_month)} ${record.period_year}` : String(record.period_year || "");
  const isCrossMonth =
    type === "leave" &&
    record._covers_month != null &&
    record._posted_period_month != null &&
    Number(record._covers_month) !== Number(record.period_month);

  const abs = Math.abs(earnH);
  const amountNum = unit === "hours" ? abs.toFixed(3) : (abs / 8).toFixed(3);
  const amountUnit = unit === "hours" ? "hrs" : abs === 8 ? "day" : "days";
  const sign = earnH < 0 ? "−" : kind === "void" ? "" : "+";
  // The other way of reading the same amount, shown under the headline figure
  const amountSub = unit === "hours"
    ? `${(abs / 8).toFixed(3)} d`
    : `${Math.floor(Math.round(abs * 60) / 60)} hrs ${Math.round(abs * 60) % 60} mins`;

  const addedText =
    tag === "Manual" ? "Entered by HR" : tag === "Automatic" ? "Added automatically by the system" : "Added";

  // Who / when line
  let whoLead = "";
  let whoName = "";
  let whoSub = "";
  if (pillKey === "voided") {
    whoLead = "Voided by";
    whoName = personName(record.voided_by, approverNameLookup);
    whoSub = [whenText(record.voided_at), record.void_reason ? `Reason: ${record.void_reason}` : ""].filter(Boolean).join(" · ");
  } else if (pillKey === "rejected") {
    whoLead = "Canceled by";
    whoName = personName(record.approved_by, approverNameLookup);
    whoSub = [whenText(record.approved_at || record.created_at), record.rejected_reason ? `Reason: ${record.rejected_reason}` : ""].filter(Boolean).join(" · ");
  } else if (pillKey === "pending") {
    whoLead = "Waiting for approval";
    whoSub = record.created_at ? `Added ${whenText(record.created_at)}` : "";
  } else if (record.approved_by) {
    whoLead = "Approved by";
    whoName = personName(record.approved_by, approverNameLookup);
    whoSub = whenText(record.approved_at || record.created_at);
  } else {
    whoLead = isSnapshot ? "From the activity log" : "Added";
    whoSub = whenText(record.created_at);
  }

  const canVoid =
    !isSnapshot && !isHalfDayPolicy && ["leave", "sc", "cto"].includes(record._earningType) &&
    status === "approved" && !voided && stableEarningId != null;
  const canHistory = !isSnapshot && (record._halfDayPolicyRecord ? record._decisionLogId != null : stableEarningId != null);
  const canDecide = pillKey === "pending" && stableEarningId != null && !isSnapshot;

  const toggleHistory = async () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    if (!next || history.loaded || history.loading) return;
    const fallback = historyFromRecord(record, status, voided, approverNameLookup, addedText);
    const auditType = record._halfDayPolicyRecord ? "half_day_policy" : record._earningType || type;
    const auditId = record._halfDayPolicyRecord ? record._decisionLogId : record.id;
    setHistory({ loaded: false, loading: true, steps: [] });
    try {
      const token = localStorage.getItem("token");
      const res = await axios.get(`${API_BASE_URL}/api/earnings/audit/${auditType}/${auditId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const rows = Array.isArray(res.data) ? res.data : [];
      const steps = rows.map((r) => ({ ...describeAuditRow(r, approverNameLookup, addedText), when: whenText(r.created_at) }));
      if (status === "pending" && !voided) steps.push({ text: "Waiting for approval", when: "" });
      setHistory({ loaded: true, loading: false, steps: rows.length ? steps : fallback });
    } catch {
      setHistory({ loaded: true, loading: false, steps: fallback });
    }
  };

  const why = (tag || parts.length > 0 || isCrossMonth) && (
        <Typography component="div" sx={{ m: 0, mt: 1, fontSize: "0.74rem", color: "#333", lineHeight: 1.5, fontFamily: T.poppins }}>
          {tag && (
            <Box component="span" sx={{ display: "inline-block", fontSize: "0.6rem", fontWeight: 700, borderRadius: "6px", px: "7px", py: "1px", mr: 0.75, bgcolor: "rgba(109,35,35,0.06)", border: "1px solid rgba(109,35,35,0.14)", color: T.accent, verticalAlign: "1px" }}>
              {tag}
            </Box>
          )}
          {parts.join(" · ")}
          {isCrossMonth && (
            <Box sx={{ mt: 0.25, color: "#666", fontSize: "0.7rem" }}>
              Covers <b>{monthName(record._covers_month)}</b>, recorded in <b>{monthName(record._posted_period_month)} {record.period_year}</b>
            </Box>
          )}
        </Typography>
      );

  const smallBtn = {
    textTransform: "none",
    fontFamily: T.poppins,
    fontSize: "0.7rem",
    fontWeight: 700,
    borderRadius: "8px",
    px: 1.75,
    py: 0.4,
    minWidth: 0,
    boxShadow: "none",
  };

  return (
    <Box
      sx={{
        position: "relative",
        bgcolor: kind === "void" ? "#fbfbfb" : "#fff",
        border: `1px solid ${T.divider}`,
        borderLeft: `4px solid ${k.edge}`,
        borderRadius: "12px",
        p: "10px 12px 8px",
        mb: 1.25,
        animation: "emFadeUp 0.25s ease",
        fontFamily: T.poppins,
      }}
    >
      {/* Top: icon · title · amount */}
      <Box sx={{ display: "flex", gap: 1.25, alignItems: "flex-start" }}>
        <Box sx={{ width: 34, height: 34, borderRadius: "10px", display: "grid", placeItems: "center", flexShrink: 0, bgcolor: k.iconBg, color: k.iconFg }}>
          <k.Icon sx={{ fontSize: 18 }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ m: 0, fontSize: "0.84rem", fontWeight: 700, lineHeight: 1.3, fontFamily: T.poppins, color: kind === "void" ? T.faint : T.text }}>
            {title}
          </Typography>
        </Box>
        <Box sx={{ textAlign: "right", flexShrink: 0 }}>
          <Box sx={{ whiteSpace: "nowrap" }}>
            <Box component="span" sx={{ fontSize: "1.12rem", fontWeight: 800, fontVariantNumeric: "tabular-nums", lineHeight: 1.2, color: k.amount, textDecoration: kind === "void" ? "line-through" : "none" }}>
              {sign}{amountNum}
            </Box>
            <Box component="span" sx={{ fontSize: "0.66rem", fontWeight: 600, color: "#666", ml: "2px" }}>{amountUnit}</Box>
          </Box>
          <Box sx={{ fontSize: "0.66rem", fontWeight: 500, color: kind === "void" ? T.faint : "#777", fontVariantNumeric: "tabular-nums", lineHeight: 1.3 }}>{amountSub}</Box>
        </Box>
      </Box>

      <Box sx={{ mt: "2px", ml: "44px", display: "flex", alignItems: "center", gap: 0.9, flexWrap: "wrap" }}>
        <Typography component="span" sx={{ fontSize: "0.72rem", color: kind === "void" ? T.faint : "#666", fontWeight: 500, fontFamily: T.poppins }}>
          For <Box component="b" sx={{ color: kind === "void" ? T.faint : T.text, fontWeight: 700 }}>{forMonth}</Box>
        </Typography>
        <Box component="span" sx={{ fontSize: "0.62rem", fontWeight: 800, borderRadius: 99, px: "9px", py: "1px", border: `1px solid ${pill.border}`, color: pill.color, bgcolor: pill.bg }}>
          {pill.label}
        </Box>
      </Box>

      {/* Why this record exists: inline when there is no History to open, otherwise inside it */}
      {!canHistory && why}

      {/* Footer: who / when · actions */}
      <Box sx={{ mt: 0.9, pt: 0.7, borderTop: `1px solid ${T.divider}`, display: "flex", alignItems: "center", gap: 1 }}>
        <Box sx={{ flex: "1 1 0", minWidth: 0, fontSize: "0.66rem", color: "#666", lineHeight: 1.45, fontFamily: T.poppins }}>
          {whoLead}
          {whoName && <> <Box component="b" sx={{ color: T.text, fontWeight: 600, overflowWrap: "anywhere" }}>{whoName}</Box></>}
          {whoSub && <> · {whoSub}</>}
        </Box>
        <Box sx={{ display: "flex", gap: 0.5, alignItems: "center", ml: "auto" }}>
          {canVoid && (payrollLocked ? (
            <Tooltip title={PAYROLL_LOCK_TOOLTIP} placement="top">
              <Box component="span" sx={{ fontSize: "0.64rem", fontWeight: 700, color: "#1565c0", bgcolor: "rgba(21,101,192,0.08)", border: "1px solid rgba(21,101,192,0.22)", borderRadius: "7px", px: 1, py: 0.4, cursor: "default" }}>
                In payroll
              </Box>
            </Tooltip>
          ) : (
            <Tooltip title="Cancel this earning. The record stays visible but no longer counts." placement="top">
              <Box component="button" type="button" onClick={() => onVoid && onVoid(record)}
                sx={{ ...linkBtnSx, "&:hover": { bgcolor: "rgba(198,40,40,0.08)", color: "#c62828" } }}>
                Void
              </Box>
            </Tooltip>
          ))}
          {canHistory && (
            <Tooltip title="See what happened to this record" placement="top">
              <Box component="button" type="button" onClick={toggleHistory} aria-expanded={historyOpen}
                sx={{ ...linkBtnSx, ...(historyOpen ? { bgcolor: "rgba(109,35,35,0.07)", color: T.accent } : {}) }}>
                {historyOpen ? "Hide history" : "History"}
              </Box>
            </Tooltip>
          )}
          {canDecide && (
            <>
              {blockApprove ? (
                <Tooltip title="SC/CTO deductions are posted from the deduction step, not here. Cancel this one if it is no longer needed." placement="top">
                  <span>
                    <Button size="small" variant="contained" disabled sx={smallBtn}>Approve</Button>
                  </span>
                </Tooltip>
              ) : (
                <Button size="small" variant="contained" disableElevation onClick={() => onApprove(record)}
                  sx={{ ...smallBtn, bgcolor: "#2e7d32", "&:hover": { bgcolor: "#256528" } }}>
                  Approve
                </Button>
              )}
              <Button size="small" variant="outlined" onClick={() => onReject(record)}
                sx={{ ...smallBtn, color: "#c62828", borderColor: "rgba(198,40,40,0.28)", "&:hover": { bgcolor: "rgba(198,40,40,0.08)", borderColor: "#c62828" } }}>
                Cancel
              </Button>
            </>
          )}
        </Box>
      </Box>

      {/* History timeline */}
      <Collapse in={historyOpen} unmountOnExit>
        {history.loading ? (
          <Box sx={{ py: 1.25, pl: 1 }}><CircularProgress size={14} sx={{ color: T.accent }} /></Box>
        ) : (
          <>
            {why}
            <HistoryTimeline steps={history.steps} />
          </>
        )}
      </Collapse>
    </Box>
  );
};
// ─── Pagination Controls ───────────────────────────────────────────────────────
const PaginationControls = ({
  page,
  totalPages,
  pageSize,
  onPageChange,
  onPageSizeChange,
  totalCount,
  filteredCount,
}) => {
  const start = totalPages === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, filteredCount);
  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        px: 1.5,
        py: 0.75,
        borderTop: `1px solid ${T.divider}`,
        bgcolor: "rgba(0,0,0,0.015)",
        flexShrink: 0,
        flexWrap: "wrap",
        gap: 0.5,
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
        <Typography
          sx={{ fontSize: "0.6rem", color: T.faint, fontFamily: T.poppins }}
        >
          Rows:
        </Typography>
        <FormControl size="small" sx={{ minWidth: 54 }}>
          <Select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            sx={{
              fontSize: "0.65rem",
              fontWeight: 700,
              color: T.accent,
              "& .MuiOutlinedInput-notchedOutline": {
                borderColor: T.accentBorder,
              },
              bgcolor: "#fff",
              borderRadius: 1,
              height: 22,
              "& .MuiSelect-select": { py: "1px", pl: "6px" },
            }}
          >
            {PAGE_SIZE_OPTIONS.map((n) => (
              <MenuItem key={n} value={n} sx={{ fontSize: "0.72rem" }}>
                {n}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Typography
          sx={{ fontSize: "0.6rem", color: T.faint, fontFamily: T.poppins }}
        >
          {filteredCount > 0 ? `${start}–${end} of ${filteredCount}` : "0"}
          {filteredCount !== totalCount && (
            <span style={{ color: T.faint }}>
              {" "}
              (filtered from {totalCount})
            </span>
          )}
        </Typography>
      </Box>
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.25 }}>
        <IconButton
          size="small"
          onClick={() => onPageChange(1)}
          disabled={page === 1}
          sx={{ p: 0.25, color: page === 1 ? T.faint : T.accent }}
        >
          <PrevIcon sx={{ fontSize: 13 }} />
          <PrevIcon sx={{ fontSize: 13, ml: -1 }} />
        </IconButton>
        <IconButton
          size="small"
          onClick={() => onPageChange(page - 1)}
          disabled={page === 1}
          sx={{ p: 0.25, color: page === 1 ? T.faint : T.accent }}
        >
          <PrevIcon sx={{ fontSize: 14 }} />
        </IconButton>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.3 }}>
          {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
            let p;
            if (totalPages <= 5) p = i + 1;
            else if (page <= 3) p = i + 1;
            else if (page >= totalPages - 2) p = totalPages - 4 + i;
            else p = page - 2 + i;
            return (
              <Box
                key={p}
                onClick={() => onPageChange(p)}
                sx={{
                  width: 20,
                  height: 20,
                  borderRadius: 1,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  bgcolor: p === page ? T.accent : "transparent",
                  border: `1px solid ${p === page ? T.accent : T.accentBorder}`,
                  "&:hover": {
                    bgcolor: p === page ? T.accentDark : "rgba(109,35,35,0.06)",
                  },
                }}
              >
                <Typography
                  sx={{
                    fontSize: "0.58rem",
                    fontWeight: p === page ? 800 : 500,
                    color: p === page ? "#fff" : T.accent,
                    fontFamily: T.poppins,
                  }}
                >
                  {p}
                </Typography>
              </Box>
            );
          })}
        </Box>
        <IconButton
          size="small"
          onClick={() => onPageChange(page + 1)}
          disabled={page === totalPages || totalPages === 0}
          sx={{ p: 0.25, color: page >= totalPages ? T.faint : T.accent }}
        >
          <NextIcon sx={{ fontSize: 14 }} />
        </IconButton>
        <IconButton
          size="small"
          onClick={() => onPageChange(totalPages)}
          disabled={page === totalPages || totalPages === 0}
          sx={{ p: 0.25, color: page >= totalPages ? T.faint : T.accent }}
        >
          <NextIcon sx={{ fontSize: 13 }} />
          <NextIcon sx={{ fontSize: 13, ml: -1 }} />
        </IconButton>
      </Box>
    </Box>
  );
};

// ─── Status Filter Bar ─────────────────────────────────────────────────────────
const StatusFilterBar = ({ statusFilter, onStatusFilter, counts }) => (
  <Box
    sx={{
      display: "flex",
      alignItems: "center",
      gap: 0.5,
      px: 1.5,
      py: 0.6,
      borderBottom: `1px solid ${T.divider}`,
      bgcolor: "rgba(0,0,0,0.015)",
      flexShrink: 0,
      flexWrap: "wrap",
    }}
  >
    <FilterIcon sx={{ fontSize: 11, color: T.faint }} />
    {STATUS_FILTER_OPTIONS.map((opt) => {
      const count = counts[opt.value] ?? 0;
      const active = statusFilter === opt.value;
      return (
        <Box
          key={opt.value}
          onClick={() => onStatusFilter(opt.value)}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.4,
            px: 0.9,
            py: 0.25,
            borderRadius: "20px",
            cursor: "pointer",
            border: `1px solid ${active ? opt.color : "rgba(0,0,0,0.1)"}`,
            bgcolor: active ? alpha(opt.color, 0.1) : "transparent",
            transition: "all 0.15s",
            "&:hover": {
              bgcolor: alpha(opt.color, 0.08),
              borderColor: opt.color,
            },
          }}
        >
          <Typography
            sx={{
              fontSize: "0.6rem",
              fontWeight: active ? 800 : 500,
              color: active ? opt.color : T.faint,
              fontFamily: T.poppins,
            }}
          >
            {opt.label}
          </Typography>
          {opt.value !== "all" && (
            <Box
              sx={{
                minWidth: 14,
                height: 14,
                borderRadius: "7px",
                bgcolor: active ? opt.color : "rgba(0,0,0,0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Typography
                sx={{
                  fontSize: "0.5rem",
                  fontWeight: 800,
                  color: active ? "#fff" : T.faint,
                  fontFamily: T.poppins,
                  lineHeight: 1,
                }}
              >
                {count}
              </Typography>
            </Box>
          )}
        </Box>
      );
    })}
  </Box>
);

const TYPE_META = {
  leave: {
    label: "Leave",
    color: "#6d2323",
    bg: "rgba(109,35,35,0.08)",
    border: "rgba(109,35,35,0.22)",
    icon: LeaveIcon,
  },
  sc: {
    label: "SC",
    color: "#1565c0",
    bg: "rgba(21,101,192,0.08)",
    border: "rgba(21,101,192,0.22)",
    icon: SCIcon,
  },
  cto: {
    label: "CTO",
    color: "#2e7d32",
    bg: "rgba(46,125,50,0.08)",
    border: "rgba(46,125,50,0.22)",
    icon: CTOIcon,
  },
  audit_tardiness: {
    label: "Tard. audit",
    color: "#c62828",
    bg: "rgba(198,40,40,0.08)",
    border: "rgba(198,40,40,0.2)",
    icon: LateIcon,
  },
  audit_half_day: {
    label: "H-day audit",
    color: "#2e7d32",
    bg: "rgba(46,125,50,0.08)",
    border: "rgba(46,125,50,0.22)",
    icon: DeductIcon,
  },
};
 
const TYPE_FILTER_OPTIONS = [
  { value: "all", label: "All Types", color: "#555" },
  { value: "leave", label: "Leave", color: TYPE_META.leave.color },
  { value: "sc", label: "SC", color: TYPE_META.sc.color },
  { value: "cto", label: "CTO", color: TYPE_META.cto.color },
  {
    value: "audit_tardiness",
    label: "Tardiness log",
    color: TYPE_META.audit_tardiness.color,
  },
  {
    value: "audit_half_day",
    label: "Half-day log",
    color: TYPE_META.audit_half_day.color,
  },
];
 
// ─── Type Filter Bar ──────────────────────────────────────────────────────────
const TypeFilterBar = ({ typeFilter, onTypeFilter, typeCounts }) => (
  <Box
    sx={{
      display: "flex",
      alignItems: "center",
      gap: 0.5,
      px: 1.5,
      py: 0.55,
      borderBottom: `1px solid ${T.divider}`,
      bgcolor: alpha(T.accent, 0.03),
      flexShrink: 0,
      flexWrap: "wrap",
    }}
  >
    {/* Label */}
    <Typography
      sx={{
        fontSize: "0.56rem",
        fontWeight: 800,
        color: T.faint,
        fontFamily: T.poppins,
        textTransform: "uppercase",
        letterSpacing: "0.08em",
        mr: 0.25,
      }}
    >
      Type
    </Typography>
 
    {TYPE_FILTER_OPTIONS.map((opt) => {
      const count = typeCounts[opt.value] ?? 0;
      const active = typeFilter === opt.value;
      return (
        <Box
          key={opt.value}
          onClick={() => onTypeFilter(opt.value)}
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.4,
            px: 0.85,
            py: 0.2,
            borderRadius: "20px",
            cursor: "pointer",
            border: `1px solid ${active ? opt.color : "rgba(0,0,0,0.1)"}`,
            bgcolor: active ? alpha(opt.color, 0.1) : "transparent",
            transition: "all 0.15s",
            "&:hover": {
              bgcolor: alpha(opt.color, 0.08),
              borderColor: opt.color,
            },
          }}
        >
          <Typography
            sx={{
              fontSize: "0.6rem",
              fontWeight: active ? 800 : 500,
              color: active ? opt.color : T.faint,
              fontFamily: T.poppins,
            }}
          >
            {opt.label}
          </Typography>
          {/* count bubble (skip "all" — it's implied by total) */}
          {opt.value !== "all" && (
            <Box
              sx={{
                minWidth: 14,
                height: 14,
                borderRadius: "7px",
                bgcolor: active ? opt.color : "rgba(0,0,0,0.07)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Typography
                sx={{
                  fontSize: "0.5rem",
                  fontWeight: 800,
                  color: active ? "#fff" : T.faint,
                  fontFamily: T.poppins,
                  lineHeight: 1,
                }}
              >
                {count}
              </Typography>
            </Box>
          )}
        </Box>
      );
    })}
  </Box>
);

// ─── Column Header ─────────────────────────────────────────────────────────────
const ColHeader = ({ icon: Icon, label, color = T.accent, children }) => (
  <Box
    sx={{
      display: "flex",
      alignItems: "center",
      gap: 0.75,
      px: 1.5,
      py: 1,
      borderBottom: `1px solid ${T.divider}`,
      bgcolor: "rgba(0,0,0,0.02)",
      flexShrink: 0,
    }}
  >
    <Icon sx={{ fontSize: 13, color }} />
    <Typography
      sx={{
        fontSize: "0.65rem",
        fontWeight: 800,
        color,
        fontFamily: T.poppins,
        textTransform: "uppercase",
        letterSpacing: "0.07em",
        flex: 1,
      }}
    >
      {label}
    </Typography>
    {children}
  </Box>
);

// ─── Records List (Column 2) ───────────────────────────────────────────────────
const RecordsList = ({
  employeeNumber,
  type,          // the tab's native type ("leave" | "sc" | "cto")
  unit,
  refreshKey,
  year,
  month,
  onApproved,
  standalone,
  onStatusChange,
  approverNameLookup = {},
  onCountChange,
}) => {
  const [data, setData] = useState({ earnings: [], balances: [] });
  const [loading, setLoading] = useState(false);
 
  // ── NEW: type filter (independent of the tab) ──
  const [typeFilter, setTypeFilter] = useState("all");
 
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [rejectDialog, setRejectDialog] = useState({
    open: false,
    record: null,
  });
  const [voidDialog, setVoidDialog] = useState({
    open: false,
    record: null,
  });
  const [voidError, setVoidError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const { isPeriodLockedForPayroll } = usePayrollPeriodLock();

  const isRecordPayrollLocked = useCallback(
    (record) => {
      const emp = record?.employee_number ?? record?.employeeNumber ?? employeeNumber;
      const py = record?.period_year ?? year;
      const pm = record?.period_month ?? month;
      return isPeriodLockedForPayroll(emp, py, pm);
    },
    [employeeNumber, year, month, isPeriodLockedForPayroll],
  );

 
  // ── fetch: all three or just one type ────────────────────────────────────
  const fetchEarnings = useCallback(async (opts) => {
    if (!employeeNumber) return;
    const silent = opts?.silent === true;
    if (!silent) setLoading(true);
    try {
      const token = localStorage.getItem("token");
      const h = { headers: { Authorization: `Bearer ${token}` } };
      const qs = `?year=${year}&month=${month}`;
 
      // Always fetch all three so type-counts stay accurate regardless of filter
      const [leaveRes, scRes, ctoRes, periodAuditRes] = await Promise.allSettled([
        axios.get(`${API_BASE_URL}/api/earnings/leave/${employeeNumber}${qs}`, h),
        axios.get(`${API_BASE_URL}/api/earnings/sc/${employeeNumber}${qs}`, h),
        axios.get(`${API_BASE_URL}/api/earnings/cto/${employeeNumber}${qs}`, h),
        axios.get(
          `${API_BASE_URL}/api/earnings/period-audit-for-records/${employeeNumber}${qs}`,
          h,
        ),
      ]);
 
      const tag = (rows, t) =>
        (rows || []).map((r) => ({ ...r, _earningType: t }));

      const leaveTagged = tag(
        leaveRes.status === "fulfilled" ? leaveRes.value.data?.earnings : [],
        "leave",
      );
      const mergedHalfDayDecisionIds = new Set(
        leaveTagged
          .filter((e) => e && e._halfDayPolicyRecord && e._decisionLogId != null)
          .map((e) => Number(e._decisionLogId))
          .filter((n) => Number.isFinite(n)),
      );

      const ealRows =
        periodAuditRes.status === "fulfilled" &&
        Array.isArray(periodAuditRes.value.data)
          ? periodAuditRes.value.data
          : [];
      const snapshotEarnings = ealRows
        .map((row) =>
          mapEalRowToSynthetic(row, year, month, mergedHalfDayDecisionIds),
        )
        .filter(Boolean);
 
      const scList = scRes.status === "fulfilled" ? scRes.value.data?.earnings || [] : [];
      const ctoList = ctoRes.status === "fulfilled" ? ctoRes.value.data?.earnings || [] : [];
      // SC/CTO ledger deductions: audit_log + transaction_table only (not earnings_audit_log / this grid).

      const allEarnings = [
        ...leaveTagged,
        ...tag([...scList], "sc"),
        ...tag([...ctoList], "cto"),
        ...snapshotEarnings,
      ];
 
      setData({ earnings: allEarnings, balances: [] });
    } catch {
      setData({ earnings: [], balances: [] });
    } finally {
      if (!silent) setLoading(false);
    }
  }, [employeeNumber, year, month]);
 
  useEffect(() => {
    fetchEarnings({ silent: false });
  }, [fetchEarnings, employeeNumber, year, month]);
 
  useEffect(() => {
    if (refreshKey === 0) return;
    if (!employeeNumber) return;
    fetchEarnings({ silent: true });
  }, [fetchEarnings, refreshKey, employeeNumber]);
 
  // Reset to page 1 when any filter or key data changes
  useEffect(() => { setPage(1); }, [typeFilter, statusFilter, employeeNumber, year, month]);
 
  // ── sorting ───────────────────────────────────────────────────────────────
  const sortedEarnings = useMemo(
    () =>
      [...data.earnings].sort((a, b) => {
        const bd = new Date(b.created_at || b.approved_at || 0).getTime();
        const ad = new Date(a.created_at || a.approved_at || 0).getTime();
        if (bd !== ad) return bd - ad;
        const aid = Number(a._auditRowId);
        const bid = Number(b._auditRowId);
        if (Number.isFinite(aid) && Number.isFinite(bid) && aid !== bid) return bid - aid;
        return toNum(b.id) - toNum(a.id);
      }),
    [data.earnings],
  );
 
  useEffect(() => {
    onCountChange?.(sortedEarnings.length);
  }, [sortedEarnings.length, onCountChange]);

  // ── counts for the type filter bar ───────────────────────────────────────
  const typeCounts = useMemo(() => {
    const counts = {
      all: sortedEarnings.length,
      leave: 0,
      sc: 0,
      cto: 0,
      audit_tardiness: 0,
      audit_half_day: 0,
    };
    sortedEarnings.forEach((e) => {
      const t = e._earningType;
      if (t in counts) counts[t]++;
    });
    return counts;
  }, [sortedEarnings]);
 
  // ── apply type filter ─────────────────────────────────────────────────────
  const typeFiltered = useMemo(
    () =>
      typeFilter === "all"
        ? sortedEarnings
        : sortedEarnings.filter((e) => e._earningType === typeFilter),
    [sortedEarnings, typeFilter],
  );
 
  // ── status counts (scoped to current type filter) ─────────────────────────
  const statusCounts = useMemo(() => {
    const counts = { all: typeFiltered.length, pending: 0, approved: 0, rejected: 0, voided: 0 };
    typeFiltered.forEach((e) => {
      const s = normalizeEarnStatusForFilter(e);
      if (s in counts) counts[s]++;
    });
    return counts;
  }, [typeFiltered]);
 
  // ── apply status filter ───────────────────────────────────────────────────
  const filteredEarnings = useMemo(
    () =>
      statusFilter === "all"
        ? typeFiltered
        : typeFiltered.filter(
            (e) => normalizeEarnStatusForFilter(e) === statusFilter,
          ),
    [typeFiltered, statusFilter],
  );
 
  const totalPages  = Math.max(1, Math.ceil(filteredEarnings.length / pageSize));
  const clampedPage = Math.min(page, totalPages);
  const pagedEarnings = filteredEarnings.slice(
    (clampedPage - 1) * pageSize,
    clampedPage * pageSize,
  );
 
  // ── approve / reject ──────────────────────────────────────────────────────
  const handleApprove = async (record) => {
    if (record._halfDayPolicyRecord || record.entry_type === "HALF_DAY_POLICY") {
      return;
    }
    if (record._earningsAuditSnapshot) return;
    if (isPendingScCtoLedgerDeductionRow(record)) return;
    const stableId = earningPositiveId(record);
    if (stableId == null) return;
    setActionLoading(true);
    try {
      const token = localStorage.getItem("token");
      const recordType = record._earningType || type;
      await axios.patch(
        `${API_BASE_URL}/api/earnings/${recordType}/${stableId}/approve`,
        {},
        { headers: { Authorization: `Bearer ${token}` } },
      );
      await fetchEarnings();
      if (onApproved) onApproved();
      if (onStatusChange) onStatusChange();
    } catch {}
    setActionLoading(false);
  };
 
  const handleReject = async (reason) => {
    if (
      rejectDialog.record?._halfDayPolicyRecord ||
      rejectDialog.record?.entry_type === "HALF_DAY_POLICY"
    ) {
      setRejectDialog({ open: false, record: null });
      return;
    }
    if (rejectDialog.record?._earningsAuditSnapshot) {
      setRejectDialog({ open: false, record: null });
      return;
    }
    const stableId = earningPositiveId(rejectDialog.record);
    if (stableId == null) {
      setRejectDialog({ open: false, record: null });
      return;
    }
    setActionLoading(true);
    try {
      const token = localStorage.getItem("token");
      const recordType = rejectDialog.record._earningType || type;
      await axios.patch(
        `${API_BASE_URL}/api/earnings/${recordType}/${stableId}/reject`,
        { reason },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setRejectDialog({ open: false, record: null });
      await fetchEarnings();
      if (onApproved) onApproved();
      if (onStatusChange) onStatusChange();
    } catch {}
    setActionLoading(false);
  };

  const handleVoid = async (reason) => {
    const stableId = earningPositiveId(voidDialog.record);
    if (stableId == null) {
      setVoidDialog({ open: false, record: null });
      return;
    }
    if (!reason) {
      setVoidError("Enter a reason for voiding.");
      return;
    }
    setActionLoading(true);
    setVoidError("");
    try {
      const token = localStorage.getItem("token");
      const recordType = voidDialog.record._earningType || type;
      // The server checks the payroll lock, used credits and commutation, and keeps the reason.
      await axios.delete(`${API_BASE_URL}/api/earnings/${recordType}/${stableId}`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { reason },
      });
      setVoidDialog({ open: false, record: null });
      await fetchEarnings();
      if (onApproved) onApproved();
      if (onStatusChange) onStatusChange();
    } catch (e) {
      setVoidError(e?.response?.data?.error || "Could not void this earning.");
    }
    setActionLoading(false);
  };

  // ── early-out when no employee selected ──────────────────────────────────
  if (!employeeNumber) {
    if (standalone)
      return (
        <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
          <ColHeader icon={HistoryIcon} label="Earnings Records" />
        </Box>
      );
    return null;
  }
 
  const pendingCount = statusCounts.pending;
 
  const content = (
    <>
      {loading ? (
        <Box sx={{ py: 3, textAlign: "center" }}>
          <CircularProgress size={18} sx={{ color: T.accent }} />
        </Box>
      ) : filteredEarnings.length === 0 ? (
        <Box
          sx={{
            py: 2.5,
            textAlign: "center",
            bgcolor: "rgba(0,0,0,0.03)",
            borderRadius: 2,
            border: "1px dashed rgba(0,0,0,0.12)",
          }}
        >
          <Typography
            sx={{ fontSize: "0.73rem", color: T.faint, fontFamily: T.poppins }}
          >
            {statusFilter === "all"
              ? `No ${typeFilter === "all" ? "" : typeFilter.toUpperCase() + " "}earnings for ${monthName(month)} ${year}`
              : `No ${statusFilter} ${typeFilter === "all" ? "" : typeFilter.toUpperCase() + " "}earnings`}
          </Typography>
        </Box>
      ) : (
        pagedEarnings.map((record) => (
          <EarningRow
            key={`${record._earningType}-${record.id}`}
            record={record}
            unit={unit}
            type={record._earningType || type}
            onApprove={handleApprove}
            onReject={(r) => setRejectDialog({ open: true, record: r })}
            onVoid={(r) => {
              if (isRecordPayrollLocked(r)) return;
              setVoidError("");
              setVoidDialog({ open: true, record: r });
            }}
            approverNameLookup={approverNameLookup}
            payrollLocked={isRecordPayrollLocked(record)}
          />
        ))
      )}
      <RejectDialog
        open={rejectDialog.open}
        onClose={() => setRejectDialog({ open: false, record: null })}
        onConfirm={handleReject}
        loading={actionLoading}
      />
      <VoidDialog
        open={voidDialog.open}
        onClose={() => setVoidDialog({ open: false, record: null })}
        onConfirm={handleVoid}
        loading={actionLoading}
        record={voidDialog.record}
        error={voidError}
      />
    </>
  );
 
  if (standalone)
    return (
      <Box sx={{ display: "flex", flexDirection: "column", height: "100%" }}>
        {/* ── Column header ── */}
        <ColHeader icon={HistoryIcon} label="Earnings Records">
          {pendingCount > 0 && (
            <Chip
              size="small"
              label={`${pendingCount} pending`}
              sx={{
                height: 16,
                fontSize: "0.56rem",
                fontWeight: 700,
                bgcolor: "rgba(0,0,0,0.06)",
                color: "#7a4a00",
                border: "1px solid rgba(0,0,0,0.1)",
              }}
            />
          )}
          <IconButton
            size="small"
            onClick={fetchEarnings}
            disabled={loading}
            sx={{ p: 0.25 }}
          >
            <RefreshIcon
              sx={{ fontSize: 13, color: loading ? T.faint : T.accent }}
            />
          </IconButton>
        </ColHeader>
 
        {/* ── NEW: Type filter bar ── */}
        <TypeFilterBar
          typeFilter={typeFilter}
          onTypeFilter={(v) => { setTypeFilter(v); setStatusFilter("all"); }}
          typeCounts={typeCounts}
        />
 
        {/* ── Existing: Status filter bar ── */}
        <StatusFilterBar
          statusFilter={statusFilter}
          onStatusFilter={(v) => setStatusFilter(v)}
          counts={statusCounts}
        />
 
        {/* ── Scrollable records list ── */}
        <Box
          sx={{
            flex: 1,
            overflowY: "auto",
            px: 1.5,
            pt: 1.25,
            pb: 1,
            "&::-webkit-scrollbar": { width: 3 },
            "&::-webkit-scrollbar-thumb": {
              bgcolor: "rgba(0,0,0,0.1)",
              borderRadius: 2,
            },
          }}
        >
          {content}
        </Box>
 
        {/* ── Pagination ── */}
        <PaginationControls
          page={clampedPage}
          totalPages={totalPages}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          totalCount={sortedEarnings.length}
          filteredCount={filteredEarnings.length}
        />
      </Box>
    );
 
  return <Box sx={{ mt: 1 }}>{content}</Box>;
};

// ─── Compact Input Grid ────────────────────────────────────────────────────────

export { RecordsList, DeptBadge, EmpCatBadge };