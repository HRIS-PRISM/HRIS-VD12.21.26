import React, { useState, useEffect, useRef } from "react";
import API_BASE_URL from "./apiConfig";
import { RichTextView } from "./components/shared/RichTextEditor";
import { richTextToPlain } from "./utils/richText";
import {
  BrowserRouter as Router,
  Routes,
  Route,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  AppBar,
  Toolbar,
  createTheme,
  ThemeProvider,
  Typography,
  Box,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  LinearProgress,
  Paper,
  Stack,
  Link,
  IconButton,
  Snackbar,
  Alert,
} from "@mui/material";
import { AccessTime, Lock, Logout, Email, Facebook, ContactSupport, LoginOutlined } from "@mui/icons-material";
import axios from "axios";
import ProtectedRoute from "./components/ProtectedRoute";
import {
  SystemSettingsProvider,
  useSystemSettings,
} from "./contexts/SystemSettingsContext";
import { SocketProvider } from "./contexts/SocketContext";
import "@fontsource/poppins";
import earistLogo from "./assets/earistLogo.jpg";

import Login from "./components/Login";
import Register from "./components/Register";
import ResetPassword from "./components/ResetPassword";
import LoadingOverlay from "./components/LoadingOverlay";
import SuccessfulOverlay from "./components/SuccessfulOverlay";
import AccessDenied from "./components/AccessDenied";
import SystemSetting from "./SystemSettings";
import PayrollFormulas from "./components/PAYROLL/PayrollFormulas";

import Home from "./components/Home";
import Sidebar from "./components/Sidebar";
import AdminHome from "./components/HomeAdmin";
import ForgotPassword from "./components/ForgotPassword";
import AnnouncementForm from "./components/Announcement";
import Profile from "./components/DASHBOARD/Profile";
import BulkRegister from "./components/BulkRegister";
import Registration from "./components/Registration";
import Reports from "./components/Reports";
import EmployeeReports from "./components/EmployeeReports";

import PersonalTable from "./components/DASHBOARD/PersonTable";
import Children from "./components/DASHBOARD/Children";
import College from "./components/DASHBOARD/College";
import OtherSkills from "./components/DASHBOARD/OtheInformation";
import WorkExperience from "./components/DASHBOARD/WorkExperience";
import Vocational from "./components/DASHBOARD/Vocational";
import LearningAndDevelopment from "./components/DASHBOARD/LearningAndDevelopment";
import VoluntaryWork from "./components/DASHBOARD/Voluntary";
import Eligibility from "./components/DASHBOARD/Eligibility";
import GraduateTable from "./components/DASHBOARD/GraduateStudies";

import ViewAttendanceRecord from "./components/ATTENDANCE/AttendanceDevice";
import FacialRecognitionDevice from "./components/ATTENDANCE/FacialRecognitionDevice";
import AttendanceModification from "./components/ATTENDANCE/AttendanceModification";
import AttendanceUserState from "./components/ATTENDANCE/AttendanceUserState";
import DailyTimeRecord from "./components/ATTENDANCE/DailyTimeRecord";
import DailyTimeRecordHonorarium from "./components/ATTENDANCE/DailyTimeRecordHonorarium";
import DailyTimeRecordServiceCredits from "./components/ATTENDANCE/DailyTimeRecordServiceCredits";

import DailyTimeRecordOvertime from "./components/ATTENDANCE/DailyTimeRecordOvertime";
import DailyTimeRecordEditor from "./components/ATTENDANCE/DailyTimeRecordEditor";
import AttendanceForm from "./components/ATTENDANCE/AttendanceState";
import AttendanceModule from "./components/ATTENDANCE/AttendanceModuleNonTeaching";
import AttendanceModuleFaculty from "./components/ATTENDANCE/AttendanceModuleFaculty30hrs";
import AttendanceModuleFaculty40 from "./components/ATTENDANCE/AttendanceModuleFacultyDesignated";
import OverallAttendancePage from "./components/ATTENDANCE/AttendanceSummary";
import OfficialTimeForm from "./components/ATTENDANCE/OfficialTimeForm";
import MyAttendance from "./components/MyAttendance";
import FacialAttendanceAdmin from "./components/ATTENDANCE/FacialAttendanceAdmin";
import AttendanceAdjustmentReports from "./components/ATTENDANCE/AttendanceAdjustmentReports";

import Remittances from "./components/PAYROLL/Remittances";
import ItemTable from "./components/PAYROLL/ItemTable";
import SalaryGradeTable from "./components/PAYROLL/SalaryGradeTable";
import DepartmentTable from "./components/PAYROLL/DepartmentTable";
import DepartmentAssignment from "./components/PAYROLL/DepartmentAssignment";
import Holiday from "./components/PAYROLL/Holiday";
import PhilHealthTable from "./components/PAYROLL/PhilHealth";
import PayrollProcess from "./components/PAYROLL/PayrollProcessing";
import PayrollProcessed from "./components/PAYROLL/PayrollProcessed";
import PayrollProcessedJO from "./components/PAYROLL/PayrollProcessedJO";
import PayrollReleased from "./components/PAYROLL/PayrollReleased";

import AssessmentClearance from "./components/FORMS/AssessmentClearance";
import Clearance from "./components/FORMS/Clearance";
import ClearanceBack from "./components/FORMS/ClearanceBack";
import FacultyClearance from "./components/FORMS/FacultyClearance";
import FacultyClearance70Days from "./components/FORMS/FacultyClearance70Days";
import InServiceTraining from "./components/FORMS/InServiceTraining";
import LeaveCard from "./components/FORMS/LeaveCard";
import LeaveCardBack from "./components/FORMS/LeaveCardBack";
import LocatorSlip from "./components/FORMS/LocatorSlip";
import PermissionToTeach from "./components/FORMS/PermissionToTeach";
import RequestForID from "./components/FORMS/RequestForID";
import SalnFront from "./components/FORMS/SalnFront";
import SalnBack from "./components/FORMS/SalnBack";
import ScholarshipAgreement from "./components/FORMS/ScholarshipAgreement";
import SubjectStillToBeTaken from "./components/FORMS/SubjectStillToBeTaken";
import IndividualFacultyLoading from "./components/FORMS/IndividualFacultyLoading";
import HrmsRequestForms from "./components/FORMS/HRMSRequestForms";
import EmploymentCategoryManagement from "./components/EmploymentCategory";
import AbsencesReport from "./components/LEAVE/AbsencesReport";

import PDSTemplates from "./components/PDS/PDSTemplates";
import PDS1 from "./components/PDS/PDS1";
import PDS2 from "./components/PDS/PDS2";
import PDS3 from "./components/PDS/PDS3";
import PDS4 from "./components/PDS/PDS4";
import File201Admin from "./components/FILE201/File201Admin";

import Payslip from "./components/PAYROLL/Payslip";
import PayslipOverall from "./components/PAYROLL/RETIRED-PayslipOverall";
import PayslipDistribution from "./components/PAYROLL/PayslipDistribution";

