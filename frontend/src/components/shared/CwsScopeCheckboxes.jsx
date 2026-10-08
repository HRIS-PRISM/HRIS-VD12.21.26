import React from 'react';
import { Box, Typography, alpha } from '@mui/material';
import { Check, LightbulbOutlined } from '@mui/icons-material';
import { CWS_SCOPE_OPTIONS, parseCwsScope } from '../../utils/compressedWeekAdjustment';

/** Short labels — full category names show on hover. */
const SHORT_LABELS = {
  NON_TEACHING: 'Non-Academic',
  DESIGNATED_40HRS: '40 Hours',
  FACULTY_30HRS: '30 Hours',
};

/**
 * Compressed-week tick boxes for Holiday / Suspension forms.
 *
 * Props:
 *   value      array of module keys (or "A,B" string)
 *   onChange   (nextArray) => void
 *   accent     accent color for checked boxes
 *   disabled
 */
const CwsScopeCheckboxes = ({ value, onChange, accent = '#6d2323', disabled = false }) => {
  const selected = parseCwsScope(value);
  const toggle = (key) => {
    if (disabled) return;
    onChange(
      parseCwsScope(
        selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key],
      ),
    );
  };

  return (
    <Box
      sx={{
        borderRadius: '10px',
        border: `1px solid ${alpha(accent, 0.16)}`,
        overflow: 'hidden',
        bgcolor: '#fff',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {/* Segmented row of tick boxes */}
      <Box sx={{ display: 'flex' }}>
        {CWS_SCOPE_OPTIONS.map((opt, i) => {
          const on = selected.includes(opt.key);
          return (
            <Box
              key={opt.key}
              component="button"
              type="button"
              role="checkbox"
              aria-checked={on}
              title={opt.label}
              disabled={disabled}
              onClick={() => toggle(opt.key)}
              sx={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 0.5,
                py: 0.7,
                px: 0.5,
                border: 0,
                borderLeft: i ? `1px solid ${alpha(accent, 0.12)}` : 0,
                bgcolor: on ? alpha(accent, 0.07) : 'transparent',
                color: on ? accent : 'text.secondary',
                fontFamily: 'inherit',
                cursor: disabled ? 'default' : 'pointer',
                transition: 'background-color 0.15s, color 0.15s',
                '&:hover': disabled ? {} : { bgcolor: alpha(accent, on ? 0.1 : 0.04) },
                '&:focus-visible': { outline: `2px solid ${alpha(accent, 0.45)}`, outlineOffset: -2 },
              }}
            >
              <Box
                sx={{
                  width: 13,
                  height: 13,
                  flexShrink: 0,
                  borderRadius: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: `1.5px solid ${on ? accent : alpha(accent, 0.35)}`,
                  bgcolor: on ? accent : '#fff',
                  transition: 'all 0.15s',
                }}
              >
                {on && <Check sx={{ fontSize: 11, color: '#fff' }} />}
              </Box>
              <Typography
                component="span"
                noWrap
                sx={{ fontSize: '0.72rem', fontWeight: on ? 700 : 500, color: 'inherit' }}
              >
                {SHORT_LABELS[opt.key] || opt.label}
              </Typography>
            </Box>
          );
        })}
      </Box>

      {/* Tip footer — one short line */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.6,
          px: 1,
          py: 0.6,
          borderTop: `1px solid ${alpha(accent, 0.12)}`,
          bgcolor: alpha(accent, 0.035),
        }}
      >
        <LightbulbOutlined sx={{ fontSize: 13, color: accent, flexShrink: 0 }} />
        <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', lineHeight: 1.4 }}>
          Day off on this date? Work <Box component="b" sx={{ color: accent }}>8 hrs</Box> the
          rest of the week.
          <Box component="span" sx={{ display: 'block', color: 'text.disabled' }}>(Mon holiday → Tue–Fri staff)</Box>
        </Typography>
      </Box>
    </Box>
  );
};

export default CwsScopeCheckboxes;
