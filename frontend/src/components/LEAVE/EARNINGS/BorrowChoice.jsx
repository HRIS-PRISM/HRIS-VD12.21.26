import { useEffect, useMemo, useState } from "react";
import { Box, Typography, MenuItem, TextField, CircularProgress } from "@mui/material";
import { BORROW_LABEL, fetchBorrowSummary, r3, toNum } from "./borrowApi";
import { D } from "./DeductionDialogKit";

/** Order the credit types are offered in; HR picks which one the employee borrows. */
const ORDER = ["VL", "SC", "CTO", "SL"];

/** Both modes keep the panel this tall so the dialog does not grow or shrink when the choice changes. */
const PANEL_MIN_H = 150;

const fieldSx = {
  "& .MuiInputBase-root": { fontFamily: D.font, fontSize: "0.82rem", bgcolor: "#fff", borderRadius: "10px" },
  "& .MuiInputLabel-root": { fontFamily: D.font, fontSize: "0.8rem" },
  "& .MuiInputLabel-root.Mui-focused": { color: D.brand },
  "& .MuiOutlinedInput-notchedOutline": { borderColor: D.line },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: D.brand2 },
  "& .Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: D.brand, borderWidth: 1.5 },
  "& .MuiFormHelperText-root": { fontFamily: D.font, fontSize: "0.7rem", mx: 0.25 },
};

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
      fontFamily: D.font,
      borderRadius: "12px",
      border: `1.5px solid ${on ? D.brand : D.line}`,
      bgcolor: on ? `${D.brand}0f` : "#fff",
      opacity: disabled ? 0.55 : 1,
      transition: "border-color .15s, background-color .15s",
      "&:hover": disabled || on ? {} : { borderColor: D.brand2 },
      "&:focus-visible": { outline: `2px solid ${D.brand}`, outlineOffset: 2 },
    }}
  >
    <Box sx={{ width: 16, height: 16, borderRadius: "50%", flex: "none", border: `2px solid ${on ? D.brand : D.line}`, display: "grid", placeItems: "center" }}>
      {on && <Box sx={{ width: 8, height: 8, borderRadius: "50%", bgcolor: D.brand }} />}
    </Box>
    <Box sx={{ minWidth: 0 }}>
      <Box sx={{ fontSize: "0.82rem", fontWeight: 600, color: D.ink, lineHeight: 1.3 }}>{children}</Box>
      {desc && <Box sx={{ fontSize: "0.7rem", color: D.mute, lineHeight: 1.35 }}>{desc}</Box>}
    </Box>
  </Box>
);

