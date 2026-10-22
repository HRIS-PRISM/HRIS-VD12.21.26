import React from "react";
import { Box, Typography, alpha } from "@mui/material";
import { Settings as SettingsIcon, LockOutlined, Shield, QuestionAnswer, Policy, People as PeopleIcon, Bolt, AutoAwesome, Payments, AccessTime, CalendarMonth, BarChart } from "@mui/icons-material";
import {
  School as IcSchool, Work as IcWork, Badge as IcBadge, Description as IcDescription, Groups as IcGroups,
  Security as IcSecurity, VerifiedUser as IcVerifiedUser, Speed as IcSpeed, Insights as IcInsights, Receipt as IcReceipt,
  Event as IcEvent, Forum as IcForum, SupportAgent as IcSupportAgent, Star as IcStar, Favorite as IcFavorite,
  Public as IcPublic, Assignment as IcAssignment, Savings as IcSavings, TrendingUp as IcTrendingUp, Apartment as IcApartment,
  FactCheck as IcFactCheck, Fingerprint as IcFingerprint, Lightbulb as IcLightbulb, RocketLaunch as IcRocketLaunch,
  Gavel as IcGavel, Timer as IcTimer,
} from "@mui/icons-material";
import { toEditorHtml } from "../../utils/richText";

/* Read-only copy of the Settings "About the System" page, used where Settings itself is not available (e.g. the login screen).
   Keep the markup in step with Settings.jsx. */
export const T = {
  accent:       "#6d2323",
  accentDark:   "#5a1d1d",
  accentMid:    "#8B4545",
  accentFaint:  "rgba(109,35,35,0.06)",
  accentBorder: "rgba(109,35,35,0.14)",
  accentHover:  "rgba(109,35,35,0.10)",
  headerGrad:   "linear-gradient(180deg,#6d2323 0%,#7e2c2c 100%)",
  rowEven:      "#ffffff",
  rowOdd:       "rgba(109,35,35,0.025)",
  rowHover:     "rgba(109,35,35,0.055)",
  text:         "#1a1a1a",
  muted:        "#6b6b6b",
  faint:        "#a0a0a0",
  surface:      "#ffffff",
  divider:      "rgba(0,0,0,0.08)",
};

const PAGE_BG   = "#f8f4f4";
export const BD = T.accentBorder;
export const TXT = T.text;
export const MUTED = T.muted;
const SUBTLE    = "rgba(109,35,35,0.03)";

