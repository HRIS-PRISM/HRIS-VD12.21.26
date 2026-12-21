import API_BASE_URL from "../apiConfig";
import React, { useState, useEffect, useMemo } from "react";
import axios from "axios";
import { useNavigate, useLocation } from "react-router-dom";
import { getUserInfo } from "../utils/auth";
import CredentialEmailSender from "./CredentialEmailSender";
import {
  Alert,
  TextField,
  Button,
  Box,
  Typography,
  InputAdornment,
  Card,
  Switch,
  Select,
  MenuItem,
  alpha,
  styled,
  CircularProgress,
  Fade,
} from "@mui/material";
import {
  Security as SecurityOutlined,
  Visibility,
  VisibilityOff,
  ShieldOutlined,
  AdminPanelSettings,
  LockOutlined,
  VpnKey,
  CheckCircle,
  CheckCircleOutline,
  RadioButtonUnchecked,
  Cancel as CancelIcon,
  Pause,
  PlayArrow,
  Casino,
  ListAlt,
} from "@mui/icons-material";
import { useSystemSettings } from "../contexts/SystemSettingsContext";

// ─── Theme tokens ─────────────────────────────────────────────────────────────
const T = {
  accent:       "#6d2323",
  accentDark:   "#5a1d1d",
  accentMid:    "#8B4545",
  accentFaint:  "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  text:         "#1a1a1a",
  muted:        "#6b6b6b",
  faint:        "#a0a0a0",
  surface:      "#ffffff",
  divider:      "rgba(0,0,0,0.08)",
  green:        "#2E7D32",
  greenBg:      "rgba(46,125,50,0.08)",
  greenBorder:  "rgba(46,125,50,0.22)",
};

const POLICY_KEY  = "confidential_password_policy";
const ACTIONS_KEY = "confidential_password_actions";

const DEFAULT_POLICY = {
  minLength: 8,
  upperLower: true,
  requireNumber: true,
  requireSymbol: true,
  blockCommon: true,
  preventReuse: 5,
  requireCurrent: true,
  lockAttempts: 5,
  lockMinutes: 15,
  idleMinutes: 15,
};

const DEFAULT_ACTIONS = { exportPayroll: true, editSalary: true, changeRoles: false };

const POLICY_LABELS = {
  minLength: "Minimum length",
  upperLower: "Upper and lower case",
  requireNumber: "Require a number",
  requireSymbol: "Require a symbol",
  blockCommon: "Block common passwords",
  preventReuse: "Prevent reuse",
  requireCurrent: "Ask for current password",
  lockAttempts: "Lock after wrong attempts",
  lockMinutes: "Lock duration",
  idleMinutes: "Ask again after idle",
};

const ACTION_LABELS = {
  exportPayroll: "Export payroll data",
  editSalary: "Edit salary rates",
  changeRoles: "Change user roles",
};

const ASKED_BEFORE_LABELS = {
  deletePayroll: "Deleting payroll records",
  viewAudit: "Viewing audit logs",
  exportPayroll: "Exporting payroll data",
  editSalary: "Editing salary rates",
  changeRoles: "Changing user roles",
};

const COMMON_PASSWORDS = [
  "password", "payroll", "admin", "123456", "qwerty", "letmein",
  "welcome", "hris", "iloveyou", "abc123", "111111",
];

const fieldList = [
  { key: "firstName",          label: "First name"          },
  { key: "lastName",           label: "Last name"           },
  { key: "email",              label: "Email address"       },
  { key: "employeeNumber",     label: "Employee number"     },
  { key: "employmentCategory", label: "Employment category" },
  { key: "password",           label: "Password"            },
  { key: "middleName",         label: "Middle name"         },
  { key: "nameExtension",      label: "Name extension"      },
  { key: "department",         label: "Department"          },
];

const FIELD_PRESETS = {
  Minimal:  ["firstName", "lastName", "email", "password"],
  Standard: ["firstName", "lastName", "email", "employeeNumber", "employmentCategory", "password"],
  Strict:   fieldList.map(f => f.key),
};

const lengthOptions = [8, 10, 12, 14, 16].map(n => ({ value: n, label: `${n} characters` }));
const reuseOptions = [
  { value: 0,  label: "Off"     },
  { value: 3,  label: "Last 3"  },
  { value: 5,  label: "Last 5"  },
  { value: 10, label: "Last 10" },
];
const attemptOptions = [3, 5, 10].map(n => ({ value: n, label: `${n} attempts` }));
const lockOptions = [3, 5, 15, 30, 60].map(n => ({ value: n, label: `${n} minutes` }));
const idleOptions = [5, 15, 30, 60].map(n => ({ value: n, label: `${n} minutes` }));

// ─── Helpers ──────────────────────────────────────────────────────────────────
const getToken = () => localStorage.getItem("token") || sessionStorage.getItem("token");

const formatStamp = (d) => {
  const day = d.toLocaleDateString("en-US", { month: "short", day: "2-digit" });
  const time = d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
  return `${day} ${time}`;
};

const formatLongDate = (d) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const generatePassword = (policy) => {
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const symbols = "!@#$%^&*?";
  const all = lower + upper + digits + symbols;
  const len = Math.max(16, policy.minLength);
  const rand = (n) => {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return buf[0] % n;
  };
  const pick = (set) => set[rand(set.length)];
  const chars = [pick(lower), pick(upper), pick(digits), pick(symbols)];
  while (chars.length < len) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
};

// ─── Styled primitives ────────────────────────────────────────────────────────
const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: "0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)",
  border: "0.5px solid rgba(0,0,0,0.09)",
  overflow: "hidden",
  background: "#fff",
});

const FieldInput = styled(TextField)({
  "& .MuiOutlinedInput-root": {
    borderRadius: 8,
    fontSize: "0.875rem",
    backgroundColor: "#fff",
    "& fieldset":             { borderColor: T.accentBorder },
    "&:hover fieldset":       { borderColor: T.accent },
    "&.Mui-focused fieldset": { borderColor: T.accent, borderWidth: 1.5 },
  },
  "& .MuiOutlinedInput-input": { paddingTop: 11, paddingBottom: 11 },
});

const AccentButton = styled(Button)({
  borderRadius: 8,
  textTransform: "none",
  fontWeight: 600,
  fontSize: "0.875rem",
  letterSpacing: "0.01em",
  transition: "all 0.18s ease",
  "&:hover":  { transform: "translateY(-1px)" },
  "&:active": { transform: "translateY(0)" },
});

// ─── Shared sub-components ────────────────────────────────────────────────────
const PanelHeader = ({ icon: Icon, title, right }) => (
  <Box sx={{
    px: 2.5, py: 1.25,
    borderBottom: `1px solid ${T.divider}`,
    display: "flex", alignItems: "center", gap: 1.25,
    bgcolor: T.accentFaint, minHeight: 44,
  }}>
    <Icon sx={{ fontSize: 15, color: T.muted }} />
    <Typography sx={{ fontSize: "0.82rem", fontWeight: 800, color: T.text }}>
      {title}
    </Typography>
    {right && <><Box sx={{ flex: 1 }} />{right}</>}
  </Box>
);

const PanelHint = ({ children }) => (
  <Typography sx={{ fontSize: "0.68rem", color: T.faint }}>{children}</Typography>
);