import LeaveRequestUser from "./components/LEAVE/LeaveRequestUser";
import LeaveTable from "./components/LEAVE/LeaveTable";
import LeaveRequest from "./components/LEAVE/LeaveRequest";
import LeaveDatePickerModal from "./components/LEAVE/LeaveDatePicker";
import LeaveAssignment from "./components/LEAVE/LeaveAssignment";
import LeaveCredits from "./components/LEAVE/LeaveCredits";
import Leave from "./components/FORMS/LeavePage";
import LeaveBack from "./components/FORMS/LeaveBack";
import LeaveCommutation from "./components/LEAVE/LeaveCommutation";
import ServiceCredits from "./components/LEAVE/ServiceCredits";
import LeaveRequestSupervisor from "./components/LEAVE/LeaveRequestSupervisor";
import StaffDevelopmentReview from './components/LEAVE/StaffDevelopmentReview';
import OrganizationUnits from "./components/LEAVE/OrganizationUnits";
import SupervisorAssignment from "./components/LEAVE/SupervisorAssignment";

import UsersList from "./components/UsersList";
import PagesList from "./components/PagesList";
import MobileAccess from "./components/MobileAccess";
import AuditLogs from "./components/AuditLogs";
import AdminActionTrail from "./components/AdminActionTrail";
import OnlineUsers from "./components/OnlineUsers";
import Settings from "./components/Settings";
import AdminSecurity from "./components/AdminManagement";
import PayrollJO from "./components/PAYROLL/PayrollJO";
import UnderConstruction from "./components/UnderConstruction";
import DailyTimeRecordFaculty from "./components/ATTENDANCE/DailyTimeRecordOverall";
import WorkingHoursConverter from "./components/WorkingHoursConverter";
import CompensatoryTimeOff from "./components/LEAVE/CompensatoryTimeOff";
import AssignmentManagement from "./components/LEAVE/AssignmentManagement";
import EarningsManagement from "./components/LEAVE/EarningsManagement";

import RecordsPanel from "./components/LEAVE/RecordsPanel";
import OfficialTimeFormSupervisor from "./components/ATTENDANCE/OfficialTimeFormSupervisor";
import { adminPage, allUserPage, superTechPage, technicalPage, ADMIN_ROUTE_ROLES } from "./utils/gatedRoutes";
import { recordServerLogout } from "./utils/auth";


function applySystemCSSVariables(s) {
  const root = document.documentElement;

  root.style.setProperty("--color-primary", s.primaryColor || "#894444");
  root.style.setProperty("--color-secondary", s.secondaryColor || "#6d2323");
  root.style.setProperty("--color-accent", s.accentColor || "#FEF9E1");
  root.style.setProperty("--color-hover", s.hoverColor || "#6D2323");
  root.style.setProperty("--color-background", s.backgroundColor || "#FFFFFF");
  root.style.setProperty("--color-text", s.textColor || "#FFFFFF");
  root.style.setProperty(
    "--color-text-primary",
    s.textPrimaryColor || "#6D2323",
  );
  root.style.setProperty(
    "--color-text-secondary",
    s.textSecondaryColor || "#FEF9E1",
  );

  root.style.setProperty(
    "--sidebar-gradient-start",
    s.primaryColor || "#894444",
  );
  root.style.setProperty(
    "--sidebar-gradient-end",
    s.sidebarGradientEnd || "#3a0f0f",
  );

  root.style.setProperty("--btn-action", s.actionButtonColor || "#6d2323");
  root.style.setProperty(
    "--btn-action-hover",
    s.actionButtonHoverColor || "#a31d1d",
  );
  root.style.setProperty(
    "--btn-destructive",
    s.destructiveButtonColor || "#6c757d",
  );
  root.style.setProperty(
    "--btn-destructive-hover",
    s.destructiveButtonHoverColor || "#5a6268",
  );

  root.style.setProperty("--modal-bg", s.modalBackgroundColor || "#FFFFFF");
  root.style.setProperty("--modal-header-bg", s.modalHeaderColor || "#6d2323");
  root.style.setProperty(
    "--modal-header-text",
    s.modalHeaderTextColor || "#FFFFFF",
  );
  root.style.setProperty(
    "--modal-body-text",
    s.modalBodyTextColor || "#333333",
  );
  root.style.setProperty("--modal-border", s.modalBorderColor || "#894444");
}

