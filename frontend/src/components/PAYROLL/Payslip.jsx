import API_BASE_URL from '../../apiConfig';
import { jwtDecode } from 'jwt-decode';
import React, {
  useRef,
  forwardRef,
  useState,
  useEffect,
  useMemo,
} from 'react';
import { useLocation } from 'react-router-dom';
import {
  Box,
  Typography,
  Alert,
  Card,
  Button,
  alpha,
  styled,
  Fade,
  Snackbar,
  Grid,
  TextField,
  MenuItem,
  IconButton,
  Tooltip,
  Avatar,
  Modal,
  CircularProgress,
} from '@mui/material';
import WorkIcon from '@mui/icons-material/Work';
import Refresh from '@mui/icons-material/Refresh';
import Download from '@mui/icons-material/Download';
import Person from '@mui/icons-material/Person';
import CalendarToday from '@mui/icons-material/CalendarToday';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import Search from '@mui/icons-material/Search';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import { Close } from '@mui/icons-material';
import axios from 'axios';
import { useSystemSettings } from '../../hooks/useSystemSettings';
import usePageAccess from '../../hooks/usePageAccess';
import AccessDenied from '../AccessDenied';
import usePayrollRealtimeRefresh from '../../hooks/usePayrollRealtimeRefresh';
import { ThreeMonthPayslipDisplay, generatePayslipPDF, payslipFileName } from './payslipTemplate';
import LoadingOverlay from '../LoadingOverlay';
import SuccessfulOverlay from '../SuccessfulOverlay';
import {
  AttendanceFilterMonthHeader,
  AttendanceFilterMonthGrid,
  AttendanceFilterSummaryBox,
  MONTHS_SHORT,
} from '../ATTENDANCE/attendanceFilterLayout';

// ─── Utilities ────────────────────────────────────────────────────────────────
const generateHash = (data) => {
  const str = JSON.stringify(data);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16).toUpperCase();
};

// ─── Design tokens ─────────────────────────────────────────────────────────────
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  accentHover: 'rgba(109,35,35,0.10)',
  headerGrad: 'linear-gradient(180deg,#6d2323 0%,#7e2c2c 100%)',
  rowEven: '#ffffff',
  rowOdd: 'rgba(109,35,35,0.025)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  divider: 'rgba(0,0,0,0.08)',
};

// ─── Styled primitives ─────────────────────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: '0.5px solid rgba(0,0,0,0.09)',
  overflow: 'hidden',
  background: T.surface,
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

const FieldInput = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 8,
    fontSize: '0.875rem',
    backgroundColor: '#fff',
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
    '& .MuiInputBase-input.Mui-disabled': { WebkitTextFillColor: T.text },
  },
  '& .MuiInputLabel-root.Mui-focused': { color: T.accent },
});

// ─── Section label ─────────────────────────────────────────────────────────────
const FormSectionLabel = ({ icon: Icon, children }) => (
  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1.5 }}>
    <Icon sx={{ fontSize: 12, color: alpha(T.accent, 0.45) }} />
    <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.09em', textTransform: 'uppercase', color: alpha(T.accent, 0.45) }}>
      {children}
    </Typography>
  </Box>
);

// ─── Shimmer keyframes ────────────────────────────────────────────────────────
const shimmerKf = `
@keyframes shimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes blink {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.55; }
}`;

const Bone = ({ w = '100%', h = 14, r = 6, sx = {} }) => (
  <Box sx={{
    width: w, height: h, borderRadius: r,
    background: `linear-gradient(90deg,rgba(109,35,35,0.07) 25%,rgba(109,35,35,0.14) 50%,rgba(109,35,35,0.07) 75%)`,
    backgroundSize: '800px 100%',
    animation: 'shimmer 1.6s infinite linear',
    flexShrink: 0, ...sx,
  }} />
);

