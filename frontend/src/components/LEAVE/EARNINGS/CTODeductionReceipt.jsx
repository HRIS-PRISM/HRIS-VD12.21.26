// ─── CTODeductionReceipt.jsx — Updated ───────────────────────────────────────
// Changes:
//  1. Step 1 cards are now collapsible dropdown panels (accordion-style)
//  2. Step 2 number circle is now visible (#2)
//  3. Step 3 restyled to match Step 1/2 aesthetics
//  4. AttendanceSummary tip text is compact/professional (applied via prop pattern)
//  5. Half-day/absent info is shown in EditModal via a tip banner
//  FIX: VL is now force-injected into absenceOptionsUi and tardinessOptionsUi
//       so employees without VL in /api/deductions/options still see it as an option.

import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";
import API_BASE_URL from "../../../apiConfig";
import { BorrowChoice } from "./BorrowChoice";
import { postBorrow, borrowErrorMessage, fetchBorrowSummary } from "./borrowApi";
import { isScEarningVoided } from "../serviceCreditBalanceUtils";
import { hoursToConverterDecimal } from "../../../utils/workingHoursConvert";
import {
  D,
  DeductionDialog,
  DSection,
  EmployeeStrip,
  Tag,
  StatRow,
  AmountLine,
  BalanceAfter,
  NoteToggle,
  ConfirmBlock,
  DialogFooter,
  hoursToClock,
} from "./DeductionDialogKit";
import { applyCategoryToDeductionOptions } from "../../../utils/cscLeaveRules";
import {
  employmentCategoryAllowsCompensatoryTimeOff,
  employmentCategoryLabel,
} from "../../../utils/earningsEmpCatRules";
import {
  Box,
  Typography,
  CircularProgress,
  Chip,
  Button,
  Tooltip,
  Select,
  MenuItem,
  FormControl,
  Avatar,
  Alert,
  IconButton,
  Dialog,
  DialogContent,
  DialogActions,
  Collapse,
  Checkbox,
  TextField,
  FormControlLabel,
  InputLabel,
  Divider,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import {
  WorkHistory as SCIcon,
  AccessTime as CTOIcon,
  Close,
  CheckCircle as CheckIcon,
  Warning as WarnIcon,
  Refresh as RefreshIcon,
  RemoveCircleOutline as DeductIcon,
  Receipt as ReceiptIcon,
  Policy as PolicyIcon,
  MoneyOff as MoneyOffIcon,
  InfoOutlined as InfoOutlinedIcon,
  ExpandMore as ExpandMoreIcon,
  ExpandLess as ExpandLessIcon,
  EventNote as LeaveIcon,
  Pending as PendingIcon,
  Save as SaveIcon,
  KeyboardArrowDown as ArrowDownIcon,
} from "@mui/icons-material";
import { useOfficialAttendanceMetrics } from "./useOfficialAttendanceMetrics";
import { listAbsentDatesFromDailyRows } from "../../../utils/officialAttendanceFromDailyRows";
import {
  fetchDeductionCreditSnapshots,
  getDeductionSourceBalanceDays,
  isDeductionSourceSufficient,
  canApplyAttendanceDeductionToCreditSource,
} from "../../../utils/deductionSourceBalances";

/** Skip sentinel */
const DEDUCTION_SKIP_VALUE = "__DEDUCTION_SKIP__";

const DEDUCT_ORDER_STORAGE_KEY = "hris.deductionSourceOrder.v1";
const DEFAULT_DEDUCT_ORDER = ["SC", "CTO", "VL", "SL", "SALARY_DEDUCTION"]; // policy: Service Credits before CTO
const readStoredDeductOrder = () => {
  try {
    const a = JSON.parse(localStorage.getItem(DEDUCT_ORDER_STORAGE_KEY) || "null");
    return Array.isArray(a) && a.length ? a.map((c) => String(c).toUpperCase()) : null;
  } catch {
    return null;
  }
};
const storeDeductOrder = (order) => {
  try {
    if (order) localStorage.setItem(DEDUCT_ORDER_STORAGE_KEY, JSON.stringify(order));
    else localStorage.removeItem(DEDUCT_ORDER_STORAGE_KEY);
  } catch { /* private window: the order still works for this session */ }
};
/** The sources offered, in the order they are tried when recommending where to deduct. */
const effectiveDeductOrder = (saved, available) => {
  const avail = available.filter(Boolean);
  const seed = [...(saved || []), ...DEFAULT_DEDUCT_ORDER, ...avail];
  return [...new Set(seed.map((c) => String(c).toUpperCase()))].filter((c) => avail.includes(c));
};
/**
 * First source in `order` that can take the whole `need`. `taken` is what an earlier charge already
 * takes from the same pool (the absence, when tardiness is picked). Salary always can. If nothing in the
 * order covers it in full, salary when offered, else null (leave the choice as it is).
 */
const pickSourceFromOrder = (order, options, ctx, need, taken = {}) => {
  for (const code of order) {
    const opt = options.find((o) => o.value !== DEDUCTION_SKIP_VALUE && !o.existingBalanceOnly && String(o.value || "").toUpperCase() === code);
    if (!opt) continue;
    if (code === "SALARY_DEDUCTION") return opt.value;
    if (canApplyAttendanceDeductionToCreditSource(opt.value, need + Number(taken[code] || 0), ctx)) return opt.value;
  }
  const sal = options.find((o) => String(o?.value || "").toUpperCase() === "SALARY_DEDUCTION");
  return sal ? sal.value : null;
};
const NO_ABSENCES_RECORDED_MESSAGE = "No absences — no deduction.";

const isDeductionSkipSource = (v) => String(v ?? "").trim() === DEDUCTION_SKIP_VALUE;

const humanizeDeductionCharge = (src) => {
  if (isDeductionSkipSource(src)) return "Skipped";
  const u = String(src ?? "").trim().toUpperCase();
  if (u === "SALARY_DEDUCTION") return "Salary";
  return u || "—";
};

// ─── Theme tokens ─────────────────────────────────────────────────────────────
const T = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  accentMid: "#8B4545",
  accentFaint: "rgba(109,35,35,0.05)",
  accentBorder: "rgba(109,35,35,0.12)",
  balOk: "#2e7d32",
  balBad: "#c62828",
  headerGrad: "linear-gradient(135deg,#6d2323 0%,#7e2c2c 100%)",
  divider: "rgba(0,0,0,0.08)",
  surface: "#ffffff",
  text: "#1a1a1a",
  muted: "#555555",
  faint: "#888888",
  poppins: "'Poppins', sans-serif",
};

const MONTHS = [
  { value: "1", label: "January" },{ value: "2", label: "February" },
  { value: "3", label: "March" },{ value: "4", label: "April" },
  { value: "5", label: "May" },{ value: "6", label: "June" },
  { value: "7", label: "July" },{ value: "8", label: "August" },
  { value: "9", label: "September" },{ value: "10", label: "October" },
  { value: "11", label: "November" },{ value: "12", label: "December" },
];

const monthName = (m) => MONTHS.find((x) => x.value === String(m))?.label || `Month ${m}`;

/** Balance pill shown beside a charge option (null balance → no pill). */
const BalancePill = ({ text, color }) => (
  <Box component="span" sx={{ px: 0.75, py: "1px", borderRadius: 99, fontSize: "0.62rem", fontWeight: 700, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", color, bgcolor: `${color}14`, flexShrink: 0 }}>
    {text}
  </Box>
);

/**
 * Compact "charged to" picker: caption above, borderless-card select with the option's balance as a pill.
 * describe(o) → { text, color } for the pill, or null for none.
 */
const ChargeSourceField = ({ id, label, value, onChange, disabled, options, skipValue, describe, recommended, onRecommend }) => {
  const selected = options.find((o) => o.value === value);
  const pill = selected && selected.value !== skipValue ? describe(selected) : null;
  return (
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0.75, mb: 1 }}>
        <Typography component="label" htmlFor={id} sx={{ display: "block", fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", color: T.faint, fontFamily: T.poppins }}>
          {label}
        </Typography>
        {recommended && (() => {
          const applied = recommended.value === value;
          return (
            <Box
              component="button"
              type="button"
              disabled={disabled || applied}
              onClick={() => onRecommend(recommended.value)}
              title={applied ? "Already using the recommended source" : `Use ${recommended.label}${recommended.balanceText ? " (" + recommended.balanceText + ")" : ""}`}
              sx={{
                all: "unset", boxSizing: "border-box", display: "inline-flex", alignItems: "center", gap: 0.5, px: 1, py: 0.2, borderRadius: 99,
                fontFamily: T.poppins, fontSize: "0.64rem", fontWeight: 700, whiteSpace: "nowrap",
                cursor: applied || disabled ? "default" : "pointer",
                border: `1px solid ${applied ? "rgba(46,125,50,0.4)" : T.accent}`,
                bgcolor: applied ? "rgba(46,125,50,0.08)" : T.accent,
                color: applied ? "#1b5e20" : "#fff",
                boxShadow: applied ? "none" : "0 1px 2px rgba(0,0,0,0.2)",
                "&:not(:disabled):hover": { bgcolor: T.accentDark },
                "&:not(:disabled):active": { transform: "translateY(1px)", boxShadow: "none" },
                "&:focus-visible": { outline: `2px solid ${T.accent}`, outlineOffset: 2 },
              }}
            >
              {applied && <CheckIcon sx={{ fontSize: 12, mr: 0.5, verticalAlign: "-2px" }} />}Recommended: {recommended.label}
              {recommended.balanceText && <Box component="span" sx={{ opacity: 0.85, fontWeight: 600 }}>· {recommended.balanceText}</Box>}
            </Box>
          );
        })()}
      </Box>
      <Select
        id={id}
        fullWidth
        size="small"
        displayEmpty
        value={value}
        onChange={onChange}
        disabled={disabled}
        renderValue={() => (
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, minWidth: 0 }}>
            <Typography component="span" sx={{ fontSize: "0.88rem", fontWeight: 500, fontFamily: T.poppins, color: selected && selected.value !== skipValue ? T.text : T.faint, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {selected?.label || "Select…"}
            </Typography>
            {pill && <BalancePill text={pill.text} color={pill.color} />}
          </Box>
        )}
        sx={{
          borderRadius: "8px",
          bgcolor: "#fff",
          fontFamily: T.poppins,
          "& .MuiSelect-select": { py: "12px", pl: "14px" },
          "& .MuiOutlinedInput-notchedOutline": { borderColor: "rgba(0,0,0,0.16)" },
          "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: T.accentBorder },
          "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: T.accent, borderWidth: 1 },
          "& .MuiSvgIcon-root": { fontSize: 18, color: T.faint },
        }}
      >
        {options.map((o) => {
          if (o.value === skipValue) {
            return (
              <MenuItem key={o.value} value={o.value}>
                <Typography sx={{ fontSize: "0.74rem", fontFamily: T.poppins, color: T.muted }}>{o.label}</Typography>
              </MenuItem>
            );
          }
          const p = describe(o);
          return (
            <MenuItem key={o.value} value={o.value} sx={{ py: 0.6 }}>
              <Box sx={{ width: "100%" }}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, width: "100%" }}>
                  <Typography sx={{ fontSize: "0.74rem", fontFamily: T.poppins, flex: 1, minWidth: 0 }}>{o.label}</Typography>
                  {p && <BalancePill text={p.text} color={p.color} />}
                </Box>
                {o.existingBalanceOnly && (
                  <Typography sx={{ fontSize: "0.62rem", color: "#8a5d06", fontFamily: T.poppins, whiteSpace: "normal" }}>Existing balance only · not earned by this category</Typography>
                )}
              </Box>
            </MenuItem>
          );
        })}
      </Select>
      {selected?.existingBalanceOnly && (
        <Typography sx={{ mt: 0.5, fontSize: "0.64rem", color: "#8a5d06", fontFamily: T.poppins, lineHeight: 1.35 }}>
          {selected.categoryNote}
        </Typography>
      )}
    </Box>
  );
};
/**
 * Inside the confirm dialog: one side (absence or tardiness) cannot be charged to the picked source.
 * Says why, and lets HR switch that side to another source in one click — no closing the dialog.
 * options: [{ value, label, balanceText, ok }]
 */
