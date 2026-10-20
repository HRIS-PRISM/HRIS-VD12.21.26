import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import axios from "axios";
import {
  Box,
  Typography,
  Drawer,
  IconButton,
  Select,
  MenuItem,
  ListSubheader,
  TextField,
  InputAdornment,
  CircularProgress,
  Tooltip,
  Pagination,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import {
  Close,
  Search as SearchIcon,
  NavigateBefore as PrevIcon,
  NavigateNext as NextIcon,
  ChevronLeft,
  FactCheckOutlined as StatusIcon,
  Refresh as RefreshIcon,
} from "@mui/icons-material";
import API_BASE_URL from "../../../apiConfig";
import { OVERALL_TIME_FIELD_KEYS } from "../../ATTENDANCE/overallAttendanceMerge";

/**
 * "Summary Status" slide tab for Earnings Management: shows, per month, which
 * employees already have an Attendance Summary saved ("Save to Summary"), and
 * loads an employee + month into the page when a name is clicked.
 */

const C = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  faint: "rgba(109,35,35,0.05)",
  border: "rgba(109,35,35,0.14)",
  divider: "rgba(0,0,0,0.08)",
  text: "#1a1a1a",
  muted: "#666",
  faintText: "#999",
  page: "#faf8f8",
  ok: "#1b6b2a",
  okBg: "rgba(46,125,50,0.10)",
  okBd: "rgba(46,125,50,0.28)",
  miss: "#8a5200",
  missBg: "rgba(245,124,0,0.11)",
  missBd: "rgba(245,124,0,0.30)",
  poppins: "'Poppins', sans-serif",
};

const DRAWER_W = 460;
const PAGE_SIZE = 20;
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const pad2 = (n) => String(n).padStart(2, "0");
const monthBounds = (y, m) => ({
  startDate: `${y}-${pad2(m)}-01`,
  endDate: `${y}-${pad2(m)}-${pad2(new Date(y, m, 0).getDate())}`,
});

/** Same rule as Attendance Summary: rows written by "Save to Summary" carry totals. */
const isSavedSummaryRow = (row) =>
  OVERALL_TIME_FIELD_KEYS.some(
    (key) => row?.[key] != null && String(row[key]).trim() !== "",
  );

/** "01:05:00" → "01:05"; blank stays blank. */
const shortHm = (v) => {
  const m = String(v ?? "").trim().match(/^(\d+):(\d{1,2})/);
  return m ? `${pad2(m[1])}:${pad2(m[2])}` : "";
};
const hoursOf = (v) => {
  const m = String(v ?? "").trim().match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return 0;
  return Number(m[1]) + Number(m[2]) / 60 + Number(m[3] || 0) / 3600;
};

const initialsOf = (name) => {
  const parts = String(name || "").split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return "#";
  return (parts[0][0] + (parts[1]?.[0] || "")).toUpperCase();
};

const authHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
});

/** Map of employeeNumber → figures for every saved summary overlapping the month. */
async function fetchSavedForMonth(y, m) {
  const res = await axios.get(
    `${API_BASE_URL}/attendance/api/overall_attendance_record/bulk`,
    { ...authHeaders(), params: monthBounds(y, m) },
  );
  const rows = Array.isArray(res.data?.data) ? res.data.data : [];
  const out = new Map();
  rows.filter(isSavedSummaryRow).forEach((r) => {
    const num = String(r.personID ?? r.employeeNumber ?? "").trim();
    if (!num || out.has(num)) return;
    out.set(num, {
      late: shortHm(r.lateTotalTime) || shortHm(r.overallRenderedOfficialTimeTardiness) || "00:00",
      absent: Number(r.absentDays) || 0,
      ot: hoursOf(r.totalRenderedOvertime),
    });
  });
  return out;
}

const selectSx = {
  fontSize: "0.76rem",
  fontFamily: C.poppins,
  bgcolor: "#fff",
  borderRadius: "8px",
  "& .MuiSelect-select": { py: "7px", pl: 1.1 },
  "& .MuiOutlinedInput-notchedOutline": { borderColor: C.border },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: alpha(C.accent, 0.35) },
  "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: C.accent, borderWidth: "1px" },
};

