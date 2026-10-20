import { useEffect, useState } from "react";
import { Box, Typography } from "@mui/material";
import { fetchBorrows, r3, toNum } from "./borrowApi";

const T = {
  warn: "#a8680f",
  warnBg: "#fbefd8",
  warnLine: "#efd39b",
  text: "#1a1a1a",
  muted: "#6b6b6b",
  faint: "#9a8d8d",
  poppins: "'Poppins', sans-serif",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "Borrowed · undeducted" strip for the Salary Shortfall view. Borrowed hours are never charged to
 * payroll; they stay here until repaid from earnings or converted to leave without pay (Undeducted tab).
 * Renders nothing when there is nothing unsettled.
 */
export const BorrowedUndeductedSection = ({ employeeNumber = null, refreshKey = 0 }) => {
  const [rows, setRows] = useState([]);

  useEffect(() => {
    let alive = true;
    fetchBorrows({ status: "OPEN", ...(employeeNumber ? { employeeNumber } : {}) })
      .then((r) => alive && setRows(Array.isArray(r) ? r : []))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [employeeNumber, refreshKey]);

  if (!rows.length) return null;
  const total = rows.reduce((s, b) => s + toNum(b.outstanding_hours), 0);

  return (
    <Box sx={{ mx: 2.5, mt: 1.25, border: `1px solid ${T.warnLine}`, bgcolor: T.warnBg, borderRadius: "10px", px: 1.5, py: 1 }}>
      <Typography sx={{ fontSize: "0.72rem", fontWeight: 700, color: T.warn, fontFamily: T.poppins }}>
        Pending Credits Settlement — {rows.length} {rows.length === 1 ? "entry" : "entries"}, {r3(total).toFixed(3)} h still pending
      </Typography>
      <Typography sx={{ fontSize: "0.68rem", color: T.muted, fontFamily: T.poppins, mb: 0.6 }}>
        These absences are paid for now. They never reach payroll unless HR converts them to leave without pay.
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 2.25, display: "flex", flexDirection: "column", gap: 0.25 }}>
        {rows.slice(0, 8).map((b) => (
          <Box component="li" key={b.id} sx={{ fontSize: "0.72rem", color: T.text, fontFamily: T.poppins }}>
            <b>{b.employee_name || b.employee_number}</b> {employeeNumber ? "" : `(#${b.employee_number}) `}· {b.leave_code} · owes{" "}
            <b>{r3(b.outstanding_hours).toFixed(3)} h</b> of {r3(b.borrowed_hours).toFixed(3)} h · pending since {MONTHS[(toNum(b.period_month) || 1) - 1]} {b.period_year}
          </Box>
        ))}
        {rows.length > 8 ? (
          <Box component="li" sx={{ fontSize: "0.72rem", color: T.faint, fontFamily: T.poppins }}>
            and {rows.length - 8} more — see the Pending Credits Settlement tab
          </Box>
        ) : null}
      </Box>
    </Box>
  );
};

export default BorrowedUndeductedSection;