const PillSwitch = ({ checked, onChange, disabled }) => (
  <Switch
    checked={checked} onChange={onChange} disabled={disabled}
    sx={{
      width: 40, height: 24, p: 0, flexShrink: 0,
      "& .MuiSwitch-switchBase": {
        p: "3px",
        "&.Mui-checked": {
          transform: "translateX(16px)", color: "#fff",
          "& + .MuiSwitch-track": { bgcolor: T.accent, opacity: 1 },
        },
        "&.Mui-disabled + .MuiSwitch-track": { opacity: 0.5 },
      },
      "& .MuiSwitch-thumb": { width: 18, height: 18, boxShadow: "none" },
      "& .MuiSwitch-track": { borderRadius: 12, bgcolor: "#cfc8c8", opacity: 1 },
    }}
  />
);

const PolicySelect = ({ value, options, onChange, disabled, minWidth = 128 }) => (
  <Select
    size="small" value={value} disabled={disabled}
    onChange={e => onChange(e.target.value)}
    sx={{
      minWidth, fontSize: "0.75rem", fontWeight: 600, borderRadius: 2, bgcolor: "#fff",
      "& .MuiOutlinedInput-notchedOutline": { borderColor: T.accentBorder },
      "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: T.accent },
      "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: T.accent, borderWidth: 1.5 },
      "& .MuiSelect-select": { py: 0.7 },
    }}
  >
    {options.map(o => (
      <MenuItem key={o.value} value={o.value} sx={{ fontSize: "0.78rem" }}>{o.label}</MenuItem>
    ))}
  </Select>
);

const SettingRow = ({ label, description, children }) => (
  <Box sx={{
    display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1.5,
    py: 1.1, borderTop: `1px solid ${T.divider}`,
  }}>
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: "0.8rem", fontWeight: 700, color: T.text, lineHeight: 1.3 }}>{label}</Typography>
      <Typography sx={{ fontSize: "0.68rem", color: T.muted, mt: 0.2 }}>{description}</Typography>
    </Box>
    {children}
  </Box>
);

const GroupLabel = ({ children }) => (
  <Typography sx={{
    fontSize: "0.65rem", fontWeight: 800, color: T.faint,
    letterSpacing: "0.08em", textTransform: "uppercase", mb: 0.5, mt: 0.5,
  }}>
    {children}
  </Typography>
);

const HeaderChip = ({ tone, label }) => {
  const palette = {
    green:  { bg: T.greenBg,      border: T.greenBorder,  color: T.green,  dot: T.green  },
    maroon: { bg: T.accentFaint,  border: T.accentBorder, color: T.accent, dot: T.accent },
    muted:  { bg: "rgba(0,0,0,0.04)", border: T.divider,  color: T.muted,  dot: T.faint  },
  }[tone];
  return (
    <Box sx={{
      display: "inline-flex", alignItems: "center", gap: 0.75,
      px: 1.25, py: 0.45, borderRadius: "8px",
      bgcolor: palette.bg, border: `1px solid ${palette.border}`,
    }}>
      <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: palette.dot }} />
      <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: palette.color, whiteSpace: "nowrap" }}>
        {label}
      </Typography>
    </Box>
  );
};

const StatusBadge = ({ active, label }) => (
  <Box sx={{
    display: "inline-flex", alignItems: "center", gap: 0.5,
    px: 1.25, py: 0.3, borderRadius: "999px",
    bgcolor: active ? T.greenBg : T.accentFaint,
    border: `1px solid ${active ? T.greenBorder : T.accentBorder}`,
  }}>
    {active
      ? <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: T.green }} />
      : <CancelIcon sx={{ fontSize: 10, color: T.faint }} />}
    <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: active ? T.green : T.faint }}>
      {label}
    </Typography>
  </Box>
);

