import { useEffect, useState } from "react";
import { Alert, Typography } from "@mui/material";
import { fetchBorrowSummary, r3, toNum } from "./borrowApi";

const poppins = "'Poppins', sans-serif";

/**
 * Shows which credit types an employee has borrowed and not yet paid back.
 * Rendered in Leave Assignment (and anywhere else balances are shown). Nothing when nothing is owed.
 */
export const EmployeeBorrowBanner = ({ employeeNumber, refreshKey = 0 }) => {
  const [open, setOpen] = useState([]);

  useEffect(() => {
    let alive = true;
    if (!employeeNumber) {
      setOpen([]);
      return undefined;
    }
    fetchBorrowSummary(employeeNumber)
      .then((d) => alive && setOpen((d.borrows || []).filter((b) => b.status === "OPEN")))
      .catch(() => alive && setOpen([]));
    return () => {
      alive = false;
    };
  }, [employeeNumber, refreshKey]);

  if (!open.length) return null;
  return (
    <Alert severity="warning" sx={{ borderRadius: "10px", mb: 1, py: 0.25 }}>
      <Typography sx={{ fontSize: "0.76rem", fontWeight: 700, fontFamily: poppins }}>Pending credits settlement</Typography>
      <Typography sx={{ fontSize: "0.72rem", fontFamily: poppins, lineHeight: 1.5 }}>
        {open.map((b) => `${b.leave_code}: ${r3(toNum(b.outstanding_hours)).toFixed(3)} h`).join(" · ")}. Settled automatically from the next earned credits of the same type; that type cannot be set as pending again until it is settled.
      </Typography>
    </Alert>
  );
};

export default EmployeeBorrowBanner;
