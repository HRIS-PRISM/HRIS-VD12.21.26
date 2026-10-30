import React from 'react';
import { Box, Checkbox, Tooltip } from '@mui/material';

/**
 * Tick box for a row that only *might* be a half day (2+ punches, about half the
 * official day). Ticked → half-day review (purple row, chip, Approve / Deny).
 * Unticked → stays normal late / undertime.
 */
const HalfDayFlagCheckbox = ({ checked, onChange, T }) => {
  const color = T.halfDay?.color || '#6a1b9a';
  return (
    <Tooltip
      title={
        checked
          ? 'Marked as half day — untick to treat as normal late / undertime'
          : 'Possible half day — tick to review as half day, or leave as normal late / undertime'
      }
      placement="top"
      arrow
    >
      <Box
        component="label"
        sx={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer', gap: 0.25 }}
      >
        <Checkbox
          size="small"
          checked={Boolean(checked)}
          onChange={(e) => onChange(e.target.checked)}
          sx={{ p: 0.25, color, '&.Mui-checked': { color } }}
          inputProps={{ 'aria-label': 'Mark as half day' }}
        />
        <Box component="span" sx={{ fontSize: '0.6rem', fontWeight: 700, color }}>
          Half day?
        </Box>
      </Box>
    </Tooltip>
  );
};

export default HalfDayFlagCheckbox;
