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
 * Indicators for Content & Support: new support tickets and unread direct messages.
 * Only meaningful for administrator / superadmin / technical — pass enabled=false otherwise.
 */
export default function useSupportCounts(enabled = true) {
  const { socket, connected } = useSocket();
  const [counts, setCounts] = useState({ tickets: 0, messages: 0 });

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const [t, m] = await Promise.allSettled([
      axios.get(`${API_BASE_URL}/api/contact-us`, authHeaders()),
      axios.get(`${API_BASE_URL}/api/chat/conversations`, authHeaders()),
    ]);
    const tickets = t.status === 'fulfilled'
      ? (t.value.data?.data || t.value.data || []).filter((x) => (x.status || 'new') === 'new').length
      : 0;
    const messages = m.status === 'fulfilled'
      ? (m.value.data?.data || []).reduce((n, c) => n + (c.unread || 0), 0)
      : 0;
    setCounts({ tickets, messages });
  }, [enabled]);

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