function App() {
  const [open, setOpen] = useState(false);
  const [open2, setOpen2] = useState(false);
  const [open3, setOpen3] = useState(false);
  const [open4, setOpen4] = useState(false);
  const [open5, setOpen5] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();

  // A generated/default password has to be replaced before anything else can be used:
  // login sets this flag, and it is cleared when the password change signs the user out.
  const [forceNotice, setForceNotice] = useState(false);
  useEffect(() => {
    if (localStorage.getItem("forcePasswordChange") !== "1") return;
    if (!localStorage.getItem("token")) return;
    if (location.pathname !== "/settings" && location.pathname !== "/") {
      navigate("/settings", { replace: true });
      setForceNotice(true);
    }
  }, [location.pathname, navigate]);
  const [open6, setOpen6] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isLocked, setIsLocked] = useState(false);

  const { settings: systemSettings } = useSystemSettings();

  const handleClick = () => setOpen(!open);
  const handleClickAttendance = () => setOpen2(!open2);
  const handleClickPayroll = () => setOpen3(!open3);
  const handleClickForms = () => setOpen4(!open4);
  const handleClickPDSFiles = () => setOpen5(!open5);

  const handleDrawerStateChange = (isOpen) => {
    setDrawerOpen(isOpen);
  };

  const handleMainContentClick = (e) => {
    if (isLocked && drawerOpen) {
      setDrawerOpen(false);
      setIsLocked(false);
    }
  };

  const handleItemClick = (item) => {
    setSelectedItem(item);
  };

  const drawerWidth = 270;
  const collapsedWidth = 60;

  useEffect(() => {
    applySystemCSSVariables(systemSettings);
  }, [systemSettings]);

  const dynamicTheme = createTheme({
    typography: {
      fontFamily: "Poppins, sans-serif",
      body1: { fontSize: "13px" },
    },
    palette: {
      primary: {
        main: systemSettings.primaryColor,
        dark: systemSettings.hoverColor,
        light: systemSettings.accentColor,
      },
      secondary: {
        main: systemSettings.secondaryColor,
      },
      background: {
        default: "#f5f5f5",
        paper: "#ffffff",
      },
      text: {
        primary: "#333333",
        secondary: "#666666",
      },
      crudButtons: {
        action: {
          main: systemSettings.actionButtonColor || "#6d2323",
          hover: systemSettings.actionButtonHoverColor || "#a31d1d",
        },
        destructive: {
          main: systemSettings.destructiveButtonColor || "#6c757d",
          hover: systemSettings.destructiveButtonHoverColor || "#5a6268",
        },
      },
    },
    components: {
      MuiButton: {
        styleOverrides: {
          contained: {
            backgroundColor: systemSettings.primaryColor,
            color: systemSettings.textColor,
            "&:hover": {
              backgroundColor: systemSettings.hoverColor,
            },
          },
          outlined: {
            borderColor: systemSettings.primaryColor,
            color: systemSettings.primaryColor,
            "&:hover": {
              borderColor: systemSettings.hoverColor,
              backgroundColor: `${systemSettings.accentColor}33`,
            },
          },
        },
        variants: [
          ...["create", "read", "update"].map((action) => ({
            props: { "data-action": action },
            style: {
              backgroundColor: systemSettings.actionButtonColor || "#6d2323",
              color: "#fff",
              "&:hover": {
                backgroundColor:
                  systemSettings.actionButtonHoverColor || "#a31d1d",
              },
            },
          })),
          ...["delete", "cancel"].map((action) => ({
            props: { "data-action": action },
            style: {
              backgroundColor:
                systemSettings.destructiveButtonColor || "#6c757d",
              color: "#fff",
              "&:hover": {
                backgroundColor:
                  systemSettings.destructiveButtonHoverColor || "#5a6268",
              },
            },
          })),
          {
            props: { "data-action": "cancel", variant: "outlined" },
            style: {
              borderColor: systemSettings.destructiveButtonColor || "#6c757d",
              color: systemSettings.destructiveButtonColor || "#6c757d",
              backgroundColor: "transparent",
              "&:hover": {
                borderColor:
                  systemSettings.destructiveButtonHoverColor || "#5a6268",
                backgroundColor: `${systemSettings.destructiveButtonColor || "#6c757d"}18`,
              },
            },
          },
        ],
      },

      MuiAppBar: {
        styleOverrides: {
          root: {
            backgroundColor: systemSettings.primaryColor,
          },
        },
      },

      // Unified toast look for every <Snackbar><Alert/></Snackbar> in the app.
      // Nested under the Snackbar so it out-ranks per-page Alert `sx` colors
      // without touching inline (non-toast) Alerts.
      MuiSnackbar: {
        // Toasts never pause: no hover/blur pause, clicks pass through.
        defaultProps: { autoHideDuration: 4000, disableWindowBlurListener: true },
        styleOverrides: {
          root: () => {
            // Light toast: white card, dark text, a thick accent bar + icon colored
            // by severity so it stands out from the (white) module behind it
            const bg = systemSettings.textColor || "#ffffff";
            const fg = systemSettings.primaryColor || "#6d2323";
            const accent = (color) => ({
              borderLeftColor: `${color} !important`,
              "& .MuiAlert-icon": { color: `${color} !important` },
            });
            return {
              zIndex: 9999,
              // Small corner toast: bottom-right, just above the fixed footer.
              top: "auto !important",
              bottom: "60px !important",
              left: "auto !important",
              right: "16px !important",
              transform: "none !important",
              maxWidth: "min(360px, calc(100% - 32px))",
              pointerEvents: "none",
              "& *": { pointerEvents: "none !important" },
              "& .MuiAlert-root": {
                width: "auto",
                maxWidth: 360,
                alignItems: "center",
                padding: "4px 14px 4px 12px",
                borderRadius: 8,
                border: "1px solid rgba(0,0,0,0.12)",
                borderLeft: `5px solid ${fg}`,
                backgroundColor: bg,
                color: "#1a1a1a",
                boxShadow:
                  "0 12px 32px rgba(0,0,0,0.28), 0 3px 8px rgba(0,0,0,0.16)",
                fontFamily: "Poppins, sans-serif",
                fontSize: "12.5px",
                fontWeight: 500,
                lineHeight: 1.45,
                "&.MuiAlert-colorWarning": accent("#d97706"),
                "&.MuiAlert-colorError": accent("#c62828"),
                "&.MuiAlert-colorSuccess": accent("#2e7d32"),
                "&.MuiAlert-colorInfo": accent("#1565c0"),
              },
              "& .MuiAlert-icon": {
                padding: 0,
                marginRight: 10,
                color: `${fg} !important`,
                opacity: 1,
                "& .MuiSvgIcon-root": { fontSize: 20 },
              },
              "& .MuiAlert-message": {
                padding: "6px 0",
                fontWeight: 500,
                color: "#1a1a1a",
              },
              // Toasts auto-dismiss; no close button or countdown chips.
              "& .MuiAlert-action": { display: "none" },
              "& .MuiAlert-message .MuiChip-root": { display: "none" },
            };
          },
        },
      },

      MuiTableHead: {
        styleOverrides: {
          root: {
            "& .MuiTableCell-head": {
              backgroundColor: systemSettings.primaryColor,
              color: systemSettings.textColor,
              fontWeight: "bold",
            },
          },
        },
      },

      MuiChip: {
        styleOverrides: {
          filled: {
            backgroundColor: systemSettings.accentColor,
            color: "#000000",
          },
        },
      },

      MuiTab: {
        styleOverrides: {
          root: {
            "&.Mui-selected": {
              color: systemSettings.primaryColor,
            },
          },
        },
      },

      MuiLinearProgress: {
        styleOverrides: {
          root: {
            backgroundColor: `${systemSettings.accentColor}88`,
          },
          bar: {
            backgroundColor: systemSettings.primaryColor,
          },
        },
      },

      MuiFab: {
        styleOverrides: {
          root: {
            backgroundColor:
              systemSettings.actionButtonColor || systemSettings.primaryColor,
            color: "#fff",
            "&:hover": {
              backgroundColor:
                systemSettings.actionButtonHoverColor ||
                systemSettings.hoverColor,
            },
          },
        },
      },

      MuiIconButton: {
        variants: [
          {
            props: { "data-action": "delete" },
            style: {
              color: systemSettings.destructiveButtonColor || "#6c757d",
              "&:hover": {
                backgroundColor: `${systemSettings.destructiveButtonColor || "#6c757d"}18`,
              },
            },
          },
          {
            props: { "data-action": "cancel" },
            style: {
              color: systemSettings.destructiveButtonColor || "#6c757d",
              "&:hover": {
                backgroundColor: `${systemSettings.destructiveButtonColor || "#6c757d"}18`,
              },
            },
          },
          {
            props: { "data-action": "update" },
            style: {
              color: systemSettings.actionButtonColor || "#6d2323",
              "&:hover": {
                backgroundColor: `${systemSettings.actionButtonColor || "#6d2323"}18`,
              },
            },
          },
          {
            props: { "data-action": "create" },
            style: {
              color: systemSettings.actionButtonColor || "#6d2323",
              "&:hover": {
                backgroundColor: `${systemSettings.actionButtonColor || "#6d2323"}18`,
              },
            },
          },
          {
            props: { "data-action": "read" },
            style: {
              color: systemSettings.actionButtonColor || "#6d2323",
              "&:hover": {
                backgroundColor: `${systemSettings.actionButtonColor || "#6d2323"}18`,
              },
            },
          },
        ],
      },

      MuiDialog: {
        styleOverrides: {
          paper: {
            backgroundColor: systemSettings.modalBackgroundColor || "#FFFFFF",
            border: `1.5px solid ${systemSettings.modalBorderColor || "#894444"}`,
            borderRadius: 12,
            boxShadow: `0 8px 40px ${systemSettings.modalBorderColor || "#894444"}33`,
            // Custom attendance modals use Box/Typography instead of DialogTitle; inherit Poppins here so body + native buttons match the app.
            fontFamily: "Poppins, sans-serif",
          },
        },
      },

      MuiDialogTitle: {
        styleOverrides: {
          root: {
            backgroundColor: systemSettings.modalHeaderColor || "#6d2323",
            color: systemSettings.modalHeaderTextColor || "#FFFFFF",
            fontWeight: 700,
            fontFamily: "Poppins, sans-serif",
          },
        },
      },

      MuiDialogContent: {
        styleOverrides: {
          root: {
            backgroundColor: systemSettings.modalBackgroundColor || "#FFFFFF",
            color: systemSettings.modalBodyTextColor || "#333333",
          },
        },
      },

      MuiDialogContentText: {
        styleOverrides: {
          root: {
            color: systemSettings.modalBodyTextColor || "#333333",
          },
        },
      },

      MuiDialogActions: {
        styleOverrides: {
          root: {
            backgroundColor: systemSettings.modalBackgroundColor || "#FFFFFF",
            borderTop: `1px solid ${systemSettings.modalBorderColor || "#894444"}22`,
            padding: "12px 24px",
          },
        },
      },
    },
  });

  const [idleWarningOpen, setIdleWarningOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [sessionExpired, setSessionExpired] = useState(false);
  const [mailCopied, setMailCopied] = useState(false);
  const [loginIntroUp, setLoginIntroUp] = useState(true); // the glass intro on the login page
  useEffect(() => {
    const h = (e) => setLoginIntroUp(!!e.detail);
    window.addEventListener("hris-intro", h);
    return () => window.removeEventListener("hris-intro", h);
  }, []);
  const [timeLeft, setTimeLeft] = useState(0);

  const idleTimeoutRef = useRef(null);
  const logoutTimeoutRef = useRef(null);
  // Mirrors idleWarningOpen so window listeners (stale closures) can read it.
  const idleWarningOpenRef = useRef(false);
  const logoutDeadlineRef = useRef(null);

  // "Ask again after idle" from Admin Security > Password rules: minutes of inactivity before the
  // "I'm still here" prompt. Whoever doesn't answer it within COUNTDOWN_SECONDS is signed out.
  const [idleMinutes, setIdleMinutes] = useState(15);
  const IDLE_WARNING_TIME = idleMinutes * 60 * 1000;
  const COUNTDOWN_SECONDS = 10 * 60;
  const AUTO_LOGOUT_TIME = IDLE_WARNING_TIME + COUNTDOWN_SECONDS * 1000;

  useEffect(() => {
    if (!localStorage.getItem("token")) return undefined;
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/system-settings/confidential_password_policy`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.setting_value) return;
        const n = parseInt(JSON.parse(d.setting_value).idleMinutes, 10);
        if (Number.isFinite(n) && n >= 1 && n <= 240) setIdleMinutes(n);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [location.pathname]);

  const isAuthenticatedPage = ![
    "/",
    "/login",
    "/register",
    "/forgot-password",
  ].includes(location.pathname);

  const setIdleWarning = (open) => {
    idleWarningOpenRef.current = open;
    if (!open) logoutDeadlineRef.current = null;
    setIdleWarningOpen(open);
  };

  const clearTimers = () => {
    if (idleTimeoutRef.current) clearTimeout(idleTimeoutRef.current);
    if (logoutTimeoutRef.current) clearTimeout(logoutTimeoutRef.current);
    idleTimeoutRef.current = null;
    logoutTimeoutRef.current = null;
  };

  const resetIdleTimer = () => {
    if (!isAuthenticatedPage) return;
    // Once the warning is up, only "I'm still here" may extend the session.
    if (idleWarningOpenRef.current) return;
    clearTimers();
    idleTimeoutRef.current = setTimeout(() => {
      logoutDeadlineRef.current = Date.now() + COUNTDOWN_SECONDS * 1000;
      setIdleWarning(true);
      logoutTimeoutRef.current = setTimeout(() => {
        handleAutoLogout();
      }, AUTO_LOGOUT_TIME - IDLE_WARNING_TIME);
    }, IDLE_WARNING_TIME);
  };

  const handleLogout = () => {
    recordServerLogout("manual");
    localStorage.removeItem("token");
    sessionStorage.removeItem("token");
    setIdleWarning(false);
    setSessionExpired(false);
    clearTimers();
    navigate("/");
  };

  const handleAutoLogout = () => {
    setIdleWarning(false);
    recordServerLogout("idle-timeout");
    localStorage.removeItem("token");
    sessionStorage.removeItem("token");
    clearTimers();
    setSessionExpired(true);
  };

  const handleSessionExpiredClose = () => {
    setSessionExpired(false);
    navigate("/");
  };

  useEffect(() => {
    const clockInterval = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(clockInterval);
  }, []);

  useEffect(() => {
    let interval;
    if (idleWarningOpen) {
      // Count down against a fixed deadline so background-tab throttling
      // can't drift it, and log out as soon as it hits 0.
      const tick = () => {
        const deadline =
          logoutDeadlineRef.current ?? Date.now() + COUNTDOWN_SECONDS * 1000;
        const remaining = Math.max(
          0,
          Math.ceil((deadline - Date.now()) / 1000),
        );
        setTimeLeft(remaining);
        if (remaining === 0) {
          clearInterval(interval);
          handleAutoLogout();
        }
      };
      tick();
      interval = setInterval(tick, 1000);
    } else {
      setTimeLeft(0);
    }
    return () => clearInterval(interval);
  }, [idleWarningOpen]);

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  };

  useEffect(() => {
    if (!isAuthenticatedPage) {
      setIdleWarning(false);
      clearTimers();
      return;
    }
    const events = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
    ];
    events.forEach((event) => {
      window.addEventListener(event, resetIdleTimer);
    });
    resetIdleTimer();
    return () => {
      events.forEach((event) => {
        window.removeEventListener(event, resetIdleTimer);
      });
      clearTimers();
    };
  }, [location.pathname, idleMinutes]);

  return (
    <ThemeProvider theme={dynamicTheme}>
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          minHeight: "10vh",
          overflow: "hidden",
        }}
      >
        <AppBar
          position="fixed"
          sx={{
            zIndex: 1201,
            bgcolor: systemSettings.secondaryColor,
            height: "62px",
            overflow: "hidden",
          }}
        >
          <Toolbar sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            {/* LEFT: Logo + System Name */}
            <Box sx={{ display: "flex", alignItems: "center" }}>
              <Box
                sx={{
                  width: 46,
                  height: 46,
                  marginRight: "10px",
                  marginLeft: "-15px",
                  borderRadius: "50%",
                  border: "1px solid white",
                  overflow: "hidden",
                  flexShrink: 0,
                  bgcolor: "rgba(255,255,255,0.15)",
                }}
              >
                {systemSettings.institutionLogo && (
                  <img
                    src={systemSettings.institutionLogo}
                    alt="Institution Logo"
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      display: "block",
                      imageRendering: "auto",
                    }}
                  />
                )}
              </Box>
              <Box>
                <Typography
                  variant="body2"
                  noWrap
                  sx={{
                    lineHeight: 1.2,
                    color: systemSettings.textColor,
                    marginTop: "8px",
                  }}
                >
                  {systemSettings.institutionName}
                </Typography>
                <Typography
                  variant="subtitle1"
                  noWrap
                  sx={{
                    color: systemSettings.textColor,
                    fontWeight: "bold",
                    marginTop: "-5px",
                  }}
                >
                  {systemSettings.systemName}
                </Typography>
              </Box>
            </Box>

            {/* RIGHT: Live Clock */}
            {isAuthenticatedPage && (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  bgcolor: "rgba(255,255,255,0.1)",
                  border: "1px solid rgba(255,255,255,0.2)",
                  borderRadius: "8px",
                  px: 2,
                  py: 0.5,
                }}
              >
                <AccessTime sx={{ fontSize: 18, color: systemSettings.textColor, opacity: 0.85 }} />
                <Box>
                  <Typography
                    sx={{
                      fontWeight: "bold",
                      fontFamily: "monospace",
                      fontSize: "1rem",
                      letterSpacing: 1.5,
                      color: systemSettings.textColor,
                      lineHeight: 1.2,
                    }}
                  >
                    {currentTime.toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: "0.65rem",
                      color: systemSettings.textColor,
                      opacity: 0.75,
                      letterSpacing: 0.5,
                      lineHeight: 1,
                    }}
                  >
                    {currentTime.toLocaleDateString([], {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </Typography>
                </Box>
              </Box>
            )}
          </Toolbar>
        </AppBar>

        {!["/", "/login", "/register", "/forgot-password"].includes(
          location.pathname,
        ) && (
          <Sidebar
            open={open}
            handleClick={handleClick}
            open2={open2}
            handleClickAttendance={handleClickAttendance}
            open3={open3}
            handleClickPayroll={handleClickPayroll}
            open4={open4}
            handleClickForms={handleClickForms}
            open5={open5}
            handleClickPDSFiles={handleClickPDSFiles}
            onDrawerStateChange={handleDrawerStateChange}
            systemSettings={systemSettings}
          />
        )}

        <Box
          component="main"
          onClick={handleMainContentClick}
          sx={{
            flexGrow: 1,
            bgcolor: "transparent",
            p: { xs: 1, sm: 1, md: 5 },
            marginLeft: drawerOpen ? `${drawerWidth}px` : `${collapsedWidth}px`,
            transition: "margin-left 0.3s ease",
            fontFamily: "Poppins, sans-serif",
            minHeight: "fit-content",
            "& .MuiPaper-root": { borderColor: systemSettings.primaryColor },
            "& .MuiButton-contained": {
              backgroundColor: systemSettings.primaryColor,
              "&:hover": { backgroundColor: systemSettings.hoverColor },
            },
            "& .MuiTableHead-root": {
              "& .MuiTableCell-head": {
                backgroundColor: systemSettings.primaryColor,
                color: systemSettings.textColor,
                fontWeight: "bold",
              },
            },
          }}
        >
          <Toolbar />
          <Routes>
            <Route path="/register" element={<Register />} />
            <Route
              path="/bulk-register"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <BulkRegister />
                </ProtectedRoute>
              }
            />
            <Route
              path="/registration"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <Registration />
                </ProtectedRoute>
              }
            />
            <Route path="/" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route
              path="/reset-password"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <ResetPassword />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin-content"
              element={
                <ProtectedRoute allowedRoles={["administrator", "superadmin", "technical"]}>
                  <Settings scope="admin" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <Settings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/home"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "administrator",
                    "superadmin",
                    "staff",
                    "technical",
                  ]}
                >
                  <Home />
                </ProtectedRoute>
              }
            />
            <Route
              path="/children"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <Children />
                </ProtectedRoute>
              }
            />
            <Route
              path="/voluntarywork"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <VoluntaryWork />
                </ProtectedRoute>
              }
            />
            <Route
              path="/learningdev"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <LearningAndDevelopment />
                </ProtectedRoute>
              }
            />
            <Route
              path="/eligibility"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <Eligibility />
                </ProtectedRoute>
              }
            />
            <Route
              path="/college"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <College />
                </ProtectedRoute>
              }
            />
            <Route
              path="/graduate"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <GraduateTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="/vocational"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <Vocational />
                </ProtectedRoute>
              }
            />
            <Route
              path="/workexperience"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <WorkExperience />
                </ProtectedRoute>
              }
            />
            <Route
              path="/personalinfo"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <PersonalTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="/other-information"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <OtherSkills />
                </ProtectedRoute>
              }
            />
            <Route
              path="/my-attendance"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <MyAttendance />
                </ProtectedRoute>
              }
            />
            
            <Route
              path="/view_attendance"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <ViewAttendanceRecord />
                </ProtectedRoute>
              }
            />
            <Route
              path="/facial_device"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <FacialRecognitionDevice />
                </ProtectedRoute>
              }
            />
            <Route
              path="/search_attendance"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <AttendanceModification />
                </ProtectedRoute>
              }
            />
            <Route
              path="/attendance-user-state"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "administrator",
                    "superadmin",
                    "staff",
                    "technical",
                  ]}
                >
                  <AttendanceUserState />
                </ProtectedRoute>
              }
            />
            <Route
              path="/daily_time_record"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <DailyTimeRecord />
                </ProtectedRoute>
              }
            />
            <Route
              path="/daily_time_record_honorarium"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <DailyTimeRecordHonorarium />
                </ProtectedRoute>
              }
            />
            <Route
              path="/daily_time_record_service_credits"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <DailyTimeRecordServiceCredits />
                </ProtectedRoute>
              }
            />
            <Route
              path="/daily_time_record_overtime"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <DailyTimeRecordOvertime />
                </ProtectedRoute>
              }
            />
            <Route
              path="/daily_time_record_faculty"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <DailyTimeRecordFaculty />
                </ProtectedRoute>
              }
            />
            <Route
              path="/daily_time_record_editor"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <DailyTimeRecordEditor />
                </ProtectedRoute>
              }
            />
            <Route
              path="/attendance_form"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <AttendanceForm />
                </ProtectedRoute>
              }
            />
            <Route
              path="/attendance_module"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <AttendanceModule />
                </ProtectedRoute>
              }
            />
            <Route
              path="/attendance_module_faculty"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <AttendanceModuleFaculty />
                </ProtectedRoute>
              }
            />
            <Route
              path="/attendance_module_faculty_40hrs"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <AttendanceModuleFaculty40 />
                </ProtectedRoute>
              }
            />
            <Route
              path="/attendance_summary"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <OverallAttendancePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/official_time"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <OfficialTimeForm />
                </ProtectedRoute>
              }
            />
            <Route
              path="/official_time_supervisor"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical", "staff"]}
                >
                  <OfficialTimeFormSupervisor />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pds-templates"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "superadmin",
                    "technical",
                  ]}
                >
                  <PDSTemplates />
                </ProtectedRoute>
              }
            />
            <Route
              path="/file201"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <File201Admin />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pds1"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <PDS1 />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pds2"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <PDS2 />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pds3"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <PDS3 />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pds4"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <PDS4 />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payroll-table"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <PayrollProcess />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payroll-processed"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <PayrollProcessed />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payroll-processed-jo"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <PayrollProcessedJO />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payroll-released"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <PayrollReleased />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payroll-jo"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <PayrollJO />
                </ProtectedRoute>
              }
            />
            <Route
              path="/remittance-table"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <Remittances />
                </ProtectedRoute>
              }
            />
            <Route
              path="/philhealth-table"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <PhilHealthTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="/item-table"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <ItemTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="/salary-grade"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <SalaryGradeTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="/department-table"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <DepartmentTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="/department-assignment"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <DepartmentAssignment />
                </ProtectedRoute>
              }
            />
            <Route
              path="/holiday"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <Holiday />
                </ProtectedRoute>
              }
            />
            <Route
              path="/assessment-clearance"
              element={adminPage(AssessmentClearance, 'assessment-clearance', 'You do not have permission to access Assessment Clearance forms.')}
            />
            <Route
              path="/clearance"
              element={adminPage(Clearance, 'clearance', 'You do not have permission to access Clearance forms.')}
            />
            <Route
              path="/clearance-back"
              element={adminPage(ClearanceBack, 'clearance-back', 'You do not have permission to access Clearance forms.')}
            />
            <Route
              path="/faculty-clearance"
              element={adminPage(FacultyClearance, 'faculty-clearance', 'You do not have permission to access Faculty Clearance forms.')}
            />
            <Route
              path="/faculty-clearance-70-days"
              element={adminPage(FacultyClearance70Days, 'faculty-clearance-70-days', 'You do not have permission to access Faculty Clearance forms.')}
            />
            <Route
              path="/hrms-request-forms"
              element={adminPage(HrmsRequestForms, 'hrms-request-forms', 'You do not have permission to access HRMS Request forms.')}
            />
            <Route
              path="/individual-faculty-loading"
              element={adminPage(IndividualFacultyLoading, 'individual-faculty-loading', 'You do not have permission to access Individual Faculty Loading forms.')}
            />
            <Route
              path="/in-service-training"
              element={adminPage(InServiceTraining, 'in-service-training', 'You do not have permission to access In-Service Training forms.')}
            />
            <Route
              path="/leave-card"
              element={adminPage(LeaveCard, 'leave-card', 'You do not have permission to access Leave Card forms.')}
            />
            <Route
              path="/leave-card-back"
              element={adminPage(LeaveCardBack, 'leave-card-back', 'You do not have permission to access Leave Card forms.')}
            />
            <Route
              path="/leave-form"
              element={<ProtectedRoute allowedRoles={['staff','employee','faculty','administrator','admin','superadmin','technical']}><Leave/></ProtectedRoute>}
            />
            <Route
              path="/leave-back"
              element={adminPage(LeaveBack, 'leave-back', 'You do not have permission to access Leave forms.')}
            />
            <Route
              path="/locator-slip"
              element={adminPage(LocatorSlip, 'locator-slip', 'You do not have permission to access Locator Slip forms.')}
            />
            <Route
              path="/permission-to-teach"
              element={adminPage(PermissionToTeach, 'permission-to-teach', 'You do not have permission to access Permission to Teach forms.')}
            />
            <Route
              path="/request-for-id"
              element={adminPage(RequestForID, 'request-for-id', 'You do not have permission to access Request for ID forms.')}
            />
            <Route
              path="/saln-front"
              element={adminPage(SalnFront, 'saln-front', 'You do not have permission to access SALN forms.')}
            />
            <Route
              path="/saln-back"
              element={adminPage(SalnBack, 'saln-back', 'You do not have permission to access SALN forms.')}
            />
            <Route
              path="/scholarship-agreement"
              element={adminPage(ScholarshipAgreement, 'scholarship-agreement', 'You do not have permission to access Scholarship Agreement forms.')}
            />
            <Route
              path="/subject"
              element={adminPage(SubjectStillToBeTaken, 'subject', 'You do not have permission to access Subject forms.')}
            />
            <Route
              path="/profile"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <Profile />
                </ProtectedRoute>
              }
            />
            <Route
              path="/announcement"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <AnnouncementForm />
                </ProtectedRoute>
              }
            />
            <Route
              path="/payslip"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <Payslip />
                </ProtectedRoute>
              }
            />
            <Route
              path="/distribution-payslip"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <PayslipDistribution />
                </ProtectedRoute>
              }
            />
            <Route
              path="/loading-overlay"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <LoadingOverlay />
                </ProtectedRoute>
              }
            />
            <Route
              path="/successful-overlay"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <SuccessfulOverlay />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin-home"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "staff",
                    "administrator",
                    "superadmin",
                    "technical",
                  ]}
                >
                  <AdminHome />
                </ProtectedRoute>
              }
            />
            <Route
              path="/employee-category"
              element={adminPage(EmploymentCategoryManagement, 'employee-category', 'You do not have permission to access Employee Category.')}
            />
            <Route
              path="/leave-table"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <LeaveTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="/leave-request"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <LeaveRequest />
                </ProtectedRoute>
              }
            />
            <Route
              path="/absences-report"
              element={adminPage(AbsencesReport, 'absences-report', 'You do not have permission to access Absences Report.')}
            />
            <Route
              path="/attendance-adjustment-reports"
              element={adminPage(AttendanceAdjustmentReports, 'attendance-adjustment-reports', 'You do not have permission to access Attendance Adjustment Reports.')}
            />
              
            <Route
              path="/leave-request-user"
              element={
                <ProtectedRoute
                  allowedRoles={[
                    "administrator",
                    "superadmin",
                    "technical",
                    "staff",
                  ]}
                >
                  <LeaveRequestUser />
                </ProtectedRoute>
              }
            />
            <Route
              path="/leave-assignment"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <LeaveAssignment />
                </ProtectedRoute>
              }
            />
            <Route
              path="/leave-commutation"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <LeaveCommutation />
                </ProtectedRoute>
              }
            />
            <Route
              path="/service-credits"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <ServiceCredits />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cto"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <CompensatoryTimeOff />
                </ProtectedRoute>
              }
            />
            <Route
              path="/assignment-management"
              element={adminPage(AssignmentManagement, 'assignment-management', 'You do not have permission to access Assignment Management.')}
            />
            <Route
              path="/earnings-management"
              element={adminPage(EarningsManagement, 'earnings-management', 'You do not have permission to access Earnings Management.')}
            />
            <Route path="/staff-development-orders" element={<ProtectedRoute allowedRoles={["staff","employee","faculty","administrator","admin","superadmin","technical"]}><StaffDevelopmentReview /></ProtectedRoute>} />
            <Route path="/organization-units" element={<ProtectedRoute allowedRoles={["staff","employee","faculty","administrator","admin","superadmin","technical"]}><OrganizationUnits /></ProtectedRoute>} />
            <Route
              path="/supervisor-assignment"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical"]}
                >
                  <SupervisorAssignment />
                </ProtectedRoute>
              }
            />
            <Route
              path="/leave-request-supervisor"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical", "staff"]}
                >
                  <LeaveRequestSupervisor />
                </ProtectedRoute>
              }
            />
            <Route
              path="/daily-time-record-supervisor"
              element={
                <ProtectedRoute
                  allowedRoles={["administrator", "superadmin", "technical", "staff"]}
                >
                  {/* Same page as Daily Time Record, scoped to the supervisor's departments */}
                  <DailyTimeRecordFaculty
                    variant="supervisor"
                    pageAccessIdentifier="daily-time-record-supervisor"
                    accessDeniedMessage="You do not have permission to access Supervisor Daily Time Record. You must be assigned as a supervisor in Supervisor Assignment."
                    accessDeniedReturnPath="/home"
                  />
                </ProtectedRoute>
              }
            />
            <Route
              path="/users-list"
              element={superTechPage(UsersList, 'users-list', 'You do not have permission to access User Management.')}
            />
            <Route path="/facial-attendance" element={
              <ProtectedRoute allowedRoles={['administrator', 'superadmin', 'technical', 'staff']}>
                <FacialAttendanceAdmin />
              </ProtectedRoute>
            } />
            <Route
              path="/pages-list"
              element={technicalPage(PagesList, 'pages-list', 'You do not have permission to access Page Management.')}
            />
            <Route
              path="/audit-logs"
              element={adminPage(AuditLogs, 'audit-logs', 'You do not have permission to access Audit Logs.')}
            />
            <Route
              path="/admin-action-trail"
              element={adminPage(AdminActionTrail, 'admin-action-trail', 'You do not have permission to access Admin Action Trail.')}
            />
            <Route
              path="/online-users"
              element={superTechPage(OnlineUsers, 'online-users', 'You do not have permission to access Online Users.')}
            />
            <Route
              path="/reports"
              element={adminPage(Reports, 'reports', 'You do not have permission to access Reports.')}
            />
            <Route
              path="/employee-reports"
              element={allUserPage(EmployeeReports, 'employee-reports', 'You do not have permission to access Employee Reports.')}
            />
            <Route
              path="/system-settings"
              element={technicalPage(SystemSetting, 'system-settings', 'You do not have permission to access System Settings.')}
            />
            <Route
              path="/payroll-formulas"
              element={superTechPage(PayrollFormulas, 'payroll-formulas', 'You do not have permission to access Payroll Formulas.')}
            />
            <Route
              path="/mobile-access"
              element={technicalPage(MobileAccess, 'mobile-access', 'Only the technical team can open Mobile Configuration.')}
            />
            <Route
              path="/admin-security"
              element={adminPage(AdminSecurity, 'admin-security', 'You do not have permission to access Admin Security.')}
            />
            <Route
              path="/working-hours"
              element={
                <ProtectedRoute allowedRoles={ADMIN_ROUTE_ROLES}>
                  <WorkingHoursConverter />
                </ProtectedRoute>
              }
            />
            <Route path="/under-construction" element={<UnderConstruction />} />
            <Route path="/access-denied" element={<AccessDenied />} />
          </Routes>
        </Box>

        {/* ── IDLE WARNING DIALOG ─────────────────────────────────────────────── */}
        <Dialog
          open={idleWarningOpen && isAuthenticatedPage}
          PaperProps={{
            sx: {
              borderRadius: "20px",
              overflow: "visible",
              background: "#FFFDF8",
              border: "1px solid rgba(128,0,32,0.1)",
              boxShadow:
                "0 30px 70px rgba(128,0,32,0.22), 0 4px 14px rgba(0,0,0,0.12)",
              maxWidth: 380,
              width: "100%",
            },
          }}
        >
          {/* Floating badge, half in / half out of the card */}
          <Box
            sx={{
              position: "absolute",
              top: -30,
              left: "50%",
              transform: "translateX(-50%)",
              width: 60,
              height: 60,
              borderRadius: "50%",
              background: "linear-gradient(145deg, #a3132f, #6d001c)",
              border: "4px solid #FFFDF8",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 10px 22px rgba(128,0,32,0.4)",
              zIndex: 2,
            }}
          >
            <AccessTime sx={{ color: "#fff", fontSize: 26 }} />
          </Box>

          <DialogContent
            sx={{
              background: "transparent",
              pt: 6,
              pb: 1,
              px: 3.5,
              textAlign: "center",
              fontFamily: "Poppins, sans-serif",
            }}
          >
            <Typography
              sx={{
                fontSize: "0.62rem",
                fontWeight: 700,
                letterSpacing: "0.24em",
                color: "#a3132f",
                textTransform: "uppercase",
                mb: 0.6,
              }}
            >
              Security Notice
            </Typography>
            <Typography
              sx={{
                fontSize: "1.2rem",
                fontWeight: 800,
                color: "#3a0000",
                lineHeight: 1.25,
                mb: 1,
              }}
            >
              Still there?
            </Typography>
            <Typography
              sx={{
                color: "rgba(58,0,0,0.55)",
                fontSize: "0.82rem",
                lineHeight: 1.6,
                mb: 3,
                maxWidth: 280,
                mx: "auto",
              }}
            >
              We haven't seen any activity in a while. You'll be signed out
              automatically when the timer below runs out.
            </Typography>

            {/* Time remaining */}
            <Box sx={{ mb: 3.5 }}>
              <Typography
                sx={{
                  fontSize: "2.6rem",
                  fontWeight: 800,
                  color: "#a3132f",
                  fontFamily: "monospace",
                  letterSpacing: "1px",
                  lineHeight: 1,
                }}
              >
                {formatTime(timeLeft)}
              </Typography>
              <Typography
                sx={{
                  fontSize: "0.62rem",
                  color: "rgba(58,0,0,0.4)",
                  letterSpacing: "0.14em",
                  textTransform: "uppercase",
                  fontWeight: 600,
                  mt: 0.5,
                }}
              >
                Remaining
              </Typography>
            </Box>
          </DialogContent>

          <DialogActions
            sx={{
              background: "transparent",
              px: 3.5,
              pb: 3.5,
              pt: 0,
              flexDirection: "column",
              gap: 1,
              borderTop: "none",
            }}
          >
            <Box
              component="button"
              onClick={() => {
                setIdleWarning(false);
                resetIdleTimer();
              }}
              sx={{
                width: "100%",
                height: 48,
                background: "#a3132f",
                border: "none",
                borderRadius: "12px",
                color: "#fff",
                fontSize: "0.86rem",
                fontWeight: 700,
                cursor: "pointer",
                fontFamily: "Poppins, sans-serif",
                boxShadow: "0 8px 18px rgba(163,19,47,0.35)",
                transition: "all 0.2s",
                "&:hover": {
                  background: "#8a0f27",
                  boxShadow: "0 10px 22px rgba(163,19,47,0.45)",
                },
              }}
            >
              I'm still here
            </Box>
            <Box
              component="button"
              onClick={handleLogout}
              sx={{
                width: "100%",
                height: 40,
                background: "transparent",
                border: "none",
                color: "rgba(58,0,0,0.5)",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: "pointer",
                fontFamily: "Poppins, sans-serif",
                textDecoration: "underline",
                textUnderlineOffset: "3px",
                transition: "color 0.2s",
                "&:hover": { color: "#a3132f" },
              }}
            >
              Log out now instead
            </Box>
          </DialogActions>
        </Dialog>

        {/* ── SESSION EXPIRED DIALOG ──────────────────────────────────────────── */}
        <Dialog
          open={sessionExpired}
          PaperProps={{
            sx: {
              borderRadius: "20px",
              overflow: "visible",
              background: "#FFFDF8",
              border: "1px solid rgba(128,0,32,0.1)",
              boxShadow:
                "0 30px 70px rgba(128,0,32,0.22), 0 4px 14px rgba(0,0,0,0.12)",
              maxWidth: 400,
              width: "100%",
            },
          }}
        >
          {/* Floating badge */}
          <Box
            sx={{
              position: "absolute",
              top: -32,
              left: "50%",
              transform: "translateX(-50%)",
              width: 64,
              height: 64,
              borderRadius: "50%",
              background: "linear-gradient(145deg, #a3132f, #6d001c)",
              border: "4px solid #FFFDF8",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: "0 10px 22px rgba(128,0,32,0.4)",
              zIndex: 2,
            }}
          >
            <Lock sx={{ color: "#fff", fontSize: 28 }} />
          </Box>

          {/* thin accent strip along the top edge of the card */}
          <Box
            sx={{
              height: 5,
              width: "100%",
              background:
                "repeating-linear-gradient(90deg, #a3132f 0 10px, transparent 10px 16px)",
              opacity: 0.5,
            }}
          />

          <DialogContent
            sx={{
              background: "transparent",
              pt: 5,
              pb: 1,
              px: 4,
              textAlign: "center",
              fontFamily: "Poppins, sans-serif",
            }}
          >
            <Typography
              sx={{
                fontSize: "0.62rem",
                fontWeight: 700,
                letterSpacing: "0.24em",
                color: "#a3132f",
                textTransform: "uppercase",
                mb: 0.6,
              }}
            >
              Authentication
            </Typography>
            <Typography
              sx={{
                fontSize: "1.3rem",
                fontWeight: 800,
                color: "#3a0000",
                lineHeight: 1.25,
                mb: 1.5,
              }}
            >
              Your session has ended
            </Typography>
            <Typography
              sx={{
                color: "rgba(58,0,0,0.55)",
                fontSize: "0.85rem",
                lineHeight: 1.7,
                mb: 3,
              }}
            >
              You were signed out after a period of inactivity, to keep your
              account secure. Sign back in to pick up where you left off.
            </Typography>
          </DialogContent>

          <DialogActions
            sx={{
              background: "transparent",
              px: 4,
              pb: 4,
              pt: 0,
              borderTop: "none",
            }}
          >
            <Box
              component="button"
              onClick={handleSessionExpiredClose}
              sx={{
                width: "100%",
                height: 50,
                background: "#a3132f",
                border: "none",
                borderRadius: "12px",
                color: "#fff",
                fontSize: "0.88rem",
                fontWeight: 700,
                cursor: "pointer",
                fontFamily: "Poppins, sans-serif",
                letterSpacing: "0.02em",
                boxShadow: "0 8px 18px rgba(163,19,47,0.35)",
                transition: "all 0.2s",
                "&:hover": {
                  background: "#8a0f27",
                  boxShadow: "0 10px 22px rgba(163,19,47,0.45)",
                },
              }}
            >
              Back to Sign In
            </Box>
          </DialogActions>
        </Dialog>
      </Box>

      {location.pathname !== "/leave-back" && (
        <Box
          component="footer"
          sx={{
            position: "fixed",
            bottom: 0,
            left: 0,
            width: "100%",
            zIndex: (theme) => theme.zIndex.drawer + 1,
            bgcolor: systemSettings.secondaryColor,
            color: systemSettings.textColor,
            fontFamily: "Poppins, sans-serif",
            px: 3,
            height: "52px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 3,
            boxSizing: "border-box",
          }}
        >

          <Box title={richTextToPlain(systemSettings.footerText)} sx={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", maxWidth: "calc(100% - 760px)", textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontSize: "0.72rem", fontWeight: 400, opacity: 0.92 }}>
            <RichTextView value={systemSettings.footerText} accent="#fff" sx={{ fontSize: "inherit", fontWeight: "inherit", color: "inherit", lineHeight: "inherit", whiteSpace: "nowrap" }} />
          </Box>

          <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
            {(location.pathname !== "/" || !loginIntroUp) && (
              <>
                <Box sx={{ display: "flex", alignItems: "center", gap: 2.25, whiteSpace: "nowrap", flexShrink: 0 }}>
                  {[["About us", "about"], ["Policies", "policy"], ["FAQs", "faqs"]].map(([label, key]) => (
                    <Box
                      key={key}
                      component="button"
                      onClick={() => {
                        if (location.pathname === "/") window.dispatchEvent(new CustomEvent("hris-login-info", { detail: key === "faqs" ? "faq" : key }));
                        else navigate("/settings", { state: { section: key } });
                      }}
                      sx={{ background: "none", border: 0, p: 0, color: "inherit", fontFamily: "Poppins, sans-serif", fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", "&:hover": { textDecoration: "underline" } }}
                    >
                      {label}
                    </Box>
                  ))}
                </Box>
                <Box sx={{ width: "1px", height: 20, bgcolor: "rgba(255,255,255,0.35)", flexShrink: 0 }} />
              </>
            )}
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <IconButton
              onClick={() => {
                navigate("/settings", { state: { section: "contact" } });
              }}
              size="small"
              title="Contact Us"
              sx={{ width: 28, height: 28, flexShrink: 0, border: "1px solid rgba(255,255,255,0.55)", color: "inherit", "&:hover": { bgcolor: "rgba(255,255,255,0.12)" } }}
            >
              <ContactSupport sx={{ fontSize: 18 }} />
            </IconButton>
            <IconButton
              onClick={() => {
                const to = systemSettings.adminEmail || "hrinformationsystemhris@gmail.com";
                // Gmail only pre-fills the full-page compose; the popup ignores the address, so copy it for pasting
                try { navigator.clipboard?.writeText(to); setMailCopied(true); } catch { /* clipboard blocked: the popup still opens */ }
                window.open("https://mail.google.com/mail/u/0/#inbox?compose=new", "_blank", "noopener,noreferrer");
              }}
              size="small"
              title="Email Admin"
              sx={{ width: 28, height: 28, flexShrink: 0, border: "1px solid rgba(255,255,255,0.55)", color: "inherit", "&:hover": { bgcolor: "rgba(255,255,255,0.12)" } }}
            >
              <Email sx={{ fontSize: 18 }} />
            </IconButton>
            </Box>
          </Box>
        </Box>
      )}
      <Snackbar
        open={forceNotice}
        autoHideDuration={6000}
        anchorOrigin={{ vertical: "top", horizontal: "center" }}
        onClose={(e, r) => { if (r !== "clickaway") setForceNotice(false); }}
      >
        <Alert severity="warning" variant="filled" onClose={() => setForceNotice(false)}>
          Change your password first. You can use the rest of the system once it is updated.
        </Alert>
      </Snackbar>
      <Snackbar open={mailCopied} autoHideDuration={4000} onClose={(e, r) => { if (r !== "clickaway") setMailCopied(false); }}>
        <Alert severity="info" variant="filled" onClose={() => setMailCopied(false)}>Admin email copied. Paste it in the To field.</Alert>
      </Snackbar>
    </ThemeProvider>
  );
}

export default function WrappedApp() {
  return (
    <SystemSettingsProvider>
      <SocketProvider>
        <Router>
          <App />
        </Router>
      </SocketProvider>
    </SystemSettingsProvider>
  );
}