/* Page banner (floating-facts hero) */
export const Banner = ({ icon: Icon, eyebrow, title, subtitle, badge, bareBadge }) => (
  <Box sx={{
    position: "relative", overflow: "hidden", borderRadius: "14px",
    background: "linear-gradient(135deg,#5a1d1d 0%,#7e2c2c 55%,#a04848 100%)", color: "#fff",
    px: "28px", pt: "20px", pb: "40px", display: "flex", gap: "20px", alignItems: "center",
    flexWrap: { xs: "wrap", lg: "nowrap" }, boxShadow: "0 4px 24px rgba(109,35,35,0.25)",
    "&::before": { content: '""', position: "absolute", top: -90, right: -60, width: 320, height: 320, borderRadius: "50%", bgcolor: "rgba(255,255,255,0.07)" },
    "&::after": { content: '""', position: "absolute", bottom: -120, left: "35%", width: 300, height: 300, borderRadius: "50%", bgcolor: "rgba(255,255,255,0.05)" },
  }}>
    <Box sx={{ position: "relative", zIndex: 1, width: 54, height: 54, borderRadius: "50%", bgcolor: "#fff", display: "grid", placeItems: "center", flexShrink: 0, boxShadow: "0 0 0 5px rgba(255,255,255,0.18)" }}>
      <Icon sx={{ fontSize: 26, color: T.accent }} />
    </Box>
    <Box sx={{ position: "relative", zIndex: 1, flex: 1, minWidth: 0 }}>
      <Typography sx={{ fontSize: "0.656rem", fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", opacity: 0.8, mb: "6px" }}>{eyebrow}</Typography>
      <Typography component="h1" sx={{ fontSize: "1.4rem", fontWeight: 800, lineHeight: 1.15, letterSpacing: "-0.01em" }}>{title}</Typography>
      <Typography sx={{ fontSize: "0.8rem", opacity: 0.85, mt: 0.5, maxWidth: 640, lineHeight: 1.5 }}>{subtitle}</Typography>
    </Box>
    {badge && bareBadge && <Box sx={{ position: "relative", zIndex: 1, flexShrink: 0 }}>{badge}</Box>}
    {badge && !bareBadge && (
      <Box sx={{ position: "relative", zIndex: 1, bgcolor: "rgba(255,255,255,0.16)", border: "1px solid rgba(255,255,255,0.3)", px: "14px", py: "5px", borderRadius: "20px" }}>
        <Typography sx={{ fontSize: "0.75rem", fontWeight: 700 }}>{badge}</Typography>
      </Box>
    )}
  </Box>
);

/* About page blocks that admins can edit (stored as JSON in about_us.sections). These are only the starting values. */
const ABOUT_DEFAULTS = {
  subtitle: "One secure platform for employee records, payroll, attendance and leave.",
  mission: {
    text: "To provide an efficient, secure, and user-friendly platform for managing employee information, payroll, attendance, and other HR-related processes.",
  },
  // each pillar is a line of the large mission headline AND a row beside it; color tints its headline line
  pillars: [
    { title: "Efficient", description: "Less paperwork and faster approvals.", color: "" },
    { title: "Secure", description: "Protected records with role-based access.", color: "" },
    { title: "User-friendly", description: "Simple enough for every employee to use.", color: "#f3c9c9" },
  ],
  features: [
    { title: "Employee Profile Management", description: "Personal data sheets, records and files in one place.", tags: ["Personal Data Sheet", "Records", "Files"] },
    { title: "Payroll Processing", description: "Accurate payslips with a clear, auditable history.", tags: ["Payslips", "History"] },
    { title: "Attendance Tracking", description: "Daily time records and official time forms.", tags: ["DTR", "Official Time"] },
    { title: "Leave Management", description: "File, approve and track leave requests and credits.", tags: ["Requests", "Credits"] },
    { title: "Reports and Analytics", description: "Summaries that help departments plan and decide.", tags: ["Summaries", "Analytics"] },
  ],
};
const HEX6 = /^#[0-9a-f]{6}$/i;
const normalizeSections = (raw) => {
  // saves from before the merge kept the headline separately: carry each line's colour onto the pillar with the same title
  const oldLines = Array.isArray(raw?.mission?.lines) ? raw.mission.lines : [];
  const bare = (t) => String(t || "").trim().replace(/[.!?]+$/, "").toLowerCase();
  const legacyColor = (title) => {
    const l = oldLines.find((x) => bare(x.text) === bare(title));
    return l ? (HEX6.test(l.color || "") ? l.color : l.highlight ? "#f3c9c9" : "") : "";
  };
  return {
    subtitle: typeof raw?.subtitle === "string" ? raw.subtitle : ABOUT_DEFAULTS.subtitle,
    mission: { text: typeof raw?.mission?.text === "string" ? raw.mission.text : ABOUT_DEFAULTS.mission.text },
    pillars: (Array.isArray(raw?.pillars) ? raw.pillars : ABOUT_DEFAULTS.pillars).map((x, i) => ({
      title: x.title || "",
      description: x.description || "",
      color: HEX6.test(x.color || "") ? x.color : legacyColor(x.title),
      icon: ABOUT_ICONS[x.icon] ? x.icon : PILLAR_DEFAULT_ICONS[i % PILLAR_DEFAULT_ICONS.length],
    })),
    features: (Array.isArray(raw?.features) ? raw.features : ABOUT_DEFAULTS.features).map((f, i) => ({
      ...f,
      icon: ABOUT_ICONS[f.icon] ? f.icon : FEATURE_DEFAULT_ICONS[i % FEATURE_DEFAULT_ICONS.length],
    })),
  };
};
const toFormSections = (raw) => {
  const sec = normalizeSections(raw);
  return {
    ...sec,
    features: sec.features.map((f) => ({ title: f.title || "", description: f.description || "", icon: f.icon, tags: Array.isArray(f.tags) ? f.tags : [] })),
  };
};
const fromFormSections = (form) => ({
  subtitle: form.subtitle,
  mission: { text: form.mission.text },
  pillars: form.pillars.map((x) => ({ title: x.title, description: x.description, color: x.color || "", icon: x.icon })),
  features: form.features.map((f) => ({ title: f.title, description: f.description, icon: f.icon, tags: f.tags || [] })),
});
/* Icons an admin can pick for pillars and feature cards (the key is what gets saved) */
const ABOUT_ICONS = {
  people: PeopleIcon, groups: IcGroups, badge: IcBadge, building: IcApartment, work: IcWork, school: IcSchool,
  payments: Payments, receipt: IcReceipt, savings: IcSavings, trend: IcTrendingUp, chart: BarChart, insights: IcInsights,
  time: AccessTime, timer: IcTimer, calendar: CalendarMonth, event: IcEvent, task: IcAssignment, checklist: IcFactCheck,
  document: IcDescription, policy: Policy, gavel: IcGavel, globe: IcPublic,
  bolt: Bolt, speed: IcSpeed, magic: AutoAwesome, idea: IcLightbulb, rocket: IcRocketLaunch, star: IcStar, heart: IcFavorite,
  lock: LockOutlined, shield: Shield, security: IcSecurity, verified: IcVerifiedUser, fingerprint: IcFingerprint,
  chat: QuestionAnswer, forum: IcForum, support: IcSupportAgent,
};
const PILLAR_DEFAULT_ICONS = ["bolt", "lock", "magic", "shield", "policy", "chat"];
const FEATURE_DEFAULT_ICONS = ["people", "payments", "time", "calendar", "chart", "policy", "chat", "shield"];

/* Detail cards under a banner: the original plain card and small-caps label; the value goes through Typography so it is Poppins */
export const Facts = ({ items }) => !items.length ? null : (
  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: `repeat(${items.length}, minmax(0, 1fr))` }, gap: "14px", px: 3, mt: "-24px", mb: 0, position: "relative", zIndex: 2 }}>
    {items.map((f) => (
      <Box key={f.label} sx={{ bgcolor: "#fff", border: `1px solid ${BD}`, borderRadius: "12px", px: "18px", py: "12px", boxShadow: "0 6px 20px rgba(109,35,35,0.1)", minWidth: 0 }}>
        <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: alpha(T.accent, 0.55), mb: "3px" }}>{f.label}</Typography>
        <Typography component="div" title={typeof f.value === "string" ? f.value : undefined} sx={{ fontSize: f.mono ? "0.76rem" : "0.84rem", fontWeight: 600, color: "#2b2b2b", lineHeight: 1.5, fontFamily: f.mono ? "'JetBrains Mono', monospace" : "inherit", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{f.value}</Typography>
      </Box>
    ))}
  </Box>
);

