import React, { useState, useEffect } from "react";
import {
  Box, Typography, Modal, Fade, Paper, IconButton, Button,
  Checkbox, FormControlLabel, CircularProgress, TextField, Alert,
} from "@mui/material";
import { Block as BlockIcon, Close } from "@mui/icons-material";

const T = {
  accentFaint:  "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  divider:      "rgba(0,0,0,0.08)",
  text:         "#1a1a1a",
  muted:        "#6b6b6b",
  faint:        "#a0a0a0",
  poppins:      "'Poppins', sans-serif",
};

/** A void must say why. Kept short enough to read in the history, long enough to mean something. */
export const MIN_VOID_REASON = 5;
const MAX_VOID_REASON = 500;

const RollbackItem = ({ tone, children }) => (
  <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start", py: 0.5 }}>
    <Box component="span" aria-hidden="true" sx={{ mt: "6px", width: 6, height: 6, borderRadius: "50%", flexShrink: 0, bgcolor: tone === "undo" ? "#c62828" : "#2e7d32" }} />
    <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.poppins, lineHeight: 1.45 }}>{children}</Typography>
  </Box>
);

/**
 * Confirm dialog for voiding the current Service Credit / CTO period (server: DELETE …/:id/void-period).
 * Same layout as Leave Assignment's VoidRollbackModal. Needs a reason and an explicit checkbox;
 * onConfirm receives the trimmed reason.
 *
 * @param {string}   moduleLabel  "Service Credit" | "CTO"
 * @param {string}   periodText   e.g. "October 2026"
 * @param {string}   employeeName shown under the title
 * @param {string[]} rollsBack    items that will be voided
 * @param {string[]} stays        items that are kept
 * @param {string}   error        message from the server, shown inside the dialog
 */