const InfoChip = ({ icon: Icon, label }) => (
  <Box sx={{
    display: "inline-flex", alignItems: "center", gap: 0.6,
    px: 1.25, py: 0.4, borderRadius: "999px",
    bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`,
  }}>
    <Icon sx={{ fontSize: 12, color: T.accent }} />
    <Typography sx={{ fontSize: "0.7rem", fontWeight: 600, color: T.accent }}>{label}</Typography>
  </Box>
);

const FieldLabel = ({ label, hint }) => (
  <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", mb: 0.6 }}>
    <Typography sx={{ fontSize: "0.78rem", fontWeight: 800, color: T.text }}>{label}</Typography>
    {hint && <Typography sx={{ fontSize: "0.68rem", color: T.faint }}>{hint}</Typography>}
  </Box>
);

// ─── Main component ───────────────────────────────────────────────────────────
const AdminSecurity = () => {
  const { settings: systemSettings } = useSystemSettings();
  const navigate = useNavigate();
  const location = useLocation();
  // Set by the Registration page so the admin can hop back after switching the sender off
  const returnTo = typeof location.state?.returnTo === "string" ? location.state.returnTo : null;

  const [loading,        setLoading]        = useState(false);
  const [errMessage,     setErrorMessage]   = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [userRole,       setUserRole]       = useState("");

  const [currentPassword,             setCurrentPassword]             = useState("");
  const [confidentialPassword,        setConfidentialPassword]        = useState("");
  const [confirmConfidentialPassword, setConfirmConfidentialPassword] = useState("");
  const [showConfidentialPassword,    setShowConfidentialPassword]    = useState(false);
  const [passwordExists,              setPasswordExists]              = useState(false);
  const [passwordInfo,                setPasswordInfo]                = useState(null);

  const [policy,  setPolicy]  = useState(DEFAULT_POLICY);
  const [actions, setActions] = useState(DEFAULT_ACTIONS);
  const [activity, setActivity] = useState([]);

  const [globalMFAEnabled, setGlobalMFAEnabled] = useState(true);

  const [fieldRequirements, setFieldRequirements] = useState({
    firstName: true, lastName: true, email: true,
    employeeNumber: true, employmentCategory: true, password: true,
    middleName: false, nameExtension: false, department: false,
  });

  const [slide, setSlide]   = useState(0);
  const [paused, setPaused] = useState(false);

  const isTechnicalViewer = String(userRole || "").toLowerCase() === "technical";
  const showPasswordSection = userRole === "superadmin" || userRole === "technical";
  const isSuperadminViewer = String(userRole || "").toLowerCase() === "superadmin";
  const canSeeActions = isTechnicalViewer || isSuperadminViewer;
  const isAdminViewer = ["administrator", "superadmin", "technical"].includes(String(userRole || "").toLowerCase());

  const addActivity = (text, color = T.accent) =>
    setActivity(prev => [{ at: new Date(), text, color }, ...prev].slice(0, 50));

  const putSetting = (key, valueObj) =>
    axios.put(
      `${API_BASE_URL}/api/system-settings/${key}`,
      { value: typeof valueObj === "string" ? valueObj : JSON.stringify(valueObj) },
      { headers: { Authorization: `Bearer ${getToken()}` } },
    );

  // ── Bootstrap ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const userInfo = getUserInfo();
    if (userInfo?.role) setUserRole(userInfo.role);
    if (userInfo &&
      userInfo.role !== "superadmin" &&
      userInfo.role !== "administrator" &&
      userInfo.role !== "technical"
    ) { navigate("/access-denied"); return; }

    const headers = { Authorization: `Bearer ${getToken()}` };

    axios.get(`${API_BASE_URL}/api/confidential-password/exists`, { headers })
      .then(r => { setPasswordExists(r.data.exists); setPasswordInfo(r.data.passwordInfo); })
      .catch(() => {});

    axios.get(`${API_BASE_URL}/api/system-settings/global_mfa_enabled`, { headers })
      .then(r => {
        if (r.data?.setting_value !== undefined)
          setGlobalMFAEnabled(r.data.setting_value === "true" || r.data.setting_value === true);
      })
      .catch(() => setGlobalMFAEnabled(true));

    axios.get(`${API_BASE_URL}/api/system-settings/registration_field_requirements`, { headers })
      .then(r => {
        if (r.data?.setting_value)
          try { setFieldRequirements(JSON.parse(r.data.setting_value)); } catch {}
      })
      .catch(() => {});

    axios.get(`${API_BASE_URL}/api/system-settings/${POLICY_KEY}`, { headers })
      .then(r => {
        if (r.data?.setting_value)
          try { setPolicy({ ...DEFAULT_POLICY, ...JSON.parse(r.data.setting_value) }); } catch {}
      })
      .catch(() => {});

    axios.get(`${API_BASE_URL}/api/system-settings/${ACTIONS_KEY}`, { headers })
      .then(r => {
        if (r.data?.setting_value)
          try { setActions({ ...DEFAULT_ACTIONS, ...JSON.parse(r.data.setting_value) }); } catch {}
      })
      .catch(() => {});
  }, [navigate]);

  // ── Derived values ─────────────────────────────────────────────────────────
  const safeguards = useMemo(() => {
    const list = [
      {
        on: policy.minLength >= 8,
        label: policy.minLength >= 8
          ? `Minimum ${policy.minLength} characters`
          : `Short minimum length (${policy.minLength} characters)`,
      },
      {
        on: policy.upperLower && policy.requireNumber && policy.requireSymbol,
        label: "Mixed case, numbers and symbols",
      },
      { on: policy.blockCommon,     label: "Blocks common passwords" },
      { on: policy.preventReuse > 0, label: "Prevents reusing old passwords" },
      { on: policy.requireCurrent,  label: "Current password required to change" },
    ];
    return list;
  }, [policy]);

  const safeCount = safeguards.filter(s => s.on).length;
  const safeTotal = safeguards.length;
  const protectionLabel =
    safeCount === safeTotal ? "Maximum protection"
    : safeCount >= 4 ? "Strong protection"
    : safeCount >= 2 ? "Fair protection"
    : "Weak protection";
  const protectionNote =
    safeCount === safeTotal ? "Every safeguard is on."
    : `${safeTotal - safeCount} safeguard${safeTotal - safeCount === 1 ? " is" : "s are"} off.`;

  const requiredCount = fieldList.filter(f => fieldRequirements[f.key]).length;

  const updatedAt = passwordInfo?.updated_at ? new Date(passwordInfo.updated_at) : null;
  const daysAgo = updatedAt ? Math.max(0, Math.floor((Date.now() - updatedAt.getTime()) / 86400000)) : null;

  const askedBefore = [
    "deletePayroll", "viewAudit",
    ...Object.keys(ACTION_LABELS).filter(k => actions[k]),
  ];

  const slides = [
    {
      tag: "Safeguards",
      title: `${safeCount} of ${safeTotal} safeguards are on`,
      body: safeCount === safeTotal ? "Every protection is on. Nothing to do here." : "Turn on the rest to reach maximum protection.",
    },
    {
      tag: "Lockout",
      title: `Locks after ${policy.lockAttempts} wrong attempts`,
      body: `The first lock lasts ${policy.lockMinutes} minutes and doubles each time they fail again. After ${3} locks an administrator must reset the account. A correct sign-in starts everything over.`,
    },
    {
      tag: "Idle",
      title: `Asks "I'm still here" after ${policy.idleMinutes} minutes`,
      body: "Anyone who doesn't answer the prompt is signed out.",
    },
    {
      tag: "Login code",
      title: globalMFAEnabled ? "Login code is on" : "Login code is off",
      body: globalMFAEnabled ? "Everyone gets an emailed code at sign-in." : "Accounts sign in with only a password.",
    },
    {
      tag: "Registration",
      title: `${requiredCount} of 9 fields required`,
      body: "Required fields block submission when empty.",
    },
    {
      tag: "Tip",
      title: "Use a password manager",
      body: 'Press "Generate strong password", then save it in your manager before you update.',
    },
  ];

  useEffect(() => {
    if (paused) return undefined;
    const t = setTimeout(() => setSlide(s => (s + 1) % slides.length), 6000);
    return () => clearTimeout(t);
  }, [slide, paused]);

  // ── Password checks ────────────────────────────────────────────────────────
  const pw = confidentialPassword;
  const checks = {
    length:   pw.length >= policy.minLength,
    case:     /[a-z]/.test(pw) && /[A-Z]/.test(pw),
    number:   /\d/.test(pw),
    symbol:   /[^A-Za-z0-9]/.test(pw),
    common:   pw.length > 0 && !COMMON_PASSWORDS.some(c => pw.toLowerCase().includes(c)),
    match:    pw.length > 0 && pw === confirmConfidentialPassword,
  };

  const checklist = [
    { key: "length", label: `${policy.minLength}+ characters`, met: checks.length },
    policy.requireNumber && { key: "number", label: "At least one number", met: checks.number },
    policy.blockCommon && { key: "common", label: "Not a common password", met: checks.common },
    { key: "match", label: "Both entries match", met: checks.match },
    policy.upperLower && { key: "case", label: "Upper and lower case", met: checks.case },
    policy.requireSymbol && { key: "symbol", label: "At least one symbol", met: checks.symbol },
    policy.preventReuse > 0 && {
      key: "reuse", label: `Not one of your last ${policy.preventReuse}`, met: false, serverSide: true,
    },
  ].filter(Boolean);

  const enforcedMet = checklist.filter(c => !c.serverSide).every(c => c.met);

  const strengthScore = !pw ? 0 : Math.min(4, 1
    + (pw.length >= policy.minLength ? 1 : 0)
    + (checks.case && checks.number ? 1 : 0)
    + (checks.symbol && pw.length >= 14 ? 1 : 0));
  const strengthMeta = [
    { label: "Enter a password", color: "#d8cfcf" },
    { label: "Weak",   color: "#c62828" },
    { label: "Fair",   color: "#e08a1e" },
    { label: "Good",   color: "#c9a227" },
    { label: "Strong", color: T.green },
  ][strengthScore];

  const needsCurrent = passwordExists && policy.requireCurrent;
  const canSubmit = !loading && enforcedMet && (!needsCurrent || !!currentPassword);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handlePasswordSubmit = async () => {
    if (!confidentialPassword || !confirmConfidentialPassword)
      return setErrorMessage("Please fill in all fields.");
    if (confidentialPassword !== confirmConfidentialPassword)
      return setErrorMessage("Passwords do not match!");
    if (!enforcedMet)
      return setErrorMessage("Password does not meet the password rules.");

    setLoading(true); setErrorMessage(""); setSuccessMessage("");
    try {
      const res = await axios.post(
        `${API_BASE_URL}/api/confidential-password`,
        { password: confidentialPassword, currentPassword },
        { headers: { Authorization: `Bearer ${getToken()}` } },
      );
      if (res.status === 200) {
        setSuccessMessage(passwordExists ? "Password updated successfully!" : "Password created successfully!");
        addActivity("Confidential password changed", T.green);
        setCurrentPassword(""); setConfidentialPassword(""); setConfirmConfidentialPassword("");
        setTimeout(async () => {
          setSuccessMessage("");
          const r = await axios.get(`${API_BASE_URL}/api/confidential-password/exists`,
            { headers: { Authorization: `Bearer ${getToken()}` } }).catch(() => null);
          if (r) { setPasswordExists(r.data.exists); setPasswordInfo(r.data.passwordInfo); }
        }, 2000);
      }
    } catch (err) {
      setErrorMessage(err.response?.data?.error || "Failed to save confidential password.");
      addActivity("Password change failed", "#c62828");
    } finally { setLoading(false); }
  };

  const handleGenerate = () => {
    const generated = generatePassword(policy);
    setConfidentialPassword(generated);
    setConfirmConfidentialPassword(generated);
    setShowConfidentialPassword(true);
  };

  const handleToggleMFA = async (e) => {
    const val = e.target.checked;
    setLoading(true); setErrorMessage(""); setSuccessMessage("");
    try {
      await putSetting("global_mfa_enabled", String(val));
      setGlobalMFAEnabled(val);
      setSuccessMessage(`Global MFA ${val ? "enabled" : "disabled"} successfully.`);
      addActivity(`Login code turned ${val ? "on" : "off"} for everyone`, val ? T.green : "#b7791f");
      setTimeout(() => setSuccessMessage(""), 4000);
    } catch {
      setErrorMessage("Failed to update MFA setting.");
      setGlobalMFAEnabled(!val);
    } finally { setLoading(false); }
  };

  const saveFieldRequirements = async (next, message) => {
    const prev = { ...fieldRequirements };
    setFieldRequirements(next);
    setLoading(true); setErrorMessage(""); setSuccessMessage("");
    try {
      await putSetting("registration_field_requirements", next);
      setSuccessMessage(message);
      addActivity(message.replace(/\.$/, ""), T.accent);
      setTimeout(() => setSuccessMessage(""), 4000);
    } catch {
      setErrorMessage("Failed to update field requirements.");
      setFieldRequirements(prev);
    } finally { setLoading(false); }
  };

  const handleToggleField = (key, val) => {
    const label = fieldList.find(f => f.key === key)?.label || key;
    saveFieldRequirements({ ...fieldRequirements, [key]: val }, `${label} is now ${val ? "required" : "optional"}.`);
  };

  const handlePreset = (name) => {
    const next = Object.fromEntries(fieldList.map(f => [f.key, FIELD_PRESETS[name].includes(f.key)]));
    saveFieldRequirements(next, `${name} set applied.`);
  };

  const activePreset = Object.keys(FIELD_PRESETS).find(name =>
    fieldList.every(f => !!fieldRequirements[f.key] === FIELD_PRESETS[name].includes(f.key)));

  const updatePolicy = async (key, val) => {
    const prev = policy;
    const next = { ...policy, [key]: val };
    setPolicy(next);
    setErrorMessage("");
    try {
      await putSetting(POLICY_KEY, next);
      window.dispatchEvent(new Event("hris-password-policy"));
      addActivity(`${POLICY_LABELS[key]} changed`, T.accent);
    } catch {
      setPolicy(prev);
      setErrorMessage("Failed to save password rules.");
    }
  };

  const updateAction = async (key, val) => {
    const prev = actions;
    const next = { ...actions, [key]: val };
    setActions(next);
    setErrorMessage("");
    try {
      await putSetting(ACTIONS_KEY, next);
      addActivity(`${ACTION_LABELS[key]} ${val ? "now asks" : "no longer asks"} for the password`, T.accent);
    } catch {
      setActions(prev);
      setErrorMessage("Failed to save protected actions.");
    }
  };

  // ── Left dark panel ────────────────────────────────────────────────────────
  const RING_R = 34;
  const RING_C = 2 * Math.PI * RING_R;

  const darkPanel = (
    <Box sx={{
      color: "#fff", p: 2.5, display: "flex", flexDirection: "column", gap: 2,
      background: "linear-gradient(165deg, #4a1717 0%, #6d2323 60%, #7d2d2d 100%)",
    }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
        <Box sx={{
          width: 40, height: 40, borderRadius: 2, display: "flex", alignItems: "center", justifyContent: "center",
          bgcolor: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.18)",
        }}>
          <LockOutlined sx={{ fontSize: 20 }} />
        </Box>
        <Box>
          <Typography sx={{ fontSize: "1rem", fontWeight: 800, lineHeight: 1.2 }}>Confidential password</Typography>
          <Typography sx={{ fontSize: "0.72rem", opacity: 0.75 }}>An extra password for risky actions</Typography>
        </Box>
      </Box>

      <Box sx={{
        p: 2, borderRadius: 2.5, display: "flex", alignItems: "center", gap: 2,
        bgcolor: "rgba(0,0,0,0.18)", border: "1px solid rgba(255,255,255,0.12)",
      }}>
        <Box sx={{ position: "relative", width: 80, height: 80, flexShrink: 0 }}>
          <svg width="80" height="80" viewBox="0 0 80 80" style={{ transform: "rotate(-90deg)" }}>
            <circle cx="40" cy="40" r={RING_R} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="7" />
            <circle
              cx="40" cy="40" r={RING_R} fill="none" stroke="#8fe39a" strokeWidth="7" strokeLinecap="round"
              strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - safeCount / safeTotal)}
              style={{ transition: "stroke-dashoffset 0.4s ease" }}
            />
          </svg>
          <Box sx={{
            position: "absolute", inset: 0, display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center",
          }}>
            <Typography sx={{ fontSize: "1.1rem", fontWeight: 800, lineHeight: 1 }}>{safeCount}/{safeTotal}</Typography>
            <Typography sx={{ fontSize: "0.5rem", fontWeight: 700, opacity: 0.8 }}>safeguards</Typography>
          </Box>
        </Box>
        <Box>
          <Typography sx={{ fontSize: "0.95rem", fontWeight: 800, lineHeight: 1.25 }}>{protectionLabel}</Typography>
          <Typography sx={{ fontSize: "0.72rem", opacity: 0.75, mt: 0.3 }}>{protectionNote}</Typography>
        </Box>
      </Box>

      <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
        {safeguards.map(s => (
          <Box key={s.label} sx={{ display: "flex", alignItems: "center", gap: 1, opacity: s.on ? 1 : 0.55 }}>
            {s.on
              ? <CheckCircle sx={{ fontSize: 17, color: "#8fe39a" }} />
              : <RadioButtonUnchecked sx={{ fontSize: 17, color: "rgba(255,255,255,0.7)" }} />}
            <Typography sx={{ fontSize: "0.76rem", fontWeight: 600 }}>{s.label}</Typography>
          </Box>
        ))}
      </Box>

      {/* Announcements */}
      <Box sx={{
        borderRadius: 2.5, overflow: "hidden", position: "relative",
        bgcolor: "rgba(0,0,0,0.18)", border: "1px solid rgba(255,255,255,0.12)",
        minHeight: 138, display: "flex", flexDirection: "column",
      }}>
        <Box sx={{ p: 1.75, flex: 1 }}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 1 }}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Box sx={{ width: 5, height: 5, borderRadius: "50%", bgcolor: "#ff8a80" }} />
              <Typography sx={{ fontSize: "0.6rem", fontWeight: 800, letterSpacing: "0.1em", opacity: 0.8 }}>
                ANNOUNCEMENTS
              </Typography>
            </Box>
            <Box
              component="button" type="button" onClick={() => setPaused(p => !p)}
              aria-label={paused ? "Resume announcements" : "Pause announcements"}
              sx={{
                width: 24, height: 24, borderRadius: 1.5, cursor: "pointer", color: "#fff",
                display: "flex", alignItems: "center", justifyContent: "center",
                bgcolor: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.2)",
                "&:hover": { bgcolor: "rgba(255,255,255,0.18)" },
              }}
            >
              {paused ? <PlayArrow sx={{ fontSize: 14 }} /> : <Pause sx={{ fontSize: 14 }} />}
            </Box>
          </Box>
          <Box sx={{
            display: "inline-flex", alignItems: "center", gap: 0.6, px: 1, py: 0.2, mb: 0.75,
            borderRadius: "999px", bgcolor: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.18)",
          }}>
            <Box sx={{ width: 5, height: 5, borderRadius: "50%", bgcolor: "#fff" }} />
            <Typography sx={{ fontSize: "0.6rem", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              {slides[slide].tag}
            </Typography>
          </Box>
          <Typography sx={{ fontSize: "0.92rem", fontWeight: 800, lineHeight: 1.3 }}>{slides[slide].title}</Typography>
          <Typography sx={{ fontSize: "0.74rem", opacity: 0.75, mt: 0.4, lineHeight: 1.5 }}>{slides[slide].body}</Typography>
        </Box>
        <Box sx={{ px: 1.75, pb: 1.25, display: "flex", gap: 0.6 }}>
          {slides.map((_, i) => (
            <Box
              key={i} onClick={() => setSlide(i)}
              sx={{
                width: 6, height: 6, borderRadius: "50%", cursor: "pointer",
                bgcolor: i === slide ? "#fff" : "rgba(255,255,255,0.3)",
              }}
            />
          ))}
        </Box>
        <Box sx={{ height: 3, bgcolor: "rgba(255,255,255,0.12)" }}>
          <Box
            key={`${slide}-${paused}`}
            sx={{
              height: "100%", bgcolor: "#fff",
              "@keyframes annProgress": { from: { width: "0%" }, to: { width: "100%" } },
              animation: "annProgress 6s linear forwards",
              animationPlayState: paused ? "paused" : "running",
            }}
          />
        </Box>
      </Box>

      <Box sx={{
        mt: "auto", pt: 1.5, borderTop: "1px solid rgba(255,255,255,0.18)",
        display: "flex", justifyContent: "space-between", gap: 2,
      }}>
        <Box>
          <Typography sx={{ fontSize: "0.65rem", opacity: 0.7 }}>Last changed</Typography>
          <Typography sx={{ fontSize: "0.76rem", fontWeight: 800 }}>
            {daysAgo === null ? "Not set yet" : daysAgo === 0 ? "Today" : `${daysAgo} day${daysAgo === 1 ? "" : "s"} ago`}
          </Typography>
        </Box>
      </Box>
    </Box>
  );

  // ── Right form panel ───────────────────────────────────────────────────────
  const formPanel = (
    <Box sx={{ p: { xs: 2, md: 3 }, display: "flex", flexDirection: "column", gap: 1.75 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Typography sx={{ fontSize: "1rem", fontWeight: 800, color: T.text }}>
          {passwordExists ? "Change confidential password" : "Create confidential password"}
        </Typography>
        <StatusBadge active={passwordExists} label={passwordExists ? "Password set" : "Not configured"} />
      </Box>

      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap" }}>
        <Typography sx={{ fontSize: "0.72rem", color: T.muted }}>Asked before:</Typography>
        {askedBefore.map(k => (
          <InfoChip
            key={k}
            icon={k === "viewAudit" ? ShieldOutlined : LockOutlined}
            label={ASKED_BEFORE_LABELS[k]}
          />
        ))}
      </Box>

      {needsCurrent && (
        <Box>
          <FieldLabel label="Current password" hint="Required to confirm it is you" />
          <FieldInput
            type="password" fullWidth size="small" value={currentPassword}
            onChange={e => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            InputProps={{
              startAdornment: <InputAdornment position="start"><VpnKey sx={{ fontSize: 15, color: T.muted }} /></InputAdornment>,
            }}
          />
        </Box>
      )}

      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.75 }}>
        <Box>
          <FieldLabel label="New password" hint={`${policy.minLength}+ characters`} />
          <FieldInput
            type={showConfidentialPassword ? "text" : "password"} fullWidth size="small"
            value={confidentialPassword}
            onChange={e => setConfidentialPassword(e.target.value)}
            autoComplete="new-password"
            InputProps={{
              startAdornment: <InputAdornment position="start"><LockOutlined sx={{ fontSize: 15, color: T.muted }} /></InputAdornment>,
              endAdornment: (
                <InputAdornment position="end">
                  <Box
                    component="button" type="button"
                    onClick={() => setShowConfidentialPassword(p => !p)}
                    sx={{
                      display: "flex", alignItems: "center", gap: 0.5, cursor: "pointer",
                      bgcolor: "transparent", border: 0, color: T.muted,
                      fontSize: "0.72rem", fontWeight: 700, fontFamily: "inherit",
                      "&:hover": { color: T.accent },
                    }}
                  >
                    {showConfidentialPassword ? <VisibilityOff sx={{ fontSize: 15 }} /> : <Visibility sx={{ fontSize: 15 }} />}
                    {showConfidentialPassword ? "Hide" : "Show"}
                  </Box>
                </InputAdornment>
              ),
            }}
          />
        </Box>
        <Box>
          <FieldLabel label="Confirm new password" />
          <FieldInput
            type={showConfidentialPassword ? "text" : "password"} fullWidth size="small"
            value={confirmConfidentialPassword}
            onChange={e => setConfirmConfidentialPassword(e.target.value)}
            autoComplete="new-password"
            InputProps={{
              startAdornment: <InputAdornment position="start"><LockOutlined sx={{ fontSize: 15, color: T.muted }} /></InputAdornment>,
            }}
          />
        </Box>
      </Box>

      {/* Strength meter */}
      <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
          <Box sx={{ flex: 1, display: "flex", gap: 0.75 }}>
            {[1, 2, 3, 4].map(i => (
              <Box key={i} sx={{
                flex: 1, height: 4, borderRadius: 2,
                bgcolor: i <= strengthScore ? strengthMeta.color : "#ddd3d3",
                transition: "background-color 0.2s",
              }} />
            ))}
          </Box>
          <Typography sx={{ fontSize: "0.76rem", fontWeight: 800, color: T.text, whiteSpace: "nowrap" }}>
            {strengthMeta.label}
          </Typography>
        </Box>
        <Typography sx={{ fontSize: "0.7rem", color: T.muted, mt: 0.9 }}>
          {pw ? `Estimated strength: ${strengthMeta.label.toLowerCase()}.` : "Type a password to see an estimate."}
        </Typography>
      </Box>

      {/* Checklist */}
      <Box sx={{
        display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
        gridAutoFlow: { xs: "row", sm: "column" },
        gridTemplateRows: { xs: "none", sm: `repeat(${Math.ceil(checklist.length / 2)}, auto)` },
        columnGap: 3, rowGap: 1,
      }}>
        {checklist.map(c => (
          <Box key={c.key} sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            {c.met
              ? <CheckCircle sx={{ fontSize: 17, color: T.green }} />
              : <RadioButtonUnchecked sx={{ fontSize: 17, color: "#bdb3b3" }} />}
            <Typography sx={{ fontSize: "0.76rem", color: c.met ? T.text : T.muted, fontWeight: c.met ? 600 : 400 }}>
              {c.label}
            </Typography>
          </Box>
        ))}
      </Box>

      <Box sx={{ display: "flex", gap: 1.25, flexWrap: "wrap", mt: 0.5 }}>
        <AccentButton
          variant="contained" onClick={handlePasswordSubmit} disabled={!canSubmit}
          startIcon={loading ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : null}
          sx={{
            flex: 1, minWidth: 180, height: 42,
            bgcolor: canSubmit ? T.accent : "#d8d2d2",
            color: canSubmit ? "#fff" : "#8f8686",
            boxShadow: canSubmit ? `0 2px 10px ${alpha(T.accent, 0.28)}` : "none",
            "&:hover": { bgcolor: canSubmit ? T.accentDark : "#d8d2d2" },
            "&:disabled": { bgcolor: "#d8d2d2 !important", color: "#8f8686 !important", boxShadow: "none !important", transform: "none !important" },
          }}
        >
          {loading ? "Saving…" : passwordExists ? "Update password" : "Create password"}
        </AccentButton>
        <AccentButton
          variant="outlined" onClick={handleGenerate}
          startIcon={<Casino sx={{ fontSize: "16px !important" }} />}
          sx={{
            height: 42, color: T.text, borderColor: T.divider, bgcolor: "#fff",
            "&:hover": { borderColor: T.accent, bgcolor: T.accentFaint },
          }}
        >
          Generate strong password
        </AccentButton>
      </Box>
    </Box>
  );

  // ── Password rules card ────────────────────────────────────────────────────
  const ruleRow = (key, label, description, control) => (
    <SettingRow key={key} label={label} description={description}>{control}</SettingRow>
  );
  const editable = isTechnicalViewer;
  const sw = (key) => (
    <PillSwitch checked={!!policy[key]} disabled={!editable} onChange={e => updatePolicy(key, e.target.checked)} />
  );
  const sel = (key, options, minWidth) => (
    <PolicySelect
      value={policy[key]} options={options} minWidth={minWidth} disabled={!editable}
      onChange={v => updatePolicy(key, Number(v))}
    />
  );

  const rulesCard = (
    <SectionCard>
      <PanelHeader
        icon={ShieldOutlined} title="Password rules and protection"
        right={<PanelHint>saves automatically</PanelHint>}
      />
      <Box sx={{ px: 2.5, pt: 1.5, pb: 1.5 }}>
        <GroupLabel>Strength</GroupLabel>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, columnGap: 4 }}>
          {ruleRow("minLength", "Minimum length", "Longer is harder to guess", sel("minLength", lengthOptions))}
          {ruleRow("upperLower", "Upper and lower case", "Needs both letter cases", sw("upperLower"))}
          {ruleRow("requireNumber", "Require a number", "At least one digit", sw("requireNumber"))}
          {ruleRow("requireSymbol", "Require a symbol", "Like ! @ # $", sw("requireSymbol"))}
          {ruleRow("blockCommon", "Block common passwords", 'Rejects "password", "payroll", "admin" and similar', sw("blockCommon"))}
          {ruleRow("preventReuse", "Prevent reuse", "Cannot repeat recent passwords", sel("preventReuse", reuseOptions, 110))}
        </Box>

        <Box sx={{ mt: 1.5 }}><GroupLabel>Access control</GroupLabel></Box>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, columnGap: 4 }}>
          {ruleRow("requireCurrent", "Ask for current password", "Needed before it can be changed", sw("requireCurrent"))}
          {ruleRow("lockAttempts", "Lock after wrong attempts", "Stops guessing attacks", sel("lockAttempts", attemptOptions))}
          {ruleRow("lockMinutes", "Lock duration", "First lock; each repeat doubles, then an admin must reset", sel("lockMinutes", lockOptions))}
          {ruleRow("idleMinutes", "Ask again after idle", "Shows \"I'm still here\"; signs out if not answered", sel("idleMinutes", idleOptions))}
        </Box>
      </Box>
    </SectionCard>
  );

  // ── Actions + activity cards ───────────────────────────────────────────────
  const AlwaysBadge = () => (
    <Box sx={{
      px: 1.25, py: 0.2, borderRadius: "999px",
      bgcolor: T.greenBg, border: `1px solid ${T.greenBorder}`,
    }}>
      <Typography sx={{ fontSize: "0.66rem", fontWeight: 800, color: T.green }}>Always</Typography>
    </Box>
  );

  const actionsCard = (
    <SectionCard>
      <PanelHeader icon={LockOutlined} title="Actions that ask for it" />
      <Box sx={{ px: 2.5, py: 0.5 }}>
        <SettingRow label="Delete payroll records" description="Permanent removal of payroll data"><AlwaysBadge /></SettingRow>
        <SettingRow label="View audit logs" description="See who did what and when"><AlwaysBadge /></SettingRow>
        {[
          ["exportPayroll", "Export payroll data", "Download payroll to a file"],
          ["editSalary", "Edit salary rates", "Change pay grades and amounts"],
          ["changeRoles", "Change user roles", "Promote or demote accounts"],
        ].map(([key, label, desc]) => (
          <SettingRow key={key} label={label} description={desc}>
            <PillSwitch checked={!!actions[key]} disabled={!canSeeActions} onChange={e => updateAction(key, e.target.checked)} />
          </SettingRow>
        ))}
      </Box>
    </SectionCard>
  );

  // Fills the space under the actions card so it lines up with the confidential password card
  const protectedNow = [
    "Delete payroll records",
    "View audit logs",
    ...[["exportPayroll", "Export payroll data"], ["editSalary", "Edit salary rates"], ["changeRoles", "Change user roles"]]
      .filter(([key]) => actions[key]).map(([, label]) => label),
  ];
  const protectedSummaryCard = (
    <SectionCard sx={{ flex: 1, display: "flex", flexDirection: "column" }}>
      <PanelHeader icon={LockOutlined} title="Protected right now" right={<PanelHint>{protectedNow.length} of 5</PanelHint>} />
      <Box sx={{ px: 2.5, py: 1.5, flex: 1, display: "flex", flexDirection: "column", gap: 1.5 }}>
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75 }}>
          {protectedNow.map(label => (
            <Box key={label} sx={{ px: 1.25, py: 0.35, borderRadius: "999px", bgcolor: T.greenBg, border: `1px solid ${T.greenBorder}` }}>
              <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: T.green }}>{label}</Typography>
            </Box>
          ))}
        </Box>
        <Typography sx={{ fontSize: "0.76rem", color: T.faint, lineHeight: 1.6, mt: "auto" }}>
          Anyone doing one of these is asked for the confidential password first. Turn a switch off above to stop asking for that action.
        </Typography>
      </Box>
    </SectionCard>
  );

  const activityCard = (
    <SectionCard sx={{ flex: 1, minHeight: 200, display: "flex", flexDirection: "column" }}>
      <PanelHeader icon={ListAlt} title="Recent activity" right={<PanelHint>this session</PanelHint>} />
      <Box sx={{
        px: 2.5, py: 1.25, flex: 1, minHeight: 0, overflowY: "auto",
        "&::-webkit-scrollbar": { width: 4 },
        "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 },
      }}>
        <Box sx={{ display: "grid", gridTemplateColumns: "130px 1fr", pb: 0.75 }}>
          <Typography sx={{ fontSize: "0.62rem", fontWeight: 800, color: T.faint, letterSpacing: "0.08em" }}>WHEN</Typography>
          <Typography sx={{ fontSize: "0.62rem", fontWeight: 800, color: T.faint, letterSpacing: "0.08em" }}>EVENT</Typography>
        </Box>
        {activity.length === 0 && (
          <Typography sx={{ fontSize: "0.74rem", color: T.muted, py: 1.25, borderTop: `1px solid ${T.divider}` }}>
            No changes yet this session.
          </Typography>
        )}
        {activity.map((a, i) => (
          <Box key={i} sx={{
            display: "grid", gridTemplateColumns: "130px 1fr", alignItems: "center",
            py: 0.9, borderTop: `1px solid ${T.divider}`,
          }}>
            <Typography sx={{ fontSize: "0.7rem", color: T.muted, fontFamily: "ui-monospace, Menlo, Consolas, monospace" }}>
              {formatStamp(a.at)}
            </Typography>
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.9 }}>
              <Box sx={{ width: 7, height: 7, borderRadius: "50%", bgcolor: a.color, flexShrink: 0 }} />
              <Typography sx={{ fontSize: "0.76rem", color: T.text }}>{a.text}</Typography>
            </Box>
          </Box>
        ))}
      </Box>
    </SectionCard>
  );

  // ── MFA card ───────────────────────────────────────────────────────────────
  const mfaCard = (
    <SectionCard>
      <PanelHeader
        icon={ShieldOutlined} title="Login code (MFA)"
        right={
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontWeight: 600 }}>
              {globalMFAEnabled ? "On for everyone" : "Off"}
            </Typography>
            <PillSwitch checked={globalMFAEnabled} onChange={handleToggleMFA} disabled={loading} />
          </Box>
        }
      />
      <Box sx={{ px: 2.5, pt: 1.75, pb: 2.25 }}>
        <Typography sx={{ fontSize: "0.76rem", color: T.muted, mb: 1.5, lineHeight: 1.6 }}>
          Adds a second step at sign-in. Users enter a code emailed to them, unless they turned it off in their own Settings.
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, flexWrap: "wrap", mb: 1.5 }}>
          {["Email + password", "Code by email", "Signed in"].map((step, i) => (
            <React.Fragment key={step}>
              {i > 0 && <Typography sx={{ color: T.faint, fontSize: "0.9rem" }}>›</Typography>}
              <Box sx={{
                display: "inline-flex", alignItems: "center", gap: 0.75, px: 1, py: 0.5,
                borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`,
              }}>
                <Box sx={{
                  width: 18, height: 18, borderRadius: "50%", bgcolor: T.accent, color: "#fff",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: "0.65rem", fontWeight: 800,
                }}>{i + 1}</Box>
                <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: T.text }}>{step}</Typography>
              </Box>
            </React.Fragment>
          ))}
        </Box>
        <Box sx={{
          px: 1.75, py: 1.1, borderRadius: 2, display: "flex", alignItems: "center", gap: 1,
          bgcolor: globalMFAEnabled ? "rgba(46,125,50,0.07)" : T.accentFaint,
          border: `1px solid ${globalMFAEnabled ? T.greenBorder : T.accentBorder}`,
        }}>
          <CheckCircleOutline sx={{ fontSize: 15, color: globalMFAEnabled ? T.green : T.faint }} />
          <Typography sx={{ fontSize: "0.74rem", fontWeight: 600, color: globalMFAEnabled ? T.green : T.muted }}>
            {globalMFAEnabled
              ? "MFA is enforced. All accounts are protected."
              : "MFA is optional. Users manage their own settings."}
          </Typography>
        </Box>
      </Box>
    </SectionCard>
  );

  // ── Registration card ──────────────────────────────────────────────────────
  const requiredFields = fieldList.filter(f => fieldRequirements[f.key]);
  const optionalFields = fieldList.filter(f => !fieldRequirements[f.key]);

  const registrationCard = (
    <SectionCard>
      <PanelHeader
        icon={ListAlt} title="Registration field requirements"
        right={<PanelHint>applies immediately</PanelHint>}
      />
      <Box sx={{ p: 2.5 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1, flexWrap: "wrap", mb: 1.75 }}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: T.text, mr: 0.5 }}>Quick set</Typography>
            {Object.keys(FIELD_PRESETS).map(name => {
              const active = activePreset === name;
              return (
                <Button
                  key={name} size="small" disabled={loading} onClick={() => handlePreset(name)}
                  sx={{
                    textTransform: "none", fontWeight: 700, fontSize: "0.74rem", borderRadius: 1.5,
                    px: 1.5, py: 0.35, minWidth: 0,
                    color: active ? "#fff" : T.text,
                    bgcolor: active ? T.accent : "#fff",
                    border: `1px solid ${active ? T.accent : T.divider}`,
                    "&:hover": { bgcolor: active ? T.accentDark : T.accentFaint },
                  }}
                >
                  {name}
                </Button>
              );
            })}
          </Box>
          <Typography sx={{ fontSize: "0.76rem", color: T.muted }}>
            <b style={{ color: T.text }}>{requiredCount}</b> of 9 required
          </Typography>
        </Box>

        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1.5fr 1fr" }, gap: 2.5, alignItems: "start" }}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(3, 1fr)" }, gap: 1.25 }}>
            {fieldList.map(f => {
              const on = !!fieldRequirements[f.key];
              return (
                <Box key={f.key} sx={{
                  display: "flex", justifyContent: "space-between", alignItems: "center", gap: 1,
                  px: 1.5, py: 1.1, borderRadius: 2,
                  bgcolor: on ? "rgba(109,35,35,0.07)" : "#fff",
                  border: `1px solid ${on ? "rgba(109,35,35,0.25)" : T.divider}`,
                  transition: "all 0.15s",
                }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: "0.78rem", fontWeight: 800, color: T.text, lineHeight: 1.25 }}>{f.label}</Typography>
                    <Typography sx={{ fontSize: "0.66rem", color: on ? T.accent : T.muted, mt: 0.2 }}>
                      {on ? "Required" : "Optional"}
                    </Typography>
                  </Box>
                  <PillSwitch checked={on} disabled={loading} onChange={e => handleToggleField(f.key, e.target.checked)} />
                </Box>
              );
            })}
          </Box>

          <Box sx={{
            p: 2, borderRadius: 2, bgcolor: "#fcf9f8",
            border: `1px dashed ${alpha(T.accent, 0.35)}`,
          }}>
            <Typography sx={{ fontSize: "0.64rem", fontWeight: 800, color: T.muted, letterSpacing: "0.08em", mb: 1 }}>
              USERS MUST FILL IN
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2 }}>
              {requiredFields.length === 0 && <Typography sx={{ fontSize: "0.72rem", color: T.faint }}>Nothing</Typography>}
              {requiredFields.map(f => (
                <Box key={f.key} sx={{
                  px: 1.1, py: 0.35, borderRadius: "999px", bgcolor: "#fff",
                  border: `1px solid ${T.accentBorder}`,
                }}>
                  <Typography sx={{ fontSize: "0.72rem", fontWeight: 600, color: T.text }}>
                    {f.label} <span style={{ color: "#c62828" }}>*</span>
                  </Typography>
                </Box>
              ))}
            </Box>
            <Typography sx={{ fontSize: "0.64rem", fontWeight: 800, color: T.muted, letterSpacing: "0.08em", mb: 1 }}>
              USERS CAN SKIP
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mb: 2 }}>
              {optionalFields.length === 0 && <Typography sx={{ fontSize: "0.72rem", color: T.faint }}>Nothing</Typography>}
              {optionalFields.map(f => (
                <Box key={f.key} sx={{
                  px: 1.1, py: 0.35, borderRadius: "999px",
                  border: `1px dashed ${T.divider}`, bgcolor: "transparent",
                }}>
                  <Typography sx={{ fontSize: "0.72rem", color: T.faint }}>{f.label}</Typography>
                </Box>
              ))}
            </Box>
            <Typography sx={{ fontSize: "0.68rem", color: T.muted, lineHeight: 1.5 }}>
              Applies to both Single and Bulk Registration. Required fields block submission when empty.
            </Typography>
          </Box>
        </Box>
      </Box>
    </SectionCard>
  );

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <Fade in timeout={400}>
      <Box sx={{
        py: { xs: 1, md: 2 },
        mt: { xs: 0, md: -2 },
        mb: { xs: 1, md: 2 },
        width: "100vw", maxWidth: "100%",
        position: "relative", left: "63%",
        transform: "translateX(-61%)",
        px: { xs: 2, sm: 3, md: 6 },
      }}>

        {/* ── Page header ── */}
        <SectionCard sx={{ mb: 2 }}>
          <Box sx={{
            px: 4, py: 3,
            background: "linear-gradient(135deg, #fdf5f5 0%, #f0dede 100%)",
            display: "flex", alignItems: "center", justifyContent: "space-between",
            flexWrap: "wrap", gap: 2,
            position: "relative", overflow: "hidden",
          }}>
            <Box sx={{ position: "absolute", top: -50, right: -50, width: 200, height: 200, borderRadius: "50%", background: "radial-gradient(circle, rgba(109,35,35,0.10) 0%, transparent 70%)" }} />
            <Box sx={{ position: "absolute", bottom: -30, left: "30%", width: 150, height: 150, borderRadius: "50%", background: "radial-gradient(circle, rgba(109,35,35,0.07) 0%, transparent 70%)" }} />

            <Box sx={{ display: "flex", alignItems: "center", gap: 2.5, position: "relative", zIndex: 1 }}>
              <AdminPanelSettings sx={{ fontSize: 30, color: T.accent }} />
              <Box>
                <Typography sx={{ fontSize: "1.2rem", fontWeight: 900, color: T.accent, lineHeight: 1.2, mb: 0.25 }}>
                  Admin Security Management
                </Typography>
                <Typography sx={{ fontSize: "0.78rem", color: T.accentMid, fontWeight: 600 }}>
                  MFA control · confidential password · registration field settings
                </Typography>
              </Box>
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap", position: "relative", zIndex: 1 }}>
              {showPasswordSection && (
                <HeaderChip
                  tone={passwordExists ? "green" : "muted"}
                  label={passwordExists ? "Confidential password set" : "Confidential password not set"}
                />
              )}
              {isTechnicalViewer && (
                <>
                  <HeaderChip
                    tone={globalMFAEnabled ? "green" : "muted"}
                    label={globalMFAEnabled ? "Login code on" : "Login code off"}
                  />
                  <HeaderChip tone="maroon" label={`${requiredCount} of 9 fields required`} />
                </>
              )}
              <Box sx={{ px: 2, py: 0.6, borderRadius: 5, bgcolor: alpha(T.accent, 0.1), border: `1px solid ${alpha(T.accent, 0.18)}` }}>
                <Typography sx={{ fontSize: "0.75rem", color: T.accent, fontWeight: 700, textTransform: "capitalize" }}>
                  {userRole || "Admin"}
                </Typography>
              </Box>
            </Box>
          </Box>
        </SectionCard>

        {returnTo && (
          <Box sx={{ mb: 1.5 }}>
            <Button
              onClick={() => navigate(returnTo)}
              sx={{
                textTransform: "none", fontWeight: 700, fontSize: "0.8rem", borderRadius: 2,
                color: T.accent, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, px: 1.75,
                "&:hover": { bgcolor: alpha(T.accent, 0.1) },
              }}
            >
              ← Back to registration
            </Button>
          </Box>
        )}

        {/* ── Alerts ── */}
        {errMessage && (
          <Alert severity="error" sx={{ mb: 1.5, borderRadius: 2, fontSize: "0.82rem" }} onClose={() => setErrorMessage("")}>
            {errMessage}
          </Alert>
        )}
        {successMessage && (
          <Alert severity="success" sx={{ mb: 1.5, borderRadius: 2, fontSize: "0.82rem" }} onClose={() => setSuccessMessage("")}>
            {successMessage}
          </Alert>
        )}

        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>

          {/* ── Confidential password, with the actions that ask for it beside it ── */}
          {showPasswordSection && (
            <Box sx={{
              display: "grid", gap: 2, alignItems: "stretch",
              gridTemplateColumns: { xs: "1fr", lg: canSeeActions ? "minmax(0, 1fr) 360px" : "1fr" },
            }}>
              <SectionCard>
                <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "320px 1fr" } }}>
                  {darkPanel}
                  {formPanel}
                </Box>
              </SectionCard>
              {canSeeActions && (
                <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  {actionsCard}
                  {protectedSummaryCard}
                </Box>
              )}
            </Box>
          )}

          {/* ── Password rules + activity (technical), login code / MFA (technical, superadmin) ── */}
          {canSeeActions && (
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: isTechnicalViewer ? "1.15fr 1fr" : "1fr" }, gap: 2, alignItems: "stretch" }}>
              <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {isTechnicalViewer && rulesCard}
                {mfaCard}
              </Box>
              {isTechnicalViewer && (
                // The left column sets the row height; on desktop the right column fills it
                // exactly and the activity list scrolls inside its card.
                <Box sx={{ position: "relative", minHeight: { md: 420 } }}>
                  <Box sx={{
                    display: "flex", flexDirection: "column", gap: 2,
                    position: { xs: "static", md: "absolute" }, inset: { md: 0 },
                  }}>
                    {activityCard}
                  </Box>
                </Box>
              )}
            </Box>
          )}

          {/* ── Login credential emails (administrator, superadmin, technical) ── */}
          {isAdminViewer && <CredentialEmailSender />}

          {/* ── Registration field requirements (administrator, superadmin, technical) ── */}
          {isAdminViewer && registrationCard}
        </Box>
      </Box>
    </Fade>
  );
};

export default AdminSecurity;
