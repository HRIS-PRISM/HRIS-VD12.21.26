import API_BASE_URL from "../apiConfig";
import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";
import {
  Box,
  Typography,
  Card,
  Button,
  Switch,
  Select,
  MenuItem,
  TextField,
  Checkbox,
  Chip,
  IconButton,
  InputAdornment,
  Tabs,
  Tab,
  TablePagination,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
  Tooltip,
  Alert,
  alpha,
  styled,
} from "@mui/material";
import {
  MailOutline,
  Search,
  Edit as EditIcon,
  Check as CheckIcon,
  Close as CloseIcon,
  Refresh,
  VpnKey,
  Send,
  ListAlt,
} from "@mui/icons-material";
import { getAuthHeaders } from "../utils/auth";
import ResetPassword from "./ResetPassword";

const T = {
  accent:       "#6d2323",
  accentDark:   "#5a1d1d",
  accentMid:    "#8B4545",
  accentFaint:  "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  text:         "#1a1a1a",
  muted:        "#6b6b6b",
  faint:        "#a0a0a0",
  divider:      "rgba(0,0,0,0.08)",
  green:        "#2E7D32",
  greenBg:      "rgba(46,125,50,0.08)",
  greenBorder:  "rgba(46,125,50,0.22)",
  amber:        "#b7791f",
  red:          "#c62828",
};

const SectionCard = styled(Card)({
  borderRadius: 12,
  boxShadow: "0 1px 4px rgba(0,0,0,0.07), 0 4px 24px rgba(0,0,0,0.04)",
  border: "0.5px solid rgba(0,0,0,0.09)",
  overflow: "hidden",
  background: "#fff",
});

const AccentButton = styled(Button)({
  borderRadius: 8,
  textTransform: "none",
  fontWeight: 600,
  fontSize: "0.8rem",
  letterSpacing: "0.01em",
  transition: "all 0.18s ease",
});

const BATCH = 25;
const TAB_HEIGHT = 640;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LEVELS = [
  { value: "low",  label: "Low",  hint: "8 characters, e.g. k7mq-x9rt" },
  { value: "mid",  label: "Mid",  hint: "10 characters, mixed case" },
  { value: "high", label: "High", hint: "12 characters, mixed case" },
];
const DAY_OPTIONS = [7, 14, 30, 60, 90];

const chunk = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";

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

const smallSelectSx = {
  fontSize: "0.76rem", fontWeight: 600, borderRadius: 2, bgcolor: "#fff",
  "& .MuiOutlinedInput-notchedOutline": { borderColor: T.accentBorder },
  "&:hover .MuiOutlinedInput-notchedOutline": { borderColor: T.accent },
  "&.Mui-focused .MuiOutlinedInput-notchedOutline": { borderColor: T.accent, borderWidth: 1.5 },
  "& .MuiSelect-select": { py: 0.7 },
};

const StatusChip = ({ row }) => {
  let tone = { label: "Not prepared", color: T.muted, bg: "rgba(0,0,0,0.05)", border: T.divider };
  if (!row.email) tone = { label: "No email", color: T.red, bg: "rgba(198,40,40,0.07)", border: "rgba(198,40,40,0.25)" };
  else if (row.sendCount > 0 && !row.pending)
    tone = { label: `Sent${row.sendCount > 1 ? ` ×${row.sendCount}` : ""}`, color: T.green, bg: T.greenBg, border: T.greenBorder };
  else if (row.pending)
    tone = { label: "Ready to send", color: T.amber, bg: "rgba(183,121,31,0.09)", border: "rgba(183,121,31,0.3)" };
  return (
    <Chip
      size="small" label={tone.label}
      sx={{ height: 20, fontSize: "0.66rem", fontWeight: 700, color: tone.color, bgcolor: tone.bg, border: `1px solid ${tone.border}` }}
    />
  );
};

// Who last set the password: the employee, an admin reset, or never tracked (shown as a dash)
const PasswordChip = ({ row }) => {
  if (row.adminLocked) {
    return <Chip size="small" label="Locked: reset needed" sx={{ height: 20, fontSize: "0.66rem", fontWeight: 700, color: T.red, bgcolor: "rgba(198,40,40,0.07)", border: "1px solid rgba(198,40,40,0.25)" }} />;
  }
  if (row.passwordSetBy !== "self" && row.passwordSetBy !== "admin") {
    return <Typography sx={{ fontSize: "0.76rem", color: T.faint }}>—</Typography>;
  }
  const self = row.passwordSetBy === "self";
  const tone = self
    ? { label: "Changed by employee", color: T.green, bg: T.greenBg, border: T.greenBorder }
    : { label: "Reset by admin", color: T.accent, bg: T.accentFaint, border: T.accentBorder };
  return (
    <Box>
      <Chip size="small" label={tone.label} sx={{ height: 20, fontSize: "0.66rem", fontWeight: 700, color: tone.color, bgcolor: tone.bg, border: `1px solid ${tone.border}` }} />
      <Typography sx={{ fontSize: "0.64rem", color: T.faint, mt: 0.25 }}>{fmtDate(row.passwordUpdatedAt)}</Typography>
    </Box>
  );
};

