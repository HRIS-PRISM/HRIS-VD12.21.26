import React, { useEffect, useState } from "react";
import axios from "axios";
import { Dialog, Box, Typography, IconButton, Checkbox, FormControlLabel, Button, CircularProgress, Alert, TextField } from "@mui/material";
import { Close, Block as BlockIcon, WarningAmber as WarningIcon } from "@mui/icons-material";
import API_BASE_URL from "../../../apiConfig";

const T = {
  text: "#1a1a1a",
  muted: "#666",
  faint: "#888",
  divider: "rgba(0,0,0,0.08)",
  accent: "#6d2323",
  accentFaint: "rgba(109,35,35,0.05)",
  accentBorder: "rgba(109,35,35,0.14)",
  font: "'Poppins', sans-serif",
};

const LEAVE_NAMES = { VL: "Vacation Leave", SL: "Sick Leave", SC: "Service Credit", CTO: "Compensatory Time Off" };
const nameFor = (code) => LEAVE_NAMES[code] || code;
const isScCto = (code) => code === "SC" || code === "CTO";
const fmtDays = (n) => `${Number(n).toFixed(3)} ${Math.abs(Number(n) - 1) < 1e-9 ? "day" : "days"}`;
const fmtHours = (n) => `${Number(n).toFixed(3)} h`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NO_PREVIEW = { loading: false, error: "", salary: [], borrows: [], locked: [] };

const Item = ({ tone, children }) => (
  <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", py: 0.5 }}>
    <Box component="span" aria-hidden="true" sx={{ mt: "6px", width: 6, height: 6, borderRadius: "50%", flexShrink: 0, bgcolor: tone === "undo" ? "#c62828" : "#2e7d32" }} />
    <Typography component="div" sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.font, lineHeight: 1.45 }}>{children}</Typography>
  </Box>
);

/**
 * Void from the Abstract — rolls back the year's attendance deductions and earnings for each
 * selected balance, and with them the salary deductions (shortfall) and the borrowed credits:
 *   · leave types → POST /leaveRoute/leave_assignment/void-rollback (same as Leave Assignment → Void)
 *   · SC / CTO    → POST /api/earnings/sc-cto/void-rollback
 * A warning lists everything that will be rolled back (with this employee's real counts from
 * GET /api/leave-salary-shortfall/rollback-preview) before the confirm checkbox can be ticked.
 * Assigned credits stay. Every selection needs a reason, which goes into the audit trail and the
 * transaction history.
 *
 * @param {{ employeeNumber, name, year, leaveCodes: string[], scCtoCodes?: string[] }} target
 */
