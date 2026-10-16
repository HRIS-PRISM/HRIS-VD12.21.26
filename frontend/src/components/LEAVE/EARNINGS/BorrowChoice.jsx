import { useEffect, useMemo, useState } from "react";
import { Box, Typography, MenuItem, TextField, CircularProgress } from "@mui/material";
import { BORROW_LABEL, fetchBorrowSummary, r3, toNum } from "./borrowApi";

const T = {
  accent: "#6d2323",
  text: "#1a1a1a",
  muted: "#6b6b6b",
  faint: "#9a8d8d",
  line: "rgba(0,0,0,0.12)",
  warnBg: "#FAEEDA",
  warnLine: "#FAC775",
  warnText: "#633806",
  poppins: "'Poppins', sans-serif",
};

/** Order the credit types are offered in; HR picks which one the employee borrows. */
const ORDER = ["VL", "SC", "CTO", "SL"];

const Seg = ({ on, onClick, disabled, children, desc }) => (
  <Box
    component="button"
    type="button"
    role="radio"
    aria-checked={on}
    disabled={disabled}
    onClick={onClick}
    sx={{
      all: "unset",
      boxSizing: "border-box",
      flex: 1,
      display: "flex",
      alignItems: "center",
      gap: 1.25,
      px: 1.5,
      py: 1.25,
      cursor: disabled ? "not-allowed" : "pointer",
      fontFamily: T.poppins,
      borderRadius: "12px",
      border: `1.5px solid ${on ? T.accent : T.line}`,
      bgcolor: on ? "rgba(109,35,35,0.07)" : "#fff",
      opacity: disabled ? 0.55 : 1,
      transition: "border-color .15s, background-color .15s",
      "&:hover": disabled || on ? {} : { borderColor: T.accent },
      "&:focus-visible": { outline: `2px solid ${T.accent}`, outlineOffset: 2 },
    }}
  >
    <Box sx={{ width: 16, height: 16, borderRadius: "50%", flex: "none", border: `2px solid ${on ? T.accent : "#bbb"}`, display: "grid", placeItems: "center" }}>
      {on && <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: T.accent }} />}
    </Box>
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ fontSize: "0.82rem", fontWeight: 600, color: T.text, lineHeight: 1.3 }}>{children}</Box>
      {desc && <Box sx={{ fontSize: "0.68rem", color: T.muted, lineHeight: 1.35 }}>{desc}</Box>}
    </Box>
  </Box>
);

/**
 * "Charge to salary" or "Borrow credits" for an uncovered absence / tardiness.
 * Renders nothing when borrowing is not enabled for any credit type.
 *
 * Reports its choice through onChange: null (salary) or
 *   { code, hours, hoursPerDay, days }   — hours the employee borrows (rest goes to salary).
 */
