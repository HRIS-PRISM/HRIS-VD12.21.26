import { useEffect, useRef } from 'react';
import axios from 'axios';
import API_BASE_URL from '../apiConfig';

/**
 * One "Viewed own …" Audit Logs entry per page open, for self-service pages whose
 * data loads are plain reads the server does not log (e.g. Personal Data Sheet).
 * Logs once `ready` is true (access confirmed) — never on re-renders or refreshes.
 *
 * @param {{ module: string, item: string, ready: boolean }} entry
 */
export default function useViewAudit({ module, item, ready }) {
  const loggedRef = useRef(false);
  useEffect(() => {
    if (!ready || loggedRef.current || !module) return;
    const token = localStorage.getItem('token');
    if (!token) return;
    loggedRef.current = true;
    axios
      .post(
        `${API_BASE_URL}/audit/view`,
        { module, item },
        { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } },
      )
      .catch(() => {});
  }, [ready, module, item]);
}
