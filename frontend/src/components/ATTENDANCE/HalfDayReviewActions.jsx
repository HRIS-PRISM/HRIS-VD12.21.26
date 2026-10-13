import React from 'react';
import { Box, Tooltip, alpha } from '@mui/material';
import { Check as CheckIcon, Close as CloseIcon } from '@mui/icons-material';

const SIZES = {
  sm: { height: 22, px: 0.9, font: '0.66rem', icon: 12 },
  md: { height: 26, px: 1.1, font: '0.72rem', icon: 14 },
};

const ActionButton = ({ label, tooltip, icon, onClick, filled, color, border, size }) => (
  <Tooltip title={tooltip} placement="top" arrow>
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        height: size.height,
        px: size.px,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.35,
        borderRadius: '6px',
        border: `1px solid ${filled ? color : border}`,
        bgcolor: filled ? color : '#fff',
        color: filled ? '#fff' : color,
        fontFamily: 'inherit',
        fontSize: size.font,
        fontWeight: 700,
        lineHeight: 1,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        transition: 'background-color 0.15s, border-color 0.15s',
        '&:hover': filled
          ? { bgcolor: alpha(color, 0.85) }
          : { bgcolor: alpha(color, 0.08), borderColor: color },
      }}
    >
      {React.cloneElement(icon, { sx: { fontSize: size.icon } })}
      {label}
    </Box>
  </Tooltip>
);

/**
 * Labelled Approve / Deny buttons for a half day still "for review".
 * Shared by the attendance tables and the Unresolved Half Days modal so both read the same.
 */
const HalfDayReviewActions = ({ onApprove, onDeny, T, size = 'sm' }) => {
  const color = T.halfDay?.color || T.accent;
  const border = T.halfDay?.border || T.accentBorder;
  const s = SIZES[size] || SIZES.sm;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, flexShrink: 0 }}>
      <ActionButton
        filled
        size={s}
        color={color}
        border={border}
        icon={<CheckIcon />}
        label="Approve"
        tooltip="Approve half day — enter rendered time"
        onClick={onApprove}
      />
      <ActionButton
        size={s}
        color={color}
        border={border}
        icon={<CloseIcon />}
        label="Deny"
        tooltip="Deny half day — enter tardiness for Late Total"
        onClick={onDeny}
      />
    </Box>
  );
};

export default HalfDayReviewActions;
