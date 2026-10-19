import React from 'react';
import { Box, Typography, alpha } from '@mui/material';

// Same maroon tokens as AttendanceModification's T.
const TILE_T = {
  accent: '#6d2323',
  accentMid: '#8B4545',
  muted: '#6b6b6b',
  tile: '#f3e4e4',
  font: "'Poppins', sans-serif",
};

const WEEKEND_DAYS = new Set(['Sat', 'Sun']);

/**
 * DATE tile: month over a large day number over the weekday ("JAN / 14 / Wed").
 * `date` is YYYY-MM-DD (anything after the 10th char is ignored); `day` optionally
 * overrides the weekday label. `weekend` defaults to Sat/Sun from the date itself.
 * `compact` shrinks it for dense grids (e.g. the summary's absent / half-day lists).
 */
const AttendanceDateTile = ({ date, day, weekend, compact = false, title }) => {
  const [y, m, d] = String(date || '').slice(0, 10).split('-').map(Number);
  const ok = y && m && d;
  const dt = ok ? new Date(y, m - 1, d) : null;
  const mon = dt ? dt.toLocaleDateString('en-US', { month: 'short' }).toUpperCase() : '';
  const wd = String(day || (dt ? dt.toLocaleDateString('en-US', { weekday: 'short' }) : '')).slice(0, 3);
  const isWeekend = weekend ?? WEEKEND_DAYS.has(wd);
  return (
    <Box
      title={title}
      sx={{
        width: compact ? 38 : 46, py: compact ? 0.35 : 0.6, flexShrink: 0, borderRadius: compact ? '8px' : '10px',
        bgcolor: isWeekend ? alpha(TILE_T.accent, 0.14) : TILE_T.tile,
        display: 'flex', flexDirection: 'column', alignItems: 'center', fontFamily: TILE_T.font,
      }}
    >
      <Typography sx={{ fontSize: compact ? '0.46rem' : '0.52rem', fontWeight: 700, color: TILE_T.accentMid, fontFamily: TILE_T.font, lineHeight: 1.2, letterSpacing: '0.06em' }}>{ok ? mon : ''}</Typography>
      <Typography sx={{ fontSize: compact ? '0.86rem' : '1.05rem', fontWeight: 800, color: TILE_T.accent, fontFamily: TILE_T.font, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{ok ? d : date}</Typography>
      <Typography sx={{ fontSize: compact ? '0.48rem' : '0.54rem', fontWeight: 600, color: isWeekend ? TILE_T.accent : TILE_T.muted, fontFamily: TILE_T.font, lineHeight: 1.2 }}>{wd}</Typography>
    </Box>
  );
};

export default AttendanceDateTile;