/** Days | Hours switch. Everything is shown in days; hours is only another way to type the amount. */
const UnitSwitch = ({ unit, onChange, disabled }) => (
  <Box role="group" aria-label="Unit" sx={{ display: "inline-flex", p: "3px", gap: "2px", borderRadius: "10px", bgcolor: D.line, flex: "none" }}>
    {[["days", "Days"], ["hours", "Hours"]].map(([v, label]) => (
      <Box
        key={v}
        component="button"
        type="button"
        aria-pressed={unit === v}
        disabled={disabled}
        onClick={() => onChange(v)}
        sx={{
          all: "unset",
          cursor: disabled ? "not-allowed" : "pointer",
          px: 1.25,
          py: "4px",
          borderRadius: "8px",
          fontFamily: D.font,
          fontSize: "0.72rem",
          fontWeight: 600,
          color: unit === v ? D.brand : D.mute,
          bgcolor: unit === v ? "#fff" : "transparent",
          boxShadow: unit === v ? "0 1px 2px rgba(0,0,0,.12)" : "none",
          "&:focus-visible": { outline: `2px solid ${D.brand}`, outlineOffset: 1 },
        }}
      >
        {label}
      </Box>
    ))}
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
  const [unit, setUnit] = useState("days");
  const [amountText, setAmountText] = useState(""); // typed in the chosen unit

  useEffect(() => {
    let alive = true;
    setState({ loading: true, error: "", data: null });
    setMode("salary");
    fetchBorrowSummary(employeeNumber, year, month)
      .then((data) => alive && setState({ loading: false, error: "", data }))
      .catch((e) => alive && setState({ loading: false, error: e?.response?.data?.error || "Could not load settlement options.", data: null }));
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
  const maxInUnit = unit === "days" ? maxDays : maxHours;

  // keep the typed amount inside what is allowed
  useEffect(() => {
    if (mode !== "borrow" || !picked) return;
    setCode((c) => c || picked.leave_code);
    setAmountText((d) => (d === "" ? String(maxInUnit) : d));
  }, [mode, picked, maxInUnit]);

  const typed = Math.max(0, toNum(amountText));
  const typedDays = unit === "days" ? typed : typed / hoursPerDay;

  const switchUnit = (next) => {
    if (next === unit) return;
    if (amountText !== "") setAmountText(String(r3(next === "hours" ? toNum(amountText) * hoursPerDay : toNum(amountText) / hoursPerDay)));
    setUnit(next);
  };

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
        <CircularProgress size={12} sx={{ color: D.brand }} />
        <Typography sx={{ fontSize: "0.74rem", color: D.mute, fontFamily: D.font }}>Checking settlement options…</Typography>
      </Box>
    );
  }
  if (state.error || !summary.some((s) => s.is_active)) return null;

  const salaryHours = Math.max(0, r3(totalHours - hours));
  const over = typedDays > maxDays + 1e-9;
  const unitWord = unit === "days" ? "days" : "hours";

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>
      <Typography sx={{ fontSize: "0.74rem", color: D.mute, fontFamily: D.font, lineHeight: 1.4 }}>
        Choose how this amount is covered: deducted from salary, or left pending and settled from future earnings.
      </Typography>
      <Box role="radiogroup" aria-label="Charge to salary or pending credits settlement" sx={{ display: "flex", gap: 1 }}>
        <Seg on={mode === "salary"} disabled={disabled} onClick={() => setMode("salary")} desc="Deducted from Payroll">Salary</Seg>
        <Seg on={mode === "borrow"} disabled={disabled || !options.length} onClick={() => setMode("borrow")} desc="Settled from Next Earnings">Pending Credits Settlement</Seg>
      </Box>

      {!options.length && (
        <Typography sx={{ fontSize: "0.72rem", color: D.mute, fontFamily: D.font }}>
          {blocked.length ? blocked.map((b) => b.reason).join(" ") : "Pending credits settlement is not available for this employee."}
        </Typography>
      )}

      {mode === "salary" && options.length > 0 && (
        <Box sx={{ border: `1px solid ${D.line}`, bgcolor: D.soft, borderRadius: "12px", p: 1.5, minHeight: PANEL_MIN_H, display: "flex", flexDirection: "column", gap: 1.25 }}>
          <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: D.mute, fontFamily: D.font }}>Salary Deduction</Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
            <Typography sx={{ fontSize: "1.5rem", fontWeight: 800, color: D.bad, fontFamily: D.font, fontVariantNumeric: "tabular-nums", lineHeight: 1.1, whiteSpace: "nowrap" }}>
              {r3(toNum(totalDays)).toFixed(3)} <Box component="span" sx={{ fontSize: "0.85rem", fontWeight: 500, color: D.mute }}>days</Box>
            </Typography>
            <Typography sx={{ fontSize: "0.78rem", color: D.ink, fontFamily: D.font, lineHeight: 1.5 }}>
              will be deducted from the employee&apos;s salary for this period once you confirm.
            </Typography>
          </Box>
          <Typography sx={{ fontSize: "0.74rem", color: D.mute, fontFamily: D.font, lineHeight: 1.5, mt: "auto" }}>
            To cover part or all of it with leave credits instead, choose Pending Credits Settlement above.
          </Typography>
        </Box>
      )}

      {mode === "borrow" && picked && (
        <Box sx={{ border: `1px solid ${D.line}`, bgcolor: D.soft, borderRadius: "12px", p: 1.5, minHeight: PANEL_MIN_H, display: "flex", flexDirection: "column", gap: 1.25 }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
            <Typography sx={{ fontSize: "0.78rem", fontWeight: 600, color: D.mute, fontFamily: D.font }}>Amount to Settle Later</Typography>
            <UnitSwitch unit={unit} onChange={switchUnit} disabled={disabled} />
          </Box>
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
            <TextField
              select
              size="small"
              label="Credit Type"
              value={picked.leave_code}
              onChange={(e) => {
                setCode(e.target.value);
                setAmountText("");
              }}
              disabled={disabled}
              sx={{ minWidth: 180, flex: 1, ...fieldSx }}
            >
              {options.map((o) => (
                <MenuItem key={o.leave_code} value={o.leave_code} sx={{ fontFamily: D.font, fontSize: "0.82rem" }}>
                  {o.leave_code} · {BORROW_LABEL[o.leave_code]} (limit {r3(toNum(o.cap_hours) / hoursPerDay)} days)
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              type="number"
              label={unit === "days" ? "Days Pending" : "Hours Pending"}
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              disabled={disabled}
              inputProps={{ min: 0, max: maxInUnit, step: unit === "days" ? 0.125 : 0.25 }}
              error={over}
              helperText={over ? `At most ${maxInUnit} ${unitWord}` : `Up to ${maxInUnit} ${unitWord}`}
              sx={{ width: 150, ...fieldSx }}
            />
          </Box>
          <Typography sx={{ fontSize: "0.78rem", color: D.ink, fontFamily: D.font, lineHeight: 1.5 }}>
            <b>{r3(hours / hoursPerDay).toFixed(3)} days</b> of {picked.leave_code} pending settlement.
            {salaryHours > 1e-6 ? <> The other <b style={{ color: D.bad }}>{r3(salaryHours / hoursPerDay).toFixed(3)} days</b> goes to salary.</> : null}
          </Typography>
        </Box>
      )}
    </Box>
  );
};

export default BorrowChoice;
