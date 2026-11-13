import { logDownloadAudit } from '../utils/auditOutput';
import API_BASE_URL from '../apiConfig';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  Box,
  Typography,
  Button,
  TextField,
  MenuItem,
  Chip,
  CircularProgress,
  Alert,
  IconButton,
  Tooltip,
  alpha,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TablePagination,
  Snackbar,
  InputAdornment,
  Dialog,
  DialogContent,
  DialogActions,
} from '@mui/material';
import { styled } from '@mui/material/styles';
import {
  Download as DownloadIcon,
  Refresh as RefreshIcon,
  Home,
  History,
  Search as SearchIcon,
  Close as CloseIcon,
  Security,
  Lock as LockIcon,
  Visibility as VisibilityIcon,
  VisibilityOff as VisibilityOffIcon,
  Warning,
  AdminPanelSettings,
  PersonOutline,
} from '@mui/icons-material';
import { getUserInfo } from '../utils/auth';
import usePageAccess from '../hooks/usePageAccess';
import AccessDenied from './AccessDenied';
import { useSocket } from '../contexts/SocketContext';
import {
  buildAuditDescription,
  extractAuditChanges,
  formatAuditChangesText,
  formatAuditDescriptionText,
  auditTargetName,
  exportSourceColumns,
  auditOutcome,
  auditOutputKind,
} from '../utils/auditSentence';
import {
  shouldShowAuditLogEntry,
  auditActionGroup,
} from '../utils/auditLogFilters';
import AuditChangesCell from './AuditChangesCell';
import AuditDescriptionCell from './AuditDescriptionCell';
import {
  downloadStyledExcel,
  excelTimestamp,
  excelExporterName,
} from '../utils/styledExcelExport';

/* ── Design tokens (aligned with PagesList / AdminActionTrail) ── */
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  rowOdd: 'rgba(109,35,35,0.025)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  headerGrad: 'linear-gradient(135deg,#6d2323 0%,#5a1d1d 100%)',
};

const BD = T.accentBorder;
const SUBTLE = 'rgba(109,35,35,0.03)';

const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
  html { overflow-y: scroll; scrollbar-gutter: stable; }