// ─── Wireframe skeleton ────────────────────────────────────────────────────────
const PayslipWireframe = () => (
  <>
    <style>{shimmerKf}</style>
    <Box sx={{ py: { xs: 2, md: 4 }, mt: { xs: 0, md: -5 }, width: '100vw', maxWidth: '100%', position: 'relative', left: '63%', transform: 'translateX(-61%)', px: { xs: 2, sm: 3, md: 6 } }}>
      <Box sx={{ mb: 3, borderRadius: 3, overflow: 'hidden', border: `1px solid ${T.accentBorder}`, animation: 'blink 2s ease-in-out infinite' }}>
        <Box sx={{ p: 3.5, background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2.5, position: 'relative', overflow: 'hidden' }}>
          <Box sx={{ position: 'absolute', top: -50, right: -50, width: 180, height: 180, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.06)' }} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Box sx={{ width: 52, height: 52, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.12)', flexShrink: 0 }} />
            <Box><Bone w={220} h={18} sx={{ mb: 1 }} /><Bone w={360} h={11} /></Box>
          </Box>
        </Box>
      </Box>
      <Grid container spacing={3}>
        {[4, 8].map((lg, idx) => (
          <Grid item xs={12} lg={lg} key={idx}>
            <Box sx={{ borderRadius: 3, border: `1px solid ${T.accentBorder}`, bgcolor: '#fff', overflow: 'hidden', animation: `blink 2s ease-in-out ${idx * 0.1}s infinite`, height: 'calc(100vh - 280px)' }}>
              <Box sx={{ px: 3.5, py: 2.5, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Box sx={{ width: 28, height: 28, borderRadius: '50%', bgcolor: 'rgba(109,35,35,0.12)' }} />
                <Bone w={lg === 4 ? 160 : 220} h={13} />
              </Box>
              <Box sx={{ p: 3.5, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
                {[100, 160, 120, 140, 110, 130].map((w, i) => (
                  <Box key={i}><Bone w={w} h={10} sx={{ mb: 1 }} /><Box sx={{ height: 40, borderRadius: 2, border: `1px solid ${T.accentBorder}`, bgcolor: '#fafafa' }} /></Box>
                ))}
              </Box>
            </Box>
          </Grid>
        ))}
      </Grid>
    </Box>
  </>
);

// ─── Auth helper ───────────────────────────────────────────────────────────────
const getAuthHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' },
});

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const monthFromLocationState = (val) => {
  if (val === undefined || val === null) return '';
  if (typeof val === 'number' && val >= 0 && val <= 11) return MONTHS[val];
  if (typeof val === 'string' && MONTHS.includes(val)) return val;
  return '';
};

// ─── Error Modal (matches PayslipDistribution) ────────────────────────────────
const ErrorModal = ({ open, onClose, title, message, icon: Icon = ErrorOutlineIcon, iconColor = '#C62828', iconBg = '#FFEBEE' }) => (
  <Modal open={open} onClose={onClose} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2, zIndex: 1500 }}>
    <Fade in={open}>
      <Box sx={{ width: '100%', maxWidth: 420, borderRadius: 3, overflow: 'hidden', boxShadow: '0 24px 64px rgba(0,0,0,0.22)', bgcolor: T.surface, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ px: 3.5, py: 2.5, background: `linear-gradient(180deg,${iconColor} 0%,${alpha(iconColor, 0.82)} 100%)`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative', overflow: 'hidden' }}>
          <Box sx={{ position: 'absolute', top: -40, right: -30, width: 140, height: 140, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.05)' }} />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, position: 'relative', zIndex: 1 }}>
            <Box sx={{ width: 36, height: 36, borderRadius: 2, bgcolor: 'rgba(255,255,255,0.18)', border: '1px solid rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Icon sx={{ fontSize: 17, color: '#fff' }} />
            </Box>
            <Typography sx={{ fontWeight: 700, color: '#fff', fontSize: '0.93rem' }}>{title}</Typography>
          </Box>
          <IconButton onClick={onClose} size="small" sx={{ color: 'rgba(255,255,255,0.75)', position: 'relative', zIndex: 1, '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' } }}>
            <Close sx={{ fontSize: 16 }} />
          </IconButton>
        </Box>
        <Box sx={{ px: 3.5, py: 3 }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
            <Box sx={{ width: 40, height: 40, borderRadius: '50%', bgcolor: iconBg, border: `1px solid ${alpha(iconColor, 0.2)}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, mt: 0.25 }}>
              <Icon sx={{ fontSize: 18, color: iconColor }} />
            </Box>
            <Typography sx={{ fontSize: '0.875rem', color: T.text, lineHeight: 1.65, pt: 0.5, whiteSpace: 'pre-line' }}>{message}</Typography>
          </Box>
        </Box>
        <Box sx={{ px: 3.5, py: 2, borderTop: `1px solid ${T.divider}`, bgcolor: '#f9f9f9', display: 'flex', justifyContent: 'flex-end' }}>
          <AccentButton onClick={onClose} variant="contained" sx={{ fontSize: '0.8rem', bgcolor: T.accent, color: '#fff', boxShadow: `0 2px 10px ${alpha(T.accent, 0.32)}`, '&:hover': { bgcolor: T.accentDark } }}>
            Understood
          </AccentButton>
        </Box>
      </Box>
    </Fade>
  </Modal>
);

// ─── Empty state helper ───────────────────────────────────────────────────────
const EmptyPanel = ({ icon: Icon, title, subtitle }) => (
  <Box sx={{ py: 10, textAlign: 'center' }}>
    <Box sx={{ width: 72, height: 72, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2 }}>
      <Icon sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
    </Box>
    <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: T.muted, mb: 0.5 }}>{title}</Typography>
    <Typography sx={{ fontSize: '0.78rem', color: T.faint }}>{subtitle}</Typography>
  </Box>
);

// ════════════════════════════════════════════════════════════════════════════
const Payslip = forwardRef(({ employee }, ref) => {
  const payslipRef = ref || useRef();
  const location = useLocation();
  const locationState = location?.state || {};

  const [allPayroll, setAllPayroll] = useState([]);
  const [displayEmployee, setDisplayEmployee] = useState(employee || null);
  const [loading, setLoading] = useState(!employee);
  const [error, setError] = useState('');
  const [modal, setModal] = useState({ open: false, type: 'error', message: '' });

  const [selectedMonth, setSelectedMonth] = useState(() => monthFromLocationState(locationState.selectedMonth));
  const [selectedYear, setSelectedYear] = useState(
    locationState.selectedYear !== undefined ? locationState.selectedYear : new Date().getFullYear(),
  );
  const [personID, setPersonID] = useState('');
  const [pageLoading, setPageLoading] = useState(true);

  const [originalPayroll, setOriginalPayroll] = useState([]);
  const [payrollHash, setPayrollHash] = useState('');
  const [fetchedAt, setFetchedAt] = useState(null);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'info' });
  const [alertState, setAlertState] = useState({ open: false, message: '', severity: 'success' });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);

  const currentYear = new Date().getFullYear();
  const years = useMemo(() => {
    const base = Array.from({ length: 6 }, (_, i) => currentYear - i);
    const y = Number(selectedYear);
    if (!Number.isNaN(y) && !base.includes(y)) return [...base, y].sort((a, b) => b - a);
    return base;
  }, [currentYear, selectedYear]);

  const { settings } = useSystemSettings();
  const institutionLogo = settings.institutionLogo || '';
  const dynamicHrisLogo = settings.hrisLogo || '';
  const institutionName = settings.institutionName || 'Institution Name';
  const institutionAddress = settings.institutionAddress || 'Institute Address';
  const certifierName = settings.certifierName || 'Default Certifier';
  const certifierPosition = settings.certifierPosition || 'Default Position';

  const { hasAccess, loading: accessLoading } = usePageAccess('payslip');

  const fetchPayrollData = async () => {
    if (!personID) return;
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE_URL}/PayrollReleasedRoute/released-payroll-detailed`, getAuthHeaders());
      const data = Array.isArray(res.data) ? res.data : [];
      setAllPayroll(data);
      if (data.length > 0) {
        const immutable = Object.freeze(JSON.parse(JSON.stringify(data)));
        setOriginalPayroll(immutable);
        setPayrollHash(generateHash(data));
        setFetchedAt(new Date().toISOString());
      } else {
        setOriginalPayroll([]);
        setPayrollHash('');
        setFetchedAt(null);
      }
    } catch (err) {
      console.error('Error fetching payroll:', err);
      setError('Failed to fetch payroll data. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  usePayrollRealtimeRefresh(() => { if (!employee) fetchPayrollData(); });

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (token) {
      try { setPersonID(jwtDecode(token).employeeNumber); }
      catch (e) { console.error('Token decode error:', e); }
    }
  }, []);

  useEffect(() => { if (!employee) fetchPayrollData(); }, [employee, personID]); // eslint-disable-line

  useEffect(() => {
    if (!personID || allPayroll.length === 0) return;
    if (!selectedMonth) {
      setDisplayEmployee(null);
      return;
    }
    const monthIndex = MONTHS.indexOf(selectedMonth);
    if (monthIndex < 0) return;
    const result = allPayroll.filter((emp) => {
      if (!emp.startDate) return false;
      const d = new Date(emp.startDate);
      return emp.employeeNumber?.toString() === personID.toString() && d.getMonth() === monthIndex && d.getFullYear() === Number(selectedYear);
    });
    setDisplayEmployee(result.length > 0 ? result[0] : null);
  }, [allPayroll, personID, selectedMonth, selectedYear]);

  useEffect(() => {
    if (!accessLoading && !loading) setTimeout(() => setPageLoading(false), 300);
  }, [accessLoading, loading]);

  const myPayrollRows = allPayroll.filter((p) => p.employeeNumber?.toString() === personID.toString());
  const employeeDisplayName =
    displayEmployee?.name ||
    myPayrollRows.find((r) => r.name)?.name ||
    '';
  const filteredPayrollCount = selectedMonth
    ? allPayroll.filter((emp) => {
        if (!emp.startDate) return false;
        const d = new Date(emp.startDate);
        if (emp.employeeNumber?.toString() !== personID.toString()) return false;
        return d.getMonth() === MONTHS.indexOf(selectedMonth) && d.getFullYear() === Number(selectedYear);
      }).length
    : 0;

  // ── Compute the 3 months to display: selected month + 2 prior ────────────
  const threeMonthSlots = useMemo(() => {
    if (!selectedMonth) return [];
    const monthIndex = MONTHS.indexOf(selectedMonth);
    if (monthIndex < 0) return [];
    return [0, 1, 2].map((offset) => {
      let m = monthIndex - offset;
      let y = Number(selectedYear);
      while (m < 0) { m += 12; y -= 1; }
      const label = `${MONTHS[m]} ${y}`;
      const payroll = allPayroll.find((p) => {
        if (!p.startDate || p.employeeNumber?.toString() !== personID.toString()) return false;
        const d = new Date(p.startDate);
        return d.getMonth() === m && d.getFullYear() === y;
      }) || null;
      return { month: m, year: y, label, payroll };
    });
  }, [selectedMonth, selectedYear, allPayroll, personID]);

  // Audit Trail: one "Viewed own Payslip" per month opened — not on realtime refreshes
  const loggedViewKeyRef = useRef('');
  useEffect(() => {
    if (employee || !displayEmployee || !selectedMonth) return;
    const key = `${displayEmployee.employeeNumber}|${selectedMonth}|${selectedYear}`;
    if (loggedViewKeyRef.current === key) return;
    loggedViewKeyRef.current = key;
    const ymd = (v) => (v ? String(v).slice(0, 10) : null);
    axios
      .post(
        `${API_BASE_URL}/PayrollReleasedRoute/log-view`,
        {
          employeeNumber: displayEmployee.employeeNumber,
          periodLabel: `${selectedMonth} ${selectedYear}`,
          periodStart: ymd(displayEmployee.startDate),
          periodEnd: ymd(displayEmployee.endDate),
          monthsShown: threeMonthSlots.filter((s) => s.payroll).map((s) => s.label).join(', '),
        },
        getAuthHeaders(),
      )
      .catch(() => {});
  }, [employee, displayEmployee, selectedMonth, selectedYear, threeMonthSlots]);

  const handleYearChange = (year) => {
    setSelectedYear(year);
  };

  const formatRenderedDays = (v) => { const h = Number(v); if (!isNaN(h) && h > 0) { const d = Math.floor(h / 8), r = h % 8; return `${d} days${r > 0 ? ` & ${r} hrs` : ''}`; } return ''; };
  const slipOpts = {
    institutionLogo, hrisLogo: dynamicHrisLogo, institutionName, institutionAddress, certifierName, certifierPosition,
  };

  const generate3MonthPDF = async (emp) => {
    const s = new Date(emp.startDate);
    const monthsToGet = [0, 1, 2].map((i) => { const d = new Date(s.getFullYear(), s.getMonth() - i, 1); return { month: d.getMonth(), year: d.getFullYear(), label: d.toLocaleString('en-US', { month: 'long', year: 'numeric' }) }; });
    const records = monthsToGet.map(({ month, year, label }) => ({ label, payroll: allPayroll.find((p) => p.employeeNumber === emp.employeeNumber && new Date(p.startDate).getMonth() === month && new Date(p.startDate).getFullYear() === year) }));
    return generatePayslipPDF(records, slipOpts);
  };

  const verifyIntegrity = () => {
    if (!fetchedAt || originalPayroll.length === 0) { setSnackbar({ open: true, message: 'No payroll data loaded. Please search first.', severity: 'warning' }); return false; }
    const ageMs = Date.now() - new Date(fetchedAt).getTime();
    if (ageMs > 30 * 60 * 1000) { setSnackbar({ open: true, message: 'Data is older than 30 minutes. Please refresh.', severity: 'warning' }); return false; }
    if (generateHash(allPayroll) !== payrollHash) { setSnackbar({ open: true, message: 'Integrity check failed. Records may have been modified. Please reload.', severity: 'error' }); return false; }
    return true;
  };

  const downloadPDF = async () => {
    if (!displayEmployee || !verifyIntegrity()) return;
    try {
      setPdfBusy(true);
      const pdf = await generate3MonthPDF(displayEmployee);
      pdf.save(payslipFileName(displayEmployee));
      try { await axios.post(`${API_BASE_URL}/PayrollReleasedRoute/log-print`, { employeeNumber: displayEmployee.employeeNumber }, getAuthHeaders()); }
      catch (e) { console.error('Print audit log error:', e); }
      setSuccessOpen(true);
    } catch (err) {
      console.error('PDF generation error:', err);
      setModal({ open: true, type: 'error', message: 'Failed to generate PDF.' });
    } finally {
      setPdfBusy(false);
    }
  };

  if (pageLoading || accessLoading) return <PayslipWireframe />;
  if (!accessLoading && hasAccess !== true)
    return <AccessDenied title="Access Denied" message="You do not have permission to access Payslip. Contact your administrator to request access." returnPath="/admin-home" returnButtonText="Return to Home" />;

  // ── Has a month been selected and do we have any data to show? ─────────────
  const hasAnySlipData = threeMonthSlots.some((s) => s.payroll !== null);

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <Fade in timeout={400}>
      <Box sx={{ py: { xs: 1, md: 2 }, mt: { xs: 0, md: -2 }, mb: { xs: 1, md: 2 }, width: '100vw', maxWidth: '100%', position: 'relative', left: '63%', transform: 'translateX(-61%)', px: { xs: 2, sm: 3, md: 6 } }}>
        <style>{shimmerKf}</style>

        {/* ── Page Header ── */}
        <SectionCard sx={{ mb: 2, overflow: 'hidden' }}>
          <Box sx={{ px: 4, py: 3, background: 'linear-gradient(135deg,#fdf5f5 0%,#f0dede 100%)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative', overflow: 'hidden' }}>
            <Box sx={{ position: 'absolute', top: -50, right: -50, width: 200, height: 200, borderRadius: '50%', background: 'radial-gradient(circle, rgba(109,35,35,0.1) 0%, transparent 70%)' }} />
            <Box sx={{ position: 'absolute', bottom: -30, left: '30%', width: 150, height: 150, borderRadius: '50%', background: 'radial-gradient(circle, rgba(109,35,35,0.07) 0%, transparent 70%)' }} />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 3, position: 'relative', zIndex: 1 }}>
              <WorkIcon sx={{ fontSize: 32, color: T.accent }} />
              <Box>
                <Typography sx={{ fontSize: '1.25rem', fontWeight: 900, color: T.accent, lineHeight: 1.2, mb: 0.3 }}>Employee Payslip</Typography>
                <Typography sx={{ fontSize: '0.82rem', color: T.accentMid, fontWeight: 700, opacity: 0.9 }}>Employee Portal • View and download your payslip records</Typography>
              </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, position: 'relative', zIndex: 1 }}>
              <Box sx={{ px: 2.5, py: 0.75, borderRadius: 6, bgcolor: alpha(T.accent, 0.1), border: `1px solid ${alpha(T.accent, 0.2)}` }}>
                <Typography sx={{ fontSize: '0.8rem', color: T.accent, fontWeight: 700 }}>
                  {myPayrollRows.length} {myPayrollRows.length === 1 ? 'record' : 'records'}
                </Typography>
              </Box>
              <Tooltip title="Refresh Data">
                <IconButton
                  onClick={() => fetchPayrollData()}
                  size="small"
                  sx={{ bgcolor: alpha(T.accent, 0.08), border: `1px solid ${T.accentBorder}`, color: T.accent, width: 34, height: 34, '&:hover': { bgcolor: alpha(T.accent, 0.15) } }}
                >
                  <Refresh sx={{ fontSize: 17 }} />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>
        </SectionCard>

        {/* ── Alerts ── */}
        {alertState.open && (
          <Alert severity={alertState.severity} onClose={() => setAlertState((a) => ({ ...a, open: false }))} sx={{ mb: 2, borderRadius: 2 }}>
            {alertState.message}
          </Alert>
        )}
        {error && <Alert severity="error" sx={{ mb: 2, borderRadius: 2 }}>{error}</Alert>}

        {/* ── Two-column layout ── */}
        <Fade in timeout={250}>
        <Grid container spacing={2}>

          {/* LEFT: Period selector panel */}
          <Grid item xs={12} lg={3}>
            <SectionCard sx={{ height: 'calc(100vh - 280px)', display: 'flex', flexDirection: 'column' }}>
              <Box sx={{ px: 3.5, py: 1.25, borderBottom: `1px solid ${T.divider}`, display: 'flex', alignItems: 'center', gap: 1.5, bgcolor: T.accentFaint }}>
                <Person sx={{ fontSize: 15, color: T.accent }} />
                <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.accent }}>My Payslip</Typography>
              </Box>

              <Box sx={{ px: 3.5, py: 3, flexGrow: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 0, '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: T.accentBorder, borderRadius: 2 } }}>

                {/* Employee (read-only avatar card — matches Distribution selected employee) */}
                <FormSectionLabel icon={Person}>Employee</FormSectionLabel>
                {personID ? (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 1.75, py: 1.25, mb: 2.5, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
                    <Avatar sx={{ width: 30, height: 30, bgcolor: alpha(T.accent, 0.15), fontSize: '0.78rem', color: T.accent, fontWeight: 700, flexShrink: 0 }}>
                      {(employeeDisplayName?.[0] || personID?.[0] || '?').toUpperCase()}
                    </Avatar>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: T.text, lineHeight: 1.2 }} noWrap>
                        {employeeDisplayName || 'Employee'}
                      </Typography>
                      <Typography sx={{ fontSize: '0.7rem', color: T.muted }}>#{personID}</Typography>
                    </Box>
                    <Box sx={{ px: 0.75, py: 0.2, borderRadius: '4px', bgcolor: alpha(T.accent, 0.08), border: `1px solid ${alpha(T.accent, 0.15)}` }}>
                      <Typography sx={{ fontSize: '0.58rem', color: T.accent, fontWeight: 700, letterSpacing: '0.05em' }}>YOU</Typography>
                    </Box>
                  </Box>
                ) : (
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1.5px dashed ${T.accentBorder}`, borderRadius: 2, py: 1.5, mb: 2.5, bgcolor: alpha(T.accent, 0.02) }}>
                    <Typography sx={{ fontSize: '0.75rem', color: T.faint, fontStyle: 'italic' }}>Loading employee profile…</Typography>
                  </Box>
                )}

                {/* Year */}
                <FormSectionLabel icon={CalendarToday}>Year</FormSectionLabel>
                <Box sx={{ mb: 1.25 }}>
                  <FieldInput
                    fullWidth
                    size="small"
                    select
                    value={selectedYear}
                    onChange={(e) => handleYearChange(Number(e.target.value))}
                    sx={{ '& .MuiOutlinedInput-root': { fontSize: '0.82rem' } }}
                  >
                    {years.map((y) => (
                      <MenuItem key={y} value={y} sx={{ fontSize: '0.82rem' }}>{y}</MenuItem>
                    ))}
                  </FieldInput>
                </Box>

                {/* Month grid — same compact control as DailyTimeRecord */}
                <AttendanceFilterMonthHeader
                  showClear={!!selectedMonth}
                  onClear={() => setSelectedMonth('')}
                />
                <AttendanceFilterMonthGrid
                  months={MONTHS_SHORT}
                  selectedMonth={selectedMonth ? MONTHS.indexOf(selectedMonth) : null}
                  onMonthClick={(idx) => {
                    const m = MONTHS[idx];
                    setSelectedMonth(m === selectedMonth ? '' : m);
                  }}
                />

                <Box sx={{ mt: 1.5 }}>
                  <AttendanceFilterSummaryBox
                    title="Total Records"
                    primary={`${selectedMonth ? filteredPayrollCount : 0} ${(selectedMonth ? filteredPayrollCount : 0) === 1 ? 'record' : 'records'} found`}
                    secondary="Counts loaded payroll entries for the selected month and year."
                  />
                </Box>
              </Box>
            </SectionCard>
          </Grid>

          {/* RIGHT: 3-month payslip preview panel */}
          <Grid item xs={12} lg={9}>
            <SectionCard sx={{ height: 'calc(100vh - 280px)', display: 'flex', flexDirection: 'column' }}>

              {/* Toolbar */}
              <Box sx={{ px: 3.5, py: 2, borderBottom: `1px solid ${T.divider}`, bgcolor: T.accentFaint }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <WorkIcon sx={{ fontSize: 15, color: T.accent }} />
                    <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: T.text }}>
                      {selectedMonth ? `3-Month Payslip View — ${selectedMonth} ${selectedYear} & prior 2 months` : 'Payslip Preview'}
                    </Typography>
                    {selectedMonth && (
                      <Box sx={{ px: 1, py: 0.2, borderRadius: '5px', bgcolor: alpha(T.accent, 0.1), border: `1px solid ${T.accentBorder}` }}>
                        <Typography sx={{ fontSize: '0.62rem', fontWeight: 700, color: T.accent }}>
                          {threeMonthSlots.filter((s) => s.payroll).length} / 3 records
                        </Typography>
                      </Box>
                    )}
                  </Box>
                  {hasAnySlipData && (
                    <AccentButton
                      variant="outlined"
                      size="small"
                      startIcon={pdfBusy ? <CircularProgress size={12} sx={{ color: T.accent }} /> : <Download sx={{ fontSize: '13px !important' }} />}
                      onClick={downloadPDF}
                      disabled={pdfBusy}
                      sx={{ fontSize: '0.78rem', borderColor: T.accentBorder, color: T.accent, '&:hover': { bgcolor: T.accentFaint } }}
                    >
                      {pdfBusy ? 'Generating…' : 'Download PDF'}
                    </AccentButton>
                  )}
                </Box>
              </Box>

              {/* Content */}
              <Box sx={{ flexGrow: 1, overflowY: 'auto', overflowX: 'auto', '&::-webkit-scrollbar': { width: 6, height: 6 }, '&::-webkit-scrollbar-thumb': { bgcolor: T.accentBorder, borderRadius: 2 } }}>

                {!selectedMonth ? (
                  <EmptyPanel
                    icon={CalendarToday}
                    title="Select a Pay Period"
                    subtitle="Choose a month from the left panel to view your 3-month payslip."
                  />
                ) : !hasAnySlipData ? (
                  <EmptyPanel
                    icon={Search}
                    title="No Payslip Found"
                    subtitle={`No record for ${selectedMonth} ${selectedYear} matching your account.`}
                  />
                ) : (
                  <Fade in timeout={250}>
                    <Box>
                      <ThreeMonthPayslipDisplay
                        slots={threeMonthSlots}
                        slipOpts={slipOpts}
                      />
                    </Box>
                  </Fade>
                )}
              </Box>

              {/* Footer info bar */}
              {hasAnySlipData && (
                <Box sx={{ px: 3.5, py: 1.25, borderTop: `1px solid ${T.divider}`, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Download sx={{ fontSize: 13, color: alpha(T.accent, 0.45) }} />
                  <Typography sx={{ fontSize: '0.7rem', color: T.faint }}>
                    Showing {selectedMonth} {selectedYear} and the 2 prior months side-by-side — exactly as they appear in the PDF.
                  </Typography>
                </Box>
              )}
            </SectionCard>
          </Grid>
        </Grid>
        </Fade>

        <ErrorModal
          open={modal.open && modal.type === 'error'}
          onClose={() => setModal({ ...modal, open: false })}
          title="Error"
          message={modal.message || 'An error occurred.'}
        />

        <LoadingOverlay
          open={loading || pdfBusy}
          message={pdfBusy ? 'Generating PDF…' : 'Loading payroll…'}
        />
        <SuccessfulOverlay
          open={successOpen}
          action="download"
          onClose={() => setSuccessOpen(false)}
        />

        <Snackbar open={snackbar.open} autoHideDuration={4000} onClose={() => setSnackbar({ ...snackbar, open: false })} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
          <Alert onClose={() => setSnackbar({ ...snackbar, open: false })} severity={snackbar.severity} sx={{ width: '100%', borderRadius: 2 }}>{snackbar.message}</Alert>
        </Snackbar>
      </Box>
    </Fade>
  );
});

export default Payslip;