import { useEffect, useState } from "react";
import axios from "axios";
import API_BASE_URL from "../apiConfig";
import { getAuthHeaders } from "../utils/auth";

/**
 * True when the employee is Job Order / Contract of Service — the same "jo_cos"
 * category rule Leave Request uses (noLeaveBenefits). Job Orders have no leave
 * benefits and only the Regular DTR, so the UI hides those parts for them.
 *
 * Falls back to false (show everything) while loading or if the check fails.
 */
export default function useIsJobOrder(employeeNumber) {
  const [isJobOrder, setIsJobOrder] = useState(false);

  useEffect(() => {
    const emp = String(employeeNumber || "").trim();
    if (!emp || !localStorage.getItem("token")) {
      setIsJobOrder(false);
      return undefined;
    }
    let cancelled = false;
    const t = new Date();
    const day = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    axios
      .get(`${API_BASE_URL}/leaveRoute/leave_request/calendar/${encodeURIComponent(emp)}`, {
        ...getAuthHeaders(),
        params: { start: day, end: day },
      })
      .then((res) => !cancelled && setIsJobOrder(res.data?.noLeaveBenefits === true))
      .catch(() => !cancelled && setIsJobOrder(false));
    return () => {
      cancelled = true;
    };
  }, [employeeNumber]);

  return isJobOrder;
}
