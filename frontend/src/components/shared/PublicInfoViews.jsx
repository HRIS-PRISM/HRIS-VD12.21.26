import React, { useState } from "react";
import { Box, Typography, alpha, Accordion, AccordionSummary, AccordionDetails, TextField, InputAdornment } from "@mui/material";
import { styled } from "@mui/material/styles";
import { ExpandMore, Search, QuestionAnswer, Policy } from "@mui/icons-material";
import { sanitizeRichText } from "../../utils/richText";
import { T, BD, TXT, MUTED, Banner, Facts, AbHeading } from "./AboutSystemView";

/* Read-only copies of the Settings "FAQs" and "Policies & Terms" pages (no add/edit/delete), for the login screen.
   Keep the markup in step with Settings.jsx. */

const FieldInput = styled(TextField)({
  "& .MuiOutlinedInput-root": {
    borderRadius: 8, fontSize: "0.875rem", backgroundColor: "#fff",
    "& fieldset": { borderColor: T.accentBorder },
    "&:hover fieldset": { borderColor: T.accent },
    "&.Mui-focused fieldset": { borderColor: T.accent, borderWidth: 1.5 },
  },
});

const SearchBox = ({ value, onChange, placeholder }) => (
  <FieldInput fullWidth size="small" value={value} onChange={onChange} placeholder={placeholder}
    InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 16, color: MUTED }} /></InputAdornment> }} />
);

const FilterChip = ({ active, label, count, onClick }) => (
  <Box onClick={onClick} sx={{
    px: "13px", py: "5px", borderRadius: "20px", cursor: "pointer", fontSize: "0.75rem", fontWeight: 500, transition: "all .15s",
    border: `1px solid ${active ? T.accent : BD}`, bgcolor: active ? T.accent : "#fff", color: active ? "#fff" : MUTED,
    "&:hover": active ? {} : { borderColor: T.accent, color: T.accent },
  }}>
    {label}{count !== undefined && <Box component="em" sx={{ fontStyle: "normal", opacity: 0.7, ml: "5px", fontSize: "0.69rem" }}>{count}</Box>}
  </Box>
);

const fmtDate = (d) => d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
const cap = (c) => c.charAt(0).toUpperCase() + c.slice(1);

const Empty = ({ icon: Icon, text }) => (
  <Box sx={{ py: 8, textAlign: "center" }}>
    <Box sx={{ width: 64, height: 64, borderRadius: "50%", bgcolor: T.accentFaint, display: "grid", placeItems: "center", mx: "auto", mb: 1.5 }}>
      <Icon sx={{ fontSize: 28, color: alpha(T.accent, 0.4) }} />
    </Box>
    <Typography sx={{ color: MUTED, fontSize: "0.81rem" }}>{text}</Typography>
  </Box>
);

const CatTag = ({ children }) => (
  <Box sx={{ px: "9px", py: "2px", bgcolor: alpha(T.accent, 0.06), border: `1px solid ${BD}`, borderRadius: "4px", flexShrink: 0 }}>
    <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, color: T.accentMid, letterSpacing: "0.05em", textTransform: "uppercase" }}>{children}</Typography>
  </Box>
);

const Toolbar = ({ search, setSearch, placeholder, shown, total }) => (
  <Box sx={{ display: "flex", gap: 1.5, alignItems: "center", mb: 1.75, flexWrap: "wrap" }}>
    <Box sx={{ flex: 1, minWidth: 220 }}><SearchBox value={search} onChange={(e) => setSearch(e.target.value)} placeholder={placeholder} /></Box>
    <Typography sx={{ fontSize: "0.75rem", color: MUTED }}>{shown} of {total}</Typography>
  </Box>
);

const Chips = ({ cats, items, cat, setCat }) => cats.length > 0 && (
  <Box sx={{ display: "flex", gap: "7px", flexWrap: "wrap", mb: 2 }}>
    <FilterChip active={cat === "all"} label="All" count={items.length} onClick={() => setCat("all")} />
    {cats.map((c) => <FilterChip key={c} active={cat === c} label={cap(c)} count={items.filter((x) => x.category === c).length} onClick={() => setCat(c)} />)}
  </Box>
);

const cardSx = { border: `1px solid ${BD}`, borderRadius: "10px", mb: "9px", overflow: "hidden", transition: "all .15s", bgcolor: "#fff", "&:hover": { borderColor: alpha(T.accent, 0.4), boxShadow: `0 2px 12px ${alpha(T.accent, 0.07)}` } };
const accSx = { bgcolor: "transparent", "&:before": { display: "none" } };

