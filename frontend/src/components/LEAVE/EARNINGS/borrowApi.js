import axios from "axios";
import API_BASE_URL from "../../../apiConfig";

/** Borrowed leave credits (VL, SL, SC, CTO) — thin client for /api/leave-borrow. */

const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
const base = `${API_BASE_URL}/api/leave-borrow`;

export const BORROW_CODES = ["VL", "SL", "SC", "CTO"];
export const BORROW_LABEL = {
  VL: "Vacation Leave",
  SL: "Sick Leave",
  SC: "Service Credit",
  CTO: "Compensatory Time Off",
};

export const borrowErrorMessage = (e) =>
  e?.response?.data?.error || e?.response?.data?.message || e?.message || "Request failed";

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const toNum = num;
export const r3 = (v) => Math.round(num(v) * 1000) / 1000;

/** { summary: [{leave_code, cap_hours, is_active, outstanding_hours, can_borrow, reason}], borrows, hours_per_day } */
export const fetchBorrowSummary = (employeeNumber, year, month) =>
  axios.get(`${base}/employee/${encodeURIComponent(employeeNumber)}`, { ...auth(), params: { year, month } }).then((r) => r.data);

export const fetchBorrows = (params = {}) => axios.get(base, { ...auth(), params }).then((r) => r.data);
export const postBorrow = (body) => axios.post(base, body, auth()).then((r) => r.data);
export const fetchBorrowConfig = () => axios.get(`${base}/config`, auth()).then((r) => r.data);
export const saveBorrowConfig = (code, body) => axios.put(`${base}/config/${code}`, body, auth()).then((r) => r.data);
export const convertBorrowToLwp = (id, body) => axios.post(`${base}/${id}/convert-lwp`, body, auth()).then((r) => r.data);
export const voidBorrow = (id, reason) => axios.post(`${base}/${id}/void`, { reason }, auth()).then((r) => r.data);
export const voidBorrowConversion = (id, reason) => axios.post(`${base}/conversions/${id}/void`, { reason }, auth()).then((r) => r.data);
export const reconcileBorrow = (employeeNumber, leave_code) => axios.post(`${base}/reconcile`, { employeeNumber, leave_code }, auth()).then((r) => r.data);
