import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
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
  Autocomplete,
  ToggleButton,
  ToggleButtonGroup,
  Switch,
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
  Description as DescriptionIcon,
  PictureAsPdf as PdfIcon,
  DesignServices as LayoutIcon,
  RestartAlt as ResetIcon,
  TextFields as TextIcon,
  Image as ImageIcon,
  Undo as UndoIcon,
  Redo as RedoIcon,
  ArrowBack as ArrowBackIcon,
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
import {
  downloadAbstractFormExcel,
  loadAbstractTemplateStructure,
  planAbstractLayout,
  abstractPeriodMeta,
} from "../../../utils/abstractTemplateExport";
import AbstractFormPages, {
  ABSTRACT_BLOCKS,
  ABSTRACT_PAPER_SIZES,
  DEFAULT_ABSTRACT_DESIGN,
  ABSTRACT_FONTS,
  HEADER_LOGO_DEFAULTS,
  HEADER_LOGO_LABELS,
  normalizeAbstractHeader,
  ABSTRACT_STANDARD_COLUMNS,
  abstractTableColumns,
  normalizeAbstractDesign,
  abstractTemplateTexts,
  abstractTextReplacements,
  abstractSlotsPerPage,
} from "./AbstractFormPages";
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";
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

/** Hours → { dd, hh, mm } for a day of `dayHours` hours (6 or 8, from Employment Category; 8 when not given). */
const splitDHM = (h, dayHours = WH) => {
  const minutes = Math.round(Math.abs(Number(h) || 0) * 60);
  const dayMinutes = (toNum(dayHours) || WH) * 60;
  return { dd: Math.floor(minutes / dayMinutes), hh: Math.floor((minutes % dayMinutes) / 60), mm: minutes % 60 };
};

/** Hours → "30 hrs 0 mins" (main figure, as on the Deduct screen). */
const fmtHrsMins = (h) => {
  const m = Math.round(Math.abs(toNum(h)) * 60);
  const hrs = Math.floor(m / 60);
  const mins = m % 60;
  return `${hrs} hr${hrs === 1 ? "" : "s"} ${mins} min${mins === 1 ? "" : "s"}`;
};
/** Hours → "3 days and 6 hrs" for a day of `dayHours` hours (exact; minutes shown when there are any). Empty under one day. */
const fmtDaysWords = (h, dayHours) => {
  const { dd, hh, mm } = splitDHM(h, dayHours);
  if (dd < 1) return "";
  const parts = [`${dd} day${dd === 1 ? "" : "s"}`];
  if (hh) parts.push(`${hh} hr${hh === 1 ? "" : "s"}`);
  if (mm) parts.push(`${mm} min${mm === 1 ? "" : "s"}`);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
};
/** Hours shown as: 30 hrs 0 mins / 3.750 · 3 days and 6 hrs (hours ÷ 8, like the Quick Converter). */
function HoursTriple({ h, color, bold = false, align = "right", size = "0.78rem" }) {
  const words = fmtDaysWords(h);
  return (
    <Box sx={{ textAlign: align, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.3 }}>
      <Box sx={{ fontSize: size, fontWeight: bold ? 800 : 700, color }}>{fmtHrsMins(h)}</Box>
      <Box sx={{ fontSize: "0.66rem", color: T.faint }}>
        {(toNum(h) / WH).toFixed(3)}{words ? <Box component="span" sx={{ color, opacity: 0.85 }}> · {words}</Box> : null}
      </Box>
    </Box>
  );
}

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

/** Numbered step heading in the abstract print screen ("1  Choose a department"). */
function StepTitle({ n, children, right = null }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
      <Box
        sx={{
          width: 24, height: 24, borderRadius: "50%", bgcolor: T.accent, color: "#fff", flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.8rem", fontWeight: 800, fontFamily: T.poppins,
        }}
      >
        {n}
      </Box>
      <Typography sx={{ flex: 1, fontSize: "0.9rem", fontWeight: 800, color: T.text, fontFamily: T.poppins, lineHeight: 1.25 }}>
        {children}
      </Typography>
      {right}
    </Box>
  );
}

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

/** Card summary status (colour + words) for an Abstract employee row. */
function abstractStatusMeta(row, isManual) {
  if (row.allVoided) return { label: "Voided", color: "#757575", tip: "Every entry this month was voided; nothing is deducted." };
  if (isManual) return { label: "Manually added", color: "#1565c0", tip: "Added by hand; there are no attendance records behind it." };
  // Read from the hours, not the per-entry statuses (a month with several kinds used to show "Mixed coverage").
  const unpaid = toNum(row.unpaidHours);
  const leave = toNum(row.leaveHoursUsed);
  if (unpaid > 0 && leave > 0) {
    return { label: "Partly deducted", color: "#a15c00", tip: "Some of the time was covered by leave credits; the rest (DD · HH · MM) is deducted from salary." };
  }
  if (unpaid > 0) return { label: "Salary deduction", color: "#b3261e", tip: "Not covered by leave; the time (DD · HH · MM) is deducted from salary." };
  if (leave > 0) return { label: "Covered by leave", color: "#1e6b22", tip: "All of the time was covered by leave credits; nothing is deducted from salary." };
  return { label: "No deduction", color: "#1e6b22", tip: "Nothing is deducted from salary this month." };
}

const LEAVE_CARD_NAMES = { VL: "Vacation Leave", SL: "Sick Leave", SC: "Service Credit", CTO: "Compensatory Time Off" };