/* Section heading with trailing rule */
export const AbHeading = ({ children }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: "14px", mt: "20px", mb: "12px", "&::after": { content: '""', flex: 1, height: "1px", bgcolor: BD } }}>
    <Typography sx={{ fontSize: "0.69rem", fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: T.accent, whiteSpace: "nowrap" }}>{children}</Typography>
  </Box>
);


export default function AboutSystemView({ about, orgName }) {
  const shown = about || {};
  const sec = normalizeSections(about?.sections);
  const PILLARS = sec.pillars.map((x) => ({ icon: ABOUT_ICONS[x.icon], t: x.title, d: x.description, color: x.color }));
  const headlineLines = sec.pillars.filter((x) => String(x.title || "").trim()).map((x) => ({ text: /[.!?]$/.test(x.title.trim()) ? x.title.trim() : `${x.title.trim()}.`, color: x.color }));
          const bars = [38, 62, 40, 70, 42, 85];
          const featureVisual = (i, lg) => {
            if (i === 0) return (
              <Box sx={{ mt: "auto", pt: 2.5 }}>
                <Box sx={{ bgcolor: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.18)", borderRadius: "12px", p: 2 }}>
                  <Box sx={{ display: "flex", mb: 1.5 }}>
                    {["SJ", "MA", "RC", "+"].map((x, k) => (
                      <Box key={x} sx={{ width: 38, height: 38, borderRadius: "50%", border: "2px solid #7e2c2c", bgcolor: "#f3d6d6", color: T.accent, display: "grid", placeItems: "center", fontSize: "0.69rem", fontWeight: 700, ml: k ? "-10px" : 0 }}>{x}</Box>
                    ))}
                  </Box>
                  <Box sx={{ height: 7, borderRadius: "4px", bgcolor: "rgba(255,255,255,0.22)", mb: 1, width: "88%" }} />
                  <Box sx={{ height: 7, borderRadius: "4px", bgcolor: "rgba(255,255,255,0.22)", width: "62%" }} />
                  <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "0.656rem", fontWeight: 600, mt: 1.5, mb: 0.75 }}><span>Profile completeness</span><span>82%</span></Box>
                  <Box sx={{ height: 6, borderRadius: "3px", bgcolor: "rgba(255,255,255,0.2)" }}><Box sx={{ width: "82%", height: "100%", bgcolor: "#fff", borderRadius: "3px" }} /></Box>
                </Box>
              </Box>
            );
            if (i === 1) return (
              <Box sx={{ mt: "auto", pt: 2.5, display: "flex", alignItems: "flex-end", gap: "6px", height: 68 }}>
                {bars.map((h, k) => <Box key={k} sx={{ flex: 1, height: `${h}%`, borderRadius: "4px 4px 0 0", background: "linear-gradient(180deg,#a04848,#6d2323)", opacity: k % 2 === 0 ? 0.5 : 1 }} />)}
              </Box>
            );
            if (i === 2) return (
              <Box sx={{ mt: "auto", pt: 2.5, display: "flex", gap: "6px" }}>
                {["M", "T", "W", "T", "F", "S", "S"].map((d, k) => (
                  <Box key={k} sx={{ flex: 1, height: 28, borderRadius: "8px", display: "grid", placeItems: "center", fontFamily: "'JetBrains Mono', monospace", fontSize: "0.625rem", fontWeight: 600, bgcolor: k < 5 ? T.accent : T.accentFaint, border: `1px solid ${k < 5 ? T.accent : BD}`, color: k < 5 ? "#fff" : MUTED }}>{d}</Box>
                ))}
              </Box>
            );
            if (i === 3) return (
              <Box sx={{ mt: "auto", pt: 2.5 }}>
                {[["Vacation", 70], ["Sick", 45]].map(([l, v]) => (
                  <Box key={l} sx={{ mb: 1.1, "&:last-child": { mb: 0 } }}>
                    <Box sx={{ display: "flex", justifyContent: "space-between", fontSize: "0.656rem", fontWeight: 600, color: MUTED, mb: "4px" }}><span>{l}</span><span>{v}%</span></Box>
                    <Box sx={{ height: 6, borderRadius: "3px", bgcolor: "#eadede", overflow: "hidden" }}><Box sx={{ width: `${v}%`, height: "100%", background: "linear-gradient(90deg,#8B4545,#6d2323)" }} /></Box>
                  </Box>
                ))}
              </Box>
            );
            if (i === 4) return (
              <Box sx={{ mt: "auto", pt: 2.5 }}>
                <svg viewBox="0 0 200 48" preserveAspectRatio="none" style={{ width: "100%", height: 48, display: "block" }}>
                  <defs><linearGradient id="spk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6d2323" stopOpacity=".25" /><stop offset="1" stopColor="#6d2323" stopOpacity="0" /></linearGradient></defs>
                  <path d="M0 40 L35 34 L70 38 L105 26 L140 30 L175 16 L200 20 L200 48 L0 48 Z" fill="url(#spk)" />
                  <path d="M0 40 L35 34 L70 38 L105 26 L140 30 L175 16 L200 20" fill="none" stroke="#6d2323" strokeWidth="1.6" />
                </svg>
              </Box>
            );
            return null;
          };
          const tile = (Icon, lg) => (
            <Box sx={{ width: 46, height: 46, borderRadius: "13px", display: "grid", placeItems: "center", flexShrink: 0, background: lg ? "rgba(255,255,255,0.14)" : "linear-gradient(135deg,#fdf5f5,#f0dede)", border: `1px solid ${lg ? "rgba(255,255,255,0.25)" : BD}` }}>
              <Icon sx={{ fontSize: 22, color: lg ? "#fff" : T.accent }} />
            </Box>
          );
          const tagRow = (arr, lg) => (
            <Box sx={{ display: "flex", gap: "6px", flexWrap: "wrap", mt: 1.5 }}>
              {arr.map(t => (
                <Box key={t} sx={{ px: "10px", py: "3px", borderRadius: "20px", fontSize: "0.656rem", fontWeight: 600, bgcolor: lg ? "rgba(255,255,255,0.12)" : T.accentFaint, border: `1px solid ${lg ? "rgba(255,255,255,0.22)" : BD}`, color: lg ? "#fff" : T.accentMid }}>{t}</Box>
              ))}
            </Box>
          );
          const card = (extra = {}) => ({
            position: "relative", bgcolor: "#fff", border: `1px solid ${BD}`, borderRadius: "14px", p: "22px", overflow: "hidden", transition: ".2s", display: "flex", flexDirection: "column",
            "&::before": { content: '""', position: "absolute", left: 0, right: 0, top: 0, height: 3, background: `linear-gradient(90deg,${T.accent},#c07070)`, opacity: 0, transition: ".2s" },
            "&:hover": { transform: "translateY(-4px)", borderColor: alpha(T.accent, 0.4), boxShadow: "0 14px 32px rgba(109,35,35,0.14)" },
            "&:hover::before": { opacity: 1 },
            ...extra,
          });
          const cardHead = (Icon, no, lg) => (
            <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", mb: 2 }}>
              {tile(Icon, lg)}
              {no && <Typography sx={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "0.69rem", fontWeight: 700, color: lg ? "rgba(255,255,255,0.45)" : alpha(T.accent, 0.35) }}>{no}</Typography>}
            </Box>
          );
          const h4 = (t, lg) => <Typography sx={{ fontSize: lg ? "1.31rem" : "0.97rem", fontWeight: 700, mb: lg ? 1 : "5px", color: lg ? "#fff" : TXT }}>{t}</Typography>;
          const p = (t, lg) => <Typography sx={{ fontSize: lg ? "0.84rem" : "0.78rem", lineHeight: 1.65, color: lg ? "rgba(255,255,255,0.8)" : MUTED }}>{t}</Typography>;

  return (
    <>
      <Banner icon={SettingsIcon} eyebrow={orgName || ""} title={shown.title || "Human Resource Information System"} subtitle={sec.subtitle}
        bareBadge badge={shown.version ? <Typography sx={{ fontSize: "0.7rem", fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.8 }}>Version {shown.version}</Typography> : null} />
      <Facts items={[
        { label: "Organization", value: orgName },
        { label: "Maintained by", value: shown.maintained_by },
        { label: "Data protection", value: shown.data_protection },
      ].filter((f) => f.value)} />
                  <AbHeading>About the System</AbHeading>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", lg: "1.15fr 1fr 1fr" }, gap: "14px", alignItems: "stretch" }}>
                    {shown?.content && (
                      <Box sx={{
                        position: "relative", px: 3.5, py: 3.5, color: "#fff", overflow: "hidden", borderRadius: "16px", background: "linear-gradient(145deg,#4a1818 0%,#6d2323 55%,#8f3c3c 100%)", boxShadow: "0 4px 20px rgba(109,35,35,0.12)",
                        "&::before": { content: '""', position: "absolute", right: -70, bottom: -90, width: 220, height: 220, borderRadius: "50%", border: "30px solid rgba(255,255,255,0.06)" },
                      }}>
                        <Typography sx={{ position: "relative", zIndex: 1, fontSize: "0.656rem", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.7, mb: 1.5 }}>About the system</Typography>
                        <Typography component="div" sx={{
                          position: "relative", zIndex: 1,
                          "& > :last-child": { mb: 0 },
                          "& > * + h2, & > * + h3": { mt: 2.5 },
                          "& h2": { fontSize: "1.45rem", fontWeight: 800, lineHeight: 1.2, letterSpacing: "-0.01em", mt: 0, mb: 1.5 },
                          "& h3": { fontSize: "0.9rem", fontWeight: 800, lineHeight: 1.4, color: "#f3c9c9", mt: 0, mb: 1, pb: 0.75, borderBottom: "1px solid rgba(255,255,255,0.18)" },
                          "& h4": { fontSize: "0.84rem", fontWeight: 700, mt: 2, mb: 0.75 },
                          "& p, & div": { fontSize: "0.84rem", lineHeight: 1.75, opacity: 0.9, m: 0, mb: 1.25 },
                          "& li": { fontSize: "0.84rem", lineHeight: 1.75, opacity: 0.9, mb: 0.4 },
                          "& ul, & ol": { pl: 2.5, mt: 0, mb: 1.5 },
                          "& strong, & b": { fontWeight: 700, opacity: 1 },
                          "& a": { color: "#f3c9c9", textDecoration: "underline" },
                          "& mark": { color: "color-mix(in srgb, var(--hl-fg, #ffffff) 45%, #ffffff)", backgroundColor: "color-mix(in srgb, var(--hl-bg, transparent) 55%, transparent)", fontWeight: "inherit", fontSize: "inherit", borderRadius: "4px" },
                          "& mark:not([data-hl])": { color: "inherit" },
                          "& mark[data-bg]": { px: "3px" },
                        }} dangerouslySetInnerHTML={{ __html: toEditorHtml(shown.content) }} />
                      </Box>
                    )}
                    <Box sx={{ gridColumn: { lg: shown?.content ? "span 2" : "1 / -1" }, display: "grid", gridTemplateColumns: { xs: "1fr", lg: PILLARS.length ? "1.25fr 1fr" : "1fr" }, borderRadius: "16px", overflow: "hidden", border: `1px solid ${BD}`, bgcolor: "#fff", boxShadow: "0 4px 20px rgba(109,35,35,0.08)" }}>
                      <Box sx={{
                        position: "relative", px: 5, py: 4.5, color: "#fff", overflow: "hidden", background: "linear-gradient(145deg,#4a1818 0%,#6d2323 55%,#8f3c3c 100%)",
                        "&::before": { content: '""', position: "absolute", right: -70, bottom: -90, width: 260, height: 260, borderRadius: "50%", border: "34px solid rgba(255,255,255,0.06)" },
                        "&::after": { content: '"“"', position: "absolute", right: 26, top: -14, font: "800 150px/1 Georgia,serif", color: "rgba(255,255,255,0.08)" },
                      }}>
                        <Typography sx={{ position: "relative", zIndex: 1, fontSize: "0.656rem", fontWeight: 700, letterSpacing: "0.14em", textTransform: "uppercase", opacity: 0.7, mb: 1.5 }}>Why we exist</Typography>
                        <Typography component="h3" sx={{ position: "relative", zIndex: 1, fontSize: "2rem", lineHeight: 1.12, fontWeight: 800, letterSpacing: "-0.02em", mb: 2.25 }}>
                          {headlineLines.map((line, i) => <span key={i} style={{ display: "block", color: line.color || undefined }}>{line.text}</span>)}
                        </Typography>
                        <Typography sx={{ position: "relative", zIndex: 1, fontSize: "0.84rem", lineHeight: 1.75, opacity: 0.88, maxWidth: 440 }}>
                          {sec.mission.text}
                        </Typography>
                      </Box>
                      {PILLARS.length > 0 && <Box sx={{ px: 3.25, py: 1.75, display: "flex", flexDirection: "column", justifyContent: "center" }}>
                        {PILLARS.map((pl, i) => (
                          <Box key={i} sx={{ display: "flex", gap: 2, alignItems: "center", py: 2.25, px: 0.5, borderBottom: i < PILLARS.length - 1 ? `1px solid ${alpha(T.accent, 0.1)}` : 0 }}>
                            <Box sx={{ width: 46, height: 46, borderRadius: "13px", background: "linear-gradient(135deg,#fdf5f5,#f0dede)", border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                              <pl.icon sx={{ fontSize: 21, color: T.accent }} />
                            </Box>
                            <Box>
                              <Typography sx={{ fontSize: "0.9rem", fontWeight: 700, color: T.accent }}>{pl.t}</Typography>
                              <Typography sx={{ fontSize: "0.78rem", color: MUTED, lineHeight: 1.5 }}>{pl.d}</Typography>
                            </Box>
                          </Box>
                        ))}
                      </Box>}
                    </Box>
                  </Box>

                  <AbHeading>What the system does</AbHeading>
                  <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", lg: "1.15fr 1fr 1fr" }, gap: "14px", alignItems: "stretch" }}>
                    {sec.features.map((f, i) => {
                      const lg = i === 0 && sec.features.length > 1;
                      const tall = lg && sec.features.length >= 5;
                      return (
                        <Box key={i} sx={card(lg ? { background: "linear-gradient(160deg,#5a1d1d,#7e2c2c 60%,#9a4444)", color: "#fff", borderColor: "transparent", ...(tall ? { gridRow: { lg: "span 2" }, gridColumn: { md: "span 2", lg: "auto" } } : {}) } : {})}>
                          {cardHead(ABOUT_ICONS[f.icon] || IcStar, String(i + 1).padStart(2, "0"), lg)}
                          {h4(f.title, lg)}{p(f.description, lg)}
                          {(f.tags || []).length > 0 && tagRow(f.tags, lg)}
                          {featureVisual(i, lg)}
                        </Box>
                      );
                    })}
                  </Box>

    </>
  );
}
