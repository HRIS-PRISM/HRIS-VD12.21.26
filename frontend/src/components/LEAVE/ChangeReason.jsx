import React, { useState, useEffect } from "react";
import {
  Box, Typography, Modal, Fade, Paper, IconButton, Button,
  CircularProgress, TextField,
} from "@mui/material";
import { DeleteOutline as DeleteIcon, Close } from "@mui/icons-material";

const T = {
  divider: "rgba(0,0,0,0.08)",
  text:    "#1a1a1a",
  muted:   "#6b6b6b",
  poppins: "'Poppins', sans-serif",
};

/** Editing or deleting an assignment must say why; mirrors the server check. */
export const MIN_CHANGE_REASON = 5;
export const MAX_CHANGE_REASON = 500;
export const isReasonOk = (reason) => String(reason || "").trim().length >= MIN_CHANGE_REASON;

export const ChangeReasonField = ({ label = "Reason for this change", value, onChange, disabled, placeholder = "e.g. Corrected the credits entered by mistake", sx }) => {
  const ok = isReasonOk(value);
  return (
    <TextField
      label={label}
      required
      fullWidth
      multiline
      minRows={2}
      maxRows={5}
      size="small"
      value={value}
      onChange={(e) => onChange(e.target.value.slice(0, MAX_CHANGE_REASON))}
      disabled={disabled}
      placeholder={placeholder}
      error={value.length > 0 && !ok}
      helperText={
        ok
          ? `${value.trim().length}/${MAX_CHANGE_REASON}`
          : `A reason is required (at least ${MIN_CHANGE_REASON} characters). It is saved in the audit trail, admin action trail and transaction history.`
      }
      sx={{ "& .MuiOutlinedInput-root": { fontFamily: T.poppins, fontSize: "0.82rem", borderRadius: "8px" }, "& .MuiInputLabel-root": { fontFamily: T.poppins, fontSize: "0.82rem" }, "& .MuiFormHelperText-root": { fontFamily: T.poppins, fontSize: "0.68rem" }, ...sx }}
    />
  );
};

/** Replaces the plain "are you sure" prompt: removing an assignment period needs a reason.
 *  `details` is a list of [label, value] rows that spell out exactly what is affected. */
export const DeleteReasonModal = ({
  open, onClose, onConfirm, loading = false, title = "Remove leave period", description, details,
  reasonLabel = "Reason for removing", reasonPlaceholder = "e.g. Created for the wrong employee",
  confirmLabel = "Remove period", loadingLabel = "Removing…",
}) => {
  const [reason, setReason] = useState("");
  useEffect(() => { if (open) setReason(""); }, [open]);

  return (
    <Modal open={open} onClose={!loading ? onClose : undefined} sx={{ display: "flex", alignItems: "center", justifyContent: "center", p: 2, zIndex: 1500 }}>
      <Fade in={open}>
        <Paper elevation={0} role="alertdialog" aria-labelledby="delete-reason-title"
          sx={{ width: "100%", maxWidth: 460, borderRadius: "10px", overflow: "hidden", fontFamily: T.poppins, border: "1px solid rgba(0,0,0,0.1)", boxShadow: "0 12px 40px rgba(0,0,0,0.14)" }}>
          <Box sx={{ px: 3, py: 2, display: "flex", alignItems: "center", gap: 1.5, borderBottom: `1px solid ${T.divider}`, bgcolor: "#fafbfc" }}>
            <Box sx={{ width: 36, height: 36, borderRadius: "8px", bgcolor: "rgba(198,40,40,0.08)", border: "1px solid rgba(198,40,40,0.25)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <DeleteIcon sx={{ fontSize: 18, color: "#c62828" }} />
            </Box>
            <Typography id="delete-reason-title" sx={{ flex: 1, fontWeight: 600, fontSize: "0.95rem", color: T.text, fontFamily: T.poppins }}>{title}</Typography>
            <IconButton onClick={onClose} disabled={loading} size="small" aria-label="Close" sx={{ color: T.muted, border: `1px solid ${T.divider}`, borderRadius: "6px" }}>
              <Close sx={{ fontSize: 16 }} />
            </IconButton>
          </Box>
          <Box sx={{ px: 3, py: 2.25 }}>
            <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.poppins, lineHeight: 1.45, mb: 1.75 }}>
              {description || "This removes the leave period below from the employee's balance. This cannot be undone."}
            </Typography>
            {Array.isArray(details) && details.length > 0 && (
              <Box sx={{ mb: 1.75, border: `1px solid ${T.divider}`, borderRadius: "8px", overflow: "hidden" }}>
                {details.map(([label, value, tone], i) => (
                  <Box key={label} sx={{ display: "flex", justifyContent: "space-between", gap: 2, px: 1.5, py: 0.9, bgcolor: i % 2 ? "#fff" : "#fafbfc", borderTop: i ? `1px solid ${T.divider}` : "none" }}>
                    <Typography sx={{ fontSize: "0.74rem", color: T.muted, fontFamily: T.poppins }}>{label}</Typography>
                    <Typography sx={{ fontSize: "0.76rem", fontWeight: 600, textAlign: "right", fontFamily: T.poppins, color: tone === "danger" ? "#c62828" : T.text }}>{value}</Typography>
                  </Box>
                ))}
              </Box>
            )}
            <ChangeReasonField label={reasonLabel} value={reason} onChange={setReason} disabled={loading} placeholder={reasonPlaceholder} />
          </Box>
          <Box sx={{ px: 3, py: 1.5, display: "flex", justifyContent: "flex-end", gap: 1, borderTop: `1px solid ${T.divider}`, bgcolor: "#fafbfc" }}>
            <Button onClick={onClose} disabled={loading} sx={{ textTransform: "none", fontFamily: T.poppins, fontWeight: 600, fontSize: "0.8rem", color: T.muted }}>Cancel</Button>
            <Button variant="contained" onClick={() => onConfirm(reason.trim())} disabled={!isReasonOk(reason) || loading}
              startIcon={loading ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : <DeleteIcon sx={{ fontSize: "15px !important" }} />}
              sx={{ textTransform: "none", fontFamily: T.poppins, fontWeight: 600, fontSize: "0.8rem", bgcolor: "#c62828", boxShadow: "none", borderRadius: "8px", "&:hover": { bgcolor: "#b71c1c", boxShadow: "none" } }}>
              {loading ? loadingLabel : confirmLabel}
            </Button>
          </Box>
        </Paper>
      </Fade>
    </Modal>
  );
};