export default function AbstractVoidDialog({ open, target, onClose, onDone }) {
  const [selected, setSelected] = useState([]);
  const [agreed, setAgreed] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(NO_PREVIEW);

  useEffect(() => {
    if (!open || !target) return;
    setSelected([...(target.leaveCodes || []), ...(target.scCtoCodes || [])]);
    setAgreed(false);
    setReason("");
    setError("");
  }, [open, target]);

  // What the rollback will also take back: salary deductions and borrowed credits of the selection
  const selectedKey = selected.join(",");
  // A row with no leave / SC / CTO credits behind it, only a deduction charged to salary
  const salaryOnly =
    Boolean(target) &&
    (target.leaveCodes || []).length === 0 &&
    (target.scCtoCodes || []).length === 0 &&
    (target.salaryIds || []).length > 0;
  const salaryIdsKey = (target?.salaryIds || []).join(",");
  useEffect(() => {
    if (!open || !target || (!salaryOnly && !selectedKey)) { setPreview(NO_PREVIEW); return undefined; }
    let cancelled = false;
    setPreview({ ...NO_PREVIEW, loading: true });
    const request = salaryOnly
      ? axios.get(`${API_BASE_URL}/api/leave-salary-shortfall/void-preview`, {
          headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
          params: { employeeNumber: target.employeeNumber, ids: salaryIdsKey },
        })
      : axios.get(`${API_BASE_URL}/api/leave-salary-shortfall/rollback-preview`, {
          headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
          params: { employeeNumber: target.employeeNumber, year: target.year, types: selectedKey },
        });
    request
      .then((r) => {
        if (cancelled) return;
        setPreview({
          loading: false,
          error: "",
          salary: r.data?.salaryDeductions || [],
          borrows: r.data?.borrows || [],
          locked: r.data?.lockedMonths || [],
        });
      })
      .catch((e) => {
        if (cancelled) return;
        setPreview({ ...NO_PREVIEW, error: e?.response?.data?.error || e.message || "Could not check." });
      });
    return () => { cancelled = true; };
  }, [open, target, selectedKey, salaryOnly, salaryIdsKey]);

  if (!target) return null;
  const codes = [...(target.leaveCodes || []), ...(target.scCtoCodes || [])];
  const selectedLabel = selected.map((c) => `${nameFor(c)} (${c})`).join(" and ") || "the selected balance";
  const toggle = (c) => setSelected((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  const selectedLeave = selected.filter((c) => !isScCto(c));
  const selectedScCto = selected.filter(isScCto);
  const unselected = codes.filter((c) => !selected.includes(c));
  const blockedByPayroll = preview.locked.length > 0;
  // A reason that means something: at least 5 characters (the server enforces it too)
  const canConfirm =
    agreed && !busy && (salaryOnly || selected.length > 0) && reason.trim().length >= 5 && !preview.loading && !blockedByPayroll;

  const salaryDays = preview.salary.reduce((s, r) => s + Number(r.days || 0), 0);
  const borrowHours = preview.borrows.reduce((s, b) => s + Number(b.outstanding_hours || 0), 0);

  const handleConfirm = async () => {
    setBusy(true);
    setError("");
    const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
    const done = [];
    try {
      if (salaryOnly) {
        await axios.post(
          `${API_BASE_URL}/api/leave-salary-shortfall/void`,
          { employeeNumber: target.employeeNumber, ids: target.salaryIds, reason: reason.trim() },
          { headers },
        );
        onDone?.(["SALARY"]);
        onClose();
        return;
      }
      for (const code of selected) {
        if (isScCto(code)) {
          await axios.post(
            `${API_BASE_URL}/api/earnings/sc-cto/void-rollback`,
            { employeeNumber: target.employeeNumber, type: code, year: target.year, reason: reason.trim() },
            { headers },
          );
        } else {
          await axios.post(
            `${API_BASE_URL}/leaveRoute/leave_assignment/void-rollback`,
            { employeeNumber: target.employeeNumber, leave_code: code, year: target.year, reason: reason.trim() },
            { headers },
          );
        }
        done.push(code);
      }
      onDone?.(done);
      onClose();
    } catch (e) {
      setError(
        `${done.length ? `Voided ${done.join(", ")}. ` : ""}Could not void ${selected.filter((c) => !done.includes(c)).join(", ")}: ${e?.response?.data?.error || e.message}`,
      );
      if (done.length) onDone?.(done);
    } finally {
      setBusy(false);
    }
  };

  const sectionLabelSx = { fontSize: "0.62rem", fontWeight: 600, color: T.faint, textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: T.font };

  return (
    <Dialog open={open} onClose={() => !busy && onClose()} maxWidth={false} PaperProps={{ sx: { width: "100%", maxWidth: 540, maxHeight: "94vh", borderRadius: "10px", overflow: "hidden", fontFamily: T.font } }}>
      <Box sx={{ px: 3, py: 2, display: "flex", alignItems: "center", gap: 1.5, borderBottom: `1px solid ${T.divider}`, bgcolor: "#fafbfc", flexShrink: 0 }}>
        <Box sx={{ width: 36, height: 36, borderRadius: "8px", bgcolor: "rgba(198,40,40,0.08)", border: "1px solid rgba(198,40,40,0.25)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <BlockIcon sx={{ fontSize: 18, color: "#c62828" }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: "0.95rem", color: T.text, fontFamily: T.font, lineHeight: 1.25 }}>{salaryOnly ? "Void salary deduction" : "Void & roll back"}</Typography>
          <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontFamily: T.font }}>
            {target.name} · {target.employeeNumber} · {salaryOnly && target.salaryMonth ? `${MONTHS[target.salaryMonth - 1] || target.salaryMonth} ` : ""}{target.year}
          </Typography>
        </Box>
        <IconButton onClick={onClose} disabled={busy} size="small" aria-label="Close" sx={{ color: T.muted, border: `1px solid ${T.divider}`, borderRadius: "6px" }}>
          <Close sx={{ fontSize: 16 }} />
        </IconButton>
      </Box>

      <Box sx={{ px: 3, py: 2.25, overflowY: "auto" }}>
        {!salaryOnly && <Typography sx={{ ...sectionLabelSx, mb: 0.5 }}>Balances to void</Typography>}
        {salaryOnly ? null : codes.length === 0 ? (
          <Typography sx={{ fontSize: "0.8rem", color: T.muted, fontFamily: T.font }}>No leave, SC or CTO deductions to void for this row.</Typography>
        ) : (
          <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap", mb: 1 }}>
            {codes.map((c) => (
              <FormControlLabel
                key={c}
                control={<Checkbox size="small" checked={selected.includes(c)} onChange={() => toggle(c)} disabled={busy} sx={{ "&.Mui-checked": { color: "#c62828" } }} />}
                label={<Typography sx={{ fontSize: "0.8rem", fontFamily: T.font }}>{nameFor(c)} ({c})</Typography>}
              />
            ))}
          </Box>
        )}

        <Alert
          severity="warning"
          icon={<WarningIcon fontSize="small" />}
          sx={{ mt: 1.25, borderRadius: "8px", fontFamily: T.font, "& .MuiAlert-message": { width: "100%" } }}
        >
          <Typography sx={{ fontSize: "0.82rem", fontWeight: 600, fontFamily: T.font, mb: 0.5 }}>
            {salaryOnly
              ? "Warning: this salary deduction is rolled back and taken off payroll. This cannot be undone."
              : `Warning: everything below is rolled back for ${target.year}. This cannot be undone.`}
          </Typography>
          {!salaryOnly && <Item tone="undo">All absence, tardiness and half-day deductions charged to the selected balance in {target.year}</Item>}
          {!salaryOnly && <Item tone="undo">All earnings of the selected balance for {target.year} (pending and approved)</Item>}
          <Item tone="undo">
            {preview.loading ? (
              <>Salary deductions (shortfall) charged to {target.year}: checking…</>
            ) : preview.error ? (
              <>Salary deductions (shortfall) charged to {target.year}: could not be checked here, but they are still rolled back.</>
            ) : preview.salary.length ? (
              <>
                <b>Salary deductions (shortfall) charged to {target.year}: {preview.salary.length} ({fmtDays(salaryDays)})</b>. Each is marked voided and taken off payroll.
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.25 }}>
                  {preview.salary.map((r) => (
                    <Typography key={r.id} component="li" sx={{ fontSize: "0.74rem", color: T.muted, fontFamily: T.font, lineHeight: 1.5 }}>
                      {r.monthName} — {r.kind}: {fmtDays(r.days)}
                    </Typography>
                  ))}
                </Box>
              </>
            ) : (
              <>Salary deductions (shortfall): none recorded for {target.year}</>
            )}
          </Item>
          {salaryOnly && (
            <Item tone="keep">The days become uncovered again, so they can be deducted again from credits, pending credits settlement or salary</Item>
          )}
          {!salaryOnly && <Item tone="undo">
            {preview.loading ? (
              <>Pending credits settlement of the selected balances: checking…</>
            ) : preview.borrows.length ? (
              <>
                <b>Pending credits settlement ({[...new Set(preview.borrows.map((b) => b.leave_code))].join(", ")}): {preview.borrows.length} {preview.borrows.length === 1 ? "entry" : "entries"}, {fmtHours(borrowHours)} unsettled</b>.
                Repayments are given back and the absences and tardiness they covered are removed.
              </>
            ) : (
              <>Pending credits settlement: none for the selected balances in {target.year}</>
            )}
          </Item>}
        </Alert>

        {blockedByPayroll && (
          <Alert severity="error" sx={{ mt: 1.25, borderRadius: "8px", fontSize: "0.76rem", fontFamily: T.font }}>
            Cannot void: {preview.locked.join(", ")} is already in Payroll Processing, with a salary deduction in it. Remove it there first.
          </Alert>
        )}

        <Typography sx={{ ...sectionLabelSx, mt: 1.5, mb: 0.5 }}>Stays</Typography>
        {!salaryOnly && selectedLeave.length > 0 && <Item tone="keep">The assigned leave credits, approved leave requests and commutations</Item>}
        {!salaryOnly && selectedScCto.length > 0 && <Item tone="keep">SC / CTO credits given in Assignment Management</Item>}
        {!salaryOnly && <Item tone="keep">{unselected.length ? `Balances you did not select (${unselected.join(", ")})` : "Every other leave, SC and CTO balance"}</Item>}
        {salaryOnly && <Item tone="keep">Every leave, SC and CTO balance: no credits are touched</Item>}
        <Item tone="keep">The records themselves: voided entries stay on record, and everything is written to the audit trail and the employee's transaction history</Item>

        <Box sx={{ mt: 1.5, p: 1.25, borderRadius: "8px", bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
          <Typography sx={{ fontSize: "0.74rem", color: T.muted, fontFamily: T.font, lineHeight: 1.45 }}>
            The balance returns to what was assigned, less what was actually taken. The rolled-back absences and tardiness can be deducted again in Earnings Management, from credits, pending credits settlement or salary.
          </Typography>
        </Box>

        <TextField
          label="Reason"
          required
          fullWidth
          multiline
          minRows={2}
          size="small"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          disabled={busy}
          placeholder="Why are these deductions and earnings being voided?"
          helperText={reason.trim().length < 5 ? "A reason is required (at least 5 characters) — it is saved in the audit trail and the transaction history." : " "}
          sx={{ mt: 1.75, "& .MuiInputBase-input": { fontSize: "0.8rem", fontFamily: T.font } }}
        />

        <FormControlLabel
          sx={{ mt: 0.5, mr: 0, alignItems: "flex-start" }}
          control={<Checkbox size="small" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} disabled={busy || (!salaryOnly && selected.length === 0) || blockedByPayroll} sx={{ pt: 0.25, "&.Mui-checked": { color: "#c62828" } }} />}
          label={
            <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.font, lineHeight: 1.45 }}>
              {salaryOnly
                ? "I understand that this salary deduction will be voided and taken off payroll, and I want to continue."
                : `I understand that all deductions, earnings, salary deductions and pending credits settlements for ${selectedLabel} in ${target.year} will be rolled back, and I want to continue.`}
            </Typography>
          }
        />
        {error && <Alert severity="error" sx={{ mt: 1, fontSize: "0.74rem", py: 0.25 }}>{error}</Alert>}
      </Box>

      <Box sx={{ px: 3, py: 1.5, display: "flex", justifyContent: "flex-end", gap: 1, borderTop: `1px solid ${T.divider}`, bgcolor: "#fafbfc", flexShrink: 0 }}>
        <Button onClick={onClose} disabled={busy} sx={{ textTransform: "none", fontFamily: T.font, fontWeight: 600, fontSize: "0.8rem", color: T.muted }}>Cancel</Button>
        <Button
          variant="contained"
          onClick={handleConfirm}
          disabled={!canConfirm}
          startIcon={busy ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : <BlockIcon sx={{ fontSize: "15px !important" }} />}
          sx={{ textTransform: "none", fontFamily: T.font, fontWeight: 600, fontSize: "0.8rem", bgcolor: "#c62828", boxShadow: "none", borderRadius: "8px", "&:hover": { bgcolor: "#b71c1c", boxShadow: "none" } }}
        >
          {busy ? "Voiding…" : salaryOnly ? "Void salary deduction" : "Void & roll back"}
        </Button>
      </Box>
    </Dialog>
  );
}
