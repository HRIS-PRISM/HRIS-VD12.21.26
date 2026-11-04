import React, { useEffect, useState, useCallback, useMemo } from "react";
import axios from "axios";
import API_BASE_URL from "../../../apiConfig";
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  CircularProgress,
  Alert,
  Button,
  Chip,
  Tooltip,
  Snackbar,
  Portal,
  Checkbox,
  IconButton,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputAdornment,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Autocomplete,
  Radio,
  RadioGroup,
  FormControlLabel,
  ToggleButton,
  ToggleButtonGroup,
  TablePagination,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import {
  Refresh as RefreshIcon,
  InfoOutlined as InfoOutlinedIcon,
  Payment as PaymentIcon,
  ExpandMore as ExpandMoreIcon,
  ViewStream as AbstractTabIcon,
  Search as SearchIcon,
  FilterAltOff as FilterAltOffIcon,
  Download as DownloadIcon,
  Block as BlockIcon,
} from "@mui/icons-material";
import {
  payrollAuthHeaders,
  filterRecordsForRegularPayroll,
  postRegularPayrollSubmission,
} from "../../../utils/regularPayrollFromAttendance";
import {
  getPayrollPeriodBounds,
  registryContributionDays,
  fetchOverallAttendanceRow,
} from "./SalaryShortfallRegistry";
import { aggregateAttendanceResultsForAbstract, isAttendanceRowVoided } from "./aggregateAttendanceResultsForAbstract";
import AbstractVoidDialog from "./AbstractVoidDialog";

/** Leave codes (not SC/CTO/salary) charged by an employee row's active entries — what Void can roll back. */

const NOT_LEAVE_CODES = ["SC", "CTO", "NONE", "SALARY", "SALARY_DEDUCTION", "ABSENCE", "ABSENT", "TARDINESS", "HALF_DAY", "UNPAID", "—"];
const voidableLeaveCodes = (sourceRows) =>
  [...new Set(
    (sourceRows || [])
      // Only entries where leave credits were actually used (salary-charged rows carry labels
      // like "TARDINESS" in leave_used, which are not leave types).
      .filter((r) => !isAttendanceRowVoided(r) && Number(r.leave_hours_used) > 0)
      .map((r) => String(r.leave_used || "").trim().toUpperCase())
      .filter((c) => c && !NOT_LEAVE_CODES.includes(c)),
  )].sort();
/**
 * Salary deductions on the row that can be voided on their own (no credits behind them):
 * manual shortfall entries and half-days charged to salary. Returned as source keys.
 */
const voidableSalaryIds = (sourceRows) =>
  [...new Set(
    (sourceRows || [])
      .filter((r) => !isAttendanceRowVoided(r) && Number(r.unpaid_hours) > 0 && !(Number(r.leave_hours_used) > 0))
      .map((r) => String(r.source_key || "").trim())
      .filter((k) => /^(MANUAL_LSS|HALF_DAY_DDL):\d+$/.test(k)),
  )];
/** SC / CTO charged by the row's active entries — voided through their own rollback. */
const voidableScCtoCodes = (sourceRows) =>
  ["SC", "CTO"].filter((code) =>
    (sourceRows || []).some(
      (r) => !isAttendanceRowVoided(r) && String(r.leave_used || "").trim().toUpperCase() === code,
    ),
  );
import usePayrollRealtimeRefresh from "../../../hooks/usePayrollRealtimeRefresh";
import { downloadAbstractFormExcel } from "../../../utils/abstractTemplateExport";
import { fetchOfficialTimesBatch } from "../../../utils/fetchOfficialTimesBatch";
import { buildAbstractDateLines, formatOfficialTime, stripNonAcademic, summarizeAbstractRemarks } from "../../../utils/abstractExportText";
import { excelExporterName } from "../../../utils/styledExcelExport";
import { getUserInfo } from "../../../utils/auth";

const WH = 8;