/** ABSENT → Absent, TARDINESS → Tardiness, HALF_DAY → Half day. */
function prettySourceType(t) {
  const s = String(t || "").trim();
  if (!s) return "—";
  const w = s.replace(/_/g, " ").toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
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
const ABSTRACT_DESIGN_KEY = "hris.abstractDesign.v1";

/** Any picture (asset URL or uploaded data URL) as PNG bytes, for the Excel. */
async function pictureToPngBytes(src) {
  if (!src) return null;
  const img = await new Promise((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = src;
  });
  if (!img || !img.naturalWidth) return null;
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  canvas.getContext("2d").drawImage(img, 0, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** First family of a CSS font stack ("'Times New Roman', Times, serif" → "Times New Roman"). */
const excelFontName = (stack) => String(stack || "").split(",")[0].replace(/['"]/g, "").trim() || "Times New Roman";

/**
 * The header as the Excel needs it: each text line with its font / size (pt) / bold / italic /
 * colour, and each logo with its picture, size and position measured from the header on screen.
 */
async function buildExcelHeader(design) {
  const header = normalizeAbstractHeader(design.header);
  const box = document.querySelector("[data-abstract-letterhead]");
  const boxRect = box ? box.getBoundingClientRect() : null;
  const centreX = boxRect ? boxRect.left + boxRect.width / 2 : 0;
  const firstLine = box ? box.querySelector('[data-hdr-item^="line:"]') : null;
  const linesTopPx = firstLine && boxRect ? firstLine.getBoundingClientRect().top - boxRect.top : 0;
  const pageFont = excelFontName(design.blockStyles?.letterhead?.fontFamily || "'Times New Roman'");
  const logos = [];
  for (const key of ["logo1", "logo2"]) {
    const logo = header.logos[key];
    if (!logo.show) continue;
    const bytes = await pictureToPngBytes(logo.src || HEADER_LOGO_DEFAULTS[key]);
    if (!bytes) continue;
    const img = box ? box.querySelector(`[data-hdr-item="${key}"] img`) : null;
    const r = img ? img.getBoundingClientRect() : null;
    logos.push({
      bytes,
      wPx: r ? r.width : logo.size,
      hPx: r ? r.height : logo.size,
      dxPx: r ? r.left - centreX : (key === "logo1" ? -300 : 220),
      dyPx: r && boxRect ? r.top - boxRect.top : 0,
    });
  }
  const lines = header.lines.map((line) => ({
    text: line.text,
    font: line.fontFamily ? excelFontName(line.fontFamily) : pageFont,
    sizePt: (Number(line.fontSize) || 14) * 0.75,
    bold: Boolean(line.bold),
    italic: Boolean(line.italic),
    color: line.color || "",
  }));
  return { logos, lines, linesTopPx };
}

/** Compact on/off switch with a label, for the layout panel. */
function FormControlLabelLite({ label, checked, onChange }) {
  return (
    <Box
      component="label"
      sx={{ display: "flex", alignItems: "center", gap: 0.25, cursor: "pointer", flex: 1, minWidth: 0, fontFamily: T.poppins, fontSize: "0.74rem", color: T.text }}
    >
      <Switch
        size="small"
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
        sx={{ "& .Mui-checked": { color: T.accent }, "& .Mui-checked + .MuiSwitch-track": { bgcolor: T.accent } }}
      />
      {label}
    </Box>
  );
}

/** Saved abstract page layout (this browser), on top of the defaults. */
function readAbstractDesign() {
  try {
    return normalizeAbstractDesign(JSON.parse(localStorage.getItem(ABSTRACT_DESIGN_KEY) || "null"));
  } catch {
    return normalizeAbstractDesign(null);
  }
}

/**
 * Layout with undo / redo. setDesign(updater, tag): changes with the same tag within a second
 * (typing in one field, nudging one block) merge into a single undo step.
 */
function useDesignHistory() {
  const [hist, setHist] = useState(() => ({ past: [], present: readAbstractDesign(), future: [], tag: null, at: 0 }));
  const setDesign = useCallback((updater, tag = null) => {
    setHist((h) => {
      const next = typeof updater === "function" ? updater(h.present) : updater;
      if (!next || next === h.present) return h;
      const now = Date.now();
      const merge = Boolean(tag) && h.tag === tag && now - h.at < 1000;
      return { past: merge ? h.past : [...h.past, h.present].slice(-100), present: next, future: [], tag, at: now };
    });
  }, []);
  const undo = useCallback(() => setHist((h) => (h.past.length
    ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future].slice(0, 100), tag: null, at: 0 }
    : h)), []);
  const redo = useCallback(() => setHist((h) => (h.future.length
    ? { past: [...h.past, h.present].slice(-100), present: h.future[0], future: h.future.slice(1), tag: null, at: 0 }
    : h)), []);
  return { design: hist.present, setDesign, undo, redo, canUndo: hist.past.length > 0, canRedo: hist.future.length > 0 };
}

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

/** The preparer's mark printed beside the page number (e.g. "gel444"); blank until they type one. */
function defaultPreparedCode() {
  try {
    const saved = JSON.parse(localStorage.getItem(ABSTRACT_PREPARED_BY_KEY) || "null");
    if (saved?.code) return String(saved.code);
  } catch {
    /* ignore */
  }
  return "";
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

/** One Tardiness or Absences box in plain words: how much, where it was deducted, and if leave covered it. */
function DeductionSummaryBox({ title, totalLabel, noneText, rows }) {
  const active = rows.filter((r) => !isAttendanceRowVoided(r));
  const voidedCount = rows.length - active.length;
  const toMins = (h) => Math.round(Math.max(0, toNum(h)) * 60);
  const total = active.reduce((sum, r) => sum + toNum(r.original_hours), 0);
  const salary = active.reduce((sum, r) => sum + toNum(r.unpaid_hours), 0);

  const leaveByName = new Map();
  active.forEach((r) => {
    const covered = toNum(r.leave_hours_used);
    if (covered <= 0) return;
    const code = String(r.leave_used || "").trim().toUpperCase();
    const isBalance = code && (code === "SC" || code === "CTO" || !NOT_LEAVE_CODES.includes(code));
    const base = isBalance ? LEAVE_CARD_NAMES[code] || code : "Leave credits";
    const name = String(r.source_key || "").startsWith("BORROW:") ? `${base} (pending credits)` : base;
    leaveByName.set(name, (leaveByName.get(name) || 0) + covered);
  });
  const hasLeave = leaveByName.size > 0;
  const hasSalary = toMins(salary) > 0;

  const outcome = !hasLeave && !hasSalary
    ? { text: "No deduction", color: T.muted }
    : !hasSalary
      ? { text: "Fully covered by leave", color: "#1e6b22" }
      : hasLeave
        ? { text: "Partly covered by leave. The rest is deducted from salary.", color: "#9a6700" }
        : { text: "Not covered by leave. Deducted from salary.", color: T.accent };

  const line = (label, hours, sx) => (
    <Box key={label} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 0.2, ...sx }}>
      <Box component="span">{label}</Box>
      <Box component="span" sx={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{fmtHrsMins(hours)}</Box>
    </Box>
  );

  return (
    <Box sx={{ px: 1.75, py: 1.1, borderRadius: "8px", border: `1px solid ${T.divider}`, bgcolor: "#fff", fontFamily: T.poppins, fontSize: "0.88rem", lineHeight: 1.5, color: T.text }}>
      <Box sx={{ fontSize: "1rem", fontWeight: 800, mb: 0.5 }}>{title}</Box>
      {active.length === 0 ? (
        <Box sx={{ color: T.muted }}>{noneText}</Box>
      ) : (
        <>
          {line(totalLabel, total, { fontWeight: 700 })}
          {(hasLeave || hasSalary) && (
            <Box sx={{ mt: 0.7, pt: 0.7, borderTop: `1px solid ${T.divider}` }}>
              <Box sx={{ fontWeight: 700 }}>Deducted from:</Box>
              {[...leaveByName].map(([name, hours]) => line(name, hours))}
              {hasSalary && line("Salary", salary)}
            </Box>
          )}
          <Box sx={{ mt: 0.7, fontWeight: 700, color: outcome.color }}>{outcome.text}</Box>
        </>
      )}
      {voidedCount > 0 && (
        <Box sx={{ mt: 0.5, fontSize: "0.8rem", color: T.muted }}>
          {voidedCount} cancelled {voidedCount === 1 ? "entry is" : "entries are"} not counted.
        </Box>
      )}
    </Box>
  );
}

export function Abstract({
  employee,
  year,
  month,
  manualRows = [],
  /** Un-stages a manually added row (deletes it from the database). */
  onRemoveManual,
  /** Called with true / false when the abstract form opens / closes (the page hides its floating tools). */
  onFormOpenChange,
}) {
  const [sentToPayrollKeys, setSentToPayrollKeys] = useState(() => new Set());
  const [selectedPayrollKeys, setSelectedPayrollKeys] = useState(() => new Set());
  const [submittingPayroll, setSubmittingPayroll] = useState(false);
  const [snackbar, setSnackbar] = useState({ open: false, message: "", severity: "success" });
  const [auditExpandedKeys, setAuditExpandedKeys] = useState(() => new Set());
  // Inclusive dates + official time for the rows on screen (same wording as the exported abstract).
  const [listDetails, setListDetails] = useState({});
  const [listDetailsLoading, setListDetailsLoading] = useState(false);
  const [payrollExistingPeriodKeys, setPayrollExistingPeriodKeys] = useState(() => new Set());
  const [refreshingKeys, setRefreshingKeys] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [preparedName, setPreparedName] = useState("");
  const [preparedTitle, setPreparedTitle] = useState(DEFAULT_PREPARED_TITLE);
  const [preparedCode, setPreparedCode] = useState("");
  /** Date printed at the top of the letter; blank = today. Not saved, so it never goes stale. */
  const [letterDateText, setLetterDateText] = useState("");
  const leftPanelRef = useRef(null);
  const [exportBy, setExportBy] = useState("department");
  const [exportSelection, setExportSelection] = useState("");
  const [exportDirectory, setExportDirectory] = useState({ loaded: false, failed: false, departments: [], deptByEmp: {}, categories: [], catByEmp: {} });
  const [exportCategories, setExportCategories] = useState([]);
  // Abstract form: wording/official time per row (built for everyone in the selection),
  // which employees are on the form, hand edits to the dates column, and the note lines.
  const [exportDetails, setExportDetails] = useState({});
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [exportPicked, setExportPicked] = useState(() => new Set());
  const [dateEdits, setDateEdits] = useState({});
  const [exportNotes, setExportNotes] = useState("");
  /** Typed values of added table columns for this abstract: { "<columnId>|<employeeKey>": text }. */
  const [extraCells, setExtraCells] = useState({});
  const [pickSearch, setPickSearch] = useState("");
  const [templateStructure, setTemplateStructure] = useState(null);
  const [templateError, setTemplateError] = useState("");
  // Page layout of the on-screen / PDF abstract (paper, font, letterhead, wording, dragged positions).
  const { design, setDesign, undo: undoDesign, redo: redoDesign, canUndo, canRedo } = useDesignHistory();
  const [designMode, setDesignMode] = useState(false);
  const [selectedBlock, setSelectedBlock] = useState(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const pdfRef = useRef(null);
  useEffect(() => {
    onFormOpenChange?.(exportDialogOpen);
  }, [exportDialogOpen, onFormOpenChange]);
  useEffect(() => () => onFormOpenChange?.(false), [onFormOpenChange]);
  useEffect(() => {
    try {
      localStorage.setItem(ABSTRACT_DESIGN_KEY, JSON.stringify(design));
    } catch {
      // Usually a very large picture: keep working, but say it was not saved.
      setSnackbar({ open: true, severity: "warning", message: "Layout could not be saved on this computer (pictures may be too large)." });
    }
  }, [design]);

  // ── Filter state: search by employee # / name, plus optional year & month ──
  // These are independent of the `employee`/`year`/`month` props passed down
  // from the parent — they let the abstract show ALL staged records (across
  // every employee/period ever added this session) and narrow that view down
  // on demand, rather than being locked to whatever was last selected upstream.
  const [searchQuery, setSearchQuery] = useState("");
  const [filterYear, setFilterYear] = useState("all");
  const [filterMonth, setFilterMonth] = useState("all");
  const [filterDepartment, setFilterDepartment] = useState("all");
  const [filterCategory, setFilterCategory] = useState("all");
  /** Table order: nameAsc (surname A–Z), nameDesc (Z–A), deductionDesc (biggest deduction first), empNo. */
  const [sortBy, setSortBy] = useState("nameAsc");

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
    setFetchedFor("");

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
        setFetchedFor(`${year}|${month}`);
      } catch (err) {
        console.error("Failed to fetch attendance_result rows:", err);
        setFetchedRows([]);
      } finally {
        setLoadingFetch(false);
      }
    };

    fetchAttendanceResultsFromDB();
  }, [year, month, reloadKey]);

  // ── Stored Abstract rows (table abstract_deduction) ──
  // Every row of a period is saved as PENDING with its DD/HH/MM as soon as the Abstract is generated,
  // and becomes FORWARDED once it is sent to payroll.
  const [fetchedFor, setFetchedFor] = useState("");
  const [payrollKeysLoaded, setPayrollKeysLoaded] = useState(false);
  /** True once the payroll list was fetched successfully (a failed fetch must not look like "nothing in payroll"). */
  const [payrollKeysOk, setPayrollKeysOk] = useState(false);
  const [forwardedRecords, setForwardedRecords] = useState([]);
  const [forwardedKeys, setForwardedKeys] = useState(() => new Set());
  const manualEntriesUrl = `${API_BASE_URL}/api/abstract-manual-entries`;

  // Rows of the selected period already recorded as forwarded to payroll.
  const loadForwardedKeys = useCallback(async () => {
    if (!year || !month) return;
    try {
      const { data } = await axios.get(`${manualEntriesUrl}/records`, {
        params: { status: "forwarded", year, month },
        ...payrollAuthHeaders(),
      });
      setForwardedKeys(new Set((data?.rows || []).map((r) => r.row_key)));
      setForwardedRecords(data?.rows || []);
    } catch {
      /* keep what we have */
    }
  }, [manualEntriesUrl, year, month]);
  useEffect(() => { loadForwardedKeys(); }, [loadForwardedKeys, reloadKey]);

  const fetchPayrollExistingPeriodKeys = useCallback(async () => {
    setRefreshingKeys(true);
    try {
      const { data } = await axios.get(
        `${API_BASE_URL}/PayrollRoute/payroll-with-remittance`,
        payrollAuthHeaders(),
      );
      setPayrollExistingPeriodKeys(buildPayrollExistingPeriodKeySet(data));
      setPayrollKeysOk(true);
    } catch {
      setPayrollExistingPeriodKeys(new Set());
    } finally {
      setRefreshingKeys(false);
      setPayrollKeysLoaded(true);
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
  const hasActiveFilter = searchQuery.trim() !== "" || filterYear !== "all" || filterMonth !== "all"
    || filterDepartment !== "all" || filterCategory !== "all";

  const displayRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = !q && filterYear === "all" && filterMonth === "all" && filterDepartment === "all" && filterCategory === "all"
      ? allAbstractRows
      : allAbstractRows.filter((r) => {
      const empKey = normEmpNo(r.employeeNumber);
      if (filterDepartment !== "all" && !exportDirectory.deptByEmp[empKey]?.has(filterDepartment)) return false;
      if (filterCategory !== "all" && exportDirectory.catByEmp[empKey] !== filterCategory) return false;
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
    // Names are "Surname, First M." so comparing the whole name sorts by surname first.
    const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" });
    const unpaid = (r) => (r.allVoided ? 0 : toNum(r.unpaidHours));
    const sorters = {
      nameAsc: byName,
      nameDesc: (a, b) => byName(b, a),
      deductionDesc: (a, b) => unpaid(b) - unpaid(a) || byName(a, b),
      empNo: (a, b) => String(a.employeeNumber ?? "").localeCompare(String(b.employeeNumber ?? ""), undefined, { numeric: true }),
    };
    return sorters[sortBy] ? [...filtered].sort(sorters[sortBy]) : filtered;
  }, [allAbstractRows, searchQuery, filterYear, filterMonth, filterDepartment, filterCategory, exportDirectory, sortBy]);

  /**
   * Header count "13 / 99": employees in the abstract (after filters) over the active employees —
   * everyone with a record in Employment Category, narrowed by the same department / category filter.
   */
  const shownEmployeeCount = useMemo(
    () => new Set(displayRows.map((r) => normEmpNo(r.employeeNumber))).size,
    [displayRows],
  );
  const activeEmployeeTotal = useMemo(() => {
    if (!exportDirectory.loaded) return null;
    const emps = Object.keys(exportDirectory.catByEmp || {});
    if (!emps.length) return null;
    return emps.filter((k) =>
      (filterCategory === "all" || exportDirectory.catByEmp[k] === filterCategory)
      && (filterDepartment === "all" || exportDirectory.deptByEmp[k]?.has(filterDepartment)),
    ).length;
  }, [exportDirectory, filterCategory, filterDepartment]);

  // Like the year dropdown, only offer departments / categories that have records (plus the current pick).
  const filterDepartmentOptions = useMemo(() => {
    const present = new Set();
    allAbstractRows.forEach((r) => exportDirectory.deptByEmp[normEmpNo(r.employeeNumber)]?.forEach((c) => present.add(c)));
    return exportDirectory.departments
      .filter((d) => present.has(d.value) || d.value === filterDepartment)
      .map((d) => ({
        value: d.value,
        label: d.description ? `${d.code} — ${d.description}` : d.code,
        count: allAbstractRows.filter((r) => exportDirectory.deptByEmp[normEmpNo(r.employeeNumber)]?.has(d.value)).length,
      }));
  }, [allAbstractRows, exportDirectory, filterDepartment]);

  const filterCategoryOptions = useMemo(() => {
    const counts = {};
    allAbstractRows.forEach((r) => {
      const c = exportDirectory.catByEmp[normEmpNo(r.employeeNumber)];
      if (c != null) counts[c] = (counts[c] || 0) + 1;
    });
    return exportDirectory.categories
      .filter((c) => counts[c.value] || c.value === filterCategory)
      // Sub-category first ("General Administration"), with its group after, so it is easy to find.
      .map((c) => ({ value: c.value, label: c.typeName && c.parentGroup ? `${c.typeName} (${c.parentGroup})` : c.label, count: counts[c.value] || 0 }));
  }, [allAbstractRows, exportDirectory, filterCategory]);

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
    setFilterDepartment("all");
    setFilterCategory("all");
  }, []);

  // Effective period used for payroll-bound lookups: respects an active
  // year/month filter, otherwise falls back to whatever the parent selected.
  const effectiveYear = filterYear !== "all" ? filterYear : year;
  const effectiveMonth = filterMonth !== "all" ? filterMonth : month;

  // ── Pagination (display only: filters, Select all, payroll send and export use every filtered row) ──
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  useEffect(() => {
    setPage(0);
  }, [searchQuery, filterYear, filterMonth, filterDepartment, filterCategory, sortBy, year, month, employee?.employeeNumber]);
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
    (row) => sentToPayrollKeys.has(row.key) || forwardedKeys.has(row.key),
    [sentToPayrollKeys, forwardedKeys],
  );
  // Works for manual rows too — they carry employeeNumber/periodYear/periodMonth
  // in the same shape getPayrollPeriodBounds() expects, so no special-casing needed.
  const isRowAlreadyInPayrollProcessing = useCallback(
    (row) => abstractRowHasPayrollForPeriod(row, effectiveYear, effectiveMonth, payrollExistingPeriodKeys),
    [payrollExistingPeriodKeys, effectiveYear, effectiveMonth],
  );

  /** One Abstract row as stored in abstract_record (DD/HH/MM as shown in the table). */
  const buildRecordPayload = useCallback((r) => {
    const { y, m } = getRowPeriodYearMonth(r);
    const unpaid = r.allVoided ? 0 : toNum(r.unpaidHours);
    const { dd, hh, mm } = splitDHM(unpaid, r.deductionDayHours);
    return {
      key: r.key,
      employeeNumber: String(r.employeeNumber).trim(),
      name: r.name,
      periodYear: y ?? parseInt(effectiveYear, 10),
      periodMonth: m ?? parseInt(effectiveMonth, 10),
      dd, hh, mm,
      unpaidHours: unpaid,
      deductionDayHours: toNum(r.deductionDayHours) || WH,
      sourceTypes: r.abstractSourceTypes,
      remarks: r.abstractRemarksShort,
      isManual: !!r.isManual,
      isVoided: !!r.allVoided,
      rowJson: JSON.stringify(r),
    };
  }, [effectiveYear, effectiveMonth]);

  // A forwarded row whose month is no longer in Payroll Processing goes back to pending (the server
  // ignores rows forwarded in the last few minutes, while payroll may still be catching up).
  useEffect(() => {
    if (!payrollKeysOk || forwardedRecords.length === 0) return;
    const stale = forwardedRecords.filter(
      (r) => !abstractRowHasPayrollForPeriod(
        { employeeNumber: r.employee_number, periodYear: r.period_year, periodMonth: r.period_month },
        r.period_year, r.period_month, payrollExistingPeriodKeys,
      ),
    );
    if (stale.length === 0) return;
    const keys = stale.map((r) => r.row_key);
    axios
      .post(`${manualEntriesUrl}/records/revert`, { keys }, payrollAuthHeaders())
      .then(({ data }) => { if (data?.reverted > 0) { lastSyncRef.current = ""; loadForwardedKeys(); } })
      .catch(() => {});
  }, [payrollKeysOk, forwardedRecords, payrollExistingPeriodKeys, manualEntriesUrl, loadForwardedKeys]);

  // Save the period's not-yet-forwarded rows as "pending" so they are kept even if never sent to payroll.
  const lastSyncRef = useRef("");
  useEffect(() => {
    const y = parseInt(year, 10);
    const m = parseInt(month, 10);
    if (!Number.isFinite(y) || !Number.isFinite(m)) return;
    if (fetchedFor !== `${year}|${month}` || !payrollKeysLoaded) return;
    const periodRows = allAbstractRows.filter((r) => {
      const p = getRowPeriodYearMonth(r);
      return p.y === y && p.m === m;
    });
    // Every row on screen for the period (incl. already sent): the server only marks a stored row as
    // voided when it is missing from this list, never just because it was sent.
    const presentKeys = periodRows.map((r) => r.key);
    const pending = periodRows.filter((r) => !isRowAlreadySent(r) && !isRowAlreadyInPayrollProcessing(r));
    // The full row copy is only stored for forwarded rows, so it is not sent here.
    const payload = pending.map((r) => ({ ...buildRecordPayload(r), rowJson: undefined }));
    const sig = JSON.stringify([y, m, presentKeys, payload.map((x) => [x.key, x.dd, x.hh, x.mm, x.unpaidHours, x.isVoided])]);
    if (sig === lastSyncRef.current) return;
    lastSyncRef.current = sig;
    axios
      .post(`${manualEntriesUrl}/records/sync`, { year: y, month: m, rows: payload, presentKeys }, payrollAuthHeaders())
      .catch((e) => {
        lastSyncRef.current = "";
        console.error("Failed to store pending Abstract rows:", e);
      });
  }, [year, month, fetchedFor, payrollKeysLoaded, allAbstractRows, isRowAlreadySent, isRowAlreadyInPayrollProcessing, buildRecordPayload, manualEntriesUrl]);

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
      // Save the DD/HH/MM deduction of every forwarded row (only now, once it reached payroll).
      try {
        const okEmps = new Set(filteredRecords.map((x) => String(x.personID).trim()));
        const rowsToSave = picked
          .filter((r) => okEmps.has(String(r.employeeNumber).trim()))
          .map(buildRecordPayload);
        if (rowsToSave.length) {
          await axios.post(`${manualEntriesUrl}/records/forward`, { rows: rowsToSave }, payrollAuthHeaders());
          lastSyncRef.current = "";
          setForwardedKeys((prev) => {
            const n = new Set(prev);
            rowsToSave.forEach((r) => n.add(r.key));
            return n;
          });
        }
      } catch (saveErr) {
        console.error("Failed to save forwarded abstract rows:", saveErr);
        setSnackbar({ open: true, severity: "warning", message: "Sent to payroll, but the DD/HH/MM record could not be saved." });
      }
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
  }, [displayRows, selectedPayrollKeys, isRowAlreadySent, isRowAlreadyInPayrollProcessing, effectiveYear, effectiveMonth, manualEntriesUrl, buildRecordPayload]);

  const periodAbstractRows = useMemo(
    () => allAbstractRows.filter((row) => rowMatchesExportPeriod(row, effectiveYear, effectiveMonth)),
    [allAbstractRows, effectiveYear, effectiveMonth],
  );
  const exportPeriodLabel = useMemo(() => {
    const m = Math.min(Math.max(Number(effectiveMonth) || Number(month) || 1, 1), 12);
    const y = effectiveYear || year || "";
    return `${MONTH_ABBR[m - 1]} ${y}`.trim();
  }, [effectiveMonth, effectiveYear, month, year]);

  // Load departments / categories and their members for the list filters, and again each time the dialog opens.
  useEffect(() => {
    if (exportDirectory.loaded && !exportDialogOpen) return undefined;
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

  /** Everyone in the picked department / categories, deductions or not — the ones that can go on the form. */
  const exportCandidates = useMemo(
    () => [...rowsMatchingSelection].sort((a, b) =>
      String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }),
    ),
    [rowsMatchingSelection],
  );
  const selectionKey = useMemo(
    () => exportCandidates.map((row) => row.key).join("|"),
    [exportCandidates],
  );

  // New department / categories: start with only the employees who have deductions ticked.
  useEffect(() => {
    setExportPicked(new Set(exportCandidates.filter((row) => row.isDeduction).map((row) => row.key)));
    setPickSearch("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey]);

  // The template's page layout, loaded once when the form opens.
  useEffect(() => {
    if (!exportDialogOpen || templateStructure) return undefined;
    let alive = true;
    loadAbstractTemplateStructure()
      .then((structure) => { if (alive) { setTemplateStructure(structure); setTemplateError(""); } })
      .catch((err) => {
        console.error("Abstract template failed to load:", err);
        if (alive) setTemplateError("The abstract template could not be loaded.");
      });
    return () => { alive = false; };
  }, [exportDialogOpen, templateStructure]);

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
    setPreparedCode(defaultPreparedCode());
    setLetterDateText("");
    setExportBy("department");
    setExportSelection("");
    setExportCategories([]);
    setExportDetails({});
    setDateEdits({});
    setExtraCells({});
    setExportNotes("");
    setExportDialogOpen(true);
  }, [periodAbstractRows]);

  /** Dates wording, official time and DD/HH/MM for the given abstract rows, keyed by row key. */
  const buildAbstractDetails = useCallback(async (picked) => {
    const details = {};
    {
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
      // One day follows the employee's Employment Category (6 or 8 hours); the official schedule only decides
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

      picked.forEach((row) => {
        const p = periodOf(row);
        details[row.key] = {
          key: row.key,
          year: p.y,
          month: p.m,
          name: row.name || "",
          employeeNumber: row.employeeNumber,
          autoDates: inclusiveDates(row),
          officialTime: formatOfficialTime(
            officialTimeByMonth.get(`${p.y}-${p.m}`)?.[String(row.employeeNumber).trim()],
          ),
          // DD/HH/MM = what is deducted from salary, on the employee's day length. Anything covered by
          // leave credits is worded "offset" in the dates column instead.
          ...splitHours(row.unpaidHours, toNum(row.deductionDayHours) || 8),
        };
      });
    }
    return details;
  }, [year, month]);

  // Build the wording for everyone in the selection, so ticking / unticking is instant.
  useEffect(() => {
    if (!exportDialogOpen || !exportCandidates.length) return undefined;
    let alive = true;
    setLoadingDetails(true);
    buildAbstractDetails(exportCandidates)
      .then((details) => { if (alive) setExportDetails((prev) => ({ ...prev, ...details })); })
      .catch((err) => {
        console.error("Abstract form failed:", err);
        if (alive) setSnackbar({ open: true, severity: "error", message: "Failed to build the abstract." });
      })
      .finally(() => { if (alive) setLoadingDetails(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportDialogOpen, selectionKey, buildAbstractDetails]);

  // Load dates / official time for the rows on the current page (keyed by row key + its hours,
  // so a re-deduction refreshes the wording).
  const pagedDetailsKey = useMemo(
    () => pagedRows.map((r) => `${r.key}:${toNum(r.unpaidHours)}:${toNum(r.originalHours)}:${r.activeCount ?? ""}`).join("|"),
    [pagedRows],
  );
  useEffect(() => {
    const need = pagedRows.filter((r) => !r.isManual);
    if (!need.length) return undefined;
    let alive = true;
    setListDetailsLoading(true);
    buildAbstractDetails(need)
      .then((details) => { if (alive) setListDetails((prev) => ({ ...prev, ...details })); })
      .catch((err) => console.error("Abstract list details failed:", err))
      .finally(() => { if (alive) setListDetailsLoading(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagedDetailsKey, buildAbstractDetails]);

  /** The employees on the form, in name order, with any hand-edited dates wording. */
  const exportDraft = useMemo(
    () => exportCandidates
      .filter((row) => exportPicked.has(row.key) && exportDetails[row.key])
      .map((row) => {
        const detail = exportDetails[row.key];
        return {
          ...detail,
          subject: exportSubjectFor(row),
          dates: dateEdits[row.key] ?? detail.autoDates,
        };
      }),
    [exportCandidates, exportPicked, exportDetails, exportSubjectFor, dateEdits],
  );

  /** Same grouping the Excel uses: one sheet per month, each employee under their own page header. */
  const draftMonths = useMemo(() => {
    const formName = (name) => {
      const text = String(name || "").trim();
      if (!text || text === "—") return "";
      const comma = text.indexOf(",");
      if (comma < 0) return text.toUpperCase();
      return `${text.slice(0, comma).toUpperCase()},${text.slice(comma + 1)}`;
    };
    const byMonth = new Map();
    exportDraft.forEach((item) => {
      const key = `${item.year}-${item.month}`;
      if (!byMonth.has(key)) byMonth.set(key, { year: item.year, month: item.month, employees: [] });
      byMonth.get(key).employees.push({
        key: item.key,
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
    return [...byMonth.values()].sort((a, b) => a.year - b.year || a.month - b.month);
  }, [exportDraft]);

  /** Exactly where everyone lands on the template pages (shared with the Excel writer). */
  // Screen and PDF fill each page as far as the paper allows (the Excel keeps the template's pages).
  const slotsPerPage = useMemo(() => abstractSlotsPerPage(design, exportNotes), [design, exportNotes]);
  const abstractLayout = useMemo(() => {
    if (!templateStructure) return [];
    return draftMonths.map((m) => ({
      ...m,
      period: { ...abstractPeriodMeta(m.year, m.month), ...(letterDateText.trim() ? { letterDate: letterDateText.trim() } : {}) },
      plan: planAbstractLayout(templateStructure, m.employees, design.numbering, slotsPerPage),
    }));
  }, [templateStructure, draftMonths, design.numbering, slotsPerPage, letterDateText]);
  const overflowCount = abstractLayout.reduce((n, m) => n + m.plan.overflow.length, 0);

  const togglePicked = useCallback((key) => {
    setExportPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  /** "Non Teaching ABSTRACT Sep 2026 - GENERAL ADMINISTRATION" (shared by the Excel and PDF names). */
  const abstractFileBase = useMemo(() => {
    if (!draftMonths.length) return "Non Teaching ABSTRACT";
    const start = draftMonths[0];
    const end = draftMonths[draftMonths.length - 1];
    const fileLabel = start.month === end.month
      ? `${MONTH_ABBR[(end.month || 1) - 1]} ${end.year}`
      : `${MONTH_ABBR[(start.month || 1) - 1]}-${MONTH_ABBR[(end.month || 1) - 1]} ${end.year}`;
    const subjects = [...new Set(exportDraft.map((item) => item.subject).filter(Boolean))];
    const safeSubject = subjects.join(", ").replace(/[/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    return `Non Teaching ABSTRACT ${fileLabel}${safeSubject ? ` - ${safeSubject}` : ""}`;
  }, [draftMonths, exportDraft]);

  const handleExportExcel = useCallback(async () => {
    if (!exportDraft?.length) return;
    const preparedBy = {
      name: String(preparedName || "").trim() || defaultPreparedName(),
      title: String(preparedTitle || "").trim() || DEFAULT_PREPARED_TITLE,
      code: String(preparedCode || "").trim(),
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
      // Everything on the form goes into this one workbook; each employee carries
      // their own sub-category as the page header.
      // Header for the Excel: text lines as real cells, each logo its own picture, placed as on screen.
      const header = design.showLetterhead ? await buildExcelHeader(design) : null;
      await downloadAbstractFormExcel({
        header,
        filename: `${abstractFileBase}.xlsx`,
        months: draftMonths.map((m) => ({ ...m, letterDate: letterDateText.trim() || undefined })),
        preparedBy,
        notes: exportNotes,
        // Wording changed in the layout (addressee, paragraph, signatory) goes into the Excel too.
        texts: templateStructure ? abstractTextReplacements(templateStructure, design) : [],
        numbering: design.numbering,
        colWidths: design.colWidths ? abstractTableColumns(design).base : null,
      });
      setSnackbar({ open: true, severity: "success", message: "Abstract downloaded." });
    } catch (err) {
      console.error("Abstract Excel export failed:", err);
      setSnackbar({ open: true, severity: "error", message: "Failed to generate Excel export." });
    } finally {
      setExportingExcel(false);
    }
  }, [exportDraft, draftMonths, exportNotes, preparedName, preparedTitle, preparedCode, abstractFileBase, templateStructure, design, letterDateText]);

  /** PDF: each page is drawn at its real paper size off-screen, then captured one page per PDF page. */
  const handleExportPdf = useCallback(async () => {
    if (!exportDraft.length || !templateStructure) return;
    setExportingPdf(true);
    try {
      // Let the off-screen copy render and its letterhead load.
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const root = pdfRef.current;
      if (!root) throw new Error("PDF view not ready");
      await Promise.all(
        [...root.querySelectorAll("img")].map((img) =>
          img.complete ? null : new Promise((resolve) => { img.onload = resolve; img.onerror = resolve; })),
      );
      const paper = ABSTRACT_PAPER_SIZES[design.paper] || ABSTRACT_PAPER_SIZES.legal;
      const pdf = new jsPDF({ unit: "pt", format: paper.pdf, orientation: "portrait" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const pages = [...root.querySelectorAll("[data-abstract-page]")];
      for (let i = 0; i < pages.length; i += 1) {
        const canvas = await html2canvas(pages[i], { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
        if (i > 0) pdf.addPage(paper.pdf, "portrait");
        let w = pageW;
        let h = (canvas.height * pageW) / canvas.width;
        if (h > pageH) {
          // Taller than the paper (long lists, big font): shrink to fit rather than cut it off.
          h = pageH;
          w = (canvas.width * pageH) / canvas.height;
        }
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", (pageW - w) / 2, 0, w, h);
      }
      pdf.save(`${abstractFileBase}.pdf`);
      // Remember the preparer (name, position, mark) for next time, as the Excel save does.
      try {
        localStorage.setItem(ABSTRACT_PREPARED_BY_KEY, JSON.stringify({
          name: String(preparedName || "").trim(),
          title: String(preparedTitle || "").trim() || DEFAULT_PREPARED_TITLE,
          code: String(preparedCode || "").trim(),
        }));
      } catch {
        /* ignore */
      }
      setSnackbar({ open: true, severity: "success", message: "PDF downloaded." });
    } catch (err) {
      console.error("Abstract PDF export failed:", err);
      setSnackbar({ open: true, severity: "error", message: "Failed to generate the PDF." });
    } finally {
      setExportingPdf(false);
    }
  }, [exportDraft, templateStructure, design, abstractFileBase, preparedName, preparedTitle, preparedCode]);

  /** The printed form needs the "Prepared by" name; both save buttons wait for it. */
  const needsPreparedName = !String(preparedName || "").trim();
  const exportBusy = exportingExcel || exportingPdf || loadingDetails || !exportDraft.length || needsPreparedName;

  const updateDesign = useCallback(
    (patch, tag) => setDesign((prev) => ({ ...prev, ...patch }), tag ?? `set:${Object.keys(patch).join(",")}`),
    [setDesign],
  );
  const setDesignText = useCallback((key, value) => {
    setDesign((prev) => ({ ...prev, texts: { ...(prev.texts || {}), [key]: value } }), `text:${key}`);
  }, [setDesign]);
  const moveBlock = useCallback((id, pos, tag) => {
    setDesign((prev) => ({ ...prev, offsets: { ...(prev.offsets || {}), [id]: pos } }), tag);
  }, [setDesign]);
  const patchBlockStyle = useCallback((id, patch, tag) => {
    setDesign((prev) => ({
      ...prev,
      blockStyles: { ...(prev.blockStyles || {}), [id]: { ...(prev.blockStyles?.[id] || {}), ...patch } },
    }), tag);
  }, [setDesign]);
  const patchElement = useCallback((id, patch, tag) => {
    setDesign((prev) => ({
      ...prev,
      elements: (prev.elements || []).map((el) => (el.id === id ? { ...el, ...patch } : el)),
    }), tag);
  }, [setDesign]);
  const selectedElement = selectedBlock && selectedBlock.startsWith("el:")
    ? (design.elements || []).find((el) => `el:${el.id}` === selectedBlock) || null
    : null;

  const addElement = useCallback((type, extra = {}) => {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const el = {
      id, type, x: 90, y: 140,
      w: type === "image" ? 160 : 260, h: type === "image" ? 120 : 40,
      text: type === "text" ? "New text" : "", fontSize: 14, align: "left",
      ...extra,
    };
    setDesign((prev) => ({ ...prev, elements: [...(prev.elements || []), el] }));
    setSelectedBlock(`el:${id}`);
  }, [setDesign]);

  const removeSelectedElement = useCallback(() => {
    if (!selectedBlock || !selectedBlock.startsWith("el:")) return;
    const id = selectedBlock.slice(3);
    setDesign((prev) => ({ ...prev, elements: (prev.elements || []).filter((el) => el.id !== id) }));
    setSelectedBlock(null);
  }, [selectedBlock, setDesign]);

  /** Arrow keys: move the selected block or element by 1px (10px with Shift). */
  const nudgeSelected = useCallback((dx, dy) => {
    if (!selectedBlock) return;
    setDesign((prev) => {
      if (selectedBlock.startsWith("hdr:")) {
        const part = selectedBlock.slice(4);
        const h = normalizeAbstractHeader(prev.header);
        const pos = h.offsets?.[part] || { x: 0, y: 0 };
        return { ...prev, header: { ...h, offsets: { ...h.offsets, [part]: { x: (pos.x || 0) + dx, y: (pos.y || 0) + dy } } } };
      }
      if (selectedBlock.startsWith("el:")) {
        const id = selectedBlock.slice(3);
        return { ...prev, elements: (prev.elements || []).map((el) => (el.id === id ? { ...el, x: el.x + dx, y: el.y + dy } : el)) };
      }
      const pos = prev.offsets?.[selectedBlock] || { x: 0, y: 0 };
      return { ...prev, offsets: { ...(prev.offsets || {}), [selectedBlock]: { x: (pos.x || 0) + dx, y: (pos.y || 0) + dy } } };
    }, `nudge:${selectedBlock}`);
  }, [selectedBlock, setDesign]);

  /** Opens the file picker; the picture is shrunk (max 1000px) so the saved layout stays small. */
  const pickImage = useCallback((onPicked) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = 1000;
          const ratio = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * ratio));
          canvas.height = Math.max(1, Math.round(img.height * ratio));
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          onPicked(canvas.toDataURL("image/png"), canvas.width / canvas.height);
        };
        img.onerror = () => setSnackbar({ open: true, severity: "error", message: "That file is not a picture we can use." });
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    };
    input.click();
  }, []);

  // Shortcut keys while the abstract is open:
  //   Esc – leave the field / deselect / leave layout editing / close
  //   Ctrl+Z – undo, Ctrl+Y or Ctrl+Shift+Z – redo (layout changes)
  //   Delete – remove the selected text box or picture, Arrows – nudge (Shift = 10px)
  useEffect(() => {
    if (!exportDialogOpen) return undefined;
    const onKey = (e) => {
      const t = e.target;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;
      const key = String(e.key || "").toLowerCase();
      if (typing) {
        if (e.key === "Escape") {
          e.preventDefault();
          t.blur();
        }
        return;
      }
      if (mod && key === "z" && !e.shiftKey) { e.preventDefault(); undoDesign(); return; }
      if (mod && (key === "y" || (key === "z" && e.shiftKey))) { e.preventDefault(); redoDesign(); return; }
      if (e.key === "Escape") {
        e.preventDefault();
        if (selectedBlock) setSelectedBlock(null);
        else if (designMode) setDesignMode(false);
        else if (!exportingExcel && !exportingPdf) setExportDialogOpen(false);
        return;
      }
      if (!designMode || !selectedBlock) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selectedBlock.startsWith("el:")) {
        e.preventDefault();
        removeSelectedElement();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedBlock.startsWith("hdr:line:")) {
        e.preventDefault();
        const lineId = selectedBlock.slice(9);
        setDesign((prev) => {
          const h = normalizeAbstractHeader(prev.header);
          return { ...prev, header: { ...h, lines: h.lines.filter((l) => l.id !== lineId) } };
        });
        setSelectedBlock("letterhead");
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (arrows[e.key]) {
        e.preventDefault();
        nudgeSelected(...arrows[e.key]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [exportDialogOpen, designMode, selectedBlock, exportingExcel, exportingPdf, undoDesign, redoDesign, removeSelectedElement, nudgeSelected, setDesign]);

  /** Left panel while "Edit layout" is on. */
  // Picking a part (on the paper or in the list) opens its settings at the top of the panel.
  useEffect(() => {
    if (designMode && leftPanelRef.current) leftPanelRef.current.scrollTop = 0;
  }, [selectedBlock, designMode]);

  const renderLayoutPanel = () => {
    const section = (text) => (
      <Typography sx={{ fontSize: "0.82rem", fontWeight: 800, color: T.text, fontFamily: T.poppins, mt: 2.25, mb: 0.75, pb: 0.5, borderBottom: `1px solid ${T.divider}` }}>
        {text}
      </Typography>
    );
    const smallBtn = { textTransform: "none", fontFamily: T.poppins, fontSize: "0.7rem" };
    const numField = (label, value, onValue, { min, max, step = 1, suffix } = {}) => (
      <TextField
        size="small"
        type="number"
        label={label}
        value={value ?? ""}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== "" && Number.isFinite(v)) onValue(Math.min(max, Math.max(min, v)));
        }}
        inputProps={{ min, max, step }}
        InputProps={suffix ? { endAdornment: <InputAdornment position="end">{suffix}</InputAdornment> } : undefined}
        sx={{ ...filterInputSx, flex: 1, minWidth: 0 }}
      />
    );
    const num = (label, key, opts) => numField(label, design[key], (v) => updateDesign({ [key]: v }), opts);

    /** Font, size, bold / italic, colour (+ optional scale) for a block or text box. */
    const styleControls = (style, onPatch, { withScale = false, baseSize = design.fontSize } = {}) => (
      <>
        <FormControl size="small" fullWidth sx={{ ...filterInputSx, mb: 1 }}>
          <Select
            displayEmpty
            value={style.fontFamily || ""}
            onChange={(e) => onPatch({ fontFamily: e.target.value || undefined }, "font")}
            sx={{ borderRadius: "8px" }}
            renderValue={(v) => (ABSTRACT_FONTS.find((f) => f.value === v)?.label || "Page font")}
          >
            <MenuItem value="" sx={{ fontSize: "0.8rem" }}>Page font</MenuItem>
            {ABSTRACT_FONTS.map((f) => (
              <MenuItem key={f.value} value={f.value} sx={{ fontSize: "0.85rem", fontFamily: f.value }}>{f.label}</MenuItem>
            ))}
          </Select>
        </FormControl>
        <Box sx={{ display: "flex", gap: 1, mb: 1, alignItems: "center" }}>
          {numField("Size", style.fontSize ?? baseSize, (v) => onPatch({ fontSize: v }, "size"), { min: 6, max: 72, step: 0.5, suffix: "px" })}
          <ToggleButtonGroup
            size="small"
            value={[style.bold && "bold", style.italic && "italic"].filter(Boolean)}
            onChange={(_, v) => onPatch({ bold: v.includes("bold"), italic: v.includes("italic") }, "bi")}
            sx={{ "& .MuiToggleButton-root": { px: 1, py: 0.35, fontFamily: "Georgia, serif", fontSize: "0.85rem" } }}
          >
            <ToggleButton value="bold" sx={{ fontWeight: 800 }}>B</ToggleButton>
            <ToggleButton value="italic" sx={{ fontStyle: "italic" }}>I</ToggleButton>
          </ToggleButtonGroup>
          <Tooltip title="Text colour">
            <Box
              component="input"
              type="color"
              value={style.color || "#000000"}
              onChange={(e) => onPatch({ color: e.target.value }, "color")}
              sx={{ width: 34, height: 32, p: 0, border: `1px solid ${T.accentBorder}`, borderRadius: "6px", bgcolor: "#fff", cursor: "pointer", flexShrink: 0 }}
            />
          </Tooltip>
        </Box>
        {withScale && (
          <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
            {numField("Scale", style.scale ?? 100, (v) => onPatch({ scale: v }, "scale"), { min: 20, max: 300, step: 5, suffix: "%" })}
            <Button
              size="small"
              onClick={() => onPatch({ fontFamily: undefined, fontSize: undefined, bold: false, italic: false, color: undefined, scale: 100 }, "clear")}
              sx={{ ...smallBtn, color: T.muted, flexShrink: 0 }}
            >
              Clear style
            </Button>
          </Box>
        )}
      </>
    );

    const templateTexts = abstractTemplateTexts(templateStructure);
    const blockId = selectedBlock && !selectedBlock.startsWith("el:") && !selectedBlock.startsWith("hdr:") ? selectedBlock : null;
    const blockPos = blockId ? design.offsets?.[blockId] || { x: 0, y: 0 } : null;
    const numbering = design.numbering || DEFAULT_ABSTRACT_DESIGN.numbering;
    const tableCols = abstractTableColumns(design);
    const setNumbering = (patch, tag) => setDesign((prev) => ({ ...prev, numbering: { ...(prev.numbering || {}), ...patch } }), tag);

    // ── Header (logo 1, text lines, logo 2) ──
    const header = normalizeAbstractHeader(design.header);
    const setHeader = (fn, tag) => setDesign((prev) => ({ ...prev, header: fn(normalizeAbstractHeader(prev.header)) }), tag);
    const hdrPart = selectedBlock && selectedBlock.startsWith("hdr:") ? selectedBlock.slice(4) : null;
    const partPos = hdrPart ? header.offsets?.[hdrPart] || { x: 0, y: 0 } : null;
    const setPartPos = (pos, tag) => setHeader((h) => ({ ...h, offsets: { ...h.offsets, [hdrPart]: pos } }), tag);
    const partLabel = (id) => {
      if (HEADER_LOGO_LABELS[id]) return HEADER_LOGO_LABELS[id];
      const index = header.lines.findIndex((l) => `line:${l.id}` === id);
      return index >= 0 ? `Header line ${index + 1}` : "Header";
    };
    const addHeaderLine = () => {
      const id = `l${Date.now().toString(36)}`;
      setHeader((h) => ({ ...h, lines: [...h.lines, { id, text: "New line", fontFamily: "", fontSize: 14 }] }));
      setSelectedBlock(`hdr:line:${id}`);
    };
    const chip = (id) => (
      <Button
        key={id}
        size="small"
        variant={selectedBlock === `hdr:${id}` ? "contained" : "outlined"}
        onClick={() => setSelectedBlock(`hdr:${id}`)}
        sx={{ ...smallBtn, justifyContent: "flex-start", px: 1, py: 0.25, borderColor: "rgba(21,101,192,0.3)", boxShadow: "none" }}
      >
        {partLabel(id)}
        {id.startsWith("line:") ? (
          <Box component="span" sx={{ ml: 0.75, opacity: 0.7, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 150 }}>
            {header.lines.find((l) => `line:${l.id}` === id)?.text}
          </Box>
        ) : null}
      </Button>
    );

    const renderHeaderOverview = () => (
      <>
        <Typography sx={{ fontSize: "0.68rem", color: T.muted, lineHeight: 1.5, mb: 0.75 }}>
          Click a logo or a line on the page (or below) to change it on its own.
        </Typography>
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5, mb: 1 }}>
          {chip("logo1")}
          {header.lines.map((l) => chip(`line:${l.id}`))}
          {chip("logo2")}
        </Box>
        <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
          <Button size="small" variant="outlined" startIcon={<TextIcon sx={{ fontSize: 16 }} />} onClick={addHeaderLine}
            sx={{ ...smallBtn, flex: 1, color: "#1565c0", borderColor: "rgba(21,101,192,0.4)" }}>
            Add line
          </Button>
          {numField("Space beside logos", header.gap, (v) => setHeader((h) => ({ ...h, gap: v }), "hdrgap"), { min: 0, max: 200, suffix: "px" })}
        </Box>
        <ToggleButtonGroup
          exclusive
          size="small"
          fullWidth
          value={design.letterheadAlign}
          onChange={(_, v) => { if (v) updateDesign({ letterheadAlign: v }); }}
          sx={{ mb: 1, "& .MuiToggleButton-root": { textTransform: "none", fontFamily: T.poppins, fontSize: "0.72rem", py: 0.4 } }}
        >
          <ToggleButton value="left">Left</ToggleButton>
          <ToggleButton value="center">Center</ToggleButton>
          <ToggleButton value="right">Right</ToggleButton>
        </ToggleButtonGroup>
        <Button size="small" onClick={() => setHeader(() => normalizeAbstractHeader(null))} sx={{ ...smallBtn, color: T.muted }}>
          Reset header
        </Button>
      </>
    );

    const renderHeaderPart = () => {
      const logo = header.logos[hdrPart];
      const lineIndex = header.lines.findIndex((l) => `line:${l.id}` === hdrPart);
      const line = lineIndex >= 0 ? header.lines[lineIndex] : null;
      const patchLine = (patch, tag) => setHeader((h) => ({ ...h, lines: h.lines.map((l) => (l.id === line.id ? { ...l, ...patch } : l)) }), tag);
      const moveLine = (dir) => setHeader((h) => {
        const lines = [...h.lines];
        const j = lineIndex + dir;
        if (j < 0 || j >= lines.length) return h;
        [lines[lineIndex], lines[j]] = [lines[j], lines[lineIndex]];
        return { ...h, lines };
      });
      return (
        <>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.75 }}>
            <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: "#1565c0" }}>{partLabel(hdrPart)}</Typography>
            <Button size="small" onClick={() => setSelectedBlock("letterhead")} sx={{ ...smallBtn, color: T.muted }}>
              Whole header
            </Button>
          </Box>
          {logo ? (
            <>
              <FormControlLabelLite
                label="Show this logo"
                checked={logo.show}
                onChange={(v) => setHeader((h) => ({ ...h, logos: { ...h.logos, [hdrPart]: { ...h.logos[hdrPart], show: v } } }))}
              />
              <Box sx={{ display: "flex", gap: 1, my: 1 }}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<ImageIcon sx={{ fontSize: 16 }} />}
                  onClick={() => pickImage((src) => setHeader((h) => ({ ...h, logos: { ...h.logos, [hdrPart]: { ...h.logos[hdrPart], src } } })))}
                  sx={{ ...smallBtn, flex: 1, color: "#1565c0", borderColor: "rgba(21,101,192,0.4)" }}
                >
                  Change logo
                </Button>
                <Button
                  size="small"
                  disabled={!logo.src}
                  onClick={() => setHeader((h) => ({ ...h, logos: { ...h.logos, [hdrPart]: { ...h.logos[hdrPart], src: "" } } }))}
                  sx={{ ...smallBtn, color: T.muted }}
                >
                  Use default
                </Button>
              </Box>
              <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
                {numField("Size", logo.size, (v) => setHeader((h) => ({ ...h, logos: { ...h.logos, [hdrPart]: { ...h.logos[hdrPart], size: v } } }), `logosize:${hdrPart}`), { min: 16, max: 400, suffix: "px" })}
              </Box>
            </>
          ) : line ? (
            <>
              <TextField
                fullWidth
                size="small"
                label="Text"
                value={line.text}
                onChange={(e) => patchLine({ text: e.target.value }, `hdrtext:${line.id}`)}
                sx={{ ...filterInputSx, mb: 1 }}
              />
              {styleControls(line, (patch, tag) => patchLine(patch, `hdr${tag}:${line.id}`), { baseSize: line.fontSize || 14 })}
              <Box sx={{ display: "flex", gap: 0.5, mb: 1 }}>
                <Button size="small" disabled={lineIndex === 0} onClick={() => moveLine(-1)} sx={{ ...smallBtn, color: T.muted }}>Move up</Button>
                <Button size="small" disabled={lineIndex === header.lines.length - 1} onClick={() => moveLine(1)} sx={{ ...smallBtn, color: T.muted }}>Move down</Button>
                <Button
                  size="small"
                  color="error"
                  onClick={() => { setHeader((h) => ({ ...h, lines: h.lines.filter((l) => l.id !== line.id) })); setSelectedBlock("letterhead"); }}
                  sx={smallBtn}
                >
                  Delete line
                </Button>
              </Box>
            </>
          ) : null}
          <Box sx={{ display: "flex", gap: 1, mb: 0.5 }}>
            {numField("Left / right", partPos.x || 0, (v) => setPartPos({ ...partPos, x: Math.round(v) }, `hdrx:${hdrPart}`), { min: -2000, max: 2000, suffix: "px" })}
            {numField("Up / down", partPos.y || 0, (v) => setPartPos({ ...partPos, y: Math.round(v) }, `hdry:${hdrPart}`), { min: -2000, max: 2000, suffix: "px" })}
          </Box>
          <Button size="small" onClick={() => setPartPos({ x: 0, y: 0 })} sx={{ ...smallBtn, color: T.accent }}>
            Put back in place
          </Button>
        </>
      );
    };

    // Parts of the paper in page order: what each one is called and what it holds.
    const PARTS = [
      ["letterhead", "Header", "Logos and school name"],
      ["date", "Date", "The date at the top right"],
      ["heading", "Addressee & subject", "Dr. … and the REGULAR SALARY lines"],
      ["body", "Letter paragraph", "“Sir:” and the request paragraph"],
      ["table", "Table", "Column widths, row numbers, empty rows"],
      ["note", "Note", "The note under the table"],
      ["signatures", "Signatures", "Prepared by and the signatory"],
      ["footer", "Page footer", "Page number and your mark"],
    ];
    const partName = (id) => PARTS.find(([key]) => key === id)?.[1] || ABSTRACT_BLOCKS[id] || "Part";
    const selectedName = selectedElement
      ? (selectedElement.type === "image" ? "Picture" : "Text box")
      : hdrPart ? partLabel(hdrPart) : blockId ? partName(blockId) : "";

    /** One wording field showing the text actually printed; emptying it brings back the original. */
    const wordingField = (key, label, multiline = false) => {
      const changed = design.texts?.[key] != null && String(design.texts[key]).trim() && design.texts[key] !== templateTexts[key];
      return (
        <Box key={key} sx={{ mb: 1.25 }}>
          <TextField
            fullWidth
            size="small"
            multiline={multiline}
            label={label}
            value={design.texts?.[key] ?? templateTexts[key] ?? ""}
            onChange={(e) => setDesignText(key, e.target.value)}
            InputLabelProps={{ shrink: true }}
            sx={filterInputSx}
          />
          {changed && (
            <Button size="small" onClick={() => setDesignText(key, "")} sx={{ ...smallBtn, color: T.muted, py: 0, minWidth: 0 }}>
              Use original wording
            </Button>
          )}
        </Box>
      );
    };
    const hint = (text) => (
      <Typography sx={{ fontSize: "0.72rem", color: T.muted, lineHeight: 1.5, mb: 1.25 }}>{text}</Typography>
    );
    const goToStep3 = (
      <Button
        size="small"
        variant="outlined"
        onClick={() => { setDesignMode(false); setSelectedBlock(null); }}
        sx={{ ...smallBtn, mb: 1.25, color: "#1565c0", borderColor: "rgba(21,101,192,0.4)" }}
      >
        Go to step 3
      </Button>
    );

    /** "What you can change" for the selected part of the letter. */
    const renderBlockWording = () => {
      switch (blockId) {
        case "letterhead":
          return (
            <>
              <FormControlLabelLite label="Show the header" checked={design.showLetterhead} onChange={(v) => updateDesign({ showLetterhead: v })} />
              {renderHeaderOverview()}
            </>
          );
        case "date":
          return (
            <>
              <TextField
                fullWidth
                size="small"
                label="Date shown on the letter"
                value={letterDateText}
                onChange={(e) => setLetterDateText(e.target.value)}
                placeholder={abstractLayout[0]?.period ? abstractPeriodMeta(abstractLayout[0].year, abstractLayout[0].month).letterDate : "Today"}
                InputLabelProps={{ shrink: true }}
                helperText="Leave blank to print today's date. Used for this abstract only."
                sx={{ ...filterInputSx, mb: 1.25, "& .MuiFormHelperText-root": { fontFamily: T.poppins, fontSize: "0.65rem", mx: 0.5 } }}
              />
            </>
          );
        case "heading":
          return (
            <>
              {wordingField("addressee1", "Name (line 1)")}
              {wordingField("addressee2", "Position (line 2)")}
              {wordingField("addressee3", "Office (line 3)")}
              {hint("The subject on the right (e.g. FULL TIME) and the REGULAR SALARY / PERA lines are filled in automatically from the department and month.")}
            </>
          );
        case "body":
          return (
            <>
              {wordingField("salutation", "Greeting")}
              {wordingField("intro", "Paragraph, first line", true)}
              {wordingField("closing", "Paragraph, last line", true)}
              {hint("The middle line (“Without Pay for the month of …”) is filled in automatically from the month.")}
            </>
          );
        case "signatures":
          return (
            <>
              {wordingField("closingWord", "Closing (e.g. Very truly yours,)")}
              {wordingField("signerName", "Signatory name")}
              {wordingField("signerTitle", "Signatory position")}
              {hint("The “Prepared by” name and position are typed in step 3.")}
              {goToStep3}
            </>
          );
        case "note":
          return (
            <>
              {hint("The note text is typed in step 3 (one line per note).")}
              {goToStep3}
            </>
          );
        case "footer":
          return (
            <>
              <FormControlLabelLite label="Show the page footer" checked={design.showFooter} onChange={(v) => updateDesign({ showFooter: v })} />
              {hint("The page number is automatic. Your initials / mark is typed in step 3.")}
              {goToStep3}
            </>
          );
        case "table":
          return (
            <>
              <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, color: T.text, mb: 0.5 }}>Column widths</Typography>
              {hint("Drag the edge of a column heading on the paper, or type the width here.")}
              <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1, mb: 1 }}>
                {ABSTRACT_STANDARD_COLUMNS.map((label, i) => numField(
                  label,
                  Math.round(tableCols.base[i] * 10) / 10,
                  (v) => setDesign((prev) => {
                    const base = [...abstractTableColumns(prev).base];
                    base[i] = v;
                    return { ...prev, colWidths: base };
                  }, `colw:${i}`),
                  { min: 1.5, max: 120, step: 0.5 },
                ))}
              </Box>
              {(design.extraColumns || []).map((col) => (
                <Box key={col.id} sx={{ display: "flex", gap: 1, mb: 1, alignItems: "center" }}>
                  <TextField
                    size="small"
                    label="Added column"
                    value={col.label || ""}
                    onChange={(e) => setDesign((prev) => ({
                      ...prev,
                      extraColumns: (prev.extraColumns || []).map((c) => (c.id === col.id ? { ...c, label: e.target.value } : c)),
                    }), `collabel:${col.id}`)}
                    sx={{ ...filterInputSx, flex: 2, minWidth: 0 }}
                  />
                  {numField("Width", col.width ?? 12, (v) => setDesign((prev) => ({
                    ...prev,
                    extraColumns: (prev.extraColumns || []).map((c) => (c.id === col.id ? { ...c, width: v } : c)),
                  }), `colwx:${col.id}`), { min: 1.5, max: 120, step: 0.5 })}
                  <Tooltip title="Remove this column">
                    <IconButton
                      size="small"
                      onClick={() => setDesign((prev) => ({ ...prev, extraColumns: (prev.extraColumns || []).filter((c) => c.id !== col.id) }))}
                      sx={{ color: "#b3261e" }}
                    >
                      <BlockIcon sx={{ fontSize: 16 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              ))}
              <Box sx={{ display: "flex", gap: 1, mb: 2 }}>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => setDesign((prev) => ({
                    ...prev,
                    extraColumns: [...(prev.extraColumns || []), { id: Date.now().toString(36), label: "REMARKS", width: 14 }],
                  }))}
                  sx={{ ...smallBtn, flex: 1, color: "#1565c0", borderColor: "rgba(21,101,192,0.4)" }}
                >
                  Add a column
                </Button>
                <Button size="small" disabled={!design.colWidths} onClick={() => updateDesign({ colWidths: null })} sx={{ ...smallBtn, color: T.muted }}>
                  Original widths
                </Button>
              </Box>

              <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, color: T.text, mb: 0.75 }}>Row numbers</Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                fullWidth
                value={numbering.mode}
                onChange={(_, v) => { if (v) setNumbering({ mode: v }); }}
                sx={{ mb: 1, "& .MuiToggleButton-root": { textTransform: "none", fontFamily: T.poppins, fontSize: "0.7rem", py: 0.4 } }}
              >
                <ToggleButton value="continuous">1, 2, 3 … on every page</ToggleButton>
                <ToggleButton value="perPage">Start at 1 on each page</ToggleButton>
              </ToggleButtonGroup>
              <Box sx={{ display: "flex", gap: 1, mb: 2 }}>
                {numField("First number", numbering.start ?? 1, (v) => setNumbering({ start: Math.round(v) }, "numstart"), { min: 0, max: 9999 })}
              </Box>

              <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, color: T.text, mb: 0.5 }}>Empty rows after the names</Typography>
              <FormControlLabelLite
                label="Show all empty rows of the template"
                checked={numbering.blankRows == null}
                onChange={(v) => setNumbering({ blankRows: v ? null : 0 })}
              />
              {numbering.blankRows != null && (
                <Box sx={{ display: "flex", gap: 1, mt: 1 }}>
                  {numField("How many empty rows", numbering.blankRows, (v) => setNumbering({ blankRows: Math.round(v) }, "blankrows"), { min: 0, max: 40 })}
                </Box>
              )}
              <FormControlLabelLite label="Put numbers on empty rows" checked={numbering.numberBlanks !== false} onChange={(v) => setNumbering({ numberBlanks: v })} />
            </>
          );
        default:
          return null;
      }
    };

    return (
      <>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
          <Typography sx={{ fontSize: "0.95rem", fontWeight: 800, color: T.text, fontFamily: T.poppins }}>Change the layout</Typography>
          <Tooltip title="Undo every layout change and go back to the original look">
            <Button
              size="small"
              startIcon={<ResetIcon sx={{ fontSize: 15 }} />}
              onClick={() => {
                if (window.confirm("Go back to the original layout? All your layout changes will be removed.")) {
                  setDesign({ ...DEFAULT_ABSTRACT_DESIGN });
                  setSelectedBlock(null);
                }
              }}
              sx={{ ...smallBtn, color: T.muted }}
            >
              Start over
            </Button>
          </Tooltip>
        </Box>

        {selectedName ? (
          <>
            {/* What is being edited, always at the top so it is clear where the settings are. */}
            <Box sx={{ mt: 1.25, mb: 1.5, p: 1.25, borderRadius: "10px", bgcolor: "#1565c0", color: "#fff" }}>
              <Button
                size="small"
                startIcon={<ArrowBackIcon sx={{ fontSize: 15 }} />}
                onClick={() => setSelectedBlock(hdrPart ? "letterhead" : null)}
                sx={{ ...smallBtn, color: "#fff", opacity: 0.9, p: 0, minWidth: 0, mb: 0.5 }}
              >
                {hdrPart ? "Back to the header" : "Back to all parts"}
              </Button>
              <Typography sx={{ fontSize: "1rem", fontWeight: 800, fontFamily: T.poppins, lineHeight: 1.25 }}>
                Editing: {selectedName}
              </Typography>
              <Typography sx={{ fontSize: "0.7rem", opacity: 0.9, fontFamily: T.poppins }}>
                It has a blue box around it on the paper.
              </Typography>
            </Box>

            {selectedElement ? (
              <>
                {selectedElement.type === "text" ? (
                  <>
                    {section("Text")}
                    <TextField
                      fullWidth
                      multiline
                      minRows={2}
                      size="small"
                      label="Text"
                      value={selectedElement.text || ""}
                      onChange={(e) => patchElement(selectedElement.id, { text: e.target.value }, `eltext:${selectedElement.id}`)}
                      sx={{ ...filterInputSx, mb: 1 }}
                    />
                    {section("Look of the text")}
                    {styleControls(selectedElement, (patch, tag) => patchElement(selectedElement.id, patch, `el${tag}:${selectedElement.id}`), { baseSize: 14 })}
                    <ToggleButtonGroup
                      exclusive
                      size="small"
                      fullWidth
                      value={selectedElement.align || "left"}
                      onChange={(_, v) => { if (v) patchElement(selectedElement.id, { align: v }); }}
                      sx={{ mb: 1, "& .MuiToggleButton-root": { textTransform: "none", fontFamily: T.poppins, fontSize: "0.72rem", py: 0.4 } }}
                    >
                      <ToggleButton value="left">Left</ToggleButton>
                      <ToggleButton value="center">Center</ToggleButton>
                      <ToggleButton value="right">Right</ToggleButton>
                    </ToggleButtonGroup>
                  </>
                ) : (
                  <Button
                    size="small"
                    variant="outlined"
                    fullWidth
                    startIcon={<ImageIcon sx={{ fontSize: 16 }} />}
                    onClick={() => pickImage((src) => patchElement(selectedElement.id, { src }))}
                    sx={{ ...smallBtn, mb: 1, color: "#1565c0", borderColor: "rgba(21,101,192,0.4)" }}
                  >
                    Replace picture
                  </Button>
                )}
                {section("Place and size")}
                {hint("Drag it on the paper to move it; drag the small blue square to resize it.")}
                <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
                  {numField("From left", selectedElement.x, (v) => patchElement(selectedElement.id, { x: v }, `elx:${selectedElement.id}`), { min: -2000, max: 4000, suffix: "px" })}
                  {numField("From top", selectedElement.y, (v) => patchElement(selectedElement.id, { y: v }, `ely:${selectedElement.id}`), { min: -2000, max: 4000, suffix: "px" })}
                </Box>
                <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
                  {numField("Width", selectedElement.w, (v) => patchElement(selectedElement.id, { w: v }, `elw:${selectedElement.id}`), { min: 10, max: 2000, suffix: "px" })}
                  {numField("Height", selectedElement.h, (v) => patchElement(selectedElement.id, { h: v }, `elh:${selectedElement.id}`), { min: 10, max: 3000, suffix: "px" })}
                </Box>
                <Button size="small" color="error" variant="outlined" onClick={removeSelectedElement} sx={{ ...smallBtn, mt: 1 }}>
                  Delete this {selectedElement.type === "image" ? "picture" : "text box"}
                </Button>
              </>
            ) : hdrPart ? renderHeaderPart() : (
              <>
                {section(blockId === "letterhead" ? "Parts of the header" : blockId === "table" ? "Table settings" : "Wording")}
                {renderBlockWording()}

                {blockId !== "letterhead" && blockId !== "table" && (
                  <>
                    {section("Look of the text")}
                    {styleControls(
                      design.blockStyles?.[blockId] || {},
                      (patch, tag) => patchBlockStyle(blockId, patch, `blk${tag}:${blockId}`),
                      { withScale: true },
                    )}
                  </>
                )}

                {section("Move it")}
                {hint("Drag it on the paper, use the arrow keys, or type how far to move it.")}
                {blockId === "letterhead" && (
                  <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
                    {numField("Size", design.blockStyles?.letterhead?.scale ?? 100, (v) => patchBlockStyle("letterhead", { scale: v }, "blkscale:letterhead"), { min: 20, max: 300, step: 5, suffix: "%" })}
                  </Box>
                )}
                <Box sx={{ display: "flex", gap: 1, mb: 0.5 }}>
                  {numField("Left (−) / right (+)", blockPos.x || 0, (v) => moveBlock(blockId, { ...blockPos, x: Math.round(v) }, `posx:${blockId}`), { min: -2000, max: 2000, suffix: "px" })}
                  {numField("Up (−) / down (+)", blockPos.y || 0, (v) => moveBlock(blockId, { ...blockPos, y: Math.round(v) }, `posy:${blockId}`), { min: -3000, max: 3000, suffix: "px" })}
                </Box>
                <Button
                  size="small"
                  disabled={!blockPos.x && !blockPos.y}
                  onClick={() => moveBlock(blockId, { x: 0, y: 0 })}
                  sx={{ ...smallBtn, color: T.accent }}
                >
                  Put it back where it was
                </Button>
              </>
            )}
          </>
        ) : (
          <>
            <Box sx={{ mt: 1.25, p: 1.25, borderRadius: "10px", bgcolor: "rgba(21,101,192,0.06)", border: "1px solid rgba(21,101,192,0.2)" }}>
              <Typography sx={{ fontSize: "0.8rem", fontWeight: 700, color: "#0d47a1", fontFamily: T.poppins, lineHeight: 1.45 }}>
                Click any part of the paper on the right, or pick it below. Its settings will open here.
              </Typography>
              <Typography sx={{ fontSize: "0.68rem", color: "#0d47a1", opacity: 0.85, mt: 0.5 }}>
                Changes are saved on this computer automatically.
              </Typography>
            </Box>

            {section("What do you want to change?")}
            <Box sx={{ display: "flex", flexDirection: "column", border: `1px solid ${T.divider}`, borderRadius: "10px", overflow: "hidden" }}>
              {PARTS.map(([id, name, desc], i) => (
                <Box
                  key={id}
                  onClick={() => setSelectedBlock(id)}
                  sx={{
                    display: "flex", alignItems: "center", gap: 1, px: 1.25, py: 0.85, cursor: "pointer",
                    borderTop: i ? `1px solid ${T.divider}` : "none",
                    "&:hover": { bgcolor: "rgba(21,101,192,0.06)" },
                  }}
                >
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: "0.82rem", fontWeight: 700, color: T.text, fontFamily: T.poppins }}>{name}</Typography>
                    <Typography sx={{ fontSize: "0.68rem", color: T.muted, fontFamily: T.poppins }} noWrap>{desc}</Typography>
                  </Box>
                  <Typography sx={{ fontSize: "1rem", color: T.faint }}>›</Typography>
                </Box>
              ))}
            </Box>

            {section("Whole page")}
            <FormControl size="small" fullWidth sx={{ ...filterInputSx, mb: 1 }}>
              <Select value={design.paper} onChange={(e) => updateDesign({ paper: e.target.value })} sx={{ borderRadius: "8px" }}>
                {Object.entries(ABSTRACT_PAPER_SIZES).map(([key, p]) => (
                  <MenuItem key={key} value={key} sx={{ fontSize: "0.8rem" }}>Paper: {p.label}</MenuItem>
                ))}
              </Select>
            </FormControl>
            <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
              {num("Text size", "fontSize", { min: 8, max: 24, step: 0.5, suffix: "px" })}
              {num("Line spacing", "rowHeight", { min: 12, max: 40, suffix: "px" })}
            </Box>
            <Box sx={{ display: "flex", gap: 1, mb: 1 }}>
              {num("Space around the page", "marginMm", { min: 0, max: 40, suffix: "mm" })}
            </Box>
            <Button
              size="small"
              disabled={!Object.keys(design.offsets || {}).length}
              onClick={() => updateDesign({ offsets: {} })}
              sx={{ ...smallBtn, color: T.muted }}
            >
              Put every moved part back in place
            </Button>

            {section("Add something of your own")}
            <Box sx={{ display: "flex", gap: 1 }}>
              <Button
                variant="outlined"
                size="small"
                startIcon={<TextIcon sx={{ fontSize: 16 }} />}
                onClick={() => addElement("text")}
                sx={{ ...smallBtn, flex: 1, color: "#1565c0", borderColor: "rgba(21,101,192,0.4)" }}
              >
                Text box
              </Button>
              <Button
                variant="outlined"
                size="small"
                startIcon={<ImageIcon sx={{ fontSize: 16 }} />}
                onClick={() => pickImage((src, ratio) => addElement("image", { src, w: 160, h: Math.round(160 / (ratio || 1)) }))}
                sx={{ ...smallBtn, flex: 1, color: "#1565c0", borderColor: "rgba(21,101,192,0.4)" }}
              >
                Picture
              </Button>
            </Box>
          </>
        )}

        <Typography sx={{ fontSize: "0.64rem", color: T.faint, lineHeight: 1.6, mt: 2.5 }}>
          Shortcuts: <b>Ctrl+Z</b> undo · <b>Ctrl+Y</b> redo · <b>Arrow keys</b> move the selected part · <b>Esc</b> unselect.
          Wording and column widths also go into the Excel; fonts, moved parts, pictures and text boxes are for the screen and PDF.
        </Typography>
      </>
    );
  };
  // 15 cols: checkbox + audit + 13 data cols

  /** Dropdown option with how many records it has on the right ("General Administration … 13"). */
  const renderCountOption = (props, o) => (
    <li {...props} key={o.value}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, width: "100%" }}>
        <Typography sx={{ flex: 1, minWidth: 0, fontSize: "0.8rem", fontFamily: T.poppins }} noWrap>{o.label}</Typography>
        <Typography sx={{ fontSize: "0.72rem", fontWeight: 700, color: T.accent, fontFamily: T.poppins }}>{o.count}</Typography>
      </Box>
    </li>
  );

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
              {`Attendance results for ${filterSummary} — review, then send to payroll`}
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
              {
                label: activeEmployeeTotal != null ? "Employees / active" : "Records",
                tip: activeEmployeeTotal != null
                  ? `${shownEmployeeCount} employee${shownEmployeeCount === 1 ? "" : "s"} in the abstract out of ${activeEmployeeTotal} active employee${activeEmployeeTotal === 1 ? "" : "s"} (Employment Category${filterCategory !== "all" || filterDepartment !== "all" ? ", same filter" : ""}).`
                  : "",
                value: activeEmployeeTotal != null ? (
                  <>
                    {shownEmployeeCount}
                    <Box component="span" sx={{ color: T.faint, fontWeight: 600, fontSize: "0.85rem" }}> / {activeEmployeeTotal}</Box>
                  </>
                ) : displayRows.length,
                color: hasActiveFilter ? T.accent : T.text,
              },
              { label: "Deductions", value: deductionRows.length, color: T.accent },
              { label: "Covered", value: coveredRows.length, color: "#1e6b22" },
            ].map((s) => (
              <Tooltip key={s.label} title={s.tip || ""}>
              <Box sx={{ minWidth: 84, px: 1.5, py: 0.75, borderRadius: "10px", border: `1px solid ${T.divider}`, bgcolor: "#fff" }}>
                <Typography sx={{ fontSize: "1.05rem", fontWeight: 800, color: s.color, fontFamily: T.poppins, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>
                  {s.value}
                </Typography>
                <Typography sx={{ fontSize: "0.6rem", fontWeight: 700, color: T.faint, fontFamily: T.poppins, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                  {s.label}
                </Typography>
              </Box>
              </Tooltip>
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
          <Autocomplete
            size="small"
            options={filterDepartmentOptions}
            value={filterDepartmentOptions.find((o) => o.value === filterDepartment) || null}
            onChange={(_, o) => setFilterDepartment(o?.value ?? "all")}
            isOptionEqualToValue={(o, v) => o.value === v.value}
            disabled={allAbstractRows.length === 0}
            noOptionsText={!exportDirectory.loaded ? "Loading…" : exportDirectory.failed ? "Could not load departments" : "No departments found"}
            renderOption={(props, o) => renderCountOption(props, o)}
            sx={{ minWidth: 190, flex: "1 1 190px", maxWidth: 280 }}
            renderInput={(params) => <TextField {...params} placeholder="All departments" sx={filterInputSx} />}
          />
          <Autocomplete
            size="small"
            options={filterCategoryOptions}
            value={filterCategoryOptions.find((o) => o.value === filterCategory) || null}
            onChange={(_, o) => setFilterCategory(o?.value ?? "all")}
            isOptionEqualToValue={(o, v) => o.value === v.value}
            disabled={allAbstractRows.length === 0}
            noOptionsText={!exportDirectory.loaded ? "Loading…" : exportDirectory.failed ? "Could not load categories" : "No categories found"}
            renderOption={(props, o) => renderCountOption(props, o)}
            sx={{ minWidth: 220, flex: "1 1 220px", maxWidth: 320 }}
            renderInput={(params) => <TextField {...params} placeholder="All categories (e.g. General Administration)" sx={filterInputSx} />}
          />
          <FormControl size="small" sx={{ ...filterInputSx, minWidth: 170 }} disabled={allAbstractRows.length === 0}>
            <Select value={sortBy} onChange={(e) => setSortBy(e.target.value)} sx={{ borderRadius: "8px" }}>
              <MenuItem value="nameAsc">Surname A → Z</MenuItem>
              <MenuItem value="nameDesc">Surname Z → A</MenuItem>
              <MenuItem value="deductionDesc">Biggest deduction first</MenuItem>
              <MenuItem value="empNo">Employee number</MenuItem>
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
                onClick={() => { fetchPayrollExistingPeriodKeys(); loadForwardedKeys(); }}
                disabled={refreshingKeys}
                sx={{ border: `1px solid ${T.divider}`, borderRadius: "8px", color: T.muted, "&:hover": { color: T.accent, borderColor: T.accentBorder, bgcolor: T.accentFaint } }}
              >
                {refreshingKeys ? <CircularProgress size={14} sx={{ color: T.accent }} /> : <RefreshIcon sx={{ fontSize: 16 }} />}
              </IconButton>
            </span>
          </Tooltip>

          <Tooltip title={periodAbstractRows.length === 0 ? "No employees in this period" : "View the abstract form for this month, choose who is on it, and export it to Excel"}>
            <span>
              <Button
                size="small"
                variant="outlined"
                startIcon={exportingExcel ? <CircularProgress size={11} sx={{ color: T.accent }} /> : <DescriptionIcon sx={{ fontSize: 15 }} />}
                onClick={openExportDialog}
                disabled={exportingExcel || periodAbstractRows.length === 0}
                sx={{
                  fontSize: "0.74rem", fontWeight: 700, textTransform: "none", fontFamily: T.poppins,
                  color: T.accent, borderColor: alpha(T.accent, 0.35), borderRadius: "8px", px: 1.5, py: 0.55, bgcolor: "#fff",
                  "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent },
                }}
              >
                Preview & download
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
          {/* Selection row + how to read the table */}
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
            <Typography sx={{ fontSize: "0.7rem", color: T.muted, fontFamily: T.poppins }}>
              <Box component="span" sx={{ fontWeight: 700, color: T.text }}>DD · HH · MM</Box> = time deducted from salary, using each employee's day length from Employment Category. Click a row to see the original attendance data.
            </Typography>
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, overflow: "auto", bgcolor: "#fff" }}>
            {(() => {
              const head = { fontFamily: T.poppins, fontSize: "0.66rem", fontWeight: 800, color: `${T.text} !important`, bgcolor: "#f4efef !important", letterSpacing: "0.03em", textTransform: "uppercase", py: 1, borderBottom: `1px solid ${T.accentBorder}`, borderRight: `1px solid ${T.divider}`, lineHeight: 1.3, verticalAlign: "bottom" };
              const cell = { fontFamily: T.poppins, fontSize: "0.8rem", color: T.text, py: 0.75, borderBottom: `1px solid ${T.divider}`, borderRight: `1px solid ${T.divider}`, verticalAlign: "top" };
              const num = { ...cell, textAlign: "center", fontVariantNumeric: "tabular-nums", fontWeight: 800, fontSize: "1rem" };
              const COLS = 9;
              return (
                <Table size="small" stickyHeader sx={{ minWidth: 940, tableLayout: "fixed" }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ ...head, width: 64 }} />
                      <TableCell sx={{ ...head, width: 44, textAlign: "center" }}>No.</TableCell>
                      <TableCell sx={{ ...head, width: "33%" }}>Name</TableCell>
                      <TableCell sx={{ ...head }}>Inclusive dates of ABS / UND / Leave w/o pay</TableCell>
                      <TableCell sx={{ ...head, width: "14%" }}>Official time</TableCell>
                      <TableCell sx={{ ...head, width: 52, textAlign: "center" }}>DD</TableCell>
                      <TableCell sx={{ ...head, width: 52, textAlign: "center" }}>HH</TableCell>
                      <TableCell sx={{ ...head, width: 52, textAlign: "center" }}>MM</TableCell>
                      <TableCell sx={{ ...head, width: 40, borderRight: "none" }} />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {pagedRows.map((merged, idx) => {
                      const rowKey = merged.key;
                      const isManual = !!merged.isManual;
                      const sent = isRowAlreadySent(merged);
                      const payrollDone = isRowAlreadyInPayrollProcessing(merged);
                      const open = auditExpandedKeys.has(rowKey);
                      const sourceRows = Array.isArray(merged.abstractSourceRows) ? merged.abstractSourceRows : [];
                      const activeRows = sourceRows.filter((r) => !isAttendanceRowVoided(r));
                      const origH = toNum(merged.originalHours);
                      const leaveH = toNum(merged.leaveHoursUsed);
                      const unpaidH = toNum(merged.unpaidHours);
                      const status = abstractStatusMeta(merged, isManual);
                      const dhm = splitDHM(merged.allVoided ? 0 : unpaidH, merged.deductionDayHours);
                      const detail = listDetails[rowKey];
                      const dhmColor = merged.allVoided ? T.faint : unpaidH > 0 ? T.accent : T.faint;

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

                      const textOrDash = (v) => (v && String(v).trim() ? v : "—");
                      const datesText = isManual
                        ? "Manually staged — no attendance records."
                        : detail ? textOrDash(detail.autoDates) : listDetailsLoading ? "Loading…" : "—";
                      const timeText = isManual ? "—" : detail ? textOrDash(detail.officialTime) : listDetailsLoading ? "Loading…" : "—";

                      return (
                        <React.Fragment key={rowKey}>
                          <TableRow
                            hover
                            onClick={() => toggleAuditExpand(rowKey)}
                            sx={{
                              cursor: "pointer",
                              opacity: merged.allVoided ? 0.6 : 1,
                              bgcolor: open ? "#fbf7f7" : isManual ? T.manualBg : "transparent",
                              "& > td": open ? { borderBottomColor: "transparent" } : {},
                            }}
                          >
                            <TableCell sx={{ ...cell, textAlign: "center", px: 0.5 }} onClick={(e) => e.stopPropagation()}>
                              {sent ? (
                                <Tooltip title="Sent to payroll this session.">
                                  <Chip label="✓ Sent" size="small" sx={{ height: 20, fontSize: "0.6rem", fontWeight: 700, bgcolor: T.sentChipBg, color: T.sentChipColor, border: `1px solid ${T.sentChipBorder}`, fontFamily: T.poppins }} />
                                </Tooltip>
                              ) : payrollDone ? (
                                <Tooltip title="Already in Payroll Processing for this period. Remove it there to re-send.">
                                  <Chip label="In payroll" size="small" sx={{ height: 20, fontSize: "0.58rem", fontWeight: 700, bgcolor: T.payrollDoneBg, color: T.payrollDoneColor, border: `1px solid ${T.payrollDoneBorder}`, fontFamily: T.poppins }} />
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
                            </TableCell>
                            <TableCell sx={{ ...cell, textAlign: "center", color: T.muted, fontVariantNumeric: "tabular-nums" }}>
                              {page * rowsPerPage + idx + 1}
                            </TableCell>
                            <TableCell sx={cell}>
                              <Typography sx={{ fontSize: "0.94rem", fontWeight: 700, color: T.text, fontFamily: T.poppins, lineHeight: 1.3 }}>
                                {merged.name ?? "—"}
                              </Typography>
                              {/* Second line: status tag first (always in the same spot), then employee # and period. */}
                              <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 0.75, rowGap: 0.25, mt: 0.35 }}>
                                <Tooltip title={status.tip || ""}>
                                  <Box
                                    component="span"
                                    sx={{
                                      display: "inline-flex", alignItems: "center", height: 20, px: 0.9, borderRadius: "5px",
                                      bgcolor: alpha(status.color, 0.1), color: status.color,
                                      fontSize: "0.68rem", fontWeight: 700, fontFamily: T.poppins, whiteSpace: "nowrap", letterSpacing: "0.01em",
                                    }}
                                  >
                                    {status.label}
                                  </Box>
                                </Tooltip>
                                <Typography sx={{ fontSize: "0.74rem", color: T.faint, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums" }}>
                                  #{merged.employeeNumber ?? "—"}{merged.period ? ` · ${merged.period}` : ""}
                                </Typography>
                                {!merged.allVoided && merged.voidedCount > 0 && (
                                  <Tooltip title={`${merged.voidedCount} entr${merged.voidedCount === 1 ? "y was" : "ies were"} voided and ${merged.voidedCount === 1 ? "is" : "are"} not counted.`}>
                                    <Box component="span" sx={{ px: 0.75, borderRadius: "5px", bgcolor: "rgba(0,0,0,0.06)", fontSize: "0.7rem", fontWeight: 700, color: T.muted, fontFamily: T.poppins }}>
                                      {merged.voidedCount} voided
                                    </Box>
                                  </Tooltip>
                                )}
                                {toNum(merged.borrowedHours) > 0 && (
                                  <Tooltip title="Covered by pending credits settlement. Not charged to payroll; settled from the employee's next earnings or converted to leave without pay.">
                                    <Box component="span" sx={{ px: 0.75, borderRadius: "5px", bgcolor: "#fbefd8", border: "1px solid #efd39b", fontSize: "0.7rem", fontWeight: 700, color: "#a8680f", fontFamily: T.poppins }}>
                                      Pending {fmtHM(merged.borrowedHours)}
                                    </Box>
                                  </Tooltip>
                                )}
                              </Box>
                            </TableCell>
                            <TableCell sx={{ ...cell, whiteSpace: "pre-line", fontSize: "0.86rem", color: detail || isManual ? T.text : T.faint }}>
                              {datesText}
                            </TableCell>
                            <TableCell sx={{ ...cell, whiteSpace: "pre-line", fontSize: "0.86rem", color: detail ? T.text : T.faint }}>
                              {timeText}
                            </TableCell>
                            <TableCell sx={{ ...num, color: dhmColor }}>{dhm.dd}</TableCell>
                            <TableCell sx={{ ...num, color: dhmColor }}>{dhm.hh}</TableCell>
                            <TableCell sx={{ ...num, color: dhmColor }}>{dhm.mm}</TableCell>
                            <TableCell sx={{ ...cell, borderRight: "none", px: 0.5 }}>
                              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end" }}>
                                <Tooltip title={open ? "Hide details" : "Show the original data used for this deduction"}>
                                  <ExpandMoreIcon sx={{ fontSize: 20, color: T.faint, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.18s ease" }} />
                                </Tooltip>
                              </Box>
                            </TableCell>
                          </TableRow>

                          {open && (
                            <TableRow>
                              {/* The empty cell keeps the details lined up with the Name column. */}
                              <TableCell colSpan={2} sx={{ p: 0, bgcolor: "#fbf7f7", borderBottom: `1px solid ${T.accentBorder}` }} />
                              <TableCell colSpan={COLS - 2} sx={{ px: 2, py: 0, bgcolor: "#fbf7f7", borderBottom: `1px solid ${T.accentBorder}` }}>
                                <Box sx={{ pt: 0.75, pb: 1.5, maxWidth: 1040 }}>
                                  {sourceRows.length > 0 ? (
                                    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 1.5 }}>
                                      <DeductionSummaryBox
                                        title="Tardiness"
                                        totalLabel="Total time late or undertime"
                                        noneText="No tardiness this month."
                                        rows={sourceRows.filter((r) => String(r.source_type || "").trim().toUpperCase() === "TARDINESS")}
                                      />
                                      <DeductionSummaryBox
                                        title="Absences"
                                        totalLabel="Total time absent"
                                        noneText="No absences this month."
                                        rows={sourceRows.filter((r) => String(r.source_type || "").trim().toUpperCase() !== "TARDINESS")}
                                      />
                                    </Box>
                                  ) : (
                                    <Typography sx={{ fontSize: "0.88rem", color: T.muted, fontFamily: T.poppins }}>
                                      Manually added. There are no attendance records for this row.
                                    </Typography>
                                  )}
                                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap", mt: 0.75 }}>
                                    <Typography sx={{ fontSize: "0.78rem", color: T.muted, fontFamily: T.poppins }}>
                                      Recorded on {fmtCreatedAt(merged.createdAt)}. One day is {toNum(merged.deductionDayHours) || WH} hours.
                                    </Typography>
                                    {isManual && onRemoveManual && (
                                      <Button
                                        size="small"
                                        variant="outlined"
                                        color="error"
                                        startIcon={<BlockIcon sx={{ fontSize: 14 }} />}
                                        onClick={() => onRemoveManual(merged)}
                                      >
                                        Remove from Abstract
                                      </Button>
                                    )}
                                    {!isManual && (
                                      <Tooltip title={voidReason || (hasCreditVoid ? "Void — roll back this employee's deductions, earnings, salary deductions and pending credits settlements for the leave, SC or CTO (same as Leave Assignment → Void)." : "Void this salary deduction — it is taken off payroll and the days can be deducted again.")}>
                                        <span>
                                          <Button
                                            size="small"
                                            variant="outlined"
                                            disabled={Boolean(voidReason)}
                                            startIcon={<BlockIcon sx={{ fontSize: 14 }} />}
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
                                            sx={{ fontFamily: T.poppins, fontSize: "0.82rem", fontWeight: 700, textTransform: "none", py: 0.3, px: 1.25, color: "#c62828", borderColor: "rgba(198,40,40,0.45)", "&:hover": { borderColor: "#c62828", bgcolor: "rgba(198,40,40,0.06)" } }}
                                          >
                                            Void this record
                                          </Button>
                                        </span>
                                      </Tooltip>
                                    )}
                                    {!merged.allVoided && unpaidH > 0 && (
                                      <Box sx={{ ml: "auto", textAlign: "right", fontFamily: T.poppins, color: T.accent, lineHeight: 1.3 }}>
                                        <Box sx={{ display: "flex", alignItems: "baseline", justifyContent: "flex-end", gap: 1 }}>
                                          <Box sx={{ fontSize: "0.88rem", fontWeight: 700 }}>Total deducted from salary</Box>
                                          <Box sx={{ fontSize: "1.2rem", fontWeight: 800, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{fmtHrsMins(unpaidH)}</Box>
                                        </Box>
                                        {fmtDaysWords(unpaidH, merged.deductionDayHours) && <Box sx={{ fontSize: "0.82rem", color: T.text }}>Equal to {fmtDaysWords(unpaidH, merged.deductionDayHours)}</Box>}
                                      </Box>
                                    )}
                                  </Box>
                                </Box>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              );
            })()}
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

      {/* ── Abstract form: pick who is on it, see the exact letter, export ── */}
      <Dialog
        open={exportDialogOpen}
        disableEscapeKeyDown
        onClose={() => { if (!exportingExcel) setExportDialogOpen(false); }}
        fullScreen
      >
        <Box sx={{ display: "flex", flexDirection: "column", height: "100%", fontFamily: T.poppins }}>
          {/* Top bar */}
          <Box
            sx={{
              px: 2.5, py: 1.25, display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap",
              borderBottom: `1px solid ${T.divider}`, bgcolor: "#fff",
            }}
          >
            <Button
              startIcon={<ArrowBackIcon sx={{ fontSize: 18 }} />}
              onClick={() => { setDesignMode(false); setSelectedBlock(null); setExportDialogOpen(false); }}
              disabled={exportingExcel || exportingPdf}
              sx={{ textTransform: "none", color: T.text, fontFamily: T.poppins, fontWeight: 700, fontSize: "0.85rem" }}
            >
              Back
            </Button>
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <Typography sx={{ fontSize: "1.05rem", fontWeight: 800, color: T.text, fontFamily: T.poppins, lineHeight: 1.25 }}>
                {designMode ? "Change the layout" : `Print the Abstract — ${exportPeriodLabel}`}
              </Typography>
              <Typography sx={{ fontSize: "0.78rem", color: needsPreparedName && exportDraft.length && !designMode ? T.accent : T.muted, fontFamily: T.poppins, fontWeight: needsPreparedName && exportDraft.length && !designMode ? 700 : 400 }}>
                {designMode
                  ? "Click a part of the paper to change it, or drag it to move it. Press \"Done\" when finished."
                  : !exportDraft.length
                    ? "Follow steps 1 to 3 on the left."
                    : needsPreparedName
                      ? "Almost done: type your name in \"Prepared by\" (step 3 on the left), then save."
                      : `${exportDraft.length} employee${exportDraft.length === 1 ? "" : "s"} on the paper. The paper on the right is exactly what will print.`}
              </Typography>
            </Box>
            {designMode && (
              <Box sx={{ display: "flex", gap: 0.5 }}>
                <Tooltip title="Undo the last design change (Ctrl+Z)">
                  <span>
                    <Button size="small" startIcon={<UndoIcon sx={{ fontSize: 17 }} />} onClick={undoDesign} disabled={!canUndo}
                      sx={{ textTransform: "none", fontFamily: T.poppins, color: T.muted }}>
                      Undo
                    </Button>
                  </span>
                </Tooltip>
                <Tooltip title="Redo the change you undid (Ctrl+Y)">
                  <span>
                    <Button size="small" startIcon={<RedoIcon sx={{ fontSize: 17 }} />} onClick={redoDesign} disabled={!canRedo}
                      sx={{ textTransform: "none", fontFamily: T.poppins, color: T.muted }}>
                      Redo
                    </Button>
                  </span>
                </Tooltip>
              </Box>
            )}
            {designMode ? (
              <Button
                variant="contained"
                onClick={() => { setDesignMode(false); setSelectedBlock(null); }}
                sx={{
                  textTransform: "none", fontFamily: T.poppins, fontWeight: 700, borderRadius: "8px", boxShadow: "none",
                  bgcolor: "#1565c0", color: "#fff", px: 2.5, "&:hover": { bgcolor: "#0d47a1", boxShadow: "none" },
                }}
              >
                Done
              </Button>
            ) : (
              <>
                {/* Rarely needed, so it is a plain link rather than a big button. */}
                <Button
                  size="small"
                  startIcon={<LayoutIcon sx={{ fontSize: 16 }} />}
                  onClick={() => { setDesignMode(true); setSelectedBlock(null); }}
                  disabled={exportingExcel || exportingPdf}
                  sx={{ textTransform: "none", fontFamily: T.poppins, fontWeight: 600, color: T.muted, fontSize: "0.78rem" }}
                >
                  Change layout
                </Button>
                <Button
                  variant="contained"
                  startIcon={exportingPdf ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : <PdfIcon sx={{ fontSize: 18 }} />}
                  onClick={handleExportPdf}
                  disabled={exportBusy || !templateStructure}
                  sx={{
                    textTransform: "none", fontFamily: T.poppins, fontWeight: 700, fontSize: "0.85rem", px: 2.25, py: 0.9,
                    bgcolor: T.accent, boxShadow: "none", borderRadius: "8px",
                    "&:hover": { bgcolor: T.accentDark, boxShadow: "none" },
                    "&.Mui-disabled": { bgcolor: alpha(T.accent, 0.35), color: "#fff" },
                  }}
                >
                  {exportingPdf ? "Saving…" : "Save as PDF"}
                </Button>
                <Button
                  variant="outlined"
                  startIcon={exportingExcel ? <CircularProgress size={14} sx={{ color: T.accent }} /> : <DownloadIcon sx={{ fontSize: 18 }} />}
                  onClick={handleExportExcel}
                  disabled={exportBusy}
                  sx={{
                    textTransform: "none", fontFamily: T.poppins, fontWeight: 700, fontSize: "0.85rem", px: 2, py: 0.85, borderRadius: "8px",
                    color: T.accent, borderColor: alpha(T.accent, 0.4), "&:hover": { bgcolor: T.accentFaint, borderColor: T.accent },
                  }}
                >
                  {exportingExcel ? "Saving…" : "Save as Excel"}
                </Button>
              </>
            )}
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: { xs: "column", md: "row" } }}>
            {/* Left: who is on the form */}
            <Box
              ref={leftPanelRef}
              sx={{
                width: { xs: "100%", md: 360 }, flexShrink: 0, overflowY: "auto", p: 2,
                borderRight: { md: `1px solid ${T.divider}` }, borderBottom: { xs: `1px solid ${T.divider}`, md: "none" },
                bgcolor: "#fff", maxHeight: { xs: "45%", md: "none" },
              }}
            >
              {designMode ? renderLayoutPanel() : (
              <>
              <StepTitle n={1}>Choose a department</StepTitle>
              <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontFamily: T.poppins, mb: 0.75 }}>
                {"Or switch to “Employment Category” to pick by category."}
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
                  mb: 1.25,
                  "& .MuiToggleButton-root": {
                    textTransform: "none", fontFamily: T.poppins, fontSize: "0.72rem", fontWeight: 700, px: 1.25,
                    color: T.muted, borderColor: T.accentBorder,
                    "&.Mui-selected": { color: "#fff", bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } },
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
                            {o.count ? `${o.count} in abstract` : "none"}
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
                          {o.count ? `${o.count} in abstract` : "none"}
                        </Typography>
                      </Box>
                    </li>
                  )}
                  noOptionsText={!exportDirectory.loaded ? "Loading…" : "No departments in the Department Table"}
                  renderInput={(params) => (
                    <TextField {...params} label="Department" placeholder="Select a department" />
                  )}
                  sx={{ ...filterInputSx, mb: 1.5 }}
                />
              )}

              <Box sx={{ mt: 1 }}>
                <StepTitle
                  n={2}
                  right={exportCandidates.length > 0 ? (
                    <Typography sx={{ fontSize: "0.72rem", fontWeight: 700, color: T.accent, fontFamily: T.poppins, whiteSpace: "nowrap" }}>
                      {exportPicked.size} of {exportCandidates.length}
                    </Typography>
                  ) : null}
                >
                  Tick the names to print
                </StepTitle>
              </Box>
              {!hasExportSelection ? (
                <Typography sx={{ fontSize: "0.74rem", color: T.muted, mb: 1.5, lineHeight: 1.5 }}>
                  Select a department or tick employment categories to list the employees in the abstract.
                </Typography>
              ) : exportCandidates.length === 0 ? (
                <Typography sx={{ fontSize: "0.74rem", color: T.muted, mb: 1.5, lineHeight: 1.5 }}>
                  No one in this {exportBy === "category" ? "category" : "department"} is in the abstract for {exportPeriodLabel}.
                </Typography>
              ) : (
                <Box sx={{ mb: 1.75 }}>
                  <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", mb: 0.75 }}>
                    {[
                      { label: "With deduction only", keys: exportCandidates.filter((r) => r.isDeduction).map((r) => r.key) },
                      { label: "Select all", keys: exportCandidates.map((r) => r.key) },
                      { label: "Clear", keys: [] },
                    ].map((preset) => (
                      <Button
                        key={preset.label}
                        size="small"
                        variant="outlined"
                        disabled={exportingExcel}
                        onClick={() => setExportPicked(new Set(preset.keys))}
                        sx={{
                          textTransform: "none", fontFamily: T.poppins, fontSize: "0.68rem", fontWeight: 700, py: 0.2, px: 1,
                          borderRadius: "999px", color: T.accent, borderColor: T.accentBorder,
                          "&:hover": { borderColor: T.accent, bgcolor: T.accentFaint },
                        }}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </Box>
                  {exportCandidates.length > 8 && (
                    <TextField
                      size="small"
                      fullWidth
                      placeholder="Find a name…"
                      value={pickSearch}
                      onChange={(e) => setPickSearch(e.target.value)}
                      sx={{ ...filterInputSx, mb: 0.75 }}
                      InputProps={{
                        startAdornment: (
                          <InputAdornment position="start">
                            <SearchIcon sx={{ fontSize: 15, color: T.faint }} />
                          </InputAdornment>
                        ),
                      }}
                    />
                  )}
                  <Box sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: "10px", overflow: "hidden" }}>
                    {exportCandidates
                      .filter((row) => {
                        const q = pickSearch.trim().toLowerCase();
                        return !q || String(row.name || "").toLowerCase().includes(q) || String(row.employeeNumber || "").includes(q);
                      })
                      .map((row, i) => {
                        const on = exportPicked.has(row.key);
                        const edited = dateEdits[row.key] != null && dateEdits[row.key] !== exportDetails[row.key]?.autoDates;
                        return (
                          <Box
                            key={row.key}
                            onClick={() => { if (!exportingExcel) togglePicked(row.key); }}
                            sx={{
                              display: "flex", alignItems: "center", gap: 0.75, pl: 0.5, pr: 1.25, py: 0.4, cursor: "pointer",
                              borderTop: i ? `1px solid ${T.divider}` : "none",
                              bgcolor: on ? T.accentFaint : "#fff",
                              "&:hover": { bgcolor: on ? alpha(T.accent, 0.08) : "rgba(0,0,0,0.02)" },
                            }}
                          >
                            <Checkbox size="small" checked={on} tabIndex={-1} sx={{ p: 0.5, color: T.accent, "&.Mui-checked": { color: T.accent } }} />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: T.text, fontFamily: T.poppins, lineHeight: 1.3 }} noWrap>
                                {row.name || "—"}
                              </Typography>
                              <Typography component="div" sx={{ fontSize: "0.63rem", color: T.faint, fontFamily: T.poppins }}>
                                #{row.employeeNumber}
                                {edited ? (
                                  <>
                                    {" · text changed · "}
                                    <Box
                                      component="span"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setDateEdits((prev) => { const next = { ...prev }; delete next[row.key]; return next; });
                                      }}
                                      sx={{ color: T.accent, textDecoration: "underline", cursor: "pointer" }}
                                    >
                                      undo
                                    </Box>
                                  </>
                                ) : null}
                              </Typography>
                            </Box>
                            {/* Only the people with a deduction are flagged, so they stand out. */}
                            {row.isDeduction && (
                              <Chip
                                size="small"
                                label="With deduction"
                                sx={{
                                  height: 20, fontSize: "0.62rem", fontFamily: T.poppins, fontWeight: 700,
                                  bgcolor: T.salaryChipBg, color: T.salaryChipColor, border: `1px solid ${T.salaryChipBorder}`,
                                }}
                              />
                            )}
                          </Box>
                        );
                      })}
                  </Box>
                </Box>
              )}

              <StepTitle n={3}>Note and your name</StepTitle>
              <TextField
                fullWidth
                size="small"
                multiline
                minRows={3}
                maxRows={8}
                label="Note (optional)"
                placeholder={"e.g. September 28 - Suspended 1pm only \"Family Day\""}
                value={exportNotes}
                onChange={(e) => setExportNotes(e.target.value)}
                helperText="Press Enter to start a new line. Every line is printed under the table."
                sx={{ ...filterInputSx, mb: 1.25, "& .MuiFormHelperText-root": { fontFamily: T.poppins, fontSize: "0.62rem", mx: 0.5 } }}
              />
              <TextField
                fullWidth
                size="small"
                label="Prepared by (your name)"
                required
                error={needsPreparedName && exportDraft.length > 0}
                value={preparedName}
                onChange={(e) => setPreparedName(e.target.value)}
                placeholder="e.g. Maria Angelyca Lumpayao"
                sx={{ ...filterInputSx, mb: 1.25 }}
              />
              <TextField
                fullWidth
                size="small"
                label="Position / designation"
                value={preparedTitle}
                onChange={(e) => setPreparedTitle(e.target.value)}
                placeholder={DEFAULT_PREPARED_TITLE}
                sx={{ ...filterInputSx, mb: 1.25 }}
              />
              <TextField
                fullWidth
                size="small"
                label="Your initials / mark (optional)"
                value={preparedCode}
                onChange={(e) => setPreparedCode(e.target.value)}
                placeholder="e.g. hns123"
                helperText="Printed small at the bottom right of every page. Leave blank for none."
                inputProps={{ maxLength: 20 }}
                sx={{ ...filterInputSx, "& .MuiFormHelperText-root": { fontFamily: T.poppins, fontSize: "0.62rem", mx: 0.5 } }}
              />
              </>
              )}
            </Box>

            {/* Right: the abstract itself */}
            <Box sx={{ flex: 1, minWidth: 0, overflow: "auto", bgcolor: "#e8e6e3", p: { xs: 1.5, md: 3 } }}>
              {overflowCount > 0 && (
                <Alert severity="warning" sx={{ mb: 2, fontFamily: T.poppins, fontSize: "0.76rem", borderRadius: "10px" }}>
                  {overflowCount} employee{overflowCount === 1 ? " does not" : "s do not"} fit on the abstract template pages and will be left out of the Excel. Untick some, or export the departments separately.
                </Alert>
              )}
              {templateError ? (
                <Alert severity="error" sx={{ fontFamily: T.poppins, fontSize: "0.78rem", borderRadius: "10px" }}>{templateError}</Alert>
              ) : !templateStructure || (loadingDetails && !exportDraft.length && exportPicked.size > 0) ? (
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1, py: 8 }}>
                  <CircularProgress size={18} sx={{ color: T.accent }} />
                  <Typography sx={{ fontSize: "0.8rem", color: T.muted, fontFamily: T.poppins }}>Building the abstract…</Typography>
                </Box>
              ) : !exportDraft.length ? (
                <Box sx={{ textAlign: "center", py: 8, px: 2 }}>
                  <DescriptionIcon sx={{ fontSize: 40, color: alpha(T.accent, 0.35) }} />
                  <Typography sx={{ fontSize: "0.85rem", fontWeight: 700, color: T.text, fontFamily: T.poppins, mt: 1 }}>
                    Nothing on the abstract yet
                  </Typography>
                  <Typography sx={{ fontSize: "0.75rem", color: T.muted, fontFamily: T.poppins, mt: 0.5 }}>
                    {hasExportSelection
                      ? "Tick employees on the left — those with deductions and anyone else you want listed."
                      : "Choose a department or employment categories on the left."}
                  </Typography>
                </Box>
              ) : (
                <AbstractFormPages
                  structure={templateStructure}
                  layout={abstractLayout}
                  preparedBy={{ name: preparedName, title: preparedTitle, code: preparedCode }}
                  notes={exportNotes}
                  rawDates={Object.fromEntries(exportDraft.map((item) => [item.key, item.dates]))}
                  editable={!exportingExcel}
                  onEditDates={(key, value) => setDateEdits((prev) => ({ ...prev, [key]: value }))}
                  extraValues={extraCells}
                  onEditExtra={(colId, key, value) => setExtraCells((prev) => ({ ...prev, [`${colId}|${key}`]: value }))}
                  design={design}
                  designMode={designMode}
                  selected={selectedBlock}
                  onSelect={setSelectedBlock}
                  onDesignChange={setDesign}
                />
              )}
            </Box>
          </Box>
        </Box>
        {/* Off-screen copy at the exact paper size, only while the PDF is being made. */}
        {exportingPdf && templateStructure && (
          <Box ref={pdfRef} aria-hidden sx={{ position: "fixed", left: -100000, top: 0, pointerEvents: "none" }}>
            <AbstractFormPages
              fixedWidth
              structure={templateStructure}
              layout={abstractLayout}
              design={design}
              preparedBy={{ name: preparedName, title: preparedTitle, code: preparedCode }}
              notes={exportNotes}
              editable={false}
              extraValues={extraCells}
            />
          </Box>
        )}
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
