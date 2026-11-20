import API_BASE_URL from '../../apiConfig';
import React, { useEffect, useState, useRef, useMemo } from 'react';
import axios from 'axios';
import {
  TablePagination,
  Paper,
  Typography,
  Container,
  Alert,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Box,
  TextField,
  InputAdornment,
  Button,
  Modal,
  Grid,
  Checkbox,
  CircularProgress,
  Card,
  CardContent,
  Chip,
  IconButton,
  Tooltip,
  Divider,
  Backdrop,
  AppBar,
  Toolbar,
  Badge,
  styled,
  alpha,
  Fade,
  Avatar,
  Slider,
  Fab,
  Slide,
  Portal,
  Dialog,
  Snackbar,
} from '@mui/material';
import LoadingOverlay from '../LoadingOverlay';
import SuccessfulOverlay from '../SuccessfulOverlay';
import { useSystemSettings } from '../../hooks/useSystemSettings';
import usePageAccess from '../../hooks/usePageAccess';
import { usePayrollFormulas } from '../../hooks/usePayrollFormulas';
import AccessDenied from '../AccessDenied';
import usePayrollRealtimeRefresh from '../../hooks/usePayrollRealtimeRefresh';
import SearchIcon from '@mui/icons-material/Search';
import {
  Add as AddIcon,
  Edit as EditIcon,
  Delete as DeleteIcon,
  Save as SaveIcon,
  Cancel as CancelIcon,
  ExitToApp,
  Payment,
  BusinessCenter,
  CreditCard,
  Visibility,
  Close,
  EmojiPeople,
  FilterList,
  GetApp,
  CheckCircle,
  Error,
  Warning,
  Info,
  Refresh,
  Dashboard,
  ZoomIn,
  ZoomOut,
  GridOn,
  FindInPage,
  CalendarToday,
  RestartAlt,
} from '@mui/icons-material';
import PeopleIcon from '@mui/icons-material/People';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PendingIcon from '@mui/icons-material/Pending';
import BarChartIcon from '@mui/icons-material/BarChart';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DepartmentAutocomplete from '../shared/DepartmentAutocomplete';
import EmployeeIssueListDialog from './EmployeeIssueListDialog';
import CustomTabTools from './CustomTabTools';
import {
  SHEET_TAB_ORDER_KEY,
  toNum,
  APPENDIX33_SHEETS,
  appendixColumns,
  excelWidthPx,
  sheetDefFor,
  OverflowTip,
  HeadTip,
  SheetEditInput,
} from './appendix33Sheet';
import PayrollCellTrace, { TRACE_CELL_COLOR, TRACE_SOURCE_COLOR } from './PayrollCellTrace';
import { traceCell } from '../../utils/payrollCellTrace';
import { netAmountDueOf } from '../../utils/payrollCalculator';
import { matchesCategoryLabel, jobOrderFilterItems, jobOrderItemSx } from '../../utils/jobOrderCategoryFilter';


const isRowProcessed = (row) => row.status === 'Processed' || row.status === 1;

// ─── Unified Design Tokens ────────────────────────────────────────────────────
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

const Bone = ({ w = '100%', h = 14, r = 6, sx = {} }) => (
  <Box
    sx={{
      width: w,
      height: h,
      borderRadius: r,
      background:
        'linear-gradient(90deg, rgba(109,35,35,0.07) 25%, rgba(109,35,35,0.14) 50%, rgba(109,35,35,0.07) 75%)',
      backgroundSize: '800px 100%',
      animation: 'payrollShimmer 1.6s infinite linear',
      flexShrink: 0,
      ...sx,
    }}
  />
);

// ─── Styled Primitives ────────────────────────────────────────────────────────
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

// ── Global Poppins override for all MUI Typography / table cells ──────────────
const globalFontSx = {
  '& *': { fontFamily: `${T.font} !important` },
};


/**
 * Payroll fields the Edit dialog offers that have no column on Appendix 33.
 * Kept so nothing that could be edited before becomes unreachable.
 */
const NON_APPENDIX_EDIT_FIELDS = [
  { label: 'Rate NBC 584', field: 'rateNbc584' },
  { label: 'NBC 594', field: 'nbc594' },
  { label: 'EAL', field: 'eal' },
];

/** Fields the payroll formulas fill in, used when the formula list has not loaded. */
const DEFAULT_FORMULA_FIELDS = [
  'grossSalary',
  'abs',
  'PhilHealthContribution',
  'personalLifeRetIns',
  'netSalary',
  'totalGsisDeds',
  'totalPagibigDeds',
  'totalOtherDeds',
  'totalDeductions',
  'pay1st',
  'pay2nd',
  'rtIns',
];