// Decimal hours -> "7hrs 28mins" (rounded to the nearest minute, same as the payroll split).
const fmtHM = (h) => {
  const total = Math.round(Math.abs(Number(h) || 0) * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  if (!hh && !mm) return "0hrs";
  return `${hh ? `${hh}hr${hh === 1 ? "" : "s"}` : ""}${hh && mm ? " " : ""}${mm ? `${mm}min${mm === 1 ? "" : "s"}` : ""}`;
};

const MONTH_ABBR = [
  "Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec",
];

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
  salaryBg: "rgba(109,35,35,0.035)",
  salaryText: "#6d2323",
  salaryBorder: "rgba(109,35,35,0.10)",
  salaryChipBg: "rgba(109,35,35,0.08)",
  salaryChipColor: "#6d2323",
  salaryChipBorder: "rgba(109,35,35,0.22)",
  coveredBg: "rgba(46,125,50,0.04)",
  coveredText: "#1e4d20",
  coveredBorder: "rgba(46,125,50,0.10)",
  coveredChipBg: "rgba(46,125,50,0.08)",
  coveredChipColor: "#1e4d20",
  coveredChipBorder: "rgba(46,125,50,0.28)",
  // ── Manual "Add to Abstract" rows — distinct blue tint ──
  manualBg: "rgba(21,101,192,0.045)",
  manualText: "#0d47a1",
  manualBorder: "rgba(21,101,192,0.14)",
  manualChipBg: "rgba(21,101,192,0.09)",
  manualChipColor: "#0d47a1",
  manualChipBorder: "rgba(21,101,192,0.26)",
  sentChipBg: "rgba(21,101,192,0.08)",
  sentChipColor: "#1565c0",
  sentChipBorder: "rgba(21,101,192,0.22)",
  payrollDoneBg: "rgba(46,125,50,0.08)",
  payrollDoneColor: "#1b5e20",
  payrollDoneBorder: "rgba(27,94,32,0.25)",
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function fmtCreatedAt(v) {
  if (v == null || v === "") return "—";
  let s = String(v);
  if (s.includes("T")) s = s.replace("T", " ").slice(0, 19);
  else if (s.length > 19) s = s.slice(0, 19);
  return s.trim() || "—";
}

function displayDaysFromMerged(row) {
  const deduct = toNum(row.unpaidHours) > 0;
  const h = deduct ? toNum(row.unpaidHours) : toNum(row.paidHoursTotal);
  return `${(h / WH).toFixed(3)}d`;
}

/** Card summary status (colour + words) for an Abstract employee row. */
function abstractStatusMeta(row, isManual) {
  if (row.allVoided) return { label: "Voided", color: "#9e9e9e" };
  if (isManual) return { label: "Manually staged", color: "#1565c0" };
  const s = String(row.resultStatus || "").toUpperCase();
  if (s === "FULLY_COVERED") return { label: "Fully covered", color: "#1e6b22" };
  if (s === "PARTIAL" || s === "PARTIALLY_COVERED") return { label: "Partially covered", color: "#9a6700" };
  if (s === "UNPAID") return { label: "Salary deduction", color: "#b3261e" };
  if (s === "MULTIPLE") return { label: "Mixed coverage", color: "#9a6700" };
  return { label: String(row.resultStatus || "—").replace(/_/g, " "), color: "#6b6b6b" };
}

/**
 * Per balance (VL, SL, SC, CTO, …) used by a row's active entries: the events' original hours, how
 * many the balance covered, and what was left unpaid. Events no balance touched go under code null
 * ("Not covered"), so the originals add up to the row's total. Covered balances first, largest first.
 */
function leaveHoursByCode(sourceRows) {
  const byCode = new Map();
  for (const r of sourceRows || []) {
    if (isAttendanceRowVoided(r)) continue;
    const raw = String(r.leave_used || "").trim().toUpperCase();
    const isBalance = raw && (raw === "SC" || raw === "CTO" || !NOT_LEAVE_CODES.includes(raw));
    const code = isBalance || toNum(r.leave_hours_used) > 0 ? raw || null : null;
    const g = byCode.get(code) || { code, orig: 0, h: 0, unpaid: 0 };
    g.orig += toNum(r.original_hours);
    g.h += toNum(r.leave_hours_used);
    g.unpaid += toNum(r.unpaid_hours);
    byCode.set(code, g);
  }
  return [...byCode.values()].sort(
    (a, b) => (a.code === null) - (b.code === null) || b.h - a.h || String(a.code).localeCompare(String(b.code)),
  );
}

const LEAVE_CARD_NAMES = { VL: "Vacation Leave", SL: "Sick Leave", SC: "Service Credit", CTO: "Compensatory Time Off" };

/**
 * Plain-language line for a source event, built from its data instead of the stored system remark
 * (which carries policy names and reference numbers), e.g. "Absence covered by Service Credit".
 */
function friendlyEventNote(ar) {
  const type = String(ar.source_type || "").trim().toUpperCase();
  const halfDay = type === "HALF_DAY" || /half[- ]?day/i.test(String(ar.remarks || ""));
  const what = type === "TARDINESS" || type === "UNDERTIME" ? "Late / undertime hours" : halfDay ? "Half-day absence" : "Absence";
  const code = String(ar.leave_used || "").trim().toUpperCase();
  const isBalance = code && (code === "SC" || code === "CTO" || !NOT_LEAVE_CODES.includes(code));
  const balance = LEAVE_CARD_NAMES[code] || code;
  const covered = toNum(ar.leave_hours_used);
  const unpaid = toNum(ar.unpaid_hours);
  const d = (h) => `${(h / WH).toFixed(3)} day${h === WH ? "" : "s"}`;
  if (isAttendanceRowVoided(ar)) return `${what} — cancelled, not counted`;
  if (covered > 0 && unpaid > 0) return `${what} — ${d(covered)} covered by ${balance}, ${d(unpaid)} deducted from salary`;
  if (covered > 0 && isBalance) return `${what} covered by ${balance}`;
  if (unpaid > 0) return `${what} — not covered by leave, deducted from salary`;
  return what;
}

/** ABSENT → Absent, TARDINESS → Tardiness, HALF_DAY → Half day. */
function prettySourceType(t) {
  const s = String(t || "").trim();
  if (!s) return "—";
  const w = s.replace(/_/g, " ").toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

function displayDaysRawAttendanceRow(r) {
  const deduct = toNum(r.unpaid_hours) > 0;
  const h = deduct ? toNum(r.unpaid_hours) : toNum(r.paid_hours);
  return `${(h / WH).toFixed(3)}d`;
}

function normalizePayrollDate(d) {
  if (d == null || d === "") return "";
  const s = String(d).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return s.trim();
  const [, y, mo, day] = m;
  return `${y}-${String(parseInt(mo, 10)).padStart(2, "0")}-${String(parseInt(day, 10)).padStart(2, "0")}`;
}

function employeeNumberKeyVariants(emp) {
  const t = String(emp ?? "").trim();
  if (!t) return [];
  const out = new Set([t]);
  const n = Number(t);
  if (Number.isFinite(n)) out.add(String(n));
  const noLeading = t.replace(/^0+/, "");
  if (noLeading && noLeading !== t) out.add(noLeading);
  if (noLeading && Number.isFinite(Number(noLeading))) out.add(String(Number(noLeading)));
  return [...out];
}

function buildPayrollExistingPeriodKeySet(data) {
  const set = new Set();
  const list = Array.isArray(data) ? data : [];
  for (const item of list) {
    if (!item) continue;
    const sd = normalizePayrollDate(item.startDate);
    const ed = normalizePayrollDate(item.endDate);
    if (!sd || !ed) continue;
    for (const ek of employeeNumberKeyVariants(item.employeeNumber)) {
      set.add(`${ek}|${sd}|${ed}`);
    }
  }
  return set;
}

function abstractRowHasPayrollForPeriod(row, filterYear, filterMonth, payrollKeySet) {
  const b = getPayrollPeriodBounds(row, filterYear, filterMonth);
  if (!b) return false;
  const sd = normalizePayrollDate(b.startDate);
  const ed = normalizePayrollDate(b.endDate);
  if (!sd || !ed) return false;
  for (const ek of employeeNumberKeyVariants(row.employeeNumber)) {
    if (payrollKeySet.has(`${ek}|${sd}|${ed}`)) return true;
  }
  return false;
}

// Best-effort extraction of a row's period year/month, tolerant of whatever
// shape the row was staged with (explicit periodYear/periodMonth, plain
// year/month, or only a human-readable "period" label like "Jun 2026").
function getRowPeriodYearMonth(row) {
  if (!row) return { y: null, m: null };
  if (row.periodYear != null && row.periodMonth != null) {
    return { y: Number(row.periodYear), m: Number(row.periodMonth) };
  }
  if (row.year != null && row.month != null) {
    return { y: Number(row.year), m: Number(row.month) };
  }
  const s = String(row.period ?? "");
  const yearMatch = s.match(/(20\d{2}|19\d{2})/);
  const y = yearMatch ? Number(yearMatch[1]) : null;
  let m = null;
  for (let i = 0; i < MONTH_ABBR.length; i++) {
    if (s.toLowerCase().includes(MONTH_ABBR[i].toLowerCase())) {
      m = i + 1;
      break;
    }
  }
  return { y, m };
}

// ─── Main component ───────────────────────────────────────────────────────────

const ABSTRACT_BATCH_KEY = "hris.abstractExcelYearBatch.v1";
const ABSTRACT_PREPARED_BY_KEY = "hris.abstractPreparedBy.v1";
const DEFAULT_PREPARED_TITLE = "In-Charge, Attendance Section";

function defaultPreparedName() {
  try {
    const saved = JSON.parse(localStorage.getItem(ABSTRACT_PREPARED_BY_KEY) || "null");
    if (saved?.name) return String(saved.name);
  } catch {
    /* ignore */
  }
  const info = getUserInfo() || {};
  const fromParts = [info.firstName, info.middleName, info.lastName, info.nameExtension]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ");
  return fromParts || excelExporterName(info) || "";
}

function defaultPreparedTitle() {
  try {
    const saved = JSON.parse(localStorage.getItem(ABSTRACT_PREPARED_BY_KEY) || "null");
    if (saved?.title) return String(saved.title);
  } catch {
    /* ignore */
  }
  return DEFAULT_PREPARED_TITLE;
}

function readAbstractYearBatches() {
  try {
    if (typeof localStorage === "undefined") return {};
    const parsed = JSON.parse(localStorage.getItem(ABSTRACT_BATCH_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAbstractYearBatch(year, batch) {
  if (typeof localStorage === "undefined") return;
  const all = readAbstractYearBatches();
  all[String(year)] = batch;
  localStorage.setItem(ABSTRACT_BATCH_KEY, JSON.stringify(all));
}

function mergeAbstractYearBatch(year, exportMonth, payloads) {
  const y = Number(year);
  const current = Math.min(Math.max(Number(exportMonth) || 1, 1), 12);
  const touched = payloads
    .filter((item) => Number(item.year) === y)
    .map((item) => Math.min(Math.max(Number(item.month) || current, 1), 12));
  const minTouched = Math.min(current, ...touched);
  const maxTouched = Math.max(current, ...touched);
  const all = readAbstractYearBatches();
  let batch = all[String(y)];
  if (!batch || typeof batch !== "object") {
    batch = { startMonth: minTouched, throughMonth: maxTouched, months: {} };
  } else {
    batch.startMonth = Math.min(Number(batch.startMonth) || minTouched, minTouched);
    batch.throughMonth = Math.max(Number(batch.throughMonth) || maxTouched, maxTouched);
    batch.months = batch.months && typeof batch.months === "object" ? batch.months : {};
  }
  payloads.forEach((item) => {
    if (Number(item.year) !== y) return;
    batch.months[String(item.month)] = item;
  });
  writeAbstractYearBatch(y, batch);
  const months = [];
  for (let month = batch.startMonth; month <= batch.throughMonth; month += 1) {
    months.push(batch.months[String(month)] || { year: y, month, employees: [] });
  }
  return months;
}

/** Employee numbers compare without spaces or leading zeros ("020134507" = "20134507"). */
function normEmpNo(v) {
  const t = String(v ?? "").trim();
  return t.replace(/^0+(?=\d)/, "") || t;
}

/**
 * Departments (Department Table), who is assigned where (Department Assignment),
 * employment categories (Employment Category setup) and who is in each one.
 */
async function loadExportDirectory() {
  const [tableRes, assignRes, typeRes, catRes] = await Promise.allSettled([
    axios.get(`${API_BASE_URL}/api/department-table`, payrollAuthHeaders()),
    axios.get(`${API_BASE_URL}/api/department-assignment`, payrollAuthHeaders()),
    axios.get(`${API_BASE_URL}/EmploymentCategoryRoutes/employment-type-config`, payrollAuthHeaders()),
    axios.get(`${API_BASE_URL}/EmploymentCategoryRoutes/employment-category`, payrollAuthHeaders()),
  ]);
  const ok = (r) => (r.status === "fulfilled" ? r.value.data : null);
  const departments = (Array.isArray(ok(tableRes)) ? ok(tableRes) : [])
    .filter((d) => d.code)
    .map((d) => ({ value: String(d.code).trim().toUpperCase(), code: String(d.code).trim(), description: String(d.description || "").trim() }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const deptByEmp = {};
  (Array.isArray(ok(assignRes)) ? ok(assignRes) : []).forEach((a) => {
    if (!a.employeeNumber || !a.code) return;
    const k = normEmpNo(a.employeeNumber);
    (deptByEmp[k] ||= new Set()).add(String(a.code).trim().toUpperCase());
  });
  const typeData = ok(typeRes);
  const flat = Array.isArray(typeData?.flat) ? typeData.flat : Array.isArray(typeData) ? typeData : [];
  const categories = flat
    // The "<Group> | All" entry is an umbrella over its subs, so only the subs are selectable.
    .filter((t) => t.id != null && Number(t.isActive ?? 1) !== 0 && !/^all$/i.test(String(t.typeName || "").trim()))
    .map((t) => ({
      value: String(t.id),
      label: [t.parentGroup, t.typeName].filter(Boolean).join(" | "),
      typeName: String(t.typeName || "").trim(),
      parentGroup: String(t.parentGroup || "").trim(),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const catByEmp = {};
  (Array.isArray(ok(catRes)) ? ok(catRes) : []).forEach((c) => {
    if (!c.employeeNumber || c.employmentCategory == null) return;
    catByEmp[normEmpNo(c.employeeNumber)] = String(c.employmentCategory);
  });
  const failed = [tableRes, assignRes, typeRes, catRes].some((r) => r.status !== "fulfilled");
  return { loaded: true, failed, departments, deptByEmp, categories, catByEmp };
}

function rowMatchesExportPeriod(row, year, month) {
  const y = Number(year);
  const m = Number(month);
  if (!y || !m) return true;
  const period = getRowPeriodYearMonth(row);
  return Number(period.y || y) === y && Number(period.m || m) === m;
}

export function Abstract({
  employee,
  year,
  month,
  manualRows = [],
}) {
  const [sentToPayrollKeys, setSentToPayrollKeys] = useState(() => new Set());
  const [selectedPayrollKeys, setSelectedPayrollKeys] = useState(() => new Set());
  const [submittingPayroll, setSubmittingPayroll] = useState(false);
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });
  const [auditExpandedKeys, setAuditExpandedKeys] = useState(() => new Set());
  const [payrollExistingPeriodKeys, setPayrollExistingPeriodKeys] = useState(() => new Set());
  const [refreshingKeys, setRefreshingKeys] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [preparedName, setPreparedName] = useState("");
  const [preparedTitle, setPreparedTitle] = useState(DEFAULT_PREPARED_TITLE);
  const [exportBy, setExportBy] = useState("department");
  const [exportSelection, setExportSelection] = useState("");
  const [exportDirectory, setExportDirectory] = useState({ loaded: false, failed: false, departments: [], deptByEmp: {}, categories: [], catByEmp: {} });
  const [exportScope, setExportScope] = useState("deductions");
  const [exportCategories, setExportCategories] = useState([]);
  const [exportDraft, setExportDraft] = useState(null);
  const [buildingPreview, setBuildingPreview] = useState(false);

  // ── Filter state: search by employee # / name, plus optional year & month ──
  // These are independent of the `employee`/`year`/`month` props passed down
  // from the parent — they let the abstract show ALL staged records (across
  // every employee/period ever added this session) and narrow that view down
  // on demand, rather than being locked to whatever was last selected upstream.
  const [searchQuery, setSearchQuery] = useState("");
  const [filterYear, setFilterYear] = useState("all");
  const [filterMonth, setFilterMonth] = useState("all");

  // ── Fetch persisted attendance_result records from database ──
  const [fetchedRows, setFetchedRows] = useState([]);
  /** Row being voided (opens AbstractVoidDialog) and a counter to reload rows after a void. */
  const [voidTarget, setVoidTarget] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loadingFetch, setLoadingFetch] = useState(false);

  useEffect(() => {
    setSentToPayrollKeys(new Set());
    setSelectedPayrollKeys(new Set());
    setAuditExpandedKeys(new Set());
  }, [employee?.employeeNumber, year, month]);

  // Fetch attendance_result records from database for the selected period
  useEffect(() => {
    if (!year || !month) {
      setFetchedRows([]);
      return;
    }

    const fetchAttendanceResultsFromDB = async () => {
      setLoadingFetch(true);
      try {
        const url = API_BASE_URL.includes('/api')
          ? `${API_BASE_URL}/attendance-result`
          : `${API_BASE_URL}/api/attendance-result`;
        const { data } = await axios.get(url, {
          params: { year: String(year), month: String(month) },
          ...payrollAuthHeaders(),
        });
        setFetchedRows(data.rows || []);
      } catch (err) {
        console.error("Failed to fetch attendance_result rows:", err);
        setFetchedRows([]);
      } finally {
        setLoadingFetch(false);
      }
    };

    fetchAttendanceResultsFromDB();
  }, [year, month, reloadKey]);

  const fetchPayrollExistingPeriodKeys = useCallback(async () => {
    setRefreshingKeys(true);
    try {
      const { data } = await axios.get(
        `${API_BASE_URL}/PayrollRoute/payroll-with-remittance`,
        payrollAuthHeaders(),
      );
      setPayrollExistingPeriodKeys(buildPayrollExistingPeriodKeySet(data));
    } catch {
      setPayrollExistingPeriodKeys(new Set());
    } finally {
      setRefreshingKeys(false);
    }
  }, []);

  usePayrollRealtimeRefresh(fetchPayrollExistingPeriodKeys);

  useEffect(() => {
    fetchPayrollExistingPeriodKeys();
  }, [fetchPayrollExistingPeriodKeys]);

  const toggleAuditExpand = useCallback((summaryKey) => {
    setAuditExpandedKeys((prev) => {
      const n = new Set(prev);
      if (n.has(summaryKey)) n.delete(summaryKey);
      else n.add(summaryKey);
      return n;
    });
  }, []);

  const filterSummary = useMemo(() => {
    const m = Math.min(Math.max(parseInt(month, 10) || 1, 1), 12);
    const mo = MONTH_ABBR[m - 1] || "";
    const y = year != null && year !== "" ? String(year) : "—";
    const empPart = employee?.employeeNumber
      ? `Employee #${employee.employeeNumber}`
      : "All employees";
    return `${mo} ${y} · ${empPart}`;
  }, [employee?.employeeNumber, year, month]);

  // Combine fetched attendance_result rows with manually added rows
  // Fetched rows are transformed/aggregated to match the structure of manualRows
  const allAbstractRows = useMemo(() => {
    const aggregated = aggregateAttendanceResultsForAbstract(fetchedRows, year, month);
    
    // Create a Set of keys from manualRows to avoid duplicates
    const manualKeys = new Set(manualRows.map(r => r.key));
    
    // Add aggregated rows that aren't already in manualRows
    const combined = [...manualRows];
    for (const row of aggregated) {
      if (!manualKeys.has(row.key)) {
        combined.push(row);
      }
    }
    
    return combined;
  }, [fetchedRows, manualRows, year, month]);

  // which fetches real attendance_result data (or stages a zero-deduction placeholder) and
  // passes the result down as `manualRows`. Abstract.js now also auto-fetches persisted
  // attendance_result rows on mount/period-change and merges them with manual rows.
  //
  // Combined rows include both manually added (this session) and database-persisted records.
  // The filter bar below (search / year / month) narrows that full set down;
  // leaving all three filters at their defaults shows everything staged so far.
  const hasActiveFilter = searchQuery.trim() !== "" || filterYear !== "all" || filterMonth !== "all";

  const displayRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q && filterYear === "all" && filterMonth === "all") return allAbstractRows;
    return allAbstractRows.filter((r) => {
      if (q) {
        const empStr = String(r.employeeNumber ?? "").toLowerCase();
        const nameStr = String(r.name ?? "").toLowerCase();
        if (!empStr.includes(q) && !nameStr.includes(q)) return false;
      }
      if (filterYear !== "all" || filterMonth !== "all") {
        const { y, m } = getRowPeriodYearMonth(r);
        if (filterYear !== "all" && String(y ?? "") !== String(filterYear)) return false;
        if (filterMonth !== "all" && String(m ?? "") !== String(filterMonth)) return false;
      }
      return true;
    });
  }, [allAbstractRows, searchQuery, filterYear, filterMonth]);

  // Distinct years present across every staged row, so the year dropdown only
  // ever offers choices that actually exist (plus whatever period the parent
  // currently has selected, so it's always available even before rows for it exist).
  const availableYears = useMemo(() => {
    const set = new Set();
    allAbstractRows.forEach((r) => {
      const { y } = getRowPeriodYearMonth(r);
      if (y) set.add(y);
    });
    if (year != null && year !== "") set.add(Number(year));
    return [...set].sort((a, b) => b - a);
  }, [allAbstractRows, year]);

  const clearFilters = useCallback(() => {
    setSearchQuery("");
    setFilterYear("all");
    setFilterMonth("all");
  }, []);

  // Effective period used for payroll-bound lookups: respects an active
  // year/month filter, otherwise falls back to whatever the parent selected.
  const effectiveYear = filterYear !== "all" ? filterYear : year;
  const effectiveMonth = filterMonth !== "all" ? filterMonth : month;

  // ── Pagination (display only: filters, Select all, payroll send and export use every filtered row) ──
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  useEffect(() => {
    setPage(0);
  }, [searchQuery, filterYear, filterMonth, year, month, employee?.employeeNumber]);
  useEffect(() => {
    const last = Math.max(0, Math.ceil(displayRows.length / rowsPerPage) - 1);
    if (page > last) setPage(last);
  }, [displayRows.length, rowsPerPage, page]);
  const pagedRows = useMemo(
    () => displayRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [displayRows, page, rowsPerPage],
  );

  const deductionRows = useMemo(() => displayRows.filter((r) => r.isDeduction), [displayRows]);
  const coveredRows   = useMemo(() => displayRows.filter((r) => !r.isDeduction), [displayRows]);
  const isEmpty = allAbstractRows.length === 0;
  const isFilteredEmpty = !isEmpty && displayRows.length === 0;

  const isRowAlreadySent = useCallback(
    (row) => sentToPayrollKeys.has(row.key),
    [sentToPayrollKeys],
  );
  // Works for manual rows too — they carry employeeNumber/periodYear/periodMonth
  // in the same shape getPayrollPeriodBounds() expects, so no special-casing needed.
  const isRowAlreadyInPayrollProcessing = useCallback(
    (row) => abstractRowHasPayrollForPeriod(row, effectiveYear, effectiveMonth, payrollExistingPeriodKeys),
    [payrollExistingPeriodKeys, effectiveYear, effectiveMonth],
  );

  const togglePayrollSelect = useCallback((rowKey) => {
    setSelectedPayrollKeys((prev) => {
      const n = new Set(prev);
      if (n.has(rowKey)) n.delete(rowKey);
      else n.add(rowKey);
      return n;
    });
  }, []);

  const eligiblePayrollRows = useMemo(
    () => displayRows.filter((r) => !isRowAlreadySent(r) && !isRowAlreadyInPayrollProcessing(r)),
    [displayRows, isRowAlreadySent, isRowAlreadyInPayrollProcessing],
  );

  useEffect(() => {
    setSelectedPayrollKeys((prev) => {
      const next = new Set();
      let changed = false;
      for (const k of prev) {
        const row = displayRows.find((r) => r.key === k);
        if (!row) { changed = true; continue; }
        if (isRowAlreadyInPayrollProcessing(row)) { changed = true; continue; }
        next.add(k);
      }
      return changed ? next : prev;
    });
  }, [displayRows, isRowAlreadyInPayrollProcessing]);

  const headerCheckboxState = useMemo(() => {
    const keys = eligiblePayrollRows.map((r) => r.key);
    const n = keys.length;
    const selected = keys.filter((k) => selectedPayrollKeys.has(k)).length;
    return { checked: n > 0 && selected === n, indeterminate: selected > 0 && selected < n };
  }, [eligiblePayrollRows, selectedPayrollKeys]);

  const toggleSelectAllEligible = useCallback(
    (checked) => {
      if (checked) setSelectedPayrollKeys(new Set(eligiblePayrollRows.map((r) => r.key)));
      else setSelectedPayrollKeys(new Set());
    },
    [eligiblePayrollRows],
  );

  const selectAllEligiblePayroll = useCallback(() => {
    setSelectedPayrollKeys(new Set(eligiblePayrollRows.map((r) => r.key)));
  }, [eligiblePayrollRows]);

  const clearPayrollSelection = useCallback(() => setSelectedPayrollKeys(new Set()), []);

  const selectedEligibleCount = useMemo(() => {
    let n = 0;
    for (const key of selectedPayrollKeys) {
      const row = displayRows.find((x) => x.key === key);
      if (row && !isRowAlreadySent(row) && !isRowAlreadyInPayrollProcessing(row)) n += 1;
    }
    return n;
  }, [selectedPayrollKeys, displayRows, isRowAlreadySent, isRowAlreadyInPayrollProcessing]);

  const handleSendToPayroll = useCallback(async () => {
    const picked = displayRows.filter(
      (r) =>
        selectedPayrollKeys.has(r.key) &&
        !isRowAlreadySent(r) &&
        !isRowAlreadyInPayrollProcessing(r),
    );
    if (picked.length === 0) {
      setSnackbar({ open: true, severity: "warning", message: "Select at least one row you have not already sent in this session." });
      return;
    }
    const byPeriod = new Map();
    for (const r of picked) {
      const b = getPayrollPeriodBounds(r, effectiveYear, effectiveMonth);
      if (!b) continue;
      const u = `${b.startDate}|${b.endDate}`;
      const emp = String(r.employeeNumber).trim();
      if (!byPeriod.has(emp)) byPeriod.set(emp, new Set());
      byPeriod.get(emp).add(u);
    }
    setSubmittingPayroll(true);
    try {
      const attendancePayloads = [];
      const missing = [];
      for (const [emp, periodSet] of byPeriod) {
        for (const periodStr of periodSet) {
          const [startDate, endDate] = periodStr.split("|");
          const oar = await fetchOverallAttendanceRow(emp, startDate, endDate, startDate, endDate);
          if (!oar) { missing.push(`${emp} (${startDate} → ${endDate})`); continue; }
          attendancePayloads.push(oar);
        }
      }
      if (missing.length > 0) {
        setSnackbar({ open: true, severity: "error", message: `No overall attendance record for: ${missing.join("; ")}` });
        return;
      }
      const uniquePayload = [];
      const seen = new Set();
      for (const p of attendancePayloads) {
        const k = `${p.personID}|${p.startDate}|${p.endDate}`;
        if (seen.has(k)) continue;
        seen.add(k);
        uniquePayload.push(p);
      }
      // Manual rows carry isDeduction:false, so registryContributionDays() returns 0
      // for them automatically — they simply contribute nothing to `abs` here, which
      // is exactly the "no deduction" behavior we want.
      for (const p of uniquePayload) {
        const emp = String(p.personID).trim();
        let sumAbs = 0;
        let nameFromRegistry = null;
        for (const r of picked) {
          if (String(r.employeeNumber).trim() !== emp) continue;
          const b = getPayrollPeriodBounds(r, effectiveYear, effectiveMonth);
          if (!b || b.startDate !== p.startDate || b.endDate !== p.endDate) continue;
          sumAbs += registryContributionDays(r);
          if (!nameFromRegistry && r.name) nameFromRegistry = r.name;
        }
        if (sumAbs > 0) p.abs = Number(sumAbs.toFixed(6));
        if (nameFromRegistry) p.name = nameFromRegistry;
      }
      const { filteredRecords, invalidRecords } = await filterRecordsForRegularPayroll(uniquePayload, payrollAuthHeaders);
      if (filteredRecords.length === 0) {
        setSnackbar({
          open: true,
          severity: "error",
          message: invalidRecords.length > 0
            ? invalidRecords.map((x) => `${x.employeeNumber}: ${x.reason}`).join("\n")
            : "No eligible employees for regular payroll (check employment category).",
        });
        return;
      }
      if (invalidRecords.length > 0) {
        setSnackbar({ open: true, severity: "warning", message: `Skipped ${invalidRecords.length} employee(s). Submitting ${filteredRecords.length} eligible record(s).` });
      }
      const result = await postRegularPayrollSubmission(filteredRecords, payrollAuthHeaders, { mergeAbsIntoExisting: true });
      if (!result.ok) {
        setSnackbar({ open: true, severity: "error", message: result.message || "Payroll submission failed." });
        return;
      }
      setSentToPayrollKeys((prev) => {
        const n = new Set(prev);
        for (const r of picked) n.add(r.key);
        return n;
      });
      setSnackbar({
        open: true,
        severity: "success",
        message: result.newCount != null ? `Payroll updated (${result.newCount} change(s)).` : "Submitted to payroll processing.",
      });
      setSelectedPayrollKeys(new Set());
    } catch (e) {
      setSnackbar({ open: true, severity: "error", message: e.response?.data?.error || e.message || "Request failed." });
    } finally {
      setSubmittingPayroll(false);
    }
  }, [displayRows, selectedPayrollKeys, isRowAlreadySent, isRowAlreadyInPayrollProcessing, effectiveYear, effectiveMonth]);

  const periodAbstractRows = useMemo(
    () => allAbstractRows.filter((row) => rowMatchesExportPeriod(row, effectiveYear, effectiveMonth)),
    [allAbstractRows, effectiveYear, effectiveMonth],
  );
  const exportPeriodLabel = useMemo(() => {
    const m = Math.min(Math.max(Number(effectiveMonth) || Number(month) || 1, 1), 12);
    const y = effectiveYear || year || "";
    return `${MONTH_ABBR[m - 1]} ${y}`.trim();
  }, [effectiveMonth, effectiveYear, month, year]);

  // Load departments / categories and their members each time the dialog opens.
  useEffect(() => {
    if (!exportDialogOpen) return undefined;
    let alive = true;
    loadExportDirectory()
      .then((dir) => alive && setExportDirectory(dir))
      .catch(() => alive && setExportDirectory((d) => ({ ...d, loaded: true, failed: true })));
    return () => { alive = false; };
  }, [exportDialogOpen]);

  /** True when the row's employee is assigned to that department code / category id. */
  const rowInSelection = useCallback((row, by, value) => {
    const k = normEmpNo(row.employeeNumber);
    if (by === "category") return exportDirectory.catByEmp[k] === value;
    return Boolean(exportDirectory.deptByEmp[k]?.has(value));
  }, [exportDirectory]);

  const exportDepartmentOptions = useMemo(
    () => exportDirectory.departments.map((d) => ({
      value: d.value,
      label: d.description ? `${d.code} — ${d.description}` : d.code,
      header: d.description || d.code,
      count: periodAbstractRows.filter((row) => rowInSelection(row, "department", d.value)).length,
    })),
    [exportDirectory, periodAbstractRows, rowInSelection],
  );
  const exportCategoryOptions = useMemo(
    () => exportDirectory.categories.map((c) => ({
      value: c.value,
      label: c.label,
      // Letter header is the sub-category only ("General Administration"), never the "Regular Non-Teaching" group.
      header: c.typeName || c.label,
      count: periodAbstractRows.filter((row) => rowInSelection(row, "category", c.value)).length,
    })),
    [exportDirectory, periodAbstractRows, rowInSelection],
  );
  const exportSelectionOptions = exportBy === "category" ? exportCategoryOptions : exportDepartmentOptions;
  const selectedExportOption = exportSelectionOptions.find((o) => o.value === exportSelection) || null;
  const selectedCategoryOptions = useMemo(
    () => exportCategoryOptions.filter((o) => exportCategories.includes(o.value)),
    [exportCategoryOptions, exportCategories],
  );
  const hasExportSelection = exportBy === "category" ? exportCategories.length > 0 : Boolean(exportSelection);

  const rowsMatchingSelection = useMemo(() => {
    if (exportBy === "category") {
      if (!exportCategories.length) return [];
      return periodAbstractRows.filter((row) => exportCategories.includes(exportDirectory.catByEmp[normEmpNo(row.employeeNumber)]));
    }
    if (!exportSelection) return [];
    return periodAbstractRows.filter((row) => rowInSelection(row, exportBy, exportSelection));
  }, [periodAbstractRows, exportBy, exportSelection, exportCategories, exportDirectory, rowInSelection]);

  /** Letter header for a row: its own sub-category when exporting by category, else the picked department. */
  const exportSubjectFor = useCallback((row) => {
    if (exportBy === "category") {
      const opt = exportCategoryOptions.find((o) => o.value === exportDirectory.catByEmp[normEmpNo(row.employeeNumber)]);
      return String(opt?.header || "").toUpperCase();
    }
    return stripNonAcademic(selectedExportOption?.header).toUpperCase();
  }, [exportBy, exportCategoryOptions, exportDirectory, selectedExportOption]);

  // Any change to what is being exported invalidates the previewed wording.
  useEffect(() => { setExportDraft(null); }, [exportBy, exportSelection, exportCategories, exportScope, exportDialogOpen]);

  const exportPreviewRows = useMemo(() => {
    const rows = exportScope === "deductions"
      ? rowsMatchingSelection.filter((row) => row.isDeduction)
      : rowsMatchingSelection;
    return [...rows].sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }),
    );
  }, [rowsMatchingSelection, exportScope]);

  const openExportDialog = useCallback(() => {
    if (periodAbstractRows.length === 0) {
      setSnackbar({
        open: true,
        severity: "error",
        message: "No employees in this period to export.",
      });
      return;
    }
    setPreparedName(defaultPreparedName());
    setPreparedTitle(defaultPreparedTitle());
    setExportBy("department");
    setExportSelection("");
    setExportCategories([]);
    setExportScope("deductions");
    setExportDialogOpen(true);
  }, [periodAbstractRows]);

  const handleBuildPreview = useCallback(async () => {
    if (!hasExportSelection) {
      setSnackbar({
        open: true,
        severity: "error",
        message: exportBy === "category"
          ? "Tick at least one employment category first."
          : "Select a department first.",
      });
      return;
    }
    const picked = exportPreviewRows;
    if (!picked.length) {
      setSnackbar({
        open: true,
        severity: "error",
        message: exportScope === "deductions"
          ? "No employees with deductions match that selection."
          : "No employees with records match that selection.",
      });
      return;
    }
    setBuildingPreview(true);
    try {
      const formatSourceDate = (value) => {
        const match = String(value || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (!match) return "";
        return `${Number(match[2])}/${Number(match[3])}/${match[1]}`;
      };
      // Real absent dates come from the saved DTR summary (overall_attendance_record.absentDates).
      const dtrAbsentDays = new Map(); // employeeNumber → Map("year-month" → [day, ...])
      await Promise.all(
        [...new Set(picked.map((row) => {
          const p = getRowPeriodYearMonth(row);
          return `${p.y || Number(year)}-${p.m || Number(month)}`;
        }))].map(async (key) => {
          const [y, m] = key.split("-").map(Number);
          if (!y || !m) return;
          const pad = (n) => String(n).padStart(2, "0");
          try {
            const res = await axios.get(
              `${API_BASE_URL}/attendance/api/overall_attendance_record/bulk`,
              {
                ...payrollAuthHeaders(),
                params: { startDate: `${y}-${pad(m)}-01`, endDate: `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}` },
              },
            );
            (Array.isArray(res.data?.data) ? res.data.data : []).forEach((rec) => {
              const emp = String(rec.personID ?? rec.employeeNumber ?? "").trim();
              if (!emp) return;
              if (!dtrAbsentDays.has(emp)) dtrAbsentDays.set(emp, new Map());
              const perMonth = dtrAbsentDays.get(emp);
              const days = perMonth.get(`${y}-${m}`) || [];
              (String(rec.absentDates || "").match(/\d{4}-\d{2}-\d{2}/g) || []).forEach((iso) => {
                const [yy, mm, dd] = iso.split("-").map(Number);
                if (yy === y && mm === m && !days.includes(dd)) days.push(dd);
              });
              perMonth.set(`${y}-${m}`, days.sort((a, b) => a - b));
            });
          } catch {
            /* no DTR dates available: fall back to the saved entries */
          }
        }),
      );
      // Wording for the "Inclusive dates of ABS / UND / Leave w/o pay" column: one line per employee.
      const inclusiveDates = (row, WH = 8) => {
        const sources = Array.isArray(row.abstractSourceRows) ? row.abstractSourceRows : [];
        // Specific dates, one line per month; the Excel puts each line on its own row.
        const realDays = dtrAbsentDays.get(String(row.employeeNumber).trim());
        const dateLines = buildAbstractDateLines(
          sources,
          realDays ? (y, m) => realDays.get(`${y}-${m}`) : null,
        );
        if (dateLines.length) return dateLines.join("\n");
        const remarks = [...new Set(
          sources
            .map((source) => String(source.remarks || "").trim())
            .filter((text) => text && text !== "—"),
        )];
        if (remarks.length) return summarizeAbstractRemarks(remarks, WH).join("; ");
        const dates = [...new Set(sources.map((source) => formatSourceDate(source.result_date)).filter(Boolean))];
        if (dates.length) return dates.join("; ");
        const tip = String(row.abstractRemarksTooltip || row.abstractRemarksShort || "").trim();
        return tip && tip !== "—" ? tip : "";
      };
      // The abstract always uses the standard 8-hour day; the official schedule only decides
      // how much is deducted (done in the backend), never how the abstract converts it.
      const splitHours = (hours, WH = 8) => {
        const minutes = Math.round(toNum(hours) * 60);
        const dayMinutes = WH * 60;
        return {
          dd: Math.floor(minutes / dayMinutes),
          hh: Math.floor((minutes % dayMinutes) / 60),
          mm: minutes % 60,
        };
      };
      const periodOf = (row) => {
        const p = getRowPeriodYearMonth(row);
        return { y: p.y || Number(year), m: p.m || Number(month) };
      };

      const officialTimeByMonth = new Map();
      await Promise.all(
        [...new Set(picked.map((row) => {
          const p = periodOf(row);
          return `${p.y}-${p.m}`;
        }))].map(async (key) => {
          const [y, m] = key.split("-").map(Number);
          if (!y || !m) return;
          const last = new Date(y, m, 0).getDate();
          const pad = (n) => String(n).padStart(2, "0");
          const ids = picked
            .filter((row) => {
              const p = periodOf(row);
              return p.y === y && p.m === m;
            })
            .map((row) => row.employeeNumber);
          officialTimeByMonth.set(
            key,
            await fetchOfficialTimesBatch(ids, `${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(last)}`, payrollAuthHeaders),
          );
        }),
      );

      setExportDraft(picked.map((row) => {
        const p = periodOf(row);
        const subject = exportSubjectFor(row);
        return {
          key: row.key,
          year: p.y,
          month: p.m,
          name: row.name || "",
          employeeNumber: row.employeeNumber,
          subject,
          dates: inclusiveDates(row),
          autoDates: inclusiveDates(row),
          officialTime: formatOfficialTime(
            officialTimeByMonth.get(`${p.y}-${p.m}`)?.[String(row.employeeNumber).trim()],
          ),
          // DD/HH/MM = what is deducted from salary, on the 8-hour day. Anything covered by
          // leave credits is worded "offset" in the dates column instead.
          ...splitHours(row.unpaidHours),
        };
      }));
    } catch (err) {
      console.error("Abstract preview failed:", err);
      setSnackbar({ open: true, severity: "error", message: "Failed to build the preview." });
    } finally {
      setBuildingPreview(false);
    }
  }, [hasExportSelection, exportPreviewRows, exportBy, exportScope, exportSubjectFor, year, month]);

  const updateDraftRow = useCallback((key, patch) => {
    setExportDraft((prev) => (prev ? prev.map((item) => (item.key === key ? { ...item, ...patch } : item)) : prev));
  }, []);

  const handleExportExcel = useCallback(async () => {
    if (!exportDraft?.length) return;
    const preparedBy = {
      name: String(preparedName || "").trim() || defaultPreparedName(),
      title: String(preparedTitle || "").trim() || DEFAULT_PREPARED_TITLE,
    };
    if (!preparedBy.name) {
      setSnackbar({ open: true, severity: "error", message: "Enter who prepared this abstract." });
      return;
    }
    setExportingExcel(true);
    try {
      try {
        localStorage.setItem(ABSTRACT_PREPARED_BY_KEY, JSON.stringify(preparedBy));
      } catch {
        /* ignore */
      }
      const formName = (name) => {
        const text = String(name || "").trim();
        if (!text || text === "—") return "";
        const comma = text.indexOf(",");
        if (comma < 0) return text.toUpperCase();
        return `${text.slice(0, comma).toUpperCase()},${text.slice(comma + 1)}`;
      };

      // Everything selected goes into this one workbook; each employee carries
      // their own sub-category as the page header.
      const byMonth = new Map();
      exportDraft.forEach((item) => {
        const key = `${item.year}-${item.month}`;
        if (!byMonth.has(key)) byMonth.set(key, { year: item.year, month: item.month, employees: [] });
        byMonth.get(key).employees.push({
          name: formName(item.name),
          dates: item.dates,
          officialTime: item.officialTime,
          department: item.subject,
          subject: item.subject,
          dd: item.dd,
          hh: item.hh,
          mm: item.mm,
        });
      });

      const currentMonths = [...byMonth.values()].sort((a, b) => a.year - b.year || a.month - b.month);
      const start = currentMonths[0];
      const end = currentMonths[currentMonths.length - 1];
      const fileLabel = start.month === end.month
        ? `${MONTH_ABBR[(end.month || 1) - 1]} ${end.year}`
        : `${MONTH_ABBR[(start.month || 1) - 1]}-${MONTH_ABBR[(end.month || 1) - 1]} ${end.year}`;
      const subjects = [...new Set(exportDraft.map((item) => item.subject).filter(Boolean))];
      const safeSubject = subjects.join(", ").replace(/[\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
      await downloadAbstractFormExcel({
        filename: `Non Teaching ABSTRACT ${fileLabel} - ${safeSubject}.xlsx`,
        months: currentMonths,
        preparedBy,
      });
      setExportDialogOpen(false);
    } catch (err) {
      console.error("Abstract Excel export failed:", err);
      setSnackbar({ open: true, severity: "error", message: "Failed to generate Excel export." });
    } finally {
      setExportingExcel(false);
    }
  }, [exportDraft, preparedName, preparedTitle]);
  // 15 cols: checkbox + audit + 13 data cols

  const filterInputSx = {
    fontFamily: T.poppins,
    "& .MuiOutlinedInput-root": {
      fontSize: "0.75rem",
      fontFamily: T.poppins,
      bgcolor: "#fff",
      borderRadius: "8px",
      "& fieldset": { borderColor: T.accentBorder },
      "&:hover fieldset": { borderColor: T.accentMid },
      "&.Mui-focused fieldset": { borderColor: T.accent },
    },
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", fontFamily: T.poppins, bgcolor: "#fff" }}>

      {/* ── Header: title + summary numbers ── */}
      <Box
        sx={{
          px: 2.5, py: 1.75, flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: "wrap",
          borderBottom: `1px solid ${T.divider}`,
          background: "linear-gradient(180deg, rgba(109,35,35,0.035) 0%, #fff 100%)",
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 0 }}>
          <Box sx={{ width: 38, height: 38, borderRadius: "10px", bgcolor: T.accent, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, boxShadow: `0 4px 12px ${alpha(T.accent, 0.25)}` }}>
            <AbstractTabIcon sx={{ fontSize: 20 }} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: "1rem", fontWeight: 800, color: T.text, fontFamily: T.poppins, lineHeight: 1.2 }}>
              Abstract
            </Typography>
            <Typography sx={{ fontSize: "0.72rem", color: T.faint, fontFamily: T.poppins }}>
              Attendance results for {filterSummary} — review, then send to payroll
            </Typography>
          </Box>
        </Box>

        <Box sx={{ display: "flex", alignItems: "stretch", gap: 1 }}>
          {loadingFetch ? (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.5 }}>
              <CircularProgress size={16} sx={{ color: T.accent }} />
              <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontFamily: T.poppins }}>Loading…</Typography>
            </Box>
          ) : (
            [
              { label: "Records", value: hasActiveFilter ? `${displayRows.length}/${allAbstractRows.length}` : displayRows.length, color: T.text },
              { label: "Deductions", value: deductionRows.length, color: T.accent },
              { label: "Covered", value: coveredRows.length, color: "#1e6b22" },
            ].map((s) => (
              <Box key={s.label} sx={{ minWidth: 84, px: 1.5, py: 0.75, borderRadius: "10px", border: `1px solid ${T.divider}`, bgcolor: "#fff" }}>
                <Typography sx={{ fontSize: "1.05rem", fontWeight: 800, color: s.color, fontFamily: T.poppins, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>
                  {s.value}
                </Typography>
                <Typography sx={{ fontSize: "0.6rem", fontWeight: 700, color: T.faint, fontFamily: T.poppins, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                  {s.label}
                </Typography>
              </Box>
            ))
          )}
        </Box>
      </Box>

      {/* ── One bar: filters (left) + actions (right) ── */}
      <Box
        sx={{
          px: 2.5, py: 1.25, flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap",
          borderBottom: `1px solid ${T.divider}`,
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", flex: "1 1 420px", minWidth: 0 }}>
          <TextField
            size="small"
            placeholder="Search employee # or name…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            disabled={allAbstractRows.length === 0}
            sx={{ ...filterInputSx, minWidth: 200, flex: "1 1 220px", maxWidth: 320 }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ fontSize: 16, color: T.faint }} />
                </InputAdornment>
              ),
            }}
          />
          <FormControl size="small" sx={{ ...filterInputSx, minWidth: 110 }} disabled={allAbstractRows.length === 0}>
            <Select value={filterYear} onChange={(e) => setFilterYear(e.target.value)} displayEmpty sx={{ borderRadius: "8px" }}>
              <MenuItem value="all">All years</MenuItem>
              {availableYears.map((y) => (
                <MenuItem key={y} value={String(y)}>{y}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ ...filterInputSx, minWidth: 120 }} disabled={allAbstractRows.length === 0}>
            <Select value={filterMonth} onChange={(e) => setFilterMonth(e.target.value)} displayEmpty sx={{ borderRadius: "8px" }}>
              <MenuItem value="all">All months</MenuItem>
              {MONTH_ABBR.map((mo, idx) => (
                <MenuItem key={mo} value={String(idx + 1)}>{mo}</MenuItem>
              ))}
            </Select>
          </FormControl>
          {hasActiveFilter && (
            <Tooltip title="Reset filters">
              <IconButton
                size="small"
                onClick={clearFilters}
                sx={{ border: `1px solid ${T.divider}`, borderRadius: "8px", color: T.muted, "&:hover": { color: T.accent, borderColor: T.accentBorder, bgcolor: T.accentFaint } }}
              >
                <FilterAltOffIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>

        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
          <Tooltip title="Refresh payroll status">
            <span>
              <IconButton
                size="small"
                onClick={() => { fetchPayrollExistingPeriodKeys(); }}
                disabled={refreshingKeys}
                sx={{ border: `1px solid ${T.divider}`, borderRadius: "8px", color: T.muted, "&:hover": { color: T.accent, borderColor: T.accentBorder, bgcolor: T.accentFaint } }}
              >
                {refreshingKeys ? <CircularProgress size={14} sx={{ color: T.accent }} /> : <RefreshIcon sx={{ fontSize: 16 }} />}
              </IconButton>
            </span>
          </Tooltip>

          <Tooltip title={periodAbstractRows.length === 0 ? "No employees in this period to export" : "Export this month by department or employment category"}>
            <span>
              <Button
                size="small"
                variant="outlined"
                startIcon={exportingExcel ? <CircularProgress size={11} sx={{ color: T.accent }} /> : <DownloadIcon sx={{ fontSize: 15 }} />}
                onClick={openExportDialog}
                disabled={exportingExcel || periodAbstractRows.length === 0}
                sx={{
                  fontSize: "0.74rem", fontWeight: 700, textTransform: "none", fontFamily: T.poppins,
                  color: T.accent, borderColor: alpha(T.accent, 0.35), borderRadius: "8px", px: 1.5, py: 0.55, bgcolor: "#fff",
                  "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent },
                }}
              >
                Excel
              </Button>
            </span>
          </Tooltip>

          {displayRows.length > 0 && (
            <Button
              size="small"
              variant="contained"
              startIcon={submittingPayroll ? <CircularProgress size={11} sx={{ color: "#fff" }} /> : <PaymentIcon sx={{ fontSize: 15 }} />}
              onClick={handleSendToPayroll}
              disabled={submittingPayroll || selectedEligibleCount === 0}
              sx={{
                fontSize: "0.74rem", fontWeight: 700, textTransform: "none", fontFamily: T.poppins,
                bgcolor: T.accent, borderRadius: "8px", px: 1.75, py: 0.6, boxShadow: `0 2px 8px ${alpha(T.accent, 0.25)}`,
                "&:hover": { bgcolor: T.accentDark, boxShadow: `0 4px 12px ${alpha(T.accent, 0.3)}` },
                "&.Mui-disabled": { bgcolor: alpha(T.accent, 0.3), color: "#fff", boxShadow: "none" },
              }}
            >
              {submittingPayroll ? "Submitting…" : `Send to payroll${selectedEligibleCount ? ` (${selectedEligibleCount})` : ""}`}
            </Button>
          )}
        </Box>
      </Box>

      {/* ── Empty states ── */}
      {isEmpty && !loadingFetch && (
        <Box sx={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", px: 3, py: 6 }}>
          <Box sx={{ width: 64, height: 64, borderRadius: "50%", bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "center", mb: 1.5 }}>
            <InfoOutlinedIcon sx={{ fontSize: 30, color: alpha(T.accent, 0.4) }} />
          </Box>
          <Typography sx={{ fontSize: "0.92rem", fontWeight: 700, color: T.muted, fontFamily: T.poppins, mb: 0.5 }}>
            No attendance results for {filterSummary}
          </Typography>
          <Typography sx={{ fontSize: "0.76rem", color: T.faint, fontFamily: T.poppins, maxWidth: 460, lineHeight: 1.55 }}>
            Records show up here automatically once they are created. Use the Salary Shortfall tab for the full merged registry.
          </Typography>
        </Box>
      )}

      {isFilteredEmpty && (
        <Box sx={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", px: 3, py: 6 }}>
          <Typography sx={{ fontSize: "0.9rem", fontWeight: 700, color: T.muted, fontFamily: T.poppins, mb: 0.5 }}>
            No records match your search or filters
          </Typography>
          <Typography sx={{ fontSize: "0.76rem", color: T.faint, fontFamily: T.poppins, mb: 1.5 }}>
            {allAbstractRows.length} record{allAbstractRows.length === 1 ? "" : "s"} in total.
          </Typography>
          <Button size="small" onClick={clearFilters} startIcon={<FilterAltOffIcon sx={{ fontSize: 15 }} />} sx={{ fontFamily: T.poppins, textTransform: "none", fontWeight: 700, color: T.accent }}>
            Reset filters
          </Button>
        </Box>
      )}

      {/* ── Employee cards ── */}
      {displayRows.length > 0 && (
        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", bgcolor: "#faf8f8" }}>
          {/* Selection row + legend */}
          <Box sx={{ px: 2.5, py: 1, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1.5, flexWrap: "wrap", borderBottom: `1px solid ${T.divider}`, bgcolor: "#fff" }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <Tooltip title="Select all eligible rows">
                <span>
                  <Checkbox
                    size="small"
                    checked={headerCheckboxState.checked}
                    indeterminate={headerCheckboxState.indeterminate}
                    onChange={(e) => toggleSelectAllEligible(e.target.checked)}
                    disabled={eligiblePayrollRows.length === 0}
                    sx={{ p: 0.25, color: alpha(T.accent, 0.4), "&.Mui-checked": { color: T.accent }, "&.MuiCheckbox-indeterminate": { color: T.accent }, "&.Mui-disabled": { color: "rgba(0,0,0,0.2)" } }}
                  />
                </span>
              </Tooltip>
              <Typography sx={{ fontSize: "0.74rem", color: T.muted, fontFamily: T.poppins }}>
                {selectedPayrollKeys.size > 0
                  ? <><Box component="span" sx={{ fontWeight: 700, color: T.accent }}>{selectedPayrollKeys.size} selected</Box> of {eligiblePayrollRows.length} eligible</>
                  : `Select all eligible · ${eligiblePayrollRows.length} of ${displayRows.length}`}
              </Typography>
              {selectedPayrollKeys.size > 0 && selectedPayrollKeys.size < eligiblePayrollRows.length && (
                <Button size="small" onClick={selectAllEligiblePayroll} sx={{ minWidth: 0, px: 1, py: 0.1, fontSize: "0.7rem", fontWeight: 700, textTransform: "none", fontFamily: T.poppins, color: T.accent, "&:hover": { bgcolor: T.accentFaint } }}>
                  Select all
                </Button>
              )}
              {selectedPayrollKeys.size > 0 && (
                <Button size="small" onClick={clearPayrollSelection} sx={{ minWidth: 0, px: 1, py: 0.1, fontSize: "0.7rem", fontWeight: 700, textTransform: "none", fontFamily: T.poppins, color: T.muted, "&:hover": { color: T.accent, bgcolor: T.accentFaint } }}>
                  Clear
                </Button>
              )}
            </Box>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
              {[
                { color: T.accent, label: "Salary deduction" },
                { color: "#2e7d32", label: "Covered by leave" },
                { color: "#1565c0", label: "Manually added" },
              ].map(({ color, label }) => (
                <Box key={label} sx={{ display: "flex", alignItems: "center", gap: 0.55 }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: "2px", bgcolor: color, flexShrink: 0 }} />
                  <Typography sx={{ fontSize: "0.66rem", color: T.muted, fontFamily: T.poppins, fontWeight: 600 }}>{label}</Typography>
                </Box>
              ))}
            </Box>
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 1, px: 2.5, py: 1.5 }}>
            {pagedRows.map((merged) => {
              const rowKey    = merged.key;
              const isDed     = merged.isDeduction;
              const isManual  = !!merged.isManual;
              const sent      = sentToPayrollKeys.has(rowKey);
              const payrollDone = isRowAlreadyInPayrollProcessing(merged);
              const open      = auditExpandedKeys.has(rowKey);
              const sourceRows = Array.isArray(merged.abstractSourceRows) ? merged.abstractSourceRows : [];
              const origH   = toNum(merged.originalHours);
              const leaveH  = toNum(merged.leaveHoursUsed);
              const unpaidH = toNum(merged.unpaidHours);
              const status  = abstractStatusMeta(merged, isManual);
              const edgeColor = merged.allVoided ? "#bdbdbd" : isManual ? "#1565c0" : isDed ? T.accent : "#2e7d32";
              const bigColor = merged.allVoided ? T.faint : isManual ? "#0d47a1" : isDed ? T.accent : "#1e6b22";
              const initials = String(merged.name || "?").replace(/[^A-Za-z ,]/g, "").split(/[ ,]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

              const voidCodes = voidableLeaveCodes(sourceRows);
              const voidScCtoCodes = voidableScCtoCodes(sourceRows);
              const voidSalaryIds = voidableSalaryIds(sourceRows);
              const hasCreditVoid = voidCodes.length > 0 || voidScCtoCodes.length > 0;
              const voidReason = isManual
                ? "Manually staged row — nothing to void."
                : !hasCreditVoid && voidSalaryIds.length === 0
                  ? "No active leave, SC, CTO or salary deductions to void."
                  : hasCreditVoid && payrollDone
                    ? "This month is already in Payroll Processing, so it cannot be voided. Remove it there first."
                    : !hasCreditVoid && payrollDone
                      ? "This month is already in Payroll Processing, so the salary deduction cannot be voided. Remove it there first."
                      : "";

              // Original (total) · one card per balance used (its original vs covered) · Status
              const metrics = [{ key: "orig", label: "Original · total", h: origH, color: T.text }];
              const typeCards = leaveHoursByCode(sourceRows);
              const statusCard = merged.allVoided
                ? { text: "Voided", color: "#9e9e9e" }
                : unpaidH > 0
                  ? { text: leaveH > 0 ? "Partially unpaid" : "Unpaid", color: "#b3261e" }
                  : { text: "Fully paid", color: "#1e6b22" };
              const leaveChips = merged.leaveCode && merged.leaveCode !== "—"
                ? String(merged.leaveCode).split(",").map((c) => c.trim()).filter(Boolean)
                : [];
              const evHead = { fontFamily: T.poppins, fontSize: "0.6rem", fontWeight: 700, color: `${T.faint} !important`, bgcolor: "transparent !important", letterSpacing: "0.07em", textTransform: "uppercase", py: 0.75, borderBottom: `1px solid ${T.divider}` };
              const evCell = { fontFamily: T.poppins, fontSize: "0.78rem", color: T.text, py: 0.9, borderBottom: `1px solid ${T.divider}` };

              return (
                <Box
                  key={rowKey}
                  sx={{
                    position: "relative", flexShrink: 0, overflow: "hidden",
                    border: `1px solid ${open ? alpha(edgeColor, 0.35) : T.divider}`, borderRadius: "12px", bgcolor: "#fff",
                    boxShadow: open ? `0 6px 18px -8px ${alpha(edgeColor, 0.35)}` : "0 1px 2px rgba(0,0,0,0.04)",
                    opacity: merged.allVoided ? 0.7 : 1, transition: "box-shadow 0.15s ease, border-color 0.15s ease",
                    "&::before": { content: '""', position: "absolute", left: 0, top: 0, bottom: 0, width: 4, bgcolor: edgeColor },
                  }}
                >
                  {/* Summary */}
                  <Box
                    role="button"
                    tabIndex={0}
                    aria-expanded={open}
                    onClick={() => toggleAuditExpand(rowKey)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleAuditExpand(rowKey); } }}
                    sx={{ display: "flex", alignItems: "center", gap: 1.5, pl: 2.25, pr: 1.5, py: 1.25, cursor: "pointer", "&:hover": { bgcolor: "rgba(0,0,0,0.012)" }, "&:focus-visible": { outline: `2px solid ${T.accent}`, outlineOffset: -2 } }}
                  >
                    <Box onClick={(e) => e.stopPropagation()} sx={{ flexShrink: 0, width: 58, display: "flex", justifyContent: "center" }}>
                      {sent ? (
                        <Tooltip title="Sent to payroll this session.">
                          <Chip label="✓ Sent" size="small" sx={{ height: 20, fontSize: "0.6rem", fontWeight: 700, bgcolor: T.sentChipBg, color: T.sentChipColor, border: `1px solid ${T.sentChipBorder}`, fontFamily: T.poppins }} />
                        </Tooltip>
                      ) : payrollDone ? (
                        <Tooltip title="Already in Payroll Processing for this period. Remove it there to re-send.">
                          <Chip label="In payroll" size="small" sx={{ height: 20, fontSize: "0.6rem", fontWeight: 700, bgcolor: T.payrollDoneBg, color: T.payrollDoneColor, border: `1px solid ${T.payrollDoneBorder}`, fontFamily: T.poppins }} />
                        </Tooltip>
                      ) : (
                        <Checkbox
                          size="small"
                          checked={selectedPayrollKeys.has(rowKey)}
                          onChange={() => togglePayrollSelect(rowKey)}
                          inputProps={{ "aria-label": `Select ${merged.name || merged.employeeNumber}` }}
                          sx={{ p: 0.25, color: alpha(T.accent, 0.35), "&.Mui-checked": { color: T.accent } }}
                        />
                      )}
                    </Box>

                    <Box sx={{ width: 36, height: 36, borderRadius: "50%", flexShrink: 0, bgcolor: alpha(edgeColor, 0.1), color: edgeColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.74rem", fontWeight: 800, fontFamily: T.poppins }}>
                      {initials}
                    </Box>

                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0 }}>
                        <Typography noWrap sx={{ fontSize: "0.88rem", fontWeight: 700, color: T.text, fontFamily: T.poppins }}>
                          {merged.name ?? "—"}
                        </Typography>
                        {!merged.allVoided && merged.voidedCount > 0 && (
                          <Tooltip title={`${merged.voidedCount} entr${merged.voidedCount === 1 ? "y was" : "ies were"} voided and ${merged.voidedCount === 1 ? "is" : "are"} not counted.`}>
                            <Box component="span" sx={{ px: 0.75, borderRadius: "5px", bgcolor: "rgba(0,0,0,0.06)", fontSize: "0.6rem", fontWeight: 700, color: T.muted, fontFamily: T.poppins, flexShrink: 0 }}>
                              {merged.voidedCount} voided
                            </Box>
                          </Tooltip>
                        )}
                      </Box>
                      <Typography noWrap sx={{ fontSize: "0.7rem", color: T.faint, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums" }}>
                        #{merged.employeeNumber ?? "—"}{merged.period ? ` · ${merged.period}` : ""}{merged.createdAt ? ` · ${fmtCreatedAt(merged.createdAt)}` : ""}
                      </Typography>
                    </Box>

                    {/* Status pills */}
                    <Box sx={{ display: { xs: "none", md: "flex" }, alignItems: "center", gap: 0.75, flexShrink: 0 }}>
                      {leaveChips.map((c) => (
                        <Box key={c} sx={{ px: 1, py: 0.25, borderRadius: "6px", bgcolor: "rgba(0,0,0,0.05)", fontSize: "0.68rem", fontWeight: 800, color: T.text, fontFamily: T.poppins, letterSpacing: "0.03em" }}>
                          {c}
                        </Box>
                      ))}
                      <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5, px: 1.1, py: 0.3, borderRadius: "12px", bgcolor: alpha(status.color, 0.09), border: `1px solid ${alpha(status.color, 0.25)}` }}>
                        <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: status.color }} />
                        <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: status.color, fontFamily: T.poppins, whiteSpace: "nowrap" }}>
                          {status.label}
                        </Typography>
                      </Box>
                      {toNum(merged.borrowedHours) > 0 && (
                        <Tooltip title="Covered by pending credits settlement. Not charged to payroll; settled from the employee's next earnings or converted to leave without pay.">
                          <Box sx={{ display: "inline-flex", alignItems: "center", px: 1.1, py: 0.3, borderRadius: "12px", bgcolor: "#fbefd8", border: "1px solid #efd39b" }}>
                            <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: "#a8680f", fontFamily: T.poppins, whiteSpace: "nowrap" }}>
                              Pending {fmtHM(merged.borrowedHours)}
                            </Typography>
                          </Box>
                        </Tooltip>
                      )}
                    </Box>

                    <Box sx={{ textAlign: "right", minWidth: 78, flexShrink: 0 }}>
                      <Typography sx={{ fontSize: "1.1rem", fontWeight: 800, color: bigColor, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.15 }}>
                        {displayDaysFromMerged(merged)}
                      </Typography>
                      <Typography sx={{ fontSize: "0.6rem", fontWeight: 600, color: T.faint, fontFamily: T.poppins, textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        {merged.allVoided ? "voided" : unpaidH > 0 ? `${fmtHM(unpaidH)} unpaid` : isDed ? "unpaid" : "covered"}
                      </Typography>
                    </Box>

                    <Tooltip title={voidReason || (hasCreditVoid ? "Void — roll back this employee's deductions, earnings, salary deductions and pending credits settlements for the leave, SC or CTO (same as Leave Assignment → Void)." : "Void this salary deduction — it is taken off payroll and the days can be deducted again.")}>
                      <span onClick={(e) => e.stopPropagation()}>
                        <IconButton
                          size="small"
                          disabled={Boolean(voidReason)}
                          aria-label="Void"
                          onClick={() =>
                            setVoidTarget({
                              employeeNumber: merged.employeeNumber,
                              name: merged.name,
                              year: merged.periodYear,
                              leaveCodes: voidCodes,
                              scCtoCodes: voidScCtoCodes,
                              salaryIds: voidSalaryIds,
                              salaryMonth: merged.periodMonth,
                            })
                          }
                          sx={{ color: "#c62828", "&:hover": { bgcolor: "rgba(198,40,40,0.08)" }, "&.Mui-disabled": { color: "rgba(0,0,0,0.18)" } }}
                        >
                          <BlockIcon sx={{ fontSize: 17 }} />
                        </IconButton>
                      </span>
                    </Tooltip>

                    <ExpandMoreIcon sx={{ fontSize: 20, color: T.faint, flexShrink: 0, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.18s ease" }} />
                  </Box>

                  {/* Details */}
                  {open && (
                    <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fcfbfb", pl: { xs: 2.25, md: 9.5 }, pr: 2, pt: 1.5, pb: 1.75 }}>
                      {/* status on small screens (pills are hidden in the summary there) */}
                      <Box sx={{ display: { xs: "flex", md: "none" }, gap: 0.75, mb: 1.25, flexWrap: "wrap" }}>
                        <Typography sx={{ fontSize: "0.72rem", fontWeight: 700, color: status.color, fontFamily: T.poppins }}>{status.label}</Typography>
                        {merged.leaveCode && <Typography sx={{ fontSize: "0.72rem", fontWeight: 700, color: T.text, fontFamily: T.poppins }}>· {merged.leaveCode}</Typography>}
                      </Box>

                      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 1, mb: sourceRows.length ? 1.75 : 0 }}>
                        {metrics.map((m) => (
                          <Box key={m.key} sx={{ px: 1.5, py: 1, borderRadius: "10px", border: `1px solid ${m.covered ? T.coveredBorder : T.divider}`, bgcolor: m.covered ? T.coveredBg : "#fff", minWidth: 0 }}>
                            <Typography noWrap title={m.sub} sx={{ fontSize: "0.6rem", fontWeight: 700, color: m.covered ? T.coveredText : T.faint, fontFamily: T.poppins, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                              {m.label}
                            </Typography>
                            <Typography sx={{ fontSize: "0.95rem", fontWeight: 800, color: m.color, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.3 }}>
                              {(m.h / WH).toFixed(3)}<Box component="span" sx={{ fontSize: "0.68rem", fontWeight: 600, color: T.faint, ml: 0.35 }}>days</Box>
                            </Typography>
                            <Typography sx={{ fontSize: "0.68rem", color: T.muted, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums" }}>
                              {fmtHM(m.h)}
                            </Typography>
                          </Box>
                        ))}
                        {typeCards.map((g) => {
                          const covered = g.code !== null;
                          const tone = covered ? "#1e6b22" : "#b3261e";
                          const cols = covered ? [{ label: "Original", h: g.orig, color: T.text }, { label: "Covered", h: g.h, color: tone }] : [{ label: "Original", h: g.orig, color: tone }];
                          return (
                            <Box key={g.code ?? "none"} sx={{ px: 1.5, py: 1, borderRadius: "10px", border: `1px solid ${alpha(tone, 0.22)}`, bgcolor: alpha(tone, 0.04), minWidth: 0 }}>
                              <Typography noWrap sx={{ fontSize: "0.6rem", fontWeight: 700, color: tone, fontFamily: T.poppins, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                                {covered ? `${g.code}${LEAVE_CARD_NAMES[g.code] ? ` · ${LEAVE_CARD_NAMES[g.code]}` : ""}` : "Not covered by leave"}
                              </Typography>
                              <Box sx={{ display: "flex", gap: 1.5 }}>
                                {cols.map((c) => (
                                  <Box key={c.label} sx={{ minWidth: 0 }}>
                                    <Typography sx={{ fontSize: "0.58rem", fontWeight: 600, color: T.faint, fontFamily: T.poppins, textTransform: "uppercase", letterSpacing: "0.05em", mt: 0.25 }}>{c.label}</Typography>
                                    <Typography sx={{ fontSize: "0.95rem", fontWeight: 800, color: c.color, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
                                      {(c.h / WH).toFixed(3)}<Box component="span" sx={{ fontSize: "0.68rem", fontWeight: 600, color: T.faint, ml: 0.35 }}>days</Box>
                                    </Typography>
                                    <Typography sx={{ fontSize: "0.68rem", color: T.muted, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums" }}>{fmtHM(c.h)}</Typography>
                                  </Box>
                                ))}
                              </Box>
                              {g.unpaid > 0 && (
                                <Typography sx={{ fontSize: "0.66rem", color: "#b3261e", fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", mt: 0.25 }}>
                                  {(g.unpaid / WH).toFixed(3)} days · {fmtHM(g.unpaid)} unpaid
                                </Typography>
                              )}
                            </Box>
                          );
                        })}
                        <Box sx={{ px: 1.5, py: 1, borderRadius: "10px", border: `1px solid ${alpha(statusCard.color, 0.28)}`, bgcolor: alpha(statusCard.color, 0.05), minWidth: 0 }}>
                          <Typography sx={{ fontSize: "0.6rem", fontWeight: 700, color: T.faint, fontFamily: T.poppins, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                            Status
                          </Typography>
                          <Typography sx={{ fontSize: "0.95rem", fontWeight: 800, color: statusCard.color, fontFamily: T.poppins, lineHeight: 1.3 }}>
                            {statusCard.text}
                          </Typography>
                          <Typography sx={{ fontSize: "0.68rem", color: unpaidH > 0 ? "#b3261e" : T.muted, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums" }}>
                            {unpaidH > 0 ? `${(unpaidH / WH).toFixed(3)} days · ${fmtHM(unpaidH)} unpaid` : "No unpaid hours"}
                          </Typography>
                        </Box>
                      </Box>

                      {sourceRows.length > 0 ? (
                        <Box sx={{ borderRadius: "10px", border: `1px solid ${T.divider}`, bgcolor: "#fff", overflow: "hidden" }}>
                          <Typography sx={{ px: 1.5, pt: 1, pb: 0.25, fontSize: "0.64rem", fontWeight: 800, color: T.accent, letterSpacing: "0.07em", textTransform: "uppercase", fontFamily: T.poppins }}>
                            Source events · {sourceRows.length}
                          </Typography>
                          <Table size="small" sx={{ tableLayout: "fixed", "& td:first-of-type, & th:first-of-type": { pl: 1.5 }, "& td:last-of-type, & th:last-of-type": { pr: 1.5 } }}>
                            <TableHead>
                              <TableRow>
                                <TableCell sx={{ ...evHead, width: "26%" }}>Type</TableCell>
                                <TableCell sx={{ ...evHead, width: "24%" }}>Covered by</TableCell>
                                <TableCell sx={{ ...evHead, width: "16%" }}>Date</TableCell>
                                <TableCell sx={{ ...evHead, textAlign: "right" }}>Days</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {sourceRows.map((ar, i) => {
                                const voided = isAttendanceRowVoided(ar);
                                const note = friendlyEventNote(ar);
                                const usedCode = String(ar.leave_used || "").trim().toUpperCase();
                                const usedLabel = !usedCode || usedCode === "—"
                                  ? "—"
                                  : usedCode === "SC" || usedCode === "CTO" || !NOT_LEAVE_CODES.includes(usedCode)
                                    ? LEAVE_CARD_NAMES[usedCode] || usedCode
                                    : "Salary";
                                const cellColor = voided ? T.faint : T.text;
                                return (
                                  <TableRow key={`${rowKey}-ev-${ar.id ?? i}-${i}`} sx={{ "&:last-child td": { borderBottom: "none" }, "&:hover": { bgcolor: "rgba(0,0,0,0.015)" } }}>
                                    <TableCell sx={{ ...evCell, color: cellColor, fontWeight: 600 }}>{prettySourceType(ar.source_type)}</TableCell>
                                    <TableCell sx={{ ...evCell, color: cellColor }}>{usedLabel}</TableCell>
                                    <TableCell sx={{ ...evCell, color: cellColor, fontVariantNumeric: "tabular-nums" }}>{ar.result_date ? String(ar.result_date).slice(0, 10) : "—"}</TableCell>
                                    <TableCell sx={{ ...evCell, textAlign: "right", fontVariantNumeric: "tabular-nums", verticalAlign: "top" }}>
                                      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 0.75 }}>
                                        {voided && (
                                          <Tooltip title={ar.source_state === "missing" ? "Voided — the deduction this entry came from no longer exists." : "Voided — the deduction or earning this entry came from was voided."}>
                                            <Box component="span" sx={{ px: 0.75, borderRadius: "5px", bgcolor: "rgba(0,0,0,0.06)", fontSize: "0.6rem", fontWeight: 700, color: T.muted }}>Voided</Box>
                                          </Tooltip>
                                        )}
                                        <Box component="span" sx={{ textDecoration: voided ? "line-through" : "none", color: cellColor, fontWeight: 700 }}>
                                          {displayDaysRawAttendanceRow(ar).replace(/d$/, "")}
                                        </Box>
                                      </Box>
                                      <Typography sx={{ fontSize: "0.66rem", color: T.faint, fontFamily: T.poppins, mt: 0.25, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                        {note}
                                      </Typography>
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </Box>
                      ) : (
                        <Typography sx={{ fontSize: "0.74rem", color: T.faint, fontFamily: T.poppins }}>
                          Manually staged — no attendance source events.
                        </Typography>
                      )}
                    </Box>
                  )}
                </Box>
              );
            })}
          </Box>

          <TablePagination
            component="div"
            count={displayRows.length}
            page={page}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
            rowsPerPageOptions={[10, 25, 50, 100]}
            labelRowsPerPage="Rows per page:"
            labelDisplayedRows={({ from, to, count }) => `${from}–${to} of ${count} employees`}
            sx={{
              flexShrink: 0, bgcolor: "#fff", borderTop: `1px solid ${T.divider}`,
              "& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows, & .MuiInputBase-root": { fontFamily: T.poppins, fontSize: "0.74rem" },
            }}
          />
        </Box>
      )}

      {/* ── Export filters + prepared by ── */}
      <Dialog
        open={exportDialogOpen}
        onClose={() => { if (!exportingExcel) setExportDialogOpen(false); }}
        maxWidth="md"
        fullWidth
        PaperProps={{ sx: { borderRadius: "14px" } }}
      >
        <DialogTitle
          sx={{
            fontFamily: T.poppins,
            fontWeight: 700,
            fontSize: "0.95rem",
            color: T.accent,
            pb: 0.5,
          }}
        >
          Export Abstract
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: "0.78rem", color: T.muted, fontFamily: T.poppins, mb: 1.5, lineHeight: 1.5 }}>
            {exportPeriodLabel} abstract. Choose one department, or tick any number of employment categories. Everything goes into one file; each page header is the sub-category (e.g. General Administration), without the Regular / Non-Teaching group.
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={exportBy}
            disabled={exportingExcel}
            onChange={(_, next) => {
              if (!next) return;
              setExportBy(next);
              setExportSelection("");
              setExportCategories([]);
            }}
            sx={{
              mb: 1.5,
              "& .MuiToggleButton-root": {
                textTransform: "none",
                fontFamily: T.poppins,
                fontSize: "0.75rem",
                fontWeight: 700,
                px: 1.5,
                color: T.muted,
                borderColor: T.accentBorder,
                "&.Mui-selected": {
                  color: "#fff",
                  bgcolor: T.accent,
                  "&:hover": { bgcolor: T.accentDark },
                },
              },
            }}
          >
            <ToggleButton value="department">Department</ToggleButton>
            <ToggleButton value="category">Employment Category</ToggleButton>
          </ToggleButtonGroup>
          {exportBy === "category" ? (
            <Box sx={{ mb: 1.5 }}>
              <Autocomplete
                multiple
                disableCloseOnSelect
                size="small"
                options={exportCategoryOptions}
                value={selectedCategoryOptions}
                onChange={(_, next) => setExportCategories(next.map((o) => o.value))}
                isOptionEqualToValue={(o, v) => o.value === v.value}
                getOptionLabel={(o) => o?.label || ""}
                loading={!exportDirectory.loaded}
                disabled={exportingExcel}
                renderTags={(tags) => (
                  <Typography sx={{ fontSize: "0.78rem", fontFamily: T.poppins, color: T.text, pl: 0.5 }}>
                    {tags.length} categor{tags.length === 1 ? "y" : "ies"} selected
                  </Typography>
                )}
                renderOption={(props, o, { selected }) => (
                  <li {...props} key={o.value}>
                    <Checkbox size="small" checked={selected} sx={{ p: 0.5, mr: 0.75, color: T.accent, "&.Mui-checked": { color: T.accent } }} />
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, width: "100%" }}>
                      <Typography sx={{ fontSize: "0.8rem", fontFamily: T.poppins, color: o.count ? T.text : T.faint, flex: 1, minWidth: 0 }} noWrap>
                        {o.label}
                      </Typography>
                      <Typography sx={{ fontSize: "0.66rem", fontFamily: T.poppins, fontWeight: 700, color: o.count ? T.accent : T.faint, whiteSpace: "nowrap" }}>
                        {o.count ? `${o.count} with records` : "no records"}
                      </Typography>
                    </Box>
                  </li>
                )}
                noOptionsText={!exportDirectory.loaded ? "Loading..." : "No employment categories set up"}
                renderInput={(params) => (
                  <TextField {...params} label="Employment Categories" placeholder="Tick the categories to include" />
                )}
                sx={filterInputSx}
              />
              <Box sx={{ display: "flex", gap: 1, mt: 0.5 }}>
                <Button
                  size="small"
                  disabled={exportingExcel}
                  onClick={() => setExportCategories(exportCategoryOptions.filter((o) => o.count).map((o) => o.value))}
                  sx={{ textTransform: "none", fontFamily: T.poppins, fontSize: "0.7rem", color: T.accent }}
                >
                  Select all with records
                </Button>
                <Button
                  size="small"
                  disabled={exportingExcel || !exportCategories.length}
                  onClick={() => setExportCategories([])}
                  sx={{ textTransform: "none", fontFamily: T.poppins, fontSize: "0.7rem", color: T.muted }}
                >
                  Clear
                </Button>
              </Box>
            </Box>
          ) : (
          <Autocomplete
            size="small"
            options={exportSelectionOptions}
            value={selectedExportOption}
            onChange={(_, next) => setExportSelection(next?.value || "")}
            isOptionEqualToValue={(o, v) => o.value === v.value}
            getOptionLabel={(o) => o?.label || ""}
            loading={!exportDirectory.loaded}
            disabled={exportingExcel}
            renderOption={(props, o) => (
              <li {...props} key={o.value}>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1, width: "100%" }}>
                  <Typography sx={{ fontSize: "0.8rem", fontFamily: T.poppins, color: o.count ? T.text : T.faint, flex: 1, minWidth: 0 }} noWrap>
                    {o.label}
                  </Typography>
                  <Typography sx={{ fontSize: "0.66rem", fontFamily: T.poppins, fontWeight: 700, color: o.count ? T.accent : T.faint, whiteSpace: "nowrap" }}>
                    {o.count ? `${o.count} with records` : "no records"}
                  </Typography>
                </Box>
              </li>
            )}
            noOptionsText={!exportDirectory.loaded ? "Loading…" : exportBy === "category" ? "No employment categories set up" : "No departments in the Department Table"}
            renderInput={(params) => (
              <TextField
                {...params}
                label={exportBy === "category" ? "Employment Category" : "Department"}
                placeholder={exportBy === "category" ? "Select an employment category" : "Select a department"}
              />
            )}
            sx={{ ...filterInputSx, mb: 1.5 }}
          />
          )}
          <RadioGroup
            value={exportScope}
            onChange={(e) => setExportScope(e.target.value)}
            sx={{ mb: 1.25 }}
          >
            <FormControlLabel
              value="deductions"
              disabled={exportingExcel}
              control={<Radio size="small" sx={{ color: T.accent, "&.Mui-checked": { color: T.accent } }} />}
              label="Only employees with deductions"
              sx={{ "& .MuiFormControlLabel-label": { fontFamily: T.poppins, fontSize: "0.75rem" } }}
            />
            <FormControlLabel
              value="all"
              disabled={exportingExcel}
              control={<Radio size="small" sx={{ color: T.accent, "&.Mui-checked": { color: T.accent } }} />}
              label={`All employees under ${exportBy === "category" ? "the selected categories" : "this department"}`}
              sx={{ "& .MuiFormControlLabel-label": { fontFamily: T.poppins, fontSize: "0.75rem" } }}
            />
          </RadioGroup>
          <Box
            sx={{
              mb: 1.75,
              border: `1px solid ${T.accentBorder}`,
              borderRadius: "10px",
              overflow: "hidden",
            }}
          >
            <Box sx={{ px: 1.5, py: 1, bgcolor: exportPreviewRows.length ? T.accentFaint : "rgba(0,0,0,0.03)" }}>
              <Typography sx={{ fontSize: "0.75rem", fontWeight: 700, color: hasExportSelection && exportPreviewRows.length ? T.accent : T.muted, fontFamily: T.poppins }}>
                {!hasExportSelection
                  ? "Select a department or tick employment categories to see who has records."
                  : exportPreviewRows.length
                    ? `${exportPreviewRows.length} employee${exportPreviewRows.length === 1 ? "" : "s"} with records will be exported.`
                    : "No employees with records match this selection."}
              </Typography>
              {hasExportSelection ? (
                <Typography sx={{ fontSize: "0.68rem", color: T.muted, fontFamily: T.poppins, mt: 0.35 }}>
                  Letter header: {exportBy === "category"
                    ? selectedCategoryOptions.map((o) => o.header.toUpperCase()).join(", ")
                    : stripNonAcademic(selectedExportOption?.header).toUpperCase()}
                  {rowsMatchingSelection.length !== exportPreviewRows.length
                    ? ` · ${rowsMatchingSelection.length} in this ${exportBy === "category" ? "category" : "department"}, ${exportPreviewRows.length} with deductions`
                    : ""}
                </Typography>
              ) : null}
            </Box>
            {exportPreviewRows.length > 0 && (
              <Box sx={{ maxHeight: 180, overflow: "auto" }}>
                {exportPreviewRows.map((row) => (
                  <Box
                    key={row.key}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      px: 1.5,
                      py: 0.7,
                      borderTop: `1px solid ${T.divider}`,
                    }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: T.text, fontFamily: T.poppins, lineHeight: 1.3 }} noWrap>
                        {row.name || "—"}
                      </Typography>
                      <Typography sx={{ fontSize: "0.65rem", color: T.faint, fontFamily: T.poppins }}>
                        #{row.employeeNumber}
                      </Typography>
                    </Box>
                    <Chip
                      size="small"
                      label={row.isDeduction ? "Deduction" : "No deduction"}
                      sx={{
                        height: 20,
                        fontSize: "0.62rem",
                        fontFamily: T.poppins,
                        fontWeight: 700,
                        bgcolor: row.isDeduction ? T.salaryChipBg : T.coveredChipBg,
                        color: row.isDeduction ? T.salaryChipColor : T.coveredChipColor,
                        border: `1px solid ${row.isDeduction ? T.salaryChipBorder : T.coveredChipBorder}`,
                      }}
                    />
                  </Box>
                ))}
              </Box>
            )}
          </Box>
          {exportDraft ? (
            <Box sx={{ mb: 1.75 }}>
              <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontFamily: T.poppins, mb: 0.75, lineHeight: 1.5 }}>
                Preview of the Excel ({exportDraft.length} employee{exportDraft.length === 1 ? "" : "s"}). Click a cell under "Inclusive dates" to edit the wording before downloading.
              </Typography>
              <Box sx={{ border: "1px solid #9e9e9e", bgcolor: "#fff", overflow: "auto", maxHeight: 420 }}>
                {[...new Set(exportDraft.map((item) => item.subject))].map((subject) => {
                  const list = exportDraft.filter((item) => item.subject === subject);
                  const cell = { border: "1px solid #000", px: 0.75, py: 0.4, fontFamily: "Arial, sans-serif", fontSize: "0.72rem", color: "#000", verticalAlign: "top" };
                  const head = { ...cell, fontWeight: 700, textAlign: "center", bgcolor: "#f2f2f2", verticalAlign: "middle" };
                  return (
                    <Box key={subject} sx={{ mb: 1.5, "&:last-of-type": { mb: 0 } }}>
                      <Box sx={{ borderBottom: "1px solid #000", py: 0.5, textAlign: "center", fontFamily: "'Times New Roman', serif", fontWeight: 700, fontSize: "0.85rem", color: "#000", bgcolor: "#fff" }}>
                        {subject || "-"}
                      </Box>
                      <Box component="table" sx={{ width: "100%", minWidth: 640, borderCollapse: "collapse", tableLayout: "fixed" }}>
                        <colgroup>
                          <col style={{ width: 34 }} />
                          <col style={{ width: "24%" }} />
                          <col />
                          <col style={{ width: "15%" }} />
                          <col style={{ width: 34 }} />
                          <col style={{ width: 34 }} />
                          <col style={{ width: 34 }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <Box component="th" sx={head} rowSpan={2}>NO.</Box>
                            <Box component="th" sx={head} rowSpan={2}>NAMES</Box>
                            <Box component="th" sx={head} rowSpan={2}>INCLUSIVE DATES OF ABS/ UND/ LEAVE W/O PAY</Box>
                            <Box component="th" sx={head} rowSpan={2}>OFFICIAL TIME</Box>
                            <Box component="th" sx={head} colSpan={3}>TOTAL</Box>
                          </tr>
                          <tr>
                            <Box component="th" sx={head}>DD</Box>
                            <Box component="th" sx={head}>HH</Box>
                            <Box component="th" sx={head}>MM</Box>
                          </tr>
                        </thead>
                        <tbody>
                          {list.map((item, index) => (
                            <Box component="tr" key={item.key}>
                              <Box component="td" sx={{ ...cell, textAlign: "center" }}>{index + 1}</Box>
                              <Box component="td" sx={{ ...cell, fontWeight: 700 }}>{String(item.name || "").toUpperCase()}</Box>
                              <Box component="td" sx={{ ...cell, p: 0 }}>
                                <Box
                                  component="textarea"
                                  value={item.dates}
                                  rows={Math.max(2, String(item.dates || "").split("\n").length)}
                                  disabled={exportingExcel}
                                  onChange={(e) => updateDraftRow(item.key, { dates: e.target.value })}
                                  sx={{ width: "100%", boxSizing: "border-box", border: "none", outline: "none", resize: "vertical", bgcolor: "transparent", fontFamily: "Arial, sans-serif", fontSize: "0.72rem", color: "#000", px: 0.75, py: 0.4, display: "block", "&:focus": { bgcolor: "#fffde7" } }}
                                />
                                {item.dates !== item.autoDates ? (
                                  <Box
                                    component="button"
                                    type="button"
                                    onClick={() => updateDraftRow(item.key, { dates: item.autoDates })}
                                    sx={{ border: "none", bgcolor: "transparent", color: T.accent, fontSize: "0.62rem", fontFamily: T.poppins, cursor: "pointer", px: 0.75, pb: 0.4, textDecoration: "underline" }}
                                  >
                                    Reset wording
                                  </Box>
                                ) : null}
                              </Box>
                              <Box component="td" sx={cell}>{item.officialTime}</Box>
                              <Box component="td" sx={{ ...cell, textAlign: "center" }}>{item.dd || ""}</Box>
                              <Box component="td" sx={{ ...cell, textAlign: "center" }}>{item.hh || ""}</Box>
                              <Box component="td" sx={{ ...cell, textAlign: "center" }}>{item.mm || ""}</Box>
                            </Box>
                          ))}
                        </tbody>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          ) : null}
          <Typography sx={{ fontSize: "0.78rem", color: T.muted, fontFamily: T.poppins, mb: 1.75, lineHeight: 1.5 }}>
            This name appears under Prepared by on every letter page. It defaults to the admin who is exporting.
          </Typography>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label="Name"
            value={preparedName}
            onChange={(e) => setPreparedName(e.target.value)}
            placeholder="e.g. Maria Angelyca Lumpayao"
            sx={{ ...filterInputSx, mb: 1.5 }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !exportingExcel && exportDraft?.length) handleExportExcel();
            }}
          />
          <TextField
            fullWidth
            size="small"
            label="Position / designation"
            value={preparedTitle}
            onChange={(e) => setPreparedTitle(e.target.value)}
            placeholder={DEFAULT_PREPARED_TITLE}
            sx={filterInputSx}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setExportDialogOpen(false)}
            disabled={exportingExcel}
            sx={{ textTransform: "none", color: T.muted, fontFamily: T.poppins }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={exportDraft ? handleExportExcel : handleBuildPreview}
            disabled={exportingExcel || buildingPreview || (exportDraft ? !String(preparedName || "").trim() : exportPreviewRows.length === 0)}
            sx={{
              textTransform: "none",
              fontFamily: T.poppins,
              fontWeight: 700,
              bgcolor: T.accent,
              boxShadow: "none",
              "&:hover": { bgcolor: T.accentDark, boxShadow: "none" },
              "&.Mui-disabled": { bgcolor: alpha(T.accent, 0.35), color: "#fff" },
            }}
          >
            {exportingExcel || buildingPreview ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : exportDraft ? "Export Excel" : "Preview"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── Snackbar ── */}
      <AbstractVoidDialog
        open={Boolean(voidTarget)}
        target={voidTarget}
        onClose={() => setVoidTarget(null)}
        onDone={() => setReloadKey((k) => k + 1)}
      />

      <Portal>
        <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: "bottom", horizontal: 'right' }}
        sx={{ bottom: { xs: "72px !important", md: "72px !important" } }}
      >
        <Alert
          onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
          severity={snackbar.severity}
          sx={{ width: "100%", fontFamily: T.poppins, fontSize: "0.78rem", borderRadius: "10px" }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
      </Portal>
    </Box>
  );
}
