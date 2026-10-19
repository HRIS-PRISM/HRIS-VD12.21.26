import React from 'react';
import { Box, Typography, alpha } from '@mui/material';
import { Check, EventAvailableOutlined, LightbulbOutlined } from '@mui/icons-material';
import {
  CWS_SCOPE_OPTIONS,
  parseCwsScope,
  describeCwsWeeks,
} from '../../utils/compressedWeekAdjustment';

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
 *   dateStart, dateEnd   the holiday / suspension dates — shows which days
 *                        become 8-hour days
 *   disabled
 */
const CwsScopeCheckboxes = ({
  value,
  onChange,
  accent = '#6d2323',
  dateStart,
  dateEnd,
  disabled = false,
}) => {
  const selected = parseCwsScope(value);
  // The preview only appears once a category is ticked — unticked means the
  // holiday / suspension keeps everyone on their usual schedule.
  const preview = selected.length ? describeCwsWeeks(dateStart, dateEnd) : [];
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
          alignItems: 'flex-start',
          gap: 0.6,
          px: 1,
          py: 0.6,
          borderTop: `1px solid ${alpha(accent, 0.12)}`,
          bgcolor: alpha(accent, 0.035),
        }}
      >
        <LightbulbOutlined sx={{ fontSize: 13, color: accent, flexShrink: 0, mt: '2px' }} />
        <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', lineHeight: 1.4 }}>
          Day off on this date? Work <Box component="b" sx={{ color: accent }}>8 hrs</Box> the
          rest of the week.
          {preview.length === 0 && (
            <Box component="span" sx={{ display: 'block', color: 'text.disabled' }}>
              (Mon holiday → Tue–Fri employees)
            </Box>
          )}
        </Typography>
      </Box>

      {/* Result preview — one banner per holiday date */}
      {preview.map((line) => {
        const live = line.changes;
        const tone = live ? accent : '#1565c0';
        return (
          <Box
            key={line.key}
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 1,
              px: 1.25,
              py: 0.9,
              borderTop: `1px solid ${alpha(tone, 0.2)}`,
              bgcolor: live ? accent : alpha(tone, 0.1),
              color: live ? '#fff' : tone,
            }}
          >
            <EventAvailableOutlined sx={{ fontSize: 20, flexShrink: 0, mt: '1px' }} />
            <Box sx={{ minWidth: 0 }}>
              <Typography sx={{ fontSize: '0.82rem', fontWeight: 800, color: 'inherit', lineHeight: 1.3 }}>
                {line.title}
                {line.rows && ':'}
              </Typography>
              {line.rows ? (
                <Box
                  sx={{
                    mt: 0.3,
                    display: 'grid',
                    gridTemplateColumns: 'auto auto',
                    justifyContent: 'start',
                    columnGap: 0.75,
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    lineHeight: 1.45,
                  }}
                >
                  {line.rows.map((r) => (
                    <React.Fragment key={r.schedule}>
                      <Box component="span">{r.schedule}:</Box>
                      <Box component="span">{r.hours} Hrs work</Box>
                    </React.Fragment>
                  ))}
                </Box>
              ) : (
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: 'inherit' }}>
                  {line.note}
                </Typography>
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
};

export default CwsScopeCheckboxes;
