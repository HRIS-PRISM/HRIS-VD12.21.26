import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Typography, IconButton, Tooltip } from "@mui/material";
import { CalendarMonth, ArrowBackIosNew, ArrowForwardIos, AccessTime, InfoOutlined } from "@mui/icons-material";
import axios from "axios";
import API_BASE_URL from "../apiConfig";
import { fetchAttendanceCalendarMaps } from "./ATTENDANCE/attendanceLeaveIntegration";
// ─── DTR-aligned data source: same late/undertime + schedule computation the DTR module uses ──
import {
  fetchDailyLateUndertime,
  isDtrDateScheduledByOfficialTime,
  getDayNameFromYmd,
} from "../utils/dtrLateUndertimeFromOverall";
import { fetchOfficialTimesBatch } from "../utils/fetchOfficialTimesBatch";
import {
  isDtrNonWorkingDayRow,
  getDtrUnscheduledWeekdayBanner,
  dtrTimeValueEmpty,
} from "../utils/dtrFormatHelpers";
import { isDtrAbsentRow, MODULE_TYPES } from "../utils/halfDayReview";
import { EVENT_TYPE_COLORS } from "../constants/eventTypeColors";

/* dot colors for the calendar mode (same as Home's notes / events) */
const MARK_COLORS = { notes: "#ff9800", events: "#4caf50", announcement: EVENT_TYPE_COLORS.announcement };
const MARK_LABELS = { notes: "My note", events: "My event", announcement: "Announcement" };

const T = {
  accent:       "#6d2323",
  accentFaint:  "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.18)",
  muted:        "#6b6b6b",
  faint:        "#a0a0a0",
  text:         "#1a1a1a",
  divider:      "rgba(0,0,0,0.07)",
  surface:      "#ffffff",
};

/* ─── date helpers ─────────────────────────────────────────────────── */
const toISODate = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

/**
 * Normalize any date value (Date object, "YYYY-MM-DD", or ISO timestamp string)
 * to a Philippines-calendar "YYYY-MM-DD" string.
 * Mirrors the `toPhCalendarYmd` helper used by the DTR module, so both
 * components agree on which calendar day an attendancerecord row belongs to
 * (avoids UTC-midnight off-by-one issues).
 */
const toPhYmd = (value) => {
  if (value == null || value === "") return "";
  const s = String(value).trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : "";
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const y  = parts.find((p) => p.type === "year")?.value;
    const mo = parts.find((p) => p.type === "month")?.value;
    const da = parts.find((p) => p.type === "day")?.value;
    if (y && mo && da) return `${y}-${mo}-${da}`;
  } catch {
    /* ignore */
  }
  return s.split("T")[0];
};

const expandHolidayDates = (h) => {
  const parse = (v) => { const d = new Date(v); return isNaN(d) ? null : d; };
  const s = parse(h?.date_start || h?.date);
  const e = parse(h?.date_end   || h?.date);
  if (!s) return [];
  const out = [];
  for (let d = new Date(s); d <= (e || s); d.setDate(d.getDate() + 1))
    out.push(toISODate(d));
  return out;
};

const inferLeaveCode = (obj) => {
  const r = String(obj?.leave_type || obj?.leaveType || obj?.type || "").toLowerCase();
  return r.includes("sick") || r.includes("sl") ? "SL" : "VL";
};

/** "00:00:00" / "00:00" / falsy all count as "not late". Anything else = late. */
const isLateTotalNonZero = (lateTotal) => {
  if (!lateTotal) return false;
  const s = String(lateTotal).trim();
  if (!s) return false;
  return !/^0{1,2}:0{2}(:0{2})?$/.test(s);
};

/* ─── chip palette ─────────────────────────────────────────────────── */
const CHIPS = {
  P:   { bg: "#dcfce7", fg: "#166534", label: "Present" },
  A:   { bg: "#fee2e2", fg: "#991b1b", label: "Absent" },
  VL:  { bg: "#dbeafe", fg: "#1e3a8a", label: "Vacation leave" },
  SL:  { bg: "#fef9c3", fg: "#854d0e", label: "Sick leave" },
  NWD: { bg: "#f1f5f9", fg: "#64748b", label: "Non-working day" },
  H:   { bg: "#fde8d8", fg: "#9a3412", label: "Holiday" },
  L:   { bg: "#fef3c7", fg: "#92400e", label: "Late" },
};

