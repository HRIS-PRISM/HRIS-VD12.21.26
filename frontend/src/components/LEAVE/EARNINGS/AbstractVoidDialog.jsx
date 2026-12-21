import React, { useEffect, useState } from "react";
import axios from "axios";
import { Dialog, Box, Typography, IconButton, Checkbox, FormControlLabel, Button, CircularProgress, Alert, TextField } from "@mui/material";
import { Close, Block as BlockIcon, WarningAmber as WarningIcon, CheckCircleOutline as KeepIcon } from "@mui/icons-material";
import API_BASE_URL from "../../../apiConfig";

const T = {
  text: "#1a1a1a",
  muted: "#666",
  divider: "rgba(0,0,0,0.08)",
  font: "'Poppins', sans-serif",
};

const LEAVE_NAMES = { VL: "Vacation Leave", SL: "Sick Leave", SC: "Service Credit", CTO: "Compensatory Time Off" };
const nameFor = (code) => LEAVE_NAMES[code] || code;
const isScCto = (code) => code === "SC" || code === "CTO";
const fmtDays = (n) => `${Number(n).toFixed(3)} ${Math.abs(Number(n) - 1) < 1e-9 ? "day" : "days"}`;
const fmtHours = (n) => `${Number(n).toFixed(3)} h`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NO_PREVIEW = { loading: false, error: "", salary: [], borrows: [], locked: [] };

const SectionTitle = ({ children }) => (
  <Typography sx={{ fontSize: "0.82rem", fontWeight: 600, color: T.text, fontFamily: T.font, mb: 0.75 }}>{children}</Typography>
);

// One line of the "will be removed" table: what it is on the left, how much on the right
const RemovedRow = ({ label, value, children }) => (
  <Box sx={{ px: 1.5, py: 1, "&:not(:last-of-type)": { borderBottom: `1px solid ${T.divider}` } }}>
    <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 2 }}>
      <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.font, lineHeight: 1.4 }}>{label}</Typography>
      <Typography sx={{ fontSize: "0.8rem", fontWeight: 600, color: T.text, fontFamily: T.font, lineHeight: 1.4, flexShrink: 0, textAlign: "right" }}>{value}</Typography>
    </Box>
    {children && <Box sx={{ mt: 0.25, fontSize: "0.74rem", color: T.muted, fontFamily: T.font, lineHeight: 1.5 }}>{children}</Box>}
  </Box>
);