export const BorrowChoice = ({ employeeNumber, year, month, totalDays, disabled = false, onChange }) => {
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [mode, setMode] = useState("salary");
  const [code, setCode] = useState("");
  const [daysText, setDaysText] = useState("");

  useEffect(() => {
    let alive = true;
    setState({ loading: true, error: "", data: null });
    setMode("salary");
    fetchBorrowSummary(employeeNumber, year, month)
      .then((data) => alive && setState({ loading: false, error: "", data }))
      .catch((e) => alive && setState({ loading: false, error: e?.response?.data?.error || "Could not load borrowing options.", data: null }));
    return () => {
      alive = false;
    };
  }, [employeeNumber, year, month]);

  const hoursPerDay = toNum(state.data?.hours_per_day) > 0 ? toNum(state.data.hours_per_day) : 8;
  const totalHours = r3(toNum(totalDays) * hoursPerDay);
  const summary = useMemo(() => state.data?.summary || [], [state.data]);
  const options = useMemo(
    () => ORDER.map((c) => summary.find((s) => s.leave_code === c)).filter((s) => s && s.can_borrow),
    [summary],
  );
  const blocked = summary.filter((s) => s.is_active && !s.can_borrow && s.reason && !/enabled/i.test(s.reason));
  const picked = options.find((o) => o.leave_code === code) || options[0] || null;
  const cap = picked ? toNum(picked.cap_hours) : 0;
  const maxHours = picked ? r3(Math.min(totalHours, cap)) : 0;
  const maxDays = r3(maxHours / hoursPerDay);

  // keep the typed amount inside what is allowed
  useEffect(() => {
    if (mode !== "borrow" || !picked) return;
    setCode((c) => c || picked.leave_code);
    setDaysText((d) => (d === "" ? String(maxDays) : d));
  }, [mode, picked, maxDays]);

  const typedDays = Math.max(0, toNum(daysText));
  // the full amount uses the exact hours, so rounding to days never overshoots the limit
  const hours = mode === "borrow" && picked ? (typedDays >= maxDays - 1e-6 ? maxHours : Math.min(typedDays * hoursPerDay, maxHours)) : 0;
  const valid = mode === "borrow" && picked && hours > 1e-6;

  useEffect(() => {
    if (typeof onChange !== "function") return;
    if (valid) onChange({ code: picked.leave_code, hours: r3(hours), hoursPerDay, days: r3(hours / hoursPerDay) });
    else onChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valid, picked?.leave_code, hours, hoursPerDay]);

  if (state.loading) {
    return (
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <CircularProgress size={12} />
        <Typography sx={{ fontSize: "0.7rem", color: T.faint, fontFamily: T.poppins }}>Checking borrowing options…</Typography>
      </Box>
    );
  }
  if (state.error || !summary.some((s) => s.is_active)) return null;

  const salaryHours = Math.max(0, r3(totalHours - hours));

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <Box role="radiogroup" aria-label="Charge to salary or borrow credits" sx={{ display: "flex", gap: 1 }}>
        <Seg on={mode === "salary"} disabled={disabled} onClick={() => setMode("salary")} desc="Deducted from payroll">Salary</Seg>
        <Seg on={mode === "borrow"} disabled={disabled || !options.length} onClick={() => setMode("borrow")} desc="Repaid from next earnings">Borrow credits</Seg>
      </Box>

      {!options.length && (
        <Typography sx={{ fontSize: "0.7rem", color: T.muted, fontFamily: T.poppins }}>
          {blocked.length ? blocked.map((b) => b.reason).join(" ") : "Borrowing is not available for this employee."}
        </Typography>
      )}

      {mode === "borrow" && picked && (
        <Box sx={{ border: `1px solid ${T.warnLine}`, bgcolor: T.warnBg, borderRadius: "10px", p: 1.25, display: "flex", flexDirection: "column", gap: 1 }}>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <TextField
              select
              size="small"
              label="Credit to borrow"
              value={picked.leave_code}
              onChange={(e) => {
                setCode(e.target.value);
                setDaysText("");
              }}
              disabled={disabled}
              sx={{ minWidth: 180, flex: 1, "& .MuiInputBase-root": { fontFamily: T.poppins, fontSize: "0.8rem", bgcolor: "#fff" } }}
            >
              {options.map((o) => (
                <MenuItem key={o.leave_code} value={o.leave_code} sx={{ fontFamily: T.poppins, fontSize: "0.8rem" }}>
                  {o.leave_code} · {BORROW_LABEL[o.leave_code]} (limit {r3(toNum(o.cap_hours) / hoursPerDay)} days)
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              type="number"
              label="Days to borrow"
              value={daysText}
              onChange={(e) => setDaysText(e.target.value)}
              disabled={disabled}
              inputProps={{ min: 0, max: maxDays, step: 0.125 }}
              error={typedDays > maxDays + 1e-9}
              helperText={typedDays > maxDays + 1e-9 ? `At most ${maxDays} days` : `Up to ${maxDays} days`}
              sx={{ width: 150, "& .MuiInputBase-root": { fontFamily: T.poppins, fontSize: "0.8rem", bgcolor: "#fff" } }}
            />
          </Box>
          <Typography sx={{ fontSize: "0.72rem", color: T.warnText, fontFamily: T.poppins }}>
            Borrow <b>{r3(hours / hoursPerDay).toFixed(3)} days</b> of {picked.leave_code}.{salaryHours > 1e-6 ? <> The other <b>{r3(salaryHours / hoursPerDay).toFixed(3)} days</b> goes to salary.</> : null}
          </Typography>
        </Box>
      )}
    </Box>
  );
};

export default BorrowChoice;
