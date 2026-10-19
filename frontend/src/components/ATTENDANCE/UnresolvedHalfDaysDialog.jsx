import React from 'react';
import {
  Box,
  Typography,
  Dialog,
  IconButton,
  alpha,
} from '@mui/material';
import {
  Warning as WarningIcon,
  Close as CloseIcon,
  Info as InfoIcon,
} from '@mui/icons-material';
import { FILTER_T as DEFAULT_T } from './attendanceFilterLayout';
import HalfDayReviewActions from './HalfDayReviewActions';
import AttendanceDateTile from './AttendanceDateTile';

export const parseUnresolvedHalfDayDateParts = (iso) => {
  const raw = String(iso ?? '').slice(0, 10);
  if (!raw) return { iso: raw, longLabel: raw };
  const parsed = new Date(`${raw}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return { iso: raw, longLabel: raw };
  const longLabel = parsed.toLocaleDateString('en-US', {
    month: 'long',
    day: '2-digit',
    year: 'numeric',
  });
  return { iso: raw, longLabel };
};

/** Drops a just-reviewed date from the modal list; returns null once nothing is left (closes the modal). */
export const withoutReviewedHalfDay = (dates, reviewedDate) => {
  if (!Array.isArray(dates)) return dates;
  const key = String(reviewedDate ?? '').slice(0, 10);
  const rest = dates.filter((d) => String(d ?? '').slice(0, 10) !== key);
  return rest.length ? rest : null;
};

/**
 * Lists half days still for review. With `onReview(date, mode)`, each date gets Approve / Deny
 * so the review dialog opens straight from here instead of hunting for the row in the table.
 */
const UnresolvedHalfDaysDialog = ({ dates, onClose, onReview, themeT = DEFAULT_T }) => {
  const T = themeT;
  const open = Array.isArray(dates) && dates.length > 0;
  const canReview = typeof onReview === 'function';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xs"
      fullWidth
      PaperProps={{
        sx: {
          borderRadius: '14px',
          overflow: 'hidden',
          boxShadow: `0 24px 48px ${alpha(T.accent, 0.2)}`,
        },
      }}
    >
      <Box
        sx={{
          px: 2.5,
          py: 2,
          bgcolor: T.accent,
          display: 'flex',
          alignItems: 'flex-start',
          gap: 1.5,
        }}
      >
        <Box
          sx={{
            width: 42,
            height: 42,
            borderRadius: '10px',
            bgcolor: alpha('#fff', 0.14),
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <WarningIcon sx={{ fontSize: 22, color: '#FEF9E1' }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, pt: 0.15 }}>
          <Typography sx={{ color: '#FEF9E1', fontWeight: 800, fontSize: '1rem', lineHeight: 1.2 }}>
            Unresolved Half Days
          </Typography>
          <Typography sx={{ color: alpha('#FEF9E1', 0.82), fontSize: '0.74rem', mt: 0.35 }}>
            Review required before saving to summary.
          </Typography>
        </Box>
        <IconButton
          onClick={onClose}
          size="small"
          sx={{
            color: alpha('#FEF9E1', 0.9),
            bgcolor: alpha('#fff', 0.1),
            '&:hover': { bgcolor: alpha('#fff', 0.18) },
          }}
        >
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      <Box sx={{ px: 2.5, pt: 2, pb: 1 }}>
        <Typography sx={{ fontSize: '0.82rem', color: T.muted, mb: 1.5, lineHeight: 1.6 }}>
          {canReview
            ? 'These dates are flagged as half days. Review each one here:'
            : 'The following dates are flagged as half days but have not been reviewed yet:'}
        </Typography>

        <Box
          sx={{
            mx: -2.5,
            mb: 1.5,
            borderLeft: `1px solid ${T.accentBorder}`,
            borderRight: `1px solid ${T.accentBorder}`,
            borderTop: `1px solid ${T.accentBorder}`,
            borderBottom: `1px solid ${T.accentBorder}`,
          }}
        >
          {(dates || []).map((d, index) => {
            const { iso, longLabel } = parseUnresolvedHalfDayDateParts(d);
            return (
              <Box
                key={d}
                sx={{
                  bgcolor: T.accentFaint,
                  ...(index > 0 ? { borderTop: `1px solid ${T.accentBorder}` } : {}),
                }}
              >
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 1.25,
                    px: 2.5,
                    py: 0.85,
                  }}
                >
                  <AttendanceDateTile date={iso} />
                  <Typography
                    sx={{
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      color: T.text,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {longLabel}
                  </Typography>
                  {canReview && (
                    <Box sx={{ ml: 'auto' }}>
                      <HalfDayReviewActions
                        T={T}
                        size="md"
                        onApprove={() => onReview(d, 'approve')}
                        onDeny={() => onReview(d, 'reject')}
                      />
                    </Box>
                  )}
                </Box>
              </Box>
            );
          })}
        </Box>

        {!canReview && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 1,
              px: 1.25,
              py: 1,
              borderRadius: '8px',
              bgcolor: '#fafafa',
              borderLeft: `3px solid ${alpha(T.accent, 0.45)}`,
              border: `1px solid ${T.divider}`,
              mb: 2,
            }}
          >
            <InfoIcon sx={{ fontSize: 13, color: T.accentMid, mt: 0.2, flexShrink: 0 }} />
            <Typography sx={{ fontSize: '0.75rem', color: T.muted, lineHeight: 1.55 }}>
              Approve or deny each half day (enter rendered time or tardiness) before saving to summary or proceeding to the next step.
            </Typography>
          </Box>
        )}
      </Box>

      <Box
        sx={{
          px: 2.5,
          py: 1.75,
          bgcolor: T.accentFaint,
          borderTop: `1px solid ${T.divider}`,
          display: 'flex',
          justifyContent: 'flex-end',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          style={{
            background: T.accent,
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            padding: '8px 24px',
            fontWeight: 700,
            fontSize: '0.82rem',
            fontFamily: 'inherit',
            cursor: 'pointer',
            transition: 'background 0.15s',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.background = T.accentDark; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = T.accent; }}
        >
          {canReview ? 'Close' : 'OK'}
        </button>
      </Box>
    </Dialog>
  );
};

export default UnresolvedHalfDaysDialog;