const Chip = ({ code }) => {
  if (!code) return <Box sx={{ width: 28, height: 24 }} />;
  const c = CHIPS[code] || {};
  return (
    <Box sx={{
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      width: 28, height: 24, borderRadius: "5px",
      fontSize: "11px", fontWeight: 800, lineHeight: 1,
      bgcolor: c.bg, color: c.fg, userSelect: "none", flexShrink: 0,
    }}>
      {code}
    </Box>
  );
};

export { CHIPS as ATTENDANCE_CHIPS, Chip as AttendanceChip };

/* ─── official time badge ──────────────────────────────────────────── */
const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
// Official Time is stored either 12-hour ("05:00:00 PM") or 24-hour ("17:00:00").
const fmt12 = (v) => {
  const m = String(v || "").trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/);
  if (!m) return "";
  const h = Number(m[1]);
  const ap = m[3] ? m[3].toUpperCase() : h >= 12 ? "PM" : "AM";
  return `${h % 12 || 12}:${m[2]} ${ap}`;
};
/** { label, detail, none } for the employee's Official Time (per weekday). */
const describeOfficialTime = (officialTimes) => {
  const days = WEEKDAY_NAMES
    .map((day) => {
      const t = officialTimes?.[day];
      const tin = fmt12(t?.officialTimeIN);
      const tout = fmt12(t?.officialTimeOUT);
      const blank = !tin || !tout || (tin === "12:00 AM" && tout === "12:00 AM");
      return blank ? null : { day, text: `${tin} – ${tout}` };
    })
    .filter(Boolean);
  if (!days.length) return { label: "No official time", detail: "No Official Time assigned yet.", none: true };
  const unique = [...new Set(days.map((d) => d.text))];
  const detail = days.map((d) => `${d.day.slice(0, 3)} ${d.text}`).join(" · ");
  if (unique.length === 1) return { label: unique[0], detail, none: false };
  const todayName = WEEKDAY_NAMES[(new Date().getDay() + 6) % 7];
  const today = days.find((d) => d.day === todayName);
  return { label: `${(today || days[0]).text} · varies`, detail, none: false };
};

/* ─── component ────────────────────────────────────────────────────── */
/**
 * Attendance status for each day of one month — the same sources and rules the
 * DTR uses (attendancerecord, leave / suspension / holiday maps, Official Time,
 * computed late). Shared by the attendance strip below and Home's merged calendar.
 *
 * Returns { loading, getCode(iso) } where getCode gives "P" | "A" | "L" | "VL" |
 * "SL" | "H" | "NWD" | "" (blank = no punch recorded, not counted as absent).
 */
