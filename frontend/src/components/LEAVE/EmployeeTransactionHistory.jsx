import API_BASE_URL from "../../apiConfig";
import React, { useState, useEffect, useMemo, useCallback } from "react";
import axios from "axios";
import {
  Box, Typography, TextField, InputAdornment, TablePagination,
  CircularProgress, Alert, Tooltip, IconButton, Collapse,
} from "@mui/material";
import { alpha } from "@mui/material/styles";
import {
  Search as SearchIcon, Refresh as RefreshIcon, Add as AddIcon, Remove as RemoveIcon,
  Block as BlockIcon, DeleteOutline as DeleteIcon, EditOutlined as EditIcon, Replay as ReplayIcon,
  EventNote as EventNoteIcon, Check as CheckIcon, ExpandMore as ExpandMoreIcon,
  HelpOutline as OtherIcon, CancelOutlined as CancelIcon,
} from "@mui/icons-material";
import {
  buildTransactionCard, formatCardAmount, formatCardWhen, STATUS_FILTERS,
} from "../../utils/leaveTransactionCards";

/**
 * Transaction history of ONE employee (leave credits, Service Credits, CTO): what was
 * added, deducted, updated, voided or deleted, who did it and when. One simple card per
 * change; "Details" shows the original recorded sentence and the balance before / after.
 * Data: GET /leaveRoute/leave_request/transactions/:employeeNumber (self or admin).
 */

const T = {
  accent: "#6d2323",
  accentFaint: "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  text: "#1a1a1a",
  muted: "#6b6b6b",
  faint: "#a0a0a0",
  divider: "rgba(0,0,0,0.08)",
  poppins: "'Poppins', sans-serif",
  plus: "#2E7D32",
  minus: "#C62828",
};

/** Round icon per kind of change; + and − follow the sign of the amount */
const iconFor = (card) => {
  const signed = !card.neutralAmount && (card.hours != null || card.days != null);
  const amount = card.hours != null ? card.hours : card.days;
  if (signed && ["created", "approved", "deduction", "updated", "cancelled", "reversal"].includes(card.kind)) {
    return amount >= 0 ? { Icon: AddIcon, color: T.plus } : { Icon: RemoveIcon, color: T.minus };
  }
  switch (card.kind) {
    case "voided": return { Icon: BlockIcon, color: card.status.color };
    case "deleted": return { Icon: DeleteIcon, color: card.status.color };
    case "updated": return { Icon: EditIcon, color: card.status.color };
    case "reversal": return { Icon: ReplayIcon, color: card.status.color };
    case "submitted": return { Icon: EventNoteIcon, color: card.status.color };
    case "approved": return { Icon: CheckIcon, color: card.status.color };
    case "cancelled": case "denied": return { Icon: CancelIcon, color: card.status.color };
    case "created": return { Icon: AddIcon, color: card.status.color };
    default: return { Icon: OtherIcon, color: card.status.color };
  }
};

const Pill = ({ active, onClick, children, count }) => (
  <Box
    onClick={onClick}
    sx={{
      px: 1.25, py: 0.4, borderRadius: 999, cursor: "pointer", fontSize: "0.7rem", fontWeight: 600, fontFamily: T.poppins,
      border: `1px solid ${active ? T.accent : T.accentBorder}`, color: active ? "#fff" : T.accent,
      bgcolor: active ? T.accent : "#fff", transition: "all 0.15s ease", whiteSpace: "nowrap",
      "&:hover": { bgcolor: active ? "#5a1d1d" : T.accentFaint },
    }}
  >
    {children}{count != null ? ` (${count})` : ""}
  </Box>
);

const Tag = ({ children }) => (
  <Box sx={{ px: 1, py: 0.2, borderRadius: "6px", bgcolor: "#f3f4f6", border: "1px solid rgba(0,0,0,0.06)" }}>
    <Typography sx={{ fontSize: "0.68rem", color: T.muted, fontFamily: T.poppins, lineHeight: 1.4 }}>{children}</Typography>
  </Box>
);

/** One labelled line in the Details panel */
const DetailRow = ({ label, children }) => (
  <Box sx={{ display: "flex", gap: 1.5, alignItems: "baseline" }}>
    <Typography sx={{ width: 92, flexShrink: 0, fontSize: "0.68rem", fontWeight: 600, color: T.faint, textTransform: "uppercase", letterSpacing: "0.05em", fontFamily: T.poppins }}>{label}</Typography>
    <Typography component="div" sx={{ fontSize: "0.78rem", color: T.text, fontFamily: T.poppins, lineHeight: 1.5, wordBreak: "break-word" }}>{children}</Typography>
  </Box>
);