const MonthTile = ({ label, state, selected, isNow, missing, done, total, onClick }) => {
  const fut = state === "fut";
  const tone = {
    done: { bg: C.okBg, bd: C.okBd, lbl: C.ok, ic: "#2e7d32", bar: "#2e7d32" },
    part: { bg: "#fff", bd: C.divider, lbl: C.miss, ic: "#ef9a2f", bar: "#ef9a2f" },
    none: { bg: "#fff", bd: C.divider, lbl: "#b71c1c", ic: "#d9534f", bar: "#ef9a2f" },
    fut: { bg: "#fafafa", bd: C.divider, lbl: C.muted, ic: "transparent", bar: "#ef9a2f" },
    load: { bg: "#fff", bd: C.divider, lbl: C.faintText, ic: "transparent", bar: "#ef9a2f" },
  }[state];
  const text =
    state === "fut" ? "Upcoming"
      : state === "load" ? "…"
        : state === "done" ? "Complete"
          : state === "none" ? "None saved"
            : `${missing} missing`;
  const icon = { done: "✓", part: "!", none: "✕" }[state];
  const pct = fut || !total || state === "load" ? 0 : (done / total) * 100;

  return (
    <Box
      component="button"
      type="button"
      disabled={fut}
      onClick={onClick}
      title={fut ? "" : `${label}: ${done} of ${total} saved`}
      sx={{
        border: `1px solid ${selected ? C.accent : tone.bd}`,
        bgcolor: selected ? C.accent : tone.bg,
        borderRadius: "10px",
        p: "8px 10px 9px",
        textAlign: "left",
        cursor: fut ? "default" : "pointer",
        opacity: fut ? 0.4 : 1,
        fontFamily: C.poppins,
        display: "flex",
        flexDirection: "column",
        gap: "3px",
        transition: "border-color .15s, box-shadow .15s",
        boxShadow: selected ? "0 6px 16px -6px rgba(109,35,35,.55)" : "none",
        "&:hover:not(:disabled)": selected ? {} : { borderColor: C.accent, boxShadow: "0 4px 12px -6px rgba(109,35,35,.35)" },
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
        <Box component="span" sx={{ fontSize: "0.76rem", fontWeight: 800, color: selected ? "#fff" : C.text, display: "flex", alignItems: "center", gap: 0.6 }}>
          {label.slice(0, 3)}
          {isNow && (
            <Box component="span" sx={{
              fontSize: "0.52rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: ".04em",
              px: 0.6, borderRadius: 99, lineHeight: 1.5,
              color: selected ? "#fff" : C.accent,
              bgcolor: selected ? "rgba(255,255,255,.18)" : C.faint,
              border: `1px solid ${selected ? "rgba(255,255,255,.4)" : C.border}`,
            }}>
              now
            </Box>
          )}
        </Box>
        {icon && (
          <Box component="span" sx={{
            width: 16, height: 16, borderRadius: "50%", display: "grid", placeItems: "center",
            fontSize: "0.58rem", fontWeight: 800,
            color: selected ? C.accent : "#fff", bgcolor: selected ? "#fff" : tone.ic,
          }}>
            {icon}
          </Box>
        )}
      </Box>
      <Box component="span" sx={{ fontSize: "0.64rem", fontWeight: 700, color: selected ? "#fff" : tone.lbl }}>
        {text}
      </Box>
      <Box sx={{ height: 3, borderRadius: 9, overflow: "hidden", mt: "3px", width: "100%", bgcolor: selected ? "rgba(255,255,255,.3)" : "rgba(109,35,35,.1)" }}>
        <Box sx={{ height: "100%", width: `${pct}%`, bgcolor: selected ? "#fff" : tone.bar, transition: "width .3s" }} />
      </Box>
    </Box>
  );
};

function SummaryStatusDrawerInner({
  employees,
  nameLookup,
  deptMap,
  empCatMap,
  periodYear,
  periodMonth,
  selectedEmployeeNumber,
  onSelectEmployee,
}) {
  const today = new Date();
  const NOW = { y: today.getFullYear(), m: today.getMonth() + 1 };
  const MIN_YEAR = NOW.y - 4;

  const [open, setOpen] = useState(false);
  const [y, setY] = useState(periodYear || NOW.y);
  const [m, setM] = useState(periodMonth || NOW.m);
  const [dept, setDept] = useState("");
  const [cat, setCat] = useState("");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [st, setSt] = useState("all");
  const [page, setPage] = useState(1);

  // Filter after typing pauses, not on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput), 200);
    return () => clearTimeout(t);
  }, [qInput]);
  // "y-m" → Map(employeeNumber → figures); a key present with `null` is loading.
  const [saved, setSaved] = useState({});
  const [errorKeys, setErrorKeys] = useState({});
  const inFlight = useRef(new Set());

  // Follow the page's period while the drawer is closed.
  useEffect(() => {
    if (open) return;
    if (periodYear) setY(periodYear);
    if (periodMonth) setM(periodMonth);
  }, [periodYear, periodMonth, open]);

  const isFuture = useCallback(
    (yy, mm) => yy > NOW.y || (yy === NOW.y && mm > NOW.m),
    [NOW.y, NOW.m],
  );

  // Refs keep `load` stable, so a failed month is not refetched on every render.
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const errorRef = useRef(errorKeys);
  errorRef.current = errorKeys;

  const load = useCallback(
    (yy, mm, force = false) => {
      const key = `${yy}-${mm}`;
      if (isFuture(yy, mm) || inFlight.current.has(key)) return;
      if (!force && (savedRef.current[key] || errorRef.current[key])) return;
      inFlight.current.add(key);
      setErrorKeys((p) => {
        if (!p[key]) return p;
        const n = { ...p };
        delete n[key];
        return n;
      });
      fetchSavedForMonth(yy, mm)
        .then((map) => setSaved((p) => ({ ...p, [key]: map })))
        .catch((err) => {
          console.error("Summary status fetch failed:", err);
          setErrorKeys((p) => ({ ...p, [key]: true }));
        })
        .finally(() => inFlight.current.delete(key));
    },
    [isFuture],
  );

  // The handle's count needs the viewed month; the tiles need the whole year once open.
  useEffect(() => { load(y, m); }, [y, m, load]);
  useEffect(() => {
    if (!open) return;
    for (let mm = 1; mm <= 12; mm += 1) load(y, mm);
  }, [open, y, load]);
  // Summaries may have been saved since the last look — refresh the viewed month on open.
  useEffect(() => {
    if (open) load(y, m, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const refresh = () => {
    for (let mm = 1; mm <= 12; mm += 1) load(y, mm, true);
  };

  const people = useMemo(
    () =>
      (employees || [])
        .filter((e) => String(e?.status || "").toLowerCase() !== "inactive")
        .map((e) => {
          const no = String(e?.employeeNumber ?? "").trim();
          return {
            emp: e,
            no,
            name: nameLookup?.[no] || `#${no}`,
            dept: deptMap?.[no] || "",
            cat: empCatMap?.[no] || null,
          };
        })
        .filter((p) => p.no),
    [employees, nameLookup, deptMap, empCatMap],
  );

  const departments = useMemo(
    () => [...new Set(people.map((p) => p.dept).filter(Boolean))].sort(),
    [people],
  );
  const catGroups = useMemo(() => {
    const g = {};
    people.forEach(({ cat: c }) => {
      if (!c?.parentGroup) return;
      g[c.parentGroup] = g[c.parentGroup] || new Map();
      if (c.typeName) g[c.parentGroup].set(c.typeName, c.colorHex);
    });
    return Object.entries(g)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([group, types]) => ({ group, types: [...types.keys()].sort() }));
  }, [people]);

  const scoped = useMemo(
    () =>
      people.filter((p) => {
        if (dept && p.dept !== dept) return false;
        if (!cat) return true;
        if (cat.startsWith("G:")) return p.cat?.parentGroup === cat.slice(2);
        const [pg, tn] = cat.split("|");
        return p.cat?.parentGroup === pg && p.cat?.typeName === tn;
      }),
    [people, dept, cat],
  );

  const monthMap = saved[`${y}-${m}`];
  const monthLoading = !monthMap && !isFuture(y, m) && !errorKeys[`${y}-${m}`];
  const withRec = useMemo(
    () => scoped.map((p) => ({ ...p, r: monthMap?.get(p.no) || null })),
    [scoped, monthMap],
  );
  const total = withRec.length;
  const savedCount = useMemo(() => withRec.filter((x) => x.r).length, [withRec]);
  const pct = total ? Math.round((savedCount / total) * 100) : 0;

  // Saved count per month tile; only recomputed when data or scope changes.
  const tileDone = useMemo(
    () =>
      MONTHS.map((_, i) => {
        const map = saved[`${y}-${i + 1}`];
        if (!map) return null;
        let n = 0;
        scoped.forEach((p) => { if (map.has(p.no)) n += 1; });
        return n;
      }),
    [saved, scoped, y],
  );

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return withRec
      .filter(({ r }) => st === "all" || (st === "saved") === Boolean(r))
      .filter(({ name, no }) => !needle || name.toLowerCase().includes(needle) || no.toLowerCase().includes(needle))
      .sort((a, b) => Number(Boolean(a.r)) - Number(Boolean(b.r)) || a.name.localeCompare(b.name));
  }, [withRec, st, q]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pagedRows = useMemo(
    () => rows.slice(pageStart, pageStart + PAGE_SIZE),
    [rows, pageStart],
  );
  useEffect(() => { setPage(1); }, [y, m, dept, cat, q, st]);

  const listRef = useRef(null);
  const goToPage = (p) => {
    setPage(p);
    listRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  const shift = (delta) => {
    const d = new Date(y, m - 1 + delta, 1);
    setY(d.getFullYear());
    setM(d.getMonth() + 1);
  };
  const prevDisabled = y === MIN_YEAR && m === 1;
  const nextDisabled = y === NOW.y && m === NOW.m;

  const pick = (p) => {
    setOpen(false);
    onSelectEmployee?.(p.emp, y, m);
  };

  const clearFilters = () => { setDept(""); setCat(""); setQInput(""); setQ(""); setSt("all"); };

  const handleRight = open ? { xs: "100%", sm: DRAWER_W } : 0;
  const allDone = total > 0 && savedCount === total;

  return (
    <>
      {/* ── Slide handle ── */}
      <Box
        component="button"
        type="button"
        aria-label="Toggle summary status"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        sx={{
          position: "fixed",
          right: handleRight,
          top: "50%",
          transform: "translateY(-50%)",
          zIndex: 1301,
          display: { xs: open ? "none" : "flex", sm: "flex" },
          flexDirection: "column",
          alignItems: "center",
          gap: "10px",
          border: 0,
          cursor: "pointer",
          fontFamily: C.poppins,
          color: "#fff",
          background: `linear-gradient(180deg, ${C.accent}, ${C.accentDark})`,
          borderRadius: "12px 0 0 12px",
          p: "16px 9px 14px",
          boxShadow: "-4px 4px 16px rgba(109,35,35,.35)",
          transition: "right .35s cubic-bezier(.32,.72,.24,1), padding .2s",
          "&:hover": { pr: "13px" },
          "&:focus-visible": { outline: "2px solid #fff", outlineOffset: "-4px" },
        }}
      >
        <ChevronLeft sx={{ fontSize: 18, transition: "transform .3s", transform: open ? "rotate(180deg)" : "none" }} />
        <Box component="span" sx={{ writingMode: "vertical-rl", transform: "rotate(180deg)", fontSize: "0.72rem", fontWeight: 700, letterSpacing: ".06em", whiteSpace: "nowrap" }}>
          Summary Status
        </Box>
        <Box component="span" sx={{
          bgcolor: "#fff", color: allDone ? C.ok : C.accent,
          fontSize: "0.62rem", fontWeight: 800, borderRadius: 99, px: "7px", py: "2px",
          fontVariantNumeric: "tabular-nums", minWidth: 28, textAlign: "center",
        }}>
          {monthLoading ? "…" : `${savedCount}/${total}`}
        </Box>
      </Box>

      <Drawer
        anchor="right"
        open={open}
        onClose={() => setOpen(false)}
        BackdropProps={{ sx: { bgcolor: "rgba(40,10,10,.28)", backdropFilter: "blur(1.5px)" } }}
        PaperProps={{
          sx: {
            width: { xs: "100%", sm: DRAWER_W },
            bgcolor: C.page,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            fontFamily: C.poppins,
            boxShadow: "-12px 0 36px -8px rgba(0,0,0,.2)",
          },
        }}
      >
        {/* Header */}
        <Box sx={{ px: 2.25, py: 1.75, bgcolor: "#fff", borderLeft: `5px solid ${C.accent}`, borderBottom: `1px solid ${C.divider}`, display: "flex", alignItems: "center", gap: 1.5 }}>
          <Box sx={{ width: 38, height: 38, borderRadius: "10px", bgcolor: C.faint, border: `1px solid ${C.border}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
            <StatusIcon sx={{ fontSize: 20, color: C.accent }} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: "0.95rem", fontWeight: 800, fontFamily: C.poppins, color: C.text, lineHeight: 1.25 }}>
              Attendance Summary Status
            </Typography>
            <Typography sx={{ fontSize: "0.7rem", color: C.muted, fontFamily: C.poppins }}>
              See whose summary is saved · click a name to load it
            </Typography>
          </Box>
          <Tooltip title="Reload">
            <IconButton size="small" onClick={refresh} sx={{ ml: "auto", color: C.muted, "&:hover": { bgcolor: C.faint, color: C.accent } }}>
              <RefreshIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
          <IconButton size="small" onClick={() => setOpen(false)} aria-label="Close" sx={{ color: C.muted, "&:hover": { bgcolor: C.faint, color: C.accent } }}>
            <Close sx={{ fontSize: 18 }} />
          </IconButton>
        </Box>

        <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflowY: "auto" }}>
          {/* Period + progress + month tiles */}
          <Box sx={{ px: 2.25, py: 1.5, bgcolor: "#fff", borderBottom: `1px solid ${C.divider}` }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <IconButton size="small" aria-label="Previous month" disabled={prevDisabled} onClick={() => shift(-1)}
                sx={{ width: 30, height: 30, borderRadius: "8px", border: `1px solid ${C.border}`, color: C.accent }}>
                <PrevIcon sx={{ fontSize: 18 }} />
              </IconButton>
              <Select size="small" value={m} onChange={(e) => setM(Number(e.target.value))}
                sx={{ ...selectSx, flex: 1, fontWeight: 700, color: C.accent }}>
                {MONTHS.map((name, i) => (
                  <MenuItem key={name} value={i + 1} disabled={isFuture(y, i + 1)} sx={{ fontSize: "0.78rem" }}>{name}</MenuItem>
                ))}
              </Select>
              <IconButton size="small" aria-label="Next month" disabled={nextDisabled} onClick={() => shift(1)}
                sx={{ width: 30, height: 30, borderRadius: "8px", border: `1px solid ${C.border}`, color: C.accent }}>
                <NextIcon sx={{ fontSize: 18 }} />
              </IconButton>
              <Select size="small" value={y}
                onChange={(e) => {
                  const ny = Number(e.target.value);
                  setY(ny);
                  if (ny === NOW.y && m > NOW.m) setM(NOW.m);
                }}
                sx={{ ...selectSx, width: 88, fontWeight: 700, color: C.accent }}>
                {Array.from({ length: NOW.y - MIN_YEAR + 1 }, (_, i) => MIN_YEAR + i).map((yy) => (
                  <MenuItem key={yy} value={yy} sx={{ fontSize: "0.78rem" }}>{yy}</MenuItem>
                ))}
              </Select>
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: 1.75, mt: 1.5 }}>
              <Box sx={{
                width: 54, height: 54, borderRadius: "50%", flexShrink: 0, display: "grid", placeItems: "center",
                background: `conic-gradient(#2e7d32 ${pct}%, rgba(109,35,35,.1) 0)`, transition: "background .3s",
              }}>
                <Box sx={{ width: 42, height: 42, borderRadius: "50%", bgcolor: "#fff", display: "grid", placeItems: "center", fontSize: "0.72rem", fontWeight: 800 }}>
                  {monthLoading ? <CircularProgress size={14} sx={{ color: C.accent }} /> : `${pct}%`}
                </Box>
              </Box>
              <Box>
                <Typography sx={{ fontSize: "1.15rem", fontWeight: 800, fontFamily: C.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
                  {savedCount} of {total}
                </Typography>
                <Typography sx={{ fontSize: "0.68rem", color: C.muted, fontFamily: C.poppins }}>
                  employees have a saved summary for {MONTHS[m - 1]} {y}
                </Typography>
              </Box>
            </Box>

            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "7px", mt: 1.75 }}>
              {MONTHS.map((name, i) => {
                const mm = i + 1;
                const fut = isFuture(y, mm);
                const loaded = tileDone[i] != null;
                const done = tileDone[i] || 0;
                const state = fut ? "fut" : !loaded ? "load" : total && done === total ? "done" : done === 0 ? "none" : "part";
                return (
                  <MonthTile
                    key={name}
                    label={name}
                    state={state}
                    selected={mm === m}
                    isNow={y === NOW.y && mm === NOW.m}
                    done={done}
                    total={total}
                    missing={total - done}
                    onClick={() => setM(mm)}
                  />
                );
              })}
            </Box>
          </Box>

          {/* Filters */}
          <Box sx={{ px: 2.25, py: 1.5, bgcolor: "#fff", borderBottom: `1px solid ${C.divider}`, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
            <Select size="small" displayEmpty value={dept} onChange={(e) => setDept(e.target.value)} sx={selectSx}
              renderValue={(v) => v || "All departments"} MenuProps={{ PaperProps: { sx: { maxHeight: 320 } } }}>
              <MenuItem value="" sx={{ fontSize: "0.78rem" }}>All departments</MenuItem>
              {departments.map((d) => <MenuItem key={d} value={d} sx={{ fontSize: "0.78rem" }}>{d}</MenuItem>)}
            </Select>
            <Select size="small" displayEmpty value={cat} onChange={(e) => setCat(e.target.value)} sx={selectSx}
              renderValue={(v) => !v ? "All employment categories" : v.startsWith("G:") ? `${v.slice(2)} (all)` : v.split("|")[1]}
              MenuProps={{ PaperProps: { sx: { maxHeight: 360 } } }}>
              <MenuItem value="" sx={{ fontSize: "0.78rem" }}>All employment categories</MenuItem>
              {catGroups.flatMap(({ group, types }) => [
                <ListSubheader key={`h-${group}`} sx={{ fontSize: "0.6rem", fontWeight: 800, textTransform: "uppercase", letterSpacing: ".07em", lineHeight: "28px", color: C.muted }}>
                  {group}
                </ListSubheader>,
                <MenuItem key={`g-${group}`} value={`G:${group}`} sx={{ fontSize: "0.78rem", fontWeight: 700 }}>{group} (all)</MenuItem>,
                ...types.map((t) => (
                  <MenuItem key={`${group}|${t}`} value={`${group}|${t}`} sx={{ fontSize: "0.76rem", pl: 3.5 }}>{t}</MenuItem>
                )),
              ])}
            </Select>
            <TextField
              size="small"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="Search name or employee number…"
              sx={{
                gridColumn: "1 / -1",
                "& .MuiOutlinedInput-root": {
                  fontSize: "0.76rem", fontFamily: C.poppins, borderRadius: "8px", bgcolor: "#fff",
                  "& fieldset": { borderColor: C.border },
                  "&.Mui-focused fieldset": { borderColor: C.accent, borderWidth: "1px" },
                },
                "& .MuiOutlinedInput-input": { py: "7px" },
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start"><SearchIcon sx={{ fontSize: 15, color: C.faintText }} /></InputAdornment>
                ),
              }}
            />
            <Box sx={{ gridColumn: "1 / -1", display: "flex", bgcolor: C.faint, border: `1px solid ${C.border}`, borderRadius: "10px", p: "3px", gap: "2px" }}>
              {[
                { k: "all", label: "All", n: total },
                { k: "saved", label: "Saved", n: savedCount },
                { k: "missing", label: "Not saved", n: total - savedCount },
              ].map(({ k, label, n }) => (
                <Box key={k} component="button" type="button" onClick={() => setSt(k)}
                  sx={{
                    flex: 1, border: 0, borderRadius: "7px", fontFamily: C.poppins, fontSize: "0.72rem", fontWeight: 700,
                    py: "6px", px: "4px", cursor: "pointer", transition: ".15s",
                    bgcolor: st === k ? C.accent : "transparent",
                    color: st === k ? "#fff" : C.muted,
                    boxShadow: st === k ? "0 2px 6px rgba(109,35,35,.25)" : "none",
                  }}>
                  {label}
                  <Box component="b" sx={{ ml: 0.5, fontVariantNumeric: "tabular-nums" }}>{n}</Box>
                </Box>
              ))}
            </Box>
            {(dept || cat || qInput || st !== "all") && (
              <Box component="button" type="button" onClick={clearFilters}
                sx={{ gridColumn: "1 / -1", justifySelf: "end", bgcolor: "transparent", border: 0, fontFamily: C.poppins, fontSize: "0.68rem", fontWeight: 700, color: C.accent, cursor: "pointer", "&:hover": { textDecoration: "underline" } }}>
                Clear filters
              </Box>
            )}
          </Box>

          {/* Employee list */}
          <Box ref={listRef} sx={{ flex: 1, p: "12px 14px", display: "flex", flexDirection: "column", gap: "7px", scrollMarginTop: 8 }}>
            {errorKeys[`${y}-${m}`] ? (
              <Box sx={{ py: 5, textAlign: "center", fontSize: "0.76rem", color: "#b71c1c" }}>
                Couldn&apos;t load saved summaries for this month.{" "}
                <Box component="span" onClick={() => load(y, m, true)} sx={{ fontWeight: 700, cursor: "pointer", textDecoration: "underline" }}>Retry</Box>
              </Box>
            ) : monthLoading ? (
              <Box sx={{ py: 5, textAlign: "center" }}><CircularProgress size={22} sx={{ color: C.accent }} /></Box>
            ) : rows.length === 0 ? (
              <Box sx={{ py: 5, textAlign: "center", fontSize: "0.76rem", color: C.muted }}>No employees match these filters.</Box>
            ) : (
              pagedRows.map((p) => {
                const sel = String(selectedEmployeeNumber ?? "").trim() === p.no;
                return (
                  <Box key={p.no} component="button" type="button" onClick={() => pick(p)}
                    sx={{
                      display: "grid", gridTemplateColumns: "36px 1fr auto", gap: "11px", alignItems: "center",
                      p: "10px 12px", width: "100%", textAlign: "left", fontFamily: C.poppins, cursor: "pointer",
                      border: `1px solid ${sel ? C.accent : C.divider}`, borderRadius: "12px",
                      bgcolor: sel ? C.faint : "#fff",
                      transition: "border-color .15s, box-shadow .15s, transform .15s",
                      "&:hover": { borderColor: C.accent, boxShadow: "0 4px 14px -6px rgba(109,35,35,.3)", transform: "translateY(-1px)" },
                    }}>
                    <Box sx={{ width: 36, height: 36, borderRadius: "50%", bgcolor: C.faint, border: `1px solid ${C.border}`, color: C.accent, fontSize: "0.7rem", fontWeight: 800, display: "grid", placeItems: "center" }}>
                      {initialsOf(p.name)}
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: "0.8rem", fontWeight: 700, fontFamily: C.poppins, color: C.text, lineHeight: 1.2 }}>{p.name}</Typography>
                      <Box sx={{ display: "flex", gap: "5px", alignItems: "center", mt: 0.5, flexWrap: "wrap" }}>
                        <Box component="span" sx={{ fontSize: "0.66rem", color: C.faintText, fontWeight: 600 }}>#{p.no}</Box>
                        {p.dept && (
                          <Box component="span" sx={{ fontSize: "0.6rem", fontWeight: 700, borderRadius: 99, px: 1, py: "1px", border: `1px solid ${C.border}`, color: C.accent, bgcolor: C.faint }}>{p.dept}</Box>
                        )}
                        {p.cat?.typeName && (
                          <Box component="span" sx={{ fontSize: "0.6rem", fontWeight: 700, borderRadius: 99, px: 1, py: "1px", border: `1px solid ${C.border}`, color: "#333", bgcolor: "#fff", display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                            <Box component="i" sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: p.cat.colorHex || "#757575" }} />
                            {p.cat.typeName}
                          </Box>
                        )}
                      </Box>
                    </Box>
                    <Box sx={{ textAlign: "right" }}>
                      {p.r ? (
                        <>
                          <Box component="span" sx={{ display: "inline-flex", fontSize: "0.64rem", fontWeight: 800, borderRadius: 99, px: 1.25, py: "3px", border: `1px solid ${C.okBd}`, color: C.ok, bgcolor: C.okBg }}>✓ Saved</Box>
                          <Box sx={{ fontSize: "0.6rem", color: C.muted, fontWeight: 600, mt: 0.6, whiteSpace: "nowrap" }}>
                            <Box component="span" sx={{ color: "#e65100" }}>Late {p.r.late}</Box>
                            {" · "}
                            <Box component="span" sx={{ color: "#b71c1c" }}>Abs {p.r.absent}d</Box>
                            {" · "}
                            <Box component="span" sx={{ color: "#92400e" }}>OT {p.r.ot.toFixed(1)}h</Box>
                          </Box>
                        </>
                      ) : (
                        <>
                          <Box component="span" sx={{ display: "inline-flex", fontSize: "0.64rem", fontWeight: 800, borderRadius: 99, px: 1.25, py: "3px", border: `1px solid ${C.missBd}`, color: C.miss, bgcolor: C.missBg }}>● Not saved</Box>
                          <Box sx={{ fontSize: "0.6rem", color: C.muted, fontWeight: 600, mt: 0.6 }}>No summary yet</Box>
                        </>
                      )}
                    </Box>
                  </Box>
                );
              })
            )}
          </Box>
        </Box>

        <Box sx={{ px: 1.5, py: 0.9, borderTop: `1px solid ${C.divider}`, bgcolor: "#fff", fontSize: "0.68rem", color: C.muted, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
          <Box component="span" sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            {rows.length ? `${pageStart + 1}–${pageStart + pagedRows.length} of ${rows.length}` : "0 shown"}
          </Box>
          {pageCount > 1 ? (
            <Pagination
              count={pageCount}
              page={safePage}
              onChange={(_, p) => goToPage(p)}
              size="small"
              siblingCount={0}
              boundaryCount={1}
              sx={{
                "& .MuiPaginationItem-root": { fontSize: "0.7rem", fontWeight: 600, color: C.muted, minWidth: 26, height: 26 },
                "& .MuiPaginationItem-root.Mui-selected": { bgcolor: C.accent, color: "#fff", "&:hover": { bgcolor: C.accentDark } },
              }}
            />
          ) : (
            <span>Click a name to load</span>
          )}
        </Box>
      </Drawer>
    </>
  );
}

// Memoized: Earnings Management re-renders often; skip this unless its props change.
export const SummaryStatusDrawer = React.memo(SummaryStatusDrawerInner);
export default SummaryStatusDrawer;
