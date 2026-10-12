import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Box, CircularProgress, IconButton, Typography } from "@mui/material";
import { Fingerprint, ArrowForward, ArrowBackIosNew, ArrowForwardIos } from "@mui/icons-material";
import axios from "axios";
import API_BASE_URL from "../apiConfig";
import { getAuthHeaders } from "../utils/auth";
import AttendanceBranchSource from "./ATTENDANCE/AttendanceBranchSource";

/**
 * Home card: the employee's recent biometric punches — time, status and branch —
 * from the same source as the "State" page (AttendanceUserState).
 */

const T = {
  accent: "#6d2323",
  accentFaint: "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.18)",
  text: "#1a1a1a",
  muted: "#6b6b6b",
  faint: "#a0a0a0",
  divider: "rgba(0,0,0,0.07)",
};

// Same labels / colours as AttendanceState / AttendanceUserState
const STATE_LABELS = { 1: "Time IN", 2: "Break OUT", 3: "Break IN", 4: "Time OUT" };
const stateColor = (s) => (s === 1 || s === 4 ? "#4caf50" : s === 2 || s === 3 ? "#ff9800" : "#f44336");

/** "MM/DD/YYYY" (attendance records) → "YYYY-MM-DD". */
const isoFromRecord = (raw) => {
  const [m, d, y] = String(raw || "").split("/");
  return m && d && y ? `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}` : "";
};
const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
const fmtTime = (t) => {
  const m = String(t || "").match(/^(\d{1,2}):(\d{2})/);
  if (!m) return t || "—";
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? "PM" : "AM"}`;
};

export default function TimeLogsCard({ employeeNumber }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState([]);
  const [cursor, setCursor] = useState(() => new Date());
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const monthLabel = new Date(year, month, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  useEffect(() => {
    const emp = String(employeeNumber || "").trim();
    if (!emp) return undefined;
    let cancelled = false;
    const start = new Date(year, month, 1);
    const end = new Date(year, month + 1, 0);
    // Widen a day each side like the State page, then keep the period's days.
    const from = new Date(start); from.setDate(from.getDate() - 1);
    const to = new Date(end); to.setDate(to.getDate() + 1);
    setLoading(true);
    axios
      .post(`${API_BASE_URL}/attendance/api/attendance`, { personID: emp, startDate: ymd(from), endDate: ymd(to) }, getAuthHeaders())
      .then((res) => {
        if (cancelled) return;
        const lo = ymd(start);
        const hi = ymd(end);
        setRecords(
          (Array.isArray(res.data) ? res.data : [])
            .map((r) => ({ ...r, _iso: isoFromRecord(r.Date) }))
            .filter((r) => r._iso && r._iso >= lo && r._iso <= hi),
        );
      })
      .catch(() => !cancelled && setRecords([]))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [employeeNumber, year, month]);

  // Newest day first; punches within a day newest first.
  const days = useMemo(() => {
    const byDay = new Map();
    records.forEach((r) => {
      if (!byDay.has(r._iso)) byDay.set(r._iso, []);
      byDay.get(r._iso).push(r);
    });
    return [...byDay.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([iso, list]) => [iso, list.sort((a, b) => String(b.Time || "").localeCompare(String(a.Time || "")))]);
  }, [records]);

  const todayIso = ymd(new Date());

  return (
    <Box sx={{
      display: "flex", flexDirection: "column", height: "100%", minHeight: 0, width: "100%",
      bgcolor: "#fff", borderRadius: "16px",
      boxShadow: "0 1px 2px rgba(15,23,42,0.04), 0 4px 12px rgba(15,23,42,0.06), 0 14px 28px rgba(15,23,42,0.07)",
      overflow: "hidden",
    }}>
      {/* Header — same as the other Home cards */}
      <Box sx={{ px: 1.75, py: 1.1, display: "flex", alignItems: "center", gap: 1, borderBottom: `1px solid ${T.divider}`, flexShrink: 0, minHeight: 44 }}>
        <Box sx={{ width: 26, height: 26, borderRadius: "8px", bgcolor: T.accentFaint, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Fingerprint sx={{ fontSize: 15, color: T.accent }} />
        </Box>
        <Typography sx={{ fontSize: "0.82rem", fontWeight: 700, color: T.text, lineHeight: 1, letterSpacing: "-0.01em" }}>
          Time Logs
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          {[-1, 1].map((dir) => (
            <IconButton
              key={dir}
              size="small"
              onClick={() => setCursor(new Date(year, month + dir, 1))}
              aria-label={dir < 0 ? "Previous month" : "Next month"}
              sx={{
                order: dir < 0 ? 0 : 2,
                width: 24, height: 24, borderRadius: "6px",
                border: `1px solid ${T.accentBorder}`, color: T.accent,
                "&:hover": { bgcolor: T.accentFaint },
              }}
            >
              {dir < 0 ? <ArrowBackIosNew sx={{ fontSize: 11 }} /> : <ArrowForwardIos sx={{ fontSize: 11 }} />}
            </IconButton>
          ))}
          <Typography sx={{ order: 1, fontSize: "0.74rem", fontWeight: 800, color: T.accent, minWidth: 96, textAlign: "center" }}>
            {monthLabel}
          </Typography>
        </Box>
        <Box
          component="button"
          type="button"
          onClick={() => navigate("/attendance-user-state")}
          sx={{
            display: "inline-flex", alignItems: "center", gap: 0.4,
            border: 0, bgcolor: "transparent", cursor: "pointer", p: 0.5,
            fontFamily: (t) => t.typography.fontFamily, fontSize: "0.7rem", fontWeight: 700, color: T.accent,
            "&:hover": { textDecoration: "underline" },
          }}
        >
          View all <ArrowForward sx={{ fontSize: 13 }} />
        </Box>
      </Box>

      {/* Body */}
      <Box sx={{
        position: "relative", flex: 1, minHeight: 0, overflowY: "auto", px: 1.75, py: 1,
        "&::-webkit-scrollbar": { width: 4 },
        "&::-webkit-scrollbar-thumb": { bgcolor: "rgba(109,35,35,0.25)", borderRadius: 2 },
      }}>
        {loading ? (
          <Box sx={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 1 }}>
            <CircularProgress size={16} sx={{ color: T.accent }} />
            <Typography sx={{ fontSize: "0.74rem", color: T.muted }}>Loading time logs…</Typography>
          </Box>
        ) : days.length === 0 ? (
          // Same empty-state look as the other Home cards (icon, short text, corner watermark).
          <Box sx={{ position: "relative", overflow: "hidden", height: "100%", minHeight: 120, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", gap: 1 }}>
            <Fingerprint sx={{ fontSize: 48, color: "rgba(0,0,0,0.14)" }} />
            <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontWeight: 600 }}>No punches in {monthLabel}.</Typography>
            <Fingerprint sx={{ position: "absolute", right: -8, bottom: -12, fontSize: 96, color: "rgba(109,35,35,0.04)", pointerEvents: "none" }} />
          </Box>
        ) : (
          days.map(([iso, list]) => (
            <Box key={iso} sx={{ mb: 1.25 }}>
              <Typography sx={{ fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: iso === todayIso ? T.accent : T.faint, mb: 0.5 }}>
                {iso === todayIso ? "Today · " : ""}
                {new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
              </Typography>
              {list.map((r, i) => {
                const st = Number(r.AttendanceState) || 0;
                const color = stateColor(st);
                return (
                  <Box key={`${iso}-${r.Time}-${i}`} sx={{
                    display: "grid", gridTemplateColumns: "76px 92px minmax(0, 1fr)", alignItems: "center", gap: 1,
                    py: 0.6, borderBottom: i === list.length - 1 ? "none" : `1px solid ${T.divider}`,
                  }}>
                    {/* Time */}
                    <Typography sx={{ fontSize: "0.8rem", fontWeight: 800, color: T.text, whiteSpace: "nowrap" }}>
                      {fmtTime(r.Time)}
                    </Typography>
                    {/* Status */}
                    <Box component="span" sx={{
                      justifySelf: "start", px: 1, py: 0.25, borderRadius: 999,
                      fontSize: "0.64rem", fontWeight: 700, whiteSpace: "nowrap",
                      color, bgcolor: `${color}1f`,
                    }}>
                      {STATE_LABELS[st] || "Uncategorized"}
                    </Box>
                    {/* Branch (device) — same pill as the State page */}
                    <Box sx={{ minWidth: 0 }}>
                      <AttendanceBranchSource record={r} />
                    </Box>
                  </Box>
                );
              })}
            </Box>
          ))
        )}
      </Box>
    </Box>
  );
}
