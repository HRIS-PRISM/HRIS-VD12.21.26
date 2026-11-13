// Job Order payslip figures — JO slips show only what the JO payroll computes (late/undertime,
// SSS, Pag-IBIG, PhilHealth, gross and net), never the regular remittance/loan breakdown.
// The slip itself is drawn by payslipTemplate.jsx.
const num = (v) => parseFloat(v) || 0;
const round2 = (n) => Math.round(n * 100) / 100;

// Flag comes from the backend (payroll row with rendered hours); rh is the fallback.
export const isJobOrderPayslip = (emp) =>
  Number(emp?.isJobOrder) === 1 || num(emp?.rh) > 0;

export const getJobOrderFigures = (emp) => {
  const gross = num(emp?.grossSalary);
  const net = num(emp?.netSalary);
  const sss = num(emp?.sss);
  const philhealth = num(emp?.PhilHealthContribution);
  const storedAbs = num(emp?.abs);
  const totalDeductions = gross > 0 ? round2(gross - net) : round2(storedAbs + sss + philhealth + num(emp?.pagibigFundCont));

  // The stored late/undertime amount is rounded, so the rows are rebuilt from the exact
  // totals. Older JO records were also saved without Pag-IBIG — it is recovered here,
  // and anything under ₱1 is treated as rounding rather than a Pag-IBIG deduction.
  let pagibig = num(emp?.pagibigFundCont);
  if (!(pagibig > 0)) {
    pagibig = round2(totalDeductions - sss - philhealth - storedAbs);
    if (pagibig < 1) pagibig = 0;
  }
  const lateUndertime = Math.max(0, round2(totalDeductions - sss - pagibig - philhealth));
  return { gross, lateUndertime, sss, pagibig, philhealth, totalDeductions, net };
};

export const renderedDays = (v) => {
  const h = Number(v);
  if (Number.isNaN(h) || h <= 0) return '';
  // rh can be decimal hours (21.9 = 21:54), so split it on whole minutes.
  const totalMin = Math.round(h * 60);
  const d = Math.floor(totalMin / 480);
  const r = Math.floor((totalMin % 480) / 60);
  const m = totalMin % 60;
  const time = [r > 0 ? `${r} hrs` : '', m > 0 ? `${m} mins` : ''].filter(Boolean).join(' ');
  return `${d} days${time ? ` & ${time}` : ''}`;
};
