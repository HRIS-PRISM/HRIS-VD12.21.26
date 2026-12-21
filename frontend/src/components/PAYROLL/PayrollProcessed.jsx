import { logDownloadAudit, fileFormatOf } from '../../utils/auditOutput';
import { requireConfidential } from '../../utils/confidentialGate';
import API_BASE_URL from '../../apiConfig';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import axios from 'axios';
import {
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  TablePagination,
  Paper,
  Typography,
  Container,
  Box,
  CircularProgress,
  Alert,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  InputAdornment,
  ListSubheader,
} from '@mui/material';
import * as XLSX from 'xlsx';
import LoadingOverlay from '../LoadingOverlay';
import SuccessfulOverlay from '../SuccessfulOverlay';
import { useSystemSettings } from '../../hooks/useSystemSettings';
import usePageAccess from '../../hooks/usePageAccess';
import AccessDenied from '../AccessDenied';
import usePayrollRealtimeRefresh from '../../hooks/usePayrollRealtimeRefresh';
import {
  SHEET_TAB_ORDER_KEY,
  toNum,
  APPENDIX33_SHEETS,
  appendixColumns,
  excelWidthPx,
  sheetDefFor,
  OverflowTip,
  HeadTip,
} from './appendix33Sheet';
import { netAmountDueOf } from '../../utils/payrollCalculator';
import { matchesCategoryLabel, jobOrderFilterItems, jobOrderItemSx } from '../../utils/jobOrderCategoryFilter';
import {
  CloudUpload,
  DeleteForever,
  Delete as DeleteIcon,
  Lock,
  Payment,
  Pending,
  Publish as PublishIcon,
  People as PeopleIcon,
  CheckCircle as CheckCircleIcon,
  TrendingUp as TrendingUpIcon,
  FilterList,
  Refresh,
  Info,
  CalendarToday,
  Close,
  Visibility,
  Compare,
  Edit as EditIcon,
  Description as DescriptionIcon,
  RestartAlt,
  WarningAmberRounded,
} from '@mui/icons-material';
import FormControlLabel from '@mui/material/FormControlLabel';
import Appendix33PreviewDialog from './Appendix33PreviewDialog';
import EmployeeIssueListDialog from './EmployeeIssueListDialog';
import CustomTabTools from './CustomTabTools';
import {
  Grid,
  Card,
  CardContent,
  Chip,
  IconButton,
  Tooltip,
  Modal,
  Avatar,
  Fade,
  styled,
  Snackbar,
  Checkbox,
  Badge,
  Dialog,
  alpha,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import TextField from '@mui/material/TextField';
import BusinessCenterIcon from '@mui/icons-material/BusinessCenter';
import PendingIcon from '@mui/icons-material/Pending';
import BarChartIcon from '@mui/icons-material/BarChart';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DepartmentAutocomplete from '../shared/DepartmentAutocomplete';

// ─── Unified Design Tokens (matching PayrollProcess) ─────────────────────────
const T = {
  accent: '#6d2323',
  accentDark: '#5a1d1d',
  accentMid: '#8B4545',
  accentFaint: 'rgba(109,35,35,0.06)',
  accentBorder: 'rgba(109,35,35,0.14)',
  accentHover: 'rgba(109,35,35,0.10)',
  headerGrad: 'linear-gradient(135deg, #fdf5f5 0%, #f0dede 100%)',
  rowEven: '#ffffff',
  rowOdd: 'rgba(109,35,35,0.025)',
  rowHover: 'rgba(109,35,35,0.055)',
  text: '#1a1a1a',
  muted: '#6b6b6b',
  faint: '#a0a0a0',
  surface: '#ffffff',
  divider: 'rgba(0,0,0,0.08)',
  font: "'Poppins', sans-serif",
};

const payrollShimmerKeyframes = `
@keyframes payrollShimmer {
  0%   { background-position: -800px 0; }
  100% { background-position:  800px 0; }
}
@keyframes payrollPulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.62; }
}
`;


const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: '0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)',
  border: '0.5px solid rgba(0,0,0,0.09)',
  overflow: 'hidden',
  background: T.surface,
  fontFamily: T.font,
});

const FieldInput = styled(TextField)({
  '& .MuiOutlinedInput-root': {
    borderRadius: 8,
    fontSize: '0.875rem',
    backgroundColor: '#fff',
    fontFamily: T.font,
    '& fieldset': { borderColor: T.accentBorder },
    '&:hover fieldset': { borderColor: T.accent },
    '&.Mui-focused fieldset': { borderColor: T.accent, borderWidth: 1.5 },
    '& .MuiInputBase-input.Mui-disabled': { WebkitTextFillColor: T.text },
  },
  '& .MuiInputLabel-root': { fontFamily: T.font },
  '& .MuiInputLabel-root.Mui-focused': { color: T.accent },
});

const AccentButton = styled(Button)({
  borderRadius: 8,
  textTransform: 'none',
  fontWeight: 600,
  fontSize: '0.875rem',
  letterSpacing: '0.01em',
  fontFamily: T.font,
  transition: 'all 0.18s ease',
  '&:hover': { transform: 'translateY(-1px)' },
  '&:active': { transform: 'translateY(0)' },
});

const filterSelectSx = {
  borderRadius: '10px',
  bgcolor: '#fff',
  fontSize: '0.8rem',
  fontFamily: T.font,
  '& .MuiOutlinedInput-notchedOutline': { borderColor: '#e5e7eb' },
  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: T.accentBorder },
  '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
    borderColor: T.accent,
    borderWidth: '1.5px',
  },
};

const globalFontSx = {
  '& *': { fontFamily: `${T.font} !important` },
};

/** Status column: same chip as Payroll Processing / Payroll JO (Released once paid out). */
const STATUS_CHIP_COLORS = {
  Processed: { main: '#4caf50', text: '#2e7d32' },
  Released: { main: '#2563eb', text: '#1d4ed8' },
};
const PayrollStatusChip = ({ status }) => {
  const c = STATUS_CHIP_COLORS[status] || STATUS_CHIP_COLORS.Processed;
  return (
    <Chip
      label={status}
      size="small"
      sx={{
        fontWeight: 700,
        fontSize: '0.65rem',
        fontFamily: T.font,
        bgcolor: alpha(c.main, 0.12),
        color: c.text,
        border: `1px solid ${alpha(c.main, 0.3)}`,
      }}
    />
  );
};

