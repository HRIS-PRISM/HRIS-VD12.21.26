/**
 * Shared pieces for the self-service DTR pages (Regular, Honorarium, Service Credits,
 * Overtime) so they look like the Overall DTR hub: a "Step 1" employee card, a bottom
 * action bar for the preview, and a read-only Punch Status rail.
 */
import React from 'react';
import { Box, Chip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { CheckCircle, Person } from '@mui/icons-material';
import { FILTER_T, StepHeading } from './attendanceFilterLayout';
import AttendancePunchStatusSidebar from './AttendancePunchStatusSidebar';

/** Step 1 card: the signed-in employee (read-only), styled like "Find Employee" in the hub. */
export const DtrSelfEmployeeStep = ({ name, employeeNumber }) => (
  <Box
    sx={{
      mb: 1.5,
      p: 1.5,
      borderRadius: '14px',
      border: `1.5px solid ${alpha(FILTER_T.accent, 0.45)}`,
      bgcolor: alpha(FILTER_T.accent, 0.03),
    }}
  >
    <StepHeading
      n={1}
      icon={Person}
      title="Your Employee"
      active
      sx={{ mb: 1.25 }}
      right={(
        <Chip
          icon={<CheckCircle style={{ fontSize: 12, color: '#2e7d32' }} />}
          label="Selected"
          size="small"
          sx={{
            height: 22,
            fontSize: '0.62rem',
            fontWeight: 700,
            bgcolor: alpha('#2e7d32', 0.12),
            color: '#2e7d32',
            border: `1px solid ${alpha('#2e7d32', 0.25)}`,
            '& .MuiChip-icon': { ml: '6px', mr: '-2px' },
          }}
        />
      )}
    />
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        px: 1.5,
        py: 1.1,
        borderRadius: '10px',
        bgcolor: '#fff',
        border: `1.5px solid ${alpha(FILTER_T.accent, 0.3)}`,
      }}
    >
      <Person sx={{ fontSize: 18, color: FILTER_T.accent, flexShrink: 0 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap title={name || ''} sx={{ fontSize: '0.86rem', fontWeight: 700, color: FILTER_T.text, lineHeight: 1.3 }}>
          {name || employeeNumber || '—'}
        </Typography>
        {name && employeeNumber && (
          <Typography sx={{ fontSize: '0.68rem', color: FILTER_T.muted, fontWeight: 500 }}>
            #{employeeNumber}
          </Typography>
        )}
      </Box>
      <Box sx={{ px: 0.75, py: 0.2, borderRadius: '4px', bgcolor: alpha(FILTER_T.accent, 0.08), border: `1px solid ${alpha(FILTER_T.accent, 0.15)}` }}>
        <Typography sx={{ fontSize: '0.58rem', color: FILTER_T.accent, fontWeight: 700, letterSpacing: '0.05em' }}>AUTO</Typography>
      </Box>
    </Box>
  </Box>
);

/** Bottom bar of the preview card: legend on the left, Print / PDF on the right. */
export const DtrActionBar = ({ left, right }) => (
  <Box
    className="no-print"
    sx={{
      flexShrink: 0,
      px: 3.5,
      py: 1.25,
      borderTop: `1px solid ${FILTER_T.divider}`,
      bgcolor: alpha(FILTER_T.accent, 0.06),
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 1,
    }}
  >
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>{left}</Box>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>{right}</Box>
  </Box>
);

/** Third column: the employee's own punches for the chosen period (read-only). */
export const DtrPunchRail = ({ personID, startDate, endDate, monthLabel, targetUsername }) => (
  <Box
    className="no-print"
    sx={{
      display: 'flex',
      flex: { lg: '0 0 320px', xl: '0 0 360px' },
      width: { xs: '100%', lg: 320, xl: 360 },
      maxWidth: '100%',
      minWidth: 0,
      minHeight: 0,
      alignSelf: 'stretch',
      boxSizing: 'border-box',
      overflow: 'hidden',
    }}
  >
    <AttendancePunchStatusSidebar
      readOnly
      personID={personID}
      startDate={startDate}
      endDate={endDate}
      enabled={Boolean(personID && startDate && endDate)}
      targetUsername={targetUsername || personID || ''}
      monthLabel={monthLabel}
    />
  </Box>
);
