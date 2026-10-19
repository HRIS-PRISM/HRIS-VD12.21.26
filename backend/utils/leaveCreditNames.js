/**
 * Credit names as they appear on the CSC leave card, for audit and transaction-log wording:
 *   "Vacation Leave (VL)", "Service Credit (Non-commutative)", "Compensatory Time-Off (CTO)".
 */
const LEAVE_CREDIT_NAMES = {
  VL: "Vacation Leave",
  SL: "Sick Leave",
  SPL: "Special Privilege Leave",
  FL: "Forced Leave",
};

const leaveCreditName = (leaveCode) => {
  const code = String(leaveCode || "").trim().toUpperCase();
  if (!code) return "Leave";
  return LEAVE_CREDIT_NAMES[code] ? `${LEAVE_CREDIT_NAMES[code]} (${code})` : code;
};

/** type: "leave" | "sc" | "cto"; payload carries leave_code / sc_type. */
const creditName = (type, payload = {}) => {
  const t = String(type || "").toLowerCase();
  if (t === "sc") {
    const st = String(payload.sc_type || "non_commutative").replace(/_/g, "-");
    return `Service Credit (${st.charAt(0).toUpperCase()}${st.slice(1)})`;
  }
  if (t === "cto") return "Compensatory Time-Off (CTO)";
  return leaveCreditName(payload.leave_code);
};

module.exports = { LEAVE_CREDIT_NAMES, leaveCreditName, creditName };
