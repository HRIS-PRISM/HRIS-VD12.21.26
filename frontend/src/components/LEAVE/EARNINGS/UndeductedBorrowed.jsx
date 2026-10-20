import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  TextField,
  Typography,
} from "@mui/material";
import {
  BORROW_CODES,
  BORROW_LABEL,
  borrowErrorMessage,
  convertBorrowToLwp,
  fetchBorrowConfig,
  fetchBorrows,
  r3,
  saveBorrowConfig,
  toNum,
  voidBorrow,
  voidBorrowConversion,
} from "./borrowApi";

const T = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  text: "#1a1a1a",
  muted: "#6b6b6b",
  faint: "#9a8d8d",
  line: "rgba(0,0,0,0.09)",
  soft: "#faf6f6",
  warn: "#a8680f",
  warnBg: "#fbefd8",
  warnLine: "#efd39b",
  bad: "#b02a2a",
  badBg: "#f8e1e1",
  ok: "#2b7a4b",
  okBg: "#e4f3ea",
  poppins: "'Poppins', sans-serif",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const periodLabel = (b) => `${MONTHS[(toNum(b.period_month) || 1) - 1]} ${b.period_year}`;
const h3 = (v) => r3(v).toFixed(3);
const ageDays = (iso) => {
  const t = new Date(String(iso).replace(" ", "T"));
  return Number.isNaN(t.getTime()) ? 0 : Math.max(0, Math.floor((Date.now() - t.getTime()) / 86400000));
};

const Chip = ({ on, onClick, children }) => (
  <Box
    component="button"
    type="button"
    aria-pressed={on}
    onClick={onClick}
    sx={{
      all: "unset",
      cursor: "pointer",
      fontFamily: T.poppins,
      fontSize: "0.7rem",
      fontWeight: 600,
      px: 1.25,
      py: 0.4,
      borderRadius: 99,
      border: `1px solid ${on ? T.accent : T.line}`,
      bgcolor: on ? T.accent : "#fff",
      color: on ? "#fff" : T.muted,
      "&:focus-visible": { outline: `2px solid ${T.accent}`, outlineOffset: 2 },
    }}
  >
    {children}
  </Box>
);

const Stat = ({ label, value, sub, tone }) => (
  <Box sx={{ border: `1px solid ${T.line}`, borderTop: `3px solid ${tone}`, borderRadius: "10px", px: 1.5, py: 1.1, minWidth: 0, bgcolor: "#fff" }}>
    <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontFamily: T.poppins }}>{label}</Typography>
    <Typography sx={{ fontSize: "1.45rem", fontWeight: 600, color: tone, fontFamily: T.poppins, lineHeight: 1.2 }}>{value}</Typography>
    {sub ? <Typography sx={{ fontSize: "0.68rem", color: T.faint, fontFamily: T.poppins }}>{sub}</Typography> : null}
  </Box>
);

const Th = ({ children, right }) => (
  <Box component="th" sx={{ textAlign: right ? "right" : "left", fontSize: "0.6rem", letterSpacing: "0.06em", textTransform: "uppercase", color: T.muted, fontFamily: T.poppins, fontWeight: 700, px: 1, py: 0.9, borderBottom: `1px solid ${T.line}`, whiteSpace: "nowrap" }}>
    {children}
  </Box>
);
const Td = ({ children, right, strong, color, colSpan }) => (
  <Box component="td" colSpan={colSpan} sx={{ textAlign: right ? "right" : "left", fontSize: "0.76rem", fontFamily: T.poppins, fontWeight: strong ? 700 : 400, color: color || T.text, px: 1, py: 0.9, borderBottom: `1px solid ${T.line}`, whiteSpace: colSpan ? "normal" : "nowrap", fontVariantNumeric: "tabular-nums" }}>
    {children}
  </Box>
);

const btnSx = { textTransform: "none", fontFamily: T.poppins, fontWeight: 600, fontSize: "0.72rem", borderRadius: "8px" };