const KeptItem = ({ children }) => (
  <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", py: 0.375 }}>
    <KeepIcon aria-hidden="true" sx={{ fontSize: 15, mt: "2px", color: "#2e7d32", flexShrink: 0 }} />
    <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.font, lineHeight: 1.45 }}>{children}</Typography>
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

  const salaryValue = preview.loading
    ? "Checking…"
    : preview.error
      ? "Could not check"
      : preview.salary.length
        ? fmtDays(salaryDays)
        : "None";
  const borrowValue = preview.loading
    ? "Checking…"
    : preview.borrows.length
      ? `${fmtHours(borrowHours)} unsettled`
      : "None";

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

      <Box sx={{ px: 3, py: 2.5, overflowY: "auto" }}>
        <Alert
          severity="warning"
          icon={<WarningIcon fontSize="small" />}
          sx={{ borderRadius: "8px", py: 0.25, alignItems: "center" }}
        >
          <Typography sx={{ fontSize: "0.8rem", fontWeight: 500, fontFamily: T.font }}>
            This action cannot be undone. Please review before continuing.
          </Typography>
        </Alert>

        {blockedByPayroll && (
          <Alert severity="error" sx={{ mt: 1.25, borderRadius: "8px", fontSize: "0.76rem", fontFamily: T.font }}>
            Cannot void: {preview.locked.join(", ")} is already in Payroll Processing, with a salary deduction in it. Remove it there first.
          </Alert>
        )}

        {!salaryOnly && (
          <Box sx={{ mt: 2.5 }}>
            <SectionTitle>Balance to void</SectionTitle>
            {codes.length === 0 ? (
              <Typography sx={{ fontSize: "0.8rem", color: T.muted, fontFamily: T.font }}>No leave, SC or CTO deductions to void for this row.</Typography>
            ) : (
              <Box sx={{ display: "flex", columnGap: 2, flexWrap: "wrap" }}>
                {codes.map((c) => (
                  <FormControlLabel
                    key={c}
                    control={<Checkbox size="small" checked={selected.includes(c)} onChange={() => toggle(c)} disabled={busy} sx={{ "&.Mui-checked": { color: "#c62828" } }} />}
                    label={<Typography sx={{ fontSize: "0.8rem", fontFamily: T.font }}>{nameFor(c)} ({c})</Typography>}
                  />
                ))}
              </Box>
            )}
          </Box>
        )}

        <Box sx={{ mt: 2.5 }}>
          <SectionTitle>{salaryOnly ? "What will be removed" : `What will be removed for ${target.year}`}</SectionTitle>
          <Box sx={{ border: `1px solid ${T.divider}`, borderRadius: "8px" }}>
            {!salaryOnly && <RemovedRow label="Absence, tardiness and half-day deductions" value="All" />}
            {!salaryOnly && <RemovedRow label="Earnings (pending and approved)" value="All" />}
            <RemovedRow label="Salary deductions" value={salaryValue}>
              {preview.error && !preview.loading && "These will still be removed."}
              {!preview.loading && !preview.error && preview.salary.length > 0 && (
                <>
                  {preview.salary.map((r) => (
                    <Box key={r.id}>{r.monthName} — {r.kind}: {fmtDays(r.days)}</Box>
                  ))}
                  <Box>Taken off payroll once voided.</Box>
                </>
              )}
            </RemovedRow>
            {!salaryOnly && (
              <RemovedRow label="Pending credits settlement" value={borrowValue}>
                {!preview.loading && preview.borrows.length > 0 && (
                  <>
                    {[...new Set(preview.borrows.map((b) => b.leave_code))].join(", ")}: {preview.borrows.length} {preview.borrows.length === 1 ? "entry" : "entries"}. Repayments are given back and the absences and tardiness they covered are removed.
                  </>
                )}
              </RemovedRow>
            )}
          </Box>
        </Box>

        <Box sx={{ mt: 2.5 }}>
          <SectionTitle>What will not change</SectionTitle>
          {!salaryOnly && selectedLeave.length > 0 && <KeptItem>Assigned leave credits, approved leave requests and commutations</KeptItem>}
          {!salaryOnly && selectedScCto.length > 0 && <KeptItem>SC / CTO credits given in Assignment Management</KeptItem>}
          {!salaryOnly && <KeptItem>{unselected.length ? `Balances you did not select (${unselected.join(", ")})` : "All other leave, SC and CTO balances"}</KeptItem>}
          {salaryOnly && <KeptItem>All leave, SC and CTO balances</KeptItem>}
          <KeptItem>Voided entries stay on record in the audit trail and transaction history</KeptItem>
        </Box>

        <Typography sx={{ mt: 1.5, fontSize: "0.76rem", color: T.muted, fontFamily: T.font, lineHeight: 1.5 }}>
          {salaryOnly
            ? "Afterwards, these days can be deducted again from credits, pending credits settlement or salary."
            : "Afterwards, the balance returns to the assigned credits less leave actually taken. Removed absences and tardiness can be deducted again in Earnings Management."}
        </Typography>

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
          placeholder="Why is this being voided?"
          helperText="At least 5 characters. Saved in the audit trail."
          sx={{ mt: 2.5, "& .MuiInputBase-input": { fontSize: "0.8rem", fontFamily: T.font }, "& .MuiFormHelperText-root": { fontFamily: T.font, mx: 0 } }}
        />

        <FormControlLabel
          sx={{ mt: 1, mr: 0, alignItems: "flex-start" }}
          control={<Checkbox size="small" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} disabled={busy || (!salaryOnly && selected.length === 0) || blockedByPayroll} sx={{ pt: 0.25, "&.Mui-checked": { color: "#c62828" } }} />}
          label={
            <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.font, lineHeight: 1.45 }}>
              {salaryOnly
                ? "I understand and want to void this salary deduction."
                : `I understand and want to void ${selectedLabel} for ${target.year}.`}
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