const SourceFixRow = ({ title, detail, options, onPick, disabled }) => (
  <Box sx={{ "& + &": { mt: 1.25, pt: 1.25, borderTop: "1px dashed rgba(0,0,0,0.14)" } }}>
    <Typography sx={{ fontSize: "0.78rem", fontWeight: 700, fontFamily: T.poppins, color: T.text }}>{title}</Typography>
    <Typography sx={{ fontSize: "0.72rem", fontFamily: T.poppins, color: T.muted, mt: 0.25, lineHeight: 1.45 }}>{detail}</Typography>
    <Typography sx={{ mt: 0.9, mb: 0.5, fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", color: T.faint, fontFamily: T.poppins }}>
      Charge it to
    </Typography>
    <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
      {options.map((o) => (
        <Box
          key={o.value}
          component="button"
          type="button"
          disabled={disabled || !o.ok}
          onClick={() => onPick(o.value)}
          title={o.ok ? `Charge it to ${o.label}` : `${o.label} does not have enough balance`}
          sx={{
            display: "inline-flex", alignItems: "center", gap: 0.75, px: 1.25, py: 0.5, borderRadius: "8px", fontFamily: T.poppins,
            fontSize: "0.74rem", fontWeight: 700, cursor: o.ok ? "pointer" : "not-allowed",
            border: `1px solid ${o.ok ? T.accent : T.divider}`, bgcolor: o.ok ? "#fff" : "rgba(0,0,0,0.03)", color: o.ok ? T.accent : T.faint,
            "&:hover": o.ok ? { bgcolor: "rgba(109,35,35,0.06)" } : {},
          }}
        >
          {o.label}
          {o.balanceText && (
            <Box component="span" sx={{ fontSize: "0.62rem", fontWeight: 700, color: o.ok ? "#2e7d32" : "#b3261e", fontVariantNumeric: "tabular-nums" }}>
              {o.balanceText}
            </Box>
          )}
        </Box>
      ))}
    </Box>
  </Box>
);

const toNum = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const parseHHMM = (val) => {
  if (!val) return 0;
  const str = String(val).trim();
  if (str.includes(":")) {
    const parts = str.split(":");
    return Number(parts[0]) + Number(parts[1] || 0) / 60 + Number(parts[2] || 0) / 3600;
  }
  return parseFloat(str) || 0;
};

const hoursToHHMM = (h) => {
  const total = Math.round(h * 3600);
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return `${String(hh).padStart(2,"0")}:${String(mm).padStart(2,"0")}:${String(ss).padStart(2,"0")}`;
};
const hrsToHMS = (h) => hoursToHHMM(Math.abs(h));

const normalizeHalfDayDateKey = (d) => {
  const s = String(d ?? "").trim().split("T")[0];
  const parts = s.split("-").filter(Boolean);
  if (parts.length !== 3) return s;
  const y = parseInt(parts[0], 10), mo = parseInt(parts[1], 10), day = parseInt(parts[2], 10);
  if (![y,mo,day].every((n) => Number.isFinite(n))) return s;
  return `${y}-${String(mo).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
};

const formatHalfDayHeading = (iso) => {
  if (!iso) return "";
  try {
    const s = String(iso);
    const d = new Date(s.includes("T") ? s : `${s.slice(0,10)}T12:00:00`);
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  } catch { return String(iso); }
};

const fmtDays3 = (n, { allowNegZero = true } = {}) => {
  const fixed = Number(toNum(n).toFixed(3));
  const safe = (!allowNegZero && Object.is(fixed, -0)) ? 0 : fixed;
  return `${safe.toFixed(3)} d`;
};

// ─── StepNum ──────────────────────────────────────────────────────────────────
const StepNum = ({ n, done = false }) => (
  <Box sx={{
    width: 20, height: 20, borderRadius: "50%",
    bgcolor: done ? "#2e7d32" : T.accent,
    color: "#fff",
    fontSize: "0.68rem", fontWeight: 700,
    display: "flex", alignItems: "center", justifyContent: "center",
    flexShrink: 0, fontFamily: T.poppins,
    boxShadow: `0 1px 4px ${alpha(done ? "#2e7d32" : T.accent, 0.35)}`,
  }}>
    {done ? <CheckIcon sx={{ fontSize: 11 }} /> : n}
  </Box>
);

// ─── SBadge ───────────────────────────────────────────────────────────────────
const SBadge = ({ label, approved }) => (
  <Chip size="small" label={label || (approved ? "Applied" : "Pending")}
    sx={{
      height: 16, fontSize: "0.56rem", fontWeight: 700,
      bgcolor: approved ? "rgba(46,125,50,0.14)" : "rgba(255,160,0,0.14)",
      color: approved ? "#1b5e20" : "#7a4a00",
      border: `1px solid ${approved ? "rgba(46,125,50,0.28)" : "rgba(255,160,0,0.28)"}`,
    }}
  />
);

// ─── R (receipt row) ──────────────────────────────────────────────────────────
const R = ({ label, value, valueColor, sub, bold, faded, valueSub }) => (
  <Box sx={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", opacity: faded ? 0.5 : 1, mb: 0.4 }}>
    <Box sx={{ flex:1, minWidth:0 }}>
      <Typography sx={{ fontSize: bold ? "0.67rem" : "0.65rem", fontWeight: bold ? 700 : 500, color: "#2a2a2a", fontFamily: T.poppins, lineHeight: 1.4 }}>
        {label}
      </Typography>
      {sub && <Typography sx={{ fontSize:"0.57rem", color: T.faint, fontFamily: T.poppins, lineHeight:1.3, mt:0.1 }}>{sub}</Typography>}
    </Box>
    {value !== undefined && (
      <Box sx={{ ml:1, flexShrink:0, textAlign:"right" }}>
        <Typography sx={{ fontSize: bold ? "0.82rem" : "0.7rem", fontWeight: bold ? 900 : 600, color: valueColor || "#1a1a1a", fontFamily: T.poppins, lineHeight:1.4 }}>
          {value}
        </Typography>
        {valueSub && <Typography sx={{ fontSize:"0.57rem", color: T.faint, fontFamily: T.poppins, lineHeight:1.3 }}>{valueSub}</Typography>}
      </Box>
    )}
  </Box>
);

/** Days → "12 hrs 51 mins" on the employee's deduction day (hpd: 6 or 8). */
const daysToHMAt = (d, hpd = 8) => {
  const m = Math.round(Math.abs(toNum(d)) * hpd * 60);
  return `${Math.floor(m / 60)} hrs ${m % 60} mins`;
};
/** Approximate "8 days and 1 hr" on the employee's deduction day. Empty when under one day. */
const daysToApproxAt = (d, hpd = 8) => {
  const m = Math.round(Math.abs(toNum(d)) * hpd * 60);
  const dayMin = hpd * 60;
  const days = Math.floor(m / dayMin);
  if (days < 1) return "";
  const hrs = Math.round((m % dayMin) / 60);
  const dd = hrs >= hpd ? days + 1 : days;
  const hh = hrs >= hpd ? 0 : hrs;
  return `≈ ${dd} day${dd === 1 ? "" : "s"}${hh ? ` and ${hh} hr${hh === 1 ? "" : "s"}` : ""}`;
};
const POOL_FULL_NAMES = { VL: "Vacation Leave (VL)", SL: "Sick Leave (SL)", CTO: "Compensatory Time Off (CTO)", SC: "Service Credit (SC)" };
const poolFullName = (c) => POOL_FULL_NAMES[String(c || "").toUpperCase()] || String(c || "");

/**
 * What was actually posted for one side: balance before → deducted → balance after per credit,
 * then any part charged to salary or settled later. blocks: [{ code, before, deducted, after }]
 */
const PostedSummary = ({ blocks, salaryDays, borrowDays, hpd = 8, daysToHM = (d) => daysToHMAt(d, hpd), convDec = (d) => d }) => (
  <Box sx={{ mt: 0.75, pt: 0.75, borderTop: "1px dashed rgba(0,0,0,0.16)" }}>
    <Typography sx={{ fontSize: "0.56rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: T.faint, fontFamily: T.poppins, mb: 0.5 }}>
      Transaction summary
    </Typography>
    {blocks.map((b) => (
      <Box key={b.code} sx={{ mb: 0.75 }}>
        <Typography sx={{ fontSize: "0.64rem", fontWeight: 700, color: T.accent, fontFamily: T.poppins, mb: 0.25 }}>{poolFullName(b.code)}</Typography>
        <R label="Balance before" value={`${b.before.toFixed(3)} d`} valueSub={daysToHM(b.before)} />
        <R label="Deducted" value={`− ${convDec(b.deducted).toFixed(3)} d`} valueColor="#c62828" valueSub={daysToHM(b.deducted)} />
        <R label="Balance after" value={`${b.after.toFixed(3)} d`} valueColor="#1e4d20" valueSub={daysToHM(b.after)} bold />
      </Box>
    ))}
    {salaryDays > 1e-6 && <R label="Charged to salary" sub="Payroll deduction" value={`− ${convDec(salaryDays).toFixed(3)} d`} valueColor="#c62828" valueSub={daysToHM(salaryDays)} bold />}
    {borrowDays > 1e-6 && <R label="Pending credits settlement" sub="Settled from next earnings" value={`− ${convDec(borrowDays).toFixed(3)} d`} valueColor="#c62828" valueSub={daysToHM(borrowDays)} bold />}
  </Box>
);

// ─── BalanceFooter ────────────────────────────────────────────────────────────
const BalanceFooter = ({ bal, label }) => {
  const color = bal < 0 ? "#c62828" : bal === 0 ? "#7a4a00" : "#1e4d20";
  return (
    <Box sx={{ px:1.25, py:0.85, borderTop:"1.5px solid rgba(109,35,35,0.14)",
      bgcolor: bal < 0 ? "rgba(198,40,40,0.05)" : bal === 0 ? "rgba(122,74,0,0.05)" : "rgba(30,77,32,0.05)",
      display:"flex", justifyContent:"space-between", alignItems:"center" }}>
      {label && <Typography sx={{ fontSize:"0.62rem", fontWeight:700, color:"#555", fontFamily:T.poppins, textTransform:"uppercase", letterSpacing:"0.05em" }}>{label}</Typography>}
      <Typography sx={{ fontSize:"0.8rem", fontWeight:900, color, fontFamily:T.poppins, ml:"auto" }}>{bal.toFixed(3)} d</Typography>
    </Box>
  );
};

// ─── CollapsibleLedger ────────────────────────────────────────────────────────
const CollapsibleLedger = ({
  title, valueLabel, valueSub, valueColor, valueApprox, statusBadge, outline, children, footer, defaultOpen = false,
  open: openProp, onToggle,
}) => {
  const [openState, setOpenState] = useState(defaultOpen);
  // Controlled when `open` is passed, so side-by-side ledgers can open together.
  const open = openProp ?? openState;
  const toggle = () => (onToggle ? onToggle(!open) : setOpenState((p) => !p));

  const borderColor =
    outline === "success" ? "rgba(46,125,50,0.45)"
    : outline === "warning" ? "rgba(230,81,0,0.38)"
    : "transparent";
  const headerBg =
    outline === "success" ? "rgba(46,125,50,0.07)"
    : outline === "warning" ? "rgba(230,81,0,0.06)"
    : "#f6efee";

  return (
    <Box sx={{ border:`1px solid ${borderColor}`, borderRadius:"14px", overflow:"hidden", flex:1, minWidth:0, bgcolor:open?"#fff":headerBg, display:"flex", flexDirection:"column" }}>
      <Box
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(e)=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); toggle(); } }}
        sx={{
          px:2, py:1.75, bgcolor:headerBg,
          borderBottom: open ? `1px solid ${borderColor==="transparent"?"rgba(0,0,0,0.08)":borderColor}` : "none",
          display:"flex", alignItems:"center", gap:1.25,
          cursor:"pointer", userSelect:"none",
          transition:"background 0.14s",
          "&:hover": { bgcolor: open ? headerBg : "#f1e8e7" },
          "&:focus-visible": { outline:"2px solid #6d2323", outlineOffset:-2 },
        }}
      >
        <Box sx={{ flex:1, minWidth:0 }}>
          <Typography sx={{ fontSize:"0.72rem", fontWeight:500, color:T.muted, fontFamily:T.poppins, lineHeight:1.3 }}>
            {title}
          </Typography>
          <Typography sx={{ fontSize:"1.05rem", fontWeight:800, color:valueColor||T.text, fontFamily:T.poppins, lineHeight:1.3, mt:0.25 }}>
            {valueLabel}
          </Typography>
          {valueSub && <Typography sx={{ fontSize:"0.7rem", fontWeight:500, color:T.muted, fontFamily:T.poppins, lineHeight:1.3 }}>{valueSub}</Typography>}
        </Box>
        {valueApprox && <Typography sx={{ flexShrink:0, fontSize:"0.72rem", fontWeight:600, color:valueColor||T.muted, fontFamily:T.poppins, whiteSpace:"nowrap" }}>{valueApprox}</Typography>}
        {statusBadge && <Box sx={{ flexShrink:0 }}>{statusBadge}</Box>}
        <Box sx={{ width:32, height:32, borderRadius:"50%", bgcolor:"#fff", border:"1px solid rgba(0,0,0,0.18)", display:"grid", placeItems:"center", flexShrink:0 }}>
          {open
            ? <ExpandLessIcon sx={{ fontSize:16, color:"#6d2323" }} />
            : <ExpandMoreIcon sx={{ fontSize:16, color:"#6d2323" }} />
          }
        </Box>
      </Box>
      {/* Body stretches to the card height so the footer (new balance) sits at the bottom, level with its neighbour. */}
      <Collapse
        in={open}
        sx={{
          flex: open ? 1 : "none",
          display: "flex",
          flexDirection: "column",
          "& > .MuiCollapse-wrapper": { flex: 1, display: "flex" },
          "& .MuiCollapse-wrapperInner": { flex: 1, display: "flex", flexDirection: "column" },
        }}
      >
        <Box sx={{ flex:1, display:"flex", flexDirection:"column" }}>
          <Box sx={{ px:"11px", py:"8px", flex:1 }}>{children}</Box>
          {footer && <Box sx={{ flexShrink:0 }}>{footer}</Box>}
        </Box>
      </Collapse>
    </Box>
  );
};

// ─── Main CTODeductionReceipt ─────────────────────────────────────────────────
const LEAVE_OVERLAY = {
  border: "rgba(21,101,192,0.35)",
  bg: "rgba(21,101,192,0.08)",
  color: "#1565C0",
};

const resolveHalfDayLeaveOverlay = (dateKey, leaveByDate, filedLeaveByDate) => {
  const hr = leaveByDate?.[dateKey];
  if (hr) {
    const title = hr.title || hr.label || "Leave";
    return {
      kind: "on_leave",
      label: "On Leave",
      detail: title,
      sub: "HR-approved leave — deduct via Leave Request, not earnings",
    };
  }
  const filed = filedLeaveByDate?.[dateKey];
  if (filed) {
    const desc = filed.leave_description || filed.leave_code || "Leave";
    const code = filed.leave_code ? ` (${filed.leave_code})` : "";
    return {
      kind: "on_leave",
      label: "On Leave",
      detail: `${desc}${code}`,
      sub: `${filed.statusLabel || "Leave filed"} — use Leave Request module`,
    };
  }
  return null;
};

/** Step 2 header row: pick what to deduct first once; both pickers below are then filled automatically. */
const DeductOrderBar = ({ order, saved, onPick, onClear }) => (
  <Box sx={{ px: 1.6, py: 1, borderBottom: "1px solid rgba(0,0,0,0.06)", bgcolor: "rgba(109,35,35,0.025)" }}>
    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
      <Typography sx={{ fontSize: "0.6rem", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", color: T.faint, fontFamily: T.poppins, mr: 0.25 }}>
        Deduct first from
      </Typography>
      {order.map((code, i) => {
        const first = saved && i === 0;
        return (
          <Box
            key={code}
            role="button"
            tabIndex={0}
            onClick={() => onPick(code)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(code); } }}
            title={first ? "Deducted first" : "Click to deduct from this one first"}
            sx={{
              display: "inline-flex", alignItems: "center", gap: 0.5, px: 1, py: 0.25, borderRadius: 99, cursor: "pointer", userSelect: "none",
              fontSize: "0.7rem", fontWeight: 700, fontFamily: T.poppins,
              border: `1px solid ${first ? T.accent : T.divider}`, color: first ? "#fff" : T.text, bgcolor: first ? T.accent : "#fff",
              "&:hover": { borderColor: T.accent },
            }}
          >
            {saved && <Box component="span" sx={{ opacity: 0.7, fontSize: "0.62rem" }}>{i + 1}</Box>}
            {humanizeDeductionCharge(code)}
          </Box>
        );
      })}
      {saved && (
        <Typography
          component="button"
          type="button"
          onClick={onClear}
          sx={{ ml: "auto", border: 0, bgcolor: "transparent", cursor: "pointer", p: 0, fontSize: "0.64rem", color: T.muted, textDecoration: "underline", fontFamily: T.poppins }}
        >
          Choose by hand
        </Typography>
      )}
    </Box>
    <Typography sx={{ mt: 0.5, fontSize: "0.62rem", color: T.muted, fontFamily: T.poppins, lineHeight: 1.45 }}>
      {saved
        ? "Absences and tardiness are filled in this order, moving to the next source when a balance is not enough. Saved for next time; you can still change either picker below."
        : "Pick what to deduct first and it is chosen for you every time, so you do not have to select it again. You can still change it below."}
    </Typography>
  </Box>
);


const CTODeductionReceipt = ({
  employee, attendanceData, year, month, onDeductSuccess, refreshKey, empCat,
  onDeductHalfDayVLRequested, halfDayDeductDate, halfDayPendingDates,
  deductedVlHalfDates = [], leaveByDate = {}, filedLeaveByDate = {},
  metricsTardinessHrs, metricsAbsentDays, metricsAbsentHrs,
  cscCategory = null, onStatusChange = null,
}) => {
  const [absenceDeductionOptions, setAbsenceDeductionOptions] = useState([]);
  const [tardinessDeductionOptions, setTardinessDeductionOptions] = useState([]);
  const [sourceOrder, setSourceOrder] = useState(() => { storeDeductOrder(null); return null; }); // no saved order: the dropdowns are chosen by hand, only a recommendation is shown
  const [autoPickedKey, setAutoPickedKey] = useState("");
  const [absenceSource, setAbsenceSource] = useState("CTO");
  const [tardinessSource, setTardinessSource] = useState("VL");
  // "Use what the balance has left, then charge the rest to salary / pending credits settlement" — per side, per confirm dialog
  const [splitSides, setSplitSides] = useState({ absence: false, tardiness: false });
  // Hours HR wants taken from the picked credit when the split is chosen on purpose (balance is enough); the rest goes to salary
  const [splitHrs, setSplitHrs] = useState({ absence: "", tardiness: "" });
  const [splitMins, setSplitMins] = useState({ absence: "", tardiness: "" }); // minutes added on top of splitHrs
  const [splitOpen, setSplitOpen] = useState(false); // the "Split with salary" panel stays closed until HR asks for it
  const [deductionOptionsLoading, setDeductionOptionsLoading] = useState(false);
  const [assignmentMap, setAssignmentMap] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDeductionAcknowledged, setConfirmDeductionAcknowledged] = useState(false);
  const [salaryOnlyModalOpen, setSalaryOnlyModalOpen] = useState(false);
  const [creditOverride, setCreditOverride] = useState(null);
  const [salaryOnlySubmitting, setSalaryOnlySubmitting] = useState(false);
  const [salaryOnlyModalError, setSalaryOnlyModalError] = useState("");
  const [borrowChoice, setBorrowChoice] = useState(null); // { code, hours, hoursPerDay, days } or null = charge to salary
  const [deductSource, setDeductSource] = useState(null);
  const [deducting, setDeducting] = useState(false);
  const [deductError, setDeductError] = useState("");
  const [deductSuccess, setDeductSuccess] = useState("");
  const [remark, setRemark] = useState("");
  const [policySelection, setPolicySelection] = useState(null);
  // Once HR picks a source in Step 2, that choice rules; the "SC first" policy preview/apply no longer overrides it.
  const [manualPick, setManualPick] = useState(false);
  const [ctoBalance, setCtoBalance] = useState(null);
  const [vlBalance, setVlBalance] = useState(null);
  const [scBuffer, setScBuffer] = useState(0);
  const [balLoading, setBalLoading] = useState(false);
  const [dayHours, setDayHours] = useState(null); // hours in one day for this employee's deductions; null until read
  const hpd = dayHours ?? 8;
  const daysToHM = (d) => daysToHMAt(d, hpd);
  // Amounts are tracked as real time (hours ÷ day length). Every decimal shown or saved comes from
  // the Working Hours Conversion tables; the clock hours saved are the real time, to the minute.
  const [whRates, setWhRates] = useState(null);
  useEffect(() => {
    let alive = true;
    axios.get(`${API_BASE_URL}/api/working-hours/rates`, { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } })
      .then(({ data }) => { if (alive && Array.isArray(data?.minutes) && data.minutes.length === 60) setWhRates(data); })
      .catch(() => { if (alive) setWhRates(null); });
    return () => { alive = false; };
  }, []);
  const realHrs = (days) => Number((Math.round(toNum(days) * hpd * 60) / 60).toFixed(4));
  const convDec = (days) => (whRates
    ? hoursToConverterDecimal(realHrs(days), hpd === 6 ? whRates.hours6 : whRates.hours8, whRates.minutes, hpd === 6 ? "6hr" : "8hr")
    : toNum(days));
  const daysToApprox = (d) => daysToApproxAt(d, hpd);
  /** Absence and tardiness offset cards open/close together so their balances line up. */
  const [offsetsOpen, setOffsetsOpen] = useState(false);
  const [existingCtoDeductions, setExistingCtoDeductions] = useState([]);
  const [existingTardinessDeductions, setExistingTardinessDeductions] = useState([]);
  const [existingAbsenceLeaveDeductions, setExistingAbsenceLeaveDeductions] = useState([]);
  const [existingScDeductions, setExistingScDeductions] = useState([]);
  const [deductionsLoading, setDeductionsLoading] = useState(false);
  const [periodSalaryShortfallRows, setPeriodSalaryShortfallRows] = useState([]);
  const [periodBorrow, setPeriodBorrow] = useState({ hours: 0, hoursPerDay: 8 }); // borrowed credits already recorded for this employee and period

  // ── Fetch balances ──────────────────────────────────────────────────────────
  const fetchBalances = useCallback(async (opts) => {
    const silent = opts?.silent === true;
    if (!employee) { setCtoBalance(null); setVlBalance(null); setScBuffer(0); setAssignmentMap({}); return; }
    if (!silent) { setBalLoading(true); setDayHours(null); }
    const token = localStorage.getItem("token");
    try {
      const snapshots = await fetchDeductionCreditSnapshots(employee.employeeNumber, token);
      const map =
        snapshots?.assignmentMap && typeof snapshots.assignmentMap === "object"
          ? snapshots.assignmentMap
          : {};
      setAssignmentMap(map);
      const ruler = toNum(snapshots?.deductionDayHours);
      setDayHours(ruler > 0 ? ruler : null);
      setVlBalance(toNum(map?.VL?.remaining_hours) / (ruler || 8));
      setCtoBalance(toNum(snapshots?.ctoRemainingHours) / (ruler || 8));
      setScBuffer(toNum(snapshots?.scRemainingHours) / (ruler || 8));
    } catch {
      setAssignmentMap({});
      setCtoBalance(0);
      setVlBalance(0);
      setScBuffer(0);
    } finally {
      if (!silent) setBalLoading(false);
    }
  }, [employee]);

  // ── Fetch existing deductions ───────────────────────────────────────────────
  const fetchExistingDeductions = useCallback(async (opts) => {
    const silent = opts?.silent === true;
    if (!employee) {
      setExistingCtoDeductions([]); setExistingTardinessDeductions([]);
      setExistingAbsenceLeaveDeductions([]); setExistingScDeductions([]);
      return;
    }
    if (!silent) setDeductionsLoading(true);
    const token = localStorage.getItem("token");
    try {
      const [ctoRes, leaveRes, scRes, tardPostedRes] = await Promise.allSettled([
        axios.get(`${API_BASE_URL}/api/earnings/cto/${employee.employeeNumber}?year=${year}&month=${month}`, { headers: { Authorization: `Bearer ${token}` } }),
        axios.get(`${API_BASE_URL}/api/earnings/leave/${employee.employeeNumber}?year=${year}&month=${month}`, { headers: { Authorization: `Bearer ${token}` } }),
        axios.get(`${API_BASE_URL}/api/earnings/sc/${employee.employeeNumber}?year=${year}&month=${month}`, { headers: { Authorization: `Bearer ${token}` } }),
        axios.get(`${API_BASE_URL}/leaveRoute/leave_credit_usage/tardiness_posted`, {
          headers: { Authorization: `Bearer ${token}` },
          params: { employeeNumber: employee.employeeNumber, period_year: year, period_month: month },
        }),
      ]);
      const ctoEarn = ctoRes.status==="fulfilled" ? ctoRes.value.data?.earnings||[] : [];
      const ctoLedger = ctoRes.status==="fulfilled" ? ctoRes.value.data?.ledger_cto_deductions||[] : [];
      setExistingCtoDeductions([
        // Voided rows (e.g. rolled back by Leave Assignment → Void) no longer cover anything.
        ...ctoEarn.filter((e) => e.entry_type==="DEDUCTION" && e.earn_status!=="rejected" && !isScEarningVoided(e)),
        ...ctoLedger,
      ]);
      const postedHours = tardPostedRes.status==="fulfilled" ? toNum(tardPostedRes.value.data?.posted_hours) : 0;
      const lastLeaveCode = tardPostedRes.status==="fulfilled" && tardPostedRes.value.data?.last_leave_code
        ? String(tardPostedRes.value.data.last_leave_code).trim() : "";
      const leaveAll = leaveRes.status==="fulfilled" ? leaveRes.value.data?.earnings||[] : [];
      const pendingTardiness = leaveAll.filter((e)=>e.entry_type==="TARDINESS_DEDUCTION"&&e.earn_status==="pending"&&!isScEarningVoided(e));
      const syntheticTard = postedHours>1e-9 ? [{
        id:`lcu-tard-all-${year}-${month}`, employee_number:employee.employeeNumber,
        leave_code:lastLeaveCode||"VL", earned_hours:-postedHours,
        period_year:parseInt(year,10), period_month:parseInt(month,10),
        entry_type:"TARDINESS_DEDUCTION", earn_status:"approved",
        remarks:"Tardiness offset (leave credit ledger)", _ledgerTardinessSynthetic:true,
      }] : [];
      setExistingTardinessDeductions([...pendingTardiness,...syntheticTard]);
      setExistingAbsenceLeaveDeductions(
        leaveRes.status==="fulfilled"
          ? (leaveRes.value.data?.earnings||[]).filter((e)=>e.entry_type==="DEDUCTION"&&e.earn_status!=="rejected"&&!isScEarningVoided(e)&&String(e.remarks||"").includes("Absence offset"))
          : []
      );
      const scEarn = scRes.status==="fulfilled" ? scRes.value.data?.earnings||[] : [];
      const scLedger = scRes.status==="fulfilled" ? scRes.value.data?.ledger_sc_deductions||[] : [];
      setExistingScDeductions([
        ...scEarn.filter(
          (e) =>
            e.entry_type === "DEDUCTION" &&
            e.earn_status !== "rejected" &&
            !isScEarningVoided(e),
        ),
        ...scLedger,
      ]);
    } catch {
      setExistingCtoDeductions([]); setExistingTardinessDeductions([]);
      setExistingAbsenceLeaveDeductions([]); setExistingScDeductions([]);
    } finally { if (!silent) setDeductionsLoading(false); }
  }, [employee, year, month]);

  useEffect(() => { fetchBalances({silent:false}); fetchExistingDeductions({silent:false}); }, [fetchBalances, fetchExistingDeductions]);
  useEffect(() => {
    if (refreshKey===0||!employee) return;
    fetchBalances({silent:true}); fetchExistingDeductions({silent:true});
  }, [refreshKey, employee, fetchBalances, fetchExistingDeductions]);

  const fetchPeriodSalaryShortfall = useCallback(async () => {
    if (!employee?.employeeNumber) { setPeriodSalaryShortfallRows([]); return; }
    const token = localStorage.getItem("token");
    try {
      const {data} = await axios.get(`${API_BASE_URL}/api/leave-salary-shortfall`, {
        headers:{Authorization:`Bearer ${token}`},
        params:{employeeNumber:String(employee.employeeNumber).trim(),year,month},
      });
      setPeriodSalaryShortfallRows(Array.isArray(data?.rows)?data.rows:[]);
    } catch { setPeriodSalaryShortfallRows([]); }
    try {
      const b = await fetchBorrowSummary(String(employee.employeeNumber).trim(), parseInt(year,10), parseInt(month,10));
      const hrs = (b.borrows||[]).filter((x)=>x.status!=="VOIDED"&&Number(x.period_year)===parseInt(year,10)&&Number(x.period_month)===parseInt(month,10)).reduce((sum,x)=>sum+Number(x.borrowed_hours||0),0);
      setPeriodBorrow({ hours: hrs, hoursPerDay: Number(b.hours_per_day)>0?Number(b.hours_per_day):8 });
    } catch { setPeriodBorrow({ hours: 0, hoursPerDay: 8 }); }
  }, [employee?.employeeNumber,year,month]);

  useEffect(()=>{fetchPeriodSalaryShortfall();},[fetchPeriodSalaryShortfall]);
  useEffect(()=>{if(refreshKey===0||!employee?.employeeNumber)return;fetchPeriodSalaryShortfall();},[refreshKey,fetchPeriodSalaryShortfall,employee?.employeeNumber]);

  // ── Deduction options ───────────────────────────────────────────────────────
  useEffect(()=>{
    let alive=true;
    (async()=>{
      if(!employee?.employeeNumber){setAbsenceDeductionOptions([]);setTardinessDeductionOptions([]);return;}
      setDeductionOptionsLoading(true);
      const token=localStorage.getItem("token");
      const headers={Authorization:`Bearer ${token}`};
      const emp=String(employee.employeeNumber).trim();
      try{
        const[absRes,tarRes]=await Promise.all([
          axios.get(`${API_BASE_URL}/api/deductions/options`,{params:{employeeNumber:emp,context:"ABSENCE",hasLeaveForm:"true"},headers}),
          axios.get(`${API_BASE_URL}/api/deductions/options`,{params:{employeeNumber:emp,context:"TARDINESS",hasLeaveForm:"true"},headers}),
        ]);
        if(!alive)return;
        setAbsenceDeductionOptions(Array.isArray(absRes.data?.options)?absRes.data.options:[]);
        setTardinessDeductionOptions(Array.isArray(tarRes.data?.options)?tarRes.data.options:[]);
      }catch{if(alive){setAbsenceDeductionOptions([]);setTardinessDeductionOptions([]);}}
      finally{if(alive)setDeductionOptionsLoading(false);}
    })();
    return()=>{alive=false;};
  },[employee?.employeeNumber]);

  useEffect(()=>{
    if(refreshKey===0||!employee?.employeeNumber)return;
    let alive=true;
    (async()=>{
      const token=localStorage.getItem("token");
      const headers={Authorization:`Bearer ${token}`};
      const emp=String(employee.employeeNumber).trim();
      try{
        const[absRes,tarRes]=await Promise.all([
          axios.get(`${API_BASE_URL}/api/deductions/options`,{params:{employeeNumber:emp,context:"ABSENCE",hasLeaveForm:"true"},headers}),
          axios.get(`${API_BASE_URL}/api/deductions/options`,{params:{employeeNumber:emp,context:"TARDINESS",hasLeaveForm:"true"},headers}),
        ]);
        if(!alive)return;
        setAbsenceDeductionOptions(Array.isArray(absRes.data?.options)?absRes.data.options:[]);
        setTardinessDeductionOptions(Array.isArray(tarRes.data?.options)?tarRes.data.options:[]);
      }catch{}
    })();
    return()=>{alive=false;};
  },[refreshKey,employee?.employeeNumber]);

  const empCatAllowsCto=employmentCategoryAllowsCompensatoryTimeOff(empCat);
  const empCatDisplay=employmentCategoryLabel(empCat);

  /** Current balance (days) of an option, so pools the category does not earn stay usable while they have a balance. */
  const optionBalanceDays=useCallback((value)=>getDeductionSourceBalanceDays(value,{
    assignmentMap,
    scRemainingHours:toNum(scBuffer)*hpd,
    ctoRemainingHours:toNum(ctoBalance)*hpd,
    dayHours:hpd,
    salaryFallbackDays:null,
  }),[assignmentMap,scBuffer,ctoBalance]);

  // ── FIX: Force VL into absence options (alongside existing SC injection) ────
  const absenceOptionsUi=useMemo(()=>{
    const list=Array.isArray(absenceDeductionOptions)?[...absenceDeductionOptions]:[];
    // Force SC if missing
    if(!list.some((o)=>String(o?.value||"").toUpperCase()==="SC"))
      list.unshift({value:"SC",label:"Service Credit (SC)",leave_type_id:null});
    // Force VL if missing
    if(!list.some((o)=>String(o?.value||"").toUpperCase()==="VL"))
      list.unshift({value:"VL",label:"Vacation Leave (VL)",leave_type_id:null});
    const sal=list.filter((o)=>String(o?.value||"").toUpperCase()==="SALARY_DEDUCTION");
    const rest=list.filter((o)=>String(o?.value||"").toUpperCase()!=="SALARY_DEDUCTION");
    const skipOpt={value:DEDUCTION_SKIP_VALUE,label:"Select...",leave_type_id:null};
    // Category first (earned pools), then pools with an existing balance only (flagged).
    return applyCategoryToDeductionOptions([skipOpt,...rest,...sal],cscCategory,"absence",optionBalanceDays);
  },[absenceDeductionOptions,cscCategory,optionBalanceDays]);

  // ── FIX: Force SC + VL into tardiness options ───────────────────────────────
  const tardinessOptionsUi=useMemo(()=>{
    const list=Array.isArray(tardinessDeductionOptions)?[...tardinessDeductionOptions]:[];
    // Force SC if missing
    if(!list.some((o)=>String(o?.value||"").toUpperCase()==="SC"))
      list.unshift({value:"SC",label:"Service Credit (SC)",leave_type_id:null});
    // Force VL if missing
    if(!list.some((o)=>String(o?.value||"").toUpperCase()==="VL"))
      list.unshift({value:"VL",label:"Vacation Leave (VL)",leave_type_id:null});
    // Salary Deduction must be pickable here too (and recommendable when no credit covers the tardiness)
    if(!list.some((o)=>String(o?.value||"").toUpperCase()==="SALARY_DEDUCTION"))
      list.push({value:"SALARY_DEDUCTION",label:"Salary Deduction",leave_type_id:null});
    const sal=list.filter((o)=>String(o?.value||"").toUpperCase()==="SALARY_DEDUCTION");
    const rest=list.filter((o)=>String(o?.value||"").toUpperCase()!=="SALARY_DEDUCTION");
    const skipOpt={value:DEDUCTION_SKIP_VALUE,label:"Select...",leave_type_id:null};
    return applyCategoryToDeductionOptions([skipOpt,...rest,...sal],cscCategory,"tardiness",optionBalanceDays);
  },[tardinessDeductionOptions,cscCategory,optionBalanceDays]);

  useEffect(()=>{
    if(!absenceOptionsUi.length)return;
    setAbsenceSource((prev)=>{
      if(absenceOptionsUi.some((o)=>o.value===prev))return prev;
      const nonSkip=absenceOptionsUi.find((o)=>o.value!=="SALARY_DEDUCTION"&&o.value!==DEDUCTION_SKIP_VALUE&&!o.existingBalanceOnly)
        ||absenceOptionsUi.find((o)=>o.value!=="SALARY_DEDUCTION"&&o.value!==DEDUCTION_SKIP_VALUE);
      return nonSkip?.value||absenceOptionsUi.find((o)=>o.value!==DEDUCTION_SKIP_VALUE)?.value||absenceOptionsUi[0].value;
    });
  },[absenceOptionsUi]);

  useEffect(()=>{
    if(!tardinessOptionsUi.length)return;
    setTardinessSource((prev)=>{
      if(tardinessOptionsUi.some((o)=>o.value===prev))return prev;
      const vlOpt=tardinessOptionsUi.find((o)=>String(o?.value||"").toUpperCase()==="VL"&&!o.existingBalanceOnly);
      if(vlOpt&&vlOpt.value!==DEDUCTION_SKIP_VALUE)return vlOpt.value;
      const nonSkip=tardinessOptionsUi.find((o)=>o.value!=="SALARY_DEDUCTION"&&o.value!==DEDUCTION_SKIP_VALUE&&!o.existingBalanceOnly)
        ||tardinessOptionsUi.find((o)=>o.value!=="SALARY_DEDUCTION"&&o.value!==DEDUCTION_SKIP_VALUE);
      return nonSkip?.value||tardinessOptionsUi.find((o)=>o.value!==DEDUCTION_SKIP_VALUE)?.value||tardinessOptionsUi[0].value;
    });
  },[tardinessOptionsUi]);

  // ── Derived numbers ─────────────────────────────────────────────────────────
  const officialStart=attendanceData?.summary?.startDate||attendanceData?.period?.start;
  const officialEnd=attendanceData?.summary?.endDate||attendanceData?.period?.end;
  // Reload the live attendance/leave calendar whenever HR-approved leave changes (socket refresh).
  const approvedLeaveKey=useMemo(()=>Object.entries(filedLeaveByDate||{}).filter(([,v])=>Number(v?.status)===2).map(([d])=>d).sort().join(","),[filedLeaveByDate]);
  const{absentDays:absentDaysOfficial,lateHrs:lateHrsOfficial,loading:officialMetricsLoading,rows:officialRows,calendarMaps:officialCalendarMaps}=useOfficialAttendanceMetrics({
    employeeNumber:employee?.employeeNumber,startDate:officialStart,endDate:officialEnd,refreshKey:approvedLeaveKey,
  });
  const canTrustOfficialMetrics=!officialMetricsLoading&&Boolean(officialStart&&officialEnd&&employee?.employeeNumber);
  const absentDaysDerived = canTrustOfficialMetrics ? absentDaysOfficial : toNum(attendanceData?.stats?.absent_days);
  const savedAbsentDays = metricsAbsentDays != null && Number.isFinite(Number(metricsAbsentDays))
    ? Math.max(0, Number(metricsAbsentDays))
    : null;
  // The saved Attendance Summary is a snapshot. A leave HR-approved after it was saved still
  // shows as an absence there, and the leave request already deducted that day, so those
  // days are not charged again here. A leave cancelled after the save shows the opposite
  // gap; that needs the summary re-saved (flagged below, never charged silently).
  const absenceReconcile=useMemo(()=>{
    if(savedAbsentDays==null||!canTrustOfficialMetrics||!Array.isArray(officialRows))return{coveredDates:[],skipDays:0,missingDays:0};
    const mapsNoLeave={suspensionByDate:officialCalendarMaps?.suspensionByDate||{},holidayByDate:officialCalendarMaps?.holidayByDate||{},leaveByDate:{}};
    const approved=new Set([...Object.keys(officialCalendarMaps?.leaveByDate||{}),...Object.entries(filedLeaveByDate||{}).filter(([,v])=>Number(v?.status)===2).map(([d])=>d)]);
    const coveredDates=listAbsentDatesFromDailyRows(officialRows,mapsNoLeave).filter((d)=>approved.has(d));
    const gap=savedAbsentDays-toNum(absentDaysOfficial);
    return{
      coveredDates,
      skipDays:Math.min(coveredDates.length,Math.max(0,gap)),
      missingDays:Math.max(0,-gap),
    };
  },[savedAbsentDays,canTrustOfficialMetrics,officialRows,officialCalendarMaps,filedLeaveByDate,absentDaysOfficial]);
  // Saved absent HOURS (scheduled hours of the absent days, e.g. 3h) are the truth; a flat
  // "days x 8" overcharges when the absent day's schedule is shorter than 8h.
  const savedAbsentHrs = metricsAbsentHrs != null && Number.isFinite(Number(metricsAbsentHrs)) && savedAbsentDays > 0
    ? Math.max(0, Number(metricsAbsentHrs))
    : null;
  const absentDays = savedAbsentDays != null
    ? (savedAbsentHrs != null
        ? Number(((savedAbsentHrs /hpd) * Math.max(0, savedAbsentDays - absenceReconcile.skipDays) / savedAbsentDays).toFixed(3))
        : Math.max(0, savedAbsentDays - absenceReconcile.skipDays))
    : absentDaysDerived;
  const tardHrsFromSummary=attendanceData?.summary?parseHHMM(attendanceData.summary.overallRenderedOfficialTimeTardiness):0;
  const tardHrsAdjustedSummary=Math.max(0,tardHrsFromSummary-absentDays*hpd);
  const tardHrsDerived=Math.max(lateHrsOfficial>0?lateHrsOfficial:0,tardHrsAdjustedSummary);
  const tardHrs=metricsTardinessHrs!=null&&Number.isFinite(Number(metricsTardinessHrs))?Math.max(0,Number(metricsTardinessHrs)):tardHrsDerived;
  const tardDays=tardHrs/hpd;

  const isScTardinessDeductionRow=(e)=>String(e?.remarks||"").includes("Tardiness deduction");
  const postedTardinessScDays=existingScDeductions.filter(isScTardinessDeductionRow).reduce((s,e)=>s+Math.abs(toNum(e.earned_hours))/hpd,0);
  const alreadyScDeductedAbsenceOnly=existingScDeductions.filter((e)=>!isScTardinessDeductionRow(e)).reduce((s,e)=>s+Math.abs(toNum(e.earned_hours))/hpd,0);
  const alreadyCtoDeducted=existingCtoDeductions.reduce((s,e)=>s+Math.abs(toNum(e.earned_hours))/hpd,0);
  const alreadyAbsenceFromLeave=existingAbsenceLeaveDeductions.reduce((s,e)=>s+Math.abs(toNum(e.earned_hours))/hpd,0);
  const existingCtoTardinessDeductions=existingCtoDeductions.filter((e)=>String(e.remarks||"").includes("Tardiness deduction"));
  const totalTardPostedLeave=existingTardinessDeductions.reduce((s,e)=>s+Math.abs(toNum(e.earned_hours))/hpd,0);
  const postedTardinessCtoDays=existingCtoTardinessDeductions.reduce((s,e)=>s+Math.abs(toNum(e.earned_hours))/hpd,0);
  const totalTardPostedLeaveAndCto=Number((totalTardPostedLeave+postedTardinessCtoDays+postedTardinessScDays).toFixed(6));
  const postedTardinessLeaveCode=(()=>{
    const c=String(existingTardinessDeductions[0]?.leave_code||"").trim().toUpperCase();
    return c||"VL";
  })();
  const scActuallyCovered=Number(Math.min(alreadyScDeductedAbsenceOnly,absentDays).toFixed(3));
  const absenceAfterSc=Number(Math.max(0,absentDays-scActuallyCovered).toFixed(3));
  const remainingAbsence=Number(Math.max(0,absenceAfterSc-alreadyCtoDeducted-alreadyAbsenceFromLeave).toFixed(3));
  const remainingTardiness=Number(Math.max(0,tardDays-totalTardPostedLeaveAndCto).toFixed(3));

  const postedSalaryAbsenceDays=useMemo(()=>periodSalaryShortfallRows.filter((r)=>String(r.leave_code||"").toUpperCase()==="ABSENCE"&&String(r.entry_type||"").toUpperCase()==="ATTENDANCE_SALARY_DEDUCTION").reduce((s,r)=>s+toNum(r.shortfall_hours)/hpd,0),[periodSalaryShortfallRows,hpd]);
  const postedSalaryTardinessDays=useMemo(()=>periodSalaryShortfallRows.filter((r)=>String(r.leave_code||"").toUpperCase()==="TARDINESS"&&String(r.entry_type||"").toUpperCase()==="TARDINESS_SALARY_DEDUCTION").reduce((s,r)=>s+toNum(r.shortfall_hours)/hpd,0),[periodSalaryShortfallRows,hpd]);
  // Borrowed credits already cover part of this month's gaps (absence first, then tardiness), so they are not charged again.
  const borrowedDaysPeriod=periodBorrow.hours>0?periodBorrow.hours/periodBorrow.hoursPerDay:0;
  const borrowedAbsenceDays=Number(Math.min(remainingAbsence,borrowedDaysPeriod).toFixed(6));
  const borrowedTardinessDays=Number(Math.min(remainingTardiness,Math.max(0,borrowedDaysPeriod-borrowedAbsenceDays)).toFixed(6));
  const remainingAbsenceForSalaryApply=Number(Math.max(0,remainingAbsence-postedSalaryAbsenceDays-borrowedAbsenceDays).toFixed(6));
  const remainingTardinessForSalaryApply=Number(Math.max(0,remainingTardiness-postedSalaryTardinessDays-borrowedTardinessDays).toFixed(6));

  const tardinessSalaryFullyRecovered=tardDays>0.0001&&(postedSalaryTardinessDays>1e-9||borrowedTardinessDays>1e-9)&&remainingTardinessForSalaryApply<=1e-5;
  const absenceSalaryFullyRecovered=absentDays>0.0001&&(postedSalaryAbsenceDays>1e-9||borrowedAbsenceDays>1e-9)&&remainingAbsenceForSalaryApply<=1e-5;
  const tardinessFullyDeducted=tardDays>0.0001&&(totalTardPostedLeaveAndCto>=tardDays-0.0001||remainingTardinessForSalaryApply<=1e-5);
  const absenceCoveredBySC=absentDays>0&&scActuallyCovered>=absentDays;
  const absenceFullyDeducted=absentDays>0&&absenceAfterSc>0&&remainingAbsence<=0.0001;

  const absencePending=existingCtoDeductions.some((e)=>e.earn_status==="pending")||existingAbsenceLeaveDeductions.some((e)=>e.earn_status==="pending");
  const absenceApproved=existingCtoDeductions.some((e)=>e.earn_status==="approved")||existingAbsenceLeaveDeductions.some((e)=>e.earn_status==="approved");
  const scPending=existingScDeductions.some((e)=>e.earn_status==="pending");
  const scApproved=existingScDeductions.some((e)=>e.earn_status==="approved");
  const existingScTardinessDeductions=existingScDeductions.filter(isScTardinessDeductionRow);
  const tardinessPending=existingTardinessDeductions.some((e)=>e.earn_status==="pending")||existingCtoTardinessDeductions.some((e)=>e.earn_status==="pending")||existingScTardinessDeductions.some((e)=>e.earn_status==="pending");
  const tardinessApproved=existingTardinessDeductions.some((e)=>e.earn_status==="approved")||existingCtoTardinessDeductions.some((e)=>e.earn_status==="approved")||existingScTardinessDeductions.some((e)=>e.earn_status==="approved");

  /** Actual charge source once tardiness has been posted (overrides dropdown default VL). */
  const postedTardinessChargeSource=(()=>{
    if(postedTardinessScDays>1e-9)return"SC";
    if(postedTardinessCtoDays>1e-9)return"CTO";
    if(tardinessSalaryFullyRecovered||postedSalaryTardinessDays>1e-9)return"SALARY_DEDUCTION";
    if(totalTardPostedLeave>1e-9)return postedTardinessLeaveCode||"VL";
    return null;
  })();
  const tardinessDisplaySource=postedTardinessChargeSource||tardinessSource;

  const ctoBal=ctoBalance!==null?ctoBalance:0;
  const vlBal=vlBalance!==null?vlBalance:0;

  const deductionCreditCtxAbsence=useMemo(()=>({assignmentMap,scRemainingHours:toNum(scBuffer)*hpd,ctoRemainingHours:toNum(ctoBal)*hpd,salaryFallbackDays:null,dayHours:hpd}),[assignmentMap,scBuffer,ctoBal,hpd]);
  const deductionCreditCtxTardiness=useMemo(()=>({assignmentMap,scRemainingHours:toNum(scBuffer)*hpd,ctoRemainingHours:toNum(ctoBal)*hpd,salaryFallbackDays:vlBal,dayHours:hpd}),[assignmentMap,scBuffer,ctoBal,vlBal,hpd]);

  const absenceIsSkipped=isDeductionSkipSource(absenceSource);
  const tardinessIsSkipped=isDeductionSkipSource(tardinessSource);

  const tardBalDays=(()=>{
    if(isDeductionSkipSource(tardinessSource))return vlBal;
    const code=String(tardinessSource||"").toUpperCase();
    if(!code||code==="SALARY_DEDUCTION")return vlBal;
    const d=getDeductionSourceBalanceDays(tardinessSource,deductionCreditCtxTardiness);
    return d!=null&&Number.isFinite(d)?d:0;
  })();

  const newCtoBalance=Number((ctoBal-(String(absenceSource).toUpperCase()==="CTO"?remainingAbsence:0)).toFixed(3));
  const absenceAmountForSource=remainingAbsence>0?remainingAbsence:absentDays;
  const newScBalance=Number((scBuffer-absenceAmountForSource).toFixed(3));
  const newScBalanceAfterAbsence=Number((scBuffer-remainingAbsence).toFixed(3));
  const newCtoBalanceOverride=Number((ctoBal-absenceAmountForSource).toFixed(3));
  const allowScNegZero=ctoBal<=0;

  const bothDone=(absentDays===0||absenceCoveredBySC||absenceFullyDeducted||remainingAbsenceForSalaryApply<=1e-5)&&(tardDays===0||tardinessFullyDeducted||remainingTardinessForSalaryApply<=1e-5);
  const showScWarningButtons=!manualPick&&scBuffer>0&&absentDays>0&&!absenceCoveredBySC&&alreadyScDeductedAbsenceOnly<absentDays;

  const willApplyAbsence=!absenceIsSkipped&&absenceSource!=="SALARY_DEDUCTION"&&remainingAbsence>0&&remainingAbsenceForSalaryApply>1e-5&&canApplyAttendanceDeductionToCreditSource(absenceSource,remainingAbsence,deductionCreditCtxAbsence);
  // Posting order is absences first, then tardiness (handleDeduct). When both hit the same pool,
  // tardiness is charged against what is left after the absence, not the opening balance.
  // Chosen split on a side the balance can fully cover: only the hours HR typed come off the credit, the rest goes to salary
  // hours + minutes typed by HR -> days on this employee's day length, snapped to whole minutes
  const splitHrsToDays=(v,max,mins)=>Number(Math.min(max,Math.max(0,Math.round(((parseFloat(v)||0)*60)+(parseFloat(mins)||0))/(hpd*60))).toFixed(6));
  // "15h 32m" for audit remarks (the old toFixed(2) hours showed 15.53h)
  const hmText=(days)=>{const m=Math.round(days*hpd*60);return `${Math.floor(m/60)}h ${m%60}m`;};
  const absVolDays=splitSides.absence&&deductSource==="normal"&&willApplyAbsence&&remainingAbsenceForSalaryApply>1e-5?splitHrsToDays(splitHrs.absence,remainingAbsence,splitMins.absence):null;
  const absenceChargedToTardinessPool=willApplyAbsence&&!tardinessIsSkipped&&String(absenceSource||"").toUpperCase()===String(tardinessSource||"").toUpperCase()?(absVolDays!=null?absVolDays:remainingAbsence):0;
  const tardinessNeedOnPool=remainingTardiness+absenceChargedToTardinessPool;
  const willApplyTardiness=!tardinessIsSkipped&&tardinessSource!=="SALARY_DEDUCTION"&&remainingTardiness>0&&remainingTardinessForSalaryApply>1e-5&&canApplyAttendanceDeductionToCreditSource(tardinessSource,tardinessNeedOnPool,deductionCreditCtxTardiness);
  const tardPoolBeforeTardiness=Number((tardBalDays-absenceChargedToTardinessPool).toFixed(3));
  const newTardLeaveBalance=Number((tardPoolBeforeTardiness-(tardinessIsSkipped?0:remainingTardiness)).toFixed(3));
  const newVlBalance=newTardLeaveBalance;
  const willApplyAbsenceToSalary=!absenceIsSkipped&&String(absenceSource||"").toUpperCase()==="SALARY_DEDUCTION"&&remainingAbsenceForSalaryApply>1e-5&&absentDays>0&&!absenceCoveredBySC&&!absenceFullyDeducted&&!(absencePending||absenceApproved);
  const willApplyTardinessToSalary=!tardinessIsSkipped&&String(tardinessSource||"").toUpperCase()==="SALARY_DEDUCTION"&&remainingTardinessForSalaryApply>1e-5&&tardDays>0.0001&&!tardinessFullyDeducted&&!(tardinessPending||tardinessApproved);
  const lockedAbsenceUi=absencePending||absenceApproved||scPending||scApproved;
  const lockedTardinessUi=tardinessPending||tardinessApproved;

  const showStep2AccountsCard=(absentDays>0&&!absenceCoveredBySC&&!absenceFullyDeducted&&remainingAbsenceForSalaryApply>1e-5&&!(absencePending||absenceApproved))||(tardDays>0.0001&&!tardinessFullyDeducted);
  const anyNonSalaryApplyUi=(willApplyAbsence&&!lockedAbsenceUi)||(willApplyTardiness&&!lockedTardinessUi);
  const anySalaryApplyUi=(willApplyAbsenceToSalary&&!lockedAbsenceUi)||(willApplyTardinessToSalary&&!lockedTardinessUi);
  const applyIsSalaryOnly=!showScWarningButtons&&anySalaryApplyUi&&!anyNonSalaryApplyUi;
  const canDeductNormal=willApplyAbsence||willApplyTardiness;

  const absenceCreditSelectedButBlocked=!absenceIsSkipped&&remainingAbsence>1e-5&&String(absenceSource||"").toUpperCase()!=="SALARY_DEDUCTION"&&!(absencePending||absenceApproved)&&!absenceCoveredBySC&&!absenceFullyDeducted&&!canApplyAttendanceDeductionToCreditSource(absenceSource,remainingAbsence,deductionCreditCtxAbsence);
  const tardinessCreditSelectedButBlocked=!tardinessIsSkipped&&remainingTardiness>1e-5&&String(tardinessSource||"").toUpperCase()!=="SALARY_DEDUCTION"&&!(tardinessPending||tardinessApproved)&&!tardinessFullyDeducted&&!canApplyAttendanceDeductionToCreditSource(tardinessSource,remainingTardiness,deductionCreditCtxTardiness);
  const showDeductFromSalaryButton=(absenceCreditSelectedButBlocked&&remainingAbsenceForSalaryApply>1e-5)||(tardinessCreditSelectedButBlocked&&remainingTardinessForSalaryApply>1e-5);

  // ── Recommended source per side: first in the usual order that can take the whole amount (absences post first) ──
  const absenceNeedsChoice=absentDays>0&&!absenceCoveredBySC&&!absenceFullyDeducted&&remainingAbsenceForSalaryApply>1e-5&&!(absencePending||absenceApproved);
  const tardinessNeedsChoice=tardDays>0.0001&&!tardinessFullyDeducted&&!(tardinessPending||tardinessApproved)&&remainingTardiness>0.0001;
  const sourceCodesOffered=[...new Set([...absenceOptionsUi,...tardinessOptionsUi]
    .filter((o)=>o.value!==DEDUCTION_SKIP_VALUE&&!o.existingBalanceOnly)
    .map((o)=>String(o.value||"").toUpperCase()))];
  const deductOrderUi=effectiveDeductOrder(sourceOrder,sourceCodesOffered);
  const recommendedFor=(opts,ctx,need,taken)=>{
    if(!opts.length||balLoading||deductionOptionsLoading)return null;
    const v=pickSourceFromOrder(deductOrderUi,opts,ctx,need,taken);
    if(v==null)return null;
    const bal=String(v).toUpperCase()==="SALARY_DEDUCTION"?null:getDeductionSourceBalanceDays(v,ctx);
    return{value:v,label:humanizeDeductionCharge(v),balanceText:bal==null?"":`${bal.toFixed(3)} d`};
  };
  const recommendedAbsence=absenceNeedsChoice?recommendedFor(absenceOptionsUi,deductionCreditCtxAbsence,remainingAbsence,{}):null;
  const absTakenCode=String(absenceSource||"").toUpperCase();
  const recommendedTardiness=tardinessNeedsChoice?recommendedFor(tardinessOptionsUi,deductionCreditCtxTardiness,remainingTardiness,absenceNeedsChoice&&!absenceIsSkipped&&absTakenCode&&absTakenCode!=="SALARY_DEDUCTION"?{[absTakenCode]:remainingAbsence}:{}):null;

  const orderKey=sourceOrder?`${employee?.employeeNumber}|${year}|${month}|${sourceOrder.join(",")}`:"";
  useEffect(()=>{
    if(!sourceOrder||!orderKey||autoPickedKey===orderKey)return;
    if(deductionOptionsLoading||balLoading||deductionsLoading)return;
    if(!absenceOptionsUi.length||!tardinessOptionsUi.length)return;
    const order=effectiveDeductOrder(sourceOrder,sourceCodesOffered);
    let absChosen=String(absenceSource||"").toUpperCase();
    if(absenceNeedsChoice){
      const pick=pickSourceFromOrder(order,absenceOptionsUi,deductionCreditCtxAbsence,remainingAbsence);
      if(pick!=null){setAbsenceSource(pick);absChosen=String(pick).toUpperCase();}
    }
    if(tardinessNeedsChoice){
      // absences post first, so tardiness is checked against what is left in the same pool
      const taken=absenceNeedsChoice&&absChosen&&absChosen!=="SALARY_DEDUCTION"?{[absChosen]:remainingAbsence}:{};
      const pick=pickSourceFromOrder(order,tardinessOptionsUi,deductionCreditCtxTardiness,remainingTardiness,taken);
      if(pick!=null)setTardinessSource(pick);
    }
    setAutoPickedKey(orderKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[orderKey,autoPickedKey,deductionOptionsLoading,balLoading,deductionsLoading,absenceOptionsUi,tardinessOptionsUi,absenceNeedsChoice,tardinessNeedsChoice,remainingAbsence,remainingTardiness,deductionCreditCtxAbsence,deductionCreditCtxTardiness]);
  const pickDeductFirst=(code)=>{
    const next=[code,...deductOrderUi.filter((c)=>c!==code)];
    storeDeductOrder(next);
    setSourceOrder(next);
  };
  const clearDeductOrder=()=>{storeDeductOrder(null);setSourceOrder(null);setAutoPickedKey("");};


  // A side the picked source cannot take in full (the test handleDeduct refuses on). HR can switch it to another
  // source, or "use what is left" there and charge the rest to salary / pending credits settlement (split).
  const absAvailDays=Math.max(0,toNum(getDeductionSourceBalanceDays(absenceSource,deductionCreditCtxAbsence)));
  const absBlockedNow=deductSource==="normal"&&remainingAbsence>1e-5&&remainingAbsenceForSalaryApply>1e-5&&String(absenceSource||"").toUpperCase()!=="SALARY_DEDUCTION"&&!absenceIsSkipped&&!canApplyAttendanceDeductionToCreditSource(absenceSource,remainingAbsence,deductionCreditCtxAbsence);
  const absSplitOn=splitSides.absence&&(absBlockedNow||absVolDays!=null);
  const absSplitCovered=absSplitOn?(absBlockedNow?Number(Math.min(remainingAbsence,absAvailDays).toFixed(6)):absVolDays):0;
  const absSplitUncovered=absSplitOn?Number(Math.max(0,Math.min(remainingAbsenceForSalaryApply,remainingAbsence-absSplitCovered)).toFixed(6)):0;
  // Absences post first, so tardiness on the same pool starts from what is left after them
  const sameChargePool=String(absenceSource||"").toUpperCase()===String(tardinessSource||"").toUpperCase();
  const absCreditDaysOnPool=absSplitOn?absSplitCovered:willApplyAbsence?remainingAbsence:0;
  const tardNeedEff=remainingTardiness+(sameChargePool?absCreditDaysOnPool:0);
  const tardAvailDays=Math.max(0,toNum(getDeductionSourceBalanceDays(tardinessSource,deductionCreditCtxTardiness))-(sameChargePool?absCreditDaysOnPool:0));
  const tardBlockedNow=deductSource==="normal"&&remainingTardiness>1e-5&&remainingTardinessForSalaryApply>1e-5&&String(tardinessSource||"").toUpperCase()!=="SALARY_DEDUCTION"&&!tardinessIsSkipped&&!canApplyAttendanceDeductionToCreditSource(tardinessSource,tardNeedEff,deductionCreditCtxTardiness);
  const tardVolDays=splitSides.tardiness&&deductSource==="normal"&&willApplyTardiness&&remainingTardinessForSalaryApply>1e-5?splitHrsToDays(splitHrs.tardiness,remainingTardiness,splitMins.tardiness):null;
  const tardSplitOn=splitSides.tardiness&&(tardBlockedNow||tardVolDays!=null);
  const tardSplitCovered=tardSplitOn?(tardBlockedNow?Number(Math.min(remainingTardiness,tardAvailDays).toFixed(6)):tardVolDays):0;
  // Chosen on purpose (balance was enough): the leftover is salary only — borrowing needs the balance used up
  const volSplitOn=(absSplitOn&&!absBlockedNow)||(tardSplitOn&&!tardBlockedNow);
  const tardSplitUncovered=tardSplitOn?Number(Math.max(0,Math.min(remainingTardinessForSalaryApply,remainingTardiness-tardSplitCovered)).toFixed(6)):0;

  const salaryModalAbsenceDays=absenceCreditSelectedButBlocked&&remainingAbsenceForSalaryApply>1e-5?remainingAbsenceForSalaryApply:0;
  const salaryModalTardinessDays=tardinessCreditSelectedButBlocked&&remainingTardinessForSalaryApply>1e-5?remainingTardinessForSalaryApply:0;
  const salaryModalTotalDays=Number((salaryModalAbsenceDays+salaryModalTardinessDays).toFixed(6));
  const salaryModalTotalHrs=salaryModalTotalDays*hpd;
  // What the picked source still has is used first (absence, then tardiness on the same pool); only the rest goes to salary / pending.
  const modalAbsAvail=salaryModalAbsenceDays>1e-5?Number(Math.min(salaryModalAbsenceDays,absAvailDays).toFixed(6)):0;
  const modalTardPoolLeft=Math.max(0,toNum(getDeductionSourceBalanceDays(tardinessSource,deductionCreditCtxTardiness))-(sameChargePool?modalAbsAvail:0));
  const modalTardAvail=salaryModalTardinessDays>1e-5?Number(Math.min(salaryModalTardinessDays,modalTardPoolLeft).toFixed(6)):0;
  // HR can override how much of the available balance is used (blank = all of it, 0 = everything to salary)
  const modalCreditMax=Number((modalAbsAvail+modalTardAvail).toFixed(6));
  const modalCreditChosen=creditOverride===null?modalCreditMax:Math.min(modalCreditMax,Math.max(0,parseFloat(creditOverride)||0));
  const modalAbsCovered=Number(Math.min(modalAbsAvail,modalCreditChosen).toFixed(6));
  const modalTardCovered=Number(Math.min(modalTardAvail,modalCreditChosen-modalAbsCovered).toFixed(6));
  const salaryModalCreditDays=Number((modalAbsCovered+modalTardCovered).toFixed(6));
  const salaryModalRestDays=Number((salaryModalTotalDays-salaryModalCreditDays).toFixed(6));
  // Part of the uncovered amount HR chose to borrow (never more than what is uncovered); the rest still goes to salary.
  const borrowDays=borrowChoice?Math.min(borrowChoice.days,salaryModalRestDays):0;
  const salaryAfterBorrowDays=Math.max(0,Number((salaryModalRestDays-borrowDays).toFixed(6)));
  const borrowingAll=borrowDays>1e-5&&salaryAfterBorrowDays<=1e-5;

  const isLoading=balLoading||deductionsLoading||deductionOptionsLoading;

  const halfDayRows=useMemo(()=>{
    if(Array.isArray(halfDayPendingDates)){
      const fromArr=halfDayPendingDates.filter(Boolean);
      if(fromArr.length)return[...new Set(fromArr.map(normalizeHalfDayDateKey))].filter(Boolean).sort();
      return[];
    }
    return halfDayDeductDate?[normalizeHalfDayDateKey(halfDayDeductDate)]:[];
  },[halfDayPendingDates,halfDayDeductDate]);

  const halfDayDeductedSet=useMemo(()=>new Set((deductedVlHalfDates||[]).map(normalizeHalfDayDateKey).filter(Boolean)),[deductedVlHalfDates]);
  const halfDayLeaveOverlayFor=useCallback((d)=>resolveHalfDayLeaveOverlay(normalizeHalfDayDateKey(d),leaveByDate,filedLeaveByDate),[leaveByDate,filedLeaveByDate]);
  const halfDayPendingCount=useMemo(()=>halfDayRows.filter((d)=>{const k=normalizeHalfDayDateKey(d);if(halfDayDeductedSet.has(k))return false;if(halfDayLeaveOverlayFor(d))return false;return true;}).length,[halfDayRows,halfDayDeductedSet,halfDayLeaveOverlayFor]);
  useEffect(()=>{
    if(typeof onStatusChange!=="function")return;
    onStatusChange({
      loading:isLoading,
      remainingAbsenceDays:remainingAbsenceForSalaryApply,
      remainingTardinessDays:remainingTardinessForSalaryApply,
      halfDayPending:halfDayPendingCount,
      awaitingApproval:absencePending||tardinessPending,
    });
  },[onStatusChange,isLoading,remainingAbsenceForSalaryApply,remainingTardinessForSalaryApply,halfDayPendingCount,absencePending,tardinessPending]);
  const halfDayOnLeaveCount=useMemo(()=>halfDayRows.filter((d)=>!halfDayDeductedSet.has(normalizeHalfDayDateKey(d))&&halfDayLeaveOverlayFor(d)).length,[halfDayRows,halfDayDeductedSet,halfDayLeaveOverlayFor]);

  useEffect(()=>{ if(showScWarningButtons)setPolicySelection("sc"); else setPolicySelection(null); },[showScWarningButtons]);

  // ── Handlers ────────────────────────────────────────────────────────────────
  const openConfirm=(source)=>{ setDeductSource(source); setDeductError(""); setRemark(""); setConfirmDeductionAcknowledged(false); setBorrowChoice(null); setSplitSides({ absence: false, tardiness: false }); setSplitHrs({ absence: "", tardiness: "" }); setSplitMins({ absence: "", tardiness: "" }); setSplitOpen(false); setConfirmOpen(true); };
  const closeConfirm=()=>{ setConfirmOpen(false); setDeductSource(null); setDeductError(""); setRemark(""); setConfirmDeductionAcknowledged(false); };

  // Charge part of a side to a credit (SC, CTO or a leave type) and approve the entry
  const postCreditDeduction=async(code,days,label,leaveEntryType,headers)=>{
    const py=parseInt(year,10),pm=parseInt(month,10);
    const remarks=`${label}: ${convDec(days).toFixed(3)}d (${hmText(days)}) for ${monthName(month)} ${year}`;
    const hrsOut=realHrs(days); // exact to the minute, no float noise in the ledger
    const approve=async(kind,id)=>{ const nid=Number(id); if(!Number.isFinite(nid)||nid<=0)return; await axios.patch(`${API_BASE_URL}/api/earnings/${kind}/${nid}/approve`,{},{headers}); };
    if(code==="SC"){const{data}=await axios.post(`${API_BASE_URL}/api/earnings/sc`,{employeeNumber:employee.employeeNumber,sc_type:"non_commutative",earned_hours:-hrsOut,total_ot_hours:0,period_year:py,period_month:pm,entry_type:"DEDUCTION",remarks},{headers});await approve("sc",data?.id);}
    else if(code==="CTO"){const{data}=await axios.post(`${API_BASE_URL}/api/earnings/cto`,{employeeNumber:employee.employeeNumber,ot_hours:0,earned_hours:-hrsOut,period_year:py,period_month:pm,entry_type:"DEDUCTION",remarks},{headers});await approve("cto",data?.id);}
    else{const{data}=await axios.post(`${API_BASE_URL}/api/earnings/leave`,{employeeNumber:employee.employeeNumber,leave_code:code,earned_hours:-hrsOut,period_year:py,period_month:pm,entry_type:leaveEntryType,remarks},{headers});await approve("leave",data?.id);}
  };

  const handleDeduct=async()=>{
    if(dayHours==null){setDeductError("Could not read this employee's day length. Reload and try again.");return;}
    if(!whRates){setDeductError("Could not read the Working Hours Conversion tables. Reload and try again.");return;}
    if(!employee||!confirmDeductionAcknowledged)return;
    setDeducting(true); setDeductError("");
    const token=localStorage.getItem("token");
    const headers={Authorization:`Bearer ${token}`};
    const approveIfId=async(kind,id)=>{ const nid=Number(id); if(!Number.isFinite(nid)||nid<=0)return; await axios.patch(`${API_BASE_URL}/api/earnings/${kind}/${nid}/approve`,{},{headers}); };
    // Part of a side charged to a credit (the "use what is left" split)
    const postCredit=(code,days,label,leaveEntryType)=>postCreditDeduction(code,days,label,leaveEntryType,headers);
    let borrowedDeductMsg="";
    try{
      if(deductSource==="sc"){
        if(!canApplyAttendanceDeductionToCreditSource("SC",absenceAmountForSource,deductionCreditCtxAbsence)){setDeductError("Service Credit has no usable balance. Use Salary Deduction instead.");setDeducting(false);return;}
        const{data}=await axios.post(`${API_BASE_URL}/api/earnings/sc`,{employeeNumber:employee.employeeNumber,sc_type:"non_commutative",earned_hours:-realHrs(absenceAmountForSource),total_ot_hours:0,period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"DEDUCTION",remarks:`SC-first policy: ${convDec(absenceAmountForSource).toFixed(3)}d absence offset from SC for ${monthName(month)} ${year}`},{headers});
        await approveIfId("sc",data?.id);
      }else if(deductSource==="cto"){
        if(!canApplyAttendanceDeductionToCreditSource("CTO",absenceAmountForSource,deductionCreditCtxAbsence)){setDeductError("CTO has no usable balance. Use Salary Deduction instead.");setDeducting(false);return;}
        const{data}=await axios.post(`${API_BASE_URL}/api/earnings/cto`,{employeeNumber:employee.employeeNumber,ot_hours:0,earned_hours:-realHrs(absenceAmountForSource),period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"DEDUCTION",remarks:`CTO override: ${convDec(absenceAmountForSource).toFixed(3)}d absence offset from CTO for ${monthName(month)} ${year}`},{headers});
        await approveIfId("cto",data?.id);
      }else{
        const absCode=String(absenceSource||"").toUpperCase();
        const tardCodePre=String(tardinessSource||"").toUpperCase();
        if(deductSource==="normal"&&remainingAbsence>1e-5&&remainingAbsenceForSalaryApply>1e-5&&absCode!=="SALARY_DEDUCTION"&&!absenceIsSkipped&&!absSplitOn&&!canApplyAttendanceDeductionToCreditSource(absenceSource,remainingAbsence,deductionCreditCtxAbsence)){setDeductError(`Absences charged to ${humanizeDeductionCharge(absenceSource)} have no usable balance.`);setDeducting(false);return;}
        if(deductSource==="normal"&&remainingTardiness>1e-5&&remainingTardinessForSalaryApply>1e-5&&tardCodePre!=="SALARY_DEDUCTION"&&!tardinessIsSkipped&&!tardSplitOn&&!canApplyAttendanceDeductionToCreditSource(tardinessSource,tardNeedEff,deductionCreditCtxTardiness)){setDeductError(absenceChargedToTardinessPool>0?`Not enough ${humanizeDeductionCharge(tardinessSource)} for tardiness after the absence is charged first. Charge tardiness to another source or to salary.`:`Tardiness charged to ${humanizeDeductionCharge(tardinessSource)} has no usable balance.`);setDeducting(false);return;}
        // 1 · credits: absences first, then tardiness
        if(absSplitOn&&absSplitCovered>1e-5){
          await postCredit(absCode,absSplitCovered,`Absence offset (part; split: ${hmText(absSplitCovered)} from ${humanizeDeductionCharge(absCode)}, ${hmText(absSplitUncovered)} to${borrowChoice?"pending settlement":"salary"})`,"DEDUCTION");
        }else if(willApplyAbsence&&absCode==="SC"){
          const{data}=await axios.post(`${API_BASE_URL}/api/earnings/sc`,{employeeNumber:employee.employeeNumber,sc_type:"non_commutative",earned_hours:-realHrs(remainingAbsence),total_ot_hours:0,period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"DEDUCTION",remarks:`Absence offset from SC: ${convDec(remainingAbsence).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
          await approveIfId("sc",data?.id);
        }else if(willApplyAbsence&&absCode==="CTO"){
          const{data}=await axios.post(`${API_BASE_URL}/api/earnings/cto`,{employeeNumber:employee.employeeNumber,ot_hours:0,earned_hours:-realHrs(remainingAbsence),period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"DEDUCTION",remarks:`Absence offset: ${convDec(remainingAbsence).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
          await approveIfId("cto",data?.id);
        }else if(willApplyAbsence&&absCode&&absCode!=="SALARY_DEDUCTION"){
          const{data}=await axios.post(`${API_BASE_URL}/api/earnings/leave`,{employeeNumber:employee.employeeNumber,leave_code:absCode,earned_hours:-realHrs(remainingAbsence),period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"DEDUCTION",remarks:`Absence offset: ${convDec(remainingAbsence).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
          await approveIfId("leave",data?.id);
        }
        const tardCode=tardCodePre;
        if(tardSplitOn&&tardSplitCovered>1e-5){
          await postCredit(tardCode,tardSplitCovered,`Tardiness deduction (part; split: ${hmText(tardSplitCovered)} from ${humanizeDeductionCharge(tardCode)}, ${hmText(tardSplitUncovered)} to${borrowChoice?"pending settlement":"salary"})`,"TARDINESS_DEDUCTION");
        }else if(willApplyTardiness&&tardCode==="CTO"){
          const{data}=await axios.post(`${API_BASE_URL}/api/earnings/cto`,{employeeNumber:employee.employeeNumber,ot_hours:0,earned_hours:-realHrs(remainingTardiness),period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"DEDUCTION",remarks:`Tardiness deduction: ${convDec(remainingTardiness).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
          await approveIfId("cto",data?.id);
        }else if(willApplyTardiness&&tardCode==="SC"){
          const{data}=await axios.post(`${API_BASE_URL}/api/earnings/sc`,{employeeNumber:employee.employeeNumber,sc_type:"non_commutative",earned_hours:-realHrs(remainingTardiness),total_ot_hours:0,period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"DEDUCTION",remarks:`Tardiness deduction: ${convDec(remainingTardiness).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
          await approveIfId("sc",data?.id);
        }else if(willApplyTardiness&&tardCode&&tardCode!=="SALARY_DEDUCTION"){
          const{data}=await axios.post(`${API_BASE_URL}/api/earnings/leave`,{employeeNumber:employee.employeeNumber,leave_code:tardCode,earned_hours:-realHrs(remainingTardiness),period_year:parseInt(year,10),period_month:parseInt(month,10),entry_type:"TARDINESS_DEDUCTION",remarks:`Tardiness deduction: ${convDec(remainingTardiness).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
          await approveIfId("leave",data?.id);
        }

        // 2 · borrow, 3 · salary — only after the credits above are posted: the server lets HR borrow a type
        // only once its balance is used up. Borrowed hours cover the absence first, then tardiness.
        const salaryAbsToPost=Number(((remainingAbsenceForSalaryApply>1e-5&&absCode==="SALARY_DEDUCTION"&&!(absencePending||absenceApproved)?remainingAbsenceForSalaryApply:0)+absSplitUncovered).toFixed(6));
        const salaryTardToPost=Number(((remainingTardinessForSalaryApply>1e-5&&tardCode==="SALARY_DEDUCTION"&&!(tardinessPending||tardinessApproved)?remainingTardinessForSalaryApply:0)+tardSplitUncovered).toFixed(6));
        let borrowLeftDays=borrowChoice?Math.min(borrowChoice.days,salaryAbsToPost+salaryTardToPost):0;
        const absBorrowedN=Math.min(salaryAbsToPost,borrowLeftDays);borrowLeftDays-=absBorrowedN;
        const tardBorrowedN=Math.min(salaryTardToPost,borrowLeftDays);
        const absSalaryN=Number((salaryAbsToPost-absBorrowedN).toFixed(6));
        const tardSalaryN=Number((salaryTardToPost-tardBorrowedN).toFixed(6));
        const borrowedNowDays=Number((absBorrowedN+tardBorrowedN).toFixed(6));
        if(borrowChoice&&borrowedNowDays>1e-5){
          // Send the hours HR entered exactly: rebuilding them from rounded days can overshoot the limit by a few thousandths
          const hrs=borrowedNowDays>=borrowChoice.days-1e-6?borrowChoice.hours:Number(Math.min(borrowChoice.hours,borrowedNowDays*borrowChoice.hoursPerDay).toFixed(6));
          await postBorrow({
            employeeNumber:employee.employeeNumber,leave_code:borrowChoice.code,hours:hrs,
            period_year:parseInt(year,10),period_month:parseInt(month,10),kind:absBorrowedN>1e-5?"ABSENCE":"TARDINESS",
            remarks:`Pending settlement ${convDec(borrowedNowDays).toFixed(3)}d ${borrowChoice.code} for ${absBorrowedN>1e-5?`absence ${convDec(absBorrowedN).toFixed(3)}d`:""}${absBorrowedN>1e-5&&tardBorrowedN>1e-5?" and ":""}${tardBorrowedN>1e-5?`tardiness ${convDec(tardBorrowedN).toFixed(3)}d`:""} for ${monthName(month)} ${year}`,
          });
          borrowedDeductMsg=`${hrs.toFixed(3)} h of ${borrowChoice.code} set as pending settlement. `;
        }
        if(salaryAbsToPost>1e-5){
          if(absSalaryN>1e-5)await axios.post(`${API_BASE_URL}/api/leave-salary-shortfall`,{employeeNumber:employee.employeeNumber,periodYear:parseInt(year,10),periodMonth:parseInt(month,10),shortfallDays:convDec(absSalaryN),shortfallHours:realHrs(absSalaryN),leaveCode:"ABSENCE",entryType:"ATTENDANCE_SALARY_DEDUCTION",remarks:`Attendance absence charged to salary: ${convDec(absSalaryN).toFixed(3)}d (${hmText(absSalaryN)}) for ${monthName(month)} ${year}${absSplitOn?` — split: ${hmText(absSplitCovered)} deducted from ${humanizeDeductionCharge(absCode)}, rest to salary`:""}`},{headers});
        }
        if(salaryTardToPost>1e-5){
          if(tardSalaryN>1e-5)await axios.post(`${API_BASE_URL}/api/leave-salary-shortfall`,{employeeNumber:employee.employeeNumber,periodYear:parseInt(year,10),periodMonth:parseInt(month,10),shortfallDays:convDec(tardSalaryN),shortfallHours:realHrs(tardSalaryN),leaveCode:"TARDINESS",entryType:"TARDINESS_SALARY_DEDUCTION",remarks:`Attendance tardiness charged to salary: ${convDec(tardSalaryN).toFixed(3)}d (${hmText(tardSalaryN)}) for ${monthName(month)} ${year}${tardSplitOn?` — split: ${hmText(tardSplitCovered)} deducted from ${humanizeDeductionCharge(tardCode)}, rest to salary`:""}`},{headers});
        }
      }
      setDeductSuccess(borrowedDeductMsg?`${borrowedDeductMsg}Deduction submitted successfully.`:"Deduction submitted successfully.");
      setBorrowChoice(null);
      closeConfirm();
      await Promise.all([fetchBalances(),fetchExistingDeductions(),fetchPeriodSalaryShortfall()]);
      if(onDeductSuccess)onDeductSuccess();
      setTimeout(()=>setDeductSuccess(""),5000);
    }catch(err){
      setDeductError("Deduction failed: "+borrowErrorMessage(err)+(borrowedDeductMsg?` ${borrowedDeductMsg}The rest was not recorded. Check the Salary Shortfall tab before retrying.`:""));
    }finally{setDeducting(false);}
  };

  const handleSalaryShortcutConfirm=async()=>{
    if(dayHours==null){setSalaryOnlyModalError("Could not read this employee's day length. Reload and try again.");return;}
    if(!whRates){setSalaryOnlyModalError("Could not read the Working Hours Conversion tables. Reload and try again.");return;}
    if(!employee||salaryModalTotalDays<=1e-5)return;
    setSalaryOnlySubmitting(true); setSalaryOnlyModalError("");
    const token=localStorage.getItem("token");
    const headers={Authorization:`Bearer ${token}`};
    const py=parseInt(year,10), pm=parseInt(month,10);
    const absTotal=salaryModalAbsenceDays>1e-5&&!(absencePending||absenceApproved)?salaryModalAbsenceDays:0;
    const tardTotal=salaryModalTardinessDays>1e-5&&!(tardinessPending||tardinessApproved)?salaryModalTardinessDays:0;
    // What the source still has is charged first; only the rest is borrowed / charged to salary.
    const absCredit=absTotal>1e-5?Math.min(modalAbsCovered,absTotal):0;
    const tardCredit=tardTotal>1e-5?Math.min(modalTardCovered,tardTotal):0;
    const absDays=Number((absTotal-absCredit).toFixed(6));
    const tardDays=Number((tardTotal-tardCredit).toFixed(6));
    let creditMsg="";
    // Borrowed hours cover the absence first, then tardiness; whatever is left is charged to salary.
    let borrowLeft=borrowChoice?Math.min(borrowChoice.days,absDays+tardDays):0;
    const absBorrowed=Math.min(absDays,borrowLeft); borrowLeft-=absBorrowed;
    const tardBorrowed=Math.min(tardDays,borrowLeft);
    const absSalary=Number((absDays-absBorrowed).toFixed(6));
    const tardSalary=Number((tardDays-tardBorrowed).toFixed(6));
    const borrowedDays=Number((absBorrowed+tardBorrowed).toFixed(6));
    let borrowedMsg="";
    try{
      if(absCredit>1e-5)await postCreditDeduction(String(absenceSource).toUpperCase(),absCredit,"Absence offset (part)","DEDUCTION",headers);
      if(tardCredit>1e-5)await postCreditDeduction(String(tardinessSource).toUpperCase(),tardCredit,"Tardiness deduction (part)","TARDINESS_DEDUCTION",headers);
      if(absCredit+tardCredit>1e-5)creditMsg=`${(absCredit+tardCredit).toFixed(3)} d charged to the remaining leave balance. `;
      if(borrowChoice&&borrowedDays>1e-5){
        // One borrow per employee and credit type: record the whole borrowed amount first (it is validated on the server).
        // Send the hours HR entered exactly (rebuilding them from rounded days can overshoot the limit by a few thousandths).
        const hrs=borrowedDays>=borrowChoice.days-1e-6?borrowChoice.hours:Number(Math.min(borrowChoice.hours,borrowedDays*borrowChoice.hoursPerDay).toFixed(6));
        await postBorrow({
          employeeNumber:employee.employeeNumber,leave_code:borrowChoice.code,hours:hrs,
          period_year:py,period_month:pm,kind:absBorrowed>1e-5?"ABSENCE":"TARDINESS",
          remarks:`Pending settlement ${convDec(borrowedDays).toFixed(3)}d ${borrowChoice.code} for ${absBorrowed>1e-5?`absence ${convDec(absBorrowed).toFixed(3)}d`:""}${absBorrowed>1e-5&&tardBorrowed>1e-5?" and ":""}${tardBorrowed>1e-5?`tardiness ${convDec(tardBorrowed).toFixed(3)}d`:""} for ${monthName(month)} ${year}`,
        });
        borrowedMsg=`${hrs.toFixed(3)} h of ${borrowChoice.code} set as pending settlement. `;
      }
      if(absSalary>1e-5)
        await axios.post(`${API_BASE_URL}/api/leave-salary-shortfall`,{employeeNumber:employee.employeeNumber,periodYear:py,periodMonth:pm,shortfallDays:convDec(absSalary),shortfallHours:realHrs(absSalary),leaveCode:"ABSENCE",entryType:"ATTENDANCE_SALARY_DEDUCTION",remarks:`Attendance absence charged to salary: ${convDec(absSalary).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
      if(tardSalary>1e-5)
        await axios.post(`${API_BASE_URL}/api/leave-salary-shortfall`,{employeeNumber:employee.employeeNumber,periodYear:py,periodMonth:pm,shortfallDays:convDec(tardSalary),shortfallHours:realHrs(tardSalary),leaveCode:"TARDINESS",entryType:"TARDINESS_SALARY_DEDUCTION",remarks:`Attendance tardiness charged to salary: ${convDec(tardSalary).toFixed(3)}d for ${monthName(month)} ${year}`},{headers});
      setDeductSuccess(creditMsg+(borrowedDays>1e-5?(absSalary+tardSalary>1e-5?`${borrowedMsg}The rest was recorded as salary shortfall.`:`${borrowedMsg}No salary deduction.`):"Salary shortfall recorded."));
      setSalaryOnlyModalOpen(false);
      setBorrowChoice(null);
      await Promise.all([fetchBalances(),fetchExistingDeductions(),fetchPeriodSalaryShortfall()]);
      if(onDeductSuccess)onDeductSuccess();
      setTimeout(()=>setDeductSuccess(""),5000);
    }catch(err){
      const partial=(creditMsg||borrowedMsg)?` ${creditMsg}${borrowedMsg}The salary part was not recorded. Check the balances and the Salary Shortfall tab before retrying.`:"";
      setSalaryOnlyModalError((borrowErrorMessage(err))+partial);
    }finally{setSalaryOnlySubmitting(false);}
  };

  // ── Derived display helpers ─────────────────────────────────────────────────
  const showAbsence=absentDays>0;
  const showTardiness=tardDays>0;
  const showStep1=showAbsence||showTardiness||showScWarningButtons;
  const lockedAbsencePolicy=absencePending||absenceApproved||scPending||scApproved;
  const useScCtoPolicyPreview=showScWarningButtons&&remainingAbsence>0&&!absenceCoveredBySC&&!absenceFullyDeducted&&!lockedAbsencePolicy;

  const absenceOptionLabel=absenceOptionsUi.find((o)=>o.value===absenceSource)?.label?.trim()||"";
  const tardinessOptionLabel=tardinessOptionsUi.find((o)=>o.value===tardinessSource)?.label?.trim()||"";
  const tardinessDisplayOptionLabel=tardinessOptionsUi.find((o)=>o.value===tardinessDisplaySource)?.label?.trim()||"";

  const scopeLabelFromSource=(src,optionLabel)=>{
    if(optionLabel){const paren=optionLabel.match(/\(([^)]+)\)\s*$/);if(paren?.[1])return String(paren[1]).trim();}
    if(isDeductionSkipSource(src))return"—";
    const u=String(src||"").toUpperCase();
    return u==="SALARY_DEDUCTION"?"Salary":u||"—";
  };

  // ── What was posted this period, per side: credits (with balance before / after), salary, pending settlement ──
  const sumByLeaveCode=(rows)=>rows.reduce((m,e)=>{const c=String(e.leave_code||"VL").toUpperCase();m[c]=(m[c]||0)+Math.abs(toNum(e.earned_hours))/hpd;return m;},{});
  const absCreditPosted=sumByLeaveCode(existingAbsenceLeaveDeductions);
  if(alreadyScDeductedAbsenceOnly>1e-9)absCreditPosted.SC=(absCreditPosted.SC||0)+alreadyScDeductedAbsenceOnly;
  const absCtoPosted=Math.max(0,alreadyCtoDeducted-postedTardinessCtoDays);
  if(absCtoPosted>1e-9)absCreditPosted.CTO=(absCreditPosted.CTO||0)+absCtoPosted;
  const tardCreditPosted=sumByLeaveCode(existingTardinessDeductions);
  if(postedTardinessScDays>1e-9)tardCreditPosted.SC=(tardCreditPosted.SC||0)+postedTardinessScDays;
  if(postedTardinessCtoDays>1e-9)tardCreditPosted.CTO=(tardCreditPosted.CTO||0)+postedTardinessCtoDays;
  const poolNowDays=(code)=>code==="SC"?scBuffer:code==="CTO"?ctoBal:toNum(assignmentMap[code]?.remaining_hours)/hpd;
  // Absences post first, so on a shared pool its "before" also includes what tardiness took afterwards
  const postedBlocks=(own,later)=>Object.entries(own).filter(([,d])=>d>1e-6).map(([code,d])=>{
    const before=poolNowDays(code)+d+(later[code]||0);
    return{code,before,deducted:d,after:before-d};
  });
  const absPostedBlocks=postedBlocks(absCreditPosted,tardCreditPosted);
  const tardPostedBlocks=postedBlocks(tardCreditPosted,{});
  const absPostedSalary=postedSalaryAbsenceDays;
  const absPostedBorrow=borrowedAbsenceDays;
  const tardPostedSalary=postedSalaryTardinessDays;
  const tardPostedBorrow=borrowedTardinessDays;
  const hasAbsPosted=absPostedBlocks.length>0||absPostedSalary>1e-6||absPostedBorrow>1e-6;
  const hasTardPosted=tardPostedBlocks.length>0||tardPostedSalary>1e-6||tardPostedBorrow>1e-6;
  const absPostedTotal=absPostedBlocks.reduce((a,b)=>a+b.deducted,0)+absPostedSalary+absPostedBorrow;
  const tardPostedTotal=tardPostedBlocks.reduce((a,b)=>a+b.deducted,0)+tardPostedSalary+tardPostedBorrow;
  const postedParts=(blocks,salary,borrow)=>[...blocks.map((b)=>b.code),...(salary>1e-6?["Salary"]:[]),...(borrow>1e-6?["Pending"]:[])];
  // "VL 1.250 d + Salary 0.356 d" when a side was split across a credit and salary / pending settlement
  const postedSplitText=(blocks,salary,borrow)=>(blocks.length>0&&(salary>1e-6||borrow>1e-6))
    ?"Split: "+[...blocks.map((b)=>`${b.code} ${b.deducted.toFixed(3)} d`),...(salary>1e-6?[`Salary ${salary.toFixed(3)} d`]:[]),...(borrow>1e-6?[`Pending ${borrow.toFixed(3)} d`]:[])].join(" + ")+"."
    :"";
  const absSplitText=postedSplitText(absPostedBlocks,absPostedSalary,absPostedBorrow);
  const tardSplitText=postedSplitText(tardPostedBlocks,tardPostedSalary,tardPostedBorrow);

  const absenceOffsetScopeLabel=scopeLabelFromSource(absenceSource,absenceOptionLabel);

  // The pool the absence is actually drawn from — the card's title and rows follow it,
  // so "SC first" / "CTO first" / a Step 2 leave choice reads as what will happen.
  const absencePool=useScCtoPolicyPreview
    ?(policySelection==="cto"?"CTO":"SC")
    :absenceCoveredBySC?"SC"
    :absenceIsSkipped?""
    :String(absenceSource||"").toUpperCase();
  const absenceOffsetTitle=hasAbsPosted
    ?`Absence offset (${postedParts(absPostedBlocks,absPostedSalary,absPostedBorrow).join(" + ")})`
    :useScCtoPolicyPreview
    ?`Absence offset (${absencePool} first)`
    :absencePool==="SC"?"Absence offset (SC)"
    :absencePool==="CTO"?"Absence offset (CTO)"
    :absencePool==="SALARY_DEDUCTION"?"Absence offset (Salary)"
    :absencePool&&absenceOffsetScopeLabel&&absenceOffsetScopeLabel!=="—"?`Absence offset (${absenceOffsetScopeLabel})`
    :"Absence offset (SC / CTO)";

  const tardinessOffsetScopeLabel=scopeLabelFromSource(tardinessDisplaySource,tardinessDisplayOptionLabel);

  const tardinessLedgerHeading=tardinessIsSkipped&&!postedTardinessChargeSource?postedTardinessLeaveCode:tardinessDisplayOptionLabel||(String(tardinessDisplaySource).toUpperCase()==="CTO"?"Compensatory Time Off (CTO)":String(tardinessDisplaySource).toUpperCase()==="SC"?"Service Credit (SC)":"Leave");
  const tardinessOffsetTitle=hasTardPosted?`Tardiness offset (${postedParts(tardPostedBlocks,tardPostedSalary,tardPostedBorrow).join(" + ")})`:`Tardiness offset (${tardinessOffsetScopeLabel})`;

  const balanceDaysForTardinessSource=(src)=>{
    if(isDeductionSkipSource(src))return vlBal;
    const code=String(src||"").toUpperCase();
    if(!code||code==="SALARY_DEDUCTION")return code==="SALARY_DEDUCTION"?0:vlBal;
    if(code==="SC")return scBuffer;
    if(code==="CTO")return ctoBal;
    const d=getDeductionSourceBalanceDays(src,deductionCreditCtxTardiness);
    return d!=null&&Number.isFinite(d)?d:0;
  };
  const tardDisplayBalDays=balanceDaysForTardinessSource(tardinessDisplaySource);

  const absenceLedgerOutline=showAbsence&&absenceCoveredBySC&&absentDays>0?scApproved?"success":"warning":showAbsence&&absenceFullyDeducted&&!absenceCoveredBySC?absenceApproved?"success":"warning":showAbsence&&absentDays>0&&absenceSalaryFullyRecovered&&!absenceCoveredBySC&&!absenceFullyDeducted?"success":"default";
  const tardinessLedgerOutline=showTardiness&&tardinessFullyDeducted?tardinessApproved||tardinessSalaryFullyRecovered?"success":"warning":"default";

  const absenceDoneUi=showAbsence&&(absenceCoveredBySC||absenceFullyDeducted||(absentDays>0&&absenceSalaryFullyRecovered));
  const absenceHeaderDays=!showAbsence?0:absenceDoneUi?(absPostedTotal>1e-6?absPostedTotal:absentDays):remainingAbsence;
  const absenceHeaderValue=absenceHeaderDays>1e-6?`−${convDec(absenceHeaderDays).toFixed(3)} d`:"—";
  const absenceHeaderSub=absenceHeaderDays>1e-6?daysToHM(absenceHeaderDays):"";
  const absenceHeaderColor=!showAbsence?T.faint:absenceCoveredBySC||absenceFullyDeducted?"#2e7d32":remainingAbsence>0?"#c62828":T.faint;
  const tardinessHeaderDays=!showTardiness?0:tardinessFullyDeducted?(tardPostedTotal>1e-6?tardPostedTotal:tardDays):remainingTardiness;
  const tardinessHeaderValue=tardinessHeaderDays>1e-6?`−${convDec(tardinessHeaderDays).toFixed(3)} d`:"—";
  const tardinessHeaderSub=tardinessHeaderDays>1e-6?daysToHM(tardinessHeaderDays):"";
  const tardinessHeaderColor=!showTardiness?T.faint:tardinessFullyDeducted?"#2e7d32":remainingTardiness>0?"#c62828":T.faint;

  const leftAbsLedgerBal=!showAbsence?null:useScCtoPolicyPreview?policySelection==="cto"?Number((ctoBal-remainingAbsence).toFixed(3)):Number((scBuffer-remainingAbsence).toFixed(3)):absenceIsSkipped?Number(ctoBal.toFixed(3)):absenceFullyDeducted||absenceCoveredBySC?Number((ctoBal-alreadyCtoDeducted).toFixed(3)):String(absenceSource).toUpperCase()==="SC"?newScBalanceAfterAbsence:String(absenceSource).toUpperCase()==="CTO"?newCtoBalance:String(absenceSource).toUpperCase()!=="SALARY_DEDUCTION"?Number((toNum(assignmentMap[absenceSource]?.remaining_hours)/hpd-remainingAbsence).toFixed(3)):newCtoBalance;
  const leftAbsLedgerLabel=!showAbsence?"":useScCtoPolicyPreview?policySelection==="cto"?"New CTO balance":"New SC balance":absenceIsSkipped?"No change":absenceFullyDeducted||absenceCoveredBySC?"New CTO bal":String(absenceSource).toUpperCase()==="SC"?"New SC bal":String(absenceSource).toUpperCase()==="CTO"?"New CTO bal":String(absenceSource).toUpperCase()!=="SALARY_DEDUCTION"?`New ${humanizeDeductionCharge(absenceSource)} bal`:"New CTO bal";
  const rightTardLedgerBal=!showTardiness?null:tardinessIsSkipped&&!postedTardinessChargeSource?Number(tardDisplayBalDays.toFixed(3)):tardinessFullyDeducted?(()=>{
    const code=String(tardinessDisplaySource||"").toUpperCase();
    if(code==="SC")return Number((scBuffer-postedTardinessScDays).toFixed(3));
    if(code==="CTO")return Number((ctoBal-postedTardinessCtoDays).toFixed(3));
    if(code==="SALARY_DEDUCTION")return 0;
    return Number((tardDisplayBalDays-totalTardPostedLeave).toFixed(3));
  })():Number((tardDisplayBalDays-absenceChargedToTardinessPool-(tardinessIsSkipped?0:remainingTardiness)).toFixed(3));
  const rightTardLedgerLabel=!showTardiness?"":tardinessIsSkipped&&!postedTardinessChargeSource?"No change":String(tardinessDisplaySource).toUpperCase()==="SALARY_DEDUCTION"?"Salary (no leave deducted)":`New ${humanizeDeductionCharge(tardinessDisplaySource)} bal`;

  // ── Confirm modal data ──────────────────────────────────────────────────────
  const confirmSlipTotalDays=useMemo(()=>{
    if(deductSource==="sc"||deductSource==="cto")return absenceAmountForSource;
    if(deductSource==="normal"&&applyIsSalaryOnly)return Number((remainingAbsenceForSalaryApply+remainingTardinessForSalaryApply).toFixed(6));
    return Number(((willApplyAbsence?remainingAbsence:0)+(willApplyTardiness?remainingTardiness:0)).toFixed(6));
  },[deductSource,absenceAmountForSource,applyIsSalaryOnly,remainingAbsenceForSalaryApply,remainingTardinessForSalaryApply,willApplyAbsence,remainingAbsence,willApplyTardiness,remainingTardiness]);
  const confirmSlipTotalHrs=confirmSlipTotalDays*hpd;

  const confirmTransactionLines=useMemo(()=>{
    const lines=[];
    if(deductSource==="sc"||deductSource==="cto"){lines.push({key:"abs-policy",title:"Absence deduction",sub:`Charged to ${deductSource.toUpperCase()} · ${convDec(absentDays).toFixed(3)} day(s) assessed`,amount:absenceAmountForSource});return lines;}
    if(deductSource==="normal"){
      if(willApplyAbsence&&remainingAbsence>0)lines.push({key:"abs",title:"Absence deduction",sub:`Charged to ${humanizeDeductionCharge(absenceSource)} · ${convDec(absentDays).toFixed(3)}d absent`,amount:remainingAbsence});
      else if(willApplyAbsenceToSalary&&remainingAbsenceForSalaryApply>1e-5)lines.push({key:"abs-sal",title:"Absence deduction",sub:"Charged to salary · assessed absence",amount:remainingAbsenceForSalaryApply});
      if(willApplyTardiness&&remainingTardiness>0)lines.push({key:"tar",title:"Tardiness deduction",sub:`Charged to ${tardinessOffsetScopeLabel} · ${tardHrs.toFixed(3)} hrs late`,amount:remainingTardiness});
      else if(willApplyTardinessToSalary&&remainingTardinessForSalaryApply>1e-5)lines.push({key:"tar-sal",title:"Tardiness deduction",sub:"Charged to salary · assessed tardiness",amount:remainingTardinessForSalaryApply});
    }
    return lines;
  },[deductSource,absentDays,absenceAmountForSource,willApplyAbsence,remainingAbsence,absenceSource,willApplyAbsenceToSalary,remainingAbsenceForSalaryApply,willApplyTardiness,remainingTardiness,tardinessOffsetScopeLabel,tardHrs,willApplyTardinessToSalary,remainingTardinessForSalaryApply]);

  const confirmModalBalanceTiles=useMemo(()=>{
    if(!deductSource)return[];
    const tiles=[];
    if(deductSource==="sc"){const nb=allowScNegZero&&Object.is(newScBalance,-0)?0:newScBalance;tiles.push({key:"sc",label:"SC before",before:scBuffer,delta:-absenceAmountForSource,after:nb});}
    else if(deductSource==="cto")tiles.push({key:"cto",label:"CTO before",before:ctoBal,delta:-absenceAmountForSource,after:newCtoBalanceOverride});
    else if(deductSource==="normal"){
      if(willApplyAbsence&&remainingAbsence>0){
        const au=String(absenceSource||"").toUpperCase();
        const absStep={label:"1st · Absence",delta:-remainingAbsence};
        if(au==="CTO")tiles.push({key:"cto-a",code:au,label:"CTO before",before:ctoBal,delta:-remainingAbsence,after:newCtoBalance,steps:[absStep]});
        else if(au==="SC")tiles.push({key:"sc-a",code:au,label:"SC before",before:scBuffer,delta:-remainingAbsence,after:newScBalanceAfterAbsence,steps:[absStep]});
        else if(au!=="SALARY_DEDUCTION"){const prev=toNum(assignmentMap[absenceSource]?.remaining_hours)/hpd;tiles.push({key:`leave-${au}`,code:au,label:`${humanizeDeductionCharge(absenceSource)} before`,before:prev,delta:-remainingAbsence,after:prev-remainingAbsence,steps:[absStep]});}
      }
      if(willApplyTardiness&&remainingTardiness>0){
        const code=String(tardinessSource||"").toUpperCase();
        const tardStep={label:"2nd · Tardiness",delta:-remainingTardiness};
        // Same pool as the absence: one running balance (absence first, then tardiness).
        const shared=tiles.find((t)=>t.code===code);
        if(shared){shared.delta+=tardStep.delta;shared.after=newVlBalance;shared.steps.push(tardStep);}
        else{const short=code==="VL"?"VL":code==="CTO"?"CTO":humanizeDeductionCharge(tardinessSource);tiles.push({key:"tard",code,label:`${short} before`,before:tardPoolBeforeTardiness,delta:-remainingTardiness,after:newVlBalance,steps:[{...tardStep,label:"Tardiness"}]});}
      }
    }
    return tiles;
  },[deductSource,allowScNegZero,newScBalance,scBuffer,absenceAmountForSource,ctoBal,newCtoBalanceOverride,willApplyAbsence,remainingAbsence,absenceSource,assignmentMap,newCtoBalance,newScBalanceAfterAbsence,willApplyTardiness,remainingTardiness,tardinessSource,tardPoolBeforeTardiness,newVlBalance]);

  const slipAfterDotColor=(after)=>after<0?T.balBad:Math.abs(after)<1e-9?"#f59e0b":T.balOk;
  const slipAfterTextColor=(after)=>after<0?T.balBad:Math.abs(after)<1e-9?"#92400e":T.balOk;

  if(!attendanceData?.summary)return null;
  const summaryOutOfDate=absenceReconcile.skipDays>0||absenceReconcile.missingDays>0;
  const hasAnything=absentDays>0||tardDays>0||absenceFullyDeducted||tardinessFullyDeducted||(empCatAllowsCto&&ctoBal>0)||scBuffer>0||halfDayRows.length>0||summaryOutOfDate;
  if(!hasAnything&&!balLoading)return null;

  // ─── RENDER ────────────────────────────────────────────────────────────────
  return (
    <>
      <Box sx={{ mt:0, display:"flex", flexDirection:"column", gap:2 }}>
        {deductSuccess && (
          <Alert severity="success" sx={{ py:0.5, fontSize:"0.65rem", borderRadius:1.25 }}>{deductSuccess}</Alert>
        )}
        {absenceReconcile.skipDays>0 && (
          <Alert severity="info" sx={{ py:0.5, fontSize:"0.65rem", borderRadius:1.25 }}>
            Attendance summary is out of date: {absenceReconcile.skipDays} absence day(s) now have HR-approved leave
            ({absenceReconcile.coveredDates.join(", ")}). The leave request already deducted {absenceReconcile.skipDays===1?"it":"them"}, so {absenceReconcile.skipDays===1?"it is":"they are"} not charged again here.
            Re-save the Attendance Summary to update the record.
          </Alert>
        )}
        {absenceReconcile.missingDays>0 && (
          <Alert severity="warning" sx={{ py:0.5, fontSize:"0.65rem", borderRadius:1.25 }}>
            Attendance now shows {absenceReconcile.missingDays} more absence day(s) than the saved summary (a leave may have been denied or cancelled after it was saved).
            Re-save the Attendance Summary before deducting.
          </Alert>
        )}

        {/* ═══ STEP 1 ═══ */}
        {showStep1 && (
          <Box sx={{ pt:1 }}>
            <Box sx={{ pb:1.75, display:"flex", alignItems:"center", justifyContent:"space-between", gap:1, flexWrap:"wrap" }}>
              <Box sx={{ display:"flex", alignItems:"baseline", gap:1, minWidth:0 }}>
                <Typography sx={{ fontSize:"0.95rem", fontWeight:700, color:T.text, fontFamily:T.poppins }}>
                  Absence &amp; tardiness offset
                </Typography>
                <Typography sx={{ fontSize:"0.72rem", color:T.muted, fontFamily:T.poppins }}>
                  Select a card to expand
                </Typography>
              </Box>
              <Box sx={{ display:"flex", alignItems:"center", gap:0.5, flexWrap:"wrap" }}>
                {isLoading && <CircularProgress size={11} sx={{ color:T.accent }} />}
                {scBuffer>0&&<Chip size="small" label={`SC: ${scBuffer.toFixed(3)} d`} sx={{ height:18,fontSize:"0.6rem",fontWeight:600,bgcolor:"#EAF3DE",color:"#27500A",border:"none" }} />}
                {(absencePending||absenceApproved)&&<SBadge approved={absenceApproved} />}
                {(scPending||scApproved)&&<SBadge label={scApproved?"SC applied":"SC pending"} approved={scApproved} />}
                {(tardinessPending||tardinessApproved)&&showTardiness&&<SBadge approved={tardinessApproved} />}
                {bothDone&&<SBadge label="All done" approved />}
              </Box>
            </Box>

            <Box>
              {showScWarningButtons && (
                <Box sx={{ display:"flex", gap:0.75, alignItems:"flex-start", p:"8px 10px", mb:1, borderRadius:1.25, bgcolor:"#FAEEDA", border:"0.5px solid #FAC775" }}>
                  <Box sx={{ width:13,height:13,borderRadius:"50%",bgcolor:"#FAC775",color:"#633806",fontSize:"0.6rem",fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,mt:"2px" }}>!</Box>
                  <Typography sx={{ fontSize:"0.7rem", color:"#633806", fontFamily:T.poppins, lineHeight:1.4 }}>
                    Policy: deduct from <strong>Service Credits first</strong> before CTO.
                  </Typography>
                </Box>
              )}

              {showScWarningButtons&&absentDays>0&&!absenceCoveredBySC&&!absenceFullyDeducted&&remainingAbsence>0&&(
                <Box sx={{ border:"2px solid #185FA5", borderRadius:1.25, overflow:"hidden", mb:1 }}>
                  <Box sx={{ px:1, py:0.4, bgcolor:"#E6F1FB", borderBottom:"1px solid #B5D4F4" }}>
                    <Typography sx={{ fontSize:"0.66rem", fontWeight:700, color:"#0C447C", fontFamily:T.poppins }}>Draw order</Typography>
                  </Box>
                  <Box sx={{ px:1, py:0.75, bgcolor:"#fff" }}>
                    <FormControl fullWidth size="small">
                      <InputLabel id="cto-sc-first-pool-step1">SC vs CTO — draw first</InputLabel>
                      <Select labelId="cto-sc-first-pool-step1" label="SC vs CTO — draw first"
                        value={policySelection==="cto"?"cto":"sc"}
                        onChange={(e)=>setPolicySelection(e.target.value)}
                        disabled={deducting||isLoading||scPending||scApproved||absencePending||absenceApproved}
                        sx={{ fontSize:"0.78rem", borderRadius:1, bgcolor:"#fff" }}>
                        <MenuItem value="sc"><Box sx={{ display:"flex",alignItems:"center",gap:0.75 }}><SCIcon sx={{ fontSize:15,color:"#2e7d32" }} />Service Credit first</Box></MenuItem>
                        <MenuItem value="cto"><Box sx={{ display:"flex",alignItems:"center",gap:0.75 }}><CTOIcon sx={{ fontSize:15,color:"#6a1b9a" }} />CTO first</Box></MenuItem>
                      </Select>
                    </FormControl>
                  </Box>
                </Box>
              )}

              <Box sx={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:2 }}>
                {/* LEFT — Absence offset */}
                <CollapsibleLedger
                  title={absenceOffsetTitle}
                  valueLabel={absenceHeaderValue}
                  valueSub={absenceHeaderSub}
                  valueApprox={absenceHeaderDays>1e-6?daysToApprox(absenceHeaderDays):""}
                  valueColor={absenceHeaderColor}
                  outline={absenceLedgerOutline}
                  open={offsetsOpen}
                  onToggle={setOffsetsOpen}
                  statusBadge={
                    !showAbsence ? (
                      <Chip size="small" label="None" sx={{ height:15,fontSize:"0.55rem",fontWeight:600,bgcolor:"rgba(46,125,50,0.1)",color:"#1b5e20",border:"none" }} />
                    ) : absenceCoveredBySC ? (
                      <SBadge label={scApproved?"SC applied":"SC pending"} approved={scApproved} />
                    ) : absenceFullyDeducted ? (
                      <SBadge label={absenceApproved?"Applied":"Pending"} approved={absenceApproved} />
                    ) : null
                  }
                  footer={
                    !showAbsence ? (
                      <Box sx={{ px:1.25,py:0.5,borderTop:"1px solid rgba(46,125,50,0.22)",bgcolor:"rgba(46,125,50,0.06)",display:"flex",alignItems:"center",gap:0.5,minHeight:26 }}>
                        <CheckIcon sx={{ fontSize:12,color:"#2e7d32",flexShrink:0 }} />
                        <Typography noWrap sx={{ fontSize:"0.6rem",fontWeight:600,color:"#1b5e20",fontFamily:T.poppins,flex:1,minWidth:0 }}>{NO_ABSENCES_RECORDED_MESSAGE}</Typography>
                      </Box>
                    ) : absenceCoveredBySC ? (
                      <Box sx={{ px:1.25,py:0.5,borderTop:`1.5px solid ${scApproved?"rgba(46,125,50,0.38)":"rgba(230,81,0,0.35)"}`,bgcolor:scApproved?"rgba(46,125,50,0.07)":"rgba(230,81,0,0.07)",display:"flex",alignItems:"center",gap:0.5,minHeight:26 }}>
                        <CheckIcon sx={{ fontSize:12,color:scApproved?"#2e7d32":"#e65100",flexShrink:0 }} />
                        <Typography noWrap sx={{ fontSize:"0.6rem",fontWeight:700,color:scApproved?"#1b5e20":"#7a4a00",fontFamily:T.poppins,flex:1,minWidth:0 }}>
                          {scApproved?"Covered by SC — applied.":"SC offset pending approval."}
                        </Typography>
                      </Box>
                    ) : absenceFullyDeducted ? (
                      <Box sx={{ px:1.25,py:0.5,borderTop:`1.5px solid ${absenceApproved?"rgba(46,125,50,0.38)":"rgba(230,81,0,0.35)"}`,bgcolor:absenceApproved?"rgba(46,125,50,0.07)":"rgba(230,81,0,0.07)",display:"flex",alignItems:"center",gap:0.5,minHeight:26 }}>
                        <CheckIcon sx={{ fontSize:12,color:absenceApproved?"#2e7d32":"#e65100",flexShrink:0 }} />
                        <Typography noWrap sx={{ fontSize:"0.6rem",fontWeight:700,color:absenceApproved?"#1b5e20":"#7a4a00",fontFamily:T.poppins,flex:1,minWidth:0 }}>
                          {absSplitText||(absenceApproved?"Fully deducted.":"Pending approval.")}
                        </Typography>
                      </Box>
                    ) : absenceSalaryFullyRecovered&&!absenceCoveredBySC&&!absenceFullyDeducted ? (
                      <Box sx={{ px:1.25,py:0.5,borderTop:"1.5px solid rgba(46,125,50,0.38)",bgcolor:"rgba(46,125,50,0.07)",display:"flex",alignItems:"center",gap:0.5,minHeight:26 }}>
                        <CheckIcon sx={{ fontSize:12,color:"#2e7d32",flexShrink:0 }} />
                        <Typography noWrap sx={{ fontSize:"0.6rem",fontWeight:700,color:"#1b5e20",fontFamily:T.poppins,flex:1,minWidth:0 }}>{absSplitText||(borrowedAbsenceDays>1e-9?(postedSalaryAbsenceDays>1e-9?`Pending settlement ${convDec(borrowedAbsenceDays).toFixed(3)} d; rest charged to salary.`:"Covered by pending credits settlement."):"Charged to salary.")}</Typography>
                      </Box>
                    ) : leftAbsLedgerBal!=null ? (
                      <BalanceFooter bal={leftAbsLedgerBal} label={leftAbsLedgerLabel} />
                    ) : (
                      <Box sx={{ px:1.1,py:0.6,borderTop:"1px solid rgba(0,0,0,0.08)",bgcolor:"rgba(0,0,0,0.02)" }}>
                        <Typography sx={{ fontSize:"0.6rem",color:T.muted,fontFamily:T.poppins }}>No absence offset this period.</Typography>
                      </Box>
                    )
                  }
                >
                  {showAbsence&&hasAbsPosted ? (
                    <>
                      <R label="Absences recorded" sub="This period" value={`− ${convDec(absentDays).toFixed(3)} d`} valueColor="#c62828" valueSub={daysToHM(absentDays)} bold />
                      <PostedSummary hpd={hpd} convDec={convDec} blocks={absPostedBlocks} salaryDays={absPostedSalary} borrowDays={absPostedBorrow} />
                      {remainingAbsenceForSalaryApply>1e-5&&!absenceCoveredBySC&&<R label="Still to deduct" value={`− ${convDec(remainingAbsenceForSalaryApply).toFixed(3)} d`} valueColor="#c62828" valueSub={daysToHM(remainingAbsenceForSalaryApply)} bold />}
                    </>
                  ) : showAbsence ? (
                    <>
                      {absencePool==="SC" ? (
                        <>
                          <R label="Service Credit (SC) balance" sub={balLoading?"Loading…":useScCtoPolicyPreview?"Current · drawn first":"Current"} value={balLoading?"…":fmtDays3(scBuffer,{allowNegZero:allowScNegZero})} valueColor={scBuffer>0?"#185FA5":T.faint} bold />
                          {useScCtoPolicyPreview&&empCatAllowsCto && <R label="CTO balance" sub="Used after SC" value={balLoading?"…":`${ctoBal.toFixed(3)} d`} valueColor={T.faint} faded />}
                        </>
                      ) : absencePool==="CTO" ? (
                        <>
                          <R label="Compensatory Time Off (CTO) balance" sub={balLoading?"Loading…":useScCtoPolicyPreview?"Current · drawn first":"Current"} value={balLoading?"…":`${ctoBal.toFixed(3)} d`} valueColor={ctoBal>0?"#1e4d20":T.faint} bold />
                          {useScCtoPolicyPreview&&scBuffer>0 && <R label="SC balance" sub="Used after CTO" value={fmtDays3(scBuffer,{allowNegZero:allowScNegZero})} valueColor={T.faint} faded />}
                        </>
                      ) : absencePool==="SALARY_DEDUCTION" ? (
                        <R label="Salary" sub="No leave deducted" value="—" valueColor={T.faint} bold />
                      ) : absencePool ? (
                        <R label={`${humanizeDeductionCharge(absenceSource)} balance`} sub={balLoading?"Loading…":"Current"} value={balLoading?"…":`${(toNum(assignmentMap[absenceSource]?.remaining_hours)/hpd).toFixed(3)} d`} valueColor="#1e4d20" bold />
                      ) : (
                        <>
                          {/* No account chosen yet — show what is available */}
                          {empCatAllowsCto && <R label="CTO balance" sub={balLoading?"Loading…":"Current"} value={balLoading?"…":`${ctoBal.toFixed(3)} d`} valueColor={ctoBal>0?"#1e4d20":T.faint} bold />}
                          {scBuffer>0 && <R label="SC balance" sub="Current" value={fmtDays3(scBuffer,{allowNegZero:allowScNegZero})} valueColor="#185FA5" />}
                          {!empCatAllowsCto&&scBuffer<=0 && <Typography sx={{ fontSize:"0.6rem",color:T.muted,fontFamily:T.poppins,mb:0.5 }}>CTO not used for this category — choose leave in Step 2.</Typography>}
                        </>
                      )}
                      <R label="Absences to offset" sub="Recorded this period" valueSub={remainingAbsence>0&&!absenceCoveredBySC?daysToHM(remainingAbsence):undefined} value={absenceCoveredBySC?"Covered":remainingAbsence>0?`− ${convDec(remainingAbsence).toFixed(3)} d`:"0.000 d"} valueColor={absenceCoveredBySC?"#2e7d32":remainingAbsence>0?"#c62828":T.faint} />
                      {alreadyCtoDeducted>0&&<R label={`CTO offset (${existingCtoDeductions[0]?.earn_status||"pending"})`} value={`− ${convDec(alreadyCtoDeducted).toFixed(3)} d`} valueColor="#2e7d32" faded />}
                      {alreadyScDeductedAbsenceOnly>0&&<R label={`SC deducted (${existingScDeductions.find((e)=>!isScTardinessDeductionRow(e))?.earn_status||"pending"})`} value={`− ${convDec(alreadyScDeductedAbsenceOnly).toFixed(3)} d`} valueColor="#1565c0" faded />}
                    </>
                  ) : (
                    <Typography sx={{ fontSize:"0.7rem",fontWeight:500,color:T.text,fontFamily:T.poppins,lineHeight:1.5,py:0.5 }}>{NO_ABSENCES_RECORDED_MESSAGE}</Typography>
                  )}
                </CollapsibleLedger>

                {/* RIGHT — Tardiness offset */}
                <CollapsibleLedger
                  title={tardinessOffsetTitle}
                  valueLabel={tardinessHeaderValue}
                  valueSub={tardinessHeaderSub}
                  valueColor={tardinessHeaderColor}
                  outline={tardinessLedgerOutline}
                  open={offsetsOpen}
                  onToggle={setOffsetsOpen}
                  statusBadge={
                    tardinessFullyDeducted ? (
                      <>
                        {postedTardinessChargeSource==="SC"&&<SBadge label={existingScTardinessDeductions.some((e)=>e.earn_status==="approved")?"SC applied":"SC pending"} approved={existingScTardinessDeductions.some((e)=>e.earn_status==="approved")} />}
                        <SBadge label={tardinessApproved||tardinessSalaryFullyRecovered?"Applied":"Pending"} approved={tardinessApproved||tardinessSalaryFullyRecovered} />
                      </>
                    ) : null
                  }
                  footer={
                    showTardiness&&tardinessFullyDeducted ? (
                      <Box sx={{ px:1.25,py:0.5,borderTop:`1.5px solid ${tardinessApproved||tardinessSalaryFullyRecovered?"rgba(46,125,50,0.38)":"rgba(230,81,0,0.35)"}`,bgcolor:tardinessApproved||tardinessSalaryFullyRecovered?"rgba(46,125,50,0.07)":"rgba(230,81,0,0.07)",display:"flex",alignItems:"center",gap:0.5,minHeight:26 }}>
                        <CheckIcon sx={{ fontSize:12,color:tardinessApproved||tardinessSalaryFullyRecovered?"#2e7d32":"#e65100",flexShrink:0 }} />
                        <Typography noWrap sx={{ fontSize:"0.6rem",fontWeight:700,color:tardinessApproved||tardinessSalaryFullyRecovered?"#1b5e20":"#7a4a00",fontFamily:T.poppins,flex:1,minWidth:0 }}>
                          {tardSplitText||(tardinessSalaryFullyRecovered?(borrowedTardinessDays>1e-9?(postedSalaryTardinessDays>1e-9?`Pending settlement ${convDec(borrowedTardinessDays).toFixed(3)} d; rest charged to salary.`:"Covered by pending credits settlement."):"Charged to salary."):tardinessApproved?"Fully deducted.":"Pending approval.")}
                        </Typography>
                      </Box>
                    ) : rightTardLedgerBal!=null ? (
                      <BalanceFooter bal={rightTardLedgerBal} label={rightTardLedgerLabel} />
                    ) : (
                      <Box sx={{ px:1.1,py:0.6,borderTop:"1px solid rgba(0,0,0,0.08)",bgcolor:"rgba(0,0,0,0.02)" }}>
                        <Typography sx={{ fontSize:"0.6rem",color:T.muted,fontFamily:T.poppins }}>No tardiness this period.</Typography>
                      </Box>
                    )
                  }
                >
                  {hasTardPosted ? (
                    <>
                      <R label="Tardiness recorded" sub="This period" value={`− ${convDec(tardDays).toFixed(3)} d`} valueColor="#c62828" valueSub={daysToHM(tardDays)} bold />
                      <PostedSummary hpd={hpd} convDec={convDec} blocks={tardPostedBlocks} salaryDays={tardPostedSalary} borrowDays={tardPostedBorrow} />
                      {remainingTardinessForSalaryApply>1e-5&&<R label="Still to deduct" value={`− ${convDec(remainingTardinessForSalaryApply).toFixed(3)} d`} valueColor="#c62828" valueSub={daysToHM(remainingTardinessForSalaryApply)} bold />}
                    </>
                  ) : (<>
                  <R label={`${tardinessLedgerHeading} balance`} sub={balLoading?"Loading…":tardinessIsSkipped&&!postedTardinessChargeSource?"No new charge":"Current"} value={balLoading?"…":`${(String(tardinessDisplaySource).toUpperCase()==="SALARY_DEDUCTION"?0:tardDisplayBalDays).toFixed(3)} d`} valueColor={tardDisplayBalDays>0||String(tardinessDisplaySource).toUpperCase()==="SALARY_DEDUCTION"?"#1e4d20":T.faint} bold />
                  {/* Same pool also takes this period's absence first (absences apply before tardiness) */}
                  {absenceChargedToTardinessPool>0 && <R label="Absence charged first" sub="Same account" value={`− ${convDec(absenceChargedToTardinessPool).toFixed(3)} d`} valueColor="#c62828" faded />}
                  {showTardiness && (
                    <R label="Tardiness to offset" sub="Recorded this period" valueSub={tardHrs>0?daysToHM(remainingTardiness>0.0001?remainingTardiness:tardDays):undefined} value={remainingTardiness>0.0001?`− ${convDec(remainingTardiness).toFixed(3)} d`:tardDays>0?`− ${convDec(tardDays).toFixed(3)} d`:"0.000 d"} valueColor={tardDays>0?"#c62828":T.faint} />
                  )}
                  {(totalTardPostedLeave>0||postedTardinessCtoDays>0) && (
                    <R label={`Posted (${existingTardinessDeductions[0]?.earn_status||existingCtoTardinessDeductions[0]?.earn_status||"pending"})`} value={`− ${convDec(totalTardPostedLeaveAndCto).toFixed(3)} d`} valueColor="#2e7d32" faded />
                  )}
                  </>)}
                </CollapsibleLedger>
              </Box>
            </Box>
          </Box>
        )}

        {/* ═══ STEP 2 ═══ */}
        {showStep2AccountsCard && (
          <Box sx={{ mt:1.5, pt:3, borderTop:"1px solid rgba(0,0,0,0.08)" }}>
            <Box sx={{ pb:1.75 }}>
              <Box>
                <Typography sx={{ fontSize:"0.95rem", fontWeight:700, color:T.text, fontFamily:T.poppins }}>
                  Select deduction accounts
                </Typography>
                <Typography sx={{ fontSize:"0.74rem", color:T.muted, fontFamily:T.poppins, mt:0.5, lineHeight:1.6 }}>
                  Choose where each amount is charged. Absences are applied first, then tardiness.
                </Typography>
              </Box>
            </Box>
            <Box>
                <Box sx={{ display:"grid", gridTemplateColumns:{ xs:"1fr", sm:"1fr 1fr" }, gap:2 }}>
                {/* Absence source selector */}
                {absentDays>0&&!absenceCoveredBySC&&!absenceFullyDeducted&&remainingAbsenceForSalaryApply>1e-5&&!(absencePending||absenceApproved) ? (
                  <ChargeSourceField
                    id="cto-absence-deduction-src"
                    label="Absences charged to"
                    value={absenceSource}
                    onChange={(e)=>{setManualPick(true);setAbsenceSource(e.target.value);}} recommended={recommendedAbsence} onRecommend={(v)=>{setManualPick(true);setAbsenceSource(v);}}
                    disabled={deductionOptionsLoading||absenceOptionsUi.length===0}
                    options={absenceOptionsUi}
                    skipValue={DEDUCTION_SKIP_VALUE}
                    describe={(o)=>{
                      const codeU=String(o.value||"").toUpperCase();
                      if(codeU==="SALARY_DEDUCTION")return null;
                      const bal=getDeductionSourceBalanceDays(o.value,deductionCreditCtxAbsence);
                      const rowOk=isDeductionSourceSufficient(bal,remainingAbsence,o.value);
                      const hasBalance=(bal??0)>1e-6;
                      return { text: balLoading?"…":`${(bal??0).toFixed(3)} d`, color: balLoading?T.muted:rowOk||hasBalance?T.balOk:T.balBad };
                    }}
                  />
                ) : (
                  <Box sx={{ border:"1px dashed rgba(109,35,35,0.25)",borderRadius:"8px",p:2,minHeight:98,display:"flex",alignItems:"center",justifyContent:"center",textAlign:"center",bgcolor:"#faf6f5" }}>
                    <Typography sx={{ fontSize:"0.76rem",color:T.muted,fontFamily:T.poppins,lineHeight:1.5 }}>
                      {absentDays<=1e-9?NO_ABSENCES_RECORDED_MESSAGE:"Absence charge not needed — covered, N/A, or pending approval."}
                    </Typography>
                  </Box>
                )}

                {/* Tardiness source selector */}
                {tardDays>0.0001&&!tardinessFullyDeducted ? (
                  <ChargeSourceField
                    id="cto-tardiness-deduction-src"
                    label="Tardiness charged to"
                    value={tardinessSource}
                    onChange={(e)=>{setManualPick(true);setTardinessSource(e.target.value);}} recommended={recommendedTardiness} onRecommend={(v)=>{setManualPick(true);setTardinessSource(v);}}
                    disabled={deductionOptionsLoading||tardinessOptionsUi.length===0||remainingTardiness<=0.0001||tardinessPending||tardinessApproved}
                    options={tardinessOptionsUi}
                    skipValue={DEDUCTION_SKIP_VALUE}
                    describe={(o)=>{
                      const codeU=String(o.value||"").toUpperCase();
                      if(codeU==="SALARY_DEDUCTION")return null;
                      const bal=getDeductionSourceBalanceDays(o.value,deductionCreditCtxTardiness);
                      const rowOk=isDeductionSourceSufficient(bal,remainingTardiness,o.value);
                      const hasBalance=(bal??0)>1e-6;
                      return { text: balLoading?"…":`${(bal??0).toFixed(3)} d`, color: balLoading?T.muted:rowOk||hasBalance?T.balOk:T.balBad };
                    }}
                  />
                ) : (
                  <Box sx={{ border:"1px dashed rgba(109,35,35,0.25)",borderRadius:"8px",p:2,minHeight:98,display:"flex",alignItems:"center",justifyContent:"center",textAlign:"center",bgcolor:"#faf6f5" }}>
                    <Typography sx={{ fontSize:"0.76rem",color:T.muted,fontFamily:T.poppins,lineHeight:1.5 }}>
                      No tardiness charge needed — no tardiness, already posted, or pending approval.
                    </Typography>
                  </Box>
                )}
              </Box>
            </Box>
          </Box>
        )}

        {/* Blocked credit alerts */}
        {(absenceCreditSelectedButBlocked||tardinessCreditSelectedButBlocked)&&!bothDone&&showStep2AccountsCard&&(
          <Box sx={{ display:"flex",gap:1.5,alignItems:"flex-start",px:2,py:1.5,borderRadius:"8px",bgcolor:"#fdeeee",border:"1px solid rgba(196,50,74,0.28)",fontFamily:T.poppins,fontSize:"0.8rem",lineHeight:1.55,color:"#3a1f22" }}>
            <InfoOutlinedIcon sx={{ fontSize:18,color:"#b3261e",mt:"1px",flexShrink:0 }} />
            <Box>
              The selected leave or credit has <strong>no usable balance</strong>. Switch to <strong>Salary Deduction</strong> in the step above, or use <strong>Deduct from salary</strong> below.
              {(newCtoBalance<0||newVlBalance<0)&&<Box component="div" sx={{ mt:0.5,fontSize:"0.72rem",color:T.muted }}>A negative balance is deducted directly from salary.</Box>}
            </Box>
          </Box>
        )}
        {(tardinessPending||tardinessApproved)&&tardDays>0&&!tardinessFullyDeducted&&(
          <Alert severity={tardinessApproved?"success":"warning"} sx={{ py:0.35,fontSize:"0.65rem" }}>Tardiness deduction already {tardinessApproved?"approved":"pending"}.</Alert>
        )}
        {(absencePending||absenceApproved||scPending||scApproved)&&absentDays>0&&!absenceCoveredBySC&&!absenceFullyDeducted&&remainingAbsence>0&&(
          <Alert severity={absenceApproved||scApproved?"success":"warning"} sx={{ py:0.35,fontSize:"0.65rem" }}>Absence deduction already {absenceApproved||scApproved?"approved":"pending"}.</Alert>
        )}

        {/* ═══ STEP 3 — Half-day deductions ═══ */}
        {halfDayRows.length>0&&typeof onDeductHalfDayVLRequested==="function"&&(
          <Box sx={{
            borderRadius:1.5,
            border:`1px solid ${halfDayPendingCount===0&&halfDayOnLeaveCount===0?"rgba(46,125,50,0.45)":halfDayOnLeaveCount>0&&halfDayPendingCount===0?LEAVE_OVERLAY.border:"rgba(0,0,0,0.1)"}`,
            bgcolor:"#fff", overflow:"hidden",
          }}>
            <Box sx={{
              px:1.6, py:0.9,
              bgcolor:halfDayPendingCount===0&&halfDayOnLeaveCount===0?"rgba(46,125,50,0.06)":halfDayOnLeaveCount>0&&halfDayPendingCount===0?LEAVE_OVERLAY.bg:"rgba(0,0,0,0.03)",
              borderBottom:"1px solid rgba(0,0,0,0.08)",
              display:"flex", alignItems:"center", justifyContent:"space-between", gap:1, flexWrap:"wrap",
            }}>
              <Box sx={{ display:"flex", alignItems:"center", gap:0.75, minWidth:0 }}>
                <StepNum n={3} done={halfDayPendingCount===0&&halfDayOnLeaveCount===0&&halfDayRows.length>0} />
                <Box>
                  <Typography sx={{ fontSize:"0.72rem", fontWeight:600, color:T.text, fontFamily:T.poppins }}>
                    Half-day VL deductions
                  </Typography>
                  <Typography sx={{ fontSize:"0.63rem", color:T.muted, fontFamily:T.poppins, mt:0.1 }}>
                    {halfDayPendingCount>0
                      ? `${halfDayPendingCount} pending · click "Deduct from VL" per date`
                      : halfDayOnLeaveCount>0&&halfDayRows.length>0
                        ? `${halfDayOnLeaveCount} on leave · deduct via Leave Request`
                        : "All half days applied for this period"}
                  </Typography>
                </Box>
              </Box>
              <Chip size="small"
                label={
                  halfDayPendingCount>0
                    ?`${halfDayPendingCount} pending`
                    :halfDayOnLeaveCount>0
                      ?`${halfDayOnLeaveCount} on leave`
                      :`${halfDayRows.length} applied`
                }
                sx={{
                  height:20,fontSize:"0.6rem",fontWeight:700,border:"none",
                  bgcolor:halfDayPendingCount>0?"#FCEBEB":halfDayOnLeaveCount>0?LEAVE_OVERLAY.bg:"rgba(46,125,50,0.12)",
                  color:halfDayPendingCount>0?"#791F1F":halfDayOnLeaveCount>0?LEAVE_OVERLAY.color:"#1b5e20",
                }}
              />
            </Box>

            <Box sx={{ px:1.6, py:1 }}>
              <Box sx={{ display:"flex", flexDirection:"column", gap:0.75 }}>
                {halfDayRows.map((d)=>{
                  const dateKey=normalizeHalfDayDateKey(d);
                  const isDeducted=halfDayDeductedSet.has(dateKey);
                  const leaveOverlay=!isDeducted?halfDayLeaveOverlayFor(d):null;
                  return(
                    <Box key={dateKey||d} sx={{
                      display:"flex", alignItems:"center", justifyContent:"space-between", gap:1, flexWrap:"wrap",
                      py:"8px", px:"10px",
                      border:isDeducted?"1.5px solid rgba(46,125,50,0.35)":leaveOverlay?`1.5px solid ${LEAVE_OVERLAY.border}`:"0.5px solid rgba(0,0,0,0.1)",
                      borderRadius:1.25,
                      bgcolor:isDeducted?"rgba(46,125,50,0.05)":leaveOverlay?LEAVE_OVERLAY.bg:"transparent",
                    }}>
                      <Box sx={{ display:"flex", alignItems:"center", gap:0.85, minWidth:0, flex:1 }}>
                        <Box sx={{ width:6,height:6,borderRadius:"50%",bgcolor:isDeducted?"#2e7d32":leaveOverlay?LEAVE_OVERLAY.color:"#E24B4A",flexShrink:0 }} />
                        <Box sx={{ minWidth:0 }}>
                          <Typography sx={{ fontSize:"0.78rem",fontWeight:600,fontFamily:T.poppins,color:T.text,lineHeight:1.2 }}>
                            {formatHalfDayHeading(d)}
                          </Typography>
                          {isDeducted?null:leaveOverlay?(
                            <Typography sx={{ fontSize:"0.62rem",color:LEAVE_OVERLAY.color,fontFamily:T.poppins,mt:0.1,lineHeight:1.35 }}>
                              {leaveOverlay.detail} — {leaveOverlay.sub}
                            </Typography>
                          ):(
                            <Typography sx={{ fontSize:"0.62rem",color:T.muted,fontFamily:T.poppins,mt:0.1 }}>Half day — deduction not yet applied</Typography>
                          )}
                        </Box>
                      </Box>
                      {isDeducted?(
                        <Box sx={{ display:"flex",alignItems:"center",gap:0.4,py:0.3,px:0.85,borderRadius:1,bgcolor:"rgba(46,125,50,0.12)",border:"1px solid rgba(46,125,50,0.3)",flexShrink:0 }}>
                          <CheckIcon sx={{ fontSize:13,color:"#2e7d32" }} />
                          <Typography sx={{ fontSize:"0.68rem",fontWeight:700,color:"#1b5e20",fontFamily:T.poppins,whiteSpace:"nowrap" }}>Deducted</Typography>
                        </Box>
                      ):leaveOverlay?(
                        <Box sx={{ display:"flex",alignItems:"center",gap:0.4,py:0.3,px:0.85,borderRadius:1,bgcolor:LEAVE_OVERLAY.bg,border:`1px solid ${LEAVE_OVERLAY.border}`,flexShrink:0 }}>
                          <Typography sx={{ fontSize:"0.68rem",fontWeight:700,color:LEAVE_OVERLAY.color,fontFamily:T.poppins,whiteSpace:"nowrap" }}>{leaveOverlay.label}</Typography>
                        </Box>
                      ):(
                        <Button variant="outlined" size="small" onClick={()=>onDeductHalfDayVLRequested(d)}
                          sx={{ textTransform:"none",fontWeight:600,fontSize:"0.7rem",py:0.4,px:1,borderRadius:1.25,borderColor:"rgba(220,80,80,0.6)",color:"#791F1F",bgcolor:"#FCEBEB","&:hover":{borderColor:"#E24B4A",bgcolor:"#FCE5E5"},flexShrink:0 }}>
                          Deduct VL
                        </Button>
                      )}
                    </Box>
                  );
                })}
              </Box>
              <Typography sx={{ fontSize:"0.62rem",color:T.faint,fontFamily:T.poppins,mt:0.85,lineHeight:1.4 }}>
                Deducting reduces the employee's leave balance permanently — cannot be undone without a manual adjustment.
              </Typography>
            </Box>
          </Box>
        )}

        {/* Negative balance note */}
        {(newCtoBalance<0||newVlBalance<0)&&!((absenceCreditSelectedButBlocked||tardinessCreditSelectedButBlocked)&&!bothDone&&showStep2AccountsCard)&&(
          <Box sx={{ px:1,py:0.65,borderRadius:1.25,bgcolor:"rgba(198,40,40,0.06)",border:"1px solid rgba(198,40,40,0.22)" }}>
            <Typography sx={{ fontSize:"0.62rem",color:T.muted,fontFamily:T.poppins,lineHeight:1.5 }}>
              <strong style={{ color:"#c62828" }}>Note:</strong> Negative balance will be directly deducted from salary.
            </Typography>
          </Box>
        )}

        {deductError&&<Alert severity="error" sx={{ py:0.5,fontSize:"0.65rem",borderRadius:1 }}>{deductError}</Alert>}

        {bothDone&&!deductSuccess&&(
          <Box sx={{ px:1,py:0.65,borderRadius:1.25,bgcolor:"rgba(46,125,50,0.07)",border:"1px solid rgba(46,125,50,0.2)" }}>
            <Typography sx={{ fontSize:"0.65rem",fontWeight:700,color:"#1b5e20",fontFamily:T.poppins }}>
              All absence and tardiness deductions are applied for this period.
            </Typography>
          </Box>
        )}

        {/* Action buttons */}
        {(()=>{
          const lockedAbsence=absencePending||absenceApproved||scPending||scApproved;
          const lockedTardiness=tardinessPending||tardinessApproved;
          const canApply=!bothDone&&(((willApplyAbsence&&!lockedAbsence)||(willApplyTardiness&&!lockedTardiness))||((willApplyAbsenceToSalary&&!lockedAbsence)||(willApplyTardinessToSalary&&!lockedTardiness))||(showScWarningButtons&&(policySelection==="sc"||policySelection==="cto")&&!lockedAbsence));
          if(!showDeductFromSalaryButton&&!canApply)return null;
          return(
            <Box sx={{ display:"flex",flexDirection:"column",gap:0.75 }}>
              {showDeductFromSalaryButton&&(
                <Button fullWidth variant="contained" disableElevation size="medium"
                  onClick={()=>{ setSalaryOnlyModalError(""); setBorrowChoice(null); setCreditOverride(null); setSalaryOnlyModalOpen(true); }}
                  sx={{ py:1.5,fontSize:"0.9rem",fontWeight:700,textTransform:"none",fontFamily:T.poppins,borderRadius:"10px","&&&":{ bgcolor:"#7a2530",color:"#fff","&:hover":{bgcolor:"#661e27"} } }}>
                  Deduct from salary
                </Button>
              )}
              {canApply&&(
                <Button fullWidth variant="contained" size="medium"
                  onClick={()=>{ if(showScWarningButtons&&(policySelection==="sc"||policySelection==="cto"))openConfirm(policySelection);else openConfirm("normal"); }}
                  startIcon={<DeductIcon sx={{ fontSize:"16px !important" }} />}
                  sx={{ py:1.5,fontSize:"0.9rem",fontWeight:700,textTransform:"none",fontFamily:T.poppins,borderRadius:"10px",boxShadow:"none","&&&":{ bgcolor:"#7a2530",color:"#fff","&:hover":{bgcolor:"#661e27",boxShadow:"none"} } }}>
                  {applyIsSalaryOnly?"Apply deduction to salary":"Apply all deductions"}
                </Button>
              )}
            </Box>
          );
        })()}
      </Box>

{/* ══════════ CONFIRM MODAL ══════════ */}
{(()=>{
  // One column per charge. Posting order is absences first, then tardiness (handleDeduct).
  const poolBalanceDays=(src)=>{
    const c=String(src||"").toUpperCase();
    if(c==="CTO")return ctoBal;
    if(c==="SC")return scBuffer;
    return toNum(assignmentMap[src]?.remaining_hours)/hpd;
  };
  const cols=[];
  if(deductSource==="sc"||deductSource==="cto"){
    const isSc=deductSource==="sc";
    const before=isSc?scBuffer:ctoBal;
    const after=isSc?(allowScNegZero&&Object.is(newScBalance,-0)?0:newScBalance):newCtoBalanceOverride;
    cols.push({key:"abs",kind:"absence",pool:isSc?"Service Credit (SC)":"Comp. Time Off (CTO)",amount:absenceAmountForSource,before,after});
  }else if(deductSource==="normal"){
    if(!absSplitOn&&willApplyAbsence&&remainingAbsence>0){
      const before=poolBalanceDays(absenceSource);
      cols.push({key:"abs",kind:"absence",pool:humanizeDeductionCharge(absenceSource),amount:remainingAbsence,before,after:Number((before-remainingAbsence).toFixed(3))});
    }else if(absSplitOn){
      // use what the balance has left, then the rest (borrowed credits or salary)
      const bal=poolBalanceDays(absenceSource);
      if(absSplitCovered>1e-5)cols.push({key:"abs",kind:"absence",label:`Absence · from ${humanizeDeductionCharge(absenceSource)}`,pool:humanizeDeductionCharge(absenceSource),amount:absSplitCovered,before:bal,after:Number((bal-absSplitCovered).toFixed(3))});
      if(absSplitUncovered>1e-5)cols.push({key:"abs-rest",kind:"absence",label:"Absence · the rest",pool:borrowChoice?`Pending ${borrowChoice.code}`:"Salary",amount:absSplitUncovered,before:null,after:null});
    }else if(willApplyAbsenceToSalary&&remainingAbsenceForSalaryApply>1e-5){
      cols.push({key:"abs",kind:"absence",pool:"Salary",amount:remainingAbsenceForSalaryApply,before:null,after:null});
    }
    if(!tardSplitOn&&willApplyTardiness&&remainingTardiness>0){
      cols.push({key:"tar",kind:"tardiness",pool:humanizeDeductionCharge(tardinessSource),amount:remainingTardiness,before:tardPoolBeforeTardiness,after:newVlBalance,afterAbsence:absenceChargedToTardinessPool>0});
    }else if(tardSplitOn){
      const bal=poolBalanceDays(tardinessSource)-(sameChargePool?absCreditDaysOnPool:0);
      if(tardSplitCovered>1e-5)cols.push({key:"tar",kind:"tardiness",label:`Tardiness · from ${humanizeDeductionCharge(tardinessSource)}`,pool:humanizeDeductionCharge(tardinessSource),amount:tardSplitCovered,before:Number(bal.toFixed(3)),after:Number((bal-tardSplitCovered).toFixed(3)),afterAbsence:sameChargePool&&absCreditDaysOnPool>0});
      if(tardSplitUncovered>1e-5)cols.push({key:"tar-rest",kind:"tardiness",label:"Tardiness · the rest",pool:borrowChoice?`Pending ${borrowChoice.code}`:"Salary",amount:tardSplitUncovered,before:null,after:null});
    }else if(willApplyTardinessToSalary&&remainingTardinessForSalaryApply>1e-5){
      cols.push({key:"tar",kind:"tardiness",pool:"Salary",amount:remainingTardinessForSalaryApply,before:null,after:null});
    }
  }
  // A side that cannot be charged to its picked source: the same test handleDeduct refuses on
  const absBlockedInline=absBlockedNow&&!splitSides.absence;
  const tardBlockedInline=tardBlockedNow&&!splitSides.tardiness;
  const fixOptions=(options,ctx,need,takenCode,takenDays,currentValue)=>options
    .filter((o)=>o.value!==DEDUCTION_SKIP_VALUE&&!o.existingBalanceOnly&&String(o.value)!==String(currentValue))
    .map((o)=>{
      const code=String(o.value||"").toUpperCase();
      if(code==="SALARY_DEDUCTION")return{value:o.value,label:"Salary",balanceText:"",ok:true,rank:2};
      const bal=getDeductionSourceBalanceDays(o.value,ctx);
      const needOnPool=need+(takenCode&&code===takenCode?takenDays:0);
      return{value:o.value,label:humanizeDeductionCharge(o.value),balanceText:`${(bal??0).toFixed(3)} d`,ok:canApplyAttendanceDeductionToCreditSource(o.value,needOnPool,ctx),rank:1};
    })
    .sort((a,b)=>(b.ok-a.ok)||(a.rank-b.rank));
  const chosenAbsCode=absenceIsSkipped||String(absenceSource||"").toUpperCase()==="SALARY_DEDUCTION"?"":String(absenceSource||"").toUpperCase();
  const SPLIT_VALUE="__SPLIT__";
  const splitOption=(code,avail,rest)=>avail>1e-6?[{value:SPLIT_VALUE,label:`Use the ${avail.toFixed(3)} d ${humanizeDeductionCharge(code)} has left`,balanceText:`+ ${rest.toFixed(3)} d to pending settlement / salary`,ok:true}]:[];
  const absFixOptions=absBlockedInline?[...splitOption(absenceSource,absAvailDays,remainingAbsence-absAvailDays),...fixOptions(absenceOptionsUi,deductionCreditCtxAbsence,remainingAbsence,"",0,absenceSource)]:[];
  const tardFixOptions=tardBlockedInline?[...splitOption(tardinessSource,tardAvailDays,remainingTardiness-tardAvailDays),...fixOptions(tardinessOptionsUi,deductionCreditCtxTardiness,remainingTardiness,willApplyAbsence?chosenAbsCode:"",remainingAbsence,tardinessSource)]:[];
  // Days that end up on salary (or would, once HR switches a blocked side): the part borrowing can cover
  const salaryDaysInDialog=Number((
    (absSplitOn?absSplitUncovered:(willApplyAbsenceToSalary?remainingAbsenceForSalaryApply:0))+
    (tardSplitOn?tardSplitUncovered:(willApplyTardinessToSalary?remainingTardinessForSalaryApply:0))
  ).toFixed(6));
  const two=cols.length>1;
  const total=cols.reduce((s,c)=>s+c.amount,0);
  const pools=[...new Set(cols.map((c)=>c.pool))];
  const coveredAbsence=Math.max(0,absentDays-remainingAbsence);
  const absTotal=cols.filter((c)=>c.kind==="absence").reduce((a,c)=>a+c.amount,0);
  const tardTotal=cols.filter((c)=>c.kind==="tardiness").reduce((a,c)=>a+c.amount,0);
  const creditCols=cols.filter((c)=>c.before!=null);
  const creditDays=creditCols.reduce((a,c)=>a+c.amount,0);
  const restDays=Number((total-creditDays).toFixed(6));
  const creditPools=[...new Set(creditCols.map((c)=>c.pool))];
  const pct=(n)=>(total>0?(n/total*100).toFixed(2)+"%":"0%");
  const fmtHM=(h)=>{const m=Math.round(h*60);return `${Math.floor(m/60)} hrs ${m%60} mins`;};
  const totalHM=fmtHM(Math.abs(total-tardDays)<0.0005?tardHrs:total*hpd);
  const POOL_NAMES={VL:"Vacation Leave (VL)",SL:"Sick Leave (SL)",CTO:"Compensatory Time Off (CTO)",SC:"Service Credit (SC)"};
  const poolFullName=(p)=>POOL_NAMES[String(p||"").toUpperCase()]||p;
  // What the salary part is made of, for the "How should the … be covered?" heading
  const salaryHasAbs=(absSplitOn?absSplitUncovered:(willApplyAbsenceToSalary?remainingAbsenceForSalaryApply:0))>1e-5;
  const salaryHasTard=(tardSplitOn?tardSplitUncovered:(willApplyTardinessToSalary?remainingTardinessForSalaryApply:0))>1e-5;
  const salaryWhat=salaryHasAbs&&salaryHasTard?"absence and tardiness":salaryHasTard?"tardiness":"absence";
  // One before -> after row per credit pool (first column's start, last column's end)
  const poolRows=creditPools.map((pool)=>{
    const cs=creditCols.filter((c)=>c.pool===pool);
    return{pool,before:cs[0].before,after:cs[cs.length-1].after};
  });
  // "Net effect" line beside the buttons: what leaves each pool
  const netParts=[
    ...[...new Set(cols.filter((c)=>c.before==null).map((c)=>c.pool))].map((p)=>`${p} − ${fmtHM(cols.filter((c)=>c.before==null&&c.pool===p).reduce((a,c)=>a+c.amount,0)*hpd)}`),
    ...poolRows.map((r)=>`${r.pool} − ${creditCols.filter((c)=>c.pool===r.pool).reduce((a,c)=>a+c.amount,0).toFixed(3)} d`),
  ];
  return (
<DeductionDialog
  open={confirmOpen}
  onClose={closeConfirm}
  busy={deducting}
  width={540}
  title={two?"Absence & tardiness deduction":cols[0]?.kind==="tardiness"?"Tardiness deduction":"Absence deduction"}
  subtitle={`${monthName(month)} ${year} · Charged to ${(borrowChoice&&pools.includes("Salary")?pools.map((x)=>x==="Salary"?(borrowChoice.days>=salaryDaysInDialog-1e-5?`Pending ${borrowChoice.code} settlement`:`Pending ${borrowChoice.code} and Salary`):x):pools).join(" and ")||"—"}`}
  footer={
    <Box sx={{ bgcolor:D.soft,borderTop:"1px solid "+D.line }}>
      <Box sx={{ px:"22px",pt:"14px" }}>
        <ConfirmBlock
          checked={confirmDeductionAcknowledged}
          onChange={setConfirmDeductionAcknowledged}
          disabled={deducting}
        />
        {deductError&&<Alert severity="error" sx={{ mt:1.25,py:0.25,fontSize:"0.72rem",borderRadius:"10px" }}>{deductError}</Alert>}
      </Box>
      <DialogFooter
        onCancel={closeConfirm}
        onConfirm={handleDeduct}
        busy={deducting}
        disabled={!confirmDeductionAcknowledged||cols.length===0||absBlockedInline||tardBlockedInline}
        confirmLabel={borrowChoice?"Confirm settlement":deductSource==="normal"&&applyIsSalaryOnly?"Apply to salary":"Confirm deduction"}
        leading={netParts.length>0&&(
          <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font }}>
            <b style={{ color:D.ink }}>Net effect:</b> {netParts.join(" · ")}
          </Typography>
        )}
      />
    </Box>
  }
>
  <DSection>
    <Box sx={{ display:"flex",alignItems:"center",gap:2 }}>
      <Box sx={{ flex:1,minWidth:0 }}>
        <EmployeeStrip
          name={employee?.fullName||employee?.employeeNumber||"Employee"}
          meta={`${employee?.employeeNumber||"—"}${empCatDisplay?` · ${empCatDisplay}`:""}`}
        />
      </Box>
      {total>1e-5&&(
        <Box sx={{ textAlign:"right",flex:"none" }}>
          <Typography sx={{ fontSize:"0.6rem",fontWeight:600,letterSpacing:"0.1em",textTransform:"uppercase",color:D.mute,fontFamily:D.font }}>Total to deduct</Typography>
          <Typography sx={{ fontSize:"1.45rem",fontWeight:800,color:D.brand,lineHeight:1.15,fontFamily:D.font,fontVariantNumeric:"tabular-nums" }}>{convDec(total).toFixed(3)} {Math.abs(total-1)<1e-9?"day":"days"}</Typography>
          <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font }}>{totalHM}</Typography>
        </Box>
      )}
    </Box>
  </DSection>

  {cols.length>0&&(
  <Box sx={{ px:"22px",py:"16px" }}>
    <Box sx={{ border:"1px solid "+D.line,borderRadius:"16px",overflow:"hidden",bgcolor:"#fff" }}>
      <Box sx={{ px:2,pt:1.75,pb:0.5 }}>
        <Typography sx={{ fontSize:"0.64rem",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:D.mute,fontFamily:D.font,mb:0.5 }}>What is being deducted</Typography>
        {cols.map((c,i)=>{
          const toCredit=c.before!=null;
          const dest=toCredit?"From "+c.pool:(String(c.pool).startsWith("Pending")?c.pool:"Salary");
          return(
            <Box key={c.key} sx={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:1.5,py:1.25,borderTop:i>0?"1px solid "+D.line:"none" }}>
              <Box sx={{ minWidth:0 }}>
                <Typography sx={{ fontSize:"0.95rem",fontWeight:700,fontFamily:D.font,color:D.ink }}>{c.label||(c.kind==="absence"?"Absence":"Tardiness")}</Typography>
                <Box component="span" sx={{ display:"inline-block",mt:0.5,px:1.25,py:"2px",borderRadius:99,fontSize:"0.74rem",fontWeight:600,fontFamily:D.font,bgcolor:toCredit?"#e6f4ea":D.badBg,color:toCredit?"#1e6b3a":D.brand }}>{dest}</Box>
              </Box>
              <Box sx={{ textAlign:"right",whiteSpace:"nowrap" }}>
                <Typography sx={{ fontSize:"1.05rem",fontWeight:800,color:D.bad,fontFamily:D.font,fontVariantNumeric:"tabular-nums" }}>− {convDec(c.amount).toFixed(3)} d</Typography>
                <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font }}>{fmtHM(c.amount*hpd)}</Typography>
              </Box>
            </Box>
          );
        })}
      </Box>
      {poolRows.map((r)=>{
        const used=creditCols.filter((c)=>c.pool===r.pool).reduce((a,c)=>a+c.amount,0);
        const keptPct=r.before>0?Math.max(0,Math.min(100,(Math.max(0,r.after)/r.before)*100)):0;
        const cutPct=r.before>0?Math.max(0,Math.min(100-keptPct,(used/r.before)*100)):0;
        return(
          <Box key={r.pool} sx={{ bgcolor:D.soft,borderTop:"1px solid "+D.line,px:2,py:1.75 }}>
            <Typography sx={{ fontSize:"0.64rem",fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:D.mute,fontFamily:D.font }}>{poolFullName(r.pool)} balance</Typography>
            <Box sx={{ display:"flex",alignItems:"flex-end",justifyContent:"space-between",gap:1,mt:1 }}>
              <Box>
                <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font }}>Now</Typography>
                <Typography sx={{ fontSize:"1.7rem",fontWeight:800,color:D.ink,lineHeight:1.15,fontFamily:D.font,fontVariantNumeric:"tabular-nums" }}>{r.before.toFixed(3)} d</Typography>
              </Box>
              <Box sx={{ textAlign:"center",pb:0.5 }}>
                <Box component="span" sx={{ display:"inline-block",px:1.25,py:"2px",borderRadius:99,fontSize:"0.78rem",fontWeight:700,fontFamily:D.font,bgcolor:D.badBg,color:D.bad,fontVariantNumeric:"tabular-nums" }}>− {convDec(used).toFixed(3)} d</Box>
                <Typography sx={{ color:D.mute,fontSize:"1.1rem",lineHeight:1 }}>→</Typography>
              </Box>
              <Box sx={{ textAlign:"right" }}>
                <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font }}>After</Typography>
                <Typography sx={{ fontSize:"1.7rem",fontWeight:800,color:r.after<0?D.bad:D.ok,lineHeight:1.15,fontFamily:D.font,fontVariantNumeric:"tabular-nums" }}>{r.after.toFixed(3)} d</Typography>
              </Box>
            </Box>
            <Box aria-hidden="true" sx={{ display:"flex",height:10,borderRadius:"5px",overflow:"hidden",bgcolor:"#eee",mt:1.5 }}>
              <Box sx={{ width:keptPct+"%",bgcolor:"#2e8b4f",transition:"width .5s" }} />
              <Box sx={{ width:cutPct+"%",bgcolor:"#c62828",transition:"width .5s" }} />
            </Box>
            <Box sx={{ display:"flex",justifyContent:"space-between",mt:0.5,fontSize:"0.74rem",fontFamily:D.font,color:D.mute }}>
              <span>Remaining</span>
              <span>Deducted · {fmtHM(used*hpd)}</span>
            </Box>
          </Box>
        );
      })}
    </Box>
  </Box>
  )}
  {deductSource==="cto"&&(
    <Typography sx={{ fontSize:"0.72rem",color:"#bf360c",fontFamily:D.font,px:"22px",py:1 }}>SC still has {scBuffer.toFixed(3)} d; deducting from CTO instead.</Typography>
  )}

  {deductSource==="normal"&&(()=>{
    const rows=[
      {side:"absence",label:"Absence",code:absenceSource,eligible:willApplyAbsence&&!absBlockedNow&&remainingAbsenceForSalaryApply>1e-5,need:remainingAbsence,covered:absSplitOn?absSplitCovered:remainingAbsence,uncovered:absSplitOn?absSplitUncovered:0},
      {side:"tardiness",label:"Tardiness",code:tardinessSource,eligible:willApplyTardiness&&!tardBlockedNow&&remainingTardinessForSalaryApply>1e-5,need:remainingTardiness,covered:tardSplitOn?tardSplitCovered:remainingTardiness,uncovered:tardSplitOn?tardSplitUncovered:0},
    ].filter((s)=>s.eligible);
    if(!rows.length)return null;
    const applySplit=(s,h,m)=>{
      const full=Number((s.need*hpd).toFixed(2));
      const total=(parseFloat(h)||0)+(parseFloat(m)||0)/60;
      const partial=(h!==""||m!=="")&&total<full-1e-6;
      setSplitHrs((x)=>({...x,[s.side]:h}));
      setSplitMins((x)=>({...x,[s.side]:m}));
      setSplitSides((x)=>({...x,[s.side]:partial}));
      if(partial)setBorrowChoice(null);
      setDeductError("");
    };
    const onHrs=(s,v)=>applySplit(s,v,splitMins[s.side]);
    const onMins=(s,v)=>applySplit(s,splitHrs[s.side],v===""?"":String(Math.min(59,parseInt(v,10)||0)));
    const reset=()=>{setSplitSides({absence:false,tardiness:false});setSplitHrs({absence:"",tardiness:""});setSplitMins({absence:"",tardiness:""});};
    return(
      <Box sx={{ mx:"22px",mb:"16px",p:1.75,border:"1px solid "+D.line,borderRadius:"16px",bgcolor:D.soft }}>
        <Box sx={{ display:"flex",alignItems:"center",justifyContent:"space-between",gap:1.5 }}>
          <Box sx={{ minWidth:0 }}>
            <Typography sx={{ fontSize:"0.84rem",fontWeight:700,fontFamily:D.font }}>Split with salary</Typography>
            <Typography sx={{ fontSize:"0.72rem",color:D.mute,fontFamily:D.font }}>{splitOpen?"Enter how many hours to take from the leave credit.":"Charge part of this to salary instead."}</Typography>
          </Box>
          <Button size="small" variant={splitOpen?"text":"outlined"} disabled={deducting} onClick={()=>{ if(splitOpen)reset(); setSplitOpen(!splitOpen); setDeductError(""); }}
            sx={{ textTransform:"none",fontFamily:D.font,fontWeight:700,whiteSpace:"nowrap",flexShrink:0,color:T.accent,borderColor:T.accent }}>
            {splitOpen?"Cancel":"Split"}
          </Button>
        </Box>
        {splitOpen&&rows.map((s)=>{
          const full=Number((s.need*hpd).toFixed(2));
          const creditHrs=Number((s.covered*hpd).toFixed(2));
          const salaryHrs=Number((s.uncovered*hpd).toFixed(2));
          const src=humanizeDeductionCharge(s.code);
          return(
            <Box key={s.side} sx={{ mt:1.25,p:1.5,borderRadius:"12px",border:"1px solid "+D.line,bgcolor:"#fff" }}>
              <Box sx={{ display:"flex",justifyContent:"space-between",alignItems:"baseline",mb:1 }}>
                <Typography sx={{ fontSize:"0.84rem",fontWeight:700,fontFamily:D.font }}>{s.label}</Typography>
                <Typography sx={{ fontSize:"0.72rem",color:D.mute,fontFamily:D.font }}>{fmtHM(full)} total</Typography>
              </Box>
              <Box sx={{ display:"flex",alignItems:"center",gap:1 }}>
                <TextField size="small" type="text" value={splitHrs[s.side]} placeholder="0" disabled={deducting}
                  onChange={(e)=>onHrs(s,e.target.value.replace(/[^0-9]/g,""))}
                  inputProps={{ inputMode:"numeric","aria-label":`Hours of ${s.label.toLowerCase()} from ${src}` }}
                  sx={{ width:80 }} />
                <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font }}>hrs</Typography>
                <TextField size="small" type="text" value={splitMins[s.side]} placeholder="0" disabled={deducting}
                  onChange={(e)=>onMins(s,e.target.value.replace(/[^0-9]/g,""))}
                  inputProps={{ inputMode:"numeric","aria-label":`Minutes of ${s.label.toLowerCase()} from ${src}` }}
                  sx={{ width:70 }} />
                <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font }}>mins from {src}</Typography>
              </Box>
              <Box sx={{ display:"flex",gap:1,mt:1.25 }}>
                <Box sx={{ flex:1,textAlign:"center",py:0.75,borderRadius:"10px",bgcolor:D.badBg }}>
                  <Typography sx={{ fontSize:"0.66rem",color:D.mute,fontFamily:D.font }}>{src}</Typography>
                  <Typography sx={{ fontSize:"0.9rem",fontWeight:800,color:D.bad,fontFamily:D.font,fontVariantNumeric:"tabular-nums" }}>{fmtHM(s.covered*hpd)}</Typography>
                </Box>
                <Box sx={{ flex:1,textAlign:"center",py:0.75,borderRadius:"10px",bgcolor:"#f3eded" }}>
                  <Typography sx={{ fontSize:"0.66rem",color:D.mute,fontFamily:D.font }}>Salary</Typography>
                  <Typography sx={{ fontSize:"0.9rem",fontWeight:800,color:D.ink,fontFamily:D.font,fontVariantNumeric:"tabular-nums" }}>{fmtHM(s.uncovered*hpd)}</Typography>
                </Box>
              </Box>
            </Box>
          );
        })}
      </Box>
    );
  })()}

  {(absBlockedInline||tardBlockedInline||(deductSource==="normal"&&!volSplitOn&&salaryDaysInDialog>1e-5))&&(
    <Box sx={{ px:"22px",pb:"16px" }}>
    <Box sx={{ border:"1px solid "+D.line,bgcolor:D.soft,borderRadius:"16px",p:2 }}>
      <Box sx={{ display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:2,mb:1.5 }}>
        <Box sx={{ minWidth:0 }}>
          <Typography sx={{ fontSize:"0.95rem",fontWeight:700,color:D.ink,fontFamily:D.font,lineHeight:1.35 }}>{salaryDaysInDialog>1e-5&&!absBlockedInline&&!tardBlockedInline?`How should the ${convDec(salaryDaysInDialog).toFixed(3)} d ${salaryWhat} be covered?`:"Needs your decision"}</Typography>
          <Typography sx={{ fontSize:"0.78rem",color:D.mute,fontFamily:D.font,mt:0.25 }}>{salaryDaysInDialog>1e-5&&!absBlockedInline&&!tardBlockedInline?"Choose how this part is settled.":"Choose where to charge the items below."}</Typography>
        </Box>
        {salaryDaysInDialog>1e-5&&(
          <Box sx={{ textAlign:"right",flex:"none" }}>
            <Typography sx={{ fontSize:"0.6rem",fontWeight:600,letterSpacing:"0.1em",textTransform:"uppercase",color:D.mute,fontFamily:D.font }}>Not covered</Typography>
            <Typography sx={{ fontSize:"1.05rem",fontWeight:800,color:D.bad,fontFamily:D.font,fontVariantNumeric:"tabular-nums" }}>{fmtHM(salaryDaysInDialog*hpd)}</Typography>
          </Box>
        )}
      </Box>
      {(absBlockedInline||tardBlockedInline)&&(
        <Box sx={{ mb:deductSource==="normal"&&salaryDaysInDialog>1e-5?1.75:0 }}>
          {absBlockedInline&&(
            <SourceFixRow
              title={"Absences can't be charged to "+humanizeDeductionCharge(absenceSource)}
              detail={humanizeDeductionCharge(absenceSource)+" has "+(getDeductionSourceBalanceDays(absenceSource,deductionCreditCtxAbsence)??0).toFixed(3)+" d, and the absences need "+convDec(remainingAbsence).toFixed(3)+" d."}
              options={absFixOptions}
              disabled={deducting}
              onPick={(v)=>{if(v===SPLIT_VALUE)setSplitSides((x)=>({...x,absence:true}));else setAbsenceSource(v);setDeductError("");}}
            />
          )}
          {tardBlockedInline&&(
            <SourceFixRow
              title={"Tardiness can't be charged to "+humanizeDeductionCharge(tardinessSource)}
              detail={absenceChargedToTardinessPool>0
                ?humanizeDeductionCharge(tardinessSource)+" has "+Math.max(0,tardPoolBeforeTardiness).toFixed(3)+" d left after the absence is charged first, and the tardiness needs "+convDec(remainingTardiness).toFixed(3)+" d."
                :humanizeDeductionCharge(tardinessSource)+" has "+(getDeductionSourceBalanceDays(tardinessSource,deductionCreditCtxTardiness)??0).toFixed(3)+" d, and the tardiness needs "+convDec(remainingTardiness).toFixed(3)+" d."}
              options={tardFixOptions}
              disabled={deducting}
              onPick={(v)=>{if(v===SPLIT_VALUE)setSplitSides((x)=>({...x,tardiness:true}));else setTardinessSource(v);setDeductError("");}}
            />
          )}
        </Box>
      )}
      {deductSource==="normal"&&!volSplitOn&&salaryDaysInDialog>1e-5&&(
        <>
          <BorrowChoice
            employeeNumber={employee?.employeeNumber}
            year={parseInt(year,10)}
            month={parseInt(month,10)}
            totalDays={salaryDaysInDialog}
            hoursPerDay={hpd}
            disabled={deducting}
            onChange={setBorrowChoice}
          />
        </>
      )}
    </Box>
    </Box>
  )}

  <Box sx={{ px:"22px",pt:"12px",pb:"4px" }}>
    <NoteToggle value={remark} onChange={setRemark} disabled={deducting} />
  </Box>