/** HR: the borrow limit per credit type (0 or off = borrowing disabled for the type). */
const LimitsDialog = ({ open, onClose, onSaved }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError("");
    fetchBorrowConfig()
      .then((r) => setRows(r.map((c) => ({ code: c.leave_code, max: String(toNum(c.max_hours)), active: !!c.is_active }))))
      .catch((e) => setError(borrowErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [open]);

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      for (const r of rows) await saveBorrowConfig(r.code, { max_hours: toNum(r.max), is_active: r.active });
      onSaved?.();
      onClose();
    } catch (e) {
      setError(borrowErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => !saving && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ fontFamily: T.poppins, fontWeight: 600, fontSize: "1rem" }}>Settlement limits</DialogTitle>
      <DialogContent>
        <Alert severity="warning" sx={{ mb: 1.5, fontSize: "0.72rem", fontFamily: T.poppins }}>
          CSC leave rules treat an absence without credits as leave without pay and do not provide for advance leave. Get written agency approval before turning pending settlement on. A limit of 0, or switching a type off, disables it for that type.
        </Alert>
        {loading ? <CircularProgress size={18} /> : (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
            {rows.map((r, i) => (
              <Box key={r.code} sx={{ display: "flex", alignItems: "center", gap: 1.5, border: `1px solid ${T.line}`, borderRadius: "10px", px: 1.5, py: 1 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: "0.82rem", fontFamily: T.poppins }}>{r.code}</Typography>
                  <Typography sx={{ fontSize: "0.68rem", color: T.faint, fontFamily: T.poppins }}>{BORROW_LABEL[r.code]}</Typography>
                </Box>
                <TextField
                  size="small"
                  type="number"
                  label="Limit (hours)"
                  value={r.max}
                  onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, max: e.target.value } : x)))}
                  inputProps={{ min: 0, max: 1000, step: 1 }}
                  sx={{ width: 140, "& .MuiInputBase-root": { fontFamily: T.poppins, fontSize: "0.8rem" } }}
                />
                <FormControlLabel
                  control={<Checkbox size="small" checked={r.active} onChange={(e) => setRows((p) => p.map((x, j) => (j === i ? { ...x, active: e.target.checked } : x)))} />}
                  label={<Typography sx={{ fontSize: "0.74rem", fontFamily: T.poppins }}>Enabled</Typography>}
                />
              </Box>
            ))}
          </Box>
        )}
        {error ? <Alert severity="error" sx={{ mt: 1.5, fontSize: "0.72rem" }}>{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={saving} sx={btnSx}>Cancel</Button>
        <Button variant="contained" disableElevation onClick={save} disabled={saving || loading} sx={{ ...btnSx, bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}>
          {saving ? "Saving…" : "Save limits"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

/** Convert part or all of an outstanding borrow into leave without pay (a salary deduction for payroll). */
const ConvertDialog = ({ borrow, year, month, onClose, onDone }) => {
  const [hours, setHours] = useState("");
  const [reason, setReason] = useState("");
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (borrow) {
      setHours(String(r3(borrow.outstanding_hours)));
      setReason("");
      setAck(false);
      setError("");
    }
  }, [borrow]);

  if (!borrow) return null;
  const owed = r3(borrow.outstanding_hours);
  const amount = toNum(hours);
  const bad = amount <= 0 || amount > owed + 1e-9 || reason.trim().length < 5;

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const out = await convertBorrowToLwp(borrow.id, { hours: amount, reason: reason.trim(), period_year: year, period_month: month });
      onDone?.(out);
      onClose();
    } catch (e) {
      setError(borrowErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontFamily: T.poppins, fontWeight: 600, fontSize: "1rem" }}>Convert to leave without pay</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Typography sx={{ fontSize: "0.78rem", fontFamily: T.poppins }}>
          <b>{borrow.employee_name || borrow.employee_number}</b> · #{borrow.employee_number} · pending {borrow.leave_code} · owes <b>{h3(owed)} h</b>
        </Typography>
        <TextField
          size="small"
          type="number"
          label="Hours to convert"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          inputProps={{ min: 0, max: owed, step: 0.25 }}
          error={amount > owed + 1e-9}
          helperText={amount > owed + 1e-9 ? `At most ${h3(owed)} h` : `Up to ${h3(owed)} h`}
        />
        <TextField size="small" label="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={2} inputProps={{ maxLength: 500 }} placeholder="e.g. Separation from service" />
        <Alert severity="warning" sx={{ fontSize: "0.72rem", fontFamily: T.poppins }}>
          This becomes a salary deduction in the {MONTHS[month - 1]} {year} payroll and lowers what this employee owes. It cannot be done once that month is in Payroll Processing.
        </Alert>
        <FormControlLabel
          control={<Checkbox size="small" checked={ack} onChange={(e) => setAck(e.target.checked)} />}
          label={<Typography sx={{ fontSize: "0.74rem", fontFamily: T.poppins }}>I confirm this amount will be deducted from salary.</Typography>}
        />
        {error ? <Alert severity="error" sx={{ fontSize: "0.72rem" }}>{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy} sx={btnSx}>Cancel</Button>
        <Button variant="contained" disableElevation onClick={submit} disabled={busy || bad || !ack} sx={{ ...btnSx, bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}>
          {busy ? "Converting…" : "Convert to LWP"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

/** Cancel a borrow (or one conversion) with a reason. */
const ReasonDialog = ({ title, body, confirmLabel, onClose, onConfirm }) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!title) return null;
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm(reason.trim());
      setReason("");
      onClose();
    } catch (e) {
      setError(borrowErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontFamily: T.poppins, fontWeight: 600, fontSize: "1rem" }}>{title}</DialogTitle>
      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Typography sx={{ fontSize: "0.78rem", fontFamily: T.poppins }}>{body}</Typography>
        <TextField size="small" label="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={2} inputProps={{ maxLength: 500 }} />
        {error ? <Alert severity="error" sx={{ fontSize: "0.72rem" }}>{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy} sx={btnSx}>Cancel</Button>
        <Button variant="contained" disableElevation onClick={submit} disabled={busy || reason.trim().length < 5} sx={{ ...btnSx, bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}>
          {busy ? "Working…" : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

/**
 * Undeducted / borrowed leave credits: employees who borrowed VL, SL, SC or CTO and have not paid it back.
 * Read-mostly; HR can convert what is still owed to leave without pay, void a borrow, and set the limits.
 */
export const UndeductedBorrowed = ({ year, month }) => {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [capOnly, setCapOnly] = useState(false);
  const [open, setOpen] = useState({});
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [convertFor, setConvertFor] = useState(null);
  const [voidFor, setVoidFor] = useState(null);
  const [voidConv, setVoidConv] = useState(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await fetchBorrows({ status: "OPEN" }));
    } catch (e) {
      setError(borrowErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const atCap = (b) => toNum(b.cap_hours) > 0 && toNum(b.outstanding_hours) >= toNum(b.cap_hours) - 1e-6;

  const stats = useMemo(() => {
    const emps = new Set(rows.map((b) => b.employee_number));
    return {
      employees: emps.size,
      owed: rows.reduce((s, b) => s + toNum(b.outstanding_hours), 0),
      capped: rows.filter(atCap).length,
      oldest: rows.reduce((m, b) => Math.max(m, ageDays(b.created_at)), 0),
    };
  }, [rows]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((b) => (typeFilter === "all" || b.leave_code === typeFilter) && (!capOnly || atCap(b)))
      .filter((b) => !q || `${b.employee_name || ""} ${b.employee_number}`.toLowerCase().includes(q))
      .sort((a, b) => toNum(b.outstanding_hours) - toNum(a.outstanding_hours));
  }, [rows, query, typeFilter, capOnly]);

  return (
    <Box sx={{ p: { xs: 1.5, sm: 2.5 }, display: "flex", flexDirection: "column", gap: 2, fontFamily: T.poppins }}>
      <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 1.5, flexWrap: "wrap" }}>
        <Box>
          <Typography sx={{ fontSize: "1.1rem", fontWeight: 700, color: T.text, fontFamily: T.poppins }}>Pending Credits Settlement</Typography>
          <Typography sx={{ fontSize: "0.74rem", color: T.muted, fontFamily: T.poppins }}>
            Employees with leave credits pending settlement. They are settled automatically from their next earned credits of the same type, or HR converts the rest to leave without pay.
          </Typography>
        </Box>
        <Box sx={{ display: "flex", gap: 1 }}>
          <Button variant="outlined" onClick={load} disabled={loading} sx={{ ...btnSx, borderColor: T.accent, color: T.accent }}>Refresh</Button>
          <Button variant="outlined" onClick={() => setLimitsOpen(true)} sx={{ ...btnSx, borderColor: T.accent, color: T.accent }}>Settlement Limits</Button>
        </Box>
      </Box>

      <Box sx={{ display: "grid", gap: 1.25, gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: "repeat(4, minmax(0, 1fr))" } }}>
        <Stat label="Employees with Pending Settlement" value={stats.employees} tone="#2a5fa8" />
        <Stat label="Total undeducted" value={`${h3(stats.owed)} h`} tone={T.warn} />
        <Stat label="At Settlement Limit" value={stats.capped} sub="at the most they can have pending" tone={T.bad} />
        <Stat label="Oldest unsettled" value={`${stats.oldest} d`} sub="days since it became pending" tone="#5a4bb5" />
      </Box>

      <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
        <TextField size="small" type="search" placeholder="Search name or employee no." value={query} onChange={(e) => setQuery(e.target.value)} inputProps={{ "aria-label": "Search pending credits settlement" }} sx={{ minWidth: 240, "& .MuiInputBase-root": { fontFamily: T.poppins, fontSize: "0.78rem" } }} />
        <Box role="group" aria-label="Credit type" sx={{ display: "flex", gap: 0.6, flexWrap: "wrap" }}>
          <Chip on={typeFilter === "all"} onClick={() => setTypeFilter("all")}>All types</Chip>
          {BORROW_CODES.map((c) => <Chip key={c} on={typeFilter === c} onClick={() => setTypeFilter(c)}>{c}</Chip>)}
        </Box>
        <Chip on={capOnly} onClick={() => setCapOnly((v) => !v)}>At limit only</Chip>
      </Box>

      {notice ? <Alert severity="success" onClose={() => setNotice("")} sx={{ fontSize: "0.74rem" }}>{notice}</Alert> : null}
      {error ? <Alert severity="error" sx={{ fontSize: "0.74rem" }}>{error}</Alert> : null}

      {loading ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}><CircularProgress size={22} /></Box>
      ) : !shown.length ? (
        <Box sx={{ border: `1px dashed ${T.line}`, borderRadius: "12px", p: 3, textAlign: "center", color: T.muted, fontSize: "0.8rem", fontFamily: T.poppins }}>
          {rows.length ? "No pending credits settlement matches the filters." : "Nobody has a pending credits settlement."}
        </Box>
      ) : (
        <Box sx={{ overflowX: "auto", border: `1px solid ${T.line}`, borderRadius: "12px" }}>
          <Box component="table" sx={{ width: "100%", minWidth: 860, borderCollapse: "collapse" }}>
            <Box component="thead"><Box component="tr">
              <Th>Employee</Th><Th>Credit</Th><Th right>Pending</Th><Th right>Settled</Th><Th right>Converted</Th><Th right>Outstanding</Th><Th>Limit used</Th><Th>Pending Since</Th><Th>Actions</Th>
            </Box></Box>
            <Box component="tbody">
              {shown.map((b) => {
                const capped = atCap(b);
                const pct = toNum(b.cap_hours) > 0 ? Math.min(100, (toNum(b.outstanding_hours) / toNum(b.cap_hours)) * 100) : 0;
                const isOpen = !!open[b.id];
                return (
                  <Fragment key={b.id}>
                    <Box component="tr" sx={{ "&:hover td": { bgcolor: T.soft } }}>
                      <Td>
                        <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, fontFamily: T.poppins }}>{b.employee_name || b.employee_number}</Typography>
                        <Typography sx={{ fontSize: "0.66rem", color: T.faint, fontFamily: T.poppins }}>#{b.employee_number}</Typography>
                      </Td>
                      <Td><b>{b.leave_code}</b></Td>
                      <Td right>{h3(b.borrowed_hours)} h</Td>
                      <Td right>{h3(b.repaid_hours)} h</Td>
                      <Td right>{h3(b.converted_hours)} h</Td>
                      <Td right strong color={capped ? T.bad : T.warn}>{h3(b.outstanding_hours)} h</Td>
                      <Td>
                        <Box aria-label={`${Math.round(pct)}% of the limit`} sx={{ height: 6, minWidth: 80, bgcolor: T.line, borderRadius: 4, overflow: "hidden" }}>
                          <Box sx={{ height: "100%", width: `${pct}%`, bgcolor: capped ? T.bad : T.warn }} />
                        </Box>
                      </Td>
                      <Td>{periodLabel(b)}</Td>
                      <Td>
                        <Box sx={{ display: "flex", gap: 0.6 }}>
                          <Button size="small" onClick={() => setOpen((p) => ({ ...p, [b.id]: !p[b.id] }))} sx={{ ...btnSx, color: T.accent }}>{isOpen ? "Hide" : "Details"}</Button>
                          <Button size="small" variant="outlined" onClick={() => setConvertFor(b)} sx={{ ...btnSx, borderColor: T.accent, color: T.accent }}>Convert to LWP</Button>
                          <Button size="small" onClick={() => setVoidFor(b)} sx={{ ...btnSx, color: T.bad }}>Void</Button>
                        </Box>
                      </Td>
                    </Box>
                    {isOpen ? (
                      <Box component="tr">
                        <Td colSpan={9}>
                          <Box sx={{ bgcolor: T.soft, borderRadius: "8px", p: 1.25, fontSize: "0.72rem", color: T.muted, lineHeight: 1.7 }}>
                            Set pending on <b>{String(b.created_at).slice(0, 16)}</b> by <b>{b.created_by}</b> for {b.entry_kind.toLowerCase().replace("_", "-")}
                            {b.remarks ? <> · {b.remarks}</> : null}
                            <br />
                            Repayments:{" "}
                            {b.repayments.filter((r) => !r.voided_at).length
                              ? b.repayments.filter((r) => !r.voided_at).map((r) => `${h3(r.hours)} h from ${r.earning_source} earning #${r.earning_id} (${String(r.created_at).slice(0, 10)})`).join(" · ")
                              : "none yet"}
                            <br />
                            Converted to LWP:{" "}
                            {b.conversions.filter((c) => !c.voided_at).length ? (
                              b.conversions.filter((c) => !c.voided_at).map((c) => (
                                <Box key={c.id} component="span" sx={{ mr: 1 }}>
                                  {h3(c.hours)} h ({c.reason}){" "}
                                  <Box component="button" type="button" onClick={() => setVoidConv(c)} sx={{ all: "unset", cursor: "pointer", color: T.bad, textDecoration: "underline" }}>void</Box>
                                </Box>
                              ))
                            ) : "none"}
                          </Box>
                        </Td>
                      </Box>
                    ) : null}
                  </Fragment>
                );
              })}
            </Box>
          </Box>
        </Box>
      )}

      <LimitsDialog open={limitsOpen} onClose={() => setLimitsOpen(false)} onSaved={() => setNotice("Settlement limits saved.")} />
      <ConvertDialog
        borrow={convertFor}
        year={year}
        month={month}
        onClose={() => setConvertFor(null)}
        onDone={(out) => {
          setNotice(`Converted ${h3(out.hours)} h to leave without pay (${r3(out.days).toFixed(3)} d on payroll).`);
          load();
        }}
      />
      <ReasonDialog
        title={voidFor ? "Void this pending settlement" : ""}
        body={voidFor ? `Cancels the ${h3(voidFor.borrowed_hours)} h ${voidFor.leave_code} pending for ${voidFor.employee_name || voidFor.employee_number}. Settlements made so far are given back, and the covered absence is removed from attendance results so it can be processed again.` : ""}
        confirmLabel="Void settlement"
        onClose={() => setVoidFor(null)}
        onConfirm={async (reason) => {
          await voidBorrow(voidFor.id, reason);
          setNotice("Pending settlement voided.");
          load();
        }}
      />
      <ReasonDialog
        title={voidConv ? "Void conversion to LWP" : ""}
        body={voidConv ? `Removes the ${h3(voidConv.hours)} h salary deduction and reopens that amount as pending credits settlement.` : ""}
        confirmLabel="Void conversion"
        onClose={() => setVoidConv(null)}
        onConfirm={async (reason) => {
          await voidBorrowConversion(voidConv.id, reason);
          setNotice("Conversion voided.");
          load();
        }}
      />
    </Box>
  );
};

export default UndeductedBorrowed;