/** Hours → "56.000 hrs" or "7.000 days", following the dialog's Days / Hours switch */
const formatBalance = (hours, unit) => (unit === "hours" ? `${hours.toFixed(3)} hrs` : `${(hours / 8).toFixed(3)} days`);

const HistoryCard = ({ card, unit, open, onToggle, showEmployee = false }) => {
  const { Icon, color } = iconFor(card);
  const amount = formatCardAmount(card, unit);
  const amountColor = card.neutralAmount ? T.muted : (card.hours ?? card.days ?? 0) < 0 ? T.minus : T.plus;
  const { status } = card;
  return (
    <Box sx={{ bgcolor: "#fff", borderRadius: "12px", border: `1px solid ${T.accentBorder}`, overflow: "hidden" }}>
      <Box sx={{ display: "flex", gap: 1.5, px: 2, pt: 1.75, pb: 1.25 }}>
        <Box sx={{ width: 36, height: 36, borderRadius: "8px", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", bgcolor: alpha(color, 0.1) }}>
          <Icon sx={{ fontSize: 19, color }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: "0.9rem", fontWeight: 600, color: T.text, fontFamily: T.poppins, lineHeight: 1.3 }}>{card.title}</Typography>
          {showEmployee && card.target && (
            <Typography sx={{ fontSize: "0.76rem", color: T.accent, fontWeight: 600, fontFamily: T.poppins, mt: 0.15 }}>
              {card.target.name} ({card.target.number})
            </Typography>
          )}
          {card.period && (
            <Typography sx={{ fontSize: "0.76rem", color: T.muted, fontFamily: T.poppins, mt: 0.15 }}>
              {/^\d{4}$/.test(card.period) ? card.period : `For ${card.period}`}
            </Typography>
          )}
        </Box>
        <Box sx={{ textAlign: "right", flexShrink: 0 }}>
          {amount && (
            <Typography sx={{ fontSize: "0.95rem", fontWeight: 700, color: amountColor, fontFamily: T.poppins, fontVariantNumeric: "tabular-nums", lineHeight: 1.3 }}>
              {amount}
            </Typography>
          )}
          <Box sx={{ display: "inline-block", mt: amount ? 0.4 : 0, px: 1.1, py: 0.2, borderRadius: 999, bgcolor: status.bg, border: `1px solid ${alpha(status.color, 0.35)}` }}>
            <Typography sx={{ fontSize: "0.68rem", fontWeight: 600, color: status.color, fontFamily: T.poppins, lineHeight: 1.4 }}>{status.label}</Typography>
          </Box>
        </Box>
      </Box>

      {(card.code || card.tags.length > 0) && (
        <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", px: 2, pb: 1.25, pl: 7.75 }}>
          {card.code && <Tag>{card.code}</Tag>}
          {card.tags.map((t, i) => <Tag key={i}>{t}</Tag>)}
        </Box>
      )}

      <Box sx={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 1, px: 2, py: 1, borderTop: `1px solid ${T.divider}`, bgcolor: "#fafbfc" }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography sx={{ fontSize: "0.74rem", color: T.text, fontFamily: T.poppins, fontWeight: 500 }} noWrap>
            {card.actor ? `${card.by} ${card.actor}` : "Recorded by the system"}
          </Typography>
          <Typography sx={{ fontSize: "0.7rem", color: T.faint, fontFamily: T.poppins }}>{formatCardWhen(card)}</Typography>
        </Box>
        <Box onClick={onToggle} sx={{ display: "flex", alignItems: "center", gap: 0.25, cursor: "pointer", color: T.accent, userSelect: "none", flexShrink: 0 }}>
          <Typography sx={{ fontSize: "0.72rem", fontWeight: 600, fontFamily: T.poppins }}>Details</Typography>
          <ExpandMoreIcon sx={{ fontSize: 16, transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
        </Box>
      </Box>

      <Collapse in={open} unmountOnExit>
        <Box sx={{ px: 2, py: 1.5, borderTop: `1px solid ${T.divider}`, bgcolor: "#fff", display: "flex", flexDirection: "column", gap: 1.1 }}>
          <DetailRow label="What happened">{card.summary}</DetailRow>
          {card.actorName && <DetailRow label="Done by">{card.actorName}{card.actorNumber ? ` (${card.actorNumber})` : ""}</DetailRow>}
          {card.target && <DetailRow label="Employee">{card.target.name} ({card.target.number})</DetailRow>}
          <DetailRow label="When">{formatCardWhen(card) || "—"}</DetailRow>
          {card.reason && <DetailRow label="Reason">{card.reason}</DetailRow>}

          {card.list.length > 0 && (
            <Box sx={{ mt: 0.25, p: 1.25, borderRadius: "8px", bgcolor: alpha(status.color, 0.06), border: `1px solid ${alpha(status.color, 0.22)}` }}>
              <Typography sx={{ fontSize: "0.72rem", fontWeight: 700, color: status.color, fontFamily: T.poppins, mb: 0.5 }}>{card.listHeading}</Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.25 }}>
                {card.list.map((line, i) => (
                  <Typography key={i} component="li" sx={{ fontSize: "0.76rem", color: T.text, fontFamily: T.poppins, lineHeight: 1.6 }}>{line}</Typography>
                ))}
              </Box>
            </Box>
          )}

          {card.balance && card.balance.from != null && card.balance.to != null && (
            <DetailRow label="Balance">
              {formatBalance(card.balance.from, unit)} → <b>{formatBalance(card.balance.to, unit)}</b>
              {card.balance.delta != null && ` (${card.balance.delta >= 0 ? "+" : "−"}${formatBalance(Math.abs(card.balance.delta), unit)})`}
            </DetailRow>
          )}

          <Typography sx={{ fontSize: "0.66rem", color: T.faint, fontFamily: T.poppins, lineHeight: 1.5, wordBreak: "break-word", pt: 0.5, borderTop: `1px dashed ${T.divider}` }}>
            Original record: {card.details}
          </Typography>
        </Box>
      </Collapse>
    </Box>
  );
};

// initialCode: open already filtered to one credit (e.g. "SC" or "CTO"); the pills still let the user see all
// allEmployees (admin): every employee's changes at once, from GET /leaveRoute/leave_request/transactions
const EmployeeTransactionHistory = ({ employeeNumber, leaveTypes = [], employeeLeaveCodes = [], refreshKey = 0, unit = "days", initialCode = "all", allEmployees = false }) => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [codeFilter, setCodeFilter] = useState(initialCode);
  const [openId, setOpenId] = useState(null);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const load = useCallback(async () => {
    if (!allEmployees && !employeeNumber) { setLogs([]); return; }
    setLoading(true); setError("");
    try {
      const token = localStorage.getItem("token");
      const res = await axios.get(
        `${API_BASE_URL}/leaveRoute/leave_request/transactions${allEmployees ? "" : `/${encodeURIComponent(employeeNumber)}`}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setLogs(Array.isArray(res.data) ? res.data : []);
    } catch (e) {
      setError(e.response?.data?.error || "Failed to load the transaction history.");
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [employeeNumber, allEmployees]);

  // Reload when the person changes, or when the dialog's balances were reloaded (void, edit, delete…)
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { setPage(0); setOpenId(null); }, [search, kindFilter, codeFilter, employeeNumber]);
  useEffect(() => { setKindFilter("all"); setCodeFilter(initialCode); setSearch(""); }, [employeeNumber, initialCode]);

  const cards = useMemo(
    () => logs
      .map((log) => buildTransactionCard(log, leaveTypes))
      .sort((a, b) => (b.when?.getTime() || 0) - (a.when?.getTime() || 0) || Number(b.id || 0) - Number(a.id || 0)),
    [logs, leaveTypes],
  );

  const kindCounts = useMemo(() => {
    const c = {};
    cards.forEach((card) => { c[card.kind] = (c[card.kind] || 0) + 1; });
    return c;
  }, [cards]);

  // Credit pills: this employee's leave types first, then SC / CTO if they appear in the history
  const codes = useMemo(() => {
    const present = new Set(cards.map((c) => c.code).filter(Boolean));
    const ordered = [...employeeLeaveCodes.filter((c) => present.has(c))];
    ["SC", "CTO"].forEach((c) => { if (present.has(c) && !ordered.includes(c)) ordered.push(c); });
    present.forEach((c) => { if (!ordered.includes(c)) ordered.push(c); });
    return ordered;
  }, [cards, employeeLeaveCodes]);

  const needle = search.trim().toLowerCase();
  const filtered = useMemo(
    () => cards.filter((c) => {
      if (kindFilter !== "all" && c.kind !== kindFilter) return false;
      if (codeFilter !== "all" && c.code !== codeFilter) return false;
      return !needle || `${c.title} ${c.period || ""} ${c.details}`.toLowerCase().includes(needle);
    }),
    [cards, kindFilter, codeFilter, needle],
  );

  const pageCards = filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, fontFamily: T.poppins }}>
      <Box sx={{ px: 3, py: 1.5, bgcolor: "#fff", borderBottom: `1px solid ${T.divider}`, display: "flex", flexDirection: "column", gap: 1, flexShrink: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
          <TextField
            size="small" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder={allEmployees ? "Search by employee name, number, or action…" : "Search this employee's history…"}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ fontSize: 16, color: T.muted }} /></InputAdornment> }}
            sx={{ flex: 1, minWidth: 240, "& .MuiOutlinedInput-root": { fontSize: "0.8rem", fontFamily: T.poppins, borderRadius: "8px" } }}
          />
          <Typography sx={{ fontSize: "0.72rem", color: T.faint, fontFamily: T.poppins }}>
            {filtered.length} of {cards.length} record{cards.length !== 1 ? "s" : ""}
          </Typography>
          <Tooltip title="Reload">
            <span>
              <IconButton size="small" onClick={load} disabled={loading} sx={{ border: `1px solid ${T.accentBorder}`, borderRadius: "6px", color: T.accent }}>
                <RefreshIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
        <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
          <Pill active={kindFilter === "all"} onClick={() => setKindFilter("all")} count={cards.length}>All</Pill>
          {STATUS_FILTERS.filter((f) => kindCounts[f.kind]).map((f) => (
            <Pill key={f.kind} active={kindFilter === f.kind} onClick={() => setKindFilter(f.kind)} count={kindCounts[f.kind]}>{f.label}</Pill>
          ))}
        </Box>
        {(codes.length > 1 || codeFilter !== "all") && (
          <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap" }}>
            <Pill active={codeFilter === "all"} onClick={() => setCodeFilter("all")}>All credits</Pill>
            {codes.map((code) => (
              <Pill key={code} active={codeFilter === code} onClick={() => setCodeFilter(code)}>{code}</Pill>
            ))}
          </Box>
        )}
      </Box>

      <Box sx={{ flex: 1, overflowY: "auto", minHeight: 0, bgcolor: T.accentFaint, px: 3, py: 2 }}>
        {loading ? (
          <Box sx={{ py: 8, display: "flex", justifyContent: "center" }}><CircularProgress size={26} sx={{ color: T.accent }} /></Box>
        ) : error ? (
          <Alert severity="error" sx={{ borderRadius: 2 }}>{error}</Alert>
        ) : filtered.length === 0 ? (
          <Box sx={{ py: 8, textAlign: "center" }}>
            <Typography sx={{ fontSize: "0.88rem", fontWeight: 600, color: T.muted, fontFamily: T.poppins }}>
              {cards.length === 0 ? (allEmployees ? "No recorded changes yet." : "No recorded changes for this employee yet.") : "No records match your filters."}
            </Typography>
            <Typography sx={{ fontSize: "0.76rem", color: T.faint, fontFamily: T.poppins, mt: 0.5 }}>
              {cards.length === 0 ? "Credits added, deducted, updated, voided or deleted will appear here." : "Try a different search or filter."}
            </Typography>
          </Box>
        ) : (
          <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25, maxWidth: 760, mx: "auto" }}>
            {pageCards.map((card) => (
              <HistoryCard
                key={card.id} card={card} unit={unit} showEmployee={allEmployees}
                open={openId === card.id} onToggle={() => setOpenId(openId === card.id ? null : card.id)}
              />
            ))}
          </Box>
        )}
      </Box>

      {!loading && !error && filtered.length > 0 && (
        <Box sx={{ borderTop: `1px solid ${T.divider}`, bgcolor: "#fff", flexShrink: 0 }}>
          <TablePagination
            component="div" count={filtered.length} page={page} rowsPerPage={rowsPerPage}
            rowsPerPageOptions={[10, 25, 50]}
            onPageChange={(_, p) => setPage(p)}
            onRowsPerPageChange={(e) => { setRowsPerPage(Number(e.target.value)); setPage(0); }}
            sx={{ "& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows": { fontSize: "0.74rem", fontFamily: T.poppins } }}
          />
        </Box>
      )}
    </Box>
  );
};

export default EmployeeTransactionHistory;