export function FaqsView({ faqs }) {
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("all");
  const cats = [...new Set(faqs.map((f) => f.category).filter(Boolean))];
  const q = search.trim().toLowerCase();
  const shown = faqs.filter((f) => (cat === "all" || f.category === cat) && (!q || `${f.question} ${f.answer}`.toLowerCase().includes(q)));
  return (
    <>
      <Banner icon={QuestionAnswer} eyebrow="Information · Help center" title="Frequently Asked Questions"
        subtitle="Quick answers to common questions about your account, attendance and the HRIS platform." />
      <Facts items={[{ label: "Questions", value: faqs.length }, { label: "Categories", value: cats.length }, { label: "Showing", value: shown.length }]} />
      <AbHeading>Browse questions</AbHeading>
      <Toolbar search={search} setSearch={setSearch} placeholder="Search questions…" shown={shown.length} total={faqs.length} />
      <Chips cats={cats} items={faqs} cat={cat} setCat={setCat} />
      {shown.length > 0 ? shown.map((faq) => (
        <Box key={faq.id} sx={cardSx}>
          <Accordion disableGutters elevation={0} sx={accSx}>
            <AccordionSummary expandIcon={<ExpandMore sx={{ color: T.accent, fontSize: 20 }} />}
              sx={{ px: "20px", minHeight: 56, bgcolor: "#fff", "& .MuiAccordionSummary-content": { alignItems: "center", my: 1.25, gap: "14px" }, "&.Mui-expanded": { bgcolor: T.accentFaint } }}>
              <Box sx={{ width: 26, height: 26, borderRadius: "6px", bgcolor: alpha(T.accent, 0.1), border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                <Typography sx={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "0.625rem", fontWeight: 800, color: T.accent }}>{String(faqs.indexOf(faq) + 1).padStart(2, "0")}</Typography>
              </Box>
              <Typography sx={{ fontWeight: 600, color: TXT, fontSize: "0.84rem", flex: 1, lineHeight: 1.4 }}>{faq.question}</Typography>
              {faq.category && <CatTag>{faq.category}</CatTag>}
            </AccordionSummary>
            <AccordionDetails sx={{ py: "18px", pr: "22px", pl: "28px", bgcolor: "#fafafa", borderTop: `1px solid ${BD}`, borderLeft: `3px solid ${alpha(T.accent, 0.4)}` }}>
              <Typography sx={{ fontSize: "0.84rem", color: MUTED, lineHeight: 1.85 }}>{faq.answer}</Typography>
            </AccordionDetails>
          </Accordion>
        </Box>
      )) : <Empty icon={QuestionAnswer} text={faqs.length ? "No questions match your search." : "No FAQs on record."} />}
    </>
  );
}

export function PoliciesView({ policies }) {
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("all");
  const cats = [...new Set(policies.map((p) => p.category).filter(Boolean))];
  const q = search.trim().toLowerCase();
  const shown = policies.filter((p) => (cat === "all" || p.category === cat) && (!q || String(p.title || "").toLowerCase().includes(q)));
  const latest = policies.map((p) => p.updated_at).filter(Boolean).sort().pop();
  return (
    <>
      <Banner icon={Policy} eyebrow="Information · Legal" title="Policies & Terms"
        subtitle="The organizational policies and terms that govern your use of the HRIS platform." />
      <Facts items={[{ label: "Policies", value: policies.length }, { label: "Categories", value: cats.length }, { label: "Latest update", value: fmtDate(latest) }]} />
      <AbHeading>Browse policies</AbHeading>
      <Toolbar search={search} setSearch={setSearch} placeholder="Search policies…" shown={shown.length} total={policies.length} />
      <Chips cats={cats} items={policies} cat={cat} setCat={setCat} />
      {shown.length > 0 ? shown.map((policy) => (
        <Box key={policy.id} sx={cardSx}>
          <Accordion disableGutters elevation={0} sx={accSx}>
            <AccordionSummary expandIcon={<ExpandMore sx={{ color: T.accent, fontSize: 20 }} />}
              sx={{ px: "20px", minHeight: 60, bgcolor: "#fff", "& .MuiAccordionSummary-content": { alignItems: "center", my: 1.25, gap: "14px" }, "&.Mui-expanded": { bgcolor: T.accentFaint } }}>
              <Box sx={{ width: 32, height: 32, borderRadius: "8px", bgcolor: alpha(T.accent, 0.08), border: `1px solid ${BD}`, display: "grid", placeItems: "center", flexShrink: 0 }}>
                <Policy sx={{ fontSize: 16, color: T.accent }} />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600, color: TXT, fontSize: "0.84rem", lineHeight: 1.3 }}>{policy.title}</Typography>
                {policy.updated_at && <Typography sx={{ fontSize: "0.656rem", color: T.faint, fontFamily: "'JetBrains Mono', monospace", mt: "2px" }}>Updated {fmtDate(policy.updated_at)}</Typography>}
              </Box>
              <Box sx={{ display: "flex", gap: 0.75, alignItems: "center", flexShrink: 0 }}>
                {policy.category && <CatTag>{policy.category}</CatTag>}
                {policy.version && (
                  <Box sx={{ px: "9px", py: "2px", bgcolor: "rgba(0,0,0,0.03)", border: "1px solid rgba(0,0,0,0.08)", borderRadius: "4px" }}>
                    <Typography sx={{ fontSize: "0.625rem", fontWeight: 700, color: MUTED, letterSpacing: "0.04em" }}>v{policy.version}</Typography>
                  </Box>
                )}
              </Box>
            </AccordionSummary>
            <AccordionDetails sx={{ py: "18px", pr: "22px", pl: "28px", bgcolor: "#fafafa", borderTop: `1px solid ${BD}`, borderLeft: `3px solid ${alpha(T.accent, 0.4)}` }}>
              <Box sx={{
                fontSize: "0.84rem", color: MUTED, lineHeight: 1.85,
                "& h2": { fontSize: "0.94rem", fontWeight: 800, color: T.accent, mt: 2.5, mb: 1, borderBottom: `1px solid ${BD}`, pb: 0.4 },
                "& h3": { fontSize: "0.84rem", fontWeight: 700, color: T.text, mt: 1.75, mb: 0.5 },
                "& p": { mb: 1.25 }, "& ul, & ol": { pl: 3, mb: 1.25 }, "& li": { mb: 0.5 }, "& strong": { color: T.text, fontWeight: 700 },
              }} dangerouslySetInnerHTML={{ __html: sanitizeRichText(policy.content) }} />
            </AccordionDetails>
          </Accordion>
        </Box>
      )) : <Empty icon={Policy} text={policies.length ? "No policies match your search." : "No policies on record."} />}
    </>
  );
}
