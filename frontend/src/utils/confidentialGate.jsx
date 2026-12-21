import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Typography,
  Box,
  CircularProgress,
} from "@mui/material";
import { LockOutlined } from "@mui/icons-material";
import API_BASE_URL from "../apiConfig";
import { getAuthHeaders } from "./auth";

const ACCENT = "#6d2323";
const ACCENT_DARK = "#5a1d1d";

// Admin Security > "Actions that ask for it". Used when the setting cannot be read.
const DEFAULT_ACTIONS = { exportPayroll: true, editSalary: true, changeRoles: false };

const isProtected = async (actionKey) => {
  try {
    const res = await fetch(`${API_BASE_URL}/api/system-settings/confidential_password_actions`);
    if (res.ok) {
      const data = await res.json();
      if (data?.setting_value) {
        return { ...DEFAULT_ACTIONS, ...JSON.parse(data.setting_value) }[actionKey] === true;
      }
    }
  } catch {
    /* fall back to the defaults */
  }
  return DEFAULT_ACTIONS[actionKey] === true;
};

const GateDialog = ({ purpose, onDone }) => {
  const [open, setOpen] = useState(true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [temp, setTemp] = useState(null);

  // The rotating temporary password is shown to admin roles, as in the other unlock dialogs
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      axios
        .get(`${API_BASE_URL}/api/confidential-password/temporary`, getAuthHeaders())
        .then((r) => { if (!cancelled) setTemp(r.data); })
        .catch(() => { if (!cancelled) setTemp(null); });
    load();
    const timer = setInterval(load, 60 * 1000);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  const close = (ok) => {
    setOpen(false);
    setTimeout(() => onDone(ok), 0);
  };

  const submit = async () => {
    if (!password) { setError("Enter the confidential password."); return; }
    setBusy(true);
    setError("");
    try {
      const r = await axios.post(
        `${API_BASE_URL}/api/confidential-password/verify`,
        { password, purpose },
        getAuthHeaders(),
      );
      if (r.data?.verified) close(true);
      else { setError("Password verification failed."); setPassword(""); }
    } catch (err) {
      setError(err.response?.data?.error || "Failed to verify the password.");
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => (busy ? undefined : close(false))} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1.25, fontSize: "1rem", fontWeight: 800 }}>
        <LockOutlined sx={{ color: ACCENT }} /> Confidential password
      </DialogTitle>
      <DialogContent>
        <Typography sx={{ fontSize: "0.84rem", color: "#6b6b6b", mb: 1.5, lineHeight: 1.6 }}>
          This action is protected. Enter the confidential password to {purpose}.
        </Typography>
        {temp?.password && (
          <Box sx={{ mb: 1.5, p: 1.25, borderRadius: 2, bgcolor: "rgba(109,35,35,0.06)", border: "1px solid rgba(109,35,35,0.14)", display: "flex", alignItems: "center", gap: 1 }}>
            <Typography sx={{ fontSize: "0.72rem", color: "#6b6b6b" }}>Temporary password</Typography>
            <Typography sx={{ fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontWeight: 800, fontSize: "0.9rem", color: ACCENT, flex: 1 }}>{temp.password}</Typography>
            <Button size="small" onClick={() => setPassword(temp.password)} sx={{ textTransform: "none", fontWeight: 700, color: ACCENT }}>Use</Button>
          </Box>
        )}
        <TextField
          autoFocus fullWidth size="small" type="password" label="Confidential password"
          value={password} onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
          error={!!error} helperText={error}
        />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={() => close(false)} disabled={busy} sx={{ textTransform: "none", color: "#6b6b6b" }}>Cancel</Button>
        <Button
          variant="contained" disableElevation onClick={submit} disabled={busy}
          startIcon={busy ? <CircularProgress size={14} sx={{ color: "#fff" }} /> : null}
          sx={{ textTransform: "none", fontWeight: 700, bgcolor: ACCENT, "&:hover": { bgcolor: ACCENT_DARK } }}
        >
          {busy ? "Checking…" : "Confirm"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

/**
 * Asks for the confidential password before a protected action, when an admin has it switched
 * on under Admin Security > "Actions that ask for it". Resolves true to go ahead, false if the
 * person cancelled. Use it at the top of a handler:
 *   if (!(await requireConfidential('exportPayroll', 'export payroll data'))) return;
 * actionKey: 'exportPayroll' | 'editSalary' | 'changeRoles'
 */
export const requireConfidential = async (actionKey, purpose) => {
  if (!(await isProtected(actionKey))) return true;
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const finish = (ok) => {
      root.unmount();
      host.remove();
      resolve(ok);
    };
    root.render(<GateDialog purpose={purpose} onDone={finish} />);
  });
};
