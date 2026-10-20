import axios from 'axios';
import { getToken } from './auth';

/**
 * Page a panel was opened from (e.g. "Daily Time Record (Overall)"). While a
 * panel is open, every request carries it as X-Audit-Source, so the audit
 * entries the server writes for that request name the page. Panels that set
 * the header themselves (Official Time) keep their own value.
 */
const auditSources = [];

/** Mark requests as coming from `label` until the returned function is called. */
export const pushAuditSource = (label) => {
  const entry = { label: String(label || '').trim() };
  if (!entry.label) return () => {};
  auditSources.push(entry);
  return () => {
    const i = auditSources.indexOf(entry);
    if (i >= 0) auditSources.splice(i, 1);
  };
};

axios.interceptors.request.use((config) => {
  const token = getToken();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const source = auditSources[auditSources.length - 1]?.label;
  if (source && !config.headers['X-Audit-Source']) {
    config.headers['X-Audit-Source'] = source;
  }
  return config;
});

// The server ended this session (logged out elsewhere, password reset, account
// deactivated, or signed in before the session upgrade): go back to login once.
let redirectingToLogin = false;
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (
      error?.response?.status === 401 &&
      error.response.data?.code === 'SESSION_INVALID' &&
      !redirectingToLogin &&
      !['/', '/login'].includes(window.location.pathname)
    ) {
      redirectingToLogin = true;
      localStorage.removeItem('token');
      sessionStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  },
);

export default axios;
