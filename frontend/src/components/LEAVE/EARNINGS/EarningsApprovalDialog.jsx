import { useEffect, useState } from "react";
import axios from "axios";
import {
  Box,
  Typography,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
  TextField,
  Alert,
} from "@mui/material";
import {
  CheckCircleOutline as ApproveIcon,
  HourglassEmpty as PendingIcon,
  EventBusy as ClosedIcon,
  East as ArrowIcon,
} from "@mui/icons-material";
import API_BASE_URL from "../../../apiConfig";

const T = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  accentSoft: "rgba(109,35,35,0.07)",
  accentBorder: "rgba(109,35,35,0.16)",
  divider: "rgba(0,0,0,0.08)",
  surface: "#faf8f8",
  text: "#1a1a1a",
  muted: "#6b6b6b",
  faint: "#9a9a9a",
  ok: "#1b5e20",
  okBg: "rgba(46,125,50,0.1)",
  bad: "#b4283f",
  badBg: "rgba(180,40,63,0.08)",
  warn: "#8a5d06",
  warnBg: "#fff8e6",
  warnBorder: "#f3d38a",
  poppins: "'Poppins', sans-serif",
};

const TYPE_LABEL = { leave: "Leave", sc: "Service Credit", cto: "Compensatory Time Off" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m) => MONTHS[(parseInt(m, 10) || 1) - 1];

const authHeaders = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
const btn = { textTransform: "none", fontFamily: T.poppins, fontWeight: 700, borderRadius: "9px" };

const StepChip = ({ n, label, state }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 0.75, opacity: state === "todo" ? 0.55 : 1 }}>
    <Box
      sx={{
        width: 20, height: 20, borderRadius: "50%", display: "grid", placeItems: "center",
        fontSize: "0.66rem", fontWeight: 800, fontFamily: T.poppins,
        bgcolor: state === "done" ? "#fff" : state === "current" ? "#fff" : "rgba(255,255,255,0.25)",
        color: state === "todo" ? "#fff" : T.accent,
      }}
    >
      {state === "done" ? "✓" : n}
    </Box>
    <Typography sx={{ fontSize: "0.7rem", fontWeight: 700, color: "#fff", fontFamily: T.poppins }}>{label}</Typography>
  </Box>
);

/**
 * One modal for posted earnings:
 *  1. (only when the month is closed) post the earnings as an adjustment to the open month,
 *  2. approve or reject each pending earning on the spot, so it is not forgotten in Records.
 *
 * items:      [{ type: "leave" | "sc" | "cto", id, code, hours, note? }] already posted (pending)
 * adjustment: { requestedMonth, suggestedMonth, year, preview: [{ code, hours }], submit: async () => items }
 */
