import React from "react";
import { Box, MenuItem, Select } from "@mui/material";

export const CAROUSEL_TYPES = ["announcement", "holiday", "suspension"];

/** Which tab a notification belongs to (payroll, leave and the rest only appear under All). */
export const notificationTab = (type) => {
  if (type === "contact" || type === "ticket") return "contact";
  if (type === "chat") return "messages";
  if (CAROUSEL_TYPES.includes(type)) return "carousel";
  return "other";
};

/** All / Tickets / Messages / Carousel tabs with an unread count on each. */
export default function NotificationTabs({ value, onChange, unreadByTab, showMessages, T }) {
  const tabs = [
    { key: "all", label: "All" },
    { key: "contact", label: "Tickets" },
    ...(showMessages ? [{ key: "messages", label: "Messages" }] : []),
    { key: "carousel", label: "Carousel" },
  ];
  return (
    <>
    <Box sx={{ display: "flex", bgcolor: "#fff", borderBottom: `1px solid ${T.divider}`, px: 0.5 }}>
      {tabs.map((t) => {
        const on = value === t.key;
        const n = unreadByTab?.[t.key] || 0;
        return (
          <Box key={t.key} onClick={() => onChange(t.key)} sx={{
            flex: 1, textAlign: "center", py: 0.9, cursor: "pointer", fontSize: "0.74rem", fontWeight: on ? 700 : 500,
            color: on ? T.accent : T.muted, borderBottom: `2px solid ${on ? T.accent : "transparent"}`, mb: "-1px",
            display: "flex", alignItems: "center", justifyContent: "center", gap: 0.6, transition: "all .12s",
            "&:hover": { color: T.accent },
          }}>
            {t.label}
            {n > 0 && <Box component="span" sx={{ minWidth: 16, height: 16, px: 0.5, borderRadius: 8, bgcolor: T.accent, color: "#fff", fontSize: "0.6rem", fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n > 99 ? "99+" : n}</Box>}
          </Box>
        );
      })}
    </Box>
    </>
  );
}

/** Unread-only toggle and (on the Carousel tab) a type dropdown on the left, "Mark all as read" on the right. */
export function NotificationToolbar({ value, T, unreadOnly, onUnreadOnly, sub, onSub, onMarkAll, markAllDisabled }) {
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 1.5, py: 0.6, bgcolor: T.accentFaint, borderBottom: `1px solid ${T.divider}` }}>
      <Box onClick={() => onUnreadOnly(!unreadOnly)} sx={{ px: 1.1, py: 0.2, borderRadius: "20px", cursor: "pointer", fontSize: "0.68rem", fontWeight: unreadOnly ? 700 : 500, whiteSpace: "nowrap",
        color: unreadOnly ? "#fff" : T.muted, bgcolor: unreadOnly ? T.accent : "#fff", border: `1px solid ${unreadOnly ? T.accent : T.divider}`, "&:hover": unreadOnly ? {} : { borderColor: T.accent, color: T.accent } }}>Unread only</Box>
      {value === "carousel" && (
        <Select size="small" value={sub} onChange={(e) => onSub(e.target.value)} variant="outlined"
          sx={{ height: 24, fontSize: "0.68rem", fontWeight: 600, color: T.text, bgcolor: "#fff", borderRadius: "20px", "& .MuiSelect-select": { py: 0, pl: 1.25, pr: "26px !important" }, "& fieldset": { borderColor: T.divider }, "& .MuiSvgIcon-root": { fontSize: 16 } }}>
          {[["all", "All types"], ["announcement", "Announcements"], ["holiday", "Holidays"], ["suspension", "Suspensions"]].map(([k, l]) => (
            <MenuItem key={k} value={k} sx={{ fontSize: "0.74rem" }}>{l}</MenuItem>
          ))}
        </Select>
      )}
      <Box sx={{ flex: 1 }} />
      <Box onClick={() => { if (!markAllDisabled) onMarkAll(); }} sx={{ fontSize: "0.68rem", fontWeight: 700, color: T.accent, cursor: markAllDisabled ? "default" : "pointer", opacity: markAllDisabled ? 0.45 : 1, whiteSpace: "nowrap", "&:hover": markAllDisabled ? {} : { textDecoration: "underline" } }}>Mark all as read</Box>
    </Box>
  );
}