`;

const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: `0.5px solid ${T.accentBorder}`,
  overflow: 'hidden',
  background: T.surface,
});

const FieldInput = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 8,
    fontSize: '0.875rem',
    backgroundColor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
  },
  '& .MuiInputLabel-root.Mui-focused': { color: T.accent },
});

const AccentButton = styled(Button)({
  borderRadius: 8,
  textTransform: 'none',
  fontWeight: 600,
  fontSize: '0.875rem',
  letterSpacing: '0.01em',
  transition: 'all 0.18s ease',
  '&:hover': { transform: 'translateY(-1px)' },
  '&:active': { transform: 'translateY(0)' },
});

const getAuthHeaders = () => {
  const token = localStorage.getItem('token');
  return {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  };
};

// ─── Session durations ───────────────────────────────────────────────────────
const SESSION_DURATION_DEFAULT = 10 * 60 * 1000; // 10 minutes (admin / superadmin)
const SESSION_DURATION_TECHNICAL = 30 * 60 * 1000; // 30 minutes (technical)

const formatTimestampParts = (ts) => {
  if (!ts) return { date: '—', time: '' };
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return { date: String(ts), time: '' };
  return {
    date: d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
    time: d.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
};

const formatTimestamp = (ts) => {
  const { date, time } = formatTimestampParts(ts);
  return time ? `${date} · ${time}` : date;
};

/** Account role of the person who did the action (same labels as the Admin Action Trail). */
const roleLabel = (role) => {
  const r = String(role || '').toLowerCase();
  if (r === 'superadmin') return 'Superadmin';
  if (r === 'administrator' || r === 'admin') return 'Administrator';
  if (r === 'technical') return 'Technical';
  if (r === 'staff') return 'Employee';
  return role || '—';
};
const isAdminRoleName = (role) =>
  ['superadmin', 'administrator', 'admin', 'technical'].includes(String(role || '').toLowerCase());

// Leave card tables, named as on the CSC leave card instead of "Earnings Sc"
const CREDIT_MODULE_NAMES = {
  earnings_leave: 'Leave Credits',
  earnings_sc: 'Service Credits',
  sc_earnings: 'Service Credits',
  earnings_cto: 'Compensatory Time-Off (CTO)',
  cto_earnings: 'Compensatory Time-Off (CTO)',
};

const formatModuleName = (tableName) => {
  if (!tableName) return '—';
  const credit = CREDIT_MODULE_NAMES[String(tableName).trim().toLowerCase()];
  if (credit) return credit;
  return String(tableName)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\b(Pds|Dtr|Mfa)\b/g, (w) => w.toUpperCase());
};

/** Short badge label — full detail belongs in Description. */
const shortActionLabel = (action) => {
  const raw = String(action || '').trim();
  if (!raw) return '—';
  const head = raw.split('|')[0].trim();
  const words = head.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '—';
  // Older entries stored the bare verb ("Update", "Insert") — show the same past tense as the rest
  const PAST = { UPDATE: 'UPDATED', INSERT: 'CREATED', ADD: 'CREATED', CREATE: 'CREATED', DELETE: 'DELETED', VIEW: 'VIEWED' };
  if (words.length === 1 && PAST[words[0].toUpperCase()]) return PAST[words[0].toUpperCase()];
  const first = words[0].toUpperCase();
  if (
    words.length >= 2 &&
    ['SAVED', 'BULK', 'RESET', 'GRANT', 'CHANGE', 'UPDATE', 'ACCESS', 'FAILED', 'LOGGED'].includes(first)
  ) {
    return `${first} ${words[1].toUpperCase()}`.slice(0, 28);
  }
  // Leave card entries: "APPLIED DEDUCTION", "CREATED EARNING", "RESTORED CREDITS"…
  const second = (words[1] || '').toUpperCase();
  if (
    ['APPLIED', 'REVERSED', 'CANCELLED', 'RESTORED', 'CREATED', 'APPROVED', 'REJECTED'].includes(first) &&
    /^(DEDUCTIONS?|EARNINGS?|CREDITS)$/.test(second)
  ) {
    return `${first} ${second}`;
  }
  return first.slice(0, 22);
};

/** Badge label — prints / downloads older entries stored as a VIEW read PRINTED / DOWNLOADED. */
const actionBadgeLabel = (log) => {
  const kind = auditOutputKind(log);
  if (kind === 'print') return 'PRINTED';
  if (kind === 'download') return 'DOWNLOADED';
  return shortActionLabel(log?.action);
};

/** Live socket rows lack joined names — borrow them from rows already loaded. */
const fillNamesFromLoaded = (newLog, loaded) => {
  const nameOf = (emp) => {
    if (!emp) return null;
    for (const l of loaded) {
      if (l.employeeNumber === emp && l.actorName) return l.actorName;
      if (l.targetEmployeeNumber === emp && l.targetName) return l.targetName;
    }
    return null;
  };
  return {
    ...newLog,
    actorName: newLog.actorName || nameOf(newLog.employeeNumber),
    targetName: newLog.targetName || nameOf(newLog.targetEmployeeNumber),
  };
};


const getActionColor = (action) => {
  if (!action) return T.accent;
  const a = action.toUpperCase();
  if (a.includes('FAILED') || a.includes('ACCESS DENIED')) return '#c62828';
  if (a.startsWith('PRINT')) return '#7c3aed';
  if (a.startsWith('DOWNLOAD')) return '#0f766e';
  if (['DELETE', 'REMOVE', 'DESTROY'].some((k) => a.includes(k)))
    return '#c62828';
  if (a.includes('REJECT')) return '#b91c1c';
  if (['RESTORE', 'REVERS'].some((k) => a.includes(k))) return '#ec4899';
  if (['DEDUCT', 'TARDINESS'].some((k) => a.includes(k))) return '#f97316';
  if (a.includes('ASSIGN')) return '#6366f1';
  if (['UPDATE', 'EDIT', 'MODIFY', 'CHANGE'].some((k) => a.includes(k)))
    return '#1565c0';
  if (['VIEW', 'OPEN', 'READ'].some((k) => a.includes(k))) return '#00838f';
  if (['CREATE', 'ADD', 'INSERT', 'REGISTER'].some((k) => a.includes(k)))
    return '#2e7d32';
  return T.accent;
};

const formatTimer = (seconds) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const getTimerColor = (seconds) => {
  if (seconds < 120) return '#ef4444';
  if (seconds < 300) return '#f59e0b';
  return '#10b981';
};

const headCellSx = {
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: '0.6rem',
  fontWeight: 700,
  color: '#fff',
  textTransform: 'uppercase',
  letterSpacing: '0.1em',
  borderBottom: 'none',
  bgcolor: T.accent,
  py: 0.75,
  px: 2,
  whiteSpace: 'nowrap',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

const AuditLogs = () => {
  const navigate = useNavigate();
  const { socket } = useSocket();

  const [currentUser, setCurrentUser] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [toast, setToast] = useState(null);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  // Only the newest rows are fetched first so the page opens fast; "Load older" fetches more
  const FETCH_CHUNK = 1000;
  const [fetchLimit, setFetchLimit] = useState(FETCH_CHUNK);
  const [hasMore, setHasMore] = useState(false);

  const [actionFilter, setActionFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [resultFilter, setResultFilter] = useState('');
  /** '' = everyone except Technical (developer accounts show only when picked) */
  const [roleFilter, setRoleFilter] = useState('');

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(true);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [sessionTimer, setSessionTimer] = useState(600);
  const [sessionWarningShown, setSessionWarningShown] = useState(false);
  const [sessionWarningOpen, setSessionWarningOpen] = useState(false);

  const isTechnical = userRole === 'technical';

  const {
    hasAccess,
    loading: accessLoading,
  } = usePageAccess('audit-logs');

  const canBypassPageAccess =
    userRole === 'superadmin' || userRole === 'technical';
  const canAdminAccessByPage =
    (userRole === 'administrator' || userRole === 'admin') &&
    hasAccess === true;
  const canAccessAuditModule = canBypassPageAccess || canAdminAccessByPage;

  const isAdmin =
    userRole === 'administrator' ||
    userRole === 'admin' ||
    canBypassPageAccess;
  const pageTitle = isAdmin ? 'Audit Trail (All Users)' : 'My Activity Log';

  const isSessionValid = () => {
    const sessionData = sessionStorage.getItem('auditLogsSession');
    if (!sessionData) return false;

    try {
      const { timestamp, role } = JSON.parse(sessionData);
      const now = Date.now();
      const sessionAge = now - timestamp;
      const duration =
        role === 'technical'
          ? SESSION_DURATION_TECHNICAL
          : SESSION_DURATION_DEFAULT;
      return sessionAge < duration;
    } catch {
      return false;
    }
  };

  const storeSession = (role) => {
    const sessionData = {
      timestamp: Date.now(),
      authenticated: true,
      role: role || 'default',
    };
    sessionStorage.setItem('auditLogsSession', JSON.stringify(sessionData));
  };

  const clearSession = useCallback(() => {
    sessionStorage.removeItem('auditLogsSession');
    setIsAuthenticated(false);
    setPasswordDialogOpen(true);
    setSessionWarningShown(false);
  }, []);

  useEffect(() => {
    const userInfo = getUserInfo();
    if (userInfo) {
      setCurrentUser(userInfo);
      setUserRole(userInfo.role);
    }
  }, []);

  useEffect(() => {
    if (userRole === null) return;

    if (userRole === 'technical') {
      if (!isAuthenticated) {
        storeSession('technical');
        setIsAuthenticated(true);
        setPasswordDialogOpen(false);
        setSessionTimer(SESSION_DURATION_TECHNICAL / 1000);
      }
      setLoading(false);
      return;
    }

    if (isSessionValid()) {
      setIsAuthenticated(true);
      setPasswordDialogOpen(false);
      setLoading(false);
    } else {
      setLoading(false);
    }
  }, [userRole]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isAuthenticated) return;

    const sessionData = sessionStorage.getItem('auditLogsSession');
    if (sessionData) {
      try {
        const { timestamp, role } = JSON.parse(sessionData);
        const duration =
          role === 'technical'
            ? SESSION_DURATION_TECHNICAL
            : SESSION_DURATION_DEFAULT;
        const remaining = duration - (Date.now() - timestamp);
        setSessionTimer(Math.max(0, Math.floor(remaining / 1000)));
      } catch {
        /* ignore */
      }
    }

    const interval = setInterval(() => {
      const sd = sessionStorage.getItem('auditLogsSession');
      if (!sd) {
        clearSession();
        return;
      }

      try {
        const { timestamp, role } = JSON.parse(sd);
        const duration =
          role === 'technical'
            ? SESSION_DURATION_TECHNICAL
            : SESSION_DURATION_DEFAULT;
        const remaining = duration - (Date.now() - timestamp);

        if (remaining <= 0) {
          clearSession();
          setToast({
            message: 'Session expired. Please re-authenticate.',
            type: 'error',
          });
        } else {
          const secondsRemaining = Math.floor(remaining / 1000);
          setSessionTimer(secondsRemaining);

          if (secondsRemaining <= 120 && !sessionWarningShown) {
            setSessionWarningOpen(true);
            setSessionWarningShown(true);
          }
        }
      } catch {
        clearSession();
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isAuthenticated, sessionWarningShown, clearSession]);

  const loadAuditLogs = useCallback(
    async (isRefresh = false) => {
      if (!isAuthenticated) return;

      if (isRefresh) setRefreshing(true);
      else setLoading(true);

      try {
        const response = await axios.get(
          `${API_BASE_URL}/audit-logs`,
          { ...getAuthHeaders(), params: { limit: fetchLimit } },
        );

        if (response.data && Array.isArray(response.data)) {
          setHasMore(response.data.length >= fetchLimit);
          setAuditLogs(
            response.data
              .filter(shouldShowAuditLogEntry)
              .map((log) => ({ ...log, targetName: auditTargetName(log) })),
          );
        } else {
          setAuditLogs([]);
        }
      } catch (error) {
        console.error('Error loading audit logs:', error);
        setAuditLogs([]);
        setToast({ message: 'Failed to load audit logs', type: 'error' });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAuthenticated, fetchLimit],
  );

  useEffect(() => {
    if (isAuthenticated) {
      loadAuditLogs();
    }
  }, [isAuthenticated, loadAuditLogs]);

  useEffect(() => {
    if (!socket || !isAuthenticated) return;

    const handleNewAuditLog = (newLog) => {
      if (!shouldShowAuditLogEntry(newLog)) return;
      setAuditLogs((prev) => {
        if (prev.some((l) => (l.logID ?? l.id) === (newLog.logID ?? newLog.id))) return prev;
        const filled = fillNamesFromLoaded(newLog, prev);
        return [{ ...filled, targetName: auditTargetName(filled) }, ...prev];
      });
    };

    socket.on('auditLogCreated', handleNewAuditLog);
    return () => socket.off('auditLogCreated', handleNewAuditLog);
  }, [socket, isAuthenticated]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    setPage(0);
  }, [actionFilter, moduleFilter, dateFilter, employeeFilter, resultFilter, roleFilter]);

  const uniqueActions = useMemo(
    () =>
      [
        ...new Set(
          auditLogs.map((log) => auditActionGroup(log)).filter(Boolean),
        ),
      ].sort((a, b) => String(a).localeCompare(String(b))),
    [auditLogs],
  );

  const uniqueModules = useMemo(
    () =>
      [...new Set(auditLogs.map((l) => l.table_name).filter(Boolean))].sort(
        (a, b) => String(a).localeCompare(String(b)),
      ),
    [auditLogs],
  );

  const filteredLogs = useMemo(() => {
    let filtered = [...auditLogs];

    if (
      userRole &&
      userRole !== 'administrator' &&
      userRole !== 'admin' &&
      userRole !== 'superadmin' &&
      userRole !== 'technical'
    ) {
      filtered = filtered.filter(
        (log) => log.employeeNumber === currentUser?.employeeNumber,
      );
    }

    if (employeeFilter) {
      const q = employeeFilter.toLowerCase().trim();
      if (q) {
        filtered = filtered.filter((log) => {
          return [
            log.employeeNumber,
            log.actorName,
            log.targetEmployeeNumber,
            log.targetName,
            exportSourceColumns(log).ip,
          ].some((v) => String(v || '').toLowerCase().includes(q));
        });
      }
    }

    if (actionFilter) {
      filtered = filtered.filter(
        (log) => auditActionGroup(log) === actionFilter,
      );
    }

    if (moduleFilter) {
      filtered = filtered.filter(
        (log) =>
          log.table_name?.toLowerCase() === moduleFilter.toLowerCase(),
      );
    }

    if (dateFilter) {
      filtered = filtered.filter((log) => {
        if (!log.timestamp) return false;
        const logDate = new Date(log.timestamp).toISOString().split('T')[0];
        return logDate === dateFilter;
      });
    }

    if (resultFilter) {
      filtered = filtered.filter((log) => auditOutcome(log) === resultFilter);
    }

    // Technical accounts are developers': their rows show only when Technical is picked
    {
      const roleOf = (log) => String(log.actor_role || '').toLowerCase();
      if (roleFilter === 'technical') {
        filtered = filtered.filter((log) => roleOf(log) === 'technical');
      } else {
        filtered = filtered.filter((log) => roleOf(log) !== 'technical');
        if (roleFilter === 'administrator') {
          // "admin" and "administrator" are the same role under different names
          filtered = filtered.filter((log) => ['administrator', 'admin'].includes(roleOf(log)));
        } else if (roleFilter) {
          filtered = filtered.filter((log) => roleOf(log) === roleFilter);
        }
      }
    }

    filtered.sort((a, b) => {
      const dateA = new Date(a.timestamp || 0);
      const dateB = new Date(b.timestamp || 0);
      return dateB - dateA || (Number(b.logID ?? b.id) || 0) - (Number(a.logID ?? a.id) || 0);
    });

    return filtered;
  }, [
    auditLogs,
    userRole,
    currentUser,
    employeeFilter,
    actionFilter,
    moduleFilter,
    dateFilter,
    resultFilter,
    roleFilter,
  ]);

  const pagedLogs = useMemo(() => {
    const start = page * rowsPerPage;
    return filteredLogs.slice(start, start + rowsPerPage);
  }, [filteredLogs, page, rowsPerPage]);

  const handlePasswordSubmit = async () => {
    if (!passwordInput) {
      setPasswordError('Please enter an authorized password.');
      return;
    }

    try {
      const response = await axios.post(
        `${API_BASE_URL}/api/confidential-password/verify`,
        { password: passwordInput, purpose: 'open Audit Logs' },
        getAuthHeaders(),
      );

      if (response.data.verified) {
        setPasswordError('');
        setPasswordDialogOpen(false);
        setIsAuthenticated(true);
        storeSession(userRole);
        setSessionWarningShown(false);
        setToast({
          message: 'Access granted. Your session has started.',
          type: 'success',
        });
        setPasswordInput('');
      } else {
        setPasswordError('Incorrect password. Please try again.');
        setPasswordInput('');
      }
    } catch (error) {
      console.error('Error verifying authorized password:', error);
      setPasswordError(
        error.response?.data?.error ||
          'Failed to verify password. Please try again.',
      );
      setPasswordInput('');
    }
  };

  const handleCloseDialog = () => {
    setPasswordDialogOpen(false);
    navigate(-1);
  };

  const handleExport = () => {
    try {
      const filterParts = [];
      if (employeeFilter) filterParts.push(`Employee: ${employeeFilter}`);
      if (actionFilter) filterParts.push(`Action: ${actionFilter}`);
      if (moduleFilter) filterParts.push(`Module: ${formatModuleName(moduleFilter)}`);
      if (resultFilter) filterParts.push(`Result: ${resultFilter}`);
      if (roleFilter) filterParts.push(`Role: ${roleLabel(roleFilter)}`);
      if (dateFilter) filterParts.push(`Date: ${dateFilter}`);

      downloadStyledExcel({
        filename: `audit-trail-${new Date().toISOString().split('T')[0]}.xls`,
        sheetName: 'Audit Trail',
        title: pageTitle,
        subtitle: isAdmin
          ? 'System-wide activity tracking'
          : 'Personal activity history',
        generatedAt: excelTimestamp(),
        exportedBy: excelExporterName(getUserInfo()),
        recordCount: filteredLogs.length,
        filtersLabel: filterParts.length ? filterParts.join(' | ') : 'None',
        columns: [
          { key: 'when', header: 'When', width: 130, kind: 'mono' },
          { key: 'employeeName', header: 'Employee', width: 160 },
          { key: 'employeeNumber', header: 'Employee No.', width: 110, kind: 'mono' },
          { key: 'role', header: 'Role', width: 110 },
          { key: 'action', header: 'Action', width: 120, kind: 'action' },
          { key: 'module', header: 'Module', width: 150 },
          { key: 'targetName', header: 'Target', width: 150 },
          { key: 'target', header: 'Target Emp. No.', width: 110, kind: 'mono' },
          { key: 'changes', header: 'Changes (Before → After)', width: 300, kind: 'wrap' },
          { key: 'description', header: 'Description', width: 400, kind: 'wrap' },
          { key: 'result', header: 'Result', width: 140 },
          { key: 'endpoint', header: 'Endpoint', width: 220, kind: 'mono' },
          { key: 'ip', header: 'IP Address', width: 120, kind: 'mono' },
          { key: 'device', header: 'Device', width: 160 },
        ],
        rows: filteredLogs.map((log) => ({
          when: formatTimestamp(log.timestamp || log.created_at),
          employeeName: log.actorName || '—',
          employeeNumber: log.employeeNumber || '—',
          role: roleLabel(log.actor_role),
          action: actionBadgeLabel(log),
          module: formatModuleName(log.table_name),
          targetName: log.targetName || '—',
          target: log.targetEmployeeNumber || '—',
          changes: formatAuditChangesText(extractAuditChanges(log)) || '—',
          description: formatAuditDescriptionText(buildAuditDescription(log)),
          ...exportSourceColumns(log),
        })),
      });
      logDownloadAudit({ module: 'Audit Logs', item: 'Audit Trail', format: 'Excel', recordsCount: filteredLogs.length });
      setToast({ message: 'Export downloaded', type: 'success' });
    } catch (err) {
      console.error('Audit trail export failed:', err);
      setToast({ message: 'Failed to generate export', type: 'error' });
    }
  };

  const handleRefresh = () => {
    loadAuditLogs(true);
    setToast({ message: 'Logs refreshed', type: 'success' });
  };

  if (userRole && !accessLoading && !canAccessAuditModule) {
    return (
      <AccessDenied
        title="Access Denied"
        message="Only superadmin and technical roles can open this page by default. Administrator access requires explicit page access permission."
        returnPath="/admin-home"
        returnButtonText="Return to Home"
      />
    );
  }

  if (!userRole || accessLoading || (loading && !isAuthenticated)) {
    return (
      <Box
        sx={{
          minHeight: '70vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <CircularProgress size={28} sx={{ color: T.accent }} />
      </Box>
    );
  }

  if (!isAuthenticated && !isTechnical) {
    return (
      <>
        <style>{GLOBAL_CSS}</style>
        <Dialog
          open={passwordDialogOpen}
          onClose={handleCloseDialog}
          maxWidth="sm"
          fullWidth
          PaperProps={{
            sx: {
              borderRadius: 3,
              overflow: 'hidden',
              border: `1px solid ${T.accentBorder}`,
            },
          }}
        >
          <Box
            sx={{
              px: 3,
              py: 2,
              background: T.headerGrad,
              display: 'flex',
              alignItems: 'center',
              gap: 2,
            }}
          >
            <LockIcon sx={{ fontSize: 28, color: '#fff' }} />
            <Box>
              <Typography
                sx={{ fontWeight: 800, color: '#fff', fontSize: '1.05rem' }}
              >
                Audit Logs Access
              </Typography>
              <Typography sx={{ fontSize: '0.78rem', color: alpha('#fff', 0.85) }}>
                This module requires authorization
              </Typography>
            </Box>
          </Box>

          <DialogContent sx={{ px: 3, pt: 2.5, pb: 1 }}>
            <Alert
              severity="info"
              icon={<Security />}
              sx={{
                mb: 2.5,
                borderRadius: 2,
                bgcolor: T.accentFaint,
                border: `1px solid ${T.accentBorder}`,
                '& .MuiAlert-icon': { color: T.accent },
              }}
            >
              <Typography sx={{ fontWeight: 600, fontSize: '0.85rem', mb: 1 }}>
                Access Control Notice
              </Typography>
              <Typography sx={{ fontSize: '0.78rem', color: T.muted, mb: 0.5 }}>
                • Access is restricted to authorized personnel only
              </Typography>
              <Typography sx={{ fontSize: '0.78rem', color: T.muted, mb: 0.5 }}>
                • Sessions are limited to 10 minutes for security compliance
              </Typography>
              <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>
                • Re-authentication is required upon session expiration
              </Typography>
            </Alert>

            <FieldInput
              autoFocus
              fullWidth
              label="Enter Authorized Password"
              type={showPassword ? 'text' : 'password'}
              value={passwordInput}
              onChange={(e) => {
                setPasswordInput(e.target.value);
                setPasswordError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handlePasswordSubmit();
              }}
              error={!!passwordError}
              helperText={passwordError}
              InputProps={{
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      onClick={() => setShowPassword((v) => !v)}
                      edge="end"
                    >
                      {showPassword ? (
                        <VisibilityOffIcon sx={{ fontSize: 18 }} />
                      ) : (
                        <VisibilityIcon sx={{ fontSize: 18 }} />
                      )}
                    </IconButton>
                  </InputAdornment>
                ),
              }}
            />
          </DialogContent>

          <DialogActions sx={{ px: 3, pb: 2.5, pt: 1 }}>
            <Button
              onClick={handleCloseDialog}
              variant="outlined"
              sx={{
                borderColor: T.accentBorder,
                color: T.accent,
                textTransform: 'none',
                fontWeight: 600,
              }}
            >
              Cancel
            </Button>
            <AccentButton
              variant="contained"
              startIcon={<LockIcon sx={{ fontSize: 16 }} />}
              onClick={handlePasswordSubmit}
              sx={{
                bgcolor: T.accent,
                color: '#fff',
                '&:hover': { bgcolor: T.accentDark },
              }}
            >
              Access
            </AccentButton>
          </DialogActions>
        </Dialog>
      </>
    );
  }

  return (
    <Box
      sx={{
        // Match UsersList page width
        py: { xs: 1, md: 2 },
        mt: { xs: 0, md: -2 },
        mb: { xs: 1, md: 2 },
        width: '100vw',
        maxWidth: '100%',
        position: 'relative',
        left: '64%',
        transform: 'translateX(-63%)',
        px: { xs: 2, sm: 2.5, md: 4 },
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        height: { xs: 'auto', md: 'calc(100vh - 130px)' },
        minHeight: { md: 'calc(100vh - 150px)' },
        overflow: { md: 'hidden' },
      }}
    >
      <style>{GLOBAL_CSS}</style>

      <Snackbar
        open={!!toast}
        autoHideDuration={4000}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        {toast ? (
          <Alert
            severity={toast.type === 'error' ? 'error' : 'success'}
            variant="filled"
            onClose={() => setToast(null)}
            sx={{
              borderRadius: 2,
              fontWeight: 600,
              minWidth: 280,
            }}
          >
            {toast.message}
          </Alert>
        ) : null}
      </Snackbar>

      <Dialog
        open={sessionWarningOpen}
        onClose={() => setSessionWarningOpen(false)}
        maxWidth="xs"
        fullWidth
        PaperProps={{
          sx: {
            borderRadius: 3,
            overflow: 'hidden',
            border: `2px solid ${getTimerColor(sessionTimer)}`,
          },
        }}
      >
        <Box
          sx={{
            px: 3,
            py: 2,
            bgcolor: alpha(getTimerColor(sessionTimer), 0.1),
            borderBottom: `3px solid ${getTimerColor(sessionTimer)}`,
            display: 'flex',
            alignItems: 'center',
            gap: 2,
          }}
        >
          <Warning sx={{ fontSize: 28, color: getTimerColor(sessionTimer) }} />
          <Box>
            <Typography sx={{ fontWeight: 800, fontSize: '1rem', color: T.text }}>
              Session Expiring Soon
            </Typography>
            <Typography sx={{ fontSize: '0.78rem', color: T.muted }}>
              Your access to audit logs will expire shortly
            </Typography>
          </Box>
        </Box>
        <DialogContent sx={{ pt: 2.5 }}>
          <Alert
            severity="warning"
            icon={<Warning />}
            sx={{
              borderRadius: 2,
              bgcolor: alpha(getTimerColor(sessionTimer), 0.05),
              border: `1px solid ${alpha(getTimerColor(sessionTimer), 0.2)}`,
            }}
          >
            <Typography sx={{ fontWeight: 600, mb: 0.5 }}>
              Time Remaining: {formatTimer(sessionTimer)}
            </Typography>
            <Typography sx={{ fontSize: '0.82rem', color: T.muted }}>
              For security purposes, your session will automatically expire.
              {isTechnical
                ? ' Technical accounts have a 30-minute session.'
                : ' Access is limited to 10-minute sessions.'}
            </Typography>
          </Alert>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <AccentButton
            variant="contained"
            onClick={() => setSessionWarningOpen(false)}
            sx={{
              bgcolor: getTimerColor(sessionTimer),
              color: '#fff',
              '&:hover': { bgcolor: getTimerColor(sessionTimer), opacity: 0.9 },
            }}
          >
            Continue
          </AccentButton>
        </DialogActions>
      </Dialog>

      {/* Hero */}
      <SectionCard sx={{ mb: 1.5, flexShrink: 0, width: '100%' }}>
        <Box
          sx={{
            px: 4,
            py: 1.5,
            background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'relative',
            overflow: 'hidden',
            flexWrap: 'wrap',
            gap: 1.5,
          }}
        >
            <Box
              sx={{
                position: 'absolute',
                top: -50,
                right: -50,
                width: 200,
                height: 200,
                borderRadius: '50%',
                background:
                  'radial-gradient(circle,rgba(109,35,35,0.1) 0%,transparent 70%)',
              }}
            />
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 2.5,
                position: 'relative',
                zIndex: 1,
              }}
            >
              <Security sx={{ fontSize: 28, color: T.accent }} />
              <Box>
                <Typography
                  sx={{
                    fontSize: '1.1rem',
                    fontWeight: 900,
                    color: T.accent,
                    lineHeight: 1.2,
                    mb: 0.2,
                  }}
                >
                  {pageTitle}
                </Typography>
                <Typography
                  sx={{
                    fontSize: '0.78rem',
                    color: T.accentMid,
                    fontWeight: 600,
                    opacity: 0.9,
                  }}
                >
                  {isAdmin
                    ? 'System-wide activity tracking and security monitoring'
                    : 'Your personal activity history and access logs'}
                </Typography>
              </Box>
            </Box>

            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                position: 'relative',
                zIndex: 1,
                flexWrap: 'wrap',
              }}
            >
              <Box
                sx={{
                  px: 2,
                  py: 0.6,
                  borderRadius: 6,
                  bgcolor: alpha(T.accent, 0.09),
                  border: `1px solid ${alpha(T.accent, 0.18)}`,
                }}
              >
                <Typography
                  sx={{ fontSize: '0.78rem', color: T.accent, fontWeight: 700 }}
                >
                  {filteredLogs.length} log
                  {filteredLogs.length !== 1 ? 's' : ''}
                </Typography>
              </Box>

              <Tooltip
                title={
                  isTechnical
                    ? 'Technical accounts have a 30-minute session'
                    : 'Access to audit logs is limited to 10-minute sessions'
                }
              >
                <Chip
                  icon={<LockIcon sx={{ fontSize: '14px !important' }} />}
                  label={formatTimer(sessionTimer)}
                  size="small"
                  sx={{
                    height: 28,
                    bgcolor: alpha(getTimerColor(sessionTimer), 0.12),
                    color: getTimerColor(sessionTimer),
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    border: `1px solid ${alpha(getTimerColor(sessionTimer), 0.25)}`,
                    '& .MuiChip-icon': {
                      color: getTimerColor(sessionTimer),
                      animation:
                        sessionTimer <= 120 ? 'pulse 1s infinite' : 'none',
                    },
                  }}
                />
              </Tooltip>

              <Tooltip title="Home">
                <IconButton
                  size="small"
                  onClick={() => navigate('/admin-home')}
                  sx={{
                    width: 34,
                    height: 34,
                    bgcolor: alpha(T.accent, 0.08),
                    border: `1px solid ${alpha(T.accent, 0.18)}`,
                    borderRadius: 1.5,
                    color: T.accent,
                    '&:hover': { bgcolor: alpha(T.accent, 0.14) },
                  }}
                >
                  <Home sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>

              <Tooltip title="Refresh">
                <IconButton
                  size="small"
                  onClick={handleRefresh}
                  disabled={loading || refreshing}
                  sx={{
                    width: 34,
                    height: 34,
                    bgcolor: alpha(T.accent, 0.08),
                    border: `1px solid ${alpha(T.accent, 0.18)}`,
                    borderRadius: 1.5,
                    color: T.accent,
                    '&:hover': { bgcolor: alpha(T.accent, 0.14) },
                  }}
                >
                  {loading || refreshing ? (
                    <CircularProgress size={14} sx={{ color: T.accent }} />
                  ) : (
                    <RefreshIcon sx={{ fontSize: 16 }} />
                  )}
                </IconButton>
              </Tooltip>

              {isAdmin && (
                <AccentButton
                  size="small"
                  variant="contained"
                  startIcon={<DownloadIcon sx={{ fontSize: 14 }} />}
                  onClick={handleExport}
                  sx={{
                    fontSize: '0.78rem',
                    bgcolor: T.accent,
                    color: '#fff',
                    boxShadow: `0 2px 8px ${alpha(T.accent, 0.3)}`,
                    '&:hover': { bgcolor: T.accentDark },
                  }}
                >
                  Export
                </AccentButton>
              )}
            </Box>
          </Box>
        </SectionCard>

        {/* Records */}
        <SectionCard
          sx={{
            width: '100%',
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <Box
            sx={{
              px: 2.5,
              pt: 1.25,
              pb: 1.5,
              borderBottom: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              bgcolor: T.surface,
              flexShrink: 0,
              flexWrap: 'wrap',
              position: 'relative',
              zIndex: 3,
            }}
          >
            <SearchIcon
              sx={{ color: alpha(T.accent, 0.4), fontSize: 17, flexShrink: 0 }}
            />
            <FieldInput
              size="small"
              placeholder="Search employee #, name or IP…"
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              sx={{ minWidth: 160, flex: 1, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
              InputProps={{
                endAdornment: employeeFilter ? (
                  <InputAdornment position="end">
                    <IconButton size="small" onClick={() => setEmployeeFilter('')}>
                      <CloseIcon sx={{ fontSize: 14 }} />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              }}
            />
            <FieldInput
              select
              SelectProps={{ displayEmpty: true }}
              size="small"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              sx={{ minWidth: 140, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
            >
              <MenuItem value="">All Actions</MenuItem>
              {uniqueActions.map((a) => (
                <MenuItem key={a} value={a}>
                  {a}
                </MenuItem>
              ))}
            </FieldInput>
            <FieldInput
              select
              SelectProps={{ displayEmpty: true }}
              size="small"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              sx={{ minWidth: 140, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
            >
              <MenuItem value="">All Modules</MenuItem>
              {uniqueModules.map((m) => (
                <MenuItem key={m} value={m}>
                  {formatModuleName(m)}
                </MenuItem>
              ))}
            </FieldInput>
            <FieldInput
              select
              SelectProps={{ displayEmpty: true }}
              size="small"
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value)}
              sx={{ minWidth: 130, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
            >
              <MenuItem value="">All Results</MenuItem>
              <MenuItem value="success">Successful</MenuItem>
              <MenuItem value="failed">Failed</MenuItem>
              <MenuItem value="denied">Access denied</MenuItem>
            </FieldInput>
            <FieldInput
              select
              SelectProps={{ displayEmpty: true }}
              size="small"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              sx={{ minWidth: 130, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
            >
              <MenuItem value="">All Roles</MenuItem>
              <MenuItem value="superadmin">Superadmin</MenuItem>
              <MenuItem value="administrator">Administrator</MenuItem>
              <MenuItem value="staff">Employee</MenuItem>
              <MenuItem value="technical">Technical</MenuItem>
            </FieldInput>
            <FieldInput
              type="date"
              size="small"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              InputLabelProps={{ shrink: true }}
              sx={{ minWidth: 140, '& .MuiOutlinedInput-root': { bgcolor: '#fff' } }}
            />
          </Box>

          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', position: 'relative' }}>
            {loading && !auditLogs.length ? (
              <Box sx={{ py: 8, textAlign: 'center' }}>
                <Box
                  sx={{
                    width: 32,
                    height: 32,
                    border: `2px solid ${alpha(T.accent, 0.15)}`,
                    borderTopColor: T.accent,
                    borderRadius: '50%',
                    animation: 'spin 0.7s linear infinite',
                    mx: 'auto',
                    mb: 2,
                  }}
                />
                <Typography
                  sx={{ color: T.muted, fontWeight: 500, fontSize: '0.84rem' }}
                >
                  Loading audit logs…
                </Typography>
              </Box>
            ) : (
              <Table
                stickyHeader
                size="small"
                sx={{
                  width: '100%',
                  tableLayout: 'fixed',
                  minWidth: 1100,
                }}
              >
                <TableHead>
                  <TableRow>
                    {[
                      { label: 'When', w: '9%' },
                      { label: 'Employee', w: '12%' },
                      { label: 'Role', w: '9%' },
                      { label: 'Action', w: '9%' },
                      { label: 'Module', w: '10%' },
                      { label: 'Target', w: '12%' },
                      { label: 'Changes', w: '17%' },
                      { label: 'Description', w: '22%' },
                    ].map((h) => (
                      <TableCell key={h.label} sx={{ ...headCellSx, width: h.w }}>
                        {h.label}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pagedLogs.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} align="center" sx={{ py: 8 }}>
                        <History
                          sx={{
                            fontSize: 40,
                            color: alpha(T.accent, 0.25),
                            mb: 1,
                          }}
                        />
                        <Typography
                          sx={{
                            fontWeight: 600,
                            color: T.accent,
                            fontSize: '0.9rem',
                          }}
                        >
                          No audit logs found
                        </Typography>
                        <Typography
                          sx={{ color: T.muted, fontSize: '0.78rem', mt: 0.5 }}
                        >
                          {isAdmin
                            ? 'System activities will be logged here'
                            : 'Your activities will be logged here'}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ) : (
                    pagedLogs.map((log) => {
                      const actionLabel = actionBadgeLabel(log);
                      const actionColor = getActionColor(auditOutputKind(log) ? actionLabel : log.action);
                      const description = buildAuditDescription(log);
                      const { date, time } = formatTimestampParts(
                        log.timestamp || log.created_at,
                      );
                      return (
                        <TableRow
                          key={log.logID ?? log.id ?? `${log.timestamp}-${log.employeeNumber}`}
                          sx={{
                            '&:nth-of-type(even)': { bgcolor: T.rowOdd },
                            '&:hover': { bgcolor: T.rowHover },
                            transition: 'background-color 0.12s ease',
                            borderBottom: `1px solid ${alpha(T.accent, 0.06)}`,
                          }}
                        >
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            <Typography
                              sx={{
                                fontFamily: "'JetBrains Mono', monospace",
                                fontSize: '0.72rem',
                                color: T.text,
                                fontWeight: 600,
                                lineHeight: 1.2,
                              }}
                            >
                              {date}
                            </Typography>
                            {time ? (
                              <Typography
                                sx={{
                                  fontFamily: "'JetBrains Mono', monospace",
                                  fontSize: '0.65rem',
                                  color: T.faint,
                                  mt: 0.2,
                                  lineHeight: 1.2,
                                }}
                              >
                                {time}
                              </Typography>
                            ) : null}
                          </TableCell>
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            <Typography
                              sx={{
                                fontWeight: 600,
                                fontSize: '0.8rem',
                                color: T.text,
                                lineHeight: 1.2,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={log.actorName || ''}
                            >
                              {log.actorName || '—'}
                            </Typography>
                            <Typography
                              sx={{
                                fontFamily: "'JetBrains Mono', monospace",
                                fontSize: '0.65rem',
                                color: T.faint,
                              }}
                            >
                              #{log.employeeNumber || '—'}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            {log.actor_role ? (
                              <Chip
                                size="small"
                                icon={
                                  isAdminRoleName(log.actor_role) ? (
                                    <AdminPanelSettings sx={{ fontSize: '13px !important' }} />
                                  ) : (
                                    <PersonOutline sx={{ fontSize: '13px !important' }} />
                                  )
                                }
                                label={roleLabel(log.actor_role)}
                                sx={{
                                  height: 22,
                                  fontSize: '0.65rem',
                                  fontWeight: 700,
                                  bgcolor: alpha(T.accent, 0.08),
                                  color: T.accent,
                                  border: `1px solid ${alpha(T.accent, 0.15)}`,
                                  maxWidth: '100%',
                                  '& .MuiChip-label': {
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  },
                                }}
                              />
                            ) : (
                              <Typography sx={{ fontSize: '0.75rem', color: T.faint }}>—</Typography>
                            )}
                          </TableCell>
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            <Tooltip title={String(log.action || '')} placement="top">
                              <Box
                                sx={{
                                  display: 'inline-flex',
                                  maxWidth: '100%',
                                  px: 1,
                                  py: 0.2,
                                  borderRadius: '20px',
                                  bgcolor: alpha(actionColor, 0.08),
                                  border: `1px solid ${alpha(actionColor, 0.2)}`,
                                }}
                              >
                                <Typography
                                  sx={{
                                    fontSize: '0.65rem',
                                    fontWeight: 700,
                                    color: actionColor,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {actionLabel}
                                </Typography>
                              </Box>
                            </Tooltip>
                          </TableCell>
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            <Typography
                              sx={{
                                fontSize: '0.78rem',
                                color: T.text,
                                fontWeight: 500,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={formatModuleName(log.table_name)}
                            >
                              {formatModuleName(log.table_name)}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            {log.targetName ? (
                              <Typography
                                sx={{
                                  fontSize: '0.78rem',
                                  color: T.text,
                                  lineHeight: 1.2,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                                title={log.targetName}
                              >
                                {log.targetName}
                              </Typography>
                            ) : null}
                            <Typography
                              sx={{
                                fontFamily: "'JetBrains Mono', monospace",
                                fontSize: log.targetName ? '0.65rem' : '0.72rem',
                                color: log.targetName ? T.faint : T.muted,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {log.targetEmployeeNumber
                                ? `#${log.targetEmployeeNumber}`
                                : '—'}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            <AuditChangesCell changes={extractAuditChanges(log)} />
                          </TableCell>
                          <TableCell sx={{ px: 1.5, py: 1.1, verticalAlign: 'top' }}>
                            <AuditDescriptionCell description={description} />
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            )}
          </Box>

          {hasMore && (
            <Box
              sx={{
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 1.5,
                py: 0.75,
                borderTop: `1px solid ${BD}`,
                bgcolor: SUBTLE,
              }}
            >
              <Typography sx={{ fontSize: '0.75rem', color: T.muted }}>
                Showing the latest {auditLogs.length} entries
              </Typography>
              <Button
                size="small"
                disabled={refreshing || loading}
                onClick={() => setFetchLimit((n) => n + FETCH_CHUNK * 2)}
                sx={{ textTransform: 'none', fontWeight: 600, color: T.accent }}
              >
                Load older logs
              </Button>
            </Box>
          )}

          <TablePagination
            component="div"
            count={filteredLogs.length}
            page={page}
            onPageChange={(_, p) => setPage(p)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
            rowsPerPageOptions={[10, 25, 50, 100]}
            sx={{
              flexShrink: 0,
              borderTop: `1px solid ${BD}`,
              bgcolor: SUBTLE,
              '.MuiTablePagination-selectLabel, .MuiTablePagination-displayedRows':
                {
                  fontSize: '0.78rem',
                  color: T.muted,
                },
            }}
          />
        </SectionCard>
    </Box>
  );
};

export default AuditLogs;