const CredentialEmailSender = () => {
  const [settings, setSettings] = useState({ enabled: false, pendingDays: 30 });
  const [roster, setRoster] = useState([]);
  const [log, setLog] = useState([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null); // { severity, text }

  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selected, setSelected] = useState(() => new Set());
  const [level, setLevel] = useState("mid");
  const [tab, setTab] = useState("employees");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [logPage, setLogPage] = useState(0);
  const [logRowsPerPage, setLogRowsPerPage] = useState(10);

  const [editing, setEditing] = useState(null); // { employeeNumber, value }
  const [savingEmail, setSavingEmail] = useState(false);

  const [prepDlg, setPrepDlg] = useState({ open: false, running: false, results: null });
  const [sendDlg, setSendDlg] = useState({ open: false, loading: false, sending: false, plan: null, results: null, confirm: "" });

  const api = useCallback((path) => `${API_BASE_URL}${path}`, []);

  const loadSettings = useCallback(async () => {
    try {
      const r = await axios.get(api("/credentials/settings"), getAuthHeaders());
      setSettings(r.data);
    } catch {
      setNotice({ severity: "error", text: "Could not load the email sender settings." });
    }
  }, [api]);

  const loadRoster = useCallback(async (retry = true) => {
    setLoading(true);
    try {
      const r = await axios.get(api("/credentials/roster"), getAuthHeaders());
      setRoster(Array.isArray(r.data) ? r.data : []);
      setNotice((n) => (n && n.text.startsWith("Could not load the employee list") ? null : n));
    } catch (err) {
      if (retry) {
        setTimeout(() => loadRoster(false), 1500);
        return;
      }
      const reason = err.response?.data?.details || err.response?.data?.error || err.message;
      setNotice({ severity: "error", text: `Could not load the employee list. ${reason || ""}`.trim() });
    } finally {
      setLoading(false);
    }
  }, [api]);

  const loadLog = useCallback(async () => {
    try {
      const r = await axios.get(api("/credentials/log?limit=100"), getAuthHeaders());
      setLog(Array.isArray(r.data) ? r.data : []);
    } catch {
      /* the log is secondary */
    }
  }, [api]);

  useEffect(() => {
    loadSettings();
    loadRoster();
    loadLog();
  }, [loadSettings, loadRoster, loadLog]);

  const departments = useMemo(
    () => [...new Set(roster.map((r) => r.department).filter(Boolean))].sort(),
    [roster],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return roster.filter((r) => {
      if (deptFilter && r.department !== deptFilter) return false;
      if (statusFilter === "never" && (r.sendCount > 0 || r.pending)) return false;
      if (statusFilter === "pending" && !r.pending) return false;
      if (statusFilter === "sent" && !(r.sendCount > 0)) return false;
      if (statusFilter === "noemail" && r.email) return false;
      if (!term) return true;
      return (
        (r.fullName || "").toLowerCase().includes(term) ||
        String(r.employeeNumber).toLowerCase().includes(term) ||
        (r.email || "").toLowerCase().includes(term)
      );
    });
  }, [roster, search, deptFilter, statusFilter]);

  // Back to the first page whenever the filters change the result set
  useEffect(() => { setPage(0); }, [search, deptFilter, statusFilter]);

  const selectedRows = useMemo(() => roster.filter((r) => selected.has(r.employeeNumber)), [roster, selected]);
  const prepareTargets = selectedRows.filter((r) => !r.pending);
  const sendTargets = selectedRows.filter((r) => r.pending && EMAIL_RE.test(r.email || ""));

  const allFilteredSelected = filtered.length > 0 && filtered.every((r) => selected.has(r.employeeNumber));
  const someFilteredSelected = filtered.some((r) => selected.has(r.employeeNumber));

  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) filtered.forEach((r) => next.delete(r.employeeNumber));
      else filtered.forEach((r) => next.add(r.employeeNumber));
      return next;
    });

  const toggleOne = (emp) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(emp)) next.delete(emp);
      else next.add(emp);
      return next;
    });

  // ── Settings ────────────────────────────────────────────────────────────────
  const saveSettings = async (patch) => {
    try {
      const r = await axios.put(api("/credentials/settings"), patch, getAuthHeaders());
      setSettings(r.data);
      setNotice(null);
      if (patch.enabled !== undefined) {
        window.dispatchEvent(new CustomEvent("hris-credential-sender", { detail: { enabled: !!r.data.enabled } }));
      }
    } catch (err) {
      setNotice({ severity: "error", text: err.response?.data?.error || "Failed to save the setting." });
    }
  };

  // ── Email edit ──────────────────────────────────────────────────────────────
  const saveEmail = async () => {
    if (!editing) return;
    const value = editing.value.trim();
    if (value && !EMAIL_RE.test(value)) {
      setNotice({ severity: "error", text: "Enter a valid email address." });
      return;
    }
    setSavingEmail(true);
    try {
      await axios.put(api(`/users/${encodeURIComponent(editing.employeeNumber)}/email`), { email: value }, getAuthHeaders());
      setRoster((prev) => prev.map((r) => (r.employeeNumber === editing.employeeNumber ? { ...r, email: value } : r)));
      setEditing(null);
      setNotice(null);
    } catch (err) {
      setNotice({ severity: "error", text: err.response?.data?.error || "Failed to update the email." });
    } finally {
      setSavingEmail(false);
    }
  };

  // ── Prepare ─────────────────────────────────────────────────────────────────
  const runPrepare = async () => {
    setPrepDlg((d) => ({ ...d, running: true }));
    const results = [];
    try {
      for (const part of chunk(prepareTargets.map((r) => r.employeeNumber), BATCH)) {
        const r = await axios.post(api("/credentials/prepare"), { employeeNumbers: part, level }, getAuthHeaders());
        results.push(...(r.data.results || []));
      }
    } catch (err) {
      results.push({ employeeNumber: "—", status: "failed", reason: err.response?.data?.error || "Request failed" });
    }
    setPrepDlg({ open: true, running: false, results });
    loadRoster();
  };

  // ── Send ────────────────────────────────────────────────────────────────────
  const openSend = async () => {
    setSendDlg({ open: true, loading: true, sending: false, plan: null, results: null, confirm: "" });
    const plan = [];
    try {
      for (const part of chunk(sendTargets.map((r) => r.employeeNumber), BATCH)) {
        const r = await axios.post(api("/credentials/send"), { employeeNumbers: part, dryRun: true }, getAuthHeaders());
        plan.push(...(r.data.results || []));
      }
    } catch (err) {
      plan.push({ employeeNumber: "—", status: "skipped", reason: err.response?.data?.error || "Preview failed" });
    }
    setSendDlg((d) => ({ ...d, loading: false, plan }));
  };

  const wouldSend = (sendDlg.plan || []).filter((p) => p.status === "would-send");

  const runSend = async () => {
    setSendDlg((d) => ({ ...d, sending: true }));
    const results = [];
    try {
      for (const part of chunk(wouldSend.map((p) => p.employeeNumber), BATCH)) {
        const r = await axios.post(api("/credentials/send"), { employeeNumbers: part }, getAuthHeaders());
        results.push(...(r.data.results || []));
      }
    } catch (err) {
      results.push({ employeeNumber: "—", status: "failed", reason: err.response?.data?.error || "Request failed" });
    }
    setSendDlg((d) => ({ ...d, sending: false, results }));
    setSelected(new Set());
    loadRoster();
    loadLog();
  };

  const closeSend = () => setSendDlg({ open: false, loading: false, sending: false, plan: null, results: null, confirm: "" });
  const nameOf = (emp) => roster.find((r) => r.employeeNumber === emp)?.fullName || emp;

  const th = { fontSize: "0.62rem", fontWeight: 800, color: T.faint, letterSpacing: "0.08em", textTransform: "uppercase", py: 0.9, px: 1.25, textAlign: "left", whiteSpace: "nowrap" };
  const td = { fontSize: "0.76rem", color: T.text, py: 0.7, px: 1.25, borderTop: `1px solid ${T.divider}`, verticalAlign: "middle" };

  const pageRows = filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);
  const logRows = log.slice(logPage * logRowsPerPage, logPage * logRowsPerPage + logRowsPerPage);
  const paginationSx = {
    borderTop: `1px solid ${T.divider}`,
    "& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows": { fontSize: "0.74rem", fontWeight: 600 },
    "& .MuiTablePagination-toolbar": { minHeight: 44 },
  };

  const blockLabel = { fontSize: "0.64rem", fontWeight: 800, color: T.faint, letterSpacing: "0.08em", textTransform: "uppercase", mb: 0.75 };

  return (
    <SectionCard>
      <Box sx={{ px: 2.5, py: 1.25, borderBottom: `1px solid ${T.divider}`, display: "flex", alignItems: "center", gap: 1.25, bgcolor: T.accentFaint, minHeight: 44, flexWrap: "wrap" }}>
        <MailOutline sx={{ fontSize: 15, color: T.muted }} />
        <Typography sx={{ fontSize: "0.82rem", fontWeight: 800, color: T.text }}>Login credential emails</Typography>
        <Box sx={{ flex: 1 }} />
        <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontWeight: 600 }}>
          Sender {settings.enabled ? "enabled" : "disabled"}
        </Typography>
        <PillSwitch checked={!!settings.enabled} onChange={(e) => saveSettings({ enabled: e.target.checked })} />
      </Box>

      <Box sx={{
        p: 2.5, display: "grid", gap: 2.5, alignItems: "start",
        gridTemplateColumns: { xs: "1fr", lg: "340px minmax(0, 1fr)" },
      }}>
        {/* ── LEFT: sender setup and actions ── */}
        <Box sx={{ display: "flex", flexDirection: "column", gap: 1.75 }}>
          <Typography sx={{ fontSize: "0.76rem", color: T.muted, lineHeight: 1.6 }}>
            While the sender is disabled, no login credentials are emailed from registration, password reset or this list.
            Prepare the people you choose, review, then send. Nothing is sent without your confirmation.
          </Typography>

          {notice && (
            <Alert severity={notice.severity} sx={{ borderRadius: 2, fontSize: "0.76rem" }} onClose={() => setNotice(null)}>
              {notice.text}
            </Alert>
          )}

          <Box>
            <Typography sx={blockLabel}>Generated password lifetime</Typography>
            <Select
              size="small" fullWidth value={settings.pendingDays} sx={smallSelectSx}
              onChange={(e) => saveSettings({ pendingDays: Number(e.target.value) })}
            >
              {[...new Set([...DAY_OPTIONS, settings.pendingDays])].sort((a, b) => a - b).map((d) => (
                <MenuItem key={d} value={d} sx={{ fontSize: "0.78rem" }}>{d} days</MenuItem>
              ))}
            </Select>
            <Typography sx={{ fontSize: "0.68rem", color: T.faint, mt: 0.6, lineHeight: 1.5 }}>
              A generated password that was never sent is deleted after this long. Employees' own passwords never expire because of this.
            </Typography>
          </Box>

          <Box>
            <Typography sx={blockLabel}>Password strength</Typography>
            <Select size="small" fullWidth value={level} onChange={(e) => setLevel(e.target.value)} sx={smallSelectSx}>
              {LEVELS.map((l) => (
                <MenuItem key={l.value} value={l.value} sx={{ fontSize: "0.78rem" }}>{l.label} · {l.hint}</MenuItem>
              ))}
            </Select>
          </Box>

          <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}`, display: "flex", flexDirection: "column", gap: 1 }}>
            <Box>
              <Typography sx={{ fontSize: "0.8rem", fontWeight: 800, color: T.text }}>{selected.size} selected</Typography>
              <Typography sx={{ fontSize: "0.7rem", color: T.muted }}>
                {prepareTargets.length} to prepare · {sendTargets.length} ready to send
              </Typography>
            </Box>
            <AccentButton
              variant="outlined" size="small" fullWidth startIcon={<VpnKey sx={{ fontSize: "15px !important" }} />}
              disabled={prepareTargets.length === 0}
              onClick={() => setPrepDlg({ open: true, running: false, results: null })}
              sx={{ borderColor: T.accentBorder, color: T.accent, bgcolor: "#fff" }}
            >
              Prepare selected
            </AccentButton>
            <Tooltip title={!settings.enabled ? "Turn the sender on first" : ""}>
              <span>
                <AccentButton
                  variant="contained" size="small" fullWidth startIcon={<Send sx={{ fontSize: "15px !important" }} />}
                  disabled={sendTargets.length === 0}
                  onClick={openSend}
                  sx={{ bgcolor: T.accent, color: "#fff", "&:hover": { bgcolor: T.accentDark }, "&:disabled": { bgcolor: "#d8d2d2", color: "#8f8686" } }}
                >
                  Send selected…
                </AccentButton>
              </span>
            </Tooltip>
            {selected.size > 0 && (
              <Button size="small" onClick={() => setSelected(new Set())} sx={{ textTransform: "none", fontSize: "0.72rem", color: T.muted }}>
                Clear selection
              </Button>
            )}
          </Box>
        </Box>

        {/* ── RIGHT: employee table and email log ── */}
        <Box sx={{ minWidth: 0, border: `1px solid ${T.divider}`, borderRadius: 2, overflow: "hidden" }}>
          <Box sx={{ display: "flex", alignItems: "center", borderBottom: `1px solid ${T.divider}`, pr: 1, bgcolor: "#fff" }}>
            <Tabs
              value={tab}
              onChange={(_, v) => {
                setTab(v);
                // Resets and sends made in the Reset password tab change the list and the log
                loadSettings();
                if (v !== "reset") { loadRoster(); loadLog(); }
              }}
              sx={{ flex: 1, minHeight: 40, "& .MuiTabs-indicator": { bgcolor: T.accent, height: 2.5 } }}
            >
              <Tab value="employees" label={`Employees (${roster.length})`} sx={{ minHeight: 40, textTransform: "none", fontSize: "0.78rem", fontWeight: 700, "&.Mui-selected": { color: T.accent } }} />
              <Tab value="log" label={`Email log (${log.length})`} sx={{ minHeight: 40, textTransform: "none", fontSize: "0.78rem", fontWeight: 700, "&.Mui-selected": { color: T.accent } }} />
              <Tab value="reset" label="Reset password" sx={{ minHeight: 40, textTransform: "none", fontSize: "0.78rem", fontWeight: 700, "&.Mui-selected": { color: T.accent } }} />
            </Tabs>
            <Tooltip title="Reload">
              <IconButton size="small" onClick={() => { loadRoster(); loadLog(); }} sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: 2 }}>
                {loading ? <CircularProgress size={14} sx={{ color: T.accent }} /> : <Refresh sx={{ fontSize: 16 }} />}
              </IconButton>
            </Tooltip>
          </Box>

          {tab === "employees" && (
            <Box sx={{ height: TAB_HEIGHT, display: "flex", flexDirection: "column" }}>
              <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center", p: 1.25 }}>
                <TextField
                  size="small" placeholder="Search name, employee number or email…" value={search}
                  onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 220, flex: 1 }}
                  InputProps={{
                    startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 16, color: T.faint }} /></InputAdornment>,
                    sx: { fontSize: "0.8rem", borderRadius: 2 },
                  }}
                />
                <Select size="small" displayEmpty value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} sx={{ ...smallSelectSx, minWidth: 150 }}>
                  <MenuItem value="" sx={{ fontSize: "0.78rem" }}>All departments</MenuItem>
                  {departments.map((d) => <MenuItem key={d} value={d} sx={{ fontSize: "0.78rem" }}>{d}</MenuItem>)}
                </Select>
                <Select size="small" displayEmpty value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} sx={{ ...smallSelectSx, minWidth: 150 }}>
                  <MenuItem value="" sx={{ fontSize: "0.78rem" }}>All statuses</MenuItem>
                  <MenuItem value="never" sx={{ fontSize: "0.78rem" }}>Not prepared / never sent</MenuItem>
                  <MenuItem value="pending" sx={{ fontSize: "0.78rem" }}>Ready to send</MenuItem>
                  <MenuItem value="sent" sx={{ fontSize: "0.78rem" }}>Already sent</MenuItem>
                  <MenuItem value="noemail" sx={{ fontSize: "0.78rem" }}>No email</MenuItem>
                </Select>
              </Box>

              <Box sx={{
                flex: 1, minHeight: 0, overflow: "auto", borderTop: `1px solid ${T.divider}`,
                "&::-webkit-scrollbar": { width: 4, height: 4 },
                "&::-webkit-scrollbar-thumb": { bgcolor: T.accentBorder, borderRadius: 2 },
              }}>
                <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: 900 }}>
                  <Box component="thead" sx={{ position: "sticky", top: 0, bgcolor: "#fff", zIndex: 1, boxShadow: `0 1px 0 ${T.divider}` }}>
                    <Box component="tr">
                      <Box component="th" sx={{ ...th, width: 40 }}>
                        <Tooltip title={`Select all ${filtered.length} matching (every page)`}>
                          <span>
                            <Checkbox
                              size="small" checked={allFilteredSelected} indeterminate={!allFilteredSelected && someFilteredSelected}
                              onChange={toggleAll} sx={{ p: 0.25, color: T.accentBorder, "&.Mui-checked, &.MuiCheckbox-indeterminate": { color: T.accent } }}
                            />
                          </span>
                        </Tooltip>
                      </Box>
                      {["Emp. No", "Name", "Department", "Email", "Password", "Status", "Last sent"].map((h) => (
                        <Box component="th" key={h} sx={th}>{h}</Box>
                      ))}
                    </Box>
                  </Box>
                  <Box component="tbody">
                    {filtered.length === 0 && (
                      <Box component="tr">
                        <Box component="td" colSpan={8} sx={{ ...td, textAlign: "center", color: T.muted, py: 3 }}>
                          {loading ? "Loading…" : "No employees match."}
                        </Box>
                      </Box>
                    )}
                    {pageRows.map((r) => {
                      const isEditing = editing?.employeeNumber === r.employeeNumber;
                      return (
                        <Box component="tr" key={r.employeeNumber} sx={{ "&:hover": { bgcolor: T.accentFaint } }}>
                          <Box component="td" sx={td}>
                            <Checkbox
                              size="small" checked={selected.has(r.employeeNumber)} onChange={() => toggleOne(r.employeeNumber)}
                              sx={{ p: 0.25, color: T.accentBorder, "&.Mui-checked": { color: T.accent } }}
                            />
                          </Box>
                          <Box component="td" sx={{ ...td, fontFamily: "ui-monospace, Menlo, Consolas, monospace", color: T.muted }}>{r.employeeNumber}</Box>
                          <Box component="td" sx={{ ...td, fontWeight: 600 }}>{r.fullName || "—"}</Box>
                          <Box component="td" sx={td}>{r.department || "—"}</Box>
                          <Box component="td" sx={{ ...td, minWidth: 220 }}>
                            {isEditing ? (
                              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                                <TextField
                                  size="small" autoFocus value={editing.value} type="email"
                                  onChange={(e) => setEditing({ ...editing, value: e.target.value })}
                                  onKeyDown={(e) => { if (e.key === "Enter") saveEmail(); if (e.key === "Escape") setEditing(null); }}
                                  InputProps={{ sx: { fontSize: "0.76rem", borderRadius: 1.5 } }} sx={{ flex: 1 }}
                                />
                                <IconButton size="small" onClick={saveEmail} disabled={savingEmail} sx={{ color: T.green }}>
                                  {savingEmail ? <CircularProgress size={13} /> : <CheckIcon sx={{ fontSize: 16 }} />}
                                </IconButton>
                                <IconButton size="small" onClick={() => setEditing(null)} sx={{ color: T.muted }}>
                                  <CloseIcon sx={{ fontSize: 16 }} />
                                </IconButton>
                              </Box>
                            ) : (
                              <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                                <Typography sx={{ fontSize: "0.76rem", color: r.email ? T.text : T.faint, fontStyle: r.email ? "normal" : "italic", flex: 1, wordBreak: "break-all" }}>
                                  {r.email || "No email"}
                                </Typography>
                                <Tooltip title="Edit email">
                                  <IconButton size="small" onClick={() => setEditing({ employeeNumber: r.employeeNumber, value: r.email || "" })} sx={{ color: T.muted, "&:hover": { color: T.accent } }}>
                                    <EditIcon sx={{ fontSize: 14 }} />
                                  </IconButton>
                                </Tooltip>
                              </Box>
                            )}
                          </Box>
                          <Box component="td" sx={td}><PasswordChip row={r} /></Box>
                          <Box component="td" sx={td}><StatusChip row={r} /></Box>
                          <Box component="td" sx={{ ...td, color: T.muted, whiteSpace: "nowrap" }}>{fmtDate(r.lastSentAt)}</Box>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              </Box>
              <TablePagination
                component="div" count={filtered.length} page={page}
                onPageChange={(_, p) => setPage(p)}
                rowsPerPage={rowsPerPage}
                onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
                rowsPerPageOptions={[10, 25, 50]}
                sx={paginationSx}
              />
              <Typography sx={{ fontSize: "0.68rem", color: T.faint, px: 1.5, pb: 1 }}>
                Editing an email here updates the login email and the personal information record together.
              </Typography>
            </Box>
          )}

          {tab === "reset" && (
            <Box sx={{ height: TAB_HEIGHT, overflow: "auto" }}>
              <ResetPassword embedded />
            </Box>
          )}

          {tab === "log" && (
            <Box sx={{ height: TAB_HEIGHT, display: "flex", flexDirection: "column" }}>
              <Box sx={{ flex: 1, minHeight: 0, overflow: "auto" }}>
                <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
                  <Box component="thead" sx={{ position: "sticky", top: 0, bgcolor: "#fff", zIndex: 1, boxShadow: `0 1px 0 ${T.divider}` }}>
                    <Box component="tr">
                      {["When", "Employee", "Sent to", "Result", "By"].map((h) => <Box component="th" key={h} sx={th}>{h}</Box>)}
                    </Box>
                  </Box>
                  <Box component="tbody">
                    {log.length === 0 && (
                      <Box component="tr"><Box component="td" colSpan={5} sx={{ ...td, color: T.muted, textAlign: "center", py: 3 }}>Nothing has been sent yet.</Box></Box>
                    )}
                    {logRows.map((l) => (
                      <Box component="tr" key={l.id}>
                        <Box component="td" sx={{ ...td, color: T.muted, whiteSpace: "nowrap" }}>{fmtDate(l.sent_at)}</Box>
                        <Box component="td" sx={td}>{l.fullName || l.employeeNumber} <span style={{ color: T.faint }}>#{l.employeeNumber}</span></Box>
                        <Box component="td" sx={td}>{l.email || "—"}</Box>
                        <Box component="td" sx={{ ...td, fontWeight: 700, color: l.status === "sent" ? T.green : T.red }}>
                          {l.status === "sent" ? "Sent" : `Failed${l.error ? ` — ${l.error}` : ""}`}
                        </Box>
                        <Box component="td" sx={{ ...td, color: T.muted }}>{l.sent_by || "—"}</Box>
                      </Box>
                    ))}
                  </Box>
                </Box>
              </Box>
              <TablePagination
                component="div" count={log.length} page={logPage}
                onPageChange={(_, p) => setLogPage(p)}
                rowsPerPage={logRowsPerPage}
                onRowsPerPageChange={(e) => { setLogRowsPerPage(parseInt(e.target.value, 10)); setLogPage(0); }}
                rowsPerPageOptions={[10, 25, 50]}
                sx={paginationSx}
              />
            </Box>
          )}
        </Box>
      </Box>

      {/* Prepare dialog */}
      <Dialog open={prepDlg.open} onClose={prepDlg.running ? undefined : () => setPrepDlg({ open: false, running: false, results: null })} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: "1rem", fontWeight: 800 }}>
          {prepDlg.results ? "Preparation finished" : `Prepare ${prepareTargets.length} account${prepareTargets.length === 1 ? "" : "s"}?`}
        </DialogTitle>
        <DialogContent>
          {!prepDlg.results ? (
            <Typography sx={{ fontSize: "0.85rem", color: T.muted, lineHeight: 1.6 }}>
              A new {LEVELS.find((l) => l.value === level)?.label.toLowerCase()}-strength password is generated for each selected
              account that still uses the surname default. <b>Nothing is emailed.</b> Accounts whose password was changed
              by the employee are skipped and never overwritten.
            </Typography>
          ) : (
            <Box sx={{ maxHeight: 300, overflow: "auto" }}>
              <Typography sx={{ fontSize: "0.82rem", mb: 1 }}>
                <b>{prepDlg.results.filter((x) => x.status === "prepared").length}</b> prepared,{" "}
                <b>{prepDlg.results.filter((x) => x.status !== "prepared").length}</b> skipped.
              </Typography>
              {prepDlg.results.filter((x) => x.status !== "prepared").map((x) => (
                <Typography key={x.employeeNumber} sx={{ fontSize: "0.76rem", color: T.muted, py: 0.25 }}>
                  {nameOf(x.employeeNumber)} — {x.reason}
                </Typography>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          {!prepDlg.results ? (
            <>
              <Button onClick={() => setPrepDlg({ open: false, running: false, results: null })} disabled={prepDlg.running} sx={{ textTransform: "none" }}>Cancel</Button>
              <AccentButton variant="contained" onClick={runPrepare} disabled={prepDlg.running} sx={{ bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}
                startIcon={prepDlg.running ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : null}>
                {prepDlg.running ? "Preparing…" : "Prepare"}
              </AccentButton>
            </>
          ) : (
            <AccentButton variant="contained" onClick={() => setPrepDlg({ open: false, running: false, results: null })} sx={{ bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}>Done</AccentButton>
          )}
        </DialogActions>
      </Dialog>

      {/* Send dialog */}
      <Dialog open={sendDlg.open} onClose={sendDlg.sending ? undefined : closeSend} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: "1rem", fontWeight: 800 }}>
          {sendDlg.results ? "Sending finished" : "Send login credentials by email"}
        </DialogTitle>
        <DialogContent>
          {sendDlg.loading && (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1, py: 2 }}>
              <CircularProgress size={16} sx={{ color: T.accent }} />
              <Typography sx={{ fontSize: "0.84rem", color: T.muted }}>Checking who can be emailed…</Typography>
            </Box>
          )}

          {!sendDlg.loading && sendDlg.plan && !sendDlg.results && (
            <>
              {!settings.enabled && (
                <Alert severity="warning" sx={{ mb: 1.5, borderRadius: 2, fontSize: "0.78rem" }}>
                  The sender is disabled. Turn it on to send.
                </Alert>
              )}
              <Typography sx={{ fontSize: "0.84rem", mb: 1 }}>
                <b>{wouldSend.length}</b> email{wouldSend.length === 1 ? "" : "s"} will be sent to:
              </Typography>
              <Box sx={{ maxHeight: 200, overflow: "auto", border: `1px solid ${T.divider}`, borderRadius: 2, p: 1, mb: 1.5 }}>
                {wouldSend.map((p) => (
                  <Typography key={p.employeeNumber} sx={{ fontSize: "0.76rem", py: 0.2 }}>
                    {p.fullName || p.employeeNumber} <span style={{ color: T.faint }}>— {p.email}</span>
                  </Typography>
                ))}
                {wouldSend.length === 0 && <Typography sx={{ fontSize: "0.76rem", color: T.muted }}>Nobody can be emailed from this selection.</Typography>}
              </Box>
              {sendDlg.plan.some((p) => p.status === "skipped") && (
                <Box sx={{ mb: 1.5 }}>
                  <Typography sx={{ fontSize: "0.74rem", fontWeight: 700, color: T.amber, mb: 0.25 }}>Skipped</Typography>
                  {sendDlg.plan.filter((p) => p.status === "skipped").map((p) => (
                    <Typography key={p.employeeNumber} sx={{ fontSize: "0.72rem", color: T.muted }}>
                      {p.fullName || nameOf(p.employeeNumber)} — {p.reason}
                    </Typography>
                  ))}
                </Box>
              )}
              {wouldSend.length > 0 && (
                <>
                  <Typography sx={{ fontSize: "0.78rem", color: T.muted, mb: 0.75 }}>
                    To confirm, type the number of emails (<b>{wouldSend.length}</b>):
                  </Typography>
                  <TextField
                    size="small" value={sendDlg.confirm} autoFocus
                    onChange={(e) => setSendDlg((d) => ({ ...d, confirm: e.target.value }))}
                    inputProps={{ inputMode: "numeric" }} sx={{ width: 120 }}
                  />
                </>
              )}
            </>
          )}

          {sendDlg.results && (
            <Box sx={{ maxHeight: 320, overflow: "auto" }}>
              <Typography sx={{ fontSize: "0.84rem", mb: 1 }}>
                <b>{sendDlg.results.filter((r) => r.status === "sent").length}</b> sent,{" "}
                <b>{sendDlg.results.filter((r) => r.status === "failed").length}</b> failed,{" "}
                <b>{sendDlg.results.filter((r) => r.status === "skipped").length}</b> skipped.
              </Typography>
              {sendDlg.results.filter((r) => r.status !== "sent").map((r) => (
                <Typography key={r.employeeNumber} sx={{ fontSize: "0.74rem", color: r.status === "failed" ? T.red : T.muted, py: 0.2 }}>
                  {r.fullName || nameOf(r.employeeNumber)} — {r.reason}
                </Typography>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          {!sendDlg.results ? (
            <>
              <Button onClick={closeSend} disabled={sendDlg.sending} sx={{ textTransform: "none" }}>Cancel</Button>
              <AccentButton
                variant="contained" onClick={runSend}
                disabled={sendDlg.sending || sendDlg.loading || !settings.enabled || wouldSend.length === 0 || sendDlg.confirm.trim() !== String(wouldSend.length)}
                startIcon={sendDlg.sending ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : <Send sx={{ fontSize: "15px !important" }} />}
                sx={{ bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark }, "&:disabled": { bgcolor: "#d8d2d2", color: "#8f8686" } }}
              >
                {sendDlg.sending ? "Sending…" : `Send ${wouldSend.length} email${wouldSend.length === 1 ? "" : "s"}`}
              </AccentButton>
            </>
          ) : (
            <AccentButton variant="contained" onClick={closeSend} sx={{ bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}>Done</AccentButton>
          )}
        </DialogActions>
      </Dialog>
    </SectionCard>
  );
};

export default CredentialEmailSender;