/** Spreadsheet-style cell: shows the formatted amount, edits the raw value, saves on Enter / blur. */
const InlineSheetInput = ({ value, display, align, label, onCommit, onFocusCell }) => {
  const [draft, setDraft] = useState(null);
  const ref = useRef(null);
  const cancelled = useRef(false);
  return (
    <input
      ref={ref}
      className="xl-input"
      value={draft ?? display ?? ''}
      inputMode="decimal"
      autoComplete="off"
      aria-label={`${label} (edit)`}
      style={{ textAlign: align }}
      onFocus={() => {
        cancelled.current = false;
        onFocusCell?.();
        const n = Number(String(value ?? '').replace(/,/g, ''));
        setDraft(!Number.isFinite(n) || n === 0 ? '' : String(value).replace(/,/g, ''));
        requestAnimationFrame(() => ref.current?.select());
      }}
      onChange={(e) => /^[\d.,]*$/.test(e.target.value) && setDraft(e.target.value)}
      onBlur={() => {
        const d = draft;
        setDraft(null);
        if (d !== null && !cancelled.current) onCommit(d);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
};


const PayrollProcess = () => {
  const numericInputFields = new Set([
    'rateNbc584',
    'nbc594',
    'rateNbc594',
    'nbcDiffl597',
    'increment',
    'grossSalary',
    'abs',
    'h',
    'm',
    'pay1st',
    'pay2nd',
    'ec',
    'withholdingTax',
    'personalLifeRetIns',
    'gsisSalaryLoan',
    'gsisPolicyLoan',
    'gfal',
    'gsisArrears',
    'cpl',
    'mpl',
    'eal',
    'mplLite',
    'emergencyLoan',
    'totalGsisDeds',
    'pagibigFundCont',
    'multiPurpLoan',
    'pagibig2',
    'totalPagibigDeds',
    'PhilHealthContribution',
    'liquidatingCash',
    'landbankSalaryLoan',
    'earistCreditCoop',
    'feu',
    'rel',
    'gsl',
    'gbk',
    'gsisOthers',
    'pagibigCalLoan',
    'pagibigOthers',
    'mtslaSalaryLoan',
    'totalOtherDeds',
    'totalDeductions',
    'rtIns',
    'pay1stCompute',
    'pay2ndCompute',
  ]);

  const formatNumericInput = (rawValue) => {
    const stripped = String(rawValue ?? '')
      .replace(/,/g, '')
      .replace(/[^\d.]/g, '');
    if (!stripped) return '';
    const [intPartRaw, ...decimalParts] = stripped.split('.');
    const intPart = intPartRaw.replace(/^0+(?=\d)/, '') || '0';
    const decimalPart = decimalParts.join('').slice(0, 2);
    const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return decimalParts.length > 0
      ? `${withCommas}.${decimalPart}`
      : withCommas;
  };

  const stripNumericFormatting = (value) =>
    String(value ?? '').replace(/,/g, '');

  const { settings } = useSystemSettings();

  const {
    hasAccess,
    loading: accessLoading,
    error: accessError,
  } = usePageAccess('payroll-table');
  const {
    formulas: payrollFormulas,
    calculatePayroll,
    loading: formulasLoading,
  } = usePayrollFormulas();

  const [data, setData] = useState([]);
  const [error, setError] = useState('');
  const [departments, setDepartments] = useState([]);
  const [selectedDepartment, setSelectedDepartment] = useState('');
  const [filteredData, setFilteredData] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [openModal, setOpenModal] = useState(false);
  const [editRow, setEditRow] = useState(null);
  /** editRow as it was when the Edit dialog opened (for the audit: which fields the user changed). */
  const editRowOriginalRef = useRef(null);
  const tabScrollRef = useRef(null);
  const [tabScrollEdge, setTabScrollEdge] = useState({ left: false, right: true });
  const [editModalContext, setEditModalContext] = useState('FULL_VIEW');
  const [isPayrollProcessed, setIsPayrollProcessed] = useState(false);
  const [finalizedPayroll, setFinalizedPayroll] = useState([]);
  const [duplicateEmployeeNumbers, setDuplicateEmployeeNumbers] = useState([]);
  const [duplicateListOpen, setDuplicateListOpen] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [selectedRows, setSelectedRows] = useState([]);
  const [searchTimeout, setSearchTimeout] = useState(null);
  const [isSearching, setIsSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [successAction, setSuccessAction] = useState('');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(20);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [openViewModal, setOpenViewModal] = useState(false);
  const [viewRow, setViewRow] = useState(null);
  const [viewModalContext, setViewModalContext] = useState('FULL_VIEW');
  const [, setSummaryData] = useState({
    totalEmployees: 0,
    processedEmployees: 0,
    unprocessedEmployees: 0,
    totalGrossSalary: 0,
    totalNetSalary: 0,
  });
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [bulkSaveProgress, setBulkSaveProgress] = useState({
    current: 0,
    total: 0,
  });
  const [bulkSaveOpen, setBulkSaveOpen] = useState(false);
  const [payrollFormulasData, setPayrollFormulasData] = useState([]);
  const [empCatMap, setEmpCatMap] = useState({});
  const [selectedEmpCat, setSelectedEmpCat] = useState('');
  const [activePayrollView, setActivePayrollView] = useState('FULL_VIEW');
  // The clicked sheet cell: { viewKey, rowKey, colIdx, jump, back: [{ viewKey, colIdx }] }.
  const [cellTrace, setCellTrace] = useState(null);
  useEffect(() => {
    if (!cellTrace?.jump) return;
    document
      .querySelector('.xl-trace-cell')
      ?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [cellTrace]);
  // Bottom tab of the sheet views: 'SUMMARY', 'ALL', 'dept:<code>' or 'cat:<typeName>'.
  const [sheetTab, setSheetTab] = useState('ALL');
  // Right-hand payroll report panel can be hidden from the table header.
  const [showReport, setShowReport] = useState(true);
  // Custom order of those tabs (keys), remembered in this browser.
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
  // Departments / employment categories enabled for Appendix 33 download.
  const [downloadScopes, setDownloadScopes] = useState({ departments: [], employmentTypes: [], customTabs: [] });
  // Department Assignment rows (budget target per employee), for tab routing and totals.
  const [budgetAssignments, setBudgetAssignments] = useState([]);

  // ─ SECTION A: Payroll Month Filter State ─
  const currentYear = new Date().getFullYear();
  const payrollYearOptions = Array.from({ length: 7 }, (_, i) => currentYear - 3 + i);
  const payrollMonths = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  const [selectedPayrollYear,  setSelectedPayrollYear]  = useState(currentYear);
  const [selectedPayrollMonth, setSelectedPayrollMonth] = useState(null); // 0-based index or null
  const [selectedMonthDays,    setSelectedMonthDays]    = useState(null); // calendar day count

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
      const res = await axios.get(
        `${API_BASE_URL}/api/payroll-formulas`,
        getAuthHeaders(),
      );
      setPayrollFormulasData(res.data);
    } catch (err) {
      console.error('Error fetching payroll formulas:', err);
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

  const HeaderTooltip = ({ fieldKey, fullName, children }) => {
    const formulaInfo = getFormulaTooltip(fieldKey);
    const tooltipContent = (
      <Box sx={{ maxWidth: 320, p: 0.5, fontFamily: T.font }}>
        <Typography
          variant="body2"
          sx={{
            fontWeight: 700,
            mb: formulaInfo ? 0.5 : 0,
            fontFamily: T.font,
          }}
        >
          {fullName}
        </Typography>
        {formulaInfo && (
          <>
            <Typography
              variant="caption"
              sx={{
                display: 'block',
                fontFamily: 'monospace',
                bgcolor: 'rgba(255,255,255,0.15)',
                borderRadius: 1,
                px: 1,
                py: 0.5,
                mt: 0.5,
                wordBreak: 'break-all',
              }}
            >
              {formulaInfo.readable}
            </Typography>
            {formulaInfo.description && (
              <Typography
                variant="caption"
                sx={{
                  display: 'block',
                  mt: 0.5,
                  opacity: 0.85,
                  fontFamily: T.font,
                }}
              >
                {formulaInfo.description}
              </Typography>
            )}
          </>
        )}
      </Box>
    );
    return (
      <Tooltip title={tooltipContent} arrow placement="top">
        <span style={{ cursor: 'help', display: 'inline-block' }}>
          {children}
        </span>
      </Tooltip>
    );
  };

  const handleView = (rowId, contextView = activePayrollView) => {
    const row = computedRows.find((item) => item.id === rowId);
    setViewRow(row);
    setViewModalContext(contextView || 'FULL_VIEW');
    setOpenViewModal(true);
  };
  const handleCloseView = () => {
    setOpenViewModal(false);
    setViewRow(null);
    setViewModalContext('FULL_VIEW');
  };

  const monthOptions = [
    { value: '', label: 'All Months' },
    { value: '01', label: 'January' },
    { value: '02', label: 'February' },
    { value: '03', label: 'March' },
    { value: '04', label: 'April' },
    { value: '05', label: 'May' },
    { value: '06', label: 'June' },
    { value: '07', label: 'July' },
    { value: '08', label: 'August' },
    { value: '09', label: 'September' },
    { value: '10', label: 'October' },
    { value: '11', label: 'November' },
    { value: '12', label: 'December' },
  ];
  const yearOptions = [
    { value: '', label: 'All Years' },
    { value: '2024', label: '2024' },
    { value: '2025', label: '2025' },
    { value: '2026', label: '2026' },
  ];

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    };
  };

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

  const canSubmit = selectedRows.length > 0;
  const handleChangePage = (event, newPage) => setPage(newPage);
  const handleChangeRowsPerPage = (event) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const testAuth = async () => {
    try {
      await axios.get(
        `${API_BASE_URL}/PayrollRoute/test-auth`,
        getAuthHeaders(),
      );
    } catch (error) {
      console.error('Auth test failed:', error.response?.data || error.message);
    }
  };

  const fetchFinalizedPayroll = async () => {
    try {
      const res = await axios.get(
        `${API_BASE_URL}/PayrollRoute/payroll-processed`,
        getAuthHeaders(),
      );
      setFinalizedPayroll(res.data);
    } catch (err) {
      console.error('Error fetching finalized payroll:', err);
    }
  };

  useEffect(() => {
    fetchFinalizedPayroll();
  }, []);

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

  const computeSummaryForRows = (rows) => {
    const processedEmployees = rows.filter(
      (item) => item.status === 'Processed' || item.status === 1,
    ).length;
    const unprocessedEmployees = rows.filter(
      (item) => item.status !== 'Processed' && item.status !== 1,
    ).length;
    const totalGrossSalary = rows.reduce(
      (sum, item) => sum + parseFloat(item.grossSalary || 0),
      0,
    );
    const totalNetSalary = rows.reduce(
      (sum, item) => sum + parseFloat(item.netSalary || 0),
      0,
    );
    return {
      totalEmployees: rows.length,
      processedEmployees,
      unprocessedEmployees,
      totalGrossSalary,
      totalNetSalary,
    };
  };

  const getFilteredRows = (baseRows, department, status, month, year) => {
    let filtered = [...baseRows];
    if (status && status !== '')
      filtered = filtered.filter((r) => r.status === status);
    if (department && department !== '')
      filtered = filtered.filter((r) => r.department === department);
    if (month && month !== '')
      filtered = filtered.filter((r) =>
        r.startDate
          ? String(new Date(r.startDate).getMonth() + 1).padStart(2, '0') ===
            month
          : false,
      );
    if (year && year !== '')
      filtered = filtered.filter((r) =>
        r.startDate
          ? new Date(r.startDate).getFullYear().toString() === year
          : false,
      );
    return filtered;
  };

  const applyFilters = (
    department,
    search,
    status,
    month,
    year,
    empCat = selectedEmpCat,
  ) => {
    let filtered = getFilteredRows(data, department, status, month, year);
    if (empCat) {
      filtered = filtered.filter((record) => {
        const cat = empCatMap[record.employeeNumber?.toString()];
        return cat?.label === empCat;
      });
    }
    setFilteredData(filtered);
    setSummaryData(computeSummaryForRows(filtered));
    setIsPayrollProcessed(filtered.length === 0);
    setPage(0);
  };

  const fetchPayrollData = async (searchTermParam = '') => {
    try {
      setIsSearching(true);
      const url = searchTermParam
        ? `${API_BASE_URL}/PayrollRoute/payroll/search?searchTerm=${searchTermParam}`
        : `${API_BASE_URL}/PayrollRoute/payroll-with-remittance`;
      const res = await axios.get(url, getAuthHeaders());
      const seen = new Map();
      const duplicates = new Set();
      res.data.forEach((item) => {
        const key = `${item.name}|${item.employeeNumber}|${item.startDate}|${item.endDate}`;
        if (seen.has(key)) duplicates.add(key);
        else seen.set(key, item);
      });
      const normalizedData = res.data.map((item) => {
        const n = {
          ...item,
          increment: item.increment ?? 0,
          gsisSalaryLoan: item.gsisSalaryLoan ?? 0,
          gsisPolicyLoan: item.gsisPolicyLoan ?? 0,
          gfal: item.gfal ?? 0,
          gsisArrears: item.gsisArrears ?? 0,
          cpl: item.cpl ?? 0,
          mpl: item.mpl ?? 0,
          eal: item.eal ?? 0,
          mplLite: item.mplLite ?? 0,
          emergencyLoan: item.emergencyLoan ?? 0,
          pagibigFundCont: item.pagibigFundCont ?? 0,
          pagibig2: item.pagibig2 ?? 0,
          multiPurpLoan: item.multiPurpLoan ?? 0,
          liquidatingCash: item.liquidatingCash ?? 0,
          landbankSalaryLoan: item.landbankSalaryLoan ?? 0,
          earistCreditCoop: item.earistCreditCoop ?? 0,
          feu: item.feu ?? 0,
          gsl: item.gsl ?? 0,
          gbk: item.gbk ?? 0,
          gsisOthers: item.gsisOthers ?? 0,
          pagibigCalLoan: item.pagibigCalLoan ?? 0,
          pagibigOthers: item.pagibigOthers ?? 0,
          mtslaSalaryLoan: item.mtslaSalaryLoan ?? 0,
          h: item.h ?? 0,
          m: item.m ?? 0,
          s: item.s ?? 0,
          withholdingTax: item.withholdingTax ?? 0,
          ec: item.ec ?? 0,
          rateNbc594: item.rateNbc594 ?? 0,
          nbcDiffl597: item.nbcDiffl597 ?? 0,
          status:
            item.status === 'Processed' || item.status === 1
              ? 'Processed'
              : 'Unprocessed',
        };
        return calculatePayroll(n) || n;
      });
      setDuplicateEmployeeNumbers([...duplicates]);
      setData(normalizedData);
      let baseFiltered = getFilteredRows(
        normalizedData,
        selectedDepartment,
        selectedStatus,
        selectedMonth,
        selectedYear,
      );
      if (selectedEmpCat) {
        baseFiltered = baseFiltered.filter((record) => {
          const cat = empCatMap[record.employeeNumber?.toString()];
          return matchesCategoryLabel(cat?.label, selectedEmpCat);
        });
      }
      setFilteredData(baseFiltered);
      setSummaryData(computeSummaryForRows(baseFiltered));
      setIsPayrollProcessed(baseFiltered.length === 0);
      setPage(0);
    } catch (err) {
      console.error('Error fetching payroll data:', err);
      setError('An error occurred while fetching the payroll data.');
    } finally {
      setIsSearching(false);
    }
  };

  const fetchDepartments = async () => {
    try {
      const response = await axios.get(
        `${API_BASE_URL}/api/department-table`,
        getAuthHeaders(),
      );
      setDepartments(response.data);
    } catch (err) {
      console.error('Error fetching departments:', err);
    }
  };

  usePayrollRealtimeRefresh(() => {
    fetchFinalizedPayroll();
    fetchDepartments();
    fetchPayrollData(searchTerm);
    fetchPayrollFormulasData();
    fetchEmpCatMap();
  });

  useEffect(() => {
    testAuth();
    fetchPayrollData();
    fetchDepartments();
    fetchPayrollFormulasData();
    fetchEmpCatMap();
  }, []);
  useEffect(() => {
    return () => {
      if (searchTimeout) clearTimeout(searchTimeout);
    };
  }, [searchTimeout]);

  const handleDepartmentChange = (e) => {
    const v = e.target.value;
    setSelectedDepartment(v);
    applyFilters(v, searchTerm, selectedStatus, selectedMonth, selectedYear);
  };
  const handleStatusChange = (e) => {
    const v = e.target.value;
    setSelectedStatus(v);
    applyFilters(
      selectedDepartment,
      searchTerm,
      v,
      selectedMonth,
      selectedYear,
    );
  };
  const handleMonthChange = (e) => {
    const v = e.target.value;
    setSelectedMonth(v);
    applyFilters(
      selectedDepartment,
      searchTerm,
      selectedStatus,
      v,
      selectedYear,
    );
  };
  const handleYearChange = (e) => {
    const v = e.target.value;
    setSelectedYear(v);
    applyFilters(
      selectedDepartment,
      searchTerm,
      selectedStatus,
      selectedMonth,
      v,
    );
  };
  const handleEmpCatChange = (e) => {
    const v = e.target.value;
    setSelectedEmpCat(v);
    applyFilters(
      selectedDepartment,
      searchTerm,
      selectedStatus,
      selectedMonth,
      selectedYear,
      v,
    );
  };
  const handleSearchChange = (e) => {
    const term = e.target.value;
    setSearchTerm(term);
    if (searchTimeout) clearTimeout(searchTimeout);
    if (!term.trim()) {
      fetchPayrollData();
      applyFilters(
        selectedDepartment,
        '',
        selectedStatus,
        selectedMonth,
        selectedYear,
      );
      return;
    }
    const t = setTimeout(() => fetchPayrollData(term), 500);
    setSearchTimeout(t);
  };

  const clearAllFilters = () => {
    setSelectedDepartment('');
    setSelectedStatus('');
    setSelectedMonth('');
    setSelectedYear('');
    setSelectedEmpCat('');
    applyFilters('', searchTerm, '', '', '', '');
  };

  // ─ SECTION B: Payroll Month Filter Helpers ─
  // Returns calendar days for a given year and 1-based month.
  const getCalendarDays = (year, month1based) =>
    new Date(year, month1based, 0).getDate();

  const handlePayrollMonthClick = (monthIndex) => {
    const year     = selectedPayrollYear;
    const month    = monthIndex + 1; // 1-based
    const days     = getCalendarDays(year, month);
    const pad      = (n) => String(n).padStart(2, '0');
    const rangeStart = `${year}-${pad(month)}-01`;
    const rangeEnd   = `${year}-${pad(month)}-${pad(days)}`;

    setSelectedPayrollMonth(monthIndex);
    setSelectedMonthDays(days);

    // Build base dataset respecting existing filters, then narrow by month
    let base = getFilteredRows(data, selectedDepartment, selectedStatus, selectedMonth, selectedYear);
    if (selectedEmpCat) {
      base = base.filter(
        (r) => matchesCategoryLabel(empCatMap[r.employeeNumber?.toString()]?.label, selectedEmpCat),
      );
    }
    const monthFiltered = base.filter((r) => {
      if (!r.startDate) return false;
      return r.startDate >= rangeStart && r.startDate <= rangeEnd;
    });

    // KEY CHANGE: Inject `payrollMonthDays` into every record so the formula uses the
    // designated month's day count, regardless of what startDate/endDate are.
    const withDays = monthFiltered.map((r) => ({
      ...r,
      payrollMonthDays: days,
    }));

    setFilteredData(withDays);
    setSummaryData(computeSummaryForRows(withDays));
    setIsPayrollProcessed(withDays.length === 0);
    setPage(0);
  };

  const handleClearPayrollMonth = () => {
    setSelectedPayrollMonth(null);
    setSelectedMonthDays(null);
    // Strip payrollMonthDays when clearing — back to formula-derived days
    applyFilters(selectedDepartment, searchTerm, selectedStatus, selectedMonth, selectedYear);
  };

  const hasActiveFilters =
    selectedDepartment ||
    selectedStatus ||
    selectedMonth ||
    selectedYear ||
    selectedEmpCat;

  const handleSubmitPayroll = async () => {
    try {
      const updatedData = filteredData.map((item) => {
        const c = calculatePayroll(item) || item;
        return {
          ...c,
          totalGsisDeds: (parseFloat(c.totalGsisDeds) || 0).toFixed(2),
          totalPagibigDeds: (parseFloat(c.totalPagibigDeds) || 0).toFixed(2),
          totalOtherDeds: (parseFloat(c.totalOtherDeds) || 0).toFixed(2),
          grossSalary: (parseFloat(c.grossSalary) || 0).toFixed(2),
          abs: (parseFloat(c.abs) || 0).toFixed(2),
          netSalary: (parseFloat(c.netSalary) || 0).toFixed(2),
          netAmountDue: netAmountDueOf(c).toFixed(2),
          totalDeductions: (parseFloat(c.totalDeductions) || 0).toFixed(2),
          PhilHealthContribution: (
            parseFloat(c.PhilHealthContribution) || 0
          ).toFixed(2),
          personalLifeRetIns: (parseFloat(c.personalLifeRetIns) || 0).toFixed(
            2,
          ),
          pay1stCompute: (parseFloat(c.pay1stCompute) || 0).toFixed(2),
          pay2ndCompute: (parseFloat(c.pay2ndCompute) || 0).toFixed(2),
          pay1st: (parseFloat(c.pay1st) || 0).toFixed(0),
          pay2nd: (parseFloat(c.pay2nd) || 0).toFixed(2),
          rtIns: (parseFloat(c.rtIns) || 0).toFixed(2),
          status: 'Processed',
        };
      });
      const toInt = (v) => {
        const n = parseInt(v, 10);
        return Number.isFinite(n) ? n : 0;
      };
      const rowsToSubmit = updatedData.filter(
        (item) =>
          selectedRows.includes(
            `${item.employeeNumber}|${item.startDate}|${item.endDate}`,
          ) &&
          !finalizedPayroll.some(
            (fp) =>
              fp.employeeNumber === item.employeeNumber &&
              fp.startDate === item.startDate &&
              fp.endDate === item.endDate,
          ),
      );
      const processedRowsToSubmit = rowsToSubmit.map((item) => {
        return {
          ...item,
          h: toInt(item.h),
          m: toInt(item.m),
          s: toInt(item.s),
          grossSalary: parseFloat(item.grossSalary) || 0,
          abs: parseFloat(item.abs) || 0,
          netSalary: parseFloat(item.netSalary) || 0,
          netAmountDue: parseFloat(item.netAmountDue) || 0,
          withholdingTax: parseFloat(item.withholdingTax) || 0,
          personalLifeRetIns: parseFloat(item.personalLifeRetIns) || 0,
          totalGsisDeds: parseFloat(item.totalGsisDeds) || 0,
          totalPagibigDeds: parseFloat(item.totalPagibigDeds) || 0,
          totalOtherDeds: parseFloat(item.totalOtherDeds) || 0,
          totalDeductions: parseFloat(item.totalDeductions) || 0,
          pay1st: parseFloat(item.pay1st) || 0,
          pay2nd: parseFloat(item.pay2nd) || 0,
          pay1stCompute: parseFloat(item.pay1stCompute) || 0,
          pay2ndCompute: parseFloat(item.pay2ndCompute) || 0,
          rtIns: parseFloat(item.rtIns) || 0,
          ec: parseFloat(item.ec) || 0,
          rateNbc584: parseFloat(item.rateNbc584) || 0,
          nbc594: parseFloat(item.nbc594) || 0,
          rateNbc594: parseFloat(item.rateNbc594) || 0,
          nbcDiffl597: parseFloat(item.nbcDiffl597) || 0,
          increment: parseFloat(item.increment) || 0,
          gsisSalaryLoan: parseFloat(item.gsisSalaryLoan) || 0,
          gsisPolicyLoan: parseFloat(item.gsisPolicyLoan) || 0,
          gfal: parseFloat(item.gfal) || 0,
          gsisArrears: parseFloat(item.gsisArrears) || 0,
          cpl: parseFloat(item.cpl) || 0,
          mpl: parseFloat(item.mpl) || 0,
          eal: parseFloat(item.eal) || 0,
          mplLite: parseFloat(item.mplLite) || 0,
          emergencyLoan: parseFloat(item.emergencyLoan) || 0,
          pagibigFundCont: parseFloat(item.pagibigFundCont) || 0,
          pagibig2: parseFloat(item.pagibig2) || 0,
          multiPurpLoan: parseFloat(item.multiPurpLoan) || 0,
          liquidatingCash: parseFloat(item.liquidatingCash) || 0,
          landbankSalaryLoan: parseFloat(item.landbankSalaryLoan) || 0,
          earistCreditCoop: parseFloat(item.earistCreditCoop) || 0,
          feu: parseFloat(item.feu) || 0,
          gsl: parseFloat(item.gsl) || 0,
          gbk: parseFloat(item.gbk) || 0,
          gsisOthers: parseFloat(item.gsisOthers) || 0,
          pagibigCalLoan: parseFloat(item.pagibigCalLoan) || 0,
          pagibigOthers: parseFloat(item.pagibigOthers) || 0,
          mtslaSalaryLoan: parseFloat(item.mtslaSalaryLoan) || 0,
          PhilHealthContribution: parseFloat(item.PhilHealthContribution) || 0,
        };
      });
      if (processedRowsToSubmit.length === 0) {
        alert('No payroll records selected for submission.');
        return;
      }
      // Processed rows are locked; re-saving them would write their snapshot
      // deductions back into the employee's remittance record.
      const unprocessedUpdates = updatedData.filter(
        (_, i) => !isRowProcessed(filteredData[i]),
      );
      for (const item of unprocessedUpdates) {
        await axios.put(
          `${API_BASE_URL}/PayrollRoute/payroll-with-remittance/${item.employeeNumber}/${item.startDate}/${item.endDate}`,
          item,
          getAuthHeaders(),
        );
      }
      await axios.post(
        `${API_BASE_URL}/PayrollRoute/payroll-processed`,
        processedRowsToSubmit,
        getAuthHeaders(),
      );
    } catch (error) {
      console.error('Error submitting payroll:', error);
      alert(
        error.response?.data?.error ||
          error.message ||
          'An error occurred while submitting payroll.',
      );
    }
  };

  const handleDelete = async (rowId, employeeNumber) => {
    try {
      await axios.delete(
        `${API_BASE_URL}/PayrollRoute/payroll-with-remittance/${rowId}/${employeeNumber}`,
        getAuthHeaders(),
      );
      const newData = filteredData.filter((item) => item.id !== rowId);
      setFilteredData(newData);
      const seen = new Map();
      const updatedDuplicates = new Set();
      newData.forEach((item) => {
        const key = `${item.name}|${item.employeeNumber}|${item.startDate}|${item.endDate}`;
        if (seen.has(key)) updatedDuplicates.add(key);
        else seen.set(key, item);
      });
      setDuplicateEmployeeNumbers([...updatedDuplicates]);
    } catch (error) {
      console.error('Error deleting payroll data:', error);
    }
  };

  const handleModalChange = (e) => {
    const { name, value } = e.target;
    if (numericInputFields.has(name)) {
      setEditRow((prev) => ({ ...prev, [name]: formatNumericInput(value) }));
      return;
    }
    setEditRow((prev) => ({ ...prev, [name]: value }));
  };
  const handleCancel = () => {
    setOpenModal(false);
    setEditRow(null);
    setEditModalContext('FULL_VIEW');
  };
  const handleEdit = (rowId, contextView = activePayrollView) => {
    const row = computedRows.find((item) => item.id === rowId);
    // Row as opened — on save, the fields that differ from it are what the user edited
    editRowOriginalRef.current = row ? { ...row } : null;
    setEditRow(row);
    setEditModalContext(contextView || 'FULL_VIEW');
    setOpenModal(true);
  };

  /** Save one cell typed straight into the sheet (unprocessed rows only). */
  const handleInlineSave = async (row, field, text) => {
    const raw = data.find((item) => item.id === row.id) || filteredData.find((item) => item.id === row.id);
    if (!raw || isRowProcessed(raw)) return;
    const next = stripNumericFormatting(text).trim();
    const was = Number(stripNumericFormatting(raw[field]));
    const now = next === '' ? 0 : Number(next);
    if (!Number.isFinite(now) || Math.abs((Number.isFinite(was) ? was : 0) - now) < 0.005) return;
    try {
      const updatedRow = buildUpdatedRow({ ...raw, [field]: next === '' ? 0 : next });
      await axios.put(
        `${API_BASE_URL}/PayrollRoute/payroll-with-remittance/${raw.employeeNumber}/${raw.startDate}/${raw.endDate}`,
        { ...updatedRow, auditEditedFields: [field] },
        getAuthHeaders(),
      );
      const r = calculatePayroll(updatedRow) || updatedRow;
      const apply = (prev) => prev.map((item) => (item.id === updatedRow.id ? { ...item, ...r } : item));
      setFilteredData(apply);
      setData(apply);
    } catch (err) {
      console.error('Error updating payroll cell:', err);
      setError('Failed to update payroll data.');
    }
  };


  /** Recalculated payroll row to save, from a row with edited fields. */
  const buildUpdatedRow = (source) => {
    const sanitizedEditRow = Object.fromEntries(
      Object.entries(source || {}).map(([key, val]) => [
        key,
        numericInputFields.has(key) ? stripNumericFormatting(val) : val,
      ]),
    );
    const n = {
      ...sanitizedEditRow,
      h: sanitizedEditRow.h ?? 0,
      m: sanitizedEditRow.m ?? 0,
      increment: sanitizedEditRow.increment ?? 0,
      gsisSalaryLoan: sanitizedEditRow.gsisSalaryLoan ?? 0,
      gsisPolicyLoan: sanitizedEditRow.gsisPolicyLoan ?? 0,
      gfal: sanitizedEditRow.gfal ?? 0,
      gsisArrears: sanitizedEditRow.gsisArrears ?? 0,
      cpl: sanitizedEditRow.cpl ?? 0,
      mpl: sanitizedEditRow.mpl ?? 0,
      eal: sanitizedEditRow.eal ?? 0,
      mplLite: sanitizedEditRow.mplLite ?? 0,
      emergencyLoan: sanitizedEditRow.emergencyLoan ?? 0,
      pagibigFundCont: sanitizedEditRow.pagibigFundCont ?? 0,
      pagibig2: sanitizedEditRow.pagibig2 ?? 0,
      multiPurpLoan: sanitizedEditRow.multiPurpLoan ?? 0,
      liquidatingCash: sanitizedEditRow.liquidatingCash ?? 0,
      landbankSalaryLoan: sanitizedEditRow.landbankSalaryLoan ?? 0,
      earistCreditCoop: sanitizedEditRow.earistCreditCoop ?? 0,
      feu: sanitizedEditRow.feu ?? 0,
      rel: sanitizedEditRow.rel ?? 0,
      gsl: sanitizedEditRow.gsl ?? 0,
      gbk: sanitizedEditRow.gbk ?? 0,
      gsisOthers: sanitizedEditRow.gsisOthers ?? 0,
      pagibigCalLoan: sanitizedEditRow.pagibigCalLoan ?? 0,
      pagibigOthers: sanitizedEditRow.pagibigOthers ?? 0,
      mtslaSalaryLoan: sanitizedEditRow.mtslaSalaryLoan ?? 0,
      withholdingTax: sanitizedEditRow.withholdingTax ?? 0,
      rateNbc594: sanitizedEditRow.rateNbc594 ?? 0,
      nbcDiffl597: sanitizedEditRow.nbcDiffl597 ?? 0,
      ec: sanitizedEditRow.ec ?? 0,
    };
    const c = calculatePayroll(n) || n;
    const updatedRow = {
      ...c,
      id: source.id,
      h: parseInt(c.h) || 0,
      m: parseInt(c.m) || 0,
      grossSalary: parseFloat(c.grossSalary) || 0,
      abs: parseFloat(c.abs) || 0,
      PhilHealthContribution: parseFloat(c.PhilHealthContribution) || 0,
      personalLifeRetIns: parseFloat(c.personalLifeRetIns) || 0,
      netSalary: parseFloat(c.netSalary) || 0,
      totalGsisDeds: parseFloat(c.totalGsisDeds) || 0,
      totalPagibigDeds: parseFloat(c.totalPagibigDeds) || 0,
      totalOtherDeds: parseFloat(c.totalOtherDeds) || 0,
      totalDeductions: parseFloat(c.totalDeductions) || 0,
      pay1st: parseFloat(c.pay1st) || 0,
      pay2nd: parseFloat(c.pay2nd) || 0,
      pay1stCompute: parseFloat(c.pay1stCompute) || 0,
      pay2ndCompute: parseFloat(c.pay2ndCompute) || 0,
      rtIns: parseFloat(c.rtIns) || 0,
    };
    return updatedRow;
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      const updatedRow = buildUpdatedRow(editRow);
      // Fields the user actually changed in the dialog; everything else the
      // server sees change was recalculated (totals, net pay, …)
      const original = editRowOriginalRef.current || {};
      const sameValue = (a, b) => {
        const na = Number(stripNumericFormatting(a));
        const nb = Number(stripNumericFormatting(b));
        if (a !== '' && b !== '' && a != null && b != null && Number.isFinite(na) && Number.isFinite(nb)) {
          return Math.abs(na - nb) < 0.005;
        }
        return String(a ?? '').trim() === String(b ?? '').trim();
      };
      const auditEditedFields = Object.keys(editRow || {}).filter(
        (k) => !k.startsWith('_') && !sameValue(editRow[k], original[k]),
      );
      await axios.put(
        `${API_BASE_URL}/PayrollRoute/payroll-with-remittance/${editRow.employeeNumber}/${editRow.startDate}/${editRow.endDate}`,
        { ...updatedRow, auditEditedFields },
        getAuthHeaders(),
      );
      setOpenModal(false);
      setEditRow(null);
      setEditModalContext('FULL_VIEW');
      const r = calculatePayroll(updatedRow) || updatedRow;
      setFilteredData((prev) =>
        prev.map((item) =>
          item.id === updatedRow.id ? { ...item, ...r } : item,
        ),
      );
      setData((prev) =>
        prev.map((item) =>
          item.id === updatedRow.id ? { ...item, ...r } : item,
        ),
      );
      setTimeout(() => {
        setLoading(false);
        setSuccessAction('edit');
        setSuccessOpen(true);
        setTimeout(() => setSuccessOpen(false), 2500);
      }, 1000);
    } catch (error) {
      console.error('Error updating payroll:', error);
      setLoading(false);
      setError('Failed to update payroll data.');
    }
  };

  const fmt = (v, dec = 2) =>
    (parseFloat(v) || 0).toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
    });

  const computedRows = filteredData.map((item) => {
    const c = calculatePayroll(item) || item;
    return {
      ...c,
      h: c.h || 0,
      m: c.m || 0,
      totalGsisDeds: fmt(c.totalGsisDeds),
      totalPagibigDeds: fmt(c.totalPagibigDeds),
      totalOtherDeds: fmt(c.totalOtherDeds),
      grossSalary: fmt(c.grossSalary),
      abs: fmt(c.abs),
      netSalary: fmt(c.netSalary),
      netAmountDue: fmt(netAmountDueOf(c)),
      totalDeductions: fmt(c.totalDeductions),
      PhilHealthContribution: fmt(c.PhilHealthContribution),
      personalLifeRetIns: fmt(c.personalLifeRetIns),
      pay1stCompute: fmt(c.pay1stCompute),
      pay2ndCompute: fmt(c.pay2ndCompute),
      pay1st: fmt(c.pay1st, 0),
      pay2nd: fmt(c.pay2nd),
      rtIns: fmt(c.rtIns),
    };
  });

  const deductionsExpectedKeys = [
    'personalLifeRetIns',
    'gsisArrears',
    'gsisSalaryLoan',
    'gsisPolicyLoan',
    'gfal',
    'eal',
    'cpl',
    'mpl',
    'mplLite',
    'emergencyLoan',
    'totalGsisDeds',
    'pagibigFundCont',
    'pagibig2',
    'multiPurpLoan',
    'totalPagibigDeds',
    'PhilHealthContribution',
    'landbankSalaryLoan',
    'earistCreditCoop',
    'feu',
    'rel',
    'gsl',
    'gbk',
    'gsisOthers',
    'pagibigCalLoan',
    'pagibigOthers',
    'mtslaSalaryLoan',
    'totalOtherDeds',
    'totalDeductions',
  ];

  const matchedDeductionsKeys = deductionsExpectedKeys.filter((key) =>
    computedRows.some((row) => Object.prototype.hasOwnProperty.call(row, key)),
  );
  const hasDeductionsColumnMatch = matchedDeductionsKeys.length > 0;

  const modalSectionAccess = {
    FULL_VIEW: null,
    WTAX: new Set([
      'Employee Information',
      'Absent Deductions & Leave',
      'Total Contributions & Deductions',
    ]),
    PAY: new Set([
      'Employee Information',
      'Salary Rate and Adjustments',
      'Absent Deductions & Leave',
      'Payroll Disbursement',
      'Total Contributions & Deductions',
    ]),
    DEDUCTIONS: new Set([
      'GSIS Deductions',
      'Pag-IBIG Deductions',
      'Other Deductions',
      'Total Contributions & Deductions',
    ]),
  };

  const shouldShowViewSection = (sectionTitle) => {
    const allowedSections = modalSectionAccess[viewModalContext] ?? null;
    if (!allowedSections) return true;
    return allowedSections.has(sectionTitle);
  };

  const viewModalFieldAccess = {
    FULL_VIEW: null,
    WTAX: {
      'Absent Deductions & Leave': new Set(['ABS', 'Hours (H)', 'Minutes (M)']),
      'Total Contributions & Deductions': new Set(['Withholding Tax']),
    },
    PAY: {
      'Salary Rate and Adjustments': new Set(['Gross Salary']),
      'Absent Deductions & Leave': new Set(['ABS', 'Net Salary']),
      'Payroll Disbursement': new Set(['1st Pay', '2nd Pay', 'EC', 'RT Ins.']),
      'Total Contributions & Deductions': new Set([
        'Withholding Tax',
        'PhilHealth',
        'Total Deductions',
      ]),
    },
    DEDUCTIONS: null,
  };

  const shouldShowViewField = (sectionTitle, fieldLabel) => {
    if (sectionTitle === 'Employee Information') return true;
    const sectionFieldAccess = viewModalFieldAccess[viewModalContext] ?? null;
    if (!sectionFieldAccess) return true;
    const allowedFields = sectionFieldAccess[sectionTitle] ?? null;
    if (!allowedFields) return true;
    return allowedFields.has(fieldLabel);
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

  const getLwopDisplay = (row) => {
    const start = row.startDate ? new Date(row.startDate) : null;
    const end = row.endDate ? new Date(row.endDate) : null;
    const validStart = start && !Number.isNaN(start.getTime());
    const validEnd = end && !Number.isNaN(end.getTime());

    let monthLabel = 'N/A';
    let calendarDays = 30;

    if (validStart && validEnd) {
      const s = new Date(
        start.getFullYear(),
        start.getMonth(),
        start.getDate(),
      );
      const e = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      const from = s <= e ? s : e;
      const to = s <= e ? e : s;
      calendarDays = Math.floor((to - from) / 86400000) + 1;
      monthLabel = to.toLocaleString('en-US', { month: 'short' }).toUpperCase();
    } else {
      const d = validStart ? start : validEnd ? end : null;
      if (d) {
        monthLabel = d
          .toLocaleString('en-US', { month: 'short' })
          .toUpperCase();
        calendarDays = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      }
    }

    // Appendix 33 WTAX column G: gross amount earned ÷ calendar days. The
    // lwopRatePerDay formula (when loaded) also knows the payroll month's days.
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

  const handleRecalculateAndSaveAll = async () => {
    if (filteredData.length === 0) return;
    setIsBulkSaving(true);
    setBulkSaveProgress({ current: 0, total: filteredData.length });
    setBulkSaveOpen(true);
    try {
      for (let i = 0; i < filteredData.length; i++) {
        const item = filteredData[i];
        if (isRowProcessed(item)) {
          setBulkSaveProgress({ current: i + 1, total: filteredData.length });
          continue;
        }
        try {
          const n = {
            ...item,
            h: item.h ?? 0,
            m: item.m ?? 0,
            increment: item.increment ?? 0,
            gsisSalaryLoan: item.gsisSalaryLoan ?? 0,
            gsisPolicyLoan: item.gsisPolicyLoan ?? 0,
            gfal: item.gfal ?? 0,
            gsisArrears: item.gsisArrears ?? 0,
            cpl: item.cpl ?? 0,
            mpl: item.mpl ?? 0,
            eal: item.eal ?? 0,
            mplLite: item.mplLite ?? 0,
            emergencyLoan: item.emergencyLoan ?? 0,
            pagibigFundCont: item.pagibigFundCont ?? 0,
            pagibig2: item.pagibig2 ?? 0,
            multiPurpLoan: item.multiPurpLoan ?? 0,
            liquidatingCash: item.liquidatingCash ?? 0,
            landbankSalaryLoan: item.landbankSalaryLoan ?? 0,
            earistCreditCoop: item.earistCreditCoop ?? 0,
            feu: item.feu ?? 0,
            gsl: item.gsl ?? 0,
            gbk: item.gbk ?? 0,
            gsisOthers: item.gsisOthers ?? 0,
            pagibigCalLoan: item.pagibigCalLoan ?? 0,
            pagibigOthers: item.pagibigOthers ?? 0,
            mtslaSalaryLoan: item.mtslaSalaryLoan ?? 0,
            withholdingTax: item.withholdingTax ?? 0,
            rateNbc594: item.rateNbc594 ?? 0,
            nbcDiffl597: item.nbcDiffl597 ?? 0,
            ec: item.ec ?? 0,
          };
          const c = calculatePayroll(n) || n;
          const updatedRow = {
            ...c,
            id: item.id,
            h: parseInt(c.h) || 0,
            m: parseInt(c.m) || 0,
            grossSalary: parseFloat(c.grossSalary) || 0,
            abs: parseFloat(c.abs) || 0,
            PhilHealthContribution: parseFloat(c.PhilHealthContribution) || 0,
            personalLifeRetIns: parseFloat(c.personalLifeRetIns) || 0,
            netSalary: parseFloat(c.netSalary) || 0,
            totalGsisDeds: parseFloat(c.totalGsisDeds) || 0,
            totalPagibigDeds: parseFloat(c.totalPagibigDeds) || 0,
            totalOtherDeds: parseFloat(c.totalOtherDeds) || 0,
            totalDeductions: parseFloat(c.totalDeductions) || 0,
            pay1st: parseFloat(c.pay1st) || 0,
            pay2nd: parseFloat(c.pay2nd) || 0,
            pay1stCompute: parseFloat(c.pay1stCompute) || 0,
            pay2ndCompute: parseFloat(c.pay2ndCompute) || 0,
            rtIns: parseFloat(c.rtIns) || 0,
            withholdingTax: parseFloat(c.withholdingTax) || 0,
            ec: parseFloat(c.ec) || 0,
            rateNbc594: parseFloat(c.rateNbc594) || 0,
            nbcDiffl597: parseFloat(c.nbcDiffl597) || 0,
            increment: parseFloat(c.increment) || 0,
          };
          if (item.startDate && item.endDate) {
            await axios.put(
              `${API_BASE_URL}/PayrollRoute/payroll-with-remittance/${item.employeeNumber}/${item.startDate}/${item.endDate}`,
              updatedRow,
              getAuthHeaders(),
            );
          }
          setBulkSaveProgress({ current: i + 1, total: filteredData.length });
        } catch (error) {
          console.error(`Error saving ${item.employeeNumber}:`, error);
        }
      }
      await fetchPayrollData();
      setSuccessAction('bulkSave');
      setSuccessOpen(true);
      setTimeout(() => setSuccessOpen(false), 2500);
    } catch (error) {
      console.error('Bulk save error:', error);
    } finally {
      setIsBulkSaving(false);
      setTimeout(() => setBulkSaveOpen(false), 1000);
    }
  };

  if (accessLoading) {
    return (
      <>
        <style>{payrollShimmerKeyframes}</style>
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
          }}
        >
          <SectionCard
            sx={{
              mb: 2,
              overflow: 'hidden',
              animation: 'payrollPulse 2s ease-in-out infinite',
            }}
          >
            <Box
              sx={{
                p: 3.5,
                background: T.headerGrad,
                display: 'flex',
                alignItems: 'center',
                gap: 2,
              }}
            >
              <Box
                sx={{
                  width: 46,
                  height: 46,
                  borderRadius: '50%',
                  bgcolor: alpha(T.accent, 0.14),
                }}
              />
              <Box sx={{ flex: 1 }}>
                <Bone w={240} h={16} sx={{ mb: 1 }} />
                <Bone w={330} h={10} />
              </Box>
            </Box>
          </SectionCard>

          <Box
            sx={{
              mb: 2,
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', md: 'repeat(4,1fr)' },
              gap: 1.5,
            }}
          >
            {Array.from({ length: 4 }).map((_, i) => (
              <SectionCard
                key={`wire-stat-${i}`}
                sx={{
                  animation: `payrollPulse 2s ease-in-out ${i * 0.1}s infinite`,
                }}
              >
                <Box sx={{ px: 2.5, py: 2.2 }}>
                  <Bone w="42%" h={10} sx={{ mb: 1 }} />
                  <Bone w="65%" h={16} />
                </Box>
              </SectionCard>
            ))}
          </Box>

          <SectionCard
            sx={{ animation: 'payrollPulse 2s ease-in-out infinite' }}
          >
            <Box
              sx={{
                px: 3.5,
                py: 2,
                borderBottom: `1px solid ${T.divider}`,
                bgcolor: alpha(T.accent, 0.04),
              }}
            >
              <Bone w={210} h={14} sx={{ mb: 1 }} />
              <Bone w={170} h={9} />
            </Box>
            <Box sx={{ p: 2.5 }}>
              <Bone h={38} r={10} sx={{ mb: 1.5 }} />
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', md: 'repeat(5,1fr)' },
                  gap: 1.25,
                  mb: 1.5,
                }}
              >
                {Array.from({ length: 5 }).map((_, i) => (
                  <Bone key={`wire-filter-${i}`} h={38} r={10} />
                ))}
              </Box>
              <Bone h={250} r={14} />
            </Box>
          </SectionCard>
        </Box>
      </>
    );
  }
  if (!accessLoading && hasAccess !== true) {
    return (
      <AccessDenied
        title="Access Denied"
        message="You do not have permission to access Payroll Processing."
        returnPath="/admin-home"
        returnButtonText="Return to Home"
      />
    );
  }

  const empCatFilterLabel = () => {
    if (!selectedEmpCat) return null;
    return `Category: ${selectedEmpCat}`;
  };

  /**
   * Payroll report above the filters. Counts the rows the open tab shows, so it
   * follows every filter (search, department, status, category, month) and the
   * bottom tab. Called at render time, after scopeRows / activeSheetTab are known.
   */
  const peso = (n) =>
    `₱${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const reportStats = () => {
    const rows = scopeRows;
    const sum = (field) => rows.reduce((acc, row) => acc + toNum(row[field]), 0);
    const processed = rows.filter(isRowProcessed).length;
    const unprocessed = rows.length - processed;
    const pct = (n) => (rows.length ? Math.round((n / rows.length) * 100) : 0);
    const gross = sum('grossSalary');
    const deductions = sum('totalDeductions');
    const net = sum('netSalary');
    const duplicates = rows.filter((row) =>
      duplicateEmployeeNumbers.includes(
        `${row.name}|${row.employeeNumber}|${row.startDate}|${row.endDate}`,
      ),
    ).length;
    const selectedHere = rows.filter((row) =>
      selectedRows.includes(`${row.employeeNumber}|${row.startDate}|${row.endDate}`),
    ).length;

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
      selectedStatus && `Status: ${selectedStatus}`,
      selectedEmpCat && `Category: ${selectedEmpCat}`,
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
            duplicates > 0
              ? `${duplicates} duplicate record${duplicates === 1 ? '' : 's'}`
              : assigned != null
                ? `On payroll of ${assigned.toLocaleString('en-US')} assigned · ${selectedHere} selected`
                : `${selectedHere} selected`,
          noteColor: duplicates > 0 ? '#c62828' : undefined,
        },
        {
          label: 'Processed',
          value: processed.toLocaleString('en-US'),
          icon: CheckCircleIcon,
          color: '#2E7D32',
          progress: pct(processed),
          note: `${pct(processed)}% of employees`,
        },
        {
          label: 'Unprocessed',
          value: unprocessed.toLocaleString('en-US'),
          icon: PendingIcon,
          color: '#E65100',
          progress: pct(unprocessed),
          note: unprocessed > 0 ? `${pct(unprocessed)}% still to process` : 'All processed',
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

  const ActionButtons = ({ row, contextView }) => (
    <Box sx={{ display: 'flex', justifyContent: 'center', gap: 0.5 }}>
      <Tooltip title="View Record">
        <IconButton
          size="small"
          onClick={() => handleView(row.id, contextView)}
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
      <Tooltip title="Edit Record">
        <span>
          <IconButton
            size="small"
            onClick={() => handleEdit(row.id, contextView)}
            disabled={isRowProcessed(row)}
            sx={{
              width: 28,
              height: 28,
              borderRadius: 1.5,
              bgcolor: isRowProcessed(row) ? '#f5f5f5' : T.accentFaint,
              color: isRowProcessed(row) ? '#ccc' : T.accent,
              border: `1px solid ${T.accentBorder}`,
              '&:hover': { bgcolor: T.accent, color: '#fff' },
              transition: 'all 0.15s',
            }}
          >
            <EditIcon sx={{ fontSize: 13 }} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Delete Record">
        <span>
          <IconButton
            size="small"
            onClick={() => handleDelete(row.id, row.employeeNumber)}
            disabled={isRowProcessed(row)}
            sx={{
              width: 28,
              height: 28,
              borderRadius: 1.5,
              bgcolor: isRowProcessed(row) ? '#f5f5f5' : alpha('#ef4444', 0.07),
              color: isRowProcessed(row) ? '#ccc' : '#ef4444',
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

  const StatusChip = ({ status }) => (
    <Chip
      label={status}
      size="small"
      sx={{
        fontWeight: 700,
        fontSize: '0.65rem',
        fontFamily: T.font,
        bgcolor:
          status === 'Processed'
            ? alpha('#4caf50', 0.12)
            : alpha('#ff9800', 0.12),
        color: status === 'Processed' ? '#2e7d32' : '#e65100',
        border: `1px solid ${status === 'Processed' ? alpha('#4caf50', 0.3) : alpha('#ff9800', 0.3)}`,
      }}
    />
  );

  /** Value of one Appendix 33 column for a payroll row. */
  const appendixCellValue = (col, row, serial) => {
    if (col.field) return row[col.field];
    return col.get(row, { rate: getLwopDisplay(row).value, serial });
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
  // Alphabetical by surname (then first name), matching the "SURNAME, FIRST" shown in the Name column.
  const scopeRows = (
    activeSheetTab === 'ALL' || activeSheetTab === 'SUMMARY'
      ? [...computedRows]
      : computedRows.filter((row) => rowScopeKey(row) === activeSheetTab)
  )
    .map((row) => ({ row, key: formatEmployeeName(row.name) }))
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { sensitivity: 'base', numeric: true }))
    .map((x) => x.row);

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
    '& .xl-input': {
      display: 'block',
      width: '100%',
      height: XL_ROW_H - 1,
      boxSizing: 'border-box',
      border: 0,
      outline: 0,
      px: '6px',
      bgcolor: 'transparent',
      color: 'inherit',
      fontSize: 'inherit',
      fontWeight: 'inherit',
      textOverflow: 'ellipsis',
    },
    '& .xl-input:hover': { boxShadow: `inset 0 0 0 1px ${XL.green}` },
    '& .xl-input:focus': { boxShadow: `inset 0 0 0 2px ${XL.green}`, bgcolor: '#fff' },
    '& .xl-total .xl-cell': {
      borderTop: `1px solid ${XL.line}`,
      borderBottom: `3px double ${XL.line}`,
      fontWeight: 700,
    },
    '& .xl-total .xl-check': { borderTop: `1px solid ${XL.line}` },
    '& .xl-side': { bgcolor: '#fafafa', borderLeft: `2px solid ${XL.stripLine}` },
    '& .xl-traceable': { cursor: 'pointer' },
    '& .xl-traceable:hover:not(.xl-trace-cell):not(.xl-trace-source)': {
      boxShadow: `inset 0 0 0 1px ${TRACE_CELL_COLOR.line}`,
    },
    '& .xl-trace-cell': {
      background: `${TRACE_CELL_COLOR.fill} !important`,
      boxShadow: `inset 0 0 0 2px ${TRACE_CELL_COLOR.line}`,
    },
    '& .xl-trace-source': {
      background: `${TRACE_SOURCE_COLOR.fill} !important`,
      boxShadow: `inset 0 0 0 2px ${TRACE_SOURCE_COLOR.line}`,
    },
  };

  const stick = (top, left, right, z) => ({
    position: 'sticky',
    ...(top != null ? { top } : {}),
    ...(left != null ? { left } : {}),
    ...(right != null ? { right } : {}),
    zIndex: z,
  });

  /** Recalculate & Save All / View Processed Payroll; stacked full width inside the report panel. */
  const renderPayrollActions = (stacked) => (
    <>
      <AccentButton
        variant="contained"
        fullWidth={stacked}
        onClick={handleRecalculateAndSaveAll}
        disabled={filteredData.length === 0 || isBulkSaving}
        startIcon={isBulkSaving ? <CircularProgress size={14} color="inherit" /> : null}
        sx={{
          bgcolor: T.accent,
          color: '#fff',
          fontSize: '0.74rem',
          px: 2,
          height: 36,
          boxShadow: `0 2px 8px ${alpha(T.accent, 0.3)}`,
          '&:hover': { bgcolor: T.accentDark },
          '&:disabled': { bgcolor: alpha(T.accent, 0.3), color: alpha('#fff', 0.6) },
        }}
      >
        {isBulkSaving
          ? `Saving… ${bulkSaveProgress.current}/${bulkSaveProgress.total}`
          : `Recalculate & Save All (${filteredData.length})`}
      </AccentButton>
      <AccentButton
        variant="outlined"
        fullWidth={stacked}
        onClick={() => (window.location.href = '/payroll-processed')}
        sx={{
          bgcolor: '#fff',
          borderColor: T.accentBorder,
          color: T.accent,
          fontSize: '0.74rem',
          px: 2,
          height: 36,
          '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent },
        }}
      >
        View Processed Payroll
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
                  '& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows, & .MuiTablePagination-select':
                    { fontSize: '0.72rem', fontWeight: 600, color: T.muted, fontFamily: T.font, m: 0 },
                  '& .MuiTablePagination-input': {
                    mr: 1.5,
                    ml: 0.5,
                    border: `1px solid ${T.accentBorder}`,
                    borderRadius: '8px',
                    bgcolor: '#fff',
                    '&:hover': { borderColor: T.accent },
                  },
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

  // Pieces of the page's sheet: headings, widths and number format.
  const XL_IDENTITY = [
    { label: 'Serial No.', key: 'serial' },
    { label: 'Name', key: 'name' },
    { label: 'Position', key: 'position' },
    { label: 'Employee No.', key: 'employeeNumber' },
  ];
  const sheetFillFor = (sheetDef, col) =>
    XL.inputFill[col.srcSheet ? APPENDIX33_SHEETS[col.srcSheet].sheet : sheetDef.sheet];
  const sheetColumnWidths = (sheetDef, columns) => [
    ...XL_IDENTITY.map((_, i) => {
      const px = excelWidthPx(sheetDef.widths[i]);
      return i === 0 ? Math.max(px, 86) : px;
    }),
    ...columns.map((col, i) => {
      const px = excelWidthPx(sheetDef.widths[4 + i] ?? 10);
      return col.int ? px : Math.max(px, 115);
    }),
  ];
  const sheetHeadHeights = (sheetDef) =>
    sheetDef.groupRows === 2 ? [26, 26, 38] : [26, 30, 42];
  const sheetCellText = (col, value) => {
    const n = toNum(value);
    if (col.int) return col.key === 'serialNo' || n !== 0 ? String(Math.round(n)) : '';
    return formatAccounting(n);
  };

  /** Three-row merged header cells, exactly as merged on the template. */
  const sheetHeaderCells = (sheetDef, { frozenLeft, hasGutter }) => {
    const headH = sheetHeadHeights(sheetDef);
    const headTop = [0, headH[0], headH[0] + headH[1]];
    const headCell = ({ key, label, hint, colSpan, rowSpan, rowIdx, colIdx, fill }) => {
      const frozen = colIdx != null && colIdx < 2;
      return (
        <td
          key={key}
          colSpan={colSpan}
          rowSpan={rowSpan}
          className={`xl-head${rowIdx === 0 ? ' top' : ''}${colIdx === 0 && !hasGutter ? ' xl-first' : ''}`}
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
    XL_IDENTITY.forEach((c, i) =>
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
              fill: isInputCol(col) && sheetFillFor(sheetDef, col),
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
            fill: isInputCol(item) && sheetFillFor(sheetDef, item),
          }),
        );
        ci += 1;
      }
    });
    return { row0, subCells };
  };

  const renderAppendixSheetTable = (viewKey) => {
    const sheetDef = sheetDefFor(viewKey);
    const columns = appendixColumns(sheetDef);
    const rows = scopeRows;
    const fillFor = (col) => sheetFillFor(sheetDef, col);
    const selectable = Boolean(sheetDef.selectable);
    const gutterW = selectable ? XL_CHECK_W : 0;
    const selKey = (row) => `${row.employeeNumber}|${row.startDate}|${row.endDate}`;
    const selectableKeys = rows
      .filter(
        (row) =>
          !isRowProcessed(row) &&
          !finalizedPayroll.some(
            (fp) =>
              fp.employeeNumber === row.employeeNumber &&
              fp.startDate === row.startDate &&
              fp.endDate === row.endDate,
          ),
      )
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
    const identity = XL_IDENTITY;
    const widths = sheetColumnWidths(sheetDef, columns);
    const tableWidth = gutterW + widths.reduce((a, b) => a + b, 0) + XL_STATUS_W + XL_ACTIONS_W;
    const frozenLeft = [gutterW, gutterW + widths[0]]; // Serial No. and Name stay put
    const headH = sheetHeadHeights(sheetDef);
    const headTop = [0, headH[0], headH[0] + headH[1]];
    const total = rows.length;
    const startSerial = page * rowsPerPage;
    const pageRows = rows.slice(startSerial, startSerial + rowsPerPage);

    const activeTrace = cellTrace?.viewKey === viewKey ? cellTrace : null;
    const tracedIndex = activeTrace
      ? pageRows.findIndex((row) => selKey(row) === activeTrace.rowKey)
      : -1;
    const tracedRow = tracedIndex >= 0 ? pageRows[tracedIndex] : null;
    const trace =
      tracedRow && columns[activeTrace.colIdx]
        ? traceCell({
            viewKey,
            col: columns[activeTrace.colIdx],
            row: tracedRow,
            serial: startSerial + tracedIndex + 1,
            formulas: payrollFormulas,
            cellValue: appendixCellValue,
            lwopText: getLwopDisplay(tracedRow).formulaText,
          })
        : null;
    const tracedSourceCols = new Set(
      (trace?.sources ?? [])
        .filter((source) => source.target?.viewKey === viewKey)
        .map((source) => source.target.colIdx),
    );
    const traceClassFor = (row, idx) => {
      if (!trace || selKey(row) !== activeTrace.rowKey) return '';
      if (idx === activeTrace.colIdx) return ' xl-trace-cell';
      return tracedSourceCols.has(idx) ? ' xl-trace-source' : '';
    };
    const goToTraceSource = (target) => {
      setActivePayrollView(target.viewKey);
      setCellTrace({
        ...activeTrace,
        ...target,
        jump: true,
        back: [...activeTrace.back, { viewKey: activeTrace.viewKey, colIdx: activeTrace.colIdx }],
      });
    };
    const goBackInTrace = () => {
      const previous = activeTrace.back[activeTrace.back.length - 1];
      setActivePayrollView(previous.viewKey);
      setCellTrace({ ...activeTrace, ...previous, jump: true, back: activeTrace.back.slice(0, -1) });
    };

    const checkCell = (content = null) =>
      selectable ? (
        <td className="xl-check" style={stick(null, 0, null, 3)}>
          {content}
        </td>
      ) : null;

    const subRowIdx = sheetDef.groupRows; // header row holding the sub-headings
    const { row0, subCells } = sheetHeaderCells(sheetDef, { frozenLeft, hasGutter: selectable });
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
              inputProps: { 'aria-label': 'Select all unprocessed rows' },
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
      const isDuplicate = duplicateEmployeeNumbers.includes(
        `${row.name}|${row.employeeNumber}|${row.startDate}|${row.endDate}`,
      );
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
              style={{
                ...(i < 2 ? stick(null, frozenLeft[i], null, 2) : {}),
                ...(i === 0 && isDuplicate
                  ? { background: '#fde2e2', color: '#c62828', fontWeight: 700 }
                  : {}),
              }}
              title={i === 0 && isDuplicate ? 'Duplicate payroll record' : undefined}
            >
              {c.key === 'name' || c.key === 'position' ? (
                <OverflowTip text={identityValues[c.key]} />
              ) : (
                identityValues[c.key]
              )}
            </td>
          ))}
          {columns.map((col, idx) => {
            const text = sheetCellText(col, appendixCellValue(col, row, serial));
            // Unprocessed rows are typed into like Excel; processed rows are locked.
            if (isEditableCol(col) && selectableKeys.includes(selKey(row))) {
              return (
                <td
                  key={`${col.field || col.key}-${idx}`}
                  className={`xl-cell ${col.int ? 'xl-int' : 'xl-num'}${col.strong ? ' xl-bold' : ''}`}
                  style={{ padding: 0, background: fillFor(col) }}
                  title={col.hint}
                >
                  <InlineSheetInput
                    value={row[col.field]}
                    display={text}
                    align={col.int ? 'center' : 'right'}
                    label={col.label}
                    onCommit={(v) => handleInlineSave(row, col.field, v)}
                    onFocusCell={() =>
                      setCellTrace({ viewKey, rowKey: selKey(row), colIdx: idx, jump: false, back: [] })
                    }
                  />
                </td>
              );
            }
            return (
              <td
                key={`${col.field || col.key}-${idx}`}
                className={`xl-cell xl-traceable ${col.int ? 'xl-int' : 'xl-num'}${col.strong ? ' xl-bold' : ''}${traceClassFor(row, idx)}`}
                style={isInputCol(col) ? { background: fillFor(col) } : undefined}
                title={col.key === 'lwopRate' ? lwopInfo.formulaText : undefined}
                onClick={() =>
                  setCellTrace({ viewKey, rowKey: selKey(row), colIdx: idx, jump: false, back: [] })
                }
              >
                {text}
              </td>
            );
          })}
          <td
            className="xl-cell xl-side"
            style={{ ...stick(null, null, XL_ACTIONS_W, 2), textAlign: 'center', background: '#fafafa' }}
          >
            <StatusChip status={row.status} />
          </td>
          <td className="xl-cell" style={{ ...stick(null, null, 0, 2), background: '#fafafa' }}>
            <ActionButtons row={row} contextView={viewKey} />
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
        {trace && (
          <PayrollCellTrace
            trace={trace}
            editor={
              isEditableCol(columns[activeTrace.colIdx]) && selectableKeys.includes(selKey(tracedRow))
                ? {
                    key: `${activeTrace.rowKey}|${activeTrace.colIdx}`,
                    value: tracedRow[columns[activeTrace.colIdx].field],
                    onCommit: (v) => handleInlineSave(tracedRow, columns[activeTrace.colIdx].field, v),
                  }
                : null
            }
            employeeName={formatEmployeeName(tracedRow.name)}
            currentView={viewKey}
            canGoBack={activeTrace.back.length > 0}
            onGoTo={goToTraceSource}
            onBack={goBackInTrace}
            onClose={() => setCellTrace(null)}
          />
        )}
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

  // ── Edit dialog, drawn as the same Appendix 33 sheet as the page ──────────
  // Fields a payroll formula fills in are shown (live) but not typed into:
  // handleSave recalculates them anyway, so typing there would be thrown away.
  const formulaFieldSet = new Set(
    payrollFormulas && payrollFormulas.length > 0
      ? payrollFormulas.map((f) => f.formula_key)
      : DEFAULT_FORMULA_FIELDS,
  );
  const isEditableCol = (col) =>
    Boolean(col.field) && !col.locked && !formulaFieldSet.has(col.field);

  const editOriginal = editRowOriginalRef.current || editRow || {};
  const editPreview = (() => {
    if (!editRow) return {};
    const sanitized = Object.fromEntries(
      Object.entries(editRow).map(([key, val]) => [
        key,
        numericInputFields.has(key) ? stripNumericFormatting(val) : val,
      ]),
    );
    return calculatePayroll(sanitized) || sanitized;
  })();
  const editSerial = editRow
    ? scopeRows.findIndex((r) => r.id === editRow.id) + 1 || 1
    : 1;

  const XL_CHANGED_FILL = '#fff2cc';
  const editSheetSx = {
    ...sheetSx,
    '& .xl-input': {
      display: 'block',
      width: '100%',
      height: XL_ROW_H - 1,
      boxSizing: 'border-box',
      border: 0,
      outline: 0,
      px: '6px',
      bgcolor: 'transparent',
      color: 'inherit',
      fontSize: 'inherit',
      fontWeight: 'inherit',
      textOverflow: 'ellipsis',
    },
    '& .xl-input:hover': { boxShadow: `inset 0 0 0 1px ${XL.green}` },
    '& .xl-input:focus': { boxShadow: `inset 0 0 0 2px ${XL.green}`, bgcolor: '#fff' },
  };

  const renderEditAmountCell = (sheetDef, col, ci) => {
    const editable = isEditableCol(col);
    const originalValue = appendixCellValue(col, editOriginal, editSerial);
    const current = editable
      ? editRow?.[col.field]
      : appendixCellValue(col, editPreview, editSerial);
    const changed = Math.abs(toNum(originalValue) - toNum(current)) >= 0.005;
    const fill = isInputCol(col) ? sheetFillFor(sheetDef, col) : undefined;
    const background = changed ? XL_CHANGED_FILL : fill;
    const className = `xl-cell ${col.int ? 'xl-int' : 'xl-num'}${col.strong ? ' xl-bold' : ''}`;
    const key = `${col.field || col.key}-${ci}`;
    const originalNote = changed
      ? `Original: ${sheetCellText(col, originalValue) || '0'}`
      : undefined;
    if (editable) {
      return (
        <td
          key={key}
          className={className}
          style={{ padding: 0, ...(background ? { background } : {}) }}
          title={originalNote || col.hint}
        >
          <SheetEditInput
            name={col.field}
            value={current}
            display={sheetCellText(col, current)}
            align={col.int ? 'center' : 'right'}
            label={col.label}
            numeric
            onChange={handleModalChange}
          />
        </td>
      );
    }
    let hint = col.hint || 'Calculated from the other columns';
    if (col.locked) hint = col.hint || 'Set elsewhere in the system';
    else if (col.field) hint = 'Calculated by the system when you save';
    return (
      <td
        key={key}
        className={className}
        style={background ? { background } : undefined}
        title={originalNote || hint}
      >
        {sheetCellText(col, current)}
      </td>
    );
  };

  /** The page's sheet with just this employee's row, typed into where it sits. */
  const renderEditSheet = (viewKey) => {
    const sheetDef = sheetDefFor(viewKey);
    const columns = appendixColumns(sheetDef);
    const widths = sheetColumnWidths(sheetDef, columns);
    const tableWidth = widths.reduce((a, b) => a + b, 0);
    const frozenLeft = [0, widths[0]]; // Serial No. and Name stay put
    const headH = sheetHeadHeights(sheetDef);
    const subRowIdx = sheetDef.groupRows;
    const { row0, subCells } = sheetHeaderCells(sheetDef, { frozenLeft, hasGutter: false });
    const totalRows = scopeRows.map((row) => (row.id === editRow.id ? editPreview : row));
    const identityDisplay = {
      name: formatEmployeeName(editRow.name),
      position: editRow.position,
      employeeNumber: editRow.employeeNumber,
    };

    return (
      <Box sx={{ ...editSheetSx, mb: 1 }}>
        <Box
          sx={{
            overflowX: 'auto',
            position: 'relative',
            // Keeps a focused cell from sliding under the frozen columns.
            scrollPaddingLeft: `${widths[0] + widths[1]}px`,
          }}
        >
          <table style={{ width: tableWidth, minWidth: '100%' }}>
            <colgroup>
              {widths.map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
            </colgroup>
            <tbody>
              {[0, 1, 2].map((k) => (
                <tr key={`h${k}`} style={{ height: headH[k] }}>
                  {k === 0 && row0}
                  {k === subRowIdx && subCells}
                </tr>
              ))}
              <tr style={{ height: XL_ROW_H }}>
                {XL_IDENTITY.map((c, i) => {
                  const frozen = i < 2 ? stick(null, frozenLeft[i], null, 2) : {};
                  if (c.key === 'serial') {
                    return (
                      <td key={c.key} className="xl-cell xl-int xl-first" style={frozen}>
                        {editSerial}
                      </td>
                    );
                  }
                  const changed =
                    String(editRow[c.key] ?? '') !== String(editOriginal[c.key] ?? '');
                  return (
                    <td
                      key={c.key}
                      className={`xl-cell${c.key === 'employeeNumber' ? ' xl-int' : ''}`}
                      style={{
                        ...frozen,
                        padding: 0,
                        ...(changed ? { background: XL_CHANGED_FILL } : {}),
                      }}
                      title={changed ? `Original: ${editOriginal[c.key] ?? ''}` : undefined}
                    >
                      <SheetEditInput
                        name={c.key}
                        value={editRow[c.key]}
                        display={identityDisplay[c.key]}
                        align={c.key === 'employeeNumber' ? 'center' : 'left'}
                        label={c.label}
                        onChange={handleModalChange}
                      />
                    </td>
                  );
                })}
                {columns.map((col, ci) => renderEditAmountCell(sheetDef, col, ci))}
              </tr>
              <tr className="xl-gap" style={{ height: 16 }}>
                <td colSpan={widths.length} />
              </tr>
              <tr className="xl-total" style={{ height: XL_ROW_H }}>
                {XL_IDENTITY.map((c, i) => (
                  <td
                    key={c.key}
                    className={`xl-cell${i === 0 ? ' xl-first' : ''}${i === 1 ? ' xl-bold' : ''}`}
                    style={i < 2 ? stick(null, frozenLeft[i], null, 2) : undefined}
                  >
                    {i === 1 ? 'TOTAL' : ''}
                  </td>
                ))}
                {columns.map((col, idx) => {
                  if (col.int || col.noTotal) return <td key={`t-${idx}`} className="xl-cell" />;
                  const sum = totalRows.reduce(
                    (acc, row, i) => acc + toNum(appendixCellValue(col, row, i + 1)),
                    0,
                  );
                  return (
                    <td key={`t-${idx}`} className="xl-cell xl-num">
                      {formatAccounting(sum)}
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </Box>
      </Box>
    );
  };

  /** Editable record details that have no column on the sheet. */
  const renderEditDetails = () => (
    <Paper
      elevation={0}
      sx={{ p: 1.5, mb: 1, borderRadius: '8px', border: `1px solid ${T.divider}` }}
    >
      <Typography
        sx={{ fontWeight: 700, fontSize: '0.72rem', mb: 1.25, color: T.accent, fontFamily: T.font }}
      >
        Not on the sheet
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', md: '2fr repeat(5, minmax(0, 1fr))' },
          gap: 1,
          alignItems: 'start',
        }}
      >
        <DepartmentAutocomplete
          label="Department"
          value={editRow.department || ''}
          onChange={(v) => handleModalChange({ target: { name: 'department', value: v } })}
          departments={departments}
          displayField="description"
          fontSize="0.82rem"
          inputSx={filterSelectSx}
        />
        {[
          ['Start Date', 'startDate'],
          ['End Date', 'endDate'],
        ].map(([label, name]) => (
          <FieldInput
            key={name}
            fullWidth
            label={label}
            name={name}
            value={editRow[name] || ''}
            onChange={handleModalChange}
            size="small"
          />
        ))}
        {NON_APPENDIX_EDIT_FIELDS.map(({ label, field }) => (
          <FieldInput
            key={field}
            fullWidth
            label={label}
            name={field}
            value={editRow[field] || ''}
            onChange={handleModalChange}
            helperText={`Was ${editOriginal[field] || '0.00'}`}
            size="small"
          />
        ))}
      </Box>
    </Paper>
  );

  /** FULL VIEW / WTAX / PAY / DEDUCTIONS buttons, on the page and in the Edit dialog. */
  const renderPayrollViewTabs = (activeView, onSelect, compact = false) =>
    compact ? (
      <Box
        sx={{
          display: 'inline-flex',
          gap: 0.25,
          p: 0.4,
          borderRadius: '10px',
          bgcolor: T.accentFaint,
          border: `1px solid ${T.accentBorder}`,
        }}
      >
        {['FULL VIEW', 'WTAX', 'PAY', 'DEDUCTIONS'].map((label) => {
          const view = label === 'FULL VIEW' ? 'FULL_VIEW' : label;
          const isActive = activeView === view;
          return (
            <Box
              key={label}
              component="button"
              type="button"
              onClick={() => onSelect(view)}
              sx={{
                border: 'none',
                cursor: 'pointer',
                px: 1.75,
                height: 28,
                borderRadius: '8px',
                fontFamily: T.font,
                fontSize: '0.68rem',
                fontWeight: 800,
                letterSpacing: '0.04em',
                bgcolor: isActive ? T.accent : 'transparent',
                color: isActive ? '#fff' : T.accent,
                boxShadow: isActive ? `0 2px 8px ${alpha(T.accent, 0.3)}` : 'none',
                '&:hover': { bgcolor: isActive ? T.accentDark : T.accentHover },
              }}
            >
              {label}
            </Box>
          );
        })}
      </Box>
    ) : (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: '1fr',
          sm: 'repeat(4, minmax(0, 1fr))',
        },
        gap: 1,
        width: '100%',
      }}
    >
      {['FULL VIEW', 'WTAX', 'PAY', 'DEDUCTIONS'].map((label) => {
        const view = label === 'FULL VIEW' ? 'FULL_VIEW' : label;
        const isActive = activeView === view;
        return (
          <AccentButton
            key={label}
            fullWidth
            variant={isActive ? 'contained' : 'outlined'}
            onClick={() => onSelect(view)}
            sx={{
              minHeight: 34,
              fontSize: '0.78rem',
              fontWeight: 800,
              letterSpacing: '0.04em',
              borderColor: isActive ? '#475569' : '#cbd5e1',
              bgcolor: isActive ? '#475569' : '#fff',
              color: isActive ? '#fff' : '#334155',
              boxShadow: isActive
                ? `0 2px 10px ${alpha('#475569', 0.25)}`
                : 'none',
              '&:hover': {
                bgcolor: isActive ? '#334155' : '#f8fafc',
                borderColor: '#475569',
                color: isActive ? '#fff' : '#334155',
                transform: 'none',
              },
            }}
          >
            {label}
          </AccentButton>
        );
      })}
    </Box>
  );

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
                Payroll Processing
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
                Administrative Panel • Manage and process employee payroll
                records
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
              label="Payroll Management"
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
                onClick={() => fetchPayrollData()}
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
              disabled={isSearching}
              sx={{ minWidth: 220, flex: 1 }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    {isSearching ? (
                      <CircularProgress size={16} sx={{ color: T.accent }} />
                    ) : (
                      <SearchIcon sx={{ color: T.faint, fontSize: 18 }} />
                    )}
                  </InputAdornment>
                ),
              }}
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
              <Select
                value={selectedStatus}
                onChange={handleStatusChange}
                displayEmpty
                renderValue={(v) => v || <span style={{ color: T.muted }}>Status</span>}
                sx={filterSelectSx}
              >
                <MenuItem value="">
                  <em style={{ fontSize: '0.82rem', fontFamily: T.font }}>
                    All Status
                  </em>
                </MenuItem>
                <MenuItem
                  value="Processed"
                  sx={{ fontSize: '0.82rem', fontFamily: T.font }}
                >
                  <Box
                    sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
                  >
                    <Box
                      sx={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        bgcolor: '#4caf50',
                      }}
                    />
                    Processed
                  </Box>
                </MenuItem>
                <MenuItem
                  value="Unprocessed"
                  sx={{ fontSize: '0.82rem', fontFamily: T.font }}
                >
                  <Box
                    sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}
                  >
                    <Box
                      sx={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        bgcolor: '#ff9800',
                      }}
                    />
                    Unprocessed
                  </Box>
                </MenuItem>
              </Select>
            </FormControl>

            <FormControl size="small" sx={{ minWidth: 200, flex: 1.5 }}>
              <Select
                value={selectedEmpCat}
                onChange={handleEmpCatChange}
                displayEmpty
                renderValue={(v) => v || <span style={{ color: T.muted }}>Category</span>}
                sx={filterSelectSx}
              >
                <MenuItem value="">
                  <em style={{ fontSize: '0.82rem', fontFamily: T.font }}>
                    All Categories
                  </em>
                </MenuItem>
                {employmentCategoryOptions.length === 0 ? (
                  <MenuItem
                    disabled
                    sx={{
                      fontSize: '0.82rem',
                      fontStyle: 'italic',
                      color: '#999',
                      fontFamily: T.font,
                    }}
                  >
                    No categories loaded
                  </MenuItem>
                ) : (
                  jobOrderFilterItems(employmentCategoryOptions).map((item) => (
                    <MenuItem
                      key={item.label}
                      value={item.label}
                      sx={{ fontSize: '0.82rem', fontFamily: T.font, ...jobOrderItemSx(item) }}
                    >
                      <Box
                        sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
                      >
                        <Box
                          sx={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            bgcolor: item.colorHex,
                            flexShrink: 0,
                          }}
                        />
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

          {hasActiveFilters && (
            <Box
              sx={{
                display: 'flex',
                gap: 0.75,
                flexWrap: 'wrap',
                mt: 1.5,
                pt: 1.5,
                borderTop: `1px dashed ${alpha(T.accent, 0.15)}`,
              }}
            >
              <Typography
                sx={{
                  fontSize: '0.7rem',
                  color: alpha(T.text, 0.5),
                  fontWeight: 600,
                  alignSelf: 'center',
                  mr: 0.25,
                  fontFamily: T.font,
                }}
              >
                Active:
              </Typography>
              {selectedDepartment && (
                <Chip
                  size="small"
                  label={`Dept: ${departments.find((d) => d.code === selectedDepartment)?.description || selectedDepartment}`}
                  onDelete={() => {
                    setSelectedDepartment('');
                    applyFilters(
                      '',
                      searchTerm,
                      selectedStatus,
                      selectedMonth,
                      selectedYear,
                    );
                  }}
                  sx={{
                    height: 22,
                    fontSize: '0.72rem',
                    bgcolor: T.accentFaint,
                    color: T.accent,
                    border: `1px solid ${T.accentBorder}`,
                    fontFamily: T.font,
                    '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent },
                  }}
                />
              )}
              {selectedStatus && (
                <Chip
                  size="small"
                  label={`Status: ${selectedStatus}`}
                  onDelete={() => {
                    setSelectedStatus('');
                    applyFilters(
                      selectedDepartment,
                      searchTerm,
                      '',
                      selectedMonth,
                      selectedYear,
                    );
                  }}
                  sx={{
                    height: 22,
                    fontSize: '0.72rem',
                    fontFamily: T.font,
                    bgcolor:
                      selectedStatus === 'Processed'
                        ? alpha('#4caf50', 0.1)
                        : alpha('#ff9800', 0.1),
                    color:
                      selectedStatus === 'Processed' ? '#2e7d32' : '#e65100',
                    '& .MuiChip-deleteIcon': { fontSize: 14 },
                  }}
                />
              )}
              {selectedMonth && (
                <Chip
                  size="small"
                  label={`Month: ${monthOptions.find((m) => m.value === selectedMonth)?.label}`}
                  onDelete={() => {
                    setSelectedMonth('');
                    applyFilters(
                      selectedDepartment,
                      searchTerm,
                      selectedStatus,
                      '',
                      selectedYear,
                    );
                  }}
                  sx={{
                    height: 22,
                    fontSize: '0.72rem',
                    bgcolor: T.accentFaint,
                    color: T.accent,
                    border: `1px solid ${T.accentBorder}`,
                    fontFamily: T.font,
                    '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent },
                  }}
                />
              )}
              {selectedYear && (
                <Chip
                  size="small"
                  label={`Year: ${selectedYear}`}
                  onDelete={() => {
                    setSelectedYear('');
                    applyFilters(
                      selectedDepartment,
                      searchTerm,
                      selectedStatus,
                      selectedMonth,
                      '',
                    );
                  }}
                  sx={{
                    height: 22,
                    fontSize: '0.72rem',
                    bgcolor: T.accentFaint,
                    color: T.accent,
                    border: `1px solid ${T.accentBorder}`,
                    fontFamily: T.font,
                    '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent },
                  }}
                />
              )}
              {selectedEmpCat && (
                <Chip
                  size="small"
                  label={empCatFilterLabel()}
                  onDelete={() => {
                    setSelectedEmpCat('');
                    applyFilters(
                      selectedDepartment,
                      searchTerm,
                      selectedStatus,
                      selectedMonth,
                      selectedYear,
                      '',
                    );
                  }}
                  sx={{
                    height: 22,
                    fontSize: '0.72rem',
                    bgcolor: T.accentFaint,
                    color: T.accent,
                    border: `1px solid ${T.accentBorder}`,
                    fontFamily: T.font,
                    '& .MuiChip-deleteIcon': { fontSize: 14, color: T.accent },
                  }}
                />
              )}
            </Box>
          )}
        </Box>
      </SectionCard>

      {/* ── Alerts ── */}
      {duplicateEmployeeNumbers.length > 0 && (
        <Alert
          severity="warning"
          sx={{ mb: 2, borderRadius: 2, fontFamily: T.font, alignItems: 'center' }}
          icon={<Warning />}
          action={
            <Button
              size="small"
              startIcon={<Visibility sx={{ fontSize: '15px !important' }} />}
              onClick={() => setDuplicateListOpen(true)}
              sx={{ textTransform: 'none', fontWeight: 600, fontFamily: T.font, color: T.accent }}
            >
              View list
            </Button>
          }
        >
          {duplicateEmployeeNumbers.length} duplicate payroll record
          {duplicateEmployeeNumbers.length === 1 ? '' : 's'} found (same employee and
          period). They are marked with a red stripe in the table below.
        </Alert>
      )}
      <EmployeeIssueListDialog
        open={duplicateListOpen}
        onClose={() => setDuplicateListOpen(false)}
        title={`${duplicateEmployeeNumbers.length} duplicate payroll record${duplicateEmployeeNumbers.length === 1 ? '' : 's'}`}
        subtitle="The same employee appears more than once for the same period. Keep one record and remove the extras."
        rows={duplicateEmployeeNumbers.map((key) => {
          const [name, employeeNumber, startDate, endDate] = key.split('|');
          return { name, employeeNumber, period: `${startDate} – ${endDate}` };
        })}
        columns={[
          { key: 'name', label: 'Name' },
          { key: 'employeeNumber', label: 'Employee No.' },
          { key: 'period', label: 'Period' },
        ]}
      />
      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2, borderRadius: 2, fontFamily: T.font }}
          icon={<Error />}
        >
          {error}
        </Alert>
      )}

      {/* ── Table ── */}
      <SectionCard
        sx={{
          mb: 0,
          overflow: 'hidden',
          '& .MuiTableHead-root .MuiTableCell-root': {
            fontSize: '0.78rem !important',
            fontFamily: `${T.font} !important`,
          },
          '& .MuiTableBody-root .MuiTableCell-root': {
            fontSize: '0.9rem !important',
            fontFamily: `${T.font} !important`,
          },
        }}
      >
        {/* Table header bar: title, view tabs, report toggle, refresh */}
        <Box
          sx={{
            px: 2,
            py: 1.25,
            borderBottom: `1px solid ${T.divider}`,
            bgcolor: '#fff',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 1.5,
          }}
        >
          <Box>
            <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: T.text, fontFamily: T.font }}>
              Employee Payroll Data
            </Typography>
            <Typography sx={{ fontSize: '0.68rem', color: T.muted, fontFamily: T.font }}>
              {selectedPayrollMonth !== null && (
                <>
                  As of:{' '}
                  <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>
                    {new Date(selectedPayrollYear, selectedPayrollMonth, 1)
                      .toLocaleString('en-US', { month: 'long' })
                      .toUpperCase()}{' '}
                    {selectedPayrollYear}
                  </Box>
                  {' · '}
                </>
              )}
              Total {filteredData.length} records ·{' '}
              <Box component="span" sx={{ fontWeight: 700, color: T.accent }}>
                {selectedRows.length} selected
              </Box>
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
            {renderPayrollViewTabs(
              activePayrollView,
              (view) => {
                setActivePayrollView(view);
                if (sheetTab === 'SUMMARY') setSheetTab('ALL');
              },
              true,
            )}
            <AccentButton
              variant="outlined"
              size="small"
              startIcon={<BarChartIcon sx={{ fontSize: 14 }} />}
              onClick={() => setShowReport((v) => !v)}
              sx={{
                fontSize: '0.72rem',
                px: 1.5,
                height: 32,
                borderColor: T.accentBorder,
                color: T.accent,
                '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, transform: 'none' },
              }}
            >
              {showReport ? 'Hide report' : 'Show report'}
            </AccentButton>
            <AccentButton
              variant="outlined"
              size="small"
              startIcon={<Refresh sx={{ fontSize: 14 }} />}
              onClick={() => fetchPayrollData()}
              sx={{
                fontSize: '0.72rem',
                px: 1.5,
                height: 32,
                borderColor: T.accentBorder,
                color: T.accent,
                '&:hover': { bgcolor: T.accentFaint, borderColor: T.accent, transform: 'none' },
              }}
            >
              Refresh
            </AccentButton>
          </Box>
        </Box>

        {activePayrollView === 'DEDUCTIONS' && !hasDeductionsColumnMatch && (
          <Alert
            severity="warning"
            sx={{
              mx: 3.5,
              my: 1.25,
              borderRadius: 1.5,
              border: `1px solid ${T.divider}`,
              fontFamily: T.font,
            }}
          >
            Heads up: no matching columns were found for the DEDUCTIONS layout.
          </Alert>
        )}

        {filteredData.length === 0 && (
          <Box
            sx={{
              mx: 3.5,
              my: 2,
              py: 7,
              px: 2,
              border: `1px solid ${T.divider}`,
              borderRadius: 2,
              bgcolor: '#fff',
              textAlign: 'center',
            }}
          >
            <Box
              sx={{
                width: 72,
                height: 72,
                borderRadius: '50%',
                bgcolor: T.accentFaint,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                mx: 'auto',
                mb: 2,
              }}
            >
              <Info sx={{ fontSize: 32, color: alpha(T.accent, 0.3) }} />
            </Box>
            <Typography
              sx={{
                fontWeight: 700,
                fontSize: '1rem',
                color: T.muted,
                mb: 0.5,
                fontFamily: T.font,
              }}
            >
              No Records Found
            </Typography>
            <Typography
              sx={{ fontSize: '0.86rem', color: T.faint, fontFamily: T.font }}
            >
              No payroll records match your current filters.
            </Typography>
          </Box>
        )}

        {/* ── Appendix 33 sheet views (FULL VIEW / WTAX / PAY / DEDUCTIONS) ── */}
        {['FULL_VIEW', 'WTAX', 'PAY', 'DEDUCTIONS'].includes(activePayrollView) &&
          filteredData.length > 0 &&
          (activeSheetTab === 'SUMMARY'
            ? renderSummarySheet()
            : renderAppendixSheetTable(activePayrollView))}

        {/* Actions live in the report panel; shown here only when the panel is hidden */}
        <Box
          sx={{
            display: { xs: 'flex', lg: showReport ? 'none' : 'flex' },
            justifyContent: 'flex-end',
            gap: 1,
            borderTop: `1px solid ${T.divider}`,
            px: 2,
            py: 0.75,
            bgcolor: '#fff',
          }}
        >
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
                {miniCard(procCard, CheckCircleIcon)}
                {miniCard(unprocCard, PendingIcon)}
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

      {/* ── Floating Export Bar — FIX: label changed to "Process Payroll Records" ── */}
      <Portal>
        <Box
          sx={{
            position: 'fixed',
            bottom: { xs: '58px', md: '56px' },
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            zIndex: 1300,
            pointerEvents: 'none',
          }}
        >
          <Slide
            direction="up"
            in={selectedRows.length > 0}
            mountOnEnter
            unmountOnExit
          >
            <Box
              sx={{
                pointerEvents: 'auto',
                width: 'min(720px, calc(100vw - 32px))',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 1.5,
                flexWrap: 'wrap',
                px: 2.5,
                py: 2,
                borderRadius: '16px 16px 0 0',
                border: `1px solid ${T.accentBorder}`,
                borderBottom: 'none',
                bgcolor: T.surface,
                boxShadow: `0 -4px 24px ${alpha(T.accent, 0.12)}`,
              }}
            >
              <Box
                sx={{
                  px: 1.5,
                  py: 0.5,
                  bgcolor: T.accentFaint,
                  border: `1px solid ${T.accentBorder}`,
                  borderRadius: '20px',
                }}
              >
                <Typography
                  sx={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: T.accent,
                    fontFamily: T.font,
                  }}
                >
                  Selected: {selectedRows.length}
                </Typography>
              </Box>
              <Box sx={{ flex: 1 }} />
              <AccentButton
                variant="outlined"
                onClick={() => setSelectedRows([])}
                sx={{
                  borderColor: T.accentBorder,
                  color: T.muted,
                  fontSize: '0.82rem',
                  px: 2,
                  '&:hover': {
                    bgcolor: T.accentFaint,
                    borderColor: T.accent,
                    color: T.accent,
                  },
                }}
              >
                Cancel
              </AccentButton>
              <AccentButton
                variant="contained"
                onClick={() => setShowConfirmation(true)}
                disabled={!canSubmit}
                startIcon={<ExitToApp sx={{ fontSize: '16px !important' }} />}
                sx={{
                  bgcolor: T.accent,
                  color: '#fff',
                  px: 2.5,
                  fontWeight: 700,
                  boxShadow: `0 4px 14px ${alpha(T.accent, 0.35)}`,
                  '&:hover': { bgcolor: T.accentDark },
                  '&:disabled': {
                    bgcolor: alpha(T.accent, 0.25),
                    color: alpha('#fff', 0.5),
                  },
                }}
              >
                Process Payroll Records
              </AccentButton>
            </Box>
          </Slide>
        </Box>
      </Portal>

      {/* ── Edit Modal ── */}
      <Modal open={openModal} onClose={handleCancel}>
        <Box
          sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: '95vw',
            maxWidth: 1600,
            maxHeight: '90vh',
            bgcolor: '#f7f8fa',
            borderRadius: 3,
            boxShadow: '0 24px 80px rgba(0,0,0,0.18)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            border: `2px solid ${T.accentBorder}`,
            fontFamily: T.font,
          }}
        >
          {editRow && (
            <>
              <Box
                sx={{
                  height: 4,
                  background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)`,
                }}
              />
              <Box
                sx={{
                  px: 2.5,
                  py: 1.75,
                  background: T.headerGrad,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  borderBottom: `1px solid ${T.divider}`,
                  flexShrink: 0,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: 2,
                      bgcolor: T.accentFaint,
                      border: `1px solid ${T.accentBorder}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <EditIcon sx={{ fontSize: 20, color: T.accent }} />
                  </Box>
                  <Box>
                    <Typography
                      sx={{
                        fontWeight: 700,
                        color: T.text,
                        fontSize: '1.1rem',
                        lineHeight: 1.25,
                        fontFamily: T.font,
                      }}
                    >
                      Edit Payroll Record — {editRow.name}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: '0.82rem',
                        color: T.muted,
                        mt: 0.4,
                        fontFamily: T.font,
                      }}
                    >
                      {editRow.position} • Employee #{editRow.employeeNumber} • Serial No. {editSerial}
                    </Typography>
                  </Box>
                </Box>
              </Box>
              {/* Tabs stay in view while the sheet scrolls */}
              <Box
                sx={{
                  px: 2.5,
                  py: 1.5,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.75,
                  '& .MuiButton-root': { minHeight: 36, py: 0, fontSize: '0.82rem' },
                  bgcolor: '#f7f8fa',
                  borderBottom: `1px solid ${T.divider}`,
                  flexShrink: 0,
                }}
              >
                {renderPayrollViewTabs(editModalContext, setEditModalContext)}
              </Box>
              <Box
                sx={{
                  flex: '0 1 auto',
                  minHeight: 0,
                  overflowY: 'auto',
                  px: 2,
                  pt: 1,
                  pb: 0,
                  bgcolor: '#f7f8fa',
                  '&::-webkit-scrollbar': { width: 6, height: 6 },
                  '&::-webkit-scrollbar-thumb': {
                    bgcolor: T.accentBorder,
                    borderRadius: 3,
                  },
                }}
              >
                {renderEditSheet(editModalContext)}
                {renderEditDetails()}
              </Box>

              <Box
                sx={{
                  px: 2,
                  py: 0.75,
                  borderTop: `1px solid ${T.divider}`,
                  bgcolor: T.accentFaint,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexShrink: 0,
                }}
              >
                <Typography
                  sx={{
                    fontSize: '0.75rem',
                    color: T.muted,
                    fontFamily: T.font,
                  }}
                >
                  Click a cell to type · Yellow: changed (hover to see the original) · Cells that cannot be typed in are calculated or set elsewhere
                </Typography>
                <Box sx={{ display: 'flex', gap: 1.25 }}>
                  <AccentButton
                    variant="outlined"
                    onClick={handleCancel}
                    startIcon={
                      <CancelIcon sx={{ fontSize: '14px !important' }} />
                    }
                    sx={{
                      fontSize: '0.8rem',
                      borderColor: T.accentBorder,
                      color: T.muted,
                      '&:hover': {
                        bgcolor: T.accentFaint,
                        borderColor: T.accent,
                        color: T.accent,
                      },
                    }}
                  >
                    Cancel
                  </AccentButton>
                  <AccentButton
                    variant="contained"
                    onClick={handleSave}
                    startIcon={
                      <SaveIcon sx={{ fontSize: '14px !important' }} />
                    }
                    sx={{
                      fontSize: '0.8rem',
                      bgcolor: T.accent,
                      color: '#fff',
                      boxShadow: `0 2px 10px ${alpha(T.accent, 0.32)}`,
                      '&:hover': { bgcolor: T.accentDark },
                    }}
                  >
                    Save
                  </AccentButton>
                </Box>
              </Box>
            </>
          )}
        </Box>
      </Modal>

      {/* ── View Modal ── */}
      <Modal open={openViewModal} onClose={handleCloseView}>
        <Box
          sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: '50vw',
            maxWidth: 900,
            height: '90vh',
            bgcolor: '#f7f8fa',
            borderRadius: 3,
            boxShadow: '0 24px 80px rgba(0,0,0,0.18)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            border: `2px solid ${T.accentBorder}`,
            fontFamily: T.font,
          }}
        >
          {viewRow && (
            <>
              <Box
                sx={{
                  height: 4,
                  background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)`,
                }}
              />
              <Box
                sx={{
                  px: 3.5,
                  py: 2.5,
                  background: T.headerGrad,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderBottom: `1px solid ${T.divider}`,
                  flexShrink: 0,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <Box
                    sx={{
                      width: 38,
                      height: 38,
                      borderRadius: 2,
                      bgcolor: T.accentFaint,
                      border: `1px solid ${T.accentBorder}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Visibility sx={{ fontSize: 18, color: T.accent }} />
                  </Box>
                  <Box>
                    <Typography
                      sx={{
                        fontWeight: 700,
                        color: T.text,
                        fontSize: '0.95rem',
                        fontFamily: T.font,
                      }}
                    >
                      View Payroll Record — {viewRow.name}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: '0.72rem',
                        color: T.muted,
                        mt: 0.2,
                        fontFamily: T.font,
                      }}
                    >
                      Employee #{viewRow.employeeNumber}
                    </Typography>
                  </Box>
                </Box>
                <IconButton
                  onClick={handleCloseView}
                  size="small"
                  sx={{ color: T.muted, '&:hover': { bgcolor: T.accentFaint } }}
                >
                  <Close sx={{ fontSize: 17 }} />
                </IconButton>
              </Box>
              <Box
                sx={{
                  flex: 1,
                  p: 3,
                  overflowY: 'auto',
                  '&::-webkit-scrollbar': { width: 4 },
                  '&::-webkit-scrollbar-thumb': {
                    bgcolor: T.accentBorder,
                    borderRadius: 2,
                  },
                }}
              >
                {[
                  {
                    title: 'Employee Information',
                    fields: [
                      {
                        label: 'Employee Number',
                        value: viewRow.employeeNumber,
                      },
                      { label: 'Name', value: viewRow.name },
                      { label: 'Position', value: viewRow.position },
                      { label: 'Department', value: viewRow.department },
                      { label: 'Start Date', value: viewRow.startDate },
                      { label: 'End Date', value: viewRow.endDate },
                    ],
                    cols: 4,
                  },
                  {
                    title: 'Salary Rate and Adjustments',
                    fields: [
                      { label: 'Rate NBC 584', value: viewRow.rateNbc584 },
                      { label: 'NBC 594', value: viewRow.nbc594 },
                      {
                        label: 'Rate NBC 594',
                        value: viewRow.rateNbc594,
                        green: true,
                      },
                      { label: "NBC DIFF'L 597", value: viewRow.nbcDiffl597 },
                      { label: 'Increment', value: viewRow.increment },
                      {
                        label: 'Gross Salary',
                        value: viewRow.grossSalary,
                        green: true,
                      },
                    ],
                    cols: 4,
                  },
                  {
                    title: 'Absent Deductions & Leave',
                    fields: [
                      { label: 'ABS', value: viewRow.abs },
                      { label: 'Hours (H)', value: viewRow.h },
                      { label: 'Minutes (M)', value: viewRow.m },
                      {
                        label: 'Net Salary',
                        value: viewRow.netSalary,
                        green: true,
                      },
                    ],
                    cols: 4,
                  },
                  {
                    title: 'Payroll Disbursement',
                    fields: [
                      { label: '1st Pay', value: viewRow.pay1st, red: true },
                      { label: '2nd Pay', value: viewRow.pay2nd, red: true },
                      { label: 'EC', value: viewRow.ec },
                      { label: 'RT Ins.', value: viewRow.rtIns },
                    ],
                    cols: 3,
                  },
                  {
                    title: 'GSIS Deductions',
                    fields: [
                      {
                        label: 'Personal Life Ret Ins',
                        value: viewRow.personalLifeRetIns,
                      },
                      {
                        label: 'GSIS Salary Loan',
                        value: viewRow.gsisSalaryLoan,
                      },
                      {
                        label: 'GSIS Policy Loan',
                        value: viewRow.gsisPolicyLoan,
                      },
                      { label: 'GFAL', value: viewRow.gfal },
                      { label: 'GSIS Arrears', value: viewRow.gsisArrears },
                      { label: 'MPL', value: viewRow.mpl },
                      { label: 'EAL', value: viewRow.eal },
                      { label: 'CPL', value: viewRow.cpl },
                      { label: 'MPL Lite', value: viewRow.mplLite },
                      { label: 'Emergency Loan', value: viewRow.emergencyLoan },
                      { label: 'GSIS Others', value: viewRow.gsisOthers },
                      {
                        label: 'Total GSIS Deductions',
                        value: viewRow.totalGsisDeds,
                        red: true,
                      },
                    ],
                    cols: 4,
                  },
                  {
                    title: 'Pag-IBIG Deductions',
                    fields: [
                      {
                        label: 'Pag-ibig Fund Cont',
                        value: viewRow.pagibigFundCont,
                      },
                      {
                        label: 'Multi-Purpose Loan',
                        value: viewRow.multiPurpLoan,
                      },
                      { label: 'Pag-ibig 2', value: viewRow.pagibig2 },
                      {
                        label: 'Pag-ibig Calamity Loan',
                        value: viewRow.pagibigCalLoan,
                      },
                      { label: 'Pag-ibig Others', value: viewRow.pagibigOthers },
                      {
                        label: 'Total Pag-ibig Deductions',
                        value: viewRow.totalPagibigDeds,
                        red: true,
                      },
                    ],
                    cols: 4,
                  },
                  {
                    title: 'Other Deductions',
                    fields: [
                      {
                        label: 'Liquidating Cash',
                        value: viewRow.liquidatingCash,
                      },
                      {
                        label: 'Earist Credit Coop',
                        value: viewRow.earistCreditCoop,
                      },
                      { label: 'FEU', value: viewRow.feu },
                      { label: 'GSL', value: viewRow.gsl },
                      { label: 'GBK', value: viewRow.gbk },
                      {
                        label: 'LandBank Salary Loan',
                        value: viewRow.landbankSalaryLoan,
                      },
                      {
                        label: 'MTSLA Salary Loan',
                        value: viewRow.mtslaSalaryLoan,
                      },
                      {
                        label: 'Total Other Deductions',
                        value: viewRow.totalOtherDeds,
                        red: true,
                      },
                    ],
                    cols: 4,
                  },
                  {
                    title: 'Total Contributions & Deductions',
                    fields: [
                      {
                        label: 'Withholding Tax',
                        value: viewRow.withholdingTax,
                      },
                      {
                        label: 'PhilHealth',
                        value: viewRow.PhilHealthContribution,
                      },
                      {
                        label: 'Total Deductions',
                        value: viewRow.totalDeductions,
                        big: true,
                      },
                    ],
                    cols: 4,
                    highlight: true,
                  },
                ]
                  .filter((section) => shouldShowViewSection(section.title))
                  .map((section) => ({
                    ...section,
                    fields: section.fields.filter((field) =>
                      shouldShowViewField(section.title, field.label),
                    ),
                  }))
                  .filter((section) => section.fields.length > 0)
                  .map((section) => (
                    <Paper
                      key={section.title}
                      sx={{
                        p: 2,
                        mb: 1.5,
                        bgcolor: T.surface,
                        borderRadius: 2,
                        border: section.highlight
                          ? `2px solid ${alpha('#2E7D32', 0.3)}`
                          : `1px solid ${T.divider}`,
                      }}
                    >
                      <Typography
                        sx={{
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          mb: 1.25,
                          color: T.accent,
                          fontFamily: T.font,
                        }}
                      >
                        {section.title}
                      </Typography>
                      <Grid container spacing={1.5}>
                        {section.fields.map((f) => (
                          <Grid item xs={section.cols || 4} key={f.label}>
                            <Typography
                              sx={{
                                fontSize: '0.62rem',
                                color: T.faint,
                                textTransform: 'uppercase',
                                letterSpacing: '0.06em',
                                fontFamily: T.font,
                              }}
                            >
                              {f.label}
                            </Typography>
                            <Typography
                              sx={{
                                fontSize: f.big ? '1rem' : '0.82rem',
                                fontWeight:
                                  f.red || f.green || f.big ? 700 : 500,
                                color: f.red
                                  ? '#d32f2f'
                                  : f.green
                                    ? '#2E7D32'
                                    : T.text,
                                fontFamily: T.font,
                              }}
                            >
                              {f.value
                                ? typeof f.value === 'string'
                                  ? f.value
                                  : Number(f.value).toLocaleString('en-US', {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })
                                : '0.00'}
                            </Typography>
                          </Grid>
                        ))}
                      </Grid>
                    </Paper>
                  ))}
                {viewModalContext !== 'DEDUCTIONS' && (
                  <Paper
                    sx={{
                      p: 2,
                      mb: 1.5,
                      bgcolor: T.surface,
                      borderRadius: 2,
                      border: `1px solid ${T.divider}`,
                    }}
                  >
                    <Typography
                      sx={{
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        mb: 1,
                        color: T.accent,
                        fontFamily: T.font,
                      }}
                    >
                      Processing Status
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      {viewRow.status === 'Processed' ? (
                        <CheckCircleIcon
                          sx={{ fontSize: 18, color: '#2e7d32' }}
                        />
                      ) : (
                        <PendingIcon sx={{ fontSize: 18, color: '#e65100' }} />
                      )}
                      <Typography
                        sx={{
                          fontWeight: 700,
                          fontSize: '0.875rem',
                          color:
                            viewRow.status === 'Processed'
                              ? '#2e7d32'
                              : '#e65100',
                          fontFamily: T.font,
                        }}
                      >
                        {viewRow.status}
                      </Typography>
                    </Box>
                  </Paper>
                )}
              </Box>
              <Box
                sx={{
                  px: 3,
                  py: 2.5,
                  borderTop: `1px solid ${T.divider}`,
                  bgcolor: T.accentFaint,
                  display: 'flex',
                  justifyContent: 'flex-end',
                  flexShrink: 0,
                }}
              >
                <AccentButton
                  variant="contained"
                  onClick={handleCloseView}
                  startIcon={<Close sx={{ fontSize: '14px !important' }} />}
                  sx={{
                    fontSize: '0.8rem',
                    bgcolor: T.accent,
                    color: '#fff',
                    '&:hover': { bgcolor: T.accentDark },
                  }}
                >
                  Close
                </AccentButton>
              </Box>
            </>
          )}
        </Box>
      </Modal>

      {/* ── Confirmation Modal ── */}
      <Modal
        open={showConfirmation}
        onClose={() => {
          setShowConfirmation(false);
          setConfirmChecked(false);
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: { xs: '92%', sm: 640 },
            bgcolor: T.surface,
            borderRadius: 3,
            boxShadow: '0 24px 80px rgba(0,0,0,0.18)',
            overflow: 'hidden',
            border: `2px solid ${T.accentBorder}`,
            fontFamily: T.font,
          }}
        >
          <Box
            sx={{
              height: 4,
              background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)`,
            }}
          />
          <Box
            sx={{
              px: 3,
              py: 2.5,
              background: T.headerGrad,
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              borderBottom: `1px solid ${T.divider}`,
            }}
          >
            <Box
              sx={{
                width: 38,
                height: 38,
                borderRadius: 2,
                bgcolor: T.accentFaint,
                border: `1px solid ${T.accentBorder}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Payment sx={{ fontSize: 18, color: T.accent }} />
            </Box>
            <Box>
              <Typography
                sx={{
                  fontWeight: 700,
                  color: T.text,
                  fontSize: '0.95rem',
                  lineHeight: 1.2,
                  fontFamily: T.font,
                }}
              >
                Confirm Payroll Processing
              </Typography>
              <Typography
                sx={{
                  fontSize: '0.72rem',
                  color: T.muted,
                  mt: 0.2,
                  fontFamily: T.font,
                }}
              >
                Please confirm before continuing
              </Typography>
            </Box>
          </Box>
          <Box sx={{ p: 3 }}>
            <Alert
              severity="info"
              sx={{
                mb: 2.5,
                borderRadius: 2,
                bgcolor: T.accentFaint,
                border: `1px solid ${T.accentBorder}`,
                '& .MuiAlert-icon': { color: T.accent },
              }}
            >
              <Typography
                sx={{
                  fontWeight: 600,
                  fontSize: '0.875rem',
                  mb: 0.25,
                  color: T.text,
                  fontFamily: T.font,
                }}
              >
                {selectedRows.length} payroll{' '}
                {selectedRows.length === 1 ? 'record' : 'records'} selected
              </Typography>
              <Typography
                sx={{ fontSize: '0.78rem', color: T.muted, fontFamily: T.font }}
              >
                {selectedRows.length === 1 ? 'This record' : 'These records'}{' '}
                will be moved to Processed Payroll.
              </Typography>
            </Alert>
            <Box
              onClick={() => setConfirmChecked((p) => !p)}
              sx={{
                p: 2.5,
                bgcolor: T.accentFaint,
                borderRadius: 2,
                border: `2px solid ${confirmChecked ? T.accent : T.divider}`,
                mb: 2.5,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 2,
                transition: 'all 0.2s ease',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <Checkbox
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                onClick={(e) => e.stopPropagation()}
                sx={{
                  color: T.accentBorder,
                  '&.Mui-checked': { color: T.accent },
                  mt: -0.5,
                  p: 0,
                }}
              />
              <Box>
                <Typography
                  sx={{
                    fontWeight: 600,
                    color: T.text,
                    fontSize: '0.875rem',
                    mb: 0.5,
                    fontFamily: T.font,
                  }}
                >
                  I have reviewed the selected payroll records.
                </Typography>
                <Typography
                  sx={{
                    fontSize: '0.78rem',
                    color: T.muted,
                    fontFamily: T.font,
                  }}
                >
                  The information is correct and ready to process. This action
                  cannot be undone.
                </Typography>
              </Box>
            </Box>
            <Box
              sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.25 }}
            >
              <AccentButton
                variant="outlined"
                onClick={() => {
                  setShowConfirmation(false);
                  setConfirmChecked(false);
                }}
                sx={{
                  fontSize: '0.8rem',
                  borderColor: T.accentBorder,
                  color: T.muted,
                  '&:hover': {
                    bgcolor: T.accentFaint,
                    borderColor: T.accent,
                    color: T.accent,
                  },
                }}
              >
                Cancel
              </AccentButton>
              <AccentButton
                variant="contained"
                disabled={!confirmChecked}
                onClick={async () => {
                  setShowConfirmation(false);
                  setConfirmChecked(false);
                  setLoading(true);
                  try {
                    await handleSubmitPayroll();
                    setTimeout(() => {
                      setLoading(false);
                      setSuccessAction('export');
                      setSuccessOpen(true);
                      setTimeout(() => {
                        setSuccessOpen(false);
                        window.location.href = '/payroll-processed';
                      }, 1000);
                    }, 1000);
                  } catch (error) {
                    console.error('Error processing payroll:', error);
                    setLoading(false);
                    alert(
                      'Failed to process payroll records. Please try again.',
                    );
                  }
                }}
                sx={{
                  fontSize: '0.8rem',
                  bgcolor: T.accent,
                  color: '#fff',
                  boxShadow: `0 2px 10px ${alpha(T.accent, 0.32)}`,
                  '&:hover': { bgcolor: T.accentDark },
                  '&:disabled': { bgcolor: '#e0e0e0', color: '#9e9e9e' },
                }}
              >
                Confirm & Process
              </AccentButton>
            </Box>
          </Box>
        </Box>
      </Modal>

      {/* ── Bulk Save Progress Modal ── */}
      <Modal open={bulkSaveOpen} onClose={() => {}}>
        <Box
          sx={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 380,
            bgcolor: T.surface,
            borderRadius: 3,
            boxShadow: '0 24px 80px rgba(0,0,0,0.18)',
            p: 4,
            textAlign: 'center',
            border: `2px solid ${T.accentBorder}`,
            overflow: 'hidden',
            fontFamily: T.font,
          }}
        >
          <Box
            sx={{
              height: 4,
              background: `linear-gradient(90deg, ${T.accent} 0%, ${T.accentMid} 100%)`,
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
            }}
          />
          <Typography
            sx={{
              fontWeight: 700,
              fontSize: '0.95rem',
              color: T.text,
              mb: 2.5,
              mt: 1,
              fontFamily: T.font,
            }}
          >
            Saving Records to Database
          </Typography>
          <Box sx={{ mb: 2.5 }}>
            <CircularProgress
              size={52}
              thickness={4}
              sx={{ color: T.accent }}
            />
          </Box>
          <Typography
            sx={{
              fontWeight: 700,
              fontSize: '1rem',
              color: T.text,
              mb: 1.5,
              fontFamily: T.font,
            }}
          >
            {bulkSaveProgress.current} / {bulkSaveProgress.total}
          </Typography>
          <Box
            sx={{
              width: '100%',
              height: 8,
              bgcolor: T.accentFaint,
              borderRadius: 4,
              overflow: 'hidden',
              mb: 1.5,
            }}
          >
            <Box
              sx={{
                width: `${bulkSaveProgress.total > 0 ? (bulkSaveProgress.current / bulkSaveProgress.total) * 100 : 0}%`,
                height: '100%',
                bgcolor: T.accent,
                borderRadius: 4,
                transition: 'width 0.3s ease',
              }}
            />
          </Box>
          <Typography
            sx={{ fontSize: '0.75rem', color: T.faint, fontFamily: T.font }}
          >
            Please wait while we save all calculated values to the database…
          </Typography>
        </Box>
      </Modal>

      <LoadingOverlay open={loading} message="Processing…" />
      <SuccessfulOverlay
        open={successOpen}
        action={successAction}
        onClose={() => setSuccessOpen(false)}
      />
    </Box>
  );
};

export default PayrollProcess;
