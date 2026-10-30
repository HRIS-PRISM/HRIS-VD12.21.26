import React, { useEffect, useState } from "react";
import { Box } from "@mui/material";
import { CheckCircle, RadioButtonUnchecked } from "@mui/icons-material";
import API_BASE_URL from "../apiConfig";

// The rules set in Admin Security > "Password rules and protection". These are the
// defaults that card shows; they apply until the saved rules load (or if none were saved).
const DEFAULT_POLICY = {
  minLength: 8,
  upperLower: true,
  requireNumber: true,
  requireSymbol: true,
  blockCommon: true,
  preventReuse: 5,
};

const COMMON_PASSWORDS = [
  "password", "payroll", "admin", "123456", "qwerty", "letmein",
  "welcome", "hris", "iloveyou", "abc123", "111111",
];

/**
 * Live rule checks for a password being typed.
 * `ok: null` marks a rule only the server can check (reuse), so it never blocks the form.
 */
export const usePasswordRules = (password) => {
  const [policy, setPolicy] = useState(DEFAULT_POLICY);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch(`${API_BASE_URL}/api/system-settings/confidential_password_policy`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d?.setting_value) return;
          try {
            setPolicy((prev) => ({ ...prev, ...JSON.parse(d.setting_value) }));
          } catch {
            /* keep what we have */
          }
        })
        .catch(() => {});
    load();
    window.addEventListener("focus", load);
    const timer = setInterval(load, 20000);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", load);
      clearInterval(timer);
    };
  }, []);

  const pw = password || "";
  const rules = [
    { ok: pw.length >= policy.minLength, t: `${policy.minLength}+ characters` },
    policy.upperLower && { ok: /[a-z]/.test(pw) && /[A-Z]/.test(pw), t: "Upper & lower case" },
    policy.requireNumber && { ok: /\d/.test(pw), t: "A number" },
    policy.requireSymbol && { ok: /[^A-Za-z0-9]/.test(pw), t: "A symbol" },
    policy.blockCommon && {
      ok: pw.length > 0 && !COMMON_PASSWORDS.some((c) => pw.toLowerCase().includes(c)),
      t: "Not a common password",
    },
    policy.preventReuse > 0 && { ok: null, t: `Not one of your last ${policy.preventReuse}` },
  ].filter(Boolean);

  const allOk = rules.filter((r) => r.ok !== null).every((r) => r.ok);
  return { rules, allOk, policy };
};

export const PasswordRulesChecklist = ({ rules, muted = "rgba(109,35,35,0.55)" }) => (
  <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 14px", width: "100%", maxWidth: 400, mb: 2 }}>
    {rules.map((r) => (
      <Box
        key={r.t}
        sx={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "0.75rem", color: r.ok ? "#16a34a" : muted }}
      >
        {r.ok ? <CheckCircle sx={{ fontSize: 14 }} /> : <RadioButtonUnchecked sx={{ fontSize: 14 }} />}
        {r.t}{r.ok === null ? " (checked when you save)" : ""}
      </Box>
    ))}
  </Box>
);