const PayrollProcessed = () => {
  const { settings } = useSystemSettings();
  const { hasAccess, loading: accessLoading } = usePageAccess('payroll-processed');

  const [finalizedData, setFinalizedData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openConfirm, setOpenConfirm] = useState(false);
  const [selectedRow, setSelectedRow] = useState(null);
  const [deleteRemarks, setDeleteRemarks] = useState('');
  const [deleteAcknowledged, setDeleteAcknowledged] = useState(false);
  const [confidentialPasswordInput, setConfidentialPasswordInput] = useState('');
  // Shown under the password field — a toast would sit behind the dialog's backdrop
  const [confidentialPasswordError, setConfidentialPasswordError] = useState('');
  const [openConfidentialPassword, setOpenConfidentialPassword] = useState(false);
  const [page, setPage] = useState(0);
  const [showReport, setShowReport] = useState(true);
  const tabScrollRef = useRef(null);
  const [tabScrollEdge, setTabScrollEdge] = useState({ left: false, right: true });
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [departments, setDepartments] = useState([]);
  const [selectedDepartment, setSelectedDepartment] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filteredFinalizedData, setFilteredFinalizedData] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedRows, setSelectedRows] = useState([]);
  const [overlayLoading, setOverlayLoading] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [successAction, setSuccessAction] = useState('');
  const [openReleaseConfirm, setOpenReleaseConfirm] = useState(false);
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [releasedIdSet, setReleasedIdSet] = useState(new Set());
  const rowStatus = (row) => (releasedIdSet.has(getRecordKey(row)) ? 'Released' : 'Processed');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [summaryData, setSummaryData] = useState({
    totalEmployees: 0,
    processedEmployees: 0,
    totalReleased: 0,
    totalNetSalary: 0,
  });
  const [snackbarOpen, setSnackbarOpen] = useState(false);
  const [snackbarMessage, setSnackbarMessage] = useState('');
  const [snackbarSeverity, setSnackbarSeverity] = useState('error');
  const [payrollFormulasData, setPayrollFormulasData] = useState([]);
  const [activePayrollView, setActivePayrollView] = useState('FULL_VIEW');
  // Bottom tab of the sheet views: 'SUMMARY', 'ALL', 'dept:<code>' or 'cat:<typeName>'.
  const [sheetTab, setSheetTab] = useState('ALL');
  // Custom order of those tabs (keys), shared with Payroll Processing in this browser.
  const [sheetTabOrder, setSheetTabOrder] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SHEET_TAB_ORDER_KEY) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [draggedTab, setDraggedTab] = useState(null);
  const [resetTabsOpen, setResetTabsOpen] = useState(false);
  const [tabsResetNotice, setTabsResetNotice] = useState(false);
  const [dragOverTab, setDragOverTab] = useState(null);
  const saveSheetTabOrder = (keys) => {
    setSheetTabOrder(keys);
    try {
      if (keys.length) localStorage.setItem(SHEET_TAB_ORDER_KEY, JSON.stringify(keys));
      else localStorage.removeItem(SHEET_TAB_ORDER_KEY);
    } catch {
      // Storage blocked: the order still applies until the page is reloaded.
    }
  };
  // Departments / employment categories enabled for Appendix 33 download (the tabs).
  const [downloadScopes, setDownloadScopes] = useState({ departments: [], employmentTypes: [], customTabs: [] });
  // Department Assignment rows (budget target per employee), for tab routing and totals.
  const [budgetAssignments, setBudgetAssignments] = useState([]);
  const [openViewModal, setOpenViewModal] = useState(false);
  const [viewRow, setViewRow] = useState(null);
  const [empCatMap, setEmpCatMap] = useState({});
  const [selectedEmpCat, setSelectedEmpCat] = useState('');
  const [openExportAppendix33, setOpenExportAppendix33] = useState(false);
  // Filled workbook + its rendered sheets, shown before the file is saved.
  const [appendixPreview, setAppendixPreview] = useState(null);
  const [exportMonth, setExportMonth] = useState('');
  const [exportYear, setExportYear] = useState('');
  // '' = all | `dept:CODE` | `emp:TYPE_NAME`
  // Ticked blocks, as 'dept:CODE' / 'emp:TYPE' / 'tab:NAME'. Empty = every enabled block.
  const [exportInclude, setExportInclude] = useState([]);
  const [exportScopes, setExportScopes] = useState({ departments: [], employmentTypes: [] });
  const [skippedListOpen, setSkippedListOpen] = useState(false);
  const [exportAvailability, setExportAvailability] = useState({
    loading: false,
    count: null,
    available: false,
    error: '',
  });

  const exportItemLabel = (value) => {
    if (value.startsWith('tab:')) return `${value.slice(4)} (custom tab)`;
    if (value.startsWith('emp:')) return value.slice(4);
    const code = value.slice(5);
    const match = exportScopes.departments.find((d) => d.code === code);
    return match?.description || code;
  };

  const exportIncludeLabel = (list) => {
    if (!list || list.length === 0) return 'All enabled departments & categories';
    if (list.length === 1) return exportItemLabel(list[0]);
    return `${list.length} tabs selected`;
  };

  const toggleExportInclude = (value) => {
    setExportInclude((prev) => (prev.includes(value) ? prev.filter((v) => v !== value) : [...prev, value]));
  };

  // ── Payroll Month Filter State ──────────────────────────────────────────────
  const currentYear = new Date().getFullYear();
  const payrollYearOptions = Array.from({ length: 7 }, (_, i) => currentYear - 3 + i);
  const payrollMonths = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  const [selectedPayrollYear, setSelectedPayrollYear] = useState(currentYear);
  const [selectedPayrollMonth, setSelectedPayrollMonth] = useState(null);
  const [selectedMonthDays, setSelectedMonthDays] = useState(null);

  const getCalendarDays = (year, month1based) => new Date(year, month1based, 0).getDate();

  const employmentCategoryOptions = useMemo(() => {
    const unique = new Map();
    Object.values(empCatMap).forEach((cat) => {
      if (!cat?.label) return;
      if (!unique.has(cat.label)) {
        unique.set(cat.label, {
          label: cat.label,
          colorHex: cat.colorHex || '#757575',
        });
      }
    });
    return Array.from(unique.values()).sort((a, b) =>
      a.label.localeCompare(b.label),
    );
  }, [empCatMap]);

  const fetchPayrollFormulasData = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/payroll-formulas`, getAuthHeaders());
      setPayrollFormulasData(res.data);
    } catch (err) {
      console.error('Error fetching payroll formulas for tooltips:', err);
    }
  };

  const getFormulaTooltip = (key) => {
    const formula = payrollFormulasData.find((f) => f.formula_key === key);
    if (!formula) return null;
    const expr = formula.formula_expression || '';
    const readable = expr
      .replace(/parseFloat\(item\.(\w+)\s*\|\|\s*0\)/g, '$1')
      .replace(/parseFloat\(([^)]+)\)/g, '$1')
      .replace(/item\.(\w+)/g, '$1')
      .replace(/\s*\|\|\s*0/g, '')
      .replace(/Math\.floor/g, 'Floor')
      .replace(/Math\.ceil/g, 'Ceil')
      .replace(/Math\.round/g, 'Round')
      .replace(/\s+/g, ' ')
      .trim();
    return { readable, description: formula.description || '' };
  };

  const monthOptions = [
    { value: '', label: 'All Months' },
    { value: '01', label: 'January' }, { value: '02', label: 'February' },
    { value: '03', label: 'March' }, { value: '04', label: 'April' },
    { value: '05', label: 'May' }, { value: '06', label: 'June' },
    { value: '07', label: 'July' }, { value: '08', label: 'August' },
    { value: '09', label: 'September' }, { value: '10', label: 'October' },
    { value: '11', label: 'November' }, { value: '12', label: 'December' },
  ];

  const yearOptions = [
    { value: '', label: 'All Years' },
    { value: '2024', label: '2024' }, { value: '2025', label: '2025' }, { value: '2026', label: '2026' },
  ];

  const normalizeDateString = (dateInput) => {
    try {
      if (!dateInput) return '';
      const d = new Date(dateInput);
      if (Number.isNaN(d.getTime())) return String(dateInput);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    } catch (_) { return String(dateInput); }
  };

  const getRecordKey = (record) => {
    const emp = record?.employeeNumber ?? '';
    const start = normalizeDateString(record?.startDate);
    const end = normalizeDateString(record?.endDate);
    return `${emp}-${start}-${end}`;
  };

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } };
  };

  const fetchEmpCatMap = async () => {
    try {
      const res = await axios.get(
        `${API_BASE_URL}/EmploymentCategoryRoutes/employment-category`,
        getAuthHeaders(),
      );
      const map = {};
      (Array.isArray(res.data) ? res.data : []).forEach((item) => {
        if (!item.employeeNumber) return;
        const label =
          item.parentGroup && item.typeName
            ? `${item.parentGroup} | ${item.typeName}`
            : item.categoryLabel || '';
        if (label)
          map[item.employeeNumber.toString()] = {
            label,
            colorHex: item.colorHex || '#757575',
            parentGroup: item.parentGroup || '',
            typeName: item.typeName || '',
          };
      });
      setEmpCatMap(map);
    } catch (err) {
      console.error('Error fetching employment categories:', err);
    }
  };

  const fetchFinalizedPayroll = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/PayrollRoute/payroll-processed`, getAuthHeaders());
      // Job Order records have their own page (PayrollProcessedJO).
      const allData = (Array.isArray(res.data) ? res.data : []).filter(
        (record) => Number(record.isJobOrder) !== 1,
      );

      // Filter by employment category if selected
      let filteredByEmpCat = allData;
      if (selectedEmpCat) {
        filteredByEmpCat = allData.filter((record) => {
          const cat = empCatMap[record.employeeNumber?.toString()];
          return matchesCategoryLabel(cat?.label, selectedEmpCat);
        });
      }
      
      setFinalizedData(filteredByEmpCat);
      setFilteredFinalizedData(filteredByEmpCat);
      setLoading(false);
    } catch (err) {
      console.error('Error fetching finalized payroll:', err);
      setError('An error occurred while fetching the finalized payroll.');
      setLoading(false);
    }
  };

  const fetchReleasedPayroll = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/PayrollReleasedRoute/released-payroll`, getAuthHeaders());
      const releasedKeys = new Set();
      if (Array.isArray(res.data)) res.data.forEach((record) => releasedKeys.add(getRecordKey(record)));
      setReleasedIdSet(releasedKeys);
    } catch (err) { console.error('Error fetching released payroll:', err); }
  };

  const fetchDepartments = async () => {
    try {
      const response = await axios.get(`${API_BASE_URL}/api/department-table`, getAuthHeaders());
      setDepartments(response.data);
    } catch (err) { console.error('Error fetching departments:', err); }
  };

  usePayrollRealtimeRefresh(() => {
    fetchDepartments();
    fetchEmpCatMap();
    fetchFinalizedPayroll();
    fetchReleasedPayroll();
    fetchPayrollFormulasData();
  });

  useEffect(() => { fetchDepartments(); }, []);
  useEffect(() => { fetchEmpCatMap(); }, []);
  useEffect(() => { fetchFinalizedPayroll(); }, [selectedEmpCat, empCatMap]);
  useEffect(() => { fetchReleasedPayroll(); }, []);
  useEffect(() => { fetchPayrollFormulasData(); }, []);
  // Budget assignments (who is on which tab) and the tabs themselves.
  const reloadTabData = (isCancelled = () => false) => {
    axios
      .get(`${API_BASE_URL}/api/department-assignment`, getAuthHeaders())
      .then((res) => {
        if (!isCancelled()) setBudgetAssignments(Array.isArray(res.data) ? res.data : []);
      })
      .catch((err) => console.error('Error fetching department assignments:', err));
    return axios
      .get(`${API_BASE_URL}/PayrollExportRoute/export-appendix33/scopes`, getAuthHeaders())
      .then((res) => {
        if (isCancelled()) return;
        setDownloadScopes({
          departments: Array.isArray(res.data?.departments) ? res.data.departments : [],
          employmentTypes: Array.isArray(res.data?.employmentTypes) ? res.data.employmentTypes : [],
          customTabs: Array.isArray(res.data?.customTabs) ? res.data.customTabs : [],
        });
      })
      .catch((err) => console.error('Error fetching Appendix 33 download scopes:', err));
  };

  useEffect(() => {
    let cancelled = false;
    reloadTabData(() => cancelled);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!openExportAppendix33 || !exportMonth || !exportYear) {
      setExportAvailability({ loading: false, count: null, available: false, error: '' });
      return undefined;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setExportAvailability((prev) => ({ ...prev, loading: true, error: '' }));
      try {
        const params = { month: Number(exportMonth), year: Number(exportYear) };
        if (exportInclude.length) params.scopes = JSON.stringify(exportInclude);
        const res = await axios.get(
          `${API_BASE_URL}/PayrollExportRoute/export-appendix33/availability`,
          { ...getAuthHeaders(), params },
        );
        if (cancelled) return;
        const count = Number(res.data?.count || 0);
        setExportAvailability({
          loading: false,
          count,
          available: Boolean(res.data?.available) && count > 0,
          // employees with payroll but no Budget Department — still exported, warning only
          skippedNoBudget: Number(res.data?.noBudget || 0),
          skippedEmployees: Array.isArray(res.data?.noBudgetEmployees) ? res.data.noBudgetEmployees : [],
          error: res.data?.error || '',
        });
      } catch (err) {
        if (cancelled) return;
        setExportAvailability({
          loading: false,
          count: null,
          available: false,
          error: err?.response?.data?.error || 'Could not check if payroll data is available.',
        });
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [openExportAppendix33, exportMonth, exportYear, exportInclude]);

  useEffect(() => {
    if (filteredFinalizedData.length > 0 && releasedIdSet.size > 0) {
      const totalReleased = filteredFinalizedData.filter((record) => releasedIdSet.has(getRecordKey(record))).length;
      setSummaryData((prev) => ({ ...prev, totalReleased }));
    } else if (filteredFinalizedData.length > 0 && releasedIdSet.size === 0) {
      setSummaryData((prev) => ({ ...prev, totalReleased: 0 }));
    }
  }, [filteredFinalizedData, releasedIdSet]);

  const handleEmpCatChange = (e) => {
    setSelectedEmpCat(e.target.value);
    setPage(0);
  };

  const applyFilters = (department, search, filterDate, month, year, baseData = finalizedData) => {
    let filtered = [...baseData];
    if (department) filtered = filtered.filter((r) => r.department === department);
    if (search) {
      const lower = search.toLowerCase();
      filtered = filtered.filter((r) => (r.name || '').toLowerCase().includes(lower) || (r.employeeNumber || '').toString().toLowerCase().includes(lower));
    }
    if (filterDate) {
      filtered = filtered.filter((record) => {
        const startDate = new Date(record.startDate);
        const endDate = new Date(record.endDate);
        const sel = new Date(filterDate);
        startDate.setHours(0, 0, 0, 0);
        endDate.setHours(23, 59, 59, 999);
        sel.setHours(12, 0, 0, 0);
        return sel >= startDate && sel <= endDate;
      });
    }
    if (month && month !== '') {
      filtered = filtered.filter((r) => {
        if (r.startDate) {
          const d = new Date(r.startDate);
          return String(d.getMonth() + 1).padStart(2, '0') === month;
        }
        return false;
      });
    }
    if (year && year !== '') {
      filtered = filtered.filter((r) => {
        if (r.startDate) return new Date(r.startDate).getFullYear().toString() === year;
        return false;
      });
    }
    setFilteredFinalizedData(filtered);
    setPage(0);
    const totalNet = filtered.reduce((sum, item) => sum + parseFloat(item.netSalary || 0), 0);
    const totalReleasedFiltered = filtered.filter((r) => releasedIdSet.has(getRecordKey(r))).length;
    setSummaryData((prev) => ({
      ...prev,
      totalEmployees: filtered.length,
      processedEmployees: filtered.length,
      totalReleased: totalReleasedFiltered,
      totalNetSalary: totalNet,
    }));
  };

  const handlePayrollMonthClick = (monthIndex) => {
    const year = selectedPayrollYear;
    const month = monthIndex + 1;
    const days = getCalendarDays(year, month);
    const pad = (n) => String(n).padStart(2, '0');
    const rangeStart = `${year}-${pad(month)}-01`;
    const rangeEnd = `${year}-${pad(month)}-${pad(days)}`;
    setSelectedPayrollMonth(monthIndex);
    setSelectedMonthDays(days);
    let base = [...finalizedData];
    if (selectedDepartment) base = base.filter((r) => r.department === selectedDepartment);
    const monthFiltered = base.filter((r) => {
      if (!r.startDate) return false;
      return r.startDate >= rangeStart && r.startDate <= rangeEnd;
    });
    setFilteredFinalizedData(monthFiltered);
    setPage(0);
    const totalNet = monthFiltered.reduce((sum, item) => sum + parseFloat(item.netSalary || 0), 0);
    const totalReleasedFiltered = monthFiltered.filter((r) => releasedIdSet.has(getRecordKey(r))).length;
    setSummaryData((prev) => ({
      ...prev,
      totalEmployees: monthFiltered.length,
      processedEmployees: monthFiltered.length,
      totalReleased: totalReleasedFiltered,
      totalNetSalary: totalNet,
    }));
  };

  const handleClearPayrollMonth = () => {
    setSelectedPayrollMonth(null);
    setSelectedMonthDays(null);
    applyFilters(selectedDepartment, searchTerm, selectedDate, selectedMonth, selectedYear);
  };

  const hasActiveFilters = selectedDepartment || selectedDate || selectedMonth || selectedYear || searchTerm || selectedEmpCat;

  const clearAllFilters = () => {
    setSelectedDepartment('');
    setSelectedEmpCat('');
    setSelectedDate('');
    setSelectedMonth('');
    setSelectedYear('');
    setSearchTerm('');
    setSelectedPayrollMonth(null);
    setSelectedMonthDays(null);
    setFilteredFinalizedData(finalizedData);
    setPage(0);
  };

  const handleDepartmentChange = (event) => {
    const v = event.target.value;
    setSelectedDepartment(v);
    applyFilters(v, searchTerm, selectedDate, selectedMonth, selectedYear);
  };
  const handleSearchChange = (event) => {
    const term = event.target.value;
    setSearchTerm(term);
    applyFilters(selectedDepartment, term, selectedDate, selectedMonth, selectedYear);
  };
  const handleDateChange = (event) => {
    const v = event.target.value;
    setSelectedDate(v);
    applyFilters(selectedDepartment, searchTerm, v, selectedMonth, selectedYear);
  };
  const handleMonthChange = (event) => {
    const v = event.target.value;
    setSelectedMonth(v);
    applyFilters(selectedDepartment, searchTerm, selectedDate, v, selectedYear);
  };
  const handleYearChange = (event) => {
    const v = event.target.value;
    setSelectedYear(v);
    applyFilters(selectedDepartment, searchTerm, selectedDate, selectedMonth, v);
  };

  const handleChangePage = (event, newPage) => setPage(newPage);
  const handleChangeRowsPerPage = (event) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const handleDelete = async (rowId) => {
    setOverlayLoading(true);
    try {
      setFinalizedData((prev) => prev.filter((item) => item.id !== rowId));
      setFilteredFinalizedData((prev) => prev.filter((item) => item.id !== rowId));
      await axios.delete(`${API_BASE_URL}/PayrollRoute/payroll-processed/${rowId}`, getAuthHeaders());
      setTimeout(() => {
        setOverlayLoading(false);
        setSuccessAction('delete');
        setSuccessOpen(true);
        setTimeout(() => setSuccessOpen(false), 2500);
      }, 2500);
    } catch (error) {
      console.error('Error deleting payroll data:', error);
      setOverlayLoading(false);
      fetchFinalizedPayroll();
      alert('Failed to delete record. Please try again.');
    }
  };

  const initiateDelete = (rowOrIds) => {
    if (Array.isArray(rowOrIds)) {
      const hasReleased = rowOrIds.some((id) => {
        const record = filteredFinalizedData.find((item) => item.id === id);
        if (!record) return false;
        return releasedIdSet.has(getRecordKey(record));
      });
      if (hasReleased) { alert('Cannot delete records that are already released.'); return; }
      setSelectedRow({ isBulk: true, ids: rowOrIds });
    } else {
      const key = getRecordKey(rowOrIds);
      if (releasedIdSet.has(key)) { alert('This record is already released and cannot be deleted.'); return; }
      setSelectedRow(rowOrIds);
    }
    setDeleteRemarks('');
    setDeleteAcknowledged(false);
    setOpenConfirm(true);
  };

  const DELETE_REMARKS_MIN = 5;
  const canConfirmDelete = deleteAcknowledged && deleteRemarks.trim().length >= DELETE_REMARKS_MIN;

  const handleCancelDelete = () => {
    setOpenConfirm(false);
    setDeleteRemarks('');
    setDeleteAcknowledged(false);
    setSelectedRow(null);
  };

  const handleConfirm = () => {
    if (!canConfirmDelete) return;
    setOpenConfirm(false);
    setOpenConfidentialPassword(true);
  };

  // After a delete: the success overlay first, then a reminder that the record is editable again.
  const finishDelete = (count) => {
    setTimeout(() => {
      setOverlayLoading(false);
      setSuccessAction('delete');
      setSuccessOpen(true);
      setTimeout(() => {
        setSuccessOpen(false);
        setSnackbarSeverity('info');
        setSnackbarMessage(
          count > 1
            ? `${count} payroll records were returned to Payroll Processing. You can edit them there again.`
            : 'The payroll record was returned to Payroll Processing. You can edit it there again.',
        );
        setSnackbarOpen(true);
      }, 2500);
    }, 2500);
  };

  const handleConfidentialPasswordSubmit = async () => {
    if (!confidentialPasswordInput) {
      setConfidentialPasswordError('Please enter the confidential password.');
      return;
    }
    setConfidentialPasswordError('');
    // Whose payroll the password is for — the Target of the authorization audit entry
    const targetRows = selectedRow?.isBulk
      ? selectedRow.ids.map((id) => filteredFinalizedData.find((item) => item.id === id)).filter(Boolean)
      : selectedRow ? [selectedRow] : [];
    try {
      const response = await axios.post(
        `${API_BASE_URL}/api/confidential-password/verify`,
        {
          password: confidentialPasswordInput,
          purpose: 'delete processed payroll',
          targetEmployeeNumbers: targetRows.map((r) => r.employeeNumber),
          targetName: targetRows.length === 1 ? targetRows[0].name || null : null,
        },
        getAuthHeaders(),
      );
      if (response.data.verified) {
        setOpenConfidentialPassword(false);
        setConfidentialPasswordInput('');
        setOverlayLoading(true);
        try {
          if (selectedRow.isBulk) {
            const deletableIds = selectedRow.ids.filter((id) => {
              const record = filteredFinalizedData.find((item) => item.id === id);
              if (!record) return false;
              return !releasedIdSet.has(getRecordKey(record));
            });
            if (deletableIds.length === 0) { setOverlayLoading(false); alert('All selected records are already released and cannot be deleted.'); return; }
            setFinalizedData((prev) => prev.filter((item) => !deletableIds.includes(item.id)));
            setFilteredFinalizedData((prev) => prev.filter((item) => !deletableIds.includes(item.id)));
            await Promise.all(deletableIds.map((id) => axios.delete(
              `${API_BASE_URL}/PayrollRoute/payroll-processed/${id}`,
              { ...getAuthHeaders(), data: { remarks: deleteRemarks.trim() } },
            )));
            finishDelete(deletableIds.length);
            setSelectedRows([]);
          } else {
            const key = getRecordKey(selectedRow);
            if (releasedIdSet.has(key)) { setOverlayLoading(false); alert('This record is already released and cannot be deleted.'); return; }
            setFinalizedData((prev) => prev.filter((item) => item.id !== selectedRow.id));
            setFilteredFinalizedData((prev) => prev.filter((item) => item.id !== selectedRow.id));
            await axios.delete(
              `${API_BASE_URL}/PayrollRoute/payroll-processed/${selectedRow.id}`,
              { ...getAuthHeaders(), data: { employeeNumber: selectedRow.employeeNumber, name: selectedRow.name, remarks: deleteRemarks.trim() } },
            );
            finishDelete(1);
          }
        } catch (error) {
          console.error('Error deleting record:', error);
          setOverlayLoading(false);
          fetchFinalizedPayroll();
          setSnackbarSeverity('error');
          setSnackbarMessage(error.response?.data?.message || 'Failed to delete record(s). Please try again.');
          setSnackbarOpen(true);
        } finally {
          setSelectedRow(null);
          setDeleteRemarks('');
          setDeleteAcknowledged(false);
        }
      } else {
        setConfidentialPasswordError('Incorrect password. Please try again.');
        setConfidentialPasswordInput('');
      }
    } catch (error) {
      console.error('Error verifying confidential password:', error);
      setConfidentialPasswordError(error.response?.data?.error || 'Failed to verify password. Please try again.');
      setConfidentialPasswordInput('');
    }
  };

  const handleConfidentialPasswordCancel = () => {
    setOpenConfidentialPassword(false);
    setConfidentialPasswordInput('');
    setConfidentialPasswordError('');
    setSelectedRow(null);
    setDeleteRemarks('');
    setDeleteAcknowledged(false);
  };

  const handleViewRecord = (row) => {
    setViewRow(row);
    setOpenViewModal(true);
  };

  const handleCloseViewModal = () => {
    setOpenViewModal(false);
    setViewRow(null);
  };

  const handleReleasePayroll = async () => {
    if (selectedRows.length === 0) { alert('Please select payroll records to release.'); return; }
    setOpenReleaseConfirm(false);
    setOverlayLoading(true);
    try {
      const unreleasedSelectedIds = selectedRows.filter((id) => {
        const record = finalizedData.find((item) => item.id === id) || filteredFinalizedData.find((item) => item.id === id);
        if (!record) return false;
        return !releasedIdSet.has(getRecordKey(record));
      });
      if (unreleasedSelectedIds.length === 0) { alert('All selected records are already released.'); setOverlayLoading(false); return; }
      const keysToAdd = unreleasedSelectedIds.map((id) => {
        const record = finalizedData.find((item) => item.id === id) || filteredFinalizedData.find((item) => item.id === id);
        if (!record) return null;
        return getRecordKey(record);
      }).filter(Boolean);
      const response = await axios.post(
        `${API_BASE_URL}/PayrollReleasedRoute/release-payroll`,
        { payrollIds: unreleasedSelectedIds, releasedBy: localStorage.getItem('username') || 'System' },
        getAuthHeaders(),
      );
      if (response.data) {
        setFinalizedData((prev) => prev.filter((item) => !unreleasedSelectedIds.includes(item.id)));
        setFilteredFinalizedData((prev) => prev.filter((item) => !unreleasedSelectedIds.includes(item.id)));
        setReleasedIdSet((prev) => new Set([...(prev instanceof Set ? Array.from(prev) : []), ...keysToAdd]));
        setSelectedRows((prev) => prev.filter((id) => !unreleasedSelectedIds.includes(id)));
        setTimeout(() => {
          setOverlayLoading(false);
          setSuccessAction('release');
          setSuccessOpen(true);
          setTimeout(() => { setSuccessOpen(false); window.location.href = '/payroll-released'; }, 2500);
        }, 2500);
      }
    } catch (error) {
      console.error('Error releasing payroll:', error);
      setOverlayLoading(false);
      alert('Failed to release payroll records. Please try again.');
    }
  };

  const initiateRelease = () => {
    if (selectedRows.length === 0) { alert('Please select payroll records to release.'); return; }
    setOpenReleaseConfirm(true);
  };

  const handleExportToExcel = async () => {
    if (filteredFinalizedData.length === 0) { alert('No data to export.'); return; }
    if (!(await requireConfidential('exportPayroll', 'export processed payroll data'))) return;
    const getMonthName = (dateString) => {
      if (!dateString) return 'Unknown';
      const date = new Date(dateString);
      const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
      return months[date.getMonth()];
    };
    const getYear = (dateString) => {
      if (!dateString) return new Date().getFullYear();
      return new Date(dateString).getFullYear();
    };
    const firstDate = filteredFinalizedData[0]?.startDate;
    const monthName = getMonthName(firstDate);
    const year = getYear(firstDate);
    const toNumber = (value) => {
      if (value === null || value === undefined || value === '') return '';
      const cleaned = String(value).replace(/[₱,\s]/g, '');
      const num = parseFloat(cleaned);
      return isNaN(num) ? value : num;
    };
    const headers = ['No.','Department','Employee Number','Start Date','End Date','Name','Position','Rate NBC 594',"NBC DIFF'L 597",'Increment','Gross Salary','ABS','H','M','Net Salary','Withholding Tax','Total GSIS Deductions','Total Pag-ibig Deductions','PhilHealth','Total Other Deductions','Total Deductions','1st Pay','2nd Pay','RT Ins.','EC','Status'];
    const excelDataArray = [];
    const title = `Payroll Processed - ${monthName} ${year}`;
    excelDataArray.push([title, ...Array(headers.length - 1).fill('')]);
    excelDataArray.push(Array(headers.length).fill(''));
    excelDataArray.push(headers);
    filteredFinalizedData.forEach((row, index) => {
      excelDataArray.push([index + 1, row.department || '', row.employeeNumber || '', row.startDate || '', row.endDate || '', row.name || '', row.position || '', toNumber(row.rateNbc594), toNumber(row.nbcDiffl597), toNumber(row.increment), toNumber(row.grossSalary), toNumber(row.abs), row.h || 0, row.m || 0, toNumber(row.netSalary), toNumber(row.withholdingTax), toNumber(row.totalGsisDeds), toNumber(row.totalPagibigDeds), toNumber(row.PhilHealthContribution), toNumber(row.totalOtherDeds), toNumber(row.totalDeductions), toNumber(row.pay1st), toNumber(row.pay2nd), toNumber(row.rtIns), toNumber(row.ec), rowStatus(row)]);
    });
    const worksheet = XLSX.utils.aoa_to_sheet(excelDataArray);
    const workbook = XLSX.utils.book_new();
    if (!worksheet['!merges']) worksheet['!merges'] = [];
    worksheet['!merges'].push({ s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } });
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Processed Payroll');
    XLSX.writeFile(workbook, `PayrollProcessed_${monthName}_${year}.xlsx`);
    logDownloadAudit({ module: 'Payroll Processed', item: `Processed Payroll (${monthName} ${year})`, format: 'Excel' });
  };

  // Errors may come back as a Blob (when a file was requested) or as JSON (preview), so
  // both are read the same way before the message is shown.
  const readExportError = async (err) => {
    let parsed = err?.response?.data;
    if (parsed instanceof Blob) {
      try {
        parsed = JSON.parse(await parsed.text());
      } catch {
        return 'Export failed.';
      }
    }
    if (parsed && typeof parsed === 'object') {
      if (parsed.unmapped?.length) {
        const list = parsed.unmapped.map((u) => `${u.department} (${u.count})`).join(', ');
        return `${parsed.error} Unmapped: ${list}`;
      }
      if (parsed.overflows?.length) {
        const list = parsed.overflows
          .map((o) => `${o.department} needs ${o.needed} rows (template holds ${o.capacity})`)
          .join('; ');
        return `${parsed.error} ${list}`;
      }
      if (parsed.error) return parsed.error;
    }
    return err?.message || 'Export failed.';
  };

  const openAppendix33ExportModal = async () => {
    const now = new Date();
    setExportMonth(selectedMonth || String(now.getMonth() + 1).padStart(2, '0'));
    setExportYear(selectedYear || String(now.getFullYear()));
    setExportInclude([]);
    setExportAvailability({ loading: true, count: null, available: false, error: '' });
    setOpenExportAppendix33(true);
    try {
      const res = await axios.get(
        `${API_BASE_URL}/PayrollExportRoute/export-appendix33/scopes`,
        getAuthHeaders(),
      );
      const scopes = {
        departments: Array.isArray(res.data?.departments) ? res.data.departments : [],
        employmentTypes: Array.isArray(res.data?.employmentTypes) ? res.data.employmentTypes : [],
      };
      setExportScopes(scopes);
      if (selectedDepartment && scopes.departments.some((d) => d.code === selectedDepartment)) {
        setExportInclude([`dept:${selectedDepartment}`]);
      }
    } catch (err) {
      console.error('Error fetching Appendix 33 download scopes:', err);
      setExportScopes({ departments: [], employmentTypes: [] });
    }
  };

  // Fills the EARIST Appendix 33 template on the server for the month, year, and
  // department / employment category chosen in the download modal, and shows it in the
  // preview first. The preview carries the generated file, so Download saves exactly
  // the workbook that was previewed.
  const handleExportAppendix33 = async () => {
    if (!exportMonth || !exportYear) {
      setSnackbarSeverity('error');
      setSnackbarMessage('Choose a month and year for the payroll workbook.');
      setSnackbarOpen(true);
      return;
    }
    if (exportAvailability.loading) return;
    if (exportAvailability.count === 0) return;
    if (!(await requireConfidential('exportPayroll', 'download the Appendix 33 payroll'))) return;

    setOverlayLoading(true);
    try {
      const payload = {
        month: Number(exportMonth),
        year: Number(exportYear),
      };
      if (exportInclude.length) payload.scopes = exportInclude;

      const response = await axios.post(
        `${API_BASE_URL}/PayrollExportRoute/export-appendix33`,
        { ...payload, preview: true },
        getAuthHeaders(),
      );

      const data = response.data || {};
      if (!data.file) throw new Error('The server did not return a workbook.');
      if (!data.filename) data.filename = `EARIST_Payroll_${exportYear}_${exportMonth}.xlsm`;

      setOpenExportAppendix33(false);
      setOverlayLoading(false);
      setAppendixPreview(data);
    } catch (err) {
      setOverlayLoading(false);
      const message = await readExportError(err);
      if (err?.response?.status === 404) {
        // keep the left-out list from the availability check so it can still be opened
        setExportAvailability((prev) => ({
          loading: false,
          count: 0,
          available: false,
          error: message,
          skippedNoBudget: prev.skippedNoBudget,
          skippedEmployees: prev.skippedEmployees,
        }));
        return;
      }
      setOpenExportAppendix33(false);
      setSnackbarSeverity('error');
      setSnackbarMessage(message);
      setSnackbarOpen(true);
    }
  };

  // Sends the cell edits made in the preview to the server, which patches the
  // workbook and returns it redrawn. Resolves to the updated preview data.
  const handleApplyAppendixEdits = async (edits, renames) => {
    const current = appendixPreview;
    const res = await axios.post(
      `${API_BASE_URL}/PayrollExportRoute/export-appendix33/edit`,
      { file: current.file, edits, renames },
      getAuthHeaders(),
    );
    const updated = {
      ...current,
      file: res.data.file,
      preview: res.data.preview,
      previewError: res.data.previewError || '',
    };
    setAppendixPreview(updated);
    return updated;
  };

  // Saves the previewed workbook (the bytes the preview was drawn from).
  const handleDownloadAppendixPreview = (latest) => {
    // The dialog passes the workbook after any preview edits were applied.
    const data = latest && latest.file ? latest : appendixPreview;
    if (!data?.file) return;
    const binary = window.atob(data.file);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const filename = data.filename;
    const url = window.URL.createObjectURL(new Blob([bytes], { type: data.mime || 'application/vnd.ms-excel.sheet.macroEnabled.12' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    logDownloadAudit({ module: 'Payroll Processed', item: 'Appendix 33 Payroll', format: fileFormatOf(filename), fileName: filename });
    link.remove();
    window.URL.revokeObjectURL(url);

    setAppendixPreview(null);
    setSuccessAction('download');
    setSuccessOpen(true);
    const skipped = Number(data.noBudget || 0);
    const skippedNote = skipped > 0
      ? `${skipped} employee${skipped === 1 ? ' has' : 's have'} no Budget Department; included under their department / category.`
      : '';
    if (data.template || skippedNote) {
      setSnackbarSeverity(skippedNote ? 'warning' : 'success');
      setSnackbarMessage([
        data.template ? `Exported using: ${data.template}.` : '',
        skippedNote,
      ].filter(Boolean).join(' '));
      setSnackbarOpen(true);
    }
    setTimeout(() => setSuccessOpen(false), 2500);
  };

  if (accessLoading) {
    return (
      <>
        <style>{payrollShimmerKeyframes}</style>
        <Box sx={{ py: 4, px: 6, fontFamily: T.font }}>
          <CircularProgress sx={{ color: T.accent }} />
        </Box>
      </>
    );
  }
  if (!accessLoading && hasAccess !== true) {
    return (
      <AccessDenied
        title="Access Denied"
        message="You do not have permission to access Payroll Processed. Contact your administrator to request access."
        returnPath="/admin-home"
        returnButtonText="Return to Home"
      />
    );
  }

  const computedRows = filteredFinalizedData.map((item) => {
    return {
      ...item,
      netSalary: (parseFloat(item.netSalary) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      netAmountDue: netAmountDueOf(item),
    };
  });

  const fmt = (v, dec = 2) =>
    (parseFloat(String(v ?? '').replace(/,/g, '')) || 0).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });

  const getLwopDisplay = (row) => {
    const start = row.startDate ? new Date(row.startDate) : null;
    const end = row.endDate ? new Date(row.endDate) : null;
    const validStart = start && !Number.isNaN(start.getTime());
    const validEnd = end && !Number.isNaN(end.getTime());

    let monthLabel = 'N/A';
    let calendarDays = 30;

    if (validStart && validEnd) {
      const s = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const e = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      const from = s <= e ? s : e;
      const to = s <= e ? e : s;
      calendarDays = Math.floor((to - from) / 86400000) + 1;
      monthLabel = to.toLocaleString('en-US', { month: 'short' }).toUpperCase();
    } else {
      const d = validStart ? start : validEnd ? end : null;
      if (d) {
        monthLabel = d.toLocaleString('en-US', { month: 'short' }).toUpperCase();
        calendarDays = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      }
    }

    // Appendix 33 WTAX column G: gross amount earned ÷ calendar days (same as Payroll Processing).
    const rate = toNum(row.grossSalary);
    const rateText = rate.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const formulaRate = toNum(row.lwopRatePerDay);
    const lwopValue =
      formulaRate > 0 ? formulaRate : calendarDays > 0 ? rate / calendarDays : 0;
    const valueText = lwopValue.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

    return {
      value: lwopValue,
      valueText,
      formulaText: `${rateText} / ${monthLabel} (${calendarDays} days)`,
    };
  };

  const formatEmployeeName = (name) => {
    const raw = String(name || '').trim();
    if (!raw) return '';
    if (raw.includes(',')) {
      const [surname = '', rest = ''] = raw.split(',');
      const parts = rest.trim().split(/\s+/).filter(Boolean);
      const firstName = parts[0] || '';
      const middleInitial = parts[1] ? `${parts[1].charAt(0)}.` : '';
      return `${surname.trim()}, ${firstName}${middleInitial ? `, ${middleInitial}` : ''}`.toUpperCase();
    }
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return parts[0].toUpperCase();
    const surname = parts[parts.length - 1];
    const firstName = parts[0];
    const middleInitial = parts.length > 2 ? `${parts[1].charAt(0)}.` : '';
    return `${surname}, ${firstName}${middleInitial ? `, ${middleInitial}` : ''}`.toUpperCase();
  };


  /**
   * Payroll report above the filters. Counts the rows the open tab shows, so it
   * follows every filter (search, department, category, date, month) and the
   * bottom tab. Called at render time, after scopeRows / activeSheetTab are known.
   */
  /** Value of one Appendix 33 column for a payroll row. */
  const appendixCellValue = (col, row, serial) => {
    if (col.field) return row[col.field];
    return col.get(row, { rate: getLwopDisplay(row).value, serial });
  };

  const peso = (n) =>
    `₱${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const reportStats = () => {
    const rows = scopeRows;
    const sum = (field) => rows.reduce((acc, row) => acc + toNum(row[field]), 0);
    const released = rows.filter((row) => releasedIdSet.has(getRecordKey(row))).length;
    const awaiting = rows.length - released;
    const pct = (n) => (rows.length ? Math.round((n / rows.length) * 100) : 0);
    const gross = sum('grossSalary');
    const deductions = sum('totalDeductions');
    const net = sum('netSalary');
    const selectedHere = rows.filter((row) => selectedRows.includes(row.id)).length;

    const tab = scopeTabs.find((t) => t.key === activeSheetTab);
    const assigned = activeSheetTab === 'SUMMARY' ? null : tabTotalFor(activeSheetTab);
    const scope = tab
      ? { label: tab.title, color: tab.color }
      : activeSheetTab === 'SUMMARY'
        ? { label: 'All departments & categories', color: '#217346' }
        : { label: 'All employees', color: '#475569' };

    const first = rows[0] || computedRows[0];
    const start = first?.startDate ? new Date(first.startDate) : null;
    const period =
      start && !Number.isNaN(start.getTime())
        ? start.toLocaleString('en-US', { month: 'long', year: 'numeric' })
        : null;

    const deptName = selectedDepartment
      ? departments.find((d) => d.code === selectedDepartment)?.description || selectedDepartment
      : null;
    const filters = [
      searchTerm && `Search: “${searchTerm}”`,
      deptName && `Department: ${deptName}`,
      selectedEmpCat && `Category: ${selectedEmpCat}`,
      selectedDate && `Date: ${selectedDate}`,
    ].filter(Boolean);

    return {
      scope,
      period,
      filters,
      cards: [
        {
          label: 'Total Employees',
          value:
            assigned != null
              ? `${rows.length.toLocaleString('en-US')} / ${assigned.toLocaleString('en-US')}`
              : rows.length.toLocaleString('en-US'),
          icon: PeopleIcon,
          color: T.accent,
          progress: assigned ? Math.min(100, Math.round((rows.length / assigned) * 100)) : undefined,
          note:
            assigned != null
              ? `On payroll of ${assigned.toLocaleString('en-US')} assigned · ${selectedHere} selected`
              : `${selectedHere} selected`,
        },
        {
          label: 'Awaiting Release',
          value: awaiting.toLocaleString('en-US'),
          icon: CheckCircleIcon,
          color: '#2E7D32',
          progress: pct(awaiting),
          note: awaiting > 0 ? `${pct(awaiting)}% still to release` : 'All released',
        },
        {
          label: 'Released',
          value: released.toLocaleString('en-US'),
          icon: PublishIcon,
          color: '#2563eb',
          progress: pct(released),
          note: `${pct(released)}% of employees`,
        },
        {
          label: 'Total Net Salary',
          value: peso(net),
          icon: TrendingUpIcon,
          color: T.accent,
          note: `Gross ${peso(gross)} − Deductions ${peso(deductions)}`,
        },
      ],
      totals: [
        { label: 'Gross Salary', value: gross },
        { label: 'Absences', value: sum('abs') },
        { label: 'Withholding Tax', value: sum('withholdingTax') },
        { label: 'Total Deductions', value: deductions },
        { label: '1st Pay', value: sum('pay1st') },
        { label: '2nd Pay', value: sum('pay2nd') },
      ],
    };
  };

  // ── Appendix 33 sheet views, drawn as the Excel worksheet ─────────────────
  // Same headings, merges, input fills and number format as
  // backend/templates/EARIST_Appendix33.xlsm: the three-row merged header,
  // accounting-format cells (zero → "-") and a SUM row. The tabs underneath are
  // the workbook's blocks: SUMMARY, ALL, then one tab per department /
  // employment category enabled for Appendix 33 download.
  const XL = {
    font: "'Times New Roman', Times, serif",
    line: '#000',
    strip: '#f2f2f2',
    stripLine: '#c6c6c6',
    stripText: '#595959',
    green: '#217346',
    inputFill: { WTAX: '#93cddd', PAY: '#dce6f2', DEDS: '#dce6f2' },
  };
  const XL_CHECK_W = 44;
  const XL_STATUS_W = 124;
  const XL_ACTIONS_W = 124;
  const XL_ROW_H = 40;
  // Office theme tab colours, cycled for department tabs.
  const XL_TAB_COLORS = [
    '#4472c4', '#ed7d31', '#70ad47', '#ffc000', '#5b9bd5',
    '#a5a5a5', '#264478', '#9e480e', '#43682b', '#997300', '#7030a0', '#c00000',
  ];

  const isInputCol = (col) => col.input ?? (!col.f && !col.constant);

  /** Excel accounting format _(* #,##0.00_): zero shows "-", negatives in brackets. */
  const formatAccounting = (value) => {
    const n = toNum(value);
    if (Math.abs(n) < 0.005) return '-';
    const s = Math.abs(n).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return n < 0 ? `(${s})` : s;
  };

  // ── Download blocks (tabs) ────────────────────────────────────────────────
  // Same routing as the export: each employee goes to the tab of their Budget
  // Department (Department Assignment, latest row per employee). A budget target
  // that is not enabled falls back to the employee's own department when that one
  // is enabled. No budget target = left out of the download ('none').
  const budgetMatchKey = (code, type) => {
    const c = String(code || '').trim();
    if (String(type || '').trim().toLowerCase() === 'custom_tab') return `tab:${c.toUpperCase()}`;
    if (String(type || '').trim().toLowerCase() === 'employment_category') {
      const sep = c.lastIndexOf('|');
      return `cat:${(sep > -1 ? c.slice(sep + 1) : c).trim().toUpperCase()}`;
    }
    return `dept:${c.toUpperCase()}`;
  };
  const latestBudgetByEmp = new Map();
  budgetAssignments.forEach((a) => {
    const emp = String(a.employeeNumber ?? '').trim();
    if (!emp) return;
    const prev = latestBudgetByEmp.get(emp);
    if (!prev || Number(a.id) > Number(prev.id)) latestBudgetByEmp.set(emp, a);
  });
  /** Employees whose budget target is each tab (match key → count): the "of N". */
  const budgetTotals = new Map();
  latestBudgetByEmp.forEach((a) => {
    if (!String(a.budgetCode || '').trim()) return;
    const k = budgetMatchKey(a.budgetCode, a.budgetType);
    budgetTotals.set(k, (budgetTotals.get(k) || 0) + 1);
  });
  const rowScopeKey = (row) => {
    const a = latestBudgetByEmp.get(String(row.employeeNumber ?? '').trim());
    // No Budget Department: the export still includes the employee, under their own
    // department's tab.
    if (!a || !String(a.budgetCode || '').trim()) {
      return tabKeyByMatch.get(`dept:${String(row.department || '').trim().toUpperCase()}`) || 'none';
    }
    const target = tabKeyByMatch.get(budgetMatchKey(a.budgetCode, a.budgetType));
    if (target) return target;
    return tabKeyByMatch.get(`dept:${String(row.department || '').trim().toUpperCase()}`) || 'none';
  };
  const catColor = (typeName) =>
    Object.values(empCatMap).find((c) => c.typeName === typeName)?.colorHex || '#7f7f7f';
  const scopeTabs = [
    ...downloadScopes.departments.map((d, i) => ({
      key: `dept:${d.code}`,
      match: `dept:${String(d.code).trim().toUpperCase()}`,
      label: d.code,
      title: String(d.description || d.code).toUpperCase(),
      color: XL_TAB_COLORS[i % XL_TAB_COLORS.length],
    })),
    ...downloadScopes.employmentTypes.map((e) => ({
      key: `cat:${e.typeName}`,
      match: `cat:${String(e.typeName).trim().toUpperCase()}`,
      label: e.typeName,
      title: `${String(e.typeName).toUpperCase()}${e.parentGroup ? ` (${e.parentGroup})` : ''}`,
      color: catColor(e.typeName),
    })),
    // Tabs added by name: three sheets "<name>-WTAX / -PAY / -DEDS" in the download.
    ...(downloadScopes.customTabs || []).map((c, i) => ({
      key: `tab:${c.name}`,
      match: `tab:${String(c.name).trim().toUpperCase()}`,
      label: c.name,
      title: `${c.name} (custom tab)`,
      color: XL_TAB_COLORS[(i + 5) % XL_TAB_COLORS.length],
    })),
  ];
  const tabKeyByMatch = new Map(scopeTabs.map((t) => [t.match, t.key]));
  scopeTabs.forEach((t) => {
    t.total = budgetTotals.get(t.match) || 0;
  });
  const allTabsTotal = scopeTabs.reduce((acc, t) => acc + t.total, 0);
  /** Assigned employees for a tab key ('ALL' = every enabled tab); null when unknown. */
  const tabTotalFor = (key) => {
    if (key === 'ALL') return allTabsTotal || null;
    const t = scopeTabs.find((x) => x.key === key);
    return t && t.total ? t.total : null;
  };
  const activeSheetTab =
    sheetTab === 'SUMMARY' || scopeTabs.some((t) => t.key === sheetTab) ? sheetTab : 'ALL';
  const scopeRows =
    activeSheetTab === 'ALL' || activeSheetTab === 'SUMMARY'
      ? computedRows
      : computedRows.filter((row) => rowScopeKey(row) === activeSheetTab);

  const sheetSx = {
    border: `1px solid ${XL.stripLine}`,
    bgcolor: '#fff',
    '& table, & table *': {
      fontFamily: `${XL.font} !important`,
      textTransform: 'uppercase',
    },
    // Column headers and the Status column use Poppins; the numbers stay Times.
    '& table .xl-head, & table .xl-head *, & table .xl-side, & table .xl-side *': {
      fontFamily: `${T.font} !important`,
    },
    '& table .xl-head': { fontSize: '9.5pt !important' },
    '& table': {
      borderCollapse: 'separate',
      borderSpacing: 0,
      tableLayout: 'fixed',
      fontSize: '12pt',
      color: '#000',
    },
    '& td': { p: 0, boxSizing: 'border-box', overflow: 'hidden' },
    '& .MuiChip-root': { height: 24 },
    '& .MuiChip-label': { fontSize: '10pt !important' },
    '& .xl-head': {
      borderRight: `1px solid ${XL.line}`,
      borderBottom: `1px solid ${XL.line}`,
      bgcolor: '#fff',
      fontWeight: 700,
      fontSize: '12pt',
      lineHeight: 1.15,
      textAlign: 'center',
      verticalAlign: 'middle',
      px: '3px',
      whiteSpace: 'normal',
    },
    '& .xl-head.top': { borderTop: `1px solid ${XL.line}` },
    '& .xl-cell': {
      borderRight: `1px solid ${XL.line}`,
      borderBottom: `1px solid ${XL.line}`,
      bgcolor: '#fff',
      px: '6px',
      whiteSpace: 'nowrap',
      textOverflow: 'ellipsis',
      verticalAlign: 'middle',
    },
    '& .xl-check': {
      borderRight: `1px solid ${XL.line}`,
      borderLeft: `1px solid ${XL.line}`,
      borderBottom: `1px solid ${XL.line}`,
      bgcolor: '#fff',
      textAlign: 'center',
      verticalAlign: 'middle',
    },
    '& .xl-check.top': { borderTop: `1px solid ${XL.line}` },
    '& .xl-first': { borderLeft: `1px solid ${XL.line}` },
    '& .xl-num': { textAlign: 'right' },
    '& .xl-int': { textAlign: 'center' },
    '& .xl-bold': { fontWeight: 700 },
    '& .xl-gap td': { border: 0, bgcolor: '#fff' },
    '& .xl-total .xl-cell': {
      borderTop: `1px solid ${XL.line}`,
      borderBottom: `3px double ${XL.line}`,
      fontWeight: 700,
    },
    '& .xl-total .xl-check': { borderTop: `1px solid ${XL.line}` },
    '& .xl-side': { bgcolor: '#fafafa', borderLeft: `2px solid ${XL.stripLine}` },
  };

  const stick = (top, left, right, z) => ({
    position: 'sticky',
    ...(top != null ? { top } : {}),
    ...(left != null ? { left } : {}),
    ...(right != null ? { right } : {}),
    zIndex: z,
  });

  /** Release / navigation buttons; stacked full width inside the report panel. */
  const renderPayrollActions = (stacked) => (
    <>
      <Tooltip title="Releasing publishes the payslips across the system. Employees are notified and can view them on their Payslip page." arrow>
        <span style={stacked ? { display: 'block' } : undefined}>
          <AccentButton
            variant="contained"
            fullWidth={stacked}
            startIcon={<PublishIcon sx={{ fontSize: '16px !important' }} />}
            onClick={initiateRelease}
            disabled={selectedRows.length === 0}
            sx={{ bgcolor: T.accent, color: '#fff', fontSize: '0.74rem', px: 2, height: 36, boxShadow: `0 2px 8px ${alpha(T.accent, 0.3)}`, '&:hover': { bgcolor: T.accentDark }, '&:disabled': { bgcolor: alpha(T.accent, 0.3), color: alpha('#fff', 0.6) } }}
          >
            Release Selected ({selectedRows.length})
          </AccentButton>
        </span>
      </Tooltip>
      <AccentButton
        variant="outlined"
        fullWidth={stacked}
        onClick={() => (window.location.href = '/payroll-table')}
        startIcon={<Pending sx={{ fontSize: '16px !important' }} />}
        sx={{ bgcolor: '#fff', borderColor: T.accentBorder, color: T.accent, fontSize: '0.74rem', px: 2, height: 36, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent } }}
      >
        View Pending Payroll
      </AccentButton>
      <AccentButton
        variant="outlined"
        fullWidth={stacked}
        onClick={() => (window.location.href = '/payroll-released')}
        startIcon={<BusinessCenterIcon sx={{ fontSize: '16px !important' }} />}
        sx={{ bgcolor: '#fff', borderColor: T.accentBorder, color: T.accent, fontSize: '0.74rem', px: 2, height: 36, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent } }}
      >
        View Released Payroll
      </AccentButton>
    </>
  );

  /** Rows-per-page + page controls, shown right under the sheet and above the tabs. */
  const renderPager = () => (
    <Box sx={{ display: 'flex', justifyContent: 'flex-end', borderTop: `1px solid ${T.divider}`, bgcolor: '#fff', px: 1.5 }}>
      <TablePagination
        component="div"
        count={scopeRows.length}
        page={page}
        onPageChange={handleChangePage}
        rowsPerPage={rowsPerPage}
        onRowsPerPageChange={handleChangeRowsPerPage}
        rowsPerPageOptions={[10, 20, 50, 100]}
        sx={{
          border: 'none',
          minHeight: 0,
          '& .MuiToolbar-root': { minHeight: 36, pl: 1 },
          '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows, & .MuiTablePagination-select': { fontSize: '0.72rem', fontWeight: 600, color: T.muted, fontFamily: T.font, m: 0 },
          '& .MuiTablePagination-input': { mr: 1.5, ml: 0.5, border: `1px solid ${T.accentBorder}`, borderRadius: '8px', bgcolor: '#fff', '&:hover': { borderColor: T.accent } },
          '& .MuiTablePagination-select': { py: '4px !important', pl: '10px !important' },
          '& .MuiTablePagination-selectIcon': { color: T.accent },
        }}
      />
    </Box>
  );

  /**
   * Block tabs under every sheet. Drag a tab onto another to reorder; the order
   * is remembered in this browser (new departments / categories go at the end).
   */
  const renderSheetTabs = () => {
    const countFor = (key) =>
      key === 'ALL'
        ? computedRows.length
        : computedRows.filter((row) => rowScopeKey(row) === key).length;
    const defaultTabs = [
      { key: 'SUMMARY', label: 'Summary', title: 'Totals per department / employment category', color: XL.green },
      { key: 'ALL', label: 'All', title: 'Every employee on this payroll', color: '#475569' },
      ...scopeTabs,
    ];
    const rank = (t, i) => {
      const saved = sheetTabOrder.indexOf(t.key);
      return saved >= 0 ? saved : sheetTabOrder.length + i;
    };
    const tabs = defaultTabs
      .map((t, i) => ({ t, r: rank(t, i) }))
      .sort((a, b) => a.r - b.r)
      .map(({ t }) => t);
    const moveTab = (fromKey, toKey) => {
      if (!fromKey || fromKey === toKey) return;
      const order = tabs.map((t) => t.key);
      const movingRight = order.indexOf(fromKey) < order.indexOf(toKey);
      const keys = order.filter((k) => k !== fromKey);
      // Dropped tab lands after the target when moving right, before it when moving left.
      keys.splice(keys.indexOf(toKey) + (movingRight ? 1 : 0), 0, fromKey);
      saveSheetTabOrder(keys);
    };
    const customOrder = sheetTabOrder.length > 0;

    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 1.25,
          py: 1,
          bgcolor: '#f8fafc',
          borderTop: `1px solid ${XL.stripLine}`,
          fontFamily: T.font,
        }}
      >
        {/* Excel-style tab scroll buttons */}
        <Box sx={{ display: 'flex', flexShrink: 0, gap: 0.25 }}>
          {[
            ['Scroll tabs left', -1, ChevronLeftIcon, tabScrollEdge.left],
            ['Scroll tabs right', 1, ChevronRightIcon, tabScrollEdge.right],
          ].map(([label, dir, Icon, enabled]) => (
            <Box
              key={label}
              component="button"
              type="button"
              aria-label={label}
              title={label}
              disabled={!enabled}
              onClick={() => tabScrollRef.current?.scrollBy({ left: dir * 240, behavior: 'smooth' })}
              sx={{
                width: 28,
                height: 34,
                border: 'none',
                bgcolor: 'transparent',
                display: 'grid',
                placeItems: 'center',
                color: enabled ? '#1a1a1a' : '#b8b8b8',
                cursor: enabled ? 'pointer' : 'default',
                '&:hover': { color: enabled ? T.accent : '#b8b8b8' },
              }}
            >
              <Icon sx={{ fontSize: 22 }} />
            </Box>
          ))}
        </Box>
        <Box
          ref={tabScrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const left = el.scrollLeft > 2;
            const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
            setTabScrollEdge((p) => (p.left === left && p.right === right ? p : { left, right }));
          }}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.25,
            overflowX: 'auto',
            flex: 1,
            minWidth: 0,
            p: 0.4,
            borderRadius: '10px',
            bgcolor: T.accentFaint,
            border: `1px solid ${T.accentBorder}`,
            '&::-webkit-scrollbar': { height: 5 },
            '&::-webkit-scrollbar-thumb': { background: '#cbd5e1', borderRadius: 3 },
          }}
        >
          {tabs.map((t) => {
            const active = activeSheetTab === t.key;
            const count = t.key === 'SUMMARY' ? null : countFor(t.key);
            const isDragging = draggedTab === t.key;
            const isDropTarget = dragOverTab === t.key && draggedTab && draggedTab !== t.key;
            return (
              <Tooltip
              key={t.key}
              title={
                t.key === 'SUMMARY' || tabTotalFor(t.key) == null
                  ? t.title
                  : `${t.title}: ${countFor(t.key)} on this payroll of ${tabTotalFor(t.key)} assigned in Department Assignment`
              }
              arrow
              placement="top"
              enterDelay={400}
            >
                <Box
                  component="button"
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    setDraggedTab(t.key);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', t.key);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverTab !== t.key) setDragOverTab(t.key);
                  }}
                  onDragLeave={() => dragOverTab === t.key && setDragOverTab(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    moveTab(draggedTab || e.dataTransfer.getData('text/plain'), t.key);
                    setDraggedTab(null);
                    setDragOverTab(null);
                  }}
                  onDragEnd={() => {
                    setDraggedTab(null);
                    setDragOverTab(null);
                  }}
                  onClick={() => {
                    setSheetTab(t.key);
                    setPage(0);
                  }}
                  sx={{
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.875,
                    height: 28,
                    px: 1.5,
                    borderRadius: '8px',
                    border: 'none',
                    bgcolor: active ? t.color : 'transparent',
                    color: active ? '#fff' : T.accent,
                    fontFamily: T.font,
                    fontSize: '0.68rem',
                    letterSpacing: '0.04em',
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                    cursor: isDragging ? 'grabbing' : 'pointer',
                    opacity: isDragging ? 0.45 : 1,
                    boxShadow: active ? `0 2px 8px ${alpha(t.color, 0.35)}` : 'none',
                    outline: isDropTarget ? `2px dashed ${t.color}` : 'none',
                    outlineOffset: 2,
                    transition: 'background-color .15s, box-shadow .15s, transform .15s',
                    '&:hover': {
                      bgcolor: active ? t.color : alpha(t.color, 0.1),
                    },
                    '&:focus-visible': { outline: `2px solid ${t.color}`, outlineOffset: 2 },
                  }}
                >
                  <Box
                    component="span"
                    sx={{
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      flexShrink: 0,
                      bgcolor: active ? '#fff' : t.color,
                    }}
                  />
                  {t.label}
                  {count != null && (() => {
                    const assigned = tabTotalFor(t.key);
                    return (
                    <Box
                      component="span"
                      sx={{
                        minWidth: 20,
                        height: 20,
                        px: 0.75,
                        borderRadius: 10,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        bgcolor: active ? 'rgba(255,255,255,0.22)' : alpha(t.color, 0.12),
                        color: active ? '#fff' : t.color,
                      }}
                    >
                      {assigned != null ? `${count} / ${assigned}` : count}
                    </Box>
                    );
                  })()}
                </Box>
              </Tooltip>
            );
          })}
        </Box>
        <Box
          sx={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 0.25,
            ml: 1,
            p: 0.4,
            borderRadius: '10px',
            bgcolor: T.accentFaint,
            border: `1px solid ${T.accentBorder}`,
            // One segmented strip: the tool buttons lose their own boxes.
            '& .MuiButton-root': {
              height: 28,
              minWidth: 0,
              px: 1.5,
              borderRadius: '8px',
              border: 'none',
              bgcolor: 'transparent',
              fontSize: '0.68rem',
              fontWeight: 800,
              letterSpacing: '0.04em',
              boxShadow: 'none',
              '&:hover': { bgcolor: T.accentHover, border: 'none' },
              '&.Mui-disabled': { bgcolor: 'transparent', border: 'none' },
              '& .MuiButton-startIcon': { mr: 0.5, '& svg': { fontSize: 16 } },
            },
          }}
        >
          <CustomTabTools
            customTabs={downloadScopes.customTabs || []}
            activeTabKey={activeSheetTab}
            rows={computedRows}
            tabLabelOfRow={(row) => scopeTabs.find((t) => t.key === rowScopeKey(row))?.label || ''}
            accent={T.accent}
            onChanged={(info = {}) => {
              reloadTabData().then(() => {
                if (info.added) setSheetTab(`tab:${info.added}`);
                if (info.removed && activeSheetTab === `tab:${info.removed}`) setSheetTab('ALL');
              });
            }}
          />
          <Box component="span" sx={{ fontSize: '0.64rem', color: T.muted, fontFamily: T.font, px: 1, whiteSpace: 'nowrap' }}>
            Drag tabs to reorder
          </Box>
          <Tooltip title={customOrder ? 'Put the tabs back in their default order' : 'Tabs are already in their default order'} arrow>
            <span>
              <Button
                variant="outlined"
                size="medium"
                startIcon={<RestartAlt />}
                disabled={!customOrder}
                onClick={() => setResetTabsOpen(true)}
                sx={{
                  height: 34,
                  px: 1.5,
                  borderRadius: '9px',
                  textTransform: 'none',
                  fontFamily: T.font,
                  fontSize: '13px',
                  fontWeight: 700,
                  color: T.accent,
                  borderColor: T.accentBorder,
                  bgcolor: '#fff',
                  '&:hover': { borderColor: T.accent, bgcolor: T.accentFaint },
                }}
              >
                Reset order
              </Button>
            </span>
          </Tooltip>
        </Box>

        <Dialog
          open={resetTabsOpen}
          onClose={() => setResetTabsOpen(false)}
          maxWidth={false}
          aria-labelledby="reset-tabs-title"
          aria-describedby="reset-tabs-desc"
          PaperProps={{
            sx: {
              width: 420,
              maxWidth: 'calc(100vw - 32px)',
              borderRadius: '16px',
              border: 'none',
              overflow: 'hidden',
              boxShadow: '0 24px 64px rgba(15,23,42,0.24)',
            },
          }}
        >
          <Box sx={{ px: 3.5, pt: 3.5, pb: 3, textAlign: 'center', fontFamily: T.font }}>
            <Box
              sx={{
                width: 56,
                height: 56,
                mx: 'auto',
                mb: 2,
                borderRadius: '50%',
                display: 'grid',
                placeItems: 'center',
                bgcolor: T.accentFaint,
                border: `1px solid ${T.accentBorder}`,
              }}
            >
              <RestartAlt sx={{ fontSize: 28, color: T.accent }} />
            </Box>
            <Typography
              id="reset-tabs-title"
              sx={{ fontFamily: T.font, fontSize: '1.15rem', fontWeight: 700, color: T.text, mb: 1 }}
            >
              Reset tab order?
            </Typography>
            <Typography
              id="reset-tabs-desc"
              sx={{ fontFamily: T.font, fontSize: '0.88rem', lineHeight: 1.6, color: T.muted }}
            >
              The tabs will go back to their default order. Your custom arrangement
              will be removed from this browser.
            </Typography>

            <Box
              sx={{
                mt: 2.25,
                p: 1.5,
                borderRadius: '12px',
                bgcolor: '#f8fafc',
                border: '1px solid #e2e8f0',
              }}
            >
              <Typography
                sx={{
                  fontFamily: T.font,
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#94a3b8',
                  mb: 1,
                }}
              >
                Default order
              </Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 0.75 }}>
                {['Summary', 'All', 'Departments', 'Employment categories'].map((label, i) => (
                  <Box
                    key={label}
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.75,
                      px: 1.25,
                      py: 0.5,
                      borderRadius: '8px',
                      bgcolor: '#fff',
                      border: '1px solid #e2e8f0',
                      fontFamily: T.font,
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      color: '#334155',
                    }}
                  >
                    <Box
                      component="span"
                      sx={{
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        display: 'grid',
                        placeItems: 'center',
                        fontSize: '0.66rem',
                        fontWeight: 700,
                        bgcolor: T.accentFaint,
                        color: T.accent,
                      }}
                    >
                      {i + 1}
                    </Box>
                    {label}
                  </Box>
                ))}
              </Box>
            </Box>

            <Typography sx={{ fontFamily: T.font, fontSize: '0.76rem', color: '#94a3b8', mt: 1.75 }}>
              Payroll data is not affected.
            </Typography>
          </Box>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 1.25,
              px: 3.5,
              pb: 3,
            }}
          >
            <Button
              variant="outlined"
              onClick={() => setResetTabsOpen(false)}
              sx={{
                height: 42,
                borderRadius: '10px',
                textTransform: 'none',
                fontFamily: T.font,
                fontSize: '0.9rem',
                fontWeight: 600,
                color: '#334155',
                borderColor: '#cbd5e1',
                '&:hover': { borderColor: '#94a3b8', bgcolor: '#f8fafc' },
              }}
            >
              Cancel
            </Button>
            <Button
              variant="contained"
              disableElevation
              autoFocus
              onClick={() => {
                saveSheetTabOrder([]);
                setResetTabsOpen(false);
                setTabsResetNotice(true);
              }}
              sx={{
                height: 42,
                borderRadius: '10px',
                textTransform: 'none',
                fontFamily: T.font,
                fontSize: '0.9rem',
                fontWeight: 700,
                bgcolor: T.accent,
                '&:hover': { bgcolor: T.accentDark },
              }}
            >
              Reset order
            </Button>
          </Box>
        </Dialog>

        <Snackbar
          open={tabsResetNotice}
          autoHideDuration={3000}
          onClose={() => setTabsResetNotice(false)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert
            severity="success"
            variant="filled"
            onClose={() => setTabsResetNotice(false)}
            sx={{ fontFamily: T.font }}
          >
            Tab order reset to default.
          </Alert>
        </Snackbar>
      </Box>
    );
  };

  const renderAppendixSheetTable = (viewKey) => {
    const sheetDef = sheetDefFor(viewKey);
    const columns = appendixColumns(sheetDef);
    const rows = scopeRows;
    const fillFor = (col) =>
      XL.inputFill[col.srcSheet ? APPENDIX33_SHEETS[col.srcSheet].sheet : sheetDef.sheet];
    const selectable = Boolean(sheetDef.selectable);
    const gutterW = selectable ? XL_CHECK_W : 0;
    // Selection is by record id; released records can no longer be selected.
    const selKey = (row) => row.id;
    const selectableKeys = rows
      .filter((row) => !releasedIdSet.has(getRecordKey(row)))
      .map(selKey);
    const allSelected =
      selectableKeys.length > 0 && selectableKeys.every((k) => selectedRows.includes(k));
    const someSelected = !allSelected && selectableKeys.some((k) => selectedRows.includes(k));
    const toggleRow = (k) =>
      setSelectedRows((prev) => (prev.includes(k) ? prev.filter((id) => id !== k) : [...prev, k]));
    const xlCheckbox = (props) => (
      <Checkbox
        size="small"
        {...props}
        sx={{
          p: 0,
          color: '#8a8a8a',
          '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: XL.green },
          '& svg': { fontSize: 20 },
        }}
      />
    );
    const identity = [
      { label: 'Serial No.', key: 'serial' },
      { label: 'Name', key: 'name' },
      { label: 'Position', key: 'position' },
      { label: 'Employee No.', key: 'employeeNumber' },
    ];
    const widths = [
      ...identity.map((_, i) => {
        const px = excelWidthPx(sheetDef.widths[i]);
        return i === 0 ? Math.max(px, 86) : px;
      }),
      ...columns.map((col, i) => {
        const px = excelWidthPx(sheetDef.widths[4 + i] ?? 10);
        return col.int ? px : Math.max(px, 115);
      }),
    ];
    const tableWidth = gutterW + widths.reduce((a, b) => a + b, 0) + XL_STATUS_W + XL_ACTIONS_W;
    const frozenLeft = [gutterW, gutterW + widths[0]]; // Serial No. and Name stay put
    const headH = sheetDef.groupRows === 2 ? [26, 26, 38] : [26, 30, 42];
    const headTop = [0, headH[0], headH[0] + headH[1]];
    const total = rows.length;
    const startSerial = page * rowsPerPage;
    const pageRows = rows.slice(startSerial, startSerial + rowsPerPage);

    const checkCell = (content = null) =>
      selectable ? (
        <td className="xl-check" style={stick(null, 0, null, 3)}>
          {content}
        </td>
      ) : null;

    // Three-row merged header, exactly as merged on the template.
    const headCell = ({ key, label, hint, colSpan, rowSpan, rowIdx, colIdx, fill }) => {
      const frozen = colIdx != null && colIdx < 2;
      return (
        <td
          key={key}
          colSpan={colSpan}
          rowSpan={rowSpan}
          className={`xl-head${rowIdx === 0 ? ' top' : ''}${colIdx === 0 && !selectable ? ' xl-first' : ''}`}
          style={{
            ...stick(headTop[rowIdx], frozen ? frozenLeft[colIdx] : null, null, frozen ? 5 : 4),
            ...(fill ? { background: fill } : {}),
          }}
        >
          <HeadTip text={label} hint={hint} />
        </td>
      );
    };

    const subRowIdx = sheetDef.groupRows; // header row holding the sub-headings
    const row0 = [];
    const subCells = [];
    identity.forEach((c, i) =>
      row0.push(headCell({ key: c.key, label: c.label, rowSpan: 3, rowIdx: 0, colIdx: i })),
    );
    let ci = 0;
    sheetDef.items.forEach((item) => {
      if (item.group) {
        row0.push(
          headCell({
            key: `g-${item.group}`,
            label: item.group,
            colSpan: item.cols.length,
            rowSpan: sheetDef.groupRows,
            rowIdx: 0,
          }),
        );
        item.cols.forEach((col) => {
          subCells.push(
            headCell({
              key: `s-${ci}`,
              label: col.label,
              hint: col.hint,
              rowSpan: 3 - subRowIdx,
              rowIdx: subRowIdx,
              fill: isInputCol(col) && fillFor(col),
            }),
          );
          ci += 1;
        });
      } else {
        row0.push(
          headCell({
            key: `i-${ci}`,
            label: item.label,
            hint: item.hint,
            rowSpan: 3,
            rowIdx: 0,
            fill: isInputCol(item) && fillFor(item),
          }),
        );
        ci += 1;
      }
    });
    const sideHead = (label, right, w) => (
      <td
        key={label}
        rowSpan={3}
        className="xl-head top xl-side"
        style={{ ...stick(headTop[0], null, right, 5), width: w, background: XL.strip }}
      >
        {label}
      </td>
    );
    const headerRowEls = [0, 1, 2].map((k) => (
      <tr key={`h${k}`} style={{ height: headH[k] }}>
        {k === 0 && selectable && (
          <td rowSpan={3} className="xl-check top" style={stick(0, 0, null, 6)}>
            {xlCheckbox({
              checked: allSelected,
              indeterminate: someSelected,
              disabled: selectableKeys.length === 0,
              onChange: (e) => setSelectedRows(e.target.checked ? selectableKeys : []),
              inputProps: { 'aria-label': 'Select all unreleased rows' },
            })}
          </td>
        )}
        {k === 0 && row0}
        {k === subRowIdx && subCells}
        {k === 0 && sideHead('Status', XL_ACTIONS_W, XL_STATUS_W)}
        {k === 0 && sideHead('Actions', 0, XL_ACTIONS_W)}
      </tr>
    ));

    const dataRowEls = pageRows.map((row, index) => {
      const serial = startSerial + index + 1;
      const lwopInfo = getLwopDisplay(row);
      const identityValues = {
        serial,
        name: formatEmployeeName(row.name),
        position: row.position,
        employeeNumber: row.employeeNumber,
      };
      return (
        <tr
          key={`${viewKey}-${row.id ?? `${row.employeeNumber}-${row.startDate}-${row.endDate}`}`}
          style={{ height: XL_ROW_H }}
        >
          {checkCell(
            xlCheckbox({
              checked: selectedRows.includes(selKey(row)),
              disabled: !selectableKeys.includes(selKey(row)),
              onChange: () => toggleRow(selKey(row)),
              inputProps: { 'aria-label': `Select ${row.name}` },
            }),
          )}
          {identity.map((c, i) => (
            <td
              key={c.key}
              className={`xl-cell${i === 0 ? ` xl-int${selectable ? '' : ' xl-first'}` : ''}${c.key === 'employeeNumber' ? ' xl-int' : ''}`}
              style={i < 2 ? stick(null, frozenLeft[i], null, 2) : undefined}
            >
              {c.key === 'name' || c.key === 'position' ? (
                <OverflowTip text={identityValues[c.key]} />
              ) : (
                identityValues[c.key]
              )}
            </td>
          ))}
          {columns.map((col, idx) => {
            const n = toNum(appendixCellValue(col, row, serial));
            const text = col.int
              ? col.key === 'serialNo' || n !== 0
                ? String(Math.round(n))
                : ''
              : formatAccounting(n);
            return (
              <td
                key={`${col.field || col.key}-${idx}`}
                className={`xl-cell ${col.int ? 'xl-int' : 'xl-num'}${col.strong ? ' xl-bold' : ''}`}
                style={isInputCol(col) ? { background: fillFor(col) } : undefined}
                title={col.key === 'lwopRate' ? lwopInfo.formulaText : undefined}
              >
                {text}
              </td>
            );
          })}
          <td
            className="xl-cell xl-side"
            style={{ ...stick(null, null, XL_ACTIONS_W, 2), textAlign: 'center', background: '#fafafa' }}
          >
            <PayrollStatusChip status={rowStatus(row)} />
          </td>
          <td className="xl-cell" style={{ ...stick(null, null, 0, 2), background: '#fafafa' }}>
            <ActionButtons row={row} />
          </td>
        </tr>
      );
    });

    const allCols = (selectable ? 1 : 0) + widths.length + 2;
    const totalsEls = total > 0 && [
      // Blank line between the last employee and the totals.
      <tr key="gap" className="xl-gap" style={{ height: 16 }}>
        <td colSpan={allCols} />
      </tr>,
      <tr key="totals" className="xl-total" style={{ height: XL_ROW_H }}>
        {checkCell()}
        {identity.map((c, i) => (
          <td
            key={c.key}
            className={`xl-cell${i === 0 && !selectable ? ' xl-first' : ''}${i === 1 ? ' xl-bold' : ''}`}
            style={i < 2 ? stick(null, frozenLeft[i], null, 2) : undefined}
          >
            {i === 1 ? 'TOTAL' : ''}
          </td>
        ))}
        {columns.map((col, idx) => {
          if (col.int || col.noTotal) return <td key={`t-${idx}`} className="xl-cell" />;
          const sum = rows.reduce(
            (acc, row, i) => acc + toNum(appendixCellValue(col, row, i + 1)),
            0,
          );
          return (
            <td key={`t-${idx}`} className="xl-cell xl-num">
              {formatAccounting(sum)}
            </td>
          );
        })}
        <td
          colSpan={2}
          className="xl-cell xl-side"
          style={{
            ...stick(null, null, 0, 2),
            background: '#fafafa',
            textAlign: 'center',
            fontSize: 13.5,
            color: XL.stripText,
          }}
        >
          {total} employee{total === 1 ? '' : 's'}
        </td>
      </tr>,
    ];

    return (
      <Box sx={sheetSx}>
        <Box sx={{ overflow: 'auto', maxHeight: '72vh', position: 'relative' }}>
          <table style={{ width: tableWidth, minWidth: '100%' }}>
            <colgroup>
              {selectable && <col style={{ width: gutterW }} />}
              {widths.map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
              <col style={{ width: XL_STATUS_W }} />
              <col style={{ width: XL_ACTIONS_W }} />
            </colgroup>
            <tbody>
              {headerRowEls}
              {dataRowEls}
              {totalsEls}
            </tbody>
          </table>
          {total === 0 && (
            <Box sx={{ py: 4, textAlign: 'center', color: XL.stripText, fontSize: '15px' }}>
              No employees in this tab for the current filters.
            </Box>
          )}
        </Box>
        {renderPager()}
        {renderSheetTabs()}
      </Box>
    );
  };

  // ── SUMMARY sheet: one row per download block, columns as on the template ──
  const sumField = (field) => (row) => toNum(row[field]);
  const summaryGroup = (label, leaves, subtotalLabel = 'SUBTOTAL') => ({
    label,
    children: [
      ...leaves.map(([l, get]) => ({ label: l, get })),
      ...(subtotalLabel
        ? [{ label: subtotalLabel, strong: true, get: (row) => leaves.reduce((a, [, g]) => a + g(row), 0) }]
        : []),
    ],
  });
  const gsisContri = [
    ['PERSONAL SHARE', sumField('personalLifeRetIns')],
    ['EC', sumField('ec')],
    ['GOVERNMENT SHARE', sumField('rtIns')],
    ['GSIS ARREARS', sumField('gsisArrears')],
  ];
  const gsisLoans = [
    ['SAL. LOAN', sumField('gsisSalaryLoan')],
    ['POLICY LOAN', sumField('gsisPolicyLoan')],
    ['GFAL', sumField('gfal')],
    ['CPL', sumField('cpl')],
    ['MPL', sumField('mpl')],
    ['MPL LITE', sumField('mplLite')],
    ['EMERGENCY LOAN (ELA)', sumField('emergencyLoan')],
    ['HOUSING LOAN', sumField('rel')],
    ['GSL', sumField('gsl')],
    ['GBK', sumField('gbk')],
    ['OTHERS', sumField('gsisOthers')],
  ];
  const pagibigContri = [
    ['PERSONAL SHARE', sumField('pagibigFundCont')],
    ['GOVERNMENT SHARE', sumField('pagibigFundCont')],
  ];
  const pagibigLoans = [
    ['PAG-IBIG 2', sumField('pagibig2')],
    ['MPL', sumField('multiPurpLoan')],
    ['CAL. LOAN', sumField('pagibigCalLoan')],
    ['OTHERS', sumField('pagibigOthers')],
  ];
  const philhealth = [
    ['PERSONAL SHARE', sumField('PhilHealthContribution')],
    ['GOVERNMENT SHARE', sumField('PhilHealthContribution')],
  ];
  const otherDeds = [
    ['LANDBANK SAL. LOAN', sumField('landbankSalaryLoan')],
    ['EARIST CREDIT COOP', sumField('earistCreditCoop')],
    ['FEU', sumField('feu')],
    ['MTSLA SAL. LOAN', sumField('mtslaSalaryLoan')],
    ['OTHERS (DISALLOWANCE/UNLIQ. CA/ETC.)', sumField('liquidatingCash')],
  ];
  const sumOf = (list) => (row) => list.reduce((a, [, g]) => a + g(row), 0);
  const SUMMARY_TREE = [
    { label: 'GROSS SALARY', get: sumField('grossSalary') },
    { label: 'ABSENCES', get: sumField('abs') },
    {
      label: 'NET SAL. AFTER ABS.',
      get: (row) => toNum(row.grossSalary) - toNum(row.abs),
    },
    {
      label: 'DEDUCTIONS',
      children: [
        { label: 'WTAX', get: sumField('withholdingTax') },
        summaryGroup('GSIS CONTRI', gsisContri),
        summaryGroup('GSIS LOANS', gsisLoans),
        {
          label: 'GSIS GRAND TOTAL',
          strong: true,
          get: (row) => sumOf(gsisContri)(row) + sumOf(gsisLoans)(row),
        },
        summaryGroup('PAG-IBIG CONTRI', pagibigContri, null),
        summaryGroup('PAG-IBIG LOANS', pagibigLoans, null),
        {
          label: 'PAG-IBIG TOTAL',
          strong: true,
          get: (row) => sumOf(pagibigContri)(row) + sumOf(pagibigLoans)(row),
        },
        summaryGroup('PHILHEALTH', philhealth, null),
        { label: 'PHILHEALTH TOTAL', strong: true, get: sumOf(philhealth) },
        summaryGroup('OTHER DEDUCTIONS', otherDeds, null),
        { label: 'TOTAL OTHER DEDS.', strong: true, get: sumOf(otherDeds) },
      ],
    },
    { label: 'NET AMOUNT DUE', strong: true, get: sumField('netAmountDue') },
  ];

  const renderSummarySheet = () => {
    const leafCount = (node) =>
      node.children ? node.children.reduce((a, c) => a + leafCount(c), 0) : 1;
    const headRows = [[], [], []];
    const leaves = [];
    const walk = (node, level) => {
      if (node.children) {
        headRows[level].push({ label: node.label, colSpan: leafCount(node), rowSpan: 1, level });
        node.children.forEach((c) => walk(c, level + 1));
      } else {
        headRows[level].push({ label: node.label, colSpan: 1, rowSpan: 3 - level, level });
        leaves.push(node);
      }
    };
    SUMMARY_TREE.forEach((node) => walk(node, 0));

    const blocks = scopeTabs.map((t) => ({
      key: t.key,
      label: t.title,
      color: t.color,
      rows: computedRows.filter((row) => rowScopeKey(row) === t.key),
    }));
    const unassigned = computedRows.filter((row) => rowScopeKey(row) === 'none');
    if (unassigned.length > 0 || blocks.length === 0) {
      blocks.push({
        key: 'none',
        label: blocks.length === 0 ? 'ALL EMPLOYEES' : 'NOT INCLUDED IN DOWNLOAD (NO / DISABLED BUDGET)',
        color: '#bfbfbf',
        rows: unassigned, // with no blocks enabled, every row lands here
      });
    }
    const totalOf = (rows, leaf) => rows.reduce((a, row) => a + leaf.get(row), 0);

    const SERIAL_W = 80;
    const NAME_W = 380;
    const leafW = (leaf) => (leaf.label.length > 18 ? 168 : 136);
    const tableWidth = SERIAL_W + NAME_W + leaves.reduce((a, l) => a + leafW(l), 0);
    const headH = [36, 46, 86];
    const headTop = [0, headH[0], headH[0] + headH[1]];

    return (
      <Box sx={sheetSx}>
        <Box sx={{ overflow: 'auto', maxHeight: '72vh', position: 'relative' }}>
          <table style={{ width: tableWidth, minWidth: '100%' }}>
            <colgroup>
              <col style={{ width: SERIAL_W }} />
              <col style={{ width: NAME_W }} />
              {leaves.map((l, i) => (
                <col key={i} style={{ width: leafW(l) }} />
              ))}
            </colgroup>
            <tbody>
              {[0, 1, 2].map((k) => (
                <tr key={`sh${k}`} style={{ height: headH[k] }}>
                  {k === 0 && (
                    <>
                      <td rowSpan={3} className="xl-head top xl-first" style={stick(0, 0, null, 5)}>
                        Serial No.
                      </td>
                      <td rowSpan={3} className="xl-head top" style={stick(0, SERIAL_W, null, 5)}>
                        ACAD &amp; NON-ACAD PAYROLL
                      </td>
                    </>
                  )}
                  {headRows[k].map((h, i) => (
                    <td
                      key={i}
                      colSpan={h.colSpan}
                      rowSpan={h.rowSpan}
                      className={`xl-head${k === 0 ? ' top' : ''}`}
                      style={stick(headTop[k], null, null, 4)}
                    >
                      <HeadTip text={h.label} />
                    </td>
                  ))}
                </tr>
              ))}
              {blocks.map((b, i) => (
                <tr key={b.key} style={{ height: XL_ROW_H }}>
                  <td className="xl-cell xl-first xl-int" style={stick(null, 0, null, 2)}>
                    {i + 1}
                  </td>
                  <td
                    className="xl-cell"
                    style={{
                      ...stick(null, SERIAL_W, null, 2),
                      boxShadow: `inset 4px 0 0 ${b.color}`,
                      paddingLeft: 10,
                    }}
                  >
                    <OverflowTip text={b.label} />
                  </td>
                  {leaves.map((leaf, li) => (
                    <td
                      key={li}
                      className={`xl-cell xl-num${leaf.strong ? ' xl-bold' : ''}`}
                    >
                      {formatAccounting(totalOf(b.rows, leaf))}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="xl-gap" style={{ height: 14 }}>
                <td colSpan={2 + leaves.length} />
              </tr>
              <tr className="xl-total" style={{ height: XL_ROW_H }}>
                <td className="xl-cell xl-first" style={stick(null, 0, null, 2)} />
                <td className="xl-cell xl-bold" style={stick(null, SERIAL_W, null, 2)}>
                  TOTAL
                </td>
                {leaves.map((leaf, li) => (
                  <td key={li} className="xl-cell xl-num">
                    {formatAccounting(totalOf(computedRows, leaf))}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </Box>
        {renderSheetTabs()}
      </Box>
    );
  };

  const ActionButtons = ({ row }) => {
    const isRowReleased = releasedIdSet.has(getRecordKey(row));
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', gap: 0.5 }}>
        <Tooltip title="View Record">
          <IconButton
            size="small"
            onClick={() => handleViewRecord(row)}
            sx={{
              width: 28,
              height: 28,
              borderRadius: 1.5,
              bgcolor: alpha('#2563eb', 0.08),
              color: '#2563eb',
              border: '1px solid rgba(37,99,235,0.3)',
              '&:hover': { bgcolor: '#2563eb', color: '#fff' },
              transition: 'all 0.15s',
            }}
          >
            <Visibility sx={{ fontSize: 13 }} />
          </IconButton>
        </Tooltip>
        <Tooltip title="Delete Record">
          <span>
            <IconButton
              size="small"
              onClick={() => initiateDelete(row)}
              disabled={isRowReleased}
              sx={{
                width: 28, height: 28, borderRadius: 1.5,
                bgcolor: isRowReleased ? '#f5f5f5' : alpha('#ef4444', 0.07),
                color: isRowReleased ? '#ccc' : '#ef4444',
                border: '1px solid rgba(239,68,68,0.3)',
                '&:hover': { bgcolor: '#ef4444', color: '#fff' },
                transition: 'all 0.15s',
              }}
            >
              <DeleteIcon sx={{ fontSize: 13 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    );
  };

  return (
    <Box
      sx={{
        py: { xs: 1, md: 2 },
        mt: { xs: 0, md: -2 },
        width: '100vw',
        maxWidth: '100%',
        position: 'relative',
        left: '63%',
        transform: 'translateX(-61%)',
        px: { xs: 2, sm: 3, md: 6 },
        fontFamily: T.font,
        ...globalFontSx,
      }}
    >
      <style>{payrollShimmerKeyframes}</style>

      {/* ── Page Header ── */}
      <SectionCard sx={{ mb: 1.5 }}>
        <Box
          sx={{
            px: 3,
            py: 1.25,
            background: T.headerGrad,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'relative',
            overflow: 'hidden',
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
                'radial-gradient(circle, rgba(109,35,35,0.1) 0%, transparent 70%)',
            }}
          />
          <Box
            sx={{
              position: 'absolute',
              bottom: -30,
              left: '30%',
              width: 150,
              height: 150,
              borderRadius: '50%',
              background:
                'radial-gradient(circle, rgba(109,35,35,0.07) 0%, transparent 70%)',
            }}
          />
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              position: 'relative',
              zIndex: 1,
            }}
          >
            <Payment sx={{ fontSize: 26, color: T.accent }} />
            <Box>
              <Typography
                sx={{
                  fontSize: '1.1rem',
                  fontWeight: 900,
                  color: T.accent,
                  lineHeight: 1.2,
                  mb: 0,
                  fontFamily: T.font,
                }}
              >
                Payroll Processed
              </Typography>
              <Typography
                sx={{
                  fontSize: '0.82rem',
                  color: T.accentMid,
                  fontWeight: 700,
                  opacity: 0.9,
                  fontFamily: T.font,
                }}
              >
                Administrative Panel • View and manage all processed payroll records
              </Typography>
            </Box>
          </Box>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              position: 'relative',
              zIndex: 1,
            }}
          >
            <Chip
              label="Processed Records"
              size="small"
              sx={{
                bgcolor: alpha(T.accent, 0.12),
                color: T.accent,
                fontWeight: 600,
                fontSize: '0.72rem',
                fontFamily: T.font,
              }}
            />
            <Tooltip title="Refresh Data">
              <IconButton
                onClick={() => window.location.reload()}
                sx={{
                  bgcolor: alpha(T.accent, 0.08),
                  border: `1px solid ${T.accentBorder}`,
                  color: T.accent,
                  width: 36,
                  height: 36,
                  borderRadius: 2,
                  '&:hover': { bgcolor: T.accentFaint },
                }}
              >
                <Refresh sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      </SectionCard>


      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'stretch' }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
      {/* ── Filters ── */}
      <SectionCard sx={{ mb: 1.5 }}>
        <Box sx={{ px: 2, py: 1.75 }}>
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <FieldInput
              size="small"
              placeholder="Search by employee name or number…"
              value={searchTerm}
              onChange={handleSearchChange}
              sx={{ minWidth: 220, flex: 1 }}
              InputProps={{ startAdornment: (<InputAdornment position="start"><SearchIcon sx={{ color: T.faint, fontSize: 18 }} /></InputAdornment>) }}
            />
            <DepartmentAutocomplete
              label="Department"
              value={selectedDepartment}
              onChange={(v) => handleDepartmentChange({ target: { value: v } })}
              departments={departments}
              displayField="description"
              fontSize="0.82rem"
              fullWidth={false}
              sx={{ minWidth: 160, flex: 1 }}
              inputSx={filterSelectSx}
            />
            <FormControl size="small" sx={{ minWidth: 130, flex: '0 0 auto' }}>
              <InputLabel sx={{ fontSize: '0.82rem', fontFamily: T.font }}>Month</InputLabel>
              <Select value={selectedMonth} onChange={handleMonthChange} label="Month" sx={filterSelectSx}>
                {monthOptions.map((opt) => (<MenuItem key={opt.value} value={opt.value} sx={{ fontSize: '0.82rem', fontFamily: T.font }}>{opt.label}</MenuItem>))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 110, flex: '0 0 auto' }}>
              <InputLabel sx={{ fontSize: '0.82rem', fontFamily: T.font }}>Year</InputLabel>
              <Select value={selectedYear} onChange={handleYearChange} label="Year" sx={filterSelectSx}>
                {yearOptions.map((opt) => (<MenuItem key={opt.value} value={opt.value} sx={{ fontSize: '0.82rem', fontFamily: T.font }}>{opt.label}</MenuItem>))}
              </Select>
            </FormControl>
            <FieldInput
              type="date"
              size="small"
              label="Search by Date"
              value={selectedDate}
              onChange={handleDateChange}
              InputLabelProps={{ shrink: true }}
              sx={{ minWidth: 160, flex: '0 0 auto', '& .MuiOutlinedInput-root': { fontFamily: T.font } }}
            />
            <FormControl size="small" sx={{ minWidth: 200, flex: 1.5 }}>
              <Select
                value={selectedEmpCat}
                onChange={handleEmpCatChange}
                displayEmpty
                renderValue={(v) => v || <span style={{ color: T.muted }}>Category</span>}
                sx={filterSelectSx}
              >
                <MenuItem value="">
                  <em style={{ fontSize: '0.82rem', fontFamily: T.font }}>All Categories</em>
                </MenuItem>
                {employmentCategoryOptions.length === 0 ? (
                  <MenuItem disabled sx={{ fontSize: '0.82rem', fontStyle: 'italic', color: '#999', fontFamily: T.font }}>
                    No categories loaded
                  </MenuItem>
                ) : (
                  jobOrderFilterItems(employmentCategoryOptions).map((item) => (
                    <MenuItem key={item.label} value={item.label} sx={{ fontSize: '0.82rem', fontFamily: T.font, ...jobOrderItemSx(item) }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: item.colorHex, flexShrink: 0 }} />
                        {item.label}
                      </Box>
                    </MenuItem>
                  ))
                )}
              </Select>
            </FormControl>

            <FormControl size="small" sx={{ minWidth: 90, flex: '0 0 auto' }}>
              <Select
                value={selectedPayrollYear}
                onChange={(e) => {
                  setSelectedPayrollYear(e.target.value);
                  if (selectedPayrollMonth !== null) {
                    setTimeout(() => handlePayrollMonthClick(selectedPayrollMonth), 0);
                  }
                }}
                sx={filterSelectSx}
              >
                {payrollYearOptions.map((y) => (
                  <MenuItem key={y} value={y} sx={{ fontSize: '0.82rem', fontFamily: T.font }}>
                    {y}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <FormControl size="small" sx={{ minWidth: 170, flex: '0 0 auto' }}>
              <Select
                value={selectedPayrollMonth === null ? '' : selectedPayrollMonth}
                displayEmpty
                onChange={(e) =>
                  e.target.value === '' ? handleClearPayrollMonth() : handlePayrollMonthClick(e.target.value)
                }
                renderValue={(v) =>
                  v === '' ? (
                    <span style={{ color: T.muted }}>Payroll Month</span>
                  ) : (
                    `${payrollMonths[v]} · ${getCalendarDays(selectedPayrollYear, v + 1)}d`
                  )
                }
                sx={filterSelectSx}
              >
                <MenuItem value="">
                  <em style={{ fontSize: '0.82rem', fontFamily: T.font }}>All Months</em>
                </MenuItem>
                {payrollMonths.map((month, index) => (
                  <MenuItem key={month} value={index} sx={{ fontSize: '0.82rem', fontFamily: T.font }}>
                    {month} · {getCalendarDays(selectedPayrollYear, index + 1)}d
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>

          {/* Active filter chips */}
          {hasActiveFilters && (
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 1.5, pt: 1.5, borderTop: `1px dashed ${alpha(T.accent, 0.15)}`, alignItems: 'center' }}>
              <Typography sx={{ fontSize: '0.7rem', color: alpha(T.text, 0.5), fontWeight: 600, alignSelf: 'center', mr: 0.25, fontFamily: T.font }}>Active:</Typography>
              {selectedDepartment && <Chip size="small" label={`Dept: ${departments.find((d) => d.code === selectedDepartment)?.description || selectedDepartment}`} onDelete={() => { setSelectedDepartment(''); applyFilters('', searchTerm, selectedDate, selectedMonth, selectedYear); }} sx={{ height: 22, fontSize: '0.72rem', bgcolor: T.accentFaint, color: T.accent, border: `1px solid ${T.accentBorder}`, fontFamily: T.font, '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent } }} />}
              {selectedMonth && <Chip size="small" label={`Month: ${monthOptions.find((m) => m.value === selectedMonth)?.label}`} onDelete={() => { setSelectedMonth(''); applyFilters(selectedDepartment, searchTerm, selectedDate, '', selectedYear); }} sx={{ height: 22, fontSize: '0.72rem', bgcolor: T.accentFaint, color: T.accent, border: `1px solid ${T.accentBorder}`, fontFamily: T.font, '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent } }} />}
              {selectedYear && <Chip size="small" label={`Year: ${selectedYear}`} onDelete={() => { setSelectedYear(''); applyFilters(selectedDepartment, searchTerm, selectedDate, selectedMonth, ''); }} sx={{ height: 22, fontSize: '0.72rem', bgcolor: T.accentFaint, color: T.accent, border: `1px solid ${T.accentBorder}`, fontFamily: T.font, '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent } }} />}
              {selectedDate && <Chip size="small" label={`Date: ${selectedDate}`} onDelete={() => { setSelectedDate(''); applyFilters(selectedDepartment, searchTerm, '', selectedMonth, selectedYear); }} sx={{ height: 22, fontSize: '0.72rem', bgcolor: T.accentFaint, color: T.accent, border: `1px solid ${T.accentBorder}`, fontFamily: T.font, '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent } }} />}
              {selectedEmpCat && <Chip size="small" label={`Category: ${selectedEmpCat}`} onDelete={() => { setSelectedEmpCat(''); setPage(0); }} sx={{ height: 22, fontSize: '0.72rem', bgcolor: T.accentFaint, color: T.accent, border: `1px solid ${T.accentBorder}`, fontFamily: T.font, '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent } }} />}
              {searchTerm && <Chip size="small" label={`Search: ${searchTerm}`} onDelete={() => { setSearchTerm(''); applyFilters(selectedDepartment, '', selectedDate, selectedMonth, selectedYear); }} sx={{ height: 22, fontSize: '0.72rem', bgcolor: T.accentFaint, color: T.accent, border: `1px solid ${T.accentBorder}`, fontFamily: T.font, '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent } }} />}
              <AccentButton size="small" onClick={clearAllFilters} startIcon={<Close sx={{ fontSize: 12 }} />} sx={{ ml: 'auto', fontSize: '0.68rem', color: '#d32f2f', border: '1px solid rgba(211,47,47,0.3)', px: 1, height: 26, '&:hover': { bgcolor: alpha('#d32f2f', 0.06), transform: 'none' } }}>
                Clear all
              </AccentButton>
            </Box>
          )}
        </Box>
      </SectionCard>

      {error && <Alert severity="error" sx={{ mb: 2, borderRadius: 2, fontFamily: T.font }}>{error}</Alert>}

      {/* ── Table Card ── */}
      <SectionCard sx={{ mb: 0, overflow: 'hidden', '& .MuiTableHead-root .MuiTableCell-root': { fontSize: '0.78rem !important', fontFamily: `${T.font} !important` }, '& .MuiTableBody-root .MuiTableCell-root': { fontSize: '0.9rem !important', fontFamily: `${T.font} !important` } }}>
        {/* Table header bar: title, view tabs, report toggle, export */}
        <Box sx={{ px: 2, py: 1.25, borderBottom: `1px solid ${T.divider}`, bgcolor: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: T.text, fontFamily: T.font }}>Processed Payroll Data</Typography>
            <Typography sx={{ fontSize: '0.68rem', color: T.muted, fontFamily: T.font }}>
              {selectedPayrollMonth !== null && (
                <>
                  As of:{' '}
                  <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>
                    {new Date(selectedPayrollYear, selectedPayrollMonth, 1).toLocaleString('en-US', { month: 'long' }).toUpperCase()} {selectedPayrollYear}
                  </Box>
                  {' · '}
                </>
              )}
              Total {filteredFinalizedData.length} records ·{' '}
              <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>{selectedRows.length} selected</Box>
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            <Box sx={{ display: 'inline-flex', gap: 0.25, p: 0.4, borderRadius: '10px', bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
              {['FULL VIEW', 'WTAX', 'PAY', 'DEDUCTIONS'].map((label) => {
                const view = label === 'FULL VIEW' ? 'FULL_VIEW' : label;
                const isActive = activePayrollView === view;
                return (
                  <Box
                    key={label}
                    component="button"
                    type="button"
                    onClick={() => {
                      setActivePayrollView(view);
                      if (sheetTab === 'SUMMARY') setSheetTab('ALL');
                    }}
                    sx={{ border: 'none', cursor: 'pointer', px: 1.75, height: 28, borderRadius: '8px', fontFamily: T.font, fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.04em', bgcolor: isActive ? T.accent : 'transparent', color: isActive ? '#fff' : T.accent, boxShadow: isActive ? `0 2px 8px ${alpha(T.accent, 0.3)}` : 'none', '&:hover': { bgcolor: isActive ? T.accentDark : T.accentHover } }}
                  >
                    {label}
                  </Box>
                );
              })}
            </Box>
            <AccentButton variant="outlined" size="small" startIcon={<BarChartIcon sx={{ fontSize: 14 }} />} onClick={() => setShowReport((v) => !v)} sx={{ fontSize: '0.72rem', px: 1.5, height: 32, borderColor: T.accentBorder, color: T.accent, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, transform: 'none' } }}>
              {showReport ? 'Hide report' : 'Show report'}
            </AccentButton>
            <Tooltip title="Export and Download the EARIST Appendix 33 payroll workbook">
              <IconButton onClick={openAppendix33ExportModal} sx={{ bgcolor: alpha(T.accent, 0.08), border: `1px solid ${T.accentBorder}`, color: T.accent, width: 32, height: 32, borderRadius: '10px', '&:hover': { bgcolor: T.accentFaint } }}>
                <CloudUpload sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {loading ? (
          <Box display="flex" justifyContent="center" py={10}><CircularProgress sx={{ color: T.accent }} /></Box>
        ) : filteredFinalizedData.length === 0 ? (
          <Box sx={{ mx: 3.5, my: 2, py: 7, px: 2, border: `1px solid ${T.divider}`, borderRadius: 2, bgcolor: '#fff', textAlign: 'center' }}>
            <Box sx={{ width: 72, height: 72, borderRadius: '50%', bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'center', mx: 'auto', mb: 2 }}>
              <Info sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
            </Box>
            <Typography sx={{ fontWeight: 700, fontSize: '1rem', color: T.muted, mb: 0.5, fontFamily: T.font }}>No Records Found</Typography>
            <Typography sx={{ fontSize: '0.86rem', color: T.faint, fontFamily: T.font }}>No finalized payroll records match your current filters.</Typography>
          </Box>
        ) : activeSheetTab === 'SUMMARY' ? (
          renderSummarySheet()
        ) : (
          renderAppendixSheetTable(activePayrollView)
        )}

        {/* Actions live in the report panel; shown here only when the panel is hidden */}
        <Box sx={{ display: { xs: 'flex', lg: showReport ? 'none' : 'flex' }, justifyContent: 'flex-end', gap: 1, borderTop: `1px solid ${T.divider}`, px: 2, py: 0.75, bgcolor: '#fff' }}>
          {renderPayrollActions(false)}
        </Box>
      </SectionCard>
      </Box>

      {/* ── Payroll report panel (follows the filters and the open tab) ── */}
      {showReport && (() => {
        const report = reportStats();
        const [empCard, procCard, unprocCard, netCard] = report.cards;
        const [empNow, empOf] = String(empCard.value).split(' / ');
        const miniCard = (card, Icon) => (
          <Box
            sx={{
              flex: 1,
              minWidth: 0,
              p: 1.5,
              borderRadius: '12px',
              border: `1px solid ${alpha(card.color, 0.25)}`,
              bgcolor: '#fff',
              display: 'flex',
              flexDirection: 'column',
              gap: 0.75,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Box sx={{ width: 22, height: 22, borderRadius: '6px', bgcolor: alpha(card.color, 0.12), display: 'grid', placeItems: 'center' }}>
                <Icon sx={{ fontSize: 14, color: card.color }} />
              </Box>
              <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: T.muted, fontFamily: T.font }}>
                {card.label}
              </Typography>
            </Box>
            <Typography sx={{ fontSize: '1.4rem', fontWeight: 800, color: T.text, lineHeight: 1.1, fontFamily: T.font }}>
              {card.value}
            </Typography>
            <Box sx={{ height: 4, borderRadius: 2, bgcolor: alpha(card.color, 0.14), overflow: 'hidden' }}>
              <Box sx={{ width: `${card.progress || 0}%`, height: '100%', bgcolor: card.color, transition: 'width .3s' }} />
            </Box>
            <Typography sx={{ fontSize: '0.64rem', color: T.muted, fontFamily: T.font }}>{card.note}</Typography>
          </Box>
        );
        return (
          <Box
            sx={{
              width: 275,
              flexShrink: 0,
              display: { xs: 'none', lg: 'flex' },
              flexDirection: 'column',
              bgcolor: '#fdf8f8',
              border: '0.5px solid rgba(0,0,0,0.09)',
              borderRadius: '12px',
              boxShadow: '0 1px 4px rgba(0,0,0,0.07)',
              overflow: 'hidden',
            }}
          >
            <Box sx={{ px: 1.75, py: 1.5, bgcolor: '#fdf5f5', borderBottom: `1px solid ${T.divider}` }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: T.text, lineHeight: 1.25, fontFamily: T.font }}>
                  Payroll<br />Report
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <Box sx={{ px: 1, height: 22, display: 'inline-flex', alignItems: 'center', borderRadius: '11px', bgcolor: '#fff', border: `1px solid ${T.accentBorder}`, fontSize: '0.64rem', fontWeight: 700, color: '#334155', fontFamily: T.font, maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {report.scope.label}
                  </Box>
                  {report.period && (
                    <Box sx={{ px: 1, height: 22, display: 'inline-flex', alignItems: 'center', borderRadius: '11px', bgcolor: T.accent, color: '#fff', fontSize: '0.64rem', fontWeight: 700, fontFamily: T.font }}>
                      {report.period}
                    </Box>
                  )}
                </Box>
              </Box>
              <Typography sx={{ mt: 0.75, fontSize: '0.64rem', color: T.muted, fontFamily: T.font }}>
                Updates with the filters and the tab below the sheet
              </Typography>
            </Box>

            <Box sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              {/* Total employees */}
              <Box sx={{ p: 1.5, borderRadius: '12px', border: `1px solid ${T.divider}`, bgcolor: '#fff' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                  <Box sx={{ width: 34, height: 34, borderRadius: '9px', bgcolor: T.accentFaint, display: 'grid', placeItems: 'center' }}>
                    <PeopleIcon sx={{ fontSize: 18, color: T.accent }} />
                  </Box>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.68rem', fontWeight: 600, color: T.muted, fontFamily: T.font }}>
                      Total Employees
                    </Typography>
                    <Typography sx={{ fontSize: '1.45rem', fontWeight: 800, color: T.text, lineHeight: 1.1, fontFamily: T.font }}>
                      {empNow}
                      {empOf && <Box component="span" sx={{ color: T.faint, fontWeight: 600 }}> / {empOf}</Box>}
                    </Typography>
                  </Box>
                </Box>
                {empCard.progress != null && (
                  <Box sx={{ mt: 1, height: 4, borderRadius: 2, bgcolor: alpha(T.accent, 0.12), overflow: 'hidden' }}>
                    <Box sx={{ width: `${empCard.progress}%`, height: '100%', bgcolor: T.accent }} />
                  </Box>
                )}
                <Typography sx={{ mt: 0.75, fontSize: '0.64rem', color: empCard.noteColor || T.muted, fontFamily: T.font }}>
                  {empCard.note}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', gap: 1 }}>
                {miniCard(procCard, procCard.icon)}
                {miniCard(unprocCard, unprocCard.icon)}
              </Box>

              {/* Gross salary */}
              <Box
                sx={{
                  p: 1.75,
                  borderRadius: '12px',
                  color: '#fff',
                  background: `linear-gradient(135deg, ${T.accent} 0%, ${T.accentMid} 100%)`,
                  boxShadow: `0 4px 14px ${alpha(T.accent, 0.3)}`,
                }}
              >
                <Typography sx={{ fontSize: '0.68rem', fontWeight: 600, opacity: 0.85, fontFamily: T.font }}>
                  Gross Salary
                </Typography>
                <Typography sx={{ fontSize: '1.45rem', fontWeight: 800, lineHeight: 1.2, fontFamily: T.font, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {peso(report.totals.find((t) => t.label === 'Gross Salary')?.value ?? 0)}
                </Typography>
              </Box>

              {/* Net salary */}
              <Box
                sx={{
                  p: 1.75,
                  borderRadius: '12px',
                  color: '#fff',
                  background: `linear-gradient(135deg, ${T.accent} 0%, ${T.accentMid} 100%)`,
                  boxShadow: `0 4px 14px ${alpha(T.accent, 0.3)}`,
                }}
              >
                <Typography sx={{ fontSize: '0.68rem', fontWeight: 600, opacity: 0.85, fontFamily: T.font }}>
                  Total Net Salary
                </Typography>
                <Typography sx={{ fontSize: '1.45rem', fontWeight: 800, lineHeight: 1.2, fontFamily: T.font, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {netCard.value}
                </Typography>
                <Typography sx={{ fontSize: '0.62rem', opacity: 0.85, fontFamily: T.font }}>{netCard.note}</Typography>
              </Box>

              {/* Totals list */}
              <Box sx={{ borderRadius: '12px', border: `1px solid ${T.divider}`, px: 1.5, py: 0.5 }}>
                {report.totals.filter((t) => t.label !== 'Gross Salary').map((item, i, list) => (
                  <Box
                    key={item.label}
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 1,
                      py: 1,
                      borderBottom: i < list.length - 1 ? `1px dashed ${T.divider}` : 'none',
                    }}
                  >
                    <Typography sx={{ fontSize: '0.64rem', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: T.muted, fontFamily: T.font }}>
                      {item.label}
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: T.text, fontFamily: T.font, whiteSpace: 'nowrap' }}>
                      {peso(item.value)}
                    </Typography>
                  </Box>
                ))}
              </Box>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                {renderPayrollActions(true)}
              </Box>
            </Box>
          </Box>
        );
      })()}
      </Box>

      {/* ── Delete Confirm Modal ── */}
      <Modal open={openViewModal} onClose={handleCloseViewModal}>
        <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: { xs: '92%', sm: 620 }, maxHeight: '85vh', overflowY: 'auto', bgcolor: T.surface, borderRadius: 3, boxShadow: '0 24px 80px rgba(0,0,0,0.18)', overflowX: 'hidden', border: `2px solid ${T.accentBorder}`, fontFamily: T.font }}>
          <Box sx={{ height: 4, background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)` }} />
          <Box sx={{ px: 3, py: 2.5, background: T.headerGrad, display: 'flex', alignItems: 'center', gap: 2, borderBottom: `1px solid ${T.divider}` }}>
            <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Visibility sx={{ fontSize: 18, color: T.accent }} />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 700, color: T.text, fontSize: '0.95rem', lineHeight: 1.2, fontFamily: T.font }}>Payroll Record Details</Typography>
              <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 0.2, fontFamily: T.font }}>Read-only view of the selected payroll row</Typography>
            </Box>
          </Box>

          <Box sx={{ p: 3 }}>
            {viewRow ? (
              <Grid container spacing={1.25}>
                {[
                  ['Employee Number', viewRow.employeeNumber],
                  ['Name', viewRow.name],
                  ['Department', viewRow.department],
                  ['Position', viewRow.position],
                  ['Start Date', viewRow.startDate],
                  ['End Date', viewRow.endDate],
                  ['Gross Salary', fmt(viewRow.grossSalary)],
                  ['Net Salary', fmt(viewRow.netSalary)],
                  ['Withholding Tax', fmt(viewRow.withholdingTax)],
                  ['Total Deductions', fmt(viewRow.totalDeductions)],
                  ['1st Pay', fmt(viewRow.pay1st)],
                  ['2nd Pay', fmt(viewRow.pay2nd)],
                  ['Status', viewRow.status || 'Processed'],
                  ['Date Submitted', viewRow.dateCreated ? new Date(viewRow.dateCreated).toLocaleString() : ''],
                ].map(([label, value]) => (
                  <Grid key={label} item xs={12} sm={6}>
                    <Box sx={{ border: `1px solid ${T.divider}`, borderRadius: 1.5, px: 1.25, py: 0.9, bgcolor: '#fff' }}>
                      <Typography sx={{ fontSize: '0.68rem', color: T.faint, textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700, fontFamily: T.font }}>
                        {label}
                      </Typography>
                      <Typography sx={{ mt: 0.35, fontSize: '0.82rem', color: T.text, fontWeight: 600, wordBreak: 'break-word', fontFamily: T.font }}>
                        {value || '-'}
                      </Typography>
                    </Box>
                  </Grid>
                ))}
              </Grid>
            ) : (
              <Typography sx={{ fontSize: '0.86rem', color: T.muted, fontFamily: T.font }}>
                No record selected.
              </Typography>
            )}

            <Box display="flex" justifyContent="flex-end" mt={2.5}>
              <AccentButton
                variant="outlined"
                onClick={handleCloseViewModal}
                sx={{ fontSize: '0.8rem', borderColor: T.accentBorder, color: T.muted, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, color: T.accent } }}
              >
                Close
              </AccentButton>
            </Box>
          </Box>
        </Box>
      </Modal>

      {/* ── Delete Confirm Modal ── */}
      <Modal open={openConfirm} onClose={handleCancelDelete}>
        <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: { xs: 'calc(100% - 32px)', sm: 520 }, maxHeight: '90vh', overflowY: 'auto', bgcolor: T.surface, borderRadius: 3, boxShadow: '0 24px 80px rgba(0,0,0,0.18)', border: `1px solid ${T.accentBorder}`, fontFamily: T.font }}>
          <Box sx={{ height: 4, background: 'linear-gradient(90deg, #dc2626 0%, #f87171 100%)' }} />

          {/* Header */}
          <Box sx={{ px: 3, py: 2.25, display: 'flex', alignItems: 'center', gap: 1.75, borderBottom: `1px solid ${T.divider}` }}>
            <Box sx={{ width: 40, height: 40, borderRadius: '50%', bgcolor: alpha('#dc2626', 0.1), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <DeleteForever sx={{ fontSize: 20, color: '#dc2626' }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, color: T.text, fontSize: '1rem', lineHeight: 1.25, fontFamily: T.font }}>
                Delete Processed Payroll
              </Typography>
              <Typography sx={{ fontSize: '0.75rem', color: T.muted, mt: 0.25, fontFamily: T.font }}>
                {selectedRow?.isBulk ? `${selectedRow.ids.length} selected records` : 'Review the details before you continue'}
              </Typography>
            </Box>
            <IconButton size="small" onClick={handleCancelDelete} aria-label="Close">
              <Close sx={{ fontSize: 18, color: T.muted }} />
            </IconButton>
          </Box>

          <Box sx={{ px: 3, pt: 2.5, pb: 3 }}>
            {/* Record summary */}
            {selectedRow && !selectedRow.isBulk && (
              <Box sx={{ mb: 2, p: 1.5, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.divider}`, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 0.5 }}>
                {[
                  ['Employee', selectedRow.name || '—'],
                  ['Employee No.', selectedRow.employeeNumber || '—'],
                  ['Period', [selectedRow.startDate, selectedRow.endDate].filter(Boolean).map((d) => String(d).slice(0, 10)).join(' to ') || '—'],
                ].map(([label, value]) => (
                  <React.Fragment key={label}>
                    <Typography sx={{ fontSize: '0.75rem', color: T.muted, fontFamily: T.font }}>{label}</Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: T.text, fontWeight: 600, fontFamily: T.font, wordBreak: 'break-word' }}>{value}</Typography>
                  </React.Fragment>
                ))}
              </Box>
            )}

            {/* What happens */}
            <Box sx={{ mb: 2.25, p: 1.5, borderRadius: 2, bgcolor: alpha('#f59e0b', 0.08), border: `1px solid ${alpha('#f59e0b', 0.3)}`, display: 'flex', gap: 1.25 }}>
              <WarningAmberRounded sx={{ fontSize: 20, color: '#d97706', mt: 0.1 }} />
              <Box>
                <Typography sx={{ fontWeight: 600, fontSize: '0.825rem', color: T.text, fontFamily: T.font }}>
                  {selectedRow?.isBulk ? 'These records will be removed from Payroll Processed' : 'This record will be removed from Payroll Processed'}
                </Typography>
                <Typography sx={{ fontSize: '0.775rem', color: T.muted, mt: 0.35, lineHeight: 1.5, fontFamily: T.font }}>
                  The payroll goes back to Payroll Processing as unprocessed, where it can be edited and processed again. Your remarks are saved in the audit log.
                </Typography>
              </Box>
            </Box>

            {/* Remarks */}
            <FieldInput
              fullWidth
              multiline
              minRows={3}
              size="small"
              label="Remarks / reason for deletion"
              placeholder="e.g. Wrong number of absences encoded; needs correction before release."
              value={deleteRemarks}
              onChange={(e) => setDeleteRemarks(e.target.value.slice(0, 500))}
              required
              error={deleteRemarks.length > 0 && deleteRemarks.trim().length < DELETE_REMARKS_MIN}
              helperText={
                deleteRemarks.length > 0 && deleteRemarks.trim().length < DELETE_REMARKS_MIN
                  ? `Enter at least ${DELETE_REMARKS_MIN} characters.`
                  : `${deleteRemarks.length}/500`
              }
              FormHelperTextProps={{ sx: { textAlign: deleteRemarks.trim().length >= DELETE_REMARKS_MIN || !deleteRemarks.length ? 'right' : 'left', mx: 0 } }}
              sx={{ mb: 1.25 }}
            />

            {/* Acknowledgement */}
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={deleteAcknowledged}
                  onChange={(e) => setDeleteAcknowledged(e.target.checked)}
                  sx={{ color: T.muted, '&.Mui-checked': { color: '#dc2626' }, py: 0.5 }}
                />
              }
              label={
                <Typography sx={{ fontSize: '0.8rem', color: T.text, fontFamily: T.font }}>
                  I understand that {selectedRow?.isBulk ? 'these records' : 'this record'} will be removed from Payroll Processed and returned to Payroll Processing.
                </Typography>
              }
              sx={{ alignItems: 'flex-start', mx: 0, '& .MuiFormControlLabel-label': { pt: 0.6 } }}
            />

            {/* Actions */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.25, mt: 2.5, pt: 2, borderTop: `1px solid ${T.divider}` }}>
              <AccentButton variant="outlined" onClick={handleCancelDelete} sx={{ fontSize: '0.8rem', borderColor: T.accentBorder, color: T.muted, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, color: T.accent } }}>
                Cancel
              </AccentButton>
              <AccentButton
                variant="contained"
                onClick={handleConfirm}
                disabled={!canConfirmDelete}
                startIcon={<DeleteForever sx={{ fontSize: '16px !important' }} />}
                sx={{ fontSize: '0.8rem', bgcolor: '#dc2626', color: '#fff', '&:hover': { bgcolor: '#b91c1c' }, '&.Mui-disabled': { bgcolor: alpha('#dc2626', 0.3), color: '#fff' } }}
              >
                {selectedRow?.isBulk ? `Delete ${selectedRow.ids.length} Records` : 'Delete Record'}
              </AccentButton>
            </Box>
          </Box>
        </Box>
      </Modal>

      {/* ── Confidential Password Modal ── */}
      <Modal open={openConfidentialPassword} onClose={handleConfidentialPasswordCancel}>
        <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: { xs: '90%', sm: 500 }, bgcolor: T.surface, borderRadius: 3, boxShadow: '0 24px 80px rgba(0,0,0,0.18)', overflow: 'hidden', border: `2px solid ${T.accentBorder}`, fontFamily: T.font }}>
          <Box sx={{ height: 4, background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)` }} />
          <Box sx={{ px: 3, py: 2.5, background: T.headerGrad, display: 'flex', alignItems: 'center', gap: 2, borderBottom: `1px solid ${T.divider}` }}>
            <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Lock sx={{ fontSize: 18, color: T.accent }} />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 700, color: T.text, fontSize: '0.95rem', fontFamily: T.font }}>Authorization Required</Typography>
              <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 0.2, fontFamily: T.font }}>Sensitive operation verification</Typography>
            </Box>
          </Box>
          <Box sx={{ p: 3 }}>
            <Typography sx={{ mb: 2.5, color: T.muted, fontSize: '0.875rem', fontFamily: T.font }}>Please enter the authorized password to proceed with the deletion.</Typography>
            <FieldInput autoFocus fullWidth label="Enter Confidential Password" type="password" size="small" value={confidentialPasswordInput} onChange={(e) => { setConfidentialPasswordInput(e.target.value); setConfidentialPasswordError(''); }} onKeyPress={(e) => { if (e.key === 'Enter') handleConfidentialPasswordSubmit(); }} error={!!confidentialPasswordError} helperText={confidentialPasswordError || ' '} sx={{ mb: 1.5 }} />
            <Box display="flex" justifyContent="flex-end" gap={1.25}>
              <AccentButton variant="outlined" onClick={handleConfidentialPasswordCancel} sx={{ fontSize: '0.8rem', borderColor: T.accentBorder, color: T.muted, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, color: T.accent } }}>Cancel</AccentButton>
              <AccentButton variant="contained" onClick={handleConfidentialPasswordSubmit} startIcon={<Lock sx={{ fontSize: '14px !important' }} />} sx={{ fontSize: '0.8rem', bgcolor: T.accent, color: '#fff', '&:hover': { bgcolor: T.accentDark } }}>Verify</AccentButton>
            </Box>
          </Box>
        </Box>
      </Modal>

      {/* ── Release Confirm Modal ── */}
      <Modal open={openReleaseConfirm} onClose={() => setOpenReleaseConfirm(false)}>
        <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: { xs: '90%', sm: 500 }, bgcolor: T.surface, borderRadius: 3, boxShadow: '0 24px 80px rgba(0,0,0,0.18)', overflow: 'hidden', border: `2px solid ${T.accentBorder}`, fontFamily: T.font }}>
          <Box sx={{ height: 4, background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)` }} />
          <Box sx={{ px: 3, py: 2.5, background: T.headerGrad, display: 'flex', alignItems: 'center', gap: 2, borderBottom: `1px solid ${T.divider}` }}>
            <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CloudUpload sx={{ fontSize: 18, color: T.accent }} />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 700, color: T.text, fontSize: '0.95rem', fontFamily: T.font }}>Release Payroll Records</Typography>
              <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 0.2, fontFamily: T.font }}>Move records to released module</Typography>
            </Box>
          </Box>
          <Box sx={{ p: 3 }}>
            <Alert severity="info" sx={{ mb: 2.5, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, '& .MuiAlert-icon': { color: T.accent } }}>
              <Typography sx={{ fontWeight: 600, fontSize: '0.875rem', mb: 0.25, fontFamily: T.font }}>Release {selectedRows.length} Payroll Record{selectedRows.length > 1 ? 's' : ''}</Typography>
              <Typography sx={{ fontSize: '0.78rem', color: T.muted, fontFamily: T.font }}>Records will be moved to <strong>Payroll Released</strong> and will no longer be editable. Their payslips will be released across the system, and each employee will be notified.</Typography>
            </Alert>
            {releaseLoading && <Box sx={{ mt: 2, mb: 2.5, height: '4px', width: '100%', borderRadius: '2px', background: `linear-gradient(90deg, ${T.accent}, ${T.accentMid}, ${T.accent})`, backgroundSize: '200% 100%', animation: 'pulseLine 1.5s linear infinite' }} />}
            <Box display="flex" justifyContent="flex-end" gap={1.25}>
              <AccentButton variant="outlined" onClick={() => setOpenReleaseConfirm(false)} disabled={releaseLoading} sx={{ fontSize: '0.8rem', borderColor: T.accentBorder, color: T.muted, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, color: T.accent } }}>Cancel</AccentButton>
              <AccentButton variant="contained" onClick={handleReleasePayroll} disabled={releaseLoading} startIcon={releaseLoading ? <CircularProgress size={14} sx={{ color: '#fff' }} /> : <CloudUpload sx={{ fontSize: '14px !important' }} />} sx={{ fontSize: '0.8rem', bgcolor: T.accent, color: '#fff', minWidth: 120, '&:hover': { bgcolor: T.accentDark }, '&:disabled': { bgcolor: '#e0e0e0', color: '#9e9e9e' } }}>
                {releaseLoading ? 'Releasing…' : 'Release'}
              </AccentButton>
            </Box>
          </Box>
        </Box>
      </Modal>

      {/* ── Employees left out of the download (no Budget Department) ── */}
      <EmployeeIssueListDialog
        open={skippedListOpen}
        onClose={() => setSkippedListOpen(false)}
        title={`${exportAvailability.skippedEmployees?.length || 0} employee${exportAvailability.skippedEmployees?.length === 1 ? '' : 's'} without a Budget Department`}
        subtitle={`${monthOptions.find((m) => m.value === exportMonth)?.label || ''} ${exportYear} · ${exportIncludeLabel(exportInclude)} — included in the payroll download under their own department / category (warning only).`}
        rows={exportAvailability.skippedEmployees || []}
        columns={[
          { key: 'name', label: 'Name' },
          { key: 'employeeNumber', label: 'Employee No.' },
          { key: 'department', label: 'Department' },
          { key: 'employmentType', label: 'Employment Category' },
        ]}
        action={{ label: 'Open Department Assignment', route: '/department-assignment' }}
      />

      {/* ── Appendix 33 Download Modal ── */}
      <Modal open={openExportAppendix33} onClose={() => setOpenExportAppendix33(false)}>
        <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: { xs: '90%', sm: 480 }, bgcolor: T.surface, borderRadius: 3, boxShadow: '0 24px 80px rgba(0,0,0,0.18)', overflow: 'hidden', border: `2px solid ${T.accentBorder}`, fontFamily: T.font }}>
          <Box sx={{ height: 4, background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)` }} />
          <Box sx={{ px: 3, py: 2.5, background: T.headerGrad, display: 'flex', alignItems: 'center', gap: 2, borderBottom: `1px solid ${T.divider}` }}>
            <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <DescriptionIcon sx={{ fontSize: 18, color: T.accent }} />
            </Box>
            <Box>
              <Typography sx={{ fontWeight: 700, color: T.text, fontSize: '0.95rem', fontFamily: T.font }}>Download Payroll Excel</Typography>
              <Typography sx={{ fontSize: '0.72rem', color: T.muted, mt: 0.2, fontFamily: T.font }}>Choose the period and which department to include</Typography>
            </Box>
          </Box>
          <Box sx={{ p: 3 }}>
            <Typography sx={{ fontSize: '0.82rem', color: T.muted, mb: 2, fontFamily: T.font }}>
              Choose month and year. Include only shows departments and employment categories enabled in Appendix 33 settings.
            </Typography>
            <Box sx={{ display: 'flex', gap: 1.5, mb: 2 }}>
              <FormControl size="small" fullWidth>
                <InputLabel sx={{ fontSize: '0.82rem', fontFamily: T.font }}>Month</InputLabel>
                <Select value={exportMonth} onChange={(e) => setExportMonth(e.target.value)} label="Month" sx={filterSelectSx}>
                  {monthOptions.filter((opt) => opt.value).map((opt) => (
                    <MenuItem key={opt.value} value={opt.value} sx={{ fontSize: '0.82rem', fontFamily: T.font }}>{opt.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small" fullWidth>
                <InputLabel sx={{ fontSize: '0.82rem', fontFamily: T.font }}>Year</InputLabel>
                <Select value={exportYear} onChange={(e) => setExportYear(e.target.value)} label="Year" sx={filterSelectSx}>
                  {payrollYearOptions.map((y) => (
                    <MenuItem key={y} value={String(y)} sx={{ fontSize: '0.82rem', fontFamily: T.font }}>{y}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>
            {/* Which blocks go into the workbook: tick as many as needed */}
            <Box sx={{ mb: 2, border: `1px solid ${T.accentBorder}`, borderRadius: 2, overflow: 'hidden' }}>
              <Box sx={{ px: 1.5, py: 0.75, bgcolor: T.accentFaint, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: T.accent, fontFamily: T.font }}>Include</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: T.muted, fontFamily: T.font }}>
                  {exportInclude.length ? `${exportInclude.length} selected` : 'All'}
                </Typography>
              </Box>
              <Box sx={{ maxHeight: 250, overflowY: 'auto', px: 0.75, py: 0.5 }}>
                {(() => {
                  const rowSx = { m: 0, width: '100%', '& .MuiFormControlLabel-label': { fontSize: '0.82rem', fontFamily: T.font } };
                  const heading = (text) => (
                    <Typography sx={{ px: 1, pt: 1, pb: 0.25, fontSize: '0.68rem', fontWeight: 700, color: T.accent, fontFamily: T.font, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {text}
                    </Typography>
                  );
                  const item = (value, label) => (
                    <FormControlLabel
                      key={value}
                      sx={rowSx}
                      control={<Checkbox size="small" checked={exportInclude.includes(value)} onChange={() => toggleExportInclude(value)} sx={{ color: T.accentBorder, '&.Mui-checked': { color: T.accent } }} />}
                      label={label}
                    />
                  );
                  return (
                    <>
                      <FormControlLabel
                        sx={rowSx}
                        control={<Checkbox size="small" checked={exportInclude.length === 0} onChange={() => setExportInclude([])} sx={{ color: T.accentBorder, '&.Mui-checked': { color: T.accent } }} />}
                        label={<b>All enabled departments & categories</b>}
                      />
                      {exportScopes.departments.length > 0 && heading('Departments')}
                      {exportScopes.departments.map((dept) => item(`dept:${dept.code}`, dept.description || dept.code))}
                      {exportScopes.employmentTypes.length > 0 && heading('Employment categories')}
                      {exportScopes.employmentTypes.map((row) => item(`emp:${row.typeName}`, `${row.typeName}${row.parentGroup ? ` (${row.parentGroup})` : ''}`))}
                      {(downloadScopes.customTabs || []).length > 0 && heading('Custom tabs')}
                      {(downloadScopes.customTabs || []).map((c) => item(`tab:${c.name}`, c.name))}
                    </>
                  );
                })()}
              </Box>
            </Box>
            {!exportScopes.departments.length && !exportScopes.employmentTypes.length && !(downloadScopes.customTabs || []).length && (
              <Alert severity="warning" sx={{ mb: 2, borderRadius: 2, fontFamily: T.font }}>
                No departments or employment categories are enabled yet. A technical user must map them under Appendix 33 layout first.
              </Alert>
            )}
            {exportAvailability.loading && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2.5 }}>
                <CircularProgress size={14} sx={{ color: T.accent }} />
                <Typography sx={{ fontSize: '0.78rem', color: T.muted, fontFamily: T.font }}>
                  Checking if payroll data is available…
                </Typography>
              </Box>
            )}
            {!exportAvailability.loading && exportAvailability.count === 0 && (
              <Alert severity="warning" sx={{ mb: 2.5, borderRadius: 2, fontFamily: T.font }}>
                <Typography sx={{ fontWeight: 600, fontSize: '0.82rem', fontFamily: T.font }}>
                  No payroll data available
                </Typography>
                <Typography sx={{ fontSize: '0.76rem', color: T.muted, fontFamily: T.font }}>
                  {exportAvailability.error || `No finalized payroll found for ${monthOptions.find((m) => m.value === exportMonth)?.label || 'this month'} ${exportYear} in ${exportIncludeLabel(exportInclude)}. Choose a different period or include option.`}
                </Typography>
                {exportAvailability.skippedEmployees?.length > 0 && (
                  <Button size="small" startIcon={<Visibility sx={{ fontSize: '15px !important' }} />} onClick={() => setSkippedListOpen(true)} sx={{ mt: 0.75, ml: -0.75, textTransform: 'none', fontSize: '0.76rem', fontWeight: 600, color: T.accent, fontFamily: T.font }}>
                    View employees
                  </Button>
                )}
              </Alert>
            )}
            {!exportAvailability.loading && exportAvailability.count > 0 && (
              <Alert severity="success" sx={{ mb: 2.5, borderRadius: 2, fontFamily: T.font }}>
                <Typography sx={{ fontWeight: 600, fontSize: '0.82rem', fontFamily: T.font }}>
                  {exportAvailability.count} record{exportAvailability.count === 1 ? '' : 's'} available
                </Typography>
                <Typography sx={{ fontSize: '0.76rem', color: T.muted, fontFamily: T.font }}>
                  {monthOptions.find((m) => m.value === exportMonth)?.label} {exportYear} · {exportIncludeLabel(exportInclude)}
                </Typography>
              </Alert>
            )}
            {!exportAvailability.loading && exportAvailability.count > 0 && exportAvailability.skippedNoBudget > 0 && (
              <Alert severity="warning" sx={{ mb: 2.5, mt: -1.5, borderRadius: 2, fontFamily: T.font }}>
                <Typography sx={{ fontSize: '0.78rem', fontFamily: T.font }}>
                  {exportAvailability.skippedNoBudget} employee{exportAvailability.skippedNoBudget === 1 ? ' has' : 's have'} no Budget Department.
                  They are still included, under their own department / employment category.
                </Typography>
                {exportAvailability.skippedEmployees?.length > 0 && (
                  <Button size="small" startIcon={<Visibility sx={{ fontSize: '15px !important' }} />} onClick={() => setSkippedListOpen(true)} sx={{ mt: 0.75, ml: -0.75, textTransform: 'none', fontSize: '0.76rem', fontWeight: 600, color: T.accent, fontFamily: T.font }}>
                    View employees
                  </Button>
                )}
              </Alert>
            )}
            {!exportAvailability.loading && exportAvailability.count == null && exportAvailability.error && (
              <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2, fontFamily: T.font }}>
                {exportAvailability.error}
              </Alert>
            )}
            <Box display="flex" justifyContent="flex-end" gap={1.25}>
              <AccentButton variant="outlined" onClick={() => setOpenExportAppendix33(false)} sx={{ fontSize: '0.8rem', borderColor: T.accentBorder, color: T.muted, '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, color: T.accent } }}>Cancel</AccentButton>
              <AccentButton
                variant="contained"
                onClick={handleExportAppendix33}
                disabled={!exportMonth || !exportYear || exportAvailability.loading || exportAvailability.count === 0}
                startIcon={exportAvailability.loading ? <CircularProgress size={14} sx={{ color: '#fff' }} /> : <Visibility sx={{ fontSize: '14px !important' }} />}
                sx={{ fontSize: '0.8rem', bgcolor: T.accent, color: '#fff', '&:hover': { bgcolor: T.accentDark }, '&:disabled': { bgcolor: '#e0e0e0', color: '#9e9e9e' } }}
              >
                Preview
              </AccentButton>
            </Box>
          </Box>
        </Box>
      </Modal>

      <style>{`@keyframes pulseLine { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }`}</style>

      <Appendix33PreviewDialog
        open={Boolean(appendixPreview)}
        data={appendixPreview}
        onClose={() => setAppendixPreview(null)}
        onDownload={handleDownloadAppendixPreview}
        onApplyEdits={handleApplyAppendixEdits}
      />

      <LoadingOverlay open={overlayLoading || releaseLoading} message={releaseLoading ? 'Releasing...' : 'Processing...'} />
      <SuccessfulOverlay open={successOpen} action={successAction} onClose={() => setSuccessOpen(false)} />

      <Snackbar open={snackbarOpen} autoHideDuration={snackbarSeverity === 'info' ? 6000 : 4000} onClose={() => setSnackbarOpen(false)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        <Alert
          onClose={() => setSnackbarOpen(false)}
          severity={snackbarSeverity}
          sx={{
            width: '100%',
            backgroundColor: snackbarSeverity === 'error' ? '#d32f2f' : T.accent,
            color: 'white',
            fontFamily: T.font,
            '& .MuiAlert-icon': { color: 'white' },
            '& .MuiAlert-action': { color: 'white' },
          }}
        >
          {snackbarMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
};

export default PayrollProcessed;