export function useAttendanceMonth(employeeNumber, year, month, holidays = []) {
  const [loading,       setLoading]       = useState(false);
  const [punches,       setPunches]       = useState([]);       // attendancerecord rows (same source as DTR)
  const [lateByDate,    setLateByDate]    = useState({});        // { iso: { lateTotal, undertimeTotal } } — same as DTR
  const [suspension,    setSuspension]    = useState({});
  const [leaves,        setLeaves]        = useState({});
  const [apiHols,       setApiHols]       = useState({});
  const [officialTimes, setOfficialTimes] = useState({});         // { Monday: {...}, ..., Saturday: {...} } — same as DTR


  const range = useMemo(() => ({
    startDate: toISODate(new Date(year, month, 1)),
    endDate:   toISODate(new Date(year, month + 1, 0)),
  }), [year, month]);

  /* prop holidays → map */
  const propHolMap = useMemo(() => {
    const m = new Map();
    for (const h of holidays || []) {
      if ((h?.status || "").toLowerCase() !== "active") continue;
      expandHolidayDates(h).forEach(iso => {
        if (!m.has(iso)) m.set(iso, []);
        m.get(iso).push(h);
      });
    }
    return m;
  }, [holidays]);

  const getAuthHeaders = () => {
    const t = localStorage.getItem("token");
    return { headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" } };
  };

  /* fetch — same endpoints/params the DTR module uses for this employee + period */
  useEffect(() => {
    let dead = false;
    (async () => {
      const emp = String(employeeNumber || "").trim();
      if (!emp) return;
      setLoading(true);
      setPunches([]);
      setLateByDate({});
      try {
        const h = getAuthHeaders().headers;

        const [pr, maps, lateRes, otMap] = await Promise.all([
          // Same source DTR reads from: attendancerecord (processed / admin-adjusted),
          // NOT the raw device table.
          axios.post(`${API_BASE_URL}/attendance/api/view-attendance`, {
            personID: emp,
            startDate: range.startDate,
            endDate: range.endDate,
          }, { headers: h }),
          fetchAttendanceCalendarMaps({
            apiBaseUrl: API_BASE_URL, getAuthHeaders,
            startDate: range.startDate, endDate: range.endDate, personId: emp,
          }),
          // Same late/undertime computation DTR reads (overall_attendance_record.daily_late_undertime)
          fetchDailyLateUndertime(emp, range.startDate, range.endDate),
          // Same Official Time schedule DTR reads — determines which days are actually worked
          fetchOfficialTimesBatch([emp], range.startDate, range.endDate, getAuthHeaders),
        ]);

        if (dead) return;
        setPunches(Array.isArray(pr.data) ? pr.data : []);
        setSuspension(maps?.suspensionByDate || {});
        setLeaves(maps?.leaveByDate         || {});
        setApiHols(maps?.holidayByDate      || {});
        setLateByDate(lateRes?.byDate || {});
        setOfficialTimes(otMap?.[emp] || otMap?.[String(emp)] || {});
      } catch {
        if (!dead) { setPunches([]); setLateByDate({}); setOfficialTimes({}); }
      } finally {
        if (!dead) setLoading(false);
      }
    })();
    return () => { dead = true; };
  }, [employeeNumber, range.startDate, range.endDate]);

  /* punch map — one attendancerecord row per calendar day (PH time) */
  const punchMap = useMemo(() => {
    const m = new Map();
    punches.forEach((r) => {
      const iso = toPhYmd(r.date);
      if (!iso) return;
      m.set(iso, r);
    });
    return m;
  }, [punches]);

  /** Same priority DTR's getDateIndicator uses: leave > suspension > holiday. */
  const getDateIndicator = (iso) => {
    if (leaves?.[iso]) {
      return { code: inferLeaveCode(leaves[iso]), indicator: { type: "leave", label: "LEAVE" } };
    }
    if (suspension?.[iso]) {
      return { code: "H", indicator: { type: "suspension", label: "SUSPENSION" } };
    }
    if (apiHols?.[iso] || propHolMap.has(iso)) {
      return { code: "H", indicator: { type: "holiday", label: "HOLIDAY" } };
    }
    return { code: null, indicator: null };
  };

  const hasPeriodRecords = punches.length > 0;

  const getCode = (iso) => {
    const { code: indicatorCode, indicator } = getDateIndicator(iso);
    if (indicator) return indicatorCode;

    const rec = punchMap.get(iso);
    const dayName = getDayNameFromYmd(iso);

    // Same schedule check DTR uses — respects the employee's actual Official Time
    // days (e.g. Mon–Sat employees have Saturday scheduled, so it's never flagged
    // as non-working; falls back to "scheduled" if no Official Time is configured
    // at all, matching DTR's behavior of not blanking the whole month).
    const isNotScheduledDay = !isDtrDateScheduledByOfficialTime({
      record: rec,
      officialTimesByDay: officialTimes,
      fullDate: iso,
    });

    const timeFields = {
      timeIN: rec?.timeIN || "",
      breaktimeIN: rec?.breaktimeIN || "",
      breaktimeOUT: rec?.breaktimeOUT || "",
      timeOUT: rec?.timeOUT || "",
    };

    // Sat/Sun, unscheduled, no punches → non-working day.
    if (
      isDtrNonWorkingDayRow({
        isNotScheduledDay,
        indicator,
        timeFields,
        hasPeriodRecords,
        fullDate: iso,
        dayName,
      })
    ) {
      return "NWD";
    }

    // Mon–Fri, unscheduled, no punches (rare — e.g. a workday with no Official
    // Time set up for that weekday). DTR shows the weekday name as its own
    // banner here; the calendar reuses the same NWD chip for simplicity.
    const unscheduledWeekdayLabel = getDtrUnscheduledWeekdayBanner({
      isNotScheduledDay,
      indicator,
      timeFields,
      hasPeriodRecords,
      fullDate: iso,
      dayName,
    });
    if (unscheduledWeekdayLabel) return "NWD";

    // Scheduled day, no calendar indicator, no punches → absent.
    const rowIsAbsent = isDtrAbsentRow({
      record: rec,
      dateIndicator: indicator,
      isNotScheduledDay,
      moduleType: MODULE_TYPES.NON_TEACHING,
      hasPeriodRecords,
    });
    if (rowIsAbsent) return "A";

    const hasTimeIn = !dtrTimeValueEmpty(rec?.timeIN);
    if (!hasTimeIn) return "";

    // Late determination matches DTR exactly: computed lateTotal from
    // overall_attendance_record, not a hardcoded 8:00 AM cutoff.
    const lateTotal = lateByDate?.[iso]?.lateTotal;
    return isLateTotalNonZero(lateTotal) ? "L" : "P";
  };

  /** "holiday" | "suspension" | "leave" | null — what kind of day it is, regardless of the code. */
  const getDayType = (iso) => getDateIndicator(iso).indicator?.type || null;

  const titlesOf = (entry) =>
    (Array.isArray(entry) ? entry : entry ? [entry] : [])
      .map((e) => String(e?.title || e?.description || "").trim())
      .filter(Boolean);
  /** Name(s) of the day's holiday / suspension, e.g. "Bonifacio Day" — "" otherwise. */
  const getDayLabel = (iso) => {
    const type = getDayType(iso);
    const titles =
      type === "suspension" ? titlesOf(suspension?.[iso])
      : type === "holiday" ? [...titlesOf(apiHols?.[iso]), ...titlesOf(propHolMap.get(iso))]
      : [];
    const unique = [...new Set(titles)];
    return unique.length ? unique.join(" · ") : type === "suspension" ? "Suspension" : type === "holiday" ? "Holiday" : "";
  };

  return { loading, getCode, getDayType, getDayLabel, officialTimes };
}

export default function AttendanceCalendar({
  employeeNumber,
  holidays = [],
  variant = "strip",  // "strip" | "calendar"
  onDayClick,         // calendar mode: (iso) => void
  markersFor,         // calendar mode: (iso) => { notes, events, announcement }
  hideLeave = false,  // no VL / SL (Job Orders have no leave)
}) {
  const [cursor, setCursor] = useState(() => new Date());
  const year  = cursor.getFullYear();
  const month = cursor.getMonth();
  const { loading, getCode, getDayType, getDayLabel, officialTimes } = useAttendanceMonth(employeeNumber, year, month, holidays);
  const officialTime = describeOfficialTime(officialTimes);
  // Calendar mode keeps the focus on attendance: holidays / suspensions are shown
  // as a tinted day, non-working days as weekend shading — badges are only these:
  const isCalendar = variant === "calendar";
  const badgeCodes = ["P", "L", "A", ...(hideLeave ? [] : ["VL", "SL"])];

  const monthLabel  = useMemo(() => new Date(year, month, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" }), [year, month]);
  const daysInMonth = useMemo(() => new Date(year, month + 1, 0).getDate(), [year, month]);
  const todayISO    = useMemo(() => toISODate(new Date()), []);

  const days = useMemo(() =>
    Array.from({ length: daysInMonth }, (_, i) => {
      const d    = i + 1;
      const date = new Date(year, month, d);
      const dow  = date.getDay();
      const iso  = toISODate(date);
      return { d, dow, iso, isToday: iso === todayISO, isWeekend: dow === 0 || dow === 6 };
    }),
  [daysInMonth, year, month, todayISO]);

  // Month summary — doubles as the legend.
  const codes  = days.map(({ iso }) => getCode(iso));
  const counts = codes.reduce((acc, c) => (c ? { ...acc, [c]: (acc[c] || 0) + 1 } : acc), {});

  // Keep today in view when the strip scrolls.
  const stripRef = useRef(null);
  const todayRef = useRef(null);
  useEffect(() => {
    const strip = stripRef.current;
    const tile  = todayRef.current;
    if (!strip) return;
    strip.scrollLeft = tile ? tile.offsetLeft - strip.clientWidth / 2 + tile.offsetWidth / 2 : 0;
  }, [year, month, loading]);

  const navBtn = (dir) => (
    <IconButton
      size="small"
      onClick={() => setCursor(new Date(year, month + dir, 1))}
      aria-label={dir === -1 ? "Previous month" : "Next month"}
      sx={{
        width: 24, height: 24, borderRadius: "6px",
        border: `1px solid ${T.accentBorder}`,
        color: T.accent,
        "&:hover": { bgcolor: T.accentFaint },
      }}
    >
      {dir === -1
        ? <ArrowBackIosNew  sx={{ fontSize: 11 }} />
        : <ArrowForwardIos  sx={{ fontSize: 11 }} />}
    </IconButton>
  );

  /* ─── render ──────────────────────────────────────────────────────── */
  return (
    <Box sx={{
      display: "flex",
      flexDirection: "column",
      bgcolor: T.surface,
      minWidth: 0,
      width: "100%",
      height: "100%",
      boxSizing: "border-box",
      borderRadius: "16px",
      border: "0 !important",
      outline: "none",
      boxShadow: "0 1px 2px rgba(15,23,42,0.04), 0 4px 12px rgba(15,23,42,0.06), 0 14px 28px rgba(15,23,42,0.07) !important",
      overflow: "hidden",
    }}>

      {/* ── HEADER ── */}
      <Box sx={{
        px: 1.75, py: 1.1,
        display: "flex", alignItems: "center", gap: 1,
        borderBottom: `1px solid ${T.divider}`,
        flexShrink: 0,
        minHeight: 44,
      }}>
        <Box sx={{ width: 26, height: 26, borderRadius: "8px", bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <CalendarMonth sx={{ fontSize: 14, color: T.accent }} />
        </Box>
        <Typography sx={{ fontSize: "0.82rem", fontWeight: 700, color: T.text, lineHeight: 1, flexShrink: 0, letterSpacing: "-0.01em" }}>
          My Attendance
        </Typography>
        <Tooltip arrow title="Same as your DTR. A blank day means no biometric punch was recorded — it is not counted as absent.">
          <InfoOutlined sx={{ fontSize: 14, color: T.faint, cursor: "help" }} />
        </Tooltip>
        <Box sx={{ flex: 1 }} />
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          {navBtn(-1)}
          <Typography sx={{ fontSize: "0.74rem", fontWeight: 800, color: T.accent, minWidth: 96, textAlign: "center" }}>
            {loading ? "…" : monthLabel}
          </Typography>
          {navBtn(1)}
        </Box>
        {/* Employee's Official Time (same schedule the DTR uses) */}
        <Tooltip arrow title={loading ? "" : `Official Time: ${officialTime.detail}`}>
          <Box sx={{
            display: { xs: "none", sm: "flex" }, alignItems: "center", gap: 0.4,
            ml: 0.5, px: 1, py: 0.35, borderRadius: "99px",
            bgcolor: officialTime.none ? "rgba(0,0,0,0.04)" : T.accentFaint,
            border: `1px solid ${officialTime.none ? T.divider : T.accentBorder}`,
            flexShrink: 0,
          }}>
            <AccessTime sx={{ fontSize: 11, color: officialTime.none ? T.faint : T.accent }} />
            <Typography sx={{ fontSize: "0.62rem", fontWeight: 700, color: officialTime.none ? T.faint : T.accent, whiteSpace: "nowrap" }}>
              {loading ? "…" : officialTime.label}
            </Typography>
          </Box>
        </Tooltip>
      </Box>

      {/* ── MONTH SUMMARY (also the legend) ── */}
      <Box sx={{
        px: 1.75, pt: 1.25, pb: 0.5,
        display: "flex", flexWrap: "wrap", gap: 0.75,
        flexShrink: 0,
      }}>
        {Object.entries(CHIPS)
          .filter(([code]) => (isCalendar ? badgeCodes.includes(code) : !(hideLeave && (code === "VL" || code === "SL"))))
          .map(([code, { bg, fg, label }]) => {
          const n = counts[code] || 0;
          return (
            <Box key={code} sx={{
              display: "inline-flex", alignItems: "center", gap: 0.6,
              pl: 0.4, pr: 0.9, py: 0.3, borderRadius: "8px",
              bgcolor: n ? bg : "rgba(0,0,0,0.03)",
              opacity: n ? 1 : 0.55,
            }}>
              <Box sx={{
                minWidth: 22, height: 18, px: 0.4, borderRadius: "5px",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: "0.58rem", fontWeight: 800,
                bgcolor: "#fff", color: fg,
              }}>{code}</Box>
              <Typography sx={{ fontSize: "0.66rem", fontWeight: 600, color: n ? fg : T.muted, whiteSpace: "nowrap" }}>
                {label}
              </Typography>
              <Typography sx={{ fontSize: "0.7rem", fontWeight: 800, color: n ? fg : T.faint }}>{n}</Typography>
            </Box>
          );
        })}
        {isCalendar && (
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: 1.25, ml: "auto", pl: 1 }}>
            {[["holiday", "Holiday"], ["suspension", "Suspension"]].map(([k, label]) => (
              <Box key={k} sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                <Box sx={{ width: 12, height: 10, borderRadius: "3px", bgcolor: `${EVENT_TYPE_COLORS[k]}24`, border: `1px solid ${EVENT_TYPE_COLORS[k]}66` }} />
                <Typography sx={{ fontSize: "0.64rem", color: T.muted, whiteSpace: "nowrap" }}>{label}</Typography>
              </Box>
            ))}
          </Box>
        )}
        {isCalendar && markersFor && (
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: 1.25, pl: 1 }}>
            {Object.keys(MARK_COLORS).map((k) => (
              <Box key={k} sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                <Box sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: MARK_COLORS[k] }} />
                <Typography sx={{ fontSize: "0.64rem", color: T.muted, whiteSpace: "nowrap" }}>{MARK_LABELS[k]}</Typography>
              </Box>
            ))}
          </Box>
        )}
      </Box>

      {variant === "calendar" ? (
        /* ── MONTH CALENDAR (Mon–Sun) ── */
        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", px: 1.75, pt: 0.75, pb: 1.5 }}>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 0.6, mb: 0.5 }}>
            {["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((w, i) => (
              <Typography key={w} sx={{ textAlign: "center", fontSize: "0.58rem", fontWeight: 700, letterSpacing: "0.06em", color: i >= 5 ? T.faint : T.accent }}>
                {w}
              </Typography>
            ))}
          </Box>
          <Box sx={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gridAutoRows: "minmax(32px, 1fr)", gap: 0.6 }}>
            {Array.from({ length: (new Date(year, month, 1).getDay() + 6) % 7 }).map((_, i) => (
              <Box key={`lead-${i}`} />
            ))}
            {days.map(({ d, iso, isToday, isWeekend }, i) => {
              const code = codes[i];
              const marks = markersFor ? markersFor(iso) : null;
              const dayType = getDayType(iso);
              const tint = dayType === "holiday" || dayType === "suspension" ? EVENT_TYPE_COLORS[dayType] : null;
              const showBadge = badgeCodes.includes(code);
              return (
                <Box
                  key={iso}
                  title={tint ? `${dayType === "holiday" ? "Holiday" : "Suspension"}: ${getDayLabel(iso)}` : CHIPS[code]?.label || (isToday ? "Today" : undefined)}
                  onClick={onDayClick ? () => onDayClick(iso) : undefined}
                  sx={{
                    position: "relative",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    pt: 1.25,
                    borderRadius: "10px",
                    border: `1px solid ${isToday ? T.accent : tint ? `${tint}66` : T.divider}`,
                    bgcolor: tint ? `${tint}1f` : isToday ? T.accentFaint : isWeekend ? "rgba(0,0,0,0.02)" : "#fff",
                    cursor: onDayClick ? "pointer" : "default",
                    transition: "border-color 0.15s, background-color 0.15s",
                    "&:hover": onDayClick ? { borderColor: T.accentBorder, bgcolor: T.accentFaint } : {},
                  }}
                >
                  {marks && (marks.notes > 0 || marks.events > 0 || marks.announcement) && (
                    <Box sx={{ position: "absolute", top: 7, right: 8, display: "flex", gap: "3px" }}>
                      {marks.announcement && <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: MARK_COLORS.announcement }} />}
                      {marks.notes > 0 && <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: MARK_COLORS.notes }} />}
                      {marks.events > 0 && <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: MARK_COLORS.events }} />}
                    </Box>
                  )}
                  <Typography sx={{
                    position: "absolute", top: 5, left: 8,
                    fontSize: "0.68rem", lineHeight: 1,
                    fontWeight: isToday ? 800 : 600,
                    color: isToday ? T.accent : isWeekend ? T.faint : T.text,
                  }}>
                    {d}
                  </Typography>
                  {showBadge && <Chip code={code} />}
                  {tint && !showBadge && (
                    <Typography sx={{
                      px: 1, textAlign: "center",
                      fontSize: "0.64rem", fontWeight: 700, lineHeight: 1.25, color: tint,
                      display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden",
                      wordBreak: "break-word",
                    }}>
                      {getDayLabel(iso)}
                    </Typography>
                  )}
                </Box>
              );
            })}
          </Box>
        </Box>
      ) : (
      /* ── DAY STRIP ── */
      <Box
        ref={stripRef}
        sx={{
          flex: 1,
          minHeight: 84,
          display: "flex",
          alignItems: "center",
          gap: 0.6,
          px: 1.75, py: 1.25,
          overflowX: "auto",
          overflowY: "hidden",
          scrollBehavior: "smooth",
          "&::-webkit-scrollbar": { height: 5 },
          "&::-webkit-scrollbar-thumb": { bgcolor: "rgba(109,35,35,0.25)", borderRadius: 3 },
          "&::-webkit-scrollbar-track": { bgcolor: "transparent" },
        }}
      >
        {days.map(({ d, dow, iso, isToday, isWeekend }, i) => {
          const code = codes[i];
          return (
            <Box
              key={iso}
              ref={isToday ? todayRef : undefined}
              title={CHIPS[code]?.label || (isToday ? "Today" : undefined)}
              sx={{
                flex: "0 0 auto",
                width: 42,
                height: 78,
                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                gap: 0.6,
                borderRadius: "10px",
                border: `1.5px solid ${isToday ? T.accent : "transparent"}`,
                bgcolor: isToday ? T.accentFaint : isWeekend ? "rgba(0,0,0,0.025)" : "transparent",
              }}
            >
              <Typography sx={{ fontSize: "0.56rem", fontWeight: 700, letterSpacing: "0.04em", color: isWeekend ? T.faint : T.muted, lineHeight: 1 }}>
                {["Su", "M", "T", "W", "Th", "F", "Sa"][dow]}
              </Typography>
              <Typography sx={{ fontSize: "0.86rem", fontWeight: 800, color: isToday ? T.accent : isWeekend ? T.faint : T.text, lineHeight: 1 }}>
                {d}
              </Typography>
              {code
                ? <Chip code={code} />
                : <Box sx={{ width: 28, height: 24, display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Box sx={{ width: 4, height: 4, borderRadius: "50%", bgcolor: "rgba(0,0,0,0.12)" }} />
                  </Box>}
            </Box>
          );
        })}
      </Box>
      )}
    </Box>
  );
}