</DeductionDialog>
  );
})()}


{/* ══════════ SALARY-ONLY MODAL ══════════ */}
<DeductionDialog
  open={salaryOnlyModalOpen}
  onClose={()=>setSalaryOnlyModalOpen(false)}
  busy={salaryOnlySubmitting}
  width={620}
  soft
  title={borrowingAll?"Confirm Pending Credits Settlement":borrowDays>1e-5?"Confirm Settlement and Salary Deduction":"Confirm Salary Deduction"}
  subtitle={borrowDays>1e-5?"Pending Credits Settlement":"Salary Shortfall"}
  footer={
    <DialogFooter
      onCancel={()=>setSalaryOnlyModalOpen(false)}
      onConfirm={handleSalaryShortcutConfirm}
      busy={salaryOnlySubmitting}
      disabled={salaryModalTotalDays<=1e-5||!confirmDeductionAcknowledged}
      confirmLabel={borrowingAll?"Confirm Settlement":borrowDays>1e-5?"Confirm Settlement and Deduction":"Confirm Salary Deduction"}
    />
  }
>
  <DSection sx={{ px:"28px",pt:"20px",pb:"4px",borderBottom:"none" }}>
    <EmployeeStrip
      name={employee?.fullName||employee?.employeeNumber||"Employee"}
      meta={`#${employee?.employeeNumber||"—"}${empCatDisplay?` · ${empCatDisplay}`:""}`}
      balanceLabel="Period"
      balanceText={`${monthName(month)} ${year}`}
      balanceColor={D.ink}
      card
    />
  </DSection>

  <Box sx={{ px:"28px",py:"20px",display:"flex",flexDirection:"column",gap:2.5,borderBottom:"1px solid "+D.line }}>
    <Box>
      <Box sx={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:1.5,mb:1.5 }}>
        <Typography sx={{ fontSize:"0.68rem",fontWeight:600,color:D.mute,fontFamily:D.font,letterSpacing:"0.08em",textTransform:"uppercase" }}>What Will Be Deducted</Typography>
        <Tag tone="bad">{modalCreditMax>1e-5?"Leave balance + Salary":"Salary"}</Tag>
      </Box>
    {(modalAbsAvail>1e-5||modalTardAvail>1e-5)&&(
      <Box sx={{ pb:1.5 }}>
        <Typography sx={{ fontSize:"0.95rem",fontWeight:700,fontFamily:D.font,color:D.ink }}>
          {`Charge to ${humanizeDeductionCharge(modalAbsAvail>1e-5?absenceSource:tardinessSource)} first`}
        </Typography>
        <Typography sx={{ fontSize:"0.72rem",color:D.mute,fontFamily:D.font,lineHeight:1.45,mt:0.25,mb:1 }}>
          {`${modalCreditMax.toFixed(3)} d available. Anything the balance can't cover goes to salary.`}
        </Typography>
        <Box sx={{ display:"flex",gap:1,alignItems:"center",flexWrap:"wrap" }}>
          <TextField
            size="small" type="number" disabled={salaryOnlySubmitting}
            value={creditOverride===null?modalCreditMax.toFixed(3):creditOverride}
            onChange={(e)=>setCreditOverride(e.target.value)}
            onBlur={()=>setCreditOverride((v)=>v===null?null:String(Number(Math.min(modalCreditMax,Math.max(0,parseFloat(v)||0)).toFixed(3))))}
            inputProps={{ min:0,max:modalCreditMax,step:0.001 }}
            InputProps={{ endAdornment:<Typography sx={{ fontSize:"0.7rem",color:D.mute,fontFamily:D.font,ml:0.5 }}>days</Typography> }}
            sx={{ width:150,"& .MuiOutlinedInput-root":{ borderRadius:"12px",fontWeight:700,bgcolor:"#fff","& fieldset":{ borderColor:D.brand,borderWidth:1.5 },"&:hover fieldset":{ borderColor:D.brand },"&.Mui-focused fieldset":{ borderColor:D.brand } },"& input":{ fontSize:"0.9rem",fontWeight:700,fontFamily:D.font,MozAppearance:"textfield" },"& input::-webkit-outer-spin-button, & input::-webkit-inner-spin-button":{ WebkitAppearance:"none",margin:0 } }}
          />
          {[{label:"Max",value:null},{label:"All to salary",value:"0"}].map((b)=>(
            <Button key={b.label} disabled={salaryOnlySubmitting} onClick={()=>setCreditOverride(b.value)}
              sx={{ textTransform:"none",fontSize:"0.78rem",fontWeight:700,fontFamily:D.font,color:D.ink,bgcolor:"#fff",border:"1px solid "+D.line,borderRadius:"12px",px:1.75,py:0.8,whiteSpace:"nowrap","&:hover":{ bgcolor:D.soft,borderColor:D.brand2 } }}>
              {b.label}
            </Button>
          ))}
        </Box>
      </Box>
    )}
    {[
      modalCreditMax>1e-5&&{ key:"credit",label:`From ${humanizeDeductionCharge(modalAbsAvail>1e-5?absenceSource:tardinessSource)}`,days:salaryModalCreditDays,color:salaryModalCreditDays>1e-5?D.ok:D.mute },
      salaryModalAbsenceDays>1e-5&&{ key:"abs",label:"Absence",days:salaryModalAbsenceDays-modalAbsCovered,color:D.bad },
      salaryModalTardinessDays>1e-5&&{ key:"tard",label:"Tardiness",days:salaryModalTardinessDays-modalTardCovered,color:D.bad },
    ].filter(Boolean).map((r)=>(
      <Box key={r.key} sx={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:1.5,py:1.1,borderTop:"1px solid "+D.line }}>
        <Box sx={{ display:"flex",alignItems:"center",gap:1 }}>
          <Box sx={{ width:7,height:7,borderRadius:"50%",bgcolor:r.color,flexShrink:0 }} />
          <Typography sx={{ fontSize:"0.84rem",fontWeight:500,fontFamily:D.font }}>{r.label}</Typography>
        </Box>
        <Typography sx={{ fontSize:"0.9rem",fontWeight:700,color:r.color,fontFamily:D.font,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap" }}>− {convDec(r.days).toFixed(3)} d</Typography>
      </Box>
    ))}
    </Box>
    <BorrowChoice
      employeeNumber={employee?.employeeNumber}
      year={parseInt(year,10)}
      month={parseInt(month,10)}
      totalDays={salaryModalRestDays}
      hoursPerDay={hpd}
      heading={<Typography sx={{ fontSize:"0.68rem",fontWeight:600,color:D.mute,fontFamily:D.font,letterSpacing:"0.08em",textTransform:"uppercase" }}>How to Cover It</Typography>}
      hideSalaryNote
      disabled={salaryOnlySubmitting}
      onChange={setBorrowChoice}
    />
      <Box>
      <Box sx={{ display:"flex",justifyContent:"space-between",alignItems:"center",gap:1.5,px:2,py:1.6,minHeight:68,borderRadius:"14px",background:`linear-gradient(135deg, ${D.brand} 0%, ${D.brand2} 100%)`,color:"#fff" }}>
      <Box>
        <Typography sx={{ fontSize:"0.78rem",fontWeight:500,color:"rgba(255,255,255,0.85)",fontFamily:D.font }}>Total deducted from salary</Typography>
        <Typography sx={{ fontSize:"0.72rem",color:"rgba(255,255,255,0.7)",fontFamily:D.font }}>{daysToHM(salaryAfterBorrowDays)}{borrowDays>1e-5?` · ${borrowDays.toFixed(3)} d borrowed instead`:""}</Typography>
      </Box>
      <Typography sx={{ fontSize:"1.6rem",fontWeight:800,color:"#fff",fontFamily:D.font,fontVariantNumeric:"tabular-nums",lineHeight:1 }}>{convDec(salaryAfterBorrowDays).toFixed(3)} <Box component="span" sx={{ fontSize:"0.9rem",fontWeight:600 }}>d</Box></Typography>
    </Box>
    <Typography sx={{ mt:1.25,fontSize:"0.76rem",color:D.mute,fontFamily:D.font,lineHeight:1.5 }}>
      {borrowDays>1e-5
        ?"The pending part keeps this absence paid. No SC, CTO, or leave balance is reduced now; it is settled from the employee's next earnings of that credit."
        :salaryModalCreditDays>1e-5
          ?"The remaining balance is charged first. Only the part it cannot cover is recorded as salary shortfall for payroll."
          :"Audit trail only — no SC, CTO, or leave balance will be reduced. Recorded as salary shortfall for payroll."}
    </Typography>
      </Box>
  </Box>

  <DSection last sx={{ px:"28px" }}>
    <ConfirmBlock
      checked={confirmDeductionAcknowledged}
      onChange={setConfirmDeductionAcknowledged}
      disabled={salaryOnlySubmitting}
      label={borrowingAll?"I confirm that these credits will be left pending and settled from the employee's future earnings.":borrowDays>1e-5?"I confirm the pending credits settlement above, and that the rest will be deducted from the employee's salary for this period.":modalCreditMax>1e-5?"I confirm the amounts above: the leave balance used is charged first, and anything it does not cover is deducted from the employee's salary for this period.":"I confirm that this amount will be deducted from the employee's salary for this period."}
    />
    {salaryOnlyModalError&&<Alert severity="error" sx={{ mt:1.25,py:0.25,fontSize:"0.72rem",borderRadius:"10px" }}>{salaryOnlyModalError}</Alert>}
  </DSection>
</DeductionDialog>
    </>
  );
};

