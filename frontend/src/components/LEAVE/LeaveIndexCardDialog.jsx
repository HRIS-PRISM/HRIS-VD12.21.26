import API_BASE_URL from "../../apiConfig";
import React, { useState, useMemo, useEffect } from "react";
import axios from "axios";
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, Typography,
  ToggleButton, ToggleButtonGroup, Select, MenuItem, FormControl, InputLabel,
  Checkbox, FormControlLabel, Alert, CircularProgress,
} from "@mui/material";
import { FileDownloadOutlined as DownloadIcon } from "@mui/icons-material";
import { latestPeriodsByKey } from "./leaveAssignmentBalanceUtils";
import { resolveCardRange, buildIndexCardBlocks, generateIndexCardPdf } from "../../utils/leaveIndexCardPdf";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ACCENT = "#6d2323";

/**
 * Download the index card (PDF) of ONE leave type for one employee: every credit added or
 * deducted, with the balance after each line. Pick a month, a year, or everything.
 */
const LeaveIndexCardDialog = ({ open, onClose, employeeNumber, employeeName, employeeCategory, employeeDepartment, leaveCode, leaveName, periods = [], unit = "days" }) => {
  const now = new Date();
  const [scope, setScope] = useState("all");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [includeVoided, setIncludeVoided] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { if (open) setError(""); }, [open]);

  const years = useMemo(() => {
    const set = new Set([now.getFullYear()]);
    periods.forEach((p) => { const y = parseInt(p.period_year, 10); if (y) set.add(y); });
    return [...set].sort((a, b) => b - a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periods]);

  const download = async () => {
    setBusy(true); setError("");
    try {
      const token = localStorage.getItem("token");
      const unique = latestPeriodsByKey(periods);
      const histories = await Promise.all(unique.map((p) =>
        axios.get(`${API_BASE_URL}/leaveRoute/leave_assignment/period-history`, {
          headers: { Authorization: `Bearer ${token}` },
          params: {
            employeeNumber,
            leave_code: leaveCode,
            period_year: p.period_year,
            period_semester: p.period_semester ?? p.period_month,
          },
        }).then((r) => ({ ...r.data, period_year: p.period_year, period_semester: p.period_semester ?? p.period_month }))));
      const range = resolveCardRange({ scope, year, month });
      const blocks = buildIndexCardBlocks(histories, range, { includeVoided });
      generateIndexCardPdf({
        employeeName, employeeNumber, employeeCategory, employeeDepartment, leaveCode, leaveName, unit,
        rangeLabel: range.label, blocks,
      });
      onClose();
    } catch (e) {
      setError(e?.response?.data?.error || e?.message || "Could not build the index card.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontFamily: "'Poppins', sans-serif", fontSize: "1rem", fontWeight: 600 }}>
        Download index card
        <Typography sx={{ fontSize: "0.75rem", color: "#6b6b6b", fontFamily: "'Poppins', sans-serif" }}>
          {leaveCode}{leaveName ? ` — ${leaveName}` : ""} · {employeeName}
        </Typography>
      </DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2, pt: 1 }}>
        <Typography sx={{ fontSize: "0.78rem", color: "#6b6b6b", fontFamily: "'Poppins', sans-serif" }}>
          Lists every credit added and deducted, in order, with the balance after each line.
        </Typography>
        <ToggleButtonGroup
          value={scope} exclusive size="small" fullWidth
          onChange={(_, v) => v && setScope(v)}
        >
          <ToggleButton value="month" sx={{ textTransform: "none" }}>Month</ToggleButton>
          <ToggleButton value="year" sx={{ textTransform: "none" }}>Year</ToggleButton>
          <ToggleButton value="all" sx={{ textTransform: "none" }}>All</ToggleButton>
        </ToggleButtonGroup>
        {scope !== "all" && (
          <Box sx={{ display: "flex", gap: 1.5 }}>
            {scope === "month" && (
              <FormControl size="small" fullWidth>
                <InputLabel>Month</InputLabel>
                <Select label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
                  {MONTHS.map((m, i) => <MenuItem key={m} value={i + 1}>{m}</MenuItem>)}
                </Select>
              </FormControl>
            )}
            <FormControl size="small" fullWidth>
              <InputLabel>Year</InputLabel>
              <Select label="Year" value={year} onChange={(e) => setYear(e.target.value)}>
                {years.map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
              </Select>
            </FormControl>
          </Box>
        )}
        <FormControlLabel
          control={<Checkbox size="small" checked={includeVoided} onChange={(e) => setIncludeVoided(e.target.checked)} sx={{ color: ACCENT, "&.Mui-checked": { color: ACCENT } }} />}
          label={<Typography sx={{ fontSize: "0.8rem", fontFamily: "'Poppins', sans-serif" }}>Include voided entries (audit, not counted)</Typography>}
        />
        <Typography sx={{ fontSize: "0.72rem", color: "#a0a0a0", fontFamily: "'Poppins', sans-serif" }}>
          Amounts follow the Days / Hours switch ({unit}).
        </Typography>
        {error && <Alert severity="error">{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy} sx={{ textTransform: "none", color: "#6b6b6b" }}>Cancel</Button>
        <Button
          onClick={download} disabled={busy} variant="contained"
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <DownloadIcon />}
          sx={{ textTransform: "none", bgcolor: ACCENT, "&:hover": { bgcolor: "#5a1d1d" } }}
        >
          {busy ? "Preparing…" : "Download PDF"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default LeaveIndexCardDialog;
