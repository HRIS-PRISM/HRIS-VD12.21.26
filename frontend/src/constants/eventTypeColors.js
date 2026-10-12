/**
 * One color per record type, shared by the Announcement page calendar, the
 * Login / Home / HomeAdmin carousels and their detail modals, and the
 * notification cards — so a holiday looks the same everywhere.
 */
export const EVENT_TYPE_COLORS = {
  announcement: "#6d2323",
  suspension: "#c62828",
  holiday: "#e65100",
};

/** `#rrggbb` + alpha (0–1) → `#rrggbbaa`, for tints without importing MUI's alpha(). */
export const withAlpha = (hex, a) =>
  `${hex}${Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, "0")}`;