// ─── DeductionReceiptSwitcher ─────────────────────────────────────────────────
const DeductionReceiptSwitcher = ({
  employee, attendanceData, year, month, onDeductSuccess, refreshKey, empCat,
  onDeductHalfDayVLRequested, halfDayDeductDate, halfDayPendingDates,
  deductedVlHalfDates, leaveByDate, filedLeaveByDate, metricsTardinessHrs, metricsAbsentDays, metricsAbsentHrs,
  cscCategory, onStatusChange,
}) => {
  if (!employee || !attendanceData?.summary) return null;
  return (
    <CTODeductionReceipt
      employee={employee} attendanceData={attendanceData} year={year} month={month}
      onDeductSuccess={onDeductSuccess} refreshKey={refreshKey} empCat={empCat}
      onDeductHalfDayVLRequested={onDeductHalfDayVLRequested}
      halfDayDeductDate={halfDayDeductDate} halfDayPendingDates={halfDayPendingDates}
      deductedVlHalfDates={deductedVlHalfDates}
      leaveByDate={leaveByDate}
      filedLeaveByDate={filedLeaveByDate}
      metricsTardinessHrs={metricsTardinessHrs}
      metricsAbsentDays={metricsAbsentDays}
      metricsAbsentHrs={metricsAbsentHrs}
      cscCategory={cscCategory}
      onStatusChange={onStatusChange}
    />
  );
};

export { CTODeductionReceipt, DeductionReceiptSwitcher };