const VoidPeriodModal = ({
  open, onClose, onConfirm, loading = false, error = "",
  moduleLabel, periodText, employeeName = "", rollsBack = [], stays = [],
}) => {
  const [agreed, setAgreed] = useState(false);
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) { setAgreed(false); setReason(""); }
  }, [open, periodText, employeeName]);

  const reasonOk = reason.trim().length >= MIN_VOID_REASON;
  const sectionSx = { fontSize: "0.62rem", fontWeight: 600, color: T.faint, textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: T.poppins, mb: 0.5 };

  return (
    <Modal open={open} onClose={!loading ? onClose : undefined} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2, zIndex: 1400 }}>
      <Fade in={open}>
        <Paper
          elevation={0}
          role="alertdialog"
          aria-labelledby="void-period-title"
          sx={{ width: "100%", maxWidth: 500, maxHeight: "92vh", display: "flex", flexDirection: "column", borderRadius: "10px", overflow: "hidden", fontFamily: T.poppins, border: "1px solid rgba(0,0,0,0.1)", boxShadow: "0 12px 40px rgba(0,0,0,0.14)" }}
        >
          <Box sx={{ px: 3, py: 2, display: "flex", alignItems: "center", gap: 1.5, borderBottom: `1px solid ${T.divider}`, bgcolor: "#fafbfc" }}>
            <Box sx={{ width: 36, height: 36, borderRadius: "8px", bgcolor: "rgba(198,40,40,0.08)", border: "1px solid rgba(198,40,40,0.25)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <BlockIcon sx={{ fontSize: 18, color: "#c62828" }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography id="void-period-title" sx={{ fontWeight: 600, fontSize: "0.95rem", color: T.text, fontFamily: T.poppins, lineHeight: 1.25 }}>
                Void {moduleLabel} period
              </Typography>
              <Typography sx={{ fontSize: "0.72rem", color: T.muted, fontFamily: T.poppins }}>
                {employeeName ? `${employeeName} · ` : ""}{periodText}
              </Typography>
            </Box>
            <IconButton onClick={onClose} disabled={loading} size="small" aria-label="Close" sx={{ color: T.muted, border: `1px solid ${T.divider}`, borderRadius: "6px", "&:hover": { bgcolor: "#fff" } }}>
              <Close sx={{ fontSize: 16 }} />
            </IconButton>
          </Box>

          <Box sx={{ px: 3, py: 2.25, overflowY: "auto" }}>
            <Typography sx={sectionSx}>Will be voided</Typography>
            {rollsBack.map((item) => <RollbackItem key={item} tone="undo">{item}</RollbackItem>)}

            <Typography sx={{ ...sectionSx, mt: 1.5 }}>Stays</Typography>
            {stays.map((item) => <RollbackItem key={item} tone="keep">{item}</RollbackItem>)}

            <Box sx={{ mt: 1.75, p: 1.25, borderRadius: "8px", bgcolor: T.accentFaint, border: `1px solid ${T.accentBorder}` }}>
              <Typography sx={{ fontSize: "0.74rem", color: T.muted, fontFamily: T.poppins, lineHeight: 1.45 }}>
                Balances are recalculated afterwards. This cannot be undone, and the void is recorded in the
                audit trail, the admin action trail and the employee's transaction history.
              </Typography>
            </Box>

            <TextField
              label="Reason for voiding"
              required
              fullWidth
              multiline
              minRows={2}
              maxRows={5}
              size="small"
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, MAX_VOID_REASON))}
              disabled={loading}
              placeholder="e.g. Entered for the wrong employee"
              error={reason.length > 0 && !reasonOk}
              helperText={
                reasonOk
                  ? `${reason.trim().length}/${MAX_VOID_REASON}`
                  : `A reason is required (at least ${MIN_VOID_REASON} characters). It is saved in the audit trail and the history.`
              }
              sx={{ mt: 1.75, "& .MuiOutlinedInput-root": { fontFamily: T.poppins, fontSize: "0.82rem", borderRadius: "8px" }, "& .MuiInputLabel-root": { fontFamily: T.poppins, fontSize: "0.82rem" }, "& .MuiFormHelperText-root": { fontFamily: T.poppins, fontSize: "0.68rem" } }}
            />

            <FormControlLabel
              sx={{ mt: 1.25, mr: 0, alignItems: "flex-start" }}
              control={
                <Checkbox
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  disabled={loading}
                  size="small"
                  sx={{ pt: 0.25, color: T.muted, "&.Mui-checked": { color: "#c62828" } }}
                />
              }
              label={
                <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.poppins, lineHeight: 1.45 }}>
                  I confirm that I want to void the {moduleLabel} period {periodText}
                  {employeeName ? ` for ${employeeName}` : ""}.
                </Typography>
              }
            />

            {error && <Alert severity="error" sx={{ mt: 1.5, borderRadius: "8px", fontFamily: T.poppins, fontSize: "0.78rem" }}>{error}</Alert>}
          </Box>

          <Box sx={{ px: 3, py: 1.5, display: "flex", justifyContent: "flex-end", gap: 1, borderTop: `1px solid ${T.divider}`, bgcolor: "#fafbfc" }}>
            <Button onClick={onClose} disabled={loading} sx={{ textTransform: "none", fontFamily: T.poppins, fontWeight: 600, fontSize: "0.8rem", color: T.muted }}>
              Cancel
            </Button>
            <Button
              variant="contained"
              onClick={() => onConfirm(reason.trim())}
              disabled={!agreed || !reasonOk || loading}
              startIcon={loading ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : <BlockIcon sx={{ fontSize: "15px !important" }} />}
              sx={{ textTransform: "none", fontFamily: T.poppins, fontWeight: 600, fontSize: "0.8rem", bgcolor: "#c62828", boxShadow: "none", borderRadius: "8px", "&:hover": { bgcolor: "#b71c1c", boxShadow: "none" } }}
            >
              {loading ? "Voiding…" : "Void period"}
            </Button>
          </Box>
        </Paper>
      </Fade>
    </Modal>
  );
};

export default VoidPeriodModal;
