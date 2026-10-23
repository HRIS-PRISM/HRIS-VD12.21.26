import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import API_BASE_URL from '../apiConfig';
import { useSocket } from '../contexts/SocketContext';

/** Fire this after anything that changes tickets or chats so the indicators refresh at once. */
export const SUPPORT_COUNTS_EVENT = 'support-counts-changed';
export const notifySupportCountsChanged = () => window.dispatchEvent(new Event(SUPPORT_COUNTS_EVENT));

const authHeaders = () => {
  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  return { headers: { Authorization: `Bearer ${token}` } };
};

/**
 * Staff side: how many of the employee's own tickets have a reply they haven't opened yet.
 * "Seen" is the same per-employee record the Contact Support page keeps (supportSeen3:<empNo>),
 * so opening a ticket there clears it here.
 */
export function useStaffTicketUpdates(employeeNumber, enabled = true) {
  const { socket, connected } = useSocket();
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    const me = String(employeeNumber || '').trim();
    if (!enabled || !me) return;
    try {
      const res = await axios.get(`${API_BASE_URL}/api/contact-us`, authHeaders());
      const list = res.data?.data || res.data || [];
      const ts = (s) => new Date(s.last_message_at || s.created_at || 0).getTime();
      const key = `supportSeen3:${me}`;
      let seen = null;
      try { seen = JSON.parse(localStorage.getItem(key)); } catch { /* unreadable: treat as first visit */ }
      if (!seen) seen = {}; // nothing opened yet: every reply the employee hasn't read counts
      const fresh = list.filter((s) => String(s.last_sender_emp ?? s.employee_number ?? '') !== me && ts(s) > (seen[s.id] || 0));
      setCount(fresh.length);
    } catch {
      setCount(0);
    }
  }, [employeeNumber, enabled]);

  useEffect(() => {
    if (!enabled) { setCount(0); return undefined; }
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener(SUPPORT_COUNTS_EVENT, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(SUPPORT_COUNTS_EVENT, refresh);
    };
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !socket || !connected) return undefined;
    socket.on('contactThreadChanged', refresh);
    return () => socket.off('contactThreadChanged', refresh);
  }, [enabled, socket, connected, refresh]);

  return count;
}

/**
 * Indicators for Content & Support: new support tickets and unread direct messages.
 * Only meaningful for administrator / superadmin / technical — pass enabled=false otherwise.
 */
export default function useSupportCounts(enabled = true, employeeNumber = '') {
  const { socket, connected } = useSocket();
  const [counts, setCounts] = useState({ tickets: 0, messages: 0 });

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const [t, m] = await Promise.allSettled([
      axios.get(`${API_BASE_URL}/api/contact-us`, authHeaders()),
      axios.get(`${API_BASE_URL}/api/chat/conversations`, authHeaders()),
    ]);
    // A ticket needs attention when it is new, or when the other side wrote last and the admin hasn't opened it since
    const me = String(employeeNumber || '').trim();
    let tickets = 0;
    if (t.status === 'fulfilled') {
      const list = t.value.data?.data || t.value.data || [];
      const ts = (x) => new Date(x.last_message_at || x.created_at || 0).getTime();
      let seen = {};
      if (me) {
        const key = `supportSeen3:${me}`;
        try { seen = JSON.parse(localStorage.getItem(key)); } catch { seen = null; }
        if (!seen) seen = {}; // nothing opened yet: every reply the admin hasn't read counts
      }
      tickets = list.filter((x) => (x.status || 'new') === 'new'
        || (me && String(x.last_sender_emp ?? x.employee_number ?? '') !== me && ts(x) > (seen[x.id] || 0))).length;
    }
    const messages = m.status === 'fulfilled'
      ? (m.value.data?.data || []).reduce((n, c) => n + (c.unread || 0), 0)
      : 0;
    setCounts({ tickets, messages });
  }, [enabled, employeeNumber]);

  useEffect(() => {
    if (!enabled) {
      setCounts({ tickets: 0, messages: 0 });
      return undefined;
    }
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener(SUPPORT_COUNTS_EVENT, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(SUPPORT_COUNTS_EVENT, refresh);
    };
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !socket || !connected) return undefined;
    socket.on('contactThreadChanged', refresh);
    socket.on('directMessage', refresh);
    return () => {
      socket.off('contactThreadChanged', refresh);
      socket.off('directMessage', refresh);
    };
  }, [enabled, socket, connected, refresh]);

  return { ...counts, total: counts.tickets + counts.messages, refresh };
}
