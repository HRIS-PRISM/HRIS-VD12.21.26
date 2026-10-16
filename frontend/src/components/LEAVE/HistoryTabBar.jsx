import React from "react";
import { Box, Tabs, Tab } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { History as HistoryIcon } from "@mui/icons-material";

/**
 * Tab bar for the Service Credit / CTO balance dialogs: the balance table on the left,
 * "Transaction History" alone at the far right end (same look as the Leave Balance dialog).
 */
const T = {
  accent: "#6d2323",
  accentDark: "#5a1d1d",
  accentFaint: "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  muted: "#6b6b6b",
  poppins: "'Poppins', sans-serif",
};

const tabBarSx = {
  minHeight: 44,
  "& .MuiTab-root": {
    minHeight: 44, py: 0, px: 1.5, mr: 0.5, fontSize: "0.8rem", fontWeight: 500,
    textTransform: "none", fontFamily: T.poppins, color: T.muted, borderRadius: "6px 6px 0 0",
    transition: "background-color 0.15s, color 0.15s",
    "&:hover": { color: T.accent, bgcolor: alpha(T.accent, 0.08) },
  },
  "& .Mui-selected": {
    color: "#fff !important", fontWeight: 700, bgcolor: `${T.accent} !important`,
    "&:hover": { bgcolor: `${T.accentDark} !important`, color: "#fff !important" },
  },
  "& .MuiTabs-indicator": { bgcolor: T.accentDark, height: 3 },
};

const HistoryTabBar = ({ showHistory, setShowHistory, mainLabel }) => (
  <Box sx={{ display: "flex", alignItems: "stretch", bgcolor: T.accentFaint, borderBottom: `1px solid ${T.accentBorder}`, flexShrink: 0 }}>
    <Tabs
      value={showHistory ? false : "main"}
      onChange={() => setShowHistory(false)}
      sx={{ ...tabBarSx, flex: 1, minWidth: 0, pl: 2 }}
    >
      <Tab value="main" label={mainLabel} />
    </Tabs>
    <Tabs
      value={showHistory ? "history" : false}
      onChange={() => setShowHistory(true)}
      sx={{ ...tabBarSx, flexShrink: 0, pl: 1, pr: 2, ml: 1, borderLeft: `1px solid ${T.accentBorder}` }}
    >
      <Tab
        value="history"
        icon={<HistoryIcon sx={{ fontSize: 16 }} />}
        iconPosition="start"
        label="Transaction History"
        title="Every change recorded for this employee, including deletions"
        sx={{ mr: 0 }}
      />
    </Tabs>
  </Box>
);

export default HistoryTabBar;