const EarningsApprovalDialog = ({ open, items: initialItems = [], adjustment = null, unit = "days", periodLabel = "", onClose, onDecided }) => {
  const [items, setItems] = useState([]);
  const [phase, setPhase] = useState("approve"); // "adjust" | "approve"
  const [state, setState] = useState({}); // "type:id" → { status, error }
  const [busy, setBusy] = useState(null); // key | "all" | "adjust"
  const [adjustError, setAdjustError] = useState("");
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!open) return;
    setItems(initialItems);
    setPhase(adjustment ? "adjust" : "approve");
    setState({});
    setBusy(null);
    setAdjustError("");
    setRejecting(null);
    setReason("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const keyOf = (it) => `${it.type}:${it.id}`;
  const days = (h) => `${(Number(h) / 8).toFixed(3)} d`;
  const hrs = (h) => `${Number(h).toFixed(3)} hrs`;
  const main = (h) => (unit === "days" ? days(h) : `${Number(h).toFixed(3)} h`);
  const sub = (h) => (unit === "days" ? hrs(h) : days(h));
  const pending = items.filter((it) => !state[keyOf(it)] || state[keyOf(it)].status === "error");
  const allDone = phase === "approve" && items.length > 0 && pending.length === 0;
  const approvedCount = items.filter((it) => state[keyOf(it)]?.status === "approved").length;

  const decide = (it, action, why) =>
    axios.patch(`${API_BASE_URL}/api/earnings/${it.type}/${it.id}/${action}`, action === "reject" ? { reason: why } : {}, authHeaders());

  const run = async (list, action, why) => {
    let changed = false;
    for (const it of list) {
      try {
        await decide(it, action, why);
        changed = true;
        setState((p) => ({ ...p, [keyOf(it)]: { status: action === "approve" ? "approved" : "rejected" } }));
      } catch (e) {
        setState((p) => ({ ...p, [keyOf(it)]: { status: "error", error: e?.response?.data?.error || e.message } }));
      }
    }
    if (changed && onDecided) onDecided();
  };

  const postAdjustment = async () => {
    setBusy("adjust");
    setAdjustError("");
    try {
      const posted = (await adjustment.submit()) || [];
      setItems((prev) => [...prev, ...posted]);
      setPhase("approve");
      if (onDecided) onDecided();
    } catch (e) {
      setAdjustError(e?.response?.data?.error || e.message || "Failed to post the adjustment.");
    }
    setBusy(null);
  };

  const approveOne = async (it) => {
    setBusy(keyOf(it));
    await run([it], "approve");
    setBusy(null);
  };
  const approveAll = async () => {
    setBusy("all");
    await run(pending, "approve");
    setBusy(null);
  };
  const confirmReject = async () => {
    if (!rejecting || !reason.trim()) return;
    setBusy(keyOf(rejecting));
    await run([rejecting], "reject", reason.trim());
    setBusy(null);
    setRejecting(null);
    setReason("");
  };

  const fromLabel = adjustment ? `${monthName(adjustment.requestedMonth)} ${adjustment.year}` : "";
  const toLabel = adjustment ? `${monthName(adjustment.suggestedMonth)} ${adjustment.year}` : "";

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      PaperProps={{ sx: { borderRadius: 3, overflow: "hidden", fontFamily: T.poppins } }}
    >
      {/* Header */}
      <DialogTitle sx={{ bgcolor: T.accent, color: "#fff", p: 0 }}>
        <Box sx={{ px: 2.5, pt: 1.75, pb: adjustment ? 1.25 : 1.75, display: "flex", alignItems: "center", gap: 1.25 }}>
          <Box sx={{ width: 34, height: 34, borderRadius: "10px", bgcolor: "rgba(255,255,255,0.15)", display: "grid", placeItems: "center", flexShrink: 0 }}>
            {phase === "adjust" ? <ClosedIcon sx={{ fontSize: 19 }} /> : <ApproveIcon sx={{ fontSize: 19 }} />}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: "0.98rem", fontWeight: 800, fontFamily: T.poppins, lineHeight: 1.25 }}>
              {phase === "adjust" ? "Period closed — post as adjustment" : "Approve posted earnings"}
            </Typography>
            <Typography sx={{ fontSize: "0.7rem", opacity: 0.8, fontFamily: T.poppins }}>
              {phase === "adjust" ? `${fromLabel} is closed · will be posted to ${toLabel}` : periodLabel}
            </Typography>
          </Box>
        </Box>
        {adjustment && (
          <Box sx={{ px: 2.5, pb: 1.25, display: "flex", alignItems: "center", gap: 1.25 }}>
            <StepChip n={1} label="Post adjustment" state={phase === "adjust" ? "current" : "done"} />
            <Box sx={{ flex: "0 0 28px", height: "1px", bgcolor: "rgba(255,255,255,0.35)" }} />
            <StepChip n={2} label="Approve" state={phase === "approve" ? (allDone ? "done" : "current") : "todo"} />
          </Box>
        )}
      </DialogTitle>

      <DialogContent sx={{ pt: "18px !important", pb: 1, bgcolor: "#fff" }}>
        {phase === "adjust" ? (
          <>
            <Typography sx={{ fontSize: "0.8rem", color: T.text, fontFamily: T.poppins, lineHeight: 1.6, mb: 1.5 }}>
              <b>{fromLabel}</b> is already closed. To keep balances correct, these earnings are posted as an{" "}
              <b>adjustment</b> to <b>{toLabel}</b>, labelled as missed {monthName(adjustment.requestedMonth)} earnings.
              You can approve them right after.
            </Typography>
            <Box sx={{ border: `1px solid ${T.divider}`, borderRadius: 2, overflow: "hidden" }}>
              <Box sx={{ px: 1.5, py: 0.75, bgcolor: T.surface, borderBottom: `1px solid ${T.divider}`, display: "flex", alignItems: "center", gap: 1 }}>
                <Typography sx={{ flex: 1, fontSize: "0.64rem", fontWeight: 700, color: T.muted, fontFamily: T.poppins, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  To post
                </Typography>
                <Typography sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.muted, fontFamily: T.poppins, display: "flex", alignItems: "center", gap: 0.5 }}>
                  {monthName(adjustment.requestedMonth)} <ArrowIcon sx={{ fontSize: 13 }} /> {monthName(adjustment.suggestedMonth)}
                </Typography>
              </Box>
              {(adjustment.preview || []).map((p) => (
                <Box key={p.code} sx={{ px: 1.5, py: 1, display: "flex", alignItems: "center", gap: 1.25, "&:not(:last-of-type)": { borderBottom: `1px solid ${T.divider}` } }}>
                  <Box sx={{ minWidth: 40, px: 0.75, py: 0.4, borderRadius: "7px", bgcolor: T.accentSoft, border: `1px solid ${T.accentBorder}`, textAlign: "center" }}>
                    <Typography sx={{ fontSize: "0.74rem", fontWeight: 800, color: T.accent, fontFamily: T.poppins }}>{p.code}</Typography>
                  </Box>
                  <Typography sx={{ flex: 1, fontSize: "0.76rem", color: T.muted, fontFamily: T.poppins }}>Adjustment · pending approval</Typography>
                  <Box sx={{ textAlign: "right" }}>
                    <Typography sx={{ fontSize: "0.9rem", fontWeight: 800, color: T.ok, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>+{main(p.hours)}</Typography>
                    <Typography sx={{ fontSize: "0.62rem", color: T.faint, fontFamily: T.poppins }}>{sub(p.hours)}</Typography>
                  </Box>
                </Box>
              ))}
            </Box>
            {items.length > 0 && (
              <Typography sx={{ fontSize: "0.7rem", color: T.muted, fontFamily: T.poppins, mt: 1 }}>
                {items.length} earning{items.length > 1 ? "s were" : " was"} already posted for an open month and will be listed for approval too.
              </Typography>
            )}
            {adjustError && <Alert severity="error" sx={{ mt: 1.25, py: 0, fontSize: "0.74rem", borderRadius: 2 }}>{adjustError}</Alert>}
          </>
        ) : (
          <>
            <Typography sx={{ fontSize: "0.78rem", color: T.muted, fontFamily: T.poppins, mb: 1.5, lineHeight: 1.55 }}>
              These earnings are <b>pending</b> and do not count toward the balance until approved.
            </Typography>
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              {items.map((it) => {
                const k = keyOf(it);
                const st = state[k];
                const done = st && st.status !== "error";
                const isRejecting = rejecting && keyOf(rejecting) === k;
                return (
                  <Box
                    key={k}
                    sx={{
                      border: `1px solid ${done ? (st.status === "approved" ? "rgba(46,125,50,0.3)" : "rgba(180,40,63,0.25)") : T.divider}`,
                      bgcolor: done ? (st.status === "approved" ? "rgba(46,125,50,0.04)" : "rgba(180,40,63,0.03)") : "#fff",
                      borderRadius: 2,
                      p: 1.25,
                      transition: "all .2s",
                    }}
                  >
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
                      <Box sx={{ minWidth: 44, px: 0.75, py: 0.6, borderRadius: "8px", bgcolor: T.accentSoft, border: `1px solid ${T.accentBorder}`, textAlign: "center", flexShrink: 0 }}>
                        <Typography sx={{ fontSize: "0.78rem", fontWeight: 800, color: T.accent, fontFamily: T.poppins, lineHeight: 1.1 }}>
                          {it.code || (it.type === "sc" ? "SC" : it.type === "cto" ? "CTO" : "")}
                        </Typography>
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: "0.76rem", fontWeight: 700, color: T.text, fontFamily: T.poppins }}>{TYPE_LABEL[it.type]}</Typography>
                        <Typography sx={{ fontSize: "0.66rem", color: T.muted, fontFamily: T.poppins, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {it.note || "Earning · pending approval"}
                        </Typography>
                      </Box>
                      <Box sx={{ textAlign: "right", flexShrink: 0, mr: 0.5 }}>
                        <Typography sx={{ fontSize: "0.95rem", fontWeight: 800, color: T.ok, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>+{main(it.hours)}</Typography>
                        <Typography sx={{ fontSize: "0.62rem", color: T.faint, fontFamily: T.poppins }}>{sub(it.hours)}</Typography>
                      </Box>
                      {done ? (
                        <Box sx={{ minWidth: 92, textAlign: "center", px: 1.25, py: 0.45, borderRadius: 99, fontSize: "0.7rem", fontWeight: 700, fontFamily: T.poppins, ...(st.status === "approved" ? { bgcolor: T.okBg, color: T.ok } : { bgcolor: T.badBg, color: T.bad }) }}>
                          {st.status === "approved" ? "✓ Approved" : "Rejected"}
                        </Box>
                      ) : !isRejecting && (
                        <Box sx={{ display: "flex", gap: 0.75, flexShrink: 0 }}>
                          <Button size="small" disabled={!!busy} onClick={() => { setRejecting(it); setReason(""); }}
                            sx={{ ...btn, fontSize: "0.72rem", color: T.bad, border: `1px solid ${T.badBg}`, px: 1.25, minWidth: 0 }}>
                            Reject
                          </Button>
                          <Button size="small" variant="contained" disableElevation disabled={!!busy} onClick={() => approveOne(it)}
                            startIcon={busy === k ? <CircularProgress size={12} sx={{ color: "#fff" }} /> : null}
                            sx={{ ...btn, fontSize: "0.72rem", bgcolor: T.accent, px: 1.5, "&:hover": { bgcolor: T.accentDark } }}>
                            Approve
                          </Button>
                        </Box>
                      )}
                    </Box>
                    {st?.status === "error" && <Alert severity="error" sx={{ mt: 1, py: 0, fontSize: "0.72rem", borderRadius: 1.5 }}>{st.error}</Alert>}
                    {isRejecting && (
                      <Box sx={{ mt: 1.25, pt: 1.25, borderTop: `1px dashed ${T.divider}`, display: "flex", gap: 0.75, alignItems: "flex-start" }}>
                        <TextField size="small" fullWidth autoFocus value={reason} onChange={(e) => setReason(e.target.value)}
                          placeholder="Reason for rejecting (required)" inputProps={{ style: { fontSize: "0.78rem", fontFamily: T.poppins } }} />
                        <Button size="small" disabled={!!busy} onClick={() => setRejecting(null)} sx={{ ...btn, color: T.muted, fontWeight: 600 }}>Cancel</Button>
                        <Button size="small" variant="contained" disableElevation disabled={!!busy || !reason.trim()} onClick={confirmReject}
                          sx={{ ...btn, bgcolor: T.bad, "&:hover": { bgcolor: "#8e1f31" } }}>
                          Reject
                        </Button>
                      </Box>
                    )}
                  </Box>
                );
              })}
            </Box>
          </>
        )}
      </DialogContent>

      {/* Footer */}
      <DialogActions sx={{ px: 2.5, py: 1.5, borderTop: `1px solid ${T.divider}`, bgcolor: T.surface, gap: 1 }}>
        <Box sx={{ flex: 1, display: "flex", alignItems: "center", gap: 0.6, minWidth: 0 }}>
          {phase === "approve" && !allDone && (
            <>
              <PendingIcon sx={{ fontSize: 14, color: T.warn }} />
              <Typography sx={{ fontSize: "0.66rem", color: T.warn, fontFamily: T.poppins, lineHeight: 1.35 }}>
                Closing keeps them pending — approve later in Records.
              </Typography>
            </>
          )}
          {allDone && (
            <Typography sx={{ fontSize: "0.7rem", color: T.ok, fontWeight: 700, fontFamily: T.poppins }}>
              {approvedCount} of {items.length} approved — balances updated.
            </Typography>
          )}
        </Box>
        {phase === "adjust" ? (
          <>
            <Button onClick={onClose} disabled={!!busy} sx={{ ...btn, color: T.muted, fontWeight: 600 }}>Cancel</Button>
            <Button variant="contained" disableElevation disabled={!!busy} onClick={postAdjustment}
              startIcon={busy === "adjust" ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : null}
              sx={{ ...btn, px: 2, bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}>
              Post to {toLabel} & review
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={busy === "all"} sx={{ ...btn, color: T.muted, fontWeight: 600 }}>
              {allDone ? "Done" : "Approve later"}
            </Button>
            {!allDone && pending.length > 1 && (
              <Button variant="contained" disableElevation disabled={!!busy} onClick={approveAll}
                startIcon={busy === "all" ? <CircularProgress size={13} sx={{ color: "#fff" }} /> : <ApproveIcon sx={{ fontSize: 16 }} />}
                sx={{ ...btn, px: 2, bgcolor: T.accent, "&:hover": { bgcolor: T.accentDark } }}>
                Approve all ({pending.length})
              </Button>
            )}
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default EarningsApprovalDialog;
